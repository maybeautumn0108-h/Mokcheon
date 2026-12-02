import {
  REPAIR_AMOUNT,
  REPAIR_COST,
  RESUPPLY_COST,
  getPortById,
} from '../data/ports.js';
import { getTurnInfo } from '../data/calendar.js';
import { evaluateMissionProgress, getMissionById } from '../data/missions.js';

export const INITIAL_FOOD = 140;
export const MAX_FOOD = 140;
export const MAX_LOGS = 15;

export function prependLogs(entries, existingLogs = []) {
  return [...entries, ...(existingLogs || [])].slice(0, MAX_LOGS);
}

/**
 * Port Shop: Resupply Food & Water to MAX_FOOD for 60 G (clears spoilage).
 */
export function buySupplies(state) {
  if (!state.isDocked || state.gold < RESUPPLY_COST) return state;
  const turnInfo = getTurnInfo(state.turn);
  return {
    ...state,
    gold: state.gold - RESUPPLY_COST,
    food: MAX_FOOD,
    turnsWithoutPort: 0,
    isSpoiled: false,
    logs: prependLogs(
      [
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: 'trade',
          title: `식량·식수 완충 (-${RESUPPLY_COST} G)`,
          detail: `식량·식수 ${MAX_FOOD} 회복 및 식수 부패 해제`,
        },
      ],
      state.logs,
    ),
  };
}

/**
 * Port Shop: Repair Hull +35 for 50 G.
 */
export function repairHull(state) {
  if (!state.isDocked || state.gold < REPAIR_COST || state.hull >= 100) return state;
  const nextHull = Math.min(100, state.hull + REPAIR_AMOUNT);
  const gained = nextHull - state.hull;
  const turnInfo = getTurnInfo(state.turn);
  return {
    ...state,
    gold: state.gold - REPAIR_COST,
    hull: nextHull,
    logs: prependLogs(
      [
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: 'trade',
          title: `선체 수리 (-${REPAIR_COST} G)`,
          detail: `선체 내구도 +${gained} 회복 (현재 ${nextHull})`,
        },
      ],
      state.logs,
    ),
  };
}

/**
 * Port Shop: Buy regional specialty item.
 */
export function buySpecialty(state) {
  if (!state.isDocked || !state.currentPortId) return state;
  const port = getPortById(state.currentPortId);
  if (!port || !port.specialty || state.gold < port.buyPrice) return state;

  const turnInfo = getTurnInfo(state.turn);
  const newItem = {
    id: `${port.id}-${Date.now()}-${state.cargo.length}`,
    portId: port.id,
    portName: port.name,
    region: port.region,
    name: port.specialty,
    buyPrice: port.buyPrice,
    multiplier: port.multiplier,
  };

  return {
    ...state,
    gold: state.gold - port.buyPrice,
    cargo: [...state.cargo, newItem],
    logs: prependLogs(
      [
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: 'trade',
          title: `특산품 매입: ${port.specialty} (-${port.buyPrice} G)`,
          detail: `${port.name}에서 매입 · 리스본 귀항 시 ${port.multiplier}배(${Math.round(
            port.buyPrice * port.multiplier,
          )} G) 정산`,
        },
      ],
      state.logs,
    ),
  };
}

/**
 * Emergency Cargo Sale at current docked port (recovers 1.0x purchase price).
 */
export function sellCargoItem(state, index) {
  if (!state.isDocked || index < 0 || index >= state.cargo.length) return state;
  const item = state.cargo[index];
  const nextCargo = state.cargo.filter((_, i) => i !== index);
  const turnInfo = getTurnInfo(state.turn);
  return {
    ...state,
    gold: state.gold + item.buyPrice,
    cargo: nextCargo,
    logs: prependLogs(
      [
        {
          turn: state.turn,
          dateLabel: turnInfo.label,
          type: 'trade',
          title: `화물 처분: ${item.name} (+${item.buyPrice} G)`,
          detail: '기항지 상인에게 매입 원가로 처분하여 자금을 확보했습니다.',
        },
      ],
      state.logs,
    ),
  };
}

/**
 * Final Settlement Grade Calculator.
 * - Any failure to reach the goal (stranded/sunk/timeup/incomplete) => 'F'
 * - 15-turn event mission (mission_event_cape): <=8 turns 'S', 9 'A', 10~11 'B', >=12 'C'
 * - Standard 30~40 turn round-trip missions: scored strictly on goal + totalScore
 */
export function computeVoyageGrade({
  outcomeType,
  mission,
  missionProgress,
  totalScore,
  turnsTaken = 1,
}) {
  const goalAchieved = outcomeType === 'returned' && Boolean(missionProgress?.goalAchieved);
  if (!goalAchieved) {
    return { grade: 'F', gradeTitle: '도착 실패' };
  }

  if (mission?.isOneWayGoal || (mission?.maxTurns ?? 30) <= 15) {
    if (turnsTaken <= 8) return { grade: 'S', gradeTitle: '전설의 항해왕' };
    if (turnsTaken === 9) return { grade: 'A', gradeTitle: '일등 항해사' };
    if (turnsTaken <= 11) return { grade: 'B', gradeTitle: '숙련 항해사' };
    return { grade: 'C', gradeTitle: '도전 항해사' };
  }

  if (totalScore >= 1300) {
    return { grade: 'S', gradeTitle: '전설의 항해왕' };
  }
  if (totalScore >= 1000) {
    return { grade: 'A', gradeTitle: '일등 항해사' };
  }
  if (totalScore >= 750) {
    return { grade: 'B', gradeTitle: '숙련 항해사' };
  }
  return { grade: 'C', gradeTitle: '도전 항해사' };
}

