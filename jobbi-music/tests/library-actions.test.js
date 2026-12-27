import test from 'node:test';
import assert from 'node:assert/strict';
import {DELETE_CONFIRMATION,reviewDeletions,executeDeletions,pruneQueue,shuffleSongs} from '../src/library-actions.js';

const song=id=>({id,title:id});
const review=id=>({song:song(id),ticket:'signed-'+id,confirmation:DELETE_CONFIRMATION});
test('reviews use the permanent mode, deduplicate recordings, and reject a legacy ticket',async()=>{
  const paths=[];
  assert.deepEqual(await reviewDeletions(async path=>{paths.push(path);return review('a')},[song('a'),song('a')]),[review('a')]);
  assert.deepEqual(paths,['/api/songs/a/removal-impact?mode=delete']);
  await assert.rejects(reviewDeletions(async()=>({...review('a'),confirmation:'REMOVE_FROM_SHARED_LIBRARY'}),[song('a')]),/did not authorize/);
  await assert.rejects(reviewDeletions(async()=>review('b'),[song('a')]),/did not authorize/);
  await assert.rejects(reviewDeletions(async()=>{throw Error('unexpected')},Array.from({length:21},(_,i)=>song(String(i)))),/1–20/);
});
test('delete uses action-bound ticket, never quarantine, and stops after a partial failure',async()=>{
  const calls=[];
  const result=await executeDeletions(async(path,body)=>{
    calls.push({path,body});
    if(path.includes('/b/'))throw Error('stale review');
    return {deleted:true,id:'a',scanRequested:true};
  },['a','b','c'].map(review));
  assert.deepEqual(calls.map(c=>c.path),['/api/songs/a/delete','/api/songs/b/delete']);
  assert.deepEqual(calls[0].body,{ticket:'signed-a',confirm:DELETE_CONFIRMATION});
  assert.equal(result.receipts.length,1);assert.match(result.error.message,/stale review/);
  const legacy=await executeDeletions(async()=>({quarantined:true,id:'a'}),[review('a')]);
  assert.equal(legacy.receipts.length,0);assert.match(legacy.error.message,/did not confirm/);
});
test('prune queue preserves current track or selects a paused neighbor',()=>{
  const tracks=['a','b','c','a','d'].map(song);
  assert.deepEqual(pruneQueue(tracks,2,new Set(['a'])),{queue:['b','c','d'].map(song),index:1,removedCurrent:false});
  assert.deepEqual(pruneQueue(tracks,2,new Set(['c','a'])),{queue:['b','d'].map(song),index:1,removedCurrent:true});
  assert.deepEqual(pruneQueue([song('a')],0,new Set(['a'])),{queue:[],index:-1,removedCurrent:true});
});
test('shuffle preserves contents without modifying the input',()=>{
  const tracks=['a','b','c','d'].map(song);
  const result=shuffleSongs(tracks);
  assert.notEqual(result,tracks);assert.deepEqual(result.map(s=>s.id).sort(),['a','b','c','d']);assert.deepEqual(tracks.map(s=>s.id),['a','b','c','d']);
});
