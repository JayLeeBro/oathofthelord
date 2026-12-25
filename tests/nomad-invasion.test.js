import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { isWithinVillageRaidArea } from "../src/entities/bandit-village-raid.js";
import { areAlliedFactions } from "../src/core/faction-relationships.js";
import {
  findBanditCastleApproach,
  isInsideBanditCastleApproach,
  isOutsideBanditCastleApproaches,
} from "../src/core/bandit-castle-proximity.js";
import { createNomadInvasionSpawnSearch } from "../src/entities/nomad-invasion-spawn.js";
import {
  NOMAD_INVASION_POLICY,
  advanceNomadInvasionBatch,
  advanceNomadInvasionSchedule,
  createNomadInvasionSchedule,
  getNomadInvasionDelay,
  getNomadInvasionMemberCount,
  getNomadInvasionStopDuration,
} from "../src/entities/nomad-invasion.js";

const mainSource = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

function readMainFunction(name) {
  const start = mainSource.indexOf(`function ${name}(`);
  const end = mainSource.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return mainSource.slice(start, end + 2);
}

function sequence(...values) {
  return () => values.shift() ?? 0;
}

function callbacks(random, created) {
  return {
    random,
    isBatchWiped: (batch) => batch.wiped,
    spawnBatch: (id, count) => {
      const batch = { id, members: Array.from({ length: count }), wiped: false };
      created.push(batch);
      return batch;
    },
  };
}

test("invasion group size, interval, and stop duration stay within policy bounds", () => {
  assert.equal(getNomadInvasionMemberCount(sequence(0)), 6);
  assert.equal(getNomadInvasionMemberCount(sequence(0.999)), 12);
  assert.equal(getNomadInvasionDelay(sequence(0)), 300);
  assert.ok(getNomadInvasionDelay(sequence(0.999)) < 600);
  assert.equal(getNomadInvasionStopDuration(sequence(0)), 15);
  assert.ok(getNomadInvasionStopDuration(sequence(0.999)) < 60);
  assert.equal(NOMAD_INVASION_POLICY.maximumBatches, 2);
});

test("invasions wait for the first interval, continue recurring, and cap at two batches", () => {
  const schedule = createNomadInvasionSchedule();
  const created = [];
  const options = callbacks(sequence(0, 0, 0, 0, 0), created);

  const initial = advanceNomadInvasionSchedule(schedule, 0.5, options);
  assert.equal(initial.startedBatch, null);
  assert.equal(schedule.initialPending, false);
  assert.equal(schedule.nextSpawnIn, 300);
  assert.equal(created.length, 0);

  advanceNomadInvasionSchedule(schedule, 299, options);
  assert.equal(created.length, 0);
  const first = advanceNomadInvasionSchedule(schedule, 1, options);
  assert.equal(first.startedBatch.id, 1);
  assert.equal(first.startedBatch.members.length, 6);
  assert.equal(schedule.nextSpawnIn, 300);

  advanceNomadInvasionSchedule(schedule, 299, options);
  assert.equal(created.length, 1);
  const second = advanceNomadInvasionSchedule(schedule, 1, options);
  assert.equal(second.startedBatch.id, 2);
  assert.equal(created.length, 2);

  advanceNomadInvasionSchedule(schedule, 1000, options);
  assert.equal(created.length, 2);
  assert.equal(schedule.nextSpawnIn, 300);
});

test("a wiped batch resets the interval before another invasion can start", () => {
  const schedule = createNomadInvasionSchedule();
  const created = [];
  const options = callbacks(sequence(0, 0, 0, 0, 0), created);
  advanceNomadInvasionSchedule(schedule, 0, options);
  advanceNomadInvasionSchedule(schedule, 300, options);
  const wiped = advanceNomadInvasionSchedule(schedule, 300, options);
  assert.equal(wiped.startedBatch.id, 2);

  created[0].wiped = true;
  const afterWipe = advanceNomadInvasionSchedule(schedule, 300, options);
  assert.equal(afterWipe.wipedBatches, 1);
  assert.equal(afterWipe.startedBatch, null);
  assert.equal(schedule.batches.length, 1);
  assert.equal(schedule.nextSpawnIn, 300);
});

