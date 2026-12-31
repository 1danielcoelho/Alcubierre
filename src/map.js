// The little side view of the street at the top of the panel: A, B, the ship in its bubble, and you.
//
// The bubble would be tiny next to a street of 240 m, so it's as if a magnifying glass went along with
// the ship. Between there and the two ends, distances are squeezed to make up for it.

import { CORE, GANGWAY, HEIGHT, STOP } from './drive.js';
import { RAMP_FOOT, RAMP_TOP } from './scene.js';

const [WIDTH, GROUND] = [304, 62]; // px
const SCALE = 7; // px per m around the ship
const LOW = 2.5; // px per m for heights far away from it
const [LEFT, RIGHT] = [68, WIDTH - 68]; // where the ship stops
const NEAR = 8; // m from the ship that are drawn larger, enough for the ramps

const shipAt = (x) => LEFT + ((x + STOP) / (2 * STOP)) * (RIGHT - LEFT);

/** Where something at x along the street goes, in px, while the ship is at `ship`. */
export function placeOnMap(x, ship) {
  const middle = shipAt(ship);
  const away = x - ship;
  if (Math.abs(away) <= NEAR) return middle + SCALE * away;
  const side = Math.sign(away);
  const end = side < 0 ? 4 : WIDTH - 4;
  const start = middle + side * SCALE * NEAR;
  const share = Math.min(1, (Math.abs(away) - NEAR) / (30 + STOP - side * ship - NEAR));
  return start + share * (end - start);
}

/** The same for how high up it is. */
export function heightOnMap(height, x, ship) {
  const far = Math.min(1, Math.max(0, (Math.abs(x - ship) - NEAR) / 20));
  return GROUND - height * (SCALE + (LOW - SCALE) * far);
}

/** Outline of the ramps and the platform at x = `station`. */
function rampPath(station, ship) {
  const points = [[-RAMP_FOOT, 0], [-RAMP_TOP, GANGWAY.top], [RAMP_TOP, GANGWAY.top], [RAMP_FOOT, 0]];
  return `M${points.map(([x, y]) => `${placeOnMap(station + x, ship)} ${heightOnMap(y, station + x, ship)}`).join('L')}z`;
}

export class SideView {
  constructor(svg) {
    svg.setAttribute('viewBox', `0 0 ${WIDTH} 80`);
    const [y, core] = [GROUND - SCALE * HEIGHT, SCALE * CORE];
    svg.innerHTML = `
      <path d="M0 ${GROUND}H${WIDTH}" class="ground" />
      <text x="10" y="${y + 6}">A</text><text x="${WIDTH - 10}" y="${y + 6}">B</text>
      <path class="ramp" />
      <g class="ship">
        <circle cy="${y}" class="wall" />
        <circle cy="${y}" r="${core}" class="core" />
        <path d="M${-1.4 * SCALE} ${y + 1.65 * SCALE}h${2.8 * SCALE}" class="deck" />
        <path d="M${-SCALE} ${y - 13}v26M${SCALE} ${y - 13}v26" class="ring" />
      </g>
      <g class="you"><circle cy="-11" r="2.6" /><path d="M0 -8V-1.2" /><text>You</text></g>`;
    this.ramps = svg.querySelector('.ramp');
    this.wall = svg.querySelector('.wall');
    this.ship = svg.querySelector('.ship');
    this.you = svg.querySelector('.you');
  }

  /** `at` is where the player is along the street, and `height` that of their feet. */
  update({ ship, speed, wall, at, height }) {
    this.wall.setAttribute('r', SCALE * (CORE + wall / 2));
    this.wall.style.strokeWidth = SCALE * wall;
    // Space is flat while the ship is parked
    this.wall.style.opacity = speed ? 0.5 + 0.4 * Math.min(1, speed) : 0.3;
    this.ship.setAttribute('transform', `translate(${shipAt(ship)})`);
    this.ramps.setAttribute('d', rampPath(-STOP, ship) + rampPath(STOP, ship));
    const feet = heightOnMap(height, at, ship);
    this.you.setAttribute('transform', `translate(${placeOnMap(at, ship)} ${feet})`);
    // The label stays below the street
    this.you.lastElementChild.setAttribute('y', GROUND + 14 - feet);
  }
}
