// All GLSL lives here. Each pixel follows one light ray backwards from the camera, until it hits
// something or gets out to the sky. Units are metres, and time is in metres of light travel, so c
// never appears. The camera is at time 0, and everything we see happened at a negative time.
//
// In the bubble, the metric in drive.js makes the frequency per time on the street w = |p| + v f p.x,
// with p the wave vector. Hamilton's equations then give
//   x' = p / |p| + v f (1, 0, 0)     p' = -v p.x grad f
// so light simply gets carried along by space, and |p| is the frequency for
// observers who go along with space. This holds
// for any v(t), so speeding up and slowing down need nothing extra.
//
// Don't write -sign(x) inside a vec3(): that crashes the compiler Chrome uses on Windows.

import { CORE, GANGWAY, HEIGHT, MOST_TRIPS, STOP } from './drive.js';
import {
  CLOCK, DECK, DIALS, LEAVES, LETTER_A, LETTER_B, MATERIAL_ID, RAIL, RAMP_DOWN, RAMP_UP, RINGS, STREET,
  WINDOWS, packScene,
} from './scene.js';
import { FIRST, ROWS, STEP, WIDTH } from './shockwave.js';
import { EMITTER_ROW, OCTAVES, PER_MATERIAL, PER_OCTAVE } from './spectrum.js';
import { MOST_WAVES, REACH } from './waves.js';

const float = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const SCENE = packScene();

export const STEPS = 1200; // most rounds per pixel. Few need more than 200, but light can go along inside a thin wall for long
export const SUN_DIRECTION = [-0.25, 0.85, 0.4];

const defines = [
  ...Object.entries(MATERIAL_ID).map(([name, id]) => `#define M_${name.toUpperCase()} ${id}`),
  ...Object.entries(EMITTER_ROW).map(([name, row]) => `#define E_${name.toUpperCase()} ${row}`),
].join('\n');

const motion = /* glsl */ `
uniform float uWall; // thickness of the bubble's wall
uniform int uTripCount;
uniform vec4 uTrips[${MOST_TRIPS}]; // newest first: start, ramp, cruise, speed
uniform vec3 uEnds[${MOST_TRIPS}]; // from, to, and how long moving the gangway takes
uniform float uAt; // where the ship was before all of them

// x of the middle of the bubble, its speed, for how long before this the formula was the same, and
// whether the speed was constant for that long
struct Motion { float x; float v; float left; bool steady; };

float easeDistance(float u) { return u * u * u * (1.0 - 0.5 * u); }

float speedAt(float time, int k) {
  if (k >= uTripCount) return 0.0;
  vec4 trip = uTrips[k];
  float since = time - trip.x, rest = 2.0 * trip.y + trip.z - since;
  float u = clamp(min(since, rest) / trip.y, 0.0, 1.0);
  return trip.w * u * u * (3.0 - 2.0 * u);
}

/** k is the last trip that started before this time. */
Motion findMotion(float time, int k) {
  if (k >= uTripCount) return Motion(uAt, 0.0, 1e9, true);
  vec4 trip = uTrips[k];
  float since = time - trip.x, rest = 2.0 * trip.y + trip.z - since;
  if (rest <= 0.0) return Motion(uEnds[k].y, 0.0, -rest, true);
  float gone = trip.y * (0.5 + easeDistance(clamp(since / trip.y, 0.0, 1.0)) - easeDistance(clamp(rest / trip.y, 0.0, 1.0)))
    + clamp(since - trip.y, 0.0, trip.z);
  bool slowing = since > trip.y + trip.z, steady = !slowing && since > trip.y;
  float left = since - (slowing ? trip.y + trip.z : steady ? trip.y : 0.0);
  return Motion(uEnds[k].x + trip.w * gone, speedAt(time, k), left, steady);
}

/** f in the wall, and its slope. */
vec2 shapeAt(float r) {
  float u = clamp((${float(CORE)} + uWall - r) / uWall, 0.0, 1.0);
  return vec2(u * u * u * (10.0 - 15.0 * u + 6.0 * u * u), -30.0 * u * u * (1.0 - u) * (1.0 - u) / uWall);
}

/** Hamilton's equations, for q relative to the moving middle of the bubble. */
void slopes(vec3 q, vec3 p, float v, out vec3 dq, out vec3 dp) {
  float r = length(q);
  vec2 f = shapeAt(r);
  dq = normalize(p) + vec3(v * (f.x - 1.0), 0.0, 0.0);
  dp = -v * p.x * f.y / r * q;
}
`;

