import { gameConfig } from '../config/gameConfig.js';
import { advanceCalendarByHours } from '../utils/utils.js';
export function startClock(engine,onTick=()=>{}) {
  advanceCalendarByHours(engine.hours);
  let last=performance.now(), speed=gameConfig.ui.simulationSpeed;
  function tick() {
    const now=performance.now(), dt=Math.max(0,(now-last)/1000);
    last=now;
    const hours=dt*speed/Math.max(0.001,gameConfig.ui.secondsPerGameHour);
    if(hours>0){engine.advance(hours);advanceCalendarByHours(hours);}
    speed=gameConfig.ui.simulationSpeed;
    gameConfig.ui.simulationPaused=speed===0;
    onTick();
  }
  const timer=setInterval(tick,200);
  return {tick,stop:()=>clearInterval(timer),setSpeed(value){tick();gameConfig.ui.simulationSpeed=value;speed=value;gameConfig.ui.simulationPaused=value===0;}};
}
