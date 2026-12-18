import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readdir, lstat, symlink, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {quarantineFile,deleteFile,createStorageServer} from '../server/music-quarantine-agent.mjs';

test('NAS quarantine safely moves a music file without permanently deleting its bytes',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-quarantine-'));
  try{
    await mkdir(path.join(root,'Artist','Album'),{recursive:true});
    const file=path.join(root,'Artist','Album','Track.flac');
    const bytes=Buffer.from('test audio metadata placeholder');
    await writeFile(file,bytes);
    const result=await quarantineFile(root,'Artist/Album/Track.flac');
    assert.equal(result.original,'Artist/Album/Track.flac');
    await assert.rejects(lstat(file),{code:'ENOENT'});
    const names=await readdir(path.join(root,'.jobbi-quarantine'));
    assert.equal(names.filter(n=>n.endsWith('.flac')).length,1);
    assert.ok(names.includes('.ndignore'));
    const journal=JSON.parse(await readFile(path.join(root,'.jobbi-quarantine',result.stored+'.json'),'utf8'));
    assert.equal(journal.original,'Artist/Album/Track.flac');
    assert.ok(names.includes(result.stored));
    assert.deepEqual(await readFile(path.join(root,'.jobbi-quarantine',result.stored)),bytes);
  }finally{await rm(root,{recursive:true,force:true})}
});

test('NAS quarantine rejects paths outside music root and unsupported file types',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-quarantine-'));
  try{
    for(const input of ['../bad.flac','/etc/passwd','folder/../../secret.flac',
      'playlist.m3u','folder\\song.mp3','.jobbi-quarantine/file.flac','']){
      await assert.rejects(quarantineFile(root,input));
    }
  }finally{await rm(root,{recursive:true,force:true})}
});

test('NAS quarantine refuses symlinked audio and symlinked directory',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-quarantine-'));
  const outside=await mkdtemp(path.join(os.tmpdir(),'jobbi-outside-'));
  try{
    await writeFile(path.join(outside,'external.flac'),'dont touch');
    await symlink(path.join(outside,'external.flac'),path.join(root,'link.flac'));
    await symlink(outside,path.join(root,'linked-directory'));
    await assert.rejects(quarantineFile(root,'link.flac'),/Symbolic links/);
    await assert.rejects(quarantineFile(root,'linked-directory/external.flac'),/Symbolic links/);
    assert.equal(await readFile(path.join(outside,'external.flac'),'utf8'),'dont touch');
  }finally{
    await rm(root,{recursive:true,force:true});
    await rm(outside,{recursive:true,force:true});
  }
});

test('permanent NAS deletion unlinks audio without creating a quarantine or touching siblings',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-delete-'));
  try{
    await mkdir(path.join(root,'Artist','Album'),{recursive:true});
    const file=path.join(root,'Artist','Album','Track.flac');
    const sibling=path.join(root,'Artist','Album','Other.flac');
    await writeFile(file,'audio');
    await writeFile(sibling,'keep');
    const result=await deleteFile(root,'Artist/Album/Track.flac');
    assert.deepEqual(result,{deleted:true,original:'Artist/Album/Track.flac',bytes:5});
    await assert.rejects(lstat(file),{code:'ENOENT'});
    await assert.rejects(lstat(path.join(root,'.jobbi-quarantine')),{code:'ENOENT'});
    assert.equal(await readFile(sibling,'utf8'),'keep');
    await assert.rejects(deleteFile(root,'Artist/Album/Track.flac'),{code:'ENOENT'});
  }finally{await rm(root,{recursive:true,force:true})}
});
test('permanent deletion refuses traversal, symlinks, directories, quarantine and non-audio',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-delete-'));
  const outside=await mkdtemp(path.join(os.tmpdir(),'jobbi-outside-'));
  try{
    await writeFile(path.join(outside,'external.flac'),'keep');
    await writeFile(path.join(root,'playlist.m3u'),'keep');
    await mkdir(path.join(root,'folder.flac'));
    await mkdir(path.join(root,'.jobbi-quarantine'));
    await writeFile(path.join(root,'.jobbi-quarantine','old.flac'),'keep');
    await symlink(path.join(outside,'external.flac'),path.join(root,'link.flac'));
    await symlink(outside,path.join(root,'linked'));
    for(const input of ['../bad.flac','/etc/passwd','folder/../../secret.flac','playlist.m3u',
      'folder.flac','linked/external.flac','link.flac','.jobbi-quarantine/old.flac','']){
      await assert.rejects(deleteFile(root,input));
    }
    assert.equal(await readFile(path.join(outside,'external.flac'),'utf8'),'keep');
    assert.equal(await readFile(path.join(root,'.jobbi-quarantine','old.flac'),'utf8'),'keep');
    assert.equal(await readFile(path.join(root,'playlist.m3u'),'utf8'),'keep');
  }finally{await rm(root,{recursive:true,force:true});await rm(outside,{recursive:true,force:true})}
});

test('worker HTTP endpoint requires key and explicit permanent confirmation; old route stays reversible',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jobbi-http-delete-'));
  const secret='test-only-secret-'.repeat(3);
  const server=createStorageServer({root,secret});
  try{
    await writeFile(path.join(root,'remove.flac'),'bytes');
    await writeFile(path.join(root,'legacy.flac'),'keep for recovery');
    await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
    const base='http://127.0.0.1:'+server.address().port;
    const post=(route,body,key=secret)=>fetch(base+route,{method:'POST',headers:{
      'content-type':'application/json','x-jobbi-quarantine-key':key},body:JSON.stringify(body)});
    assert.equal((await post('/delete',{path:'remove.flac',confirm:'PERMANENT_DELETE'},'wrong')).status,403);
    assert.equal((await post('/delete',{path:'remove.flac',confirm:'QUARANTINE'})).status,400);
    assert.equal(await readFile(path.join(root,'remove.flac'),'utf8'),'bytes');
    const response=await post('/delete',{path:'remove.flac',confirm:'PERMANENT_DELETE'});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{ok:true,deleted:true,original:'remove.flac',bytes:5});
    await assert.rejects(lstat(path.join(root,'remove.flac')),{code:'ENOENT'});
    await assert.rejects(lstat(path.join(root,'.jobbi-quarantine')),{code:'ENOENT'});
    const legacy=await post('/quarantine',{path:'legacy.flac',confirm:'QUARANTINE'});
    assert.equal(legacy.status,200);
    const receipt=await legacy.json();
    assert.equal(receipt.deleted,undefined);
    assert.equal(await readFile(path.join(root,'.jobbi-quarantine',receipt.stored),'utf8'),'keep for recovery');
  }finally{await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true})}
});
