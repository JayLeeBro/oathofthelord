import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { findCentralWallRecoveryPoint } from "../src/core/central-wall-navigation.js";
import {
  isSegmentBlockedByLargeObstacle,
  NPC_STUCK_FAILSAFE_RADII,
  NPC_STUCK_RECOVERY_RADII,
  shouldHoldForNavigationPath,
  startNPCStuckDetour,
  updateNPCStuckDetour,
  updateNPCStuckFailsafe,
} from "../src/core/npc-stuck-detour.js";

test("large obstacle segments use full paths while small obstacles can sidestep", () => {
  const wall = {
    minX: 2,
    maxX: 3,
    minZ: -2,
    maxZ: 2,
  };
  const tree = {
    minX: 2,
    maxX: 3,
    minZ: -0.5,
    maxZ: 0.5,
  };

  assert.equal(
    isSegmentBlockedByLargeObstacle(0, 0, 5, 0, [wall]),
    true,
  );
  assert.equal(
    isSegmentBlockedByLargeObstacle(0, 0, 5, 0, [tree]),
    false,
  );
  assert.equal(
    isSegmentBlockedByLargeObstacle(0, 0, 5, 0, [wall], 0, new Set([wall])),
    false,
  );
  assert.equal(
    isSegmentBlockedByLargeObstacle(0, 0, 5, 0, [], 0, null, [
      { x: 3, z: 0, radius: 3 },
    ]),
    true,
  );
});

test("all NPCs hold position while a blocked route is being searched", () => {
  const npc = {
    role: "soldier",
    navPath: [],
    navPathPending: true,
    navRetryTimer: 0,
  };
  assert.equal(shouldHoldForNavigationPath(npc, true), true);
  assert.equal(shouldHoldForNavigationPath(npc, false), false);
  assert.equal(
    shouldHoldForNavigationPath({ ...npc, navPath: [{ x: 2, z: 0 }] }, true),
    false,
  );
});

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

test("central wall failsafe ignores tiny jitter but resets after real displacement", () => {
  const npc = { x: 0, z: 0 };
  for (let tick = 0; tick < 59; tick++) {
    npc.x = tick % 2 === 0 ? 0.01 : 0;
    assert.equal(updateNPCStuckFailsafe(npc, 0.5, true, 0.35), false);
  }
  assert.equal(updateNPCStuckFailsafe(npc, 0.5, true, 0.35), true);
  npc.x = 0.5;
  assert.equal(updateNPCStuckFailsafe(npc, 0.5, true, 0.35), false);
});

test("central wall stuck recovery replans to the same patrol point instead of sidestepping", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(
    source.indexOf("function recoverStuckNPC("),
    source.indexOf("function updateNPCStuckDetection("),
  );
  const npc = {
    x: 0, z: -30, groundY: 7, wallSide: 0, wallPatrolRouteIndex: 4,
    wallPatrolDirection: -1, navPath: [{ x: 1, z: -30 }], navPathPending: false,
    stuckDetour: { x: 2, z: -28 },
  };
  let requestedTarget;
  const context = {
    npc, wallTopY: 7,
    isNPCNavigationPositionWalkable: () => true,
    invalidateNPCPathRequest: () => {},
    findNPCPath: (_npc, x, z) => {
      requestedTarget = { x, z };
      return [{ x: 2, z: -32 }];
    },
    resetNPCStuckTracking: () => {},
  };
  runInNewContext(`${code}\nrecoverStuckNPC(npc, 10, -30);`, context);
  assert.deepEqual(requestedTarget, { x: 10, z: -30 });
  assert.equal(npc.wallPatrolRouteIndex, 4);
  assert.equal(npc.wallPatrolDirection, -1);
  assert.equal(npc.stuckDetour, null);
  assert.equal(npc.navPath[0].z, -32);
});

