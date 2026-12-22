export const CENTRAL_TOWER_MERLON_COUNT = 12;
export const CENTRAL_TOWER_MERLON_WIDTH = 2.8;
export const CENTRAL_TOWER_MERLON_HEIGHT = 0.9;
export const CENTRAL_TOWER_MERLON_RADIUS = 8.7;

const merlonCosines = new Float64Array(CENTRAL_TOWER_MERLON_COUNT);
const merlonSines = new Float64Array(CENTRAL_TOWER_MERLON_COUNT);
for (let index = 0; index < CENTRAL_TOWER_MERLON_COUNT; index += 1) {
  const angle = index * Math.PI * 2 / CENTRAL_TOWER_MERLON_COUNT;
  merlonCosines[index] = Math.cos(angle);
  merlonSines[index] = Math.sin(angle);
}

function lineHitsTowerMerlons(startX, startY, startZ, segmentX, segmentY, segmentZ, tower, scale, capTop, entry, exit, endFraction) {
  let verticalEntry = Math.max(entry, 0.01);
  let verticalExit = Math.min(exit, endFraction);
  if (Math.abs(segmentY) < 0.000001) {
    if (startY < capTop || startY > capTop + CENTRAL_TOWER_MERLON_HEIGHT) return false;
  } else {
    const first = (capTop - startY) / segmentY;
    const second = (capTop + CENTRAL_TOWER_MERLON_HEIGHT - startY) / segmentY;
    verticalEntry = Math.max(verticalEntry, Math.min(first, second));
    verticalExit = Math.min(verticalExit, Math.max(first, second));
  }
  if (verticalEntry > verticalExit) return false;

  const halfWidth = CENTRAL_TOWER_MERLON_WIDTH * scale / 2;
  const radius = CENTRAL_TOWER_MERLON_RADIUS * scale;
  for (let index = 0; index < CENTRAL_TOWER_MERLON_COUNT; index += 1) {
    const cosine = merlonCosines[index];
    const sine = merlonSines[index];
    const dx = startX - tower.x - cosine * radius;
    const dz = startZ - tower.z - sine * radius;
    const localX = cosine * dx - sine * dz;
    const localZ = sine * dx + cosine * dz;
    const deltaX = cosine * segmentX - sine * segmentZ;
    const deltaZ = sine * segmentX + cosine * segmentZ;
    let near = verticalEntry;
    let far = verticalExit;
    for (let axis = 0; axis < 2; axis += 1) {
      const start = axis === 0 ? localX : localZ;
      const delta = axis === 0 ? deltaX : deltaZ;
      if (Math.abs(delta) < 0.000001) {
        if (start < -halfWidth || start > halfWidth) {
          near = Infinity;
          break;
        }
        continue;
      }
      const first = (-halfWidth - start) / delta;
      const second = (halfWidth - start) / delta;
      near = Math.max(near, Math.min(first, second));
      far = Math.min(far, Math.max(first, second));
      if (near > far) break;
    }
    if (near <= far) return true;
  }
  return false;
}

export function lineHitsCentralTowers(startX, startY, startZ, endX, endY, endZ, towers, merlonsOnly = false, includeEnd = false) {
  if (!towers) return false;
  const { positions, outerRadius, upperOuterRadius, bodyHeight, scale } = towers;
  const segmentX = endX - startX;
  const segmentY = endY - startY;
  const segmentZ = endZ - startZ;
  for (const tower of positions) {
    const localStartX = startX - tower.x;
    const localStartZ = startZ - tower.z;
    const a = segmentX * segmentX + segmentZ * segmentZ;
    const b = 2 * (localStartX * segmentX + localStartZ * segmentZ);
    const c = localStartX * localStartX + localStartZ * localStartZ;
    const checkRadius = outerRadius + 1.4 * scale;
    const discriminant = b * b - 4 * a * (c - checkRadius * checkRadius);
    let entry = 0;
    let exit = 1;
    if (a < 0.000001) {
      if (c > checkRadius * checkRadius) continue;
    } else {
      if (discriminant < 0) continue;
      const root = Math.sqrt(discriminant);
      entry = Math.max(0, (-b - root) / (2 * a));
      exit = Math.min(1, (-b + root) / (2 * a));
      if (entry > exit) continue;
    }

    const capTop = bodyHeight + 1.4 * scale;
    if (lineHitsTowerMerlons(
      startX, startY, startZ, segmentX, segmentY, segmentZ,
      tower, scale, capTop, entry, exit, includeEnd ? 1 : 0.99,
    )) return true;
    if (merlonsOnly) continue;

    const lastSample = Math.min(exit, includeEnd ? 1 : 0.99);
    for (let sample = Math.max(entry, 0.01); sample <= lastSample;) {
      const x = startX + segmentX * sample;
      const y = startY + segmentY * sample;
      const z = startZ + segmentZ * sample;
      if (y >= 0 && y <= capTop) {
        const dx = x - tower.x;
        const dz = z - tower.z;
        const distance = Math.hypot(dx, dz);
        let radiusAtY;
        if (y <= bodyHeight) {
          const progress = y / bodyHeight;
          radiusAtY = (1 - progress) * outerRadius + progress * upperOuterRadius;
        } else {
          const capProgress = (y - bodyHeight) / (1.4 * scale);
          radiusAtY = (1 - capProgress) * upperOuterRadius + capProgress * outerRadius;
        }
        if (distance <= radiusAtY) return true;
      }
      if (sample === lastSample) break;
      const next = sample + 0.025;
      sample = includeEnd && next > lastSample ? lastSample : next;
    }
  }
  return false;
}
