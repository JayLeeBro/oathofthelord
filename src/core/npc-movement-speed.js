import { combat, npcRunStates } from "../config/game-config.js";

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
  const multiplier = getNPCSpeedMultiplier(npc);
  if (multiplier > (combat.runSpeedMultiplier + combat.sprintSpeedMultiplier) / 2) {
    return "run";
  }
  return multiplier > 1 ? "fast-walk" : "walk";
}
