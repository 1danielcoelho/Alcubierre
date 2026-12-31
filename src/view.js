// Everything three.js: the uniforms, and the one pass that makes up a frame.

import * as THREE from 'three';
import { MOST_TRIPS, clockSpeed } from './drive.js';
import { Resolution } from './resolution.js';
import { packScene } from './scene.js';
import { fullscreenVertex, traceFragment } from './shader.js';
import { ROWS, WIDTH } from './shockwave.js';
import { EMITTER_ROW, buildLookup, readLookup } from './spectrum.js';
import { MOST_WAVES, Waves, flashAt, memory } from './waves.js';

const MOST_PIXELS = 3840 * 2160;

const createTexture = (data, width, height) => {
  const texture = new THREE.DataTexture(Float32Array.from(data), width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
};

export class View {
  /** `check` draws numbers instead of colors, see traceFragment. */
  constructor(canvas, { check = 0 } = {}) {
    this.fov = 95;
    // Several pixels for each of the screen's, if possible, for smooth edges
    this.resolution = new Resolution(Math.min(2, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight))));
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
    const { Vector2, Vector3, Vector4, Matrix3 } = THREE;
    const scene = packScene();
    const spectra = (this.spectra = buildLookup());
    this.waves = new Waves();
    this.shown = []; // the maps in uWaves
    const uniforms = {
      uSize: new Vector2(), uZoom: 1, uView: new Matrix3(), uAboard: false, uCamera: new Vector3(), uBeta: new Vector3(),
      uWall: 1,
      uTripCount: 0, uAt: 0,
      uTrips: Array.from({ length: MOST_TRIPS }, () => new Vector4()),
      uEnds: Array.from({ length: MOST_TRIPS }, () => new Vector3()),
      uBoxes: createTexture(scene.data, 2, scene.boxes.length),
      uGroups: createTexture(scene.groups, 2, scene.groupCount),
      uSpectra: createTexture(spectra.data, spectra.width, spectra.height),
      uDoppler: true, uBeaming: true, uClock: new Vector2(),
      uWaves: createTexture(new Float32Array(4 * WIDTH * ROWS * MOST_WAVES), WIDTH, ROWS * MOST_WAVES),
      uWaveCount: 0, uWaveTrips: Array.from({ length: MOST_WAVES }, () => new Vector2()), uMemory: 1,
      uFlashFrom: new Vector3(), uFlash: new Vector3(),
    };
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: fullscreenVertex,
      fragmentShader: traceFragment,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
      defines: check ? { CHECK: check } : {},
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad.frustumCulled = false;
    this.camera = new THREE.Camera();
  }

  resize(fov = this.fov) {
    this.fov = fov;
    this.renderer.setPixelRatio(this.resolution.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  keepPace(elapsed) {
    if (this.resolution.update(elapsed)) this.resize();
  }

  setScene(player, drive, { c, wall, effects, speed }) {
    const { uniforms } = this.material;
    const set = (name, value) => (uniforms[name].value = value);
    const [sy, cy, sp, cp] = [Math.sin(player.yaw), Math.cos(player.yaw), Math.sin(player.pitch), Math.cos(player.pitch)];
    uniforms.uView.value.fromArray([cy, 0, -sy, sy * sp, cp, cy * sp, sy * cp, -sp, cy * cp]);
    set('uZoom', Math.tan((this.fov * Math.PI) / 360));
    set('uAboard', player.aboard);
    uniforms.uCamera.value.set(...player.eye);
    uniforms.uBeta.value.set(...player.velocity(c).map((v) => v / c));
    set('uWall', wall);
    set('uDoppler', effects.doppler);
    set('uBeaming', effects.beaming);

    // Times in metres of light travel, counted from now
    const { trips, time } = drive;
    set('uTripCount', trips.length);
    set('uAt', drive.at);
    trips.forEach((trip, i) => {
      uniforms.uTrips.value[i].set(c * (trip.start - time), c * trip.ramp, c * trip.cruise, trip.speed / c);
      uniforms.uEnds.value[i].set(trip.from, trip.to, c * trip.gangway);
    });
    uniforms.uClock.value.set(drive.turns % 12, clockSpeed(c) / c);
    this.setWaves(player, drive, c, effects.shockwave ? this.waves.current(drive, c, wall, speed) : []);
  }

  setWaves(player, drive, c, waves) {
    const { uWaves, uWaveCount, uWaveTrips, uMemory, uFlashFrom, uFlash } = this.material.uniforms;
    uWaveCount.value = waves.length;
    uMemory.value = memory(c);
    waves.forEach(({ map, start, side }, i) => {
      uWaveTrips.value[i].set(start, side);
      if (this.shown[i] === map) return;
      this.shown[i] = map;
      uWaves.value.image.data.set(map, i * map.length);
      uWaves.value.needsUpdate = true;
    });
    const at = [player.x, player.eyeY, player.position[2]];
    const flash = flashAt(waves, at, player.velocity(c).map((v) => v / c), c);
    uFlash.value.set(0, 0, 0);
    if (!flash) return;
    uFlashFrom.value.set(...flash.from);
    uFlash.value.set(...readLookup(this.spectra, EMITTER_ROW.wave, flash.D)).multiplyScalar(flash.light);
  }

  draw(target = null) {
    const canvas = this.renderer.domElement;
    this.material.uniforms.uSize.value.set(target?.width ?? canvas.width, target?.height ?? canvas.height);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }
}
