import test from "node:test";
import assert from "node:assert/strict";
import {
  BANDIT_CAMP_EVENT,
  advanceBanditCampSchedule,
  createBanditCampSchedule,
} from "../src/entities/bandit-camp-schedule.js";

const random = () => 0;
const village = { kind: "village", id: "village" };
const castle = { kind: "castle", id: "central" };
const status = {
  livingMembers: 3,
  initialMembersSpawned: true,
  livingRaiders: 3,
  allRaidersReturned: false,
};

test("the startup camp raids once after its initial members finish spawning", () => {
  const camp = createBanditCampSchedule(random);
  camp.startupRaidPending = true;
  const noRaidRoll = () => 0.99;
  assert.equal(advanceBanditCampSchedule(
    camp, 0, { ...status, initialMembersSpawned: false },
    noRaidRoll, () => village,
  ), 0);
  assert.equal(camp.startupRaidPending, true);
  assert.equal(advanceBanditCampSchedule(
    camp, 0, { ...status, livingMembers: 0 },
    noRaidRoll, () => village,
  ), 0);
  assert.equal(advanceBanditCampSchedule(
    camp, 0, status, noRaidRoll, () => village,
  ), BANDIT_CAMP_EVENT.RAID_STARTED);
  assert.equal(camp.target, village);
  assert.equal(camp.startupRaidPending, false);
  assert.equal(camp.initialRaidPending, false);
  advanceBanditCampSchedule(
    camp, 0, { ...status, livingRaiders: 0 }, noRaidRoll, () => village,
  );
  advanceBanditCampSchedule(
    camp, 0, { ...status, livingRaiders: 0 }, noRaidRoll, () => village,
  );
  assert.equal(camp.phase, "camp");
  assert.equal(advanceBanditCampSchedule(
    camp, 0, status, noRaidRoll, () => village,
  ), 0);
});

test("the first village raid waits for its scheduled check after spawning", () => {
  const camp = createBanditCampSchedule(random);
  assert.equal(
    advanceBanditCampSchedule(
      camp,
      300,
      { ...status, initialMembersSpawned: false },
      random,
      () => village,
    ),
    0,
  );
  assert.equal(camp.phase, "camp");
  assert.equal(camp.initialRaidPending, true);
  assert.equal(camp.nextRaidCheck, 180);
  assert.equal(advanceBanditCampSchedule(camp, 179, status, random, () => village), 0);
  assert.equal(camp.nextRaidCheck, 1);
  assert.equal(advanceBanditCampSchedule(camp, 1, status, random, () => village), BANDIT_CAMP_EVENT.RAID_STARTED);
  assert.equal(camp.initialRaidPending, false);
  assert.equal(advanceBanditCampSchedule(camp, 200, status, random, () => village), 0);
  assert.equal(advanceBanditCampSchedule(camp, 399, status, random, () => village), 0);
  assert.equal(advanceBanditCampSchedule(camp, 1, status, random, () => village), 0);
  assert.equal(camp.raidElapsed, 600);
  assert.equal(camp.phase, "raid");
  assert.equal(
    advanceBanditCampSchedule(camp, 1, { ...status, livingRaiders: 0 }, random, () => village),
    BANDIT_CAMP_EVENT.RAID_ENDED,
  );
  assert.equal(camp.phase, "return");
  assert.equal(advanceBanditCampSchedule(camp, 1, { ...status, allRaidersReturned: true }, random, () => village), BANDIT_CAMP_EVENT.RETURN_COMPLETED);
  assert.equal(camp.phase, "camp");
});

test("new castle targets are rejected and legacy castle raids return immediately", () => {
  const camp = createBanditCampSchedule(random);
  assert.throws(
    () => advanceBanditCampSchedule(camp, 0, status, random, () => castle),
    /requires a village target/,
  );
  assert.equal(camp.phase, "camp");

  camp.phase = "raid";
  camp.target = castle;
  assert.equal(advanceBanditCampSchedule(camp, 0, status, random, () => village), BANDIT_CAMP_EVENT.RAID_ENDED);
  assert.equal(camp.phase, "return");
});

test("failed chance checks do not start raids and dead raiders do not trap the camp", () => {
  const camp = createBanditCampSchedule(random);
  camp.initialRaidPending = false;
  const rolls = [0, 0, 0.5];
  assert.equal(advanceBanditCampSchedule(camp, 180, status, () => rolls.shift(), () => village), 0);
  assert.equal(camp.phase, "camp");
  assert.equal(advanceBanditCampSchedule(camp, 180, status, random, () => village), BANDIT_CAMP_EVENT.RAID_STARTED);
  assert.equal(advanceBanditCampSchedule(camp, 1, { ...status, livingRaiders: 0 }, random, () => village), BANDIT_CAMP_EVENT.RAID_ENDED);
  assert.equal(advanceBanditCampSchedule(camp, 1, { ...status, livingRaiders: 0 }, random, () => village), BANDIT_CAMP_EVENT.RETURN_COMPLETED);
});

test("each raid check samples a probability between ten and fifty percent", () => {
  for (const [chanceSample, roll, starts] of [
    [0, 0.099, true],
    [0, 0.1, false],
    [0.5, 0.299, true],
    [0.5, 0.301, false],
    [0.999999, 0.499, true],
    [0.999999, 0.5, false],
  ]) {
    const camp = createBanditCampSchedule(random);
    camp.initialRaidPending = false;
    const rolls = [0, chanceSample, roll];
    const result = advanceBanditCampSchedule(camp, 180, status, () => rolls.shift(), () => village);
    assert.equal(Boolean(result & BANDIT_CAMP_EVENT.RAID_STARTED), starts);
  }
});

test("missing members trigger independently timed replacements", () => {
  const camp = createBanditCampSchedule(random);
  camp.initialRaidPending = false;
  const noRaid = () => 0.99;
  assert.equal(advanceBanditCampSchedule(camp, 180, { ...status, livingMembers: 2 }, noRaid, () => castle), BANDIT_CAMP_EVENT.REINFORCEMENT_DUE);
  assert.equal(advanceBanditCampSchedule(camp, 100, status, noRaid, () => castle), 0);
  assert.equal(advanceBanditCampSchedule(camp, 595.8, { ...status, livingMembers: 2 }, noRaid, () => castle), BANDIT_CAMP_EVENT.REINFORCEMENT_DUE);
});
