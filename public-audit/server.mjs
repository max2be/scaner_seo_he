import { plan, pageSpeed } from './pagespeed.mjs';
import { modes } from './modes.js';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { profile } from './audit.mjs';

async function execute(project, mode) {
  const root = await mkdtemp(join(tmpdir(), 'seo-public-'));
  try {
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
      workerData:{root,project}, env:{}, resourceLimits:{maxOldGenerationSizeMb:256}
    });
    try {
      const [report] = await once(worker,'message',{signal:AbortSignal.timeout(modes[mode].minutes * 60000)});
      return report;
    } finally { await worker.terminate(); }
  } finally { await rm(root,{recursive:true,force:true}); }
}

const assets = new Map([
  ['/brief.js',['brief.js','text/javascript']], ['/PROMPT.md',['seo-audit-analyst/PROMPT.md','text/markdown']],
  ['/modes.js',['modes.js','text/javascript']],
  ['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']],
  ['/style.css',['style.css','text/css']], ['/SKILL.md',['seo-audit-analyst/SKILL.md','text/markdown']]
]);
export function service(hosts, run = execute, measure = pageSpeed(process.env.PAGESPEED_API_KEY)) {
  const jobs = new Map();
  let busy = false;
  const pending = [];
  const recent = new Set();
  async function drain() {
    if (busy) return;
    busy = true;
    try {
      while (pending.length) {
        const {job,project,identity,targets} = pending.shift();
        job.status = 'running';
        try {
          const report = await run(project,job.mode);
          job.report = {...report, scope:{...report.scope, mode:job.mode}};
          if (targets.length) {
            job.phase = 'pagespeed';
            try { job.report.pagespeed = await measure(targets); }
            catch { job.report.pagespeed = targets.map(t=>({...t,error:'unavailable'})); }
            delete job.phase;
          }
          job.status = 'ready';
        } catch { job.status = 'failed'; }
        setTimeout(()=>recent.delete(identity),15000).unref();
        setTimeout(()=>jobs.delete(job.key),600000).unref();
      }
    } finally { busy = false; }
  }
  return createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'");
    function send(code,data) {
      res.writeHead(code,{'Content-Type':'application/json'});
      res.end(JSON.stringify(data));
    }
    try {
      const asset = assets.get(req.url);
      if (req.method === 'GET' && asset) {
        const body = await readFile(new URL(asset[0],import.meta.url));
        res.writeHead(200,{'Content-Type':asset[1]+'; charset=utf-8'});
        return res.end(body);
      }
      if (req.url !== '/api/v1/audits') return send(404,{error:'route'});
      if (req.method === 'GET' || req.method === 'DELETE') {
        const job = jobs.get(req.headers.authorization);
        if (!job) return send(404,{error:'expired'});
        const index = pending.findIndex(entry=>entry.job===job);
        if (req.method === 'DELETE') {
          if (index<0) return send(409,{error:'already_started'});
          const [entry] = pending.splice(index,1);
          recent.delete(entry.identity);
          jobs.delete(job.key);
          return send(200,{status:'canceled'});
        }
        return send(200,{status:job.status,mode:job.mode,position:index+1,phase:job.phase,report:job.status==='ready'?job.report:undefined});
      }
      if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json')
        return send(400,{error:'json'});
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return send(413,{error:'size'});
      }
      const {url,mode='quick',pagespeed,paths} = JSON.parse(body);
      const project = profile(url,hosts,mode);
      const targets = plan(project,pagespeed,paths);
      const identity = JSON.stringify([mode,project.discovery.seedUrls[0],targets]);
      if (recent.has(identity)) return send(429,{error:'duplicate'});
      if (pending.length>=4 || jobs.size>=40) return send(429,{error:'busy'});
      const token = randomBytes(32).toString('hex');
      const job = {key:'Bearer '+token,status:'queued',mode};
      jobs.set(job.key,job);
      recent.add(identity);
      pending.push({job,project,identity,targets});
      void drain();
      send(202,{token,status:job.status,mode});
    } catch { if (!res.headersSent) send(400,{error:'invalid_request'}); }
  });
}
if (import.meta.main) {
  const hosts = process.env.AUDIT_HOSTS?.split(',').map(h=>h.trim().toLowerCase()).filter(Boolean);
  if (!hosts?.length) throw Error('Set AUDIT_HOSTS');
  service(hosts).listen(Number(process.env.PORT || 8080), process.env.BIND || '127.0.0.1');
}