test("central wall movement preserves valid paths and replans displaced paths without changing the patrol index", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(
    source.indexOf("function moveNPCTo("), source.indexOf("function moveNPCAwayFrom("),
  );
  const npc = {
    x: 0, z: -30, index: 1, scale: 1, heading: 0, role: "soldier",
    groundY: 7, wallSide: 0, wallPatrolRouteIndex: 4,
    aiState: "wall-patrol", weaponType: 2, targetIndex: -1,
    navPath: [{ x: 2, z: -32 }], navTargetX: 8, navTargetZ: -30,
    navRetryTimer: 0, navBlockedTimer: 0,
  };
  const context = {
    npc, wallTopY: 7, wallEdge: 30, towerPositions: [],
    npcCollisionRadius: 0.3, npcObstaclePadding: 0.1,
    npcLimit: 100, worldHalfExtent: 100,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    npcCommutesOutsideCity: () => false, isOutlyingWallGarrison: () => false,
    overlapsStairArea: () => false, shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour: () => false, isCastleAttacker: () => false,
    isBanditCampTravel: () => false, shouldHoldForNavigationPath,
    getNPCSlopeAdjustedDestination: (_npc, point) => point,
    getSmoothedNavigationDestination: (_npc, point) => point,
    getNPCMovementSpeed: () => 1, getNPCGroundHeightAt: () => 7,
    isOnOutlyingCastleRamp: () => false, getNPCProximityAvoidance: () => null,
    canNPCMoveTo: () => true, clampCitizenInteriorMovement: () => {},
    updateNPCCollisionGridPosition: () => {}, getNPCMovementState: () => "walk",
    isNPCNavigationStepWalkable: () => true, updateNPCStuckDetection: () => {},
  };
  runInNewContext(`${code}\nmoveNPCTo(npc, 8, -30, 0.1);`, context);
  assert.equal(npc.navPath.length, 1);
  assert.equal(npc.wallPatrolRouteIndex, 4);
  assert.ok(npc.x > 0 && npc.z < -30);
  npc.x = 0;
  npc.z = -30;
  context.isNPCNavigationStepWalkable = () => false;
  let requestedTarget;
  context.findNPCPath = (_npc, x, z) => {
    requestedTarget = { x, z };
    npc.navPathPending = true;
    return [];
  };
  runInNewContext(`${code}\nmoveNPCTo(npc, 8, -30, 0.1);`, context);
  assert.deepEqual(requestedTarget, { x: 8, z: -30 });
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, true);
  assert.equal(npc.wallPatrolRouteIndex, 4);
});

test("a central wall guard pushed into an obstacle recovers nearby before replanning its original target", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(
    source.indexOf("function recoverStuckNPC("), source.indexOf("function updateNPCStuckDetection("),
  );
  const npc = {
    x: 0, z: -30, groundY: 7, wallSide: 0, wallPatrolRouteIndex: 2,
    wallPatrolDirection: 1, navPath: [], navPathPending: true,
  };
  let target;
  runInNewContext(`${code}\nrecoverStuckNPC(npc, 10, -30);`, {
    npc, wallTopY: 7, findCentralWallRecoveryPoint,
    centralWallNavigation: { extent: 30, halfWidth: 3, towerRadius: 4, towers: [] },
    isNPCNavigationPositionWalkable: (_npc, x) => x > 1,
    canNPCMoveTo: (_npc, x) => x > 1,
    getNPCGroundHeightAt: () => 7, syncNPCGroundHeight: () => {},
    updateNPCCollisionGridPosition: () => {},
    invalidateNPCPathRequest: () => { npc.navPathPending = false; },
    findNPCPath: (_npc, x, z) => { target = { x, z }; return [{ x, z }]; },
    resetNPCStuckTracking: () => {},
  });
  assert.ok(npc.x > 1 && npc.x <= 3.4);
  assert.equal(npc.groundY, 7);
  assert.equal(npc.wallPatrolRouteIndex, 2);
  assert.equal(npc.wallPatrolDirection, 1);
  assert.deepEqual(target, { x: 10, z: -30 });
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
    isSegmentBlockedByLargeObstacle: () => false,
    navMeshObstacleBoxes: [],
    treeObstacles: new Set(),
    npcCollisionRadius: 0.3,
    npcObstaclePadding: 0.1,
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

test("main-thread recovery does not sidestep a large obstruction", () => {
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
    role: "soldier",
    scale: 1,
    navPath: [{ x: 5, z: 0 }],
    navPathPending: true,
    navPathRequestId: 7,
    stuckDetour: { x: 1, z: 2, goalX: 10, goalZ: 0, remaining: 3 },
  };
  let detourCalls = 0;
  runInNewContext(`${recovery}\nrecoverStuckNPC(npc, 10, 0);`, {
    npc,
    navMeshObstacleBoxes: [{ minX: 2, maxX: 3, minZ: -2, maxZ: 2 }],
    treeObstacles: new Set(),
    npcCollisionRadius: 0.3,
    npcObstaclePadding: 0.1,
    isSegmentBlockedByLargeObstacle,
    resetNPCStuckTracking: () => {},
    startNPCStuckDetour: () => { detourCalls += 1; return true; },
  });

  assert.equal(detourCalls, 0);
  assert.equal(npc.stuckDetour, null);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navRetryTimer, 0);
});

