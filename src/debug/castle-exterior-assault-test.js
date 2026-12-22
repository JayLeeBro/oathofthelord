import * as THREE from "three";

const SIDES = [
  { id: "gate", x: 0, z: -1 },
  { id: "rear", x: 0, z: 1 },
  { id: "west", x: -1, z: 0 },
  { id: "east", x: 1, z: 0 },
  { id: "southwest", x: -1, z: 1 },
  { id: "northeast", x: 1, z: -1 },
];
const PERFORMANCE_SAMPLES_LIMIT = 1800;

function clonePlayerProbe(player) {
  const probe = player.clone(true);
  probe.name = "castle-exterior-player-debug-probe";
  probe.visible = true;
  probe.traverse((child) => {
    if (!child.isMesh) return;
    child.geometry = child.geometry.clone();
    child.material = child.material.clone();
    child.material.transparent = true;
    child.material.opacity = 0.42;
    child.material.color?.offsetHSL(0.08, 0.15, 0.12);
  });
  return probe;
}

function disposeObject(scene, object) {
  scene.remove(object);
  object.traverse((child) => {
    if (!child.isMesh) return;
    child.geometry?.dispose();
    if (Array.isArray(child.material)) {
      child.material.forEach((material) => material.dispose());
    } else {
      child.material?.dispose();
    }
  });
}

function toWorld(castle, localX, localZ) {
  const cosine = castle.rotationCosine ?? Math.cos(castle.rotationY ?? 0);
  const sine = castle.rotationSine ?? Math.sin(castle.rotationY ?? 0);
  return {
    x: castle.x + cosine * localX + sine * localZ,
    z: castle.z - sine * localX + cosine * localZ,
  };
}

function buildDiagnosis(state, npc, getBlockReason) {
  if (state.jitterEvents >= 3) return "navigation-oscillation";
  if (npc.navPath.length === 0 && npc.navPathPending) return "waiting-for-path-worker";
  if (npc.navPath.length === 0 && state.stuckSeconds >= 1) {
    return "no-usable-path";
  }
  if (state.stuckSeconds >= 1) {
    const reason = getBlockReason(npc);
    return reason ? `blocked:${reason}` : "movement-rejected";
  }
  if (state.repathEvents >= 8) return "excessive-repath";
  return null;
}

