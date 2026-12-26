const bypassDirections = [
  { x: 1, z: 0 },
  { x: Math.SQRT1_2, z: Math.SQRT1_2 },
  { x: 0, z: 1 },
  { x: -Math.SQRT1_2, z: Math.SQRT1_2 },
  { x: -1, z: 0 },
  { x: -Math.SQRT1_2, z: -Math.SQRT1_2 },
  { x: 0, z: -1 },
  { x: Math.SQRT1_2, z: -Math.SQRT1_2 },
];
const bypassRadiusSteps = [1, 2, 4];

// 以 Liang-Barsky 裁切判斷線段是否穿過以原點為中心、半邊長為 halfExtent 的正方形。
export function segmentCrossesSquare(startX, startZ, endX, endZ, halfExtent) {
  const deltaX = endX - startX;
  const deltaZ = endZ - startZ;
  let enter = 0;
  let exit = 1;
  const clips = [
    [-deltaX, startX + halfExtent],
    [deltaX, halfExtent - startX],
    [-deltaZ, startZ + halfExtent],
    [deltaZ, halfExtent - startZ],
  ];
  for (const [direction, distance] of clips) {
    if (direction === 0) {
      if (distance < 0) return false;
      continue;
    }
    const ratio = distance / direction;
    if (direction < 0) {
      if (ratio > exit) return false;
      if (ratio > enter) enter = ratio;
    } else {
      if (ratio < enter) return false;
      if (ratio < exit) exit = ratio;
    }
  }
  return enter <= exit;
}

// 若起點到終點的直線會穿過中央城塞，回傳繞行角點（兩段皆不穿過城塞時總路徑最短者）；否則回傳 null。
export function getSquareBypassWaypoint(
  startX,
  startZ,
  goalX,
  goalZ,
  halfExtent,
  margin = 8,
) {
  if (!segmentCrossesSquare(startX, startZ, goalX, goalZ, halfExtent)) return null;
  const cornerExtent = halfExtent + margin;
  let best = null;
  let bestCost = Infinity;
  for (const step of bypassRadiusSteps) {
    const radius = cornerExtent * step;
    for (const direction of bypassDirections) {
      const x = direction.x * radius;
      const z = direction.z * radius;
      if (
        segmentCrossesSquare(startX, startZ, x, z, halfExtent) ||
        segmentCrossesSquare(x, z, goalX, goalZ, halfExtent)
      ) continue;
      const cost =
        Math.hypot(x - startX, z - startZ) + Math.hypot(goalX - x, goalZ - z);
      if (cost < bestCost) {
        bestCost = cost;
        best = { x, z };
      }
    }
  }
  return best;
}
