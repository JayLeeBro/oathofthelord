import { getFactionArmyName, getFactionName } from "../data/factions.js";

export const OUTLYING_GARRISON_TOTAL = 27;
export const OUTLYING_GARRISON_WALL_COUNT = 12;
export const OUTLYING_GARRISON_WALKWAY_HALF_WIDTH = 0.8;

export function isOutlyingGarrisonTarget(castleId, target) {
  return Boolean(
    castleId &&
    (target?.targetCastleId === castleId || target?.playerRecruited === true)
  );
}

export function getOutlyingFactionArmyLabel(faction) {
  return faction === "nomad-bandit" ? getFactionName(faction) : getFactionArmyName(faction);
}

export function isGarrisonInCombat(garrison) {
  return (garrison ?? []).some(
    (npc) =>
      npc?.alive &&
      (
        npc.aiState === "engage" ||
        (Number.isFinite(npc.attackTimer) && npc.attackTimer > 0) ||
        (
          Number.isInteger(npc.targetIndex) &&
          npc.targetIndex >= 0
        )
      ),
  );
}

export function getMissingOutlyingGarrisonSpawnIndices(garrison, plan) {
  const occupied = new Map();
  for (const npc of garrison ?? []) {
    if (!npc?.alive || npc.manualSpawnKind) continue;
    const spawnIndex = Number(npc.garrisonSpawnIndex);
    if (!Number.isInteger(spawnIndex)) continue;
    occupied.set(spawnIndex, npc);
  }

  const missing = [];
  for (const spawnIndex of [
    ...Array.from(
      { length: OUTLYING_GARRISON_WALL_COUNT },
      (_, index) => index,
    ),
    ...Array.from(
      { length: OUTLYING_GARRISON_TOTAL - OUTLYING_GARRISON_WALL_COUNT },
      (_, index) => index + OUTLYING_GARRISON_WALL_COUNT,
    ),
  ]) {
    const spawnPoint = plan?.spawnPoints?.[spawnIndex];
    const npc = occupied.get(spawnIndex);
    if (
      !spawnPoint ||
      !npc ||
      npc.garrisonLevel !== spawnPoint.level
    ) {
      missing.push(spawnIndex);
    }
  }
  return missing;
}

export function pickMissingOutlyingGarrisonSpawnIndex(garrison, plan, randomValue = Math.random()) {
  const missing = getMissingOutlyingGarrisonSpawnIndices(garrison, plan);
  if (missing.length === 0) return null;
  const index = Math.min(
    missing.length - 1,
    Math.max(0, Math.floor(randomValue * missing.length)),
  );
  return missing[index];
}

function localToWorld(castle, localX, localZ) {
  return {
    x:
      castle.x +
      castle.rotationCosine * localX +
      castle.rotationSine * localZ,
    z:
      castle.z -
      castle.rotationSine * localX +
      castle.rotationCosine * localZ,
  };
}

function createWallSpawnPoints(castle) {
  const wallInset = castle.wallHalfExtent;
  return [
    [-18, -wallInset],
    [-9, -wallInset],
    [9, -wallInset],
    [18, -wallInset],
    [wallInset, -18],
    [wallInset, 0],
    [wallInset, 18],
    [18, wallInset],
    [0, wallInset],
    [-18, wallInset],
    [-wallInset, 18],
    [-wallInset, -18],
  ].map(([localX, localZ]) => localToWorld(castle, localX, localZ));
}

function createGroundPatrolPoints(castle) {
  return [
    [-15, -15],
    [-7, -15],
    [0, -12],
    [7, -15],
    [15, -15],
    [-16, -5],
    [-7, -5],
    [7, -5],
    [16, -5],
    [-18, 6],
    [-9, 5],
    [9, 5],
    [18, 6],
    [-15, 13],
    [15, 13],
  ].map(([localX, localZ]) => localToWorld(castle, localX, localZ));
}

export function createOutlyingGarrisonPlan(castle) {
  const wallPoints = createWallSpawnPoints(castle);
  const groundPoints = createGroundPatrolPoints(castle);
  const wallInset = castle.wallHalfExtent;
  const wallRouteIndices = [0, 1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14];
  const wallRoute = [
    [-18, -wallInset],
    [-9, -wallInset],
    [9, -wallInset],
    [18, -wallInset],
    [wallInset, -wallInset],
    [wallInset, -18],
    [wallInset, 0],
    [wallInset, 18],
    [wallInset, wallInset],
    [18, wallInset],
    [0, wallInset],
    [-18, wallInset],
    [-wallInset, wallInset],
    [-wallInset, 18],
    [-wallInset, -18],
    [-wallInset, -wallInset],
  ].map(([localX, localZ]) => localToWorld(castle, localX, localZ));
  return {
    castleId: castle.id,
    faction: castle.faction,
    castleX: castle.x,
    castleZ: castle.z,
    wallHalfExtent: castle.wallHalfExtent,
    rotationCosine: castle.rotationCosine,
    rotationSine: castle.rotationSine,
    wallPoints,
    groundPoints,
    wallRoute,
    spawnPoints: [
      ...wallPoints.map((point, index) => ({
        ...point,
        level: "wall",
        weaponType: 2 + (index % 2),
        routeIndex: wallRouteIndices[index],
      })),
      ...groundPoints.map((point, index) => ({
        ...point,
        level: "ground",
        weaponType: index % 2,
        guardGate: index === 2 || index === 6,
      })),
    ],
  };
}

