// The warp bubble: its shape, and where it is at any moment. No DOM or three.js in here.
//
// Alcubierre's metric with the speed of light as 1 is
//   ds² = -dt² + (dx - v(t) f(r) dt)² + dy² + dz²
// where r is the distance from the middle of the bubble and v its speed. f is 1 around the ship
// and 0 far away. Alcubierre made it from tanh, which never quite gets to 0 or 1. Here it does,
// so that space is exactly flat inside and outside, and only the wall has to be followed in steps.

export const CORE = 2.3; // m, radius of the flat part around the ship
export const HEIGHT = 4.2; // m, of the middle of the bubble above the street
export const THICKEST = 1.8; // m, the most for its wall. It must not touch the street
export const STOP = 120; // m, it goes back and forth between A at x = -STOP and B at x = STOP
export const MOST_TRIPS = 8; // remembered, for light that is still on its way

export const RAMP = 3; // s for speeding up, and the same for slowing down
const MOST_RAMPING = 0.35; // share of the way for each of them

// The gangway from the platform to the ship, for z from `far` to `near`. It is pulled in before the
// ship leaves, as nothing can stay in the wall of a fast bubble.
export const GANGWAY = { halfWidth: 0.7, far: 4.3, near: 1.2, low: 2.46, top: 2.54 };
const GANGWAY_TIME = 1; // s, or longer so that its end stays below half the speed of light

// All clocks go at the same pace. It's that of Lightspeed's tower clocks: their motor can only
// give the tip of the red hand so much momentum, so with slow light they take longer than 1 s.
const TIP = 2 * Math.PI * 0.815 * 1.25; // m per turn
const MOTOR = 2; // how much harder it can push than it normally needs to

/** Turns of the red hand per second. */
export const clockSpeed = (c) => Math.min(1, MOTOR / Math.hypot(1, (MOTOR * TIP) / c));

/** f(r) for a wall of this thickness. */
export function shape(r, wall) {
  const u = Math.min(1, Math.max(0, (CORE + wall - r) / wall));
  return u * u * u * (10 - 15 * u + 6 * u * u);
}

/** How f changes with r. */
export function shapeSlope(r, wall) {
  const u = Math.min(1, Math.max(0, (CORE + wall - r) / wall));
  return (-30 * u * u * (1 - u) * (1 - u)) / wall;
}

/**
 * What free fall does to the proper velocity w relative to space, for somebody at q from the middle
 * of the bubble while that moves by `moved`. It's the same as for light: dw/dt = -v w.x grad f.
 */
export function pushByWall(w, q, moved, wall) {
  const r = Math.hypot(...q);
  const slope = r > 0 ? (moved * shapeSlope(r, wall)) / r : 0;
  if (slope === 0) return;
  const before = w[0];
  w[0] *= Math.exp(-slope * q[0]);
  const between = (before + w[0]) / 2;
  w[1] -= slope * q[1] * between;
  w[2] -= slope * q[2] * between;
}

/** Distance covered while speeding up, as a share of (top speed * duration), for u from 0 to 1. */
const easeDistance = (u) => u * u * u - (u * u * u * u) / 2;
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

/** One way from stop to stop: times in s, distances in m, speed in m/s and negative towards -x. */
export class Trip {
  constructor({ start, from, to, speed, ramp, gangway = GANGWAY_TIME }) {
    this.gangway = gangway; // s to pull it in before the start, and to put it out after the end
    this.start = start;
    this.from = from;
    this.to = to;
    this.speed = Math.sign(to - from) * speed;
    this.ramp = Math.min(ramp, (2 * MOST_RAMPING * Math.abs(to - from)) / speed);
    this.cruise = Math.abs(to - from) / speed - this.ramp;
  }

  get end() {
    return this.start + 2 * this.ramp + this.cruise;
  }

  position(t) {
    const { ramp } = this;
    const speedingUp = easeDistance(clamp((t - this.start) / ramp, 0, 1));
    const slowingDown = 0.5 - easeDistance(clamp((this.end - t) / ramp, 0, 1));
    return this.from + this.speed * (ramp * (speedingUp + slowingDown) + clamp(t - this.start - ramp, 0, this.cruise));
  }

  velocity(t) {
    const u = clamp(Math.min(t - this.start, this.end - t) / this.ramp, 0, 1);
    return this.speed * u * u * (3 - 2 * u);
  }
}

export class Drive {
  constructor(at = -STOP) {
    this.time = 0; // s, the same for the street and for the ship
    this.turns = 0; // of the red hands
    this.trips = []; // newest first
    this.at = at; // before the oldest trip
  }

  get position() {
    return this.trips[0]?.position(this.time) ?? this.at;
  }

  get velocity() {
    return this.trips[0]?.velocity(this.time) ?? 0;
  }

  /** From when the gangway is pulled in until the ship stops. */
  get travelling() {
    return this.trips.length > 0 && this.time < this.trips[0].end;
  }

  /** Set off to the other end, as soon as the gangway is in. Speeds in m/s. */
  go(speed, c, ramp = RAMP) {
    if (this.travelling) return;
    const gangway = Math.max(GANGWAY_TIME, (2 * (GANGWAY.far - GANGWAY.near)) / c);
    const [last] = this.trips;
    const start = Math.max(this.time, last ? last.end + last.gangway : 0) + gangway;
    const from = last?.to ?? this.at;
    this.trips.unshift(new Trip({ start, from, to: -from, speed, ramp, gangway }));
    if (this.trips.length > MOST_TRIPS) this.at = this.trips.pop().to;
  }

  /** How far out the gangway is on this side (-1 or 1) at some time, from 0 to 1. */
  gangwayAt(side, time = this.time) {
    const k = this.trips.findIndex(({ start }) => start < time);
    const last = this.trips[k];
    const next = this.trips[k < 0 ? this.trips.length - 1 : k - 1];
    if (Math.sign(last?.to ?? this.at) !== side) return 0;
    const out = last ? (time - last.end) / last.gangway : 1;
    return clamp(next ? Math.min(out, (next.start - time) / next.gangway) : out, 0, 1);
  }

  /** For how long the ship will surely not move by more than this many metres. */
  calm(distance) {
    const [trip] = this.trips;
    return this.travelling ? Math.max(0, trip.start - this.time) + distance / Math.abs(trip.speed) : Infinity;
  }

  update(dt, c) {
    this.time += dt;
    this.turns += clockSpeed(c) * dt;
  }
}
