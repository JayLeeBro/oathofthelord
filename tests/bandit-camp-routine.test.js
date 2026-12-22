import test from "node:test";
import assert from "node:assert/strict";
import { updateBanditCampRoutine } from "../src/entities/bandit-camp-routine.js";
import { BANDIT_CAMP_BENCHES, BANDIT_CAMP_SEATS } from "../src/core/bandit-camp-layout.js";

function npc(seed) {
  return {
    x: 100, z: 200, campX: 100, campZ: 200, campSlot: 1,
    banditCampMode: "camp", campRandomState: seed, campActivity: null,
    goalX: 100, goalZ: 200,
  };
}

const findMealExit = (actor) => ({
  x: actor.x + 1.8,
  z: actor.z,
  groundY: 0,
});

test("camp routines patrol and perform fireside, eating and social actions", () => {
  const activities = new Set();
  for (let seed = 0; seed < 100; seed += 1) {
    const actor = npc(seed * 100000);
    updateBanditCampRoutine(actor, 0.5, findMealExit);
    activities.add(actor.campActivity);
    actor.x = actor.goalX;
    actor.z = actor.goalZ;
    updateBanditCampRoutine(actor, 0.5, findMealExit);
    assert.equal(actor.taskPhase, "act");
    assert.equal(actor.moving, false);
    assert.ok(actor.campTaskTimer > 0);
  }
  assert.deepEqual([...activities].sort(), ["chat", "eat", "patrol", "warm"]);
});

test("a handed-off routine continues with identical timing and decisions", () => {
  const original = npc(12345);
  updateBanditCampRoutine(original, 0.5, findMealExit);
  original.x = original.goalX;
  original.z = original.goalZ;
  updateBanditCampRoutine(original, 0.5, findMealExit);
  const handedOff = { ...original };
  for (let index = 0; index < 100; index += 1) {
    updateBanditCampRoutine(original, 0.5, findMealExit);
    updateBanditCampRoutine(handedOff, 0.5, findMealExit);
  }
  assert.deepEqual(handedOff, original);
});

test("camp routines cannot change a raider's order or state", () => {
  for (const mode of ["village-raid", "return"]) {
    const actor = {
      ...npc(123),
      banditCampMode: mode,
      campActivity: "eat",
      campTaskPhase: "act",
      campTaskTimer: 0.1,
      campGoalX: 104.2,
      campGoalZ: 200,
    };
    const before = { ...actor };
    assert.equal(updateBanditCampRoutine(actor, 0.5, findMealExit), false);
    assert.deepEqual(actor, before);
  }
});

test("an unreachable routine goal is replaced without teleporting the NPC", () => {
  const actor = npc(12);
  updateBanditCampRoutine(actor, 0.5);
  updateBanditCampRoutine(actor, 30);
  assert.equal(actor.x, 100);
  assert.equal(actor.z, 200);
  assert.equal(actor.campTaskPhase, "travel");
  assert.equal(actor.campTaskTimer, 30);
});

test("meal completion exits the seat before continuing to a patrol", () => {
  const actor = {
    ...npc(123), x: 104.2, z: 200, goalX: 104.2, goalZ: 200,
    campActivity: "eat", campTaskPhase: "act", campTaskTimer: 0.1,
    campGoalX: 104.2, campGoalZ: 200,
  };
  updateBanditCampRoutine(actor, 0.5, findMealExit);
  assert.deepEqual([actor.x, actor.z, actor.groundY], [106, 200, 0]);
  assert.equal(actor.campActivity, "patrol");
  assert.equal(actor.campTaskPhase, "travel");
  assert.ok(Math.hypot(actor.campGoalX - actor.campX, actor.campGoalZ - actor.campZ) >= 6);
});

test("meal completion waits and retries when no walkable exit is available", () => {
  const actor = {
    ...npc(123), x: 104.2, z: 200, goalX: 104.2, goalZ: 200,
    campActivity: "eat", campTaskPhase: "act", campTaskTimer: 0.1,
    campGoalX: 104.2, campGoalZ: 200,
  };
  updateBanditCampRoutine(actor, 0.5, () => null);
  assert.equal(actor.campActivity, "eat");
  assert.equal(actor.campTaskPhase, "act");
  assert.equal(actor.campTaskTimer, 0.5);
  assert.deepEqual([actor.x, actor.z], [104.2, 200]);
});

test("fireside activities are followed by a patrol away from the campfire", () => {
  for (const activity of ["eat", "chat", "warm"]) {
    const actor = {
      ...npc(123), x: 104.2, z: 200, goalX: 104.2, goalZ: 200,
      campActivity: activity, campTaskPhase: "act", campTaskTimer: 0.1,
      campGoalX: 104.2, campGoalZ: 200,
    };
    updateBanditCampRoutine(actor, 0.5, findMealExit);
    assert.equal(actor.campActivity, "patrol");
    assert.equal(actor.campTaskPhase, "travel");
    assert.ok(Math.hypot(actor.campGoalX - actor.campX, actor.campGoalZ - actor.campZ) >= 6);
  }
});

test("each camp member approaches a distinct bench seat before eating", () => {
  for (let slot = 0; slot < BANDIT_CAMP_SEATS.length; slot += 1) {
    const actor = { ...npc(40), campSlot: slot };
    updateBanditCampRoutine(actor, 0);
    assert.equal(actor.campActivity, "eat");
    const seat = BANDIT_CAMP_SEATS[slot];
    assert.equal(actor.goalX, actor.campX + seat.approachX);
    assert.equal(actor.goalZ, actor.campZ + seat.approachZ);
    const bench = BANDIT_CAMP_BENCHES.find((candidate) =>
      Math.hypot(seat.x - candidate.x, seat.z - candidate.z) <= 0.7
    );
    assert.ok(bench);
    assert.ok(Math.hypot(seat.x, seat.z) < Math.hypot(bench.x, bench.z));
    actor.x = actor.goalX + 0.5;
    actor.z = actor.goalZ;
    updateBanditCampRoutine(actor, 0);
    assert.equal(actor.campTaskPhase, "travel");
    actor.x = actor.goalX + 0.25;
    updateBanditCampRoutine(actor, 0);
    assert.equal(actor.campTaskPhase, "act");
    assert.equal(actor.heading, Math.atan2(seat.x, seat.z));
  }
  assert.equal(new Set(BANDIT_CAMP_SEATS.map((seat) => `${seat.x},${seat.z}`)).size, 6);
});
