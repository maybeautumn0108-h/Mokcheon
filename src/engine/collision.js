import {
  clampLat,
  findNearestCoast,
  isPointOnLand,
  shortestLonDelta,
  wrapLon,
} from '../data/worldCoastlines.js';
import { PORTS } from '../data/ports.js';
import { normalizeDeg } from '../data/windZones.js';
import { b4EuclideanDeg } from './radar.js';

export const SAFE_OFFSHORE_DEG = 1.8;

/**
 * Compute blocked azimuth ranges around (lat, lon) within `lookaheadDeg`
 * so the student knows which steering directions are blocked by coastline.
 */
export function computeBlockedAzimuthSummary(lat, lon, lookaheadDeg = 2.4) {
  const blocked = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const sinB = Math.sin(rad);
    const cosB = Math.cos(rad);
    let hit = false;
    for (let d = 0.15; d <= lookaheadDeg; d += 0.25) {
      const pLat = lat + d * cosB;
      const pLon = wrapLon(lon + d * sinB);
      if (pLat > 75 || pLat < -65 || isPointOnLand(pLat, pLon)) {
        hit = true;
        break;
      }
    }
    blocked.push(hit);
  }

  const n = blocked.length;
  if (blocked.every((b) => !b)) return [];
  if (blocked.every(Boolean)) return ['전방위 해안 근접'];

  const ranges = [];
  let inRun = false;
  let startIdx = 0;

  const firstClear = blocked.indexOf(false);
  for (let offset = 0; offset <= n; offset++) {
    const idx = (firstClear + offset) % n;
    const isB = blocked[idx];
    if (isB && !inRun) {
      inRun = true;
      startIdx = idx;
    } else if (!isB && inRun) {
      inRun = false;
      const endIdx = (idx - 1 + n) % n;
      const startDeg = String(startIdx * 5).padStart(3, '0');
      const endDeg = String(endIdx * 5).padStart(3, '0');
      ranges.push(`${startDeg}°~${endDeg}°`);
    }
  }

  return ranges.slice(0, 2);
}

