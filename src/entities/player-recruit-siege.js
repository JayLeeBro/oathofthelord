export const PLAYER_RECRUIT_SIEGE_RANGE = 20;

export function isPlayerRecruitSiegeActive(order, playerX, playerZ) {
  if (!order) return false;
  if (order.bounds) {
    const bounds = order.bounds;
    const dx = playerX - bounds.x;
    const dz = playerZ - bounds.z;
    const localX = bounds.cosine * dx - bounds.sine * dz;
    const localZ = bounds.sine * dx + bounds.cosine * dz;
    return Math.hypot(
      Math.max(bounds.minX - localX, 0, localX - bounds.maxX),
      Math.max(bounds.minZ - localZ, 0, localZ - bounds.maxZ),
    ) <= PLAYER_RECRUIT_SIEGE_RANGE;
  }
  return Math.hypot(playerX - order.x, playerZ - order.z) <= PLAYER_RECRUIT_SIEGE_RANGE;
}

function lineRectangleHit(x, z, dx, dz, minX, maxX, minZ, maxZ) {
  let near = -Infinity;
  let far = Infinity;
  if (Math.abs(dx) < 0.000001) {
    if (x < minX || x > maxX) return Infinity;
  } else {
    const a = (minX - x) / dx;
    const b = (maxX - x) / dx;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  if (Math.abs(dz) < 0.000001) {
    if (z < minZ || z > maxZ) return Infinity;
  } else {
    const a = (minZ - z) / dz;
    const b = (maxZ - z) / dz;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  if (far < near || far < 0) return Infinity;
  return near >= 0 ? near : far;
}

export function findPlayerSiegeSwordHit(
  player, directionX, directionZ, central, castles, output,
) {
  const magnitude = Math.hypot(directionX, directionZ);
  if (magnitude < 0.000001) return false;
  const dx = directionX / magnitude;
  const dz = directionZ / magnitude;
  const swordY = player.y + 1.05;
  let best = 2.25;
  let found = false;
  const consider = (distance, castleId, targetType, x, z, cosine, sine, minX, maxX, minZ, maxZ) => {
    if (!(distance >= 0 && distance < best)) return;
    best = distance;
    output.targetCastleId = castleId;
    output.targetType = targetType;
    output.x = player.x + dx * distance;
    output.z = player.z + dz * distance;
    output.bounds = { x, z, cosine, sine, minX, maxX, minZ, maxZ };
    found = true;
  };
  if (central.faction !== "lord") {
    if (
      !central.gateDestroyed && central.gateHealth > 0 &&
      central.gateOpenAmount < 0.95 &&
      swordY >= central.gateGroundY && swordY <= central.gateTopY
    ) {
      consider(lineRectangleHit(
        player.x, player.z, dx, dz,
        -central.gateHalfWidth, central.gateHalfWidth,
        central.gateZ - central.gateHalfDepth,
        central.gateZ + central.gateHalfDepth,
      ), "central", "gate", 0, 0, 1, 0,
      -central.gateHalfWidth, central.gateHalfWidth,
      central.gateZ - central.gateHalfDepth, central.gateZ + central.gateHalfDepth);
    }
    if (swordY >= central.hallGroundY && swordY <= central.hallTopY) {
      consider(lineRectangleHit(
        player.x, player.z, dx, dz,
        central.hallX - central.hallHalfWidth,
        central.hallX + central.hallHalfWidth,
        central.hallZ - central.hallHalfDepth,
        central.hallZ + central.hallHalfDepth,
      ), "central", "hall", 0, 0, 1, 0,
      central.hallX - central.hallHalfWidth, central.hallX + central.hallHalfWidth,
      central.hallZ - central.hallHalfDepth, central.hallZ + central.hallHalfDepth);
    }
  }
  for (const castle of castles) {
    if (castle.faction === "lord") continue;
    const deltaX = player.x - castle.x;
    const deltaZ = player.z - castle.z;
    const localX = castle.rotationCosine * deltaX - castle.rotationSine * deltaZ;
    const localZ = castle.rotationSine * deltaX + castle.rotationCosine * deltaZ;
    const localDX = castle.rotationCosine * dx - castle.rotationSine * dz;
    const localDZ = castle.rotationSine * dx + castle.rotationCosine * dz;
    const groundY = castle.groundY + castle.foundationHeight;
    if (
      !castle.gateDestroyed && castle.gateHealth > 0 &&
      castle.gateOpenAmount < 0.95 &&
      swordY >= groundY && swordY <= groundY + 5.8
    ) {
      const gateZ = -castle.wallHalfExtent - 2.05;
      consider(lineRectangleHit(
        localX, localZ, localDX, localDZ, -4.25, 4.25, gateZ - 0.45, gateZ + 0.45,
      ), castle.id, "gate", castle.x, castle.z, castle.rotationCosine, castle.rotationSine,
      -4.25, 4.25, gateZ - 0.45, gateZ + 0.45);
    }
    if (castle.health > 0 && swordY >= groundY && swordY <= groundY + 7) {
      consider(lineRectangleHit(
        localX, localZ, localDX, localDZ, -8, 8, 10, 20,
      ), castle.id, "hall", castle.x, castle.z, castle.rotationCosine, castle.rotationSine,
      -8, 8, 10, 20);
    }
  }
  return found;
}
