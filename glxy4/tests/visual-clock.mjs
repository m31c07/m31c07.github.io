import assert from 'node:assert/strict';
import {createFrameGate, getVisualHours, startClock} from '../src/core/clock.js';
import {gameConfig} from '../src/config/gameConfig.js';
import {computeTotalHours} from '../src/utils/utils.js';

let time = 0, onTick;
Object.defineProperty(globalThis, 'performance', {value:{now:()=>time}});
globalThis.setInterval = fn => { onTick = fn; return 1; };
globalThis.clearInterval = () => {};
gameConfig.ui.simulationSpeed = 1;
gameConfig.ui.secondsPerGameHour = 1;
const engine={hours:40,advance(amount){this.hours+=amount}};
const clock=startClock(engine);
const eq=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);

time=87; eq(getVisualHours(),40.087); eq(computeTotalHours(),40); eq(engine.hours,40);
time=199; const pred=getVisualHours();
time=200; onTick(); eq(getVisualHours(),pred+.001); eq(computeTotalHours(),40.2);
time=250; clock.setSpeed(5); eq(getVisualHours(),40.25);
time=335; eq(getVisualHours(),40.675);
time=350; clock.setSpeed(0); eq(getVisualHours(),40.75);
time=520; onTick(); eq(getVisualHours(),40.75);
time=620; clock.setSpeed(.3);
time=720; eq(getVisualHours(),40.78); eq(engine.hours,40.75);
onTick(); eq(engine.hours,40.78); eq(getVisualHours(),40.78);
clock.stop(); eq(getVisualHours(),computeTotalHours());

const simulate=(hz)=>{
  const allow=createFrameGate(), fired=[];
  for(let i=0;i<2*hz;i++) if(allow(i*1000/hz+Math.sin(i*.86)*.22,60)) fired.push(i);
  return fired;
};
const at60=simulate(60), at120=simulate(120);
assert.equal(at60.length,120);
assert.equal(at120.length,120);
assert.ok(at120.every((x,i)=>x===2*i));
console.log('Continuous time, tick agreement, speed changes, pause/resume, 60 and 120 Hz passed.');
