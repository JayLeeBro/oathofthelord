import { roadCost } from "../core/roads.js";
import { createStaticObstacles } from "../core/static-obstacles.js";
import { isCentralWallNavigationPosition } from "../core/central-wall-navigation.js";

const staticObstacles = createStaticObstacles();

function getLocalSurfacePoint(surface, x, z) {
  const deltaX = x - surface.x;
  const deltaZ = z - surface.z;
  return {
    x:
      surface.rotationCosine * deltaX -
      surface.rotationSine * deltaZ,
    z:
      surface.rotationSine * deltaX +
      surface.rotationCosine * deltaZ,
  };
}

function sampleNavigationHeight(terrainHeight, surfaces, x, z) {
  let surfaceHeight = null;
  for (const surface of surfaces ?? []) {
    const local = getLocalSurfacePoint(surface, x, z);
    if (
      Math.abs(local.x) > surface.halfWidth ||
      local.z < surface.startZ ||
      local.z > surface.endZ
    ) {
      continue;
    }
    const candidate =
      surface.kind === "ramp"
        ? surface.bottomY +
          (surface.topY - surface.bottomY) *
            Math.max(
              0,
              Math.min(
                1,
                (local.z - surface.startZ) /
                  (surface.endZ - surface.startZ),
              ),
            )
        : surface.topY;
    surfaceHeight =
      surfaceHeight === null
        ? candidate
        : Math.max(surfaceHeight, candidate);
  }
  return surfaceHeight === null
    ? terrainHeight
    : Math.max(terrainHeight, surfaceHeight);
}

function overlapsPointCircle(x, z, radius, obstacle, strictPassage = false) {
  const dx = x - obstacle.x;
  const dz = z - obstacle.z;
  const distanceSquared = dx * dx + dz * dz;
  const blockedRadius = radius + obstacle.radius;
  if (distanceSquared >= blockedRadius * blockedRadius) return false;
  if (!obstacle.passageDirections?.length) return true;

  const distance = Math.sqrt(distanceSquared);
  if (
    Number.isFinite(obstacle.innerRadius) &&
    obstacle.innerRadius > 0 &&
    distance + radius <= obstacle.innerRadius
  ) return false;
  if (distance < 0.001) return false;
  const angle = (Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2);
  const openingHalfAngle =
    obstacle.passageHalfAngle +
    (strictPassage ? 0 : Math.asin(Math.min(1, radius / Math.max(distance, radius))));
  return !obstacle.passageDirections.some(([directionX, directionZ]) => {
    const openingAngle =
      (Math.atan2(directionX, directionZ) + Math.PI * 2) % (Math.PI * 2);
    const difference = Math.abs(angle - openingAngle);
    return Math.min(difference, Math.PI * 2 - difference) < openingHalfAngle;
  });
}

