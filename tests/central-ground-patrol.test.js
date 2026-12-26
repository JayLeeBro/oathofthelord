import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { hitsPatrolBuilding } from "../src/core/patrol-building-bounds.js";
import { NPC_STUCK_FAILSAFE_RADII } from "../src/core/npc-stuck-detour.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
const building = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
const outlyingHall = { minX: 18, maxX: 22, minZ: -2, maxZ: 2 };
const radius = 0.5;

test("collision checks retain stair, roof and walkable-step behavior", () => {
  const functions = ["overlapsStairArea", "hitsCollisionBoxes"].map((name) => {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  }).join("\n");
  let roofChecks = 0;
  const api = runInNewContext(`${functions}\n({ overlapsStairArea, hitsCollisionBoxes });`, {
    stairExclusionBoxes: [{ id: "static" }],
    runtimeStairExclusionBoxes: [{ id: "dynamic" }],
    overlapsCollisionBoxXZ: (box, x) => box.id === x,
    getCollisionBoxYBounds: () => { roofChecks += 1; return { minY: 3, maxY: 4 }; },
    terrainDefaults: { maxStepHeight: 0.5 },
  });
  assert.equal(api.overlapsStairArea("static", 0), true);
  assert.equal(api.overlapsStairArea("dynamic", 0), true);
  assert.equal(api.overlapsStairArea("none", 0), false);
  const ground = { id: "hit", minY: 0, maxY: 1, walkableSurface: true };
  const roof = { id: "hit", minY: 0, maxY: 9, roofSurface: true };
  assert.equal(api.hitsCollisionBoxes([ground], "hit", 0, 0.5, 1, 0.5), false);
  assert.equal(api.hitsCollisionBoxes([ground], "hit", 0, 0, 1, 0.5), true);
  assert.equal(api.hitsCollisionBoxes([roof], "hit", 0, 1, 1, 0.5), false);
  assert.equal(api.hitsCollisionBoxes([roof], "hit", 0, 3.2, 1, 0.5), true);
  assert.equal(roofChecks, 2);
});

function createPatrolHarness(
  random = () => 0,
  hasDynamicNPCObstacle = () => false,
  findWalkablePoint = (npc, targetX, targetZ, allowDetached, maximumRadius, radii) => {
    assert.equal(targetX, npc.x);
    assert.equal(targetZ, npc.z);
    assert.equal(allowDetached, true);
    assert.equal(maximumRadius, 3.4);
    assert.equal(radii, NPC_STUCK_FAILSAFE_RADII);
    return { x: npc.x + 1.8, z: npc.z, groundY: 0 };
  },
) {
  const functions = [
    "isCentralGroundPatrol",
    "isGroundPatrol",
    "getPatrolBuildingBoxes",
    "isNPCNavigationPositionWalkable",
    "isNPCNavigationStepWalkable",
    "releaseFireSeat",
    "isOutdoorPatrolPosition",
    "updateSoloSoldierPatrol",
    "chooseSoldierPatrolWaypoint",
    "getSoldierPatrolFormationTarget",
    "findNearbyWalkableMealExitPosition",
    "completeSoldierMealAtCampfire",
  ].map(name => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `Missing ${name}`);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  }).join("\n");
  const moved = [];
  const noCollision = () => false;
  return runInNewContext(`
    const centralPatrolBuildingBoxes = [building];
    const outlyingCastlesById = new Map([
      ["outer-castle", { patrolBuildingBoxes: [outlyingHall] }],
    ]);
    const cityInteriorLimit = 25;
    const gateHalfWidth = 15;
    const gateZ = -120;
    const wallEdge = 120;
    const wallTopY = 7;
    const npcNavigationCellSize = 1;
    const npcObstaclePadding = 0;
    const npcCollisionRadius = radius;
    const npcCollisionHeight = 1.8;
    const fireSeatPoints = [];
    const soldierPatrolFormationTarget = { x: 0, z: 0 };
    ${functions}
    ({
      moved,
      updateSoloSoldierPatrol,
      getSoldierPatrolFormationTarget,
      isNPCNavigationStepWalkable,
      isOutdoorPatrolPosition,
      releaseFireSeat,
      findNearbyWalkableMealExitPosition,
      completeSoldierMealAtCampfire,
      fireSeatPoints,
    });
  `, {
    building, outlyingHall, radius, moved, random, hitsPatrolBuilding, hasDynamicNPCObstacle,
    NPC_STUCK_FAILSAFE_RADII,
    findNearbyWalkableTeleportPoint: findWalkablePoint,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) } },
    isCastleDefender: npc => npc.faction === "lord",
    getNPCGroundHeightAt: () => 0,
    syncNPCGroundHeight: npc => { npc.groundY = 0; },
    updateNPCCollisionGridPosition: () => {},
    getNPCStairSurfaceHeight: () => null,
    isNPCGroundTransitionWalkable: () => true,
    overlapsStairArea: noCollision,
    isOutlyingCastleGatePassage: noCollision,
    hitsOutlyingCastleGate: noCollision,
    hitsCityWall: noCollision,
    hitsTower: noCollision,
    hitsWallCrenels: noCollision,
    hitsStairRailings: noCollision,
    hitsCollisionBoxes: noCollision,
    getNearbyStructureCollisionBoxes: () => [],
    moveNPCTo: (npc, x, z) => moved.push([x, z]),
  });
}

