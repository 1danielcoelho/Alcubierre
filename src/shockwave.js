// The shockwave of light around a ship that is faster than light. No DOM or three.js in here.
//
// In front, light that goes the same way as the ship gets stuck in the wall of the bubble, where
// v (1 - f) = 1. The longer it is stuck, the more its frequency grows, without any limit. It leaks
// out to the sides all the time, which makes a cone like that of a sonic boom, and the rest gets
// away when the ship slows down. So it all comes as one thin wavefront, bright for a few ms.
//
// The map says when it gets to each place, how much visible light it brings and which way it goes.
// All of it is the same all around the ship's path, so two coordinates are enough: x along the path
// and the distance from it. Times are in metres of light travel since the ship set off from -STOP.

import { CORE, HEIGHT, STOP, Trip, shape, shapeSlope } from './drive.js';
import { MATERIAL_ID, isBlockedByShip } from './scene.js';
import { EMITTER_ROW, PER_MATERIAL, buildLookup, readLookup } from './spectrum.js';

/** The map has WIDTH by ROWS points that are STEP m apart. The first is at x = FIRST, on the path. */
export const STEP = 0.75;
export const FIRST = -STOP - 6;
export const [WIDTH, ROWS] = [440, 42];

const BRIGHT = 3; // light that is blueshifted by more than this belongs to the wave
const ASIDE = 0.02; // m from the path, where to start following light that is about to leak out
const NEAR = 4.6; // m from the path, just outside of the thickest wall
const HOUSES = 11; // m, where they begin on both sides
const HIGHEST = 512; // where the lookup ends. From there on, brightness grows like D

let brightness;

/**
 * Luminance of what is around the ship when it is blueshifted by D: its heat turns into visible
 * light. `up` is how steeply we look at the sky, or null for the street.
 */
function makeBrightness() {
  const lookup = buildLookup();
  const luminance = (row, D) => {
    const [r, g, b] = readLookup(lookup, row, D);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) * D ** 4;
  };
  const stone = PER_MATERIAL * MATERIAL_ID.stone;
  const perOctave = 16;
  const table = (of) => Array.from({ length: perOctave * Math.log2(HIGHEST) + 1 }, (_, i) => of(Math.min(0.99 * HIGHEST, 2 ** (i / perOctave))));
  const street = table((D) => luminance(stone, D) + 0.75 * luminance(stone + 1, D) + luminance(stone + 2, D));
  const [horizon, zenith] = ['horizon', 'zenith'].map((name) => table((D) => luminance(EMITTER_ROW[name], D)));
  const read = (list, D) => {
    if (D >= HIGHEST) return (list.at(-1) * D) / HIGHEST;
    const x = perOctave * Math.log2(D);
    const i = Math.min(list.length - 2, Math.floor(x));
    return list[i] + (x - i) * (list[i + 1] - list[i]);
  };
  return (D, up) => {
    if (up === null) return read(street, D);
    const share = up ** 0.55; // as in shader.js
    return (1 - share) * read(horizon, D) + share * read(zenith, D);
  };
}

/**
 * Hamilton's equations for light, see shader.js. `s` is [x, y, z, px, py, pz], with the place
 * relative to the middle of the bubble. Moves it by h, which is negative to go back in time.
 * Nearly all of the time is spent in here, so it avoids small arrays.
 */
function move(s, t, h, trip, wall) {
  let x = s[0], y = s[1], z = s[2], px = s[3], py = s[4], pz = s[5];
  let dx = 0, dy = 0, dz = 0, dpx = 0, dpy = 0, dpz = 0;
  const first = trip.velocity(t);
  const between = trip.velocity(t + h / 2);
  const last = trip.velocity(t + h);
  for (let i = 0; i < 4; i++) {
    const v = i === 0 ? first : i === 3 ? last : between;
    const r = Math.sqrt(x * x + y * y + z * z);
    const P = Math.sqrt(px * px + py * py + pz * pz);
    const pull = r > 0 ? (-v * px * shapeSlope(r, wall)) / r : 0;
    const a = px / P + v * (shape(r, wall) - 1), b = py / P, c = pz / P;
    const d = pull * x, e = pull * y, f = pull * z;
    const share = i === 0 || i === 3 ? h / 6 : h / 3;
    dx += share * a;
    dy += share * b;
    dz += share * c;
    dpx += share * d;
    dpy += share * e;
    dpz += share * f;
    const next = i === 2 ? h : h / 2;
    x = s[0] + next * a;
    y = s[1] + next * b;
    z = s[2] + next * c;
    px = s[3] + next * d;
    py = s[4] + next * e;
    pz = s[5] + next * f;
  }
  s[0] += dx;
  s[1] += dy;
  s[2] += dz;
  s[3] += dpx;
  s[4] += dpy;
  s[5] += dpz;
}

