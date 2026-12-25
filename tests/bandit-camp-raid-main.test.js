import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  BANDIT_CAMP_EVENT,
  advanceBanditCampSchedule,
  createBanditCampSchedule,
} from "../src/entities/bandit-camp-schedule.js";
import { isWithinVillageRaidArea } from "../src/entities/bandit-village-raid.js";
import { areAlliedFactions } from "../src/core/faction-relationships.js";
import {
  findBanditCastleApproach,
  isInsideBanditCastleApproach,
  isOutsideBanditCastleApproaches,
} from "../src/core/bandit-castle-proximity.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");
const start = source.indexOf("function applyBanditCampOrder(");
const end = source.indexOf("\nfunction processFactionExpeditionInitialization(", start);
assert.ok(start >= 0 && end > start);
const functions = source.slice(start, end);
const handoffStart = source.indexOf("function updateHandoffRecovery(");
const handoffEnd = source.indexOf("\nfunction clampCitizenInteriorMovement(", handoffStart);
assert.ok(handoffStart >= 0 && handoffEnd > handoffStart);
const handoffFunction = source.slice(handoffStart, handoffEnd);

function fixture({ wakePending = false, rendered = false } = {}) {
  const npc = {
    index: 0, generation: 1, alive: true, x: 100, z: 100, role: "bandit", faction: "bandit",
    banditCampId: 0, banditCampMode: "camp", targetCastleId: null,
    targetIndex: -1, attackTargetIndex: -1, navPath: [{ x: 99, z: 99 }],
    navPathPending: true, navPathRequestId: 4, renderActive: rendered,
    offscreenWakePending: wakePending,
  };
  const camp = {
    id: 0, x: 100, z: 100, orderRevision: 0, initialRemaining: 0,
    hasSpawnedMembers: true,
    root: {},
    bounds: { distanceToPoint: () => 10 },
    schedule: createBanditCampSchedule(() => 0),
    members: [{ index: 0, generation: 1, slot: 0, raiding: false }],
  };
  camp.schedule.desiredMembers = 1;
  const messages = [];
  const rolls = [0, 0, 0, 0.9];
  const context = {
    npc, camp, banditCamps: [camp], npcCrowd: [npc], BANDIT_CAMP_EVENT,
    advanceBanditCampSchedule, random: () => rolls.shift() ?? 0,
    getFactionCastles: () => [{ id: "central", x: 0, z: 0, faction: "lord" }],
    villageWorkPoints: [{ x: 5, z: -170 }, { x: -5, z: -190 }],
    isWithinVillageRaidArea,
    castleOwner: "lord", outlyingCastlesById: new Map(),
    banditCastleZones: [], findBanditCastleApproach, isInsideBanditCastleApproach,
    isOutsideBanditCastleApproaches,
    areAlliedFactions, getNPCFaction: (actor) => actor.faction,
    isPhysicallyInsideOutlyingCastle: () => false,
    invalidateNPCPathRequest: () => {}, elapsed: 10,
    findAvailableGateAttackSlot: () => 7,
    getOffscreenCastleTarget: (actor) => ({ x: actor.gateAttackSlot, z: -70 }),
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    player: { position: {} }, npcViewDistance: 50,
    cachedLineOfSightBoxes: [], navMeshObstacleBoxes: [],
    sceneObjectRegistry: { unregisterSceneObject: () => ({ collisionBoxes: [] }) },
    rainWeather: { invalidateRainOccluders() {} }, disposeBanditCamp() {},
  };
  runInNewContext(`${functions}\nthis.update = updateBanditCampSchedules;
    this.initializeStartup = initializeNearestBanditCampRaid;
    this.issue = issueBanditCampOrder; this.apply = applyBanditCampOrder;
    this.startSiege = startBanditCastleSiege;`, context);
  return { npc, camp, messages, context };
}

test("initial bandit camps do not immediately raid the village", () => {
  const { camp, context } = fixture();
  const nearest = {
    ...camp, id: 1, x: 10, z: -180,
    schedule: createBanditCampSchedule(() => 0),
  };
  const farther = {
    ...camp, id: 2, x: 0, z: -210,
    schedule: createBanditCampSchedule(() => 0),
  };
  context.banditCamps.push(nearest, farther);
  context.initializeStartup();
  assert.equal(nearest.schedule.startupRaidPending, false);
  assert.equal(camp.schedule.startupRaidPending, false);
  assert.equal(farther.schedule.startupRaidPending, false);
});