/**
 * Calculate final gold/score breakdown at voyage end.
 */
export function calculateFinalSettlement(state) {
  const mission = getMissionById(state.missionId);
  const missionProgress = evaluateMissionProgress(state, mission.id);
  const visitedMaluku = missionProgress.visitedMaluku;
  const turnsTaken = state.completedTurn || state.activeTurn || state.turn || 1;

  const cargoBreakdown = state.cargo.map((item) => {
    let appliedMultiplier = 0;
    if (state.status === 'returned') {
      appliedMultiplier = item.multiplier;
    } else if (state.status === 'timeup' && state.isDocked) {
      appliedMultiplier = 1.0;
    }
    const payout = Math.round(item.buyPrice * appliedMultiplier);
    return { ...item, appliedMultiplier, payout };
  });

  const cargoTotal = cargoBreakdown.reduce((sum, item) => sum + item.payout, 0);

  if (state.status === 'stranded' || state.status === 'sunk') {
    const gradeMeta = computeVoyageGrade({
      outcomeType: 'disaster',
      mission,
      missionProgress,
      totalScore: 0,
      turnsTaken,
    });
    return {
      outcomeType: 'disaster',
      mission,
      missionProgress,
      remainingGold: 0,
      cargoTotal: 0,
      resourceBonus: 0,
      missionBonus: 0,
      totalScore: 0,
      turnsTaken,
      visitedMaluku,
      cargoBreakdown,
      rankLabel: '조난 / 난파',
      ...gradeMeta,
    };
  }

  if (state.status === 'timeup' && !state.isDocked) {
    const gradeMeta = computeVoyageGrade({
      outcomeType: 'open_sea_timeup',
      mission,
      missionProgress,
      totalScore: 0,
      turnsTaken,
    });
    return {
      outcomeType: 'open_sea_timeup',
      mission,
      missionProgress,
      remainingGold: 0,
      cargoTotal: 0,
      resourceBonus: 0,
      missionBonus: 0,
      totalScore: 0,
      turnsTaken,
      visitedMaluku,
      cargoBreakdown,
      rankLabel: '망망대해 기한 종료 (도착 실패)',
      ...gradeMeta,
    };
  }

  if (state.status === 'timeup' && state.isDocked) {
    const totalScore = state.gold + cargoTotal;
    const gradeMeta = computeVoyageGrade({
      outcomeType: 'overseas_docked',
      mission,
      missionProgress,
      totalScore,
      turnsTaken,
    });
    return {
      outcomeType: 'overseas_docked',
      mission,
      missionProgress,
      remainingGold: state.gold,
      cargoTotal,
      resourceBonus: 0,
      missionBonus: 0,
      totalScore,
      turnsTaken,
      visitedMaluku,
      cargoBreakdown,
      rankLabel: '해외 기항지 정박 (목표 도착 실패)',
      ...gradeMeta,
    };
  }

  const resourceBonus = state.food + state.hull;
  const missionBonus = missionProgress.goalAchieved ? 300 : 0;
  const totalScore = state.gold + cargoTotal + resourceBonus + missionBonus;

  let rankLabel = '무사 귀항 항해사';
  if (mission.id === 'mission_event_cape') {
    rankLabel = missionProgress.goalAchieved
      ? '희망봉 개척 대영웅 (인도양의 문을 연 전설의 항해사!)'
      : '희망봉 도달 미완수';
  } else if (mission.id === 'mission_3') {
    rankLabel = missionProgress.goalAchieved
      ? '세계 일주 대제독 (마젤란·엘카노 완주!)'
      : '부분 항해 귀항 (세계 일주 조건 미달)';
  } else if (mission.id === 'mission_2') {
    rankLabel = missionProgress.goalAchieved
      ? '신항로 명차 대무역상 (서쪽 우회 완수!)'
      : '귀항 완료 (서쪽 아메리카·중국 조건 미달)';
  } else {
    rankLabel =
      visitedMaluku && totalScore >= 1400
        ? '전설의 항해 제독 (향료제도 완주)'
        : visitedMaluku
          ? '향료 무역 개척자 (말루쿠 달성)'
          : totalScore >= 900
            ? '노련한 상단 선장'
            : '무사 귀항 항해사';
  }

  const gradeMeta = computeVoyageGrade({
    outcomeType: 'returned',
    mission,
    missionProgress,
    totalScore,
    turnsTaken,
  });
  return {
    outcomeType: 'returned',
    mission,
    missionProgress,
    remainingGold: state.gold,
    cargoTotal,
    resourceBonus,
    missionBonus,
    totalScore,
    turnsTaken,
    visitedMaluku,
    cargoBreakdown,
    rankLabel,
    ...gradeMeta,
  };
}
