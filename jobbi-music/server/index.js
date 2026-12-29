import express from 'express';
import helmet from 'helmet';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {buildCollectionPlan,streamCollectionZip} from './collection-download.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchSlskd, slskdConnection } from './slskd.js';
import { nativeAccounts, NativeAdminError, validateNewAccount } from './admin-native.js';
import { subsonicProxy } from './navidrome-proxy.js';
import { normalizeLyrics } from './lyrics-normalize.js';
import { androidLatest } from './android-update.js';
import { createSocialRouter,syncSocialDirectory,updateSharedFavorite } from './social-routes.js';
import { createMusicRequestsRouter } from './music-requests.js';
import {createMusicImportRouter,checkStorageStats} from './music-import.js';
import {createCollectionJobsRouter} from './collection-import-jobs.js';
import {createArtworkRouter} from './artwork.js';
import {transliterateMusic} from './import-reconcile.js';
import {searchInvidious,configuredInvidious,videoIdValid} from './invidious.js';
import {createInvidiousImportRouter} from './invidious-import.js';
import {countIndexedSongs,countAccountRows} from './admin-stats.js';
import {socialQuery} from './social-db.js';
import {resolveTrackDownloader,ownArtistContributions} from './track-provenance.js';
import {collectRemovalImpact,makeRemovalTicket,verifyRemovalTicket,impactForClient} from './removal-impact.js';
import {preparePlaylistRemoval,verifyPlaylistRemoval} from './playlist-removal.js';
import {makeRecommendations,fetchListeningHistory,getCityWeather,recordListen,localHour} from './recommendations.js';
import { promises as fs } from 'node:fs';

const app = express();
const PORT = Number(process.env.PORT || 3131);
const NAVIDROME = (process.env.NAVIDROME_URL || 'http://127.0.0.1:4533').replace(/\/$/, '');
const DOWNLOADER = (process.env.DOWNLOADER_URL || '').replace(/\/$/, '');
const SLSKD = (process.env.SLSKD_URL || '').replace(/\/$/, '');
const SLSKD_KEY = process.env.SLSKD_API_KEY || '';
const MUSIC_QUARANTINE_URL = (process.env.MUSIC_QUARANTINE_URL || '').replace(/\/$/,'');
const MUSIC_QUARANTINE_SECRET = process.env.MUSIC_QUARANTINE_SECRET || '';
const INVIDIOUS_WORKER_URL=(process.env.INVIDIOUS_WORKER_URL||'').replace(/\/$/,'');
const INVIDIOUS_WORKER_SECRET=process.env.INVIDIOUS_WORKER_SECRET||'';
const SECURE_COOKIE = process.env.PUBLIC_HTTPS === 'true';
const ACCOUNT_MANAGEMENT_ENABLED=process.env.ENABLE_ACCOUNT_MANAGEMENT==='true';
const STORAGE_STATS_PATH=process.env.STORAGE_STATS_PATH||'/run/jobbi-stats/storage.json';
const ADMIN_USERS = new Set((process.env.ADMIN_USERS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const sessions = new Map();
const sessionEncryptionKey=crypto.randomBytes(32);
const removalSigningKey=crypto.randomBytes(32);
const removalLocks=new Set();
const removalRates=new Map();
const sealPassword=plain=>{const iv=crypto.randomBytes(12);const cipher=crypto.createCipheriv('aes-256-gcm',sessionEncryptionKey,iv);const bytes=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url');};
const unsealPassword=value=>{const bytes=Buffer.from(value,'base64url');const dec=crypto.createDecipheriv('aes-256-gcm',sessionEncryptionKey,bytes.subarray(0,12));dec.setAuthTag(bytes.subarray(12,28));return Buffer.concat([dec.update(bytes.subarray(28)),dec.final()]).toString('utf8');};
const MAX_SESSIONS = 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const ACTION_WINDOW_MS = 10 * 60 * 1000;
const actionLimits = new Map();
const attempts = new Map();
const ttl = 12 * 60 * 60 * 1000;
const cookieName = 'jobbi_session';

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { useDefaults: true, directives: { upgradeInsecureRequests: SECURE_COOKIE ? [] : null, 'default-src': ["'self'"], 'img-src': ["'self'", 'data:'], 'media-src': ["'self'", 'blob:'], 'connect-src': ["'self'"], 'style-src': ["'self'", "'unsafe-inline'"], 'script-src': ["'self'"] } } }));
const standardJSON=express.json({limit:'64kb'});
const collectionUploadJSON=express.json({limit:'16mb'});
app.use('/api',(req,res,next)=>
  (req.path==='/collection-jobs'&&req.method==='POST'
    ?collectionUploadJSON:standardJSON)(req,res,next));
