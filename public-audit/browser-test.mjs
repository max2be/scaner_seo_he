import { pageSpeed } from './pagespeed.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { service } from './server.mjs';
const server = service(['example.org'], async project=>({
  format:'seo-audit/1.0',startUrl:project.baseUrl,summary:{total:1,coverageComplete:false,findings:0,needsReview:1,sourceErrors:0},
  discovery:{fetched:1,truncated:true,skippedRobots:0,fetchErrors:0},analysis:{urlsAnalyzed:1,errors:0,findings:0,needsReview:1},
  issues:[{id:'sample',expected:'title',confidence:'low',rule:'TEST',severity:'INFO',verdict:'needs_review',actual:'<img src=x>',url:project.baseUrl}]
 }),pageSpeed('',async endpoint=>endpoint.searchParams.get('strategy')==='desktop'
    ? new Response('',{status:429})
    : Response.json({lighthouseResult:{categories:{performance:{score:0.91}},audits:{}}})));
const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const page = await browser.newPage({viewport:{width:360,height:760}});
  page.setDefaultTimeout(8000);
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.fill('input','example.org');
  await page.selectOption('#mode','extended');
  await page.selectOption('#psi','both');
  await page.fill('#paths','/news/');
  await page.click('form button');
  await page.click('summary');
  assert.equal(await page.locator('img').count(),0);
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  const download = page.waitForEvent('download');
  await page.click('#download');
  const report = JSON.parse(await readFile(await (await download).path(),'utf8'));
  assert.equal(report.format,'seo-audit/1.0');
  assert.equal(report.scope.mode,'extended');
  assert.equal(report.pagespeed.length,4);
  assert.match(await page.textContent('#speed'),/Производительность 91/);
  assert.match(await page.textContent('#speed'),/Исчерпана квота/);
  const compact = page.waitForEvent('download');
  await page.click('#brief');
  const data = JSON.parse(await readFile(await (await compact).path(),'utf8'));
  assert.equal(data.totals.needsReview,1);
  assert.equal(data.pagespeed[0].scores.performance,91);
  assert.equal(data.pagespeed[1].error,'quota');
  assert.equal(data.groups[0].example.id,'sample');
  let deleted = false;
  await page.route('**/api/v1/audits',route=>{
    const method = route.request().method();
    if (method==='DELETE') deleted = true;
    return route.fulfill({json:method==='POST'?{token:'test'}:{status:'queued',position:2}});
  });
  await page.click('form button');
  await page.waitForSelector('text=Место в очереди');
  await page.click('#cancel');
  await page.waitForSelector('text=Заявка удалена');
  assert.ok(deleted);
  assert.ok(await page.isEnabled('#mode'));
} finally { await browser.close(); server.close(); }
