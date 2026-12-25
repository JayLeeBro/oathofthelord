import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { findSpecialistRespawnPosition, getSpecialistDeathMessage, scheduleSpecialistRespawn } from "../src/entities/specialist-respawn.js";
import { RECRUITMENT_OFFICER_RESPAWN_SECONDS } from "../src/entities/recruitment-officer.js";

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

test("specialist deaths notify once per life on the main thread and worker handoff", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  function extract(name, nextName) {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf(`\nfunction ${nextName}(`, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  }
  for (const offscreen of [false, true]) {
    for (const profession of ["artisan", "chef", "recruiter", "citizen"]) {
      const npc = {
        role: profession === "recruiter" ? "soldier" : "civilian",
        profession, alive: true, health: 1, index: 1, navPath: [],
      };
      const messages = [];
      const context = {
        npc,
        state: { alive: false },
        getSpecialistDeathMessage,
        scheduleSpecialistRespawn,
        RECRUITMENT_OFFICER_RESPAWN_SECONDS,
        recruitmentRespawnState: { remaining: 12, inBattle: true },
        recruitmentRespawnLastTime: null,
        document: { hidden: false },
        performance: { now: () => 12000 },
        toastController: { enqueue: (message) => messages.push(message) },
        getNPCDefense: () => 0,
        random: () => 0.5,
        corpseLifetime: 10,
        gateCloserIndex: -1,
        isCastleAttacker: () => false,
        startCitizenRefugeAfterHit() {},
        updateNPCPopulationLabels() {},
        checkTerritoryDefeat() {},
        setNPCThought() {},
        enforceSceneCorpseLimit() {},
        syncOffscreenNPCWorld() {},
      };
      runInNewContext(
        `${extract("applyNPCDamage", "updateNPCProjectiles")}\n` +
        `${extract("applyNPCOffscreenState", "findNearbyWalkableMealExitPosition")}\n` +
        "this.damage = applyNPCDamage; this.applyState = applyNPCOffscreenState;",
        context,
      );
      const kill = () => offscreen
        ? context.applyState(npc, context.state)
        : context.damage(null, npc, 5, false);
      kill();
      kill();
      if (profession === "citizen") {
        assert.deepEqual(messages, []);
        continue;
      }
      assert.equal(messages.length, 1, `${profession} offscreen=${offscreen}`);
      assert.match(messages[0], /5 分鐘/);
      if (profession === "recruiter") {
        assert.match(messages[0], /無戰鬥/);
        assert.equal(context.recruitmentRespawnState.remaining, 300);
        assert.equal(context.recruitmentRespawnState.inBattle, false);
        assert.equal(context.recruitmentRespawnLastTime, 12000);
      } else {
        assert.equal(npc.specialistRespawnAt, 312);
      }
      npc.alive = true;
      npc.health = 1;
      kill();
      assert.equal(messages.length, 2, `${profession} can notify after respawning`);
    }
  }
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
