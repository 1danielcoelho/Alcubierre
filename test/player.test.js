import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORE, Drive, GANGWAY, HEIGHT, STOP, THICKEST } from '../src/drive.js';
import { EYE_HEIGHT, Player, SPRINT } from '../src/player.js';
import {
  DECK, RAIL, RINGS, STREET, buildShip, buildStreet, findColliders, packScene, topAt,
} from '../src/scene.js';

const still = { forward: 0, right: 0, sprint: false, jump: false };
const walk = { ...still, forward: 1 };
const sprint = { ...walk, sprint: true };
const [EAST, WEST] = [-Math.PI / 2, Math.PI / 2];
const DECK_TOP = HEIGHT + DECK.y;
const colliders = findColliders(buildStreet());
const REACH = CORE + THICKEST;

/** Somebody on deck, `seconds` after the ship set off. */
function onTrip({ seconds, c = 10, speed = 2, position = [0, DECK_TOP, 0], yaw = EAST }) {
  const drive = new Drive();
  drive.go(speed * c, c);
  drive.time = drive.trips[0].start + seconds;
  const player = new Player({ position: [drive.position + position[0], position[1], position[2]], yaw, colliders, drive });
  return { drive, player };
}
const run = (player, seconds, input, c = 10, wall = 1.5) => {
  for (let i = 0; i < seconds * 60; i++) player.update(1 / 60, input, c, wall);
};

test('sprinting approaches c but never reaches it', () => {
  for (const c of [1, 10, 40]) {
    const player = new Player({ position: [0, 0, 0] });
    for (let i = 0; i < 300; i++) {
      player.update(1 / 60, { ...sprint, jump: i % 50 === 0 }, c, 1.5);
      assert.ok(Math.hypot(...player.velocity(c)) < c);
    }
  }
});

test('time around you runs ahead of yours by a factor gamma', () => {
  const player = new Player({ position: [0, 0, 0], yaw: EAST });
  player.w = [SPRINT, 0, 0];
  run(player, 5, sprint, 5);
  assert.ok(Math.abs(player.drive.time / 5 - Math.hypot(1, SPRINT / 5)) < 0.01);
});

test('nothing on the street stands in the way of the bubble', () => {
  for (const { min, max } of buildStreet()) {
    const y = Math.max(min[1] - HEIGHT, HEIGHT - max[1], 0);
    const z = Math.max(min[2], -max[2], 0);
    assert.ok(Math.hypot(y, z) > REACH, `${min} to ${max}`);
  }
});

test('the ship and you on it fit into the flat part of the bubble, with your eyes in its middle', () => {
  for (const { min, max } of buildShip()) {
    assert.ok(Math.hypot(...min.map((v, i) => Math.max(Math.abs(v), Math.abs(max[i])))) < CORE);
  }
  assert.ok(Math.hypot(RINGS.radius, RINGS.x + RINGS.halfWidth) < CORE);
  assert.ok(Math.hypot(DECK.radius, DECK.y - DECK.thickness) < CORE);
  assert.equal(DECK.y, -EYE_HEIGHT);
  const { player } = onTrip({ seconds: 7 });
  run(player, 2, still);
  assert.ok(Math.hypot(...player.eye) < 1e-9);
});

test('you can walk up the ramp, over the gangway onto the ship, and back', () => {
  const player = new Player({ position: [-STOP - 9.5, 0, 5.1], yaw: EAST, colliders });
  while (player.x < -STOP - 0.3) run(player, 0.1, walk);
  run(player, 1, still);
  assert.ok(Math.abs(player.x + STOP) < 1 && Math.abs(player.position[1] - DECK_TOP) < 0.02);
  player.yaw = 0;
  run(player, 3, walk);
  assert.ok(player.onDeck && player.grounded, `${player.position}`);
  assert.equal(player.position[1], DECK_TOP);
  player.yaw = Math.PI;
  run(player, 3, walk);
  assert.ok(!player.onDeck && player.position[1] === 0 && player.position[2] > 5.9);
});

test('going down the ramp keeps your feet on it', () => {
  const player = new Player({ position: [-STOP, GANGWAY.top + 0.01, 5.1], yaw: WEST, colliders });
  run(player, 0.2, still);
  for (let i = 0; i < 120; i++) {
    player.update(1 / 60, sprint, 40, 1.5);
    assert.ok(player.grounded, `${player.position}`);
  }
  assert.equal(player.position[1], 0);
});

test('the railing holds you without stopping you dead, even with slow light', () => {
  for (const c of [1, 6, 30]) {
    for (let yaw = 0; yaw < 6.3; yaw += 0.35) {
      const { player } = onTrip({ seconds: 7, c, yaw });
      if (Math.abs(yaw - Math.PI) < 1) continue; // out through the gate
      let before = 0;
      for (let i = 0; i < 240; i++) {
        player.update(1 / 60, sprint, c, 1.5);
        const beta = Math.hypot(...player.velocity(c)) / c;
        assert.ok(before - beta < 0.12, `from ${before} to ${beta} at ${c} m/s towards ${yaw}`);
        before = beta;
        assert.ok(Math.hypot(player.position[0], player.position[2]) <= RAIL.radius - 0.3 + 1e-6);
      }
      assert.ok(player.onDeck);
    }
  }
});

