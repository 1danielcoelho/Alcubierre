// Which shockwaves are on their way, and how they light up the eyes.

import { HEIGHT, RAMP, STOP, Trip } from './drive.js';
import { isBlocked } from './scene.js';
import { readShockwave } from './shockwave.js';

export const MOST_WAVES = 2; // the last ones. Older ones are long gone
const MEMORY = 0.05; // s, over which eyes add up light. A flash seems to last that long
export const REACH = 3.8; // m from the path, where the light comes out of the bubble

export class Waves {
  constructor() {
    this.maps = new Map();
    this.busy = null; // the one that is being calculated
    this.worker = new Worker(new URL('./shockwave-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: { key, map } }) => {
      this.maps.set(key, map);
      if (this.maps.size > 6) this.maps.delete(this.maps.keys().next().value);
      this.busy = null;
    };
  }

  /** The map for a trip, or undefined while it isn't ready. Only the shape in metres of light travel matters. */
  find({ speed, ramp }, c, wall) {
    const trip = { speed: Number((Math.abs(speed) / c).toFixed(3)), wall, ramp: Number((ramp * c).toFixed(2)) };
    if (trip.speed <= 1) return undefined;
    const key = Object.values(trip).join();
    if (!this.maps.has(key) && !this.busy) {
      this.busy = key;
      this.worker.postMessage({ key, ...trip });
    }
    return this.maps.get(key);
  }

  /**
   * Those of the last trips that are ready: {map, start, side}, with the start in metres from now.
   * Also gets ready for one at `next` c.
   */
  current(drive, c, wall, next) {
    const waves = drive.trips.slice(0, MOST_WAVES)
      .map((trip) => ({ map: this.find(trip, c, wall), start: c * (trip.start - drive.time), side: Math.sign(trip.speed) }))
      .filter(({ map }) => map);
    if (next) this.find(new Trip({ start: 0, from: -STOP, to: STOP, speed: next * c, ramp: RAMP }), c, wall);
    return waves;
  }
}

/** For how long a flash stays visible, in metres of light travel. */
export const memory = (c) => MEMORY * c;

/**
 * The flash in the eyes of someone at `at` on the street who moves with `beta`: {from, light, D}
 * with the direction they see it in and its strength (luminance * steradian), or null.
 */
export function flashAt(waves, at, beta, c) {
  const away = Math.hypot(at[1] - HEIGHT, at[2]);
  let brightest = null;
  for (const { map, start, side } of waves) {
    const wave = readShockwave(map, side * at[0], away);
    if (!wave) continue;
    const since = -start - wave.time;
    if (since < 0) continue;
    const length = Math.hypot(wave.along, wave.out);
    const way = [(side * wave.along) / length, (wave.out * (at[1] - HEIGHT)) / (away * length), (wave.out * at[2]) / (away * length)];
    // For someone who moves it comes from elsewhere, and is stronger or weaker
    const gamma = 1 / Math.sqrt(1 - beta.reduce((sum, v) => sum + v * v, 0));
    const along = beta.reduce((sum, v, i) => sum + v * way[i], 0);
    const D = gamma * (1 - along);
    if (since > 10 * D * memory(c)) continue;
    const light = ((wave.light * D) / memory(c)) * Math.exp(-since / (D * memory(c)));
    if (brightest && brightest.light > light) continue;
    const back = way.map((v) => -v);
    if (isBlocked(at, back, Math.max(0, away - REACH) / Math.max(wave.out, 1e-3))) continue;
    const from = back.map((v, i) => (v + ((gamma * gamma) / (gamma + 1) * -along + gamma) * beta[i]) / D);
    brightest = { from, light, D };
  }
  return brightest;
}