test("a pending spawn occupies a batch slot without being treated as wiped", () => {
  const schedule = createNomadInvasionSchedule();
  const options = {
    random: () => 0,
    isBatchWiped: (batch) => !batch.pending && batch.members.length === 0,
    spawnBatch: (id) => ({ id, members: [], pending: true }),
  };
  advanceNomadInvasionSchedule(schedule, 0, options);
  const result = advanceNomadInvasionSchedule(schedule, 300, options);
  assert.equal(result.startedBatch.pending, true);
  assert.equal(advanceNomadInvasionSchedule(schedule, 0.5, options).wipedBatches, 0);
  assert.equal(schedule.batches.length, 1);
});

test("blocked nomad spawn search spreads all probes over bounded steps", () => {
  let probes = 0;
  const search = createNomadInvasionSpawnSearch({
    count: 12,
    playerLimit: 1000,
    random: () => 0.5,
    getTerrainHeight: () => { probes += 1; return 0; },
    canSpawn: () => false,
    canTravel: () => { throw new Error("No destination should be searched."); },
  });
  let state = "spawn";
  while (state !== "failed") {
    const before = probes;
    state = search.advance(24);
    assert.ok(probes - before <= 24);
  }
  assert.equal(probes, 120 * 220);
  assert.match(search.failure, /walkable positions/);
});

test("incremental spawn search preserves spaced members and a valid destination", () => {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const search = createNomadInvasionSpawnSearch({
    count: 12,
    playerLimit: 1000,
    random,
    getTerrainHeight: (x, z) => x + z,
    canSpawn: () => true,
    canTravel: (x, z, _height, origin) => Math.hypot(x - origin.x, z - origin.z) >= 45,
  });
  let state;
  do state = search.advance(1); while (state !== "done" && state !== "failed");
  assert.equal(state, "done");
  assert.equal(search.positions.length, 12);
  for (let i = 0; i < search.positions.length; i += 1) {
    const position = search.positions[i];
    assert.equal(position.groundY, position.x + position.z);
    for (let j = 0; j < i; j += 1) {
      assert.ok(Math.hypot(position.x - search.positions[j].x, position.z - search.positions[j].z) >= 2.5);
    }
  }
  assert.ok(Math.hypot(
    search.destination.x - search.positions[0].x,
    search.destination.z - search.positions[0].z,
  ) >= 45);
});

test("an unavailable destination is also searched in bounded steps", () => {
  let seed = 12;
  let destinationProbes = 0;
  const search = createNomadInvasionSpawnSearch({
    count: 6,
    playerLimit: 1000,
    random: () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    },
    getTerrainHeight: () => 0,
    canSpawn: () => true,
    canTravel: () => { destinationProbes += 1; return false; },
  });
  let state;
  do {
    const before = destinationProbes;
    state = search.advance(24);
    assert.ok(destinationProbes - before <= 24);
  } while (state !== "done" && state !== "failed");
  assert.equal(state, "failed");
  assert.equal(destinationProbes, 600);
  assert.match(search.failure, /destination/);
});

test("a partially created batch cannot receive new orders", () => {
  const context = {
    batch: { pending: true },
    getLivingNomadInvasionMembers() { throw new Error("Pending members must not be reordered."); },
  };
  runInNewContext(
    `${readMainFunction("updateNomadInvasionBatch")}\nupdateNomadInvasionBatch(batch, 0.5);`,
    context,
  );
});

test("nomad spawn processing registers at most one member per frame", () => {
  const positions = Array.from({ length: 6 }, (_, index) => ({ x: index * 3, z: 0, groundY: 0 }));
  const batch = {
    id: 1, members: [], pending: true, phase: "spawning", spawnIndex: 0,
    search: { advance: () => "done", positions, destination: { x: 100, z: 100 } },
  };
  const messages = [];
  const context = {
    nomadInvasionSchedule: { batches: [batch], nextSpawnIn: 100 },
    npcCrowd: [],
    ensureNPCSpawnCapacity() {},
    getNomadInvasionFormationGoal: (destination) => destination,
    spawnFactionNPC: (_role, x, z, options) => ({
      index: x / 3, generation: 1, x, z, ...options,
    }),
    registerOffscreenNPCSimulation: (npc) => messages.push(npc.index),
    showToast: () => messages.push("toast"),
    console,
  };
  runInNewContext(
    `${readMainFunction("processNomadInvasionSpawns")}\nthis.process = processNomadInvasionSpawns;`,
    context,
  );
  context.process();
  assert.deepEqual(messages, []);
  for (let i = 0; i < positions.length; i += 1) {
    context.process();
    assert.equal(batch.members.length, i + 1);
    if (i < positions.length - 1) assert.equal(batch.pending, true);
  }
  assert.equal(batch.pending, false);
  assert.equal(batch.phase, "travel");
  assert.deepEqual(messages, [0, 1, 2, 3, 4, 5, "toast"]);
});

