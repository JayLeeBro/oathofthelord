import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { hasBanditNearVillage, updateBanditVillageRaidGoal } from "../src/entities/bandit-village-raid.js";

const village = [{ x: -12, z: -160 }, { x: 12, z: -190 }];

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
    gameStarted: true, banditCamps: [], npcCrowd: [bandit],
    villageWorkPoints: village, updateCastleThreatStates() {},
    hasBanditNearVillage, showToast: (message) => messages.push(message),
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
