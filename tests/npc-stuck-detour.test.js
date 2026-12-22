import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  NPC_STUCK_FAILSAFE_RADII,
  NPC_STUCK_RECOVERY_RADII,
  startNPCStuckDetour,
  updateNPCStuckDetour,
  updateNPCStuckFailsafe,
} from "../src/core/npc-stuck-detour.js";

test("the 30 second failsafe resets after any position change", () => {
  const npc = { x: 0, z: 0 };
  for (let i = 0; i < 59; i += 1) {
    assert.equal(updateNPCStuckFailsafe(npc, 0.5, true), false);
  }
  assert.equal(updateNPCStuckFailsafe(npc, 0.5, true), true);
  npc.x = 0.01;
  assert.equal(updateNPCStuckFailsafe(npc, 0.5, true), false);
  assert.equal(npc.stuckFailsafeSeconds, 0.5);
  assert.equal(updateNPCStuckFailsafe(npc, 40, false), false);
  assert.equal(npc.stuckFailsafeSeconds, 0);
});

test("visible failsafe relocates only to a validated point and retains its goal", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(
    source.indexOf("function updateVisibleStuckFailsafe("),
    source.indexOf("function updateHandoffRecovery("),
  );
  const npc = {
    index: 1, alive: true, x: 0, z: 0, navPath: [{ x: 10, z: 0 }],
    stuckFailsafeAttemptFrames: 2, stuckFailsafeGoalX: 10, stuckFailsafeGoalZ: 0,
    stuckFailsafeX: 0, stuckFailsafeZ: 0, stuckFailsafeSeconds: 29.5,
  };
  const context = {
    npc, gameStarted: true, updateNPCStuckFailsafe,
    isPhysicallyInsideCity: () => true,
    isCastleDefender: () => true,
    NPC_STUCK_FAILSAFE_RADII,
    NPC_STUCK_RECOVERY_RADII,
    findNearbyWalkableTeleportPoint: () => ({ x: 1, z: 0 }),
    canNPCMoveTo: () => true, syncNPCGroundHeight: () => {},
    updateNPCCollisionGridPosition: () => {},
    invalidateNPCPathRequest: (candidate, x, z) => { candidate.navTargetX = x; candidate.navTargetZ = z; },
    resetNPCStuckTracking: () => {}, console,
  };
  runInNewContext(`${code}\nupdateVisibleStuckFailsafe(npc, 0.5);`, context);
  assert.equal(npc.x, 1);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navTargetX, 10);
  assert.equal(npc.stuckFailsafeSeconds, 0);
});

test("visible failsafe searches beyond the ordinary detour radius", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const search = source.slice(
    source.indexOf("function findNearbyWalkableTeleportPoint("),
    source.indexOf("function recoverStuckNPC("),
  );
  const point = runInNewContext(
    `${search}\nfindNearbyWalkableTeleportPoint(npc, 100, 0, false, Infinity, NPC_STUCK_FAILSAFE_RADII);`,
    {
      npc: { x: 0, z: 0, scale: 1 },
      NPC_STUCK_FAILSAFE_RADII,
      NPC_STUCK_RECOVERY_RADII,
      npcCollisionRadius: 0.3,
      npcObstaclePadding: 0.1,
      canNPCMoveTo: (candidate, x, z) => Math.hypot(x, z) > 1.8,
      isNPCNavigationPositionWalkable: () => true,
      isNPCNavigationStepWalkable: () => true,
      isNPCOnWallLevel: () => false,
      hasDynamicNPCObstacle: () => false,
      getNPCGroundHeightAt: () => 0,
    },
  );
  assert.ok(Math.hypot(point.x, point.z) > 1.8);
  assert.ok(Math.hypot(point.x, point.z) <= 3.400001);
});

