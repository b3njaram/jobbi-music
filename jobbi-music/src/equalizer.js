// Five independently adjustable bands; the same nominal centers and presets
// are used on native devices. Settings are local, never added to library files.
export const BANDS=[60,230,910,3600,14000];
export const PRESETS={
  Flat:[0,0,0,0,0], 'Bass Boost':[6,3,0,0,0], 'Bass Reducer':[-6,-3,0,0,0],
  'Treble Boost':[0,0,0,3,6], 'Vocal Boost':[-3,-1,4,4,1],
  Pop:[-1,2,4,2,-1], Rock:[4,2,-2,2,4], 'Hip-Hop':[5,3,0,1,3],
  Electronic:[5,2,0,2,5], Jazz:[3,1,0,2,3], Classical:[3,0,-1,1,3],
  Acoustic:[3,1,1,3,2], 'Late Night':[ -3,-1,2,1,-3]
};
export const EQ_KEY='jobbi-equalizer-v1';
export const clampGain=value=>typeof value==='number'&&Number.isFinite(value)?Math.max(-12,Math.min(12,Math.round(value))):0;
export function normalizeEQ(value){
  const gains=BANDS.map((_,i)=>clampGain(value?.gains?.[i]));
  const preset=Object.keys(PRESETS).find(name=>PRESETS[name].every((gain,i)=>gain===gains[i]))||'Custom';
  return {enabled:value?.enabled===true,gains,preset};
}
export function readEQ(storage){
  try{return normalizeEQ(JSON.parse(storage.getItem(EQ_KEY)))}catch{return normalizeEQ(null)}
}
export function setPreset(state,name){
  return normalizeEQ({...state,enabled:true,gains:PRESETS[name]||state.gains});
}
export function headroom(gains){return -gains.reduce((sum,gain)=>sum+Math.max(0,gain),0)}
export function createEQGraph(element,Context=globalThis.AudioContext||globalThis.webkitAudioContext){
  if(!Context)throw new Error('This browser does not support audio equalization.');
  const context=new Context();
  let source;
  try{
    const preamp=context.createGain();
    const filters=BANDS.map(frequency=>{
      const filter=context.createBiquadFilter();
      filter.type='peaking';filter.frequency.value=Math.min(frequency,context.sampleRate*.475);
      filter.Q.value=1;filter.gain.value=0;return filter;
    });
    // Create the media source last; a media element can only be attached once.
    source=context.createMediaElementSource(element);
    let tail=source;for(const node of [preamp,...filters,context.destination]){tail.connect(node);tail=node;}
    return {element,context,apply(value){
      const state=normalizeEQ(value),gains=state.enabled?state.gains:BANDS.map(()=>0);
      preamp.gain.setTargetAtTime(10**(headroom(gains)/20),context.currentTime,.035);
      filters.forEach((filter,i)=>filter.gain.setTargetAtTime(gains[i],context.currentTime,.035));
    },resume(){return context.resume()},close(){source.disconnect();return context.close()}};
  }catch(error){void context.close().catch(()=>{});throw error}
}
