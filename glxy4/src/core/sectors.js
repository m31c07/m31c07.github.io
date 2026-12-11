import { WORLD_SEED, GENERATOR_VERSION, hash32, unit } from './seed.js';
import { generatePlanetarySystem } from '../utils/planetGenerator.js';

export const SAVE_VERSION = 2;
export const SECTOR_JUMPS = 4;
export const POLICIES = Object.freeze(['balanced','industry','science','frontier']);
export const FRONTIER_COST=50;
const clamp = (n,lo,hi) => Math.min(hi,Math.max(lo,n));
const finite = (n,fallback=0) => Number.isFinite(n) ? n : fallback;

// A sector is a connected, non-overlapping BFS footprint up to four hyperlane
// jumps from its capital. Existing sectors retain priority. BFS order is stable
// and is also the settlement order, so every settled prefix is connected.
// Membership/rank/jumps are derived runtime indexes, NOT saved world state.
export function sectorFootprint(stars,capital,membership,radius=SECTOR_JUMPS) {
  if(!stars[capital]||membership[capital])return null;
  const ids=[capital], distances=new Map([[capital,0]]);
  let potential=0;
  for(let i=0;i<ids.length;i++){
    const id=ids[i],d=distances.get(id);
    potential+=0.5+unit(stars[id].systemSeed^0xa53b71);
    if(d>=radius)continue;
    const neighbors=[...stars[id].connections].sort((a,b)=>a-b);
    for(const n of neighbors){
      if(!stars[n]||membership[n]||distances.has(n))continue;
      distances.set(n,d+1);ids.push(n);
    }
  }
  return {id:capital,capital,ids,distances,count:ids.length,potential:potential/ids.length,radius};
}

