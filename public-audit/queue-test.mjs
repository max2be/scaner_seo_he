import assert from 'node:assert/strict';
import { once } from 'node:events';
import { service } from './server.mjs';

const calls = [];
const gate = Promise.withResolvers();
const server = service(['fixture.example'], async project=>{
  const {seedUrls,maxUrls,maxDepth,crawlLinks} = project.discovery;
  calls.push([new URL(seedUrls[0]).pathname,maxUrls,maxDepth,crawlLinks]);
  if (calls.length===1) await gate.promise;
  if (calls.length===2) throw Error('synthetic');
  return {scope:{}};
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
try {
  const api = 'http://127.0.0.1:'+server.address().port+'/api/v1/audits';
  async function submit(path,mode,status=202) {
    const response = await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({url:'fixture.example/'+path,mode})});
    assert.equal(response.status,status);
    return (await response.json()).token;
  }
  const request = (token,method='GET')=>fetch(api,{method,headers:{Authorization:'Bearer '+token}});
  const read = async token=>(await request(token)).json();
  await submit('a','constructor',400);
  const first = await submit('a');
  const second = await submit('b','page');
  const third = await submit('c','page');
  const fourth = await submit('d','extended');
  await submit('e','quick');
  await submit('f','extended',429);
  assert.equal((await request(first,'DELETE')).status,409);
  assert.equal((await request('wrong','DELETE')).status,404);
  assert.equal((await read(fourth)).position,3);
  assert.equal((await request(second,'DELETE')).status,200);
  assert.equal((await request(second)).status,404);
  assert.equal((await read(fourth)).position,2);
  assert.equal(calls.length,1);
  gate.resolve();
  assert.equal((await read(first)).report.scope.mode,'quick');
  assert.equal((await read(third)).status,'failed');
  assert.equal((await read(fourth)).report.scope.mode,'extended');
  assert.deepEqual(calls,[['/a',25,2,true],['/c',1,0,false],['/d',100,4,true],['/e',25,2,true]]);
} finally { gate.resolve(); server.close(); }
