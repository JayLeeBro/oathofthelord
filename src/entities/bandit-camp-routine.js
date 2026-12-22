import { BANDIT_CAMP_SEATS } from "../core/bandit-camp-layout.js";

function nextRandom(npc) {
  npc.campRandomState = (
    Math.imul(npc.campRandomState >>> 0, 1664525) + 1013904223
  ) >>> 0;
  return npc.campRandomState / 4294967296;
}

function chooseActivity(npc) {
  const roll = Math.floor(nextRandom(npc) * 4);
  const choice = npc.campActivity && npc.campActivity !== "patrol" ? 0 : roll;
  const angle = choice === 0
    ? nextRandom(npc) * Math.PI * 2
    : ((npc.campSlot % 6) / 6) * Math.PI * 2;
  const radius = choice === 0 ? 6 + nextRandom(npc) * 6 : 4.2;
  npc.campActivity =
    choice === 0 ? "patrol" :
      choice === 1 ? "eat" :
        choice === 2 ? "chat" : "warm";
  npc.campGoalX = npc.campX + Math.cos(angle) * radius;
  npc.campGoalZ = npc.campZ + Math.sin(angle) * radius;
  if (npc.campActivity === "eat") {
    const seat = BANDIT_CAMP_SEATS[npc.campSlot % BANDIT_CAMP_SEATS.length];
    npc.campGoalX = npc.campX + seat.approachX;
    npc.campGoalZ = npc.campZ + seat.approachZ;
  }
  npc.campTaskPhase = "travel";
  npc.campTaskTimer = 30;
}

export function updateBanditCampRoutine(npc, delta, findMealExitPosition) {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Bandit camp routine delta must be non-negative and finite.");
  }
  if (npc.banditCampMode !== "camp") return false;
  if (!npc.campActivity) chooseActivity(npc);
  npc.campTaskTimer -= delta;
  if (
    npc.campTaskPhase === "act" &&
    npc.campActivity === "eat" &&
    npc.campTaskTimer <= 0
  ) {
    if (typeof findMealExitPosition !== "function") {
      throw new TypeError("Bandit camp meal exit resolver is required.");
    }
    const exitPosition = findMealExitPosition(npc);
    if (
      !exitPosition ||
      !Number.isFinite(exitPosition.x) ||
      !Number.isFinite(exitPosition.z)
    ) {
      npc.campTaskTimer = 0.5;
      return false;
    }
    npc.x = exitPosition.x;
    npc.z = exitPosition.z;
    if (Number.isFinite(exitPosition.groundY)) {
      npc.groundY = exitPosition.groundY;
    }
  }
  if (npc.campTaskPhase === "travel") {
    const arrivalDistance = npc.campActivity === "eat" ? 0.35 : 0.8;
    if (Math.hypot(npc.x - npc.campGoalX, npc.z - npc.campGoalZ) <= arrivalDistance) {
      npc.campTaskPhase = "act";
      npc.campTaskTimer = npc.campActivity === "patrol"
        ? 1 + nextRandom(npc) * 3
        : 8 + nextRandom(npc) * 12;
    } else if (npc.campTaskTimer <= 0) {
      chooseActivity(npc);
    }
  } else if (npc.campTaskTimer <= 0) {
    chooseActivity(npc);
  }

  const goalChanged =
    npc.goalX !== npc.campGoalX || npc.goalZ !== npc.campGoalZ;
  npc.goalX = npc.campGoalX;
  npc.goalZ = npc.campGoalZ;
  npc.taskPhase = npc.campTaskPhase;
  npc.aiState =
    npc.campActivity === "eat" ? "soldier-eat" :
      npc.campActivity === "chat" ? "socialize" :
        npc.campActivity === "warm" ? "fireside" : "camp-patrol";
  if (npc.campTaskPhase === "act") {
    if (npc.campActivity === "eat") {
      const seat = BANDIT_CAMP_SEATS[npc.campSlot % BANDIT_CAMP_SEATS.length];
      npc.heading = Math.atan2(seat.x, seat.z);
    } else {
      npc.heading = Math.atan2(npc.x - npc.campX, npc.z - npc.campZ);
    }
    npc.moving = false;
    npc.movementState = "idle";
  }
  return goalChanged;
}

