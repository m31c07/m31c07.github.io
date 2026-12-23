const KEY='m31.music.library.v2';
export function read(){try{return JSON.parse(localStorage.getItem(KEY))||{lists:[],shuffle:false,repeat:0,resume:null}}catch{return {lists:[],shuffle:false,repeat:0,resume:null}}}
export function save(state){try{localStorage.setItem(KEY,JSON.stringify(state))}catch(e){console.warn('Storage unavailable',e)}}
export const key=v=>v.owner_id+'_'+v.playlist_id;
export function legacy(){try{return JSON.parse(localStorage.getItem('m31.music.native.v1'))}catch{return null}}
