// First-person movement, on the street, on the ship and in between. No DOM or three.js in here.
//
// The state is the proper velocity w = gamma * v rather than v itself. Forces change w without
// limit, while v = w / sqrt(1 + w²/c²) always stays below c. All of it is relative to the space
// around you. In the bubble, space itself moves with f(r) times the speed of the ship and takes you
// along: fully around the ship, less and less through its wall, and not at all outside. The wall also
// changes w itself, so it can throw you to the side.

import { CORE, Drive, GANGWAY, HEIGHT, STOP, pushByWall, shape } from './drive.js';
import { DECK, RAIL, SHIP_COLLIDERS, topAt } from './scene.js';

export const WALK = 3; // m/s, as proper velocity
export const SPRINT = 10;
export const EYE_HEIGHT = 1.65;

const TALL = 1.8;
const HALF_WIDTH = 0.3;
const GRAVITY = 14; // a bit more than real, so jumps don't feel floaty
const JUMP = 5.5;
const FULL_JUMP_C = 8; // m/s; with slower light, jumps get lower but take as long
const GROUND_RESPONSE = 6; // how quickly w approaches its target, 1/s
const AIR_RESPONSE = 1.5;
const KNEES = 10; // 1/s, how quickly the eyes follow the feet when jumping and landing
const BRAKE = 6; // 1/s, how quickly you come to rest in front of something
const STEP = 0.25; // m, what you can step onto without jumping
const MAX_STEP = 1 / 120; // s, keeps each move much smaller than any collider
const MOST_CARRIED = 0.05; // m per step that the ship moves
const MOST_THROWN = 20; // m/s and 3 c, as proper velocity. In front of a fast ship there would be no end to it
const TINY = 1e-6;

const DECK_TOP = HEIGHT + DECK.y;
const INNER = RAIL.radius - HALF_WIDTH; // how far you get on deck
const OUTER = RAIL.radius + HALF_WIDTH;
const GATE = RAIL.gate - HALF_WIDTH;
const SHIP = SHIP_COLLIDERS.map(({ min, max, kind }) => (
  { min: [min[0], min[1] + HEIGHT, min[2]], max: [max[0], max[1] + HEIGHT, max[2]], kind }));

export class Player {
  constructor({ position, yaw = 0, pitch = 0, colliders = [], drive = new Drive() }) {
    Object.assign(this, { colliders, drive });
    this.place(position, yaw, pitch);
  }

  /** Put the feet here on the street, at rest. */
  place(position, yaw = this.yaw, pitch = 0) {
    this.position = [...position]; // x is relative to the middle of the bubble while `aboard`
    this.aboard = false; // in the bubble or its wall
    this.yaw = yaw;
    this.pitch = pitch;
    this.w = [0, 0, 0];
    this.grounded = false;
    // Feet can stop dead, but eyes can't: knees soften jumps and landings
    this.eyeY = position[1] + EYE_HEIGHT;
    this.eyeW = 0;
    this.locate(0);
  }

  /** Where you are along the street. */
  get x() {
    return this.position[0] + (this.aboard ? this.drive.position : 0);
  }

  /** Relative to the middle of the bubble while `aboard`, otherwise on the street. */
  get eye() {
    return [this.position[0], this.eyeY - (this.aboard ? HEIGHT : 0), this.position[2]];
  }

  get onDeck() {
    return this.aboard && this.position[1] > DECK_TOP - STEP && Math.hypot(this.position[0], this.position[2]) < DECK.radius;
  }

  gamma(c) {
    return Math.sqrt(1 + (this.w[0] ** 2 + this.eyeW ** 2 + this.w[2] ** 2) / (c * c));
  }

  /** Relative to the space around you. */
  velocity(c) {
    const g = this.gamma(c);
    return [this.w[0] / g, this.eyeW / g, this.w[2] / g];
  }

