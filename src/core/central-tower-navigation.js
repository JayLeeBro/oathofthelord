export function createCentralTowerNavigationCollisionBoxes({
  positions,
  outerRadius,
  upperOuterRadius,
  wallTopY,
  passageTopY,
  bodyHeight,
  topY,
  passageHalfAngle,
  segmentCount = 24,
}) {
  const boxes = [];
  const segmentAngle = Math.PI * 2 / segmentCount;
  for (const tower of positions ?? []) {
    const openingAngles = (tower.passageDirections ?? []).map(([directionX, directionZ]) =>
      (Math.atan2(directionX, directionZ) + Math.PI * 2) % (Math.PI * 2),
    );
    const hasOpening = (segment, allowPassages) => {
      if (!allowPassages) return false;
      const angle = (segment + 0.5) * segmentAngle;
      return openingAngles.some((openingAngle) => {
        const difference = Math.abs(angle - openingAngle);
        return Math.min(difference, Math.PI * 2 - difference) < passageHalfAngle;
      });
    };
    const addLevel = (minY, maxY, radius, allowPassages) => {
      for (let segment = 0; segment < segmentCount; segment += 1) {
        if (hasOpening(segment, allowPassages)) continue;
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const offset of [0, 1]) {
          const angle = (segment + offset) * segmentAngle;
          const x = tower.x + Math.sin(angle) * radius;
          const z = tower.z + Math.cos(angle) * radius;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z);
          maxZ = Math.max(maxZ, z);
        }
        boxes.push({
          minX,
          maxX,
          minY,
          maxY,
          minZ,
          maxZ,
        });
      }
    };
    addLevel(0, wallTopY, outerRadius, true);
    addLevel(wallTopY, passageTopY, upperOuterRadius, true);
    addLevel(passageTopY, bodyHeight, upperOuterRadius, true);
    addLevel(bodyHeight, topY, upperOuterRadius, false);
  }
  return boxes;
}
