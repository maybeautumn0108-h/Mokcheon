import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Clock,
  FastForward,
  Flag,
  MapPin,
  Navigation,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import TopResourceBar from './components/TopResourceBar.jsx';
import DeckView from './components/DeckView.jsx';
import HelmWheel from './components/HelmWheel.jsx';
import BottomNav from './components/BottomNav.jsx';
import TurnResultModal from './components/TurnResultModal.jsx';
import SituationCardModal from './components/SituationCardModal.jsx';
import LobbyView from './components/LobbyView.jsx';
import ActivityStepPanel from './components/ActivityStepPanel.jsx';
import TurnTransitionOverlay from './components/TurnTransitionOverlay.jsx';
import VoyageTrailMap from './components/VoyageTrailMap.jsx';

const SettlementModal = lazy(() => import('./components/SettlementModal.jsx'));
const QuadrantTab = lazy(() => import('./components/QuadrantTab.jsx'));
const TradeShopTab = lazy(() => import('./components/TradeShopTab.jsx'));
const SettingsTab = lazy(() => import('./components/SettingsTab.jsx'));
const TeacherModeView = lazy(() => import('./components/TeacherModeView.jsx'));
const InteractionModal = lazy(() => import('./components/InteractionModal.jsx'));
const MissionBriefingModal = lazy(() => import('./components/MissionBriefingModal.jsx'));
const MissionSuccessTributeModal = lazy(() => import('./components/MissionSuccessTributeModal.jsx'));
const PortArrivalModal = lazy(() => import('./components/PortArrivalModal.jsx'));
const VoyageEndedView = lazy(() => import('./components/VoyageEndedView.jsx'));

import { drawThreeSituationCards } from './data/situationCards.js';
import { getTurnInfo } from './data/calendar.js';
import { evaluateMissionProgress, getMissionById } from './data/missions.js';
import {
  applySituationCardToState,
  buySpecialty,
  buySupplies,
  calculateFinalSettlement,
  computePlannedMove,
  createInitialGameState,
  enterPortInActivity,
  executeSailTurn,
  findNearbyPort,
  finishActivityTurn,
  getNearbyFleets,
  holdPositionTurn,
  isDirectionImmediatelyBlocked,
  prependLogs,
  repairHull,
  sellCargoItem,
} from './engine/navigation.js';
import {
  clearLocalGameState,
  getDemoRivalFleets,
  getOrCreateClientId,
  isFleetOffline,
  isSupabaseConfigured,
  loadLocalGameState,
  saveLocalGameState,
} from './engine/fleetSync.js';
import { useRoomSync } from './hooks/useRoomSync.js';
import { useAiRoomDriver } from './hooks/useAiRoomDriver.js';
import { useInteractionController } from './hooks/useInteractionController.js';

function getEndMeta(status, missionId) {
  const mission = getMissionById(missionId);
  if (status === 'returned') {
    if (mission.id === 'mission_event_cape') {
      return {
        title: '희망봉 정복 대성공!',
        tone: 'emerald',
        desc: `${mission.maxTurns}턴 이내에 희망봉에 도착하여 전설의 항해사로 추앙받았습니다!`,
      };
    }
    return {
      title: '리스본 무사 귀항 성공!',
      tone: 'emerald',
      desc: `${mission.maxTurns}턴 이내에 리스본으로 복귀하여 최종 정산을 완료했습니다.`,
    };
  }
  if (status === 'timeup') {
    return {
      title: `${mission.maxTurns}턴 항해 기한 종료`,
      tone: 'amber',
      desc: `${mission.maxTurns}턴 항해 기간이 모두 경과했습니다. 최종 정산 결과를 확인하세요.`,
    };
  }
  if (status === 'stranded') {
    return {
      title: '식량·식수 고갈로 조난',
      tone: 'rose',
      desc: '식량과 식수가 바닥났습니다. 8턴 이내 기항지 보급 전략을 세워 다시 도전하세요.',
    };
  }
  if (status === 'sunk') {
    return {
      title: '선체 파손으로 난파',
      tone: 'rose',
      desc: '연안 좌초 피해가 누적되어 항해를 계속할 수 없습니다.',
    };
  }
  return null;
}

