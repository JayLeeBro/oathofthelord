export function getOutlyingGateAttackers(
  castle,
  combatants,
  player = null,
  playerIsEnemy = false,
) {
  if (
    castle.gateDestroyed ||
    castle.gateOpenAmount >= 0.95
  ) {
    return [];
  }
  const attackers = [];
  for (const npc of combatants) {
    if (
      npc.alive &&
      (
        npc.playerRecruited
          ? npc.faction !== castle.faction
          : npc.targetCastleId === castle.id
      ) &&
      isNearFrontGate(castle, npc)
    ) {
      attackers.push(npc);
    }
  }
  if (
    (playerIsEnemy || player?.testEnemyMode === true) &&
    player?.alive &&
    player.isPlayer &&
    player.faction !== castle.faction &&
    isNearFrontGate(castle, player)
  ) {
    attackers.push(player);
  }
  return attackers.sort((left, right) =>
    Math.hypot(
      left.x - castle.x,
      left.z - castle.z,
    ) -
    Math.hypot(
      right.x - castle.x,
      right.z - castle.z,
    )
  );
}

export function getOutlyingRockThrowPosition(
  castle,
  target,
  rank,
) {
  const deltaX = target.x - castle.x;
  const deltaZ = target.z - castle.z;
  const localX =
    castle.rotationCosine * deltaX -
    castle.rotationSine * deltaZ;
  const side = Math.sign(localX) || (rank % 2 === 0 ? -1 : 1);
  const throwLocalX =
    side * Math.min(7.5, 5 + rank * 1.4);
  const throwLocalZ = -castle.wallHalfExtent;
  return {
    x:
      castle.x +
      castle.rotationCosine * throwLocalX +
      castle.rotationSine * throwLocalZ,
    z:
      castle.z -
      castle.rotationSine * throwLocalX +
      castle.rotationCosine * throwLocalZ,
  };
}

export function getOutlyingRockDefenders(
  castle,
  combatants,
  limit,
) {
  return combatants
    .filter((npc) =>
      npc.alive &&
      npc.homeCastleId === castle.id &&
      npc.garrisonLevel === "wall" &&
      npc.primaryWeaponType >= 2
    )
    .sort((left, right) => {
      const leftDistance = getDistanceToFrontWall(castle, left);
      const rightDistance = getDistanceToFrontWall(castle, right);
      return leftDistance - rightDistance;
    })
    .slice(0, limit);
}

export function getOutlyingRockOrigin(castle, soldier) {
  return {
    x: soldier.x - castle.rotationSine * 0.72,
    y: soldier.groundY + 1.32,
    z: soldier.z - castle.rotationCosine * 0.72,
  };
}

export function getOutlyingRockThrowVelocity(
  origin,
  target,
  gravity,
) {
  const flightTime =
    1.55 +
    Math.hypot(target.x - origin.x, target.z - origin.z) * 0.08;
  return {
    x: (target.x - origin.x) / flightTime,
    y:
      (
        target.groundY +
        0.82 -
        origin.y +
        gravity * flightTime * flightTime / 2
      ) /
      flightTime,
    z: (target.z - origin.z) / flightTime,
  };
}

function getDistanceToFrontWall(castle, npc) {
  const deltaX = npc.x - castle.x;
  const deltaZ = npc.z - castle.z;
  const localX =
    castle.rotationCosine * deltaX -
    castle.rotationSine * deltaZ;
  const localZ =
    castle.rotationSine * deltaX +
    castle.rotationCosine * deltaZ;
  return Math.hypot(
    localX,
    localZ + castle.wallHalfExtent,
  );
}

function isNearFrontGate(castle, npc) {
  const deltaX = npc.x - castle.x;
  const deltaZ = npc.z - castle.z;
  const localX =
    castle.rotationCosine * deltaX -
    castle.rotationSine * deltaZ;
  const localZ =
    castle.rotationSine * deltaX +
    castle.rotationCosine * deltaZ;
  return (
    Math.abs(localX) <= 14 &&
    localZ <= -castle.wallHalfExtent + 1 &&
    localZ >= -castle.wallHalfExtent - 16
  );
}