app.use('/api', (_, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map(kv => { const i=kv.indexOf('='); return i < 0 ? [] : [kv.slice(0,i).trim(), kv.slice(i+1).trim()]; }).filter(a=>a.length === 2));
const cookieOptions = { httpOnly: true, secure: SECURE_COOKIE, sameSite: 'strict', path: '/', maxAge: ttl };
const sess = req => {
  const token=cookies(req)[cookieName];
  const item=token&&sessions.get(token);
  if(!item||item.expires<Date.now()){if(token)sessions.delete(token);return null;}
  try{return {...item,password:unsealPassword(item.sealedPassword)};}
  catch{if(token)sessions.delete(token);return null;}
};
const mustAuth = (req, res, next) => { req.user = sess(req); if (!req.user) return res.status(401).json({error:'Please sign in'}); next(); };
// Only active, authenticated sessions can drive background jobs. Nothing
// sensitive is stored in PostgreSQL; jobs survive restarts and resume once
// their owner signs in again.
const activeCollectionSession=owner=>{
  for(const [token,session] of sessions){
    if(session.username.toLowerCase()===owner.toLowerCase()&&
       session.expires>Date.now())return {token,csrf:session.csrfToken};
  }
  return null;
};
const mustAdmin = async (req, res, next) => {
  if (!req.user?.admin || !ADMIN_USERS.has(req.user.username.toLowerCase())) return res.status(403).json({error:'Administrator access required'});
  try {
    const data=await subsonic(req.user,'getUser',{username:req.user.username});
    if(data.user?.adminRole!==true){req.user.admin=false;return res.status(403).json({error:'Administrator privileges are no longer active'});}
    next();
  } catch {return res.status(503).json({error:'Cannot verify administrator permissions with the music server'});}
};
const mustBeLimited = (req,res,next) => { const key = req.user.username.toLowerCase(); const now = Date.now(); const prev = actionLimits.get(key) || {count:0,start:now}; if(now-prev.start > ACTION_WINDOW_MS){ prev.count=0; prev.start=now; } prev.count++; actionLimits.set(key,prev); if(prev.count > 30) return res.status(429).json({error:'Too many music discovery requests; try again shortly'}); next(); };
const validId = x => typeof x === 'string' && x.length > 0 && x.length <= 150;
const validName = x => typeof x === 'string' && x.trim().length >= 1 && x.trim().length <= 100;
const saltAuth = (user) => { const s = crypto.randomBytes(8).toString('hex'); return {u:user.username, t:crypto.createHash('md5').update(user.password + s).digest('hex'),s,v:'1.16.1',c:'JobbiMusic',f:'json'}; };
const subsonicUrl = (user, name, params={}) => { const url = new URL(`${NAVIDROME}/rest/${name}.view`); Object.entries({...saltAuth(user), ...params}).forEach(([k,v])=>url.searchParams.set(k,String(v))); return url; };
const safeError = (e) => console.error('Request failed:', e?.message || e);
async function subsonic(user, name, params={}) {
  const response = await fetch(subsonicUrl(user,name,params), {signal:AbortSignal.timeout(14000)});
  if (!response.ok) throw new Error(`Music server returned ${response.status}`);
  const data = (await response.json())['subsonic-response'];
  if (!data || data.status !== 'ok') {const error=new Error(data?.error?.message || 'Navidrome request failed');error.subsonicCode=Number(data?.error?.code);throw error;}
  return data;
}
const route = handler => async (req,res) => {try { await handler(req,res); } catch(err) { safeError(err); if(!res.headersSent) res.status(502).json({error:'The music service is temporarily unavailable. Please retry.'}); }};

// Defense-in-depth: reject cross-origin requests and require per-session
// CSRF tokens for all state-changing authenticated API requests.
app.use('/api',(req,res,next)=>{
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const origin=req.headers.origin;
  if(origin){
    try{if(new URL(origin).host!==req.headers.host)return res.status(403).json({error:'Cross-origin request denied'});}
    catch{return res.status(403).json({error:'Invalid request origin'});}
  }
  if(req.path==='/login')return next();
  const user=sess(req);
  if(!user)return res.status(401).json({error:'Please sign in'});
  const submitted=req.get('x-csrf-token')||'';
  if(!submitted||!crypto.timingSafeEqual(Buffer.from(submitted.padEnd(80,' ').slice(0,80)),Buffer.from(user.csrfToken.padEnd(80,' ').slice(0,80)))||submitted!==user.csrfToken){
    return res.status(403).json({error:'Security token missing or expired; sign in again'});
  }
  next();
});

app.post('/api/login', route(async(req,res)=> {
  const ip = req.ip || 'unknown';
  const entry = attempts.get(ip) || {n:0,start:Date.now()};
  if(Date.now()-entry.start > LOGIN_WINDOW_MS){entry.n=0; entry.start=Date.now();}
  if(entry.n >= 10) return res.status(429).json({error:'Too many attempts. Please try again later.'});
  const {username,password} = req.body || {};
  if(typeof username!=='string' || typeof password!=='string' || !username.trim() || password.length>256 || username.length>120) return res.status(400).json({error:'Enter your Navidrome username and password'});
  const user={username:username.trim(),password};
  try {await subsonic(user,'ping');} catch {entry.n++; attempts.set(ip,entry); return res.status(401).json({error:'Invalid credentials or Navidrome unavailable'});}
  attempts.delete(ip);
  const token=crypto.randomBytes(32).toString('base64url');
  let admin=false;
  if(ADMIN_USERS.has(user.username.toLowerCase())){
    try { const detail=await subsonic(user,'getUser',{username:user.username});admin=detail.user?.adminRole===true; }
    catch { /* Fail closed: never give admin access without proof of role. */ }
  }
  const session={username:user.username,admin,csrfToken:crypto.randomBytes(32).toString('base64url'),sealedPassword:sealPassword(password),expires:Date.now()+ttl};
  if(sessions.size>=MAX_SESSIONS){const oldest=sessions.keys().next().value;if(oldest)sessions.delete(oldest);}
  sessions.set(token,session);
  res.cookie(cookieName,token,cookieOptions);
  res.json({username:session.username,admin:session.admin,csrfToken:session.csrfToken});
  if(admin)void syncSocialDirectory(user,subsonic).catch(()=>{});
}));
app.post('/api/logout', (req,res)=> {const token=cookies(req)[cookieName]; if(token)sessions.delete(token);res.clearCookie(cookieName,{path:'/',secure:SECURE_COOKIE,sameSite:'strict'});res.json({ok:true});});
app.get('/api/session', (req,res)=>{const user=sess(req);res.json(user?{username:user.username,admin:user.admin,csrfToken:user.csrfToken}:null);});
app.get('/api/status',(req,res)=>res.json({ok:true,service:'Jobbi Music'}));
app.get('/api/android/latest',route(async(req,res)=>{res.setHeader('Cache-Control','public, max-age=1800');res.json(await androidLatest());}));
// Keep legacy Subsonic clients working if the public hostname is moved to Jobbi Music.
// This pass-through is fixed-origin, does not expose native admin endpoints,
// and Navidrome authenticates each client independently.
app.use('/rest',subsonicProxy(NAVIDROME));

app.get('/api/home',mustAuth,route(async(req,res)=>{
  const endpoints=[['recent','getAlbumList2',{type:'newest',size:16}],['featured','getAlbumList2',{type:'random',size:12}],['played','getAlbumList2',{type:'frequent',size:12}],['songs','getRandomSongs',{size:30}],['playlists','getPlaylists',{}]];
  const entries=await Promise.all(endpoints.map(async([key,name,params])=> { try { const d=await subsonic(req.user,name,params); return [key, key==='songs' ? (d.randomSongs?.song||[]) : key==='playlists' ? (d.playlists?.playlist||[]) : (d.albumList2?.album||[])]; } catch { return [key,[]]; } }));
  res.json(Object.fromEntries(entries));
}));
app.get('/api/search',mustAuth,route(async(req,res)=>{
  const q=String(req.query.q||'').slice(0,150).trim();
  if(!q)return res.json({artist:[],album:[],song:[]});
  const params={artistCount:15,albumCount:25,songCount:40};
  const primary=await subsonic(req.user,'search3',{...params,query:q});
  const found=primary.searchResult3||{artist:[],album:[],song:[]};
  // A Cyrillic search may be for music tagged with Latin transliteration
  // (e.g. Кино / Kino, Группа крови / Gruppa Krovi).
  const latin=transliterateMusic(q);
  if((found.artist?.length||0)+(found.album?.length||0)+(found.song?.length||0)===0 &&
    latin!==q.toLowerCase()&&latin.length>=2){
    try{
      const alt=await subsonic(req.user,'search3',{...params,query:latin});
      return res.json(alt.searchResult3||found);
    }catch{ /* preserve the first search result */ }
  }
  res.json(found);
}));

app.get('/api/library/albums',mustAuth,route(async(req,res)=>{
  const offset=Math.max(0,Math.min(1000000,Math.trunc(Number(req.query.offset)||0)));
  const size=Math.max(10,Math.min(100,Math.trunc(Number(req.query.size)||36)));
  const data=await subsonic(req.user,'getAlbumList2',{type:'alphabeticalByName',size,offset});
  res.json({albums:data.albumList2?.album||[],offset,size});
}));
app.get('/api/library/artists',mustAuth,route(async(req,res)=>{
  const data=await subsonic(req.user,'getArtists');
  const artists=(data.artists?.index||[]).flatMap(g=>g.artist||[]);
  res.json({artists,count:artists.length});
}));
app.get('/api/albums/:id',mustAuth,route(async(req,res)=>{const d=await subsonic(req.user,'getAlbum',{id:req.params.id});res.json(d.album||null);}));
// Two-phase, privacy-aware removal for ALL signed-in listeners. Never trust
// client-side confirmation or claims that a shared track has no references.
async function resolveRemovalRecording(id){
  let response;
  try{response=await fetch(MUSIC_QUARANTINE_URL+'/inspect',{
    method:'POST',headers:{'Content-Type':'application/json','X-Jobbi-Quarantine-Key':MUSIC_QUARANTINE_SECRET},
    body:JSON.stringify({id}),signal:AbortSignal.timeout(9000)
  })}catch{throw new Error('Music storage worker is unavailable')}
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok!==true||typeof data.path!=='string'||!data.path||
    !/^[a-f0-9]{64}$/.test(data.fingerprint||''))
    throw new Error('Recording storage check failed: '+String(data.error||'Update the storage worker').slice(0,160));
  return {path:data.path,fingerprint:data.fingerprint};
}
async function inspectRemoval(user,id){
  return collectRemovalImpact({user,id,subsonic,socialQuery,resolveRecording:resolveRemovalRecording});
}
app.get('/api/songs/:id/removal-impact',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid song ID'});
  if(!MUSIC_QUARANTINE_URL || MUSIC_QUARANTINE_SECRET.length<32)
    return res.status(503).json({error:'Shared music removal is unavailable until the NAS quarantine worker is enabled.'});
  let impact;
  try{impact=await inspectRemoval(req.user,req.params.id)}
  catch(e){return res.status(503).json({error:'Could not review recording and playlist usage. No audio was removed. '+String(e.message||'').slice(0,160)})}
  try{Object.assign(impact,await resolveTrackDownloader({id:req.params.id,path:impact.path,query:socialQuery,downloader:DOWNLOADER,workerUrl:INVIDIOUS_WORKER_URL,workerSecret:INVIDIOUS_WORKER_SECRET}))}catch{impact.attributionStatus='unverified'}
  const action=req.query.mode==='delete'?'delete':'quarantine';
  res.json(impactForClient(impact,makeRemovalTicket({
    username:req.user.username,id:req.params.id,signature:impact.signature,action
  },removalSigningKey),action));
}));
const sharedRemoval=action=>route(async(req,res)=>{
  const permanent=action==='delete';
  const id=req.params.id;
  if(!validId(id))return res.status(400).json({error:'Invalid song ID'});
  if(req.body?.confirm!==(permanent?'PERMANENT_DELETE_FROM_SHARED_LIBRARY':'REMOVE_FROM_SHARED_LIBRARY')||
    typeof req.body?.ticket!=='string')
    return res.status(400).json({error:'Preview playlist impact and explicitly confirm removal first.'});
  if(!MUSIC_QUARANTINE_URL || MUSIC_QUARANTINE_SECRET.length<32)
    return res.status(503).json({error:'NAS quarantine worker is not enabled.'});
  const key=req.user.username.toLowerCase(),now=Date.now();
  const state=removalRates.get(key);
  const rate=state&&now-state.start<24*60*60*1000?state:{start:now,count:0};
  if(rate.count>=20)return res.status(429).json({error:'Daily removal limit reached (20 recordings).'});
  if(removalLocks.has(id))return res.status(409).json({error:'Another removal of this recording is already being processed.'});
  removalLocks.add(id);
  try{
    let impact;
    try{impact=await inspectRemoval(req.user,id)}
    catch(e){return res.status(503).json({error:'Recording or playlist references could not be rechecked. Recording left untouched. '+String(e.message||'').slice(0,160)})}
    if(!verifyRemovalTicket(req.body.ticket,{
      username:req.user.username,id,signature:impact.signature,action
    },removalSigningKey)){
      return res.status(409).json({error:'Playlist references changed or confirmation expired. Review the updated warning before trying again.'});
    }
    const upstream=await fetch(MUSIC_QUARANTINE_URL+'/'+action,{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Jobbi-Quarantine-Key':MUSIC_QUARANTINE_SECRET},
      body:JSON.stringify({id,path:impact.path,fingerprint:impact.fingerprint,confirm:permanent?'PERMANENT_DELETE':'QUARANTINE'}),
      signal:AbortSignal.timeout(9000)
    }).catch(()=>null);
    if(!upstream)return res.status(503).json({error:'NAS storage worker did not respond. Outcome unknown; check the recording on NAS before retrying.'});
    const outcome=await upstream.json().catch(()=>({}));
    if(!upstream.ok)return res.status(409).json({error:'NAS storage operation refused: '+String(outcome.error||'Worker may need updating').slice(0,140)});
    if(outcome.ok!==true||outcome.original!==impact.path||
       (permanent?outcome.deleted!==true:typeof outcome.stored!=='string'||!outcome.stored)){
      return res.status(502).json({error:'NAS storage worker returned an unverified result. Inspect the NAS before retrying.'});
    }
    rate.count++;removalRates.set(key,rate);
    let scanRequested=false;
    try{await subsonic(req.user,'startScan');scanRequested=true}catch{}
    res.setHeader('Cache-Control','private, no-store');
    res.json({...(permanent?{deleted:true}:{quarantined:true}),id,scanRequested,indexingPending:true,
      playlistEntriesUnchanged:true,
      message:(permanent?'NAS audio file permanently deleted. ':'NAS audio file moved to recoverable quarantine. ')+(scanRequested?
        'Navidrome rescan requested.':'Navidrome will refresh on its configured automatic scan schedule; an administrator can also scan now.')+
        ' Playlist and Favorites entries may still display until Navidrome refreshes its index. The app did not delete playlist entries.'});
  }finally{removalLocks.delete(id)}
});
app.post('/api/songs/:id/quarantine',mustAuth,sharedRemoval('quarantine'));
app.post('/api/songs/:id/delete',mustAuth,sharedRemoval('delete'));
// Legacy administrator endpoint retains reversible quarantine.
// A separate opt-in worker owns the writable mount. Normal listeners have no access.
app.post('/api/admin/songs/:id/quarantine',mustAuth,mustAdmin,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid song identifier'});
  if(req.body?.confirm!=='QUARANTINE')
    return res.status(400).json({error:'Confirm removal from NAS storage before proceeding'});
  if(!MUSIC_QUARANTINE_URL || MUSIC_QUARANTINE_SECRET.length<32)
    return res.status(503).json({error:'NAS file quarantine is not enabled. Configure the isolated Jobbi quarantine worker on the NAS.'});
  const {song}=await subsonic(req.user,'getSong',{id:req.params.id});
  if(song?.id!==req.params.id)
    return res.status(409).json({error:'Navidrome has no verified recording with this ID.'});
  let recording;
  try{recording=await resolveRemovalRecording(song.id)}
  catch(e){return res.status(409).json({error:String(e.message).slice(0,220)})}
  let response;
  try{
    response=await fetch(MUSIC_QUARANTINE_URL+'/quarantine',{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Jobbi-Quarantine-Key':MUSIC_QUARANTINE_SECRET},
      body:JSON.stringify({id:song.id,...recording,confirm:'QUARANTINE'}),
      signal:AbortSignal.timeout(9000)
    });
  }catch{
    return res.status(503).json({error:'NAS quarantine worker is unreachable. No file removed; check its container and permissions.'});
  }
  const outcome=await response.json().catch(()=>({}));
  if(!response.ok)return res.status(409).json({error:'NAS quarantine failed: '+String(outcome.error||'Check NAS folder permissions').slice(0,180)});
  if(outcome.ok!==true||outcome.original!==recording.path||!outcome.stored)
    return res.status(502).json({error:'Unverified quarantine response; inspect the NAS journal before retrying.'});
  // The hidden quarantine directory is outside the active music index on most
  // installations. Indexing is separate so a move is not misreported as indexed.
  let scanRequested=false;
  try{await subsonic(req.user,'startScan');scanRequested=true;}catch{}
  res.json({quarantined:true,id:song.id,title:song.title,
    message:'Recording moved to protected NAS quarantine. '+(scanRequested?'Navidrome scan requested.':'Trigger a Navidrome rescan to update library views.'),
    scanRequested});
}));
app.get('/api/songs/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid song'});
  const data=await subsonic(req.user,'getSong',{id:req.params.id});
  if(!data.song)return res.status(404).json({error:'Song not in your library'});
  res.json(data.song);
}));

