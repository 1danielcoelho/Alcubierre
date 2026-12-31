// An independent way to find what a pixel sees, to compare the shader with. It follows light with
// the geodesic equation in all four dimensions, straight from the metric and with numerical
// derivatives. Slow, but it doesn't know that light "gets carried along by space". Shared with the
// app are only the motion of the ship and the gangway, the shape f, and the sizes of all things.

import { CORE, GANGWAY, HEIGHT, STOP, shape } from '../src/drive.js';
import { DECK, LEAVES, RAIL, RAMP_DOWN, RAMP_UP, RINGS } from '../src/scene.js';

const FAR = 1500;
function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/** g with lower indices at (t, x, y, z), with c = 1. `ship(t)` gives {x, v}. */
function metric([t, x, y, z], ship, wall) {
  const { x: middle, v } = ship(t);
  const w = v * shape(Math.hypot(x - middle, y - HEIGHT, z), wall);
  return [[w * w - 1, -w, 0, 0], [-w, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
}

/** Gauss-Jordan elimination. */
function invert(m) {
  const a = [];
  for (let i = 0; i < 4; i++) a.push([m[i][0], m[i][1], m[i][2], m[i][3], +(i === 0), +(i === 1), +(i === 2), +(i === 3)]);
  for (let i = 0; i < 4; i++) {
    let best = i;
    for (let k = i + 1; k < 4; k++) if (Math.abs(a[k][i]) > Math.abs(a[best][i])) best = k;
    const row = a[best];
    a[best] = a[i];
    a[i] = row;
    const scale = row[i];
    for (let j = 0; j < 8; j++) row[j] /= scale;
    for (let k = 0; k < 4; k++) {
      const s = a[k][i];
      if (k !== i && s !== 0) for (let j = 0; j < 8; j++) a[k][j] -= s * row[j];
    }
  }
  return a.map((row) => row.slice(4));
}

const energy = (X, P, ship, wall) => dot(P, invert(metric(X, ship, wall)).map((row) => dot(row, P))) / 2;

function slope([X, P], ship, wall) {
  const force = X.map((_, i) => {
    const [up, down] = [1e-4, -1e-4].map((h) => energy(X.map((v, k) => (k === i ? v + h : v)), P, ship, wall));
    return (down - up) / 2e-4;
  });
  return [invert(metric(X, ship, wall)).map((row) => dot(row, P)), force];
}

function move(state, h, ship, wall) {
  const shift = (d, s) => state.map((v, i) => v.map((x, k) => x + s * d[i][k]));
  const k1 = slope(state, ship, wall);
  const k2 = slope(shift(k1, h / 2), ship, wall);
  const k3 = slope(shift(k2, h / 2), ship, wall);
  const k4 = slope(shift(k3, h), ship, wall);
  return state.map((v, i) => v.map((x, k) => x + (h / 6) * (k1[i][k] + 2 * k2[i][k] + 2 * k3[i][k] + k4[i][k])));
}

/** Frequency for someone who goes along with space: they are at rest in it, at right angles to all of its directions. */
function frequency([X, P], ship, wall) {
  const up = invert(metric(X, ship, wall)); // their velocity is -g^(0,i), of length 1
  return dot(P, up[0]) / Math.sqrt(-up[0][0]);
}

/** Share of the way from a to b where it enters a box, or null. */
function enterBox(a, b, solid) {
  const { min, max, kind } = solid;
  for (let i = 0; i < 3; i++) if (Math.max(a[i], b[i]) < min[i] || Math.min(a[i], b[i]) > max[i]) return null;
  if (kind === LEAVES) {
    const middle = min.map((v, i) => (v + max[i]) / 2);
    const [q, d] = [a.map((v, i) => v - middle[i]), b.map((v, i) => v - a[i])];
    const [A, B, C] = [dot(d, d), dot(q, d), dot(q, q) - ((max[0] - min[0]) / 2) ** 2];
    const s = (-B - Math.sqrt(B * B - A * C)) / A;
    return s >= 0 && s <= 1 ? s : null;
  }
  let [first, last] = [0, 1];
  let from = false;
  for (let i = 0; i < 3; i++) {
    const [s, e] = [(min[i] - a[i]) / (b[i] - a[i]), (max[i] - a[i]) / (b[i] - a[i])].sort((p, q) => p - q);
    if (s > first) [first, from] = [s, true];
    last = Math.min(last, e);
  }
  if (first > last) return null;
  if (kind === RAMP_UP || kind === RAMP_DOWN) {
    // How far above the slope, which changes evenly
    const above = (s) => a[1] + s * (b[1] - a[1]) - min[1] - (kind === RAMP_UP ? 1 : -1) * (max[1] - min[1]) / (max[0] - min[0])
      * (a[0] + s * (b[0] - a[0]) - (kind === RAMP_UP ? min[0] : max[0]));
    const [start, end] = [above(first), above(last)];
    if (start > 0) return end < 0 ? first + ((last - first) * start) / (start - end) : null;
  }
  return from ? first : null;
}

/** The same for a gangway. Its end moves, so try many points. Times are those at a and b. */
function enterGangway(a, b, times, side, gangway) {
  const { halfWidth, far, near, low, top } = GANGWAY;
  const at = (s) => a.map((v, i) => v + s * (b[i] - v));
  const whole = { min: [side * STOP - halfWidth, low, near], max: [side * STOP + halfWidth, top, far] };
  const margin = 1e-9;
  const inside = (s) => {
    const p = at(s);
    const end = far + (near - far) * gangway(side, times[0] + s * (times[1] - times[0]));
    return p.every((v, i) => v > whole.min[i] - margin && v < whole.max[i] + margin) && p[2] >= end;
  };
  // Only the part within the whole box is worth a closer look
  let [first, last] = [0, 1];
  for (let i = 0; i < 3; i++) {
    const [s, e] = [(whole.min[i] - a[i]) / (b[i] - a[i]), (whole.max[i] - a[i]) / (b[i] - a[i])].sort((p, q) => p - q);
    [first, last] = [Math.max(first, s), Math.min(last, e)];
  }
  if (first > last) return null;
  const count = 200;
  for (let i = 0; i <= count; i++) {
    const s = first + ((last - first) * i) / count;
    if (inside(s)) return s;
  }
  return null;
}

/** Where the round parts of the ship are crossed, by trying short pieces of the way. */
function enterRound(a, b) {
  const at = (s) => a.map((v, i) => v + s * (b[i] - v));
  const flat = ([x, , z]) => Math.hypot(x, z);
  const surfaces = [
    ['floor', ([, y]) => y - DECK.y, (q) => flat(q) < DECK.radius],
    ['floor', ([, y]) => y - DECK.y + DECK.thickness, (q) => flat(q) < DECK.radius],
    ['edge', (q) => flat(q) - DECK.radius, ([, y]) => y < DECK.y && y > DECK.y - DECK.thickness],
    ['ring', ([, y, z]) => Math.hypot(y, z) - RINGS.radius, ([x]) => Math.abs(Math.abs(x) - RINGS.x) < RINGS.halfWidth],
    ['railing', (q) => flat(q) - RAIL.radius, ([x, y, z]) => {
      const h = y - DECK.y;
      const eighths = (Math.atan2(z, x) * 4) / Math.PI;
      return !(z > 0 && Math.abs(x) < RAIL.gate) && h > 0 && h < RAIL.height && (h > RAIL.height - 0.04 || Math.abs(h - RAIL.height / 2) < 0.012
        || Math.abs(eighths - Math.round(eighths)) < 0.018);
    }],
  ];
  let first = null;
  for (const [kind, height, isThere] of surfaces) {
    for (let i = 0; i < 8; i++) {
      let [low, high] = [i / 8, (i + 1) / 8];
      const sign = Math.sign(height(at(low)));
      if (sign === Math.sign(height(at(high)))) continue;
      for (let k = 0; k < 30; k++) {
        const middle = (low + high) / 2;
        if (Math.sign(height(at(middle))) === sign) low = middle;
        else high = middle;
      }
      if (isThere(at(high)) && (!first || high < first.s)) first = { s: high, kind };
    }
  }
  return first;
}

/**
 * What light from direction `d` (as seen by someone moving with `beta` relative to space around
 * them) shows at time 0 at `eye`: {kind, place, D, time}. `street` and `aboard` are boxes, times are
 * in metres. `gangway(side, t)` tells how far out it is.
 */
export function follow({ eye, d, beta = [0, 0, 0], ship, fastest, wall, street, aboard, gangway = () => 0, darkest = 512 }) {
  // The wave vector, from the frame of the camera into that of its surroundings
  const gamma = 1 / Math.sqrt(1 - dot(beta, beta));
  const k = d.map((v) => -v);
  const along = dot(beta, k);
  const energyThere = gamma * (1 + along);
  const wave = k.map((v, i) => v + ((gamma * gamma) / (gamma + 1) * along + gamma) * beta[i]);
  // Raise and lower: the surroundings move with velocity w along x
  const g = metric([0, ...eye], ship, wall);
  const w = -g[0][1];
  const up = [energyThere, wave[0] + w * energyThere, wave[1], wave[2]];
  let state = [[0, ...eye], g.map((row) => dot(row, up))];

  for (let i = 0; i < 60000; i++) {
    const [X] = state;
    const middle = ship(X[0]).x;
    const r = Math.hypot(X[1] - middle, X[2] - HEIGHT, X[3]);
    const f = Math.abs(frequency(state, ship, wall));
    if (f > darkest * energyThere) return { kind: 'dark' };
    const time = Math.max(r > CORE + wall ? (r - CORE - wall) / (1 + fastest) : 0, 0.02 / (1 + 0.5 * fastest));
    const next = move(state, -time / f, ship, wall);
    const [a, b] = [X.slice(1), next[0].slice(1)];
    let hit = null;
    const consider = (s, kind) => { if (s !== null && (!hit || s < hit.s)) hit = { s, kind }; };
    if (b[1] < 0) consider(a[1] / (a[1] - b[1]), 'ground');
    street.forEach((box, n) => consider(enterBox(a, b, box), n));
    for (const side of [-1, 1]) consider(enterGangway(a, b, [X[0], next[0][0]], side, gangway), 'bridge');
    if (r < CORE + 0.1) {
      const [qa, qb] = [[a, middle], [b, ship(next[0][0]).x]].map(([p, x]) => [p[0] - x, p[1] - HEIGHT, p[2]]);
      const before = hit;
      aboard.forEach((box, n) => consider(enterBox(qa, qb, box), street.length + n));
      const round = enterRound(qa, qb);
      if (round) consider(round.s, round.kind);
      if (hit !== before) hit.place = qa.map((v, i) => v + hit.s * (qb[i] - v));
    }
    state = next;
    const D = 1 / Math.abs(frequency(state, ship, wall));
    if (hit?.kind === 'bridge') {
      // Its frequency is -P.U, with the velocity U of the sliding gangway. Space is flat there
      const when = X[0] + hit.s * (next[0][0] - X[0]);
      const tip = (t) => GANGWAY.far + (GANGWAY.near - GANGWAY.far) * gangway(Math.sign(b[0]), t);
      const speed = (tip(when + 1e-3) - tip(when - 1e-3)) / 2e-3;
      const moving = (state[1][0] + speed * state[1][3]) / Math.sqrt(1 - speed * speed);
      return { kind: 'bridge', place: hit.place ?? a.map((v, i) => v + hit.s * (b[i] - v)), D: 1 / Math.abs(moving), time: when };
    }
    if (hit) return { kind: hit.kind, place: hit.place ?? a.map((v, i) => v + hit.s * (b[i] - v)), D, time: X[0] + hit.s * (next[0][0] - X[0]) };
    if (Math.hypot(...b) > FAR) {
      const way = b.map((v, i) => v - a[i]);
      return { kind: 'sky', place: way.map((v) => v / Math.hypot(...way)), D, time: null };
    }
  }
  return { kind: 'lost' };
}

/**
 * Free fall of somebody of mass 1 from `eye` through the bubble until its middle is `far` away, for
 * a proper velocity `w` relative to space at the start. Returns that at the end, at rest in the street.
 */
export function fall({ eye, w, ship, wall, far, step = 0.004 }) {
  const g = metric([0, ...eye], ship, wall);
  const gamma = Math.hypot(1, ...w);
  let state = [[0, ...eye], g.map((row) => dot(row, [gamma, w[0] - g[0][1] * gamma, w[1], w[2]]))];
  for (let i = 0; i < 1e5; i++) {
    const [X] = state;
    if (Math.hypot(X[1] - ship(X[0]).x, X[2] - HEIGHT, X[3]) > far) return state[1].slice(1);
    state = move(state, step, ship, wall);
  }
  return null;
}
