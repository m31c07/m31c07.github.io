export function parseLink(s){
 const u=new URL(s.trim());
 if(u.protocol!=='https:'||!['vk.ru','vk.com','m.vk.ru','m.vk.com','www.vk.ru','www.vk.com'].includes(u.hostname))throw Error('Нужна ссылка VK.');
 const raw=u.searchParams.get('z')||u.pathname;
 const m=raw.match(/(?:audio_playlist|(?:music\/)?playlist\/)(-?\d+)_(\d+)(?:_([a-z0-9]+))?(?=$|[/?&#])/i);
 if(!m)throw Error('Нужна ссылка на плейлист с ключом доступа.');
 return {owner_id:Number(m[1]),playlist_id:Number(m[2]),access_key:m[3]||u.searchParams.get('access_key')||''};
}
const API='https://77-91-73-75.sslip.io/api/music/playlist';
export async function request(v,refresh=false){
 const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),35000);
 try{const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...v,refresh}),signal:controller.signal,cache:'no-store'});
 const data=await r.json();if(!r.ok||!Array.isArray(data.tracks))throw Error(data.error||'HTTP '+r.status);return data}finally{clearTimeout(timeout)}
}