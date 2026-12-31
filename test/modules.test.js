import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { CORE, GANGWAY, HEIGHT, STOP, THICKEST } from '../src/drive.js';
import { heightOnMap, placeOnMap } from '../src/map.js';
import { RAMP_FOOT, RAMP_TOP } from '../src/scene.js';
import * as shader from '../src/shader.js';
import { EFFECTS, PLACES } from '../src/ui.js';

// main.js and view.js need a browser to run, but a syntax error can be caught anywhere
test('every source file parses', () => {
  const source = new URL('../src/', import.meta.url);
  for (const file of readdirSync(source)) {
    execFileSync(process.execPath, ['--check', `src/${file}`], { cwd: new URL('..', source) });
  }
});

test('the shader is complete, and avoids what crashes the compiler on Windows', () => {
  const source = shader.traceFragment;
  assert.match(source, /void main\(\)/);
  assert.doesNotMatch(source, /undefined|NaN|\[object/);
  assert.doesNotMatch(source, /-\s*sign\(/);
});

test('every option is on the page, and the thickest wall stays above the street', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of EFFECTS) assert.match(page, new RegExp(`id="${id}" type="checkbox"`));
  for (const id of [...PLACES, 'go', 'pause']) assert.match(page, new RegExp(`<button type="button" id="${id}"`));
  const thickest = Number(/id="wall"[^>]* max="([\d.]+)"/.exec(page)[1]);
  assert.equal(thickest, THICKEST);
  assert.ok(HEIGHT - CORE - thickest > 0);
});

test('the map puts everything in order, and the ship in the middle of what is drawn larger', () => {
  for (const ship of [-STOP, -30, 0, STOP]) {
    let last = -Infinity;
    for (let x = -150; x <= 150; x += 0.5) {
      const place = placeOnMap(x, ship);
      assert.ok(place > last && place >= 0 && place <= 304, `${x} with the ship at ${ship}`);
      last = place;
    }
  }
});

test('on the map, you are on a ramp when you really are', () => {
  for (const ship of [-STOP, STOP]) {
    const at = (x, y) => [placeOnMap(x, ship), heightOnMap(y, x, ship)];
    const [foot, top] = [at(ship + RAMP_FOOT, 0), at(ship + RAMP_TOP, GANGWAY.top)];
    const halfway = at(ship + (RAMP_FOOT + RAMP_TOP) / 2, GANGWAY.top / 2);
    for (const i of [0, 1]) assert.ok(Math.abs(halfway[i] - (foot[i] + top[i]) / 2) < 1e-9);
  }
});