app.get('/api/artists/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid artist'});
  const d=await subsonic(req.user,'getArtist',{id:req.params.id});
  const artist=d.artist;
  if(!artist)return res.status(404).json({error:'Artist not found'});
  const all=artist.album||[];
  const offset=Math.max(0,Math.min(all.length,Number.parseInt(req.query.offset,10)||0));
  const albums=all.slice(offset,offset+12);
  const groups=[];
  // Get real Navidrome album tracks rather than approximate search results.
  for(let i=0;i<albums.length;i+=6){
    const batch=await Promise.all(albums.slice(i,i+6).map(async album=>{
      try{
        const result=await subsonic(req.user,'getAlbum',{id:album.id});
        return (result.album?.song||[]).map(song=>({...song,albumId:song.albumId||album.id,
          artistId:song.artistId||artist.id}));
      }catch{throw new Error('Artist album tracks unavailable; retry this page')}
    }));
    groups.push(...batch);
  }
  const tracks=groups.flat();
  // Attribution failure never hides the artist's music or invents an owner.
  let own=new Set();
  try{own=await Promise.race([ownArtistContributions({songs:tracks,user:req.user,query:socialQuery,downloader:DOWNLOADER,workerUrl:INVIDIOUS_WORKER_URL,workerSecret:INVIDIOUS_WORKER_SECRET}),new Promise(resolve=>{const timer=setTimeout(()=>resolve(new Set()),2500);timer.unref()})])}catch{}
  res.json({...artist,song:tracks.map(t=>({...t,...(own.has(t.id)?{downloadedByYou:true}:{})})),nextOffset:offset+albums.length<all.length?offset+albums.length:null});
}));
app.get('/api/playlists/:id',mustAuth,route(async(req,res)=>{const d=await subsonic(req.user,'getPlaylist',{id:req.params.id});res.json(d.playlist||null);}));
app.get('/api/starred',mustAuth,route(async(req,res)=>{const d=await subsonic(req.user,'getStarred2');res.json(d.starred2||{});}));
app.post('/api/star',mustAuth,route(async(req,res)=>{const {id,starred}=req.body ||{};if(!validId(id)||typeof starred!=='boolean')return res.status(400).json({error:'Invalid favorite request'});await subsonic(req.user,starred?'star':'unstar',{id});try{await updateSharedFavorite(req.user,subsonic,id,starred)}catch{}res.json({ok:true});}));
// Both the web and native Android players submit ONE completed-play event.
// Navidrome remains the authoritative scrobble receiver. Jobbi additionally
// records a minimal private event to support date-window recommendations.
app.post('/api/scrobble',mustAuth,route(async(req,res)=>{
  const {id}=req.body||{};
  if(!validId(id))return res.status(400).json({error:'Invalid song ID'});
  await subsonic(req.user,'scrobble',{id,submission:true});
  let trackingSaved=false;
  try{
    const response=await subsonic(req.user,'getSong',{id});
    const song=response.song;
    if(song?.id===id){
      const offset=req.body?.timezoneOffsetMinutes;
      const hour=localHour(offset);
      await recordListen({user:req.user.username,track:song,query:socialQuery,hour,
        source:req.body?.source==='android'?'android':'web'});
      trackingSaved=true;
    }
  }catch(err){
    // Never break playback history on Navidrome if Jobbi statistics are offline.
    console.warn('Private listening statistic unavailable:',err?.code||err?.name||'unknown');
  }
  res.json({ok:true,trackingSaved});
}));

