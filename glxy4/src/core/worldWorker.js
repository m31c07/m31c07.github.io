import { generateGalaxyMap } from '../utils/mapGenerator.js';
try { self.postMessage({stars:generateGalaxyMap()}); }
catch(e){ self.postMessage({error:String(e)}); }
