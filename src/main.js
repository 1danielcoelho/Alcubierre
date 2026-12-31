import { Drive, HEIGHT, STOP } from './drive.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { DECK, buildStreet, findColliders } from './scene.js';
import { PLACES, UI } from './ui.js';
import { View } from './view.js';

const canvas = document.getElementById('view');
const view = new View(canvas);
const drive = new Drive();
const player = new Player({ position: [0, 0, 0], colliders: findColliders(buildStreet()), drive });
let paused = false;

const [EAST, WEST] = [-Math.PI / 2, Math.PI / 2];
function visit(place) {
  if (place === 'ship') {
    // Facing the way it goes, or will go next
    const ahead = drive.travelling ? drive.trips[0].to : -drive.position;
    player.place([drive.position, HEIGHT + DECK.y, 0], ahead > 0 ? EAST : WEST);
  }
  if (place === 'a') player.place([-STOP - 9.5, 0, 2.6], EAST, 0.15);
  if (place === 'middle') player.place([0, 0, 5.4], 0, 0.25); // straight across, to see it both ways
  if (place === 'b') player.place([STOP + 9.5, 0, 2.6], WEST, 0.15);
}

const go = () => drive.go(ui.settings.speed * ui.settings.c, ui.settings.c);
const togglePause = () => (paused = !paused);
const ui = new UI({ onChange: ({ fov }) => view.resize(fov), onGo: go, onVisit: visit, onPause: togglePause });
addEventListener('resize', () => view.resize());

const input = new Input(canvas, (dx, dy) => {
  const turn = 0.004 * ui.settings.sensitivity; // per px
  player.look(turn * dx, turn * dy);
});
addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'KeyG') go();
  if (event.code === 'KeyP') togglePause();
  const place = PLACES[Number(/^Digit(\d)$/.exec(event.code)?.[1]) - 1];
  if (place) visit(place);
});

function advance(dt, controls = input.read()) {
  const { c, wall } = ui.settings;
  if (!paused) player.update(dt, controls, c, wall);
}

function draw() {
  view.setScene(player, drive, ui.settings);
  view.draw();
  ui.updateHud(drive, player, paused);
}

visit('a');
let last = performance.now();
view.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const elapsed = (now - last) / 1000;
  last = now;
  advance(Math.min(elapsed, 0.1)); // nothing leaps ahead after a stall
  view.keepPace(elapsed);
  draw();
});

// For trying things out from the console, and for test/check
window.alcubierre = { drive, player, ui, view, visit, go, advance, draw };