function soldier(overrides = {}) {
  return {
    x: -5, z: 0, groundY: 0, scale: 1, role: "soldier", faction: "lord",
    aiState: "solo-patrol", goalX: 0, goalZ: 0, patrolCooldownTimer: 9, navPath: [],
    ...overrides,
  };
}

test("central ground combat handoff requires an open or destroyed gate", () => {
  const names = ["isCentralExpeditionGateOpen", "canSoldierEngageTarget"];
  const functions = names.map(name => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  }).join("\n");
  const context = {
    gateDestroyed: false, gateOpenAmount: 0, gateTargetOpenAmount: 0,
    areArmedEnemies: () => true,
    isCastleDefender: () => true,
    isOnWall: () => false,
    isPhysicallyInsideCity: unit => unit.inside,
    isInsideCity: unit => unit.inside,
  };
  const canEngage = runInNewContext(`${functions}\ncanSoldierEngageTarget;`, context);
  const guard = { weaponType: 0, inside: true };
  const enemy = { inside: false };
  assert.equal(canEngage(guard, enemy), false);
  context.gateOpenAmount = 0.94;
  context.gateTargetOpenAmount = 1;
  assert.equal(canEngage(guard, enemy), false);
  context.gateOpenAmount = 1;
  context.gateTargetOpenAmount = 0;
  assert.equal(canEngage(guard, enemy), false);
  context.gateTargetOpenAmount = 1;
  assert.equal(canEngage(guard, enemy), true);
  context.gateTargetOpenAmount = 0;
  context.gateDestroyed = true;
  assert.equal(canEngage(guard, enemy), true);
});

