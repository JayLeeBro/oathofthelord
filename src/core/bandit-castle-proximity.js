import { areAlliedFactions } from "./faction-relationships.js";

export const BANDIT_CASTLE_APPROACH_MARGIN = 48;

export function isInsideBanditCastleApproach(x, z, castle, extra = 0) {
  const dx = x - castle.x;
  const dz = z - castle.z;
  const localX = castle.rotationCosine * dx - castle.rotationSine * dz;
  const localZ = castle.rotationSine * dx + castle.rotationCosine * dz;
  const extent = castle.wallHalfExtent + BANDIT_CASTLE_APPROACH_MARGIN + extra;
  return Math.abs(localX) <= extent && Math.abs(localZ) <= extent;
}

export function findBanditCastleApproach(x, z, faction, castles) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const castle of castles) {
    if (areAlliedFactions(faction, castle.faction) ||
        !isInsideBanditCastleApproach(x, z, castle)) continue;
    const distance = (x - castle.x) ** 2 + (z - castle.z) ** 2;
    if (distance < nearestDistance) {
      nearest = castle;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function writeBanditCastleApproachGoal(goal, originX, originZ, castle) {
  const dx = originX - castle.x;
  const dz = originZ - castle.z;
  let localX = castle.rotationCosine * dx - castle.rotationSine * dz;
  let localZ = castle.rotationSine * dx + castle.rotationCosine * dz;
  const maxAxis = Math.max(Math.abs(localX), Math.abs(localZ));
  if (maxAxis < 0.001) {
    localX = 0;
    localZ = 1;
  } else {
    const scale =
      (castle.wallHalfExtent + BANDIT_CASTLE_APPROACH_MARGIN - 8) / maxAxis;
    localX *= scale;
    localZ *= scale;
  }
  goal.x = castle.x +
    castle.rotationCosine * localX +
    castle.rotationSine * localZ;
  goal.z = castle.z -
    castle.rotationSine * localX +
    castle.rotationCosine * localZ;
}

export function isOutsideBanditCastleApproaches(x, z, castles, extra = 0) {
  for (const castle of castles) {
    if (isInsideBanditCastleApproach(x, z, castle, extra)) return false;
  }
  return true;
}