const stepIn = (r, trip, wall) => {
  const out = r - CORE - wall;
  return Math.max(wall / 10, out) / (1 + Math.abs(trip.speed));
};

/**
 * Light that is stuck at time t, `aside` from the path: where it is once it's free, as a straight
 * line {t, x, away, along, out}. The last two are its direction.
 */
function release(t, aside, trip, wall) {
  const v = trip.velocity(t);
  let [low, high] = [CORE, CORE + wall];
  for (let i = 0; i < 50; i++) {
    const r = (low + high) / 2;
    if (v * (1 - shape(r, wall)) < 1) low = r;
    else high = r;
  }
  // How quickly its frequency grows, and its distance from the path
  const grows = -v * shapeSlope(low, wall);
  const leaks = (Math.sqrt(grows * grows + (4 * grows) / low) - grows) / 2;
  const s = [Math.sqrt(low * low - aside * aside), aside, 0, 1, leaks * aside, 0];
  let free = null;
  while (t < trip.end + 50) {
    const r = Math.hypot(s[0], s[1]);
    if (r < CORE + wall) free = null; // the bubble can catch it again while it gets faster
    else free ??= { t, x: s[0] + trip.position(t), away: s[1], along: s[3], out: s[4] };
    if (free && (t > trip.end || s[0] < -CORE - wall)) break;
    const h = stepIn(r, trip, wall);
    move(s, t, h, trip, wall);
    t += h;
    const P = Math.hypot(s[3], s[4]);
    [s[3], s[4]] = [s[3] / P, s[4] / P];
  }
  return free;
}

/**
 * Visible light that comes to a place `eye` (relative to the path) at time t, going in direction
 * (dx, dy, dz). Only if it belongs to the wave, otherwise 0.
 */
function lookBack(eye, dx, dy, dz, t, trip, wall) {
  const s = [eye[0] - trip.position(t), eye[1], eye[2], dx, dy, dz];
  for (let i = 0; i < 4000; i++) {
    const r = Math.sqrt(s[0] * s[0] + s[1] * s[1] + s[2] * s[2]);
    const P = Math.sqrt(s[3] * s[3] + s[4] * s[4] + s[5] * s[5]);
    const D = 1 / P;
    if (D < 0.1) return 0;
    const onStreet = s[1] < -HEIGHT || Math.abs(s[2]) > HOUSES;
    if (onStreet || t < 0 || s[1] > 20 || (t < trip.end && r > 30) || D > 1e6) {
      if (D <= BRIGHT) return 0;
      return brightness(D, onStreet || s[4] >= 0 ? null : -s[4] / P);
    }
    let h = stepIn(r, trip, wall);
    if (r < CORE) {
      // Straight through the flat part, if the ship isn't in the way
      const d = [-s[3] / P, -s[4] / P, -s[5] / P];
      const b = s[0] * d[0] + s[1] * d[1] + s[2] * d[2];
      h = Math.sqrt(b * b - r * r + CORE * CORE) - b + 1e-4;
      if (isBlockedByShip(s, d, h)) return D > BRIGHT ? brightness(D, null) : 0;
      for (let k = 0; k < 3; k++) s[k] += h * d[k];
    } else if (r > CORE + wall) {
      const moved = trip.position(t - h) - trip.position(t);
      for (let k = 0; k < 3; k++) s[k] -= (h * s[k + 3]) / P;
      s[0] -= moved;
    } else move(s, t, -h, trip, wall);
    t -= h;
  }
  return 0;
}

/** Where to look for the wave's light around a ray, before anything is known: see `measure`. */
const anywhere = ({ along, out }) => ({ later: along / Math.max(out, 0.2), lasts: 0.02, high: 0.02, wide: 0.02 });

/**
 * All visible light of the wave that gets to the place of `ray`: luminance times solid angle times
 * metres. Also returns the ray in the middle of it, and how far around that it comes from: `high`
 * and `wide` in radians, `lasts` in metres, and `later` for how much later it comes if it's steeper.
 *
 * Most of the light is within a few cm and 1 degree, and the rest is spread far. So steps get larger
 * further out, r = u / (1 - u), and `around` says how large they are.
 */
