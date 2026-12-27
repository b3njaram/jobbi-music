import {useLanguage} from './i18n.jsx';
import React,{useEffect,useRef,useMemo,useState} from 'react';
import {cappedPosition,progressPercent} from './player-math.js';
import {ArrowDown,ArrowDownToLine,ArrowUp,ChevronDown,Clock3,Disc3,Heart,ListMusic,Maximize2,Mic2,MoreHorizontal,Pause,Play,Plus,Repeat2,Share2,Shuffle,SkipBack,SkipForward,Volume2,Waves,X,Check,Trash2} from 'lucide-react';
const duration = s => {
  const x=Math.max(0,Math.floor(Number(s)||0));return `${Math.floor(x/60)}:${String(x%60).padStart(2,'0')}`;
};
const artUrl=t=>t?.coverArt||t?.id?`/api/cover/${encodeURIComponent(t.coverArt||t.id)}`:'';
const activeLineAt=(lines,sec)=>{
  if(!lines?.length)return -1;
  let index=-1;
  for(let i=0;i<lines.length;i++){if(lines[i].at===null)continue;if(lines[i].at>sec*1000)break;index=i;}
  return index;
};

export default function NowPlaying({
  webLayout=false,track,queue=[],currentIndex=0,playing,position=0,length=0,
  lyrics,lyricsLoading=false,mode,setMode,onClose,onToggle,onNext,onPrev,
  onSeek,onSelect,onMove,onRemove,onClear,onPlayNext,onAddToQueue,
  sleepMinutes=0,onSleepTimer,onFavorite,favorited,onAdd,onDownload,
  shuffle,repeat,onShuffle,onRepeat,onShare,onArtist,onAlbum,onDeleteRecording
}){
  const {trUi}=useLanguage();
  const lines=lyrics?.lines||[];
  const lineIndex=useMemo(()=>activeLineAt(lines,position),[lines,position]);
  const lyricRefs=useRef([]);
  const dialog=useRef(null);
  const [menuOpen,setMenuOpen]=useState(false);
  const artwork=artUrl(track);
  const swipeStart=useRef(null);
  const swipeDownStart=event=>{const t=event.touches[0];swipeStart.current=event.touches.length===1&&!event.target.closest('button,input,a')?{x:t.clientX,y:t.clientY}:null};
  const swipeDownEnd=event=>{const start=swipeStart.current;swipeStart.current=null;const t=event.changedTouches[0];if(start&&t&&t.clientY-start.y>65&&t.clientY-start.y>Math.abs(t.clientX-start.x)*1.4)onClose()};
  useEffect(()=>{if(!dialog.current)return;const prev=document.activeElement;dialog.current.focus({preventScroll:true});return()=>prev?.focus?.({preventScroll:true})},[]);
  useEffect(()=>{
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    const escape=e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}};
    window.addEventListener('keydown',escape);
    return()=>{document.body.style.overflow=previous;window.removeEventListener('keydown',escape)};
  },[onClose]);
  useEffect(()=>{
    if(mode!=='lyrics'||lineIndex<0)return;
    lyricRefs.current[lineIndex]?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  },[lineIndex,mode,track?.id]);
  if(!track)return null;
  return <div className={'immersive-player'+(webLayout?' web-now-playing':'')} role="dialog" aria-modal="true" aria-label={trUi("Now playing")} tabIndex={-1} ref={dialog}>
    <div className="immersive-backdrop" style={artwork?{backgroundImage:`linear-gradient(160deg,rgba(21,15,27,.6),rgba(14,13,20,.93)),url("${artwork}")`}:{}}/>
    <div className="immersive-shell">
      <header className="immersive-top" onTouchStart={swipeDownStart} onTouchEnd={swipeDownEnd} onTouchCancel={()=>{swipeStart.current=null}}>
        <button className="immersive-top-button" aria-label={trUi("Close now playing")} onClick={onClose}><ChevronDown size={25}/></button>
        <div className="immersive-heading"><span>{trUi("NOW PLAYING")}</span><button className="immersive-album-link" onClick={onAlbum} title={trUi("See album songs")}>{track.album||'Jobbi Music'}</button></div>
        <button className="immersive-top-button" aria-label={trUi("Track options")} aria-expanded={menuOpen} onClick={()=>setMenuOpen(v=>!v)}><MoreHorizontal size={25}/></button>
      </header>
      {menuOpen&&<div className="immersive-actions-menu">
        <button onClick={()=>{onFavorite();setMenuOpen(false)}}><Heart size={18}/> {trUi(favorited?"Remove favorite":"Add to favorites")}</button>
        <button onClick={()=>{onAdd();setMenuOpen(false)}}><Plus size={18}/> {trUi("Add to playlist")}</button>
        <button onClick={()=>{onPlayNext?.(track);setMenuOpen(false)}}><ListMusic size={18}/> {trUi("Play next")}</button>
        <button onClick={()=>{onAddToQueue?.(track);setMenuOpen(false)}}><ListMusic size={18}/> {trUi("Add to queue")}</button>
        <div className="immersive-sleep-options"><label htmlFor="immersive-sleep-timer"><Clock3 size={17}/> {trUi("Sleep timer")}</label>
          <select id="immersive-sleep-timer" value={sleepMinutes} onChange={event=>onSleepTimer?.(Number(event.target.value))}>
            <option value={0}>{trUi("Off")}</option><option value={15}>{trUi("15 minutes")}</option>
            <option value={30}>{trUi("30 minutes")}</option><option value={45}>{trUi("45 minutes")}</option>
            <option value={60}>{trUi("1 hour")}</option>
          </select>
        </div>
        {onDownload&&<button onClick={()=>{onDownload();setMenuOpen(false)}}><ArrowDownToLine size={18}/> {trUi("Save offline")}</button>}
        {onDeleteRecording&&<button onClick={()=>{setMenuOpen(false);onDeleteRecording()}}><Trash2 size={18}/> {trUi("Delete recording")}</button>}
        <button onClick={()=>{onShare();setMenuOpen(false)}}><Share2 size={18}/> {trUi("Copy track details")}</button>
      </div>}
      <div className="immersive-grid">
        <section className="immersive-art-area">
          <div className={`immersive-art ${playing?'is-playing':''}`} onTouchStart={swipeDownStart} onTouchEnd={swipeDownEnd} onTouchCancel={()=>{swipeStart.current=null}}>
            {artwork?<img src={artwork} alt={`${track.album||track.title} cover art`}/>:<div className="immersive-art-fallback"><Disc3 size={110}/></div>}
            <div className="immersive-art-glow"/>
          </div>
          <div className="immersive-track-head">
            <div className="immersive-title"><h2 title={track.title}>{track.title||trUi('Unknown track')}</h2><button className="immersive-artist-link" title={trUi("More songs by this artist")} onClick={onArtist}>{track.artist||trUi('Unknown artist')}</button></div>
            <button className={`immersive-like ${favorited?'hearted':''}`} aria-label={trUi(favorited?"Remove favorite":"Add favorite")} onClick={onFavorite}><Heart size={24} fill={favorited?'currentColor':'none'}/></button>
          </div>
          <div className="immersive-seek"><input aria-label={trUi("Seek in song")} type="range" min="0" max={Math.max(length,1)} step=".1" value={cappedPosition(position,length)} style={{'--seek-progress':progressPercent(position,length)+'%'}} disabled={!length} onChange={e=>onSeek(Number(e.target.value))}/><div><span>{duration(position)}</span><span>-{duration(Math.max(0,length-position))}</span></div></div>
          <div className="immersive-controls">
            <button className={shuffle?'active':''} onClick={onShuffle} title={trUi("Shuffle")} aria-label={trUi("Shuffle")}><Shuffle size={19}/></button>
            <button onClick={onPrev} title={trUi("Previous")} aria-label={trUi("Previous song")}><SkipBack size={31} fill="currentColor"/></button>
            <button className="immersive-main-play" onClick={onToggle} title={trUi(playing?"Pause":"Play")} aria-label={trUi(playing?"Pause":"Play")}>{playing?<Pause size={31} fill="currentColor"/>:<Play size={31} fill="currentColor"/>}</button>
            <button onClick={onNext} title={trUi("Next")} aria-label={trUi("Next song")}><SkipForward size={31} fill="currentColor"/></button>
            <button className={repeat?'active':''} onClick={onRepeat} title={trUi("Repeat")} aria-label={trUi("Repeat")}><Repeat2 size={20}/></button>
          </div>
          {!webLayout&&(<div className="immersive-bottom-actions">
            <button onClick={()=>setMode('lyrics')} className={mode==='lyrics'?'selected':''} aria-label={trUi("Show lyrics")}><Mic2 size={21}/><span>{trUi("Lyrics")}</span></button>
            <button onClick={()=>setMode('artwork')} className={mode==='artwork'?'selected':''} aria-label={trUi("Show artwork")}><Disc3 size={21}/><span>{trUi("Artwork")}</span></button>
            <button onClick={()=>setMode('queue')} className={mode==='queue'?'selected':''} aria-label={trUi("Show queue")}><ListMusic size={21}/><span>{trUi("Queue")}</span></button>
          </div>)}
        </section>
        <section className={`immersive-detail ${mode==='artwork'?'immersive-detail-artwork':''}`}>{webLayout&&(<div className="immersive-bottom-actions">
            <button onClick={()=>setMode('lyrics')} className={mode==='lyrics'?'selected':''} aria-label={trUi("Show lyrics")}><Mic2 size={21}/><span>{trUi("Lyrics")}</span></button>
            <button onClick={()=>setMode('artwork')} className={mode==='artwork'?'selected':''} aria-label={trUi("Show artwork")}><Disc3 size={21}/><span>{trUi("Artwork")}</span></button>
            <button onClick={()=>setMode('queue')} className={mode==='queue'?'selected':''} aria-label={trUi("Show queue")}><ListMusic size={21}/><span>{trUi("Queue")}</span></button>
          </div>)}
          {mode==='lyrics'?<div className="immersive-lyrics">
            <div className="immersive-detail-label"><Mic2 size={17}/> {trUi("LYRICS")} <span>{trUi(lyrics?.synced?'LIVE SYNC':'SCROLL TO READ')}</span></div>
            {lyricsLoading?<div className="immersive-lyrics-empty">{trUi("Finding lyrics for this song…")}</div>:
              lyrics?.available?<div className={`immersive-lyrics-scroll ${lyrics.synced?'sync':''}`} aria-label={trUi("Song lyrics")}>
                {lines.map((line,i)=><button key={i} ref={el=>lyricRefs.current[i]=el}
                  className={`immersive-lyric-line ${lyrics.synced&&i===lineIndex?'active':''} ${lyrics.synced&&i<lineIndex?'past':''}`}
                  onClick={()=>line.at!==null&&onSeek(line.at/1000)} title={line.at!==null?trUi('Jump to this line'):undefined}>{line.text||'♪'}</button>)}
                <div className="immersive-lyrics-end">♪</div>
              </div>:
              <div className="immersive-lyrics-empty"><Mic2 size={40}/><h3>{trUi("No lyrics available yet")}</h3><p>{trUi("Navidrome can read embedded lyrics and matching .lrc files beside music tracks. If lyrics aren't indexed yet, refresh the library after adding them.")}</p></div>}
            <div className="immersive-lyrics-foot">{trUi("Lyrics supplied by your private Navidrome library")}</div>
          </div>:mode==='queue'?<div className="immersive-queue">
            <div className="immersive-detail-label"><ListMusic size={17}/> {trUi("UP NEXT")} <span>{Math.max(0,queue.length-currentIndex-1)} UPCOMING</span></div>
            <div className="immersive-queue-toolbar"><span>{queue.length} {trUi("tracks · songs added manually play in order")}</span>
              <button type="button" onClick={onClear} disabled={currentIndex>=queue.length-1}>{trUi("Clear upcoming")}</button>
            </div>
            <div className="immersive-queue-items">{queue.map((item,i)=><div key={item.id+'-'+i}
              className={'immersive-queue-row '+(i===currentIndex?'current':'')}>
              <button type="button" className="immersive-queue-track" onClick={()=>onSelect(i)}
                aria-label={'Play '+item.title+' from queue'}>
                {artUrl(item)?<img src={artUrl(item)} alt=""/>:<Disc3 size={27}/>}
                <span><strong>{item.title||'Unknown'}</strong><small>{item.artist||'Unknown artist'}</small></span>
                {i===currentIndex&&<Waves size={17}/>}
              </button>
              {i>currentIndex&&<div className="immersive-queue-controls">
                <button type="button" aria-label={'Move '+item.title+' up'} disabled={i===currentIndex+1}
                  onClick={()=>onMove?.(i,i-1)}><ArrowUp size={17}/></button>
                <button type="button" aria-label={'Move '+item.title+' down'} disabled={i===queue.length-1}
                  onClick={()=>onMove?.(i,i+1)}><ArrowDown size={17}/></button>
                <button type="button" aria-label={'Remove '+item.title+' from queue'}
                  onClick={()=>onRemove?.(i)}><X size={16}/></button>
              </div>}
            </div>)}</div>
          </div>:<div className="immersive-art-caption">{webLayout?<><div className="playing-context"><span>{trUi("Now playing")}</span><h3>{track.title}</h3><p>{track.artist}</p><button type="button" className="playing-context-link" onClick={onAlbum}><Disc3 size={17}/>{track.album||trUi("Albums")}</button></div>{queue[currentIndex+1]&&<button type="button" className="playing-next" onClick={()=>setMode('queue')}><span>{trUi("Up next")}</span><strong>{queue[currentIndex+1].title}</strong><small>{queue[currentIndex+1].artist}</small><ListMusic size={22}/></button>}</>:<><Waves size={46}/><h3>{trUi("Every note, your way.")}</h3><p>{trUi("Beautiful music, from your personal collection.")}</p></>}</div>}
        </section>
      </div>
    </div>
  </div>;
}
