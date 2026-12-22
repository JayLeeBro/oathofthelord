import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  advanceCitizenReplenishment,
  completeCitizenReplenishment,
  createCitizenReplenishment,
  findVillageCitizenSpawnPosition,
} from "../src/entities/citizen-replenishment.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");
function getFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end + 2);
}

test("citizen replenishment waits a random 5 to 10 whole minutes for each citizen", () => {
  const state = createCitizenReplenishment();
  assert.equal(advanceCitizenReplenishment(state, 0.5, 19, () => 0), false);
  assert.equal(state.remaining, 300);
  assert.equal(advanceCitizenReplenishment(state, 299, 19, () => 0), false);
  assert.equal(advanceCitizenReplenishment(state, 1, 19, () => 0), true);
  assert.equal(advanceCitizenReplenishment(state, 5, 19, () => 0), true);
  completeCitizenReplenishment(state);
  assert.equal(advanceCitizenReplenishment(state, 0.5, 18, () => 0.999), false);
  assert.equal(state.remaining, 600);
  assert.equal(advanceCitizenReplenishment(state, 600, 18, () => 0), true);
});

test("reaching the cap cancels pending replenishment and a later shortage starts a new timer", () => {
  const state = createCitizenReplenishment();
  advanceCitizenReplenishment(state, 0, 19, () => 0);
  assert.equal(advanceCitizenReplenishment(state, 300, 20, () => 0), false);
  assert.equal(state.remaining, null);
  assert.equal(advanceCitizenReplenishment(state, 1, 19, () => 0.5), false);
  assert.equal(state.remaining, 480);
});

test("village spawn searches only around village work points and rejects blocked positions", () => {
  const points = [{ x: -12, z: -162 }, { x: 12, z: -155 }];
  const seen = [];
  const position = findVillageCitizenSpawnPosition(points, () => 0, (candidate) => {
    seen.push(candidate);
    return seen.length === 2;
  });
  assert.equal(position.workPointIndex, 1);
  assert.equal(position.x, 16.5);
  assert.equal(position.z, -155);
  assert.equal(seen.length, 2);
  assert.equal(findVillageCitizenSpawnPosition(points, () => 0, () => false), null);
  assert.equal(findVillageCitizenSpawnPosition([], () => 0, () => true), null);
});

test("replenishment excludes specialists and retries a failed offscreen spawn", () => {
  const state = createCitizenReplenishment();
  const spawned = { x: 5, z: 6, groundY: 0, scale: 1 };
  const registrations = [];
  const warnings = [];
  let canSpawn = false;
  const citizens = Array.from({ length: 19 }, () => ({
    alive: true, role: "civilian", profession: "citizen",
  }));
  citizens.push(
    { alive: true, role: "civilian", profession: "artisan" },
    { alive: true, role: "civilian", profession: "chef" },
    { alive: false, role: "civilian", profession: "citizen" },
  );
  const context = {
    citizenNPCs: citizens, citizenReplenishment: state,
    citizenSpawnRetryRemaining: 0, citizenSpawnWarning: false,
    advanceCitizenReplenishment, completeCitizenReplenishment, random: () => 0,
    player: { position: { x: 0, z: 0 } }, villageWorkPoints: [{}],
    playerCollisionRadius: 0.5, npcCollisionRadius: 0.5,
    findVillageCitizenSpawnPosition: (_points, _random, isWalkable) => {
      const point = { x: 5, z: 6, workPointIndex: 2 };
      return canSpawn && isWalkable(point) ? point : null;
    },
    getSurfaceHeight: () => 0,
    isPhysicallyInsideCity: () => false,
    isNPCSpawnPositionWalkable: () => true,
    isNPCNavigationPositionWalkable: () => true,
    spawnFactionNPC: (role, x, z, options) => {
      assert.equal(role, "civilian");
      assert.equal(options.defender, true);
      assert.equal(options.ensureCapacity, true);
      assert.equal(options.aiState, "village-wander");
      assert.equal(options.enteredCity, false);
      assert.equal(options.refugeCastleId, "central");
      assert.equal(options.villageWorkPointIndex, 2);
      assert.equal(x, 5);
      assert.equal(z, 6);
      citizens.push({ ...spawned, alive: true, role, profession: "citizen" });
      return spawned;
    },
    isPositionWithinNPCViewDistance: () => false,
    registerOffscreenNPCSimulation: (npc) => registrations.push(npc),
    console: { warn: (...args) => warnings.push(args) },
  };
  runInNewContext(`${getFunction("updateCitizenReplenishment")}\nthis.update = updateCitizenReplenishment;`, context);
  context.update(0.5);
  assert.equal(state.remaining, 300);
  context.update(300);
  assert.equal(state.remaining, 0);
  assert.equal(warnings.length, 1);
  canSpawn = true;
  context.update(4);
  assert.equal(registrations.length, 0);
  context.update(1);
  assert.equal(registrations[0], spawned);
  assert.equal(spawned.renderActive, false);
  assert.equal(state.remaining, null);
  context.update(600);
  assert.equal(registrations.length, 1);
});

