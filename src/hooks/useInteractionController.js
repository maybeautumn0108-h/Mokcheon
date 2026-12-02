import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getNearbyFleets } from '../engine/navigation.js';
import {
  RPS_OPTIONS,
  advanceBattleState,
  applyBattleToState,
  applyFleeBattleToState,
  applyTradeToState,
  canInitiateInteractionWithPeer,
  createInitialBattlePayload,
  selectActiveInteractionForPlayer,
} from '../engine/interactions.js';
import {
  createInteractionSupabase,
  getDemoRivalFleets,
  isSupabaseConfigured,
  loadLocalInteractions,
  saveLocalInteractions,
  updateInteractionSupabase,
} from '../engine/fleetSync.js';

function loadIdSet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(key, setObj) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(setObj).slice(-100)));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Manages ship-to-ship trade and Best-of-3 RPS naval battle interactions
 * across Supabase Realtime, local BroadcastChannel, and Solo Demo AI ambushes.
 */
export function useInteractionController({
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
}) {
  const [draftTradePeer, setDraftTradePeer] = useState(null);
  const [localDemoInteraction, setLocalDemoInteraction] = useState(null);
  const [dismissedInteractionIds, setDismissedInteractionIds] = useState(() =>
    loadIdSet(`age_of_sail_dismissed_${clientId}`),
  );
  const appliedInteractionIdsRef = useRef(loadIdSet(`age_of_sail_applied_${clientId}`));

  useEffect(() => {
    saveIdSet(`age_of_sail_dismissed_${clientId}`, dismissedInteractionIds);
  }, [dismissedInteractionIds, clientId]);

  const allWatchedInteractions = useMemo(
    () => (localDemoInteraction ? [localDemoInteraction, ...interactions] : interactions),
    [localDemoInteraction, interactions],
  );

  const effectiveInteractionTurn =
    playMode === 'online'
      ? roomMeta.currentTurn
      : gameState.activeTurn || gameState.turn;

  // Apply completed interaction outcome ONCE to local gameState
  useEffect(() => {
    if (isSpectatorHost) return;
    let changed = false;
    for (const inter of allWatchedInteractions) {
      if (inter.status !== 'completed') continue;
      if (effectiveInteractionTurn && inter.turn && inter.turn < effectiveInteractionTurn) continue;
      if (appliedInteractionIdsRef.current.has(inter.id)) continue;
      if (inter.initiatorId !== clientId && inter.targetId !== clientId) continue;

      appliedInteractionIdsRef.current.add(inter.id);
      changed = true;
      const isInit = inter.initiatorId === clientId;
      const peerName = isInit ? inter.targetName : inter.initiatorName;

      if (inter.type === 'trade') {
        setGameState((prev) => ({
          ...applyTradeToState(prev, inter.payload, isInit, peerName),
          interactedThisTurn: isInit ? true : prev.interactedThisTurn,
        }));
      } else if (inter.type === 'battle') {
        const myRole = isInit ? 'initiator' : 'target';
        const isWinner = inter.payload?.winnerRole === myRole;
        setGameState((prev) => ({
          ...applyBattleToState(prev, isWinner, peerName, inter.payload),
          interactedThisTurn: isInit ? true : prev.interactedThisTurn,
        }));
      }
    }
    if (changed) {
      saveIdSet(`age_of_sail_applied_${clientId}`, appliedInteractionIdsRef.current);
    }
  }, [allWatchedInteractions, clientId, isSpectatorHost, effectiveInteractionTurn, setGameState]);

  const activeInteraction = useMemo(() => {
    if (isSpectatorHost) return null;
    if (localDemoInteraction && !dismissedInteractionIds.has(localDemoInteraction.id)) {
      return localDemoInteraction;
    }
    return selectActiveInteractionForPlayer(
      interactions,
      clientId,
      effectiveInteractionTurn,
      dismissedInteractionIds,
      nowTick,
    );
  }, [
    interactions,
    localDemoInteraction,
    clientId,
    effectiveInteractionTurn,
    dismissedInteractionIds,
    isSpectatorHost,
    nowTick,
  ]);

  const clearInteractionUi = useCallback(() => {
    setDraftTradePeer(null);
    setLocalDemoInteraction(null);
  }, []);

  const dismissPriorInteractions = useCallback((list, currentTurn) => {
    setDismissedInteractionIds((prev) => {
      const next = new Set(prev);
      for (const inter of list) {
        if (!inter.turn || inter.turn < currentTurn) {
          next.add(inter.id);
        }
      }
      return next;
    });
  }, []);

  const persistInteractionList = (updater) => {
    const nextList = updater(loadLocalInteractions(cleanRoom));
    saveLocalInteractions(cleanRoom, nextList);
    setInteractions(nextList);
    channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
  };

  const triggerSoloAmbushIfEligible = (nextState, degPerCm = 10) => {
    if (playMode !== 'solo' || !showDemoRivals || nextState.interactedThisTurn || localDemoInteraction) {
      return;
    }
    const nearbyDemos = getNearbyFleets(
      nextState.lat,
      nextState.lon,
      nextState.headingDeg,
      getDemoRivalFleets(nextState.activeTurn || nextState.turn),
      16,
      degPerCm,
    );
    const pirateChallenger = nearbyDemos.find((d) => d.isPirate);
    const challenger = pirateChallenger || nearbyDemos[0];
    const attackRoll = pirateChallenger ? 0.72 : 0.25;
    if (challenger && Math.random() < attackRoll) {
      const ambushTurn = nextState.activeTurn || nextState.turn;
      setLocalDemoInteraction({
        id: `demo-ambush-${ambushTurn}-${Date.now()}`,
        roomCode: cleanRoom,
        turn: ambushTurn,
        type: 'battle',
        initiatorId: challenger.clientId,
        initiatorName: challenger.teamName,
        targetId: clientId,
        targetName: teamName.trim() || '내 선단',
        status: 'pending',
        payload: createInitialBattlePayload(),
      });
      setTurnToast(`⚠️ ${challenger.teamName}이(가) 먼저 전투를 걸어왔습니다!`);
    }
  };

  const handleSendTradeOffer = async (peer, offer) => {
    setDraftTradePeer(null);
    const guard = canInitiateInteractionWithPeer(
      allWatchedInteractions,
      clientId,
      peer.clientId,
      effectiveInteractionTurn,
      Boolean(gameState.interactedThisTurn),
    );
    if (!guard.allowed) {
      setTurnToast(guard.reason);
      return;
    }

    setGameState((prev) => ({ ...prev, interactedThisTurn: true }));

    if (peer.isDemo) {
      const demoId = `demo-trade-${Date.now()}`;
      setLocalDemoInteraction({
        id: demoId,
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'trade',
        initiatorId: clientId,
        initiatorName: teamName,
        targetId: peer.clientId,
        targetName: peer.teamName,
        status: 'pending',
        payload: offer,
      });
      setTimeout(() => {
        setLocalDemoInteraction((cur) =>
          cur && cur.id === demoId ? { ...cur, status: 'completed' } : cur,
        );
      }, 750);
      return;
    }

    if (isSupabaseConfigured) {
      await createInteractionSupabase({
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'trade',
        initiatorId: clientId,
        initiatorName: teamName.trim() || '탐험 선단',
        targetId: peer.clientId,
        targetName: peer.teamName,
        payload: offer,
      });
    } else {
      const item = {
        id: `local-${Date.now()}`,
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'trade',
        initiatorId: clientId,
        initiatorName: teamName.trim() || '탐험 선단',
        targetId: peer.clientId,
        targetName: peer.teamName,
        status: 'pending',
        payload: offer,
      };
      persistInteractionList((prev) => [item, ...prev]);
    }
  };

  const handleStartBattle = async (peer) => {
    const guard = canInitiateInteractionWithPeer(
      allWatchedInteractions,
      clientId,
      peer.clientId,
      effectiveInteractionTurn,
      Boolean(gameState.interactedThisTurn),
    );
    if (!guard.allowed) {
      setTurnToast(guard.reason);
      return;
    }

    setGameState((prev) => ({ ...prev, interactedThisTurn: true }));

    const initPayload = createInitialBattlePayload();
    if (peer.isDemo) {
      const demoId = `demo-battle-${Date.now()}`;
      setLocalDemoInteraction({
        id: demoId,
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'battle',
        initiatorId: clientId,
        initiatorName: teamName,
        targetId: peer.clientId,
        targetName: peer.teamName,
        status: 'pending',
        payload: initPayload,
      });
      setTimeout(() => {
        setLocalDemoInteraction((cur) =>
          cur && cur.id === demoId ? { ...cur, status: 'active' } : cur,
        );
      }, 650);
      return;
    }

    if (isSupabaseConfigured) {
      await createInteractionSupabase({
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'battle',
        initiatorId: clientId,
        initiatorName: teamName.trim() || '탐험 선단',
        targetId: peer.clientId,
        targetName: peer.teamName,
        payload: initPayload,
      });
    } else {
      const item = {
        id: `local-${Date.now()}`,
        roomCode: cleanRoom,
        turn: effectiveInteractionTurn,
        type: 'battle',
        initiatorId: clientId,
        initiatorName: teamName.trim() || '탐험 선단',
        targetId: peer.clientId,
        targetName: peer.teamName,
        status: 'pending',
        payload: initPayload,
      };
      persistInteractionList((prev) => [item, ...prev]);
    }
  };

  const patchInteraction = async (inter, patch) => {
    if (inter.id.startsWith('demo-')) {
      setLocalDemoInteraction((cur) => (cur ? { ...cur, ...patch } : null));
      return;
    }
    if (isSupabaseConfigured) {
      await updateInteractionSupabase(inter.id, patch);
    } else {
      persistInteractionList((prev) =>
        prev.map((item) => (item.id === inter.id ? { ...item, ...patch } : item)),
      );
    }
  };

  const handleAcceptTrade = (inter) => patchInteraction(inter, { status: 'completed' });
  const handleDeclineInteraction = (inter) => patchInteraction(inter, { status: 'declined' });
  const handleCancelInteraction = (inter) => patchInteraction(inter, { status: 'cancelled' });
  const handleAcceptBattle = (inter) => patchInteraction(inter, { status: 'active' });

  const handleFleeBattle = async (inter) => {
    setGameState((prev) => applyFleeBattleToState(prev, inter.initiatorName));
    await patchInteraction(inter, { status: 'declined' });
  };

  const handleSubmitRpsChoice = async (inter, choice) => {
    const actorRole = inter.initiatorId === clientId ? 'initiator' : 'target';
    const { nextPayload, nextStatus } = advanceBattleState(inter.payload, actorRole, choice);
    await patchInteraction(inter, { payload: nextPayload, status: nextStatus });

    if (inter.id.startsWith('demo-') && nextStatus === 'active') {
      const aiRole = actorRole === 'initiator' ? 'target' : 'initiator';
      const aiPick = RPS_OPTIONS[Math.floor(Math.random() * RPS_OPTIONS.length)].id;
      setTimeout(() => {
        setLocalDemoInteraction((cur) => {
          if (!cur || cur.id !== inter.id) return cur;
          const aiStep = advanceBattleState(cur.payload, aiRole, aiPick);
          return {
            ...cur,
            payload: aiStep.nextPayload,
            status: aiStep.nextStatus,
          };
        });
      }, 450);
    }
  };

  const handleCloseCompletedInteraction = () => {
    if (activeInteraction) {
      setDismissedInteractionIds((prev) => new Set(prev).add(activeInteraction.id));
      if (activeInteraction.id.startsWith('demo-')) {
        setLocalDemoInteraction(null);
      }
    }
    setDraftTradePeer(null);
  };

  const getPeerGuard = (peer) =>
    canInitiateInteractionWithPeer(
      allWatchedInteractions,
      clientId,
      peer.clientId,
      effectiveInteractionTurn,
      Boolean(gameState.interactedThisTurn),
    );

  return {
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
  };
}
