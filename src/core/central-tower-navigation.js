export function createCentralTowerNavigationCollisionBoxes({
  positions,
  outerRadius,
  upperOuterRadius,
  wallTopY,
  passageTopY,
  bodyHeight,
  topY,
  passageHalfAngle,
  segmentCount = 72,
}) {
  const boxes = [];
  const segmentAngle = Math.PI * 2 / segmentCount;
  const radiusAt = (height) =>
    outerRadius + (upperOuterRadius - outerRadius) * (height / bodyHeight);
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
    const addLevel = (
      minY,
      maxY,
      lowerRadius,
      upperRadius,
      allowPassages,
    ) => {
      for (let segment = 0; segment < segmentCount; segment += 1) {
        if (hasOpening(segment, allowPassages)) continue;
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const [offset, radius] of [
          [0, lowerRadius],
          [1, lowerRadius],
          [0, upperRadius],
          [1, upperRadius],
        ]) {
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
    addLevel(0, wallTopY, outerRadius, radiusAt(wallTopY), false);
    addLevel(
      wallTopY,
      passageTopY,
      radiusAt(wallTopY),
      radiusAt(passageTopY),
      true,
    );
    addLevel(
      passageTopY,
      bodyHeight,
      radiusAt(passageTopY),
      upperOuterRadius,
      false,
    );
    addLevel(bodyHeight, topY, outerRadius, outerRadius, false);
  }
  return boxes;
}
