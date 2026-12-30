import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MoreHorizontal, Album, ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, Clock3, FileUp, Disc3, Heart, Home, Library, ListMusic, LoaderCircle, LogOut, Maximize2, Music2, Pause, Play, Plus, Repeat2, Search, Settings2, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Volume2, VolumeX, Waves, X, Mic2, Radio, RefreshCw, Headphones, HardDrive, UsersRound, Trash2 } from 'lucide-react';
import './style.css';
import {LanguageProvider,useLanguage,LanguageToggle} from './i18n.jsx';
import SocialSpace from './SocialSpace.jsx';
import NowPlaying from './NowPlaying.jsx';
import PlaylistTools from './PlaylistTools.jsx';
import PlaylistTransfer from './PlaylistTransfer.jsx';
import {preferredDuration,cappedPosition,progressPercent,endedTooEarly,listenThresholdSeconds} from './player-math.js';
import {restoreStream,expectedEnd} from './player-recovery.js';
import './nowplaying.css';
import './web-appearance.css';
import './listening-workspace.css';
import feishinSidebar from './vendor/feishin/sidebar-item.module.css';
import feishinCard from './vendor/feishin/item-card.module.css';
import feishinPlayer from './vendor/feishin/playerbar.module.css';
import './vendor/feishin/feishin-adapter.css';
import WebAppearance from './WebAppearance.jsx';
import EqualizerPanel from './EqualizerPanel.jsx';
import {createEQGraph,readEQ,normalizeEQ,EQ_KEY} from './equalizer.js';
import {matchesCollectionSong} from './collection-search.js';
import {readWebAppearance,saveWebAppearance,applyWebAppearance} from './web-appearance.js';
import {reviewDeletions,executeDeletions,pruneQueue,shuffleSongs} from './library-actions.js';
import {prepareImageUpload} from './image-upload.js';
import {enqueueNext,enqueueLast,reorderUpcoming,removeUpcoming,clearUpcoming,nextQueueIndex} from './play-queue.js';

let currentCsrfToken='';
const api = async (url, opts={}) => {
  const method=(opts.method||'GET').toUpperCase();
  const headers={'Content-Type':'application/json',...(opts.headers||{})};
  if(method!=='GET'&&method!=='HEAD'&&currentCsrfToken)headers['X-CSRF-Token']=currentCsrfToken;
  const res = await fetch(url, {credentials:'same-origin', ...opts, headers});
  const data = await res.json().catch(()=>({}));
  if(!res.ok){
    const error=new Error(data.error || `Request failed (${res.status})`);
    error.status=res.status;
    error.retryAfterSeconds=Math.min(600,Math.max(0,
      Number(res.headers.get('Retry-After'))||Number(data.retryAfterSeconds)||0));
    throw error;
  }
  if((url==='/api/session'||url==='/api/login')&&data?.csrfToken)currentCsrfToken=data.csrfToken;
  if(url==='/api/logout')currentCsrfToken='';
  return data;
};
const post = (url,payload) => api(url,{method:'POST',body:JSON.stringify(payload)});

// The Android bridge is injected only on the configured trusted server origin.
// Normal browsers do not get the native offline buttons.
const isNativeAndroid=()=>typeof window!=='undefined'&&typeof window.JobbiAndroid?.postMessage==='function';
if(isNativeAndroid())document.documentElement.classList.add('native-android');
else document.title='JobbiSoft Music';
const nativeCommand=(type,extra={})=>{
  if(!isNativeAndroid())return false;
  window.JobbiAndroid.postMessage(JSON.stringify({type,...extra}));
  return true;
};

const covers = item => item?.coverArt || item?.id;
const coverUrl = item => covers(item) ? `/api/cover/${encodeURIComponent(covers(item))}` : '';
const duration = seconds => {const x=Number(seconds),s=Math.max(0,Math.floor(Number.isFinite(x)?x:0));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
const greeting = () => {const h=new Date().getHours();return h<12?'Good morning':h<18?'Good afternoon':'Good evening'};

function Art({item, size='normal', className='', round=false}) {
  const [failed,setFailed] = useState(false);
  useEffect(()=>setFailed(false),[item?.id,item?.coverArt]);
  return <div className={`art ${size} ${round?'round':''} ${className}`}>
    {coverUrl(item) && !failed ? <img src={coverUrl(item)} alt="" loading="lazy" onError={()=>setFailed(true)}/> : <div className="art-fallback"><Disc3 size={size==='tiny'?18:38} strokeWidth={1.1}/></div>}
  </div>;
}
function PlaylistMosaic({songs}){
  const covers=songs.slice(0,4);
  return <div className={'playlist-mosaic '+(covers.length<4?'single':'')} aria-hidden="true">
    {(covers.length<4?covers.slice(0,1):covers).map((song,i)=><Art item={song} key={song.id+':'+i}/>)}
  </div>;
}
function Login({onLogin}) {
  const {trUi}=useLanguage();
  const [username,setUsername]=useState(''); const [password,setPassword]=useState(''); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  async function submit(e){e.preventDefault();setBusy(true);setError('');try{const user=await post('/api/login',{username,password});onLogin(user);}catch(err){setError(err.message);}finally{setBusy(false)}}
  return <div className={isNativeAndroid()?"login-page":"login-page web-login"}><div className="login-orb orb-one"/><div className="login-orb orb-two"/>
    <header className="login-head">{isNativeAndroid()?<><div className="brand-symbol"><Waves size={21}/></div><strong>jobbi<span>music</span></strong></>:<WebJobbiSoftBrand/>}{isNativeAndroid()&&<span className="private-tag">{trUi("YOUR PRIVATE MUSIC SPACE")}</span>}<LanguageToggle/></header>
    <main className="login-layout"><div className="login-promo"><div className="eyebrow"><Sparkles size={14}/> {trUi("THE MUSIC EXPERIENCE, REIMAGINED")}</div><h1>{trUi("Your music.")}<br/><em>{trUi("Beautifully")}</em>{trUi(" yours.")}</h1><p>{trUi("Every album, every memory, every favorite song. One gorgeous place to listen.")}</p><div className="login-disc"><div className="disc-center"><Music2 size={30}/></div></div></div>
    <form className="login-card" onSubmit={submit}><div className="login-icon"><Headphones size={25}/></div><h2>{trUi("Welcome back")}</h2><p>{trUi("Sign in using your existing Navidrome account.")}</p><label>{trUi("Username")}<input autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} placeholder={trUi("Your username")} required/></label><label>{trUi("Password")}<input autoComplete="current-password" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder={trUi("Your password")} required/></label>{error&&<div className="error-note">{trUi(error)}</div>}<button className="primary wide" disabled={busy} type="submit">{busy?<LoaderCircle className="spin" size={18}/>:<Play size={17} fill="currentColor"/>} {trUi("Sign in to Jobbi Music")}</button>{isNativeAndroid()&&<small>{trUi("Secure connection to your personal music library.")}</small>}</form></main>
  </div>;
}
const navs=[{id:'home',label:'Listen Now',icon:Home},{id:'search',label:'Discover',icon:Search},{id:'library',label:'Your Library',icon:Library},{id:'social',label:'Community',icon:UsersRound}];
function WebJobbiSoftBrand() {
  return <span className="web-jobbisoft-brand"><span className="brand-symbol jobbisoft-mark" aria-hidden="true">J</span><span className="jobbisoft-wordmark"><strong>JobbiSoft</strong><small>Music</small></span></span>;
}

function Sidebar({page,setPage,user,logout,playlists}) {
  const {trUi}=useLanguage();
  return <aside className="sidebar"><button className="brand" onClick={()=>setPage({id:'home'})}>{isNativeAndroid()?<><span className="brand-symbol"><Waves size={19}/></span><span>jobbi<span className="brand-soft">music</span></span></>:<WebJobbiSoftBrand/>}</button>
    <div className="sidebar-section"><span className="sidebar-heading">{trUi("DISCOVER")}</span>{navs.map(n=><button key={n.id} onClick={()=>setPage({id:n.id})} className={`nav-item ${page.id===n.id?'active':''} ${isNativeAndroid()?'':feishinSidebar.link+' '+feishinSidebar.item+' '+(page.id===n.id?feishinSidebar.active:'')}`}><n.icon size={19} strokeWidth={1.8}/><span>{trUi(n.label)}</span></button>)}</div>
    <div className="sidebar-section library-sidebar"><span className="sidebar-heading">{trUi("YOUR COLLECTION")}</span><button className={`nav-item ${page.id==='favorites'?'active':''}`} onClick={()=>setPage({id:'favorites'})}><Heart size={19} strokeWidth={1.8}/> {trUi("Favorites")}</button><button className="nav-item" onClick={()=>setPage({id:'library'})}><ListMusic size={19} strokeWidth={1.8}/> {trUi("Playlists")}</button><button className={`nav-item ${page.id==='transfer'?'active':''}`} onClick={()=>setPage({id:'transfer'})}><FileUp size={19}/> {trUi("Import music")}</button>{!isNativeAndroid()&&<span className="sidebar-heading playlist-heading">{trUi("Playlists")}</span>}<div className="sidebar-playlists">{(playlists||[]).slice(0,10).map(p=><button key={p.id} className={!isNativeAndroid()&&page.id==='playlist'&&page.idValue===p.id?'selected-playlist':undefined} onClick={()=>setPage({id:'playlist',idValue:p.id})}>{!isNativeAndroid()&&<Art item={p} size="tiny"/>}<span>{p.name}{!isNativeAndroid()&&p.songCount!==undefined&&<small>{p.songCount} {trUi("tracks")}</small>}</span></button>)}</div></div>
    <div className="sidebar-section"><span className="sidebar-heading">{trUi("ACCOUNT")}</span>
      {user.admin&&<button className={`nav-item ${page.id==='admin'?'active':''}`} onClick={()=>setPage({id:'admin'})}><Settings2 size={19}/> {trUi("Admin console")}</button>}
      <button className={`nav-item ${page.id==='settings'?'active':''}`} onClick={()=>setPage({id:'settings'})}><SlidersHorizontal size={19}/> {trUi("Settings")}</button>
    </div>
    <div className="sidebar-bottom"><div className="user-avatar">{(user.username||'?').slice(0,1).toUpperCase()}</div><div className="account-name"><strong>{user.username}</strong><span>{trUi("Personal library")}</span></div><button className="icon-button" onClick={logout} title={trUi("Sign out")}><LogOut size={18}/></button></div>
  </aside>;
}
function AlbumCard({item,onClick,subtitle}) {
  const web=!isNativeAndroid();
  const title=<strong title={item.name||item.title} className={web?feishinCard.row+' '+feishinCard.bold:undefined}>{item.name||item.title||'Untitled'}</strong>;
  const artist=<span title={subtitle||item.artist} className={web?feishinCard.row+' '+feishinCard.muted:undefined}>{subtitle||item.artist||'Unknown artist'}</span>;
  return <button className={'album-card '+(web?feishinCard.container+' '+feishinCard.poster:'')} onClick={()=>onClick(item)}><div className={'album-art-wrap '+(web?feishinCard['image-container']:'')}><Art item={item}/><span className="album-play"><Play size={19} fill="currentColor"/></span></div>{web?<div className={feishinCard['detail-container']}>{title}{artist}</div>:<>{title}{artist}</>}</button>;
}
function AlbumRow({items,title,tagline,onClick,action}) {
  const {trUi}=useLanguage();
  if(!items?.length)return null;
  return <section className="shelf"><div className="shelf-title"><div><h2>{title}</h2>{tagline&&<p>{tagline}</p>}</div>{action&&<span className="section-kicker">{action}</span>}</div><div className="album-grid">{items.map((x,i)=><AlbumCard key={x.id || i} item={x} onClick={onClick}/>)}</div></section>;
}
function SongList({songs,onPlay,currentTrack,starred,onFavorite,onAdd,onRemove,onSave,onArtist,onAlbum,
  onQueueNext,onQueueLast,head=true,selectionKey='songs',onBulkAction=null,onDeleteRecording=null}) {
  const {trUi}=useLanguage();
  const [busy,setBusy]=useState('');
  const [selecting,setSelecting]=useState(false),[selected,setSelected]=useState(new Set());
  const hold=useRef(null),held=useRef(false);
  useEffect(()=>{setSelecting(false);setSelected(new Set());},[selectionKey]);
  const rows=songs||[];
  const choose=index=>{setSelecting(true);setSelected(old=>{
    const next=new Set(old);next.has(index)?next.delete(index):next.add(index);return next;
  })};
  const chosen=[...selected].sort((a,b)=>a-b).map(i=>rows[i]).filter(Boolean);
  const act=async action=>{
    if(!chosen.length||!onBulkAction)return;
    try{
      await onBulkAction(action,chosen);
      if(!['copy','move'].includes(action)){setSelected(new Set());setSelecting(false)}
    }catch{/* The parent displays the actionable API error. */}
  };
  return <div className="track-list">
    {onBulkAction&&<div className="selection-toolbar">
      <button type="button" className="ghost-button" onClick={()=>{setSelecting(v=>!v);setSelected(new Set())}}>{trUi(selecting?"Done selecting":"Select songs")}</button>
      {selecting&&<><span>{selected.size} {trUi("of")} {rows.length} {trUi("selected")}</span>
      <button type="button" onClick={()=>setSelected(new Set(rows.map((_,i)=>i)))}>{trUi("Select all")}</button>
      <button type="button" onClick={()=>setSelected(new Set())}>{trUi("Clear")}</button>
      <button type="button" disabled={!chosen.length||!!busy} onClick={()=>act('favorite')}>{trUi("Add to Favorites")}</button>
      <button type="button" disabled={!chosen.length||!!busy} onClick={()=>act('copy')}>{trUi("Add to playlist")}</button>
      {onRemove&&<><button type="button" disabled={!chosen.length||!!busy} onClick={()=>act('move')}>{trUi("Move to playlist")}</button>
        <button type="button" disabled={!chosen.length||!!busy} onClick={()=>act('remove')}>{trUi("Remove from playlist")}</button></>}
      {!onRemove&&selectionKey==='favorites'&&<button type="button" disabled={!chosen.length||!!busy} onClick={()=>act('unfavorite')}>{trUi("Remove from Favorites")}</button>}
      {onDeleteRecording&&<button type="button" disabled={!chosen.length||chosen.length>20||!!busy} onClick={()=>act('delete-recording')}>{trUi("Delete recordings permanently")}</button>}
      </>}
    </div>}
    {head&&<div className="track-header"><span>#</span><span>{trUi("TITLE")}</span><span>{trUi("ALBUM")}</span><span className="track-time"><Clock3 size={15}/></span></div>}
    {rows.map((song,index)=><div className={`track-row ${currentTrack?.id===song.id?'is-playing':''} ${selected.has(index)?'track-selected':''}`}
      key={song.id+'|'+(song._playlistIndex??index)}
      onContextMenu={event=>{if(!onBulkAction)return;event.preventDefault();choose(index)}}
      onTouchStart={()=>{if(!onBulkAction)return;held.current=false;clearTimeout(hold.current);hold.current=setTimeout(()=>{held.current=true;choose(index)},520)}}
      onTouchEnd={()=>clearTimeout(hold.current)}
      onTouchMove={()=>clearTimeout(hold.current)}
      onTouchCancel={()=>clearTimeout(hold.current)}
      onClick={event=>{
        if(held.current){held.current=false;return}
        const clicked=event.target;
        if(clicked instanceof Element&&clicked.closest('.track-selection, input[type="checkbox"]'))return;
        if(onBulkAction&&(selecting||event.ctrlKey||event.metaKey||event.shiftKey)){
          if(clicked instanceof Element&&clicked.closest('button,a,input,select,textarea'))return;
          choose(index);return;
        }
        if(clicked instanceof Element&&clicked.closest('.track-actions,button,a,input,select,textarea'))return;
        onPlay(rows,index);
      }}>
      {selecting?<label className="track-selection"><input type="checkbox" aria-label={'Select '+(song.title||song.name||'song')} checked={selected.has(index)}
        onChange={()=>choose(index)}/></label>:
      <button className="track-number" aria-label={'Play '+(song.title||song.name||'track')} onClick={()=>onPlay(rows,index)}>
        {currentTrack?.id===song.id ? <Waves size={16}/>:<><span className="track-index">{index+1}</span><Play size={14} className="row-play" fill="currentColor"/></>}</button>}
      <div className="track-main"><button className="track-art-click" aria-label={'Play '+(song.title||song.name)} onClick={event=>{
        if(held.current){held.current=false;event.stopPropagation();return}
        selecting?choose(index):onPlay(rows,index)
      }}><Art item={song} size="tiny"/></button><span className="track-meta"><button className="track-song-title" onClick={event=>{
        if(held.current){held.current=false;event.stopPropagation();return}
        selecting?choose(index):onPlay(rows,index)
      }}>{song.title||song.name}</button><button className="track-artist-link" title={'More songs by '+(song.artist||'this artist')} onClick={event=>{
        if(held.current){held.current=false;event.stopPropagation();return}
        onArtist?.(song)
      }}>{song.artist||'Unknown artist'}</button></span></div>
      <span className="track-album">{song.album&&<button className="track-album-link" title={'View '+song.album+' album'} onClick={()=>onAlbum?.(song)}>{song.album}</button>}</span>
      {!selecting&&<div className="track-actions"><button className={`icon-button ${starred?.has(song.id)?'hearted':''}`}
        type="button" aria-label={(starred?.has(song.id)?'Remove favorite ':'Favorite ')+(song.title||song.name||'track')}
        aria-pressed={Boolean(starred?.has(song.id))}
        title={starred?.has(song.id)?'Remove favorite':'Favorite'}
        disabled={busy===song.id}
        onClick={async event=>{event.stopPropagation();setBusy(song.id);try{await onFavorite(song)}catch{}finally{setBusy('')}}}>
        <Heart size={15} fill={starred?.has(song.id)?'currentColor':'none'}/></button>
        {onAdd&&<button type="button" className="icon-button" aria-label={'Add '+(song.title||song.name||'track')+' to playlist'} title={trUi("Add to playlist")} onClick={event=>{event.stopPropagation();onAdd(song)}}><Plus size={16}/></button>}
        {onQueueNext&&onQueueLast&&<details className="track-queue-menu" onClick={e=>e.stopPropagation()}>
          <summary aria-label={'Queue options for '+(song.title||song.name||'track')} title={trUi("Playback options")}><MoreHorizontal size={17}/></summary>
          <div className="track-queue-menu-content" role="group" aria-label={'Queue '+(song.title||song.name||'track')}>
            <button type="button" onClick={e=>{onQueueNext(song);e.currentTarget.closest('details').open=false}}>{trUi("Play next")}</button>
            <button type="button" onClick={e=>{onQueueLast(song);e.currentTarget.closest('details').open=false}}>{trUi("Add to queue")}</button>
          </div>
        </details>}
        {onDeleteRecording&&<button type="button" className="icon-button" aria-label={trUi('Delete recording')+': '+(song.title||song.name||'track')} title={trUi("Delete recording permanently from shared NAS")} onClick={event=>{event.stopPropagation();onDeleteRecording(song)}}><Trash2 size={16}/></button>}
        {onSave&&<button className="icon-button" title={trUi("Save on Android for offline playback")} onClick={()=>onSave(song)}><ArrowDownToLine size={16}/></button>}
        {onRemove&&<button className="icon-button" title={trUi("Remove from playlist")} onClick={()=>onRemove(index,song)}><X size={16}/></button>}
        <span>{duration(song.duration)}</span></div>}
    </div>)}
  </div>;
}
const extractRemote = data => {
  const found=[], visited=new Set();
  const walk=(node,peer='',depth=0)=>{
    if(depth>8||found.length>=120||!node||typeof node!=='object'||visited.has(node))return;
    visited.add(node);
    if(Array.isArray(node)){node.forEach(x=>walk(x,peer,depth+1));return;}
    const username=(typeof node.username==='string'&&node.username)||(typeof node.user==='string'&&node.user)||(typeof node.peer==='string'&&node.peer)||peer;
    const filename=node.filename||node.fileName;
    if(typeof filename==='string'){found.push({...node,filename,username});return;}
    for(const value of Object.values(node))if(value&&typeof value==='object')walk(value,username,depth+1);
  };
  walk(data);return found;
};
function scanClockDuration(seconds) {
  const total=Math.max(0,Math.floor(Number(seconds)||0));
  const hours=Math.floor(total/3600);
  const minutes=Math.floor((total%3600)/60);
  const secs=total%60;
  return hours>0
    ? hours+':'+String(minutes).padStart(2,'0')+':'+String(secs).padStart(2,'0')
    : minutes+':'+String(secs).padStart(2,'0');
}

function useNavidromeScanProgress(enabled) {
  const [status,setStatus]=useState(null);
  const [checkedAt,setCheckedAt]=useState(null);
  const [phase,setPhase]=useState({kind:'idle',requestedAt:null,
    observedAt:null,completedAt:null});
  const [starting,setStarting]=useState(false);
  const [checking,setChecking]=useState(false);
  const [error,setError]=useState('');
  const [clock,setClock]=useState(Date.now());
  const pending=useRef(false);

  const observe=(report)=>{
    if(typeof report?.scanStatus?.scanning!=='boolean')
      throw Error('Navidrome did not return a valid scan status');
    const next=report.scanStatus,at=Date.now();
    setStatus(next);
    setCheckedAt(report.checkedAt||new Date(at).toISOString());
    setPhase(previous=>{
      if(next.scanning){
        // A new scan can start after the last one finished. The clock starts
        // when Jobbi first observes it, not at a fabricated Navidrome time.
        if(previous.kind==='scanning')return previous;
        return {kind:'scanning',requestedAt:previous.kind==='requested'?
          previous.requestedAt:null,observedAt:at,completedAt:null};
      }
      if(previous.kind==='scanning')
        return {...previous,kind:'completed',completedAt:at};
      // "Start Scan" may complete before the first poll. Keep it as requested
      // unless Navidrome actually confirms the running-to-idle transition.
      if(previous.kind==='requested')return previous;
      return previous;
    });
  };
  const refresh=async()=>{
    if(pending.current)return;
    pending.current=true;
    setChecking(true);
    try {
      const report=await api('/api/library/scan-status');
      observe(report);
      setError('');
    } catch(e) {
      // A failed status request is not confirmation that a scan completed.
      setError(e.message||'Cannot reach Navidrome scan status');
    } finally {
      pending.current=false;
      setChecking(false);
    }
  };
  const start=async()=>{
    if(starting||status?.scanning)return false;
    setStarting(true);
    setError('');
    try {
      const result=await post('/api/library/scan',{});
      const at=Date.now();
      // "Requested" and "finished" are different states.
      setPhase({kind:'requested',requestedAt:at,observedAt:null,completedAt:null});
      if(result.scanStatus?.scanning){
        observe({scanStatus:result.scanStatus,checkedAt:result.requestedAt});
      }
      // Poll again from the real Navidrome endpoint once the request succeeds.
      await refresh();
      return true;
    } catch(e) {
      setError(e.message||'Could not request Navidrome scan');
      return false;
    } finally { setStarting(false); }
  };

  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    const poll=async()=>{
      if(!active) return;
      await refresh();
    };
    void poll();
    const timer=setInterval(()=>{void poll()},4000);
    return()=>{active=false;clearInterval(timer)};
  },[enabled]);
  useEffect(()=>{
    if(!enabled||phase.kind!=='scanning')return;
    const timer=setInterval(()=>setClock(Date.now()),1000);
    return()=>clearInterval(timer);
  },[enabled,phase.kind]);
  const seconds=phase.observedAt?
    Math.max(0,Math.floor(((phase.completedAt||clock)-phase.observedAt)/1000)):null;
  return {status,phase,error,starting,checking,clock,seconds,checkedAt,refresh,start};
}