function measure(ray, around, [rings, turns, times], trip, wall) {
  // Sideways, where there is most room. The light is nearly the same all around the path
  const eye = [ray.x, 0, ray.away];
  const { along, out } = ray;
  const { later, lasts, high, wide } = around;
  let [sum, t, a, tt, aa, ta, bb] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < rings; i++) {
    const u = (i + 0.5) / rings;
    const off = u / (1 - u);
    const size = ((off / (1 - u) ** 2 / rings) * high * wide * 2 * Math.PI) / turns;
    for (let j = 0; j < turns; j++) {
      const turn = (2 * Math.PI * (j + (i % 2 ? 0.25 : 0.75))) / turns;
      const [up, side] = [high * off * Math.cos(turn), wide * off * Math.sin(turn)];
      const length = Math.hypot(1, up, side);
      if (length > 1.4) continue;
      for (let k = 0; k < times; k++) {
        const w = (2 * (k + 0.5)) / times - 1;
        const wait = (lasts * w) / (1 - Math.abs(w));
        if (Math.abs(wait) > 3) continue;
        const since = later * up + wait;
        const light = lookBack(eye, (along - up * out) / length, side / length, (out + up * along) / length, ray.t + since, trip, wall);
        if (light === 0) continue;
        const share = (((light * size) / length ** 3) * lasts * 2) / times / (1 - Math.abs(w)) ** 2;
        sum += share;
        t += share * since;
        a += share * up;
        tt += share * since * since;
        aa += share * up * up;
        ta += share * since * up;
        bb += share * side * side;
      }
    }
  }
  if (sum === 0) return { ray, around, light: 0 };
  [t, a, tt, aa, ta, bb] = [t, a, tt, aa, ta, bb].map((v) => v / sum);
  const spread = Math.max(1e-8, aa - a * a);
  const steeper = (ta - t * a) / spread;
  const length = Math.hypot(1, a);
  return {
    ray: { ...ray, t: ray.t + t, along: (along - a * out) / length, out: (out + a * along) / length },
    around: { later: steeper, lasts: Math.sqrt(Math.max(1e-6, tt - t * t - steeper * steeper * spread)), high: Math.sqrt(spread), wide: Math.sqrt(Math.max(1e-8, bb)) },
    light: sum,
  };
}

const [ROUGH, FINE] = [[8, 8, 20], [12, 10, 24]];

/**
 * The map for a trip at `speed` c, that takes `ramp` m of light travel to speed up. Returns
 * Float32Array with [time, light, direction along the path, direction away from it] at each point.
 * Light is 0 where the wave doesn't get. It's luminance (as in spectrum.js) * steradian * m.
 */
