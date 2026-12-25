import { NPC_STUCK_FAILSAFE_RADII } from "./npc-stuck-detour.js";

export function isCentralWallNavigationPosition(profile, x, z) {
  if (!profile) return true;
  const extent = profile.extent;
  const halfWidth = profile.halfWidth;
  if (
    (Math.abs(x) <= extent + halfWidth &&
      Math.abs(Math.abs(z) - extent) <= halfWidth) ||
    (Math.abs(z) <= extent + halfWidth &&
      Math.abs(Math.abs(x) - extent) <= halfWidth)
  ) return true;
  for (let index = 0; index < profile.towers.length; index += 1) {
    const tower = profile.towers[index];
    const dx = x - tower.x;
    const dz = z - tower.z;
    if (dx * dx + dz * dz <= profile.towerRadius * profile.towerRadius) return true;
  }

  return false;
}

export function findCentralWallRecoveryPoint(profile, x, z, targetX, targetZ, isClear) {
  let best = null;
  let bestScore = Infinity;
  for (let radiusIndex = 0; radiusIndex < NPC_STUCK_FAILSAFE_RADII.length; radiusIndex += 1) {
    const radius = NPC_STUCK_FAILSAFE_RADII[radiusIndex];
    for (let angleIndex = 0; angleIndex < 16; angleIndex += 1) {
      const angle = angleIndex * Math.PI / 8;
      const candidateX = x + Math.cos(angle) * radius;
      const candidateZ = z + Math.sin(angle) * radius;
      if (
        !isCentralWallNavigationPosition(profile, candidateX, candidateZ) ||
        !isClear(candidateX, candidateZ)
      ) continue;
      const score = radius * 4 + Math.hypot(targetX - candidateX, targetZ - candidateZ);
      if (score >= bestScore) continue;
      bestScore = score;
      best = { x: candidateX, z: candidateZ };
    }
  }
  return best;
}