test("stuck recovery selects a clear alternate side and retains the goal", () => {
  const npc = { x: 0, z: 0 };
  assert.equal(startNPCStuckDetour(npc, 10, 0, (x, z) => z < 0), true);
  assert.equal(npc.stuckDetour.goalX, 10);
  assert.ok(npc.stuckDetour.z < 0);
  assert.equal(updateNPCStuckDetour(npc, 10, 0, 0.5), true);
  npc.x = npc.stuckDetour.x;
  npc.z = npc.stuckDetour.z;
  assert.equal(updateNPCStuckDetour(npc, 10, 0, 0.5), false);
  assert.equal(npc.stuckDetour, null);
});

test("unavailable, expired, or obsolete detours do not replace the goal", () => {
  const npc = { x: 0, z: 0 };
  assert.equal(startNPCStuckDetour(npc, 10, 0, () => false), false);
  assert.equal(npc.stuckDetour, null);
  assert.equal(startNPCStuckDetour(npc, 10, 0, () => true), true);
  assert.equal(updateNPCStuckDetour(npc, 20, 0, 0.5), false);
  assert.equal(startNPCStuckDetour(npc, 10, 0, () => true), true);
  assert.equal(updateNPCStuckDetour(npc, 10, 0, 6), false);
});

test("repeated recovery attempts try the opposite side first", () => {
  const npc = { x: 0, z: 0 };
  startNPCStuckDetour(npc, 10, 0, () => true);
  const firstSide = Math.sign(npc.stuckDetour.z);
  startNPCStuckDetour(npc, 10, 0, () => true);
  assert.equal(Math.sign(npc.stuckDetour.z), -firstSide);
});

test("main-thread recovery invalidates the old path and starts a detour", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const recovery = source.slice(
    source.indexOf("function recoverStuckNPC("),
    source.indexOf("function updateNPCStuckDetection("),
  );
  const npc = {
    x: 0,
    z: 0,
    aiState: "patrol",
    navPath: [{ x: 4, z: 0 }],
    navPathPending: true,
    navPathRequestId: 7,
  };
  runInNewContext(`${recovery}\nrecoverStuckNPC(npc, 10, 0);`, {
    npc,
    wallEdge: 30,
    findNearbyWalkableTeleportPoint: () => ({ x: 1, z: 0 }),
    syncNPCGroundHeight: () => {},
    updateNPCCollisionGridPosition: () => {},
    canNPCMoveTo: () => true,
    isNPCNavigationStepClear: () => true,
    startNPCStuckDetour,
    resetNPCStuckTracking: () => {},
    getNPCMovementState: () => "walk",
  });
  assert.equal(npc.x, 1);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navPathRequestId, -1);
  assert.equal(npc.stuckDetour.goalX, 10);
  assert.notEqual(npc.stuckDetour.z, 0);
});

test("central wall archers recover without teleporting, including when blocked", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const recovery = source.slice(
    source.indexOf("function recoverStuckNPC("),
    source.indexOf("function updateNPCStuckDetection("),
  );
  for (const clear of [true, false]) {
    const npc = {
      x: -30, z: -20, groundY: 7, wallSide: 3, weaponType: 3,
      navPath: [{ x: -30, z: -30 }], navPathPending: true, navPathRequestId: 7,
    };
    runInNewContext(`${recovery}\nrecoverStuckNPC(npc, -30, -30);`, {
      npc, wallTopY: 7, isCastleDefender: () => true,
      startNPCStuckDetour, canNPCMoveTo: () => clear,
      isNPCNavigationStepClear: () => clear, resetNPCStuckTracking: () => {},
      findNearbyWalkableTeleportPoint: () => { throw new Error("unexpected teleport"); },
    });
    assert.equal(npc.x, -30);
    assert.equal(npc.z, -20);
    assert.equal(npc.navPath.length, 0);
    assert.equal(npc.navPathPending, false);
    assert.equal(npc.navPathRequestId, -1);
    assert.equal(Boolean(npc.stuckDetour), clear);
    assert.equal(npc.navRetryTimer, clear ? 0 : 0.45);
  }
});