test("central defense accepts and releases an exterior handoff with the gate state", () => {
  const start = source.indexOf("function updateCastleDefense(");
  const end = source.indexOf("\nfunction shouldDefendFromOutsideGate(", start);
  const target = { index: 9, x: 0, z: -6, groundY: 0, alive: true, inside: false, faction: "enemy" };
  const guard = soldier({ x: 0, z: 0, weaponType: 0, targetIndex: 9, defenderTargetScanTimer: 1 });
  let engaged = null;
  const context = {
    gatePassable: true, visible: true, npcCrowd: Object.assign([], { 9: target }),
    gateDestroyed: false, gateTargetOpenAmount: 0, wallTopY: 7,
    illuminatedVisibilityRange: 0, castleCenter: { x: 0 }, castleNorthZ: 5, castleWallThickness: 1,
    isPhysicallyInsideCity: unit => unit === guard,
    isInsideCity: unit => unit.inside === true,
    isOnWall: () => false,
    isCentralExpeditionGateOpen() { return context.gatePassable; },
    getNPCFaction: unit => unit.faction,
    getNPCVisionRangeMultiplier: () => 1,
    getNPCTargetVisionRange: () => 28,
    canNPCFightTarget: () => true,
    hasRangedLineOfSight() { return context.visible; },
    forEachNearbyNPC(_x, _z, _range, callback) { callback(target); },
    engageNPC(_npc, selected) { engaged = selected; },
    moveNPCTo: () => 10,
    Math,
  };
  const updateDefense = runInNewContext(`${source.slice(start, end)}\nupdateCastleDefense;`, context);
  updateDefense(guard, 0.1);
  assert.equal(engaged, target);
  context.gatePassable = false;
  engaged = null;
  updateDefense(guard, 0.1);
  assert.equal(engaged, null);
  context.gatePassable = true;
  context.visible = false;
  updateDefense(guard, 0.1);
  assert.equal(engaged, null);
  context.visible = true;
  guard.defenderTargetScanTimer = 0;
  updateDefense(guard, 0.1);
  assert.equal(engaged, target);
});

test("visible outlying ground guards retain enemies while gates block their exit", () => {
  const start = source.indexOf("function updateOutlyingCastleGarrison(");
  const end = source.indexOf("\nfunction updateOutlyingGateRockDefense(", start);
  const castle = { gateDestroyed: false, gateOpenAmount: 0 };
  const target = { index: 9, x: 8, z: 0, groundY: 0, alive: true };
  const npc = soldier({
    homeCastleId: "outer-castle", garrisonLevel: "ground",
    x: 0, z: 0, groundY: 0, targetIndex: 9, aiDecisionTimer: 0,
    navPath: [{ x: 2, z: 0 }],
  });
  let engaged = false;
  const context = {
    npc, castle, target,
    outlyingCastlesById: new Map([["outer-castle", castle]]),
    outlyingGarrisonPlans: new Map([["outer-castle", { groundPoints: [] }]]),
    updateOutlyingGateRockDefense: () => false,
    getNPCCombatTarget: () => target,
    areArmedEnemies: () => true,
    areOpposingFactions: () => true,
    isMeleeWallTarget: () => false,
    isPhysicallyInsideOutlyingCastle: (_castle, unit) => unit.x < 3,
    getNPCBaseVisionRange: () => 28,
    getNPCTargetVisionRange: () => 28,
    getNPCVisionRangeMultiplier: () => 1,
    isOutlyingWallGarrison: () => false,
    findVisibleArmedEnemy: () => null,
    engageNPC: () => { engaged = true; },
    getOutlyingGarrisonTarget: () => null,
    outlyingGarrisonTarget: {},
    random: () => 0,
    Math,
  };
  runInNewContext(`${source.slice(start, end)}\nupdateOutlyingCastleGarrison(npc, 0.1);`, context);
  assert.equal(npc.targetIndex, 9);
  assert.equal(npc.moving, false);
  assert.equal(engaged, false);
  castle.gateOpenAmount = 1;
  runInNewContext("updateOutlyingCastleGarrison(npc, 0.3);", context);
  assert.equal(engaged, true);
  assert.equal(npc.targetIndex, 9);
  assert.deepEqual(npc.navPath, [{ x: 2, z: 0 }]);
  target.alive = false;
  runInNewContext("updateOutlyingCastleGarrison(npc, 0.3);", context);
  assert.equal(npc.targetIndex, -1);
});

