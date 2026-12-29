import test from 'node:test';
import assert from 'node:assert/strict';
import {BANDS,PRESETS,normalizeEQ,setPreset,headroom,createEQGraph,readEQ} from '../src/equalizer.js';
import {matchesCollectionSong} from '../src/collection-search.js';
import {endedTooEarly} from '../src/player-math.js';

test('all listening presets have five valid gains; malformed persisted values are bounded',()=>{
  for(const [name,gains] of Object.entries(PRESETS)){
    assert.equal(gains.length,BANDS.length);
    assert.equal(setPreset(normalizeEQ(null),name).preset,name);
    assert.ok(gains.every(g=>g>=-12&&g<=12));
  }
  assert.deepEqual(normalizeEQ({enabled:true,gains:[100,-100,NaN,'6',2.2]}).gains,[12,-12,0,0,2]);
  assert.equal(headroom([6,3,0,-2,1]),-10);
  assert.equal(readEQ({getItem(){throw Error('unavailable')}}).enabled,false);
});
test('audio graph uses actual peaking filters, smooth gains, headroom and flat bypass',()=>{
  const nodes=[];
  class FakeNode {
    constructor(kind){this.kind=kind;this.gain={value:0,setTargetAtTime:(v)=>{this.gain.value=v}};this.frequency={value:0};this.Q={value:0};nodes.push(this)}
    connect(other){this.next=other}
    disconnect(){}
  }
  class FakeContext{
    constructor(){this.sampleRate=44100;this.currentTime=0;this.destination=new FakeNode('output');this.state='running'}
    createGain(){return new FakeNode('preamp')}
    createBiquadFilter(){return new FakeNode('filter')}
    createMediaElementSource(){return new FakeNode('source')}
    resume(){return Promise.resolve()} close(){return Promise.resolve()}
  }
  const graph=createEQGraph({},FakeContext);
  const filters=nodes.filter(n=>n.kind==='filter');
  assert.deepEqual(filters.map(n=>n.frequency.value),BANDS);
  assert.ok(filters.every(n=>n.type==='peaking'));
  graph.apply(setPreset(normalizeEQ(null),'Bass Boost'));
  assert.deepEqual(filters.map(n=>n.gain.value),[6,3,0,0,0]);
  assert.ok(nodes.find(n=>n.kind==='preamp').gain.value<1);
  graph.apply({enabled:false,gains:PRESETS.Rock});
  assert.deepEqual(filters.map(n=>n.gain.value),[0,0,0,0,0]);
  assert.equal(nodes.find(n=>n.kind==='preamp').gain.value,1);
  let tail=nodes.find(n=>n.kind==='source'),chain=[];
  while(tail){chain.push(tail.kind);tail=tail.next}
  assert.deepEqual(chain,['source','preamp',...Array(5).fill('filter'),'output']);
});
test('collection-only search matches title, artist or album without changing order or original indexes',()=>{
  const songs=[{title:'Una canción',artist:'Example',album:'First',index:0},
    {title:'Second track',artist:'Example',album:'Another álbum',index:1}];
  assert.deepEqual(songs.filter(s=>matchesCollectionSong(s,'EXAMPLE album')).map(s=>s.index),[1]);
  assert.deepEqual(songs.filter(s=>matchesCollectionSong(s,'cancion')).map(s=>s.index),[0]);
  assert.deepEqual(songs.filter(s=>matchesCollectionSong(s,'')).map(s=>s.index),[0,1]);
});
test('twenty-second loss is premature, but a normal short metadata rounding is not',()=>{
  assert.equal(endedTooEarly(240,260),true);
  assert.equal(endedTooEarly(258,260),false);
  assert.equal(endedTooEarly(253,260),true);
});
