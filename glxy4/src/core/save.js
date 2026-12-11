const KEY='glxy4-sector-save-v1';
export function loadSave() {
  try {return JSON.parse(localStorage.getItem(KEY)||'null');}
  catch(e){console.warn('Save unavailable',e);return null;}
}
export function saveGame(engine) {
  try {localStorage.setItem(KEY,JSON.stringify(engine.snapshot()));return true;}
  catch(e){console.warn('Save failed',e);return false;}
}