test("outlying attackers pursue the hall after entry even if the gate closes", () => {
  const start = source.indexOf("function updateOutlyingCastleAttack(");
  const end = source.indexOf("\nfunction damageOutlyingCastle(", start);
  const castle = { id: "outer", gateDestroyed: false, gateOpenAmount: 0, gateHealth: 100 };
  const moves = [];
  const npc = {
    targetCastleId: "outer", enteredCity: true, x: 0, z: 0,
    targetIndex: -1, weaponType: 0, primaryWeaponType: 0, navPath: [],
    gateAttackSlot: 0,
  };
  const context = {
    npc, outlyingCastlesById: new Map([["outer", castle]]), npcCrowd: [],
    findVisibleArmedEnemy: () => null,
    isPhysicallyInsideOutlyingCastle: (_castle, unit) => unit.enteredCity,
    forEachNearbyNPC() {},
    getNPCBaseVisionRange: () => 28, illuminatedVisibilityRange: 0,
    getOutlyingGateAttackPosition: () => ({ x: 1, z: -30 }),
    getOutlyingHallAttackPosition: () => ({ x: 2, z: 10 }),
    gateAttackColumnCount: 1, gateAttackSlotSpacing: 1, gateAttackRankSpacing: 1,
    castleAttackColumnCount: 1, castleAttackSlotSpacing: 1, castleAttackRankSpacing: 1,
    shouldApproachOutlyingGateFromRamp: () => false,
    moveNPCTo: (_npc, x, z) => { moves.push([x, z]); return 10; },
  };
  runInNewContext(`${source.slice(start, end)}\nupdateOutlyingCastleAttack(npc, 0.1);`, context);
  assert.deepEqual(moves.pop(), [2, 10]);
  assert.equal(npc.aiState, "assault");
  npc.enteredCity = false;
  runInNewContext("updateOutlyingCastleAttack(npc, 0.1);", context);
  assert.deepEqual(moves.pop(), [1, -30]);
  assert.equal(npc.aiState, "approach");
});

test("only visible outlying hall attacks play swing and hit sounds", () => {
  for (const renderActive of [true, false]) {
    const start = source.indexOf("function updateOutlyingCastleAttack(");
    const end = source.indexOf("\nfunction damageOutlyingCastle(", start);
    const castle = {
      id: "outer", faction: "lord", gateDestroyed: false,
      gateOpenAmount: 0, gateHealth: 100, health: 100,
    };
    const npc = {
      targetCastleId: "outer", enteredCity: true, renderActive,
      role: "soldier", weaponType: 0, primaryWeaponType: 0,
      gateAttackSlot: 0, gateAttackCooldown: 0, guardTimer: 0,
      targetIndex: -1, x: 0, z: 0, groundY: 0,
    };
    const sounds = [];
    let damage = 0;
    const context = {
      npc,
      outlyingCastlesById: new Map([["outer", castle]]),
      npcCrowd: [],
      findVisibleArmedEnemy: () => null,
      isPhysicallyInsideOutlyingCastle: () => true,
      forEachNearbyNPC() {},
      getNPCBaseVisionRange: () => 28,
      illuminatedVisibilityRange: 0,
      getOutlyingHallAttackPosition: () => ({ x: 0, z: 0 }),
      castleAttackColumnCount: 1,
      castleAttackSlotSpacing: 1,
      castleAttackRankSpacing: 1,
      moveNPCTo: () => 1,
      damageOutlyingCastle: (_castle, _attacker, amount) => { damage += amount; },
      getNPCAttackDamage: () => 10,
      random: () => 0,
      npcAttackDuration: 0.5,
      setNPCThought() {},
      playWeaponSound: (...args) => sounds.push(["play", ...args]),
      scheduleWeaponSound: (...args) => sounds.push(["schedule", ...args]),
    };
    runInNewContext(
      `${source.slice(start, end)}\nupdateOutlyingCastleAttack(npc, 0.1);`,
      context,
    );
    assert.equal(damage, 10);
    assert.equal(sounds.length, renderActive ? 2 : 0);
    if (renderActive) {
      assert.deepEqual(sounds.map((sound) => [sound[0], sound[2]]), [
        ["play", "swing"],
        ["schedule", "hit"],
      ]);
      assert.equal(sounds[1][5], 145);
    }
  }
});

