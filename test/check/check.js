// Compares what the shader finds, in a real browser, with test/reference.js: what each ray hits,
// where and when, and its Doppler factor. Then it measures the speed.
// Usage: npm run check [accuracy | speed | name of a case] (needs Chrome and a GPU)

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HEIGHT as MIDDLE, STOP } from '../../src/drive.js';
import { packScene } from '../../src/scene.js';
import { STEPS } from '../../src/shader.js';
import { follow } from '../reference.js';
import { openPage } from './browser.js';
import { travel } from './travel.js';

const [WIDTH, HEIGHT, SAMPLES] = [320, 180, 220];
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const once = (speed, ramp = 3) => [{ start: 0, speed, ramp }];
// Times count from when the ship starts to move. At 20 m/s it is halfway after 7.5 s, and stops after 15 s
const usual = { c: 10, wall: 1.5, trips: once(20), pitch: 0 };
const deck = { ...usual, aboard: true, eye: [0, 0, 0] };
const CASES = {
  'on board, ahead at 0.5c': { ...deck, trips: once(5), time: 15, yaw: EAST },
  'on board, ahead at 2c': { ...deck, time: 7.5, yaw: EAST },
  'on board, to the side at 2c, walking': { ...deck, time: 7.5, eye: [0.3, 0, 0.2], yaw: 0.3, w: [3, 0, -2] },
  'on board, back while slowing down': { ...deck, time: 13.8, yaw: WEST },
  'falling out at the back': { ...deck, time: 7.5, eye: [-2.6, -0.8, 1.2], yaw: EAST + 0.4, w: [0, -4, 1] },
  'taken along at the front': { ...deck, time: 8, eye: [2.5, -0.3, 0.4], yaw: WEST, pitch: -0.2 },
  'halfway, just after it passed': { ...usual, time: 8.2, eye: [0, 1.65, 5.4], yaw: 0, pitch: 0.2 },
  'halfway, the shockwave on the houses': { ...usual, time: 9.3, eye: [0, 1.65, 5.4], yaw: 0, pitch: 0.2 },
  'halfway, running, later': { ...usual, time: 10.5, eye: [2, 1.65, 5], yaw: -1.1, pitch: 0.2, w: [8, 1, 2] },
  'where it stops': { ...usual, time: 15.7, eye: [STOP + 9.5, 1.65, 2.6], yaw: WEST, pitch: 0.15 },
  'the gangway going in': { ...usual, time: -0.1, eye: [-STOP - 2, 4.2, 5.2], yaw: EAST + 0.9, pitch: -0.4 },
  'on the ramp, right after it left': { ...usual, time: 2, eye: [-STOP - 4, 3, 5.1], yaw: EAST, pitch: -0.1 },
  'deep in the thin rear wall': { ...deck, wall: 0.5, trips: once(15), time: 9, eye: [-2.55, 0, 0], yaw: 0 },
  'halfway, right after it passed at 5c': { ...usual, trips: once(50), time: 4.48, eye: [0, 1.65, 5.4], yaw: 0, pitch: 0.25 },
  'at 4c with a thin wall': { ...usual, wall: 0.6, trips: once(40, 1.5), time: 4.9, eye: [0, 1.65, 5], yaw: 0, pitch: 0.4 },
  'after the second trip with slow light': {
    c: 3, wall: 1.8, trips: [{ start: 0, speed: 6, ramp: 2 }, { start: 47, speed: 9, ramp: 3 }], time: 62.5, eye: [10, 1.65, 4.6], yaw: 0, pitch: 0.3,
  },
};

const [part] = process.argv.slice(2);
let failures = 0;
if (!part || part === 'accuracy') {
  // All at the same time, as the reference is slow. Speed comes after that, alone.
  const codes = await Promise.all(Object.keys(CASES).map((name) => new Promise((done) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' }).on('exit', done);
  })));
  failures = codes.filter((code) => code !== 0).length;
  if (part || failures) process.exit(failures ? 1 : 0);
}

const page = await openPage('test/check/page.html', 'typeof window.measure === "function"');
const call = (name, ...options) => page.evaluate(`${name}(${options.map((o) => JSON.stringify(o)).join()})`);
const percentile = (list, share) => list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(share * list.length))] ?? 0;

