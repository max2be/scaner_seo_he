import { modes } from './modes.js';
import { isIP } from 'node:net';
import { ProjectConfigSchema, defaultRuleProfile } from '@hsi/contracts';
import { ScanRepository, FileReportReader } from '@hsi/storage';
import { runScan } from '../apps/worker/dist/jobs.js';

export function profile(input, hosts, mode = 'quick') {
  if (typeof mode !== 'string' || !Object.hasOwn(modes,mode)) throw Error('mode');
  const {maxUrls,maxDepth} = modes[mode];
  if (typeof input !== 'string' || input.length > 512) throw Error('url');
  const url = new URL(input.includes('://') ? input : 'https://' + input);
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      url.search || url.hash || isIP(host) || !hosts.includes(host)) throw Error('scope');
  return ProjectConfigSchema.parse({
    schemaVersion: '1.0', id: 'public-site', name: host, baseUrl: url.origin, allowedHosts: [host],
    discovery: { seedUrls: [url.href], sitemapUrls: [], crawlLinks: maxDepth > 0, maxDepth,
      maxUrls, queryPolicy: {mode:'drop', allowedKeys:[], dropTrackingKeys:[]} },
    canonicalPolicy: {trailingSlash:'unknown', expectedScheme:'https', preferredHost:host, checkSelfCanonical:false},
    http: {userAgent:'HeadlessSEOInspector/1.0', respectRobots:true, requestsPerSecondPerHost:1,
      concurrency:1, timeoutMs:8000, maxResponseBytes:2000000, maxRedirects:3, maxRetries:0},
    sources:{}, reports:{keepLastRuns:1, htmlEnabled:false}
  });
}

export async function audit(root, project, discovery = {}) {
  const repo = new ScanRepository(root, 1);
  const {scanId} = await repo.enqueue(project, undefined, defaultRuleProfile());
  await runScan(repo, project.id, scanId, {discovery});
  const reader = await FileReportReader.open(repo.scanPath(project.id, scanId));
  const {summary, context} = reader.descriptor;
  const issues = [];
  for await (const f of reader.findings()) {
    const page = new URL(f.url);
    issues.push({id:f.id, rule:f.ruleId, severity:f.severity, verdict:f.verdict,
      confidence:f.confidence, url:page.origin + page.pathname, httpStatus:f.evidence.httpStatus,
      expected:f.expected.slice(0,300), actual:f.actual.slice(0,300)});
  }
  return {format:'seo-audit/1.0', startUrl:project.discovery.seedUrls[0],
    scope:{maxUrls:project.discovery.maxUrls, maxDepth:project.discovery.maxDepth, javascript:false,
      indexData:false, source:project.discovery.crawlLinks ? 'HTML links' : 'seed'}, summary, analysis:context.analysis,
    discovery:context.discovery, issues};
}
