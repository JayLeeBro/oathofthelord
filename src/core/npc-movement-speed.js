import { combat, npcRunStates } from "../config/game-config.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "./horse-movement-speed.js";

const fastWalkStates = new Set(npcRunStates);

export function chooseCivilianFleeMultiplier(randomValue) {
  return combat.runSpeedMultiplier +
    (combat.sprintSpeedMultiplier - combat.runSpeedMultiplier) * randomValue;
}

export function getNPCSpeedMultiplier(npc) {
  if (npc.role === "civilian" && npc.aiState === "flee") {
    return Number.isFinite(npc.fleeSpeedMultiplier)
      ? npc.fleeSpeedMultiplier
      : combat.runSpeedMultiplier;
  }
  if (npc.aiState === "engage" || npc.aiState === "follow-player") {
    return combat.sprintSpeedMultiplier;
  }
  return fastWalkStates.has(npc.aiState) ? combat.runSpeedMultiplier : 1;
}

export function getNPCMovementState(npc) {
  if (
    npc.nomadBandit && npc.mount?.phase === "mounted" &&
    npc.aiState === "engage"
  ) {
    return "walk";
  }
  const multiplier = getNPCSpeedMultiplier(npc);
  if (multiplier > (combat.runSpeedMultiplier + combat.sprintSpeedMultiplier) / 2) {
    return "run";
  }
  return multiplier > 1 ? "fast-walk" : "walk";
}

export function getNPCTravelSpeed(npc, baseSpeed) {
  if (npc.nomadBandit && npc.mount?.phase === "mounted") {
    return getHorseRidingSpeed(PLAYER_RUN_SPEED, getNPCMovementState(npc) === "run");
  }
  return baseSpeed * getNPCSpeedMultiplier(npc);
}