function getOutlyingGarrisonRoutePoint(npc, plan, point, result) {
  if (npc.garrisonLevel === "wall") {
    const wallIndex = Math.max(0, npc.garrisonSpawnIndex);
    const depth = wallIndex % 2 === 0 ? 0.3 : 0.6;
    const extent = plan.wallHalfExtent;
    const deltaX = point.x - plan.castleX;
    const deltaZ = point.z - plan.castleZ;
    let localX = plan.rotationCosine * deltaX - plan.rotationSine * deltaZ;
    let localZ = plan.rotationSine * deltaX + plan.rotationCosine * deltaZ;
    if (Math.abs(localX) >= extent - 0.01) {
      localX = Math.sign(localX) * (extent - depth);
    }
    if (Math.abs(localZ) >= extent - 0.01) {
      localZ = Math.sign(localZ) * (extent - depth);
    }
    result.x = plan.castleX + plan.rotationCosine * localX + plan.rotationSine * localZ;
    result.z = plan.castleZ - plan.rotationSine * localX + plan.rotationCosine * localZ;
    return result;
  }
  const groundIndex = Math.max(
    0,
    npc.garrisonSpawnIndex - OUTLYING_GARRISON_WALL_COUNT,
  );
  const angle = groundIndex * 2.3999632297;
  const radius = 0.65 + (groundIndex % 3) * 0.32;
  const offsetX = Math.cos(angle) * radius;
  const offsetZ = Math.sin(angle) * radius;
  result.x = point.x + offsetX;
  result.z = point.z + offsetZ;
  return result;
}

export function getOutlyingGarrisonRoute(npc, plan) {
  const route = npc.garrisonLevel === "wall"
    ? plan.wallRoute
    : plan.groundPoints;
  if (npc.garrisonLevel !== "wall") {
    const groundIndex = Math.max(0, npc.garrisonSpawnIndex - OUTLYING_GARRISON_WALL_COUNT);
    const angle = groundIndex * 2.3999632297;
    const radius = 0.65 + (groundIndex % 3) * 0.32;
    const offsetX = Math.cos(angle) * radius;
    const offsetZ = Math.sin(angle) * radius;
    return route.map((point) => ({
      x: point.x + offsetX,
      z: point.z + offsetZ,
    }));
  }
  return route.map((point) => getOutlyingGarrisonRoutePoint(npc, plan, point, {}));
}

export function getOutlyingGarrisonTarget(npc, plan, result = {}) {
  const route = npc.garrisonLevel === "wall"
    ? plan.wallRoute
    : plan.groundPoints;
  if (route.length === 0) return null;
  const point = route[
    ((npc.garrisonRouteIndex ?? npc.garrisonSpawnIndex) + route.length) %
      route.length
  ];
  return point ? getOutlyingGarrisonRoutePoint(npc, plan, point, result) : undefined;
}

export function getOutlyingCastleLocalPosition(castle, x, z) {
  const deltaX = x - castle.x;
  const deltaZ = z - castle.z;
  return {
    x:
      castle.rotationCosine * deltaX -
      castle.rotationSine * deltaZ,
    z:
      castle.rotationSine * deltaX +
      castle.rotationCosine * deltaZ,
  };
}

export function constrainOutlyingCastleWallPoint(
  castle,
  x,
  z,
  walkwayHalfWidth = OUTLYING_GARRISON_WALKWAY_HALF_WIDTH,
) {
  const local = getOutlyingCastleLocalPosition(castle, x, z);
  const extent = castle.wallHalfExtent;
  const distances = [
    Math.abs(local.z + extent),
    Math.abs(local.z - extent),
    Math.abs(local.x - extent),
    Math.abs(local.x + extent),
  ];
  const side = distances.indexOf(Math.min(...distances));
  const clamp = (value, minimum, maximum) =>
    Math.max(minimum, Math.min(maximum, value));
  let localX = local.x;
  let localZ = local.z;

  if (side === 0 || side === 1) {
    const fixedZ = side === 0 ? -extent : extent;
    localX = clamp(localX, -extent, extent);
    localZ = clamp(
      localZ,
      fixedZ - walkwayHalfWidth,
      fixedZ + walkwayHalfWidth,
    );
  } else {
    const fixedX = side === 2 ? extent : -extent;
    localX = clamp(
      localX,
      fixedX - walkwayHalfWidth,
      fixedX + walkwayHalfWidth,
    );
    localZ = clamp(localZ, -extent, extent);
  }

  return localToWorld(castle, localX, localZ);
}

export function isOutlyingGarrisonWallPositionWalkable(castle, x, z) {
  const deltaX = x - castle.x;
  const deltaZ = z - castle.z;
  const localX = castle.rotationCosine * deltaX - castle.rotationSine * deltaZ;
  const localZ = castle.rotationSine * deltaX + castle.rotationCosine * deltaZ;
  const extent = castle.wallHalfExtent;
  const halfWidth = OUTLYING_GARRISON_WALKWAY_HALF_WIDTH;
  return (
    (Math.abs(localX) <= extent + 0.0001 &&
      Math.abs(Math.abs(localZ) - extent) <= halfWidth + 0.0001) ||
    (Math.abs(localZ) <= extent + 0.0001 &&
      Math.abs(Math.abs(localX) - extent) <= halfWidth + 0.0001)
  );
}

export function getOutlyingCastleGarrisonSurface(castle, x, z, level) {
  const local = getOutlyingCastleLocalPosition(castle, x, z);
  if (
    level === "wall" &&
    (
      Math.abs(local.x - castle.wallHalfExtent) <= 2 ||
      Math.abs(local.x + castle.wallHalfExtent) <= 2 ||
      Math.abs(local.z - castle.wallHalfExtent) <= 2 ||
      Math.abs(local.z + castle.wallHalfExtent) <= 2 ||
      (
        Math.abs(local.x) >= castle.wallHalfExtent - 6 &&
        Math.abs(local.z) >= castle.wallHalfExtent - 6
      )
    )
  ) {
    return castle.wallWalkHeight;
  }
  return castle.groundY + castle.foundationHeight;
}
