export function createSlopedRailingCollisionBounds({
  fixed,
  start,
  rise,
  length,
  height,
  thickness,
  segmentCount = 18,
}) {
  const bounds = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const startProgress = index / segmentCount;
    const endProgress = (index + 1) / segmentCount;
    const centerY = height + rise * (startProgress + endProgress) / 2;
    const centerZ = start + length * (startProgress + endProgress) / 2;
    const halfY = rise / segmentCount / 2 + thickness / 2;
    const halfZ = length / segmentCount / 2 + thickness / 2;
    bounds.push({
      minX: fixed - thickness / 2,
      maxX: fixed + thickness / 2,
      minY: centerY - halfY,
      maxY: centerY + halfY,
      minZ: centerZ - halfZ,
      maxZ: centerZ + halfZ,
    });
  }
  return bounds;
}
