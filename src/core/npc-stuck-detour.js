export const NPC_STUCK_FAILSAFE_RADII = Object.freeze([1, 1.8, 2.6, 3.4]);
export const NPC_STUCK_MIN_MOVEMENT_DISTANCE = 0.35;
export const NPC_STUCK_RECOVERY_RADII = Object.freeze([1, 1.8]);

export function updateNPCStuckFailsafe(npc, delta, attemptingMovement, minimumDisplacement = 0) {
  if (
    !attemptingMovement ||
    !Number.isFinite(npc.stuckFailsafeX) ||
    !Number.isFinite(npc.stuckFailsafeZ) ||
    (minimumDisplacement > 0
      ? Math.hypot(npc.x - npc.stuckFailsafeX, npc.z - npc.stuckFailsafeZ) >= minimumDisplacement
      : npc.x !== npc.stuckFailsafeX || npc.z !== npc.stuckFailsafeZ)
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

export function isSegmentBlockedByLargeObstacle(
  startX,
  startZ,
  endX,
  endZ,
  boxes,
  padding = 0,
  excludedBoxes = null,
  circles = [],
) {
  const deltaX = endX - startX;
  const deltaZ = endZ - startZ;
  for (const box of boxes ?? []) {
    if (
      excludedBoxes?.has(box) ||
      !Number.isFinite(box.minX) ||
      !Number.isFinite(box.maxX) ||
      !Number.isFinite(box.minZ) ||
      !Number.isFinite(box.maxZ) ||
      Math.max(box.maxX - box.minX, box.maxZ - box.minZ) < 2.5
    ) continue;

    const minX = box.minX - padding;
    const maxX = box.maxX + padding;
    const minZ = box.minZ - padding;
    const maxZ = box.maxZ + padding;
    let entry = 0;
    let exit = 1;
    if (Math.abs(deltaX) < 0.000001) {
      if (startX < minX || startX > maxX) continue;
    } else {
      let first = (minX - startX) / deltaX;
      let second = (maxX - startX) / deltaX;
      if (first > second) [first, second] = [second, first];
      entry = Math.max(entry, first);
      exit = Math.min(exit, second);
      if (entry > exit) continue;
    }

    if (Math.abs(deltaZ) < 0.000001) {
      if (startZ < minZ || startZ > maxZ) continue;
    } else {
      let first = (minZ - startZ) / deltaZ;
      let second = (maxZ - startZ) / deltaZ;
      if (first > second) [first, second] = [second, first];
      entry = Math.max(entry, first);
      exit = Math.min(exit, second);
      if (entry > exit) continue;
    }
    if (exit >= 0 && entry <= 1) return true;
  }

  const segmentLengthSquared = deltaX * deltaX + deltaZ * deltaZ;
  for (const circle of circles) {
    if (!Number.isFinite(circle.radius) || circle.radius < 2.5) continue;
    const progress = segmentLengthSquared > 0.000001
      ? Math.max(
          0,
          Math.min(
            1,
            ((circle.x - startX) * deltaX + (circle.z - startZ) * deltaZ) /
              segmentLengthSquared,
          ),
        )
      : 0;
    const closestX = startX + deltaX * progress;
    const closestZ = startZ + deltaZ * progress;
    const reach = circle.radius + padding;
    if (
      (circle.x - closestX) ** 2 + (circle.z - closestZ) ** 2 <=
      reach * reach
    ) return true;
  }
  return false;
}

export function shouldHoldForNavigationPath(npc, needsPath) {
  return (
    needsPath &&
    npc.navPath?.length === 0 &&
    (npc.navPathPending || npc.navRetryTimer > 0)
  );
}