// Read-only, per-user sections. No global listening history is exposed.
app.get('/api/recommendations',mustAuth,route(async(req,res)=>{
  const offset=Number(req.query.timezoneOffsetMinutes);
  const hour=localHour(offset);
  const city=typeof req.query.city==='string'?req.query.city.trim().slice(0,80):'';
  let history=[],trackingAvailable=true,weather=null,weatherError='';
  const [rows,random,stars,newest]=await Promise.allSettled([
    fetchListeningHistory(req.user.username,socialQuery),
    subsonic(req.user,'getRandomSongs',{size:160}),
    subsonic(req.user,'getStarred2'),
    subsonic(req.user,'getAlbumList2',{type:'newest',size:8})
  ]);
  if(rows.status==='fulfilled')history=rows.value;
  else trackingAvailable=false;
  const randomSongs=random.status==='fulfilled'?(random.value.randomSongs?.song||[]):[];
  const favorites=stars.status==='fulfilled'?(stars.value.starred2?.song||[]):[];
  const newestAlbums=newest.status==='fulfilled'?(newest.value.albumList2?.album||[]):[];
  const newSongs=[];
  // Limit Navidrome album queries. Newly added albums can have multiple songs.
  const albumResults=await Promise.allSettled(newestAlbums.slice(0,8).map(album=>
    subsonic(req.user,'getAlbum',{id:album.id})));
  for(const result of albumResults){
    if(result.status==='fulfilled')newSongs.push(...(result.value.album?.song||[]));
  }
  if(city){
    try{weather=await getCityWeather(city)}
    catch(err){weatherError=String(err.message||'Weather unavailable').slice(0,140)}
  }
  const result=makeRecommendations({history,random:randomSongs,
    starred:Array.isArray(favorites)?favorites.slice(0,500):[],recent:newSongs,hour,weather});
  res.json({...result,trackingAvailable,weatherError});
}));
app.get('/api/lyrics/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid song'});
  let structured=null,legacy=null;
  try {const d=await subsonic(req.user,'getLyricsBySongId',{id:req.params.id});structured=d.lyricsList||{};}catch{}
  // Older Navidrome installations may only have the legacy getLyrics endpoint.
  if(!structured?.structuredLyrics?.some(group=>group.line?.length)){
    try {const d=await subsonic(req.user,'getSong',{id:req.params.id});
      const artist=String(d.song?.artist||'').slice(0,200);
      const title=String(d.song?.title||'').slice(0,200);
      if(artist&&title){const fallback=await subsonic(req.user,'getLyrics',{artist,title});legacy=fallback.lyrics||null;}
    }catch{}
  }
  res.json(normalizeLyrics(structured,legacy));
}));
async function binaryProxy(req,res,name){
  const quality=['original','balanced','saver'].includes(req.query.quality)?req.query.quality:'balanced';
  const streamSettings=quality==='original'?{format:'raw'}:quality==='saver'?{format:'mp3',maxBitRate:128}:{format:'mp3',maxBitRate:320};
  // OpenSubsonic transcodeOffset: an uncached transcoded MP3 may not honor
  // Range. Restarting the stream from this *time* is the server-supported
  // alternative used by the Android native player. Reject unsafe offsets.
  const requestOffset=req.query.timeOffset;
  let streamOffset={};
  if(name==='stream'&&requestOffset!==undefined){
    const encoded=String(requestOffset);
    if(!/^(0|[1-9][0-9]{0,5})$/.test(encoded)||Number(encoded)>86400)
      return res.status(400).json({error:'Time offset must be whole seconds from 0 to 86400.'});
    streamOffset={timeOffset:Number(encoded)};
  }
  const url=subsonicUrl(req.user,name,{id:req.params.id,
    ...(name==='stream'?{...streamSettings,...streamOffset}:{})});
  const headers={'Accept-Encoding':'identity'};if(req.headers.range)headers.Range=req.headers.range;
  if(req.headers['if-range'])headers['If-Range']=req.headers['if-range'];
  // A fixed 120-second abort would truncate longer songs. Limit only the initial connection.
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const connectTimeout = setTimeout(() => controller.abort(), 20000);
  let upstream;
  try { upstream = await fetch(url, {headers,signal:controller.signal}); }
  finally { clearTimeout(connectTimeout); }
  if(!upstream.ok) return res.status(upstream.status).end();
  res.status(upstream.status);
  for(const k of ['content-type','content-length','content-range','accept-ranges','cache-control']){const val=upstream.headers.get(k);if(val)res.setHeader(k,val);}
  // Navidrome was issuing 429s from repeated artwork requests. Cache private
  // images per user's cookie while retaining the authenticated proxy.
  if(name==='getCoverArt'){res.setHeader('Cache-Control','private, max-age=3600');res.setHeader('Vary','Cookie');}
  if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),res);else res.end();
}
app.get('/api/cover/:id',mustAuth,route(async(req,res)=>binaryProxy(req,res,'getCoverArt')));
app.get('/api/stream/:id',mustAuth,route(async(req,res)=>binaryProxy(req,res,'stream')));
// Browser download: streamed original files in a ZIP, not a JSON playlist export.
// Uses existing authenticated Navidrome permissions and no public NAS mounts.
app.get('/api/download/collection',mustAuth,route(async(req,res)=>{
  const scope=String(req.query.scope||'');
  const id=typeof req.query.playlistId==='string'?req.query.playlistId:'';
  let plan;
  try{plan=await buildCollectionPlan(req.user,{scope,playlistId:id},subsonic)}
  catch(e){return res.status(400).json({error:String(e.message||'Could not load collection').slice(0,180)})}
  streamCollectionZip({
    res,user:req.user,plan,
    fetchAudio:async(user,songId,signal)=>{
      // download.view returns the raw recording instead of a transcode.
      return fetch(subsonicUrl(user,'download',{id:songId}),{signal,redirect:'error'});
    }
  });
}));
// Android DownloadManager keeps background downloads in a device-private folder.
app.get('/api/download/song/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid song ID'});
  // A download never changes files on the NAS.
  const upstream=await fetch(subsonicUrl(req.user,'download',{id:req.params.id}),{
    signal:AbortSignal.timeout(180000),redirect:'error'});
  if(!upstream.ok||!upstream.body)return res.status(502).json({error:'Recording unavailable for download.'});
  res.status(200).set('Content-Type',upstream.headers.get('content-type')||'application/octet-stream');
  const len=upstream.headers.get('content-length');
  if(len&&/^\d+$/.test(len))res.setHeader('Content-Length',len);
  res.setHeader('Content-Disposition','attachment');
  res.setHeader('Cache-Control','private, no-store');
  await pipeline(Readable.fromWeb(upstream.body),res);
}));


