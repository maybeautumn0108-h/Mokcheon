import { LAND_POLYGONS } from '../data/worldCoastlines.js';

export const WORLD_MAP_BOUNDS = {
  minX: -170,
  minY: -75,
  width: 340,
  height: 140,
};

/**
 * Precomputed SVG polygon point strings (`lon,-lat`) for all world landmasses.
 * Shared across VoyageTrailMap and TeacherModeView to avoid duplicate allocations.
 */
export const LAND_SVG_POLYGONS = LAND_POLYGONS.map((poly) =>
  poly.ring.map(([lon, lat]) => `${lon},${-lat}`).join(' '),
);

/**
 * Format latitude/longitude in concise Korean/nautical hemisphere notation.
 */
export function formatCoord(lat, lon) {
  const latStr = lat >= 0 ? `${lat.toFixed(1)}°N` : `${Math.abs(lat).toFixed(1)}°S`;
  const lonStr = lon >= 0 ? `${lon.toFixed(1)}°E` : `${Math.abs(lon).toFixed(1)}°W`;
  return `${latStr}, ${lonStr}`;
}

/**
 * Split a voyage trail into continuous segments so crossing the ±180° antimeridian
 * does not draw an erroneous horizontal line across the world chart.
 */
export function buildTrailSegments(trail) {
  if (!trail || trail.length === 0) return [];
  const segments = [];
  let current = [trail[0]];

  for (let i = 1; i < trail.length; i++) {
    const prev = trail[i - 1];
    const curr = trail[i];
    if (Math.abs(curr.lon - prev.lon) > 180) {
      segments.push(current);
      current = [curr];
    } else {
      current.push(curr);
    }
  }
  segments.push(current);
  return segments;
}
