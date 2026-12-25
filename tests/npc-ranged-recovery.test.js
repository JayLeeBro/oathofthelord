import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { getNomadAttackAimHeight, getNomadRiderHeightOffset } from "../src/entities/nomad-rider-height.js";
import { updateNomadArcherOrbit } from "../src/entities/npc-nomad-archer-orbit.js";
import {
  findRangedFiringPosition,
  isNomadRetreatPosition,
  isRangedSoldier,
  isRangedTargetSuppressed,
  prepareNomadArcherFiringPosition,
  prepareNomadArcherRetreat,
  updateRangedBlockedTimer,
} from "../src/entities/npc-ranged-recovery.js";

test("nomad archers use the shared ranged recovery even without a camp or garrison", () => {
  const npc = { role: "bandit", faction: "nomad-bandit", weaponType: 3 };
  assert.equal(isRangedSoldier(npc), true);
  npc.weaponType = 1;
  assert.equal(isRangedSoldier(npc), false);
  npc.weaponType = 3;
  npc.faction = "bandit";
  assert.equal(isRangedSoldier(npc), false);
});

test("mounted nomad archers retreat only to positions farther from a nearby enemy", () => {
  const npc = {
    x: 0, z: 0, weaponType: 3, mount: { phase: "mounted" },
    attackTimer: 0, rangedFiringActive: false,
  };
  const target = { index: 5, x: 0, z: 3, alive: true };
  let attempts = 0;
  const findPosition = (unit, enemy) => {
    attempts += 1;
    return findRangedFiringPosition(unit, enemy, null, (rider, threat, x, z) =>
      isNomadRetreatPosition(rider, threat, x, z));
  };
  assert.equal(prepareNomadArcherRetreat(npc, target, 0.1, findPosition), true);
  assert.ok(Math.hypot(npc.rangedFiringX, npc.rangedFiringZ - 3) >= 7);
  assert.equal(npc.rangedFiringTargetIndex, 5);
  assert.equal(prepareNomadArcherRetreat(npc, target, 0.1, findPosition), true);
  assert.equal(attempts, 1);
  npc.mount.phase = "dead";
  assert.equal(prepareNomadArcherRetreat(npc, target, 0.1, findPosition), false);
  assert.equal(npc.rangedFiringActive, false);
  assert.equal(npc.nomadRetreatActive, false);
});

test("a failed nomad retreat is throttled and another target cancels an active retreat", () => {
  const npc = { x: 0, z: 0, weaponType: 3, mount: { phase: "mounted" } };
  const target = { index: 5, x: 0, z: 3, alive: true };
  let attempts = 0;
  const blocked = () => { attempts += 1; return false; };
  assert.equal(prepareNomadArcherRetreat(npc, target, 0.1, blocked), false);
  assert.equal(prepareNomadArcherRetreat(npc, target, 0.5, blocked), false);
  assert.equal(attempts, 1);
  assert.equal(prepareNomadArcherRetreat(npc, target, 1, blocked), false);
  assert.equal(attempts, 2);
  npc.nomadRetreatActive = true;
  npc.rangedFiringActive = true;
  npc.rangedFiringTargetIndex = 5;
  assert.equal(prepareNomadArcherRetreat(npc, { ...target, index: 6 }, 0.1, blocked), false);
  assert.equal(npc.rangedFiringActive, false);
});

test("a mounted nomad can start retreating while a shot is in progress", () => {
  const npc = {
    x: 0, z: 0, weaponType: 3, mount: { phase: "mounted" },
    attackTimer: 0.3, attackResolved: false, attackTargetIndex: 5,
  };
  const target = { index: 5, x: 0, z: 3, alive: true };
  const started = prepareNomadArcherRetreat(npc, target, 0.1, (unit) => {
    unit.rangedFiringTargetIndex = target.index;
    return true;
  });
  assert.equal(started, true);
  assert.equal(npc.attackTimer, 0.3);
  assert.equal(npc.attackResolved, false);
  assert.equal(npc.attackTargetIndex, 5);
});

