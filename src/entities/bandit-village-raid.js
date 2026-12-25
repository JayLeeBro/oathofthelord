import { isBanditCitizenTarget } from "./bandit-citizen-target.js";

export const VILLAGE_RAID_RADIUS = 60;
const VILLAGE_THREAT_RADIUS_SQUARED = VILLAGE_RAID_RADIUS * VILLAGE_RAID_RADIUS;
const VILLAGE_CIVILIAN_SEARCH_RADIUS = VILLAGE_RAID_RADIUS + 20;
const VILLAGE_CIVILIAN_SEARCH_RADIUS_SQUARED =
  VILLAGE_CIVILIAN_SEARCH_RADIUS * VILLAGE_CIVILIAN_SEARCH_RADIUS;
const WANDER_ARRIVAL_RADIUS = 2;

export function isWithinVillageRaidArea(npc, villagePoints) {
  if (!Array.isArray(villagePoints)) return false;
  for (const point of villagePoints) {
    const dx = npc.x - point.x;
    const dz = npc.z - point.z;
    if (dx * dx + dz * dz <= VILLAGE_THREAT_RADIUS_SQUARED) return true;
  }
  return false;
}

export function hasLivingVillageCivilian(npcs, villagePoints) {
  if (!Array.isArray(npcs) || !Array.isArray(villagePoints)) return false;
  for (const npc of npcs) {
    if (!npc?.alive || npc.role !== "civilian") continue;
    for (const point of villagePoints) {
      const dx = npc.x - point.x;
      const dz = npc.z - point.z;
      if (dx * dx + dz * dz <= VILLAGE_CIVILIAN_SEARCH_RADIUS_SQUARED) return true;
    }
  }
  return false;
}

export function isBanditVillageHuntTarget(attacker, target, villagePoints) {
  return Boolean(
    attacker?.role === "bandit" &&
    !attacker.targetCastleId &&
    (
      attacker.villageHuntActive ||
      isWithinVillageRaidArea(attacker, villagePoints)
    ) &&
    isBanditCitizenTarget(attacker, target)
  );
}

export function hasBanditAttackingCitizen(npcs, villagePoints) {
  for (const npc of npcs) {
    if (!npc.alive || npc.role !== "bandit" || npc.occupationGarrison) continue;
    const targetIndex = npc.attackTargetIndex >= 0
      ? npc.attackTargetIndex
      : npc.aiState === "engage" || npc.combatActive
        ? npc.targetIndex
        : -1;
    if (
      targetIndex >= 0 &&
      isBanditCitizenTarget(npc, npcs[targetIndex]) &&
      isWithinVillageRaidArea(npcs[targetIndex], villagePoints)
    ) {
      return true;
    }
  }
  return false;
}

export function hasBanditNearVillage(npcs, villagePoints) {
  for (const npc of npcs) {
    const nomadRaid = npc.faction === "nomad-bandit" &&
      Number.isInteger(npc.nomadInvasionBatchId) &&
      npc.nomadInvasionBatchId >= 0 &&
      npc.nomadInvasionMode === "raid";
    if (!npc.alive || npc.role !== "bandit" ||
        (!nomadRaid && npc.faction != null && npc.faction !== "bandit")) continue;
    if (isWithinVillageRaidArea(npc, villagePoints)) return true;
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
