import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  isCitizenEnteringVillageHouse,
  isVillageHousePosition,
} from "../src/entities/citizen-village-commute.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");

function gameFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function: ${name}`);
  const end = source.indexOf("\n}", start);
  assert.notEqual(end, -1, `Missing function end: ${name}`);
  return source.slice(start, end + 2);
}

function createCommuteContext() {
  const villageWorkPoints = [
    {
      x: -19,
      z: -127,
      rotationY: Math.PI / 2,
      scale: 1,
      depth: 6.3,
    },
  ];
  const functions = [
    "getCitizenVillagePoint",
    "getCitizenVillageEntryPoint",
    "getCitizenVillageDoorPoint",
    "getCitizenGateLane",
    "getCitizenCommuteWaypoint",
    "invalidateNPCPathRequest",
    "beginVillageHouseExit",
  ].map(gameFunction).join("\n");

  return runInNewContext(`
    const villageWorkPoints = ${JSON.stringify(villageWorkPoints)};
    const wallEdge = 30;
    const hillSlopeEndRadius = 144;
    const gateZ = -wallEdge;
    const gateFaceZ = -32.9;
    function isPhysicallyInsideCity(target) {
      return Math.abs(target.x) < 28 && Math.abs(target.z) < 28;
    }
    ${functions}
    ({
      getCitizenVillagePoint,
      getCitizenVillageDoorPoint,
      getCitizenVillageEntryPoint,
      getCitizenCommuteWaypoint,
      beginVillageHouseExit
    });
  `, { isCitizenEnteringVillageHouse });
}

test("villagers leave their house through the assigned entrance before working", () => {
  const game = createCommuteContext();
  const npc = {
    index: 1, villageWorkPointIndex: 0, aiState: "travel-village",
    navPath: [{ x: 100, z: 100 }], villageWorkCycle: 3,
  };
  const entry = game.getCitizenVillageEntryPoint(npc);
  game.beginVillageHouseExit(npc);
  assert.equal(npc.aiState, "village-wander");
  assert.equal(npc.taskPhase, "exit-house");
  assert.equal(npc.goalX, entry.x);
  assert.equal(npc.goalZ, entry.z);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.villageWorkCycle, 3);
});

test("castle return advances after stopping short of the village doorway", () => {
  const game = createCommuteContext();
  const npc = {
    index: 1,
    villageWorkPointIndex: 0,
    aiState: "travel-castle",
    commutePhase: "exit-house",
    goalX: 0,
    goalZ: -17,
  };
  const doorway = game.getCitizenVillageDoorPoint(npc, -0.55);
  npc.x = doorway.x + 0.6;
  npc.z = doorway.z;

  game.getCitizenCommuteWaypoint(npc);
  assert.equal(npc.commutePhase, "cross-house-door");

  const nextWaypoint = game.getCitizenCommuteWaypoint(npc);
  const villageEntry = game.getCitizenVillageEntryPoint(npc);
  assert.equal(nextWaypoint.x, villageEntry.x);
  assert.equal(nextWaypoint.z, villageEntry.z);
});

test("castle return joins the road without walking farther north", () => {
  const game = createCommuteContext();
  const npc = {
    index: 1,
    villageWorkPointIndex: 0,
    aiState: "travel-castle",
    commutePhase: "leave-village",
    goalX: 0,
    goalZ: -17,
    x: -19,
    z: -127,
  };

  const waypoint = game.getCitizenCommuteWaypoint(npc);

  assert.equal(waypoint.x, 0);
  assert.equal(waypoint.z, -127);
});

test("castle return commute phases persist on the same citizen", () => {
  const game = createCommuteContext();
  const npc = {
    index: 1,
    villageWorkPointIndex: 0,
    aiState: "travel-castle",
    commutePhase: "cross-house-door",
    goalX: 0,
    goalZ: -17,
    x: 0,
    z: 0,
  };
  const villageEntry = game.getCitizenVillageEntryPoint(npc);
  npc.x = villageEntry.x;
  npc.z = villageEntry.z;

  game.getCitizenCommuteWaypoint(npc);

  assert.equal(npc.commutePhase, "leave-village");
});

test("citizen keeps entering the house after crossing the village entrance", () => {
  const game = createCommuteContext();
  for (const aiState of ["gate-closed-return", "travel-village"]) {
    const npc = {
      index: 1, villageWorkPointIndex: 0, aiState, commutePhase: "village",
      goalX: 0, goalZ: 0,
    };
    const entry = game.getCitizenVillageEntryPoint(npc);
    const home = game.getCitizenVillagePoint(npc);
    npc.x = entry.x;
    npc.z = entry.z;
    let target = game.getCitizenCommuteWaypoint(npc);
    assert.equal(npc.commutePhase, "enter-house");
    assert.equal(target.x, home.x);
    npc.x += (home.x - entry.x) * 0.4;
    npc.z += (home.z - entry.z) * 0.4;
    assert.ok(Math.hypot(npc.x - entry.x, npc.z - entry.z) > 0.8);
    target = game.getCitizenCommuteWaypoint(npc);
    assert.equal(target.x, home.x);
    assert.equal(target.z, home.z);
    assert.equal(npc.commutePhase, "enter-house");
  }
});

test("village house position checks respect rotated footprints and clearance", () => {
  const house = {
    x: 0,
    z: 0,
    rotationY: Math.PI / 2,
    scale: 1,
    width: 7.4,
    depth: 6.3,
  };

  assert.equal(isVillageHousePosition(2.8, 0, [house]), true);
  assert.equal(isVillageHousePosition(0, 3.4, [house]), true);
  assert.equal(isVillageHousePosition(3.8, 0, [house]), false);
  assert.equal(isVillageHousePosition(3.8, 0, [house], 0.7), true);
});