test("outlying attackers engage visible ground defenders on their way to the hall", () => {
  const start = source.indexOf("function updateOutlyingCastleAttack(");
  const end = source.indexOf("\nfunction damageOutlyingCastle(", start);
  const guard = { index: 2, alive: true };
  const npc = { targetCastleId: "outer", enteredCity: true, targetIndex: -1 };
  let engaged = null;
  const context = {
    npc, npcCrowd: [], outlyingCastlesById: new Map([["outer", { gateOpenAmount: 0 }]]),
    findVisibleArmedEnemy: () => guard,
    engageNPC: (_npc, target) => { engaged = target; },
  };
  runInNewContext(`${source.slice(start, end)}\nupdateOutlyingCastleAttack(npc, 0.1);`, context);
  assert.equal(engaged, guard);
  assert.equal(npc.targetIndex, guard.index);
  assert.equal(npc.aiState, "engage");
});

test("visible outlying ground melee may pursue slopes but not wall guards", () => {
  const start = source.indexOf("function canNPCFightTarget(");
  const end = source.indexOf("\nfunction findVisibleArmedEnemy(", start);
  const canFight = runInNewContext(`${source.slice(start, end)}\ncanNPCFightTarget;`, {
    canSoldierEngageTarget: () => true,
    isOnWall: () => false,
    Math,
  });
  const ground = { homeCastleId: "outer-castle", garrisonLevel: "ground", weaponType: 0, groundY: 0 };
  assert.equal(canFight(ground, { groundY: 1.2, garrisonLevel: "ground" }), true);
  assert.equal(canFight(ground, { groundY: 1.2, garrisonLevel: "wall" }), false);
  assert.equal(canFight({ ...ground, homeCastleId: null }, { groundY: 1.2 }), false);
});

test("central solo patrol rejects an indoor goal and waits when all replacements cut through the building", () => {
  const patrol = createPatrolHarness();
  const npc = soldier({ x: -3, navPath: [{ x: 0, z: 0 }] });
  patrol.updateSoloSoldierPatrol(npc, 0.1);
  assert.deepEqual(patrol.moved, [[-3, 0]]);
  assert.deepEqual(npc.navPath, []);
});

test("central formation offsets pick an outdoor spot instead of putting a member inside", () => {
  const patrol = createPatrolHarness();
  const npc = soldier({ aiState: "city-patrol", patrolFormationIndex: 1 });
  const target = patrol.getSoldierPatrolFormationTarget({
    phase: "route", route: [{ x: 3, z: 0 }], routeIndex: 0, heading: 0,
  }, npc);
  assert.ok(target);
  assert.equal(hitsPatrolBuilding([building], target.x, target.z, radius), false);
});

test("a central patroller may leave the building but cannot re-enter or cut through it", () => {
  const { isNPCNavigationStepWalkable } = createPatrolHarness();
  const npc = soldier();
  assert.equal(isNPCNavigationStepWalkable(npc, -5, 0, 5, 0), false);
  assert.equal(isNPCNavigationStepWalkable(npc, 0, 0, -5, 0), true);
  assert.equal(isNPCNavigationStepWalkable(npc, -2.2, 0, 0, 0), false);
  npc.aiState = "engage";
  assert.equal(isNPCNavigationStepWalkable(npc, -5, 0, 0, 0), true);
});

test("outlying ground patrol rejects hall goals and corner cuts without restricting wall patrol or combat", () => {
  const { isNPCNavigationStepWalkable, isOutdoorPatrolPosition } = createPatrolHarness();
  const npc = soldier({
    homeCastleId: "outer-castle",
    garrisonLevel: "ground",
    aiState: "outlying-ground-patrol",
    x: 16,
    z: 0,
  });
  assert.equal(isOutdoorPatrolPosition(npc, 20, 0), false);
  assert.equal(isOutdoorPatrolPosition(npc, 0, 0), true);
  assert.equal(isOutdoorPatrolPosition(npc, 20, 3), true);
  assert.equal(isNPCNavigationStepWalkable(npc, 16, 0, 20, 3), false);
  assert.equal(isNPCNavigationStepWalkable(npc, 16, 0, 20, 6), true);
  npc.aiState = "engage";
  assert.equal(isNPCNavigationStepWalkable(npc, 16, 0, 20, 3), true);
  npc.aiState = "outlying-wall-patrol";
  npc.garrisonLevel = "wall";
  assert.equal(isNPCNavigationStepWalkable(npc, 16, 0, 20, 3), true);
});

