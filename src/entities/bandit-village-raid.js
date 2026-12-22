const VILLAGE_THREAT_RADIUS_SQUARED = 60 * 60;
const WANDER_ARRIVAL_RADIUS = 2;

export function hasBanditNearVillage(npcs, villagePoints) {
  for (const npc of npcs) {
    if (!npc.alive || npc.role !== "bandit" ||
        (npc.faction != null && npc.faction !== "bandit")) continue;
    for (const point of villagePoints) {
      const dx = npc.x - point.x;
      const dz = npc.z - point.z;
      if (dx * dx + dz * dz <= VILLAGE_THREAT_RADIUS_SQUARED) return true;
    }
  }
  return false;
}

export function updateBanditVillageRaidGoal(npc, villagePoints) {
  const centerX = npc.campRaidVillageX;
  const centerZ = npc.campRaidVillageZ;
  if (!Number.isFinite(centerX) || !Number.isFinite(centerZ)) {
    throw new Error("Bandit village raid requires a finite destination.");
  }
  const wandering = Number.isSafeInteger(npc.villageRaidWanderStep);
  const goalX = wandering ? npc.villageRaidWanderX : centerX;
  const goalZ = wandering ? npc.villageRaidWanderZ : centerZ;
  if (!Number.isFinite(goalX) || !Number.isFinite(goalZ)) {
    throw new Error("Bandit village wander state requires a finite destination.");
  }
  if (Math.hypot(npc.x - goalX, npc.z - goalZ) > WANDER_ARRIVAL_RADIUS) {
    return;
  }
  if (!Array.isArray(villagePoints) || villagePoints.length === 0) {
    throw new Error("Bandit village wandering requires village work points.");
  }
  const previousStep = wandering ? npc.villageRaidWanderStep : -1;
  for (let offset = 1; offset <= villagePoints.length; offset += 1) {
    const step = previousStep + offset;
    const point = villagePoints[(Math.abs(npc.index) + step) % villagePoints.length];
    if (!Number.isFinite(point.z)) {
      throw new Error("Bandit village wandering requires finite work points.");
    }
    if (Math.abs(point.z - npc.z) <= WANDER_ARRIVAL_RADIUS * 2) continue;
    npc.villageRaidWanderStep = step;
    npc.villageRaidWanderX = centerX;
    npc.villageRaidWanderZ = point.z;
    return;
  }
  throw new Error("Bandit village wandering requires distinct work points.");
}