test('whoever leaves the ship on the way is left behind, at rest on the street', () => {
  for (const speed of [0.5, 2, 5]) {
    const { drive, player } = onTrip({ seconds: 4, speed, yaw: Math.PI });
    run(player, 1.2, walk);
    run(player, 1.5, still);
    assert.ok(!player.aboard && player.position[1] === 0);
    const { x } = player;
    run(player, 1, still);
    assert.ok(Math.abs(player.x - x) < 0.1 && drive.position > player.x + REACH, `${player.x}, ship at ${drive.position}`);
  }
});

test('leaving a bit forward at 2c, the wall throws you to the side', () => {
  const fastest = (yaw) => {
    const { player } = onTrip({ seconds: 6, yaw, position: [0, DECK_TOP, 0.9] });
    let most = 0;
    for (let i = 0; i < 90; i++) {
      player.update(1 / 60, i < 60 ? walk : still, 10, 1.5);
      most = Math.max(most, player.w[2]);
      assert.ok(Math.hypot(...player.w) < 20.1);
    }
    return most;
  };
  const [forward, straight] = [fastest(Math.PI + 0.35), fastest(Math.PI)];
  assert.ok(straight < 3 && forward > 6, `${straight} ${forward}`);
});

test('in front of a fast ship, you are pushed on without anything breaking', () => {
  for (const c of [1, 10, 1000]) {
    const { player, drive } = onTrip({ seconds: 0, c, position: [0, DECK_TOP + 1.2, 0] });
    drive.time = (drive.trips[0].start + drive.trips[0].end) / 2;
    player.place([drive.position + CORE + 0.4, DECK_TOP, 0.2], EAST);
    for (let i = 0; i < 400; i++) {
      player.update(1 / 60, sprint, c, 1.5);
      assert.ok([...player.position, ...player.w].every(Number.isFinite) && Math.hypot(...player.velocity(c)) < c);
    }
  }
});

test('whoever stands in the way is taken along for a while, and left at rest', () => {
  const drive = new Drive();
  // On a tower that is as high as the deck
  const tower = { min: [-1, 0, -1], max: [1, DECK_TOP, 1], kind: 0 };
  const player = new Player({ position: [0, DECK_TOP, 0], yaw: WEST, colliders: [tower], drive });
  run(player, 0.5, still);
  drive.go(20, 10);
  let fastest = 0;
  for (let i = 0; i < 1000; i++) {
    const [x, time] = [player.x, drive.time];
    player.update(1 / 60, still, 10, 1.5);
    fastest = Math.max(fastest, (player.x - x) / (drive.time - time));
  }
  assert.ok(fastest > 15 && fastest <= 20.01, `${fastest}`);
  assert.ok(player.x > 30, `${player.x}`);
  const { x } = player;
  run(player, 1, still);
  assert.ok(Math.abs(player.x - x) < 1e-6);
});

test('with real light the ship arrives at once, and so do you', () => {
  const c = 299792458;
  const drive = new Drive();
  const player = new Player({ position: [-STOP, DECK_TOP, 0], colliders, drive });
  drive.go(2 * c, c);
  run(player, 3, still, c);
  assert.ok(player.onDeck && Math.abs(player.x - STOP) < 1e-6);
});

test('running around at random never ends up inside anything', () => {
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const drive = new Drive();
  const player = new Player({ position: [-STOP - 3, 0, 2], colliders, drive });
  let [aboard, up] = [0, 0];
  for (let i = 0; i < 20000; i++) {
    if (i % 40 === 0) player.yaw = random() * 7;
    if (i % 3000 === 0) player.place([[drive.position + 4 * random(), 0, 3 * random()], [drive.position, DECK_TOP, 0], [STOP, 2.56, 5]][Math.floor(3 * random())]);
    if (i % 700 === 0) drive.go(5 + 30 * random(), 10);
    player.update(1 / 30, { ...sprint, jump: random() < 0.1 }, 10, 1.5);
    const { x, position: [, y, z] } = player;
    if (player.aboard) aboard++;
    if (y > 2) up++;
    assert.ok(y >= 0 && Number.isFinite(x) && Math.abs(x) < 150 && Math.abs(z) < 24);
    for (const box of colliders) {
      const { min, max } = box;
      assert.ok(!(x > min[0] && x < max[0] && y > min[1] - 1.7 && y < topAt(box, x) - 1e-3 && z > min[2] && z < max[2]), `${[x, y, z]} in ${min} to ${max}`);
    }
  }
  assert.ok(aboard > 100 && up > 200, `${aboard} ${up}`);
});

test('the groups for the shader hold every box once', () => {
  const { groups, groupCount, street, boxes } = packScene();
  let next = 0;
  for (let i = 0; i < groupCount; i++) {
    assert.equal(groups[8 * i + 3], next);
    next = groups[8 * i + 7];
    for (const { min, max } of boxes.slice(groups[8 * i + 3], next)) {
      for (let k = 0; k < 3; k++) assert.ok(min[k] >= groups[8 * i + k] && max[k] <= groups[8 * i + 4 + k]);
    }
  }
  assert.equal(next, street);
  assert.ok(STREET.length > STOP + 30);
});
