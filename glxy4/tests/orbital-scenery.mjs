import assert from 'node:assert/strict';
import {generatePlanetarySystem as gen} from '../src/utils/planetGenerator.js';
let hasBelt=0, noBelt=0, ringCount=0;
for(let seed=0;seed<2000;seed++){
  const keyed=Math.imul(seed,0x9e3779b9)>>>0;
  const home=seed===0, s=gen('Kern',1,2,keyed,home);
  if(seed<16)assert.deepEqual(s,gen('Kern',1,2,keyed,home));
  if(s.asteroidBelts.length)hasBelt++;else noBelt++;
  ringCount+=s.planets.filter(p=>p.rings).length;
  if(home){assert.ok(s.asteroidBelts.length);assert.ok(s.planets.some(p=>p.rings));}
  assert.ok(s.asteroidBelts.length<=2);
  for(const [i,b] of s.asteroidBelts.entries()){
    assert.ok(b.innerRadius<b.outerRadius&&b.orbitSpeed>0);
    if(i>0)assert.ok(s.asteroidBelts[i-1].outerRadius < b.innerRadius);
    for(const p of s.planets){
      const ext=Math.max(p.size/2,...p.moons.map(m=>m.orbitRadius+m.size/2),(p.rings?.outerRadius??0)*p.size/2);
      assert.ok(b.outerRadius < p.orbitRadius-ext || b.innerRadius>p.orbitRadius+ext,JSON.stringify({seed,b,p}));
    }
  }
}
assert.ok(hasBelt&&noBelt&&ringCount);
console.log({seedCount:2000,hasBelt,noBelt,ringCount});
