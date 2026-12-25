import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  hasLivingVillageCivilian,
  hasBanditAttackingCitizen,
  hasBanditNearVillage,
  isBanditVillageHuntTarget,
  isWithinVillageRaidArea,
  VILLAGE_RAID_RADIUS,
  updateBanditVillageRaidGoal,
} from "../src/entities/bandit-village-raid.js";
import { isBanditCitizenTarget } from "../src/entities/bandit-citizen-target.js";

const village = [{ x: -12, z: -160 }, { x: 12, z: -190 }];

test("village raid area uses a 60-unit horizontal radius", () => {
  const singlePointVillage = [{ x: 0, z: 0 }];
  assert.equal(isWithinVillageRaidArea({ x: 60, z: 0 }, singlePointVillage), true);
  assert.equal(isWithinVillageRaidArea({ x: 60.01, z: 0 }, singlePointVillage), false);
});

test("village civilian detection includes the 20-unit nearby area and its boundary", () => {
  const singlePointVillage = [{ x: 0, z: 0 }];
  const civilian = { role: "civilian", alive: true, x: 0, z: 0 };

  assert.equal(hasLivingVillageCivilian([], singlePointVillage), false);
  assert.equal(hasLivingVillageCivilian([civilian], singlePointVillage), true);
  civilian.alive = false;
  assert.equal(hasLivingVillageCivilian([civilian], singlePointVillage), false);
  civilian.alive = true;
  civilian.x = 60.01;
  assert.equal(hasLivingVillageCivilian([civilian], singlePointVillage), true);
  civilian.x = 80;
  assert.equal(hasLivingVillageCivilian([civilian], singlePointVillage), true);
  civilian.x = 80.01;
  assert.equal(hasLivingVillageCivilian([civilian], singlePointVillage), false);
});

test("village hunters keep pursuing fleeing citizens until siege begins", () => {
  const bandit = {
    role: "bandit", faction: "nomad-bandit", x: -12, z: -160,
    villageHuntActive: true,
  };
  const citizen = { role: "civilian", alive: true, x: -12, z: -90 };
  assert.equal(isBanditVillageHuntTarget(bandit, citizen, village), true);
  bandit.targetCastleId = "central";
  assert.equal(isBanditVillageHuntTarget(bandit, citizen, village), false);
  bandit.targetCastleId = null;
  bandit.occupationGarrison = true;
  assert.equal(isBanditVillageHuntTarget(bandit, citizen, village), false);
});

test("main-thread village hunters select distant civilians but engage nearby enemy soldiers", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("function findVisibleArmedEnemy(");
  const end = source.indexOf("\nfunction isExteriorGroundCombatant(", start);
  assert.ok(start >= 0 && end > start);
  const candidates = [];
  const context = {
    isArmedNPC: () => true,
    isBanditCitizenTarget,
    VILLAGE_RAID_RADIUS,
    hasLivingVillageCivilian,
    isWithinVillageRaidArea,
    isBanditVillageHuntTarget,
    villageWorkPoints: village,
    npcCrowd: candidates,
    outlyingCastlesById: new Map(),
    canNPCFightTarget: () => true,
    isExteriorGroundCombatant: () => true,
    isValidOutlyingWallTarget: () => true,
    isPhysicallyInsideOutlyingCastle: () => false,
    getNPCTargetVisionRange: () => 28,
    hasRangedLineOfSight: () => true,
    forEachNearbyNPC: (_x, _z, range, visit) => {
      assert.equal(range, 120);
      for (const candidate of candidates) visit(candidate);
    },
    illuminatedVisibilityRange: 0,
    gameStarted: false,
  };
  runInNewContext(
    `${source.slice(start, end)}\nthis.findTarget = findVisibleArmedEnemy;`,
    context,
  );
  const bandit = {
    index: 0, role: "bandit", faction: "bandit", x: -12, z: -160,
    groundY: 0, weaponType: 0,
  };
  const citizen = {
    index: 2, role: "civilian", faction: "civilian", alive: true,
    x: -12, z: -110, groundY: 0,
  };
  candidates.push(citizen);
  assert.strictEqual(context.findTarget(bandit, 28), citizen);
  assert.equal(bandit.villageHuntActive, true);

  const enemySoldier = {
    index: 3, role: "soldier", faction: "lord", alive: true,
    x: -12, z: -138, groundY: 0,
  };
  candidates.push(enemySoldier);
  assert.strictEqual(context.findTarget(bandit, 28), enemySoldier);

  candidates.length = 0;
  context.villageWorkPoints = [{ x: 0, z: 0 }];
  context.forEachNearbyNPC = (_x, _z, range, visit) => {
    assert.equal(range, 28);
    for (const candidate of candidates) visit(candidate);
  };
  bandit.x = 59;
  bandit.z = 0;
  const outsideCitizen = {
    index: 4, role: "civilian", faction: "civilian", alive: true,
    x: 61, z: 0, groundY: 0,
  };
  candidates.push(outsideCitizen);
  context.forEachNearbyNPC = (_x, _z, range, visit) => {
    assert.equal(range, 120);
    for (const candidate of candidates) visit(candidate);
  };
  assert.strictEqual(context.findTarget(bandit, 28), outsideCitizen);
  assert.equal(bandit.villageHuntActive, true);
  outsideCitizen.x = 81;
  context.forEachNearbyNPC = (_x, _z, range, visit) => {
    assert.equal(range, 28);
    for (const candidate of candidates) visit(candidate);
  };
  assert.equal(context.findTarget(bandit, 28), null);
  assert.equal(bandit.villageHuntActive, false);

  candidates.push({
    index: 5, role: "soldier", faction: "lord", alive: true,
    x: 58, z: 0, groundY: 0,
  });
  assert.equal(context.findTarget(bandit, 28).index, 5);
});