test("each completed stop has a thirty percent village raid chance", () => {
  assert.equal(NOMAD_INVASION_POLICY.initialVillageRaid, false);
  assert.equal(NOMAD_INVASION_POLICY.villageRaidChance, 0.3);
  const batch = { phase: "travel", remaining: 0 };
  assert.equal(advanceNomadInvasionBatch(batch, 1, sequence(0), true), "wait");
  assert.equal(batch.remaining, 15);
  assert.equal(advanceNomadInvasionBatch(batch, 15, sequence(0)), "raid");
  assert.equal(batch.phase, "raid");

  const roamingBatch = { phase: "wait", remaining: 1 };
  assert.equal(advanceNomadInvasionBatch(roamingBatch, 1, sequence(0.3)), "travel");
  assert.equal(roamingBatch.phase, "travel");
});

test("nomad destinations exclude the whole central citadel, including its corners", () => {
  const context = {
    wallEdge: 30,
    wallThickness: 4,
    npcCollisionRadius: 0.5,
    outlyingCastles: [{ id: "outer", x: 60, z: 60 }],
    villageWorkPoints: [],
  };
  runInNewContext([
    readMainFunction("isNomadInvasionOutsideCentralWalls"),
    readMainFunction("isNomadInvasionLocationClearOfSettlements"),
    "this.isClear = isNomadInvasionLocationClearOfSettlements;",
  ].join("\n"), context);
  assert.equal(context.isClear(26, 0, 25, 20), false);
  assert.equal(context.isClear(24, 24, 25, 20), false);
  assert.equal(context.isClear(40, 0, 25, 20), true);
  assert.equal(context.isClear(40, 40, 25, 20), true);
  assert.equal(context.isClear(60, 60, 25, 20), false);
});

test("nomad formation slots cannot fall inside the central walls", () => {
  const context = {
    wallEdge: 30,
    wallThickness: 4,
    npcCollisionRadius: 0.5,
    playerLimit: 100,
    getTerrainHeight: () => 0,
    isNPCSpawnPositionWalkable: () => true,
    isOutsideBanditCastleApproaches,
    banditCastleZones: [{ id: "central", x: 0, z: 0, wallHalfExtent: 30,
      rotationCosine: 1, rotationSine: 0, faction: "lord" }],
  };
  runInNewContext([
    readMainFunction("isNomadInvasionOutsideCentralWalls"),
    readMainFunction("getNomadInvasionFormationGoal"),
    "this.formationGoal = getNomadInvasionFormationGoal;",
  ].join("\n"), context);
  const goal = context.formationGoal({ x: 84, z: 0 }, 6, 12);
  assert.ok(isOutsideBanditCastleApproaches(goal.x, goal.z, context.banditCastleZones));
});

test("a stale offscreen update cannot undo a newer nomad invasion order", () => {
  const npc = {
    alive: true, role: "bandit", nomadInvasionBatchId: 1,
    nomadInvasionMode: "raid", nomadInvasionGoalX: 0, nomadInvasionGoalZ: -180,
    aiState: "village-raid", goalX: 0, goalZ: -180,
  };
  const state = {
    alive: true, nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", nomadInvasionGoalX: 50, nomadInvasionGoalZ: 50,
    aiState: "nomad-invasion-travel", goalX: 50, goalZ: 50,
  };
  runInNewContext(
    `${readMainFunction("applyNPCOffscreenState")}\napplyNPCOffscreenState(npc, state);`,
    { npc, state },
  );
  assert.equal(npc.nomadInvasionMode, "raid");
  assert.equal(npc.nomadInvasionGoalX, 0);
  assert.equal(npc.nomadInvasionGoalZ, -180);
  assert.equal(npc.aiState, "village-raid");
  assert.equal(npc.goalX, 0);
  assert.equal(npc.goalZ, -180);
});

