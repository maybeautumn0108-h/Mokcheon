import { useEffect, useMemo, useRef, useState } from 'react';
import { getMissionById } from '../data/missions.js';
import { createInitialGameState } from '../engine/navigation.js';
import {
  HEARTBEAT_INTERVAL_MS,
  areAllFleetsCardsReady,
  areAllFleetsReadyForNextTurn,
  clearRoomInSupabase,
  clearRoomSnapshot,
  deleteFleetKeepalive,
  deleteFleetSupabase,
  deleteLocalPlayerFromRoom,
  deleteRoomInSupabase,
  ensureRoomsBatchSupabase,
  expireOpenInteractionsSupabase,
  expireOpenLocalInteractions,
  fetchOrCreateRoomSupabase,
  fetchRoomFleetsFromSupabase,
  isFleetOffline,
  isSupabaseConfigured,
  loadAllLocalFleets,
  loadAllLocalRoomsMeta,
  loadLocalInteractions,
  loadLocalRoomMeta,
  loadRoomSnapshot,
  saveLocalInteractions,
  saveLocalRoomMeta,
  savePlayerToRoom,
  subscribeToAllRoomsSupabase,
  subscribeToRoomAndFleetsSupabase,
  touchFleetHeartbeatSupabase,
  tryAdvanceRoomTurnSupabase,
  tryOpenActivityPhaseSupabase,
  updateRoomInSupabase,
  upsertPlayerToSupabase,
} from '../engine/fleetSync.js';
import { createAiFleetPayload } from '../engine/aiPlayer.js';

/**
 * Manages room/fleet/interaction synchronization across Supabase Realtime
 * and local BroadcastChannel/localStorage, including simultaneous-turn barriers
 * and Teacher Mode multi-room administration.
 */
