import {latestTransferSnapshot} from './import-progress.js';
import {inspectInvidiousRecordings} from './invidious-import.js';
const normalized=p=>typeof p==='string'?p.replace(/\\/g,'/').replace(/^\/+/,'').replace(/^(?:volume1\/music|music)\//,''):'';
// The worker's /imports mount is Jobbi Imports in the NAS catalog, not arbitrary files named like video IDs.
const videoForPath=path=>normalized(path).match(/^Jobbi Imports\/[^/]*\[([A-Za-z0-9_-]{11})\]\.mp3$/i)?.[1];
export function verifiedTransferOwners(path,jobs,requests){
  const indexed=normalized(path);
  if(!indexed||!indexed.includes('/'))return [];
  const owners=new Set();
  for(const row of jobs){
    const id=row.job_id||row.jobId||row.id||row.downloadId;
    const status=String(row.state||row.status||'').toLowerCase();
    if(!id||!['imported','moved','indexed','in_library','library','completed','complete'].includes(status))continue;
    // An explicit destination is required; peer file names and title metadata are not evidence.
    const dest=normalized(row.libraryPath||row.library_path||row.destinationPath||row.destination_path||row.importedPath||row.imported_path);
    if(!dest||dest!==indexed)continue;
    for(const request of requests)if(request.downloader_job_id===String(id)&&!request.already_on_nas)owners.add(request.requester);
  }
  return [...owners];
}
export async function resolveTrackDownloader({id,path,query,downloader,workerUrl,workerSecret}){
  const cached=await query('SELECT downloader,source FROM track_import_provenance WHERE song_id=$1 AND indexed_path=$2',[id,path]);
  if(cached.rows.length===1)return {downloadedBy:cached.rows[0].downloader,attributionStatus:'verified',source:cached.rows[0].source};
  let owner,source;
  const video=videoForPath(path);
  if(video){
    const request=await query("SELECT DISTINCT requester FROM invidious_imports WHERE video_id=$1 AND status='queued'",[video]);
    if(request.rows.length===1){
      const requester=request.rows[0].requester;
      const proof=await inspectInvidiousRecordings({url:workerUrl,secret:workerSecret,owner:requester,videoIds:[video]});
      if(proof.connected&&proof.items.some(x=>x.videoId===video&&x.present===true&&x.status==='completed')){owner=requester;source='invidious'}
    }
  }
  if(!owner&&downloader){
    const transfers=await latestTransferSnapshot(downloader);
    const ids=transfers.rows.map(r=>r.job_id||r.jobId||r.id||r.downloadId).filter(x=>x!=null).map(String);
    if(transfers.healthy&&ids.length){
      const requests=await query('SELECT requester,downloader_job_id,already_on_nas FROM music_import_requests WHERE downloader_job_id=ANY($1) AND status=\'queued\'',[ids]);
      const owners=verifiedTransferOwners(path,transfers.rows,requests.rows);
      if(owners.length===1){owner=owners[0];source='soulseek'}
    }
  }
  if(!owner)return {downloadedBy:null,attributionStatus:'unverified'};
  await query(`INSERT INTO track_import_provenance(song_id,indexed_path,downloader,source) VALUES($1,$2,$3,$4)
    ON CONFLICT(song_id) DO UPDATE SET indexed_path=EXCLUDED.indexed_path,downloader=EXCLUDED.downloader,source=EXCLUDED.source,verified_at=now()`,[id,path,owner,source]);
  return {downloadedBy:owner,attributionStatus:'verified',source};
}

// Artist pages only need to identify the signed-in listener's verified
// contributions. Inspect in batches (never one worker call per song).
export async function ownArtistContributions({songs,user,query,downloader,workerUrl,workerSecret}){
  const name=user.username.toLowerCase();
  const indexed=songs.filter(t=>typeof t.path==='string'&&t.path&&t.id);
  if(!indexed.length)return new Set();
  const own=new Set();
  const cached=await query('SELECT song_id,indexed_path FROM track_import_provenance WHERE song_id=ANY($1) AND downloader=$2',[indexed.map(t=>t.id),name]);
  for(const row of cached.rows)if(indexed.some(t=>t.id===row.song_id&&t.path===row.indexed_path))own.add(row.song_id);
  const remaining=indexed.filter(t=>!own.has(t.id));
  const videos=[...new Set(remaining.map(t=>videoForPath(t.path)).filter(Boolean))];
  const verified=[];
  if(videos.length){
    const requests=await query("SELECT video_id FROM invidious_imports WHERE requester=$1 AND video_id=ANY($2) AND status='queued'",[name,videos]);
    const submitted=[...new Set(requests.rows.map(r=>r.video_id))];
    if(submitted.length){
      const proof=await inspectInvidiousRecordings({url:workerUrl,secret:workerSecret,owner:name,videoIds:submitted});
      const approved=new Set(proof.items.filter(t=>proof.connected&&t.present&&t.status==='completed').map(t=>t.videoId));
      for(const track of remaining)if(approved.has(videoForPath(track.path)))verified.push({track,source:'invidious'});
    }
  }
  const hasSoulseek=downloader&&(await query("SELECT 1 FROM music_import_requests WHERE requester=$1 AND status='queued' AND downloader_job_id IS NOT NULL AND NOT already_on_nas LIMIT 1",[name])).rows.length>0;
  if(hasSoulseek&&remaining.some(t=>!verified.some(v=>v.track.id===t.id))){
    const snapshot=await latestTransferSnapshot(downloader);
    const ids=snapshot.rows.map(r=>r.job_id||r.jobId||r.id||r.downloadId).filter(x=>x!=null).map(String);
    if(snapshot.healthy&&ids.length){
      const requests=await query("SELECT requester,downloader_job_id,already_on_nas FROM music_import_requests WHERE downloader_job_id=ANY($1) AND status='queued'",[ids]);
      for(const track of remaining){
        if(verified.some(v=>v.track.id===track.id))continue;
        const owners=verifiedTransferOwners(track.path,snapshot.rows,requests.rows);
        if(owners.length===1&&owners[0]===name)verified.push({track,source:'soulseek'});
      }
    }
  }
  if(verified.length){
    const rows=verified.map(v=>({id:v.track.id,path:v.track.path,source:v.source}));
    await query(`INSERT INTO track_import_provenance(song_id,indexed_path,downloader,source)
      SELECT v.id,v.path,$1,v.source FROM jsonb_to_recordset($2::jsonb) AS v(id text,path text,source text)
      ON CONFLICT(song_id) DO NOTHING`,[name,JSON.stringify(rows)]);
    const confirmed=await query('SELECT song_id,indexed_path FROM track_import_provenance WHERE song_id=ANY($1) AND downloader=$2',[rows.map(r=>r.id),name]);
    for(const row of confirmed.rows)if(rows.some(t=>t.id===row.song_id&&t.path===row.indexed_path))own.add(row.song_id);
  }
  return own;
}
