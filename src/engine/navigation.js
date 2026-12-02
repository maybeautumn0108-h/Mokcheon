import { LISBON_COORDS } from '../data/ports.js';
import { getTurnInfo } from '../data/calendar.js';
import { evaluateWind } from '../data/windZones.js';
import { getPolarZone, rollWeather } from '../data/weather.js';
import { evaluateMissionProgress, getMissionById } from '../data/missions.js';
import {
  COAST_SIGHT_RADIUS_DEG,
  FLEET_RADAR_RADIUS_DEG,
  b4EuclideanDeg,
  findNearbyPort,
  findVisiblePortLandmarks,
  getNearbyFleets,
} from './radar.js';
import {
  SAFE_OFFSHORE_DEG,
  computeBlockedAzimuthSummary,
  isDirectionImmediatelyBlocked,
  resolveMovement,
} from './collision.js';
import {
  INITIAL_FOOD,
  MAX_FOOD,
  MAX_LOGS,
  buySpecialty,
  buySupplies,
  calculateFinalSettlement,
  computeVoyageGrade,
  prependLogs,
  repairHull,
  sellCargoItem,
} from './economy.js';

export {
  COAST_SIGHT_RADIUS_DEG,
  FLEET_RADAR_RADIUS_DEG,
  INITIAL_FOOD,
  MAX_FOOD,
  MAX_LOGS,
  SAFE_OFFSHORE_DEG,
  b4EuclideanDeg,
  buySpecialty,
  buySupplies,
  calculateFinalSettlement,
  computeBlockedAzimuthSummary,
  computeVoyageGrade,
  findNearbyPort,
  findVisiblePortLandmarks,
  getNearbyFleets,
  isDirectionImmediatelyBlocked,
  prependLogs,
  repairHull,
  resolveMovement,
  sellCargoItem,
};

export const SPOILAGE_THRESHOLD_TURNS = 8;
export const NORMAL_SAIL_FOOD_COST = 10;
export const POSITION_CHECK_INTERVAL_TURNS = 3;

const NATIVE_GOOD_EVENTS = [
  {
    title: '원주민의 우호적 환대',
    detail: '해안 부족이 신선한 담수와 열대 과일을 나누어 주었습니다! (식량·식수 +20)',
    foodDelta: 20,
    goldDelta: 0,
    hullDelta: 0,
  },
  {
    title: '원주민과 뜻밖의 물물교환',
    detail: '현지 주민과 물품을 나누며 귀한 사금과 식량을 얻었습니다! (금화 +80G, 식량·식수 +10)',
    foodDelta: 10,
    goldDelta: 80,
    hullDelta: 0,
  },
  {
    title: '원주민 장인의 선박 보수',
    detail: '원주민들이 목재와 약초를 지원해 배를 손봐 주었습니다! (내구도 +15, 식량·식수 +10)',
    foodDelta: 10,
    goldDelta: 0,
    hullDelta: 15,
  },
];

const NATIVE_BAD_EVENTS = [
  {
    title: '원주민 부족의 경계·기습',
    detail: '낯선 함대를 경계한 원주민들과 충돌하여 보급품과 금화를 잃었습니다. (식량·식수 -15, 금화 -50G)',
    foodDelta: -15,
    goldDelta: -50,
    hullDelta: 0,
  },
  {
    title: '해안 기습으로 인한 선박 손상',
    detail: '상륙 지점에서 공격을 받아 선체가 파손되며 급히 후퇴했습니다. (내구도 -15, 식량·식수 -10)',
    foodDelta: -10,
    goldDelta: 0,
    hullDelta: -15,
  },
  {
    title: '협상 결렬 및 공물 손실',
    detail: '거친 마찰 끝에 통행 대가로 금화와 식량을 내어주고 물러났습니다. (금화 -70G, 식량·식수 -10)',
    foodDelta: -10,
    goldDelta: -70,
    hullDelta: 0,
  },
];

