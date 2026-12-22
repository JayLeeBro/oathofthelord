import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  findRangedFiringPosition,
  isRangedSoldier,
  isRangedTargetSuppressed,
  updateRangedBlockedTimer,
} from "../src/entities/npc-ranged-recovery.js";

test("blocked shots resume after one continuous second and reacquire on a clear shot", () => {
  const npc = {};
  assert.equal(updateRangedBlockedTimer(npc, 5, true, 0.5), false);
  assert.equal(updateRangedBlockedTimer(npc, 5, true, 0.5), true);
  assert.equal(isRangedTargetSuppressed(npc, 5, false), true);
  assert.equal(isRangedTargetSuppressed(npc, 6, true), false);
  assert.equal(isRangedTargetSuppressed(npc, 5, true), false);
  assert.equal(npc.rangedAdvanceTimer, 0);
});

test("a clear shot or a different target resets the blocked timer", () => {
  const npc = {};
  assert.equal(updateRangedBlockedTimer(npc, 5, true, 0.75), false);
  assert.equal(updateRangedBlockedTimer(npc, 5, false, 0.5), false);
  assert.equal(updateRangedBlockedTimer(npc, 5, true, 0.5), false);
  assert.equal(updateRangedBlockedTimer(npc, 6, true, 0.5), false);
  assert.equal(updateRangedBlockedTimer(npc, 6, true, 0.5), true);
});

test("main-thread blocked ground archer clears its target and resumes its goal", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0,
    z: 0,
    groundY: 0,
    role: "soldier",
    weaponType: 3,
    primaryWeaponType: 3,
    targetIndex: 5,
    rangedBlockedTimer: 0.5,
    rangedBlockedTargetIndex: 5,
    rangedResumeGoalX: 20,
    rangedResumeGoalZ: 0,
    rangedResumeAiState: "patrol",
    navPath: [{ x: 10, z: 0 }],
    navPathPending: true,
    attackTimer: 0,
  };
  const target = { index: 5, x: 0, z: 10, groundY: 0 };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, {
    npc,
    target,
    getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false,
    canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed,
    isRangedSoldier,
    updateRangedBlockedTimer,
    getNPCAttackRange: () => 40,
    isOnWall: () => false,
    isOutlyingWallGarrison: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false,
    hasRangedLineOfSight: () => false,
    hasClearProjectileTrajectory: () => false,
    findMainRangedFiringPosition: () => false,
  });
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.aiState, "patrol");
  assert.equal(npc.goalX, 20);
  assert.equal(npc.rangedAdvanceUntilClear, true);
  assert.equal(npc.navPath.length, 0);
});

test("firing positions must pass the shared navigation and clear-shot check", () => {
  const npc = { x: 0, z: 0 };
  const target = { index: 5 };
  assert.equal(findRangedFiringPosition(npc, target, null, (_npc, _target, x, z) =>
    x > 3 && Math.abs(z) < 0.001), true);
  assert.equal(npc.rangedFiringX, 4);
  assert.equal(npc.rangedFiringZ, 0);
  assert.equal(npc.rangedFiringTargetIndex, 5);
  assert.equal(findRangedFiringPosition(npc, target, null, () => false), false);
});

test("wall firing positions remain on the same rotated wall segment", () => {
  const npc = { x: 0, z: 10 };
  const target = { index: 7 };
  const wall = { x: 0, z: 0, cosine: 0, sine: 1, extent: 10 };
  assert.equal(findRangedFiringPosition(npc, target, wall, (_npc, _target, x, z) =>
    Math.abs(x) > 3 && z === 10), true);
  assert.equal(Math.abs(npc.rangedFiringX), 4);
  assert.equal(npc.rangedFiringZ, 10);
});

