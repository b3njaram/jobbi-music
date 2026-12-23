import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreStream,expectedEnd} from '../src/player-recovery.js';

class FakeMedia extends EventTarget {
  src='';readyState=0;duration=NaN;seeking=false;error=null;paused=false;
  time=0;seekTarget=null;
  get currentTime(){return this.time;}
  set currentTime(value){this.seekTarget=value;this.seeking=true;}
  getAttribute(name){return name==='src'?this.src:null;}
  load(){this.readyState=0;this.time=0;this.duration=NaN;this.error=null;this.seeking=false;}
  pause(){this.paused=true;}
  metadata(duration){this.duration=duration;this.readyState=1;this.dispatchEvent(new Event('loadedmetadata'));}
  landed(position){this.time=position;this.seeking=false;this.readyState=2;this.dispatchEvent(new Event('seeked'));}
}
test('replacement does not finish before verified seek and decoded audio',async()=>{
  const player=new FakeMedia();
  let restored=false;
  const promise=restoreStream(player,'/original',120).then(v=>{restored=true;return v;});
  player.metadata(240);
  assert.equal(player.seekTarget,120);assert.equal(player.paused,true);
  await Promise.resolve();assert.equal(restored,false);
  player.landed(120.5);
  assert.equal(await promise,120.5);
});
test('browser silently clamps seek to zero: fail closed instead of playing from zero',async()=>{
  const player=new FakeMedia();
  const result=restoreStream(player,'/original',120,{timeoutMs:15});
  player.metadata(240);player.landed(0);
  await assert.rejects(result,/Timed out/);
  assert.equal(player.paused,true);
});
test('truncated original is rejected before seek',async()=>{
  const player=new FakeMedia();
  const result=restoreStream(player,'/original',120);
  player.metadata(100);
  await assert.rejects(result,/ends before/);
  assert.equal(player.seekTarget,null);
});
test('metadata may be infinite, but seek still must be verified',async()=>{
  const player=new FakeMedia();
  const result=restoreStream(player,'/original',120);
  player.metadata(Infinity);player.landed(120);
  assert.equal(await result,120);
});
test('a new track cancels stale recovery callbacks',async()=>{
  const player=new FakeMedia(),controller=new AbortController();
  const result=restoreStream(player,'/old',120,{signal:controller.signal});
  controller.abort();player.src='/new';player.metadata(180);
  await assert.rejects(result,/cancelled/);
  assert.equal(player.seekTarget,null);
});
test('replacement network failure rejects rather than attempting playback',async()=>{
  const player=new FakeMedia();
  const result=restoreStream(player,'/original',120);
  player.error={code:2};player.dispatchEvent(new Event('error'));
  await assert.rejects(result,/failed/);
});
test('expected end accounts for actual duration and catalog duration',()=>{
  assert.equal(expectedEnd(180,240),240);
  assert.equal(expectedEnd(240,120),240);
  assert.equal(expectedEnd(240,Infinity),240);
});
