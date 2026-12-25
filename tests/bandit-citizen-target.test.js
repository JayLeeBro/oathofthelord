import test from "node:test";
import assert from "node:assert/strict";
import { isBanditCitizenTarget } from "../src/entities/bandit-citizen-target.js";

test("hostile bandits target living citizens regardless of camp order or location", () => {
  const raider = {
    role: "bandit", banditCampId: 0, banditCampMode: "village-raid",
    campRaidVillageX: 0, campRaidVillageZ: -175,
  };
  const villager = { role: "civilian", alive: true, x: 10, z: -175 };
  for (const mode of ["village-raid", "camp", "return", "castle-raid", null]) {
    assert.equal(isBanditCitizenTarget({ ...raider, banditCampMode: mode }, { ...villager, x: 1000 }), true);
  }
  const nomad = {
    role: "bandit",
    faction: "nomad-bandit",
    nomadInvasionBatchId: 1,
    nomadInvasionMode: "travel",
  };
  for (const mode of ["travel", "wait", "raid", null]) {
    assert.equal(isBanditCitizenTarget({ ...nomad, nomadInvasionMode: mode }, villager), true);
  }
  assert.equal(isBanditCitizenTarget({ ...raider, role: "soldier" }, villager), false);
  assert.equal(isBanditCitizenTarget({ ...raider, faction: "lord" }, villager), false);
  assert.equal(isBanditCitizenTarget({ ...raider, occupationGarrison: true }, villager), false);
  assert.equal(isBanditCitizenTarget(raider, { ...villager, alive: false }), false);
  assert.equal(isBanditCitizenTarget(raider, { ...villager, role: "soldier" }), false);
});
