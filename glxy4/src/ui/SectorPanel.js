const labels={balanced:'Баланс',industry:'Промышленность',science:'Наука',frontier:'Фронтир'};
export function createSectorPanel(engine,{onChange,onSave,onGalaxy,stress=false}={}) {
  const panel=document.createElement('section');
  panel.id='sector-panel';
  panel.style.cssText='position:fixed;left:10px;bottom:10px;z-index:10002;width:min(290px,calc(100vw - 20px));padding:10px;background:rgba(12,19,30,.94);border:1px solid #384861;border-radius:10px;color:#dce7f7;font:13px Arial;box-sizing:border-box;box-shadow:0 6px 24px #0008';
  const heading=document.createElement('strong'), stats=document.createElement('div'), detail=document.createElement('div'), notice=document.createElement('div'), actions=document.createElement('div');
  stats.style.cssText=detail.style.cssText='margin-top:6px;line-height:1.55;white-space:pre-line';
  actions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin-top:8px';
  notice.style.cssText='color:#9eafc6;font-size:11px;margin-top:6px';
  const select=document.createElement('select');
  for(const [k,v] of Object.entries(labels)){const o=document.createElement('option');o.value=k;o.textContent=v;select.append(o);}
  select.style.cssText='background:#22354b;color:white;border:1px solid #526985;padding:5px;border-radius:4px';
  let id=0;
  function button(label,fn){const b=document.createElement('button');b.textContent=label;b.style.cssText='background:#22354b;color:white;border:1px solid #526985;padding:5px 8px;border-radius:4px;cursor:pointer';b.addEventListener('click',fn);actions.append(b);return b;}
  function change(fn){if(fn()){notice.textContent='Изменения применены';onChange?.(id);onSave?.();}else notice.textContent='Недостаточно ресурсов или достигнут предел';refresh();}
  const activate=button('Открыть фронтир · 50',()=>change(()=>engine.activate(id)));
  const invest=button('Развить',()=>change(()=>engine.invest(id)));
  const tech=button('Технология',()=>change(()=>engine.research()));
  const save=button('Сохранить',()=>{notice.textContent=onSave?.()?'Сохранено':'Сохранение недоступно';});
  button('Галактика',()=>onGalaxy?.());
  select.addEventListener('change',()=>change(()=>engine.policy(id,select.value)));
  panel.append(heading,stats,detail,actions,select,notice);document.body.append(panel);
  const fmt=n=>Math.floor(n).toLocaleString('ru-RU');
  function refresh() {
    const meta=engine.meta(id), s=engine.state(id), totals=engine.totals();
    heading.textContent=(stress?'ТЕСТ · ':'')+(meta.id==='home'?'Родная система':'Сектор '+meta.id);
    stats.textContent='Кредиты: '+fmt(engine.credits)+'  |  +'+totals.rate.toFixed(1)+'/ч\nТехнологии: '+engine.tech+'/5  |  Секторы: '+totals.active+'\nОсвоено: '+fmt(totals.owned)+' / '+fmt(engine.stars.length);
    detail.textContent=engine.stars[id].name+' · '+['не исследована','исследована','освоена'][engine.status(id)]+'\nИсследовано: '+fmt(s?.survey??0)+' / '+fmt(meta.count)+'\nОсвоено в секторе: '+fmt(s?.settled??0)+' / '+fmt(meta.count)+'\nРазвитие: '+Math.round((s?.development??0)*100)+'%';
    activate.hidden=!!s;invest.hidden=!s;select.hidden=!s;
    if(s){select.value=s.policy;invest.textContent='Развить · '+fmt(Math.ceil(25*Math.max(1,s.settled)*(1+s.development)));invest.disabled=s.settled<1||s.development>=1;}
    tech.textContent='Технология · '+fmt(100*(engine.tech+1));tech.disabled=engine.tech>=5;
    save.disabled=stress;
  }
  return {select(starId){id=starId;refresh();},refresh};
}