test("village threat detection includes living nearby bandits in either simulation tier", () => {
  const bandit = { role: "bandit", faction: "bandit", alive: true, x: -72, z: -160, renderActive: false };
  assert.equal(hasBanditNearVillage([bandit], village), true);
  bandit.renderActive = true;
  assert.equal(hasBanditNearVillage([bandit], village), true);
  bandit.x = -72.01;
  assert.equal(hasBanditNearVillage([bandit], village), false);
  bandit.x = -12;
  bandit.alive = false;
  assert.equal(hasBanditNearVillage([bandit], village), false);
  bandit.alive = true;
  bandit.faction = "lord";
  assert.equal(hasBanditNearVillage([bandit], village), false);
});

test("village threat detection includes invading nomads only during their village raid", () => {
  const nomad = {
    role: "bandit",
    faction: "nomad-bandit",
    nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel",
    alive: true,
    x: -12,
    z: -160,
  };
  assert.equal(hasBanditNearVillage([nomad], village), false);
  nomad.nomadInvasionMode = "raid";
  assert.equal(hasBanditNearVillage([nomad], village), true);
  nomad.nomadInvasionBatchId = -1;
  assert.equal(hasBanditNearVillage([nomad], village), false);
});

test("village attack detection requires the targeted citizen to be in the village", () => {
  const bandit = {
    role: "bandit", faction: "bandit", alive: true,
    aiState: "engage", targetIndex: 1, attackTargetIndex: -1,
  };
  const citizen = { role: "civilian", alive: true, x: 500, z: 500 };

  assert.equal(hasBanditAttackingCitizen([bandit, citizen], village), false);
  citizen.x = -12;
  citizen.z = -160;
  assert.equal(hasBanditAttackingCitizen([bandit, citizen], village), true);
});

test("village warning appears once per continuous threat and re-arms after it clears", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("function updateVillageRefugeWorldState(");
  const end = source.indexOf("  if (!isCentralRefugeeOutside(", start);
  assert.ok(start >= 0 && end > start);
  const messages = [];
  const bandit = { role: "bandit", faction: "bandit", alive: true, x: -12, z: -160 };
  const context = {
    villageRefugeThreatScanElapsed: 0, villageBanditAlertActive: false,
    villageBanditAttackAlertActive: false,
    gameStarted: true, banditCamps: [], npcCrowd: [bandit],
    villageWorkPoints: village, updateCastleThreatStates() {},
    hasCentralRefugeDanger: () => false,
    getNPCFaction: (npc) => npc.faction,
    wallEdge: 30,
    nomadInvasionSchedule: { batches: [] },
    hasBanditAttackingCitizen, hasBanditNearVillage,
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${source.slice(start, end)} }\nthis.update = updateVillageRefugeWorldState;`, context);
  context.update(0.25);
  context.update(0.25);
  assert.deepEqual(messages, ["村莊遭到襲擊！請領主保護人民"]);
  bandit.alive = false;
  context.update(0.25);
  bandit.alive = true;
  context.update(0.25);
  assert.equal(messages.length, 2);
});

test("village attack warning fires when a bandit starts targeting a citizen", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("function updateVillageRefugeWorldState(");
  const end = source.indexOf("  if (!isCentralRefugeeOutside(", start);
  assert.ok(start >= 0 && end > start);
  const messages = [];
  const bandit = {
    role: "bandit", faction: "bandit", alive: true, x: -12, z: -160,
    aiState: "wander", targetIndex: -1, attackTargetIndex: -1,
  };
  const citizen = { role: "civilian", alive: true, x: -12, z: -160 };
  const context = {
    villageRefugeThreatScanElapsed: 0,
    villageBanditAlertActive: false,
    villageBanditAttackAlertActive: false,
    gameStarted: true,
    banditCamps: [],
    npcCrowd: [bandit, citizen],
    villageWorkPoints: village,
    updateCastleThreatStates() {},
    hasCentralRefugeDanger: () => false,
    getNPCFaction: (npc) => npc.faction,
    wallEdge: 30,
    nomadInvasionSchedule: { batches: [] },
    hasBanditAttackingCitizen,
    hasBanditNearVillage,
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${source.slice(start, end)} }\nthis.update = updateVillageRefugeWorldState;`, context);
  context.update(0.25);
  assert.equal(messages.length, 1);
  bandit.aiState = "engage";
  bandit.targetIndex = 1;
  context.update(0.25);
  context.update(0.25);
  assert.equal(messages.length, 2);
  bandit.aiState = "wander";
  bandit.targetIndex = -1;
  context.update(0.25);
  citizen.x = 500;
  citizen.z = 500;
  bandit.aiState = "engage";
  bandit.targetIndex = 1;
  context.update(0.25);
  assert.equal(messages.length, 2);
  citizen.x = -12;
  citizen.z = -160;
  context.update(0.25);
  assert.equal(messages.length, 3);
});

test("raiders reach the village before choosing and continuing distinct village routes", () => {
  const npc = { index: 0, x: 50, z: -175, campRaidVillageX: 0, campRaidVillageZ: -175 };
  updateBanditVillageRaidGoal(npc, village);
  assert.equal(npc.villageRaidWanderStep, undefined);
  npc.x = 0;
  updateBanditVillageRaidGoal(npc, village);
  assert.equal(npc.villageRaidWanderZ, -160);
  const firstStep = npc.villageRaidWanderStep;
  updateBanditVillageRaidGoal(npc, village);
  assert.equal(npc.villageRaidWanderStep, firstStep);
  npc.z = npc.villageRaidWanderZ;
  updateBanditVillageRaidGoal(npc, village);
  assert.equal(npc.villageRaidWanderZ, -190);
  assert.ok(npc.villageRaidWanderStep > firstStep);
});