test("campfire meal completion gives a central soldier a patrol goal beyond the teleport point", () => {
  const patrol = createPatrolHarness(() => 0.25);
  const npc = soldier({
    aiState: "soldier-eat",
    fireSeatIndex: -1,
    hunger: 20,
    navPath: [],
    x: -5,
    z: 0,
  });
  patrol.completeSoldierMealAtCampfire(npc);
  assert.equal(npc.hunger, 100);
  assert.equal(npc.aiState, "solo-patrol");
  assert.notDeepEqual([npc.goalX, npc.goalZ], [npc.x, npc.z]);
});

test("campfire meal completion places soldiers in a nearby walkable position", () => {
  const patrol = createPatrolHarness(
    () => 0.25,
    (_npc, x, z) => Math.hypot(x + 5, z) < 3,
    (npc, targetX, targetZ, allowDetached, maximumRadius, radii) => {
      assert.equal(targetX, npc.x);
      assert.equal(targetZ, npc.z);
      assert.equal(allowDetached, true);
      assert.equal(maximumRadius, 3.4);
      assert.equal(radii, NPC_STUCK_FAILSAFE_RADII);
      return { x: npc.x + 3.4, z: npc.z, groundY: 0 };
    },
  );
  const npc = soldier({
    aiState: "soldier-eat",
    fireSeatIndex: 0,
    hunger: 20,
    navPath: [],
    x: -5,
    z: 0,
  });
  patrol.fireSeatPoints.push({
    x: -5,
    z: 0,
    exitX: -5,
    exitZ: 2,
    heading: 0,
    occupiedBy: npc.index,
  });
  patrol.completeSoldierMealAtCampfire(npc);
  assert.ok(Math.hypot(npc.x + 5, npc.z) <= 3.4);
  assert.ok(Math.hypot(npc.x + 5, npc.z) >= 3);
  assert.equal(npc.x, -1.6);
  assert.equal(npc.z, 0);
  assert.notDeepEqual([npc.goalX, npc.goalZ], [npc.x, npc.z]);
});

test("campfire meal completion keeps the seat when no walkable exit is found", () => {
  const patrol = createPatrolHarness(() => 0.25, () => false, () => null);
  const npc = soldier({
    aiState: "soldier-eat",
    fireSeatIndex: 0,
    hunger: 100,
    navPath: [],
    x: -5,
    z: 0,
  });
  const seat = { occupiedBy: npc.index, heading: 0 };
  patrol.fireSeatPoints.push(seat);
  assert.equal(patrol.completeSoldierMealAtCampfire(npc), false);
  assert.equal(npc.aiState, "soldier-eat");
  assert.equal(npc.fireSeatIndex, 0);
  assert.equal(seat.occupiedBy, npc.index);
  assert.deepEqual([npc.x, npc.z], [-5, 0]);
});

test("an interrupted meal relocates the soldier and clears the eating task before its new command", () => {
  const patrol = createPatrolHarness();
  const npc = soldier({
    aiState: "soldier-eat",
    previousDutyState: "solo-patrol",
    taskPhase: "act",
    taskTimer: 4,
    fireSeatIndex: -1,
    navPath: [{ x: -4, z: 0 }],
    navPathPending: true,
    navPathRequestId: 7,
    x: -5,
    z: 0,
    moving: false,
  });

  assert.equal(patrol.releaseFireSeat(npc), true);
  assert.deepEqual([npc.x, npc.z], [-3.2, 0]);
  assert.equal(npc.aiState, "solo-patrol");
  assert.equal(npc.taskPhase, "travel");
  assert.equal(npc.taskTimer, 0);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.moving, false);

  npc.aiState = "move-to-gate-guard";
  assert.equal(npc.aiState, "move-to-gate-guard");
});

