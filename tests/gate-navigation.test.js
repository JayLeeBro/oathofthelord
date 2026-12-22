import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../game.js", import.meta.url), "utf8");

function declaration(name) {
  const match = source.match(new RegExp(`^const ${name} = .+;$`, "m"));
  assert.ok(match, `Missing constant: ${name}`);
  return match[0];
}

function gameFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function: ${name}`);
  const end = source.indexOf("\n}", start);
  assert.notEqual(end, -1, `Missing function end: ${name}`);
  return source.slice(start, end + 2);
}

function createGateContext() {
  const declarations = [
    "fortificationScale",
    "gateScale",
    "gateUnit",
    "fortificationFootprintScale",
    "wallEdge",
    "wallHeight",
    "wallThickness",
    "wallTopY",
    "gateHalfWidth",
    "gateZ",
    "gateControlZ",
    "gateFaceZ",
    "gateDoorDepth",
    "gateDoorInset",
  ].map(declaration).join("\n");
  const functions = [
    "isWallWalkwayPosition",
    "getStairEndpoints",
    "getWallTransitionWaypoint",
    "isPhysicallyInsideCity",
    "isInsideCity",
    "updateCombatantCityEntry",
    "canSoldierEngageTarget",
    "isInteriorGroundGateGuard",
    "shouldDefendFromOutsideGate",
    "updateExteriorGarrisonReturn",
    "findClosestGroundSoldierToGate",
    "updateGateCloseDuty",
    "updateGateOpenDuty",
  ].map(gameFunction).join("\n");

  return runInNewContext(`
    const world = {
      fortificationScale: 0.4,
      gateScale: 0.75,
      fortificationFootprintScale: 0.25
    };
    ${declarations}
    let gateTargetOpenAmount = 1;
    let gateDestroyed = false;
    let gateCloserIndex = 0;
    let gateOpeningPending = false;
    const gateCloseDuration = 3.2;
    const npcCollisionRadius = 0.4;
    const banditNPCs = [];
    const soldierNPCs = [];
    const stairFlights = [{
      axis: "x", startX: 10, endX: 20, centerZ: -25
    }];
    function getTerrainHeight() { return 0; }
    function getNPCStairSurfaceHeight() { return null; }
    function isNPCOnWallLevel(npc) { return npc.groundY >= wallTopY - 0.06; }
    function isCastleDefender(npc) { return npc.isDefender === true; }
    function isCastleAttacker(npc) { return npc.isAttacker === true; }
    function isOnWall(npc) { return npc.onWall === true; }
    function moveNPCTo(npc) { return Math.hypot(npc.goalX - npc.x, npc.goalZ - npc.z); }
    function setNPCThought() {}
    function setSoldierDutyThought() {}
    function requestGateOpening() {}
    function cancelPendingGateOpening() {}
    ${functions}
    ({
      gateZ, gateControlZ, gateFaceZ, gateDoorDepth, gateDoorInset,
      wallTopY, soldierNPCs,
      isWallWalkwayPosition, getWallTransitionWaypoint,
      isPhysicallyInsideCity, isInsideCity, updateCombatantCityEntry,
      canSoldierEngageTarget,
      isInteriorGroundGateGuard,
      shouldDefendFromOutsideGate,
      updateExteriorGarrisonReturn,
      findClosestGroundSoldierToGate, updateGateCloseDuty, updateGateOpenDuty,
      getGateTarget: () => gateTargetOpenAmount,
      setGateTarget: (value) => { gateTargetOpenAmount = value; },
      setGateDestroyed: (value) => { gateDestroyed = value; }
    });
  `);
}

test("gate control is on the ground, not the wall walkway", () => {
  const game = createGateContext();
  const soldier = { x: 0, z: 0, groundY: 0 };
  assert.equal(game.isWallWalkwayPosition(0, game.gateZ + 2.1), true);
  assert.notEqual(game.getWallTransitionWaypoint(soldier, 0, game.gateZ + 2.1), null);
  assert.equal(game.isWallWalkwayPosition(0, game.gateControlZ), false);
  assert.equal(game.getWallTransitionWaypoint(soldier, 0, game.gateControlZ), null);
});

test("occupation state cannot make an exterior unit geographically interior", () => {
  const game = createGateContext();
  const npc = {
    x: 0,
    z: game.gateZ - 4,
    enteredCity: true,
  };
  assert.equal(game.isInsideCity(npc), true);
  assert.equal(game.isPhysicallyInsideCity(npc), false);
});

test("physically interior attackers commit city entry without crossing the gate", () => {
  const game = createGateContext();
  const attacker = {
    isAttacker: true,
    enteredCity: false,
    scale: 1,
    x: 8,
    z: 4,
    aiState: "approach",
    targetIndex: 3,
    retaliationTargetIndex: 5,
    navPath: [{ x: 0, z: 0 }],
    navPathPending: true,
    navPathRequestId: 12,
    navRetryTimer: 1,
  };

  game.updateCombatantCityEntry(attacker);

  assert.equal(attacker.enteredCity, true);
  assert.equal(attacker.aiState, "assault");
  assert.equal(attacker.targetIndex, -1);
  assert.equal(attacker.retaliationTargetIndex, -1);
  assert.equal(attacker.navPath.length, 0);
  assert.equal(attacker.navPathPending, false);
});

test("closed gates do not commit attackers standing on the exterior threshold", () => {
  const game = createGateContext();
  game.setGateTarget(0);
  const attacker = {
    isAttacker: true,
    enteredCity: false,
    scale: 1,
    x: 0,
    z: game.gateZ - 3,
    aiState: "approach",
    targetIndex: -1,
    retaliationTargetIndex: -1,
    navPath: [],
    navPathPending: false,
    navPathRequestId: -1,
    navRetryTimer: 0,
  };

  game.updateCombatantCityEntry(attacker);

  assert.equal(attacker.enteredCity, false);
  assert.equal(attacker.aiState, "approach");
});

test("closed gates still commit attackers that crossed the door into the passage", () => {
  const game = createGateContext();
  game.setGateTarget(0);
  const attacker = {
    isAttacker: true,
    enteredCity: false,
    scale: 1,
    x: 0,
    z: game.gateFaceZ + game.gateDoorInset + game.gateDoorDepth / 2 + 0.5,
    aiState: "approach",
    targetIndex: -1,
    retaliationTargetIndex: -1,
    navPath: [],
    navPathPending: false,
    navPathRequestId: -1,
    navRetryTimer: 0,
  };

  game.updateCombatantCityEntry(attacker);

  assert.equal(attacker.enteredCity, true);
  assert.equal(attacker.aiState, "assault");
});

test("nearest eligible soldier is chosen across the city, excluding stairs and walls", () => {
  const game = createGateContext();
  const closest = { alive: true, role: "soldier", x: 0, z: -20, groundY: 0 };
  game.soldierNPCs.push(
    { alive: true, role: "soldier", x: 0, z: 10, groundY: 0 },
    closest,
    { alive: true, role: "soldier", x: 0, z: -25, groundY: 2 },
    { alive: true, role: "soldier", x: 0, z: -25, groundY: game.wallTopY },
    { alive: false, role: "soldier", x: 0, z: -26, groundY: 0 },
  );
  assert.equal(game.findClosestGroundSoldierToGate(), closest);
});

test("interior ground defenders can pursue visible enemies only while the gate is destroyed", () => {
  const game = createGateContext();
  const soldier = {
    isDefender: true,
    onWall: false,
    weaponType: 0,
    x: 0,
    z: game.gateZ + 4,
  };
  const outsideEnemy = {
    isDefender: false,
    onWall: false,
    x: 0,
    z: game.gateZ - 4,
  };

  assert.equal(game.canSoldierEngageTarget(soldier, outsideEnemy), false);
  assert.equal(
    game.canSoldierEngageTarget({ ...soldier, weaponType: 3 }, outsideEnemy),
    true,
  );
  assert.equal(
    game.canSoldierEngageTarget(soldier, {
      ...outsideEnemy,
      enteredCity: true,
    }),
    true,
  );
  game.setGateDestroyed(true);
  assert.equal(game.canSoldierEngageTarget(soldier, outsideEnemy), true);
});

test("gate attack guard duty is limited to interior ground melee soldiers", () => {
  const game = createGateContext();
  const guard = {
    alive: true,
    role: "soldier",
    isDefender: true,
    primaryWeaponType: 0,
    groundY: 0,
    x: 0,
    z: game.gateZ + 4,
  };
  assert.equal(game.isInteriorGroundGateGuard(guard), true);
  assert.equal(
    game.isInteriorGroundGateGuard({ ...guard, primaryWeaponType: 2 }),
    false,
  );
  assert.equal(
    game.isInteriorGroundGateGuard({ ...guard, z: game.gateZ - 4 }),
    false,
  );
  assert.equal(
    game.isInteriorGroundGateGuard({ ...guard, groundY: game.wallTopY }),
    false,
  );
});

test("closed gates keep exterior garrison units in outside defense mode", () => {
  const game = createGateContext();
  const defender = {
    occupationGarrison: true,
    isDefender: true,
    groundY: 0,
    x: 0,
    z: game.gateZ - 4,
  };

  game.setGateTarget(0);
  assert.equal(game.shouldDefendFromOutsideGate(defender), true);
  game.setGateTarget(1);
  assert.equal(game.shouldDefendFromOutsideGate(defender), false);
});

test("exterior garrison units resume solo patrol after returning inside", () => {
  const game = createGateContext();
  const soldier = {
    x: 0,
    z: game.gateZ + 8,
    enteredCity: false,
    targetIndex: 3,
    attackTargetIndex: 3,
    attackResolved: false,
    attackTimer: 0.4,
    aiState: "engage",
    patrolSquadId: -1,
    patrolFormationIndex: -1,
    patrolCooldownTimer: 20,
    goalX: 0,
    goalZ: game.gateZ + 8,
    aiDecisionTimer: 1,
  };

  game.updateExteriorGarrisonReturn(soldier, 0.1);
  assert.equal(soldier.enteredCity, true);
  assert.equal(soldier.aiState, "solo-patrol");
  assert.equal(soldier.targetIndex, -1);
  assert.equal(soldier.attackTargetIndex, -1);
  assert.equal(soldier.patrolCooldownTimer, 0);
});

test("gate duties do not operate the gate when only an intermediate waypoint is reached", () => {
  const game = createGateContext();
  const soldier = {
    x: 10, z: -25, groundY: 0, gatePullTimer: 0, navPath: [],
  };
  game.updateGateCloseDuty(soldier, 0.1);
  assert.equal(game.getGateTarget(), 1);
  assert.equal(soldier.gatePullTimer, 0);

  game.setGateTarget(0);
  game.updateGateOpenDuty(soldier, 0.1);
  assert.equal(game.getGateTarget(), 0);
  assert.equal(soldier.gatePullTimer, 0);

  soldier.x = 0;
  soldier.z = game.gateControlZ;
  game.updateGateOpenDuty(soldier, 0.1);
  assert.equal(game.getGateTarget(), 1);
  assert.ok(soldier.gatePullTimer > 0);

  soldier.gatePullTimer = 0;
  game.updateGateCloseDuty(soldier, 0.1);
  assert.equal(game.getGateTarget(), 0);
  assert.ok(soldier.gatePullTimer > 0);
});
