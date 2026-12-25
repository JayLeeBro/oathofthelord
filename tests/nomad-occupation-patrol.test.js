import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { holdNomadOccupationPatrol, isNomadOccupationGroundPatrol, startNomadOccupationPatrolPause } from "../src/entities/nomad-occupation-patrol.js";

test("nomad occupation ground pauses span five to fifteen seconds and preserve remaining time", () => {
  for (const randomValue of [0, 1]) {
    const npc = {
      faction: "nomad-bandit", occupationGarrison: true, homeCastleId: "outer",
      garrisonLevel: "ground", garrisonRouteIndex: 2,
    };
    assert.equal(startNomadOccupationPatrolPause(npc, randomValue), true);
    assert.equal(npc.pauseRemaining, randomValue === 0 ? 5 : 15);
    assert.equal(holdNomadOccupationPatrol(npc, 2), true);
    assert.equal(npc.garrisonTargetPause, npc.pauseRemaining);
    assert.equal(npc.pauseRemaining, randomValue === 0 ? 3 : 13);
    assert.equal(npc.garrisonRouteIndex, 2);
    assert.equal(npc.moving, false);
  }
});

test("nomad occupation pauses exclude walls, raiders and other factions", () => {
  for (const npc of [
    { faction: "nomad-bandit", occupationGarrison: true, homeCastleId: "outer", garrisonLevel: "wall" },
    { faction: "nomad-bandit", occupationGarrison: true, wallSide: 0 },
    { faction: "nomad-bandit", occupationGarrison: false, wallSide: -1 },
    { faction: "lord", occupationGarrison: true, wallSide: -1 },
  ]) {
    assert.equal(startNomadOccupationPatrolPause(npc, 0), false);
    assert.equal(npc.pauseRemaining, undefined);
  }
});

test("visible nomad ground patrol reaches its goal then pauses before choosing another", () => {
  const main = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const code = main.slice(
    main.indexOf("function updateSoloSoldierPatrol("),
    main.indexOf("const soldierPatrolFormationInterval"),
  );
  const npc = {
    faction: "nomad-bandit", occupationGarrison: true, wallSide: -1,
    x: 0, z: 0, goalX: 2, goalZ: 0, scale: 1,
    patrolCooldownTimer: 8, navPath: [],
  };
  let choices = 0;
  const context = {
    npc, holdNomadOccupationPatrol, isNomadOccupationGroundPatrol, startNomadOccupationPatrolPause,
    random: () => 0, resetNPCStuckTracking() {}, hitsPatrolBuilding: () => false,
    centralPatrolBuildingBoxes: [], npcCollisionRadius: 0.4, npcObstaclePadding: 0.18,
    chooseSoldierPatrolWaypoint() { choices += 1; return { x: 8, z: 0 }; },
    moveNPCTo() { npc.moving = true; },
  };
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 9);`, context);
  assert.equal(choices, 0);
  assert.equal(npc.goalX, 2);
  npc.x = 2;
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 0.1);`, context);
  assert.equal(npc.pauseRemaining, 5);
  assert.equal(npc.moving, false);
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 4.5);`, context);
  assert.equal(npc.pauseRemaining, 0.5);
  assert.equal(choices, 0);
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 0.5);`, context);
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 0.1);`, context);
  assert.equal(choices, 1);
  assert.equal(npc.goalX, 8);
  assert.equal(npc.moving, true);
});

test("central nomad does not treat a failed waypoint selection as an arrival", () => {
  const main = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const code = main.slice(
    main.indexOf("function updateSoloSoldierPatrol("),
    main.indexOf("const soldierPatrolFormationInterval"),
  );
  const npc = {
    faction: "nomad-bandit", occupationGarrison: true, wallSide: -1,
    x: 0, z: 0, goalX: 0, goalZ: 0, scale: 1,
    patrolCooldownTimer: 0, navPath: [],
  };
  let choices = 0;
  const context = {
    npc, holdNomadOccupationPatrol, isNomadOccupationGroundPatrol, startNomadOccupationPatrolPause,
    random: () => 0, resetNPCStuckTracking() {}, hitsPatrolBuilding: () => false,
    centralPatrolBuildingBoxes: [], npcCollisionRadius: 0.4, npcObstaclePadding: 0.18,
    chooseSoldierPatrolWaypoint() { choices += 1; return null; },
    moveNPCTo() {}, console: { warn() {} },
  };
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 0.1);`, context);
  runInNewContext(`${code}\nupdateSoloSoldierPatrol(npc, 0.1);`, context);
  assert.equal(choices, 2);
  assert.equal(npc.pauseRemaining ?? 0, 0);
  assert.ok(npc.patrolCooldownTimer < 0);
});

test("the shared patrol planner does not expire nomad goals or recruit paused nomads into squads", () => {
  const main = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const extract = name => {
    const start = main.indexOf(`function ${name}(`);
    return main.slice(start, main.indexOf("\n}\n", start) + 2);
  };
  const nomads = Array.from({ length: 3 }, () => ({
    alive: true, renderActive: true, faction: "nomad-bandit", occupationGarrison: true,
    wallSide: -1, groundY: 0, aiState: "solo-patrol", patrolSquadId: -1,
    patrolCooldownTimer: 0, targetIndex: -1,
  }));
  const context = {
    npcCrowd: nomads, isNomadOccupationGroundPatrol,
    isCastleDefender: () => true, isOutdoorPatrolPosition: () => true,
    wallTopY: 6.8, gateAttackAlertTimer: 0, soldierPatrolSizeRange: [3, 5],
  };
  runInNewContext(`${extract("formIdleSoldierPatrol")}\nthis.formed = formIdleSoldierPatrol();`, context);
  assert.equal(context.formed, false);
  nomads[0].patrolCooldownTimer = 8;
  Object.assign(context, {
    gateAttackAlertTimer: 1, soldierPatrolSquads: [], soldierPatrolFormationInterval: [14, 24],
    soldierPatrolPlanTimer: 0,
  });
  runInNewContext(`${extract("updateSoldierPatrolPlanner")}\nupdateSoldierPatrolPlanner(9);`, context);
  assert.equal(nomads[0].patrolCooldownTimer, 8);
});
