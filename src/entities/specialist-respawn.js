export function scheduleSpecialistRespawn(npc, now) {
  if (npc.role !== "civilian" ||
      (npc.profession !== "artisan" && npc.profession !== "chef")) return;
  npc.specialistRespawnAt = now + 300;
}

export function findSpecialistRespawnPosition(centerX, frontZ, isWalkable) {
  for (let distance = 2; distance <= 10; distance += 1) {
    for (let offset = 0; offset <= 5; offset += 1) {
      for (let side = -1; side <= 1; side += 2) {
        if (offset === 0 && side === 1) continue;
        const x = centerX + offset * side;
        const z = frontZ - distance;
        if (isWalkable(x, z)) return { x, z };
      }
    }
  }
  return null;
}
