import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedTransferOwners,ownArtistContributions} from '../server/track-provenance.js';
test('Soulseek ownership needs completed exact job and destination, not basename or title',()=>{
  const req=[{requester:'alice',downloader_job_id:'job-one',already_on_nas:false}];
  const proof={id:'job-one',status:'imported',libraryPath:'/volume1/music/Artist/Album/song.flac'};
  assert.deepEqual(verifiedTransferOwners('Artist/Album/song.flac',[proof],req),['alice']);
  assert.deepEqual(verifiedTransferOwners('Other/Album/song.flac',[proof],req),[]);
  assert.deepEqual(verifiedTransferOwners('Artist/Album/song.flac',[{...proof,id:'another'}],req),[]);
  assert.deepEqual(verifiedTransferOwners('Artist/Album/song.flac',[{...proof,status:'queued'}],req),[]);
  assert.deepEqual(verifiedTransferOwners('Artist/Album/song.flac',[{...proof,libraryPath:null,filename:'Artist/Album/song.flac'}],req),[]);
  assert.deepEqual(verifiedTransferOwners('Artist/Album/song.flac',[proof],[{...req[0],already_on_nas:true}]),[]);
});
test('artist attribution matches indexed identity and current user only',async()=>{
  const songs=[{id:'a',path:'A/file.flac'},{id:'b',path:'B/file.flac'},{id:'c',path:'C/file.flac'}];
  const names=await ownArtistContributions({songs,user:{username:'Alice'},query:async(sql,args)=>{
    assert.match(sql,/track_import_provenance/);assert.equal(args[1],'alice');
    return {rows:[{song_id:'a',indexed_path:'A/file.flac'},{song_id:'b',indexed_path:'B/other.flac'}]};
  }});
  assert.deepEqual([...names],['a']);
});
