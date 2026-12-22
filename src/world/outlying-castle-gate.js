import * as THREE from "three";

const GATE_DEPTH = 0.9;
const GATE_HALF_WIDTH = 4.25;
const GATE_HEIGHT = 5.8;

export function getOutlyingCastleLocalPoint(castle, x, z) {
  const deltaX = x - castle.x;
  const deltaZ = z - castle.z;
  return {
    x: castle.rotationCosine * deltaX - castle.rotationSine * deltaZ,
    z: castle.rotationSine * deltaX + castle.rotationCosine * deltaZ,
  };
}

export function getOutlyingCastleGateDistance(castle, x, z) {
  const local = getOutlyingCastleLocalPoint(castle, x, z);
  return Math.hypot(
    local.x,
    local.z + castle.wallHalfExtent + 2.05,
  );
}

export function findOutlyingCastleGateAttackTarget(
  castles,
  playerX,
  playerZ,
  directionX,
  directionZ,
  playerFaction,
  maximumDistance = 2.25,
) {
  let target = null;
  let bestScore = Infinity;
  for (const castle of castles) {
    if (
      castle.gateDestroyed ||
      castle.gateHealth <= 0 ||
      castle.gateOpenAmount >= 0.95 ||
      castle.faction === playerFaction
    ) continue;
    const localZ = -castle.wallHalfExtent - 2.05;
    const gateX =
      castle.x +
      castle.rotationCosine * 0 +
      castle.rotationSine * localZ;
    const gateZ =
      castle.z +
      -castle.rotationSine * 0 +
      castle.rotationCosine * localZ;
    const dx = gateX - playerX;
    const dz = gateZ - playerZ;
    const distance = Math.hypot(dx, dz);
    if (distance > maximumDistance || distance < 0.01) continue;
    const forward = dx * directionX + dz * directionZ;
    if (forward <= 0) continue;
    const score =
      Math.hypot(
        dx - directionX * forward,
        dz - directionZ * forward,
      ) + distance * 0.08;
    if (score < bestScore && score <= 1.15) {
      bestScore = score;
      target = castle;
    }
  }
  return target;
}

export function getOutlyingCastleNavigationSurfaces(castle) {
  const rampStartZ = castle.ramp.centerZ - castle.ramp.length / 2;
  const rampEndZ = castle.ramp.centerZ + castle.ramp.length / 2;
  const common = {
    x: castle.x,
    z: castle.z,
    rotationCosine: castle.rotationCosine,
    rotationSine: castle.rotationSine,
  };
  const platformHeight = castle.groundY + castle.foundationHeight;
  return [
    {
      ...common,
      kind: "ramp",
      halfWidth: castle.ramp.width / 2,
      startZ: rampStartZ,
      endZ: rampEndZ,
      bottomY: castle.ramp.bottomGroundY,
      topY: platformHeight,
    },
    {
      ...common,
      kind: "platform",
      halfWidth: castle.wallHalfExtent + 4,
      startZ: -castle.wallHalfExtent - 4,
      endZ: castle.wallHalfExtent + 4,
      topY: platformHeight,
    },
  ];
}

export function isOutlyingCastleGateBlocked(
  castle,
  x,
  z,
  y,
  height,
  radius = 0,
) {
  if (
    castle.gateDestroyed ||
    castle.gateOpenAmount >= 0.95
  ) {
    return false;
  }
  const local = getOutlyingCastleLocalPoint(castle, x, z);
  const groundY = castle.groundY + castle.foundationHeight;
  return (
    Math.abs(local.x) <= GATE_HALF_WIDTH + radius &&
    Math.abs(local.z + castle.wallHalfExtent + 2.05) <= GATE_DEPTH / 2 + radius &&
    y + height > groundY &&
    y < groundY + GATE_HEIGHT
  );
}

export function updateOutlyingCastleGate(castle, delta, damping) {
  if (castle.gateHealth <= 0 && !castle.gateDestroyed) {
    castle.gateDestroyed = true;
    castle.gateCollapseProgress = 0;
    castle.gateTargetOpenAmount = 0;
  }
  castle.gateOpenAmount = THREE.MathUtils.damp(
    castle.gateOpenAmount,
    castle.gateTargetOpenAmount,
    damping,
    delta,
  );
  if (castle.gateDestroyed) {
    castle.gateCollapseProgress = Math.min(
      1,
      castle.gateCollapseProgress + delta / 1.35,
    );
  }
  for (const door of castle.gateDoors) {
    if (!castle.gateDestroyed) {
      door.visible = true;
      door.position.y = door.userData.baseY + castle.foundationHeight;
      door.rotation.y =
        -door.userData.side * castle.gateOpenAmount * Math.PI / 2;
      const hitPulse =
        Math.sin(
          (1 - castle.gateHitAnimationTimer / castle.gateHitAnimationDuration) *
          Math.PI * 5
        ) *
        castle.gateHitAnimationTimer /
        castle.gateHitAnimationDuration;
      door.rotation.z =
        door.userData.side === castle.gateHitSide ? hitPulse * 0.018 : hitPulse * 0.004;
      continue;
    }
    if (castle.gateCollapseProgress < 0.82) {
      const collapse = THREE.MathUtils.smoothstep(
        castle.gateCollapseProgress / 0.82,
        0,
        1,
      );
      door.visible = true;
      door.rotation.z = door.userData.side * collapse * Math.PI * 0.78;
      door.position.y =
        door.userData.baseY + castle.foundationHeight - collapse * 5.2;
    } else {
      door.visible = false;
    }
  }
  castle.gateHitAnimationTimer = Math.max(
    0,
    castle.gateHitAnimationTimer - delta,
  );
}