test("one bandit near an outer castle orders its whole camp to attack and return after capture", () => {
  const { npc, camp, messages, context } = fixture({ rendered: true });
  const zone = { id: "outer", x: 300, z: 0, wallHalfExtent: 30,
    rotationCosine: 1, rotationSine: 0, faction: "lord" };
  const teammate = { ...npc, index: 1, x: 100, z: 100, navPath: [], renderActive: false };
  npc.x = 225;
  npc.z = 0;
  camp.schedule.phase = "raid";
  camp.schedule.target = { kind: "village", id: "village", x: 0, z: -180 };
  context.banditCastleZones.push(zone);
  context.outlyingCastlesById.set(zone.id, zone);
  context.npcCrowd.push(teammate);
  camp.members.push({ index: 1, generation: 1, slot: 1, raiding: false });
  context.update(0.5);
  assert.equal(camp.siegeTargetCastleId, "outer");
  assert.equal(camp.schedule.target, null);
  assert.equal(npc.targetCastleId, "outer");
  assert.equal(teammate.targetCastleId, "outer");
  assert.equal(npc.banditCampMode, "castle-raid");
  assert.equal(teammate.banditCampMode, "castle-raid");
  assert.equal(messages.length, 1);
  assert.equal(messages[0].order.castleTarget.z, -70);
  context.update(1);
  assert.equal(messages.length, 1);
  zone.faction = "nomad-bandit";
  context.update(0.5);
  assert.equal(camp.siegeTargetCastleId, null);
  assert.equal(npc.banditCampMode, "return");
  assert.equal(teammate.banditCampMode, "return");
  assert.equal(teammate.targetCastleId, null);
});

test("offscreen village raiders near the central castle switch their camp to siege", () => {
  const { npc, camp, messages, context } = fixture();
  const central = {
    id: "central", x: 0, z: 0, wallHalfExtent: 30,
    rotationCosine: 1, rotationSine: 0, faction: "lord",
  };
  context.banditCastleZones.push(central);
  npc.x = 0;
  npc.z = 0;
  npc.banditCampMode = "village-raid";
  camp.schedule.phase = "raid";
  camp.members[0].raiding = true;

  context.update(0.5);

  assert.equal(camp.siegeTargetCastleId, "central");
  assert.equal(npc.targetCastleId, "central");
  assert.equal(npc.banditCampMode, "castle-raid");
  assert.equal(messages.length, 1);
  assert.equal(messages[0].order.castleTarget.z, -70);
});

test("village raid starts, reaches the village, and returns to camp", () => {
  const { npc, camp, messages, context } = fixture();
  Object.assign(npc, {
    taskPhase: "act", taskTimer: 12, campActivity: "eat",
    campTaskPhase: "act", campTaskTimer: 10, stationaryAtGoal: true,
  });
  context.update(180);
  assert.equal(camp.schedule.phase, "raid");
  assert.equal(npc.banditCampMode, "village-raid");
  assert.equal(npc.taskPhase, "travel");
  assert.equal(npc.taskTimer, 0);
  assert.equal(npc.campActivity, null);
  assert.equal(npc.campTaskPhase, "travel");
  assert.equal(npc.campTaskTimer, 0);
  assert.equal(npc.stationaryAtGoal, false);
  assert.equal(messages[0].order.goalZ, -180);
  assert.equal(messages[0].order.campOrderRevision, 1);
  npc.x = 0;
  npc.z = -180;
  context.update(180);
  assert.equal(camp.schedule.phase, "raid");
  assert.equal(npc.banditCampMode, "village-raid");
  assert.equal(messages.length, 1);
  context.update(420);
  assert.equal(camp.schedule.phase, "return");
  assert.equal(npc.banditCampMode, "return");
  assert.equal(messages[1].order.castleTarget, null);
  assert.equal(messages[1].order.campOrderRevision, 2);
  npc.x = 100;
  npc.z = 100;
  context.update(0.5);
  assert.equal(camp.schedule.phase, "camp");
  assert.equal(npc.banditCampMode, "camp");
  assert.equal(camp.members[0].raiding, false);
  assert.equal(messages[2].order.campOrderRevision, 3);
});

