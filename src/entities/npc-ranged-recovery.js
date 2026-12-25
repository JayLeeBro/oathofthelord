export function isRangedSoldier(npc, isCentralDefender = false) {
  return Boolean(npc.weaponType >= 2 && (
    npc.role === "soldier" ||
    (
      npc.role === "bandit" &&
      (
        npc.faction === "nomad-bandit" ||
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

export function isNomadRetreatPosition(npc, target, x, z) {
  return Math.hypot(x - target.x, z - target.z) >=
    Math.hypot(npc.x - target.x, npc.z - target.z) + 4;
}

export function prepareNomadArcherRetreat(npc, target, delta, findPosition) {
  npc.nomadRetreatRetry = Math.max(0, (npc.nomadRetreatRetry ?? 0) - delta);
  if (
    npc.mount?.phase !== "mounted" ||
    npc.weaponType !== 3 ||
    !target?.alive ||
    (npc.nomadRetreatActive && npc.rangedFiringTargetIndex !== target.index)
  ) {
    if (npc.nomadRetreatActive) npc.rangedFiringActive = false;
    npc.nomadRetreatActive = false;
    return false;
  }
  if (npc.nomadRetreatActive) return true;
  if (
    npc.nomadRetreatRetry > 0 ||
    Math.hypot(target.x - npc.x, target.z - npc.z) >= 8
  ) return false;
  npc.nomadRetreatRetry = 1.5;
  if (!findPosition(npc, target)) return false;
  npc.nomadRetreatActive = true;
  npc.rangedFiringActive = true;
  return true;
}

export function prepareNomadArcherFiringPosition(npc, target, delta, blocked, findPosition) {
  if (
    !target?.alive ||
    npc.rangedFiringTargetIndex !== target.index ||
    !blocked
  ) {
    npc.rangedFiringActive = false;
  }
  if (!target?.alive || !blocked) {
    npc.rangedFiringTargetIndex = -1;
    npc.rangedBlockedTimer = 0;
    npc.rangedBlockedTargetIndex = -1;
    return false;
  }
  if (npc.rangedFiringActive) return true;
  if (!updateRangedBlockedTimer(npc, target.index, true, delta)) return false;
  npc.rangedAdvanceTimer = 0;
  npc.rangedAdvanceTargetIndex = -1;
  npc.rangedAdvanceUntilClear = false;
  if (!findPosition(npc, target)) return false;
  npc.rangedFiringActive = true;
  npc.nomadOrbitActive = false;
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