test("an interrupted seated meal uses the walkable fallback when the seat exit is blocked", () => {
  const patrol = createPatrolHarness(
    () => 0,
    (_npc, x, z) => Math.hypot(x - 5, z) <= 3,
    (npc) => ({ x: npc.x + 3.4, z: npc.z, groundY: 0 }),
  );
  const npc = soldier({
    aiState: "soldier-eat",
    previousDutyState: "solo-patrol",
    taskPhase: "act",
    taskTimer: 4,
    fireSeatIndex: 0,
    x: 5,
    z: 0,
    navPath: [],
  });
  const seat = { x: 5, z: 0, exitX: 5, exitZ: 0, heading: 0, occupiedBy: npc.index };
  patrol.fireSeatPoints.push(seat);

  assert.equal(patrol.releaseFireSeat(npc), true);
  assert.deepEqual([npc.x, npc.z], [8.4, 0]);
  assert.equal(seat.occupiedBy, -1);
  assert.equal(npc.fireSeatIndex, -1);
  assert.equal(npc.aiState, "solo-patrol");
  assert.equal(npc.taskPhase, "travel");
});

test("campfire bench meshes block ground-level movement without blocking space above", () => {
  const benchSource = readFileSync(
    new URL("../src/world/campfire-bench.js", import.meta.url), "utf8",
  ).replace(/^import .*;\r?\n/m, "").replace("export function", "function");
  class Group {
    constructor() { this.children = []; }
    add(child) { this.children.push(child); }
  }
  class Mesh {
    constructor(geometry) {
      this.geometry = geometry;
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) {
        this.x = x; this.y = y; this.z = z;
      } };
      this.userData = {};
    }
  }
  class BoxGeometry {
    constructor(width, height, depth) {
      this.parameters = { width, height, depth };
    }
  }
  const bench = runInNewContext(`${benchSource}\ncreateCampfireBench({});`, {
    THREE: { Group, Mesh, BoxGeometry },
  });
  const boxes = bench.children.map((mesh) => {
    assert.equal(mesh.userData.sceneCollision, true);
    const { width, height, depth } = mesh.geometry.parameters;
    return {
      minX: mesh.position.x - width / 2, maxX: mesh.position.x + width / 2,
      minY: mesh.position.y - height / 2, maxY: mesh.position.y + height / 2,
      minZ: mesh.position.z - depth / 2, maxZ: mesh.position.z + depth / 2,
      walkableSurface: mesh.userData.walkableSurface,
    };
  });
  const collisionFunctions = [
    "overlapsCollisionBoxXZ", "getCollisionBoxYBounds", "hitsCollisionBoxes",
  ].map((name) => {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  }).join("\n");
  const hits = runInNewContext(`${collisionFunctions}\nhitsCollisionBoxes;`, {
    THREE: { MathUtils: { clamp: (v, min, max) => Math.min(max, Math.max(min, v)) } },
    terrainDefaults: { maxStepHeight: 1 },
  });
  assert.equal(hits(boxes, 0, 0, 0, 1.8, 0.3), true);
  assert.equal(hits(boxes, 1.7, 0, 0, 1.8, 0.3), false);
  assert.equal(hits(boxes, 0, 0, 0.7, 1.8, 0.3), false);
});

