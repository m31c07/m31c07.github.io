import {parseLink,request,loadBatch,discovery,catalogPage} from './api.js?v=13.3';
import {read,save,key} from './library.js';
const $=id=>document.getElementById(id),audio=$('audio'),state=read();
let activeSection=null,catalogScroll=0,homeCatalogScroll=0,catalogSerial=0;
let viewed=null, playing=null, tracks=[],selected=-1,queue=[],past=[],generation=0, retried=false, busy=false, pendingSeek=null, deferred=false, lastSave=0;
const fmt=n=>Math.floor((Number(n)||0)/60)+':'+String(Math.floor(Number(n)||0)%60).padStart(2,'0');
const lengthLabel=ts=>{const m=Math.floor(ts.reduce((s,t)=>s+(Number(t.duration)||0),0)/60);return (m>=60?Math.floor(m/60)+' ч ':'')+(m%60)+' мин'};
let statusTimer;
const status=(s,error=false)=>{clearTimeout(statusTimer);$('status').textContent=s;$('status').classList.toggle('error',error);if(s&&!s.endsWith('…'))statusTimer=setTimeout(()=>{$('status').textContent=''},error?7000:3500)};
function art(el,url){if(el.dataset.coverUrl===String(url||''))return;el.dataset.coverUrl=String(url||'');el.textContent='♫';if(typeof url==='string'&&url.startsWith('https://')){const img=new Image();img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>{if(el.contains(img))el.textContent='♫'};img.src=url;el.replaceChildren(img)}}
const PLAY='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4v16l13-8z" fill="currentColor" stroke="none"/></svg>';
const PAUSE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h4v16H7zM14 4h4v16h-4z" fill="currentColor" stroke="none"/></svg>';
const MORE='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
const isPlaying=()=>!deferred&&!audio.paused&&!audio.ended;
const playButton=(el,on)=>{el.innerHTML=on?PAUSE:PLAY;el.setAttribute('aria-label',on?'Пауза':'Воспроизвести')};
const listBy=id=>state.lists.find(x=>key(x.source)===id);
let tab='discovery',catalogLoaded=false,catalogPending=false;
function home(){ resetCatalogSection(); $('discovery').hidden=true;$('navDiscovery').setAttribute('aria-current','false');$('navSaved').setAttribute('aria-current','true');tab='saved';$('setup').hidden=!!state.lists.length;$('homeHeader').hidden=false;viewed=null;$('home').hidden=false;$('library').hidden=true;renderHome();document.querySelector('main').scrollTop=0}
function renderHome(){
 const root=$('tiles');root.replaceChildren();
 $('empty').hidden=!!state.lists.length;if(!state.lists.length&&!viewed&&tab==='saved')$('setup').hidden=false;
 $('setup').classList.toggle('first',!state.lists.length);
 const anchor=state.lists.length?$('homeHeader'):$('home');if(anchor.nextElementSibling!==$('setup'))anchor.after($('setup'));
 $('settings').hidden=!state.lists.length;$('homeTitle').hidden=!state.lists.length;
 for(const p of state.lists){
  const tile=document.createElement('article');tile.className='tile';tile.dataset.list=key(p.source);
  const wrap=document.createElement('div');wrap.className='tile-art';
  const c=document.createElement('button');c.className='cover tile-cover';c.setAttribute('aria-label','Открыть '+(p.title||'плейлист'));art(c,p.cover);c.onclick=()=>open(p);
  const play=document.createElement('button');play.className='tile-play';play.onclick=()=>playList(p);wrap.append(c,play);
  const row=document.createElement('div');row.className='tile-info';
  const title=document.createElement('button');title.className='tile-title';title.onclick=()=>open(p);
  const t=document.createElement('b');t.textContent=p.title||'Плейлист';
  const n=document.createElement('small');n.textContent=(p.ids?.length??p.tracks?.length??0)+' треков';title.append(t,n);
  const more=document.createElement('button');more.className='iconbtn tile-more';more.innerHTML=MORE;more.setAttribute('aria-label','Действия: '+t.textContent);more.setAttribute('aria-haspopup','dialog');more.onclick=()=>showMenu(p,more);
  row.append(title,more);tile.append(wrap,row);root.append(tile);
 }
 syncCards();
}
function syncCards(){
 for(const tile of $('tiles').children){
  const active=!!playing&&tile.dataset.list===key(playing.source);
  tile.classList.toggle('is-active',active);
  const button=tile.querySelector('.tile-play');playButton(button,active&&isPlaying());
  button.disabled=!listBy(tile.dataset.list)?.tracks?.some(t=>t.url);
 }
}
function playList(p){if(playing===p&&tracks[selected])toggle();else start(p)}
function renderList(){if(!viewed)return;const active=playing===viewed&&isPlaying();$('start').innerHTML=active?'<svg viewBox="0 0 24 24"><path d="M7 4h4v16H7zM14 4h4v16h-4z" fill="currentColor" stroke="none"/></svg>':'<svg viewBox="0 0 24 24"><path d="M8 4v16l13-8z" fill="currentColor" stroke="none"/></svg>';$('start').insertAdjacentHTML('beforeend',active?'<span>Пауза</span>':'<span>Играть</span>');$('start').setAttribute('aria-label',active?'Пауза':'Воспроизвести');$('title').textContent=viewed.title||'Плейлист';if($('cover').dataset.art!==String(viewed.cover||'')){art($('cover'),viewed.cover);$('cover').dataset.art=String(viewed.cover||'')}$('summary').textContent=(viewed.ids?.length??viewed.tracks.length)+' треков · '+(hasMore(viewed)?'загружено '+viewed.tracks.length:lengthLabel(viewed.tracks));const q=$('filter').value.toLowerCase(),root=$('tracks');root.replaceChildren();$('mix').classList.toggle('on',!!state.shuffle&&playing===viewed);$('mix').setAttribute('aria-pressed',String(!!state.shuffle&&playing===viewed));$('listLabel').textContent=state.shuffle&&playing===viewed?'Очередь · '+tracks.length:'Треки · '+viewed.tracks.length;const shown=playing===viewed?tracks:viewed.tracks;shown.forEach((t,i)=>{if(!((t.title||'')+' '+(t.artist||'')).toLowerCase().includes(q))return;const b=document.createElement('button');b.dataset.track=t.id;b.className='track'+(playing===viewed&&tracks[selected]?.id===t.id?' active':'');b.disabled=!t.url;const c=document.createElement('div');c.className='cover';art(c,t.cover);const text=document.createElement('span'),n=document.createElement('span'),a=document.createElement('span');n.className='name';a.className='artist';n.textContent=t.title||'Трек '+(i+1);a.textContent=t.artist||'';text.append(n,a);const d=document.createElement('span');d.className='duration';d.textContent=t.url?fmt(t.duration):'Недоступен';b.append(c,text,d);b.onclick=()=>{if(playing===viewed){if(i===selected)toggle();else choose(i)}else start(viewed,i)};root.append(b)})}
function open(p){$('discovery').hidden=true;$('setup').hidden=true;$('homeHeader').hidden=true;viewed=p;$('home').hidden=true;$('library').hidden=false;$('filter').value='';$('filter').hidden=true;renderList();document.querySelector('main').scrollTop=0;if(!p.catalogOnly&&(!p.ids||Date.now()-(p.updated||0)>120000))refresh(p).catch(e=>status(e.message,true))}
const refreshing=new WeakMap(), loading=new WeakMap();
const hasMore=p=>!!p?.ids&&p.tracks.length<p.ids.length;
function loadMore(p){
 if(loading.has(p))return loading.get(p);
 if(!hasMore(p)||refreshing.has(p))return Promise.resolve(false);
 const ids=p.ids,offset=p.tracks.length;
 const job=(async()=>{
  try{
   const batch=await loadBatch(ids.slice(offset,offset+25));
   if(p.ids!==ids||p.tracks.length!==offset)return false;
   p.tracks.push(...batch);
   if(playing===p){const added=batch.slice();if(state.shuffle)for(let i=added.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[added[i],added[j]]=[added[j],added[i]]}tracks.push(...added);metadata();remember()}
   save(state);if(viewed===p)renderList();renderHome();probeLog('Batch OK: '+batch.length+'; loaded '+p.tracks.length+'/'+ids.length);return true;
  }catch(e){probeLog('Batch error');return false}
 })().finally(()=>loading.delete(p));
 loading.set(p,job);probeLog('Batch start: '+offset);return job;
}
let probeLog=()=>{};
function prefetch(){if(playing&&hasMore(playing)&&tracks.length-selected-1<=10)void loadMore(playing)}
const main=document.querySelector('main');
main.addEventListener('scroll',()=>{if(viewed&&main.scrollHeight-main.scrollTop-main.clientHeight<280)void loadMore(viewed)},{passive:true});
async function refresh(p,force=false){
 if(refreshing.has(p))return refreshing.get(p);
 const job=(async()=>{
  if(loading.has(p))await loading.get(p);
  const d=await request(p.source,force,Math.max(25,p.tracks.length));
  Object.assign(p,{title:d.title||p.title||'Плейлист',cover:d.cover||p.cover,ids:d.ids,tracks:d.tracks.filter(t=>t&&typeof t.id==='string'),updated:Date.now()});
  if(playing===p&&tracks[selected]){
   const current=tracks[selected],byId=new Map(p.tracks.map(t=>[t.id,t]));
   if(state.shuffle){
    const seen=new Set(tracks.map(t=>t.id));
    tracks=tracks.map(t=>byId.get(t.id)||(t.id===current.id?t:null)).filter(Boolean);
    tracks.push(...p.tracks.filter(t=>!seen.has(t.id)));
   }else{
    tracks=p.tracks.slice();
    if(!byId.has(current.id))tracks.splice(Math.min(selected,tracks.length),0,current);
   }
   selected=tracks.findIndex(t=>t.id===current.id);
   metadata();remember();
  }
  save(state);if(viewed===p)renderList();renderHome();return p;
 })().finally(()=>refreshing.delete(p));
 refreshing.set(p,job);return job;
}
async function add(s){if(busy)return;busy=true;status('Загружаем…');try{const source=parseLink(s);let p=listBy(key(source));if(!p){p={source,tracks:[]};await refresh(p);state.lists.push(p)}else{p.source=source;await refresh(p,true)}save(state);renderHome();$('setup').hidden=true;$('form').hidden=true;$('manualToggle').setAttribute('aria-expanded','false');$('link').value='';open(p);status('')}catch(e){status(e.message,true)}finally{busy=false}}
function reorder(animate=false,restore=null){if(!playing)return;const root=$('tracks'),before=new Map([...root.children].map(el=>[el.dataset.track,el.getBoundingClientRect().top]));const current=tracks[selected];let order=playing.tracks.slice();if(state.shuffle){if(restore){const map=new Map(order.map(t=>[t.id,t]));order=restore.map(id=>map.get(id)).filter(Boolean);const seen=new Set(order.map(t=>t.id));order.push(...playing.tracks.filter(t=>!seen.has(t.id)))}else{order=order.filter(t=>t.id!==current?.id);for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}if(current)order.unshift(current)}}if(current&&!order.some(t=>t.id===current.id))order.unshift(current);tracks=order;selected=current?tracks.findIndex(t=>t.id===current.id):-1;renderList();remember();if(animate&&viewed===playing&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const el of root.children){const y=before.get(el.dataset.track);if(y!==undefined){const dy=y-el.getBoundingClientRect().top;if(dy)el.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],{duration:280,easing:'ease-out'})}}}
function playbackTime(){return pendingSeek!==null?pendingSeek:audio.currentTime||0}
function remember(){
 if(!playing||!tracks[selected]||!state.lists.includes(playing))return;
 state.resume={list:key(playing.source),track:tracks[selected].id,time:playbackTime(),order:state.shuffle?tracks.map(t=>t.id):null};save(state)
}
function restoreResume(){
 const r=state.resume,p=r&&listBy(r.list);
 if(!p)return;
 const t=p.tracks.find(t=>t.id===r.track&&t.url);if(!t)return;
 playing=p;tracks=p.tracks.slice();selected=tracks.indexOf(t);deferred=true;
 pendingSeek=Math.max(0,Math.min(Number(r.time)||0,Number(t.duration)||Infinity));
 if(state.shuffle)reorder(false,Array.isArray(r.order)?r.order:null);
 metadata();sync();
}
function metadata(){const t=tracks[selected];if(!t)return;for(const id of ['miniTitle','nowTitle'])$(id).textContent=t.title||'Трек';for(const id of ['miniArtist','nowArtist'])$(id).textContent=t.artist||'';art($('miniCover'),t.cover||playing.cover);art($('bigCover'),t.cover||playing.cover);$('nowNumber').textContent=(selected+1)+' / '+tracks.length;$('dock').hidden=false;document.body.classList.add('has-player');if('mediaSession'in navigator&&'MediaMetadata'in window){try{navigator.mediaSession.metadata=new MediaMetadata({title:t.title||'Трек',artist:t.artist||'',album:playing.title||'',artwork:(t.cover||playing.cover)?[{src:t.cover||playing.cover}]:[]})}catch{}}}
async function play(){
 if(selected<0||!tracks[selected]?.url)return;
 if(deferred){deferred=false;generation++;retried=false;audio.src=tracks[selected].url}
 try{await audio.play();status('')}catch(e){if(e.name!=='AbortError')status('Нажми Play ещё раз.',true)}
}
function choose(i,time=0,retry=false){
 if(!tracks[i]?.url)return;
 generation++;selected=i;retried=retry;pendingSeek=Math.max(0,Number(time)||0);deferred=true;
 metadata();renderList();syncCards();play();remember();prefetch()
}
function start(p,i=0){
 if(!p?.tracks?.some(t=>t.url)){status('В плейлисте нет доступных треков.',true);return}
 if(!p.tracks[i]?.url)i=p.tracks.findIndex(t=>t.url);
 playing=p;tracks=p.tracks.slice();selected=i;pendingSeek=0;deferred=true;
 reorder();choose(selected);if(!p.catalogOnly&&!p.ids)refresh(p).then(()=>{if(playing===p)prefetch()}).catch(()=>{})
}
function toggle(){if(selected<0)return;if(!isPlaying())play();else audio.pause()}
async function next(manual=false){
 if(selected<0)return;
 if(state.repeat===2&&!manual){audio.currentTime=0;play();return}
 let i=tracks.findIndex((t,j)=>j>selected&&t.url);
 if(i<0&&hasMore(playing)){const p=playing,g=generation;await loadMore(p);if(playing!==p||generation!==g)return;i=tracks.findIndex((t,j)=>j>selected&&t.url);if(i<0&&hasMore(p)){status('Не удалось загрузить следующие треки. Нажми Далее.',true);return}}
 if(i<0&&(state.repeat===1||manual)){if(state.shuffle){reorder();i=tracks.findIndex((t,j)=>j>0&&t.url);if(i<0)i=selected}else i=tracks.findIndex(t=>t.url)}
 if(i>=0)choose(i);else{sync();remember()}
}
function seekTo(t){
 if(!Number.isFinite(t))return;
 const d=deferred?(tracks[selected]?.duration||0):audio.duration;
 if(!Number.isFinite(d)||d<=0)return;
 const value=Math.max(0,Math.min(d,t));
 if(deferred||pendingSeek!==null)pendingSeek=value;
 else audio.currentTime=value;
 position();remember()
}
function prev(){if(playbackTime()>3){seekTo(0);return}for(let j=selected-1;j>=0;j--)if(tracks[j].url){choose(j);return}seekTo(0)}
function mixList(p,toggleMode=false){
 if(!p?.tracks?.some(t=>t.url)){status('В плейлисте нет доступных треков.',true);return}
 if(playing===p&&tracks[selected]){
  state.shuffle=toggleMode?!state.shuffle:true;
  reorder(true);flags();metadata();syncCards();
  if(!toggleMode&&!isPlaying())play();
 }else{
  state.shuffle=true;flags();
  const ids=p.tracks.map((t,i)=>t.url?i:-1).filter(i=>i>=0);
  if(ids.length)start(p,ids[Math.floor(Math.random()*ids.length)])
 }
}
function flags(){$('shuffle').classList.toggle('on',!!state.shuffle);$('shuffle').setAttribute('aria-pressed',String(!!state.shuffle));$('repeat').classList.toggle('on',!!state.repeat);$('repeat').dataset.mode=String(state.repeat||0);$('repeat').setAttribute('aria-pressed',String(!!state.repeat));$('repeat').setAttribute('aria-label',['Повтор выключен','Повтор всех','Повтор одного'][state.repeat||0]);save(state)}
function sync(){
 const on=isPlaying();
 playButton($('play'),on);playButton($('miniPlay'),on);
 if('mediaSession'in navigator)try{navigator.mediaSession.playbackState=on?'playing':'paused'}catch{}
 syncCards();renderList();position()
}
function duration(){return !deferred&&Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:tracks[selected]?.duration||0}
function position(){
 const d=duration(),t=playbackTime(),progress=d?Math.min(100,Math.max(0,100*t/d)):0;
 $('elapsed').textContent=fmt(t);$('total').textContent=fmt(d);$('seek').value=progress*10;
 $('seek').style.setProperty('--progress',progress+'%');$('miniProgress').style.width=progress+'%';
 if(d>0&&'mediaSession'in navigator)try{navigator.mediaSession.setPositionState({duration:d,position:Math.min(d,Math.max(0,t)),playbackRate:audio.playbackRate})}catch{}
}
function handlers(){if('mediaSession'in navigator)for(const [a,f] of Object.entries({play,pause:()=>audio.pause(),nexttrack:()=>next(true),previoustrack:prev,seekto:e=>seekTo(e.seekTime),seekforward:null,seekbackward:null}))try{navigator.mediaSession.setActionHandler(a,f)}catch{}}
audio.addEventListener('playing',()=>{handlers();sync();prefetch()});audio.addEventListener('pause',()=>{sync();remember()});audio.addEventListener('ended',()=>next());audio.addEventListener('loadedmetadata',()=>{if(pendingSeek!==null){audio.currentTime=Math.min(pendingSeek,audio.duration||pendingSeek);pendingSeek=null}position()});audio.addEventListener('timeupdate',()=>{position();if(Date.now()-lastSave>5000){lastSave=Date.now();remember()}});audio.addEventListener('error',async()=>{if(deferred||!playing||selected<0||retried)return status('Трек недоступен.',true);retried=true;const p=playing,id=tracks[selected].id,g=generation,time=playbackTime();try{await refresh(p,true);if(g!==generation)return;const t=p.tracks.find(x=>x.id===id);if(!t?.url)throw Error();const i=tracks.findIndex(x=>x.id===id);if(i<0)throw Error();tracks[i]=t;choose(i,time,true)}catch{if(g===generation)status('Не удалось обновить ссылку.',true)}});
const menu=$('playlistMenu');
let menuPlaylist=null,menuOpener=null;
function vkLink(p){
 const v=p.source;
 return 'https://vk.ru/music/playlist/'+v.owner_id+'_'+v.playlist_id+(v.access_key?'_'+v.access_key:'')
}
function sharedLink(p){const u=new URL(location.pathname,location.origin);u.hash='playlist='+encodeURIComponent(vkLink(p));return u.href}
function showMenu(p,opener){
 menuPlaylist=p;menuOpener=opener;
 $('menuTitle').textContent=p.title||'Плейлист';$('menuCount').textContent=(p.ids?.length??p.tracks.length)+' треков';
 art($('menuCover'),p.cover);$('openVK').href=vkLink(p);menu.showModal();
}
function closeMenu(){if(menu.open)menu.close()}
menu.addEventListener('close',()=>{if(menuOpener?.isConnected)menuOpener.focus({preventScroll:true});menuPlaylist=null;menuOpener=null});
menu.addEventListener('click',e=>{if(e.target===menu)closeMenu()});
$('menuClose').onclick=closeMenu;
$('menu').onclick=()=>{if(viewed)showMenu(viewed,$('menu'))};
$('menuMix').onclick=()=>{const p=menuPlaylist;closeMenu();if(p)mixList(p)};
$('reload').onclick=()=>{const p=menuPlaylist;closeMenu();if(p){status('Обновляем…');refresh(p,true).then(()=>status('Плейлист обновлён')).catch(e=>status(e.message,true))}};
$('copyLink').onclick=async()=>{
 const p=menuPlaylist;closeMenu();if(!p)return;
 const url=sharedLink(p);
 try{
  if(navigator.share){try{await navigator.share({title:p.title||'Плейлист',url});return}catch(e){if(e.name==='AbortError')return}}
  await navigator.clipboard.writeText(url);status('Ссылка на плеер скопирована')
 }catch{prompt('Скопируй ссылку на плейлист:',url)}
};
$('openVK').onclick=closeMenu;
$('forget').onclick=()=>{
 const p=menuPlaylist;closeMenu();if(!p||!confirm('Убрать плейлист из библиотеки M31 Music? В VK он останется.'))return;
 state.lists=state.lists.filter(x=>x!==p);if(state.resume?.list===key(p.source))state.resume=null;save(state);
 if(viewed===p)home();else renderHome();
 status('Плейлист убран из библиотеки')
};
$('settings').onclick=()=>{$('setup').hidden=!$('setup').hidden;if(!$('setup').hidden)$('setup').scrollIntoView({block:'nearest'})};
$('form').onsubmit=e=>{e.preventDefault();add($('link').value)};
$('manualToggle').onclick=()=>{const f=$('form');f.hidden=!f.hidden;$('manualToggle').setAttribute('aria-expanded',String(!f.hidden));if(!f.hidden)$('link').focus()};
$('paste').onclick=async()=>{
 let value;
 try{value=await navigator.clipboard.readText()}catch{$('form').hidden=false;$('manualToggle').setAttribute('aria-expanded','true');$('link').focus();status('Вставь ссылку вручную.');return}
 try{parseLink(value)}catch{status('Скопируй ссылку на плейлист из VK Музыки.',true);return}
 add(value)
};
$('back').onclick=()=>tab==='discovery'?returnCatalog():home();
$('filter').oninput=renderList;
$('searchToggle').onclick=()=>{const f=$('filter');f.hidden=!f.hidden;if(f.hidden){f.value='';renderList()}else f.focus()};
$('start').onclick=()=>{if(viewed)playList(viewed)};
$('mix').onclick=()=>{if(viewed)mixList(viewed,true)};
$('expand').onclick=()=>$('dock').classList.add('expanded');
$('collapse').onclick=()=>$('dock').classList.remove('expanded');
$('miniPlay').onclick=$('play').onclick=toggle;
$('miniNext').onclick=$('next').onclick=()=>next(true);
$('prev').onclick=prev;
$('shuffle').onclick=()=>{state.shuffle=!state.shuffle;reorder(true);flags();if(playing)metadata()};
$('repeat').onclick=()=>{state.repeat=((state.repeat||0)+1)%3;flags()};
$('seek').oninput=()=>seekTo(duration()*Number($('seek').value)/1000);
window.addEventListener('pagehide',remember);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&isPlaying())prefetch()});
flags();handlers();home();restoreResume();
if(location.hash.startsWith('#playlist=')){
 try{add(decodeURIComponent(location.hash.slice(10)));history.replaceState(null,'',location.pathname+location.search)}catch{}
}else if(!state.lists.length){
 $('setup').hidden=false
}