// Existing downloader is intentionally only accessible via authenticated, admin-only server routes.
// Its /api/search JSON contract has not yet been inspected. This transparently returns its JSON
// so the UI can display results; no download/import action is exposed in this safe starter.
app.use('/api/invidious',createInvidiousImportRouter({mustAuth,
  url:INVIDIOUS_WORKER_URL,secret:INVIDIOUS_WORKER_SECRET,statsFile:STORAGE_STATS_PATH}));
app.get('/api/invidious/search',mustAuth,route(async(req,res)=>{
  const query=String(req.query.q||'').trim().slice(0,150);
  if(query.length<2)return res.status(400).json({error:'Enter at least 2 characters to search'});
  const result=await searchInvidious(query);
  res.json(result);
}));
app.get('/api/invidious/thumbnail/:id',mustAuth,route(async(req,res)=>{
  const id=req.params.id;
  if(!videoIdValid(id))return res.status(400).end();
  for(const origin of configuredInvidious()){
    try{
      const response=await fetch(origin+'/vi/'+id+'/mqdefault.jpg',{
        redirect:'error',signal:AbortSignal.timeout(4500)
      });
      const size=Number(response.headers.get('content-length')||0);
      if(!response.ok||size>1500000||!response.headers.get('content-type')?.startsWith('image/'))continue;
      const bytes=Buffer.from(await response.arrayBuffer());
      if(bytes.length>1500000)continue;
      res.setHeader('Content-Type','image/jpeg');
      res.setHeader('Cache-Control','private, max-age=3600');
      return res.send(bytes);
    }catch{}
  }
  res.status(404).end();
}));
app.get('/api/soulseek/health',mustAuth,mustAdmin,route(async(req,res)=>{
  if(!DOWNLOADER)return res.status(503).json({error:'Downloader is not configured'});
  const r=await fetch(`${DOWNLOADER}/api/health`,{signal:AbortSignal.timeout(6000)});
  res.status(r.status).json(await r.json());
}));
app.get('/api/soulseek/status',mustAuth,route(async(req,res)=>{
  if(SLSKD&&SLSKD_KEY){
    try {
      const connection=await slskdConnection({url:SLSKD,key:SLSKD_KEY});
      return res.json({mode:'slskd',configured:true,...connection});
    } catch(err) {
      return res.json({mode:'slskd',configured:true,serverConnected:false,
        message:err.message||'Unable to reach slskd'});
    }
  }
  return res.json({mode:'legacy',configured:Boolean(DOWNLOADER),serverConnected:null,
    message:DOWNLOADER?'Using custom downloader search. Direct slskd search is not configured; empty results may not reflect the full peer network.':'Configure slskd access to search the Soulseek network.'});
}));
app.post('/api/soulseek/search',mustAuth,route(async(req,res)=>{
  const query=String(req.body?.query||'').trim().slice(0,150);
  if(query.length<2)return res.status(400).json({error:'Enter at least 2 characters to search'});
  if(SLSKD&&SLSKD_KEY){
    try{
      const result=await searchSlskd({url:SLSKD,key:SLSKD_KEY,query});
      return res.json(result);
    }catch(err){
      console.warn('slskd search failed:',err?.message);
      return res.status(502).json({error:'Soulseek search failed: '+String(err?.message||'Unknown error').slice(0,200)});
    }
  }
  if(!DOWNLOADER)return res.status(503).json({error:'Soulseek is not configured. Set SLSKD_URL and SLSKD_API_KEY on your NAS.'});
  // Compatibility mode for the existing custom Python downloader.
  const upstream=await fetch(`${DOWNLOADER}/api/search`,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query}),signal:AbortSignal.timeout(25000)
  });
  if(!upstream.ok)return res.status(502).json({error:'Custom downloader search returned HTTP '+upstream.status});
  const raw=await upstream.text();
  if(raw.length>1_000_000)return res.status(502).json({error:'Downloader response was too large'});
  let parsed;
  try{parsed=JSON.parse(raw)}catch{return res.status(502).json({error:'Custom downloader did not return JSON'})}
  const empty=Array.isArray(parsed)?parsed.length===0:
    !parsed||Array.isArray(parsed.results)&&parsed.results.length===0;
  res.json({source:'legacy',results:Array.isArray(parsed)?parsed:parsed?.results||parsed,
    message:empty?'Your custom downloader returned no results. For full Soulseek results, configure direct slskd search in the NAS environment.':''});
}));

