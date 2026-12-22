export function getPatrolBuildingFootprint(bounds) {
  return {
    minX: bounds.min.x,
    maxX: bounds.max.x,
    minZ: bounds.min.z,
    maxZ: bounds.max.z,
  };
}

function distanceToFootprintSquared(box, x, z) {
  const dx = Math.max(box.minX - x, x - box.maxX, 0);
  const dz = Math.max(box.minZ - z, z - box.maxZ, 0);
  return dx * dx + dz * dz;
}

export function blocksPatrolPosition(box, x, z, radius, originX, originZ) {
  const distance = distanceToFootprintSquared(box, x, z);
  const radiusSquared = radius * radius;
  if (distance >= radiusSquared) return false;
  if (!Number.isFinite(originX) || !Number.isFinite(originZ)) return true;
  // Allow a soldier already inside (or overlapping the edge) to leave.
  const originDistance = distanceToFootprintSquared(box, originX, originZ);
  return originDistance !== 0 && distance <= originDistance;
}

export function hitsPatrolBuilding(boxes, x, z, radius, originX, originZ) {
  for (const box of boxes) {
    if (blocksPatrolPosition(box, x, z, radius, originX, originZ)) return true;
  }
  return false;
}
