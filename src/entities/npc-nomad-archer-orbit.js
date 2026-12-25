const ORBIT_RADIUS = 12;
const ORBIT_ANGLE = Math.PI / 4;
const TARGET_REPLAN_DISTANCE = 4;
const REPLAN_DELAY = 0.75;

export function updateNomadArcherOrbit(npc, target, delta, isWalkable) {
  if (
    !npc.nomadBandit || npc.mount?.phase !== "mounted" ||
    npc.weaponType !== 3 || !target?.alive
  ) {
    npc.nomadOrbitActive = false;
    return false;
  }

  npc.nomadOrbitRetry = Math.max(0, (npc.nomadOrbitRetry ?? 0) - delta);
  const targetChanged = npc.nomadOrbitTargetIndex !== target.index;
  const destinationReached = npc.nomadOrbitActive &&
    Math.hypot(npc.nomadOrbitX - npc.x, npc.nomadOrbitZ - npc.z) <= 1;
  const targetMoved = npc.nomadOrbitActive &&
    Math.hypot(target.x - npc.nomadOrbitCenterX, target.z - npc.nomadOrbitCenterZ) >= TARGET_REPLAN_DISTANCE;
  if (
    !targetChanged && !destinationReached &&
    (!targetMoved || npc.nomadOrbitRetry > 0) &&
    (npc.nomadOrbitActive || npc.nomadOrbitRetry > 0)
  ) return npc.nomadOrbitActive;

  const dx = npc.x - target.x;
  const dz = npc.z - target.z;
  const distance = Math.hypot(dx, dz);
  const radialX = distance > 0.001 ? dx / distance : 1;
  const radialZ = distance > 0.001 ? dz / distance : 0;
  const preferredSide = npc.nomadOrbitSide === -1 || npc.nomadOrbitSide === 1
    ? npc.nomadOrbitSide
    : npc.index % 2 === 0 ? 1 : -1;
  const radius = distance > ORBIT_RADIUS * 1.8
    ? Math.max(ORBIT_RADIUS, distance - 10)
    : ORBIT_RADIUS;
  const cosine = Math.cos(ORBIT_ANGLE);
  const sine = Math.sin(ORBIT_ANGLE);
  npc.nomadOrbitTargetIndex = target.index;
  npc.nomadOrbitRetry = REPLAN_DELAY;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const side = attempt === 0 ? preferredSide : -preferredSide;
    const x = target.x + (radialX * cosine - radialZ * sine * side) * radius;
    const z = target.z + (radialZ * cosine + radialX * sine * side) * radius;
    if (!isWalkable(npc, x, z)) continue;
    npc.nomadOrbitSide = side;
    npc.nomadOrbitX = x;
    npc.nomadOrbitZ = z;
    npc.nomadOrbitCenterX = target.x;
    npc.nomadOrbitCenterZ = target.z;
    npc.nomadOrbitActive = true;
    return true;
  }
  npc.nomadOrbitActive = false;
  return false;
}