/** Playlist actions use Navidrome's supported Subsonic endpoints.
 * Navidrome checks playlist ownership for updates and deletions.
 */
app.get('/api/playlists',mustAuth,route(async(req,res)=>{
  const data = await subsonic(req.user,'getPlaylists');
  res.json(data.playlists?.playlist || []);
}));
app.post('/api/playlists',mustAuth,route(async(req,res)=>{
  const name=req.body?.name;
  if(!validName(name)) return res.status(400).json({error:'Playlist name must be 1–100 characters'});
  const data=await subsonic(req.user,'createPlaylist',{name:name.trim()});
  res.status(201).json({playlist:data.playlist||null});
}));
app.patch('/api/playlists/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid playlist'});
  const {name,addSongId,removeIndex,expectedSongId,public:publicVisibility}=req.body||{};
  const changes={playlistId:req.params.id};
  if(name!==undefined){if(!validName(name))return res.status(400).json({error:'Invalid playlist name'});changes.name=name.trim();}
  if(publicVisibility!==undefined){if(typeof publicVisibility!=='boolean')return res.status(400).json({error:'Visibility must be public or private'});changes.public=publicVisibility;}
  if(addSongId!==undefined){if(!validId(addSongId))return res.status(400).json({error:'Invalid song'});changes.songIdToAdd=addSongId;}
  if(removeIndex!==undefined){if(!Number.isInteger(removeIndex)||removeIndex<0)return res.status(400).json({error:'Invalid song position'});changes.songIndexToRemove=removeIndex;}
  if(expectedSongId!==undefined&&(!validId(expectedSongId)||removeIndex===undefined))
    return res.status(400).json({error:'Expected song ID is only valid for playlist entry removal'});
  if(Object.keys(changes).length===1)return res.status(400).json({error:'No playlist changes supplied'});
  // Verify the real playlist occurrence BEFORE applying a removal, never trust
  // stale client indices (or a server that silently ignores a request).
  let removal=null;
  let addition=null;
  if(addSongId!==undefined&&removeIndex===undefined){
    const before=await subsonic(req.user,'getPlaylist',{id:req.params.id});
    addition={
      songId:addSongId,
      beforeCount:(before.playlist?.entry||[]).filter(song=>song.id===addSongId).length
    };
  }
  if(removeIndex!==undefined){
    const current=await subsonic(req.user,'getPlaylist',{id:req.params.id});
    try{removal=preparePlaylistRemoval(current.playlist,removeIndex,expectedSongId)}
    catch(error){return res.status(error.status||409).json({error:error.message})}
  }
  // Navidrome lets listeners read public playlists but only their owners may
  // edit them through the Subsonic API. Make this failure actionable in clients.
  if(publicVisibility!==undefined){
    const existing=await subsonic(req.user,'getPlaylist',{id:req.params.id});
    const owner=existing.playlist?.owner;
    if(typeof owner==='string'&&owner.trim()&&
      owner.trim().toLowerCase()!==req.user.username.toLowerCase()){
      return res.status(403).json({error:'Only the playlist owner ('+owner+') can change its visibility.'});
    }
    if(existing.playlist?.public===publicVisibility && Object.keys(changes).length===2)
      return res.json({playlist:existing.playlist});
  }
  try{
    await subsonic(req.user,'updatePlaylist',changes);
  }catch(err){
    if(publicVisibility!==undefined&&/owner|permission|not allowed|unauthorized|forbidden|access denied/i.test(String(err?.message))){
      return res.status(403).json({error:'Only the playlist owner can change its visibility.'});
    }
    throw err;
  }
  const updated=await subsonic(req.user,'getPlaylist',{id:req.params.id});
  if(publicVisibility!==undefined && (!updated.playlist||
    updated.playlist.public!==publicVisibility)){
    return res.status(502).json({error:'The music server did not confirm the visibility change. Please retry.'});
  }
  if(addition&&
    (updated.playlist?.entry||[]).filter(song=>song.id===addition.songId).length
        <=addition.beforeCount){
    return res.status(409).json({error:
      'Navidrome did not confirm that the song was added to the playlist. Refresh the playlist and retry.'});
  }
  if(removal&&!verifyPlaylistRemoval(removal,updated.playlist)){
    return res.status(409).json({error:
      'Navidrome did not confirm removal of the requested playlist entry. Refresh the playlist before trying again; the request may have changed the playlist.'});
  }
  res.setHeader('Cache-Control','private, no-store');
  res.json({playlist:updated.playlist||null,
    ...(removal?{removedEntry:{id:removal.id,title:removal.title},verified:true}: {}),
    ...(addition?{addedSongId:addition.songId,verified:true}: {})});
}));
app.post('/api/playlists/:id/favorite-all',mustAuth,mustBeLimited,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid playlist'});
  // The caller's Navidrome account must be allowed to read every selected
  // song; never take arbitrary song IDs or a different owner's credentials.
  const result=await subsonic(req.user,'getPlaylist',{id:req.params.id});
  const all=result.playlist?.entry||[];
  if(all.length>250)return res.status(400).json({error:'Favorite all supports up to 250 tracks per playlist'});
  const previous=await subsonic(req.user,'getStarred2');
  const existing=new Set((previous.starred2?.song||[]).map(song=>song.id));
  const ids=[...new Set(all.map(song=>song.id).filter(id=>validId(id)&&!existing.has(id)))];
  let added=0,failed=0;
  const succeeded=new Set(all.map(song=>song.id).filter(id=>existing.has(id)));
  // Small batches avoid triggering Navidrome's per-user rate limits.
  for(let i=0;i<ids.length;i+=3){
    const slice=ids.slice(i,i+3);
    const outcomes=await Promise.allSettled(slice.map(id=>subsonic(req.user,'star',{id})));
    outcomes.forEach((outcome,index)=>{
      if(outcome.status==='fulfilled'){added++;succeeded.add(slice[index])}
      else failed++;
    });
  }
  res.json({added,skipped:all.length-ids.length,failed,ids:[...succeeded]});
}));
app.delete('/api/playlists/:id',mustAuth,route(async(req,res)=>{
  if(!validId(req.params.id))return res.status(400).json({error:'Invalid playlist'});
  // A successful upstream command alone is not proof the playlist disappeared.
  // Read it back, otherwise Android/iOS can falsely report "deleted".
  await subsonic(req.user,'deletePlaylist',{id:req.params.id});
  let verified=false;
  for(let attempt=0;attempt<3;attempt++){
    const current=await subsonic(req.user,'getPlaylists');
    const raw=current.playlists?.playlist;
    const entries=Array.isArray(raw)?raw:raw?[raw]:[];
    if(!entries.some(item=>item?.id===req.params.id)){verified=true;break;}
    if(attempt<2)await new Promise(resolve=>setTimeout(resolve,150));
  }
  if(!verified)return res.status(409).json({
    error:'Navidrome acknowledged deletion but the playlist still exists. Refresh your library and retry.'
  });
  res.json({ok:true,verified:true});
}));


