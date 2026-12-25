import { areAlliedFactions } from "./faction-relationships.js";

export function hasNearbyCastleEnemy(combatants, x, z, radius, faction, getFaction) {
  const radiusSquared = radius * radius;
  for (const npc of combatants) {
    if (
      !npc.alive ||
      (npc.role !== "soldier" && npc.role !== "bandit") ||
      !(npc.weaponType >= 0)
    ) continue;
    const enemyFaction = getFaction(npc);
    if (enemyFaction === "civilian" || areAlliedFactions(enemyFaction, faction)) continue;
    const dx = npc.x - x;
    const dz = npc.z - z;
    if (dx * dx + dz * dz <= radiusSquared) return true;
  }
  return false;
}

