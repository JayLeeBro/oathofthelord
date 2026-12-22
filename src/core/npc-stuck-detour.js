export const NPC_STUCK_FAILSAFE_RADII = Object.freeze([1, 1.8, 2.6, 3.4]);
export const NPC_STUCK_MIN_MOVEMENT_DISTANCE = 0.35;
export const NPC_STUCK_RECOVERY_RADII = Object.freeze([1, 1.8]);

export function updateNPCStuckFailsafe(npc, delta, attemptingMovement) {
  if (
    !attemptingMovement ||
    !Number.isFinite(npc.stuckFailsafeX) ||
    !Number.isFinite(npc.stuckFailsafeZ) ||
    npc.x !== npc.stuckFailsafeX ||
    npc.z !== npc.stuckFailsafeZ
  ) {
    npc.stuckFailsafeX = npc.x;
    npc.stuckFailsafeZ = npc.z;
    npc.stuckFailsafeSeconds = 0;
  }
  if (!attemptingMovement) return false;
  npc.stuckFailsafeSeconds = (npc.stuckFailsafeSeconds ?? 0) + delta;
  return npc.stuckFailsafeSeconds >= 30;
}

export function startNPCStuckDetour(npc, goalX, goalZ, isClear) {
  const dx = goalX - npc.x;
  const dz = goalZ - npc.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 1) {
    npc.stuckDetour = null;
    return false;
  }
  const forwardX = dx / distance;
  const forwardZ = dz / distance;
  const firstSide = (npc.stuckDetourAttempt ?? 0) % 2 === 0 ? 1 : -1;
  npc.stuckDetourAttempt = (npc.stuckDetourAttempt ?? 0) + 1;
  for (const forward of [1.5, 0, -1]) {
    for (const side of [firstSide, -firstSide]) {
      const x = npc.x + forwardX * forward - forwardZ * side * 2;
      const z = npc.z + forwardZ * forward + forwardX * side * 2;
      if (!isClear(x, z)) continue;
      npc.stuckDetour = { x, z, goalX, goalZ, remaining: 6 };
      return true;
    }
  }
  npc.stuckDetour = null;
  return false;
}

export function updateNPCStuckDetour(npc, goalX, goalZ, delta) {
  const detour = npc.stuckDetour;
  if (!detour) return false;
  detour.remaining -= delta;
  if (
    detour.remaining <= 0 ||
    Math.hypot(goalX - detour.goalX, goalZ - detour.goalZ) > 4 ||
    Math.hypot(npc.x - detour.x, npc.z - detour.z) < 0.55
  ) {
    npc.stuckDetour = null;
    return false;
  }
  return true;
}