export function useRoomSync({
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
  onResetRoomUi,
  onClearTurnModals,
  onTurnStarted,
  onActivityPhaseOpened,
  onOpenMissionBriefing,
  onDismissPriorInteractions,
}) {
  const [roomPeersMap, setRoomPeersMap] = useState({});
  const [roomMeta, setRoomMeta] = useState({
    roomCode: 'HIST-101',
    hostClientId: clientId,
    phase: 'waiting',
    currentTurn: 1,
    turnPhase: 'sail_card',
    missionId: 'mission_1',
  });
  const [interactions, setInteractions] = useState([]);
  const [teacherAllRooms, setTeacherAllRooms] = useState([]);
  const [teacherAllFleetsByRoom, setTeacherAllFleetsByRoom] = useState({});
  const [teacherOpenInteractions, setTeacherOpenInteractions] = useState([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const channelRef = useRef(null);
  const sendPingRef = useRef(() => {});
  const prevRoomTurnRef = useRef(1);
  const prevRoomTurnPhaseRef = useRef('sail_card');
  const prevCriticalSigRef = useRef('');

  const isOnlineSession = playMode === 'online' || (playMode === 'lobby' && joinedLobbyRoom);

  // 1) Subscribe to current room, fleets, and interactions
  useEffect(() => {
    if (!isOnlineSession) return;

    if (isSupabaseConfigured) {
      const sub = subscribeToRoomAndFleetsSupabase(cleanRoom, clientId, {
        onRoomChange: (rm) => setRoomMeta(rm),
        onFleetsChange: (map) => setRoomPeersMap(map),
        onInteractionsChange: (list) => setInteractions(list),
      });
      sendPingRef.current = sub.sendPing;
      return () => {
        sendPingRef.current = () => {};
        sub.unsubscribe();
      };
    }

    setRoomPeersMap(loadRoomSnapshot(cleanRoom));
    setRoomMeta(loadLocalRoomMeta(cleanRoom, clientId));
    setInteractions(loadLocalInteractions(cleanRoom));

    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`age-of-sail-room-${cleanRoom}`);
      channelRef.current = channel;
      channel.onmessage = (ev) => {
        if (ev.data?.type === 'SYNC_STATE') {
          setRoomPeersMap(loadRoomSnapshot(cleanRoom));
        } else if (ev.data?.type === 'SYNC_ROOM') {
          setRoomMeta(loadLocalRoomMeta(cleanRoom, clientId));
        } else if (ev.data?.type === 'SYNC_INTERACTIONS') {
          setInteractions(loadLocalInteractions(cleanRoom));
        } else if (ev.data?.type === 'CLEAR_ROOM') {
          setRoomPeersMap({});
          setInteractions([]);
        }
      };
    }

    const onStorage = (ev) => {
      if (ev.key === `age_of_sail_room_v1_${cleanRoom}`) {
        setRoomPeersMap(loadRoomSnapshot(cleanRoom));
      } else if (ev.key === `age_of_sail_room_meta_v1_${cleanRoom}`) {
        setRoomMeta(loadLocalRoomMeta(cleanRoom, clientId));
      } else if (ev.key === `age_of_sail_interactions_v1_${cleanRoom}`) {
        setInteractions(loadLocalInteractions(cleanRoom));
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.close();
      channelRef.current = null;
    };
  }, [isOnlineSession, cleanRoom, clientId]);

  // 2) Periodic tick to detect offline/departed fleets (> 25s without heartbeat)
  useEffect(() => {
    if (!isOnlineSession && !isTeacherMode) return;
    const id = setInterval(() => setNowTick(Date.now()), 5000);
    return () => clearInterval(id);
  }, [isOnlineSession, isTeacherMode]);

  // 3) Multi-Room Teacher Dashboard subscription
  useEffect(() => {
    if (!isTeacherMode) return;

    if (isSupabaseConfigured) {
      return subscribeToAllRoomsSupabase({
        onRoomsChange: (rooms) => setTeacherAllRooms(rooms),
        onFleetsChange: (byRoom) => setTeacherAllFleetsByRoom(byRoom),
        onOpenInteractionsChange: (inters) => setTeacherOpenInteractions(inters),
      });
    }

    const syncLocalAll = () => {
      const rooms = loadAllLocalRoomsMeta();
      setTeacherAllRooms(rooms);
      setTeacherAllFleetsByRoom(loadAllLocalFleets());
      const allInters = [];
      for (const r of rooms) {
        allInters.push(...loadLocalInteractions(r.roomCode));
      }
      setTeacherOpenInteractions(allInters);
    };
    syncLocalAll();
    const id = setInterval(syncLocalAll, 2000);
    window.addEventListener('storage', syncLocalAll);
    return () => {
      clearInterval(id);
      window.removeEventListener('storage', syncLocalAll);
    };
  }, [isTeacherMode]);

  // 4) Presence heartbeat & automatic cleanup on tab close / pagehide
  useEffect(() => {
    if (!isOnlineSession || isSpectatorHost) return;

    const sendHeartbeat = () => {
      if (isSupabaseConfigured) {
        touchFleetHeartbeatSupabase(cleanRoom, clientId);
      } else {
        const cur = loadRoomSnapshot(cleanRoom);
        if (cur[clientId]) {
          savePlayerToRoom(cleanRoom, cur[clientId]);
          channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
        }
      }
    };

    const hbId = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    const onUnload = () => {
      if (isSupabaseConfigured) {
        deleteFleetKeepalive(cleanRoom, clientId);
      } else {
        deleteLocalPlayerFromRoom(cleanRoom, clientId);
        channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
      }
    };

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onUnload);

    return () => {
      clearInterval(hbId);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onUnload);
    };
  }, [isOnlineSession, isSpectatorHost, cleanRoom, clientId]);

  // 5) Publish player's fleet row (immediate on turn/phase change, debounced on steering drag)
  useEffect(() => {
    if (!isOnlineSession || isSpectatorHost) return;

    const lastLog = gameState.logs[0]?.title || '항해 중';
    const payload = {
      clientId,
      teamName: teamName.trim() || '탐험 선단',
      turn: gameState.turn,
      cardCompletedTurn: gameState.cardCompletedTurn ?? 0,
      completedTurn: gameState.completedTurn ?? 0,
      lat: gameState.lat,
      lon: gameState.lon,
      headingDeg: gameState.headingDeg,
      food: gameState.food,
      hull: gameState.hull,
      gold: gameState.gold,
      cargoCount: gameState.cargo.length,
      lastEvent: lastLog,
      status: gameState.status,
      trail: gameState.trail,
    };

    const criticalSig = `${cleanRoom}|${teamName}|${gameState.turn}|${gameState.cardCompletedTurn}|${gameState.completedTurn}|${gameState.turnStep}|${gameState.status}|${gameState.gold}|${gameState.food}|${gameState.hull}`;
    const isCriticalChange = criticalSig !== prevCriticalSigRef.current;
    prevCriticalSigRef.current = criticalSig;

    if (isSupabaseConfigured) {
      const pushNow = async () => {
        await upsertPlayerToSupabase(cleanRoom, payload);
        const freshMap = await fetchRoomFleetsFromSupabase(cleanRoom);
        setRoomPeersMap(freshMap);
        sendPingRef.current?.();
      };

      if (isCriticalChange) {
        pushNow();
        return;
      }

      const timer = setTimeout(pushNow, 300);
      return () => clearTimeout(timer);
    }

    const nextMap = savePlayerToRoom(cleanRoom, payload);
    setRoomPeersMap(nextMap);
    channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
  }, [
    isOnlineSession,
    isSpectatorHost,
    clientId,
    cleanRoom,
    teamName,
    gameState.turn,
    gameState.cardCompletedTurn,
    gameState.completedTurn,
    gameState.turnStep,
    gameState.lat,
    gameState.lon,
    gameState.headingDeg,
    gameState.food,
    gameState.hull,
    gameState.gold,
    gameState.cargo.length,
    gameState.status,
    gameState.trail,
    gameState.logs,
  ]);

  // 6) React to room phase transitions & turn advances
  useEffect(() => {
    if (!isOnlineSession) return;

    const targetMission = roomMeta.missionId || 'mission_1';

    if (
      roomMeta.phase === 'waiting' &&
      !isSpectatorHost &&
      playMode === 'lobby' &&
      (gameState.missionId || 'mission_1') !== targetMission
    ) {
      setGameState(createInitialGameState(targetMission));
    }

    if (roomMeta.phase === 'waiting' && playMode === 'online') {
      setPlayMode('lobby');
      setJoinedLobbyRoom(true);
      setIsTeacherMode(false);
      onResetRoomUi?.();
      setGameState(createInitialGameState(targetMission));
      prevRoomTurnRef.current = 1;
      prevRoomTurnPhaseRef.current = 'sail_card';
      return;
    }

    if (
      (roomMeta.phase === 'playing' || roomMeta.phase === 'finished') &&
      playMode === 'lobby' &&
      joinedLobbyRoom &&
      !isSpectatorHost
    ) {
      setGameState((prev) =>
        (prev.missionId || 'mission_1') !== targetMission &&
        prev.turn === 1 &&
        (prev.trail?.length ?? 0) <= 1
          ? createInitialGameState(targetMission)
          : prev,
      );
      setPlayMode('online');
      prevRoomTurnRef.current = roomMeta.currentTurn;
      prevRoomTurnPhaseRef.current = roomMeta.turnPhase || 'sail_card';
      if (roomMeta.phase === 'playing') {
        onTurnStarted?.(roomMeta.currentTurn, { showToast: false });
        if (roomMeta.currentTurn === 1) {
          onOpenMissionBriefing?.();
        }
      }
      return;
    }

    // Keep finished player's end screen undisturbed while others continue
    if (gameState.status !== 'active') {
      return;
    }

    if (
      playMode === 'online' &&
      roomMeta.turnPhase === 'activity' &&
      prevRoomTurnPhaseRef.current !== 'activity'
    ) {
      prevRoomTurnPhaseRef.current = 'activity';
      onActivityPhaseOpened?.();
      setGameState((prev) => {
        if (prev.status !== 'active' || prev.turnStep === 'activity') return prev;
        return {
          ...prev,
          activeTurn: roomMeta.currentTurn,
          turn: roomMeta.currentTurn + 1,
          cardCompletedTurn: Math.max(prev.cardCompletedTurn ?? 0, roomMeta.currentTurn),
          turnStep: 'activity',
        };
      });
    }

    if (playMode === 'online' && roomMeta.currentTurn > prevRoomTurnRef.current) {
      prevRoomTurnRef.current = roomMeta.currentTurn;
      prevRoomTurnPhaseRef.current = roomMeta.turnPhase || 'sail_card';
      onTurnStarted?.(roomMeta.currentTurn, { showToast: true });
      onClearTurnModals?.();
      onDismissPriorInteractions?.(interactions, roomMeta.currentTurn);
      setGameState((prev) => {
        if (prev.status !== 'active') return prev;
        const alreadyOnNewTurn =
          prev.turnStep === 'sail' &&
          (prev.completedTurn ?? 0) >= roomMeta.currentTurn - 1 &&
          prev.turn >= roomMeta.currentTurn;
        if (alreadyOnNewTurn) return prev;
        return {
          ...prev,
          turn: roomMeta.currentTurn,
          activeTurn: roomMeta.currentTurn,
          cardCompletedTurn: Math.max(prev.cardCompletedTurn ?? 0, roomMeta.currentTurn - 1),
          completedTurn: Math.max(prev.completedTurn ?? 0, roomMeta.currentTurn - 1),
          turnStep: 'sail',
          interactedThisTurn: false,
        };
      });
    }
  }, [
    isOnlineSession,
    roomMeta.phase,
    roomMeta.currentTurn,
    roomMeta.turnPhase,
    roomMeta.missionId,
    gameState.missionId,
    gameState.status,
    playMode,
    joinedLobbyRoom,
    isSpectatorHost,
    interactions,
    setPlayMode,
    setJoinedLobbyRoom,
    setIsTeacherMode,
    setGameState,
    onResetRoomUi,
    onClearTurnModals,
    onTurnStarted,
    onActivityPhaseOpened,
    onOpenMissionBriefing,
    onDismissPriorInteractions,
  ]);

  const realFleets = useMemo(
    () =>
      Object.values(roomPeersMap).sort(
        (a, b) =>
          (b.completedTurn ?? 0) - (a.completedTurn ?? 0) ||
          b.turn - a.turn ||
          b.gold - a.gold,
      ),
    [roomPeersMap],
  );

  const onlineRealFleets = useMemo(
    () => realFleets.filter((f) => !isFleetOffline(f, nowTick)),
    [realFleets, nowTick],
  );
  const isHost = roomMeta?.hostClientId === clientId;

  // Barrier 1: Auto-open Step 3 (activity phase) once ALL online fleets complete Step 1+2
  useEffect(() => {
    if (
      !isOnlineSession ||
      roomMeta.phase !== 'playing' ||
      roomMeta.turnPhase !== 'sail_card'
    ) {
      return;
    }
    if (!areAllFleetsCardsReady(realFleets, roomMeta.currentTurn, nowTick)) return;

    if (isSupabaseConfigured) {
      tryOpenActivityPhaseSupabase(cleanRoom, roomMeta.currentTurn, realFleets).then((ok) => {
        if (ok) sendPingRef.current?.();
      });
    } else {
      const nextMeta = saveLocalRoomMeta(cleanRoom, {
        ...roomMeta,
        turnPhase: 'activity',
      });
      setRoomMeta(nextMeta);
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
  }, [isOnlineSession, roomMeta, realFleets, cleanRoom, nowTick]);

  // Barrier 2: Auto-advance room turn when ALL online fleets have completed Step 3
  useEffect(() => {
    if (
      !isOnlineSession ||
      roomMeta.phase !== 'playing' ||
      roomMeta.turnPhase !== 'activity'
    ) {
      return;
    }
    if (!areAllFleetsReadyForNextTurn(realFleets, roomMeta.currentTurn, nowTick)) return;

    if (isSupabaseConfigured) {
      tryAdvanceRoomTurnSupabase(
        cleanRoom,
        roomMeta.currentTurn,
        realFleets,
        roomMeta.missionId,
      ).then((ok) => {
        if (ok) sendPingRef.current?.();
      });
    } else {
      const missionMaxTurns = getMissionById(roomMeta.missionId).maxTurns;
      const isFinal = roomMeta.currentTurn >= missionMaxTurns;
      const nextMeta = saveLocalRoomMeta(cleanRoom, {
        ...roomMeta,
        currentTurn: isFinal ? missionMaxTurns : roomMeta.currentTurn + 1,
        turnPhase: 'sail_card',
        phase: isFinal ? 'finished' : 'playing',
      });
      setRoomMeta(nextMeta);
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
  }, [isOnlineSession, roomMeta, realFleets, cleanRoom, nowTick]);

  // --- Room / Lobby / Teacher Admin Handlers ---

  const handleJoinOnlineRoom = async () => {
    setIsSpectatorHost(false);
    setJoinedLobbyRoom(true);
    if (isSupabaseConfigured) {
      const rm = await fetchOrCreateRoomSupabase(cleanRoom, clientId);
      setGameState(createInitialGameState(rm?.missionId || 'mission_1'));
      if (rm) {
        setRoomMeta(rm);
        if (rm.phase === 'playing') {
          setPlayMode('online');
          prevRoomTurnRef.current = rm.currentTurn;
        }
      }
    } else {
      const rm = loadLocalRoomMeta(cleanRoom, clientId);
      saveLocalRoomMeta(cleanRoom, rm);
      setRoomMeta(rm);
      setGameState(createInitialGameState(rm.missionId || 'mission_1'));
      if (rm.phase === 'playing') {
        setPlayMode('online');
      }
    }
  };

  const handleJoinAsTeacherHost = async () => {
    setIsSpectatorHost(true);
    setJoinedLobbyRoom(true);
    if (isSupabaseConfigured) {
      await fetchOrCreateRoomSupabase(cleanRoom, clientId);
      const updated = await updateRoomInSupabase(cleanRoom, { hostClientId: clientId });
      if (updated) setRoomMeta(updated);
    } else {
      const cur = loadLocalRoomMeta(cleanRoom, clientId);
      const updated = saveLocalRoomMeta(cleanRoom, { ...cur, hostClientId: clientId });
      setRoomMeta(updated);
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
    setIsTeacherMode(true);
  };

  const removeSelfFromOnlineRoom = async () => {
    if (isSupabaseConfigured) {
      await deleteFleetSupabase(cleanRoom, clientId);
      sendPingRef.current?.();
    } else {
      const nextMap = deleteLocalPlayerFromRoom(cleanRoom, clientId);
      setRoomPeersMap(nextMap);
      channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
    }
  };

  const handleKickFleet = async (targetRoomCode, targetClientId) => {
    const rc = targetRoomCode || cleanRoom;
    if (!targetClientId) return;
    if (isSupabaseConfigured) {
      await deleteFleetSupabase(rc, targetClientId);
      if (rc === cleanRoom) {
        const freshMap = await fetchRoomFleetsFromSupabase(rc);
        setRoomPeersMap(freshMap);
        sendPingRef.current?.();
      }
    } else {
      const nextMap = deleteLocalPlayerFromRoom(rc, targetClientId);
      if (rc === cleanRoom) {
        setRoomPeersMap(nextMap);
        channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
      }
    }
  };

  const handleCreateBatchRooms = async (codes, missionId = 'mission_1') => {
    if (!codes?.length) return;
    if (isSupabaseConfigured) {
      const rooms = await ensureRoomsBatchSupabase(codes, clientId, missionId);
      setTeacherAllRooms(rooms);
    } else {
      for (const rc of codes) {
        const cur = loadLocalRoomMeta(rc, clientId);
        saveLocalRoomMeta(rc, { ...cur, hostClientId: clientId, missionId });
      }
      setTeacherAllRooms(loadAllLocalRoomsMeta());
    }
  };

  const handleChangeRoomMission = async (targetRoomCode, missionId) => {
    const rc = targetRoomCode || cleanRoom;
    if (!missionId) return;
    if (isSupabaseConfigured) {
      const updated = await updateRoomInSupabase(rc, { missionId });
      if (updated) {
        if (rc === cleanRoom) setRoomMeta(updated);
        setTeacherAllRooms((prev) => prev.map((r) => (r.roomCode === rc ? updated : r)));
        if (updated.phase === 'waiting') {
          const fleetsInRoom = Object.values(teacherAllFleetsByRoom[rc] || {});
          for (const f of fleetsInRoom) {
            if (!f.isAi) continue;
            const freshState = createInitialGameState(missionId);
            await upsertPlayerToSupabase(rc, {
              ...f,
              aiConfig: { ...f.aiConfig, waypointIndex: 0, state: freshState },
            });
          }
        }
        sendPingRef.current?.();
      }
    } else {
      const cur = loadLocalRoomMeta(rc, clientId);
      const next = saveLocalRoomMeta(rc, { ...cur, missionId });
      if (rc === cleanRoom) {
        setRoomMeta(next);
        channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
      }
      setTeacherAllRooms(loadAllLocalRoomsMeta());
    }
  };

  const handleAddAiFleet = async (targetRoomCode, personality = 'pirate', level = 3) => {
    const rc = targetRoomCode || cleanRoom;
    const roomObj =
      teacherAllRooms.find((r) => r.roomCode === rc) || (rc === cleanRoom ? roomMeta : null);
    const existingFleets = isTeacherMode
      ? Object.values(teacherAllFleetsByRoom[rc] || {})
      : realFleets;

    const payload = createAiFleetPayload({
      existingFleets,
      personality,
      level,
      missionId: roomObj?.missionId || 'mission_1',
    });
    if (!payload) return;

    if (isSupabaseConfigured) {
      await upsertPlayerToSupabase(rc, payload);
      const fleetsByRoom = await fetchRoomFleetsFromSupabase(rc);
      setTeacherAllFleetsByRoom((prev) => ({ ...prev, [rc]: fleetsByRoom }));
      if (rc === cleanRoom) {
        setRoomPeersMap(fleetsByRoom);
        sendPingRef.current?.();
      }
    } else {
      const nextMap = savePlayerToRoom(rc, payload);
      setTeacherAllFleetsByRoom(loadAllLocalFleets());
      if (rc === cleanRoom) {
        setRoomPeersMap(nextMap);
        channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
      }
    }
  };

  const handleStartRoomByCode = async (rc) => {
    if (isSupabaseConfigured) {
      const updated = await updateRoomInSupabase(rc, {
        phase: 'playing',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      if (rc === cleanRoom && updated) setRoomMeta(updated);
    } else {
      const cur = loadLocalRoomMeta(rc, clientId);
      const next = saveLocalRoomMeta(rc, {
        ...cur,
        phase: 'playing',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      if (rc === cleanRoom) setRoomMeta(next);
    }
  };

  const handleBatchStartWaiting = async (waitingCodes) => {
    await Promise.all((waitingCodes || []).map((rc) => handleStartRoomByCode(rc)));
  };

  const handleForceOpenActivityByCode = async (rc) => {
    if (isSupabaseConfigured) {
      const updated = await updateRoomInSupabase(rc, { turnPhase: 'activity' });
      if (rc === cleanRoom && updated) setRoomMeta(updated);
    } else {
      const cur = loadLocalRoomMeta(rc, clientId);
      const next = saveLocalRoomMeta(rc, { ...cur, turnPhase: 'activity' });
      if (rc === cleanRoom) setRoomMeta(next);
    }
  };

  const handleClearInteractionsByCode = async (rc) => {
    if (isSupabaseConfigured) {
      await expireOpenInteractionsSupabase(rc);
      if (rc === cleanRoom) sendPingRef.current?.();
    } else {
      const next = expireOpenLocalInteractions(rc);
      if (rc === cleanRoom) {
        setInteractions(next);
        channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
      }
    }
  };

  const handleForceNextTurnByCode = async (rc, curTurn) => {
    const roomObj =
      teacherAllRooms.find((r) => r.roomCode === rc) || (rc === cleanRoom ? roomMeta : null);
    const maxTurns = getMissionById(roomObj?.missionId).maxTurns;
    const isFinal = curTurn >= maxTurns;
    const nextTurn = isFinal ? maxTurns : curTurn + 1;
    const nextPhase = isFinal ? 'finished' : 'playing';
    if (isSupabaseConfigured) {
      await expireOpenInteractionsSupabase(rc, curTurn);
      const updated = await updateRoomInSupabase(rc, {
        currentTurn: nextTurn,
        turnPhase: 'sail_card',
        phase: nextPhase,
      });
      if (rc === cleanRoom && updated) {
        setRoomMeta(updated);
        sendPingRef.current?.();
      }
    } else {
      const nextList = expireOpenLocalInteractions(rc, curTurn);
      const cur = loadLocalRoomMeta(rc, clientId);
      const next = saveLocalRoomMeta(rc, {
        ...cur,
        currentTurn: nextTurn,
        turnPhase: 'sail_card',
        phase: nextPhase,
      });
      if (rc === cleanRoom) {
        setInteractions(nextList);
        setRoomMeta(next);
        channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
        channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
      }
    }
  };

  const handleResetRoomByCode = async (rc) => {
    if (isSupabaseConfigured) {
      await clearRoomInSupabase(rc);
      const updated = await updateRoomInSupabase(rc, {
        phase: 'waiting',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      if (rc === cleanRoom && updated) {
        setRoomMeta(updated);
        setRoomPeersMap({});
        setInteractions([]);
      }
    } else {
      clearRoomSnapshot(rc);
      saveLocalInteractions(rc, []);
      const cur = loadLocalRoomMeta(rc, clientId);
      const next = saveLocalRoomMeta(rc, {
        ...cur,
        phase: 'waiting',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      if (rc === cleanRoom) {
        setRoomPeersMap({});
        setInteractions([]);
        setRoomMeta(next);
      }
    }
  };

  const handleDeleteRoomByCode = async (rc) => {
    if (isSupabaseConfigured) {
      await deleteRoomInSupabase(rc);
      setTeacherAllRooms((prev) => prev.filter((r) => r.roomCode !== rc));
      setTeacherAllFleetsByRoom((prev) => {
        const copy = { ...prev };
        delete copy[rc];
        return copy;
      });
    } else {
      clearRoomSnapshot(rc);
      try {
        localStorage.removeItem(`age_of_sail_room_meta_v1_${rc}`);
      } catch {
        // Ignore
      }
      setTeacherAllRooms(loadAllLocalRoomsMeta());
      setTeacherAllFleetsByRoom(loadAllLocalFleets());
    }
  };

  const handleHostStartVoyage = async () => {
    if (isSupabaseConfigured) {
      const updated = await updateRoomInSupabase(cleanRoom, {
        phase: 'playing',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      if (updated) setRoomMeta(updated);
    } else {
      const nextMeta = saveLocalRoomMeta(cleanRoom, {
        ...roomMeta,
        phase: 'playing',
        currentTurn: 1,
        turnPhase: 'sail_card',
      });
      setRoomMeta(nextMeta);
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
    if (!isSpectatorHost) {
      setPlayMode('online');
      onOpenMissionBriefing?.();
      prevRoomTurnRef.current = 1;
      prevRoomTurnPhaseRef.current = 'sail_card';
    }
  };

  const handleForceOpenActivity = async () => {
    if (isSupabaseConfigured) {
      const updated = await updateRoomInSupabase(cleanRoom, {
        turnPhase: 'activity',
      });
      if (updated) setRoomMeta(updated);
    } else {
      const nextMeta = saveLocalRoomMeta(cleanRoom, {
        ...roomMeta,
        turnPhase: 'activity',
      });
      setRoomMeta(nextMeta);
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
  };

  const handleForceNextTurn = async () => {
    const maxTurns = getMissionById(roomMeta.missionId).maxTurns;
    const isFinal = roomMeta.currentTurn >= maxTurns;
    const nextTurn = isFinal ? maxTurns : roomMeta.currentTurn + 1;
    const nextPhase = isFinal ? 'finished' : 'playing';
    if (isSupabaseConfigured) {
      await expireOpenInteractionsSupabase(cleanRoom, roomMeta.currentTurn);
      const updated = await updateRoomInSupabase(cleanRoom, {
        currentTurn: nextTurn,
        turnPhase: 'sail_card',
        phase: nextPhase,
      });
      if (updated) {
        setRoomMeta(updated);
        sendPingRef.current?.();
      }
    } else {
      const nextList = expireOpenLocalInteractions(cleanRoom, roomMeta.currentTurn);
      setInteractions(nextList);
      const nextMeta = saveLocalRoomMeta(cleanRoom, {
        ...roomMeta,
        currentTurn: nextTurn,
        turnPhase: 'sail_card',
        phase: nextPhase,
      });
      setRoomMeta(nextMeta);
      channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
      channelRef.current?.postMessage({ type: 'SYNC_ROOM' });
    }
  };

  return {
    isOnlineSession,
    roomMeta,
    roomPeersMap,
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
  };
}