test("camp bandits entering the village area immediately raid as a group", () => {
  const { npc, camp, messages, context } = fixture();
  npc.x = 5;
  npc.z = -170;
  context.update(0.5);
  assert.equal(camp.schedule.phase, "raid");
  assert.equal(npc.banditCampMode, "village-raid");
  assert.equal(messages.length, 1);
  assert.equal(messages[0].order.goalZ, -180);
});

test("a village raid order only affects the camp that entered the village area", () => {
  const { npc, camp, messages, context } = fixture();
  const otherNpc = {
    ...npc, index: 1, banditCampId: 1, x: 100, z: 100,
  };
  const otherCamp = {
    ...camp,
    id: 1,
    x: 100,
    z: 100,
    schedule: createBanditCampSchedule(() => 0),
    members: [{ index: 1, generation: 1, slot: 0, raiding: false }],
  };
  otherCamp.schedule.desiredMembers = 1;
  npc.x = 5;
  npc.z = -170;
  context.npcCrowd.push(otherNpc);
  context.banditCamps.push(otherCamp);

  context.update(0.5);

  assert.equal(camp.schedule.phase, "raid");
  assert.equal(npc.banditCampMode, "village-raid");
  assert.equal(otherCamp.schedule.phase, "camp");
  assert.equal(otherNpc.banditCampMode, "camp");
  assert.equal(messages.length, 1);
});

test("legacy castle raids are cancelled and camp members are ordered home", () => {
  const { npc, camp, messages, context } = fixture();
  camp.schedule.phase = "raid";
  camp.schedule.target = { kind: "castle", id: "central", x: 0, z: -30 };
  camp.members[0].raiding = true;
  npc.banditCampMode = "castle-raid";
  npc.targetCastleId = "central";
  npc.factionExpedition = true;
  context.update(0.5);
  assert.equal(camp.schedule.phase, "return");
  assert.equal(npc.banditCampMode, "return");
  assert.equal(npc.targetCastleId, null);
  assert.equal(npc.factionExpedition, false);
  assert.equal(npc.factionDeparted, false);
  assert.equal(npc.gateAttackSlot, -1);
  assert.equal(npc.goalX, camp.x);
  assert.equal(npc.goalZ, camp.z);
  assert.equal(messages[0].order.castleTarget, null);
  context.update(0.5);
  assert.equal(camp.schedule.phase, "camp");
  assert.equal(camp.members[0].raiding, false);
});

test("wake-pending orders reach the worker without overwriting position or combat", () => {
  const { npc, messages, context } = fixture({ wakePending: true });
  npc.targetIndex = 42;
  npc.aiState = "engage";
  context.update(180);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "bandit-camp-order");
  assert.equal(messages[0].order.banditCampMode, "village-raid");
  assert.equal(npc.banditCampMode, "camp");
  assert.equal(npc.campPendingOrder.banditCampMode, "village-raid");
  npc.x = 22;
  npc.z = 33;
  context.apply(npc, npc.campPendingOrder);
  assert.equal(npc.x, 22);
  assert.equal(npc.z, 33);
  assert.equal(npc.targetIndex, 42);
  assert.equal(npc.aiState, "engage");
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
});

