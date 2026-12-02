import { useEffect, useRef } from 'react';
import {
  createInteractionSupabase,
  isSupabaseConfigured,
  loadLocalInteractions,
  saveLocalInteractions,
  savePlayerToRoom,
  tryAdvanceRoomTurnSupabase,
  tryOpenActivityPhaseSupabase,
  updateInteractionSupabase,
  upsertPlayerToSupabase,
} from '../engine/fleetSync.js';
import {
  applyResolvedInteractionToAiFleet,
  computeAiInteractionResponse,
  runAiActivityStep,
  runAiSailAndCardStep,
} from '../engine/aiPlayer.js';

/**
 * Autonomous AI Fleet Driver:
 * - Primary: TeacherMode drives all playing rooms across the dashboard.
 * - Backup: Room Host (or first online human) drives AI fleets in the current room.
 */
export function useAiRoomDriver({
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
}) {
  const aiDriverLockRef = useRef(new Map());

  useEffect(() => {
    if (!isTeacherMode && (!isOnlineSession || roomMeta.phase !== 'playing')) return;

    const acquireLock = (key, ttlMs = 3500) => {
      const now = Date.now();
      const map = aiDriverLockRef.current;
      if (now - (map.get(key) || 0) < ttlMs) return false;
      map.set(key, now);
      if (map.size > 250) {
        for (const [k, ts] of map.entries()) {
          if (now - ts > 30000) map.delete(k);
        }
      }
      return true;
    };

    const persistFleetUpdate = async (rc, fleetPayload) => {
      if (isSupabaseConfigured) {
        await upsertPlayerToSupabase(rc, fleetPayload);
      } else {
        const nextMap = savePlayerToRoom(rc, fleetPayload);
        if (rc === cleanRoom) setRoomPeersMap(nextMap);
        channelRef.current?.postMessage({ type: 'SYNC_STATE', clientId });
      }
    };

    const driveSingleRoom = async (rc, roomObj, fleetsList, intersList, runBarriers) => {
      if (!roomObj || roomObj.phase !== 'playing') return;
      const aiFleets = fleetsList.filter((f) => f.isAi);
      if (aiFleets.length === 0) return;

      const curTurn = roomObj.currentTurn ?? 1;
      const turnPhase = roomObj.turnPhase || 'sail_card';

      // A) Apply recently completed interaction outcomes onto AI fleet state
      for (const inter of intersList) {
        if (inter.status !== 'completed') continue;
        if (inter.turn && inter.turn < curTurn - 1) continue;
        for (const ai of aiFleets) {
          if (inter.initiatorId !== ai.clientId && inter.targetId !== ai.clientId) continue;
          const already = (ai.aiConfig?.appliedInteractionIds || []).includes(inter.id);
          if (already) continue;
          const lockKey = `ai-apply:${inter.id}:${ai.clientId}`;
          if (!acquireLock(lockKey, 6000)) continue;
          const nextAi = applyResolvedInteractionToAiFleet(ai, inter);
          if (nextAi) {
            await persistFleetUpdate(rc, nextAi);
          }
        }
      }

      // B) Respond to pending/active interactions targeting or involving an AI fleet
      for (const inter of intersList) {
        if (inter.status !== 'pending' && inter.status !== 'active') continue;
        if (inter.turn && inter.turn < curTurn) continue;
        for (const ai of aiFleets) {
          if (inter.initiatorId !== ai.clientId && inter.targetId !== ai.clientId) continue;
          const roundTag = inter.payload?.round ?? 0;
          const lockKey = `ai-resp:${inter.id}:${inter.status}:${roundTag}:${ai.clientId}`;
          const resp = computeAiInteractionResponse(ai, inter);
          if (!resp) continue;
          if (!acquireLock(lockKey, 2500)) continue;

          if (isSupabaseConfigured) {
            await updateInteractionSupabase(inter.id, resp.patch);
          } else {
            const list = loadLocalInteractions(rc).map((it) =>
              it.id === inter.id ? { ...it, ...resp.patch, updatedAt: Date.now() } : it,
            );
            saveLocalInteractions(rc, list);
            if (rc === cleanRoom) setInteractions(list);
            channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
          }

          const mergedInter = { ...inter, ...resp.patch };
          const nextAi = applyResolvedInteractionToAiFleet(ai, mergedInter, resp.fled);
          if (nextAi) {
            await persistFleetUpdate(rc, nextAi);
          }
        }
      }

      // C) Step 1+2 (sail_card) -> auto-sail & auto-pick card
      if (turnPhase === 'sail_card') {
        let updatedAny = false;
        const nextFleetsSnapshot = [...fleetsList];
        for (let i = 0; i < nextFleetsSnapshot.length; i++) {
          const f = nextFleetsSnapshot[i];
          if (!f.isAi || f.status !== 'active') continue;
          if ((f.cardCompletedTurn ?? 0) >= curTurn) continue;
          const lockKey = `ai-sail:${rc}:${curTurn}:${f.clientId}`;
          if (!acquireLock(lockKey, 4500)) continue;

          const nextAi = runAiSailAndCardStep(f, curTurn, roomObj.missionId);
          nextFleetsSnapshot[i] = nextAi;
          updatedAny = true;
          await persistFleetUpdate(rc, nextAi);
        }

        if (runBarriers && isSupabaseConfigured && updatedAny) {
          await tryOpenActivityPhaseSupabase(rc, curTurn, nextFleetsSnapshot);
        }
      }

      // D) Step 3 (activity) -> port resupply + proactive trade/battle + finalize turn
      if (turnPhase === 'activity') {
        let updatedAny = false;
        const nextFleetsSnapshot = [...fleetsList];
        const roomIntersSnapshot = [...intersList];

        for (let i = 0; i < nextFleetsSnapshot.length; i++) {
          const f = nextFleetsSnapshot[i];
          if (!f.isAi) continue;
          if ((f.completedTurn ?? 0) >= curTurn) continue;
          const lockKey = `ai-act:${rc}:${curTurn}:${f.clientId}`;
          if (!acquireLock(lockKey, 4500)) continue;

          const { updatedFleet, newInteraction } = runAiActivityStep(
            f,
            curTurn,
            roomObj.missionId,
            nextFleetsSnapshot,
            roomIntersSnapshot,
          );

          if (newInteraction) {
            const payloadWithRoom = { ...newInteraction, roomCode: rc };
            if (isSupabaseConfigured) {
              const created = await createInteractionSupabase(payloadWithRoom);
              if (created) {
                roomIntersSnapshot.unshift(created);
                if (rc === cleanRoom) {
                  setInteractions((prev) =>
                    prev.some((x) => x.id === created.id) ? prev : [created, ...prev],
                  );
                  sendPingRef.current?.();
                }
              }
            } else {
              const localItem = {
                ...payloadWithRoom,
                id: `local-ai-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };
              const list = [localItem, ...loadLocalInteractions(rc)];
              saveLocalInteractions(rc, list);
              if (rc === cleanRoom) setInteractions(list);
              roomIntersSnapshot.unshift(localItem);
              channelRef.current?.postMessage({ type: 'SYNC_INTERACTIONS' });
            }
          }

          if (updatedFleet) {
            nextFleetsSnapshot[i] = updatedFleet;
            updatedAny = true;
            await persistFleetUpdate(rc, updatedFleet);
          }
        }

        if (runBarriers && isSupabaseConfigured && updatedAny) {
          await tryAdvanceRoomTurnSupabase(rc, curTurn, nextFleetsSnapshot, roomObj.missionId);
        }
      }
    };

    if (isTeacherMode) {
      for (const roomObj of teacherAllRooms) {
        if (roomObj.phase !== 'playing') continue;
        const fleetsList = Object.values(teacherAllFleetsByRoom[roomObj.roomCode] || {});
        const intersList = teacherOpenInteractions.filter((i) => i.roomCode === roomObj.roomCode);
        driveSingleRoom(roomObj.roomCode, roomObj, fleetsList, intersList, true);
      }
      return;
    }

    const activeOnlineHumans = onlineRealFleets.filter((f) => !f.isAi);
    const amIBackupDriver =
      isHost || (activeOnlineHumans.length > 0 && activeOnlineHumans[0].clientId === clientId);
    if (!amIBackupDriver) return;

    driveSingleRoom(cleanRoom, roomMeta, realFleets, interactions, false);
  }, [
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
  ]);
}
