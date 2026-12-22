function distanceSquared(npc, target) {
  const dx = target.x - npc.x;
  const dy = (target.groundY ?? 0) - (npc.groundY ?? 0);
  const dz = target.z - npc.z;
  return dx * dx + dy * dy + dz * dz;
}

export function closerCombatTarget(npc, current, candidate) {
  if (!candidate) return current;
  if (!current || distanceSquared(npc, candidate) < distanceSquared(npc, current)) {
    return candidate;
  }
  return current;
}
