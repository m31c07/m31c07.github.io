import {gameConfig} from '../config/gameConfig.js';
import {FRONTIER_COST,SECTOR_JUMPS} from '../core/sectors.js';

const labels={balanced:'Сбалансированное развитие',industry:'Промышленность (+50% дохода)',science:'Научная специализация',frontier:'Освоение новых систем'};
const fmt=n=>Math.floor(n).toLocaleString('ru-RU');
const states=['Не исследована','Исследована','Освоена'];

export function createSectorPanel(engine,{onChange,onSave,onGalaxy,onOpen,onHome,onFrontier,stress=false}={}){
  const style=document.createElement('style');
  style.textContent=`
#glxy-hud,#sector-panel {position:fixed;z-index:10002;color:#e5efff;background:rgba(12,21,35,.95);border:1px solid #41546b;border-radius:10px;font:13px/1.35 Arial,sans-serif;box-sizing:border-box;box-shadow:0 6px 24px #0007;}
#glxy-hud {left:10px;top:54px;padding:8px 11px;pointer-events:none;max-width:calc(100vw - 20px)}
#sector-panel {left:10px;bottom:10px;width:330px;max-width:calc(100vw - 20px);max-height:58dvh;overflow:auto;padding:12px}
#sector-panel h2 {font-size:17px;margin:0 0 4px;color:#f1f6ff}
#sector-panel .muted {color:#a7b9d1;font-size:12px}
#sector-panel .goal {color:#e9d39b;background:#242a33;border-left:3px solid #e6b866;padding:7px;margin:8px 0}
#sector-panel .meter {height:7px;background:#28394c;border-radius:8px;overflow:hidden;margin:5px 0 8px}
#sector-panel .meter > i {height:100%;display:block;background:#4fc3f7}
#sector-panel .actions {display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
#sector-panel button,#sector-panel select {border:1px solid #536a85;background:#20354e;color:#edf5ff;border-radius:6px;padding:8px 6px;font:inherit;cursor:pointer;min-height:34px}
#sector-panel button.primary {background:#205d7c;border-color:#59b8dc;font-weight:600;grid-column:1/-1}
#sector-panel button:disabled {opacity:.45;cursor:default}
#sector-panel button[hidden],#sector-panel select[hidden],#sector-panel [hidden]{display:none}
#sector-panel select {width:100%;margin-top:7px}
#sector-panel summary {cursor:pointer;color:#a6c8ed;padding:6px 0}
#sector-panel .toprow {display:flex;align-items:center;justify-content:space-between;gap:8px}
#sector-panel .legend {font-size:11px;color:#b5c5d9;margin-top:8px}
#sector-panel .legend span {white-space:nowrap;display:inline-block;margin:2px 6px 0 0}
#sector-panel .dot {display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}
#sector-panel .notice {min-height:14px;color:#a8ddfa;font-size:12px;margin-top:6px}
@media (max-width:600px){#glxy-hud{top:48px;font-size:11px}#sector-panel{max-height:46dvh;padding:9px;width:310px}#sector-panel h2{font-size:15px}}
`;
  document.head.append(style);
  const hud=document.createElement('aside');hud.id='glxy-hud';
  const panel=document.createElement('section');panel.id='sector-panel';
  panel.innerHTML=`<div class="toprow"><h2 data-k="title"></h2><button data-k="collapse" aria-label="Свернуть панель">−</button></div>
  <div data-k="body"><div class="muted" data-k="subtitle"></div>
  <div class="goal" data-k="goal"></div>
  <div data-k="progress"></div><div class="meter"><i data-k="meter"></i></div>
  <div class="muted" data-k="rate"></div>
  <div class="actions">
  <button class="primary" data-k="expand"></button>
  <button class="primary" data-k="found"></button>
  <button data-k="invest"></button><button data-k="research"></button>
  <button data-k="map">Карта сектора</button><button data-k="open">Открыть систему</button>
  <button data-k="next">Следующий фронтир</button><button data-k="home">Домой</button>
  </div>
  <details data-k="details"><summary>Управление и сохранение</summary>
  <select data-k="policy" aria-label="Политика сектора"></select>
  <div class="muted" data-k="desc"></div>
  <button data-k="save" style="margin-top:6px">Сохранить</button></details>
  <div class="legend" data-k="legend"><span><i class="dot" style="background:#5ad5ff"></i>Освоена</span><span><i class="dot" style="background:#85b2e8"></i>Исследована</span><span><i class="dot" style="background:#d6a957"></i>Зона сектора</span><span><i class="dot" style="background:#f9da7a"></i>Столица</span><span><i class="dot" style="background:#5b6473"></i>Не занята</span></div>
  <div class="notice" data-k="notice" role="status"></div></div>`;
  const byKey=new Map(Array.from(panel.querySelectorAll('[data-k]'),node=>[node.dataset.k,node]));
  const el=k=>byKey.get(k);
  const write=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  document.body.append(hud,panel);
  for(const [k,v] of Object.entries(labels)){const o=document.createElement('option');o.value=k;o.textContent=v;el('policy').append(o);}
  let id=0,view='planet',candidate=null,candidateRevision=-1,collapsed=false;
  function notify(s){el('notice').textContent=s;}
  function change(fn,success){if(fn()){onChange?.(id);onSave?.();notify(success);}else notify('Действие пока недоступно');refresh();}
  const click=(k,fn)=>el(k).addEventListener('click',fn);
  click('expand',()=>{const s=engine.state(id);if(!s)return;const start=s.policy!=='frontier';change(()=>engine.policy(id,start?'frontier':'balanced'),start?'Губернатор начал исследование и колонизацию.':'Освоение приостановлено.');});
  click('found',()=>change(()=>engine.activate(id),'Основана новая столица. Губернатор осваивает сектор.'));
  click('invest',()=>change(()=>engine.invest(id),'Развитие +8 п.п. Доход вырос.'));
  click('research',()=>change(()=>engine.research(),'Технологии повышены: доход и скорость освоения выросли.'));
  click('map',()=>onGalaxy?.(id));
  click('open',()=>onOpen?.(id));
  click('home',()=>onHome?.());
  click('next',()=>{const next=engine.findFrontier(id);if(next===null)notify('Нет доступных соседних систем вне секторов. Продолжайте освоение.');else onFrontier?.(next);});
  click('save',()=>notify(onSave?.()?'Прогресс сохранён.':'Сохранение недоступно в тесте.'));
  click('collapse',()=>{collapsed=!collapsed;el('body').hidden=collapsed;el('collapse').textContent=collapsed?'+':'−';el('collapse').setAttribute('aria-label',collapsed?'Развернуть панель':'Свернуть панель');if(!collapsed)refresh();});
  el('policy').addEventListener('change',()=>change(()=>engine.policy(id,el('policy').value),'Политика сектора изменена.'));
  function refresh(){
    if(candidateRevision!==engine.revision){candidate=engine.preview(id);candidateRevision=engine.revision;}
    const meta=engine.meta(id),s=engine.state(id),m=meta||candidate,totals=engine.totals();
    const speed=gameConfig.ui.simulationSpeed;
    write(hud,(stress?'ТЕСТ · ':'')+'Кредиты '+fmt(engine.credits)+'  ·  +'+totals.rate.toFixed(1)+'/игр.ч  ·  Тех. '+engine.tech+'/5  ·  Системы '+fmt(totals.owned)+'/'+fmt(engine.stars.length));
    if(collapsed)return;
    write(el('title'),meta?(meta.id===0?'Столичный сектор':'Сектор '+engine.stars[meta.capital].name):'Новый фронтир');
    write(el('subtitle'),engine.stars[id].name+' · '+states[engine.status(id)]+(meta?' · '+meta.distances.get(id)+'/'+SECTOR_JUMPS+' переходов от столицы':' · вне секторов'));
    const n=m?.count??0,owned=Math.floor(s?.settled??0),survey=Math.floor(s?.survey??0);
    const complete=!!s&&s.settled>=n;
    const adjacent=engine.adjacentOwned(id);
    write(el('goal'),!s?(adjacent?'Основать столицу нового сектора. Губернатор освоит до '+n+' систем в пределах 4 переходов.':'Новая столица должна граничить с уже освоенной системой.') : complete?'Сектор полностью освоен. Развивайте его или найдите следующий фронтир.':s.policy==='frontier'?'Губернатор осваивает сектор автоматически, от столицы к окраинам.':'Начните освоение, чтобы расширить владения за пределы столицы.');
    write(el('progress'),'Освоено '+owned+' / '+n+'  ·  исследовано '+survey+' / '+n);
    el('meter').style.width=(n?100*owned/n:0)+'%';
    write(el('rate'),s?'Развитие '+Math.round(s.development*100)+'%  ·  Доход '+engine.production(s).toFixed(1)+'/игр.ч'+(s.policy==='frontier'&&!complete?'  ·  Следующая колония через '+((Math.floor(s.settled)+1-s.settled)/((1+engine.tech)*.25)*gameConfig.ui.secondsPerGameHour/(speed||1)).toFixed(0)+(speed?' сек':' сек при ×1 (пауза)'):''):'Радиус сектора: '+SECTOR_JUMPS+' гиперперехода');
    el('expand').hidden=!s||complete;write(el('expand'),s?.policy==='frontier'?'Приостановить освоение':'Начать освоение сектора');
    el('found').hidden=!!s;el('found').disabled=!engine.canActivate(id);write(el('found'),'Основать сектор · '+FRONTIER_COST);
    const cost=engine.investCost(id);
    el('invest').hidden=!s;el('invest').disabled=!s||s.development>=1||engine.credits<cost;write(el('invest'),'Развить · '+(s?fmt(cost):''));
    el('research').disabled=engine.tech>=5||engine.credits<100*(engine.tech+1);write(el('research'),engine.tech>=5?'Технологии: максимум':'Технология · '+fmt(100*(engine.tech+1)));
    el('policy').hidden=!s;if(s&&el('policy').value!==s.policy)el('policy').value=s.policy;
    write(el('desc'),'Радиус 4 перехода. Ранее созданные сектора не пересекаются. Технология: +20% к доходу базового уровня и быстрее колонизация.');
    el('map').hidden=view==='galaxy';el('open').hidden=view!=='galaxy';el('open').disabled=engine.status(id)===0;write(el('open'),engine.status(id)===0?'Сначала исследовать':'Открыть систему');el('legend').hidden=view!=='galaxy';
    el('save').disabled=stress;
  }
  return {select(starId,nextView=view){id=starId;view=nextView;candidateRevision=-1;notify('');refresh();},setView(nextView){view=nextView;refresh();},refresh};
}