test("soldiers can still sit and leave when the bench seat blocks movement", () => {
  const functions = [
    "addFireSeat", "overlapsCollisionBoxXZ", "getCollisionBoxYBounds",
    "hitsCollisionBoxes", "releaseFireSeat", "placeNPCInFireSeat",
    "updateSoldierEating",
  ].map((name) => {
    const start = source.indexOf(`function ${name}(`);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  }).join("\n");
  const harness = runInNewContext(`
    const fireSeatPoints = [];
    const fireCenter = { x: 0, z: 0 };
    const terrainDefaults = { maxStepHeight: 1 };
    let kitchenMealStock = 0;
    const boxes = [{ minX: -1.35, maxX: 1.35, minY: 0.49, maxY: 0.67,
      minZ: 2.94, maxZ: 3.56 }];
    ${functions}
    function isNPCNavigationPositionWalkable(npc, x, z) {
      return !hitsCollisionBoxes(boxes, x, z, 0, 1.8, 0.3);
    }
    ({ fireSeatPoints, addFireSeat, updateSoldierEating, releaseFireSeat,
      isNPCNavigationPositionWalkable });
  `, {
    THREE: { MathUtils: { clamp: (v, min, max) => Math.min(max, Math.max(min, v)) } },
    hasDynamicNPCObstacle: () => false,
    getNPCGroundHeightAt: () => 0,
    updateNPCCollisionGridPosition: () => {},
    moveNPCTo: () => 2,
    setSoldierDutyThought: () => {},
  });
  harness.addFireSeat(0, 3.25, 0);
  const npc = soldier({
    index: 4, fireSeatIndex: 0, aiState: "soldier-eat", taskPhase: "travel",
    x: 0, z: 2.3, fireApproachTimer: 0, navRetryTimer: 0, navBlockedTimer: 0,
  });
  harness.fireSeatPoints[0].occupiedBy = npc.index;
  assert.equal(harness.updateSoldierEating(npc, 0.8), true);
  assert.equal(npc.taskPhase, "act");
  assert.equal(harness.releaseFireSeat(npc), true);
  assert.equal(npc.fireSeatIndex, -1);
  assert.equal(harness.isNPCNavigationPositionWalkable(npc, npc.x, npc.z), true);
});

test("gate alerts move eating soldiers off their seat before assigning guard duty", () => {
  const start = source.indexOf("function prepareSoldierForGateAlert(");
  const end = source.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  const npc = {
    aiState: "soldier-eat",
    taskPhase: "act",
    taskTimer: 4,
    fireSeatIndex: 2,
    x: 0,
    z: 0,
  };
  const issueOrder = runInNewContext(
    `${helper}\nif (prepareSoldierForGateAlert(npc)) npc.aiState = "move-to-gate-guard";\nnpc.aiState;`,
    {
      npc,
      releaseFireSeat: (soldier) => {
        soldier.x = 1;
        soldier.z = 0;
        soldier.fireSeatIndex = -1;
        return true;
      },
    },
  );
  assert.equal(issueOrder, "move-to-gate-guard");
  assert.equal(npc.x, 1);
  assert.equal(npc.taskPhase, "travel");
  assert.equal(npc.taskTimer, 0);

  const blockedNPC = { ...npc, aiState: "soldier-eat", taskPhase: "act", fireSeatIndex: 2 };
  const blockedOrder = runInNewContext(
    `${helper}\nif (prepareSoldierForGateAlert(npc)) npc.aiState = "move-to-gate-guard";\nnpc.aiState;`,
    { npc: blockedNPC, releaseFireSeat: () => false },
  );
  assert.equal(blockedOrder, "soldier-eat");
  assert.equal(blockedNPC.aiState, "soldier-eat");
  assert.equal(blockedNPC.taskPhase, "act");

  const missingSeatNPC = {
    aiState: "soldier-eat",
    taskPhase: "act",
    taskTimer: 4,
    fireSeatIndex: -1,
    x: 0,
    z: 0,
  };
  const fallbackOrder = runInNewContext(
    `${helper}\nif (prepareSoldierForGateAlert(npc)) npc.aiState = "move-to-gate-guard";\nnpc.aiState;`,
    {
      npc: missingSeatNPC,
      NPC_STUCK_FAILSAFE_RADII: [1, 1.8, 2.6, 3.4],
      releaseFireSeat: () => false,
      findNearbyWalkableTeleportPoint: () => ({ x: 1, z: 0 }),
      canNPCMoveTo: () => true,
      syncNPCGroundHeight: () => {},
      updateNPCCollisionGridPosition: () => {},
    },
  );
  assert.equal(fallbackOrder, "move-to-gate-guard");
  assert.equal(missingSeatNPC.x, 1);
});
