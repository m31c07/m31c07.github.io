// Generator version 1. Keep world generation stable across releases.
export const WORLD_SEED = 0x47a1c903;
export const GENERATOR_VERSION = 1;
export function hash32(x) {
  x >>>= 0; x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const unit = seed => hash32(seed) / 4294967296;
