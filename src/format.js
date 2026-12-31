// How speeds are written on the panel.

export function formatSpeed(v) {
  if (v < 100) return `${v.toFixed(1)} m/s`;
  if (v < 10000) return `${Math.round(v)} m/s`;
  return `${Math.round(v / 1000).toLocaleString('en')} km/s`;
}
