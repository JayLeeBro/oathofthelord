import { banditCamp } from "../config/game-config.js";

const CAMP_RADIUS = 9;
const MIN_CAMP_SPACING = 50;
const MAX_PLACEMENT_ATTEMPTS = 1000;

function randomUnit(random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Camp placement random values must be in [0, 1).");
  }
  return value;
}

function intersectsBox(x, z, radius, box) {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  return (x - closestX) ** 2 + (z - closestZ) ** 2 <= radius ** 2;
}

function tryBanditCampLocation({
  random,
  halfExtent,
  viewer,
  viewDistance,
  castles,
  villagePoints,
  obstacles,
  onRoad,
  getTerrainHeight,
  isOccupied,
}, existingCamps) {
  const limit = halfExtent - CAMP_RADIUS;
  const x = (randomUnit(random) * 2 - 1) * limit;
  const z = (randomUnit(random) * 2 - 1) * limit;
  if (Math.hypot(x - viewer.x, z - viewer.z) <= viewDistance + CAMP_RADIUS) return null;
  if (castles.some((castle) => Math.hypot(x - castle.x, z - castle.z) < castle.clearance + CAMP_RADIUS)) return null;
  if (villagePoints.some((point) => Math.hypot(x - point.x, z - point.z) < 70 + CAMP_RADIUS)) return null;
  if (existingCamps.some((camp) => Math.hypot(x - camp.x, z - camp.z) < MIN_CAMP_SPACING)) return null;
  if (onRoad(x, z, CAMP_RADIUS)) return null;
  if (obstacles.some((box) => intersectsBox(x, z, CAMP_RADIUS, box))) return null;
  if (isOccupied?.(x, z, CAMP_RADIUS)) return null;

  const y = getTerrainHeight(x, z);
  if (!Number.isFinite(y)) return null;
  for (let sample = 0; sample < 8; sample += 1) {
    const angle = sample * Math.PI / 4;
    const height = getTerrainHeight(
      x + Math.cos(angle) * CAMP_RADIUS,
      z + Math.sin(angle) * CAMP_RADIUS,
    );
    if (!Number.isFinite(height) || Math.abs(height - y) > 1) {
      return null;
    }
  }
  return { x, y, z };
}

export function findBanditCampLocation(options, existingCamps, maxAttempts) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("Camp placement attempts must be a positive integer.");
  }
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const location = tryBanditCampLocation(options, existingCamps);
    if (location) return location;
  }
  return null;
}

export function selectBanditCampLocations(options) {
  const count = banditCamp.initialMinimum +
    Math.floor(randomUnit(options.random) * (banditCamp.maximum - banditCamp.initialMinimum + 1));
  const locations = [];
  for (let attempt = 0; attempt < MAX_PLACEMENT_ATTEMPTS && locations.length < count; attempt += 1) {
    const location = tryBanditCampLocation(options, locations);
    if (location) locations.push(location);
  }

  if (locations.length !== count) {
    throw new Error(`Unable to place ${count} bandit camps after ${MAX_PLACEMENT_ATTEMPTS} attempts.`);
  }
  return locations;
}