/**
 * Roll encounter when arriving at uncharted (non-port) land:
 * 50% chance to meet natives -> among encounters, 30% good / 70% bad.
 */
export function rollNativeEncounter(rng = Math.random) {
  if (rng() >= 0.5) {
    return {
      met: false,
      isGood: null,
      tone: 'neutral',
      title: '조용한 무인 해안',
      detail: '항구가 없는 빈 땅에 닿았으나 원주민과 마주치지 않았습니다.',
      foodDelta: 0,
      goldDelta: 0,
      hullDelta: 0,
    };
  }
  const isGood = rng() < 0.3;
  const pool = isGood ? NATIVE_GOOD_EVENTS : NATIVE_BAD_EVENTS;
  const picked = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  return {
    met: true,
    isGood,
    tone: isGood ? 'good' : 'bad',
    ...picked,
  };
}

export function createInitialGameState(missionId = 'mission_1') {
  const mission = getMissionById(missionId);
  const startFood = mission.initialFood || INITIAL_FOOD;
  return {
    missionId: mission.id,
    turn: 1,
    activeTurn: 1,
    cardCompletedTurn: 0,
    completedTurn: 0,
    turnStep: 'sail', // 'sail' | 'card' | 'activity' | 'done'
    interactedThisTurn: false,
    lat: LISBON_COORDS.lat,
    lon: LISBON_COORDS.lon,
    headingDeg: 205, // SSW initial course toward Canaries/Atlantic
    food: startFood,
    hull: 100,
    gold: 500,
    cargo: [],
    turnsWithoutPort: 0,
    isSpoiled: false,
    isDocked: true,
    currentPortId: 'lisbon',
    visitedPorts: ['lisbon'],
    hasDepartedLisbon: false,
    nextTurnBonusCm: 0,
    nextTurnMaxCm: null,
    weatherId: 'clear',
    status: 'active', // 'active' | 'returned' | 'stranded' | 'sunk' | 'timeup'
    trail: [{ turn: 0, lat: LISBON_COORDS.lat, lon: LISBON_COORDS.lon }],
    logs: [
      {
        turn: 0,
        dateLabel: '5월 초',
        type: 'depart',
        title: `${mission.shortTitle} 출항 준비 완료`,
        detail: `${mission.rulesNote} (출발지: 리스본 38.7°N, 9.1°W)`,
      },
    ],
  };
}

/**
 * Compute effective planned movement including situation card modifiers.
 */
export function computePlannedMove(state) {
  const mission = getMissionById(state.missionId);
  const moveScale = mission.moveScale || 1.0;
  const degPerCm = mission.chartDegPerCm || 10;
  const windEval = evaluateWind(
    state.headingDeg,
    state.lat,
    state.lon,
    state.turn,
  );

  let effectiveDeg = (windEval.moveCm + (state.nextTurnBonusCm || 0)) * 10 * moveScale;
  if (typeof state.nextTurnMaxCm === 'number') {
    effectiveDeg = Math.min(effectiveDeg, state.nextTurnMaxCm * 10 * moveScale);
  }
  if (windEval.isDoldrums && mission.doldrumsMoveScale) {
    effectiveDeg *= mission.doldrumsMoveScale;
  }
  const minDeg = windEval.isDoldrums && mission.doldrumsMoveScale ? 3.0 : mission.moveScale ? 3.5 : 5.0;
  effectiveDeg = Math.max(minDeg, Number(effectiveDeg.toFixed(1)));
  const effectiveCm = Number((effectiveDeg / degPerCm).toFixed(1));
  const normalFoodCost = mission.foodCostPerTurn ?? NORMAL_SAIL_FOOD_COST;

  return {
    ...windEval,
    degPerCm,
    chartSizeLabel: mission.chartSizeLabel || 'B4',
    effectiveCm,
    effectiveDeg,
    normalFoodCost,
  };
}