/** Administrative operations are available only to verified Navidrome admins
 * explicitly allowlisted by ADMIN_USERS. Never mount Docker's socket in this app.
 */
// Cached by authenticated admin (short TTL): count the complete Navidrome
// index, not a random/newest sample. If pagination is incomplete, report null.
const indexedStatsCache=new Map();
async function indexedStats(user){
  const key=user.username.toLowerCase(),cached=indexedStatsCache.get(key);
  if(cached&&Date.now()-cached.at<2*60*1000)return cached.promise;
  const promise=countIndexedSongs(subsonic,user).catch(err=>{
    console.warn('Navidrome indexed-track census unavailable:',err?.message);
    return {indexedSongs:null,indexedAlbums:null,complete:false,
      indexedSongsSource:'Navidrome indexed census temporarily unavailable'};
  });
  indexedStatsCache.set(key,{at:Date.now(),promise});
  return promise;
}
app.get('/api/admin/overview',mustAuth,mustAdmin,route(async(req,res)=>{
  let storage={status:'unavailable',reason:'Storage agent has not provided a snapshot yet'};
  try{
    const raw=await fs.readFile(STORAGE_STATS_PATH,'utf8');
    const obj=JSON.parse(raw);
    if(['ready','unavailable'].includes(obj.status))storage=obj;
  }catch{}
  // Prefer the same native accounts source as /api/admin/accounts.
  // Subsonic getUsers is a supported read-only fallback.
  let usersCount=null,usersCountSource='unavailable';
  if(ACCOUNT_MANAGEMENT_ENABLED){
    try{
      const accounts=await nativeAccounts(NAVIDROME,req.user,{action:'list'});
      usersCount=countAccountRows(accounts);
      if(usersCount!==null)usersCountSource='Navidrome native accounts';
    }catch(e){console.warn('Native account count unavailable:',e?.message);}
  }
  if(usersCount===null){
    try{
      const data=await subsonic(req.user,'getUsers');
      const rows=data.users?.user;
      if(Array.isArray(rows)||rows&&typeof rows==='object'){
        usersCount=Array.isArray(rows)?rows.length:1;
        usersCountSource='Navidrome Subsonic getUsers';
      }
    }catch(e){console.warn('Subsonic user census unavailable:',e?.message);}
  }
  const index=await indexedStats(req.user);
  res.json({storage,usersCount,usersCountSource,...index,
    physicalAudioFiles:storage.status==='ready'?storage.files:null,
    accountManagementEnabled:ACCOUNT_MANAGEMENT_ENABLED,
    directSearchConfigured:Boolean(SLSKD&&SLSKD_KEY),
    httpsOnlyCookies:SECURE_COOKIE,
    statsNote:'Indexed songs count Navidrome tracks across all album pages; NAS audio files count files on disk. These totals can differ while scanning or because of duplicates/unindexed files.'});
}));
app.get('/api/admin/accounts',mustAuth,mustAdmin,route(async(req,res)=>{
  if(ACCOUNT_MANAGEMENT_ENABLED){
    try{
      const data=await nativeAccounts(NAVIDROME,req.user,{action:'list'});
      const arr=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:Array.isArray(data?.users)?data.users:null;
      if(arr) return res.json({users:arr.map(u=>({id:String(u.id||u.userName||u.username),username:String(u.userName||u.username||''),name:String(u.name||''),isAdmin:u.isAdmin===true,email:String(u.email||'')})),readOnly:false});
    }catch(e){safeError(e);}
  }
  const data=await subsonic(req.user,'getUsers');
  const users=(data.users?.user||[]).map(u=>({id:String(u.username),username:String(u.username),name:String(u.name||''),isAdmin:u.adminRole===true,email:''}));
  res.json({users,readOnly:true,message:ACCOUNT_MANAGEMENT_ENABLED?'Navidrome native user-management API is not compatible with this server version.':'Enable account management after validating the native Navidrome API on your NAS.'});
}));
app.post('/api/admin/accounts',mustAuth,mustAdmin,mustBeLimited,route(async(req,res)=>{
  if(!ACCOUNT_MANAGEMENT_ENABLED)return res.status(503).json({error:'Account creation is disabled until the Navidrome API is verified'});
  try{
    const payload=validateNewAccount(req.body);
    await nativeAccounts(NAVIDROME,req.user,{action:'create',payload:req.body});
    res.status(201).json({created:true,username:payload.userName,role:'listener'});
    void syncSocialDirectory(req.user,subsonic).catch(()=>{});
  }catch(err){
    if(err instanceof NativeAdminError)return res.status([400,401,403,409].includes(err.status)?err.status:502).json({error:err.message});
    throw err;
  }
}));
app.delete('/api/admin/accounts/:id',mustAuth,mustAdmin,mustBeLimited,route(async(req,res)=>{
  if(!ACCOUNT_MANAGEMENT_ENABLED)return res.status(503).json({error:'Account deletion is disabled'});
  if(req.query.confirm!=='delete')return res.status(400).json({error:'Deletion must be explicitly confirmed'});
  const data=await nativeAccounts(NAVIDROME,req.user,{action:'list'});
  const entries=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:[];
  const target=entries.find(u=>String(u.id)===req.params.id);
  if(!target)return res.status(404).json({error:'User not found'});
  if(target.isAdmin===true||target.userName===req.user.username)return res.status(403).json({error:'Administrative accounts cannot be deleted from this interface'});
  await nativeAccounts(NAVIDROME,req.user,{action:'delete',id:req.params.id});
  res.json({deleted:true});
  void syncSocialDirectory(req.user,subsonic).catch(()=>{});
}));

