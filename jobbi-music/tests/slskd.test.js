import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { normalizeSlskdResponses, searchSlskd, slskdConnection } from '../server/slskd.js';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function mockSlskd(handler,fn){
  const server=createServer(handler);
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  try{return await fn('http://127.0.0.1:'+server.address().port)}
  finally{await new Promise(resolve=>server.close(resolve))}
}
const json=(res,obj,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj))};

test('flat Soulseek files are filtered, deduped and ranked by format and match',()=>{
  const rows=normalizeSlskdResponses([
    {username:'peer-one',hasFreeUploadSlot:true,files:[
      {filename:'Music\\Kino - Gruppa krovi.flac',size:30000000,attributes:[{type:0,value:1000}]},
      {filename:'Music\\Kino - Gruppa krovi.flac',size:30000000},
      {filename:'Cover.jpg',size:2500}
    ]},
    {username:'peer-two',files:[{filename:'Music/Kino - Gruppa krovi.mp3',size:12000000,bitrate:320}]}
  ],'Kino Gruppa');
  assert.equal(rows.peerCount,2);
  assert.equal(rows.total,2);
  assert.equal(rows.results.length,2);
  assert.equal(rows.results[0].format,'FLAC');
  assert.equal(rows.results[0].username,'peer-one');
  assert.equal(rows.results[1].format,'MP3');
});
test('slskd search waits for delayed peer responses instead of returning the first empty array',async()=>{
  let count=0,removed=false;
  await mockSlskd(async(req,res)=>{
    if(req.headers['x-api-key']!=='test-key')return json(res,{error:'unauthorized'},401);
    if(req.method==='POST'&&req.url==='/api/v0/searches'){
      let data='';for await(const part of req)data+=part;
      assert.deepEqual(JSON.parse(data), { searchText: 'Kino' });
      return json(res,{id:'00000000-0000-0000-0000-000000000123'});
    }
    if(req.method==='GET'&&req.url.endsWith('/responses')){
      count++;
      return json(res,count===1?[]:[{
        username:'music-peer',uploadSpeed:2000000,hasFreeUploadSlot:true,
        files:[{filename:'Kino\\Gruppa krovi.flac',size:23000000}]
      }]);
    }
    if(req.method==='GET'&&req.url.includes('/searches/'))return json(res,{isComplete:count>=3});
    if(req.method==='DELETE'&&req.url.includes('/searches/')){removed=true;res.writeHead(204);return res.end();}
    return json(res,{error:'not found'},404);
  },async url=>{
    const response=await searchSlskd({url,key:'test-key',query:'Kino'});
    assert.equal(response.source,'slskd');
    assert.equal(response.results.length,1);
    assert.equal(response.results[0].username,'music-peer');
    assert.ok(count>=2);
    await sleep(60);
    assert.ok(removed,'our temporary search should be cleaned up');
  });
});
test('slskd connection checks keep keys and backend details private',async()=>{
  await mockSlskd((req,res)=>{
    assert.equal(req.headers['x-api-key'],'test-key');
    json(res,{isConnected:true,state:'Connected'});
  },async url=>{
    const x=await slskdConnection({url,key:'test-key'});
    assert.equal(x.serverConnected,true);
    assert.equal(x.state,'Connected');
    assert.equal(x.serverLoggedIn,null);
  });
});
test('slskd errors are explicit rather than disguised as no search results',async()=>{
  await mockSlskd((req,res)=>json(res,{error:'Unauthorized'},401),async url=>{
    await assert.rejects(searchSlskd({url,key:'wrong-key',query:'Kino'}),/API key/);
  });
});

test('slskd login status is distinct from transport connectivity',async()=>{
  await mockSlskd((req,res)=>json(res,{isConnected:true,isLoggedIn:false,state:'Connected'}),async url=>{
    const x=await slskdConnection({url,key:'test-key'});
    assert.equal(x.serverConnected,true);assert.equal(x.serverLoggedIn,false);
  });
});