/**
 * Execute one sailing turn.
 */
export function executeSailTurn(state, rng = Math.random) {
  if (state.status !== 'active') return { nextState: state, outcome: null };

  const mission = getMissionById(state.missionId);
  const activeOneWayGoalId =
    mission.isOneWayGoal &&
    mission.goalPortId &&
    !(state.visitedPorts || []).includes(mission.goalPortId)
      ? mission.goalPortId
      : null;

  const degPerCm = mission.chartDegPerCm || 10;
  const planned = computePlannedMove(state);
  const moveResult = resolveMovement(
    state.lat,
    state.lon,
    state.headingDeg,
    planned.effectiveDeg,
    {
      goalPortId: activeOneWayGoalId,
      stopGoalPortOnLeg1: Boolean(activeOneWayGoalId),
      goalDockRadiusDeg: mission.goalDockRadiusDeg ?? null,
      coastalSpeedScale: mission.coastalSpeedScale ?? 1.0,
      degPerCm,
    },
  );

  const nextTurnsWithoutPort = state.turnsWithoutPort + 1;
  const nextIsSpoiled = nextTurnsWithoutPort >= SPOILAGE_THRESHOLD_TURNS;

  const baseFoodCost = planned.normalFoodCost;
  const foodCost = Math.round(baseFoodCost * (nextIsSpoiled ? 1.5 : 1.0));
  const afterSailFood = Math.max(0, state.food - foodCost);

  const hullDamage = 0;
  const afterSailHull = Math.max(0, state.hull - hullDamage);

  const nearbyPort = findNearbyPort(moveResult.endLat, moveResult.endLon, state.missionId);
  const hasDepartedLisbon =
    state.hasDepartedLisbon || nearbyPort?.id !== 'lisbon';

  const nativeEncounter =
    moveResult.collided &&
    !moveResult.hitBoundary &&
    !nearbyPort &&
    moveResult.actualCm > 0.05
      ? rollNativeEncounter(rng)
      : null;

  const nextFood = Math.max(
    0,
    Math.min(MAX_FOOD, afterSailFood + (nativeEncounter?.foodDelta || 0)),
  );
  const nextHull = Math.max(
    0,
    Math.min(100, afterSailHull + (nativeEncounter?.hullDelta || 0)),
  );
  const nextGold = Math.max(0, state.gold + (nativeEncounter?.goldDelta || 0));

  let nextStatus = 'active';
  const nextTurn = state.turn + 1;
  const missionMaxTurns = mission.maxTurns;
  const checkInterval = mission.positionCheckInterval || POSITION_CHECK_INTERVAL_TURNS;

  const reachedOneWayGoal =
    Boolean(mission.isOneWayGoal && mission.goalPortId && nearbyPort?.id === mission.goalPortId);

  const preProgress = evaluateMissionProgress(
    { ...state, status: 'returned' },
    state.missionId,
  );
  const canCompleteAtLisbon =
    state.missionId === 'mission_1' ? true : preProgress.goalAchieved;

  if (nextHull <= 0) {
    nextStatus = 'sunk';
  } else if (reachedOneWayGoal) {
    nextStatus = 'returned';
  } else if (
    hasDepartedLisbon &&
    nearbyPort?.id === 'lisbon' &&
    state.turn >= 2 &&
    canCompleteAtLisbon
  ) {
    nextStatus = 'returned';
  } else if (nextFood <= 0) {
    nextStatus = 'stranded';
  } else if (state.turn >= missionMaxTurns) {
    nextStatus = 'timeup';
  }

  const nextVisitedPorts =
    reachedOneWayGoal && nearbyPort && !(state.visitedPorts || []).includes(nearbyPort.id)
      ? [...(state.visitedPorts || []), nearbyPort.id]
      : state.visitedPorts;

  const turnInfo = getTurnInfo(state.turn);
  const logTitle = reachedOneWayGoal
    ? `제${state.turn}턴 · ${nearbyPort.name} 도착! 미션 대성공!`
    : moveResult.stoppedAtPort
      ? `제${state.turn}턴 · ${moveResult.coastalGuided ? '연안 항해 중' : '항해 중'} ${moveResult.stoppedAtPort.name} 도착 정지 (${moveResult.actualCm.toFixed(1)} cm)`
      : moveResult.coastalGuided
        ? moveResult.resumedOriginalHeading
          ? `제${state.turn}턴 항해 · 섬·연안 우회 후 원래 침로 복귀 (${moveResult.actualCm.toFixed(1)} cm)`
          : `제${state.turn}턴 항해 · 육지 조우 후 연안 우회 항해 (${moveResult.actualCm.toFixed(1)} cm)`
        : moveResult.collided
          ? moveResult.hitBoundary
            ? `제${state.turn}턴 항해 · 해역 경계 도달 정지 (${moveResult.actualCm.toFixed(1)} cm)`
            : moveResult.actualCm <= 0.05
              ? `제${state.turn}턴 항해 · 육지에 가로막혀 이동 불가`
              : `제${state.turn}턴 항해 · 육지에 닿아 정지 (${moveResult.actualCm.toFixed(1)} cm)`
          : `제${state.turn}턴 항해 완료 · 자로 ${planned.effectiveCm.toFixed(1)} cm 이동`;

  const blockedText =
    moveResult.blockedRanges.length > 0
      ? ` · 갈 수 없는 방위: ${moveResult.blockedRanges.join(', ')}`
      : '';
  const polarZone = getPolarZone(moveResult.endLat);
  const polarText = polarZone ? ` · ${polarZone.shortLabel}` : '';
  const isPositionCheckTurn = state.turn % checkInterval === 0;

  const segmentsSummary =
    moveResult.segments?.length > 1
      ? moveResult.segments
          .map((s) => `${String(s.headingDeg).padStart(3, '0')}°(${s.cm.toFixed(1)}cm)`)
          .join(' → ')
      : `방위 ${String(moveResult.coastalGuided ? moveResult.coastalHeadingDeg : planned.headingDeg).padStart(3, '0')}°`;

  const logDetail = `${segmentsSummary} · ${planned.windClass.label} · 식량 -${foodCost}${blockedText}${polarText}`;

  const extraLogs = [];
  if (nativeEncounter?.met) {
    extraLogs.push({
      turn: state.turn,
      dateLabel: turnInfo.label,
      type: nativeEncounter.isGood ? 'card' : 'collision',
      title: `미지의 해안 원주민 조우: ${nativeEncounter.title}`,
      detail: nativeEncounter.detail,
    });
  }

  const nextTrailPoints =
    moveResult.segments?.length > 1
      ? moveResult.segments.map((seg) => ({
          turn: state.turn,
          lat: seg.endLat,
          lon: seg.endLon,
        }))
      : [{ turn: state.turn, lat: moveResult.endLat, lon: moveResult.endLon }];

  const nextState = {
    ...state,
    turn: nextStatus === 'active' ? nextTurn : state.turn,
    activeTurn: state.turn,
    cardCompletedTurn: nextStatus === 'active' ? state.cardCompletedTurn : state.turn,
    completedTurn: nextStatus === 'active' ? state.completedTurn : state.turn,
    turnStep: nextStatus === 'active' ? 'card' : 'done',
    interactedThisTurn: false,
    lat: moveResult.endLat,
    lon: moveResult.endLon,
    food: nextFood,
    hull: nextHull,
    gold: nextGold,
    turnsWithoutPort: reachedOneWayGoal ? 0 : nextTurnsWithoutPort,
    isSpoiled: reachedOneWayGoal ? false : nextIsSpoiled,
    isDocked: reachedOneWayGoal,
    currentPortId: reachedOneWayGoal ? nearbyPort.id : null,
    visitedPorts: nextVisitedPorts,
    hasDepartedLisbon,
    nextTurnBonusCm: 0,
    nextTurnMaxCm: null,
    weatherId: rollWeather(moveResult.endLat, rng),
    status: nextStatus,
    trail: [...state.trail, ...nextTrailPoints],
    logs: prependLogs(
      [
        ...extraLogs,
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: moveResult.collided && !moveResult.coastalGuided ? 'collision' : 'sail',
          title: logTitle,
          detail: logDetail,
        },
      ],
      state.logs,
    ),
  };

  const outcome = {
    completedTurn: state.turn,
    dateLabel: turnInfo.label,
    headingDeg: planned.headingDeg,
    windClass: planned.windClass,
    plannedCm: planned.effectiveCm,
    actualCm: moveResult.actualCm,
    degPerCm,
    chartSizeLabel: mission.chartSizeLabel || 'B4',
    collided: moveResult.collided,
    coastalGuided: Boolean(moveResult.coastalGuided),
    resumedOriginalHeading: Boolean(moveResult.resumedOriginalHeading),
    coastalHeadingDeg: moveResult.coastalHeadingDeg ?? null,
    stoppedAtPort: moveResult.stoppedAtPort || null,
    segments: moveResult.segments || [],
    hitBoundary: moveResult.hitBoundary,
    blockedRanges: moveResult.blockedRanges,
    foodCost,
    hullDamage,
    newlySpoiled: !state.isSpoiled && nextIsSpoiled,
    nearbyPort: nearbyPort ? { id: nearbyPort.id, name: nearbyPort.name } : null,
    polarZone,
    nativeEncounter,
    isPositionCheckTurn,
    positionCheckInterval: checkInterval,
    nextStatus,
  };

  return { nextState, outcome };
}

