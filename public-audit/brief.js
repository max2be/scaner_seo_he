// Shared by the browser and offline pilot tests. No network or model dependency.
export function brief(report) {
  const {format,startUrl,scope,summary,analysis,discovery,issues} = report;
  const priorities = ['P0','P1','P2','INFO'];
  if (format!=='seo-audit/1.0' || !Array.isArray(issues) || issues.length!==summary.total ||
      typeof summary.coverageComplete!=='boolean' ||
      ![discovery.fetched,discovery.fetchErrors,discovery.skippedRobots,analysis.urlsAnalyzed,analysis.errors,
        summary.findings,summary.needsReview].every(n=>Number.isSafeInteger(n) && n>=0))
    throw Error('invalid_report');
  const groups = new Map();
  const ids = new Set();
  let findings = 0;
  for (const issue of issues) {
    const {rule,verdict,severity,id,url,confidence,httpStatus,expected,actual} = issue;
    if (!priorities.includes(severity) || !['finding','needs_review'].includes(verdict) ||
        ![rule,id,url,confidence].every(v=>typeof v==='string' && v.length>0) || ids.has(id))
      throw Error('invalid_issue');
    ids.add(id);
    if (verdict==='finding') findings++;
    const key = JSON.stringify([rule,verdict,severity]);
    if (!groups.has(key)) groups.set(key,{rule,verdict,severity,count:0,urls:new Set(),
      example:{id,url,confidence,httpStatus,expected:expected.slice(0,100),actual:actual.slice(0,100)}});
    const group = groups.get(key);
    group.count++;
    group.urls.add(url);
  }
  if (analysis.findings!==summary.findings || analysis.needsReview!==summary.needsReview ||
      findings!==summary.findings || issues.length-findings!==summary.needsReview)
    throw Error('inconsistent_totals');
  const sorted = [...groups.values()].sort((a,b)=>priorities.indexOf(a.severity)-priorities.indexOf(b.severity)
    || a.verdict.localeCompare(b.verdict) || b.urls.size-a.urls.size || a.rule.localeCompare(b.rule));
  const pagespeed = report.pagespeed?.map(entry=>{
    const {diagnostics,...data} = entry;
    return {...data,diagnostics:diagnostics?.map(d=>d.id)};
  });
  return {format:'seo-brief/1.0',...(pagespeed?{pagespeed}:{}),startUrl,scope,generatedAt:summary.generatedAt,
    coverageComplete:summary.coverageComplete,discovery,analysis,
    totals:{findings,needsReview:summary.needsReview},omittedGroups:Math.max(0,sorted.length-6),
    groups:sorted.slice(0,6).map(({urls,...group})=>({...group,uniqueUrls:urls.size}))};
}
