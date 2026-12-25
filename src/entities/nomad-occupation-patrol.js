export function isNomadOccupationGroundPatrol(npc) {
  return npc.faction === "nomad-bandit" &&
    npc.occupationGarrison === true &&
    !npc.wallPatrolMode &&
    (npc.homeCastleId ? npc.garrisonLevel === "ground" : !(npc.wallSide >= 0));
}

export function startNomadOccupationPatrolPause(npc, randomValue) {
  if (!isNomadOccupationGroundPatrol(npc)) return false;
  if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue > 1) {
    throw new RangeError("Nomad occupation patrol random values must be in [0, 1].");
  }
  npc.pauseRemaining = 5 + randomValue * 10;
  npc.garrisonTargetPause = npc.pauseRemaining;
  npc.stationaryAtGoal = true;
  npc.moving = false;
  npc.movementState = "idle";
  return true;
}

export function holdNomadOccupationPatrol(npc, delta) {
  if (!isNomadOccupationGroundPatrol(npc)) return false;
  const remaining = npc.pauseRemaining ?? npc.garrisonTargetPause ?? 0;
  if (remaining <= 0) return false;
  npc.pauseRemaining = Math.max(0, remaining - delta);
  npc.garrisonTargetPause = npc.pauseRemaining;
  npc.stationaryAtGoal = npc.pauseRemaining > 0;
  npc.moving = false;
  npc.movementState = "idle";
  return true;
}
