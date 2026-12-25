import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyBlend,blendWeek,blendTitle} from '../server/weekly-blends.js';
const tracks=(name,n)=>Array.from({length:n},(_,i)=>({track_id:name+i,title:name+i}));
const counts=rows=>Object.fromEntries([...new Set(rows.map(x=>x.addedBy))].map(n=>[n,rows.filter(x=>x.addedBy===n).length]));
test('40 unique tracks and exact two-person balance',()=>{
  const picks={alice:tracks('a',60),bob:tracks('b',60)};
  const first=weeklyBlend(picks,100);
  assert.equal(first.length,40);assert.equal(new Set(first.map(t=>t.id)).size,40);
  assert.deepEqual(counts(first),{alice:20,bob:20});
  assert.deepEqual(first,weeklyBlend(picks,100));assert.notDeepEqual(first,weeklyBlend(picks,101));
});
test('three-person remainder rotates and counts differ by at most one',()=>{
  const picks={a:tracks('a',70),b:tracks('b',70),c:tracks('c',70)};
  for(let week=100;week<103;week++){
    const rows=weeklyBlend(picks,week);assert.equal(rows.length,40);assert.deepEqual(Object.values(counts(rows)).sort(),[13,13,14]);
  }
  assert.notDeepEqual(counts(weeklyBlend(picks,100)),counts(weeklyBlend(picks,101)));
});
test('overlap stays balanced when possible and a short contributor does not cap the mix',()=>{
  const shared=tracks('x',20);const rows=weeklyBlend({a:[...shared,...tracks('a',20)],b:shared},100);
  assert.equal(rows.length,40);assert.equal(new Set(rows.map(x=>x.id)).size,40);
  const short=weeklyBlend({a:tracks('a',60),b:tracks('b',2)},100);
  assert.equal(short.length,40);assert.deepEqual(counts(short),{a:38,b:2});
  const limited=weeklyBlend({a:tracks('a',6),b:tracks('b',2)},100);
  assert.equal(limited.length,8);assert.deepEqual(counts(limited),{a:6,b:2});
  const overlapping=weeklyBlend({a:tracks('a',60),b:tracks('a',4)},100);
  assert.equal(new Set(overlapping.map(t=>t.id)).size,40);
  assert.deepEqual(counts(overlapping),{a:36,b:4});
});
test('Monday boundary and title',()=>{
  assert.equal(blendWeek(Date.parse('2026-12-14T00:00:00Z')),blendWeek(Date.parse('2026-12-13T23:59:59Z'))+1);
  assert.equal(blendTitle(['Alice','Bob']),'Alice and Bob blend');
  assert.equal(blendTitle(['Alice','Bob','Charlie']),'Alice, Bob, and Charlie blend');
});