test("central wall recovery preserves a pending path request without teleporting", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const recovery = source.slice(
    source.indexOf("function recoverStuckNPC("),
    source.indexOf("function updateNPCStuckDetection("),
  );
  const npc = {
    x: -30, z: -20, groundY: 7, wallSide: 3, weaponType: 3,
    navPath: [{ x: -30, z: -30 }], navPathPending: true, navPathRequestId: 7,
  };
  runInNewContext(`${recovery}\nrecoverStuckNPC(npc, -30, -30);`, {
    npc, wallTopY: 7, resetNPCStuckTracking: () => {},
    isNPCNavigationPositionWalkable: () => true,
    findNPCPath: () => { throw new Error("unexpected duplicate path request"); },
    findNearbyWalkableTeleportPoint: () => { throw new Error("unexpected teleport"); },
  });
  assert.equal(npc.x, -30);
  assert.equal(npc.z, -20);
  assert.equal(npc.navPath.length, 1);
  assert.equal(npc.navPathPending, true);
  assert.equal(npc.navPathRequestId, 7);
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

test("visible NPCs start a side detour before reaching a tree in their path", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const movement = source.slice(
    source.indexOf("function moveNPCTo("),
    source.indexOf("function moveNPCAwayFrom("),
  );
  const npc = {
    x: 0,
    z: 0,
    index: 1,
    scale: 1,
    heading: 0,
    role: "soldier",
    aiState: "patrol",
    goalX: 10,
    goalZ: 0,
    weaponType: 0,
    navPath: [],
    navPathPending: true,
    navPathRequestId: 7,
    navTargetX: 10,
    navTargetZ: 0,
    navRetryTimer: 0.45,
    navBlockedTimer: 0,
    navStuckAnchorX: 0,
    navStuckAnchorZ: 0,
  };
  const context = {
    npc,
    Math,
    THREE: {
      MathUtils: {
        clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
      },
    },
    npcStuckDisplacement: 0.2,
    npcStuckDuration: 3,
    npcCollisionRadius: 0.3,
    npcObstaclePadding: 0.1,
    isSegmentBlockedByLargeObstacle: () => false,
    navMeshObstacleBoxes: [],
    treeObstacles: new Set(),
    shouldHoldForNavigationPath,
    cityInteriorLimit: 25,
    worldHalfExtent: 1000,
    npcLimit: 1000,
    getNPCMovementState: () => "walk",
    roadStep: {},
    npcCommutesOutsideCity: () => true,
    overlapsStairArea: () => false,
    shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour,
    startNPCStuckDetour,
    updateNPCStuckDetection: () => {},
    isCastleAttacker: () => false,
    isBanditCampTravel: () => false,
    isGroundPatrol: () => false,
    roadWaypoint: () => false,
    isNPCNavigationStepWalkable: (_npc, startX, startZ, endX, endZ) =>
      !(startX === 0 && startZ === 0 && endX >= 3 && endZ === 0),
    findNPCPath: () => [],
    getSmoothedNavigationDestination: (_npc, destination) => destination,
    getNPCSlopeAdjustedDestination: (_npc, destination) => destination,
    getNPCMovementSpeed: () => 1,
    getNPCGroundHeightAt: () => 0,
    isOnOutlyingCastleRamp: () => false,
    getNPCProximityAvoidance: () => null,
    canNPCMoveTo: (candidate, x, z) =>
      (x === candidate.x && z === candidate.z) ||
      Math.abs(z - candidate.z) > 0.001,
    clampCitizenInteriorMovement: () => {},
    pushNPCsBlockingMove: () => false,
    forEachNearbyNPC: () => {},
    updateNPCCollisionGridPosition: () => {},
    resetNPCStuckTracking: () => {},
  };

  assert.equal(context.isNPCNavigationStepWalkable(npc, 0, 0, 0.5, 0), true);
  runInNewContext(`${movement}\nmoveNPCTo(npc, 10, 0, 0.5);`, context);
  assert.equal(npc.moving, true);
  assert.ok(npc.stuckDetour);
  assert.notEqual(npc.z, 0);
});

