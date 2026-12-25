export function parseLink(s){
 const text=s.trim();
 let u;
 try{u=new URL(text)}catch{throw Error('Нужна ссылка на плейлист VK.')}
 if(u.protocol!=='https:'||!['vk.ru','vk.com','m.vk.ru','m.vk.com','www.vk.ru','www.vk.com'].includes(u.hostname))throw Error('Нужна ссылка VK.');
 const raw=u.searchParams.get('z')||u.pathname;
 const m=raw.match(/(?:audio_playlist|(?:music\/)?playlist\/)(-?\d+)_(\d+)(?:_([a-z0-9]+))?(?=$|[/?&#])/i);
 if(!m)throw Error('Нужна ссылка на плейлист с ключом доступа.');
 const owner_id=Number(m[1]),playlist_id=Number(m[2]),access_key=m[3]||u.searchParams.get('access_key')||'';
 if(!Number.isSafeInteger(owner_id)||!owner_id||!Number.isSafeInteger(playlist_id)||playlist_id<=0||!/^[A-Za-z0-9_-]{0,128}$/.test(access_key))throw Error('Некорректная ссылка на плейлист VK.');
 return {owner_id,playlist_id,access_key};
}
const API='https://77-91-73-75.sslip.io/api/music/token';
const STORAGE='m31.music.guest.v1';
let token='', pending=null, seq=0;
try{token=localStorage.getItem(STORAGE)||''}catch{}
function tokenFresh(t){
 try{
  const p=t.split('.')[2].replace(/-/g,'+').replace(/_/g,'/');
  const exp=JSON.parse(atob(p)).exp;
  return Number.isFinite(exp)&&exp*1000>Date.now()+300000;
 }catch{return false}
}
async function getToken(rejected=''){
 if(token&&token!==rejected&&tokenFresh(token))return token;
 if(!pending)pending=(async()=>{
  const c=new AbortController(), timer=setTimeout(()=>c.abort(),20000);
  try{
   const r=await fetch(API,{cache:'no-store',signal:c.signal});
   const d=await r.json();
   if(!r.ok||typeof d.token!=='string'||!d.token)throw Error(d.error||'Токен недоступен');
   if(!tokenFresh(d.token))throw Error('Сервер выдал просроченный или истекающий токен');
   token=d.token;try{localStorage.setItem(STORAGE,token)}catch{}
   return token;
  }finally{clearTimeout(timer)}
 })().finally(()=>{pending=null});
 return pending;
}
function jsonp(method,params,t){
 return new Promise((resolve,reject)=>{
  const cb='m31vk_'+Date.now()+'_'+(++seq), s=document.createElement('script');
  const cleanup=()=>{clearTimeout(timer);s.remove();delete window[cb]};
  const timer=setTimeout(()=>{cleanup();reject(Error('VK: таймаут'))},20000);
  window[cb]=d=>{cleanup();if(d?.error){const e=Error(d.error.error_msg||'Ошибка VK');e.code=d.error.error_code;reject(e)}else if(d&&'response'in d)resolve(d.response);else reject(Error('Некорректный ответ VK'))};
  s.onerror=()=>{cleanup();reject(Error('VK: ошибка сети'))};
  s.referrerPolicy='no-referrer';
  s.src='https://api.vk.ru/method/'+method+'?'+new URLSearchParams({...params,access_token:t,v:'5.293',callback:cb});
  document.head.appendChild(s);
 });
}
async function vk(method,params){
 const t=await getToken();
 try{return await jsonp(method,params,t)}catch(e){
  if(Number(e.code)!==5&&!/token expired|invalid access token|access token has expired|user authorization failed/i.test(e.message))throw e;
  const fresh=await getToken(t);
  if(fresh===t)throw Error('VK отклонил токен. Попробуй позже.');
  return jsonp(method,params,fresh);
 }
}
const https=v=>typeof v==='string'&&v.startsWith('https://')?v:'';
function art(o){for(const k of ['photo_600','photo_300','photo_270','photo_1200','photo_135','photo_68','photo_34','url']){const v=https(o?.[k]);if(v)return v}return ''}
const ident=s=>String(s).split('_').slice(0,2).join('_');
export async function loadBatch(ids){
 const byId=new Map();
 if(ids.length){
  const d=await vk('audio.getById',{audios:ids.join(',')});
  for(const t of (Array.isArray(d)?d:d.items||[]))byId.set(t.owner_id+'_'+t.id,t);
 }
 return ids.map((id,i)=>{
  const t=byId.get(ident(id))||{}, a=t.album||{};
  return {id:ident(id),artist:t.artist||'Unknown artist',title:t.title||'Track '+(i+1),duration:Number(t.duration)||0,url:https(t.url),cover:art(a.thumb)||art(a.photo)||art(t.thumb)||art(t.photo),album_title:a.title||''};
 });
}
export async function request(v,refresh=false,limit=25){
 const pack=await vk('audio.getPlaylistById',{...v,extra_fields:'audio_ids'});
 const p=pack.playlist||{}, ids=(pack.audio_ids||[]).map(x=>x.audio_id).filter(x=>typeof x==='string');
 const tracks=[];
 for(let i=0;i<Math.min(ids.length,limit);i+=25)tracks.push(...await loadBatch(ids.slice(i,Math.min(i+25,limit))));
 return {title:p.title||'Плейлист',cover:art(p.photo),ids,tracks};
}
// Temporary background playback probe; does not modify the playlist.
export async function backgroundProbe(source){
 const pack=await vk('audio.getPlaylistById',{...source,extra_fields:'audio_ids'});
 const ids=(pack.audio_ids||[]).map(x=>x.audio_id).filter(x=>typeof x==='string').slice(0,25);
 if(!ids.length)throw Error('No audio IDs');
 const d=await vk('audio.getById',{audios:ids.join(',')});
 return (Array.isArray(d)?d:d.items||[]).length;
}

function parseCatalog(first,sec){
 const index=items=>new Map((items||[]).map(x=>[x.owner_id+'_'+x.id,x]));
 const ai=index(first.audios),pi=index(first.playlists);
 const li=new Map((first.links||[]).map(x=>[x.id,x]));
 const blocks=[];let header=null;
 for(const b of sec?.blocks||[]){
  if(b.layout?.name==='header'){header=b;continue}
  const more={url:b.url||header?.url||'',sectionId:header?.actions?.find(a=>a.action?.type==='open_section')?.action?.section_id||b.meta?.show_all_info?.section_id||''};header=null;
  const title=b.title||b.layout?.title||'Музыка';
  const tracks=(b.audios_ids||[]).map(id=>ai.get(ident(id))).filter(Boolean).map(t=>({id:t.owner_id+'_'+t.id,title:t.title,artist:t.artist,duration:Number(t.duration)||0,url:https(t.url),cover:art(t.album?.thumb)||art(t.thumb)||art(t.photo)}));
  if(tracks.length)blocks.push({title,tracks,...more});
  const lists=(b.playlists_ids||[]).map(id=>pi.get(ident(id))).filter(Boolean).map(p=>({title:p.title||'Плейлист',cover:art(p.photo)||art(p.thumb),subtitle:p.main_artists?.map(a=>a.name).join(', ')||'',source:{owner_id:Number(p.owner_id),playlist_id:Number(p.id),access_key:p.access_key||''}}));
  if(lists.length)blocks.push({title,lists,...more});
  const links=(b.links_ids||[]).map(id=>li.get(id)).filter(Boolean).map(l=>({title:l.title,cover:https(l.image?.slice().sort((a,b)=>b.width-a.width)[0]?.url),url:https(l.url)}));
  if(links.length)blocks.push({title,links,...more});
 }
 return blocks;
}

const catalogParams={client_id:6287487,vk_platform:'web2'};
export async function catalogPage(url='https://vk.ru/audio',sectionId='',cursor=''){
 const first=sectionId?await vk('catalog.getSection',{...catalogParams,section_id:sectionId,start_from:cursor}):await vk('catalog.getAudio',{...catalogParams,url,need_blocks:1,owner_id:0});
 const sec=first.section||first.catalog?.sections?.[0];
 if(!sec)throw Error('Раздел VK недоступен');
 return {title:sec.title,sectionId:sec.id,cursor:sec.next_from||sec.blocks?.find(b=>b.next_from)?.next_from||'',blocks:parseCatalog(first,sec)};
}
export async function discovery(){return (await catalogPage()).blocks}
