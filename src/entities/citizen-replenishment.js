export function createCitizenReplenishment() {
  return { remaining: null };
}

export function advanceCitizenReplenishment(state, delta, citizens, random) {
  if (!Number.isFinite(delta) || delta < 0 ||
      !Number.isInteger(citizens) || citizens < 0) {
    throw new RangeError("Citizen replenishment requires non-negative time and population.");
  }
  if (citizens >= 20) {
    state.remaining = null;
    return false;
  }
  if (state.remaining === null) {
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      throw new RangeError("Citizen replenishment random values must be in [0, 1).");
    }
    state.remaining = (5 + Math.floor(sample * 6)) * 60;
    return false;
  }
  state.remaining = Math.max(0, state.remaining - delta);
  return state.remaining === 0;
}

export function completeCitizenReplenishment(state) {
  state.remaining = null;
}

export function findVillageCitizenSpawnPosition(workPoints, random, isWalkable) {
  if (workPoints.length === 0) return null;
  const firstPoint = Math.floor(random() * workPoints.length);
  const angleOffset = random() * Math.PI * 2;
  for (let attempt = 0; attempt < workPoints.length * 8; attempt += 1) {
    const workPointIndex = (firstPoint + attempt % workPoints.length) % workPoints.length;
    const workPoint = workPoints[workPointIndex];
    const ring = Math.floor(attempt / workPoints.length);
    const angle = angleOffset + ring * Math.PI / 4;
    const distance = 4.5 + (ring % 3) * 2;
    const position = {
      x: workPoint.x + Math.cos(angle) * distance,
      z: workPoint.z + Math.sin(angle) * distance,
      workPointIndex,
    };
    if (isWalkable(position)) return position;
  }
  return null;
}