const guide=$('guideSlides'), dots=[...document.querySelectorAll('.guideNav button')];
function guideSync(){const n=Math.round(guide.scrollLeft/Math.max(1,guide.clientWidth));dots.forEach((b,i)=>b.setAttribute('aria-current',String(i===n)))}
guide.addEventListener('scroll',guideSync,{passive:true});dots.forEach((b,i)=>b.onclick=()=>guide.scrollTo({left:i*guide.clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}));


// Enabled only by ?debug=1. No tokens or track URLs are logged.
if(new URLSearchParams(location.search).get('debug')==='1'){
 const k='m31.music.backgroundProbe', panel=document.createElement('section');
 panel.style.cssText='padding:16px;overflow-wrap:anywhere';
 const output=document.createElement('pre');output.style.cssText='white-space:pre-wrap;font-size:12px';
 const clear=document.createElement('button');clear.className='round';clear.textContent='Очистить журнал';
 panel.append(clear,output);document.querySelector('main').append(panel);
 let lines=[];try{lines=JSON.parse(localStorage.getItem(k)||'[]')}catch{}
 const log=s=>{lines.push(new Date().toISOString()+' ['+document.visibilityState+'] '+s);lines=lines.slice(-100);try{localStorage.setItem(k,JSON.stringify(lines))}catch{}output.textContent=lines.join('\n')};
 clear.onclick=()=>{lines=[];log('Журнал очищен')};
 document.addEventListener('visibilitychange',()=>log('visibilitychange'));
 window.addEventListener('pagehide',()=>log('pagehide'));
 audio.addEventListener('playing',()=>log('playing'));
 probeLog=log;
 audio.addEventListener('ended',()=>log('ended'));
 log('Debug ready');
}



