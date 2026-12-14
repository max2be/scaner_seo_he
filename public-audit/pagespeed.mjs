const categories = ['performance','accessibility','best-practices','seo'];
const metrics = {lcpMs:'largest-contentful-paint',cls:'cumulative-layout-shift',fcpMs:'first-contentful-paint',
  tbtMs:'total-blocking-time',speedIndexMs:'speed-index'};
const finite = n=>Number.isFinite(n) && n>=0 ? n : null;

export function plan(project, strategy='off', paths=[]) {
  if (!['off','mobile','desktop','both'].includes(strategy) || !Array.isArray(paths) || paths.length>2)
    throw Error('invalid_strategy');
  if (strategy==='off') return [];
  const start = project.discovery.seedUrls[0];
  const urls = new Set([start]);
  for (const path of paths) {
    if (typeof path!=='string' || !/^\/(?!\/)/.test(path) || path.length>512 || /[?#\\\s]/.test(path))
      throw Error('invalid_path');
    const url = new URL(path, start);
    if (url.origin!==project.baseUrl || url.username || url.password) throw Error('invalid_origin');
    urls.add(url.href);
  }
  const devices = strategy==='both'?['mobile','desktop']:[strategy];
  return [...urls].flatMap(url=>devices.map(device=>({url,device})));
}

function normalize(body,target) {
  const result = body.lighthouseResult;
  if (!result || result.runtimeError) return {error:'lighthouse'};
  const scores = {};
  for (const name of categories) {
    const value = finite(result.categories?.[name]?.score);
    scores[name] = value!==null && value<=1 ? Math.round(value*100) : null;
  }
  if (Object.values(scores).every(n=>n===null)) return {error:'invalid_response'};
  const lab = {};
  for (const [name,id] of Object.entries(metrics)) lab[name] = finite(result.audits?.[id]?.numericValue);
  const field = body.loadingExperience;
  const inp = finite(field?.metrics?.INTERACTION_TO_NEXT_PAINT?.percentile);
  return {scores,lab,measuredAt:result.fetchTime ?? new Date().toISOString(),
    redirected:result.finalDisplayedUrl ? result.finalDisplayedUrl!==target.url : null,
    field:inp===null?null:{inpP75Ms:inp,scope:field.origin_fallback || field.originFallback?'origin':'url'},
    diagnostics:Object.entries(result.audits??{}).filter(([,v])=>finite(v?.score)!==null && v.score<0.9 &&
      ['binary','numeric','metricSavings'].includes(v.scoreDisplayMode)).slice(0,5)
      .map(([id,v])=>({id,title:String(v.title??id).slice(0,180)}))};
}

export function pageSpeed(key='',request=fetch,now=Date.now) {
  const cache = new Map();
  async function measure(target) {
    const id = JSON.stringify(target);
    const saved = cache.get(id);
    if (saved && saved.until>now()) return {...saved.data,cached:true};
    const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    endpoint.searchParams.set('url',target.url);
    endpoint.searchParams.set('strategy',target.device);
    endpoint.searchParams.set('locale','ru');
    for (const category of categories) endpoint.searchParams.append('category',category);
    if (key) endpoint.searchParams.set('key',key);
    const signal = AbortSignal.timeout(75000);
    try {
      const response = await request(endpoint,{redirect:'error',signal});
      if (!response.ok) {
        await response.body?.cancel();
        return {...target,error:response.status===429?'quota':[401,403].includes(response.status)?'access':'google'};
      }
      const data = {...target,...normalize(await response.json(),target)};
      if (!data.error) {
        if (cache.size>=128) cache.delete(cache.keys().next().value);
        cache.set(id,{until:now()+3600000,data});
      }
      return {...data,cached:false};
    } catch { return {...target,error:signal.aborted?'timeout':'unavailable'}; }
  }
  return async targets=>{
    const results = [];
    for (let i=0;i<targets.length;i+=2)
      results.push(...await Promise.all(targets.slice(i,i+2).map(measure)));
    return results;
  };
}
