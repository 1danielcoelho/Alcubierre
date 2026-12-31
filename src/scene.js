// The street and the ship, all made of boxes and a few round things. Units are metres, y is up.
// The street runs along x, and the ship's coordinates start in the middle of the bubble.

import { GANGWAY, STOP } from './drive.js';

// Every surface uses one of these. Their spectra are in spectrum.js.
export const MATERIALS = [
  'plaster', 'brick', 'roofTile', 'slate', 'stone', 'wood', 'glass', 'leaves', 'grass', 'paving',
  'asphalt', 'whitePaint', 'blackPaint', 'redPaint', 'bluePaint', 'yellowPaint', 'greenPaint', 'skin',
  'hills', 'clockFace',
];
export const MATERIAL_ID = Object.fromEntries(MATERIALS.map((name, i) => [name, i]));
const M = MATERIAL_ID;

export const PLAIN = 0;
export const WINDOWS = 1;
export const CLOCK = 2; // dials on its four sides
export const LEAVES = 3; // the ball that fits into the box
export const RAMP_UP = 4; // only what is below the diagonal: higher towards +x
export const RAMP_DOWN = 5; // higher towards -x
export const LETTER_A = 6; // on the sides that face along the street
export const LETTER_B = 7;

export const STREET = { half: 6, length: 156 };
export const [RAMP_TOP, RAMP_FOOT] = [1, 7.5]; // m from the middle of a platform
export const DIALS = { tower: 1.25, ship: 0.26 }; // m, radius

