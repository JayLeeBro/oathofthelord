export function isRangedSoldier(npc, isCentralDefender = false) {
  return Boolean(npc.weaponType >= 2 && (
    npc.role === "soldier" ||
    (
      npc.role === "bandit" &&
      (
        npc.homeCastleId ||
        npc.targetCastleId ||
        npc.occupationGarrison ||
        Number.isInteger(npc.banditCampId) ||
        isCentralDefender
      )
    )
  ));
}

export function updateRangedBlockedTimer(npc, targetIndex, blocked, delta) {
  if (npc.rangedBlockedTargetIndex !== targetIndex) {
    npc.rangedBlockedTargetIndex = targetIndex;
    npc.rangedBlockedTimer = 0;
  }
  if (!blocked) {
    npc.rangedBlockedTimer = 0;
    return false;
  }
  npc.rangedBlockedTimer = (npc.rangedBlockedTimer ?? 0) + delta;
  if (npc.rangedBlockedTimer < 1) return false;
  npc.rangedBlockedTimer = 0;
  npc.rangedAdvanceTargetIndex = targetIndex;
  npc.rangedAdvanceTimer = 3;
  npc.rangedAdvanceUntilClear = true;
  return true;
}

export function isRangedTargetSuppressed(npc, targetIndex, clearShot) {
  if (
    npc.rangedAdvanceTimer <= 0 ||
    npc.rangedAdvanceTargetIndex !== targetIndex
  ) return false;
  if (npc.rangedAdvanceUntilClear && clearShot) {
    npc.rangedAdvanceTimer = 0;
    npc.rangedAdvanceTargetIndex = -1;
    npc.rangedAdvanceUntilClear = false;
    return false;
  }
  return true;
}

export function findRangedFiringPosition(npc, target, wall, acceptsPosition) {
  const cosine = wall?.cosine ?? 1;
  const sine = wall?.sine ?? 0;
  let tangentX = 0;
  let tangentZ = 0;
  let along = 0;
  if (wall) {
    const dx = npc.x - wall.x;
    const dz = npc.z - wall.z;
    const localX = cosine * dx - sine * dz;
    const localZ = sine * dx + cosine * dz;
    if (Math.abs(localX) > Math.abs(localZ)) {
      tangentX = sine;
      tangentZ = cosine;
      along = localZ;
    } else {
      tangentX = cosine;
      tangentZ = -sine;
      along = localX;
    }
  }
  for (let radius = 2; radius <= 12; radius += 2) {
    const count = wall ? 2 : 8;
    for (let index = 0; index < count; index += 1) {
      let x;
      let z;
      if (wall) {
        const offset = index === 0 ? radius : -radius;
        if (Math.abs(along + offset) > wall.extent - 0.5) continue;
        x = npc.x + tangentX * offset;
        z = npc.z + tangentZ * offset;
      } else {
        const angle = index * Math.PI / 4;
        x = npc.x + Math.cos(angle) * radius;
        z = npc.z + Math.sin(angle) * radius;
      }
      if (acceptsPosition(npc, target, x, z)) {
        npc.rangedFiringX = x;
        npc.rangedFiringZ = z;
        npc.rangedFiringTargetIndex = target.index;
        npc.rangedFiringElapsed = 0;
        return true;
      }
    }
  }
  return false;
}