test("civilian spawning reuses an armed slot without requiring a weapon", () => {
  const old = {
    index: 0, alive: false, role: "soldier", profession: "citizen",
    weaponIndex: 0, generation: 3, x: 1, z: 2,
  };
  const messages = [];
  const inserted = [];
  class Color {
    setHSL() { return this; }
    clone() { return new Color(); }
    multiplyScalar() { return this; }
  }
  const parts = Object.fromEntries([
    "npcBodies", "npcNecks", "npcHeads", "npcNoses", "npcArms", "npcLegs",
    "npcHands", "npcCitizenHairCaps", "npcCitizenLongHair", "npcCitizenBangs",
    "npcCitizenBeards", "npcCitizenSkirts", "npcCitizenHairSides",
  ].map((name) => [name, { setColorAt() {}, instanceColor: {} }]));
  const context = {
    npcCrowd: [old], soldierNPCs: [old], banditNPCs: [], citizenNPCs: [],
    artisanNPCs: [], chefNPCs: [], npcRetiredIndexScratch: new Set(),
    npcTypedState: { attach() {} }, npcCollisionGrid: { remove() {} },
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    fireSeatPoints: [], gateCloserIndex: -1, crosshairNPCIndex: -1, artisanRepairIndex: -1,
    arrowProjectileSlots: [], gateRockSlots: [], maxNPCCount: 1,
    addNPCToCollisionGrid: (npc) => inserted.push(npc), refreshCombatantCaches() {},
    findReusableNPC: () => old,
    findAvailableWeaponIndex: () => { throw new Error("Civilian must not need a weapon slot"); },
    clearRetiredNPCTargets() {}, clearNPCArmorInstances() {}, tintNPCHelmet() {},
    updateNPCPopulationLabels() {},
    isNPCSpawnPositionWalkable: () => true,
    THREE: { Color }, thirdPersonTestMode: false, castleOwner: "lord",
    wallEdge: 120, wallTopY: 7, villageWorkPoints: [{}, {}],
    random: () => 0, citizenFemaleOutfits: [new Color()],
    skinTones: [new Color()], citizenHairColors: [new Color()],
    getNPCMaxHealth: () => 100, getNPCDefenseBonus: () => 0,
    getNPCFactionArmyLabel: () => "civilian",
    ...parts,
  };
  runInNewContext(`${getFunction("spawnFactionNPC")}\nthis.spawn = spawnFactionNPC;`, context);
  const npc = context.spawn("civilian", 5, 6, {
    defender: true, groundY: 0, lightweightSpawn: true, aiState: "village-wander",
    enteredCity: false, refugeCastleId: "central", villageWorkPointIndex: 1,
  });
  assert.equal(npc, old);
  assert.equal(npc.generation, 4);
  assert.equal(npc.weaponIndex, -1);
  assert.equal(npc.weaponType, -1);
  assert.equal(npc.faction, "civilian");
  assert.equal(npc.aiState, "village-wander");
  assert.equal(npc.enteredCity, false);
  assert.equal(npc.refugeCastleId, "central");
  assert.equal(npc.villageCommuteEnabled, true);
  assert.equal(npc.villageWorkPointIndex, 1);
  assert.equal(npc.villageWanderRemaining, 12);
  assert.equal(context.soldierNPCs.length, 0);
  assert.equal(context.citizenNPCs[0], npc);
  assert.equal(inserted[0], npc);
  assert.equal(messages[0].generation, 4);
  context.findReusableNPC = () => null;
  context.maxNPCCount = 2;
  const added = context.spawn("civilian", 7, 8, {
    defender: true, groundY: 0, lightweightSpawn: true,
  });
  assert.equal(added.index, 1);
  assert.equal(context.citizenNPCs[1], added);
  assert.equal(inserted[1], added);
});