// Social features reuse Navidrome's authenticated session but store sharing and
// friendship relationships in an isolated, persistent private PostgreSQL database.
app.post('/api/social/directory/refresh',mustAuth,mustAdmin,route(async(req,res)=>{await syncSocialDirectory(req.user,subsonic);res.json({ok:true});}));
app.use('/api/social',createSocialRouter({mustAuth,subsonic}));
app.use('/api/artwork',createArtworkRouter({mustAuth,subsonic}));
app.use('/api/music-requests',createMusicRequestsRouter({mustAuth,mustAdmin,downloader:DOWNLOADER}));
app.use('/api/music-imports',createMusicImportRouter({
  mustAuth,downloader:DOWNLOADER,statsFile:STORAGE_STATS_PATH,subsonic
}));
const collectionJobs=createCollectionJobsRouter({
  mustAuth,getSession:activeCollectionSession,port:PORT,downloader:DOWNLOADER,
  invidiousWorkerUrl:INVIDIOUS_WORKER_URL,
  invidiousWorkerSecret:INVIDIOUS_WORKER_SECRET
});
app.use('/api/collection-jobs',collectionJobs.router);

// Available to the designated music admin only. No direct browser access to
// downloader/slskd. This uses the existing /api/downloads route read-only.
app.get('/api/soulseek/downloads',mustAuth,mustAdmin,route(async(req,res)=>{
  if(!DOWNLOADER)return res.status(503).json({error:'Downloader is not configured'});
  const upstream=await fetch(`${DOWNLOADER}/api/downloads`,{signal:AbortSignal.timeout(10000)});
  if(!upstream.ok)return res.status(502).json({error:'Unable to retrieve transfer status'});
  const raw=await upstream.text();
  if(raw.length>300000)return res.status(502).json({error:'Transfer response was too large'});
  try {res.json(JSON.parse(raw));} catch {res.status(502).json({error:'Invalid downloader response'});}
}));

/** Queue an explicitly selected, authorized audio transfer through the NAS's
 * existing custom downloader. That service remains responsible for moving
 * complete files and tagging/indexing them; this app never writes to /music.
 */
app.post('/api/soulseek/download',mustAuth,mustAdmin,mustBeLimited,route(async(req,res)=>{
  if(!DOWNLOADER)return res.status(503).json({error:'Downloader is not configured'});
  const {username,filename,size,artist,title}=req.body||{};
  if(typeof username!=='string'||!username.trim()||username.length>100||
     typeof filename!=='string'||filename.length>900||
     typeof artist!=='string'||!artist.trim()||artist.length>180||
     typeof title!=='string'||!title.trim()||title.length>180||
     !Number.isSafeInteger(size)||size<1024||size>2147483648)
    return res.status(400).json({error:'Select a valid audio file, peer, artist, and title'});
  if(!/\.(mp3|flac|m4a|aac|ogg|opus|wav|aiff|alac)$/i.test(filename.trim()) ||
     filename.split(/[\\/]/).some(part=>part==='..'))
    return res.status(400).json({error:'Only supported audio files may be added'});
  const upstream=await fetch(`${DOWNLOADER}/api/download`,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:username.trim(),filename,size,artist:artist.trim(),title:title.trim()}),
    signal:AbortSignal.timeout(16000)
  });
  const raw=await upstream.text();
  if(raw.length>30000)return res.status(502).json({error:'Downloader sent an oversized response'});
  let data;
  try{data=JSON.parse(raw)}catch{return res.status(502).json({error:'Downloader returned an unexpected response'});}
  if(!upstream.ok) return res.status(upstream.status>=400&&upstream.status<500?upstream.status:502).json({
    error:typeof data.error==='string'?data.error.slice(0,250):'Downloader rejected the request'
  });
  res.status(202).json({queued:true,details:data});
}));
// Scan status comes from Navidrome itself, not a guessed progress animation.
// Count is Navidrome's processed-item count, NOT total songs added to Favorites.
app.get('/api/library/scan-status',mustAuth,mustAdmin,route(async(req,res)=>{
  const response=await subsonic(req.user,'getScanStatus');
  const raw=response.scanStatus;
  if(!raw || typeof raw.scanning!=='boolean')
    return res.status(502).json({error:'Navidrome did not return a valid scan status'});
  const numeric=value=>value==null||!Number.isFinite(Number(value))?
    null:Math.max(0,Math.trunc(Number(value)));
  const lastScan=typeof raw.lastScan==='string'&&Number.isFinite(Date.parse(raw.lastScan))?
    raw.lastScan:null;
  // Current Navidrome provides time.Duration as integer nanoseconds.
  // Convert to seconds here so clients never have to guess its unit.
  const durationNs=raw.elapsedTime==null?null:Number(raw.elapsedTime);
  const elapsedSeconds=durationNs!==null&&Number.isFinite(durationNs)&&durationNs>=0?
    Math.floor(durationNs/1_000_000_000):null;
  const scanType=['quick','full','selective'].includes(raw.scanType)?
    raw.scanType:null;
  const scanError=typeof raw.error==='string'&&raw.error.trim()?
    raw.error.trim().slice(0,240):null;
  res.setHeader('Cache-Control','private, no-store');
  res.json({scanStatus:{
    scanning:raw.scanning,
    count:numeric(raw.count),
    folderCount:numeric(raw.folderCount),
    elapsedSeconds,
    scanType,
    error:scanError,
    lastScan
  },checkedAt:new Date().toISOString()});
}));
app.post('/api/library/scan',mustAuth,mustAdmin,mustBeLimited,route(async(req,res)=>{
  const result=await subsonic(req.user,'startScan');
  res.setHeader('Cache-Control','private, no-store');
  res.json({ok:true,scanStatus:result.scanStatus||null,
    requestedAt:new Date().toISOString()});
}));

const staticDir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../dist');
app.use('/assets',express.static(path.join(staticDir,'assets'),{index:false,immutable:true,maxAge:'1y',fallthrough:false}));
// Serve the actual browser userscript instead of the SPA HTML fallback.
// No provider credentials or account authorization are needed for this public script.
app.get('/tools/jobbi-collection-export.user.js',(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.type('text/javascript; charset=utf-8');
  res.sendFile(path.join(staticDir,'tools','jobbi-collection-export.user.js'),err=>{
    if(err){
      console.error('Browser exporter file missing from deployment:',err.message);
      if(!res.headersSent)res.status(503).type('text/plain').send('Collection exporter not deployed; update Jobbi Music.');
    }
  });
});
app.get('*',(req,res)=>{res.setHeader('Cache-Control','no-store');res.sendFile(path.join(staticDir,'index.html'));});
setInterval(()=>{const now=Date.now();for(const [key,item] of sessions)if(item.expires<now)sessions.delete(key);for(const[key,item]of attempts)if(now-item.start>LOGIN_WINDOW_MS)attempts.delete(key);for(const[key,item]of actionLimits)if(now-item.start>ACTION_WINDOW_MS)actionLimits.delete(key);},60000).unref();
// Data minimization: rankings need 30 days, never keep granular listener
// history indefinitely. A small periodic batch keeps NAS database IO light.
setInterval(()=>{
  socialQuery(`DELETE FROM jobbi_listens WHERE id IN
    (SELECT id FROM jobbi_listens WHERE played_at < now()-interval '90 days'
     ORDER BY played_at LIMIT 2000)`).catch(()=>{});
},12*60*60*1000).unref();
app.listen(PORT,'0.0.0.0',()=>{
  console.log(`Jobbi Music listening on port ${PORT}`);
  collectionJobs.start();
});

