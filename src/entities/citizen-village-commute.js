export function isCitizenEnteringVillageHouse(npc, entryX, entryZ) {
  if (
    npc.commutePhase === "village" &&
    Math.hypot(npc.x - entryX, npc.z - entryZ) <= 0.8
  ) {
    npc.commutePhase = "enter-house";
  }
  return npc.commutePhase === "enter-house";
}

export function isVillageHousePosition(x, z, workPoints, padding = 0) {
  for (const point of workPoints) {
    const deltaX = x - point.x;
    const deltaZ = z - point.z;
    const cosine = Math.cos(point.rotationY ?? 0);
    const sine = Math.sin(point.rotationY ?? 0);
    const localX = cosine * deltaX - sine * deltaZ;
    const localZ = sine * deltaX + cosine * deltaZ;
    const scale = point.scale ?? 1;
    if (
      Math.abs(localX) <= (point.width ?? 7.4) * scale / 2 + padding &&
      Math.abs(localZ) <= (point.depth ?? 6.3) * scale / 2 + padding
    ) {
      return true;
    }
  }
  return false;
}