test("a stale worker snapshot cannot overwrite a new bandit siege", () => {
  const npc = {
    alive: true, role: "bandit", banditSiegeRevision: 2,
    targetCastleId: "outer", aiState: "approach", goalX: 300, goalZ: 0,
  };
  const state = { alive: true, banditSiegeRevision: 1, aiState: "camp-return", goalX: 20, goalZ: 20 };
  const context = { npc, state };
  runInNewContext(
    `${readMainFunction("applyNPCOffscreenState")}\nthis.stale = applyNPCOffscreenState(npc, state);`,
    context,
  );
  assert.equal(context.stale, true);
  assert.equal(npc.aiState, "approach");
  assert.equal(npc.goalX, 300);
});

test("a current offscreen nomad snapshot still synchronizes combat state", () => {
  const npc = {
    alive: true, role: "bandit", nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", nomadInvasionGoalX: 50, nomadInvasionGoalZ: 50,
    aiState: "nomad-invasion-travel", goalX: 50, goalZ: 50,
  };
  const state = {
    alive: true, nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", nomadInvasionGoalX: 50, nomadInvasionGoalZ: 50,
    aiState: "engage", combatActive: true, targetIndex: 9, goalX: 12, goalZ: 15,
  };
  const context = { npc, state };
  runInNewContext(
    `${readMainFunction("applyNPCOffscreenState")}\nthis.stale = applyNPCOffscreenState(npc, state);`,
    context,
  );
  assert.equal(context.stale, false);
  assert.equal(npc.aiState, "engage");
  assert.equal(npc.targetIndex, 9);
  assert.equal(npc.goalX, 12);
  assert.equal(npc.goalZ, 15);
});

test("stale travel snapshots cannot undo a nomad central siege order", () => {
  const npc = {
    alive: true, role: "bandit", nomadInvasionBatchId: 1,
    nomadInvasionMode: "central-siege", nomadInvasionGoalX: 50, nomadInvasionGoalZ: 50,
    targetCastleId: "central", centralPostCombatOrder: true,
    combatMode: "attack-castle", aiState: "approach", goalX: 0, goalZ: -34,
    targetIndex: -1, attackTimer: 0,
  };
  const state = {
    alive: true, nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
    nomadInvasionGoalX: 50, nomadInvasionGoalZ: 50,
    centralPostCombatOrder: false, combatMode: "combat", aiState: "engage",
    goalX: 50, goalZ: 50, targetIndex: 9, attackTimer: 1,
  };
  const context = { npc, state };
  runInNewContext(
    `${readMainFunction("applyNPCOffscreenState")}\nthis.stale = applyNPCOffscreenState(npc, state);`,
    context,
  );
  assert.equal(context.stale, true);
  assert.equal(npc.centralPostCombatOrder, true);
  assert.equal(npc.combatMode, "attack-castle");
  assert.equal(npc.aiState, "approach");
  assert.equal(npc.goalZ, -34);
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.attackTimer, 0);

  Object.assign(state, {
    nomadInvasionMode: "central-siege", centralPostCombatOrder: true,
    combatMode: "attack-castle", aiState: "engage", targetIndex: 8,
  });
  runInNewContext(
    `${readMainFunction("applyNPCOffscreenState")}\nthis.stale = applyNPCOffscreenState(npc, state);`,
    context,
  );
  assert.equal(context.stale, false);
  assert.equal(npc.centralPostCombatOrder, true);
  assert.equal(npc.targetIndex, 8);
});