/** Pseudorandom numbers from 0 to 1, the same every time. */
function createRandom(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const box = (min, max, material, kind = PLAIN) => ({ min, max, material, kind });

function addPerson(boxes, [x, y, z], shirt, trousers) {
  const part = (across, low, high, thick, material, shift = 0) => boxes.push(
    box([x + shift - across, y + low, z - thick], [x + shift + across, y + high, z + thick], material),
  );
  part(0.08, 0, 0.86, 0.09, trousers, -0.11);
  part(0.08, 0, 0.86, 0.09, trousers, 0.11);
  part(0.22, 0.86, 1.45, 0.12, shirt);
  part(0.06, 0.82, 1.42, 0.07, shirt, -0.29);
  part(0.06, 0.82, 1.42, 0.07, shirt, 0.29);
  part(0.11, 1.48, 1.72, 0.12, M.skin);
  part(0.12, 1.72, 1.8, 0.13, M.wood);
}

export function buildStreet() {
  const boxes = [];
  const random = createRandom(77);
  const walls = [M.plaster, M.brick, M.bluePaint, M.stone, M.yellowPaint, M.whitePaint, M.brick, M.greenPaint];

  for (const side of [-1, 1]) {
    let turn = side > 0 ? 3 : 0;
    for (let x = -STREET.length; x < STREET.length - 6;) {
      const width = 7 + 5 * random();
      const [near, far, height] = [9.2 + 1.5 * random(), 17 + 3 * random(), 2.8 * (2 + Math.floor(4 * random())) + 0.6];
      const across = (z) => (side > 0 ? z : [-z[1], -z[0]]);
      const [low, high] = side > 0 ? [near, far] : across([near, far]);
      boxes.push(box([x, 0, low], [x + width, height, high], walls[turn++ % walls.length], WINDOWS));
      boxes.push(box([x - 0.25, height, low - 0.25], [x + width + 0.25, height + 0.35, high + 0.25], random() < 0.5 ? M.slate : M.roofTile));
      x += width + 1.5 + 2.5 * random();
    }
  }

  // Clocks, every 30 m
  for (let x = -STOP; x <= STOP; x += 30) {
    const z = -7.3;
    boxes.push(box([x - 0.5, 0, z - 0.5], [x + 0.5, 3.6, z + 0.5], M.stone));
    boxes.push(box([x - 1.3, 3.6, z - 1.3], [x + 1.3, 6.2, z + 1.3], M.clockFace, CLOCK));
    boxes.push(box([x - 1.4, 6.2, z - 1.4], [x + 1.4, 6.4, z + 1.4], M.slate));
  }
  // Gates that the bubble goes through. The outer ones carry the letters
  for (let x = 15 - STOP; x < STOP; x += 30) {
    const letter = Math.abs(x) > STOP - 20;
    const post = letter ? 6.6 : 5.2;
    for (const z of [-post, post]) boxes.push(box([x - 0.2, 0, z - 0.2], [x + 0.2, 9, z + 0.2], M.whitePaint));
    boxes.push(box([x - 0.2, 8.6, 0.2 - post], [x + 0.2, 9, post - 0.2], M.whitePaint));
    if (letter) boxes.push(box([x - 0.2, 9, -4.5], [x + 0.2, 18, 4.5], M.whitePaint, x < 0 ? LETTER_A : LETTER_B));
  }
  // Platforms, with a ramp on both sides
  for (const x of [-STOP, STOP]) {
    const [low, high, top] = [GANGWAY.far, 5.9, GANGWAY.top + 0.01];
    boxes.push(box([x - RAMP_TOP, 0, low], [x + RAMP_TOP, top, high], M.stone));
    boxes.push(box([x - RAMP_FOOT, 0, low], [x - RAMP_TOP, top, high], M.stone, RAMP_UP));
    boxes.push(box([x + RAMP_TOP, 0, low], [x + RAMP_FOOT, top, high], M.stone, RAMP_DOWN));
  }
  for (let x = -142; x < 145; x += 14 + 4 * random()) {
    const size = 1.2 + 0.3 * random();
    boxes.push(box([x - 0.13, 0, 7.47], [x + 0.13, 2.4, 7.73], M.wood));
    boxes.push(box([x - size, 1.9, 7.6 - size], [x + size, 1.9 + 2 * size, 7.6 + size], M.leaves, LEAVES));
  }
  addPerson(boxes, [-3.5, 0, -5.4], M.redPaint, M.slate);
  addPerson(boxes, [12, 0, 5.6], M.yellowPaint, M.blackPaint);
  addPerson(boxes, [-112, 0, -5.2], M.whitePaint, M.slate);
  addPerson(boxes, [-62, 0, 5.4], M.bluePaint, M.slate);
  addPerson(boxes, [66, 0, -5.4], M.redPaint, M.blackPaint);
  addPerson(boxes, [111, 0, 5.4], M.greenPaint, M.wood);
  return boxes;
}

// Eyes on deck are exactly at the height of the middle, so that you look ahead along its axis
export const DECK = { y: -1.65, thickness: 0.1, radius: 1.4 };
export const RAIL = { radius: 1.36, height: 0.95, gate: 0.94 }; // open towards +z, for x up to `gate`
export const RINGS = { x: 1.05, radius: 1.95, halfWidth: 0.06 };

/** Boxes of the ship, including somebody who enjoys the ride. */
export function buildShip() {
  const { y } = DECK;
  const ship = [
    box([-0.64, y, -1], [-0.56, -0.56, -0.92], M.stone),
    box([-0.88, -0.56, -1.03], [-0.32, 0, -0.89], M.clockFace, CLOCK),
    box([-0.5, y - 0.3, -0.5], [0.5, y - DECK.thickness, 0.5], M.slate),
  ];
  addPerson(ship, [0.55, y, -0.85], M.redPaint, M.slate);
  return ship;
}

/** What the player can't walk through on the street, and the ends of the world. */
export const findColliders = (boxes) => [
  ...boxes.filter(({ min, kind }) => min[1] < 5 && kind !== LEAVES),
  box([-170, 0, -40], [-150, 20, 40]), box([150, 0, -40], [170, 20, 40]),
  box([-170, 0, -40], [170, 20, -24]), box([-170, 0, 24], [170, 20, 40]),
];

/** The same for the ship, relative to its middle. */
export const SHIP_COLLIDERS = [box([-0.88, DECK.y, -1.03], [-0.32, 0, -0.89]), box([0.19, DECK.y, -0.98], [0.91, 0.15, -0.72])];

/** How high a box is at some x, for something with this half width. Only matters for ramps. */
export function topAt({ min, max, kind }, x, halfWidth = 0) {
  if (kind !== RAMP_UP && kind !== RAMP_DOWN) return max[1];
  const along = kind === RAMP_UP ? x + halfWidth - min[0] : max[0] - x + halfWidth;
  return min[1] + (max[1] - min[1]) * Math.min(1, Math.max(0, along / (max[0] - min[0])));
}

/** Does a straight line from `from` in direction d get to this box within `limit` m? */
function hits(solid, from, d, limit) {
  const { min, max, kind } = solid;
  if (kind === LEAVES) {
    const q = from.map((v, i) => v - (min[i] + max[i]) / 2);
    const [b, c] = [q.reduce((sum, v, i) => sum + v * d[i], 0), q.reduce((sum, v) => sum + v * v, 0) - ((max[0] - min[0]) / 2) ** 2];
    return b * b > c && c > 0 && b < 0 && -b - Math.sqrt(b * b - c) < limit;
  }
  let [first, last] = [1e-4, limit];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [(min[i] - from[i]) / d[i], (max[i] - from[i]) / d[i]];
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  if (!(first < last)) return false;
  // A straight line that isn't below the slope of a ramp at either end never is
  return [first, last].some((s) => from[1] + s * d[1] <= topAt(solid, from[0] + s * d[0]) + 1e-9);
}

let [street, ship] = [null, null];

/** Is there anything on the street within `limit` m of `from` in direction d? Without the gangways. */
export function isBlocked(from, d, limit) {
  street ??= buildStreet();
  return street.some((solid) => hits(solid, from, d, limit));
}

/** The same for the ship, relative to its middle. Without its railing and rings, which are thin. */
export function isBlockedByShip(from, d, limit) {
  ship ??= buildShip();
  const s = (DECK.y - from[1]) / d[1];
  if (s > 0 && s < limit && Math.hypot(from[0] + s * d[0], from[2] + s * d[2]) < DECK.radius) return true;
  return ship.some((solid) => hits(solid, from, d, limit));
}

const CHUNK = 6;

/** Neighbours together, so that a ray can skip most of them at once: [{min, max, boxes}]. */
export function groupBoxes(boxes) {
  const side = ({ min, max }) => Math.sign(Math.round((min[2] + max[2]) / 8));
  const sorted = boxes.toSorted((a, b) => side(a) - side(b) || a.min[0] - b.min[0]);
  const groups = [];
  for (let i = 0; i < sorted.length; i += CHUNK) {
    const members = sorted.slice(i, i + CHUNK);
    groups.push({
      min: [0, 1, 2].map((k) => Math.min(...members.map((b) => b.min[k]))),
      max: [0, 1, 2].map((k) => Math.max(...members.map((b) => b.max[k]))),
      boxes: members,
    });
  }
  return groups;
}

/** Everything as one list for the shader, two texels each: [min, material, max, kind]. Groups: [min, first, max, end]. */
export function packScene() {
  const groups = groupBoxes(buildStreet());
  const ship = buildShip();
  const boxes = [...groups.flatMap((group) => group.boxes), ...ship];
  const pack = (min, a, max, b) => [...min, a, ...max, b];
  const street = boxes.length - ship.length;
  let first = 0;
  return {
    boxes, street,
    groups: groups.flatMap(({ min, max, boxes: { length } }) => pack(min, first, max, (first += length))),
    groupCount: groups.length,
    data: boxes.flatMap(({ min, max, material, kind }) => pack(min, material, max, kind)),
  };
}