  look(dx, dy) {
    this.yaw -= dx;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy));
  }

  /** Decide if you are in the bubble, by where your eyes are. */
  locate(wall) {
    const { position: p, drive } = this;
    const { x } = this;
    const aboard = Math.hypot(x - drive.position, this.eyeY - HEIGHT, p[2]) < CORE + wall;
    if (aboard !== this.aboard) p[0] = aboard ? x - drive.position : x;
    this.aboard = aboard;
  }

  /**
   * Advance by `dt` seconds of the player's own time, and everything else by the time that passes
   * there, which is gamma times as much.
   * input: {forward, right} in [-1, 1], plus {sprint, jump} booleans. c in m/s, wall in m.
   */
  update(dt, input, c, wall) {
    while (dt > 1e-12) {
      const step = Math.min(dt, MAX_STEP, this.drive.calm(MOST_CARRIED) / this.gamma(c));
      this.step(step, input, c, wall);
      dt -= step;
    }
  }

  step(dt, input, c, wall) {
    const { position: p, w, drive } = this;
    this.locate(wall);
    this.gangways = [-1, 1].flatMap((side) => {
      const out = drive.gangwayAt(side);
      const { halfWidth, far, near, low, top } = GANGWAY;
      return out ? [{ min: [side * STOP - halfWidth, low, far + (near - far) * out], max: [side * STOP + halfWidth, top, far] }] : [];
    });
    const distance = this.aboard ? Math.hypot(p[0], this.eyeY - HEIGHT, p[2]) : Infinity;
    const share = shape(distance, wall);
    const inWall = share > 0 && share < 1 && drive.velocity !== 0;
    const old = [...w];
    this.steer(dt, input, c, inWall);
    this.brake(dt, old);

    const { grounded } = this;
    this.grounded = false;
    const [oldX, oldY, oldZ] = p;
    const before = drive.position;
    drive.update(dt * this.gamma(c), c);
    const moved = drive.position - before;
    if (inWall) {
      pushByWall(w, [oldX, this.eyeY - HEIGHT, oldZ], moved, wall);
      const most = Math.min(1, Math.min(MOST_THROWN, 3 * c) / Math.hypot(...w));
      for (const i of [0, 1, 2]) w[i] *= most;
    }

    // Distance covered per unit of proper velocity is the player's own time
    const own = w[0] * dt;
    this.moveAxis(0, own - (this.aboard ? (1 - share) * moved : 0), own + share * moved);
    this.moveAxis(2, w[2] * dt);
    if (this.aboard) this.holdRail(oldX, oldZ);
    this.moveAxis(1, w[1] * dt);
    if (this.aboard) this.holdDeck(oldY);
    if (grounded && !this.grounded && w[1] <= 0) this.followRamp();

    // Critically damped spring
    const offset = p[1] + EYE_HEIGHT - this.eyeY;
    this.eyeW += (KNEES * KNEES * offset + 2 * KNEES * ((p[1] - oldY) / dt - this.eyeW)) * dt;
    this.eyeY += this.eyeW * dt;
    this.locate(wall);
  }

  /** In the wall you fall freely, and there is nothing to push against unless you are on the ground. */
  steer(dt, input, c, inWall) {
    const { w } = this;
    const length = Math.hypot(input.forward, input.right);
    const speed = (input.sprint ? SPRINT : WALK) / Math.max(1, length);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const targetX = (input.right * cos - input.forward * sin) * speed;
    const targetZ = (-input.right * sin - input.forward * cos) * speed;

    const blend = 1 - Math.exp(-dt * (this.grounded ? GROUND_RESPONSE : inWall ? 0 : AIR_RESPONSE));
    // Blending rapidities rather than w spreads the change in the view evenly with slow light
    const from = toRapidity(w[0], w[2], c);
    const to = toRapidity(targetX, targetZ, c);
    [w[0], w[2]] = fromRapidity(from[0] + (to[0] - from[0]) * blend, from[1] + (to[1] - from[1]) * blend, c);
    const slowLight = Math.min(1, c / FULL_JUMP_C);
    w[1] -= GRAVITY * slowLight * dt;
    if (input.jump && this.grounded) w[1] = JUMP * slowLight;
  }

  /**
   * Slow down in front of obstacles: with slow light, stopping dead would make the whole view jump.
   * `old` is w before steering.
   */
  brake(dt, old) {
    const { position: p, w } = this;
    const quick = 1 - Math.exp(-20 * dt);
    /** How much of `speed` is too much this close, given what it was before. */
    const excess = (speed, before, gap) => {
      const most = BRAKE * gap;
      return Math.max(0, speed - Math.max(most, before - (before - most) * quick));
    };
    for (const axis of [0, 2]) {
      const forward = w[axis] > 0;
      let gap = Infinity;
      this.eachSolid((box, shift) => {
        const other = 2 - axis;
        const at = [p[0] + shift, p[1], p[2]];
        if (at[other] + HALF_WIDTH <= box.min[other] || at[other] - HALF_WIDTH >= box.max[other]) return;
        if (at[1] + TALL <= box.min[1] || at[1] >= topAt(box, at[0], HALF_WIDTH) - STEP) return;
        const room = forward ? box.min[axis] - at[axis] : at[axis] - box.max[axis];
        if (room > 0) gap = Math.min(gap, Math.max(0, room - HALF_WIDTH));
      });
      const sign = forward ? 1 : -1;
      w[axis] -= sign * excess(sign * w[axis], sign * old[axis], gap);
    }
    const radius = Math.hypot(p[0], p[2]);
    if (!this.aboard || !this.besideRail || radius > INNER || radius < 0.01 || this.headsForGate) return;
    const outward = [p[0] / radius, p[2] / radius];
    const along = (v) => v[0] * outward[0] + v[2] * outward[1];
    const less = excess(along(w), along(old), INNER - radius);
    w[0] -= less * outward[0];
    w[2] -= less * outward[1];
  }

  get besideRail() {
    const [, y] = this.position;
    return y > DECK_TOP - TALL && y < DECK_TOP + RAIL.height - 0.05;
  }

  /** On deck, will you leave through the gate if you go on like this? */
  get headsForGate() {
    const [[x, , z], [u, , v]] = [this.position, this.w];
    const [a, b] = [u * u + v * v, x * u + z * v];
    if (a === 0) return false;
    const time = (-b + Math.sqrt(b * b - a * (x * x + z * z - INNER * INNER))) / a;
    return z + v * time > 0 && Math.abs(x + u * time) < GATE;
  }

  /** Nobody gets through the railing, but you can walk through its gate or jump over it. */
  holdRail(oldX, oldZ) {
    const { position: p, w } = this;
    const radius = Math.hypot(p[0], p[2]);
    if (!this.besideRail || radius < INNER || radius > OUTER) return;
    const old = Math.hypot(oldX, oldZ);
    if (oldZ > 0 && Math.abs(oldX) <= GATE + TINY) {
      if (old < INNER) return;
      const x = Math.max(-GATE, Math.min(GATE, p[0]));
      if (x !== p[0]) w[0] = 0;
      p[0] = x;
      return;
    }
    const allowed = old < RAIL.radius ? Math.min(radius, Math.max(INNER, old)) : Math.max(radius, Math.min(OUTER, old));
    if (allowed === radius) return;
    const [x, z] = [p[0] / radius, p[2] / radius];
    [p[0], p[2]] = [x * allowed, z * allowed];
    const across = w[0] * x + w[2] * z;
    if (across * (radius - allowed) > 0) [w[0], w[2]] = [w[0] - across * x, w[2] - across * z];
  }

  holdDeck(oldY) {
    const { position: p, w } = this;
    if (Math.hypot(p[0], p[2]) > DECK.radius + 0.1) return;
    const under = DECK_TOP - DECK.thickness - TALL;
    if (p[1] < DECK_TOP + TINY && oldY > DECK_TOP - 0.05 && w[1] <= 0) this.land(DECK_TOP);
    else if (oldY <= under && p[1] > under) [p[1], w[1]] = [under, 0];
  }

  land(height) {
    this.position[1] = height;
    this.w[1] = 0;
    this.grounded = true;
  }

  /** Stay on a ramp when going down, and at its foot. */
  followRamp() {
    const { position: p } = this;
    if (p[1] < 0.02) return this.land(0);
    this.eachSolid((box, shift) => {
      const x = p[0] + shift;
      const top = topAt(box, x, HALF_WIDTH);
      const on = x + HALF_WIDTH > box.min[0] && x - HALF_WIDTH < box.max[0] && p[2] + HALF_WIDTH > box.min[2] && p[2] - HALF_WIDTH < box.max[2];
      if (on && p[1] > top && p[1] < top + 0.1) this.land(top);
    });
  }

  /** Calls `visit(box, shift)`, with what to add to the player's x to get to the coordinates of the box. */
  eachSolid(visit) {
    const shift = this.aboard ? this.drive.position : 0;
    for (const box of this.colliders) visit(box, shift);
    for (const box of this.gangways) visit(box, shift);
    if (this.aboard) for (const box of SHIP) visit(box, 0);
  }

  /** `alongStreet` is how far that is relative to the street. */
  moveAxis(axis, delta, alongStreet = delta) {
    const { position: p, w } = this;
    p[axis] += delta;

    // Extent of the player's box on each side of `position`
    const below = axis === 1 ? 0 : HALF_WIDTH;
    const above = axis === 1 ? TALL : HALF_WIDTH;
    this.eachSolid((box, shift) => {
      const { min, max } = box;
      const x = p[0] + shift;
      const top = topAt(box, x, HALF_WIDTH);
      const overlaps =
        x + HALF_WIDTH > min[0] + TINY && x - HALF_WIDTH < max[0] - TINY &&
        p[1] + TALL > min[1] && p[1] < top - TINY &&
        p[2] + HALF_WIDTH > min[2] + TINY && p[2] - HALF_WIDTH < max[2] - TINY;
      if (!overlaps) return;
      if (axis !== 1 && top - p[1] <= STEP) {
        if (w[1] <= 0) this.land(top);
        return;
      }
      const way = SHIP.includes(box) ? delta : alongStreet;
      if (way === 0) return;
      if (axis === 1 && way < 0) return this.land(top);
      p[axis] = (way > 0 ? min[axis] - above : max[axis] + below) - (axis === 0 ? shift : 0);
      w[axis] = 0;
    });
    if (axis === 1 && p[1] <= 0) this.land(0);
  }
}

function toRapidity(x, z, c) {
  const w = Math.hypot(x, z);
  const k = w > 0 ? (c * Math.asinh(w / c)) / w : 1;
  return [x * k, z * k];
}

function fromRapidity(x, z, c) {
  const r = Math.hypot(x, z);
  const k = r > 0 ? (c * Math.sinh(r / c)) / r : 1;
  return [x * k, z * k];
}
