import { gameConfig } from '../config/gameConfig.js';
import { advanceCalendarByHours, computeTotalHours } from '../utils/utils.js';

let visualClock;

// Only rendering samples the continuous time. The economy, calendar display
// and saves still use the same 200 ms clock ticks.
export function getVisualHours(now = performance.now()) {
  return visualClock ? visualClock.sample(now) : computeTotalHours();
}

export function createFrameGate() {
  let due;
  return (now, fps) => {
    const interval = 1000 / Math.max(1, Number(fps) || 60);
    if (due === undefined || Math.abs(due - now) > interval * 3) due = now;
    // Keep an evenly spaced budget. A frame a fraction early must not
    // cause a second refresh interval to be skipped on 60 Hz devices.
    const delta = now + .9 - due;
    if (delta < 0) return false;
    due += interval * (Math.floor(delta / interval) + 1);
    return true;
  };
}

export function startClock(engine, onTick = () => {}) {
  let committed = advanceCalendarByHours(engine.hours);
  let last = performance.now(), speed = gameConfig.ui.simulationSpeed;
  const elapsedHours = now =>
    Math.max(0, now - last) * speed / (1000 * Math.max(.001, gameConfig.ui.secondsPerGameHour));
  function tick() {
    const now = performance.now();
    const hours = elapsedHours(now);
    last = now;
    if (hours > 0) {
      engine.advance(hours);
      committed = advanceCalendarByHours(hours);
    }
    speed = gameConfig.ui.simulationSpeed;
    gameConfig.ui.simulationPaused = speed === 0;
    onTick();
  }
  const timer = setInterval(tick, 200);
  const api = {
    sample: now => committed + elapsedHours(now),
    tick,
    stop() {
      clearInterval(timer);
      if (visualClock === api) visualClock = null;
    },
    setSpeed(value) {
      tick();
      gameConfig.ui.simulationSpeed = value;
      speed = value;
      gameConfig.ui.simulationPaused = value === 0;
    }
  };
  visualClock = api;
  return api;
}