test("visible nomad archer moves away before drawing a sidearm", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "bandit", faction: "nomad-bandit",
    nomadBandit: true, mount: { phase: "mounted" }, weaponType: 3,
    primaryWeaponType: 3, targetIndex: 5, aiState: "engage",
    navPath: [{ x: 0, z: 2 }], navPathPending: true, navPathRequestId: 7,
    attackTimer: 0, attackResolved: true, attackCooldown: 0, guardTimer: 0,
    rangedDrawTimer: 0.35, rangedAimStallTimer: 0,
  };
  const target = { index: 5, x: 0, z: 2, groundY: 0, alive: true };
  const context = {
    npc, target, prepareNomadArcherRetreat,
    getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed: () => false, isRangedSoldier, updateRangedBlockedTimer,
    getNPCAttackRange: () => 40, isOnWall: () => false,
    isOutlyingWallGarrison: () => false,
    isCastleDefender: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true, isTargetInForwardVision: () => true,
    getNPCProjectileAim: () => null, random: () => 0.5,
    npcAttackDuration: 0.5, setNPCThought() {},
    findMainNomadRetreatPosition: (unit, enemy) => {
      unit.rangedFiringX = 0;
      unit.rangedFiringZ = -6;
      unit.rangedFiringTargetIndex = enemy.index;
      unit.rangedFiringElapsed = 0;
      return true;
    },
    moveNPCTo: (unit, x, z) => { unit.x = x; unit.z = z; unit.moving = true; },
  };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.1);`, context);
  assert.equal(npc.z, -6);
  assert.equal(npc.weaponType, 3);
  assert.equal(npc.nomadRetreatActive, true);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navPathRequestId, -1);
});

test("a visible nomad archer starts a shot without stopping its retreat", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "bandit", faction: "nomad-bandit",
    nomadBandit: true, mount: { phase: "mounted" }, weaponType: 3,
    primaryWeaponType: 3, targetIndex: 5, aiState: "engage",
    navPath: [], navPathPending: false, attackTimer: 0, attackResolved: true,
    attackCooldown: 0, guardTimer: 0, rangedDrawTimer: 0.35,
  };
  const target = { index: 5, x: 0, z: 2, groundY: 0, alive: true };
  const context = {
    npc, target, prepareNomadArcherRetreat,
    getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    isRangedTargetSuppressed: () => false, getNPCAttackRange: () => 40,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true,
    getNPCProjectileAim: () => ({ velocity: { x: 0, y: 1, z: 10 } }),
    random: () => 0.5, npcAttackDuration: 0.5,
    findMainNomadRetreatPosition: (unit, enemy) => {
      unit.rangedFiringX = 0;
      unit.rangedFiringZ = -6;
      unit.rangedFiringTargetIndex = enemy.index;
      unit.rangedFiringElapsed = 0;
      return true;
    },
    moveNPCTo: (unit) => { unit.z -= 1; unit.moving = true; },
  };
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.1);`, context);
  assert.equal(npc.z, -1);
  assert.equal(npc.moving, true);
  assert.equal(npc.attackTargetIndex, target.index);
  assert.equal(npc.attackResolved, false);
  assert.equal(npc.attackTimer, 0.5);
  npc.attackTimer = 0;
  npc.attackResolved = true;
  context.hasClearProjectileTrajectory = () => false;
  npc.attackCooldown = 0;
  runInNewContext(`${engage}\nengageNPC(npc, target, 0.1);`, context);
  assert.equal(npc.z, -2);
  assert.equal(npc.attackTimer, 0);
  assert.equal(npc.attackResolved, true);
});

