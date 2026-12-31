// The panel with the readout, the buttons and the options.

import { formatSpeed } from './format.js';
import { SideView } from './map.js';

const REAL_C = 299792458;
const $ = (id) => document.getElementById(id);
export const EFFECTS = ['doppler', 'beaming', 'shockwave'];
export const PLACES = ['ship', 'a', 'middle', 'b'];

// Slider position 0..1 to 1 m/s..real c, as in Lightspeed. Squaring gives the interesting slow end more room.
const sliderToC = (s) => (s >= 1 ? REAL_C : Number((REAL_C ** (s * s)).toPrecision(2)));
const SLIDERS = {
  speed: (v) => `${v.toFixed(1)}c`,
  c: formatSpeed,
  wall: (v) => `${v.toFixed(1)} m`,
  fov: (v) => `${v}°`,
  sensitivity: (v) => v.toFixed(1),
};

export class UI {
  /** `onChange(settings)` after every change, `onGo()`, `onVisit(place)` and `onPause()` for the buttons. */
  constructor({ onChange, onGo, onVisit, onPause }) {
    this.settings = { effects: {} };
    this.map = new SideView($('map'));
    this.onChange = onChange;
    // The field of view is that of the longer side
    $('fov').value = innerWidth > innerHeight ? 95 : 85;
    $('panel').addEventListener('input', () => this.read());
    $('go').addEventListener('click', onGo);
    $('pause').addEventListener('click', onPause);
    for (const place of PLACES) $(place).addEventListener('click', () => onVisit(place));
    // On a phone the open options cover the joystick, so touching the view closes them
    const phone = matchMedia('(max-width: 600px), (max-height: 600px)');
    $('options').open = !phone.matches;
    $('view').addEventListener('pointerdown', () => {
      // Not at once: this touch must not land on a joystick that wasn't visible
      if (phone.matches) setTimeout(() => ($('options').open = false));
    });
    explain($('tip'));
    this.read();
  }

  read() {
    const { settings } = this;
    for (const name of EFFECTS) settings.effects[name] = $(name).checked;
    for (const [name, format] of Object.entries(SLIDERS)) {
      const value = $(name).valueAsNumber;
      settings[name] = name === 'c' ? sliderToC(value) : value;
      $(`${name}-value`).textContent = format(settings[name]);
    }
    $('crosshair').hidden = !$('crosshair-toggle').checked;
    this.onChange(settings);
  }

  updateHud(drive, player, paused) {
    const { c, wall } = this.settings;
    const speed = Math.abs(drive.velocity);
    $('now').textContent = `${(speed / c).toFixed(2)}c`;
    $('now-speed').textContent = formatSpeed(speed);
    this.map.update({ ship: drive.position, speed: speed / c, wall, at: player.x, height: player.position[1] });
    $('go').disabled = drive.travelling;
    $('pause').setAttribute('aria-pressed', paused);
    $('ship').setAttribute('aria-pressed', player.onDeck);
  }
}

/** Explanations behind the question marks: shown while the mouse is on one, or after a tap. */
function explain(box) {
  let open = null;
  const show = (mark) => {
    open = mark;
    box.hidden = !mark;
    if (!mark) return;
    box.textContent = mark.dataset.tip;
    const at = mark.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = box;
    const below = at.bottom + 8;
    box.style.left = `${Math.max(8, Math.min(at.left - 20, innerWidth - width - 8))}px`;
    box.style.top = `${below + height < innerHeight ? below : Math.max(8, at.top - height - 8)}px`;
  };
  for (const mark of document.querySelectorAll('[data-tip]')) {
    mark.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && show(mark));
    mark.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && show(null));
    mark.addEventListener('click', () => show(open === mark && !mark.matches(':hover') ? null : mark));
    mark.addEventListener('blur', () => show(null));
  }
  document.addEventListener('pointerdown', (e) => {
    if (open && !open.contains(e.target)) show(null);
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && show(null));
  $('panel').addEventListener('scroll', () => show(null));
}