/**
 * Step 1 alternative: Hold position in current waters (e.g. near port or rival fleet)
 * and advance directly to Step 2 (Situation Card).
 */
export function holdPositionTurn(state) {
  if (state.status !== 'active') return state;
  const foodCost = Math.round(5 * (state.isSpoiled ? 1.5 : 1.0));
  const nextFood = Math.max(0, state.food - foodCost);
  const missionMaxTurns = getMissionById(state.missionId).maxTurns;
  const nextStatus =
    nextFood <= 0 ? 'stranded' : state.turn >= missionMaxTurns ? 'timeup' : 'active';
  const turnInfo = getTurnInfo(state.turn);

  return {
    ...state,
    turn: nextStatus === 'active' ? state.turn + 1 : state.turn,
    activeTurn: state.turn,
    cardCompletedTurn: nextStatus === 'active' ? state.cardCompletedTurn : state.turn,
    completedTurn: nextStatus === 'active' ? state.completedTurn : state.turn,
    turnStep: nextStatus === 'active' ? 'card' : 'done',
    interactedThisTurn: false,
    food: nextFood,
    nextTurnBonusCm: 0,
    nextTurnMaxCm: null,
    weatherId: rollWeather(state.lat),
    status: nextStatus,
    logs: prependLogs(
      [
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: 'sail',
          title: `제${state.turn}턴 현 해역 정박·대기`,
          detail: `이동 없이 주변 상황을 주시했습니다. (식량·식수 -${foodCost})`,
        },
      ],
      state.logs,
    ),
  };
}