test("a mounted nomad keeps moving while drawing and releases the shot", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const orbit = source.slice(
    source.indexOf("function updateVisibleNomadArcherOrbit("),
    source.indexOf("function engageNPC("),
  );
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const progress = source.slice(
    source.indexOf("function updateNPCAttackProgress("),
    source.indexOf("function updateVisiblePlayerCombat("),
  );
  const npc = {
    x: 0, z: 0, groundY: 0, role: "bandit", faction: "nomad-bandit",
    nomadBandit: true, mount: { phase: "mounted" }, weaponType: 3,
    primaryWeaponType: 3, targetIndex: 5, aiState: "engage",
    navPath: [], attackTimer: 0.4, attackCooldown: 1.5, guardTimer: 0,
    attackResolved: false, attackTargetIndex: 5, rangedDrawTimer: 0.35,
    rangedAimStallTimer: 0, rangedAimStallTargetIndex: -1,
  };
  const target = { index: 5, x: 0, z: 30, groundY: 0, alive: true };
  let shots = 0;
  const context = {
    npc, target, prepareNomadArcherRetreat, prepareNomadArcherFiringPosition,
    findMainNomadFiringPosition: () => false, isRangedTargetSuppressed,
    updateNomadArcherOrbit, isNPCNavigationPositionWalkable: () => true,
    invalidateNPCPathRequest() {},
    isRangedSoldier, updateRangedBlockedTimer,
    getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    getNPCAttackRange: () => 40, isOnWall: () => false,
    isOutlyingWallGarrison: () => false, isCastleDefender: () => false,
    isGroundRangedAttackingCentralWall: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: () => true,
    hasClearProjectileTrajectory: () => true, isTargetInForwardVision: () => false,
    findMainNomadRetreatPosition: () => false,
    moveNPCTo: (unit) => { unit.z += 1; unit.moving = true; },
    getNPCCombatTarget: () => target, areArmedEnemies: () => true,
    canNPCFightTarget: () => true, npcAttackDuration: 0.5,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    launchNPCProjectile: () => { shots += 1; return "launched"; },
    setNPCThought() {}, random: () => 0.5,
  };
  runInNewContext(`${orbit}\n${engage}\n${progress}
    engageNPC(npc, target, 0.1);
    updateNPCAttackProgress(npc, 0.2);
    updateNPCAttackProgress(npc, 0.01);`, context);
  assert.equal(npc.z, 1);
  assert.equal(npc.moving, true);
  assert.equal(shots, 1);
  assert.equal(npc.attackResolved, true);
});

test("visible mounted archers orbit a stationary target while firing", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const orbit = source.slice(
    source.indexOf("function updateVisibleNomadArcherOrbit("),
    source.indexOf("function engageNPC("),
  );
  const npc = {
    index: 2, x: 12, z: 0, nomadBandit: true,
    mount: { phase: "mounted" }, weaponType: 3, navPath: [],
    attackTimer: 0, attackCooldown: 0, guardTimer: 0, rangedDrawTimer: 0.35,
  };
  const target = { index: 5, x: 0, z: 0, alive: true };
  const context = {
    npc, target, updateNomadArcherOrbit,
    isNPCNavigationPositionWalkable: () => true,
    invalidateNPCPathRequest() {},
    moveNPCTo(unit, x, z) {
      const dx = x - unit.x;
      const dz = z - unit.z;
      const length = Math.hypot(dx, dz);
      const step = Math.min(0.82, length);
      unit.x += dx / length * step;
      unit.z += dz / length * step;
      unit.moving = step > 0;
    },
    getNPCAttackRange: () => 40, isGateBlockingAttack: () => false,
    hasRangedLineOfSight: () => true, hasClearProjectileTrajectory: () => true,
    getNPCProjectileAim: () => ({ velocity: { x: 1, y: 1, z: 1 } }),
    random: () => 0.5, npcAttackDuration: 0.5,
  };
  runInNewContext(`${orbit}\nthis.updateOrbit = updateVisibleNomadArcherOrbit;`, context);
  let angularTravel = 0;
  let shots = 0;
  for (let tick = 0; tick < 140; tick += 1) {
    const previousAngle = Math.atan2(npc.z, npc.x);
    npc.attackTimer = Math.max(0, npc.attackTimer - 0.1);
    npc.attackCooldown = Math.max(0, npc.attackCooldown - 0.1);
    context.updateOrbit(npc, target, 0.1);
    const angleDelta = Math.atan2(npc.z, npc.x) - previousAngle;
    angularTravel += Math.atan2(Math.sin(angleDelta), Math.cos(angleDelta));
    if (npc.attackTimer === 0.5) {
      assert.equal(npc.moving, true);
      shots += 1;
    }
  }
  assert.ok(Math.abs(angularTravel) > 2 * Math.PI);
  assert.ok(shots >= 4);
});

test("mounted archer switches orbit side when its preferred waypoint is blocked", () => {
  const npc = {
    index: 2, x: 12, z: 0, nomadBandit: true,
    mount: { phase: "mounted" }, weaponType: 3,
  };
  const target = { index: 5, x: 0, z: 0, alive: true };
  assert.equal(updateNomadArcherOrbit(npc, target, 0.1, (_unit, _x, z) => z < 0), true);
  assert.equal(npc.nomadOrbitSide, -1);
  assert.ok(npc.nomadOrbitZ < 0);
  npc.mount.phase = "dead";
  assert.equal(updateNomadArcherOrbit(npc, target, 0.1, () => true), false);
  assert.equal(npc.nomadOrbitActive, false);
});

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

