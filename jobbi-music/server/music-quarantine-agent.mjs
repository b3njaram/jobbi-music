/**
 * Optional isolated NAS storage worker. Never exposed on a host port.
 * The Jobbi front end has no /music mount; only this opt-in service can move files.
 * Legacy quarantine is reversible; explicit permanent deletion unlinks a verified audio file.
 */
import http from 'node:http';
import path from 'node:path';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {promises as fs,constants} from 'node:fs';

const AUDIO=/\.(flac|mp3|m4a|aac|alac|ogg|opus|wav|aif|aiff|wma)$/i;
async function verifiedAudioFile(root,relative){
  if(typeof relative!=='string'||relative.length>2000||!relative||
    relative.includes('\0')||relative.includes('\\')||
    path.isAbsolute(relative))throw new Error('Unsafe or missing relative music path');
  const parts=relative.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'||p.startsWith('.jobbi-')))
    throw new Error('Unsafe music path segment');
  if(!AUDIO.test(relative))throw new Error('Only supported audio recordings can be modified');
  const canonicalRoot=await fs.realpath(root);
  let current=canonicalRoot;
  for(const piece of parts){
    current=path.join(current,piece);
    const st=await fs.lstat(current);
    if(st.isSymbolicLink())throw new Error('Symbolic links cannot be modified');
  }
  const file=path.join(canonicalRoot,...parts);
  const verified=await fs.realpath(file);
  if(!verified.startsWith(canonicalRoot+path.sep))throw new Error('File outside permitted music directory');
  const stat=await fs.lstat(file,{bigint:true});
  if(!stat.isFile())throw new Error('Recording is not a regular file');
  return {canonicalRoot,file,stat};
}