test('incremental files from the same peer are retained even after completion',async()=>{
  let count=0;
  await mockSlskd((req,res)=>{
    if(req.method==='POST')return json(res,{id:'00000000-0000-0000-0000-000000000234',isComplete:true});
    if(req.method==='DELETE'){res.writeHead(204);return res.end()}
    if(req.url.endsWith('/responses')){
      count++;
      return json(res,[{username:'peer',files:[{filename:'Kino '+count+'.flac',size:23000000}]}]);
    }
    return json(res,{isComplete:true,responses:[]});
  },async url=>{
    const x=await searchSlskd({url,key:'test-key',query:'Kino'});
    assert.equal(x.peerCount,1);
    assert.equal(x.total,3);
    assert.equal(x.diagnostics.searchCompleted,true);
  });
});

test('keeps peer files from the initial result and every supported response shape', async () => {
  const initialFile = { filename: 'Fixture\\initial.flac', size: 2000000 };
  const polledFile = { filename: 'Fixture\\polled.aif', size: 1000000 };
  const embeddedFile = { filename: 'Fixture\\embedded.mp3', size: 3000000 };
  await mockSlskd((req, res) => {
    if (req.method === 'POST') return json(res, {
      id: '00000000-0000-0000-0000-000000000567',
      isComplete: true,
      responses: [{ username: 'fixture-peer', files: [initialFile] }]
    });
    if (req.method === 'DELETE') { res.writeHead(204); return res.end(); }
    if (req.url.endsWith('/responses')) return json(res, {
      searchResponses: [{ username: 'fixture-peer', files: [polledFile] }]
    });
    return json(res, {
      isComplete: true,
      items: [{ username: 'fixture-peer', files: [embeddedFile] }]
    });
  }, async url => {
    const response = await searchSlskd({url, key: 'test-key', query: 'Fixture'});
    assert.equal(response.peerCount, 1);
    assert.deepEqual(
      response.results.map(row => row.filename).sort(),
      [initialFile, polledFile, embeddedFile].map(row => row.filename).sort()
    );
  });
});

test('an unfinished search is reported distinctly from a completed empty search', async () => {
  await mockSlskd((req, res) => {
    if (req.method === 'POST') return json(res, {
      id: '00000000-0000-0000-0000-000000000890', state: 'InProgress'
    });
    if (req.method === 'DELETE') { res.writeHead(204); return res.end(); }
    return json(res, []);
  }, async url => {
    const response = await searchSlskd({
      url, key: 'test-key', query: 'Fixture', pollTimeoutMs: 50
    });
    assert.equal(response.total, 0);
    assert.equal(response.diagnostics.searchCompleted, false);
    assert.match(response.message, /still running/);
  });
});

test('stops its own unfinished search and reads buffered results before cleanup', async () => {
  const id = '00000000-0000-0000-0000-000000000901';
  let stopped = false;
  let snapshots = 0;
  let deleted = false;
  await mockSlskd((req, res) => {
    if (req.method === 'POST') return json(res, { id, state: 'InProgress' });
    if (req.method === 'PUT' && req.url === '/api/v0/searches/' + id) {
      stopped = true;
      res.writeHead(200);
      return res.end();
    }
    if (req.method === 'DELETE') {
      deleted = true;
      res.writeHead(204);
      return res.end();
    }
    if (!stopped || ++snapshots===1) return json(res, { isComplete: stopped, responses: [] });
    return json(res, {
      isComplete: true, endedAt: '2026-12-25T22:00:00Z', fileCount: 1,
      responses: [{ username: 'fixture-peer', files: [{ filename: 'Fixture.flac', size: 2100000 }] }]
    });
  }, async url => {
    const result = await searchSlskd({ url, key: 'test-key', query: 'Fixture', pollTimeoutMs: 1000 });
    assert.equal(result.total, 1);
    assert.equal(result.diagnostics.stoppedForDeadline, true);
    assert.equal(result.diagnostics.searchCompleted, true);
    await sleep(40);
    assert.ok(deleted);
  });
});
