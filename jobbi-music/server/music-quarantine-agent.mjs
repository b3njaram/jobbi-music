/**
 * Optional isolated NAS storage worker. Never exposed on a host port.
 * The Jobbi front end has no /music mount; only this opt-in service can move files.
 * Legacy quarantine is reversible; explicit permanent deletion unlinks a verified audio file.
 */
import http from 'node:http';
import path from 'node:path';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {promises as fs,constants} from 'node:fs';

const AUDIO=/\.(flac|mp3|m4a|aac|alac|ogg|opus|wav|aif|aiff|wma)$/i;
async function verifiedAudioFile(root,relative){
  if(typeof relative!=='string'||relative.length>2000||!relative||
    relative.includes('\0')||relative.includes('\\')||
    path.isAbsolute(relative))throw new Error('Unsafe or missing relative music path');
  const parts=relative.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..'||p==='.jobbi-quarantine'))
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
  const stat=await fs.lstat(file);
  if(!stat.isFile())throw new Error('Recording is not a regular file');
  return {canonicalRoot,file,stat};
}

// No trash folder or recovery copy. Only the verified, explicitly named file.
export async function deleteFile(root,relative){
  const {canonicalRoot,stat}=await verifiedAudioFile(root,relative);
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
    const current=await fs.lstat(candidate);
    if(!current.isFile()||current.isSymbolicLink()||current.dev!==stat.dev||current.ino!==stat.ino)
      throw new Error('Recording changed before deletion; review again');
    await fs.unlink(candidate);
    try{
      await fs.lstat(candidate);
      throw new Error('Recording path still exists after deletion; inspect NAS before retrying');
    }catch(e){if(e.code!=='ENOENT')throw e;}
    return {deleted:true,original:relative,bytes:stat.size};
  }finally{await dir.close();}
}

export async function quarantineFile(root,relative){
  const {canonicalRoot,file,stat}=await verifiedAudioFile(root,relative);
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
    original:relative,stored,bytes:stat.size,movedAt:new Date().toISOString()
  },null,2),{flag:'wx',mode:0o600});
  try{await fs.rename(file,dest)}
  catch(e){await fs.unlink(journal).catch(()=>{});throw e}
  return {stored,bytes:stat.size,original:relative};
}

const secret=process.env.MUSIC_QUARANTINE_SECRET||'';
const root=process.env.MUSIC_ROOT||'/music';
const port=Number(process.env.PORT||3137);
export function createStorageServer({root,secret}){
  if(typeof secret!=='string'||secret.length<32)throw new Error('Set a random MUSIC_QUARANTINE_SECRET of at least 32 characters');
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    const reply=(status,value)=>{res.writeHead(status);res.end(JSON.stringify(value))};
    const auth=req.headers['x-jobbi-quarantine-key'];
    const actual=Buffer.from(typeof auth==='string'?auth:'');
    const wanted=Buffer.from(secret);
    if(actual.length!==wanted.length||!timingSafeEqual(actual,wanted))
      return reply(403,{error:'Unauthorized quarantine request'});
    if(req.method!=='POST'||!['/quarantine','/delete'].includes(req.url))
      return reply(404,{error:'Unknown operation'});
    try{
      let raw='';
      for await(const chunk of req){
        raw+=chunk.toString();
        if(raw.length>5000)throw new Error('Request too large');
      }
      const data=JSON.parse(raw);
      if(req.url==='/delete'){
        if(data.confirm!=='PERMANENT_DELETE')return reply(400,{error:'Permanent deletion confirmation missing'});
        return reply(200,{ok:true,...await deleteFile(root,data.path)});
      }
      if(data.confirm!=='QUARANTINE')return reply(400,{error:'Confirmation missing'});
      const moved=await quarantineFile(root,data.path);
      return reply(200,{ok:true,...moved});
    }catch(e){
      // Do not disclose internal paths to clients.
      return reply(400,{error:String(e.message||'Storage operation failed').slice(0,180)});
    }
  });
  server.requestTimeout=10000;
  return server;
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
  createStorageServer({root,secret}).listen(port,'0.0.0.0');
}
