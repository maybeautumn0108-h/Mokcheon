import { shortestLonDelta } from '../data/worldCoastlines.js';
import { PORTS } from '../data/ports.js';
import { getMissionById } from '../data/missions.js';

export const COAST_SIGHT_RADIUS_DEG = 6.0;
export const FLEET_RADAR_RADIUS_DEG = 10.0; // 1.0 cm (1 grid square) on B4 map

/**
 * Euclidean distance on the B4 square-grid map (1.0 cm = 10°).
 */
export function b4EuclideanDeg(lat1, lon1, lat2, lon2) {
  const dLat = lat2 - lat1;
  const dLon = shortestLonDelta(lon1, lon2);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

/**
 * Check if ship is within docking radius of any port.
 */
export function findNearbyPort(lat, lon, missionId = null) {
  const mission = missionId ? getMissionById(missionId) : null;
  const customGoalRadius =
    mission?.isOneWayGoal && mission?.goalPortId && mission?.goalDockRadiusDeg
      ? { id: mission.goalPortId, radius: mission.goalDockRadiusDeg }
      : null;

  let closest = null;
  let closestDist = Infinity;
  for (const port of PORTS) {
    const effectiveRadius =
      customGoalRadius && port.id === customGoalRadius.id
        ? customGoalRadius.radius
        : port.dockRadiusDeg;
    const dist = b4EuclideanDeg(lat, lon, port.lat, port.lon);
    if (dist <= effectiveRadius && dist < closestDist) {
      closest = { ...port, distanceDeg: dist };
      closestDist = dist;
    }
  }
  return closest;
}

/**
 * Find port landmarks visible on the horizon (within 10.0° = 1.0 cm)
 * returning only relative bearing, distance, and regional `archStyle` (NO port name leaked!).
 */
export function findVisiblePortLandmarks(lat, lon, headingDeg, maxRadiusDeg = 10.0) {
  const results = [];
  for (const port of PORTS) {
    if (port.isSmallIsland) continue;
    const dLat = port.lat - lat;
    const dLon = shortestLonDelta(lon, port.lon);
    const distDeg = Math.sqrt(dLat * dLat + dLon * dLon);
    if (distDeg <= maxRadiusDeg) {
      const absBearing = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      let relBearing = absBearing - headingDeg;
      while (relBearing > 180) relBearing -= 360;
      while (relBearing <= -180) relBearing += 360;
      results.push({
        id: port.id,
        archStyle: port.archStyle || 'iberia',
        distDeg: Number(distDeg.toFixed(2)),
        relBearing: Number(relBearing.toFixed(1)),
      });
    }
  }
  return results.sort((a, b) => b.distDeg - a.distDeg); // Draw farthest first
}

/**
 * Detect peer fleets within radar radius for 1st-person deck sails & radar alert.
 */
export function getNearbyFleets(
  myLat,
  myLon,
  myHeadingDeg,
  peers,
  maxRadiusDeg = FLEET_RADAR_RADIUS_DEG,
  degPerCm = 10,
) {
  const results = [];
  for (const peer of peers) {
    const dLat = peer.lat - myLat;
    const dLon = shortestLonDelta(myLon, peer.lon);
    const distDeg = Math.sqrt(dLat * dLat + dLon * dLon);
    if (distDeg <= maxRadiusDeg) {
      const absBearing = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
      let relBearing = absBearing - myHeadingDeg;
      while (relBearing > 180) relBearing -= 360;
      while (relBearing <= -180) relBearing += 360;

      let sectorLabel = '정면';
      if (relBearing < -20 && relBearing >= -75) sectorLabel = '좌현 전방';
      else if (relBearing > 20 && relBearing <= 75) sectorLabel = '우현 전방';
      else if (relBearing < -75 && relBearing >= -135) sectorLabel = '좌현 측방';
      else if (relBearing > 75 && relBearing <= 135) sectorLabel = '우현 측방';
      else if (Math.abs(relBearing) > 135) sectorLabel = '후방';

      results.push({
        ...peer,
        distDeg: Number(distDeg.toFixed(2)),
        distCm: Number((distDeg / degPerCm).toFixed(1)),
        absBearing: Math.round(absBearing),
        relBearing: Number(relBearing.toFixed(1)),
        sectorLabel,
      });
    }
  }
  return results.sort((a, b) => a.distDeg - b.distDeg);
}
