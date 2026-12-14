import { brief } from './brief.js';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { demoSite } from '../scripts/fixtures/demo-site.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { audit,profile } from './audit.mjs';
import { service } from './server.mjs';
const hosts = ['content.example.org'];
for (const url of ['http://content.example.org','https://a@content.example.org','other.example.org','content.example.org/?key=x'])
  assert.throws(()=>profile(url,hosts));
const dir = await mkdtemp(join(tmpdir(),'audit-test-'));
const site = await demoSite();
const server = service(hosts, project=>{
  const target = {...site.shop, sources:{}, discovery:{...project.discovery,seedUrls:[site.shop.baseUrl+'/']}};
  return audit(dir,target,site.clients(target));
});
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:'+server.address().port;
  const api = base+'/api/v1/audits';
  const post = ()=> fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:hosts[0]})});
  const response = await post();
  assert.equal(response.status,202);
  const {token} = await response.json();
  assert.equal((await post()).status,429);
  assert.equal((await fetch(api)).status,404);
  for (let i=0;;i++) {
    assert.ok(i<300);
    const job = await (await fetch(api,{headers:{Authorization:'Bearer '+token}})).json();
    if (job.status==='running') { await new Promise(r=>setTimeout(r,100)); continue; }
    assert.equal(job.status,'ready');
    assert.ok(job.report.issues.length>0);
    assert.ok(job.report.analysis.urlsAnalyzed>0);
    assert.equal(job.report.summary.total,job.report.issues.length);
    const compact = brief(job.report);
    assert.equal(compact.totals.findings,job.report.summary.findings);
    assert.equal(compact.omittedGroups,2);
    assert.equal(compact.groups.length,6);
    assert.throws(()=>brief({...job.report,analysis:{...job.report.analysis,findings:99}}));
    assert.throws(()=>brief({...job.report,issues:[]}));
    if (process.argv.includes('--sample')) {
      await writeFile('pilot-audit.json',JSON.stringify(job.report,null,2));
      await writeFile('pilot-brief.json',JSON.stringify(compact));
    }
    break;
  }
} finally { server.close(); await site.close(); await rm(dir,{recursive:true,force:true}); }