function pushToSafeOffshore(lat, lon, minOffshoreDeg = SAFE_OFFSHORE_DEG) {
  let curLat = clampLat(lat);
  let curLon = wrapLon(lon);

  for (let iter = 0; iter < 12; iter++) {
    const onLand = isPointOnLand(curLat, curLon);
    const nearest = findNearestCoast(curLat, curLon, minOffshoreDeg + 3.0);

    if (!onLand && (!nearest || nearest.distDeg >= minOffshoreDeg)) {
      break;
    }

    let pushLat = 0;
    let pushLon = 0;

    if (nearest) {
      const radToCoast = (nearest.bearingToCoastDeg * Math.PI) / 180;
      const sign = onLand ? 1 : -1;
      const step = onLand
        ? nearest.distDeg + minOffshoreDeg
        : Math.max(0.25, minOffshoreDeg - nearest.distDeg + 0.15);
      pushLat = sign * step * Math.cos(radToCoast);
      pushLon = sign * step * Math.sin(radToCoast);
    } else if (onLand) {
      for (let r = 0.5; r <= 12; r += 0.5) {
        let found = false;
        for (let a = 0; a < 360; a += 22.5) {
          const rad = (a * Math.PI) / 180;
          const tLat = clampLat(curLat + r * Math.cos(rad));
          const tLon = wrapLon(curLon + r * Math.sin(rad));
          if (!isPointOnLand(tLat, tLon)) {
            pushLat = tLat - curLat;
            pushLon = shortestLonDelta(curLon, tLon);
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }

    curLat = clampLat(curLat + pushLat);
    curLon = wrapLon(curLon + pushLon);
  }

  return { lat: curLat, lon: curLon };
}

/**
 * Check if sailing straight ahead from (lat, lon) in `headingDeg` is blocked immediately by land/boundary.
 */
export function isDirectionImmediatelyBlocked(lat, lon, headingDeg, checkDeg = 0.45) {
  const rad = (normalizeDeg(headingDeg) * Math.PI) / 180;
  const sinB = Math.sin(rad);
  const cosB = Math.cos(rad);
  for (let d = 0.15; d <= checkDeg; d += 0.15) {
    const pLat = lat + d * cosB;
    const pLon = wrapLon(lon + d * sinB);
    if (pLat > 75 || pLat < -65 || isPointOnLand(pLat, pLon)) {
      return true;
    }
  }
  return false;
}

function findDockablePortForStop(
  lat,
  lon,
  excludedPortIds,
  {
    includeMajor = true,
    includeSmallIsland = true,
    onlyPortId = null,
    goalPortId = null,
    goalDockRadiusDeg = null,
  } = {},
) {
  let closest = null;
  let closestDist = Infinity;
  for (const port of PORTS) {
    if (excludedPortIds?.has(port.id)) continue;
    if (onlyPortId) {
      if (port.id !== onlyPortId) continue;
    } else {
      if (port.isSmallIsland && !includeSmallIsland) continue;
      if (!port.isSmallIsland && !includeMajor) continue;
    }
    const effectiveRadius =
      goalPortId && port.id === goalPortId && goalDockRadiusDeg != null
        ? goalDockRadiusDeg
        : port.dockRadiusDeg;
    const dist = b4EuclideanDeg(lat, lon, port.lat, port.lon);
    if (dist <= effectiveRadius && dist < closestDist) {
      closest = { id: port.id, name: port.name, lat: port.lat, lon: port.lon, distanceDeg: dist };
      closestDist = dist;
    }
  }
  return closest;
}

function isHeadingClearAhead(lat, lon, headingDeg, lookaheadDeg) {
  if (lookaheadDeg <= 0.2) return true;
  const rad = (normalizeDeg(headingDeg) * Math.PI) / 180;
  const dirLon = Math.sin(rad);
  const dirLat = Math.cos(rad);
  const steps = Math.max(1, Math.round(lookaheadDeg / 0.25));
  for (let i = 1; i <= steps; i++) {
    const pLat = lat + dirLat * (i * 0.25);
    const pLon = wrapLon(lon + dirLon * (i * 0.25));
    if (
      pLat > 75 ||
      pLat < -65 ||
      isPointOnLand(pLat, pLon) ||
      isPointOnLand(Number(pLat.toFixed(3)), Number(pLon.toFixed(3)))
    ) {
      return false;
    }
  }
  return true;
}

function marchStraightRay(
  startLat,
  startLon,
  headingDeg,
  maxDeg,
  excludedPortIds,
  {
    stopOnMajorPort = false,
    stopOnSmallIslandPort = false,
    stopGoalPortId = null,
    goalDockRadiusDeg = null,
    resumeHeadingDeg = null,
  } = {},
) {
  const normHeading = normalizeDeg(headingDeg);
  const rad = (normHeading * Math.PI) / 180;
  const dirLon = Math.sin(rad);
  const dirLat = Math.cos(rad);
  const stepDeg = 0.2;
  const totalSteps = Math.max(0, Math.round(maxDeg / stepDeg));

  let curLat = startLat;
  let curLon = startLon;
  let traveledDeg = 0;
  let collided = false;
  let hitBoundary = false;
  let stoppedAtPort = null;
  let clearedToResume = false;

  for (let i = 1; i <= totalSteps; i++) {
    const nextLat = curLat + dirLat * stepDeg;
    const nextLon = wrapLon(curLon + dirLon * stepDeg);

    if (nextLat > 75 || nextLat < -65) {
      hitBoundary = true;
      collided = true;
      break;
    }

    if (
      isPointOnLand(nextLat, nextLon) ||
      isPointOnLand(Number(nextLat.toFixed(3)), Number(nextLon.toFixed(3)))
    ) {
      collided = true;
      break;
    }

    curLat = nextLat;
    curLon = nextLon;
    traveledDeg = Math.min(maxDeg, i * stepDeg);

    const hitPort = findDockablePortForStop(curLat, curLon, excludedPortIds, {
      includeMajor: stopOnMajorPort,
      includeSmallIsland: stopOnSmallIslandPort,
      onlyPortId: !stopOnMajorPort && !stopOnSmallIslandPort ? stopGoalPortId : null,
      goalPortId: stopGoalPortId,
      goalDockRadiusDeg,
    });
    const hitGoal =
      !hitPort && stopGoalPortId
        ? findDockablePortForStop(curLat, curLon, excludedPortIds, {
            onlyPortId: stopGoalPortId,
            goalPortId: stopGoalPortId,
            goalDockRadiusDeg,
          })
        : null;
    const matchedPort = hitPort || hitGoal;
    if (matchedPort) {
      stoppedAtPort = matchedPort;
      break;
    }

    // While coastal-skirting past an island or cape, check if the original heading opens back up
    if (resumeHeadingDeg !== null && traveledDeg >= 0.8) {
      const remainingAfter = maxDeg - traveledDeg;
      if (remainingAfter >= 0.4) {
        const checkAheadDeg = Math.min(remainingAfter, 4.0);
        if (isHeadingClearAhead(curLat, curLon, resumeHeadingDeg, checkAheadDeg)) {
          clearedToResume = true;
          break;
        }
      }
    }
  }

  return {
    headingDeg: normHeading,
    dirLat,
    dirLon,
    endLat: Number(curLat.toFixed(3)),
    endLon: Number(curLon.toFixed(3)),
    traveledDeg,
    collided,
    hitBoundary,
    stoppedAtPort,
    clearedToResume,
  };
}

/**
 * Resolve movement along `headingDeg` for `plannedDeg`, including Method A
 * 3-segment coastal skirting and island-port stopping.
 */
export function resolveMovement(startLat, startLon, headingDeg, plannedDeg, options = {}) {
  const {
    goalPortId = null,
    stopGoalPortOnLeg1 = false,
    goalDockRadiusDeg = null,
    coastalSpeedScale = 1.0,
    degPerCm = 10,
  } = options;
  const normHeading = normalizeDeg(headingDeg);
  let curLat = startLat;
  let curLon = startLon;

  if (isPointOnLand(curLat, curLon)) {
    const rescued = pushToSafeOffshore(curLat, curLon, 0.3);
    curLat = rescued.lat;
    curLon = rescued.lon;
  }

  const startingPortIds = new Set(
    PORTS.filter(
      (p) => p.id !== goalPortId && b4EuclideanDeg(curLat, curLon, p.lat, p.lon) <= p.dockRadiusDeg,
    ).map((p) => p.id),
  );

  const leg1 = marchStraightRay(curLat, curLon, normHeading, plannedDeg, startingPortIds, {
    stopOnMajorPort: false,
    stopOnSmallIslandPort: true,
    stopGoalPortId: stopGoalPortOnLeg1 ? goalPortId : null,
    goalDockRadiusDeg,
  });

  if (!leg1.collided) {
    const cm = Number((leg1.traveledDeg / degPerCm).toFixed(2));
    return {
      endLat: leg1.endLat,
      endLon: leg1.endLon,
      actualDeg: Number(leg1.traveledDeg.toFixed(2)),
      actualCm: cm,
      collided: false,
      coastalGuided: false,
      resumedOriginalHeading: false,
      coastalHeadingDeg: null,
      stoppedAtPort: leg1.stoppedAtPort
        ? { id: leg1.stoppedAtPort.id, name: leg1.stoppedAtPort.name }
        : null,
      hitBoundary: false,
      blockedRanges: [],
      segments: [
        {
          kind: 'straight',
          headingDeg: normHeading,
          deg: Number(leg1.traveledDeg.toFixed(2)),
          cm,
          endLat: leg1.endLat,
          endLon: leg1.endLon,
        },
      ],
    };
  }

  const portAtImpact = !leg1.hitBoundary
    ? findDockablePortForStop(leg1.endLat, leg1.endLon, startingPortIds, {
        includeMajor: true,
        includeSmallIsland: true,
        goalPortId,
        goalDockRadiusDeg,
      })
    : null;

  const remainingDeg = Math.max(0, (plannedDeg - leg1.traveledDeg) * coastalSpeedScale);

  let leg2 = null;
  if (!leg1.hitBoundary && !portAtImpact && remainingDeg >= 0.4) {
    const minGoodDeg = Math.min(remainingDeg, 4.0);
    let bestFallback = null;

    for (let delta = 5; delta <= 105; delta += 5) {
      const candidates = [
        marchStraightRay(
          leg1.endLat,
          leg1.endLon,
          normalizeDeg(normHeading + delta),
          remainingDeg,
          startingPortIds,
          {
            stopOnMajorPort: true,
            stopOnSmallIslandPort: true,
            stopGoalPortId: stopGoalPortOnLeg1 ? goalPortId : null,
            goalDockRadiusDeg,
            resumeHeadingDeg: normHeading,
          },
        ),
        marchStraightRay(
          leg1.endLat,
          leg1.endLon,
          normalizeDeg(normHeading - delta),
          remainingDeg,
          startingPortIds,
          {
            stopOnMajorPort: true,
            stopOnSmallIslandPort: true,
            stopGoalPortId: stopGoalPortOnLeg1 ? goalPortId : null,
            goalDockRadiusDeg,
            resumeHeadingDeg: normHeading,
          },
        ),
      ];

      const good = candidates.filter(
        (c) =>
          c.traveledDeg >= minGoodDeg ||
          c.clearedToResume ||
          (c.stoppedAtPort && c.traveledDeg >= 0.2),
      );
      if (good.length > 0) {
        good.sort(
          (a, b) =>
            Number(b.clearedToResume) - Number(a.clearedToResume) || b.traveledDeg - a.traveledDeg,
        );
        leg2 = good[0];
        break;
      }

      for (const c of candidates) {
        if (
          (c.traveledDeg >= 0.8 || (c.stoppedAtPort && c.traveledDeg >= 0.2)) &&
          (!bestFallback || c.traveledDeg > bestFallback.traveledDeg)
        ) {
          bestFallback = c;
        }
      }
    }

    if (!leg2 && bestFallback) {
      leg2 = bestFallback;
    }
  }

  if (leg2 && leg2.traveledDeg > 0.2) {
    let leg3 = null;
    const leg3Budget = Math.max(0, remainingDeg - leg2.traveledDeg);
    if (leg2.clearedToResume && !leg2.stoppedAtPort && leg3Budget >= 0.2) {
      const candLeg3 = marchStraightRay(
        leg2.endLat,
        leg2.endLon,
        normHeading,
        leg3Budget,
        startingPortIds,
        {
          stopOnMajorPort: true,
          stopOnSmallIslandPort: true,
          stopGoalPortId: stopGoalPortOnLeg1 ? goalPortId : null,
          goalDockRadiusDeg,
        },
      );
      if (candLeg3.traveledDeg >= 0.2) {
        leg3 = candLeg3;
      }
    }

    const leg1Deg = Number(leg1.traveledDeg.toFixed(2));
    const leg1Cm = Number((leg1Deg / degPerCm).toFixed(2));
    const leg2Deg = Number(leg2.traveledDeg.toFixed(2));
    const leg2Cm = Number((leg2Deg / degPerCm).toFixed(2));
    const leg3Deg = leg3 ? Number(leg3.traveledDeg.toFixed(2)) : 0;
    const leg3Cm = Number((leg3Deg / degPerCm).toFixed(2));
    const totalDeg = Number((leg1Deg + leg2Deg + leg3Deg).toFixed(2));
    const totalCm = Number((totalDeg / degPerCm).toFixed(2));

    const segments = [];
    if (leg1Cm > 0.05) {
      segments.push({
        kind: 'straight',
        headingDeg: normHeading,
        deg: leg1Deg,
        cm: leg1Cm,
        endLat: leg1.endLat,
        endLon: leg1.endLon,
      });
    }
    segments.push({
      kind: 'coastal',
      headingDeg: leg2.headingDeg,
      deg: leg2Deg,
      cm: leg2Cm,
      endLat: leg2.endLat,
      endLon: leg2.endLon,
    });
    if (leg3 && leg3Cm > 0.05) {
      segments.push({
        kind: 'resume',
        headingDeg: normHeading,
        deg: leg3Deg,
        cm: leg3Cm,
        endLat: leg3.endLat,
        endLon: leg3.endLon,
      });
    }

    const finalLeg = leg3 || leg2;
    const finalStopPort = leg3?.stoppedAtPort || leg2.stoppedAtPort || null;
    const blockedRanges = computeBlockedAzimuthSummary(finalLeg.endLat, finalLeg.endLon, 2.0);
    return {
      endLat: finalLeg.endLat,
      endLon: finalLeg.endLon,
      actualDeg: totalDeg,
      actualCm: totalCm,
      collided: true,
      coastalGuided: true,
      resumedOriginalHeading: Boolean(leg3 && leg3Cm > 0.05),
      coastalHeadingDeg: leg2.headingDeg,
      stoppedAtPort: finalStopPort
        ? { id: finalStopPort.id, name: finalStopPort.name }
        : null,
      hitBoundary: false,
      blockedRanges,
      segments,
    };
  }

  let endLatRaw = leg1.endLat;
  let endLonRaw = leg1.endLon;
  if (!leg1.hitBoundary && leg1.traveledDeg > 0) {
    const microStep = 0.02;
    for (let m = 0; m < 10; m++) {
      const mLat = endLatRaw + leg1.dirLat * microStep;
      const mLon = wrapLon(endLonRaw + leg1.dirLon * microStep);
      const rLat = Number(mLat.toFixed(3));
      const rLon = Number(mLon.toFixed(3));
      if (mLat > 75 || mLat < -65 || isPointOnLand(mLat, mLon) || isPointOnLand(rLat, rLon)) {
        break;
      }
      endLatRaw = mLat;
      endLonRaw = mLon;
    }
  }

  const endLat = Number(endLatRaw.toFixed(3));
  const endLon = Number(endLonRaw.toFixed(3));
  const actualDeg = b4EuclideanDeg(curLat, curLon, endLat, endLon);
  const actualCm = Number((actualDeg / degPerCm).toFixed(2));
  const blockedRanges = computeBlockedAzimuthSummary(endLat, endLon, 2.0);

  return {
    endLat,
    endLon,
    actualDeg: Number(actualDeg.toFixed(2)),
    actualCm,
    collided: true,
    coastalGuided: false,
    resumedOriginalHeading: false,
    coastalHeadingDeg: null,
    stoppedAtPort: portAtImpact ? { id: portAtImpact.id, name: portAtImpact.name } : null,
    hitBoundary: leg1.hitBoundary,
    blockedRanges,
    segments: [{ kind: 'straight', headingDeg: normHeading, deg: Number(actualDeg.toFixed(2)), cm: actualCm, endLat, endLon }],
  };
}
