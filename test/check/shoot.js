// Takes pictures of the real page. Usage: node test/check/shoot.js [parts of names]
// They go to test/check/out/.

import { mkdirSync, writeFileSync } from 'node:fs';
import { openPage } from './browser.js';

const set = (id, value) => `document.getElementById('${id}').${typeof value === 'boolean' ? 'checked' : 'value'} = ${value};`;
const look = (yaw, pitch = 0) => `player.yaw = ${yaw}; player.pitch = ${pitch};`;
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const at = (seconds) => `drive.time = drive.trips[0].start + ${seconds}; drive.turns = drive.time;`;
/** Watch from there, this many seconds after it set off. */
const after = (seconds, place, more = '') => `go(); ${at(seconds)} visit('${place}'); ${more}`;
const run = (seconds, controls) => `for (let i = 0; i < ${60 * seconds}; i++) advance(1 / 60, { forward: 0, right: 0, ...${JSON.stringify(controls)} });`;

// With the usual settings, a trip takes 15 s: 3 to speed up and as much to slow down
const SHOTS = {
  parked: `visit('a');`,
  middle: `visit('middle');`,
  deck: `visit('ship');`,
  deckBack: `visit('ship');` + look(WEST + 1.2, -0.2),
  platform: `player.place([-121, 2.55, 5.3], ${EAST + 1.1}, -0.2);`,
  gangway: `go(); ${at(-0.4)} player.place([-124, 0, 1], ${EAST - 0.9}, 0.2);`,
  under: `player.place([-123, 0, -1], ${EAST - 0.4}, 0.35);`,
  aheadSlow: set('speed', 0.5) + 'ui.read();' + after(15, 'ship'),
  aheadLight: after(1.5, 'ship'),
  aheadFast: after(7.5, 'ship'),
  behindLight: after(1.5, 'ship', look(WEST)),
  behindFast: after(7.5, 'ship', look(WEST)),
  behindLate: after(12, 'ship', look(WEST)),
  sideFast: after(7.5, 'ship', look(0)),
  leaving3: after(3, 'a'),
  leaving8: after(8, 'a'),
  passing7: after(7.4, 'middle'),
  passing8: after(8.2, 'middle'),
  passing9: after(9.5, 'middle'),
  passingAway: after(10, 'middle', look(EAST, 0.15)),
  passingBack: after(12, 'middle', look(WEST, 0.15)),
  passingSlow: set('speed', 0.6) + 'ui.read();' + after(22, 'middle'),
  flashMiddle: after(7.71, 'middle'),
  flashHouses: after(9.5, 'middle'),
  flashB: after(14.71, 'b'),
  arriving153: after(15.3, 'b'),
  arriving157: after(15.7, 'b'),
  arriving16: after(16, 'b'),
  arriving17: after(17, 'b'),
  arriving20: after(20, 'b'),
  arriving25: after(25, 'b'),
  // Off the ship in the middle of the trip, seen every fifth of a second
  ...Object.fromEntries([0.6, 0.8, 1, 1.2, 1.4, 2].map((t) => [`off${10 * t}`,
    after(7, 'ship', look(Math.PI) + run(0.4, { forward: 1, sprint: true }) + look(EAST) + run(t - 0.4, {}))])),
  // In its way
  ...Object.fromEntries([8, 8.5, 10, 14, 18].map((t) => [`swept${10 * t}`,
    after(5, 'middle', `player.place([0, 0, 0], ${WEST}, 0.3);` + run(t - 5, {}))])),
  running: `document.getElementById('c').value = 0.29; ui.read(); visit('middle'); player.yaw = ${EAST};` + run(1, { forward: 1, sprint: true }),
};

const out = new URL('out/', import.meta.url);
mkdirSync(out, { recursive: true });
const wanted = process.argv.slice(2);
const names = Object.keys(SHOTS).filter((name) => !wanted.length || wanted.some((part) => name.includes(part)));

// A few at a time
await Promise.all(Array.from({ length: 4 }, async () => {
  if (!names.length) return;
  const page = await openPage('index.html', '!!window.alcubierre');
  try {
    while (names.length) {
      const name = names.shift();
      await page.send('Page.reload');
      await new Promise((done) => setTimeout(done, 300));
      for (let i = 0; !(await page.evaluate('!!window.alcubierre').catch(() => false)) && i < 200; i++) await new Promise((done) => setTimeout(done, 50));
      await page.evaluate(`(async () => {
        const { drive, player, ui, view, visit, go, advance, draw } = alcubierre;
        view.renderer.setAnimationLoop(null);
        ui.read();
        ${SHOTS[name]}
        ui.read();
        view.resize();
        draw();
        while (view.waves.busy) { // calculating the shockwave
          await new Promise((done) => setTimeout(done, 20));
          draw();
        }
      })()`);
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(new URL(`${name}.png`, out), Buffer.from(data, 'base64'));
      console.log(name, page.messages.splice(0).join('\n').slice(0, 3000));
    }
  } finally {
    await page.close();
  }
}));