export function createCastleExteriorAssaultTest({
  scene,
  player,
  getCastles,
  spawnAttacker,
  getSurfaceHeight,
  getBlockReason,
  clearNPC,
  setOffscreen,
}) {
  let enabled = false;
  let states = [];
  let probes = [];
  let elapsed = 0;

  function disable() {
    for (const state of states) {
      const { npc } = state;
      if (!npc) continue;
      npc.debugTestBot = false;
      npc.recyclePinned = false;
      npc.alive = false;
      npc.scale = 0;
      npc.moving = false;
      npc.corpseTimer = 0;
      clearNPC(npc);
    }
    states = [];
    probes.forEach((probe) => disposeObject(scene, probe));
    probes = [];
    elapsed = 0;
    enabled = false;
  }

  function enable(options = {}) {
    disable();
    const castles = getCastles().filter((castle) =>
      !options.castleId || castle.id === options.castleId
    );
    if (castles.length === 0) throw new Error("No matching castle for assault test.");
    const selectedSideIds = new Set(options.sides ?? ["rear", "west", "east"]);
    const distance = Math.max(8, Number(options.spawnDistance) || 14);
    const unitsPerSide = Math.max(
      1,
      Math.min(12, Math.floor(Number(options.unitsPerSide) || 1)),
    );
    for (const castle of castles) {
      for (const side of SIDES) {
        if (!selectedSideIds.has(side.id)) continue;
        const extent = castle.wallHalfExtent;
        for (let unit = 0; unit < unitsPerSide; unit += 1) {
          const lateralOffset =
            unitsPerSide === 1
              ? 0
              : (unit - (unitsPerSide - 1) / 2) * 1.8;
          const point = toWorld(
            castle,
            side.x * (side.x === 0 ? 0 : extent + distance) +
              (side.x === 0 ? lateralOffset : 0),
            side.z * (side.z === 0 ? 0 : extent + distance) +
              (side.z === 0 ? 0 : lateralOffset),
          );
          const groundY = getSurfaceHeight(point.x, point.z);
          const npc = spawnAttacker(castle, point.x, point.z, groundY, options);
          if (!npc) continue;
          npc.debugTestBot = true;
          npc.recyclePinned = true;
          npc.renderActive = true;
          npc.attackCooldown = 0;
          npc.gateAttackCooldown = 0;
          npc.navPath.length = 0;
          npc.navRetryTimer = 0;

          const probe = clonePlayerProbe(player);
          probe.position.set(point.x, groundY, point.z);
          scene.add(probe);
          probes.push(probe);
          states.push({
            castleId: castle.id,
            side: side.id,
            npc,
            probe,
            startedX: npc.x,
            startedZ: npc.z,
            lastX: npc.x,
            lastZ: npc.z,
            lastTargetDistance: Infinity,
            previousDirectionX: 0,
            previousDirectionZ: 0,
            stuckSeconds: 0,
            jitterEvents: 0,
            repathEvents: 0,
            pathPendingTransitions: 0,
            previousPending: false,
            maximumBlockedTimer: 0,
            samples: 0,
            distanceTravelled: 0,
            performanceSamples: [],
            maximumBrainUpdateMs: 0,
            pathRequestSamples: [],
            maximumPathRequestMs: 0,
            diagnosis: null,
          });
        }
      }
    }
    if (states.length === 0) throw new Error("Unable to spawn exterior assault NPCs.");
    enabled = true;
    return states.length;
  }

  function update(delta) {
    if (!enabled) return;
    elapsed += delta;
    for (const state of states) {
      const npc = state.npc;
      const dx = npc.x - state.lastX;
      const dz = npc.z - state.lastZ;
      const moved = Math.hypot(dx, dz);
      state.samples += 1;
      state.distanceTravelled += moved;
      if (moved < 0.0015 && !npc.navPathPending) {
        state.stuckSeconds += delta;
      } else {
        state.stuckSeconds = 0;
      }
      const directionX = moved > 0.0001 ? dx / moved : 0;
      const directionZ = moved > 0.0001 ? dz / moved : 0;
      if (
        moved > 0.002 &&
        (state.previousDirectionX !== 0 || state.previousDirectionZ !== 0) &&
        directionX * state.previousDirectionX +
          directionZ * state.previousDirectionZ < -0.7
      ) {
        state.jitterEvents += 1;
      }
      if (moved > 0.0001) {
        state.previousDirectionX = directionX;
        state.previousDirectionZ = directionZ;
      }
      if (npc.navPathPending && !state.previousPending) {
        state.pathPendingTransitions += 1;
      }
      if (!npc.navPathPending && state.previousPending) {
        state.repathEvents += 1;
      }
      state.previousPending = npc.navPathPending;
      state.maximumBlockedTimer = Math.max(
        state.maximumBlockedTimer,
        npc.navBlockedTimer || 0,
      );
      state.lastX = npc.x;
      state.lastZ = npc.z;
      state.probe.position.y = npc.groundY;
      state.probe.position.x = state.startedX;
      state.probe.position.z = state.startedZ;
      state.diagnosis = buildDiagnosis(state, npc, getBlockReason);
    }
  }

  function recordBrainUpdate(npc, durationMs) {
    if (!enabled || !npc?.debugTestBot) return;
    const state = states.find((candidate) => candidate.npc === npc);
    if (!state) return;
    state.maximumBrainUpdateMs = Math.max(
      state.maximumBrainUpdateMs,
      durationMs,
    );
    state.performanceSamples.push({
      time: elapsed,
      durationMs,
    });
    if (state.performanceSamples.length > PERFORMANCE_SAMPLES_LIMIT) {
      state.performanceSamples.splice(
        0,
        state.performanceSamples.length - PERFORMANCE_SAMPLES_LIMIT,
      );
    }
  }

  function recordPathResult(npc, durationMs) {
    if (!enabled || !npc?.debugTestBot) return;
    const state = states.find((candidate) => candidate.npc === npc);
    if (!state) return;
    state.maximumPathRequestMs = Math.max(
      state.maximumPathRequestMs,
      durationMs,
    );
    state.pathRequestSamples.push({
      time: elapsed,
      durationMs,
    });
    if (state.pathRequestSamples.length > 200) {
      state.pathRequestSamples.splice(
        0,
        state.pathRequestSamples.length - 200,
      );
    }
  }

  function getReport() {
    return {
      enabled,
      elapsed,
      attackers: states.map((state) => ({
        castleId: state.castleId,
        side: state.side,
        npcIndex: state.npc.index,
        alive: state.npc.alive,
        x: state.npc.x,
        y: state.npc.groundY,
        z: state.npc.z,
        moving: state.npc.moving,
        aiState: state.npc.aiState,
        combatMode: state.npc.combatMode,
        enteredCity: state.npc.enteredCity,
        targetIndex: state.npc.targetIndex,
        weaponType: state.npc.weaponType,
        primaryWeaponType: state.npc.primaryWeaponType,
        targetX: state.npc.movementTargetX,
        targetZ: state.npc.movementTargetZ,
        pathLength: state.npc.navPath.length,
        pathPending: state.npc.navPathPending,
        pathPendingTransitions: state.pathPendingTransitions,
        repathEvents: state.repathEvents,
        stuckSeconds: state.stuckSeconds,
        maximumBlockedTimer: state.maximumBlockedTimer,
        jitterEvents: state.jitterEvents,
        distanceTravelled: state.distanceTravelled,
        maximumBrainUpdateMs: state.maximumBrainUpdateMs,
        maximumPathRequestMs: state.maximumPathRequestMs,
        longBrainUpdates: state.performanceSamples.filter(
          (sample) => sample.durationMs >= 16.67,
        ),
        pathRequestSamples: state.pathRequestSamples,
        diagnosis: state.diagnosis,
      })),
    };
  }

  function setLowFrequency(enabled) {
    for (const state of states) {
      setOffscreen?.(state.npc, Boolean(enabled));
    }
    return states.length;
  }

  return {
    enable,
    disable,
    update,
    recordBrainUpdate,
    recordPathResult,
    getReport,
    setLowFrequency,
  };
}