test("regular worker updates do not restore stale movement after a siege order", () => {
  const start = mainSource.indexOf("      npc.garrisonRouteIndex = update.routeIndex;");
  const end = mainSource.indexOf("      npc.movementState = update.moving", start);
  assert.ok(start >= 0 && end > start);
  const updateCode = mainSource.slice(start, end);
  const npc = {
    alive: true, profession: "bandit", groundY: 0, wallSide: -1,
    goalX: 0, goalZ: -34, aiState: "approach", navPath: [],
    movementTargetX: 0, movementTargetZ: -34,
  };
  const update = {
    goalX: 80, goalZ: 80, aiState: "nomad-invasion-travel",
    path: [{ x: 80, z: 80 }],
  };
  const context = {
    npc, update, wallTopY: 8, activeGateDuty: null, staleNomadOrder: true,
  };
  runInNewContext(updateCode, context);
  assert.equal(npc.goalZ, -34);
  assert.equal(npc.aiState, "approach");
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.movementTargetZ, -34);
  context.staleNomadOrder = false;
  runInNewContext(updateCode, context);
  assert.equal(npc.goalZ, 80);
  assert.equal(npc.aiState, "nomad-invasion-travel");
  assert.equal(npc.navPath.length, 1);
});

function createCentralSiegeTestContext() {
  const context = {
    wallEdge: 30,
    gateZ: -30,
    elapsed: 12,
    castleOwner: "lord",
    npcOffscreenSyncElapsed: 0,
    areAlliedFactions,
    getNPCFaction: (npc) => npc.faction,
    isPhysicallyInsideCity: () => false,
    findAvailableGateAttackSlot: (npc) => npc.index,
    updateNPCPopulationLabels: () => {},
    banditCastleZones: [{ id: "central", x: 0, z: 0, wallHalfExtent: 30,
      rotationCosine: 1, rotationSine: 0, faction: "lord" }],
    outlyingCastlesById: new Map(),
    findBanditCastleApproach, isInsideBanditCastleApproach,
    isOutsideBanditCastleApproaches,
    getOffscreenCastleTarget: () => ({ x: 0, z: -34 }),
    invalidateNPCPathRequest: () => {},
  };
  runInNewContext([
    readMainFunction("assignPostCombatCentralSiege"),
    readMainFunction("assignBanditCastleSiege"),
    readMainFunction("startNomadCastleSiege"),
    readMainFunction("tryStartNomadCentralSiege"),
    "this.tryStart = tryStartNomadCentralSiege;",
  ].join("\n"), context);
  return context;
}

function nomadMember(index, x, z) {
  return {
    index, x, z, faction: "nomad-bandit", nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", renderActive: true,
    navPath: [{ x: 200, z: 200 }], targetIndex: 7, attackTimer: 1,
  };
}

test("one member entering the central square switches only its entire batch once", () => {
  const context = createCentralSiegeTestContext();
  const first = nomadMember(0, 78, -78);
  const teammate = nomadMember(1, 200, 200);
  const other = nomadMember(2, 78.01, 0);
  const batch = { phase: "travel", remaining: 10 };
  const otherBatch = { phase: "travel", remaining: 10 };
  assert.equal(context.tryStart(otherBatch, [other]), false);
  assert.equal(context.tryStart(batch, [first, teammate]), true);
  assert.equal(batch.phase, "central-siege");
  for (const npc of [first, teammate]) {
    assert.equal(npc.nomadInvasionMode, "central-siege");
    assert.equal(npc.targetCastleId, "central");
    assert.equal(npc.centralPostCombatOrder, true);
    assert.equal(npc.combatMode, "attack-castle");
    assert.equal(npc.aiState, "approach");
    assert.equal(npc.targetIndex, -1);
    assert.equal(npc.attackTimer, 0);
    assert.equal(npc.navPath.length, 0);
  }
  assert.equal(otherBatch.phase, "travel");
  assert.equal(other.nomadInvasionMode, "travel");
  assert.equal(context.npcOffscreenSyncElapsed, 0.5);
  first.aiState = "engage";
  assert.equal(context.tryStart(batch, [first, teammate]), true);
  assert.equal(first.aiState, "engage");
});

