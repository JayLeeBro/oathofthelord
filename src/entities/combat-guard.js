export const NPC_GUARD_CHANCE = 0.55;
export const NPC_GUARD_DURATION = 0.8;

export function isGuardThreatInFront(defender, sourceX, sourceZ) {
  const dx = sourceX - defender.x;
  const dz = sourceZ - defender.z;
  return dx * -Math.sin(defender.heading) + dz * -Math.cos(defender.heading) >= 0;
}

export function canNPCGuard(defender, sourceX, sourceZ, ranged) {
  return Boolean(
    defender.alive &&
    (defender.role === "soldier" || defender.role === "bandit") &&
    (defender.weaponType === 0 || defender.weaponType === 1) &&
    (!ranged || (defender.weaponType === 0 && defender.carriesShield)) &&
    isGuardThreatInFront(defender, sourceX, sourceZ)
  );
}

export function beginNPCGuard(defender, duration = NPC_GUARD_DURATION) {
  defender.guardTimer = duration;
  defender.attackTimer = 0;
  defender.attackResolved = true;
  defender.attackTargetIndex = -1;
  if ("action" in defender) defender.action = null;
  if ("structureAction" in defender) defender.structureAction = null;
  if (defender.worldAction?.type === "gate-rock") defender.worldAction = null;
}

export function tryNPCGuard(defender, sourceX, sourceZ, ranged, randomValue) {
  if (!canNPCGuard(defender, sourceX, sourceZ, ranged) || randomValue >= NPC_GUARD_CHANCE) {
    return false;
  }
  beginNPCGuard(defender);
  return true;
}