// The Subsonic API may return a virtual artist/album/title path (or omit it
// for a non-admin). Only Navidrome's indexed ID and configured library mount
// can identify the actual file. Never search by title or accept a client path.
export function indexedPath(database,id,libraryPath){
  if(typeof id!=='string'||!id||id.length>150||!database)
    throw new Error('Recording index is not configured or ID is invalid');
  let db,row;
  try{
    db=new DatabaseSync(database,{readOnly:true});
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000');
    row=db.prepare(`SELECT m.path,l.path AS library_path,m.missing
      FROM media_file m JOIN library l ON l.id=m.library_id WHERE m.id=?`).get(id);
  }catch{
    throw new Error('Cannot read the Navidrome recording index; check the read-only database mount and permissions');
  }finally{db?.close()}
  if(!row||row.missing||typeof row.path!=='string'||!row.path)
    throw new Error('Recording is absent from the active index; wait for a library scan');
  if(row.library_path!==libraryPath)
    throw new Error('Recording belongs to an unconfigured music library');
  return row.path;
}
const fingerprint=stat=>createHash('sha256').update(
  [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')).digest('hex');

async function inspectRecording(root,database,libraryPath,id){
  const relative=indexedPath(database,id,libraryPath);
  const {file,stat}=await verifiedAudioFile(root,relative);
  // unlink needs write + search on the parent, not write on the audio file.
  await fs.access(path.dirname(file),constants.W_OK|constants.X_OK);
  if(stat.nlink!==1n)throw new Error('Recording has additional hard links; review storage before removal');
  return {path:relative,fingerprint:fingerprint(stat)};
}

// No trash folder or recovery copy. Only the verified, explicitly named file.
export async function deleteFile(root,relative,expected){
  const {canonicalRoot,stat}=await verifiedAudioFile(root,relative);
  if(expected&&fingerprint(stat)!==expected)throw new Error('Recording changed; review again');
  // NAS worker runs in Linux. Anchor each directory by an open descriptor
  // and forbid symlinks, so a renamed parent cannot redirect unlink outside
  // the granted music tree. No recursive directory removal is permitted.
  const parts=relative.split('/');
  const flags=constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW;
  let dir=await fs.open(canonicalRoot,flags);
  try{
    for(const piece of parts.slice(0,-1)){
      const next=await fs.open(`/proc/self/fd/${dir.fd}/${piece}`,flags);
      await dir.close();
      dir=next;
    }
    const candidate=`/proc/self/fd/${dir.fd}/${parts.at(-1)}`;
    const current=await fs.lstat(candidate,{bigint:true});
    if(!current.isFile()||current.isSymbolicLink()||fingerprint(current)!==fingerprint(stat))
      throw new Error('Recording changed before deletion; review again');
    await fs.unlink(candidate);
    try{
      await fs.lstat(candidate);
      throw new Error('Recording path still exists after deletion; inspect NAS before retrying');
    }catch(e){if(e.code!=='ENOENT')throw e;}
    return {deleted:true,original:relative,bytes:Number(stat.size)};
  }finally{await dir.close();}
}

export async function quarantineFile(root,relative,expected){
  const {canonicalRoot,file,stat}=await verifiedAudioFile(root,relative);
  if(expected&&fingerprint(stat)!==expected)throw new Error('Recording changed; review again');
  const quarantine=path.join(canonicalRoot,'.jobbi-quarantine');
  await fs.mkdir(quarantine,{recursive:true,mode:0o700});
  const qstat=await fs.lstat(quarantine);
  if(!qstat.isDirectory()||qstat.isSymbolicLink())throw new Error('Unsafe quarantine directory');
  // Ignore this folder even if the Navidrome hidden-directory default is changed.
  await fs.writeFile(path.join(quarantine,'.ndignore'),'',{flag:'a',mode:0o600});
  const stored=randomUUID()+'-'+path.basename(file);
  const dest=path.join(quarantine,stored);
  const journal=path.join(quarantine,stored+'.json');
  // Write a recovery map before moving; if the move fails, discard the map.
  await fs.writeFile(journal,JSON.stringify({
    original:relative,stored,bytes:Number(stat.size),movedAt:new Date().toISOString()
  },null,2),{flag:'wx',mode:0o600});
  try{await fs.rename(file,dest)}
  catch(e){await fs.unlink(journal).catch(()=>{});throw e}
  return {stored,bytes:Number(stat.size),original:relative};
}

const secret=process.env.MUSIC_QUARANTINE_SECRET||'';
const root=process.env.MUSIC_ROOT||'/music';
const port=Number(process.env.PORT||3137);
export function createStorageServer({root,secret,database,libraryPath='/music'}){
  if(typeof secret!=='string'||secret.length<32)throw new Error('Set a random MUSIC_QUARANTINE_SECRET of at least 32 characters');
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    const reply=(status,value)=>{res.writeHead(status);res.end(JSON.stringify(value))};
    const auth=req.headers['x-jobbi-quarantine-key'];
    const actual=Buffer.from(typeof auth==='string'?auth:'');
    const wanted=Buffer.from(secret);
    if(actual.length!==wanted.length||!timingSafeEqual(actual,wanted))
      return reply(403,{error:'Unauthorized quarantine request'});
    if(req.method==='GET'&&req.url==='/healthz'){
      try{
        await fs.access(root,constants.R_OK|constants.W_OK|constants.X_OK);
        await fs.access(database,constants.R_OK);
        return reply(200,{ok:true});
      }catch{return reply(503,{error:'Recording storage or index unavailable'})}
    }
    if(req.method!=='POST'||!['/inspect','/quarantine','/delete'].includes(req.url))
      return reply(404,{error:'Unknown operation'});
    try{
      let raw='';
      for await(const chunk of req){
        raw+=chunk.toString();
        if(raw.length>5000)throw new Error('Request too large');
      }
      const data=JSON.parse(raw);
      if(req.url==='/inspect')return reply(200,{ok:true,...await inspectRecording(root,database,libraryPath,data.id)});
      const permanent=req.url==='/delete';
      if(data.confirm!==(permanent?'PERMANENT_DELETE':'QUARANTINE'))
        return reply(400,{error:'Explicit removal confirmation missing'});
      const checked=await inspectRecording(root,database,libraryPath,data.id);
      if(data.path!==checked.path||data.fingerprint!==checked.fingerprint)
        return reply(409,{error:'Recording changed; review again'});
      const outcome=permanent?await deleteFile(root,checked.path,checked.fingerprint):
        await quarantineFile(root,checked.path,checked.fingerprint);
      return reply(200,{ok:true,...outcome});
    }catch(e){
      // Do not disclose internal paths to clients.
      const message=e.code==='ENOENT'?'Indexed audio is missing on disk; wait for a library scan':
        ['EACCES','EPERM','EROFS'].includes(e.code)?'Music folder is not writable by the storage worker':
        e.code?'Storage operation failed; check worker permissions and index':
        String(e.message||'Storage operation failed').slice(0,180);
      return reply(400,{error:message});
    }
  });
  server.requestTimeout=10000;
  return server;
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
  createStorageServer({root,secret,database:process.env.NAVIDROME_DB_PATH,libraryPath:process.env.NAVIDROME_LIBRARY_PATH||'/music'}).listen(port,'0.0.0.0');
}

