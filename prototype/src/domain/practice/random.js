/* N7TD Logger — practice RNG.
 * Domain layer: pure. A run is reproducible from its seed, so the pool, the
 * caller order and the gaps replay exactly. */

export function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function int(rng, min, max) {
  var lo = Math.ceil(min);
  var hi = Math.floor(max);
  if (hi < lo) return lo;
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export function pick(rng, list) {
  if (!list || !list.length) return null;
  return list[int(rng, 0, list.length - 1)];
}

export function chance(rng, probability) {
  return rng() < probability;
}
