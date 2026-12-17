import {latestTransferSnapshot} from './import-progress.js';
import {inspectInvidiousRecordings} from './invidious-import.js';
const normalized=p=>typeof p==='string'?p.replace(/\\/g,'/').replace(/^\/+/,'').replace(/^music\//,''):'';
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
  const video=String(path).match(/\[([A-Za-z0-9_-]{11})\]\.mp3$/i)?.[1];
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