function NavidromeScanFeedback({scan}) {
  const {trUi}=useLanguage();
  const {status,phase,error,checking,seconds,checkedAt}=scan;
  const active=status?.scanning===true;
  const completed=phase.kind==='completed'&&!active;
  const requested=phase.kind==='requested'&&!active;
  const label=error?'Scan status unavailable':active?'Navidrome scanning…':
    completed?(status?.error?'Scan finished with errors':'Scan finished'):
    requested?'Scan requested — awaiting confirmation':
    status?'Navidrome idle':'Checking Navidrome…';
  const count=Number.isFinite(Number(status?.count))&&status?.count!=null?
    Number(status.count).toLocaleString():'—';
  const folders=Number.isFinite(Number(status?.folderCount))&&status?.folderCount!=null?
    Number(status.folderCount).toLocaleString():null;
  const lastScan=status?.lastScan&&Number.isFinite(Date.parse(status.lastScan))?
    new Date(status.lastScan).toLocaleString():null;
  const nativeSeconds=status?.elapsedSeconds==null?null:Number(status.elapsedSeconds);
  const nativeElapsed=Number.isFinite(nativeSeconds)&&nativeSeconds>=0;
  const observedAtMs=Date.parse(checkedAt||'');
  const interpolatedSeconds=nativeElapsed?
    nativeSeconds+(active&&Number.isFinite(observedAtMs)?
      Math.max(0,Math.floor((scan.clock-observedAtMs)/1000)):0):seconds;
  const elapsedText=interpolatedSeconds==null?'—':scanClockDuration(interpolatedSeconds);
  const scanType=status?.scanType==='quick'?'Quick scan':
    status?.scanType==='full'?'Full scan':
    status?.scanType==='selective'?'Selective scan':null;
  return <div className={'library-scan-feedback'+(active?' library-scan-running':'')}
              role="region" aria-label={trUi("Navidrome library scan status")}>
    <div className="library-scan-feedback-header">
      <span className="library-scan-feedback-title">
        {active?<LoaderCircle size={16} className="spin"/>:
          completed?<Check size={16}/>:<Clock3 size={16}/>}
        <strong aria-live="polite">{label}</strong>
      </span>
      <button type="button" className="ghost-button"
        onClick={()=>void scan.refresh()} disabled={checking}>
        <RefreshCw size={14}/> {trUi(checking?"Checking…":"Check status")}
      </button>
    </div>
    <div className="library-scan-feedback-metrics">
      <div><strong>{count}</strong><span>{trUi("Items processed (Navidrome)")}</span></div>
      <div><strong>{elapsedText}</strong><span>{nativeElapsed?
        'Elapsed time (Navidrome)':'Time observed by Jobbi'}</span></div>
      {folders!==null&&<div><strong>{folders}</strong><span>{trUi("Folders processed")}</span></div>}
    </div>
    {requested&&<p>{trUi("Navidrome accepted the scan request, but a running scan has not been observed yet. An idle response alone does not prove it finished.")}</p>}
    {completed&&<p>{trUi("Navidrome changed from scanning to idle. The scan has finished; an indexed file is not necessarily a newly added Favorite.")}</p>}
    {scanType&&<p>{trUi("Scan type:")} {trUi(scanType)}.</p>}
    {status?.error&&<p className="library-scan-feedback-error">{trUi('Navidrome scan error:')} {trUi(status.error)}</p>}
    {active&&<p>{trUi("Live counts from Navidrome. The total number of files to check is not provided, so progress is not shown as a percentage.")}</p>}
    {!active&&!completed&&!requested&&!error&&<p>{trUi("No scan is running. Use Scan library above to request one.")}</p>}
    {error&&<p className="library-scan-feedback-error">{trUi(error)}. {trUi('The previous counts may be stale.')}</p>}
    <p className="library-scan-feedback-fine">
      {lastScan?trUi('Navidrome last scan: ')+lastScan+' · ':''}
      {checkedAt?trUi('Status checked: ')+new Date(checkedAt).toLocaleTimeString():trUi('Waiting for first status update')}
      {completed&&phase.completedAt?' · Finished observed at '+new Date(phase.completedAt).toLocaleTimeString():''}
    </p>
  </div>;
}