export function buildShockwave({ speed, wall, ramp }) {
  const data = new Float32Array(4 * WIDTH * ROWS);
  const trip = new Trip({ start: 0, from: -STOP, to: STOP, speed, ramp });
  if (speed <= 1.001) return data;
  brightness ??= makeBrightness();
  const measured = (ray, around, times = 1) => {
    let found = { ray, around };
    for (let i = 0; i < times; i++) found = measure(found.ray, found.around, ROUGH, trip, wall);
    return measure(found.ray, found.around, FINE, trip, wall);
  };
  const further = (ray, far) => ({ ...ray, t: ray.t + far, x: ray.x + far * ray.along, away: ray.away + far * ray.out });
  const toNear = (ray) => further(ray, (NEAR - ray.away) / ray.out);

  // While the speed is constant, all light that leaks out is the same. Only light from the last few
  // metres of light travel matters
  const middle = trip.end / 2;
  const free = release(middle, ASIDE, trip, wall);
  const usual = measured(toNear(free), anywhere(free), 4);
  const constant = [Math.min(middle, trip.ramp + 10), trip.end - trip.ramp].map((t) => t - free.t);
  const shifted = ({ ray, ...rest }, by) => ({ ...rest, ray: { ...ray, t: ray.t + by, x: ray.x + by * trip.speed } });
  const found = constant.map((by) => shifted(usual, by));

  // Go back towards A from there, until there is no wave any more
  for (let i = 0; i < 200; i++) {
    const [{ ray, around }] = found;
    const back = 0.6 * Math.max(1, trip.velocity(ray.t));
    const next = measured({ ...ray, x: ray.x - back, t: ray.t - back * ray.along }, around);
    if (next.light < 0.01 * usual.light) break;
    found.unshift(next);
  }

  // What leaks out while the ship slows down, and what is left at the end, closer and closer to the path
  let faster = [trip.end - trip.ramp, trip.end];
  for (let i = 0; i < 50; i++) {
    const t = (faster[0] + faster[1]) / 2;
    faster = trip.velocity(t) > 1.0005 ? [t, faster[1]] : [faster[0], t];
  }
  const first = middle + constant[1];
  const last = Math.max(first + 1, faster[0] - Math.min(12, faster[0] / 3));
  const late = [];
  const slowing = Math.ceil((last - first) / 1.5);
  for (let i = 1; i <= slowing; i++) late.push(release(first + ((last - first) * i) / slowing, ASIDE, trip, wall));
  for (let i = 1; i <= 24; i++) late.push(release(last, ASIDE * Math.exp(-0.6 * i), trip, wall));
  for (const ray of late) {
    if (!ray) continue;
    // In front of the ship it has to get away from its path first, but not into the houses
    const far = Math.max(ray.away < NEAR ? Math.min(5, (NEAR - ray.away) / ray.out) : 0, 0.5);
    const at = further(ray, far);
    const next = measured(at, found.at(-1).light > 0 ? found.at(-1).around : anywhere(ray), 1);
    if (next.light > 0) found.push(next);
  }

  // Light spreads out like neighboring rays do. So one measurement per ray is enough for all of its way
  const across = ({ x, away, along, out }, px, py) => (px - x) * out - (py - away) * along;
  const power = found.slice(1).map((b, i) => {
    const a = found[i];
    const amount = (from, to) => from.light * from.ray.away * Math.abs(across(to.ray, from.ray.x, from.ray.away));
    return (amount(a, b) + amount(b, a)) / 2;
  });

  const track = CORE + wall;
  for (let row = 0; row < ROWS; row++) {
    const y = Math.max(row * STEP, 0.01);
    const sums = Array.from({ length: WIDTH }, () => [0, 0, 0, 0]);
    power.forEach((amount, i) => {
      const [a, b] = [found[i].ray, found[i + 1].ray];
      const [from, to] = [a, b].map((ray) => ray.x + ((y - ray.away) * ray.along) / Math.max(ray.out, 1e-6)).sort((p, q) => p - q);
      const start = Math.max(0, Math.ceil((from - FIRST) / STEP - 0.5));
      for (let column = start; column < WIDTH; column++) {
        const x = FIRST + column * STEP;
        // Each point stands for STEP m of the row. Where rays cross, more of them bring their light to it
        const [low, high] = [Math.max(from, x - STEP / 2), Math.min(to, x + STEP / 2)];
        if (low >= to) break;
        if (high <= low) continue;
        // The ship itself comes along here. One point more, to know what is between it and the next
        if (Math.hypot(Math.max(0, x - STOP), y) < track - STEP) continue;
        const at = (low + high) / 2;
        const [p, q] = [across(a, at, y), across(b, at, y)];
        if (p === q) continue;
        const k = Math.min(1, Math.max(0, p / (p - q)));
        const time = (ray) => ray.t + (at - ray.x) * ray.along + (y - ray.away) * ray.out;
        const [along, out] = [a.along + k * (b.along - a.along), a.out + k * (b.out - a.out)];
        const t = time(a) + k * (time(b) - time(a));
        const light = ((amount / (y * Math.abs(p - q))) * (high - low)) / STEP;
        const sum = sums[column];
        sum[0] += light * (t + (x - at) * along);
        sum[1] += light;
        sum[2] += light * along;
        sum[3] += light * out;
      }
    });
    sums.forEach(([time, light, along, out], column) => {
      if (light > 0) data.set([time / light, light, along / light, out / light], 4 * (row * WIDTH + column));
    });
  }
  fadeOut(data);
  return data;
}

/** Points next to the wave get its time and direction, but nearly no light. So it ends smoothly between them. */
function fadeOut(data) {
  const lit = data.slice();
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const at = 4 * (row * WIDTH + column);
      if (lit[at + 1] > 0) continue;
      for (const [i, j] of [[1, 0], [-1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (column + i < 0 || column + i >= WIDTH || row + j < 0 || row + j >= ROWS) continue;
        const [time, light, along, out] = lit.subarray(at + 4 * (j * WIDTH + i));
        if (light === 0) continue;
        data.set([time - STEP * (i * along + j * out), 1e-6 * light, along, out], at);
        break;
      }
    }
  }
}

/** The map at some place: {time, light, along, out}, or null where the wave doesn't get. */
export function readShockwave(data, x, away) {
  const [u, v] = [(x - FIRST) / STEP, away / STEP];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  if (i < 0 || j < 0 || i >= WIDTH - 1 || j >= ROWS - 1) return null;
  const sum = [0, 0, 0, 0];
  for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const at = 4 * ((j + dj) * WIDTH + i + di);
    if (data[at + 1] === 0) return null;
    const share = (di ? u - i : 1 - u + i) * (dj ? v - j : 1 - v + j);
    for (let k = 0; k < 4; k++) sum[k] += share * data[at + k];
  }
  const [time, light, along, out] = sum;
  return { time, light, along, out };
}
