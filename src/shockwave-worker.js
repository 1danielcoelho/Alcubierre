// Calculates the maps of the shockwave in the background, as each takes a few seconds.

import { buildShockwave } from './shockwave.js';

addEventListener('message', ({ data: { key, ...trip } }) => {
  const map = buildShockwave(trip);
  postMessage({ key, map }, [map.buffer]);
});