test("visible NPCs wait for a full path instead of sidestepping a large wall", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const movement = source.slice(
    source.indexOf("function moveNPCTo("),
    source.indexOf("function moveNPCAwayFrom("),
  );
  const npc = {
    x: 0,
    z: 0,
    index: 1,
    scale: 1,
    heading: 0,
    role: "soldier",
    profession: "guard",
    aiState: "patrol",
    weaponType: 0,
    navPath: [],
    navPathPending: false,
    navPathRequestId: -1,
    navTargetX: 10,
    navTargetZ: 0,
    navRetryTimer: 0,
    navBlockedTimer: 0,
    navStuckAnchorX: 0,
    navStuckAnchorZ: 0,
    proactiveDetourCooldown: 0,
  };
  const wall = { minX: 2, maxX: 3, minZ: -2, maxZ: 2 };
  let detourCalls = 0;
  let pathRequests = 0;
  const context = {
    npc,
    Math,
    THREE: {
      MathUtils: {
        clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
      },
    },
    npcStuckDisplacement: 0.2,
    npcStuckDuration: 3,
    npcCollisionRadius: 0.3,
    npcObstaclePadding: 0.1,
    navMeshObstacleBoxes: [wall],
    treeObstacles: new Set(),
    isSegmentBlockedByLargeObstacle,
    shouldHoldForNavigationPath,
    cityInteriorLimit: 25,
    worldHalfExtent: 1000,
    npcLimit: 1000,
    getNPCMovementState: () => "walk",
    roadStep: {},
    npcCommutesOutsideCity: () => false,
    overlapsStairArea: () => false,
    shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour: () => false,
    startNPCStuckDetour: () => { detourCalls += 1; return true; },
    updateNPCStuckDetection: () => {},
    isCastleAttacker: () => false,
    isBanditCampTravel: () => false,
    isGroundPatrol: () => false,
    roadWaypoint: () => false,
    isNPCNavigationStepWalkable: () => false,
    findNPCPath: () => { pathRequests += 1; return []; },
  };

  runInNewContext(`${movement}\nmoveNPCTo(npc, 10, 0, 0.5);`, context);

  assert.equal(pathRequests, 1);
  assert.equal(detourCalls, 0);
  assert.equal(npc.moving, false);
  assert.equal(npc.z, 0);
});

test("visible nomad mounts start a shared detour before pausing for a path", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const movement = source.slice(
    source.indexOf("function updateNomadMountEscape("),
    source.indexOf("function requestNomadMountRecovery("),
  );
  const mount = {
    x: 0,
    z: 0,
    goalX: 10,
    goalZ: 0,
    groundY: 0,
    heading: 0,
    state: { phase: "fleeing" },
    navPath: [],
    navRetryTimer: 0,
    navPathPending: false,
    navPathRequestId: -1,
    stuckSeconds: 0,
    stuckWarning: false,
    recoverySide: 1,
  };
  const context = {
    mount,
    Math,
    nomadMountPathRequests: new Map(),
    updateNPCStuckDetour,
    startNPCStuckDetour,
    isNPCNavigationStepWalkable: (_mount, startX, startZ, endX, endZ) =>
      !(startX === 0 && startZ === 0 && endX > 0 && endZ === 0),
    hasDynamicNPCObstacle: () => false,
    getNPCGroundHeightAt: () => 0,
    getHorseRidingSpeed: () => 1,
    PLAYER_RUN_SPEED: 1,
    findNomadMountPath: () => {
      throw new Error("unexpected path request before the detour");
    },
    updateNPCCollisionGridPosition: () => {},
  };

  runInNewContext(`${movement}\nupdateNomadMountEscape(mount, 0.5);`, context);
  assert.equal(mount.moving, true);
  assert.ok(Math.hypot(mount.x, mount.z) > 0);
  assert.notEqual(mount.z, 0);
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
      isSegmentBlockedByLargeObstacle: () => false,
      navMeshObstacleBoxes: [],
      treeObstacles: new Set(),
      shouldHoldForNavigationPath,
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