test("main-thread recovery only searches within 1.8 units", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const search = source.slice(
    source.indexOf("function findNearbyWalkableTeleportPoint("),
    source.indexOf("function recoverStuckNPC("),
  );
  const point = runInNewContext(
    `${search}\nfindNearbyWalkableTeleportPoint(npc, 100, 0);`,
    {
      npc: { x: 0, z: 0, scale: 1 },
      NPC_STUCK_RECOVERY_RADII,
      npcCollisionRadius: 0.3,
      npcObstaclePadding: 0.1,
      canNPCMoveTo: () => true,
      isNPCNavigationPositionWalkable: () => true,
      isNPCNavigationStepWalkable: () => true,
      isNPCOnWallLevel: () => false,
      hasDynamicNPCObstacle: () => false,
      getNPCGroundHeightAt: () => 0,
    },
  );
  assert.ok(Math.hypot(point.x, point.z) <= 1.800001);
});

test("commuting and wandering citizens recover after three seconds of blocked movement", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const detection = source.slice(
    source.indexOf("function resetNPCStuckTracking("),
    source.indexOf("function findNearbyWalkableTeleportPoint("),
  ) + source.slice(
    source.indexOf("function updateNPCStuckDetection("),
    source.indexOf("function updateHandoffRecovery("),
  );
  const movement = source.slice(
    source.indexOf("function moveNPCTo("),
    source.indexOf("function moveNPCAwayFrom("),
  );
  const clamp = source.slice(
    source.indexOf("function clampCitizenInteriorMovement("),
    source.indexOf("function pushNPCsFromPlayer("),
  );
  for (const aiState of ["travel-village", "travel-castle", "gate-closed-return", "village-wander"]) {
    const npc = {
      x: 0, z: 0, index: 1, scale: 1, heading: 0, role: "civilian",
      profession: "citizen", aiState, weaponType: 0, navPath: [{ x: 10, z: 0 }],
      navTargetX: 10, navTargetZ: 0, navRetryTimer: 0, navBlockedTimer: 0,
      navStuckAnchorX: 0, navStuckAnchorZ: 0, navStuckTimer: 0,
    };
    let recoveries = 0;
    const context = {
      npc, Math,
      THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
      npcStuckDisplacement: 0.2, npcStuckDuration: 3,
      npcCollisionRadius: 0.3, npcObstaclePadding: 0.1,
      cityInteriorLimit: 25, worldHalfExtent: 1000, npcLimit: 1000,
      getNPCMovementState: () => "walk", roadStep: {},
      npcCommutesOutsideCity: () => true,
      overlapsStairArea: () => false, shouldCombatantAttackGate: () => false,
      updateNPCStuckDetour: () => false, isCastleAttacker: () => false,
      isGroundPatrol: () => false, roadWaypoint: () => false,
      isNPCNavigationStepWalkable: () => true,
      findNPCPath: () => [{ x: 10, z: 0 }],
      getSmoothedNavigationDestination: (npc, point) => point,
      getNPCSlopeAdjustedDestination: (npc, point) => point,
      getNPCMovementSpeed: () => 1,
      getNPCGroundHeightAt: () => 0, isOnOutlyingCastleRamp: () => false,
      getNPCProximityAvoidance: () => null, canNPCMoveTo: () => false,
      pushNPCsBlockingMove: () => false, forEachNearbyNPC: () => {},
      updateNPCCollisionGridPosition: () => {},
      recoverStuckNPC: () => { recoveries += 1; },
    };
    runInNewContext(`${detection}\n${clamp}\n${movement}\nfor (let i = 0; i < 6; i++) moveNPCTo(npc, 10, 0, 0.5);`, context);
    assert.equal(recoveries, 1, aiState);
    assert.equal(npc.stuckFailsafeAttemptFrames, 4, aiState);
  }
});