/**
 * Step 2: Apply a selected Situation Card (3-choose-1) without altering coordinates,
 * then advance to Step 3 (Surrounding Activity: Port Visit or Ship Interaction).
 */
export function applySituationCardToState(state, card) {
  if (!card) return { nextState: state, hintText: null };
  const patch = card.apply(state) || {};
  const { cardHint, ...stateFields } = patch;

  const nextFood = stateFields.food !== undefined ? stateFields.food : state.food;
  const nextHull = stateFields.hull !== undefined ? stateFields.hull : state.hull;

  let nextStatus = state.status;
  if (state.status === 'active') {
    if (nextHull <= 0) nextStatus = 'sunk';
    else if (nextFood <= 0) nextStatus = 'stranded';
  }

  const resolvedTurn = state.activeTurn || Math.max(1, state.turn - 1);
  const turnInfo = getTurnInfo(resolvedTurn);
  const detailParts = [card.effectSummary];
  if (cardHint) detailParts.push(cardHint);

  const nextState = {
    ...state,
    ...stateFields,
    cardCompletedTurn: resolvedTurn,
    completedTurn: nextStatus === 'active' ? state.completedTurn : resolvedTurn,
    turnStep: nextStatus === 'active' ? 'activity' : 'done',
    status: nextStatus,
    logs: prependLogs(
      [
        {
          turn: resolvedTurn,
          dateLabel: turnInfo.label,
          type: 'card',
          title: `상황 카드: ${card.title}`,
          detail: detailParts.join(' · '),
        },
      ],
      state.logs,
    ),
  };

  return { nextState, hintText: cardHint || null };
}

