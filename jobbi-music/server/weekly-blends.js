import crypto from 'node:crypto';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
// Monday 00:00 UTC. The integer is stable across time zones.
export const blendWeek=(now=Date.now())=>Math.floor((now+3*86400000)/(7*86400000));
export function blendTitle(names){
  const list=names.length===2?names.join(' and '):names.slice(0,-1).join(', ')+', and '+names.at(-1);
  return list.slice(0,94).trim()+' blend';
}
// Match distinct recordings to equal participant slots, using augmenting paths
// to avoid overlap causing a shortage when a balanced allocation is possible.
export function weeklyBlend(picks,week=blendWeek(),size=40){
  const names=Object.keys(picks).sort();
  if(names.length<2||names.length>10)return [];
  const shift=((week%names.length)+names.length)%names.length;
  const rotated=[...names.slice(shift),...names.slice(0,shift)];
  const group=JSON.stringify(names);
  const candidates=new Map(rotated.map(name=>[name,[...new Map(picks[name].map(t=>[t.track_id,t])).values()]
    .map(t=>({t,hash:digest(JSON.stringify([group,week,name,t.track_id]))}))
    .sort((a,b)=>a.hash.localeCompare(b.hash)).map(x=>x.t)]));
  const slots=[];
  const byTrack=new Map(),bySlot=new Map();
  function assign(slot,seen){
    const name=slots[slot];
    for(const t of candidates.get(name)){
      if(seen.has(t.track_id))continue;
      seen.add(t.track_id);
      const previous=byTrack.get(t.track_id);
      if(previous===undefined||assign(previous,seen)){
        byTrack.set(t.track_id,slot);bySlot.set(slot,{...t,id:t.track_id,addedBy:name});return true;
      }
    }
    return false;
  }
  // Give each participant one slot per round while they have unique tracks.
  // When someone runs out, allow other participants to fill the remaining slots.
  while(slots.length<size){
    const previousSize=slots.length;
    for(const name of rotated){
      if(slots.length===size)break;
      const slot=slots.length;
      slots.push(name);
      if(!assign(slot,new Set()))slots.pop();
    }
    if(slots.length===previousSize)break;
  }
  return [...bySlot.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
}
