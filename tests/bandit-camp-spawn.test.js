import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { BANDIT_CAMP_SEATS } from "../src/core/bandit-camp-layout.js";
import {
  advanceBanditCampReplenishment,
  completeBanditCampReplenishment,
  createBanditCampReplenishment,
} from "../src/entities/bandit-camp-replenishment.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);
const start = source.indexOf("function initializeBanditCampMembers(");
const end = source.indexOf("\nfunction processFactionExpeditionInitialization(", start);
assert.ok(start >= 0 && end > start);
const initializer = source.slice(start, end);

test("camp population is spawned incrementally and handed to the worker", () => {
  const camp = {
    id: 0, x: 100, z: 200, initialRemaining: 3, spawnRetry: 0, members: [],
  };
  const registered = [];
  const context = {
    banditCamps: [camp],
    BANDIT_CAMP_SEATS,
    npcOffscreenWorker: {},
    getTerrainHeight: () => -16,
    isNPCSpawnPositionWalkable: () => true,
    spawnFactionNPC(_role, x, z, options) {
      assert.equal(options.renderActive, false);
      assert.equal(options.banditCamp, true);
      return { index: registered.length, generation: 1, x, z };
    },
    registerOffscreenNPCSimulation(actor) {
      registered.push(actor);
    },
    Math,
    console,
  };
  runInNewContext(`${initializer}\nthis.initialize = initializeBanditCampMembers;`, context);
  context.initialize(0.5);
  assert.equal(registered.length, 1);
  context.initialize(0.5);
  context.initialize(0.5);
  assert.equal(registered.length, 3);
  assert.equal(camp.initialRemaining, 0);
  assert.equal(camp.hasSpawnedMembers, true);
  assert.equal(camp.members.length, 3);
  for (const [index, actor] of registered.entries()) {
    assert.equal(actor.banditCampId, camp.id);
    assert.equal(actor.banditCampMode, "camp");
    assert.equal(actor.campSlot, index);
    assert.equal(actor.enteredCity, false);
    assert.ok(Math.hypot(actor.x - camp.x, actor.z - camp.z) <= 6.4);
  }
});

test("camp spawning reports a missing worker without spawning main-thread-only NPCs", () => {
  const camp = {
    id: 0, x: 100, z: 200, initialRemaining: 3, spawnRetry: 0, members: [],
  };
  const errors = [];
  const context = {
    banditCamps: [camp],
    npcOffscreenWorker: null,
    console: { error: (message) => errors.push(message) },
    Math,
  };
  runInNewContext(`${initializer}\nthis.initialize = initializeBanditCampMembers;`, context);
  context.initialize(0.5);
  assert.equal(camp.initialRemaining, 3);
  assert.equal(camp.spawnRetry, 10);
  assert.equal(errors.length, 1);
});

test("a replacement registers one camp and synchronizes its obstacles and rain mask", () => {
  const codeStart = source.indexOf("function updateBanditCampReplenishment(");
  const codeEnd = source.indexOf("\nfunction applyBanditCampOrder(", codeStart);
  assert.ok(codeStart >= 0 && codeEnd > codeStart);
  const box = { sceneObjectId: "bandit-camp-8" };
  const camps = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const messages = [];
  let weatherUpdates = 0;
  const context = {
    advanceBanditCampReplenishment, completeBanditCampReplenishment,
    banditCampReplenishment: createBanditCampReplenishment(),
    banditCamps: camps, banditCampPlacementAttempts: 0,
    banditCampWorkerMissingReported: false, cachedLineOfSightBoxes: [],
    navMeshObstacleBoxes: [], playerLimit: 1000,
    player: { position: { x: 0, y: 0, z: 0 } },
    npcViewDistance: 300, illuminatedVisibilityRange: 80,
    banditCampCastles: [], villageWorkPoints: [], courtyardStructureCollisionBoxes: [],
    npcCrowd: [], onRoad: () => false, getTerrainHeight: () => 0,
    blocksRangedLineOfSight: () => true,
    findBanditCampLocation(options, existing, attempts) {
      assert.equal(options.viewer, context.player.position);
      assert.equal(options.viewDistance, 300);
      assert.equal(existing, camps);
      assert.equal(attempts, 4);
      return { x: 500, y: 0, z: 500 };
    },
    registerBanditCamp: (location) => ({ id: 8, ...location, collisionBoxes: [box] }),
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    rainWeather: { invalidateRainOccluders: () => { weatherUpdates += 1; } },
    Math: Object.assign(Object.create(Math), { random: () => 0 }), console,
  };
  runInNewContext(`${source.slice(codeStart, codeEnd)}\nthis.update = updateBanditCampReplenishment;`, context);
  context.update(329.5);
  assert.equal(camps.length, 3);
  context.update(0.5);
  assert.equal(camps.length, 4);
  assert.equal(camps[3].id, 8);
  assert.equal(context.navMeshObstacleBoxes[0], box);
  assert.equal(context.cachedLineOfSightBoxes, null);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "add-scene-obstacle");
  assert.equal(messages[0].boxes[0], box);
  assert.equal(messages[0].lineOfSightBoxes[0], box);
  assert.equal(weatherUpdates, 1);
  context.update(329.5);
  assert.equal(camps.length, 4);
});
