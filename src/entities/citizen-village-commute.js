export function isCitizenEnteringVillageHouse(npc, entryX, entryZ) {
  if (
    npc.commutePhase === "village" &&
    Math.hypot(npc.x - entryX, npc.z - entryZ) <= 0.8
  ) {
    npc.commutePhase = "enter-house";
  }
  return npc.commutePhase === "enter-house";
}