test("main-thread blocked shooter moves to a selected firing position and fires", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "soldier", weaponType: 2,
    primaryWeaponType: 2, targetIndex: 5, aiState: "engage",
    rangedBlockedTimer: 0.5, rangedBlockedTargetIndex: 5,
    navPath: [], attackTimer: 0, attackCooldown: 0, rangedDrawTimer: 0.35,
  };
  const target = { index: 5, x: 0, z: 10, groundY: 0 };
  const context = {
    npc, target, getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed, isRangedSoldier, updateRangedBlockedTimer,
    getNPCAttackRange: () => 40, isOnWall: () => false,
    isOutlyingWallGarrison: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: (shooter) => shooter.x >= 4,
    hasClearProjectileTrajectory: (shooter) => shooter.x >= 4,
    findMainRangedFiringPosition: (shooter, enemy) => {
      shooter.rangedFiringX = 4;
      shooter.rangedFiringZ = 0;
      shooter.rangedFiringTargetIndex = enemy.index;
      shooter.rangedFiringElapsed = 0;
      return true;
    },
    moveNPCTo: (shooter, x, z) => { shooter.x = x; shooter.z = z; },
    isTargetInForwardVision: () => true,
    random: () => 0.5,
    npcAttackDuration: 0.5,
    setNPCThought() {},
  };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5); engageNPC(npc, target, 0.5);`, context);
  assert.equal(npc.x, 4);
  assert.equal(npc.targetIndex, 5);
  assert.equal(npc.rangedFiringActive, true);
  assert.equal(npc.rangedAdvanceUntilClear, false);
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, context);
  assert.equal(npc.rangedFiringActive, false);
  assert.equal(npc.attackTargetIndex, 5);
  assert.equal(npc.attackResolved, false);
});

test("outlying wall shots reject the same near-target obstruction as projectile launch", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function hasClearProjectileTrajectory(");
  const end = source.indexOf("\nfunction prepareProjectileGuard(", start);
  const shooter = { x: 0, z: 0, groundY: 0, heading: 0, weaponType: 2 };
  const target = { index: 5, x: 0, z: 10, groundY: 7, homeCastleId: "outer", garrisonLevel: "wall" };
  const box = { minX: -0.5, maxX: 0.5, minY: 7.5, maxY: 8.5, minZ: 9.9, maxZ: 10.1 };
  const context = {
    shooter, target, elapsed: 0, projectileGravity: 9.8, projectileMaxAge: 5,
    courtyardStructureCollisionBoxes: [box],
    wallCollisionBoxes: [], stairRailingCollisionBoxes: [], stairSolidCollisionBoxes: [],
    stairWallCollisionBoxes: [], towerLintelCollisionBoxes: [], wallTopY: 20,
    blocksRangedLineOfSight: () => true, lineHitsOutlyingCastleGate: () => false,
    lineHitsTower: () => false, hitsCityWall: () => false,
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    getNPCProjectileAim: () => ({ origin: { x: 0, y: 1.16, z: 0 }, velocity: { x: 0, y: 7, z: 10 } }),
    getSurfaceHeight: () => -100,
  };
  const intersection = source.slice(source.indexOf("function getLineBoxIntersection("), source.indexOf("function lineIntersectsXZGateRect("));
  const loose = source.slice(source.indexOf("function isRangedLineBlocked("), source.indexOf("function lineHitsOutlyingCastleGate("));
  const strict = source.slice(source.indexOf("function isCourtyardStructureBlockingLine("), source.indexOf("function isGroundRangedAttackingCentralWall("));
  runInNewContext(`${intersection}\n${loose}\n${strict}\n${source.slice(start, end)}
    this.clear = hasClearProjectileTrajectory; this.loose = isRangedLineBlocked;`, context);
  assert.equal(context.loose(0, 1.16, 0, 0, 7.9, 10), false);
  assert.equal(context.clear(shooter, target), false);
  box.minX = 1;
  box.maxX = 2;
  assert.equal(context.clear(shooter, target), true);
});

test("visible expeditions preserve the firing-position path while engaging", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("    const retainSiegePath =", source.indexOf("function updateVisibleFactionExpedition("));
  const end = source.indexOf("    engageNPC(npc, retainedCombatTarget, delta);", start);
  const npc = {
    targetCastleId: "outer", occupationGarrison: false, aiState: "engage",
    navTargetX: 4, navTargetZ: 0, rangedFiringActive: true,
    rangedFiringTargetIndex: 5, navPath: [{ x: 4, z: 0 }], navRetryTimer: 2,
  };
  const context = { npc, retainedCombatTarget: { index: 5, x: 0, z: 10 } };
  runInNewContext(`{${source.slice(start, end)}}`, context);
  assert.equal(npc.navPath.length, 1);
  assert.equal(npc.navRetryTimer, 2);
  npc.rangedFiringActive = false;
  runInNewContext(`{${source.slice(start, end)}}`, context);
  assert.equal(npc.navPath.length, 0);
});

test("main-thread ranged aim stall survives changes between living targets", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "soldier", weaponType: 2,
    primaryWeaponType: 2, targetIndex: 5, aiState: "engage",
    navPath: [], attackTimer: 0, attackCooldown: 100, rangedDrawTimer: 0.35,
    rangedAimStallTimer: 0, rangedAimStallTargetIndex: -1,
  };
  const targets = [
    { index: 5, x: 0, z: 10, groundY: 0 },
    { index: 6, x: 1, z: 10, groundY: 0 },
  ];
  const context = {
    npc, targets, getNearestVisibleCombatTarget: (_npc, target) => target,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed, isRangedSoldier, updateRangedBlockedTimer,
    getNPCAttackRange: () => 40, isOnWall: () => false,
    isOutlyingWallGarrison: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true,
    isTargetInForwardVision: () => true,
    moveNPCTo: (unit, x, z) => { unit.goalX = x; unit.goalZ = z; },
  };
  runInNewContext(`${engage}
    for (let i = 0; i < 6; i += 1) engageNPC(npc, targets[i % 2], 0.5);
  `, context);
  assert.equal(npc.rangedAdvanceTargetIndex, 6);
  assert.equal(npc.rangedAdvanceTimer, 3);
});

test("ground expedition archers pursue targets beyond range and recover when unable to move", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "soldier", weaponType: 2,
    primaryWeaponType: 2, targetIndex: 5, aiState: "engage",
    factionExpedition: true, factionDeparted: true, targetCastleId: "central",
    navPath: [], attackTimer: 0, attackCooldown: 0, rangedDrawTimer: 0.35,
    rangedAimStallTimer: 0, rangedAimStallTargetIndex: -1,
  };
  const target = { index: 5, x: 0, z: 50, groundY: 0 };
  let canMove = true;
  let movementCalls = 0;
  const context = {
    npc, target, getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed, isRangedSoldier, updateRangedBlockedTimer,
    getNPCAttackRange: () => 40, isOnWall: () => false,
    isOutlyingWallGarrison: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true,
    getOffscreenCastleTarget: () => ({ x: 20, z: 0 }),
    moveNPCTo: (unit) => { movementCalls += 1; unit.moving = canMove; },
  };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, context);
  assert.equal(movementCalls, 1);
  assert.equal(npc.moving, true);
  assert.equal(npc.rangedAimStallTimer, 0);
  canMove = false;
  runInNewContext(`${engage}\nfor (let i = 0; i < 6; i += 1) engageNPC(npc, target, 0.5);`, context);
  assert.equal(npc.rangedAdvanceTargetIndex, target.index);
  assert.equal(npc.rangedAdvanceTimer, 3);
  assert.equal(npc.rangedDrawTimer, 0);

  npc.rangedAdvanceTimer = 0;
  npc.rangedDrawTimer = 0.35;
  npc.aiState = "engage";
  canMove = true;
  movementCalls = 0;
  context.isGroundRangedAttackingCentralWall = () => true;
  context.getCentralWallRangedFiringPosition = () => ({ x: 0, z: 30 });
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, context);
  assert.equal(movementCalls, 1);
  assert.equal(npc.moving, true);
});

test("ground ranged soldiers approach an illuminated elevated enemy outside night firing range", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "soldier", weaponType: 2,
    primaryWeaponType: 2, targetIndex: 5, aiState: "engage",
    navPath: [], attackTimer: 0, attackCooldown: 0, rangedDrawTimer: 0.35,
    rangedAimStallTimer: 0, rangedAimStallTargetIndex: -1,
  };
  const target = { index: 5, x: 0, z: 40, groundY: 7, alive: true };
  const context = {
    npc, target, getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed, isRangedSoldier, updateRangedBlockedTimer,
    getNPCAttackRange: () => 30, isOnWall: () => false,
    isOutlyingWallGarrison: () => false, isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true, isTargetInForwardVision: () => true,
    moveNPCTo: (unit, x, z) => { unit.x = x; unit.z = z; unit.moving = true; },
    random: () => 0.5, npcAttackDuration: 0.5, setNPCThought() {},
  };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, context);
  assert.ok(npc.z > 0 && npc.z < target.z);
  assert.ok(target.z - npc.z < 30);
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.5);`, context);
  assert.equal(npc.attackTargetIndex, 5);
  assert.equal(npc.attackResolved, false);
});

