import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { findSpecialistRespawnPosition, scheduleSpecialistRespawn } from "../src/entities/specialist-respawn.js";

test("only dead specialist professions are scheduled five minutes after death", () => {
  for (const profession of ["artisan", "chef"]) {
    const npc = { role: "civilian", profession };
    scheduleSpecialistRespawn(npc, 12);
    assert.equal(npc.specialistRespawnAt, 312);
  }
  const citizen = { role: "civilian", profession: "citizen" };
  scheduleSpecialistRespawn(citizen, 12);
  assert.equal(citizen.specialistRespawnAt, undefined);
});

test("specialist respawn searches walkable positions in front of the hall", () => {
  const point = findSpecialistRespawnPosition(0, 15, (x, z) => x === 1 && z === 13);
  assert.deepEqual(point, { x: 1, z: 13 });
  assert.equal(findSpecialistRespawnPosition(0, 15, () => false), null);
});

test("specialists revive after five minutes using their original slot and profession", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(source.indexOf("function updateSpecialistRespawns("), source.indexOf("function pauseGame("));
  for (const profession of ["artisan", "chef"]) {
    const npc = {
      index: 3, generation: 2, role: "civilian", profession, alive: false,
      scale: 0, x: 20, z: 20, corpseTimer: 0, recycleReady: true,
      specialistRespawnAt: 300, navPath: [],
    };
    const initial = { index: 3, role: "civilian", profession, alive: true, health: 100, scale: 1, recyclePinned: true };
    const messages = [];
    const context = {
      npc, specialistRespawnStates: [{ npc, initial }],
      scheduleSpecialistRespawn, findSpecialistRespawnPosition,
      isExpiredNPCCorpse: (candidate) => !candidate.alive && candidate.scale === 0,
      hasNPCSlotProjectiles: () => false, arrowProjectileSlots: [], gateRockSlots: [],
      castleCenter: { x: 0 }, castleNorthZ: 15,
      getSurfaceHeight: () => 0, isNPCSpawnPositionWalkable: () => true,
      player: { position: { x: 20, z: 20 } }, playerCollisionRadius: 0.5, npcCollisionRadius: 0.3,
      npcCollisionGrid: { remove() {} }, invalidateNPCPathRequest() {}, resetNPCStuckTracking() {},
      isPositionWithinNPCViewDistance: () => false,
      npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
      addNPCToCollisionGrid() {}, refreshCombatantCaches() {}, updateNPCPopulationLabels() {},
      registerOffscreenNPCSimulation: (candidate) => messages.push({ type: "sleep", index: candidate.index }),
      console,
    };
    runInNewContext(`${code}\nthis.update = updateSpecialistRespawns;`, context);
    context.update(299);
    assert.equal(npc.alive, false);
    context.update(300);
    assert.equal(npc.alive, true);
    assert.equal(npc.profession, profession);
    assert.equal(npc.generation, 3);
    assert.equal(npc.z, 13);
    assert.equal(npc.aiState, "wander");
    assert.equal(messages[0].type, "activate-slot");
    assert.equal(messages[1].type, "sleep");
  }
});