const things = /* glsl */ `
uniform highp sampler2D uBoxes, uGroups;

const int SKY = -1, GROUND = -2, FLOOR = -3, EDGE = -4, RAILING = -5, RING = -6, BRIDGE = -7; // from 0 on: boxes

bool isRamp(float kind) { return kind == ${float(RAMP_UP)} || kind == ${float(RAMP_DOWN)}; }

/** Upwards from the slope of a ramp, not of length 1. */
vec3 rampNormal(vec3 size, float kind) { return vec3(kind == ${float(RAMP_UP)} ? -size.y : size.y, size.x, 0.0); }

void testBox(vec3 o, vec3 d, int i, inout float t, inout int id) {
  vec4 low = texelFetch(uBoxes, ivec2(0, i), 0), high = texelFetch(uBoxes, ivec2(1, i), 0);
  if (high.w == ${float(LEAVES)}) {
    vec3 q = o - 0.5 * (low.xyz + high.xyz);
    float radius = 0.5 * (high.x - low.x), a = dot(d, d), b = dot(q, d), e = b * b - a * (dot(q, q) - radius * radius);
    float s = (-b - sqrt(max(e, 0.0))) / a;
    if (e > 0.0 && s > 1e-4 && s < t) { t = s; id = i; }
    return;
  }
  vec3 a = (low.xyz - o) / d, b = (high.xyz - o) / d;
  vec3 near = min(a, b), far = max(a, b);
  float s = max(max(near.x, near.y), near.z), e = min(min(far.x, far.y), far.z);
  if (isRamp(high.w)) {
    // Only the part below the slope
    vec3 n = rampNormal(high.xyz - low.xyz, high.w);
    float above = dot(n, o - vec3(n.x < 0.0 ? low.x : high.x, low.y, 0.0)), rise = dot(n, d);
    if (rise < 0.0) s = max(s, -above / rise);
    else if (above > 0.0) return;
    else e = min(e, -above / max(rise, 1e-9));
  }
  if (s > 1e-4 && s < t && s <= e) { t = s; id = i; }
}

/** How far out the gangway on this side is, from 0 to 1. */
float bridgeAt(float time, float side) {
  int k = 0;
  while (k < uTripCount && time <= uTrips[k].x) k++;
  float at = k < uTripCount ? uEnds[k].y : uAt, there = 1.0;
  if (at * side < 0.0) return 0.0;
  if (k < uTripCount) there = (time - uTrips[k].x - 2.0 * uTrips[k].y - uTrips[k].z) / uEnds[k].z;
  if (k > 0) there = min(there, (uTrips[k - 1].x - time) / uEnds[k - 1].z);
  return clamp(there, 0.0, 1.0);
}

/** How fast it moves then along z, in units of c. */
float bridgeSpeed(float time, float side) {
  return ${float(GANGWAY.near - GANGWAY.far)} * (bridgeAt(time + 0.01, side) - bridgeAt(time - 0.01, side)) / 0.02;
}

/** The gangways, whose ends move. Coordinates are those of the street, and time is that at o. */
void testBridges(vec3 o, vec3 d, float time, inout float t, inout int id) {
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    vec3 a = (vec3(side * ${float(STOP)} - ${float(GANGWAY.halfWidth)}, ${float(GANGWAY.low)}, ${float(GANGWAY.near)}) - o) / d;
    vec3 b = (vec3(side * ${float(STOP)} + ${float(GANGWAY.halfWidth)}, ${float(GANGWAY.top)}, ${float(GANGWAY.far)}) - o) / d;
    vec3 near = min(a, b), far = max(a, b);
    float s = max(max(near.x, near.y), max(near.z, 0.0)), e = min(min(far.x, far.y), far.z);
    if (s >= e || s >= t) continue;
    // Is this on the gangway, or still in front of its end?
    #define BEFORE(s) (o.z + (s) * d.z < mix(${float(GANGWAY.far)}, ${float(GANGWAY.near)}, bridgeAt(time - (s), side)) - 1e-4)
    if (BEFORE(s)) {
      if (BEFORE(e)) continue;
      for (int k = 0; k < 14; k++) {
        float middle = 0.5 * (s + e);
        if (BEFORE(middle)) s = middle;
        else e = middle;
      }
      s = e;
    }
    if (s > 1e-4 && s < t) { t = s; id = BRIDGE; }
  }
}

/** The first thing on the street within t. */
void testStreet(vec3 o, vec3 d, float time, inout float t, inout int id) {
  float down = -o.y / d.y;
  if (down > 1e-4 && down < t) { t = down; id = GROUND; }
  for (int g = 0; g < ${SCENE.groupCount}; g++) {
    vec4 low = texelFetch(uGroups, ivec2(0, g), 0), high = texelFetch(uGroups, ivec2(1, g), 0);
    vec3 a = (low.xyz - o) / d, b = (high.xyz - o) / d;
    vec3 near = min(a, b), far = max(a, b);
    float s = max(max(near.x, near.y), near.z), e = min(min(far.x, far.y), far.z);
    if (s > e || e < 0.0 || s > t) continue;
    for (int i = int(low.w); i < int(high.w); i++) testBox(o, d, i, t, id);
  }
  testBridges(o, d, time, t, id);
}

bool isRailing(vec3 q) {
  float y = q.y - ${float(DECK.y)};
  if (y < 0.0 || y > ${float(RAIL.height)} || (q.z > 0.0 && abs(q.x) < ${float(RAIL.gate)})) return false;
  float post = abs(fract(atan(q.z, q.x) * ${8 / (2 * Math.PI)} + 0.5) - 0.5);
  return y > ${float(RAIL.height - 0.04)} || abs(y - ${float(RAIL.height / 2)}) < 0.012 || post < 0.018;
}

/** The first part of the ship within t. */
void testShip(vec3 o, vec3 d, inout float t, inout int id) {
  for (int i = ${SCENE.street}; i < ${SCENE.boxes.length}; i++) testBox(o, d, i, t, id);
  for (int i = 0; i < 2; i++) {
    float s = (${float(DECK.y)} - (i == 0 ? 0.0 : ${float(DECK.thickness)}) - o.y) / d.y;
    if (s > 1e-4 && s < t && length(o.xz + s * d.xz) < ${float(DECK.radius)}) { t = s; id = FLOOR; }
  }
  // Around the vertical axis: the edge of the deck and the railing. Around the axis along x: the rings
  for (int i = 0; i < 3; i++) {
    vec2 p = i < 2 ? o.xz : o.yz, e = i < 2 ? d.xz : d.yz;
    float radius = i == 0 ? ${float(DECK.radius)} : i == 1 ? ${float(RAIL.radius)} : ${float(RINGS.radius)};
    float a = dot(e, e), b = dot(p, e), k = b * b - a * (dot(p, p) - radius * radius);
    if (k <= 0.0 || a < 1e-9) continue;
    for (int side = 0; side < 2; side++) {
      float s = (-b + (side == 0 ? -1.0 : 1.0) * sqrt(k)) / a;
      if (s < 1e-4 || s > t) continue;
      vec3 q = o + s * d;
      bool there = i == 0 ? abs(q.y - ${float(DECK.y - DECK.thickness / 2)}) < ${float(DECK.thickness / 2)}
        : i == 1 ? isRailing(q) : abs(abs(q.x) - ${float(RINGS.x)}) < ${float(RINGS.halfWidth)};
      if (there) { t = s; id = i == 0 ? EDGE : i == 1 ? RAILING : RING; }
    }
  }
}

/** Points out of the surface at place, towards where we are if we look in direction d. */
vec3 normalAt(int id, vec3 place, vec3 d) {
  if (id == GROUND) return vec3(0.0, 1.0, 0.0);
  if (id == FLOOR) return vec3(0.0, d.y < 0.0 ? 1.0 : -1.0, 0.0);
  if (id == BRIDGE) {
    if (place.y > ${float(GANGWAY.top - 0.001)}) return vec3(0.0, 1.0, 0.0);
    if (place.y < ${float(GANGWAY.low + 0.001)}) return vec3(0.0, -1.0, 0.0);
    if (abs(abs(place.x) - ${float(STOP)}) < ${float(GANGWAY.halfWidth - 0.001)}) return vec3(0.0, 0.0, -1.0);
    return vec3(d.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0);
  }
  if (id < SKY) {
    vec3 n = normalize(id == RING ? vec3(0.0, place.yz) : vec3(place.x, 0.0, place.z));
    return dot(n, d) > 0.0 ? -n : n;
  }
  vec4 low = texelFetch(uBoxes, ivec2(0, id), 0), high = texelFetch(uBoxes, ivec2(1, id), 0);
  vec3 from = (2.0 * place - low.xyz - high.xyz) / (high.xyz - low.xyz), size = abs(from);
  if (high.w == ${float(LEAVES)}) return normalize(from);
  if (isRamp(high.w) && abs(from.y - (high.w == ${float(RAMP_UP)} ? from.x : -from.x)) < 1e-3) return normalize(rampNormal(high.xyz - low.xyz, high.w));
  return step(vec3(max(max(size.x, size.y), size.z)), size) * mix(vec3(-1.0), vec3(1.0), greaterThan(from, vec3(0.0)));
}
`;