test("handoff recovery keeps raid and return NPCs on their camp order", () => {
  for (const [mode, goalX, goalZ, wandering] of [
    ["village-raid", 5, -180, false],
    ["village-raid", 5, -160, true],
    ["return", 100, 100, false],
  ]) {
    const recovered = [];
    const context = {
      isRecruitmentOfficerSeated: () => false,
      arrowProjectileSlots: [],
      getOffscreenCastleTarget: () => null,
      isOnWall: () => false,
      recoverStuckNPC: (npc, x, z) => recovered.push({ npc, x, z }),
    };
    runInNewContext(`${handoffFunction}\nthis.update = updateHandoffRecovery;`, context);
    const npc = {
      handoffRecoveryActive: true,
      handoffRecoveryTimer: 2.9,
      handoffRecoveryX: 100,
      handoffRecoveryZ: 100,
      alive: true,
      renderActive: true,
      x: 100,
      z: 100,
      moving: false,
      combatActive: false,
      targetIndex: -1,
      attackTimer: 0,
      attackTargetIndex: -1,
      targetCastleId: null,
      occupationGarrison: false,
      navPath: [],
      banditCampId: 0,
      banditCampMode: mode,
      campX: 100,
      campZ: 100,
      campRaidVillageX: 5,
      campRaidVillageZ: -180,
      villageRaidWanderStep: wandering ? 0 : null,
      villageRaidWanderX: wandering ? 5 : null,
      villageRaidWanderZ: wandering ? -160 : null,
    };
    context.update(npc, 0.2);
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].x, goalX);
    assert.equal(recovered[0].z, goalZ);
    assert.equal(npc.aiState, mode === "return" ? "camp-return" : "village-raid");
    assert.equal(npc.handoffRecoveryActive, false);
  }
});

test("dead or recycled slots are pruned and cannot receive orders", () => {
  const { npc, camp, messages, context } = fixture();
  npc.generation = 2;
  context.update(180);
  assert.equal(camp.members.length, 0);
  assert.equal(camp.schedule.phase, "camp");
  assert.equal(messages.length, 0);
  assert.equal(camp.initialRemaining, 0);
});

test("a wiped camp stops respawning and is removed only after leaving the view sphere", () => {
  const { npc, camp, messages, context } = fixture();
  const campBox = {};
  const otherBox = {};
  context.navMeshObstacleBoxes.push(campBox, otherBox);
  const removed = [];
  context.sceneObjectRegistry.unregisterSceneObject = (id) => {
    removed.push(id);
    return { collisionBoxes: [campBox] };
  };
  let weatherUpdates = 0;
  let disposals = 0;
  context.rainWeather.invalidateRainOccluders = () => { weatherUpdates += 1; };
  context.disposeBanditCamp = (root) => {
    assert.equal(root, camp.root);
    disposals += 1;
  };
  camp.initialRemaining = 2;
  camp.schedule.phase = "raid";
  camp.schedule.target = { kind: "village" };
  npc.alive = false;
  context.update(180);
  assert.equal(context.banditCamps.length, 1);
  assert.equal(camp.initialRemaining, 0);
  assert.equal(camp.schedule.phase, "camp");
  assert.equal(camp.schedule.target, null);
  assert.equal(disposals, 0);
  camp.bounds.distanceToPoint = () => 50;
  context.update(0.5);
  assert.equal(context.banditCamps.length, 1);
  camp.bounds.distanceToPoint = () => 50.01;
  context.update(0.5);
  assert.equal(context.banditCamps.length, 0);
  assert.deepEqual(removed, ["bandit-camp-0"]);
  assert.equal(context.cachedLineOfSightBoxes, null);
  assert.deepEqual(context.navMeshObstacleBoxes, [otherBox]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "remove-scene-obstacle");
  assert.equal(messages[0].id, "bandit-camp-0");
  assert.equal(weatherUpdates, 1);
  assert.equal(disposals, 1);
  context.update(0.5);
  assert.equal(disposals, 1);
});

test("unspawned camps and camps with a living raider are retained", () => {
  const { npc, camp, context } = fixture();
  camp.bounds.distanceToPoint = () => 100;
  npc.x = 1000;
  camp.members[0].raiding = true;
  context.update(0.5);
  assert.equal(context.banditCamps.length, 1);
  camp.members.length = 0;
  camp.hasSpawnedMembers = false;
  camp.initialRemaining = 3;
  context.update(0.5);
  assert.equal(context.banditCamps.length, 1);
  assert.equal(camp.initialRemaining, 3);
});

test("worker updates and wake snapshots reconcile older camp order revisions", () => {
  assert.match(source, /update\.state\?\.campOrderRevision \?\? 0/);
  assert.match(source, /if \(staleCampOrder && npc\.alive\) applyBanditCampOrder/);
  assert.match(source, /if \(npc\.campPendingOrder && npc\.alive\) \{\s*applyBanditCampOrder/);
});
