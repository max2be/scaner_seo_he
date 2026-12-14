import { brief } from './brief.js';
import { modes } from './modes.js';
const select = selector=>document.querySelector(selector);
const message = select('[role=status]');
const link = select('#download');
const endpoint = './api/v1/audits';
const mode = select('#mode');
const cancel = select('#cancel');
for (const [key,config] of Object.entries(modes)) mode.add(new Option(config.label,key));
mode.value = 'quick';
mode.onchange = ()=>{
  const {maxDepth,minutes} = modes[mode.value];
  select('#limits').textContent = (maxDepth ? 'Глубина обхода до '+maxDepth+' переходов.' : 'Без перехода по ссылкам.')+
    ' Время проверки до '+minutes+' мин без учёта очереди.';
};
mode.onchange();
const psi = select('#psi');
const paths = select('#paths');
psi.onchange = ()=>{ select('#extra').hidden = psi.value==='off'; };
function drawSpeed(results) {
  const box = select('#speed');
  box.replaceChildren();
  if (!results?.length) return;
  function line(tag,text) {
    const node = document.createElement(tag);
    node.textContent = text;
    box.append(node);
  }
  line('h3','Google PageSpeed Insights');
  for (const row of results) {
    line('h4',(row.device==='mobile'?'Мобильные устройства':'Компьютеры')+' · '+row.url);
    if (row.error) {
      line('p',({quota:'Исчерпана квота Google.',access:'Google отклонил доступ. Проверьте ключ и настройки API.',
        timeout:'Google не ответил за 75 секунд.',lighthouse:'Lighthouse не смог измерить страницу.'})[row.error]
        ?? 'Нет данных PageSpeed. Повторите позже.');
      continue;
    }
    line('small',(row.cached?'Из кеша · ':'')+row.measuredAt+(row.redirected?' · URL изменился при загрузке':''));
    const scores = row.scores;
    line('p','Из 100 баллов · Производительность '+(scores.performance??'—')+' · Доступность '+(scores.accessibility??'—')+
      ' · Лучшие практики '+(scores['best-practices']??'—')+' · SEO '+(scores.seo??'—'));
    const ms = n=>n==null?'—':Math.round(n)+' мс';
    const lab = row.lab;
    line('p','Lighthouse · LCP '+ms(lab.lcpMs)+' · CLS '+(lab.cls?.toFixed(3)??'—')+
      ' · FCP '+ms(lab.fcpMs)+' · TBT '+ms(lab.tbtMs)+' · Speed Index '+ms(lab.speedIndexMs));
    line('p',row.field?'Полевой INP (p75, '+(row.field.scope==='origin'?'домен':'страница')+') '+ms(row.field.inpP75Ms):'Полевые данные INP отсутствуют.');
    for (const item of row.diagnostics) line('p','• '+item.title);
  }
}
function display(report) {
  drawSpeed(report.pagespeed);
  const {summary,analysis,issues} = report;
  select('#scope').textContent = modes[report.scope?.mode ?? mode.value].label+' · '+report.startUrl+' · '+(summary.coverageComplete ?
    'Обход завершён в пределах выборки.' : 'Неполные данные. '+(report.discovery.truncated?'Достигнут лимит обхода. ':'')+'Ошибок загрузки — '+report.discovery.fetchErrors+', анализа — '+analysis.errors+
    ', ошибок источников — '+summary.sourceErrors+', пропущено по robots.txt — '+report.discovery.skippedRobots+'.');
  select('#stats').replaceChildren();
  for (const [label,value] of [['URL в анализе',analysis.urlsAnalyzed],['Замечания',summary.findings],['Проверить вручную',summary.needsReview]]) {
    const cell = document.createElement('span');
    const count = document.createElement('b');
    count.textContent = value;
    cell.append(count,label);
    select('#stats').append(cell);
  }
  select('details').hidden = !issues.length;
  select('ol').replaceChildren(...issues.map(issue=>{
    const row = document.createElement('li');
    row.textContent = [issue.severity,issue.rule,issue.verdict==='needs_review'?'Проверить вручную':'Замечание',issue.url,issue.actual].join(' · ');
    return row;
  }));
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  const compact = select('#brief');
  if (compact.href) URL.revokeObjectURL(compact.href);
  compact.hidden = true;
  try {
    const data = brief(report);
    const json = JSON.stringify(data);
    compact.href = URL.createObjectURL(new Blob([json],{type:'application/json'}));
    compact.hidden = false;
    select('#brief-info').textContent = 'Сводка содержит '+json.length+' знаков. Групп показано — '+
      data.groups.length+', пропущено — '+data.omittedGroups+'. По одному примеру на группу.';
  } catch {
    select('#brief-info').textContent = 'Не удалось проверить сводку. Сверьте данные полного отчёта.';
  }
  select('section').hidden = false;
}
select('form').onsubmit = async event=>{
  event.preventDefault();
  const button = select('form button');
  psi.disabled = paths.disabled = mode.disabled = select('#url').disabled = true;
  button.disabled = true;
  select('section').hidden = true;
  message.textContent = 'Отправляем заявку…';
  try {
    const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({url:select('#url').value.trim(),mode:mode.value,pagespeed:psi.value,
        paths:psi.value==='off'?[]:paths.value.split('\n').map(v=>v.trim()).filter(Boolean)}),signal:AbortSignal.timeout(10000)});
    if (response.status===429) { message.textContent=(await response.json()).error==='duplicate'?'Такая проверка уже запущена или недавно завершилась. Повторите через 15 секунд после завершения.':'Очередь заполнена. Повторите попытку позже.'; return; }
    if (response.status===400) { message.textContent='Проверьте домен и дополнительные пути. Допускаются два пути с / без параметров.'; return; }
    if (!response.ok) throw Error();
    const {token} = await response.json();
    const headers = {Authorization:'Bearer '+token};
    let canceled = false;
    let removing;
    cancel.onclick = ()=>{
      cancel.disabled = true;
      removing = fetch(endpoint,{method:'DELETE',headers,signal:AbortSignal.timeout(10000)})
        .then(result=>{ canceled = result.ok; })
        .catch(()=>{ message.textContent='Не удалось отменить заявку. Проверяем статус…'; })
        .finally(()=>{ cancel.disabled=false; });
    };
    while (true) {
      const result = await fetch(endpoint,{headers,signal:AbortSignal.timeout(10000)});
      await removing;
      if (canceled) { message.textContent='Заявка удалена из очереди.'; return; }
      if (!result.ok) throw Error();
      const job = await result.json();
      cancel.hidden = job.status!=='queued';
      if (job.status==='queued' || job.status==='running') {
        message.textContent = (job.status==='queued'?'Место в очереди — '+job.position+'.':job.phase==='pagespeed'?'Google PageSpeed проверяет страницы.':'Идёт проверка.')+
          ' Оставьте вкладку открытой.';
        await new Promise(resolve=>setTimeout(resolve,2000));
        continue;
      }
      if (job.status!=='ready') throw Error();
      display(job.report);
      message.textContent='';
      return;
    }
  } catch { message.textContent='Не удалось получить отчёт. Попробуйте повторить проверку позже.'; }
  finally {
    cancel.hidden=true;
    cancel.onclick=null;
    psi.disabled=paths.disabled=mode.disabled=select('#url').disabled=button.disabled=false;
  }
};
