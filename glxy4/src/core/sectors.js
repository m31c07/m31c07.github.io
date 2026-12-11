import { WORLD_SEED, GENERATOR_VERSION, hash32, unit } from './seed.js';
import { generatePlanetarySystem } from '../utils/planetGenerator.js';

export const SAVE_VERSION = 1;
export const SECTOR_SIZE = 1200;
export const POLICIES = Object.freeze(['balanced','industry','science','frontier']);
const clamp = (n,lo,hi) => Math.min(hi,Math.max(lo,n));
const finite = (n, fallback=0) => Number.isFinite(n) ? n : fallback;

// Immutable index derived from the world, not stored in a save.
// Each star belongs to one fixed spatial sector. Home is a singleton sector.
// Rank is a stable prefix order, independent of technologies and policy.
export function buildSectorIndex(stars) {
  const sectors = new Map(), membership = new Array(stars.length);
  const rank = new Uint32Array(stars.length);
  for (const star of stars) {
    const key = star.id === 0 ? 'home' :
      Math.floor(star.x / SECTOR_SIZE) + ':' + Math.floor(star.y / SECTOR_SIZE);
    let meta = sectors.get(key);
    if (!meta) { meta = {id:key, ids:[], potential:0}; sectors.set(key,meta); }
    membership[star.id] = meta;
    meta.ids.push(star.id);
    meta.potential += 0.5 + unit(star.systemSeed ^ 0xa53b71);
  }
  for (const meta of sectors.values()) {
    meta.ids.sort((a,b) => hash32(stars[a].systemSeed ^ 0x4abfc1) -
      hash32(stars[b].systemSeed ^ 0x4abfc1) || a-b);
    meta.ids.forEach((id,i)=>{rank[id]=i;});
    meta.count=meta.ids.length;
    meta.potential/=meta.count;
  }
  return {sectors,membership,rank};
}

export class SectorEngine {
  constructor(stars, seed=WORLD_SEED, saved=null) {
    this.stars=stars; this.seed=seed; this.index=buildSectorIndex(stars);
    this.states=new Map(); this.hours=0; this.credits=100; this.tech=0; this.revision=0;
    this.states.set('home',{id:'home',policy:'balanced',survey:1,settled:1,development:0.16});
    if (saved && saved.version===SAVE_VERSION && saved.generator===GENERATOR_VERSION &&
        saved.seed===seed && saved.starCount===stars.length && Array.isArray(saved.sectors)) {
      this.hours=Math.max(0,finite(saved.hours));
      this.credits=Math.max(0,finite(saved.credits,100));
      this.tech=clamp(Math.floor(finite(saved.tech)),0,5);
      for(const row of saved.sectors) {
        const meta=this.index.sectors.get(row?.id);
        if(!meta || !POLICIES.includes(row.policy))continue;
        const survey=clamp(finite(row.survey),0,meta.count);
        this.states.set(meta.id,{id:meta.id,policy:row.policy,survey,
          settled:clamp(finite(row.settled),0,survey),development:clamp(finite(row.development),0,1)});
      }
    }
  }
  meta(id) { return this.index.membership[id]; }
  state(id) { return this.states.get(this.meta(id)?.id); }
  status(id) {
    const state=this.state(id), rank=this.index.rank[id];
    return !state ? 0 : rank<Math.floor(state.settled) ? 2 : rank<Math.floor(state.survey) ? 1 : 0;
  }
  development(id) {
    const s=this.state(id);
    return this.status(id)===2 ? clamp(s.development*(0.65+0.35*unit(this.stars[id].systemSeed^0x3912)),0,1) : 0;
  }
  production(s, settled=s.settled) {
    const meta=this.index.sectors.get(s.id);
    const factor=s.policy==='industry'?1.5:s.policy==='science'?0.8:s.policy==='frontier'?0.65:1;
    return settled * (0.25+s.development*4) * meta.potential * (1+0.2*this.tech)*factor;
  }
  totals() {
    let owned=0, surveyed=0, rate=0;
    for(const s of this.states.values()){
      owned+=Math.floor(s.settled); surveyed+=Math.floor(s.survey); rate+=this.production(s);
    }
    return {owned,surveyed,rate,active:this.states.size};
  }
  // One update per active sector. Closed-form integral of capped linear
  // expansion; no per-star simulation, even when the galaxy is fully owned.
  advance(dt) {
    if(!Number.isFinite(dt)||dt<=0)return;
    for(const s of this.states.values()) {
      const n=this.index.sectors.get(s.id).count;
      const beforeSurvey=Math.floor(s.survey), beforeSettled=Math.floor(s.settled);
      let average=s.settled;
      if(s.policy==='frontier' && s.id!=='home') {
        const speed=(1+this.tech)*0.25;
        const v=2*speed;
        // Survey always runs faster than settlement; starts with survey >= settled.
        s.survey=Math.min(n,s.survey+v*dt);
        const t=Math.min(dt,(n-s.settled)/speed);
        const integral=s.settled*t+0.5*speed*t*t+n*(dt-t);
        average=integral/dt;
        s.settled=Math.min(n,s.settled+speed*dt);
      }
      this.credits+=this.production(s,average)*dt;
      if(beforeSurvey!==Math.floor(s.survey)||beforeSettled!==Math.floor(s.settled))this.revision++;
    }
    this.hours+=dt;
  }
  activate(starId) {
    const meta=this.meta(starId);
    if(!meta || this.states.has(meta.id) || this.credits<50)return false;
    this.credits-=50;
    this.states.set(meta.id,{id:meta.id,policy:'frontier',survey:0,settled:0,development:0.1});
    this.revision++;return true;
  }
  policy(starId,value) {
    const s=this.state(starId);
    if(!s||!POLICIES.includes(value))return false;
    s.policy=value;this.revision++;return true;
  }
  invest(starId) {
    const s=this.state(starId);
    if(!s||s.settled<1||s.development>=1)return false;
    const cost=Math.ceil(25*Math.max(1,s.settled)*(1+s.development));
    if(this.credits<cost)return false;
    this.credits-=cost;s.development=Math.min(1,Math.round((s.development+0.08)*1000)/1000);
    this.revision++;return true;
  }
  research() {
    const cost=100*(this.tech+1);
    if(this.tech>=5||this.credits<cost)return false;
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
      sectorId:this.meta(starId).id,policy:s?.policy??null,homePlanet:home};
  }
  snapshot() {
    return {version:SAVE_VERSION,generator:GENERATOR_VERSION,seed:this.seed,
      starCount:this.stars.length,hours:this.hours,credits:this.credits,tech:this.tech,
      sectors:[...this.states.values()].map(s=>({...s}))};
  }
  fillForTest() {
    for(const meta of this.index.sectors.values())this.states.set(meta.id,
      {id:meta.id,policy:'industry',survey:meta.count,settled:meta.count,development:0.8});
    this.tech=5;this.revision++;
  }
}
