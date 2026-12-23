// A media element can accept currentTime without actually seeking (particularly
// on an unseekable transcode). Never start a replacement until it confirms the
// requested position. Each operation is abortable when the selected song changes.
export function restoreStream(player, src, position, {signal, timeoutMs=20000}={}) {
  return new Promise((resolve,reject)=>{
    let seeking=false, timer, settled=false;
    const target=Math.max(0,Number(position)||0);
    const events=['loadedmetadata','durationchange','canplay','seeked','timeupdate','error'];
    const cleanup=()=>{
      clearTimeout(timer);
      for(const event of events)player.removeEventListener(event,inspect);
      signal?.removeEventListener('abort',abort);
    };
    const finish=(error)=>{
      if(settled)return;
      settled=true;cleanup();
      if(error)reject(error);else resolve(player.currentTime);
    };
    const abort=()=>finish(new Error('Playback restore cancelled'));
    function inspect(event){
      if(signal?.aborted)return abort();
      if(player.getAttribute('src')!==src)return abort();
      if(event?.type==='error'&&player.error)return finish(new Error('Replacement stream failed'));
      if(player.readyState<1)return;
      if(target>0){
        if(Number.isFinite(player.duration)&&player.duration<target+0.25)
          return finish(new Error('Replacement recording ends before the saved position'));
        if(!seeking){
          seeking=true;
          try{player.currentTime=target;}catch{return finish(new Error('Replacement stream cannot seek'));}
        }
        // A seek may be asynchronous or rejected/clamped to zero.
        if(player.seeking||Math.abs(player.currentTime-target)>Math.min(1.5,target/2))return;
      }
      // HAVE_CURRENT_DATA: the browser has decoded data at the new position.
      if(player.readyState>=2)finish();
    }
    if(signal?.aborted)return abort();
    for(const event of events)player.addEventListener(event,inspect);
    signal?.addEventListener('abort',abort,{once:true});
    timer=setTimeout(()=>finish(new Error('Timed out restoring the saved playback position')),timeoutMs);
    try{
      player.pause();
      player.src=src;
      player.load();
      inspect();
    }catch(error){finish(error);}
  });
}
export const expectedEnd=(catalog,decoded)=>Math.max(
  Number.isFinite(Number(catalog))?Number(catalog):0,
  Number.isFinite(Number(decoded))?Number(decoded):0,0);