const shading = /* glsl */ `
${defines}
uniform sampler2D uSpectra; // see spectrum.js: color by row and log2 of the Doppler factor
uniform bool uDoppler, uBeaming;
uniform vec2 uClock; // turns of the red hand until now, and per metre of light travel

const vec3 SUN = normalize(vec3(${SUN_DIRECTION.map(float).join(', ')}));
const float TAU = 6.28318530718;

// The current pixel's light, set by startPixel()
float gSun, gSky, gWave, gColumn, gGain;

void setDoppler(float D) {
  float column = (log2(uDoppler ? D : 1.0) + ${OCTAVES}.0) * ${PER_OCTAVE}.0;
  gColumn = clamp(column, 0.0, ${2 * OCTAVES * PER_OCTAVE - 1}.99);
  // The lookup keeps each spectrum's total power; beaming is the rest
  gGain = uBeaming ? D * D * D * D : 1.0;
}

void startPixel(float D, vec3 n, float sun, float wave) {
  gSun = sun;
  gWave = wave;
  gSky = 0.75 + 0.25 * n.y;
  setDoppler(D);
}

vec3 spectrum(int row) {
  int column = int(gColumn);
  return mix(texelFetch(uSpectra, ivec2(column, row), 0).rgb,
             texelFetch(uSpectra, ivec2(column + 1, row), 0).rgb, fract(gColumn));
}

// Color of a material in the current light. Light adds up, so mixing these is exact.
vec3 look(int material) {
  int row = ${PER_MATERIAL} * material;
  vec3 color = gSun * spectrum(row) + gSky * spectrum(row + 1) + spectrum(row + 2);
  return gWave > 0.0 ? color + gWave * spectrum(row + 3) : color;
}

/** How much of the pixel, which is w wide, is in the part of every period of 1 that is between low and high. */
float stripes(float x, float w, float low, float high) {
  w = max(w, 1e-4);
  float a = x - 0.5 * w, b = x + 0.5 * w;
  return ((floor(b) - floor(a)) * (high - low) + clamp(fract(b) - low, 0.0, high - low) - clamp(fract(a) - low, 0.0, high - low)) / w;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float segment(vec2 p, vec2 a, vec2 b) {
  return length(p - a - clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0) * (b - a));
}

/** Outline of a box that is only rounded to the right. */
float bowl(vec2 p, vec2 size) {
  float radius = p.x > 0.0 ? size.y : 0.0;
  vec2 q = abs(p) - size + radius;
  return abs(min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius);
}

/** How much of the pixel is covered by an A or B between -1 and 1. */
float letter(vec2 p, bool isB, float w) {
  float away = isB ? min(bowl(p - vec2(-0.06, 0.38), vec2(0.42, 0.38)), bowl(p - vec2(0.0, -0.38), vec2(0.48, 0.38)))
    : min(segment(vec2(abs(p.x), p.y), vec2(0.0, 0.76), vec2(0.55, -0.76)), segment(p, vec2(-0.34, -0.22), vec2(0.34, -0.22)));
  w = max(w, 1e-4);
  return 1.0 - smoothstep(0.12 - 0.5 * w, 0.12 + 0.5 * w, away);
}

vec3 groundColor(vec2 p, vec2 w) {
  float checker = (2.0 * stripes(0.5 * p.x, 0.5 * w.x, 0.0, 0.5) - 1.0) * (2.0 * stripes(0.5 * p.y, 0.5 * w.y, 0.0, 0.5) - 1.0);
  bool grass = abs(p.y) > ${float(STREET.half)} || abs(p.x) > ${float(STREET.length)};
  vec3 color = look(M_PAVING) * (1.0 + 0.25 * checker);
  // A line across every 10 m, and the letters below the ship
  color = mix(color, look(M_YELLOWPAINT), stripes(0.1 * p.x + 0.01, 0.1 * w.x, 0.0, 0.02));
  bool atA = p.x < 0.0;
  vec2 q = atA ? vec2(p.y, p.x + ${float(STOP)}) : vec2(-p.y, ${float(STOP)} - p.x);
  color = mix(color, look(M_BLACKPAINT), letter(q / 2.6, !atA, length(w) / 2.6));
  return grass ? look(M_GRASS) * (1.0 + 0.1 * checker) : color;
}

/** Windows in a wall. p is along it and up, m is the size of the pixel. */
vec3 wallColor(vec2 p, vec2 w, int material) {
  vec2 size = vec2(2.3, 2.8);
  p /= size;
  w /= size;
  float frame = stripes(p.x, w.x, 0.24, 0.76) * stripes(p.y, w.y, 0.3, 0.8);
  float pane = (stripes(p.x, w.x, 0.27, 0.49) + stripes(p.x, w.x, 0.51, 0.73)) * stripes(p.y, w.y, 0.33, 0.77);
  return mix(mix(look(material), look(M_WHITEPAINT), frame), look(M_GLASS), pane);
}

// The clocks are those of Lightspeed: a long red hand that goes around once per second, and a short
// black one that moves on by one mark each time.

/** Moving sideways makes a hand narrower. squash is by how much at p, which is in units of the dial's radius. */
float hand(vec2 p, float turns, float len, float halfWidth, float squash, float aa) {
  vec2 direction = vec2(sin(TAU * turns), cos(TAU * turns));
  float along = dot(p, direction);
  vec2 offset = vec2(along - clamp(along, -0.12, len), dot(p, vec2(direction.y, -direction.x)));
  float away = length(offset / vec2(1.0, squash));
  // Share of the pixel that is covered, also right if the hand is thinner than a pixel
  aa *= max(1.0, length(offset / vec2(1.0, squash * squash)) / max(away, 1e-6));
  return clamp((min(away + aa, halfWidth) - max(away - aa, -halfWidth)) / (2.0 * aa), 0.0, 1.0);
}

// How the light changes if it comes from a hand that turns on the dial
struct Dial {
  float D; // Doppler factor of the dial itself
  vec3 d; // direction the dial is seen in
  vec3 right;
  float spin; // speed of the red hand in units of c, at the edge of the dial
};

/** Paints a hand over the color so far. It turns this many times slower than the red hand. */
vec3 addHand(vec3 color, int material, vec2 p, float turns, float len, float halfWidth, float slower, Dial dial, float aa) {
  vec2 v = dial.spin / slower * vec2(p.y, -p.x);
  v *= min(1.0, 0.9999 / max(length(v), 1e-6)); // only past the tip
  float shrink = sqrt(1.0 - dot(v, v));
  float cover = hand(p, turns / slower, len, halfWidth, shrink, aa);
  float gain = gGain;
  setDoppler(dial.D * shrink / (1.0 + dot(v.x * dial.right + vec3(0.0, v.y, 0.0), dial.d)));
  vec3 paint = look(material) * (gGain / gain); // the dial's gain comes at the end
  setDoppler(dial.D);
  return mix(color, paint, cover);
}

vec3 clockColor(vec2 p, float w, float turns, Dial dial) {
  float aa = max(0.5 * w, 1e-4);
  float r = length(p);
  float ink = smoothstep(0.88 - aa, 0.88 + aa, r);
  float tick = abs(fract(atan(p.x, p.y) / TAU * 12.0 + 0.5) - 0.5) / 12.0 * TAU * r;
  ink = max(ink, (1.0 - smoothstep(0.03 - aa, 0.03 + aa, tick)) * step(0.72, r));
  vec3 color = mix(look(M_CLOCKFACE), look(M_BLACKPAINT), ink);
  color = addHand(color, M_BLACKPAINT, p, turns, 0.48, 0.06, 12.0, dial, aa);
  color = addHand(color, M_REDPAINT, p, turns, 0.78, 0.035, 1.0, dial, aa);
  return r > 0.95 ? look(M_STONE) : color;
}

vec3 skyColor(vec3 d) {
  float angle = atan(d.z, d.x);
  float far = 0.1 + 0.03 * sin(3.0 * angle + 1.0) + 0.018 * sin(7.0 * angle) + 0.006 * sin(19.0 * angle);
  float close = 0.05 + 0.02 * sin(4.0 * angle + 2.0) + 0.012 * sin(9.0 * angle + 1.0) + 0.004 * sin(31.0 * angle);
  vec3 color = mix(spectrum(E_HORIZON), spectrum(E_ZENITH), pow(max(d.y, 0.0), 0.55));
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.12) * 1.3;
    float cover = 0.55 * noise(p + 3.0) + 0.28 * noise(2.1 * p) + 0.17 * noise(4.3 * p + 9.0);
    color = mix(color, 0.55 * spectrum(E_SUNGLOW) + 0.45 * spectrum(E_HORIZON), 0.6 * smoothstep(0.5, 0.85, cover) * smoothstep(0.02, 0.2, d.y));
  }
  if (d.y < far) color = mix(look(M_LEAVES), spectrum(E_HORIZON), 0.6);
  if (d.y < close) color = mix(look(M_HILLS), spectrum(E_HORIZON), 0.3);
  float sun = dot(d, SUN);
  return color + smoothstep(0.9998, 0.99985, sun) * spectrum(E_SUNDISC) + 0.25 * pow(max(sun, 0.0), 200.0) * spectrum(E_SUNGLOW);
}

/**
 * Eyes scatter a bit of the light that gets into them, which makes a glare around everything bright:
 * how much of it there is this far from a point, in degrees (CIE 146:2002). There is no need for a blur
 * over the whole picture, as nothing else is that bright.
 */
float glare(float angle) {
  float a = sqrt(angle * angle + 1.0); // right in the middle it's white anyway
  return 10.0 / (a * a * a) + 5.0 / (a * a);
}

const vec3 LUMINANCE = vec3(0.2126, 0.7152, 0.0722);

vec3 display(vec3 color) {
  // Pure spectral colors are outside what a screen can show: fade them until they fit
  float grey = max(dot(color, LUMINANCE), 0.0);
  float low = min(color.r, min(color.g, color.b));
  if (low < 0.0) color = max(mix(vec3(grey), color, grey / max(grey - low, 1e-30)), 0.0);

  // Leave normal brightness alone and ease the rest towards white (Khronos PBR Neutral)
  float peak = max(color.r, max(color.g, color.b));
  const float start = 0.76;
  if (peak > start) {
    float room = 1.0 - start;
    float squeezed = 1.0 - room * room / (peak + room - start);
    color = mix(color * (squeezed / peak), vec3(squeezed), 1.0 - 1.0 / (0.15 * (peak - squeezed) + 1.0));
  }
  return mix(12.92 * color, 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color));
}
`;

