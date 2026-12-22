export function getOutlyingLocalPosition(castle, x, z) {
  const deltaX = x - castle.x;
  const deltaZ = z - castle.z;
  return {
    x:
      castle.rotationCosine * deltaX -
      castle.rotationSine * deltaZ,
    z:
      castle.rotationSine * deltaX +
      castle.rotationCosine * deltaZ,
  };
}

export function getOutlyingWorldPosition(castle, localX, localZ) {
  return {
    x:
      castle.x +
      castle.rotationCosine * localX +
      castle.rotationSine * localZ,
    z:
      castle.z -
      castle.rotationSine * localX +
      castle.rotationCosine * localZ,
  };
}

export function isPhysicallyInsideOutlyingCastle(castle, npc) {
  const local = getOutlyingLocalPosition(castle, npc.x, npc.z);
  const interiorEdge = castle.wallHalfExtent - 2.1;
  return (
    Math.abs(local.x) < interiorEdge &&
    Math.abs(local.z) < interiorEdge
  );
}

export function getOutlyingGateAttackPosition(
  castle,
  slot,
  columnCount,
  slotSpacing,
  rankSpacing,
) {
  const rank = Math.floor(Math.max(0, slot) / columnCount);
  const column = Math.max(0, slot) % columnCount;
  return getOutlyingWorldPosition(
    castle,
    (column - (columnCount - 1) / 2) * slotSpacing,
    -castle.wallHalfExtent -
      3.5 -
      rank * rankSpacing,
  );
}

export function isAtOutlyingGateFront(castle, npc, gateRadius = 12) {
  const local = getOutlyingLocalPosition(castle, npc.x, npc.z);
  return (
    Math.abs(local.x) <= gateRadius &&
    local.z <= -castle.wallHalfExtent + 2 &&
    local.z >= -castle.wallHalfExtent - 12
  );
}

export function getOutlyingRampApproachPosition(castle, npc = null) {
  const rampStartZ = castle.ramp.centerZ - castle.ramp.length / 2;
  const rampBottomZ = rampStartZ - 1;
  if (!npc) return getOutlyingWorldPosition(castle, 0, rampBottomZ);
  const local = getOutlyingLocalPosition(castle, npc.x, npc.z);
  const side = local.x < 0 ? -1 : 1;
  const clearance =
    castle.wallHalfExtent + Math.max(4, castle.towerHalfWidth ?? 4.1) + 1.4;
  const clearedCorner = clearance - 0.65;
  if (
    Math.abs(local.x) < clearedCorner &&
    local.z > castle.wallHalfExtent + 1
  ) {
    return getOutlyingWorldPosition(
      castle,
      side * clearance,
      clearance,
    );
  }
  if (
    Math.abs(local.x) >= castle.wallHalfExtent + 1 &&
    local.z > -clearedCorner
  ) {
    return getOutlyingWorldPosition(
      castle,
      side * clearance,
      -clearance,
    );
  }
  return getOutlyingWorldPosition(castle, 0, rampBottomZ);
}

export function shouldApproachOutlyingGateFromRamp(castle, npc) {
  const local = getOutlyingLocalPosition(castle, npc.x, npc.z);
  const rampStartZ = castle.ramp.centerZ - castle.ramp.length / 2;
  const rampEndZ = castle.ramp.centerZ + castle.ramp.length / 2;
  const onRampApproach =
    Math.abs(local.x) <= castle.ramp.width / 2 + 0.4 &&
    local.z >= rampStartZ - 5 &&
    local.z <= rampEndZ + 1;
  return !isAtOutlyingGateFront(castle, npc) && !onRampApproach;
}

export function getOutlyingHallAttackPosition(
  castle,
  slot,
  columnCount,
  slotSpacing,
  rankSpacing,
) {
  const rank = Math.floor(Math.max(0, slot) / columnCount);
  const column = Math.max(0, slot) % columnCount;
  return getOutlyingWorldPosition(
    castle,
    (column - (columnCount - 1) / 2) * slotSpacing,
    8.8 - rank * rankSpacing,
  );
}