function App() {
  const {trUi,language}=useLanguage();
  const [webAppearance,setWebAppearance]=useState(()=>{try{return readWebAppearance(window.localStorage)}catch{return readWebAppearance(undefined)}});
  useLayoutEffect(()=>{
    if(isNativeAndroid())return;
    const root=document.documentElement,media=window.matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{const palette=applyWebAppearance(root,webAppearance,media.matches);document.querySelector('meta[name="theme-color"]')?.setAttribute('content',palette.bg)};
    apply();
    if(media.addEventListener)media.addEventListener('change',apply);
    else media.addListener(apply);
    try{saveWebAppearance(window.localStorage,webAppearance)}catch{}
    return ()=>{if(media.removeEventListener)media.removeEventListener('change',apply);else media.removeListener(apply)};
  },[webAppearance]);
  const [mobileMore,setMobileMore]=useState(false);
  const searchFocus=useRef(false);
  const [nowPlayingOpen,setNowPlayingOpen]=useState(false),[nowPlayingMode,setNowPlayingMode]=useState('artwork'),[lyricsLoading,setLyricsLoading]=useState(false);
  const [user,setUser]=useState(undefined),[page,setPage]=useState(()=>{const id=new URLSearchParams(window.location.search).get('community');return id&&/^[0-9a-f-]{36}$/i.test(id)?{id:'social',idValue:id}:{id:'home'}}),[home,setHome]=useState(null),[loading,setLoading]=useState(false),[detail,setDetail]=useState(null),[starred,setStarred]=useState(new Set());
  const openSearch=()=>{searchFocus.current=true;setPage({id:'search'});if(page.id==='search'){document.querySelector('.search-input')?.focus();searchFocus.current=false}};
  useEffect(()=>{if(page.id==='search'&&searchFocus.current){document.querySelector('.search-input')?.focus();searchFocus.current=false}},[page.id]);
  const [q,setQ]=useState(''),[results,setResults]=useState(null),[searchTab,setSearchTab]=useState('library'),[remote,setRemote]=useState(null),[remoteBusy,setRemoteBusy]=useState(false),[remoteStatus,setRemoteStatus]=useState(null),[formatFilter,setFormatFilter]=useState('all'),[sortRemote,setSortRemote]=useState('relevance');
  const [invidious,setInvidious]=useState(null),[invidiousBusy,setInvidiousBusy]=useState(false),[invidiousSong,setInvidiousSong]=useState(null),[videoTitle,setVideoTitle]=useState(""),[videoArtist,setVideoArtist]=useState(""),[importWorker,setImportWorker]=useState({importEnabled:false}),[invidiousJobs,setInvidiousJobs]=useState([]);
  const [quality,setQuality]=useState(()=>{try{const v=localStorage.getItem('jobbi-quality');return ['original','balanced','saver'].includes(v)?v:'balanced'}catch{return 'balanced'}});
  const [recommendations,setRecommendations]=useState(null);
  const [recommendationsBusy,setRecommendationsBusy]=useState(false);
  const [recommendationsError,setRecommendationsError]=useState('');
  const [weatherCity,setWeatherCity]=useState(()=>{
    try{return (localStorage.getItem('jobbi-weather-city')||'').slice(0,80)}catch{return ''}
  });
  const [weatherDraft,setWeatherDraft]=useState(weatherCity);
  const activeAudioTrack=useRef(null);
  const userInitiatedPlay=useRef(null);
  const playback=useRef({id:null,quality:null,position:0,attempted:false,task:null,blocked:false,wantsPlay:false});
  const listened=useRef({id:null,lastTick:0,elapsed:0,playing:false,counted:false});
  const restoredPauseId=useRef(null);
  const androidApp=isNativeAndroid();
  const [queue,setQueue]=useState([]),[currentIndex,setCurrentIndex]=useState(-1),[playing,setPlaying]=useState(false),[position,setPosition]=useState(0),[length,setLength]=useState(0),[volume,setVolume]=useState(0.78),[shuffle,setShuffle]=useState(false),[repeat,setRepeat]=useState(false),[panel,setPanel]=useState(null),[lyrics,setLyrics]=useState(null),[error,setError]=useState('');
  const [queueReadyFor,setQueueReadyFor]=useState('');
  const [sleepMinutes,setSleepMinutes]=useState(0);
  const [sleepUntil,setSleepUntil]=useState(0);
  const audio=useRef(null),eqGraph=useRef(null);
  const [equalizer,setEqualizer]=useState(()=>{try{return readEQ(globalThis.localStorage)}catch{return normalizeEQ(null)}});
  const eqState=useRef(equalizer);
  const [eqError,setEqError]=useState('');
  const applyEqualizer=(element,value)=>{
    if(!element)return;
    try{
      if(eqGraph.current?.element!==element){
        if(!value.enabled)return;
        if(eqGraph.current)void eqGraph.current.close().catch(()=>{});
        eqGraph.current=createEQGraph(element);
      }
      const graph=eqGraph.current;
      graph.apply(value);
      if(graph.context.state!=='running')void graph.resume().catch(()=>setEqError('Tap Play to activate the equalizer.'));
      setEqError('');
    }catch(e){setEqError(e.message||'Equalizer unavailable in this browser.');}
  };
  const changeEqualizer=value=>{
    const next=normalizeEQ(value);eqState.current=next;setEqualizer(next);
    try{localStorage.setItem(EQ_KEY,JSON.stringify(next))}catch{}
    applyEqualizer(audio.current,next);
  };
  const [playlistQuery,setPlaylistQuery]=useState(''),[coverVersion,setCoverVersion]=useState(0);
  const [bulkTask,setBulkTask]=useState(null);
  const [songRemoval,setSongRemoval]=useState(null),[removalBusy,setRemovalBusy]=useState(false);
  const removalLock=useRef(false);
  const [deletedSongIds,setDeletedSongIds]=useState(new Set());
  const queueSnapshot=useRef(null);
  queueSnapshot.current={queue,currentIndex};
  const visibleSongs=items=>(items||[]).filter(song=>!deletedSongIds.has(song.id));
  const [newPlaylist,setNewPlaylist]=useState(''),[playlistBusy,setPlaylistBusy]=useState(false),[pickerSong,setPickerSong]=useState(null),[downloads,setDownloads]=useState(null),[downloadBusy,setDownloadBusy]=useState(false),[importSong,setImportSong]=useState(null),[importArtist,setImportArtist]=useState(''),[importTitle,setImportTitle]=useState(''),[importBusy,setImportBusy]=useState(false),[importNotice,setImportNotice]=useState('');
  const [musicImports,setMusicImports]=useState([]);
  const [deletionNotice,setDeletionNotice]=useState('');
  const [libraryAlbums,setLibraryAlbums]=useState([]),[libraryArtists,setLibraryArtists]=useState([]),[libraryOffset,setLibraryOffset]=useState(0),[libraryMore,setLibraryMore]=useState(true),[libraryLoading,setLibraryLoading]=useState(false);
  const [adminOverview,setAdminOverview]=useState(null),[adminUsers,setAdminUsers]=useState(null),[adminLoading,setAdminLoading]=useState(false),[adminBusy,setAdminBusy]=useState(false);
  const [accountForm,setAccountForm]=useState({username:'',name:'',email:'',password:''}),[adminNotice,setAdminNotice]=useState('');
  const [socialSelf,setSocialSelf]=useState(null),[socialAvatarVersion,setSocialAvatarVersion]=useState(0);
  const scanProgress=useNavidromeScanProgress(Boolean(user?.admin&&
    (page.id==='admin'||(page.id==='search'&&searchTab==='soulseek'))));
  const currentTrack=queue[currentIndex]||null;
  const albums = useMemo(()=>[...(home?.recent||[]),...(home?.featured||[])],[home]);
  const remoteItems = useMemo(()=>{
    const rows=extractRemote(remote);
    const filtered=rows.filter(item=>formatFilter==='all'||String(item.format||item.filename?.split('.').pop()||'').toLowerCase()===formatFilter);
    return [...filtered].sort((a,b)=>{
      if(sortRemote==='size')return Number(b.size||0)-Number(a.size||0);
      if(sortRemote==='speed')return Number(b.uploadSpeed||0)-Number(a.uploadSpeed||0);
      if(sortRemote==='quality')return (Number(b.bitrate||0)+(/flac/i.test(b.format||b.filename||'')?1000:0))-(Number(a.bitrate||0)+(/flac/i.test(a.format||a.filename||'')?1000:0));
      return Number(b.relevanceScore||0)-Number(a.relevanceScore||0);
    });
  },[remote,formatFilter,sortRemote]);


  useEffect(()=>{api('/api/session').then(setUser).catch(()=>setUser(null));},[]);
  // Restore the same listener's listening session without resuming audio
  // automatically. A queue is personal; it is never shared with other users.
  useEffect(()=>{
    if(!user?.username){setQueueReadyFor('');return;}
    const key='jobbi-play-queue-v1:'+user.username.toLowerCase();
    let saved;
    try{saved=JSON.parse(localStorage.getItem(key)||'null')}catch{}
    if(saved&&Array.isArray(saved.queue)){
      const items=saved.queue.slice(0,1000).filter(song=>song&&typeof song.id==='string'&&
        song.id.length>0&&song.id.length<=160&&typeof song.title==='string');
      const selected=items.length?Math.max(0,Math.min(items.length-1,Number(saved.currentIndex)||0)):-1;
      restoredPauseId.current=items[selected]?.id||null;
      setQueue(items);
      setCurrentIndex(selected);
    }else{restoredPauseId.current=null;setQueue([]);setCurrentIndex(-1)}
    setQueueReadyFor(key);
  },[user?.username]);
  useEffect(()=>{
    if(!user?.username||queueReadyFor!=='jobbi-play-queue-v1:'+user.username.toLowerCase())return;
    try{localStorage.setItem(queueReadyFor,JSON.stringify({
      queue:queue.slice(0,1000).map(song=>({
        id:song.id,title:song.title,artist:song.artist,album:song.album,
        coverArt:song.coverArt,duration:song.duration,suffix:song.suffix
      })),currentIndex
    }))}catch{}
  },[queue,currentIndex,queueReadyFor,user?.username]);
  useEffect(()=>{
    if(!sleepUntil)return;
    const check=()=>{
      if(Date.now()<sleepUntil)return;
      playback.current.wantsPlay=false;
      audio.current?.pause();
      setPlaying(false);
      setSleepUntil(0);
      setSleepMinutes(0);
    };
    const handle=setInterval(check,2000);
    document.addEventListener('visibilitychange',check);
    return()=>{clearInterval(handle);document.removeEventListener('visibilitychange',check)};
  },[sleepUntil]);
  const changeSleepTimer=minutes=>{
    const value=Number(minutes)||0;
    setSleepMinutes(value);
    setSleepUntil(value>0?Date.now()+value*60_000:0);
  };
  useEffect(()=>{if(user?.username)nativeCommand('syncSession');},[user?.username]);
  useEffect(()=>{
    if(!user)return;
    api('/api/social/home').then(d=>setSocialSelf(d.me)).catch(()=>{});
  },[user?.username,page.id==='social']);
  const updateSocialProfile=()=>{api('/api/social/home').then(d=>{setSocialSelf(d.me);setSocialAvatarVersion(Date.now())}).catch(()=>{});};
  useEffect(()=>{if(!user)return;setLoading(true);Promise.allSettled([api('/api/home'),api('/api/starred')]).then(([h,s])=>{if(h.status==='fulfilled')setHome(h.value);else setError(h.reason.message);if(s.status==='fulfilled')setStarred(new Set([...(s.value.song||[]),...(s.value.album||[])].map(x=>x.id)));}).finally(()=>setLoading(false));},[user]);
  useEffect(()=>{
    if(!user?.username||page.id!=='home')return;
    let live=true;
    setRecommendationsBusy(true);setRecommendationsError('');
    const params=new URLSearchParams({timezoneOffsetMinutes:String(new Date().getTimezoneOffset())});
    if(weatherCity)params.set('city',weatherCity);
    api('/api/recommendations?'+params)
      .then(result=>{if(live)setRecommendations(result)})
      .catch(err=>{if(live)setRecommendationsError(err.message)})
      .finally(()=>{if(live)setRecommendationsBusy(false)});
    return()=>{live=false};
  },[user?.username,page.id,weatherCity]);
  const saveWeatherCity=event=>{
    event.preventDefault();
    const city=weatherDraft.trim().slice(0,80);
    try{if(city)localStorage.setItem('jobbi-weather-city',city);
      else localStorage.removeItem('jobbi-weather-city')}catch{}
    setWeatherCity(city);
  };
  useEffect(()=>{setPlaylistQuery('')},[page.id,page.idValue]);
  useEffect(()=>{if(page.id==='album'||page.id==='playlist'||page.id==='artist'){setDetail(null);const type=page.id==='album'?'albums':page.id==='playlist'?'playlists':'artists';api(`/api/${type}/${encodeURIComponent(page.idValue)}`).then(setDetail).catch(err=>setError(err.message));}},[page.id,page.idValue]);
  useEffect(()=>{if(page.id!=='search'||searchTab!=='library'||!q.trim()){setResults(null);return;}const timer=setTimeout(()=>api(`/api/search?q=${encodeURIComponent(q)}`).then(setResults).catch(err=>setError(err.message)),260);return()=>clearTimeout(timer);},[q,page.id,searchTab]);
  useEffect(()=>{
    if(!user||page.id!=='library')return;
    let cancelled=false;
    setLibraryLoading(true);setLibraryAlbums([]);setLibraryOffset(0);setLibraryMore(true);
    Promise.allSettled([api('/api/library/albums?offset=0&size=48'),api('/api/library/artists')]).then(([a,b])=>{
      if(cancelled)return;
      if(a.status==='fulfilled'){setLibraryAlbums(a.value.albums||[]);setLibraryOffset((a.value.albums||[]).length);setLibraryMore((a.value.albums||[]).length===48);}
      else setError(a.reason.message);
      if(b.status==='fulfilled')setLibraryArtists(b.value.artists||[]);
    }).finally(()=>{if(!cancelled)setLibraryLoading(false)});
    return()=>{cancelled=true};
  },[user?.username,page.id]);
  const loadMoreAlbums=async()=>{
    if(libraryLoading||!libraryMore)return;
    setLibraryLoading(true);
    try{
      const data=await api(`/api/library/albums?offset=${libraryOffset}&size=48`);
      setLibraryAlbums(prev=>[...prev,...(data.albums||[])]);
      setLibraryOffset(n=>n+(data.albums||[]).length);
      setLibraryMore((data.albums||[]).length===48);
    }catch(e){setError(e.message)}finally{setLibraryLoading(false)}
  };
  useEffect(()=>{if(!audio.current)return;audio.current.volume=volume;},[volume,user]);
  const startAudio=(element,state)=>{
    if(state.task||state.blocked||!state.wantsPlay)return;
    applyEqualizer(element,eqState.current);
    const attempt=state.playAttempt=(state.playAttempt||0)+1;
    element.play().then(()=>{
      if(playback.current===state&&state.playAttempt===attempt&&state.wantsPlay&&!state.task){setPlaying(true);setError('');}
    }).catch(err=>{
      if(playback.current!==state||state.playAttempt!==attempt||state.task||!state.wantsPlay)return;
      if(element.error){recoverInterrupted(element);return;}
      state.wantsPlay=false;setPlaying(false);
      setError('Unable to play this track: '+(err?.message||'Check browser audio permissions.'));
    });
  };
  const replaceAt=async(element,state,src,position)=>{
    state.task?.abort();
    state.playAttempt=(state.playAttempt||0)+1;
    const controller=new AbortController();
    state.task=controller;state.blocked=false;state.position=position;
    setPosition(position);setPlaying(state.wantsPlay);
    try{
      const actual=await restoreStream(element,src,position,{signal:controller.signal});
      if(playback.current!==state||state.task!==controller)return;
      state.task=null;state.position=actual;
      setPosition(actual);
      if(state.wantsPlay)startAudio(element,state);
    }catch{
      if(playback.current!==state||state.task!==controller)return;
      state.task=null;state.blocked=true;state.wantsPlay=false;
      element.pause();setPlaying(false);
      setError('Could not resume at the saved position. Playback stopped to prevent restarting the song. Press Play to retry.');
    }
  };
  const newPlayback=(id,requestedQuality,wantsPlay)=>{
    playback.current.task?.abort();
    const state={id,quality:requestedQuality,position:0,attempted:false,task:null,blocked:false,wantsPlay};
    playback.current=state;
    return state;
  };
  useEffect(()=>{
    const a=audio.current;
    if(!a||!currentTrack){playback.current.task?.abort();return;}
    const id=currentTrack.id,src=`/api/stream/${encodeURIComponent(id)}?quality=${quality}`;
    const clicked=userInitiatedPlay.current===id;
    userInitiatedPlay.current=null;
    const sameTrack=activeAudioTrack.current===id;
    const state=playback.current;
    if(clicked){
      activeAudioTrack.current=id;
    }else if(sameTrack&&state.id===id&&state.quality!==quality){
      const pos=state.task||state.blocked?state.position:Math.max(state.position,a.currentTime||0);
      const pending=newPlayback(id,quality,state.wantsPlay);
      if(pos>0)replaceAt(a,pending,src,pos);
      else{a.src=src;a.load();startAudio(a,pending);}
    }else if(!sameTrack||state.id!==id){
      const paused=restoredPauseId.current===id;
      restoredPauseId.current=null;
      const pending=newPlayback(id,quality,!paused);
      activeAudioTrack.current=id;
      a.src=src;a.load();startAudio(a,pending);
    }
    if(!sameTrack||clicked){
      listened.current={id,lastTick:performance.now(),elapsed:0,playing:!a.paused,counted:false};
      setPosition(0);setLength(preferredDuration(currentTrack.duration,a.duration));
    }
  },[currentTrack?.id,quality]);
  useEffect(()=>{
    if(!currentTrack||!nowPlayingOpen||nowPlayingMode!=='lyrics')return;
    let active=true;
    setLyrics(null);setLyricsLoading(true);
    api(`/api/lyrics/${encodeURIComponent(currentTrack.id)}`)
      .then(data=>{if(active)setLyrics(data);})
      .catch(()=>{if(active)setLyrics({available:false,synced:false,lines:[]});})
      .finally(()=>{if(active)setLyricsLoading(false);});
    return()=>{active=false};
  },[currentTrack?.id,nowPlayingOpen,nowPlayingMode]);
  useEffect(()=>{const listener=e=>{if(document.querySelector('dialog[open]'))return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch();return;}if(e.target?.closest?.('input,textarea,select,button,a,[contenteditable=true]'))return;if(e.code==='Space'&&currentTrack){e.preventDefault();toggle();}};window.addEventListener('keydown',listener);return()=>window.removeEventListener('keydown',listener);},[currentTrack,playing,page.id]);
  // Integrate with OS media controls when the browser supports Media Session.
  useEffect(()=>{
    if(!currentTrack||!('mediaSession' in navigator))return;
    const session=navigator.mediaSession;
    if('MediaMetadata' in window){
      const art=coverUrl(currentTrack);
      session.metadata=new window.MediaMetadata({
        title:currentTrack.title||'Unknown track',
        artist:currentTrack.artist||'Unknown artist',
        album:currentTrack.album||'Jobbi Music',
        artwork:art?[{src:new URL(art,window.location.href).href}]:[]
      });
    }
    const handlers={
      play:()=>resumeAudio(),
      pause:()=>pauseAudio(),
      // Advertise previous/next tracks instead of podcast-style +/-10 seconds.
      previoustrack:()=>{if(queue.length)setCurrentIndex(i=>(i-1+queue.length)%queue.length);},
      nexttrack:()=>next(),
      seekto:({seekTime})=>{if(Number.isFinite(seekTime))seekTo(seekTime);}
    };
    // Explicitly remove old skip handlers installed by earlier versions.
    for(const action of ['seekbackward','seekforward']){try{session.setActionHandler(action,null);}catch{}}
    for(const [action,handler] of Object.entries(handlers)){try{session.setActionHandler(action,handler);}catch{}}
    return()=>{for(const action of Object.keys(handlers)){try{session.setActionHandler(action,null);}catch{}}};
  },[currentTrack?.id,queue.length,shuffle,repeat]);
  useEffect(()=>{if('mediaSession' in navigator)navigator.mediaSession.playbackState=!currentTrack?'none':playing?'playing':'paused';},[currentTrack?.id,playing]);
  useEffect(()=>{if(!currentTrack||!Number.isFinite(length)||length<=0||!('mediaSession' in navigator)||!navigator.mediaSession.setPositionState)return;
    try{navigator.mediaSession.setPositionState({duration:length,playbackRate:1,position:Math.max(0,Math.min(length,position))});}catch{}
  },[position,length,currentTrack?.id]);
  const playTracks=(tracks,index=0)=>{
    const track=tracks?.[index];if(!track?.id||deletedSongIds.has(track.id))return;
    index=tracks.slice(0,index).filter(song=>!deletedSongIds.has(song.id)).length;
    tracks=visibleSongs(tracks);
    const element=audio.current;
    if(element){
      // Keep user activation for browsers that block asynchronous autoplay.
      const src=`/api/stream/${encodeURIComponent(track.id)}?quality=${quality}`;
      const state=newPlayback(track.id,quality,true);
      if(element.getAttribute('src')!==src){element.src=src;element.load();}
      else{try{element.currentTime=0}catch{}}
      listened.current={id:track.id,lastTick:performance.now(),elapsed:0,playing:false,counted:false};
      userInitiatedPlay.current=track.id!==currentTrack?.id?track.id:null;
      setPosition(0);
      startAudio(element,state);
    }
    setQueue(tracks);setCurrentIndex(index);
  };
  const playNext=track=>{
    if(!track?.id||deletedSongIds.has(track.id))return;
    if(currentIndex<0||!queue.length){playTracks([track],0);return;}
    setQueue(old=>enqueueNext(old,currentIndex,track));
    setPanel('queue');
  };
  const addToQueue=track=>{
    if(!track?.id||deletedSongIds.has(track.id))return;
    if(currentIndex<0||!queue.length){playTracks([track],0);return;}
    setQueue(old=>enqueueLast(old,currentIndex,track));
    setPanel('queue');
  };
  const moveUpcoming=(from,to)=>setQueue(old=>reorderUpcoming(old,currentIndex,from,to));
  const removeFromQueue=at=>setQueue(old=>removeUpcoming(old,currentIndex,at));
  const clearQueue=()=>setQueue(old=>clearUpcoming(old,currentIndex));
  const next=()=>{
    if(!queue.length)return;
    const following=nextQueueIndex(queue,currentIndex);
    if(following<0){pauseAudio();return;}
    if(queue[following]?.id===currentTrack?.id){playTracks(queue,following);return;}
    setCurrentIndex(following);
  };
  const prev=()=>{if(!queue.length)return;if((playback.current.position||audio.current?.currentTime)>3){seekTo(0);return;}setCurrentIndex(i=>Math.max(0,i-1))};
  const toggleShuffle=()=>{
    if(!shuffle&&currentIndex>=0){
      setQueue(old=>{
        const before=old.slice(0,currentIndex+1),upcoming=old.slice(currentIndex+1);
        for(let i=upcoming.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[upcoming[i],upcoming[j]]=[upcoming[j],upcoming[i]]}
        return [...before,...upcoming];
      });
    }
    setShuffle(v=>!v);
  };
  const changeQuality=value=>{setQuality(value);try{localStorage.setItem('jobbi-quality',value)}catch{}};
  const saveOffline=track=>nativeCommand('download',{track:{id:track.id,title:track.title||track.name,artist:track.artist,album:track.album,suffix:track.suffix||'mp3'},quality});
  const openNowPlaying=(mode='artwork')=>{if(!currentTrack)return;setNowPlayingMode(mode);setNowPlayingOpen(true);};
  const pauseAudio=()=>{
    playback.current.wantsPlay=false;
    audio.current?.pause();setPlaying(false);
  };
  const resumeAudio=()=>{
    const state=playback.current,a=audio.current;
    if(!a||!currentTrack||state.id!==currentTrack.id)return;
    state.wantsPlay=true;
    if(state.task){setPlaying(true);return;}
    if(state.blocked){
      const src=a.getAttribute('src');
      if(src){setPlaying(true);replaceAt(a,state,src,state.position);}
      return;
    }
    startAudio(a,state);
  };
  const toggle=()=>{
    const state=playback.current;
    if(!audio.current||!currentTrack)return;
    if(state.wantsPlay&&!state.blocked)pauseAudio();else resumeAudio();
  };
  const seekTo=seconds=>{
    const a=audio.current,state=playback.current;
    if(!a||!currentTrack||state.id!==currentTrack.id)return;
    const target=cappedPosition(seconds,length);
    if(state.task||state.blocked){
      const src=a.getAttribute('src');
      if(src)replaceAt(a,state,src,target);
      return;
    }
    try{a.currentTime=target;state.position=target;setPosition(target);}
    catch{setError('Seeking is not supported by this stream. Try Original quality.');}
  };
  const trackListen=(element,{reset=false}={})=>{
    if(!currentTrack?.id||!element||playback.current.task||playback.current.blocked||playback.current.id!==currentTrack.id)return;
    const now=performance.now();
    const previous=listened.current;
    if(previous.id!==currentTrack.id||reset){
      listened.current={id:currentTrack.id,lastTick:now,elapsed:0,
        playing:!element.paused&&!element.seeking&&!element.ended,counted:false};
      return;
    }
    if(previous.playing)previous.elapsed+=Math.min(10000,Math.max(0,now-previous.lastTick));
    previous.lastTick=now;
    previous.playing=!element.paused&&!element.seeking&&!element.ended;
    const goal=1000*listenThresholdSeconds(preferredDuration(currentTrack.duration,element.duration));
    if(!previous.counted&&previous.elapsed>=goal){
      previous.counted=true;
      post('/api/scrobble',{id:currentTrack.id,source:'web',
        timezoneOffsetMinutes:new Date().getTimezoneOffset()}).catch(()=>{});
    }
  };
  const recoverInterrupted=(player)=>{
    const state=playback.current;
    if(!currentTrack||state.id!==currentTrack.id||state.task||state.blocked)return;
    const position=Math.max(state.position,Number.isFinite(player.currentTime)?player.currentTime:0);
    state.position=position;
    if(!state.attempted&&state.wantsPlay){
      state.attempted=true;
      listened.current.playing=false;
      listened.current.lastTick=performance.now();
      const src=`/api/stream/${encodeURIComponent(state.id)}?quality=original&recovery=${Date.now()}`;
      replaceAt(player,state,src,position);
    }else{
      state.blocked=true;pauseAudio();setPosition(position);
      setError('Playback was interrupted. Press Play to retry from the saved position.');
    }
  };
  const handleAudioEnded=e=>{
    const player=e.currentTarget,state=playback.current;
    if(!currentTrack||state.id!==currentTrack.id||state.task||state.blocked||!player.ended)return;
    const expected=expectedEnd(currentTrack.duration,expectedEnd(state.expected,player.duration));
    if(endedTooEarly(Math.max(state.position,player.currentTime),expected)){
      recoverInterrupted(player);return;
    }
    // An actual end alone advances the queue or honors repeat.
    if(!state.wantsPlay)return;
    if(repeat){trackListen(player,{reset:true});state.position=0;state.attempted=false;player.currentTime=0;startAudio(player,state);}
    else next();
  };
  const favorite=async item=>{
    if(!item?.id){setError('Cannot favorite a song without a library ID.');return;}
    const shouldStar=!starred.has(item.id);
    setStarred(old=>{const next=new Set(old);shouldStar?next.add(item.id):next.delete(item.id);return next;});
    try{await post('/api/star',{id:item.id,starred:shouldStar});}
    catch(err){
      setStarred(old=>{const next=new Set(old);shouldStar?next.delete(item.id):next.add(item.id);return next;});
      setError('Could not update favorite: '+err.message);throw err;
    }
  };
  const logout=async()=>{
    await post('/api/logout',{}).catch(()=>{});
    pauseAudio();newPlayback(null,null,false);activeAudioTrack.current=null;
    if(user?.username){try{localStorage.removeItem('jobbi-play-queue-v1:'+user.username.toLowerCase())}catch{}}
    if(eqGraph.current){void eqGraph.current.close().catch(()=>{});eqGraph.current=null;}
    changeSleepTimer(0);setCurrentIndex(-1);setQueue([]);setQueueReadyFor('');setDeletedSongIds(new Set());setSongRemoval(null);setDeletionNotice('');setUser(null);
  };

  const loadAdmin=async()=>{
    setAdminLoading(true);setError('');
    try{
      const [overview,accounts]=await Promise.all([
        api('/api/admin/overview'),api('/api/admin/accounts')
      ]);
      setAdminOverview(overview);setAdminUsers(accounts);
    }catch(err){setError(err.message)}
    finally{setAdminLoading(false)}
  };
  useEffect(()=>{if(user?.admin&&page.id==='admin')loadAdmin();},[user?.admin,page.id]);
  const createAccount=async e=>{
    e.preventDefault();setAdminBusy(true);setAdminNotice('');setError('');
    try{
      await post('/api/admin/accounts',accountForm);
      setAdminNotice('Listener account created. Share credentials using a secure channel.');
      setAccountForm({username:'',name:'',email:'',password:''});
      await loadAdmin();
    }catch(err){setError(err.message)}finally{setAdminBusy(false)}
  };
  const deleteAccount=async account=>{
    if(account.isAdmin)return;
    if(!window.confirm(`Permanently delete the listener account "${account.username}"? Personal playlists and preferences may be lost.`))return;
    const typed=window.prompt(`To confirm deletion, type: ${account.username}`);
    if(typed!==account.username)return;
    setAdminBusy(true);setAdminNotice('');setError('');
    try{
      await api(`/api/admin/accounts/${encodeURIComponent(account.id)}?confirm=delete`,{method:'DELETE'});
      setAdminNotice('Listener account deleted.');await loadAdmin();
    }catch(err){setError(err.message)}finally{setAdminBusy(false)}
  };
  const humanBytes=value=>{
    const bytes=Number(value);if(!Number.isFinite(bytes)||bytes<0)return 'Unavailable';
    if(bytes===0)return '0 B';
    const units=['B','KB','GB','TB','PB']; // The first non-byte step uses MB.
    const exponent=Math.min(5,Math.floor(Math.log(bytes)/Math.log(1024)));
    return (bytes/1024**exponent).toFixed(exponent===0?0:1)+' '+['B','KB','MB','GB','TB','PB'][exponent];
  };
  const openAlbum = item=>setPage({id:'album',idValue:item.id});
  const openArtistSong=async song=>{
    if(song.artistId)return setPage({id:'artist',idValue:song.artistId});
    if(!song.artist)return;
    try{
      const result=await api('/api/search?q='+encodeURIComponent(song.artist));
      const match=(result.artist||[]).find(a=>a.name?.trim().toLowerCase()===song.artist.trim().toLowerCase());
      if(match?.id)return setPage({id:'artist',idValue:match.id,artistArtwork:match.coverArt});
    }catch{}
    setQ(song.artist);setSearchTab('library');setPage({id:'search'});
  };
  const openAlbumSong=async song=>{
    if(song.albumId)return setPage({id:'album',idValue:song.albumId});
    if(!song.album)return;
    try{
      const result=await api('/api/search?q='+encodeURIComponent(song.album));
      const match=(result.album||[]).find(a=>a.name?.trim().toLowerCase()===song.album.trim().toLowerCase()&&
        (!song.artist||!a.artist||a.artist.toLowerCase()===song.artist.toLowerCase()));
      if(match?.id)return setPage({id:'album',idValue:match.id});
    }catch{}
    setQ(song.album);setSearchTab('library');setPage({id:'search'});
  };

  const downloadCollection=(scope,playlistId='',label='your collection')=>{
    const text=scope==='all-playlists'?'all of your playlists':label;
    if(!window.confirm('Download original audio from '+text+' as a ZIP file? Large collections can use significant data and device storage.'))return;
    const query=new URLSearchParams({scope});
    if(scope==='playlist')query.set('playlistId',playlistId);
    // Browser streams directly to its download manager; never buffer a ZIP in JS.
    const link=document.createElement('a');
    link.href='/api/download/collection?'+query.toString();
    link.download='';
    link.rel='nofollow';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  const refreshPlaylists=async()=>{const playlists=await api('/api/playlists');setHome(h=>({...h,playlists}));return playlists;};
  const favoriteAllPlaylist=async()=>{
    const response=await post('/api/playlists/'+encodeURIComponent(page.idValue)+'/favorite-all',{});
    setStarred(old=>new Set([...old,...(response.ids||[])]));
    if(response.failed)setError(response.failed+' songs could not be favorited.');
  };
  const uploadCover=async file=>{
    const kind=page.id==='album'?'album':'playlist';
    const picture=await prepareImageUpload(file);
    const res=await fetch('/api/artwork/'+kind+'/'+encodeURIComponent(page.idValue),{
      method:'POST',credentials:'same-origin',headers:{'Content-Type':picture.type,'X-CSRF-Token':currentCsrfToken},body:picture
    });
    const body=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(body.error||'Artwork upload failed');
    setCoverVersion(Date.now());
  };
  const openPlaylistPicker=song=>{
    if(!song?.id){setError('This song is not yet indexed in your library.');return;}
    setPickerSong(song);
    refreshPlaylists().catch(err=>setError('Could not refresh playlists: '+err.message));
  };
  const createPlaylist=async e=>{e.preventDefault();if(!newPlaylist.trim())return;setPlaylistBusy(true);setError('');try{await post('/api/playlists',{name:newPlaylist.trim()});setNewPlaylist('');await refreshPlaylists();}catch(e){setError(e.message)}finally{setPlaylistBusy(false)}};
  const addToPlaylist=async id=>{if(!pickerSong)return;setPlaylistBusy(true);setError('');try{const result=await api(`/api/playlists/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({addSongId:pickerSong.id})});setPickerSong(null);if(page.id==='playlist'&&page.idValue===id)setDetail(result.playlist);await refreshPlaylists();}catch(e){setError(e.message)}finally{setPlaylistBusy(false)}};
  const bulkAction=async(action,items)=>{
    if(!items?.length)return;
    const unique=[...new Map(items.map(s=>[s.id,s])).values()];
    if(action==='copy'||action==='move'){
      setBulkTask({action,items,source:page.id==='playlist'?page.idValue:null});
      await refreshPlaylists();
      return;
    }
    if(action==='remove'){
      if(page.id!=='playlist')throw new Error('Open a playlist first.');
      if(!window.confirm('Remove '+items.length+' entries from this playlist? Audio will stay on the NAS.'))return;
      let done=0;
      try{
        for(const row of [...items].sort((a,b)=>(b._playlistIndex??0)-(a._playlistIndex??0))){
          await api('/api/playlists/'+encodeURIComponent(page.idValue),{
            method:'PATCH',body:JSON.stringify({removeIndex:row._playlistIndex,expectedSongId:row.id})
          });done++;
        }
        setDetail(await api('/api/playlists/'+encodeURIComponent(page.idValue)));
        await refreshPlaylists();
      }catch(e){setError('Removed '+done+' entries; then failed: '+e.message);throw e}
      return;
    }
    if(action==='delete-recording'){
      if(removalLock.current)return;
      removalLock.current=true;
      setRemovalBusy(true);setError('');setDeletionNotice('');setSongRemoval(null);
      try{setSongRemoval(await reviewDeletions(api,unique))}
      catch(e){setError(trUi('Cannot check playlist usage; no files were changed: ')+e.message)}
      finally{removalLock.current=false;setRemovalBusy(false)}
      return;
    }
    if(action==='favorite'||action==='unfavorite'){
      const add=action==='favorite';let done=0;
      try{
        for(const item of unique){await post('/api/star',{id:item.id,starred:add});done++}
        setStarred(old=>{const next=new Set(old);for(const song of unique)add?next.add(song.id):next.delete(song.id);return next});
      }catch(e){setError('Updated '+done+' favorites; then failed: '+e.message);throw e}
    }
  };
  const confirmSongRemoval=async()=>{
    if(!songRemoval?.length||removalLock.current)return;
    removalLock.current=true;
    setRemovalBusy(true);setError('');setDeletionNotice('');
    try{
      const {receipts,error:failure}=await executeDeletions(post,songRemoval);
      setSongRemoval(null);
      if(receipts.length){
        const deleted=new Set(receipts.map(r=>r.id));
        setDeletedSongIds(old=>new Set([...old,...deleted]));
        setStarred(old=>new Set([...old].filter(id=>!deleted.has(id))));
        const previous=queueSnapshot.current;
        const updated=pruneQueue(previous.queue,previous.currentIndex,deleted);
        if(updated.removedCurrent){
          pauseAudio();newPlayback(null,null,false);activeAudioTrack.current=null;
          userInitiatedPlay.current=null;
          restoredPauseId.current=updated.queue[updated.index]?.id||null;
          if(audio.current){audio.current.removeAttribute('src');audio.current.load()}
          setPlaying(false);setPosition(0);setLength(0);setNowPlayingOpen(false);
        }
        setQueue(updated.queue);setCurrentIndex(updated.index);
        const rescan=receipts.every(r=>r.scanRequested===true);
        setDeletionNotice(receipts.length+' '+trUi('recording(s) permanently deleted from the NAS.')+' '+
          trUi(rescan?'Navidrome is updating the library.':'Automatic scan did not start for every recording; ask an administrator to scan.'));
        api('/api/home').then(setHome).catch(()=>{});
      }
      if(failure)setError(trUi('Deletion stopped. Reload and review before retrying: ')+failure.message);
    }finally{setSongRemoval(null);removalLock.current=false;setRemovalBusy(false)}
  };
  const bulkToPlaylist=async destination=>{
    const task=bulkTask;if(!task)return;
    if(task.action==='move'&&destination===task.source){setError('Choose a different destination playlist.');return}
    setPlaylistBusy(true);setError('');
    let added=0;
    try{
      for(const item of task.items){
        await api('/api/playlists/'+encodeURIComponent(destination),{
          method:'PATCH',body:JSON.stringify({addSongId:item.id})
        });added++;
      }
      if(task.action==='move'&&task.source){
        for(const item of [...task.items].sort((a,b)=>(b._playlistIndex??0)-(a._playlistIndex??0))){
          await api('/api/playlists/'+encodeURIComponent(task.source),{
            method:'PATCH',body:JSON.stringify({removeIndex:item._playlistIndex,expectedSongId:item.id})
          });
        }
        setDetail(await api('/api/playlists/'+encodeURIComponent(task.source)));
      }
      setBulkTask(null);await refreshPlaylists();
    }catch(e){setError('Copied '+added+' of '+task.items.length+' songs; operation stopped: '+e.message+
      '. Review the destination before retrying.');}
    finally{setPlaylistBusy(false)}
  };
  const removeFromPlaylist=async(id,index,songId)=>{
    setError('');
    try{
      const result=await api(`/api/playlists/${encodeURIComponent(id)}`,
        {method:'PATCH',body:JSON.stringify({removeIndex:index,expectedSongId:songId})});
      if(result.verified!==true||result.removedEntry?.id!==songId)
        throw Error('Server did not confirm the specific playlist entry was removed.');
      setDetail(result.playlist);
      await refreshPlaylists();
    }catch(e){setError(e.message)}
  };
  const renamePlaylist=async id=>{const name=window.prompt(trUi("New playlist name:"),detail?.name||'');if(name===null)return;setError('');try{const r=await api(`/api/playlists/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({name})});setDetail(r.playlist);await refreshPlaylists();}catch(e){setError(e.message)}};
  const deletePlaylist=async id=>{if(!window.confirm(trUi("Delete this playlist? Songs in your music library will not be deleted.")))return;setError('');try{await api(`/api/playlists/${encodeURIComponent(id)}`,{method:'DELETE'});await refreshPlaylists();setPage({id:'library'});}catch(e){setError(e.message)}};
  const refreshDownloads=async()=>{setDownloadBusy(true);setError('');try{setDownloads(await api('/api/soulseek/downloads'));}catch(e){setError(e.message)}finally{setDownloadBusy(false)}};
  const chooseImport=item=>{
    const basename=item.filename?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/,'')||'';
    const parts=basename.split(/\s+-\s+/);
    setImportSong(item);
    setImportArtist(parts.length>1?parts.shift():'');
    setImportTitle(parts.length?parts.join(' - '):basename);
    setImportNotice('');
  };
  const refreshMusicImports=async()=>{
    try{
      const result=await api('/api/music-imports');
      setMusicImports(result.items||[]);
    }catch(e){setError(e.message)}
  };
  const hideImportAttempts=async ids=>{
    if(!Array.isArray(ids)||!ids.length)return;
    setError('');
    try{
      await post('/api/music-imports/archive',{ids});
      setImportNotice('Previous attempts hidden. Music files and active transfers were not deleted.');
      await refreshMusicImports();
    }catch(e){setError(e.message)}
  };
  const refreshInvidiousJobs=async()=>{
    try{
      const result=await api('/api/invidious/jobs');
      setInvidiousJobs(result.jobs||[]);
    }catch{}
  };
  const submitImport=async e=>{
    e.preventDefault();if(!importSong||!importArtist.trim()||!importTitle.trim())return;
    setImportBusy(true);setError('');
    try{
      const outcome=await post('/api/music-imports',{
        username:importSong.username,filename:importSong.filename,size:Number(importSong.size),
        artist:importArtist.trim(),title:importTitle.trim()
      });
      setImportSong(null);
      setImportNotice(outcome.existing?
        'Already in your NAS collection. Try searching your library while Jobbi checks the index.':
        'Import queued. Track progress below.');
      await refreshMusicImports();
      if(user.admin)await refreshDownloads();
    }catch(e){setError(e.message)}finally{setImportBusy(false)}
  };
  const submitInvidious=async e=>{
    e.preventDefault();if(!invidiousSong||!videoTitle.trim()||!videoArtist.trim())return;
    setImportBusy(true);setError('');
    try{
      await post('/api/invidious/import',{
        videoId:invidiousSong.videoId,title:videoTitle.trim(),artist:videoArtist.trim(),authorized:true
      });
      setImportNotice('Audio import queued. Your library updates automatically after indexing.');
      setInvidiousSong(null);
      await refreshInvidiousJobs();
    }catch(e){setError(e.message)}finally{setImportBusy(false)}
  };
  const scanLibrary=async()=>{
    setError('');
    const accepted=await scanProgress.start();
    if(accepted)setImportNotice('Navidrome scan requested. Live progress and completion are shown below.');
    else if(scanProgress.error)setError(scanProgress.error);
  };
  useEffect(()=>{
    if(!user?.username||page.id!=='search'||searchTab!=='soulseek')return;
    let active=true;
    api('/api/soulseek/status').then(d=>{if(active)setRemoteStatus(d)})
      .catch(()=>{if(active)setRemoteStatus({configured:false,message:'Soulseek status unavailable'})});
    api('/api/invidious/status').then(d=>{if(active)setImportWorker(d)}).catch(()=>{});
    const update=()=>{
      api('/api/music-imports').then(d=>{if(active)setMusicImports(d.items||[])}).catch(()=>{});
      api('/api/invidious/jobs').then(d=>{if(active)setInvidiousJobs(d.jobs||[])}).catch(()=>{});
      if(user.admin)api('/api/soulseek/downloads').then(d=>{if(active)setDownloads(d)}).catch(()=>{});
    };
    update();
    const timer=setInterval(update,12000);
    return()=>{active=false;clearInterval(timer)};
  },[user?.username,user?.admin,page.id,searchTab]);

  async function remoteSearch(){
    const query=q.trim();if(query.length<2)return;
    setRemoteBusy(true);setInvidiousBusy(true);setRemote(null);setInvidious(null);setError('');
    const soulseek=post('/api/soulseek/search',{query})
      .then(d=>setRemote(d))
      .catch(e=>setRemote({results:[],total:0,peerCount:0,failed:true,
        message:'Soulseek could not complete this search: '+e.message}))
      .finally(()=>setRemoteBusy(false));
    const alternate=api('/api/invidious/search?q='+encodeURIComponent(query))
      .then(d=>setInvidious(d))
      .catch(e=>setInvidious({results:[],available:false,message:'Invidious fallback unavailable: '+e.message}))
      .finally(()=>setInvidiousBusy(false));
    await Promise.allSettled([soulseek,alternate]);
  }
  if(user===undefined)return <div className="loading-page">{androidApp?<div className="brand-symbol"><Waves/></div>:<WebJobbiSoftBrand/>}<span>{trUi("Loading your music...")}</span></div>;
  if(!user)return <Login onLogin={setUser}/>;
  let main=null;
  const detailSongs=visibleSongs((detail?.song||detail?.entry||[]).map((song,index)=>({...song,_playlistIndex:index})));
  const searchSongs=visibleSongs(results?.song);
  const shelfSongs=visibleSongs(recommendations?.[page.shelfKey]);
  const filteredDetailSongs=page.id==='playlist'?detailSongs.filter(song=>matchesCollectionSong(song,playlistQuery)):detailSongs;
  if(page.id==='home')main=<>
    {!androidApp?<><div className="feishin-page-header"><h1>{trUi("Listen Now")}</h1></div><section className="listening-feature web-feature" aria-label={trUi("Listen Now")}>
      <button className="feature-cover" disabled={!currentTrack&&!albums[0]} onClick={()=>currentTrack?openAlbumSong(currentTrack):albums[0]&&openAlbum(albums[0])} aria-label={currentTrack?.album||albums[0]?.name||trUi("Your library")}><Art item={currentTrack||albums[0]} size="big"/></button>
      <div className="feature-info"><span className="feature-caption">{trUi(greeting())}</span>
        <h1>{currentTrack?.album||albums[0]?.name||currentTrack?.title||trUi("Listen Now")}</h1><p>{currentTrack?.artist||albums[0]?.artist||trUi("Your Library")}</p>{currentTrack&&<div className="feature-current" aria-live="polite"><Waves size={17}/><span>{trUi("Now playing")}</span><strong>{currentTrack.title}</strong></div>}
        <div className="feature-actions"><button className="primary" onClick={()=>playTracks(home?.songs||[],0)}><Play size={17} fill="currentColor"/> {trUi("Play something good")}</button><button className="ghost-button" onClick={()=>setPage({id:'library'})}>{trUi("Explore library")}</button><button className="icon-button feature-discover" title={trUi("Find new music")} aria-label={trUi("Find new music")} onClick={()=>{setSearchTab('soulseek');setPage({id:'search'})}}><Radio size={20}/></button></div>
      </div>
    </section></>:<>
    <div className="home-welcome"><div><div className="eyebrow"><Sparkles size={14}/> {trUi("YOUR PERSONAL SOUNDTRACK")}</div><h1>{trUi(greeting())}<span className="spark-dot">.</span></h1><p>{trUi("Pick up where the music left off.")}</p></div><span className="date-label">{new Intl.DateTimeFormat(language==='es'?'es-MX':'en',{weekday:'long',month:'long',day:'numeric'}).format(new Date())}</span></div>
    <div className="hero-card"><div className="hero-glow"/><div className="hero-copy"><span className="hero-kicker"><span className="live-indicator"/> {trUi("MADE FOR YOUR EARS")}</span><h2>{trUi("All your music.")}<br/><em>{trUi("One beautiful place.")}</em></h2><p>{trUi("Rediscover the songs that move you. Your collection, your way.")}</p><div className="hero-buttons"><button className="primary" onClick={()=>playTracks(home?.songs||[],0)}><Play size={16} fill="currentColor"/> {trUi("Play something good")}</button><button className="ghost-button" onClick={()=>setPage({id:'library'})}>{trUi("Explore library")} <ArrowRight size={15}/></button><button className="ghost-button" onClick={()=>{setSearchTab('soulseek');setPage({id:'search'})}}><Radio size={15}/> {trUi("Find new music")}</button></div></div><div className="hero-art"><div className="hero-record"><div className="record-core">{albums[0]&&<Art item={albums[0]}/>}</div></div></div></div>
    </>}
    {!androidApp&&<><AlbumRow items={home?.recent} title={trUi("Fresh in your library")} onClick={openAlbum}/><AlbumRow items={home?.played} title={trUi("On repeat")} onClick={openAlbum}/></>}
    {loading&&!home?<div className="loading-block"><LoaderCircle className="spin"/> {trUi("Loading albums…")}</div>:null}
    <div className="recommendation-intro">
      <div>{androidApp&&<span className="eyebrow">{trUi("PERSONALIZED MUSIC")}</span>}<h2>{trUi("Made for your listening.")}</h2>{androidApp&&<p>{trUi("Lightweight mixes generated from your library and your private listening history.")}</p>}</div>
      {recommendationsBusy&&<span role="status" className="recommendation-loading"><LoaderCircle size={16} className="spin"/> {trUi("Updating mixes")}</span>}
    </div>
    {recommendationsError&&<p className="recommendation-note" role="status">{trUi("Recommendations aren't available right now:")} {recommendationsError}</p>}
    {recommendations&&<>
      <RecommendationShelf title={trUi("Recently Added Songs")} subtitle={trUi("The newest tracks indexed in your library")} songs={visibleSongs(recommendations.recentTracks)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'recentTracks',title,subtitle})} onPlay={playTracks}/>
      <RecommendationShelf title={trUi("Top This Week")} subtitle={trUi("Your most completed listens in the last 7 days")} songs={visibleSongs(recommendations.topWeek)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'topWeek',title,subtitle})} onPlay={playTracks} showPlays/>
      <RecommendationShelf title={trUi("Top This Month")} subtitle={trUi("Your most completed listens in the last 30 days")} songs={visibleSongs(recommendations.topMonth)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'topMonth',title,subtitle})} onPlay={playTracks} showPlays/>
      <RecommendationShelf title={trUi("Made for You")} subtitle={trUi("A blend of favorites, familiar artists and a few discoveries")} songs={visibleSongs(recommendations.madeForYou)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'madeForYou',title,subtitle})} onPlay={playTracks}/>
      <RecommendationShelf title={recommendations.timeLabel||'Your Daily Mix'} subtitle={trUi("Recommendations for the current time of day")} songs={visibleSongs(recommendations.timeMix)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'timeMix',title,subtitle})} onPlay={playTracks}/>
      {!recommendations.topMonth?.length&&<p className="recommendation-note">{trUi("Your weekly and monthly charts start filling up as you listen with this update. Previous all-time counts don't contain reliable dates.")}</p>}
      {recommendations.trackingAvailable===false&&<p className="recommendation-note">{trUi("Listening history is temporarily unavailable. Your other music mixes still work.")}</p>}
      <section className="shelf weather-recommendations">
        <div className="shelf-title"><div><h2>{trUi("Music for the weather")}</h2><p className="shelf-tagline">{trUi("Optional. Choose a city; location services are not used.")}</p></div></div>
        <form className="weather-city-form" onSubmit={saveWeatherCity}>
          <input aria-label={trUi("City for weather-based music")} placeholder={trUi("City, e.g. El Paso")} maxLength={80}
            value={weatherDraft} onChange={e=>setWeatherDraft(e.target.value)}/>
          <button className="ghost-button" type="submit">{trUi(weatherCity?"Update city":"Use this city")}</button>
          {weatherCity&&<button className="ghost-button" type="button" onClick={()=>{
            setWeatherDraft('');setWeatherCity('');try{localStorage.removeItem('jobbi-weather-city')}catch{}
          }}>{trUi("Turn off weather")}</button>}
        </form>
        {recommendations.weatherError&&<p role="status" className="recommendation-note">{recommendations.weatherError}</p>}
        {recommendations.weather&&<p className="recommendation-note">{recommendations.weather.city} · {Math.round(recommendations.weather.temperature)}°C</p>}
        {recommendations.weather&&<RecommendationShelf title={recommendations.weatherLabel||'Weather Mix'}
          subtitle={trUi("Selected from the genres and artists in your library")}
          songs={visibleSongs(recommendations.weatherMix)} currentTrack={currentTrack} onOpen={(title,subtitle)=>setPage({id:'shelf',shelfKey:'weatherMix',title,subtitle})} onPlay={playTracks} compact/>}
      </section>
    </>}
    {androidApp&&<><AlbumRow items={home?.recent} title={trUi("Fresh in your library")} tagline="The latest additions to your collection" onClick={openAlbum}/>
    <AlbumRow items={home?.played} title={trUi("On repeat")} tagline="The music you come back to" onClick={openAlbum}/></>}
    <AlbumRow items={home?.featured} title={trUi("Rediscover something")} tagline="A little surprise from your shelves" onClick={openAlbum}/>
    {!loading&&!albums.length?<div className="empty-state"><Disc3 size={36}/><h3>{trUi("Your library is ready")}</h3><p>{trUi("Once Navidrome indexes your music, your albums will show up here.")}</p></div>:null}
  </>;
  if(page.id==='shelf')main=<><button className="back-link" onClick={()=>setPage({id:'home'})}><ArrowLeft size={18}/> {trUi("Listen Now")}</button><div className="page-title"><h1>{page.title}</h1><p>{page.subtitle}</p><div className="shelf-detail-actions"><button className="primary" disabled={!shelfSongs.length} onClick={()=>playTracks(shelfSongs)}><Play size={16}/> {trUi("Play all")}</button><button className="ghost-button" disabled={!shelfSongs.length} onClick={()=>playTracks(shuffleSongs(shelfSongs))}><Shuffle size={16}/> {trUi("Shuffle")}</button></div></div><SongList songs={shelfSongs} onPlay={playTracks} currentTrack={currentTrack} starred={starred} onFavorite={favorite} onAdd={openPlaylistPicker} onQueueNext={playNext} onQueueLast={addToQueue} onSave={androidApp?saveOffline:undefined} onArtist={openArtistSong} onAlbum={openAlbumSong} selectionKey={'shelf:'+page.shelfKey} onBulkAction={bulkAction} onDeleteRecording={song=>bulkAction('delete-recording',[song])}/></>;
  if(page.id==='search')main=<><div className="page-title"><div className="eyebrow">{trUi("EXPLORE MUSIC")}</div><h1>{trUi("Discover")}<span className="spark-dot">.</span></h1><p>{trUi("Search your library, Soulseek peers, and your private Invidious fallback.")}</p></div><div className="search-bar"><Search size={22}/><input className="search-input" value={q} onChange={e=>setQ(e.target.value)} placeholder={trUi("Songs, artists, albums...")} autoFocus/>{q&&<button className="icon-button" onClick={()=>{setQ('');setRemote(null);setInvidious(null)}}><X size={18}/></button>}<span>⌘ K</span></div>
    <div className="segmented"><button className={searchTab==='library'?'selected':''} onClick={()=>setSearchTab('library')}><Library size={16}/> {trUi("Your library")}</button><button className={searchTab==='soulseek'?'selected':''} onClick={()=>setSearchTab('soulseek')}><Radio size={16}/> {trUi("Soulseek · New music")} <span className="experimental">{trUi("IMPORT")}</span></button></div>
    {searchTab==='library'?<>{results?<><AlbumRow items={results.album||[]} title={trUi("Albums")} onClick={openAlbum}/>{(results.artist||[]).length>0&&<section className="shelf"><div className="shelf-title"><h2>{trUi("Artists")}</h2></div><div className="artist-strip">{results.artist.map(a=><button key={a.id} onClick={()=>setPage({id:'artist',idValue:a.id,artistArtwork:a.coverArt})}><Art item={a} round/><strong>{a.name}</strong></button>)}</div></section>}{searchSongs.length>0&&<section className="shelf"><div className="shelf-title"><h2>{trUi("Songs")}</h2></div><SongList songs={searchSongs} onPlay={playTracks} onQueueNext={playNext} onQueueLast={addToQueue} currentTrack={currentTrack} starred={starred} onFavorite={favorite} onAdd={openPlaylistPicker} onSave={androidApp?saveOffline:undefined} onArtist={openArtistSong} onAlbum={openAlbumSong} selectionKey={'search:'+q} onBulkAction={bulkAction} onDeleteRecording={song=>bulkAction('delete-recording',[song])}/></section>}{!results.album?.length&&!searchSongs.length&&!results.artist?.length&&<div className="empty-state"><p>{trUi("No matches in your indexed Navidrome library — that does not mean Soulseek has no copies.")}</p><button className="ghost-button" onClick={()=>{setSearchTab('soulseek');setRemote(null)}}><Radio size={16}/> Search “{q}” on Soulseek</button></div>}</>:<div className="search-suggestion"><Search size={35}/><h3>{trUi("Every great listen starts somewhere.")}</h3><p>{trUi("Search albums, artists, and tracks.")}</p><button className="discover-peer-cta" onClick={()=>setSearchTab('soulseek')}><Radio size={18}/> {trUi("Discover new songs on Soulseek")} <ArrowRight size={16}/></button></div>}</>:
    <section className="remote-search"><div className="remote-notice"><Radio size={21}/><div><strong>{trUi("Search beyond your library")}</strong><p>{trUi("Explore more music through Soulseek and Invidious.")}</p></div></div>
      <div className="source-indicator"><span className={remoteStatus?.serverConnected?'source-online':'source-unknown'}/><span>{trUi(remoteStatus?.mode==='slskd'?remoteStatus.serverConnected?(remoteStatus.serverLoggedIn===true?'Soulseek connected and logged in':remoteStatus.serverLoggedIn===false?'Soulseek connected; login not confirmed':'Soulseek connected; login status unknown'):'Soulseek connection needs attention':remoteStatus?.mode==='legacy'?'Legacy search · direct slskd connection recommended':'Checking Soulseek connection…')}</span></div>
      {remoteStatus?.message&&<div className="search-notice">{trUi(remoteStatus.message)}</div>}
      <div className="search-actions"><button className="primary" disabled={remoteBusy||invidiousBusy||q.trim().length<2} onClick={remoteSearch}>{remoteBusy||invidiousBusy?<LoaderCircle className="spin" size={17}/>:<Search size={17}/>} {remoteBusy?trUi("Searching Soulseek and Invidious…"):trUi("Search music sources")}</button><span className="search-helper">{trUi("Try artist, album, or track names in multiple languages.")}</span></div>
      {q.trim().toLowerCase()==='kino'&&<div className="search-alternatives">{trUi("Looking for the rock band? Try")} <button onClick={()=>setQ('Кино')}>Кино</button> {trUi("or")} <button onClick={()=>setQ('Виктор Цой')}>Виктор Цой</button>.</div>}
      {remote&&<div className="remote-results"><div className="remote-head"><div><h2>{trUi("Music from Soulseek")}</h2><p>{remote.total??extractRemote(remote).length} {trUi('available audio results')} · {remote.peerCount??trUi('Multiple')} {trUi('peers')}{remote.elapsedMs?' · '+Math.round(remote.elapsedMs/1000)+'s':''}</p></div><div className="search-filters"><label>{trUi("Format")}<select value={formatFilter} onChange={e=>setFormatFilter(e.target.value)}><option value="all">{trUi("All audio")}</option><option value="flac">FLAC</option><option value="mp3">MP3</option><option value="m4a">M4A</option><option value="opus">Opus</option><option value="wav">WAV</option></select></label><label>{trUi("Sort")}<select value={sortRemote} onChange={e=>setSortRemote(e.target.value)}><option value="relevance">{trUi("Best match")}</option><option value="quality">{trUi("Quality")}</option><option value="speed">{trUi("Upload speed")}</option><option value="size">{trUi("File size")}</option></select></label></div></div>
      {remoteItems.length?remoteItems.map((item,i)=><div className="remote-item" key={item.username+'|'+item.filename+'|'+i}><Music2 size={17}/><div><strong>{(item.filename||item.fileName||'Unknown').split(/[\\/]/).pop()}</strong><small>{item.username||item.user||'Peer'} · {item.size?((Number(item.size)/1048576).toFixed(1)+' MB · '):''}{item.format||item.filename?.split('.').pop()?.toUpperCase()}{item.bitrate?' · '+item.bitrate+' kbps':''}{item.freeUploadSlot?' · Free slot':''}</small></div>{item.username&&Number(item.size)>0&&<button className="import-button" onClick={()=>chooseImport(item)} title={trUi("Import to NAS")}><Plus size={15}/> {trUi("Import song")}</button>}</div>):
      <div className="remote-empty"><Search size={30}/><h3>{extractRemote(remote).length?trUi("No results match these filters"):invidious?.results?.length?trUi("Soulseek empty — see Invidious below"):trUi("No Soulseek audio results yet")}</h3><p>{remote.failed?trUi("The search request failed; the app did not confirm that slskd returned zero matches. "):
      remote.peerCount===0?trUi("The server completed a search but no Soulseek peers responded. This can indicate network/peer discovery problems or an overly precise query. "):
      remote.peerCount>0?trUi("Soulseek peers responded, but no supported audio matches were returned. "):''}
      {remote.message?trUi(remote.message):trUi("Try a shorter phrase or alternate spelling, then check NAS peer connectivity.")}
      {remote.diagnostics?.connectionNote?' '+trUi(remote.diagnostics.connectionNote):''}</p>
      {q.trim().toLowerCase().includes('cambiando')&&<div className="search-alternatives"><button onClick={()=>setQ('Julieta Venegas cambiando')}>Try “Julieta Venegas cambiando”</button><button onClick={()=>setQ('Algo Esta Cambiando')}>Try “Algo Esta Cambiando”</button></div>}<button className="ghost-button" onClick={()=>{setFormatFilter('all');setSortRemote('relevance')}}>{trUi("Reset filters")}</button></div>}</div>}
      {(invidiousBusy||invidious)&&<section className="invidious-fallback"><div className="remote-head"><div><div className="eyebrow"><Radio size={14}/> {trUi("ALTERNATE DISCOVERY")}</div><h2>{trUi("From Invidious")}</h2><p>{invidious?.instance||trUi("Your private video-search instance")} · {invidious?.results?.length||0} {trUi('results')}</p></div>{invidiousBusy&&<LoaderCircle className="spin" size={20}/>}</div>
        {invidious?.results?.length>0?<><p className="invidious-note">{trUi("Video results from your alternate music source.")}</p><div className="invidious-grid">{invidious.results.map(video=><article className="invidious-result" key={video.videoId}><div className="invidious-cover"><img src={video.thumbnail} alt="" loading="lazy" onError={e=>{e.currentTarget.style.opacity='.15'}}/><div className="invidious-play"><Play size={19} fill="currentColor"/></div></div><div className="invidious-result-info"><strong title={video.title}>{video.title}</strong><small>{video.artist} · {duration(video.duration)}</small></div><div className="invidious-actions"><a href={video.url} rel="noopener noreferrer" title={trUi("Open on Invidious")}>{trUi("Open source")} <ArrowRight size={15}/></a>{importWorker.importEnabled&&<button onClick={()=>{setInvidiousSong(video);setVideoTitle(video.title||"");setVideoArtist(video.artist||"")}}><ArrowDownToLine size={15}/> {trUi("Import audio")}</button>}</div></article>)}</div></>:
          !invidiousBusy&&<div className="remote-empty"><Search size={27}/><h3>{trUi("Alternate source unavailable")}</h3><p>{invidious?.message?trUi(invidious.message):trUi("No videos matched. Check the configured Invidious API or try another spelling.")}</p></div>}
        {invidious?.results?.length>0&&!importWorker.importEnabled&&<p className="invidious-note">{trUi("Video imports are currently unavailable. You can still open results.")}</p>}
      </section>}
      {importNotice&&<div className="import-notice"><Check size={17}/>{trUi(importNotice)}</div>}
      <section className="request-section"><div className="shelf-title"><div><h2>{trUi("My NAS imports")}</h2><p>{trUi("Live transfer progress and confirmed library matches. Repeated attempts for the same song appear together.")}</p></div><button className="ghost-button" onClick={refreshMusicImports}><RefreshCw size={15}/> {trUi("Refresh")}</button></div>
        <div className="music-request-list">{musicImports.length?musicImports.map(item=>{
          const steps=['queued','downloading','indexing','available'];
          const stepIndex=item.stage==='imported'?2:steps.indexOf(item.stage);
          return <div className="music-import-entry" key={item.id}>
            <div className="music-import-heading">
              <div><strong>{item.title}</strong><small>{item.artist} · {item.filename?.split(/[\\/]/).pop()}{item.attemptCount>1?' · '+item.attemptCount+' attempts':''}</small></div>
              <span className={'request-status '+item.stage}>{trUi(item.stage==='available'?'Ready to play':item.stage==='existing'?'Indexed elsewhere':item.stage==='failed'?'Failed':item.stage==='unconfirmed'?'Needs attention':item.stage==='downloading'?'In progress':item.stage==='indexing'||item.stage==='imported'?'Indexing':'Queued')}</span>
            </div>
            <div className="music-import-steps" aria-label={'Import progress: '+item.label}>{steps.map((step,i)=><div className={'music-import-step '+(stepIndex>=i?'complete':'')+(item.stage===step?' current':'')} key={step}><span className="music-import-step-dot"/><small>{trUi(step==='queued'?'Queued':step==='downloading'?'Downloading':step==='indexing'?'Indexing':'In library')}</small></div>)}</div>
            {item.stage==='downloading'&&item.progress!=null&&<div className="music-import-progress" role="progressbar" aria-label={'Downloading '+item.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.progress}><span style={{width:item.progress+'%'}}/></div>}
            <div className="music-import-footer"><span className={'music-import-message '+(item.stage==='failed'||item.stage==='unconfirmed'?'warn':'')}>{item.label||'Waiting for downloader update'}</span>
              {item.stage==='available'&&item.songId&&<button className="music-import-play" onClick={async()=>{
                try{const song=await api('/api/songs/'+encodeURIComponent(item.songId));playTracks([song],0)}
                catch(e){setError(e.message)}
              }}><Play size={14} fill="currentColor"/> {trUi("Play")}</button>}
              {item.stage==='available'&&item.songId&&<button className="music-import-play" onClick={async()=>{
                try{const song=await api('/api/songs/'+encodeURIComponent(item.songId));setPickerSong(song)}
                catch(e){setError(e.message)}
              }}><Plus size={14}/> {trUi("Add to playlist")}</button>}
              {['existing','unconfirmed'].includes(item.stage)&&<button className="music-import-play music-import-search" onClick={()=>{
                setQ(item.title);setSearchTab('library');setPage({id:'search'});
              }}><Search size={14}/> {trUi("Search library")}</button>}
              {user.admin&&['existing','unconfirmed'].includes(item.stage)&&<button className="music-import-aux" onClick={scanLibrary} disabled={scanProgress.starting||scanProgress.status?.scanning}><RefreshCw size={14}/> {trUi(scanProgress.starting?"Requesting…":"Scan library")}</button>}
              {item.archiveIds?.length>0&&<button className="music-import-aux" onClick={()=>hideImportAttempts(item.archiveIds)} title={trUi("Hide previous attempts only; no transfer or song is removed")}><X size={14}/> {trUi("Hide attempts")}</button>}
            </div>
          </div>
        }):<p className="request-empty">{trUi("No imported tracks yet. Choose a Soulseek recording and tap Import song.")}</p>}</div>
      </section>
      {user.admin&&<section className="transfer-section"><div className="shelf-title"><div><h2>{trUi("Soulseek transfers")}</h2><p>{trUi("Active and completed transfers handled by your NAS downloader.")}</p></div><button className="ghost-button" onClick={refreshDownloads} disabled={downloadBusy}><RefreshCw size={15}/> {trUi("Refresh")}</button><button className="ghost-button" onClick={scanLibrary} disabled={scanProgress.starting||scanProgress.status?.scanning}><RefreshCw size={15}/> {trUi(scanProgress.starting?"Requesting…":"Scan library")}</button></div>
        <NavidromeScanFeedback scan={scanProgress}/>
        {downloads&&<div className="remote-results">{extractRemote(downloads).length?extractRemote(downloads).map((item,i)=><div className="remote-item" key={i}><Music2 size={17}/><div><strong>{(item.filename||item.fileName||'Unknown').split(/[\\/]/).pop()}</strong><small>{item.state||item.status||'Transferring'} · {item.percentage||0}%</small></div></div>):<p className="request-empty">{trUi("No active Soulseek transfers.")}</p>}</div>}
      </section>}
      {invidiousJobs.length>0&&<section className="request-section"><div className="shelf-title"><div><h2>{trUi("Alternate-source imports")}</h2><p>{trUi("Local audio jobs from your optional Invidious import worker.")}</p></div><button className="ghost-button" onClick={refreshInvidiousJobs}><RefreshCw size={15}/> {trUi("Refresh")}</button></div>
        <div className="music-request-list">{invidiousJobs.map(job=><div className="music-request-row" key={job.id}><div><strong>{job.title||job.videoId}</strong><small>{job.artist}</small></div><span className={'request-status '+job.status}>{trUi(job.status==='completed'?'Saved':job.status==='failed'?'Failed':job.status==='running'?'Importing':job.status)}</span></div>)}</div>
      </section>}
    </section>}
  </>;
  if(page.id==='library')main=<><div className="page-title"><div className="eyebrow">{trUi("COLLECTION")}</div><h1>{trUi("Your library")}<span className="spark-dot">.</span></h1><p>{trUi("A home for every sound you love.")}</p></div><form className="playlist-create" onSubmit={createPlaylist}><label htmlFor="new-playlist">{trUi("Create a playlist")}</label><input id="new-playlist" maxLength="100" value={newPlaylist} onChange={e=>setNewPlaylist(e.target.value)} placeholder={trUi("Give your playlist a name")}/><button className="primary" disabled={playlistBusy||!newPlaylist.trim()} type="submit"><Plus size={16}/> {trUi("Create")}</button></form><div className="library-shortcuts"><button onClick={()=>setPage({id:'favorites'})}><span className="shortcut-icon red"><Heart size={25} fill="currentColor"/></span><strong>{trUi("Favorites")}</strong><ArrowRight size={17}/></button><button onClick={()=>{setSearchTab('soulseek');setPage({id:'search'})}}><span className="shortcut-icon purple"><Radio size={25}/></span><strong>{trUi("Find new music")}</strong><ArrowRight size={17}/></button><button onClick={()=>setPage({id:'transfer'})}><span className="shortcut-icon purple"><FileUp size={24}/></span><strong>{trUi("Import Spotify / Apple Music")}</strong><ArrowRight size={17}/></button></div><AlbumRow items={libraryAlbums} title={trUi("All albums")} tagline="Browse your complete music collection" onClick={openAlbum}/>{libraryLoading&&<div className="loading-block"><LoaderCircle className="spin" size={17}/> {trUi("Loading library…")}</div>}{libraryMore&&!libraryLoading&&<button className="ghost-button load-more" onClick={loadMoreAlbums}>{trUi("Load more albums")} <ArrowDownToLine size={16}/></button>}{libraryArtists.length>0&&<section className="shelf"><div className="shelf-title"><div><h2>{trUi("Artists")}</h2><p>{trUi("Explore your favorite musicians")}</p></div></div><div className="artist-strip">{libraryArtists.slice(0,80).map(a=><button key={a.id} onClick={()=>setPage({id:'artist',idValue:a.id,artistArtwork:a.coverArt})}><Art item={a} round/><strong>{a.name}</strong></button>)}</div></section>}{(home?.playlists||[]).length>0&&<section className="shelf">
    <div className="shelf-title"><h2>{trUi("Your playlists")}</h2>
      <div className="collection-download-actions">
        <button type="button" className="ghost-button" onClick={()=>downloadCollection('favorites','','Favorites')}>
          <ArrowDownToLine size={16}/>{trUi("Download Favorites")}</button>
        <button type="button" className="ghost-button" onClick={()=>downloadCollection('all-playlists')}>
          <ArrowDownToLine size={16}/>{trUi("Download all playlists")}</button>
      </div>
    </div>
    <div className="playlist-grid">{home.playlists.map(p=><div className="playlist-download-card" key={p.id}>
      <button type="button" onClick={()=>setPage({id:'playlist',idValue:p.id})}>
        <div className="playlist-graphic"><ListMusic size={31}/></div>
        <strong>{p.name}</strong><span>{p.songCount||0} {trUi("songs")}</span>
      </button>
      <a className="playlist-download-action"
        href={'/api/download/collection?scope=playlist&playlistId='+encodeURIComponent(p.id)}
        aria-label={'Download '+p.name} onClick={event=>{
          event.preventDefault();
          downloadCollection('playlist',p.id,p.name);
        }}>
        <ArrowDownToLine size={15}/>{trUi("Download playlist")}</a>
    </div>)}</div>
  </section>}</>;
  if(page.id==='social')main=<SocialSpace nativeAndroid={androidApp} api={api} user={user} currentTrack={currentTrack} deletedSongIds={deletedSongIds} playTracks={playTracks} onSave={androidApp?saveOffline:undefined} nativePlaylists={home?.playlists||[]} initialPlaylistId={page.idValue} onDeleteRecording={song=>bulkAction('delete-recording',[song])} onProfileUpdate={updateSocialProfile} onDiscoverMusic={()=>{setSearchTab('soulseek');setPage({id:'search'})}}/>;
  if(page.id==='settings')main=<section className="admin-page"><div className="page-title"><div className="eyebrow">{trUi("MY ACCOUNT")}</div><h1>{trUi("Settings")}<span className="spark-dot">.</span></h1><p>{trUi("Your personal listening preferences.")}</p></div>{!androidApp&&<WebAppearance appearance={webAppearance} onChange={setWebAppearance}/>}<EqualizerPanel value={equalizer} onChange={changeEqualizer} error={eqError}/><div className="admin-card"><h2>{trUi('Signed in as')} {user.username}</h2><p>{trUi('Role:')} {trUi(user.admin?"Administrator":"Listener")}. Your playlists, favorites and playback history are managed by Navidrome.</p><div className="settings-row"><label htmlFor="personal-quality">{trUi("Streaming quality")}</label><select id="personal-quality" value={quality} onChange={e=>changeQuality(e.target.value)}><option value="original">{trUi("Original / lossless where supported")}</option><option value="balanced">{trUi("High quality · 320 kbps")}</option><option value="saver">{trUi("Data saver · 128 kbps")}</option></select></div><div className="settings-row"><label htmlFor="personal-sleep-timer">{trUi("Sleep timer")}</label><select id="personal-sleep-timer" aria-label={trUi("Sleep timer")} value={sleepMinutes} onChange={e=>changeSleepTimer(e.target.value)}>
    <option value={0}>{trUi("Off")}</option><option value={15}>{trUi("15 minutes")}</option><option value={30}>{trUi("30 minutes")}</option><option value={45}>{trUi("45 minutes")}</option><option value={60}>{trUi("1 hour")}</option>
  </select><p className="settings-help">{trUi("Pauses music automatically. The browser tab must stay open.")}</p></div><button className="ghost-button" onClick={logout}>{trUi("Sign out")}</button></div></section>;
  if(page.id==='admin'&&user.admin)main=<section className="admin-page"><div className="page-title"><div className="eyebrow">{trUi("PRIVATE SERVER OPERATIONS")}</div><h1>{trUi("Admin console")}<span className="spark-dot">.</span></h1><p>{trUi("Manage your music service, storage and access.")}</p></div>
    <div className="admin-head"><span className="admin-verified"><Check size={16}/> {trUi("Verified Navidrome administrator")}</span><button className="ghost-button" onClick={loadAdmin} disabled={adminLoading}><RefreshCw size={16}/> {trUi("Refresh dashboard")}</button></div>
    <div className="admin-card admin-scan-card">
      <div className="admin-card-head"><RefreshCw size={21}/><div>
        <h2>{trUi("Navidrome library scan")}</h2>
        <p>{trUi("Request a scan and watch real results from Navidrome without leaving this page.")}</p>
      </div></div>
      <button type="button" className="ghost-button" onClick={scanLibrary}
        disabled={scanProgress.starting||scanProgress.status?.scanning}>
        <RefreshCw size={15}/> {trUi(scanProgress.starting?"Requesting…":"Scan library")}
      </button>
      <NavidromeScanFeedback scan={scanProgress}/>
    </div>
    {adminLoading&&!adminOverview&&<div className="loading-block"><LoaderCircle className="spin"/> {trUi("Loading server overview…")}</div>}
    {adminOverview&&<div className="admin-grid">
      <div className="admin-card"><div className="admin-card-head"><HardDrive size={22}/><h2>{trUi("NAS storage")}</h2></div>
        {adminOverview.storage?.status==='ready'?<><div className="storage-figure">{humanBytes(adminOverview.storage.musicBytes)}<small>{trUi("Music files")}</small></div>
        <div className="storage-track"><div style={{width:Math.min(100,100*Number(adminOverview.storage.usedBytes||0)/Math.max(1,Number(adminOverview.storage.totalBytes||1)))+'%'}}/></div>
        <div className="storage-stats"><span>{trUi("Volume used")} <b>{humanBytes(adminOverview.storage.usedBytes)}</b></span><span>{trUi("Available")} <b>{humanBytes(adminOverview.storage.freeBytes)}</b></span><span>{trUi("Capacity")} <b>{humanBytes(adminOverview.storage.totalBytes)}</b></span><span>{trUi("Audio files on NAS")} <b>{adminOverview.storage.files==null?'—':Number(adminOverview.storage.files).toLocaleString()}</b></span><span>{trUi("Library folder total")} <b>{humanBytes(adminOverview.storage.libraryBytes)}</b></span></div>
        <p className="admin-help">{trUi("Library scanning checked at")} {new Date(adminOverview.storage.checkedAt).toLocaleString()}. Used capacity includes other NAS data, not only music.</p>
        </>:<p className="admin-help">{trUi("Storage statistics unavailable. Check the isolated storage-agent container and its read-only library mount.")}</p>}
      </div>
      <div className="admin-card"><div className="admin-card-head"><Library size={22}/><h2>{trUi("Service access")}</h2></div>
        <div className="stat-figure">{adminOverview.usersCount==null?'—':Number(adminOverview.usersCount).toLocaleString()} <small>{trUi("Navidrome accounts")}</small></div>
        <div className="admin-stat"><span>{trUi("User count source")}</span><b>{adminOverview.usersCountSource||'Unavailable'}</b></div>
        <div className="stat-figure">{adminOverview.indexedSongs==null?'—':Number(adminOverview.indexedSongs).toLocaleString()} <small>{trUi("Songs indexed by Navidrome")}</small></div>
        <div className="admin-stat"><span>{trUi("Indexed albums")}</span><b>{adminOverview.indexedAlbums==null?'—':Number(adminOverview.indexedAlbums).toLocaleString()}</b></div>
        <p className="admin-help">{adminOverview.statsNote}</p>
        <div className="admin-stat"><span>{trUi("Direct Soulseek configured")}</span><b>{trUi(adminOverview.directSearchConfigured?"Yes":"No")}</b></div>
        <div className="admin-stat"><span>{trUi("HTTPS-only cookies")}</span><b>{trUi(adminOverview.httpsOnlyCookies?"Enabled":"Disabled (private preview)")}</b></div>
        <div className="admin-stat"><span>{trUi("Account provisioning")}</span><b>{trUi(adminOverview.accountManagementEnabled?"Enabled":"Needs verification")}</b></div>
        {!adminOverview.httpsOnlyCookies&&<p className="admin-help">For a public production domain, use Cloudflare HTTPS and set PUBLIC_HTTPS=true.</p>}
      </div>
    </div>}
    <div className="admin-card admin-users"><div className="admin-card-head"><Settings2 size={22}/><div><h2>{trUi("Accounts & permissions")}</h2><p>{trUi("Administrator access is verified against Navidrome and the local allowlist.")}</p></div></div>
      {adminNotice&&<div className="import-notice"><Check size={16}/>{trUi(adminNotice)}</div>}
      {adminUsers?.message&&<div className="search-notice">{adminUsers.message}</div>}
      <div className="user-table">{(adminUsers?.users||[]).map(person=><div className="user-row" key={person.id}><div className="user-avatar">{(person.username||'?').slice(0,1).toUpperCase()}</div><div><strong>{person.name||person.username}</strong><small>@{person.username}</small></div><span className={person.isAdmin?'admin-role':'listener-role'}>{trUi(person.isAdmin?"Administrator":"Listener")}</span>{!adminUsers.readOnly&&!person.isAdmin&&<button className="user-delete" disabled={adminBusy} onClick={()=>deleteAccount(person)}>{trUi("Delete")}</button>}</div>)}</div>
      {!adminOverview?.accountManagementEnabled?<p className="admin-help">{trUi("Account changes are disabled until the server's native API is verified. Existing accounts can still sign in normally.")}</p>:
      <form className="account-form" onSubmit={createAccount}><h3>{trUi("Create listener account")}</h3><div className="account-fields"><label>{trUi("Username")}<input required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]+" value={accountForm.username} autoComplete="off" onChange={e=>setAccountForm(p=>({...p,username:e.target.value}))}/></label><label>{trUi("Display name")}<input maxLength={80} value={accountForm.name} onChange={e=>setAccountForm(p=>({...p,name:e.target.value}))}/></label><label>{trUi("Email (optional)")}<input type="email" maxLength={200} value={accountForm.email} onChange={e=>setAccountForm(p=>({...p,email:e.target.value}))}/></label><label>{trUi("Temporary password")}<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={accountForm.password} onChange={e=>setAccountForm(p=>({...p,password:e.target.value}))}/></label></div><button type="submit" className="primary" disabled={adminBusy||adminUsers?.readOnly}><Plus size={16}/> {trUi("Create listener")}</button><p>{trUi("New accounts are listeners by default. There is no public sign-up or privilege escalation from this form.")}</p></form>}
    </div>
  </section>;
  if(page.id==='transfer')main=<PlaylistTransfer api={api} user={user?.username} onLibrary={()=>refreshPlaylists().catch(()=>{})}/>;
  if(page.id==='favorites')main=<><div className="page-title"><div className="eyebrow">{trUi("SAVED FOR LATER")}</div><h1>{trUi("Favorites")}<span className="spark-dot">.</span></h1><p>{trUi("Only the good stuff.")}</p><button type="button" className="ghost-button" onClick={()=>downloadCollection('favorites','','Favorites')}><ArrowDownToLine size={16}/> {trUi("Download all Favorite songs")}</button></div><AlbumRow items={(home?.recent||[]).filter(x=>starred.has(x.id))} title={trUi("Loved albums")} onClick={openAlbum}/><Favorites deletedSongIds={deletedSongIds} starred={starred} currentTrack={currentTrack} playTracks={playTracks} onQueueNext={playNext} onQueueLast={addToQueue} favorite={favorite} openAlbum={openAlbum} onAdd={openPlaylistPicker} onSave={androidApp?saveOffline:undefined} onArtist={openArtistSong} onAlbum={openAlbumSong} onBulkAction={bulkAction} onDeleteRecording={song=>bulkAction('delete-recording',[song])}/></>;
  if(['album','artist','playlist'].includes(page.id))main=detail?<><button className="back-link" onClick={()=>setPage({id:'library'})}><ArrowLeft size={18}/> {trUi("Back to library")}</button><div className="detail-hero"><div className="detail-artwork">{page.id==='playlist'&&detailSongs.length?<PlaylistMosaic songs={detailSongs}/>:<Art item={page.id==='artist'?{...detail,coverArt:detail.coverArt||page.artistArtwork}:detail} size="big" round={page.id==='artist'}/>}{['album','playlist'].includes(page.id)&&<img key={page.idValue+'-'+coverVersion} className="custom-cover-art" src={'/api/artwork/'+page.id+'/'+encodeURIComponent(page.idValue)+'?v='+coverVersion} alt="Your uploaded cover" onError={e=>{e.currentTarget.style.display='none'}} onLoad={e=>{e.currentTarget.style.display='block'}}/>}</div><div className="detail-info"><span className="eyebrow">{page.id.toUpperCase()}</span><h1>{detail.name||detail.title||'Untitled'}</h1><p>{page.id==='artist'?`${detail.albumCount||0} albums`:(detail.artist||'Your collection')} · {detail.songCount||detail.song?.length||detail.entry?.length||0} {trUi("tracks")}</p><button className="primary" onClick={()=>{const tracks=detailSongs;if(tracks.length)playTracks(tracks);else if(detail.album?.length)openAlbum(detail.album[0])}}><Play size={18} fill="currentColor"/> Play {page.id==='artist'?'music':'album'}</button>{detailSongs.length>0&&<button className="ghost-button detail-shuffle" onClick={()=>playTracks(shuffleSongs(detailSongs))}><Shuffle size={17}/> {trUi('Shuffle')}</button>}{page.id==='playlist'&&<div className="playlist-edit">
  <button type="button" className="ghost-button" onClick={()=>downloadCollection('playlist',page.idValue,detail.name||'playlist')}>
    <ArrowDownToLine size={16}/>{trUi("Download playlist")}</button><button className="ghost-button" onClick={()=>renamePlaylist(page.idValue)}>{trUi("Rename")}</button><button className="ghost-button" onClick={()=>deletePlaylist(page.idValue)}>{trUi("Delete playlist")}</button></div>}</div></div>{['album','playlist'].includes(page.id)&&<PlaylistTools detail={detail} playlistId={page.idValue} isPlaylist={page.id==='playlist'} api={api} onUpdate={updated=>setDetail(old=>({...old,...updated,entry:updated?.entry??old?.entry}))} onSocial={id=>setPage({id:'social',idValue:id})} onFavoriteAll={favoriteAllPlaylist} onArtwork={uploadCover} onError={setError} search={playlistQuery} onSearch={setPlaylistQuery} viewer={user?.username}/>}{detail.album?.length?<AlbumRow items={detail.album} title={trUi("Albums")} onClick={openAlbum}/>:null}{detailSongs.length>0?<section className="shelf"><div className="shelf-title"><h2>{trUi("Tracks")}</h2></div>{!filteredDetailSongs.length&&<p className="empty-state">{trUi("No songs match this search.")}</p>}<SongList key={page.idValue+":"+playlistQuery} songs={filteredDetailSongs} onPlay={playTracks} onQueueNext={playNext} onQueueLast={addToQueue} currentTrack={currentTrack} starred={starred} onFavorite={favorite} onAdd={openPlaylistPicker} onSave={androidApp?saveOffline:undefined} onArtist={openArtistSong} onAlbum={openAlbumSong} onRemove={page.id==='playlist'?(_i,song)=>removeFromPlaylist(page.idValue,song._playlistIndex,song.id):undefined}
  selectionKey={page.id+':'+page.idValue} onBulkAction={bulkAction} onDeleteRecording={song=>bulkAction('delete-recording',[song])}/></section>:null}</>:<div className="loading-block"><LoaderCircle className="spin"/> {trUi("Loading music…")}</div>;
  return <div className={'app-shell '+(!androidApp?'web-listening-workspace ':'')+'page-'+page.id+' '+(playing?'music-is-playing':'music-is-paused')} style={!androidApp&&coverUrl((['album','artist','playlist'].includes(page.id)&&detail)||currentTrack||albums[0])?{'--album-backdrop':'url("'+coverUrl((['album','artist','playlist'].includes(page.id)&&detail)||currentTrack||albums[0])+'")'}:undefined}><Sidebar page={page} setPage={setPage} user={user} logout={logout} playlists={home?.playlists}/><div className="main-column"><header className="topbar"><div className="topbar-left"><button className="icon-button" onClick={()=>setPage({id:'home'})} title={trUi("Home")}><Home size={18}/></button><button type="button" className="topbar-search" title={trUi('Search')} aria-label={trUi('Search')} onClick={openSearch}><Search size={20}/></button></div><div className="topbar-right"><LanguageToggle/>{androidApp&&<><span className="server-dot"/><span className="connected">{trUi("Your private library")}</span></>}{androidApp&&<button className="native-offline-link" title={trUi("Open downloaded music")} onClick={()=>nativeCommand("openOffline")}><ArrowDownToLine size={15}/> {trUi("Offline")}</button>}<label className="quality-control" title={trUi("Playback quality")}><SlidersHorizontal size={14}/><select aria-label={trUi("Playback quality")} value={quality} onChange={e=>changeQuality(e.target.value)}><option value="original">{trUi("Original · Lossless")}</option><option value="balanced">{trUi("High · 320 kbps")}</option><option value="saver">{trUi("Data Saver · 128 kbps")}</option></select></label><button className="header-avatar" title={trUi("Open community profile")} onClick={()=>setPage({id:'social'})}>{socialSelf?.has_avatar?<img className="header-profile-photo" src={`/api/social/profiles/${encodeURIComponent(user.username.toLowerCase())}/avatar?v=${socialAvatarVersion}`} alt={trUi("My profile")}/>:user.username.slice(0,1).toUpperCase()}</button></div></header><main className="content">{error&&<div className="inline-error"><span>{trUi(error)}</span><button onClick={()=>setError('')}><X size={17}/></button></div>}
    {deletionNotice&&<div className="import-notice" role="status"><Check size={17}/><span>{trUi(deletionNotice)}</span>
      <button type="button" className="icon-button" onClick={()=>setDeletionNotice('')} aria-label={trUi("Dismiss NAS removal notice")}><X size={16}/></button></div>}{main}{androidApp&&<footer className="page-footer">JOBBI MUSIC <span>·</span> {trUi("YOUR LIBRARY, REIMAGINED.")}</footer>}</main></div>
    <audio ref={audio}
      onTimeUpdate={e=>{
        const a=e.currentTarget,state=playback.current;
        if(state.task||state.blocked||state.id!==currentTrack?.id)return;
        if(Number.isFinite(a.currentTime)){
          // Error/EOF can reset the media clock. Do not lose the checkpoint.
          if(!a.error&&!a.ended&&!a.seeking){
            if(state.wantsPlay&&state.position>5&&a.currentTime<1){recoverInterrupted(a);return;}
            state.position=a.currentTime;
          }
          setPosition(a.error||a.ended?Math.max(state.position,a.currentTime):a.currentTime);
        }
        trackListen(a);
      }}
      onPlay={e=>{if(!playback.current.task&&!playback.current.blocked){setPlaying(true);trackListen(e.currentTarget);}}}
      onPause={e=>{if(!playback.current.task){setPlaying(false);trackListen(e.currentTarget);}}}
      onSeeking={e=>trackListen(e.currentTarget)}
      onLoadedMetadata={e=>{const decoded=e.currentTarget.duration;if(e.currentTarget.readyState>=1&&Number.isFinite(decoded)&&e.currentTarget.currentSrc===new URL(e.currentTarget.getAttribute("src")||"",location.href).href)playback.current.expected=Math.max(playback.current.expected||0,decoded);setLength(expectedEnd(currentTrack?.duration,playback.current.expected))}}
      onDurationChange={e=>{const decoded=e.currentTarget.duration;if(e.currentTarget.readyState>=1&&Number.isFinite(decoded)&&e.currentTarget.currentSrc===new URL(e.currentTarget.getAttribute("src")||"",location.href).href)playback.current.expected=Math.max(playback.current.expected||0,decoded);setLength(expectedEnd(currentTrack?.duration,playback.current.expected))}}
      onEnded={e=>{trackListen(e.currentTarget);handleAudioEnded(e)}}
      onError={e=>{if(e.currentTarget.error)recoverInterrupted(e.currentTarget);}}/>
    <div className={`player ${currentTrack?'player-active':''} ${playing?'player-playing':'player-paused'} ${androidApp?'':feishinPlayer['controls-grid']}`}><div className="player-song"><button className="player-open" aria-label={currentTrack?'Open now playing for '+currentTrack.title:'Nothing playing'} onClick={()=>openNowPlaying()} disabled={!currentTrack}><Art item={currentTrack} size="small"/>{currentTrack&&<span className="jobbi-mini-viz" aria-hidden="true"><i/><i/><i/><i/></span>}<div className="player-song-text"><strong>{currentTrack?.title||'Nothing playing yet'}</strong><span>{currentTrack?.artist||'Your soundtrack starts here'}</span></div></button>{currentTrack&&androidApp&&<button className="icon-button" title={trUi("Download this song to Android")} onClick={()=>saveOffline(currentTrack)}><ArrowDownToLine size={18}/></button>}{currentTrack&&<button className="icon-button queue-mobile-open" aria-label={trUi("Open queue")} title={trUi("Up Next")} onClick={()=>setPanel('queue')}><ListMusic size={18}/></button>}{currentTrack&&<button className={`icon-button ${starred.has(currentTrack.id)?'hearted':''}`} onClick={()=>favorite(currentTrack).catch(()=>{})} aria-label={trUi("Favorite current song")} aria-pressed={starred.has(currentTrack.id)} title={trUi("Favorite")}><Heart size={18} fill={starred.has(currentTrack.id)?'currentColor':'none'}/></button>}</div>
    <div className={'player-center '+(androidApp?'':feishinPlayer['center-grid-item'])}><div className="playback-controls"><button className={`icon-button ${shuffle?'control-on':''}`} onClick={toggleShuffle} title={trUi("Shuffle upcoming tracks")}><Shuffle size={16}/></button><button className="icon-button player-previous" title={trUi("Previous song")} aria-label={trUi("Previous song")} onClick={prev} disabled={!currentTrack}><SkipBack size={19} fill="currentColor"/></button><button className="play-round" onClick={toggle} disabled={!currentTrack}>{playing?<Pause size={18} fill="currentColor"/>:<Play size={18} fill="currentColor"/>}</button><button className="icon-button player-next" title={trUi("Next song")} aria-label={trUi("Next song")} onClick={next} disabled={!currentTrack}><SkipForward size={19} fill="currentColor"/></button><button className={`icon-button ${repeat?'control-on':''}`} onClick={()=>setRepeat(v=>!v)} title={trUi("Repeat")}><Repeat2 size={16}/></button></div><div className="seek"><small>{duration(position)}</small><input aria-label={trUi("Seek in song")} type="range" min="0" max={Math.max(length,1)} step=".1" value={cappedPosition(position,length)} style={{'--seek-progress':progressPercent(position,length)+'%'}} onChange={e=>seekTo(Number(e.target.value))} disabled={!currentTrack||!length}/><small>{duration(length)}</small></div></div>
    <div className="player-extras"><button className={`icon-button ${panel==='lyrics'?'control-on':''}`} title={trUi("Lyrics")} onClick={()=>openNowPlaying('lyrics')} disabled={!currentTrack}><Mic2 size={18}/></button><button className={`icon-button ${panel==='queue'?'control-on':''}`} title={trUi("Queue")} aria-label={trUi("Open queue")} onClick={()=>setPanel(panel==='queue'?null:'queue')}><ListMusic size={19}/></button><Volume2 size={18}/><input type="range" min="0" max="1" step=".01" value={volume} onChange={e=>setVolume(Number(e.target.value))} aria-label={trUi("Volume")}/></div></div>
    {nowPlayingOpen&&currentTrack&&<NowPlaying webLayout={!androidApp}
      track={currentTrack} queue={queue} currentIndex={currentIndex}
      playing={playing} position={position} length={length} mode={nowPlayingMode}
      setMode={setNowPlayingMode} lyrics={lyrics} lyricsLoading={lyricsLoading}
      onClose={()=>setNowPlayingOpen(false)} onToggle={toggle} onNext={next} onPrev={prev}
      onSeek={seekTo}
      onSelect={setCurrentIndex}
      onMove={moveUpcoming} onRemove={removeFromQueue} onClear={clearQueue}
      onPlayNext={playNext} onAddToQueue={addToQueue}
      sleepMinutes={sleepMinutes} onSleepTimer={changeSleepTimer}
      favorited={starred.has(currentTrack.id)}
      onFavorite={()=>favorite(currentTrack).catch(e=>setError(e.message))}
      onAdd={()=>{openPlaylistPicker(currentTrack);setNowPlayingOpen(false)}}
      onDownload={androidApp?()=>saveOffline(currentTrack):null}
      onDeleteRecording={()=>{setNowPlayingOpen(false);bulkAction('delete-recording',[currentTrack])}}
      onArtist={()=>{setNowPlayingOpen(false);openArtistSong(currentTrack)}}
      onAlbum={()=>{setNowPlayingOpen(false);openAlbumSong(currentTrack)}}
      onShare={()=>{const details=`${currentTrack.artist||'Unknown artist'} — ${currentTrack.title||'Unknown track'} · Jobbi Music`;navigator.clipboard?.writeText(details).catch(()=>{});}}
      shuffle={shuffle} repeat={repeat} onShuffle={toggleShuffle}
      onRepeat={()=>setRepeat(v=>!v)}/>}
    <nav className="mobile-nav" aria-label={trUi("Main navigation")}>{navs.map(n=><button key={n.id} type="button" aria-label={trUi(n.label)} className={page.id===n.id?'selected':''} onClick={()=>{setPage({id:n.id});setMobileMore(false)}}><n.icon size={21} strokeWidth={2}/><span>{trUi(n.id==='home'?'Home':n.id==='library'?'Library':n.id==='social'?'Friends':n.label)}</span></button>)}<button type="button" aria-label={trUi("More options")} aria-expanded={mobileMore} className={mobileMore||['favorites','settings','admin'].includes(page.id)?'selected':''} onClick={()=>setMobileMore(v=>!v)}><MoreHorizontal size={22}/><span>{trUi("More")}</span></button></nav>
    {mobileMore&&<div className="mobile-more-backdrop" onClick={()=>setMobileMore(false)}><div className="mobile-more-sheet" role="dialog" aria-label={trUi("More navigation")} onClick={e=>e.stopPropagation()}><div className="mobile-more-heading"><strong>{trUi("More in Jobbi Music")}</strong><button aria-label={trUi("Close menu")} onClick={()=>setMobileMore(false)}><X size={20}/></button></div><button onClick={()=>{setPage({id:'favorites'});setMobileMore(false)}}><Heart size={19}/> {trUi("Favorites")}</button><button onClick={()=>{setPage({id:'settings'});setMobileMore(false)}}><SlidersHorizontal size={19}/> {trUi("Settings")}</button><button onClick={()=>{setPage({id:'transfer'});setMobileMore(false)}}><FileUp size={19}/> {trUi("Import Spotify / Apple Music")}</button>{user.admin&&<button onClick={()=>{setPage({id:'admin'});setMobileMore(false)}}><Settings2 size={19}/> {trUi("Admin console")}</button>}{androidApp&&<button onClick={()=>{nativeCommand('openOffline');setMobileMore(false)}}><ArrowDownToLine size={19}/> {trUi("Downloads & offline")}</button>}</div></div>}
    {invidiousSong&&<div className="panel-backdrop" onClick={()=>setInvidiousSong(null)}><aside className="side-panel" onClick={e=>e.stopPropagation()}><header><div><span className="eyebrow">{trUi("ALTERNATE SOURCE")}</span><h2>{trUi("Import audio")}</h2></div><button className="icon-button" onClick={()=>setInvidiousSong(null)}><X size={22}/></button></header><form className="import-form" onSubmit={submitInvidious}><label>{trUi("Track title")}<input required maxLength={200} value={videoTitle} onChange={e=>setVideoTitle(e.target.value)}/></label><label>{trUi("Artist")}<input required maxLength={140} value={videoArtist} onChange={e=>setVideoArtist(e.target.value)}/></label><p>{trUi("Source channel:")} {invidiousSong.artist}. Saved to your NAS music library. Available captions are saved as synced lyrics; indexing happens automatically. Up to 15 minutes per recording.</p><button className="primary wide" type="submit" disabled={importBusy}>{importBusy?<LoaderCircle className="spin" size={16}/>:<ArrowDownToLine size={16}/>} {trUi("Import audio to NAS")}</button></form></aside></div>}
    {importSong&&<div className="panel-backdrop" onClick={()=>setImportSong(null)}><aside className="side-panel" onClick={e=>e.stopPropagation()}><header><div><span className="eyebrow">{trUi("IMPORT AUDIO")}</span><h2>{trUi("Import song to NAS")}</h2></div><button className="icon-button" onClick={()=>setImportSong(null)}><X size={22}/></button></header><form onSubmit={submitImport} className="import-form"><p className="import-filename">{importSong.filename?.split(/[\\/]/).pop()}</p><p>{trUi("Source:")} {importSong.username||'Unknown peer'} · {(Number(importSong.size)/1048576).toFixed(1)} MB</p><label>{trUi("Artist")}<input value={importArtist} maxLength="180" onChange={e=>setImportArtist(e.target.value)} required placeholder={trUi("Artist name")}/></label><label>{trUi("Track title")}<input value={importTitle} maxLength="180" onChange={e=>setImportTitle(e.target.value)} required placeholder={trUi("Song title")}/></label><button type="submit" className="primary wide" disabled={importBusy||!importArtist.trim()||!importTitle.trim()}>{importBusy?<LoaderCircle className="spin" size={16}/>:<ArrowDownToLine size={16}/>} {trUi("Queue import")}</button></form></aside></div>}
    {removalBusy&&!songRemoval&&<div className="inline-removal-loading" role="status"><LoaderCircle size={16} className="spin"/> {trUi("Checking playlists before removal…")}</div>}
    {songRemoval&&<DeletionDialog reviews={songRemoval} busy={removalBusy} onCancel={()=>setSongRemoval(null)} onConfirm={confirmSongRemoval}/>}
    {bulkTask&&<div className="panel-backdrop" onClick={()=>setBulkTask(null)}>
      <aside className="side-panel" onClick={e=>e.stopPropagation()}>
        <header><div><span className="eyebrow">{trUi("BULK ACTION")}</span><h2>{trUi(bulkTask.action==='move'?"Move songs":"Add songs to playlist")}</h2></div>
        <button className="icon-button" onClick={()=>setBulkTask(null)}><X size={22}/></button></header>
        <p>{bulkTask.items.length} {trUi("selected songs.")} {trUi(bulkTask.action==='move'?"The source entries will only be removed after copying succeeds.":"Original playlist entries remain untouched.")}</p>
        <div className="queue-content">{(home?.playlists||[]).filter(p=>bulkTask.action!=='move'||p.id!==bulkTask.source).map(p=>
          <button key={p.id} className="queue-item" disabled={playlistBusy} onClick={()=>bulkToPlaylist(p.id)}>
            <ListMusic size={19}/><div><strong>{p.name}</strong><small>{p.songCount||0} {trUi("tracks")}</small></div><Plus size={19}/>
          </button>)}</div>
      </aside>
    </div>}
    {pickerSong&&<div className="panel-backdrop" onClick={()=>setPickerSong(null)}><aside className="side-panel" onClick={e=>e.stopPropagation()}><header><div><span className="eyebrow">{trUi("YOUR PLAYLISTS")}</span><h2>{trUi("Add to playlist")}</h2></div><button className="icon-button" onClick={()=>setPickerSong(null)}><X size={22}/></button></header><p>{pickerSong.title} · {pickerSong.artist}</p><div className="queue-content">{(home?.playlists||[]).map(p=><button className="queue-item" key={p.id} disabled={playlistBusy} onClick={()=>addToPlaylist(p.id)}><ListMusic size={19}/><div><strong>{p.name}</strong><small>{p.songCount||0} {trUi("songs")}</small></div><Plus size={19}/></button>)}{!(home?.playlists||[]).length&&<p>{trUi("Make your first playlist under Your Library.")}</p>}</div></aside></div>}
    {panel&&<div className="panel-backdrop" onClick={()=>setPanel(null)}><aside className="side-panel" onClick={e=>e.stopPropagation()}><header><div><span className="eyebrow">{trUi("NOW PLAYING")}</span><h2>{trUi(panel==='queue'?"Up next":"Lyrics")}</h2></div><button className="icon-button" onClick={()=>setPanel(null)}><X size={22}/></button></header>{panel==='queue'?<div className="queue-manager">
        <div className="queue-manager-toolbar"><p>{queue.length ? queue.length-currentIndex-1 : 0} upcoming · {queue.length} total</p>
          <button type="button" className="ghost-button" onClick={clearQueue} disabled={currentIndex>=queue.length-1}>{trUi("Clear upcoming")}</button></div>
        <div className="queue-content" aria-label={trUi("Playback queue")}>
          {queue.map((s,i)=><div className={`queue-manage-row ${i===currentIndex?'selected':''}`} key={i}>
            <button className="queue-item" type="button" onClick={()=>setCurrentIndex(i)} aria-label={'Play '+s.title+' from queue'}>
              <Art item={s} size="tiny"/><div><strong>{s.title}</strong><small>{s.artist}</small></div>{i===currentIndex&&<Waves size={18}/>}
            </button>
            {i>currentIndex&&<div className="queue-manage-actions">
              <button type="button" aria-label={'Move '+s.title+' up'} disabled={i===currentIndex+1}
                onClick={()=>moveUpcoming(i,i-1)}><ArrowUp size={16}/></button>
              <button type="button" aria-label={'Move '+s.title+' down'} disabled={i===queue.length-1}
                onClick={()=>moveUpcoming(i,i+1)}><ArrowDown size={16}/></button>
              <button type="button" aria-label={'Remove '+s.title+' from queue'}
                onClick={()=>removeFromQueue(i)}><X size={16}/></button>
            </div>}
          </div>)}
        </div></div>:<div className="lyrics-content"><Art item={currentTrack} size="big"/><h3>{currentTrack?.title}</h3><p>{currentTrack?.artist}</p>{(lyrics?.structuredLyrics||[]).length?<div className="lyrics-lines">{lyrics.structuredLyrics.flatMap((o,i)=>(o.line||[]).map((l,j)=><p key={`${i}-${j}`}>{l.value||'♪'}</p>))}</div>:<div className="lyrics-empty"><Mic2 size={24}/><p>{trUi("No synced lyrics found for this track.")}</p><small>{trUi("Your existing LRCLIB downloader may be able to add them.")}</small></div>}</div>}</aside></div>}
  </div>;
}
function DeletionDialog({reviews,busy,onCancel,onConfirm}){
  const {trUi}=useLanguage();
  const dialog=useRef(null);
  useEffect(()=>{const modal=dialog.current;modal.showModal();return()=>modal.close()},[]);
  const references=reviews.reduce((n,r)=>n+(Number(r.referenceCount)||r.references?.length||0),0);
  return <dialog ref={dialog} className="delete-recording-dialog" aria-labelledby="delete-recording-title" aria-describedby="delete-recording-warning"
    onCancel={event=>{event.preventDefault();if(!busy)onCancel()}}>
    <h2 id="delete-recording-title">{trUi("Delete permanently?")}</h2>
    <p className="delete-recording-name">{reviews.length===1?(reviews[0].song.title||reviews[0].song.name)+' — '+(reviews[0].song.artist||''):reviews.length+' '+trUi("recordings")}</p>
    <p id="delete-recording-warning">{trUi("This permanently deletes the audio from the shared NAS for everyone. It cannot be undone.")}</p>
    {references>0&&<p className="delete-recording-usage">{references} {trUi("known playlist or favorite references may be affected.")}</p>}
    <p className="delete-recording-usage">{trUi("Private playlists and Favorites may also be affected.")}</p>
    <div className="delete-recording-actions">
      <button type="button" className="ghost-button" autoFocus disabled={busy} onClick={onCancel}>{trUi("No")}</button>
      <button type="button" className="primary delete-recording-confirm" disabled={busy} onClick={onConfirm}>{busy?<LoaderCircle className="spin" size={16}/>:<Trash2 size={16}/>} {trUi(busy?"Deleting…":"Yes, delete")}</button>
    </div>
  </dialog>;
}
function RecommendationShelf({title,subtitle,songs,onPlay,onOpen,currentTrack,showPlays=false,compact=false}){
  const {trUi}=useLanguage();
  if(!Array.isArray(songs)||!songs.length)return null;
  const valid=songs.filter(item=>item?.id);
  if(!valid.length)return null;
  return <section className={'shelf recommendation-shelf'+(compact?' compact':'')}>
    <div className="shelf-title"><div><h2>{onOpen?<button type="button" className="shelf-open-title" onClick={()=>onOpen(title,subtitle)}>{title} <ArrowRight size={18}/></button>:title}</h2>{subtitle&&<p className="shelf-tagline">{subtitle}</p>}</div>
      <button type="button" className="ghost-button" onClick={()=>onPlay(valid,0)}
        aria-label={'Play all '+title}><Play size={16}/> {trUi("Play mix")}</button>
    </div>
    <div className="recommendation-tracks">
      {valid.slice(0,16).map((song,index)=><button type="button" className={'recommendation-track'+(currentTrack?.id===song.id?' is-playing':'')}
        aria-current={currentTrack?.id===song.id?'true':undefined} key={song.id+':'+index} onClick={()=>onPlay(valid,index)}
        aria-label={'Play '+(song.title||'track')+' from '+title}>
        <Art item={song} size="tiny"/>
        <span className="recommendation-track-copy"><strong>{song.title||'Untitled'}</strong><small>{song.artist||'Unknown artist'}</small></span>
        {showPlays&&<span className="recommendation-play-count">{song.playCount||0} {trUi("plays")}</span>}
        <Play size={14} className="recommendation-track-play"/>
      </button>)}
    </div>
  </section>;
}
function Favorites({deletedSongIds,currentTrack,playTracks,onQueueNext,onQueueLast,favorite,openAlbum,starred,onAdd,onSave,onArtist,onAlbum,onBulkAction,onDeleteRecording}){
  const {trUi}=useLanguage();
  const [data,setData]=useState(null);const[err,setErr]=useState('');useEffect(()=>{api('/api/starred').then(setData).catch(e=>setErr(e.message))},[starred]);
  const [query,setQuery]=useState('');
  const allSongs=(data?.song||[]).filter(song=>!deletedSongIds.has(song.id));
  const songs=allSongs.filter(song=>matchesCollectionSong(song,query));
  return <>{err&&<p>{err}</p>}<AlbumRow items={data?.album||[]} title={trUi("Favorite albums")} onClick={openAlbum}/><section className="shelf"><div className="shelf-title"><h2>{trUi("Favorite songs")}</h2>
      <button type="button" className="primary" disabled={!songs.length}
        onClick={()=>{
          const shuffled=[...songs];
          for(let i=shuffled.length-1;i>0;i--){
            const j=Math.floor(Math.random()*(i+1));
            [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
          }
          playTracks(shuffled,0);
        }}><Shuffle size={16}/> {trUi("Shuffle Favorites")}</button></div><label className="collection-song-search"><Search size={18}/><input aria-label={trUi("Search Favorite songs")} placeholder={trUi("Search Favorite songs")} value={query} onChange={e=>setQuery(e.target.value)}/></label>{songs.length?<SongList key={query} songs={songs} currentTrack={currentTrack} onPlay={playTracks} onQueueNext={onQueueNext} onQueueLast={onQueueLast} onFavorite={favorite} starred={starred} onAdd={onAdd} onSave={onSave} onArtist={onArtist} onAlbum={onAlbum} selectionKey="favorites" onBulkAction={onBulkAction} onDeleteRecording={onDeleteRecording}/>:<div className="empty-state"><Heart size={28}/><p>{trUi(query.trim()?"No songs match this search.":"Tap a heart on any song to save it here.")}</p></div>}</section></>;
}
createRoot(document.getElementById('root')).render(<LanguageProvider><App/></LanguageProvider>);