// See shockwave.js
const shockwave = /* glsl */ `
uniform highp sampler2D uWaves; // a map for each of the last trips
uniform int uWaveCount;
uniform vec2 uWaveTrips[${MOST_WAVES}]; // when it started, and 1 or -1 for its direction
uniform float uMemory; // for how long a flash stays visible
uniform vec3 uFlashFrom, uFlash; // the one in our eyes: where we see it, and its strength

/** Time, light and direction of a wave at this x and distance from the path. Light is 0 where it doesn't get. */
vec4 waveAt(int i, vec2 place) {
  vec2 at = (place - vec2(${float(FIRST)}, 0.0)) / ${float(STEP)};
  if (at.x < 0.0 || at.x >= ${float(WIDTH - 1)} || at.y >= ${float(ROWS - 1)}) return vec4(0.0);
  ivec2 low = ivec2(at), first = ivec2(0, i * ${ROWS});
  vec2 share = at - vec2(low);
  vec4 a = texelFetch(uWaves, first + low, 0), b = texelFetch(uWaves, first + low + ivec2(1, 0), 0);
  vec4 c = texelFetch(uWaves, first + low + ivec2(0, 1), 0), e = texelFetch(uWaves, first + low + ivec2(1, 1), 0);
  if (min(min(a.y, b.y), min(c.y, e.y)) <= 0.0) return vec4(0.0);
  return mix(mix(a, b, share.x), mix(c, e, share.x), share.y);
}

/** How much light the last waves bring to something on the street, that we see at this time and Doppler factor. */
float waveLight(vec3 place, vec3 normal, float time, float D) {
  float sum = 0.0;
  for (int i = 0; i < uWaveCount; i++) {
    float side = uWaveTrips[i].y, away = length(vec2(place.y - ${float(HEIGHT)}, place.z));
    vec4 wave = waveAt(i, vec2(side * place.x, away));
    float since = time - uWaveTrips[i].x - wave.x, lasts = D * uMemory;
    if (wave.y <= 0.0 || since < 0.0 || since > 10.0 * lasts) continue;
    vec3 way = normalize(vec3(side * wave.z, wave.w / max(away, 1e-3) * vec2(place.y - ${float(HEIGHT)}, place.z)));
    float facing = -dot(normal, way);
    if (facing <= 0.0) continue;
    // Is something in between? Not where the ship itself came along
    float t = (away - ${float(REACH)}) / max(wave.w, 1e-3);
    int id = SKY;
    if (t > 0.0) testStreet(place + 0.01 * normal, -way, time, t, id);
    if (id == SKY) sum += facing * wave.y / (${float(Math.PI)} * lasts) * exp(-since / lasts);
  }
  return sum;
}
`;

