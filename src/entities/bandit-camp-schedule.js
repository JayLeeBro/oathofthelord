export const BANDIT_CAMP_EVENT = Object.freeze({
  RAID_STARTED: 1,
  RAID_ENDED: 2,
  RETURN_COMPLETED: 4,
  REINFORCEMENT_DUE: 8,
});

function randomUnit(random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Bandit camp random values must be in [0, 1).");
  }
  return value;
}

function nextDelay(random) {
  return 180 + randomUnit(random) * 420;
}

function startVillageRaid(camp, chooseTarget) {
  const target = chooseTarget();
  if (!target || target.kind !== "village") {
    throw new Error("Bandit camp raid requires a village target.");
  }
  camp.target = target;
  camp.phase = "raid";
  camp.raidElapsed = 0;
  return BANDIT_CAMP_EVENT.RAID_STARTED;
}

export function createBanditCampSchedule(random) {
  return {
    desiredMembers: 3 + Math.floor(randomUnit(random) * 4),
    phase: "camp",
    initialRaidPending: true,
    startupRaidPending: false,
    nextRaidCheck: nextDelay(random),
    nextReinforcement: nextDelay(random),
    raidElapsed: 0,
    target: null,
  };
}

export function advanceBanditCampSchedule(camp, delta, status, random, chooseTarget) {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Bandit camp elapsed time must be a non-negative finite number.");
  }
  let events = 0;
  if (status.livingMembers < camp.desiredMembers) {
    camp.nextReinforcement -= delta;
    if (camp.nextReinforcement <= 0) {
      camp.nextReinforcement = nextDelay(random);
      events |= BANDIT_CAMP_EVENT.REINFORCEMENT_DUE;
    }
  }

  if (camp.phase === "camp") {
    if (
      (camp.startupRaidPending || status.villageZoneEntered) &&
      status.initialMembersSpawned &&
      status.livingMembers > 0
    ) {
      camp.nextRaidCheck = nextDelay(random);
      camp.initialRaidPending = false;
      camp.startupRaidPending = false;
      events |= startVillageRaid(camp, chooseTarget);
    } else if (
      !camp.initialRaidPending ||
      (status.initialMembersSpawned && status.livingMembers > 0)
    ) {
      camp.nextRaidCheck -= delta;
      if (camp.nextRaidCheck <= 0) {
        camp.nextRaidCheck = nextDelay(random);
        camp.initialRaidPending = false;
        const chance = 0.1 + randomUnit(random) * 0.4;
        if (status.livingMembers > 0 && randomUnit(random) < chance) {
          events |= startVillageRaid(camp, chooseTarget);
        }
      }
    }
  } else if (camp.phase === "raid") {
    if (camp.target?.kind !== "village") {
      camp.phase = "return";
      events |= BANDIT_CAMP_EVENT.RAID_ENDED;
    } else {
      camp.raidElapsed += delta;
      if (status.livingRaiders === 0) {
        camp.phase = "return";
        events |= BANDIT_CAMP_EVENT.RAID_ENDED;
      }
    }
  } else if (camp.phase === "return") {
    if (status.livingRaiders === 0 || status.allRaidersReturned) {
      camp.phase = "camp";
      camp.target = null;
      events |= BANDIT_CAMP_EVENT.RETURN_COMPLETED;
    }
  } else {
    throw new Error(`Unknown bandit camp phase: ${camp.phase}`);
  }
  return events;
}