test("one nomad near an outer castle redirects its whole batch to that castle", () => {
  const context = createCentralSiegeTestContext();
  const zone = { id: "outer", x: 300, z: 0, wallHalfExtent: 30,
    rotationCosine: 1, rotationSine: 0, faction: "lord" };
  context.banditCastleZones.push(zone);
  context.outlyingCastlesById.set(zone.id, zone);
  context.isPhysicallyInsideOutlyingCastle = () => false;
  const first = nomadMember(0, 225, 0);
  const teammate = nomadMember(1, 200, 200);
  const batch = { phase: "raid", remaining: 0 };
  assert.equal(context.tryStart(batch, [first, teammate]), true);
  assert.equal(batch.phase, "castle-siege");
  assert.equal(batch.siegeTargetCastleId, "outer");
  for (const npc of [first, teammate]) {
    assert.equal(npc.targetCastleId, "outer");
    assert.equal(npc.nomadInvasionMode, "castle-siege");
    assert.equal(npc.factionExpedition, false);
  }
});

test("the batch scheduler installs the central siege order before roaming", () => {
  const context = createCentralSiegeTestContext();
  const npc = nomadMember(0, 0, -78);
  const batch = { phase: "travel", remaining: 0, destination: { x: 100, z: 100 } };
  context.getLivingNomadInvasionMembers = () => [npc];
  runInNewContext([
    readMainFunction("updateNomadInvasionBatch"),
    "updateNomadInvasionBatch(batch, 0.5);",
  ].join("\n"), { ...context, batch });
  assert.equal(batch.phase, "central-siege");
  assert.equal(npc.targetCastleId, "central");
});

test("central proximity interrupts a raid but never attacks allied owners", () => {
  const context = createCentralSiegeTestContext();
  const npc = nomadMember(0, 0, 78);
  const raiding = { phase: "raid", remaining: 0 };
  assert.equal(context.tryStart(raiding, [npc]), true);
  assert.equal(raiding.phase, "central-siege");
  context.banditCastleZones[0].faction = "bandit";
  const alliedNpc = nomadMember(1, 0, 78);
  const allied = { phase: "wait", remaining: 10 };
  assert.equal(context.tryStart(allied, [alliedNpc]), false);
  assert.equal(allied.phase, "wait");
  assert.equal(alliedNpc.nomadInvasionMode, "travel");
});

test("offscreen nomad raiders near the central castle switch their batch to siege", () => {
  const context = createCentralSiegeTestContext();
  const first = nomadMember(0, 0, 0);
  const teammate = nomadMember(1, 200, 200);
  for (const npc of [first, teammate]) {
    npc.renderActive = false;
    npc.nomadInvasionMode = "raid";
  }
  const batch = { phase: "raid", remaining: 0 };

  assert.equal(context.tryStart(batch, [first, teammate]), true);
  assert.equal(batch.phase, "central-siege");
  assert.equal(batch.siegeTargetCastleId, "central");
  assert.equal(first.nomadInvasionMode, "central-siege");
  assert.equal(teammate.nomadInvasionMode, "central-siege");
});

test("an existing nomad batch replaces a destination inside central walls", () => {
  const npc = {
    index: 0, generation: 1, nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", x: -40, z: 0,
  };
  const batch = {
    id: 1, members: [{ index: 0, generation: 1 }],
    phase: "travel", remaining: 0, destination: { x: 24, z: 24 },
  };
  const orders = [];
  const context = {
    batch,
    delta: 0.5,
    wallEdge: 30,
    wallThickness: 4,
    npcCollisionRadius: 0.5,
    isOutsideBanditCastleApproaches,
    banditCastleZones: [{ id: "central", x: 0, z: 0, wallHalfExtent: 30,
      rotationCosine: 1, rotationSine: 0, faction: "lord" }],
    villageWorkPoints: [{ x: 0, z: -180 }],
    isWithinVillageRaidArea,
    advanceNomadInvasionBatch,
    tryStartNomadCentralSiege: () => false,
    getLivingNomadInvasionMembers: () => [npc],
    findNomadInvasionDestination: () => ({ x: 60, z: 60 }),
    getNomadInvasionFormationGoal: (destination) => destination,
    setNomadInvasionMemberOrder: (_npc, mode, x, z) => orders.push({ mode, x, z }),
    random: sequence(0.9),
  };
  runInNewContext([
    readMainFunction("isNomadInvasionOutsideCentralWalls"),
    readMainFunction("updateNomadInvasionBatch"),
    "updateNomadInvasionBatch(batch, delta);",
  ].join("\n"), context);
  assert.deepEqual(batch.destination, { x: 60, z: 60 });
  assert.deepEqual(orders, [{ mode: "travel", x: 60, z: 60 }]);
});