export const fullscreenVertex = /* glsl */ `
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// With CHECK: 1 for where each ray ends (or its direction, if that is the sky) and on what, 2 for
// its Doppler factor and time, and how many rounds it took
export const traceFragment = /* glsl */ `
precision highp float;
precision highp int;
out vec4 result;

uniform vec2 uSize;
uniform float uZoom; // tangent of half the field of view, along the longer side
uniform mat3 uView; // right, up and backward
uniform bool uAboard; // is uCamera relative to the middle of the bubble?
uniform vec3 uCamera;
uniform vec3 uBeta; // the camera's velocity relative to its surroundings, in units of c
const int STEPS = ${STEPS};
const float FAR = 1500.0; // m, everything beyond is sky
const float DARKEST = 512.0; // give up on light that is redshifted by more than this
${motion}
${things}
${shading}
${shockwave}

void main() {
  vec2 screen = (2.0 * gl_FragCoord.xy - uSize) / max(uSize.x, uSize.y) * uZoom;
  vec3 seen = uView * normalize(vec3(screen, -1.0));
  // From the frame of the camera to that of its surroundings
  float gamma = 1.0 / sqrt(1.0 - dot(uBeta, uBeta));
  vec3 d = normalize(seen + (gamma * gamma / (gamma + 1.0) * dot(uBeta, seen) - gamma) * uBeta);
  float shift = gamma * (1.0 + dot(uBeta, d)); // Doppler factor of the camera's own motion

  vec3 p = -d; // light goes the other way than we look
  float time = 0.0;
  int k = 0;
  // x is the place on the street, and q the one relative to the middle of the bubble. Only one is up to date.
  vec3 middle = vec3(findMotion(time, k).x, ${float(HEIGHT)}, 0.0);
  vec3 x = uAboard ? uCamera + middle : uCamera, q = uAboard ? uCamera : uCamera - middle;
  bool outside = !uAboard, fresh = !uAboard, dark = false;
  bool toSun = false; // after finding something, go on from there to see if the sun shines on it
  float limit = FAR; // how far the current straight line can go
  int id = SKY, found = SKY; // what is at its end, and what we see
  bool onShip = false;
  float sunlit = 1.0, D = 1.0, when = 0.0; // Doppler factor of what we see, and when its light left
  vec3 place = vec3(0.0), normal = vec3(0.0, 1.0, 0.0), sight = d; // where it was seen, relative to its surroundings
  int rounds = 0;

  for (int i = 0; i < STEPS; i++) {
    if (!toSun) rounds = i;
    if (k < uTripCount && time <= uTrips[k].x) k++;
    Motion m = findMotion(time, k);
    middle.x = m.x;
    if (outside) q = x - middle;
    float r = length(q);
    bool bend = !toSun; // sunlight ignores the bubble
    bool wall = bend && (m.v != 0.0 || !m.steady); // while it's parked, all of space is flat
    float speed = k < uTripCount ? abs(uTrips[k].w) : 0.0;
    d = -normalize(p);
    int hit = SKY;

    if (!(r < ${float(CORE)} || (wall && r < ${float(CORE)} + uWall))) {
      // Straight on, through flat space
      if (!outside) {
        outside = fresh = true;
        x = q + middle;
        limit = FAR;
        id = SKY;
      }
      if (fresh) {
        fresh = false;
        if (toSun) limit = 40.0; // nothing that is higher has a shadow
        testStreet(x, d, time, limit, id);
        if (toSun && id != SKY) { sunlit = 0.0; break; }
      }
      float ball = wall ? ${float(CORE)} + uWall : ${float(CORE)};
      float s;
      if (m.steady) {
        // When does it meet the ball, which moves evenly?
        vec3 w = d + vec3(m.v, 0.0, 0.0);
        float a = dot(w, w), b = dot(q, w), e = b * b - a * (r * r - ball * ball);
        s = e > 0.0 && b < 0.0 ? max((-b - sqrt(e)) / a, 0.0) + 1e-3 : 1e9;
      } else s = max((r - ball) / (1.0 + speed), 0.04);
      s = min(s, m.left + 1e-3);
      if (limit <= s) {
        if (toSun) break;
        time -= limit;
        found = hit = id;
        place = id == SKY ? d : x + limit * d;
        if (id == SKY) break;
      } else {
        x += s * d;
        time -= s;
        limit -= s;
      }
    } else if (r < ${float(CORE)}) {
      // Around the ship, space is flat and moves along
      outside = false;
      vec3 w = bend ? d : d + vec3(m.v, 0.0, 0.0);
      float a = dot(w, w), b = dot(q, w);
      float s = (-b + sqrt(max(b * b - a * (r * r - ${float(CORE ** 2)}), 0.0))) / a + 1e-4;
      if (!bend && !m.steady) s = min(s, 0.2);
      if (!bend) s = min(s, m.left + 1e-3);
      float t = s;
      testShip(q, w, t, hit);
      if (m.v == 0.0 && m.steady) testBridges(q + middle, d, time, t, hit);
      if (hit != SKY) {
        if (toSun) { sunlit = 0.0; break; }
        found = hit;
        onShip = hit != BRIDGE;
        place = q + t * w;
        if (!onShip) place += middle;
        time -= t;
      } else {
        q += s * w;
        time -= s;
      }
    } else {
      // Through the wall, with Runge-Kutta
      outside = false;
      float h = uWall / (12.0 * (1.0 + abs(m.v)));
      vec3 q1, q2, q3, q4, p1, p2, p3, p4;
      float half_ = speedAt(time - 0.5 * h, k);
      slopes(q, p, m.v, q1, p1);
      slopes(q - 0.5 * h * q1, p - 0.5 * h * p1, half_, q2, p2);
      slopes(q - 0.5 * h * q2, p - 0.5 * h * p2, half_, q3, p3);
      slopes(q - h * q3, p - h * p3, speedAt(time - h, k), q4, p4);
      q -= h / 6.0 * (q1 + 2.0 * q2 + 2.0 * q3 + q4);
      p -= h / 6.0 * (p1 + 2.0 * p2 + 2.0 * p3 + p4);
      time -= h;
      if (dot(p, p) > DARKEST * DARKEST) { dark = true; break; }
    }

    if (hit != SKY) {
      D = shift / length(p);
      when = time;
      sight = d;
      if (hit == BRIDGE) {
        // It slides as one piece, so its own motion shifts its light too
        float speed = bridgeSpeed(time, place.x);
        D *= sqrt(1.0 - min(speed * speed, 0.9)) / (1.0 + speed * d.z);
      }
      normal = normalAt(hit, place, d);
      if (onShip) break;
      if (dot(normal, SUN) <= 0.0) { sunlit = 0.0; break; }
      toSun = outside = fresh = true;
      id = SKY;
      x = place + 0.01 * normal;
      p = vec3(0.0) - SUN;
    }
    if (i == STEPS - 1 && !toSun) dark = true; // it never got anywhere
  }
  if (found == SKY) D = shift / length(p);

#if defined(CHECK)
  result = CHECK == 1 ? vec4(place, dark ? -10.0 : float(found) + (onShip ? 1000.0 : 0.0)) : vec4(D, when, float(rounds), sunlit);
#else
  // How far the neighboring pixels are, to smooth out what is too fine to show
  vec3 w = fwidth(place);
  bool onStreet = found != SKY && !onShip && !dark;
  startPixel(D, normal, max(dot(normal, SUN), 0.0) * sunlit, onStreet ? waveLight(place, normal, when, D) : 0.0);
  vec3 color;
  if (dark) color = vec3(0.0);
  else if (found == SKY) color = skyColor(place);
  else if (found == GROUND) color = groundColor(place.xz, w.xz);
  else if (found == FLOOR) color = look(M_STONE) * (length(place.xz) > 1.02 ? 0.35 : 1.0 - 0.3 * stripes(4.0 * place.z, 4.0 * w.z, 0.0, 0.1));
  else if (found == EDGE) color = look(M_SLATE);
  else if (found == RAILING) color = look(M_WHITEPAINT);
  else if (found == RING) color = look(M_YELLOWPAINT);
  else if (found == BRIDGE) color = look(M_WOOD);
  else {
    vec4 low = texelFetch(uBoxes, ivec2(0, found), 0), high = texelFetch(uBoxes, ivec2(1, found), 0);
    int material = int(low.w);
    vec2 up = abs(normal.x) > 0.5 ? place.zy : place.xy, size = abs(normal.x) > 0.5 ? w.zy : w.xy;
    bool upright = abs(normal.y) < 0.5;
    if (high.w == ${float(WINDOWS)} && upright) {
      up -= abs(normal.x) > 0.5 ? low.zy : low.xy;
      color = wallColor(up, size, material);
    } else if (high.w == ${float(CLOCK)} && upright) {
      vec3 at = place - 0.5 * (low.xyz + high.xyz);
      up = vec2(dot(at, cross(vec3(0.0, 1.0, 0.0), normal)), at.y);
      float radius = onShip ? ${float(DIALS.ship)} : ${float(DIALS.tower)};
      // The sides of the ship's clock are too narrow for a dial
      color = onShip && abs(normal.x) > 0.5 ? look(M_STONE) : clockColor(up / radius, max(size.x, size.y) / radius,
        uClock.x + when * uClock.y, Dial(D, sight, cross(vec3(0.0, 1.0, 0.0), normal), TAU * radius * uClock.y));
    } else if ((high.w == ${float(LETTER_A)} || high.w == ${float(LETTER_B)}) && abs(normal.x) > 0.5) {
      vec3 at = place - 0.5 * (low.xyz + high.xyz);
      vec2 on = vec2(dot(at, cross(vec3(0.0, 1.0, 0.0), normal)), at.y) / 4.3;
      color = mix(look(material), look(M_BLACKPAINT), letter(on, high.w == ${float(LETTER_B)}, max(size.x, size.y) / 4.3));
    } else if (high.w == ${float(LEAVES)}) color = look(material) * (0.55 + 0.9 * noise(5.0 * normal.xz + 7.0 * normal.yy + 3.0 * low.xz));
    else color = look(material);
  }
  color *= gGain;
  if (dark) color = vec3(0.0);
  if (uFlash.g > 0.0) color += uFlash * glare(degrees(2.0 * asin(min(0.5 * length(seen - uFlashFrom), 1.0))));
  color = display(color);
  result = vec4(color, 1.0);
#endif
}
`;