const sectionUrls=Object.fromEntries(Object.entries({'Новинки':'block=new_songs','Новые альбомы':'block=new_albums','Кураторы':'section=curators_genres','Новые имена':'block=new_artist','Выбор редакции':'block=editors_choice','Чарт VK Музыки':'block=chart','Музыкальные подборки':'block=collections','Рэп & Хип-Хоп':'block=rap','Поп':'block=pop','Рок':'block=rock','Музыка под настроение':'block=mood','На любой случай':'block=any_case'}).map(([k,v])=>[k,'https://vk.ru/audio?'+v]));
function resetCatalogSection(){
 activeSection=null;
 const panel=$('catalogSection');if(panel){panel.hidden=true;$('catalogBlocks').hidden=false;$('discovery').querySelector('h1').hidden=false}
}
function returnCatalog(){
 viewed=null;$('library').hidden=true;$('discovery').hidden=false;
 main.scrollTop=catalogScroll;
}
function renderCatalogBlocks(root,blocks,expanded){
  for(const [i,b] of blocks.entries()){
   const section=document.createElement('section'),h=document.createElement('h2');h.textContent=b.title;section.append(h);
   if(!expanded&&(b.url||b.sectionId||sectionUrls[b.title])){const more=document.createElement('button');more.className='catalogMore';more.textContent='Показать все ›';more.onclick=()=>openCatalogSection(b);h.append(more)}
   if(b.tracks){
    const p={source:{owner_id:0,playlist_id:-(++catalogSerial)},title:b.title,tracks:b.tracks,ids:b.tracks.map(t=>t.id),catalogOnly:true,updated:Date.now()};
    for(const [j,t] of b.tracks.entries()){
     const button=document.createElement('button');button.className='track';const cover=document.createElement('span');cover.className='cover';art(cover,t.cover);
     const info=document.createElement('span'),name=document.createElement('span'),artist=document.createElement('span');name.className='name';artist.className='artist';name.textContent=t.title;artist.textContent=t.artist;info.append(name,artist);
     const play=document.createElement('span');play.innerHTML=PLAY;button.append(cover,info,play);button.onclick=()=>{if(!t.url){status('Трек недоступен',true);return}if(playing===p&&tracks[selected]?.id===t.id)toggle();else start(p,j)};section.append(button);
    }
   }
   if(b.lists){
    const row=document.createElement('div');row.className=expanded?'catalogGrid':'catalogCarousel';
    for(const p of b.lists){
     const button=document.createElement('button');button.className='catalogCard';const cover=document.createElement('span');cover.className='cover';art(cover,p.cover);const title=document.createElement('b');title.textContent=p.title;button.append(cover,title);
     button.onclick=async()=>{const origin=activeSection;const saved=listBy(key(p.source));if(saved){catalogScroll=main.scrollTop;open(saved);return}status('Загружаем…');try{const temp={...p,tracks:[]};await refresh(temp);if(tab!=='discovery'||activeSection!==origin)return;catalogScroll=main.scrollTop;open(temp);status('')}catch(e){status(e.message,true)}};row.append(button);
    }
    section.append(row);
   }
   if(b.links){
    const row=document.createElement('div');row.className=expanded?'catalogGrid':'catalogCarousel';
    for(const l of b.links){const button=document.createElement('button');button.className='catalogCard';const cover=document.createElement('span');cover.className='cover';cover.style.borderRadius='50%';art(cover,l.cover);const title=document.createElement('b');title.textContent=l.title;button.append(cover,title);button.onclick=()=>{if(l.url&&/^https:\/\/(?:vk\.ru|vk\.com)\/audio(?:[?\/]|$)/.test(l.url))openCatalogSection({title:l.title,url:l.url});else status('Раздел куратора пока не поддерживается')};row.append(button)}
    section.append(row);
   }
   root.append(section);
  }

}
function openCatalogSection(b){
 if(!activeSection)homeCatalogScroll=main.scrollTop;
 const url=b.url&&/^https:\/\/(?:vk\.ru|vk\.com)\/audio\?/.test(b.url)?b.url:sectionUrls[b.title]||'';
 const s={title:b.title,url,sectionId:url?'':b.sectionId,cursor:'',pending:false,done:false,first:true,seen:new Set()};
 activeSection=s;$('catalogBlocks').hidden=true;$('discovery').querySelector('h1').hidden=true;
 const panel=$('catalogSection');panel.hidden=false;panel.replaceChildren();
 const back=document.createElement('button');back.className='round';back.textContent='‹ Назад';back.onclick=()=>{resetCatalogSection();main.scrollTop=homeCatalogScroll};
 const title=document.createElement('h2');title.textContent=b.title;
 const root=document.createElement('div');root.className='catalogSectionItems';
 const more=document.createElement('button');more.className='round catalogNext';more.onclick=()=>loadCatalogPage(s);
 panel.append(back,title,root,more);Object.assign(s,{root,more,titleEl:title});main.scrollTop=0;void loadCatalogPage(s);
}
async function loadCatalogPage(s){
 if(s!==activeSection||s.pending||s.done)return;
 s.pending=true;s.more.disabled=true;s.more.textContent='Загружаем…';
 try{
 const page=await catalogPage(s.url,s.sectionId,s.cursor);
 if(s!==activeSection)return;
 if(page.title)s.titleEl.textContent=page.title;
 const blocks=page.blocks.map(b=>{const copy={...b};for(const field of ['tracks','lists','links'])if(b[field])copy[field]=b[field].filter(t=>{const id=field+':'+(t.source?key(t.source):t.id||t.url||t.title);if(s.seen.has(id))return false;s.seen.add(id);return true});return copy}).filter(b=>b.tracks?.length||b.lists?.length||b.links?.length);
 renderCatalogBlocks(s.root,blocks,true);
 s.done=!page.cursor||page.cursor===s.cursor||!page.sectionId;s.cursor=page.cursor;s.sectionId=page.sectionId;s.first=false;
 s.more.hidden=s.done;s.more.textContent='Загрузить ещё';
 if(!s.root.children.length&&s.done)s.root.textContent='Нет доступной музыки';
 }catch(e){if(s===activeSection){s.more.hidden=false;s.more.textContent='Повторить';status(e.message,true)}}finally{s.pending=false;s.more.disabled=false}
}
main.addEventListener('scroll',()=>{const s=activeSection;if(s&&!viewed&&tab==='discovery'&&main.scrollHeight-main.scrollTop-main.clientHeight<280&&!s.more.hidden)void loadCatalogPage(s)},{passive:true});
function showDiscovery(){
 resetCatalogSection();
 tab='discovery';viewed=null;$('home').hidden=true;$('setup').hidden=true;$('library').hidden=true;$('homeHeader').hidden=true;$('discovery').hidden=false;
 $('navDiscovery').setAttribute('aria-current','true');$('navSaved').setAttribute('aria-current','false');document.querySelector('main').scrollTop=0;
 if(!catalogLoaded&&!catalogPending)loadDiscovery();
}
async function loadDiscovery(){
 catalogPending=true;const root=$('catalogBlocks');root.textContent='Загружаем музыку VK…';
 try{
  const blocks=await discovery();root.replaceChildren();
  if(!blocks.length)throw Error('Каталог не содержит доступной музыки');
  renderCatalogBlocks(root,blocks,false);
  catalogLoaded=true;
 }catch(e){root.textContent='Не удалось загрузить каталог VK. ';const retry=document.createElement('button');retry.className='round';retry.textContent='Повторить';retry.onclick=loadDiscovery;root.append(retry);probeLog('Catalog error: '+(e.code||e.name))}
 finally{catalogPending=false}
}
$('navDiscovery').onclick=showDiscovery;$('navSaved').onclick=home;
const originalMenu=$('menu').onclick;
$('menu').onclick=()=>{if(viewed&&!state.lists.includes(viewed)){if(viewed.catalogOnly)return;state.lists.push(viewed);save(state);renderHome();status('Плейлист сохранён');return}originalMenu()};
if(!location.hash.startsWith('#playlist=')&&!busy)showDiscovery();
