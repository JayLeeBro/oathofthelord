const VILLAGE_THREAT_RADIUS = 60;
const ESCAPE_CLEARANCE = 30;

export function isCitizenBanditThreat(bandit, citizen, faction = bandit.faction) {
  return Boolean(
    bandit.alive &&
    bandit.role === "bandit" &&
    !bandit.occupationGarrison &&
    (faction === "bandit" ||
      (faction === "nomad-bandit" && !citizen.homeCastleId))
  );
}

export function isCentralRefugeEnemy(npc, faction = npc.faction) {
  return Boolean(
    npc.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    faction &&
    faction !== "lord" &&
    faction !== "civilian"
  );
}

export function hasCentralRefugeDanger(npcs, villagePoints, castleRadius, getFaction) {
  const castleRadiusSquared = castleRadius * castleRadius;
  const villageRadiusSquared = VILLAGE_THREAT_RADIUS * VILLAGE_THREAT_RADIUS;
  for (const npc of npcs) {
    if (!isCentralRefugeEnemy(npc, getFaction(npc))) continue;
    if (npc.x * npc.x + npc.z * npc.z <= castleRadiusSquared) return true;
    for (const point of villagePoints) {
      const dx = npc.x - point.x;
      const dz = npc.z - point.z;
      if (dx * dx + dz * dz <= villageRadiusSquared) return true;
    }
  }
  return false;
}

export function chooseCitizenEscapePoint(
  villagePoints, castleRadius, worldHalfExtent, random, isWalkable, result,
) {
  if (!villagePoints?.length || !Number.isFinite(castleRadius) ||
      !Number.isFinite(worldHalfExtent)) {
    throw new TypeError("Outside refuge requires village points and valid world bounds.");
  }
  let centerX = 0;
  let centerZ = 0;
  for (const point of villagePoints) {
    centerX += point.x;
    centerZ += point.z;
  }
  centerX /= villagePoints.length;
  centerZ /= villagePoints.length;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const directionX = Math.cos(angle);
    const directionZ = Math.sin(angle);
    let distance = 0;
    for (let index = -1; index < villagePoints.length; index += 1) {
      const point = index < 0 ? null : villagePoints[index];
      const dx = centerX - (point?.x ?? 0);
      const dz = centerZ - (point?.z ?? 0);
      const radius = (point ? VILLAGE_THREAT_RADIUS : castleRadius) + ESCAPE_CLEARANCE;
      const projection = dx * directionX + dz * directionZ;
      const discriminant = projection * projection - (dx * dx + dz * dz - radius * radius);
      if (discriminant >= 0) {
        distance = Math.max(distance, -projection + Math.sqrt(discriminant));
      }
    }
    distance += 4 + random() * 12;
    const x = centerX + directionX * distance;
    const z = centerZ + directionZ * distance;
    if (Math.abs(x) > worldHalfExtent || Math.abs(z) > worldHalfExtent ||
        !isWalkable(x, z)) continue;
    result.x = x;
    result.z = z;
    return true;
  }
  return false;
}
