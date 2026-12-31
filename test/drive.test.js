import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORE, Drive, GANGWAY, HEIGHT, MOST_TRIPS, STOP, Trip, clockSpeed, pushByWall, shape } from '../src/drive.js';
import { fall, follow } from './reference.js';

test('the bubble is flat inside and outside, and smooth in between', () => {
  assert.ok(Math.abs(shape(CORE, 1.6) - 1) < 1e-12);
  assert.equal(shape(CORE + 1.6, 1.6), 0);
  assert.ok(Math.abs(shape(CORE + 0.8, 1.6) - 0.5) < 1e-12);
});

test('a trip gets there, and its position is the sum of its speeds', () => {
  for (const [speed, ramp] of [[20, 3], [1, 8], [200, 8], [40, 0.5]]) {
    const trip = new Trip({ start: 5, from: STOP, to: -STOP, speed, ramp });
    assert.ok(trip.cruise > 0);
    const steps = 20000;
    const dt = (trip.end - trip.start) / steps;
    let x = STOP;
    for (let i = 0; i < steps; i++) {
      x += trip.velocity(trip.start + (i + 0.5) * dt) * dt;
      if (i % 1000 === 0) assert.ok(Math.abs(x - trip.position(trip.start + (i + 1) * dt)) < 1e-4);
    }
    assert.ok(Math.abs(x + STOP) < 1e-4);
    assert.equal(trip.position(0), STOP);
    assert.ok(Math.abs(trip.position(1e4) + STOP) < 1e-9);
  }
});

test('the drive goes back and forth, and forgets old trips without jumping', () => {
  const drive = new Drive();
  let before = drive.position;
  for (let i = 0; i < 40000; i++) {
    drive.go(20, 10);
    const { length } = drive.trips;
    drive.go(1, 10);
    assert.equal(drive.trips.length, length); // no second trip on the way
    drive.update(0.01, 10);
    assert.ok(Math.abs(drive.position - before) < 0.21);
    before = drive.position;
  }
  assert.equal(drive.trips.length, MOST_TRIPS);
  assert.equal(drive.at, drive.trips.at(-1).from);
});

test('the gangway is only out while the ship is there, and never moves faster than half of c', () => {
  for (const c of [1, 10]) {
    const drive = new Drive();
    const length = GANGWAY.far - GANGWAY.near;
    drive.update(1, c);
    let before = 1;
    assert.equal(drive.gangwayAt(-1), 1);
    for (let trips = 0, i = 0; i < 200000 && trips < 3; i++) {
      if (!drive.travelling) { drive.go(2 * c, c); trips++; }
      drive.update(0.01, c);
      const out = drive.gangwayAt(-1);
      assert.ok(Math.abs(out - before) * length <= 0.5 * c * 0.01 + 1e-9);
      if (out > 0) assert.ok(Math.abs(drive.position + STOP) < 1e-9 && drive.gangwayAt(1) === 0);
      before = out;
    }
  }
});

test('clocks take a second per turn, unless light is slow', () => {
  assert.equal(clockSpeed(299792458), 1);
  assert.equal(clockSpeed(10), 1);
  for (const c of [1, 3, 6]) assert.ok(2 * Math.PI * 0.815 * 1.25 * clockSpeed(c) < c);
});

test('ahead of a steady bubble, frequencies are 1 + v times higher, and behind it 1 - v times', () => {
  // Clark, Hiscock and Larson (gr-qc/9907019)
  for (const v of [0.3, 0.8, 2]) {
    const ship = (t) => ({ x: v * t, v });
    const look = (x) => follow({ eye: [0, HEIGHT, 0], d: [x, 0, 0], ship, fastest: v, wall: 1.6, street: [], aboard: [] });
    assert.ok(Math.abs(look(1).D - (1 + v)) < 1e-3, `${look(1).D}`);
    if (v < 1) assert.ok(Math.abs(look(-1).D - (1 - v)) < 1e-3, `${look(-1).D}`);
    else assert.equal(look(-1).kind, 'dark');
  }
});

test('the wall throws you exactly as free fall does', () => {
  const wall = 1.5;
  for (const v of [0.5, 2, 5]) {
    for (const start of [[0, 0, 0.4], [0.1, 0, 0.3], [-0.1, 0, 0.3], [0.2, -0.3, 0.3], [-0.5, 0.2, 0.1]]) {
      const expected = fall({ eye: [0, HEIGHT - 0.1, 1.2], w: start, ship: (t) => ({ x: v * t, v }), wall, far: CORE + wall });
      const [q, w] = [[0, -0.1, 1.2], [...start]];
      const step = 0.02 / (1 + v);
      while (Math.hypot(...q) <= CORE + wall) {
        // Half of the way, the push, and the other half
        const drift = () => {
          const gamma = Math.hypot(1, ...w);
          const share = shape(Math.hypot(...q), wall);
          for (const i of [0, 1, 2]) q[i] += ((w[i] / gamma + (i === 0 ? v * (share - 1) : 0)) * step) / 2;
        };
        drift();
        pushByWall(w, q, v * step, wall);
        drift();
      }
      const away = Math.hypot(...w.map((x, i) => x - expected[i]));
      assert.ok(away < 0.02 * (1 + Math.hypot(...expected)), `${start} at ${v}c: ${w}, expected ${expected}`);
    }
  }
});
