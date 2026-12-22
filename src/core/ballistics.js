export const projectileGravity = 9.8;
export const bowArrowSpeed = 34;
export const crossbowBoltSpeed = 57;
export const projectileMaxAge = 5;

export function blocksRangedLineOfSight(box) {
  return box.blocksRangedLineOfSight !== false;
}

export function calculateProjectileVelocity(
  origin,
  target,
  targetVelocity,
  speed,
  gravity = projectileGravity,
) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const speedError = (time) => {
    const vx = dx / time + targetVelocity.x;
    const vy = dy / time + gravity * time / 2;
    const vz = dz / time + targetVelocity.z;
    return vx * vx + vy * vy + vz * vz - speed * speed;
  };

  let previousTime = 0;
  for (let step = 1; step <= 250; step += 1) {
    const time = projectileMaxAge * step / 250;
    if (speedError(time) <= 0) {
      let low = previousTime;
      let high = time;
      for (let iteration = 0; iteration < 30; iteration += 1) {
        const mid = (low + high) / 2;
        if (speedError(mid) > 0) low = mid;
        else high = mid;
      }
      const flightTime = high;
      return {
        x: dx / flightTime + targetVelocity.x,
        y: dy / flightTime + gravity * flightTime / 2,
        z: dz / flightTime + targetVelocity.z,
        flightTime,
      };
    }
    previousTime = time;
  }
  return null;
}

export function segmentHitsSphere(start, end, center, radius) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  const projection = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((center.x - start.x) * dx + (center.y - start.y) * dy + (center.z - start.z) * dz) /
      lengthSquared,
  ));
  return Math.hypot(
    start.x + dx * projection - center.x,
    start.y + dy * projection - center.y,
    start.z + dz * projection - center.z,
  ) < radius;
}