export default function App() {
  const savedSnapshot = useMemo(() => loadLocalGameState(), []);
  const [gameState, setGameState] = useState(
    () => savedSnapshot?.state || createInitialGameState(),
  );
  const [playMode, setPlayMode] = useState(
    () => savedSnapshot?.meta?.playMode || 'lobby',
  );
  const [joinedLobbyRoom, setJoinedLobbyRoom] = useState(
    () => Boolean(savedSnapshot?.meta?.joinedLobbyRoom),
  );
  const [isSpectatorHost, setIsSpectatorHost] = useState(
    () => Boolean(savedSnapshot?.meta?.isSpectatorHost),
  );

  const [activeTab, setActiveTab] = useState('helm');
  const [isSailing, setIsSailing] = useState(false);
  const [turnOutcome, setTurnOutcome] = useState(null);
  const [drawnCards, setDrawnCards] = useState(null);
  const [cardHintBanner, setCardHintBanner] = useState(null);
  const [dockToast, setDockToast] = useState(null);
  const [turnToast, setTurnToast] = useState(null);
  const [showSettlement, setShowSettlement] = useState(false);

  const [clientId] = useState(() => getOrCreateClientId());
  const [roomCode, setRoomCode] = useState(
    () => savedSnapshot?.meta?.roomCode || 'HIST-101',
  );
  const [teamName, setTeamName] = useState(
    () => savedSnapshot?.meta?.teamName || '1조 콜럼버스',
  );
  const [showDemoRivals, setShowDemoRivals] = useState(false);
  const [isTeacherMode, setIsTeacherMode] = useState(false);
  const [turnTransition, setTurnTransition] = useState(null);
  const [showMissionBriefing, setShowMissionBriefing] = useState(false);
  const [showPositionCheckMap, setShowPositionCheckMap] = useState(false);
  const [showSuccessTribute, setShowSuccessTribute] = useState(false);
  const [arrivedPortModal, setArrivedPortModal] = useState(null);

  const sailTimerRef = useRef(null);
  const turnAnimTimerRef = useRef(null);
  const hasAutoOpenedEndRef = useRef(false);
  const interactionCallbacksRef = useRef({
    clearInteractionUi: () => {},
    dismissPriorInteractions: () => {},
  });

  const cleanRoom = roomCode.trim() || 'HIST-101';

  useEffect(() => {
    return () => {
      if (sailTimerRef.current) clearTimeout(sailTimerRef.current);
      if (turnAnimTimerRef.current) clearTimeout(turnAnimTimerRef.current);
    };
  }, []);

  const triggerTurnTransition = useCallback((turnNumber) => {
    if (turnAnimTimerRef.current) clearTimeout(turnAnimTimerRef.current);
    setTurnTransition({ turn: turnNumber, key: `${turnNumber}-${Date.now()}` });
    turnAnimTimerRef.current = setTimeout(() => {
      setTurnTransition(null);
    }, 2200);
  }, []);

  useEffect(() => {
    saveLocalGameState(gameState, {
      playMode,
      joinedLobbyRoom,
      isSpectatorHost,
      roomCode: cleanRoom,
      teamName,
    });
  }, [gameState, playMode, joinedLobbyRoom, isSpectatorHost, cleanRoom, teamName]);

  const handleResetRoomUi = useCallback(() => {
    setTurnOutcome(null);
    setDrawnCards(null);
    setShowSettlement(false);
    interactionCallbacksRef.current.clearInteractionUi();
  }, []);

  const handleClearTurnModals = useCallback(() => {
    setTurnOutcome(null);
    setDrawnCards(null);
    interactionCallbacksRef.current.clearInteractionUi();
  }, []);

  const handleRoomTurnStarted = useCallback(
    (turnNum, { showToast } = {}) => {
      triggerTurnTransition(turnNum);
      if (showToast) setTurnToast(`제${turnNum}턴이 시작되었습니다!`);
    },
    [triggerTurnTransition],
  );

  const handleActivityPhaseOpened = useCallback(() => {
    setTurnToast('전원 카드 완료! 3단계 주변활동(기항지·교역·전투)이 열렸습니다!');
    setTurnOutcome(null);
    setDrawnCards(null);
  }, []);

  const handleOpenMissionBriefing = useCallback(() => {
    setShowMissionBriefing(true);
  }, []);

  const handleDismissPriorInteractions = useCallback((list, currentTurn) => {
    interactionCallbacksRef.current.dismissPriorInteractions(list, currentTurn);
  }, []);

  // Synchronize room, fleets, simultaneous-turn barriers, and Teacher Mode
  const {
    isOnlineSession,
    roomMeta,
    setRoomPeersMap,
    interactions,
    setInteractions,
    realFleets,
    onlineRealFleets,
    isHost,
    nowTick,
    teacherAllRooms,
    teacherAllFleetsByRoom,
    teacherOpenInteractions,
    channelRef,
    sendPingRef,
    handleJoinOnlineRoom,
    handleJoinAsTeacherHost,
    removeSelfFromOnlineRoom,
    handleKickFleet,
    handleCreateBatchRooms,
    handleChangeRoomMission,
    handleAddAiFleet,
    handleStartRoomByCode,
    handleBatchStartWaiting,
    handleForceOpenActivityByCode,
    handleClearInteractionsByCode,
    handleForceNextTurnByCode,
    handleResetRoomByCode,
    handleDeleteRoomByCode,
    handleHostStartVoyage,
    handleForceOpenActivity,
    handleForceNextTurn,
  } = useRoomSync({
    clientId,
    cleanRoom,
    teamName,
    playMode,
    setPlayMode,
    joinedLobbyRoom,
    setJoinedLobbyRoom,
    isSpectatorHost,
    setIsSpectatorHost,
    isTeacherMode,
    setIsTeacherMode,
    gameState,
    setGameState,
    onResetRoomUi: handleResetRoomUi,
    onClearTurnModals: handleClearTurnModals,
    onTurnStarted: handleRoomTurnStarted,
    onActivityPhaseOpened: handleActivityPhaseOpened,
    onOpenMissionBriefing: handleOpenMissionBriefing,
    onDismissPriorInteractions: handleDismissPriorInteractions,
  });

  // Autonomous AI Fleet Driver (TeacherMode primary + Host/First-human backup)
  useAiRoomDriver({
    isTeacherMode,
    teacherAllRooms,
    teacherAllFleetsByRoom,
    teacherOpenInteractions,
    isOnlineSession,
    roomMeta,
    realFleets,
    onlineRealFleets,
    interactions,
    cleanRoom,
    clientId,
    isHost,
    setRoomPeersMap,
    setInteractions,
    channelRef,
    sendPingRef,
  });

  // Ship-to-ship Trade & Best-of-3 RPS Battle Controller
  const {
    draftTradePeer,
    setDraftTradePeer,
    activeInteraction,
    getPeerGuard,
    clearInteractionUi,
    dismissPriorInteractions,
    triggerSoloAmbushIfEligible,
    handleSendTradeOffer,
    handleStartBattle,
    handleAcceptTrade,
    handleDeclineInteraction,
    handleCancelInteraction,
    handleAcceptBattle,
    handleFleeBattle,
    handleSubmitRpsChoice,
    handleCloseCompletedInteraction,
  } = useInteractionController({
    clientId,
    cleanRoom,
    teamName,
    playMode,
    isSpectatorHost,
    showDemoRivals,
    roomMeta,
    interactions,
    setInteractions,
    nowTick,
    gameState,
    setGameState,
    channelRef,
    setTurnToast,
  });

  useEffect(() => {
    interactionCallbacksRef.current = {
      clearInteractionUi,
      dismissPriorInteractions,
    };
  }, [clearInteractionUi, dismissPriorInteractions]);

  // Derived Navigation State
  const allFleets = useMemo(() => {
    const demos = showDemoRivals ? getDemoRivalFleets(gameState.turn) : [];
    const byId = new Map();
    for (const f of demos) byId.set(f.clientId, f);
    for (const f of realFleets) byId.set(f.clientId, f);
    return Array.from(byId.values()).sort((a, b) => b.turn - a.turn || b.gold - a.gold);
  }, [realFleets, showDemoRivals, gameState.turn]);

  const otherFleets = useMemo(
    () => allFleets.filter((f) => f.clientId !== clientId && !isFleetOffline(f, nowTick)),
    [allFleets, clientId, nowTick],
  );

  const windEval = useMemo(() => computePlannedMove(gameState), [gameState]);

  const nearbyFleets = useMemo(
    () =>
      getNearbyFleets(
        gameState.lat,
        gameState.lon,
        gameState.headingDeg,
        otherFleets,
        undefined,
        windEval?.degPerCm || 10,
      ),
    [gameState.lat, gameState.lon, gameState.headingDeg, otherFleets, windEval?.degPerCm],
  );
  const isBlockedAhead = useMemo(
    () => isDirectionImmediatelyBlocked(gameState.lat, gameState.lon, gameState.headingDeg),
    [gameState.lat, gameState.lon, gameState.headingDeg],
  );
  const nearbyPort = useMemo(
    () => findNearbyPort(gameState.lat, gameState.lon, gameState.missionId),
    [gameState.lat, gameState.lon, gameState.missionId],
  );
  const settlement = useMemo(
    () => (gameState.status !== 'active' ? calculateFinalSettlement(gameState) : null),
    [gameState],
  );

  const turnStep = gameState.turnStep || 'sail';
  const isWaitingForActivityOpen =
    playMode === 'online' &&
    gameState.status === 'active' &&
    turnStep === 'activity' &&
    roomMeta.turnPhase === 'sail_card';

  const isWaitingForOthers =
    playMode === 'online' &&
    gameState.status === 'active' &&
    turnStep === 'sail' &&
    (gameState.completedTurn ?? 0) >= roomMeta.currentTurn &&
    !drawnCards &&
    !turnOutcome &&
    !isSailing;

  const canSail =
    gameState.status === 'active' &&
    turnStep === 'sail' &&
    !isSailing &&
    !drawnCards &&
    !isWaitingForOthers;

  // --- Player Session & Turn Handlers ---

  const openEndGameModal = (nextState) => {
    if (
      nextState.status === 'returned' &&
      evaluateMissionProgress(nextState, nextState.missionId).goalAchieved
    ) {
      setShowSuccessTribute(true);
    } else {
      setShowSettlement(true);
    }
  };

  const handleStartSoloPractice = (soloMissionId = 'mission_1') => {
    setIsSpectatorHost(false);
    setJoinedLobbyRoom(false);
    setShowDemoRivals(true);
    setPlayMode('solo');
    setGameState(createInitialGameState(soloMissionId));
    setActiveTab('helm');
    setShowMissionBriefing(true);
    triggerTurnTransition(1);
  };

  const handleLeaveToLobby = async () => {
    if (sailTimerRef.current) clearTimeout(sailTimerRef.current);
    const wasPlayer = isOnlineSession && !isSpectatorHost;
    setIsSailing(false);
    setTurnOutcome(null);
    setDrawnCards(null);
    setShowSettlement(false);
    setShowSuccessTribute(false);
    clearInteractionUi();
    setPlayMode('lobby');
    setJoinedLobbyRoom(false);
    setIsSpectatorHost(false);

    if (wasPlayer) {
      await removeSelfFromOnlineRoom();
    }
  };

  const handleReset = () => {
    if (sailTimerRef.current) clearTimeout(sailTimerRef.current);
    setIsSailing(false);
    setTurnOutcome(null);
    setDrawnCards(null);
    setCardHintBanner(null);
    setDockToast(null);
    setTurnToast(null);
    setShowSettlement(false);
    setShowSuccessTribute(false);
    clearInteractionUi();
    clearLocalGameState();
    setGameState((prev) => createInitialGameState(prev.missionId || 'mission_1'));
    setActiveTab('helm');
    if (playMode === 'online') {
      setPlayMode('lobby');
      setJoinedLobbyRoom(false);
    }
  };

  // Step 1: Sail or Hold Position
  const handleSail = () => {
    if (!canSail) return;
    setDockToast(null);
    setTurnToast(null);
    setCardHintBanner(null);
    setIsSailing(true);
    sailTimerRef.current = setTimeout(() => {
      setGameState((prev) => {
        const { nextState, outcome } = executeSailTurn(prev);
        setTurnOutcome(outcome);
        return nextState;
      });
      setIsSailing(false);
    }, 1900);
  };

  const handleHoldPosition = () => {
    if (!canSail) return;
    setDockToast(null);
    setTurnToast(null);
    setCardHintBanner(null);
    setGameState((prev) => {
      const next = holdPositionTurn(prev);
      if (next.status !== 'active') {
        openEndGameModal(next);
      } else {
        setDrawnCards(drawThreeSituationCards());
      }
      return next;
    });
  };

  const handleCloseTurnModal = () => {
    const wasActive = gameState.status === 'active';
    setTurnOutcome(null);
    if (wasActive) {
      setDrawnCards(drawThreeSituationCards());
    } else {
      openEndGameModal(gameState);
    }
  };

  // Step 2: Confirm Situation Card -> transitions to Step 3 (Surrounding Activity)
  const handleConfirmCard = (card) => {
    const { nextState, hintText } = applySituationCardToState(gameState, card);
    setGameState(nextState);
    setDrawnCards(null);
    if (hintText) setCardHintBanner(hintText);
    if (nextState.status !== 'active') {
      openEndGameModal(nextState);
      return;
    }
    triggerSoloAmbushIfEligible(nextState, windEval?.degPerCm || 10);
  };

  useEffect(() => {
    if (gameState.status !== 'active' && !isSailing && !turnOutcome && !drawnCards) {
      if (!hasAutoOpenedEndRef.current) {
        hasAutoOpenedEndRef.current = true;
        openEndGameModal(gameState);
      }
    } else if (gameState.status === 'active') {
      hasAutoOpenedEndRef.current = false;
    }
  }, [gameState, isSailing, turnOutcome, drawnCards]);

  // Step 3: Port Visit & Finish Activity
  const handleEnterPort = () => {
    const { nextState, dockedPort } = enterPortInActivity(gameState);
    setGameState(nextState);
    if (nextState.status !== 'active') {
      openEndGameModal(nextState);
      return;
    }
    if (dockedPort) {
      setArrivedPortModal(dockedPort);
      setDockToast(`${dockedPort.name} 입항 완료! 교역소에서 보급과 특산품을 거래하세요.`);
    }
  };

  const handleFinishActivity = () => {
    setGameState((prev) => {
      const next = finishActivityTurn(prev);
      if (next.status !== 'active') {
        openEndGameModal(next);
      } else if (playMode === 'solo') {
        triggerTurnTransition(next.turn);
      }
      return next;
    });
  };

  const handleRecordObservation = (record) => {
    const activeObsTurn =
      playMode === 'online'
        ? roomMeta.currentTurn
        : gameState.turnStep === 'sail' && !isWaitingForOthers
          ? gameState.turn
          : gameState.activeTurn || gameState.turn;
    const turnInfo = getTurnInfo(activeObsTurn);
    const title =
      record.hemisphere === 'north'
        ? `사분의 관측: 북극성 고도 ${record.measuredDeg.toFixed(1)}°`
        : `사분의 관측: 정오 태양 고도 ${record.measuredDeg.toFixed(1)}°`;
    const detail =
      record.hemisphere === 'north'
        ? `추정 위도: 북위 ${record.measuredDeg.toFixed(1)}°N (${record.precisionLabel})`
        : `적위 ${record.declination > 0 ? `+${record.declination}°` : `${record.declination}°`} · 남위 계산기로 위도를 도출하세요`;

    setGameState((prev) => ({
      ...prev,
      quadrantLockedTurn: activeObsTurn,
      quadrantLastRecord: record,
      logs: prependLogs(
        [
          {
            turn: activeObsTurn,
            dateLabel: turnInfo.label,
            type: 'obs',
            title,
            detail,
          },
        ],
        prev.logs,
      ),
    }));
  };

  const handleUnlockQuadrant = (cost = 5) => {
    setGameState((prev) => {
      if (prev.status !== 'active' || prev.food < cost) return prev;
      const nextFood = Math.max(0, prev.food - cost);
      return {
        ...prev,
        food: nextFood,
        status: nextFood <= 0 ? 'stranded' : prev.status,
        quadrantLockedTurn: null,
      };
    });
  };

  if (isTeacherMode) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-slate-950 text-slate-300 flex items-center justify-center text-sm font-bold">교사 관제 화면 불러오는 중...</div>}>
        <TeacherModeView
          activeRoomCode={cleanRoom}
          allRooms={teacherAllRooms}
          allFleetsByRoom={teacherAllFleetsByRoom}
          onBackToStudent={() => {
            setIsTeacherMode(false);
            if (isSpectatorHost) setPlayMode('lobby');
          }}
          onCreateBatchRooms={handleCreateBatchRooms}
          onBatchStartWaiting={handleBatchStartWaiting}
          onStartRoom={handleStartRoomByCode}
          onForceOpenActivityRoom={handleForceOpenActivityByCode}
          onForceNextTurnRoom={handleForceNextTurnByCode}
          onResetRoom={handleResetRoomByCode}
          onKickFleet={handleKickFleet}
          onDeleteRoom={handleDeleteRoomByCode}
          onChangeRoomMission={handleChangeRoomMission}
          onClearInteractionsRoom={handleClearInteractionsByCode}
          onAddAiFleet={handleAddAiFleet}
        />
      </Suspense>
    );
  }

  if (playMode === 'lobby') {
    return (
      <LobbyView
        roomCode={roomCode}
        onChangeRoomCode={setRoomCode}
        teamName={teamName}
        onChangeTeamName={setTeamName}
        joinedRoom={joinedLobbyRoom}
        roomMeta={roomMeta}
        realFleets={onlineRealFleets}
        myClientId={clientId}
        isOnlineSync={isSupabaseConfigured}
        onJoinOnlineRoom={handleJoinOnlineRoom}
        onJoinAsTeacherHost={handleJoinAsTeacherHost}
        onStartSoloPractice={handleStartSoloPractice}
        onLeaveRoom={handleLeaveToLobby}
        onHostStartVoyage={handleHostStartVoyage}
        onChangeRoomMission={(mid) => handleChangeRoomMission(cleanRoom, mid)}
        onKickFleet={(cid) => handleKickFleet(cleanRoom, cid)}
        onOpenTeacherMode={() => setIsTeacherMode(true)}
      />
    );
  }

  const endMeta = getEndMeta(gameState.status, gameState.missionId);
  const positionCheckInterval = getMissionById(gameState.missionId).positionCheckInterval || 3;
  const cardsReadyCount = onlineRealFleets.filter(
    (f) =>
      f.status !== 'active' ||
      (f.cardCompletedTurn ?? 0) >= roomMeta.currentTurn ||
      (f.completedTurn ?? 0) >= roomMeta.currentTurn,
  ).length;
  const readyCount = onlineRealFleets.filter(
    (f) => f.status !== 'active' || (f.completedTurn ?? 0) >= roomMeta.currentTurn,
  ).length;
  const displayTurn =
    playMode === 'online'
      ? roomMeta.currentTurn
      : gameState.turnStep === 'sail' && !isWaitingForOthers
        ? gameState.turn
        : gameState.activeTurn || gameState.turn;

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex justify-center">
      <div className="w-full max-w-md min-h-dvh flex flex-col bg-slate-950 border-x border-slate-900 shadow-2xl">
        <TopResourceBar
          state={gameState}
          displayTurn={displayTurn}
          canReset={playMode === 'solo'}
          onReset={handleReset}
          onOpenBriefing={() => setShowMissionBriefing(true)}
        />

        <main className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
          {/* Synchronized Turn Waiting Banner */}
          {isWaitingForOthers && (
            <div className="rounded-2xl border border-amber-400/50 bg-amber-950/45 p-3.5 space-y-2.5 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-amber-300">
                  <Clock className="w-4 h-4 animate-pulse" />
                  <span>
                    제{gameState.completedTurn}턴 완료! 다른 선단 대기 중 ({readyCount}/
                    {Math.max(1, onlineRealFleets.length)}팀)
                  </span>
                </div>
                {isHost && (
                  <button
                    type="button"
                    onClick={handleForceNextTurn}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 px-2 py-1 text-[10px] font-black text-slate-950 cursor-pointer"
                  >
                    <FastForward className="w-3 h-3" />
                    강제 진행
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {onlineRealFleets.map((f) => {
                  const done =
                    f.status !== 'active' || (f.completedTurn ?? 0) >= roomMeta.currentTurn;
                  return (
                    <span
                      key={f.clientId}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        done
                          ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Clock className="w-3 h-3 text-amber-400" />
                      )}
                      {f.teamName}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {turnToast && !isWaitingForOthers && (
            <div className="rounded-xl border border-sky-400/50 bg-sky-950/45 px-3 py-2 text-xs font-bold text-sky-200 flex items-center justify-between">
              <span>{turnToast}</span>
              <button
                type="button"
                onClick={() => setTurnToast(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {endMeta && activeTab !== 'helm' && (
            <div
              className={`rounded-2xl border p-3.5 ${
                endMeta.tone === 'emerald'
                  ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-100'
                  : endMeta.tone === 'amber'
                    ? 'border-amber-500/50 bg-amber-950/40 text-amber-100'
                    : 'border-rose-500/50 bg-rose-950/40 text-rose-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black flex items-center gap-1.5">
                  <Flag className="w-4 h-4" />
                  {endMeta.title}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowSettlement(true)}
                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-black text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    정산표
                  </button>
                  {playMode === 'solo' && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900/80 border border-slate-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      새 항해
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs opacity-90 mt-1">{endMeta.desc}</p>
            </div>
          )}

          {dockToast && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Anchor className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{dockToast}</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('log')}
                className="shrink-0 rounded-lg bg-emerald-500/25 border border-emerald-400/50 px-2 py-1 text-[11px] font-black text-emerald-200 cursor-pointer"
              >
                교역소
              </button>
            </div>
          )}

          {cardHintBanner && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-950/45 px-3 py-2 text-xs text-sky-200 flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{cardHintBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setCardHintBanner(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'helm' && (
            <>
              {gameState.status === 'active' &&
                turnStep !== 'sail' &&
                (gameState.activeTurn || 0) > 0 &&
                (gameState.activeTurn || 0) % positionCheckInterval === 0 && (
                  <div className="rounded-xl border border-sky-400/50 bg-sky-950/50 px-3 py-2 text-xs text-sky-100 flex items-center justify-between gap-2 shadow">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-sky-400 shrink-0" />
                      <span>
                        <strong>제{gameState.activeTurn}턴 정기 위치 확인 ({positionCheckInterval}턴 주기):</strong> 지도로 현재 위치를 파악하세요!
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPositionCheckMap(true)}
                      className="shrink-0 rounded-lg bg-sky-500 hover:bg-sky-400 px-2.5 py-1 text-[11px] font-black text-slate-950 cursor-pointer"
                    >
                      위치 지도 보기
                    </button>
                  </div>
                )}

              {(gameState.nextTurnBonusCm > 0 || gameState.nextTurnMaxCm !== null) && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-950/35 px-3 py-1.5 text-[11px] font-bold text-amber-200 text-center">
                  {gameState.nextTurnBonusCm > 0
                    ? `상황 카드 효과 적용 중: 이번 턴 이동 거리 +${gameState.nextTurnBonusCm.toFixed(1)} cm`
                    : `무풍대 효과 적용 중: 이번 턴 최대 ${gameState.nextTurnMaxCm.toFixed(1)} cm 이동 제한`}
                </div>
              )}

              {gameState.status !== 'active' && settlement ? (
                <Suspense fallback={null}>
                  <VoyageEndedView
                    state={gameState}
                    settlement={settlement}
                    endMeta={endMeta}
                    playMode={playMode}
                    readyCount={readyCount}
                    totalFleets={onlineRealFleets.length}
                    onOpenSettlement={() => setShowSettlement(true)}
                    onLeaveOrReset={playMode === 'solo' ? handleReset : handleLeaveToLobby}
                  />
                </Suspense>
              ) : (
                <>
                  <DeckView
                    lat={gameState.lat}
                    lon={gameState.lon}
                    headingDeg={gameState.headingDeg}
                    windToDeg={windEval.windToDeg}
                    isSailing={isSailing}
                    nearbyPort={nearbyPort}
                    nearbyFleets={nearbyFleets}
                    weatherId={gameState.weatherId}
                    isBlockedAhead={isBlockedAhead}
                    degPerCm={windEval?.degPerCm || 10}
                  />

                  {turnStep === 'activity' ? (
                    isWaitingForActivityOpen ? (
                      <section className="rounded-2xl border border-sky-400/50 bg-sky-950/45 p-4 space-y-3 shadow-lg">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-black text-sky-200">
                            <Clock className="w-4 h-4 text-sky-400 animate-pulse" />
                            <span>
                              2단계(카드) 완료! 전원 카드 완료 후 3단계 동시 개방 ({cardsReadyCount}/
                              {Math.max(1, onlineRealFleets.length)}팀)
                            </span>
                          </div>
                          {isHost && (
                            <button
                              type="button"
                              onClick={handleForceOpenActivity}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-500 hover:bg-sky-400 px-2 py-1 text-[10px] font-black text-slate-950 cursor-pointer"
                            >
                              <FastForward className="w-3 h-3" />
                              강제 개방
                            </button>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          모든 선단이 이번 턴 항해와 상황 카드 선택을 마쳐야 정확한 선박 위치가 확정되어
                          3단계(기항지 방문·선박 교역/전투)가 동시에 열립니다.
                        </p>

                        <div className="flex flex-wrap gap-1.5">
                          {onlineRealFleets.map((f) => {
                            const cardDone =
                              f.status !== 'active' ||
                              (f.cardCompletedTurn ?? 0) >= roomMeta.currentTurn ||
                              (f.completedTurn ?? 0) >= roomMeta.currentTurn;
                            return (
                              <span
                                key={f.clientId}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                  cardDone
                                    ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                                    : 'border-slate-700 bg-slate-900 text-slate-300'
                                }`}
                              >
                                {cardDone ? (
                                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Clock className="w-3 h-3 text-sky-400" />
                                )}
                                {f.teamName}
                              </span>
                            );
                          })}
                        </div>
                      </section>
                    ) : (
                      <ActivityStepPanel
                        activeTurn={gameState.activeTurn || Math.max(1, gameState.turn - 1)}
                        nearbyPort={nearbyPort}
                        isDocked={gameState.isDocked}
                        nearbyFleets={nearbyFleets}
                        interactedThisTurn={Boolean(gameState.interactedThisTurn)}
                        getPeerGuard={getPeerGuard}
                        onEnterPort={handleEnterPort}
                        onOpenTradeShop={() => setActiveTab('log')}
                        onStartTrade={(peer) => setDraftTradePeer(peer)}
                        onStartBattle={handleStartBattle}
                        onFinishTurn={handleFinishActivity}
                      />
                    )
                  ) : (
                    <>
                      <HelmWheel
                        headingDeg={gameState.headingDeg}
                        onChangeHeading={(headingDeg) =>
                          setGameState((prev) => ({ ...prev, headingDeg }))
                        }
                        windEval={windEval}
                        disabled={!canSail}
                      />

                      <div className="space-y-2 pt-0.5">
                        {canSail && isBlockedAhead && !nearbyPort?.isSmallIsland && (
                          <div className="rounded-xl border border-amber-400/50 bg-amber-950/45 px-3 py-2 text-xs font-bold text-amber-200 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>
                              현재 방위({String(gameState.headingDeg).padStart(3, '0')}°) 바로 앞은 해안입니다. 이대로 출항하면 해안을 따라 연안 우회 항해를 진행합니다.
                            </span>
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={!canSail}
                          onClick={handleSail}
                          className={`w-full flex items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-black shadow-lg transition ${
                            canSail
                              ? 'bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 cursor-pointer'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          <Navigation className="w-4 h-4" />
                          <span>
                            {isWaitingForOthers
                              ? '다른 선단 턴 종료 대기 중...'
                              : isSailing
                                ? '항해 진행 중...'
                                : `1단계 항해 실행 (자로 ${windEval.effectiveCm.toFixed(1)} cm)`}
                          </span>
                        </button>

                        {canSail && (nearbyPort || nearbyFleets.length > 0) && (
                          <button
                            type="button"
                            onClick={handleHoldPosition}
                            className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/35 hover:bg-emerald-950/55 py-2.5 text-xs font-bold text-emerald-200 transition cursor-pointer"
                          >
                            <Anchor className="w-3.5 h-3.5" />
                            <span>
                              이동 없이 현 해역 유지 (바로 2단계 카드 · 3단계 주변활동)
                            </span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}

          <Suspense fallback={null}>
            {activeTab === 'quadrant' && (
              <QuadrantTab
                lat={gameState.lat}
                currentTurn={displayTurn}
                maxTurns={getMissionById(gameState.missionId).maxTurns}
                weatherId={gameState.weatherId}
                food={gameState.food}
                isLocked={
                  gameState.quadrantLockedTurn === displayTurn &&
                  Boolean(gameState.quadrantLastRecord)
                }
                lockedRecord={gameState.quadrantLastRecord || null}
                onRecordObservation={handleRecordObservation}
                onUnlockQuadrant={handleUnlockQuadrant}
              />
            )}

            {activeTab === 'log' && (
              <TradeShopTab
                state={gameState}
                onBuySupplies={() => setGameState((prev) => buySupplies(prev))}
                onRepairHull={() => setGameState((prev) => repairHull(prev))}
                onBuySpecialty={() => setGameState((prev) => buySpecialty(prev))}
                onSellCargo={(idx) => setGameState((prev) => sellCargoItem(prev, idx))}
              />
            )}

            {activeTab === 'fleet' && (
              <SettingsTab
                roomCode={roomCode}
                roomMeta={roomMeta}
                playMode={playMode}
                onChangeRoomCode={setRoomCode}
                teamName={teamName}
                onChangeTeamName={setTeamName}
                showDemoRivals={showDemoRivals}
                onToggleDemoRivals={() => setShowDemoRivals((v) => !v)}
                isOnlineSync={isSupabaseConfigured}
                onLeaveToLobby={handleLeaveToLobby}
                onOpenTeacherMode={() => setIsTeacherMode(true)}
              />
            )}
          </Suspense>
        </main>

        <BottomNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          highlightTradeShop={gameState.status === 'active' && Boolean(gameState.isDocked || nearbyPort)}
        />
      </div>

      <TurnResultModal outcome={turnOutcome} state={gameState} onClose={handleCloseTurnModal} />
      <Suspense fallback={null}>
        {arrivedPortModal && (
          <PortArrivalModal
            port={arrivedPortModal}
            state={gameState}
            onOpenTradeShop={() => {
              setArrivedPortModal(null);
              setActiveTab('log');
            }}
            onClose={() => setArrivedPortModal(null)}
          />
        )}
      </Suspense>
      {drawnCards && (
        <SituationCardModal
          key={`cards-turn-${gameState.turn}`}
          cards={drawnCards}
          onConfirmCard={handleConfirmCard}
        />
      )}
      <Suspense fallback={null}>
        {(draftTradePeer || activeInteraction) && (
          <InteractionModal
            draftTradePeer={draftTradePeer}
            activeInteraction={activeInteraction}
            myClientId={clientId}
            gameState={gameState}
            onSendTradeOffer={handleSendTradeOffer}
            onAcceptTrade={handleAcceptTrade}
            onDeclineInteraction={handleDeclineInteraction}
            onCancelInteraction={handleCancelInteraction}
            onAcceptBattle={handleAcceptBattle}
            onFleeBattle={handleFleeBattle}
            onSubmitRpsChoice={handleSubmitRpsChoice}
            onCloseCompleted={handleCloseCompletedInteraction}
          />
        )}
        {showSuccessTribute && settlement && (
          <MissionSuccessTributeModal
            settlement={settlement}
            state={gameState}
            teamName={teamName}
            onViewSettlement={() => {
              setShowSuccessTribute(false);
              setShowSettlement(true);
            }}
          />
        )}
        {showSettlement && (
          <SettlementModal
            settlement={settlement}
            state={gameState}
            teamName={teamName}
            canReset={playMode === 'solo'}
            onReset={handleReset}
            onClose={() => setShowSettlement(false)}
          />
        )}
        {showMissionBriefing && (
          <MissionBriefingModal
            missionId={gameState.missionId}
            onClose={() => setShowMissionBriefing(false)}
          />
        )}
        {showPositionCheckMap && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3">
            <div className="w-full max-w-lg rounded-2xl border border-sky-500/40 bg-slate-900 p-4 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <div className="text-sm font-black text-sky-300 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" />
                  제{gameState.activeTurn || gameState.turn}턴 정기 위치 확인 ({positionCheckInterval}턴 주기)
                </div>
                <button
                  type="button"
                  onClick={() => setShowPositionCheckMap(false)}
                  className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <VoyageTrailMap
                state={gameState}
                title={`제${gameState.activeTurn || gameState.turn}턴 현재 위치 및 항로`}
                coordLabel="현재 위치"
                defaultExpanded
              />
              <button
                type="button"
                onClick={() => setShowPositionCheckMap(false)}
                className="w-full rounded-xl bg-sky-500 hover:bg-sky-400 py-2.5 text-sm font-black text-slate-950 cursor-pointer"
              >
                위치 확인 완료
              </button>
            </div>
          </div>
        )}
      </Suspense>
      <TurnTransitionOverlay transition={turnTransition} />
    </div>
  );
}