test("entering the village area immediately starts a nomad batch raid", () => {
  const batch = { phase: "travel", remaining: 20 };
  assert.equal(advanceNomadInvasionBatch(batch, 0.5, sequence(0.9), false, true), "raid");
  assert.equal(batch.phase, "raid");
  assert.equal(batch.remaining, 0);
});

test("nomad batches entering the village area receive village raid orders", () => {
  const npc = {
    index: 0, generation: 1, nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", x: 60, z: -180,
  };
  const batch = {
    id: 1, members: [{ index: 0, generation: 1 }],
    phase: "travel", remaining: 0, destination: { x: 100, z: 100 },
  };
  const orders = [];
  const context = {
    batch,
    delta: 0.5,
    villageWorkPoints: [{ x: 0, z: -180 }],
    isNomadInvasionOutsideCentralWalls: () => true,
    isOutsideBanditCastleApproaches: () => true,
    banditCastleZones: [],
    isWithinVillageRaidArea,
    advanceNomadInvasionBatch,
    tryStartNomadCentralSiege: () => false,
    getLivingNomadInvasionMembers: () => [npc],
    random: sequence(0.9),
    setNomadInvasionMemberOrder: (_npc, mode, goalX, goalZ) => {
      orders.push({ mode, goalX, goalZ });
    },
  };
  runInNewContext(
    `${readMainFunction("updateNomadInvasionBatch")}\nupdateNomadInvasionBatch(batch, delta);`,
    context,
  );
  assert.equal(batch.phase, "raid");
  assert.deepEqual(orders, [{ mode: "raid", goalX: 0, goalZ: -180 }]);
});

test("a village raid order only affects the nomad batch that entered the area", () => {
  const nearbyNpc = {
    index: 0, generation: 1, nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel", x: 60, z: -180,
  };
  const distantNpc = {
    index: 1, generation: 1, nomadInvasionBatchId: 2,
    nomadInvasionMode: "travel", x: 200, z: -180,
  };
  const nearbyBatch = {
    id: 1, members: [{ index: 0, generation: 1 }],
    phase: "travel", remaining: 0, destination: { x: 100, z: 100 },
  };
  const distantBatch = {
    id: 2, members: [{ index: 1, generation: 1 }],
    phase: "travel", remaining: 0, destination: { x: 100, z: 100 },
  };
  const orders = [];
  const context = {
    isWithinVillageRaidArea,
    isNomadInvasionOutsideCentralWalls: () => true,
    isOutsideBanditCastleApproaches: () => true,
    banditCastleZones: [],
    advanceNomadInvasionBatch,
    tryStartNomadCentralSiege: () => false,
    getLivingNomadInvasionMembers: (batch) =>
      batch.id === 1 ? [nearbyNpc] : [distantNpc],
    getNomadInvasionFormationGoal: () => ({ x: 200, z: 200 }),
    random: sequence(0.9),
    villageWorkPoints: [{ x: 0, z: -180 }],
    setNomadInvasionMemberOrder: (npc, mode, goalX, goalZ) => {
      orders.push({ batchId: npc.nomadInvasionBatchId, mode, goalX, goalZ });
    },
  };
  runInNewContext([
    readMainFunction("updateNomadInvasionBatch"),
    "this.update = updateNomadInvasionBatch;",
  ].join("\n"), context);

  context.update(nearbyBatch, 0.5);
  context.update(distantBatch, 0.5);

  assert.equal(nearbyBatch.phase, "raid");
  assert.equal(distantBatch.phase, "travel");
  assert.deepEqual(
    orders.filter((order) => order.mode === "raid"),
    [{ batchId: 1, mode: "raid", goalX: 0, goalZ: -180 }],
  );
});

test("invalid random values and deltas fail explicitly", () => {
  assert.throws(() => getNomadInvasionMemberCount(() => 1), RangeError);
  assert.throws(() => getNomadInvasionDelay(() => NaN), RangeError);
  assert.throws(
    () => advanceNomadInvasionBatch({ phase: "wait", remaining: 1 }, -1),
    RangeError,
  );
});