function overlapsBox(x, z, radius, box) {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

function overlapsRotatedBox(x, z, radius, box) {
  const deltaX = x - box.x;
  const deltaZ = z - box.z;
  const cosine = Math.cos(box.rotation);
  const sine = Math.sin(box.rotation);
  const localX = cosine * deltaX - sine * deltaZ;
  const localZ = sine * deltaX + cosine * deltaZ;
  const dx = Math.max(Math.abs(localX) - box.halfWidth, 0);
  const dz = Math.max(Math.abs(localZ) - box.halfDepth, 0);
  return dx * dx + dz * dz < radius * radius;
}

function overlapsVerticalBounds(job, box, groundY) {
  if (
    !Number.isFinite(box.minY) ||
    !Number.isFinite(box.maxY)
  ) {
    return true;
  }
  if (
    box.walkableSurface &&
    groundY >= box.maxY - job.terrain.maxStepHeight - 0.0001
  ) return false;
  return (
    box.maxY > groundY + 0.02 &&
    box.minY < groundY + (job.height ?? 1.8)
  );
}

function isWalkable(job, x, z) {
  if (!isCentralWallNavigationPosition(job.centralWall, x, z)) return false;
  const groundY = job.centralWall?.groundY ?? sampleNavigationHeight(
    sampleTerrainHeight(job.terrain, x, z),
    job.walkableSurfaces,
    x,
    z,
  );
  if (staticObstacles.blocked(
    x, z, job.radius, overlapsBox, groundY, job.height ?? 1.8,
  )) return false;
  for (const box of job.boxes) {
    if (
      overlapsBox(x, z, job.radius, box) &&
      overlapsVerticalBounds(job, box, groundY)
    ) return false;
  }
  for (const obstacle of job.obstacles) {
    if (overlapsPointCircle(x, z, job.radius, obstacle, Boolean(job.centralWall))) return false;
  }
  for (const box of job.doorRectangles || []) {
    if (overlapsRotatedBox(x, z, job.radius, box)) return false;
  }
  return true;
}

function sampleTerrainHeight(terrain, x, z) {
  if (!terrain) return 0;
  if (terrain.formula === "layered-hill") {
    const distanceFromCenter = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const edgeVariation =
      Math.sin(angle * 3 + 0.8) * 3.5 +
      Math.sin(angle * 7 - 1.2) * 1.4;
    const plateauEdge = terrain.plateauRadius + edgeVariation;
    if (distanceFromCenter <= plateauEdge) return 0;
    const progress = Math.max(
      0,
      Math.min(
        1,
        (distanceFromCenter - plateauEdge) /
          (
            terrain.slopeEndRadius +
            edgeVariation * 1.6 -
            plateauEdge
          ),
      ),
    );
    const slope = progress * progress * (3 - 2 * progress);
    const rollingGround =
      Math.sin(x * 0.075 + z * 0.024) * 0.45 +
      Math.sin(z * 0.061 - x * 0.018) * 0.32 +
      Math.sin((x + z) * 0.033) * 0.22;
    return -terrain.outerDepth * slope +
      rollingGround * Math.min(1, slope);
  }
  const column = (x - terrain.minX) / terrain.spacing;
  const row = (z - terrain.minZ) / terrain.spacing;
  const minColumn = Math.floor(column);
  const minRow = Math.floor(row);
  const column0 = Math.max(0, Math.min(terrain.columns - 1, minColumn));
  const row0 = Math.max(0, Math.min(terrain.rows - 1, minRow));
  const column1 = Math.max(0, Math.min(terrain.columns - 1, column0 + 1));
  const row1 = Math.max(0, Math.min(terrain.rows - 1, row0 + 1));
  const tx = Math.max(0, Math.min(1, column - minColumn));
  const tz = Math.max(0, Math.min(1, row - minRow));
  const index = (row, column) => row * terrain.columns + column;
  const top = terrain.heights[index(row0, column0)] +
    (terrain.heights[index(row0, column1)] -
      terrain.heights[index(row0, column0)]) * tx;
  const bottom = terrain.heights[index(row1, column0)] +
    (terrain.heights[index(row1, column1)] -
      terrain.heights[index(row1, column0)]) * tx;
  return top + (bottom - top) * tz;
}

function isTerrainTransitionWalkable(job, startX, startZ, endX, endZ) {
  if (job.centralWall) return true;
  if (!job.terrain) return true;
  const distance = Math.hypot(endX - startX, endZ - startZ);
  if (distance <= 0.0001) return true;
  const sampleCount = Math.max(
    1,
    Math.ceil(
      distance /
        (
          job.terrain.sampleSpacing ??
          job.terrain.spacing
        ),
    ),
  );
  let previousHeight = sampleNavigationHeight(
    sampleTerrainHeight(job.terrain, startX, startZ),
    job.walkableSurfaces,
    startX,
    startZ,
  );
  for (let sample = 1; sample <= sampleCount; sample += 1) {
    const progress = sample / sampleCount;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    const height = sampleNavigationHeight(
      sampleTerrainHeight(job.terrain, x, z),
      job.walkableSurfaces,
      x,
      z,
    );
    const stepDistance = distance / sampleCount;
    const stepHeight = Math.abs(height - previousHeight);
    if (stepHeight > job.terrain.maxStepHeight) {
      return false;
    }
    previousHeight = height;
  }
  return true;
}

function isSegmentWalkable(job, startX, startZ, endX, endZ) {
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const samples = Math.max(1, Math.ceil(distance / (job.cellSize * 0.35)));
  for (let sample = 1; sample <= samples; sample += 1) {
    const progress = sample / samples;
    const previousProgress = (sample - 1) / samples;
    const previousX = startX + (endX - startX) * previousProgress;
    const previousZ = startZ + (endZ - startZ) * previousProgress;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    if (
      !isWalkable(job, x, z) ||
      !isTerrainTransitionWalkable(job, previousX, previousZ, x, z)
    ) {
      return false;
    }
  }
  return true;
}

function findPath(job) {
  const cellSize = job.cellSize;
  const margin = Math.max(1, job.maxMargin || 18);
  const goalX = Math.round(job.goalX / cellSize);
  const goalZ = Math.round(job.goalZ / cellSize);
  const startCenterX = Math.round(job.startX / cellSize);
  const startCenterZ = Math.round(job.startZ / cellSize);
  const minX = Math.min(startCenterX, goalX) - margin;
  const maxX = Math.max(startCenterX, goalX) + margin;
  const minZ = Math.min(startCenterZ, goalZ) - margin;
  const maxZ = Math.max(startCenterZ, goalZ) + margin;
  const walkable = new Map();
  const keyOf = (x, z) => `${x}:${z}`;
  const isCachedWalkable = (x, z) => {
    const key = keyOf(x, z);
    if (!walkable.has(key)) {
      walkable.set(key, isWalkable(job, x * cellSize, z * cellSize));
    }
    return walkable.get(key);
  };
  const findNearbyCell = (
    worldX,
    worldZ,
    centerX,
    centerZ,
    radius,
    connectedFromX = null,
    connectedFromZ = null,
  ) => {
    let best = null;
    let bestDistance = Infinity;
    for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
      for (let offsetZ = -radius; offsetZ <= radius; offsetZ += 1) {
        const x = centerX + offsetX;
        const z = centerZ + offsetZ;
        if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
        if (!isCachedWalkable(x, z)) continue;
        if (
          connectedFromX !== null &&
          !isSegmentWalkable(
            job,
            connectedFromX,
            connectedFromZ,
            x * cellSize,
            z * cellSize,
          )
        ) continue;
        const distance = Math.hypot(
          x * cellSize - worldX,
          z * cellSize - worldZ,
        );
        if (distance < bestDistance) {
          best = { x, z };
          bestDistance = distance;
        }
      }
    }
    return best;
  };
  const start = findNearbyCell(
    job.startX,
    job.startZ,
    startCenterX,
    startCenterZ,
    4,
    job.startX,
    job.startZ,
  );
  const goal = findNearbyCell(job.goalX, job.goalZ, goalX, goalZ, 4);
  if (!start || !goal) return [];
  const startX = start.x;
  const startZ = start.z;
  const goalXWorld = goal.x;
  const goalZWorld = goal.z;
  const startKey = keyOf(startX, startZ);
  const goalKey = keyOf(goalXWorld, goalZWorld);
  const heuristic = (x, z) => Math.hypot(x - goalXWorld, z - goalZWorld);
  const open = [];
  const costs = new Map([[startKey, 0]]);
  const cameFrom = new Map();

  const pushOpen = (node) => {
    let index = open.length;
    open.push(node);
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      if (open[parentIndex].priority <= node.priority) break;
      open[index] = open[parentIndex];
      index = parentIndex;
    }
    open[index] = node;
  };

  const popOpen = () => {
    const first = open[0];
    const last = open.pop();
    if (open.length > 0) {
      let index = 0;
      while (true) {
        const leftIndex = index * 2 + 1;
        const rightIndex = leftIndex + 1;
        if (leftIndex >= open.length) break;
        const smallerIndex =
          rightIndex < open.length &&
          open[rightIndex].priority < open[leftIndex].priority
            ? rightIndex
            : leftIndex;
        if (open[smallerIndex].priority >= last.priority) break;
        open[index] = open[smallerIndex];
        index = smallerIndex;
      }
      open[index] = last;
    }
    return first;
  };

  pushOpen({
    x: startX,
    z: startZ,
    cost: 0,
    priority: heuristic(startX, startZ),
  });
  let expanded = 0;
  while (open.length > 0 && expanded < job.maxNodes) {
    const current = popOpen();
    const currentKey = keyOf(current.x, current.z);
    if (current.cost !== costs.get(currentKey)) continue;
    if (currentKey === goalKey) break;
    expanded += 1;

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetZ = -1; offsetZ <= 1; offsetZ += 1) {
        if (offsetX === 0 && offsetZ === 0) continue;
        const nextX = current.x + offsetX;
        const nextZ = current.z + offsetZ;
        if (nextX < minX || nextX > maxX || nextZ < minZ || nextZ > maxZ) continue;
        const nextKey = keyOf(nextX, nextZ);
        if (!isCachedWalkable(nextX, nextZ)) continue;
        if (
          offsetX !== 0 &&
          offsetZ !== 0 &&
          (
            !isCachedWalkable(current.x + offsetX, current.z) ||
            !isCachedWalkable(current.x, current.z + offsetZ)
          )
        ) {
          continue;
        }
        if (
          !isSegmentWalkable(
            job,
            current.x * cellSize,
            current.z * cellSize,
            nextX * cellSize,
            nextZ * cellSize,
          )
        ) {
          continue;
        }
        const moveCost = offsetX !== 0 && offsetZ !== 0 ? Math.SQRT2 : 1;
        const nextCost = current.cost + moveCost * roadCost(nextX * cellSize, nextZ * cellSize);
        if (nextCost >= (costs.get(nextKey) ?? Infinity)) continue;
        costs.set(nextKey, nextCost);
        cameFrom.set(nextKey, currentKey);
        pushOpen({
          x: nextX,
          z: nextZ,
          cost: nextCost,
          priority: nextCost + heuristic(nextX, nextZ),
        });
      }
    }
  }

  if (!cameFrom.has(goalKey)) return [];
  const path = [];
  let currentKey = goalKey;
  while (currentKey !== startKey) {
    const [x, z] = currentKey.split(":").map(Number);
    path.push({ x: x * cellSize, z: z * cellSize });
    currentKey = cameFrom.get(currentKey);
    if (currentKey === undefined) return [];
  }
  path.reverse();
  return path;
}

self.addEventListener("message", (event) => {
  if (event.data.type === "static-obstacles") {
    staticObstacles.load(event.data.bounds);
    return;
  }
  const { requestId, job } = event.data;
  try {
    self.postMessage({ requestId, path: findPath(job) });
  } catch (error) {
    self.postMessage({ requestId, path: [], error: String(error) });
  }
});