test("mounted nomad firing recovery retries blocked searches and clears on target loss", () => {
  const npc = {};
  const target = { index: 5, alive: true };
  let attempts = 0;
  const findPosition = (unit) => {
    attempts += 1;
    if (attempts === 1) return false;
    unit.rangedFiringTargetIndex = target.index;
    return true;
  };
  assert.equal(prepareNomadArcherFiringPosition(npc, target, 0.5, true, findPosition), false);
  assert.equal(prepareNomadArcherFiringPosition(npc, target, 0.5, true, findPosition), false);
  assert.equal(attempts, 1);
  assert.equal(prepareNomadArcherFiringPosition(npc, target, 1, true, findPosition), true);
  assert.equal(npc.rangedFiringActive, true);
  assert.equal(prepareNomadArcherFiringPosition(npc, null, 0.5, false, findPosition), false);
  assert.equal(npc.rangedFiringActive, false);
});

test("visible mounted nomad finds a clear firing angle and resumes riding", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const engage = source.slice(
    source.indexOf("function engageNPC("),
    source.indexOf("function constrainCentralWallRangedEngagement("),
  );
  const orbit = source.slice(
    source.indexOf("function updateVisibleNomadArcherOrbit("),
    source.indexOf("function engageNPC("),
  );
  const npc = {
    index: 1, x: 0, z: 0, groundY: 0, role: "bandit", faction: "nomad-bandit",
    nomadBandit: true, mount: { phase: "mounted" }, weaponType: 3,
    primaryWeaponType: 3, targetIndex: 5, aiState: "engage",
    navPath: [], attackTimer: 0, attackResolved: true,
    attackCooldown: 0, guardTimer: 0, rangedDrawTimer: 0.35,
  };
  const target = { index: 5, x: 0, z: 15, groundY: 0, alive: true };
  let searches = 0;
  let orbitCalls = 0;
  const context = {
    npc, target, prepareNomadArcherRetreat, prepareNomadArcherFiringPosition,
    getNearestVisibleCombatTarget: (_npc, current) => current,
    isMeleeWallTarget: () => false, canSoldierEngageTarget: () => true,
    getNPCAttackRange: () => 40, findMainNomadRetreatPosition: () => false,
    isGateBlockingAttack: () => false, hasRangedLineOfSight: (unit) => unit.x >= 4,
    hasClearProjectileTrajectory: (unit) => unit.x >= 4,
    findMainNomadFiringPosition: (unit, enemy) => {
      searches += 1;
      unit.rangedFiringX = 4;
      unit.rangedFiringZ = 0;
      unit.rangedFiringTargetIndex = enemy.index;
      unit.rangedFiringElapsed = 0;
      return true;
    },
    invalidateNPCPathRequest() {},
    moveNPCTo: (unit, x) => { unit.x = x; unit.moving = true; },
    updateVisibleNomadArcherOrbit: () => { orbitCalls += 1; },
    updateNomadArcherOrbit,
    isNPCNavigationPositionWalkable: () => true,
    getNPCProjectileAim: () => ({ velocity: { x: 1, y: 1, z: 1 } }),
    random: () => 0.5,
    npcAttackDuration: 0.5,
  };
  runInNewContext(`${engage}\nthis.engage = engageNPC;`, context);
  context.engage(npc, target, 0.5);
  context.engage(npc, target, 0.5);
  assert.equal(searches, 1);
  assert.equal(npc.x, 4);
  assert.equal(npc.targetIndex, target.index);
  context.hasRangedLineOfSight = () => true;
  context.hasClearProjectileTrajectory = () => true;
  runInNewContext(`${orbit}\nthis.updateVisibleNomadArcherOrbit = updateVisibleNomadArcherOrbit;`, context);
  context.engage(npc, target, 0.5);
  assert.equal(npc.rangedFiringActive, false);
  assert.equal(orbitCalls, 1);
  assert.equal(npc.attackTargetIndex, target.index);
  assert.equal(npc.attackResolved, false);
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
    getNomadAttackAimHeight, getNomadRiderHeightOffset,
    getNPCProjectileHeading: (unit) => unit.heading,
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