test("main-thread blocked shooter keeps its target while finding a firing angle", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const select = source.slice(
    source.indexOf("function getNearestVisibleCombatTarget("),
    source.indexOf("function engageNPC("),
  );
  const target = { index: 5, x: 0, z: 10, alive: true };
  const closer = { index: 6, x: 0, z: 5, alive: true };
  const npc = {
    x: 0, z: 0, role: "soldier", weaponType: 2,
    rangedFiringTargetIndex: 5, rangedBlockedTimer: 0.5,
    nearestCombatScanTimer: 1, nearestCombatTargetIndex: 6,
  };
  const context = {
    npc, target, isRangedSoldier,
    getNPCCombatTarget: () => closer,
    canNPCFightTarget: () => true,
    isOutlyingWallGarrison: () => false,
    closerCombatTarget: (_npc, a, b) => b ?? a,
    getNPCAttackRange: () => 40,
  };
  assert.equal(runInNewContext(`${select}\ngetNearestVisibleCombatTarget(npc, target, 0.1);`, context), target);
  npc.rangedFiringTargetIndex = -1;
  npc.attackTargetIndex = target.index;
  npc.attackTimer = 0.4;
  npc.attackResolved = false;
  assert.equal(runInNewContext("getNearestVisibleCombatTarget(npc, target, 0.1);", context), target);
  npc.attackResolved = true;
  assert.equal(runInNewContext("getNearestVisibleCombatTarget(npc, target, 0.1);", context), closer);
});