async function compare(name) {
  const options = { ...CASES[name], width: WIDTH, height: HEIGHT };
  const { c, wall, trips, time, eye, yaw, pitch, aboard, w = [0, 0, 0] } = options;
  const [ends, details] = [await call('capture', 1, options), await call('capture', 2, options)];

  const drive = travel(trips, c);
  const ship = (t) => {
    const now = time + t / c;
    const trip = drive.trips.find(({ start }) => start <= now);
    return trip ? { x: trip.position(now), v: trip.velocity(now) / c } : { x: -STOP, v: 0 };
  };
  const fastest = Math.max(...trips.map(({ speed }) => speed / c));
  const { boxes, street } = packScene();
  const gamma = Math.hypot(1, ...w.map((v) => v / c));
  const setup = {
    ship, fastest, wall, beta: w.map((v) => v / c / gamma),
    eye: aboard ? [eye[0] + ship(0).x, eye[1] + MIDDLE, eye[2]] : eye,
    street: boxes.slice(0, street), aboard: boxes.slice(street),
    gangway: (side, t) => drive.gangwayAt(side, time + t / c),
  };
  const KINDS = { '-1': 'sky', '-2': 'ground', '-3': 'floor', '-4': 'edge', '-5': 'railing', '-6': 'ring', '-7': 'bridge' };

  const errors = { place: [], D: [], time: [] };
  let [different, unfinished, dark, rounds] = [0, 0, 0, 0];
  // Light that skims the wall takes the longest. It can be a thin stripe, so look at every pixel
  for (let n = 0; n < WIDTH * HEIGHT; n++) {
    const count = details[4 * n + 2];
    rounds = Math.max(rounds, count);
    if (count >= STEPS - 1) unfinished++;
  }
  for (let i = 0; i < SAMPLES; i++) {
    const n = Math.floor(((i + 0.5) / SAMPLES) * WIDTH * HEIGHT);
    const [px, py] = [n % WIDTH, Math.floor(n / WIDTH)];
    const v = [(2 * px + 1 - WIDTH) / WIDTH, (2 * py + 1 - HEIGHT) / WIDTH, -1].map((x, _, all) => x / Math.hypot(...all));
    const tilted = [v[0], Math.cos(pitch) * v[1] - Math.sin(pitch) * v[2], Math.sin(pitch) * v[1] + Math.cos(pitch) * v[2]];
    const d = [Math.cos(yaw) * tilted[0] + Math.sin(yaw) * tilted[2], tilted[1], Math.cos(yaw) * tilted[2] - Math.sin(yaw) * tilted[0]];
    const expected = follow({ ...setup, d });
    const [x, y, z, code] = ends.slice(4 * n, 4 * n + 4);
    const [D, when] = details.slice(4 * n, 4 * n + 2);
    if (expected.kind === 'lost') unfinished++;
    const id = Math.round(code > 900 ? code - 1000 : code);
    const kind = id === -10 ? 'dark' : KINDS[id] ?? id;
    if (kind !== expected.kind) {
      different++;
      if (process.env.VERBOSE) console.log(name, [px, py], kind, D, 'expected', expected);
      continue;
    }
    if (kind === 'dark') { dark++; continue; }
    // As an angle for the sky. Otherwise the distance from where it should be, in shares of the way there
    const away = Math.hypot(x - expected.place[0], y - expected.place[1], z - expected.place[2]);
    errors.place.push(kind === 'sky' ? away : away / Math.max(1, -expected.time));
    errors.D.push(Math.abs(D / expected.D - 1));
    if (kind !== 'sky') errors.time.push(Math.abs(when - expected.time) / Math.max(1, -expected.time));
  }
  const show = (list) => `${percentile(list, 0.5).toExponential(0)} / ${percentile(list, 0.98).toExponential(0)}`;
  // Rays that pass an edge closely may see something else
  const fine = different <= 0.02 * SAMPLES && unfinished === 0
    && percentile(errors.place, 0.98) < 5e-3 && percentile(errors.D, 0.98) < 5e-3 && percentile(errors.time, 0.98) < 5e-3;
  console.log(`${fine ? 'ok  ' : 'BAD '} ${name}: ${different} of ${SAMPLES} see something else, ${dark} dark, ${unfinished} unfinished, up to ${rounds} rounds. Typical / 98% error: place ${show(errors.place)}, D ${show(errors.D)}, time ${show(errors.time)}`);
  if (!fine) failures++;
}

try {
  if (CASES[part]) await compare(part);
  else {
    for (const [name, options] of Object.entries(CASES)) {
      const [normal, large] = [[1920, 1080], [3840, 2160]].map(([width, height]) => ({ ...options, width, height }));
      console.log(`${name}: ${(await call('measure', normal)).toFixed(1)} ms at 1920 x 1080, ${(await call('measure', large, 20)).toFixed(1)} ms at 3840 x 2160`);
    }
  }
  if (page.messages.length) console.log(page.messages.join('\n').slice(0, 2000));
} finally {
  await page.close();
}
process.exit(failures ? 1 : 0);
