import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORE, HEIGHT, STOP, Trip } from '../src/drive.js';
import { buildShockwave, readShockwave } from '../src/shockwave.js';
import { EMITTER_ROW, buildLookup, readLookup } from '../src/spectrum.js';
import { follow } from './reference.js';

const wall = 1.5;
const usual = { speed: 2, wall, ramp: 30 };
const map = buildShockwave(usual);
const trip = new Trip({ start: 0, from: -STOP, to: STOP, ...usual });

/** What the reference sees at this place and time (in metres) when looking towards where light with direction d comes from. */
function lookBack([x, y, z], d, now) {
  const ship = (t) => ({ x: trip.position(now + t), v: trip.velocity(now + t) });
  return follow({ eye: [x, y, z], d: d.map((v) => -v), ship, fastest: 2, wall, street: [], aboard: [] });
}

function waveAt([x, y, z]) {
  const away = Math.hypot(y - HEIGHT, z);
  const wave = readShockwave(map, x, away);
  const out = Math.sqrt(1 - wave.along ** 2);
  return { ...wave, way: [wave.along, (out * (y - HEIGHT)) / away, (out * z) / away] };
}

test('while the speed is constant, the shockwave is a cone like that of a sonic boom', () => {
  for (const x of [-50, 0, 40]) {
    const [near, far] = [6, 12].map((away) => readShockwave(map, x, away));
    for (const { along } of [near, far]) assert.ok(Math.abs(along - 1 / 2) < 0.01, `cos = ${along}`);
    // It needs longer to get further out, and spreads out over a larger circle
    assert.ok(Math.abs(far.time - near.time - 6 * Math.sqrt(1 - 1 / 4)) < 0.01);
    assert.ok(Math.abs(near.light / far.light - 2) < 0.05);
  }
});

test('the reference finds hugely blueshifted light where and when the shockwave arrives, and not before', () => {
  for (const place of [[0, 1.65, 5.4], [30, 1.65, 8], [STOP + 9.5, 1.65, 2.6], [STOP + 4.5, 2.6, 5], [STOP + 15, 1.65, 6]]) {
    const { time, way } = waveAt(place);
    // The map is only right to a few cm, so try some moments
    const most = Math.max(...Array.from({ length: 21 }, (_, i) => lookBack(place, way, time + (i - 10) / 300).D ?? 0));
    assert.ok(most > 20, `${place}: ${most}`);
    assert.ok((lookBack(place, way, time - 0.5).D ?? 0) < 3, `${place} before`);
  }
});

test('it lights the whole way evenly, also right below the ship', () => {
  for (const thickness of [0.5, 1.5, 1.8]) {
    const data = buildShockwave({ ...usual, wall: thickness });
    const middle = readShockwave(data, 0, HEIGHT).light;
    for (let x = -95; x < STOP; x += 5) {
      const share = (readShockwave(data, x, HEIGHT)?.light ?? 0) / middle;
      assert.ok(share > 0.5 && share < 1.5, `${x}, wall ${thickness}: ${share}`);
    }
    assert.ok(readShockwave(data, STOP + 20, HEIGHT).light > 0);
  }
});

test('it is as bright as it should be, at any speed', () => {
  // From a separate tracer that followed about a million random rays of light forward through the
  // bubble, 6 m from the path: how bright it is halfway, and where it starts near A
  for (const [speed, light, start] of [[1.1, 8.5, -94], [1.3, 10.2, -100], [2, 11.2, -104], [5, 11.1, -109]]) {
    const data = speed === usual.speed ? map : buildShockwave({ ...usual, speed });
    const middle = readShockwave(data, 0, 6).light;
    assert.ok(Math.abs(middle / light - 1) < 0.2, `${speed} c: ${middle}`);
    assert.ok((readShockwave(data, start - 3, 6)?.light ?? 0) < middle / 2, `${speed} c starts too early`);
    assert.ok((readShockwave(data, start + 2, 6)?.light ?? 0) > middle / 2, `${speed} c starts too late`);
  }
});

test('there is no shockwave below light speed, behind the ship, or where the ship comes along', () => {
  assert.ok(buildShockwave({ ...usual, speed: 0.9 }).every((v) => v === 0));
  assert.equal(readShockwave(map, -STOP, 6), null);
  assert.equal(readShockwave(map, 0, CORE), null);
});

test('it is a bit bluer than daylight, with the brightness it should have', () => {
  const lookup = buildLookup();
  const [r, g, b] = readLookup(lookup, EMITTER_ROW.wave, 1);
  assert.ok(Math.abs(0.2126 * r + 0.7152 * g + 0.0722 * b - 1) < 0.02);
  assert.ok(b > r && b < 2 * r);
});
