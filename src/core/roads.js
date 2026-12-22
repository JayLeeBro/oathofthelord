import { OUTLYING_CASTLE_LAYOUTS } from "../data/outlying-castles.js";

export const roadRadius = 3;
export const roads = [];
const cells = new Map();
const cellKey = (x, z) => Math.floor(x / 32) + 1024 * Math.floor(z / 32);

function connect(x, z, endX, endZ) {
  const length = Math.hypot(endX - x, endZ - z);
  const dx = (endX - x) / length;
  const dz = (endZ - z) / length;
  const road = { x, z, endX, endZ, dx, dz, length };
  roads.push(road);
  // Index the centreline and its neighbouring cells once, including junctions.
  for (let d = 0; d <= length + 12; d += 12) {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const key = cellKey(x + dx * d + i * 32, z + dz * d + j * 32);
        if (!cells.has(key)) cells.set(key, []);
        const bucket = cells.get(key);
        if (bucket[bucket.length - 1] !== road) bucket.push(road);
      }
    }
  }
}

connect(0, -34, 0, -550);
for (const side of [-1, 1]) {
  for (const extent of [38, 550]) {
    connect(-extent, side * extent, extent, side * extent);
    connect(side * extent, -extent, side * extent, extent);
  }
}
for (const castle of OUTLYING_CASTLE_LAYOUTS) {
  const x = Math.sign(castle.x);
  const z = Math.sign(castle.z);
  connect(x * 38, z * 38, x * 550, z * 550);
  connect(x * 550, z * 550,
    castle.x - Math.sin(castle.rotationY) * 52,
    castle.z - Math.cos(castle.rotationY) * 52);
}

function project(road, x, z) {
  return Math.max(0, Math.min(road.length,
    (x - road.x) * road.dx + (z - road.z) * road.dz));
}

export function onRoad(x, z, clearance = 0) {
  const nearby = cells.get(cellKey(x, z));
  if (!nearby) return false;
  const radius = roadRadius + clearance;
  for (let i = 0; i < nearby.length; i++) {
    const road = nearby[i];
    const t = project(road, x, z);
    const dx = x - road.x - road.dx * t;
    const dz = z - road.z - road.dz * t;
    if (dx * dx + dz * dz <= radius * radius) return true;
  }
  return false;
}

export function roadCost(x, z) {
  return onRoad(x, z) ? 1 : 1.35;
}

// A clear line of sight normally bypasses A*. Steer toward a useful road
// without replacing the AI goal or committing to a detour away from it.
export function roadWaypoint(x, z, goalX, goalZ, result) {
  const nearby = cells.get(cellKey(x, z));
  if (!nearby) return false;
  const distance = Math.hypot(goalX - x, goalZ - z);
  if (distance < 8) return false;
  let best = 0;
  for (let i = 0; i < nearby.length; i++) {
    const road = nearby[i];
    const t = project(road, x, z);
    const lateral = Math.hypot(x - road.x - road.dx * t, z - road.z - road.dz * t);
    if (lateral > 14) continue;
    const advance = Math.max(-28, Math.min(28, project(road, goalX, goalZ) - t));
    if (Math.abs(advance) < 4) continue;
    const tx = road.x + road.dx * (t + advance);
    const tz = road.z + road.dz * (t + advance);
    const progress = distance - Math.hypot(goalX - tx, goalZ - tz);
    const score = progress - Math.abs(advance) * 0.72 - lateral * 0.45;
    if (score <= best) continue;
    best = score;
    const step = lateral > roadRadius ? advance * 0.4 : advance;
    result.x = road.x + road.dx * (t + step);
    result.z = road.z + road.dz * (t + step);
  }
  return best > 0;
}