/**
 * Step 3A: Dock at nearby port during the Surrounding Activity step (resets spoilage, opens Port Shop).
 */
export function enterPortInActivity(state) {
  if (state.status !== 'active') return { nextState: state, dockedPort: null };
  const port = findNearbyPort(state.lat, state.lon, state.missionId);
  if (!port) return { nextState: state, dockedPort: null };

  const resolvedTurn = state.activeTurn || Math.max(1, state.turn - 1);
  const turnInfo = getTurnInfo(resolvedTurn);
  const visitedPorts = state.visitedPorts.includes(port.id)
    ? state.visitedPorts
    : [...state.visitedPorts, port.id];

  const mission = getMissionById(state.missionId);
  const preProgress = evaluateMissionProgress(
    { ...state, visitedPorts, status: 'returned' },
    state.missionId,
  );
  const canCompleteAtLisbon =
    state.missionId === 'mission_1' ? true : preProgress.goalAchieved;
  const reachedOneWayGoal =
    Boolean(mission.isOneWayGoal && mission.goalPortId && port.id === mission.goalPortId);
  const isReturningHome =
    reachedOneWayGoal ||
    (state.hasDepartedLisbon && port.id === 'lisbon' && canCompleteAtLisbon);

  const nextState = {
    ...state,
    turnsWithoutPort: 0,
    isSpoiled: false,
    isDocked: true,
    currentPortId: port.id,
    visitedPorts,
    completedTurn: isReturningHome ? resolvedTurn : state.completedTurn,
    cardCompletedTurn: Math.max(state.cardCompletedTurn || 0, resolvedTurn),
    turnStep: isReturningHome ? 'done' : state.turnStep,
    status: isReturningHome ? 'returned' : state.status,
    logs: prependLogs(
      [
        {
          turn: resolvedTurn,
          dateLabel: turnInfo.label,
          type: 'dock',
          title: `${port.name} 기항지 입항`,
          detail: `${port.region} 입항 완료 (식수 부패 해제${port.specialty ? ` · 특산품: ${port.specialty}` : ''})`,
        },
      ],
      state.logs,
    ),
  };

  return { nextState, dockedPort: port };
}

/**
 * Step 3B: Complete Surrounding Activity and finalize the current turn.
 */
export function finishActivityTurn(state) {
  if (state.status !== 'active') return state;
  const resolvedTurn = state.activeTurn || Math.max(1, state.turn - 1);
  const missionMaxTurns = getMissionById(state.missionId).maxTurns;
  const nextStatus = resolvedTurn >= missionMaxTurns ? 'timeup' : 'active';

  return {
    ...state,
    cardCompletedTurn: Math.max(state.cardCompletedTurn || 0, resolvedTurn),
    completedTurn: resolvedTurn,
    turnStep: nextStatus === 'active' ? 'sail' : 'done',
    interactedThisTurn: false,
    status: nextStatus,
  };
}