export class SectorEngine {
  constructor(stars,seed=WORLD_SEED,saved=null){
    if(!stars.length)throw new Error('Empty galaxy');
    this.stars=stars;this.seed=seed;
    this.index={sectors:new Map(),membership:new Array(stars.length),rank:new Uint32Array(stars.length)};
    this.states=new Map();this.hours=0;this.credits=100;this.tech=0;this.revision=0;
    this.claim(0);
    this.states.set(0,{id:0,policy:'balanced',survey:1,settled:1,development:0.16});
    if(saved&&saved.version===SAVE_VERSION&&saved.generator===GENERATOR_VERSION&&
      saved.seed===seed&&saved.starCount===stars.length&&Array.isArray(saved.sectors)){
      this.hours=Math.max(0,finite(saved.hours));this.credits=Math.max(0,finite(saved.credits,100));
      this.tech=clamp(Math.floor(finite(saved.tech)),0,5);
      // Creation order is authoritative and reconstructs the exact footprints.
      for(const row of saved.sectors){
        if(!row||!Number.isInteger(row.id)||!POLICIES.includes(row.policy)||!stars[row.id])continue;
        if(row.id!==0&&this.states.has(row.id))continue;
        const meta=row.id===0?this.meta(0):this.claim(row.id);
        if(!meta)continue;
        const survey=clamp(finite(row.survey,1),1,meta.count);
        this.states.set(meta.id,{id:meta.id,policy:row.policy,survey,
          settled:clamp(finite(row.settled,1),1,survey),development:clamp(finite(row.development),0,1)});
      }
    }
  }
  claim(id){
    const meta=sectorFootprint(this.stars,id,this.index.membership);
    if(!meta)return null;
    this.index.sectors.set(id,meta);
    meta.ids.forEach((starId,i)=>{this.index.membership[starId]=meta;this.index.rank[starId]=i;});
    return meta;
  }
  meta(id){return this.index.membership[id];}
  preview(id){return this.meta(id)||sectorFootprint(this.stars,id,this.index.membership);}
  state(id){return this.states.get(this.meta(id)?.id);}
  status(id){
    const s=this.state(id),rank=this.index.rank[id];
    return !s?0:rank<Math.floor(s.settled)?2:rank<Math.floor(s.survey)?1:0;
  }
  development(id){
    const s=this.state(id);
    return this.status(id)===2?clamp(s.development*(0.65+0.35*unit(this.stars[id].systemSeed^0x3912)),0,1):0;
  }
  production(s,settled=s.settled){
    const meta=this.index.sectors.get(s.id);
    const factor=s.policy==='industry'?1.5:s.policy==='science'?0.8:s.policy==='frontier'?0.65:1;
    return settled*(0.25+s.development*4)*meta.potential*(1+0.2*this.tech)*factor;
  }
  totals(){
    let owned=0,surveyed=0,rate=0;
    for(const s of this.states.values()){
      owned+=Math.floor(s.settled);surveyed+=Math.floor(s.survey);rate+=this.production(s);
    }
    return {owned,surveyed,rate,active:this.states.size};
  }
  advance(dt){
    if(!Number.isFinite(dt)||dt<=0)return;
    for(const s of this.states.values()){
      const n=this.index.sectors.get(s.id).count;
      const beforeSurvey=Math.floor(s.survey),beforeSettled=Math.floor(s.settled);
      let average=s.settled;
      if(s.policy==='frontier'&&s.settled<n){
        const speed=(1+this.tech)*0.25;
        s.survey=Math.min(n,s.survey+2*speed*dt);
        const t=Math.min(dt,(n-s.settled)/speed);
        const integral=s.settled*t+0.5*speed*t*t+n*(dt-t);
        average=integral/dt;s.settled=Math.min(n,s.settled+speed*dt);
      }
      this.credits+=this.production(s,average)*dt;
      if(beforeSurvey!==Math.floor(s.survey)||beforeSettled!==Math.floor(s.settled))this.revision++;
    }
    this.hours+=dt;
  }
  adjacentOwned(id){return !!this.stars[id]?.connections.some(n=>this.status(n)===2);}
  canActivate(id){return !!this.stars[id]&&!this.meta(id)&&this.adjacentOwned(id)&&this.credits>=FRONTIER_COST;}
  activate(id){
    if(!this.canActivate(id))return false;
    const meta=this.claim(id);if(!meta)return false;
    this.credits-=FRONTIER_COST;
    this.states.set(id,{id,policy:'frontier',survey:1,settled:1,development:0.1});
    this.revision++;return true;
  }
  findFrontier(preferredId=0){
    const preferred=this.meta(preferredId);
    const scan=meta=>{
      const s=this.states.get(meta.id);if(!s)return null;
      for(let i=0;i<Math.floor(s.settled);i++){
        const ids=this.stars[meta.ids[i]].connections;
        let best=null;
        for(const n of ids)if(!this.meta(n)&&(best===null||n<best))best=n;
        if(best!==null)return best;
      }
      return null;
    };
    if(preferred){const id=scan(preferred);if(id!==null)return id;}
    for(const meta of this.index.sectors.values()){
      if(meta===preferred)continue;
      const id=scan(meta);if(id!==null)return id;
    }
    return null;
  }
  policy(id,value){
    const s=this.state(id);if(!s||!POLICIES.includes(value)||s.policy===value)return false;
    s.policy=value;this.revision++;return true;
  }
  investCost(id){
    const s=this.state(id);return s?Math.ceil(25*Math.max(1,s.settled)*(1+s.development)):Infinity;
  }
  invest(id){
    const s=this.state(id);if(!s||s.development>=1)return false;
    const cost=this.investCost(id);if(this.credits<cost)return false;
    this.credits-=cost;s.development=Math.min(1,Math.round((s.development+0.08)*1000)/1000);
    this.revision++;return true;
  }
  research(){
    const cost=100*(this.tech+1);if(this.tech>=5||this.credits<cost)return false;
    this.credits-=cost;this.tech++;this.revision++;return true;
  }
  materialize(starId) {
    const base=this.stars[starId];
    if(!base)throw new RangeError('Unknown star');
    const status=this.status(starId), dev=this.development(starId), s=this.state(starId);
    const planets=generatePlanetarySystem(base.name,base.x,base.y,base.systemSeed,starId===0);
    let home=planets.planets.findIndex(p=>p.habitable&&p.type!=='gas');
    if(home<0)home=planets.planets.findIndex(p=>p.type!=='gas');
    if(home<0)home=0;
    // The home world is the one initially inhabited planet.
    planets.planets.forEach((p,i)=>{
      const preference=s?.policy==='industry' ? (['rocky','crystal','volcanic','lava'].includes(p.type)?1:0.65) : s?.policy==='science' ? (['terran','ocean','ice'].includes(p.type)?1:0.65) : 1;
      const factor=p.type==='gas'?0:preference*(0.25+0.75*unit(base.systemSeed ^ hash32(i+11)));
      const permitted=starId!==0||i===home||this.tech>=2;
      p.developmentLevel=permitted?Math.min(1,dev*factor*(1+0.1*this.tech)):0;
      p.moons.forEach((m,j)=>{
        m.developmentLevel=(starId!==0||this.tech>=2) && m.type!=='gas' ?
          Math.min(1,dev*(0.1+0.4*unit(base.systemSeed ^ hash32(i*8+j+101)))*(1+0.1*this.tech)):0;
      });
    });
    return {...base,planets,owner:status===2?0:null,explored:status>0,
      sectorId:this.meta(starId)?.id??null,policy:s?.policy??null,homePlanet:home};
  }

  snapshot(){
    return {version:SAVE_VERSION,generator:GENERATOR_VERSION,seed:this.seed,
      starCount:this.stars.length,hours:this.hours,credits:this.credits,tech:this.tech,
      sectors:[...this.states.values()].map(s=>({...s}))};
  }
  fillForTest(){
    // Fill even disconnected components; the stress scenario is not gameplay.
    for(const star of this.stars)if(!this.meta(star.id))this.claim(star.id);
    for(const meta of this.index.sectors.values())this.states.set(meta.id,
      {id:meta.id,policy:'industry',survey:meta.count,settled:meta.count,development:0.8});
    this.tech=5;this.revision++;
  }
}
