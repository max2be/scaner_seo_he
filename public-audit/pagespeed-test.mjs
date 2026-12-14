import assert from 'node:assert/strict';
import { pageSpeed,plan } from './pagespeed.mjs';
import { profile } from './audit.mjs';

const project = profile('example.org',['example.org']);
assert.deepEqual(plan(project),[]);
for (const path of ['//other.org','/a?key=secret','/a#x','/\\other.org','https://other.org'])
  assert.throws(()=>plan(project,'both',[path]));
assert.throws(()=>plan(project,'both',['/1','/2','/3']));
const targets = plan(project,'both',['/','/news/']);
assert.equal(targets.length,4);
let time = 0;
const calls = [];
const measure = pageSpeed('mock-key',async endpoint=>{
  const params = endpoint.searchParams;
  calls.push(params);
  if (params.get('strategy')==='desktop') return new Response('',{status:429});
  return Response.json({lighthouseResult:{categories:{performance:{score:0.81},seo:{score:0}},
    audits:{'cumulative-layout-shift':{numericValue:0},test:{score:0.3,scoreDisplayMode:'binary',title:'example'}}},
    loadingExperience:{origin_fallback:true,metrics:{INTERACTION_TO_NEXT_PAINT:{percentile:154}}}});
},()=>time);
const results = await measure(targets);
assert.equal(calls[0].get('key'),'mock-key');
assert.equal(calls[0].getAll('category').length,4);
assert.equal(calls[2].get('url'),'https://example.org/news/');
assert.equal(results[0].scores.performance,81);
assert.equal(results[0].scores.seo,0);
assert.equal(results[0].lab.cls,0);
assert.equal(results[0].lab.lcpMs,null);
assert.equal(results[0].field.scope,'origin');
assert.equal(results[0].field.inpP75Ms,154);
assert.equal(results[1].error,'quota');
assert.ok(!JSON.stringify(results).includes('mock-key'));
assert.equal((await measure(targets))[0].cached,true);
assert.equal(calls.length,6);
time = 3600001;
assert.equal((await measure(targets))[0].cached,false);
let anonymous;
const failed = await pageSpeed('',async url=>{
  anonymous = !url.searchParams.has('key');
  throw Error('network');
})(targets);
assert.ok(anonymous);
assert.equal(failed[0].error,'unavailable');
