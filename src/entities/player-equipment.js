import { getNomadRiderHeightOffset } from "./nomad-rider-height.js";

export const PLAYER_BOLT_BLOCKED_NOTICE_SECONDS = 0.03;

export function createPlayerEquipment() {
  return { weaponsAcquired: false, crossbow: false, bow: false, torch: false };
}

export function takePlayerWeapons(equipment) {
  if (equipment.weaponsAcquired) return false;
  equipment.weaponsAcquired = true;
  return true;
}

export function togglePlayerCrossbow(equipment) {
  if (!equipment.weaponsAcquired) return false;
  equipment.crossbow = !equipment.crossbow;
  if (equipment.crossbow) {
    equipment.bow = false;
    equipment.torch = false;
  }
  return equipment.crossbow;
}

export function togglePlayerBow(equipment) {
  if (!equipment.weaponsAcquired) return false;
  equipment.bow = !equipment.bow;
  if (equipment.bow) {
    equipment.crossbow = false;
    equipment.torch = false;
  }
  return equipment.bow;
}

export function togglePlayerTorch(equipment) {
  equipment.torch = !equipment.torch;
  if (equipment.torch) {
    equipment.crossbow = false;
    equipment.bow = false;
  }
  return equipment.torch;
}

let scanStartX = 0;
let scanStartY = 0;
let scanStartZ = 0;
let scanDeltaX = 0;
let scanDeltaY = 0;
let scanDeltaZ = 0;
let scanResult = null;

function considerBoltEllipsoid(npc, centerY, radiusX, radiusY, radiusZ, heading, hitMount) {
  const cosine = heading === 0 ? 1 : Math.cos(heading);
  const sine = heading === 0 ? 0 : Math.sin(heading);
  const offsetX = scanStartX - npc.x;
  const offsetZ = scanStartZ - npc.z;
  const x = (cosine * offsetX - sine * offsetZ) / radiusX;
  const y = (scanStartY - centerY) / radiusY;
  const z = (sine * offsetX + cosine * offsetZ) / radiusZ;
  const dx = (cosine * scanDeltaX - sine * scanDeltaZ) / radiusX;
  const dy = scanDeltaY / radiusY;
  const dz = (sine * scanDeltaX + cosine * scanDeltaZ) / radiusZ;
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  const c = x * x + y * y + z * z - 1;
  let fraction = 0;
  if (c > 0) {
    if (lengthSquared === 0) return;
    const b = x * dx + y * dy + z * dz;
    const discriminant = b * b - lengthSquared * c;
    if (discriminant < 0) return;
    fraction = (-b - Math.sqrt(discriminant)) / lengthSquared;
    if (fraction < 0 || fraction > 1) return;
  }
  if (fraction < scanResult.fraction) {
    scanResult.target = npc;
    scanResult.fraction = fraction;
    scanResult.hitMount = hitMount;
  }
}

function considerBoltTarget(npc) {
  if (!npc.alive) return;
  considerBoltEllipsoid(
    npc, npc.groundY + getNomadRiderHeightOffset(npc) + 0.82,
    0.62, 0.62, 0.62, 0, false,
  );
  if (npc.nomadBandit && npc.mount?.phase === "mounted") {
    considerBoltEllipsoid(
      npc, npc.groundY + 1.22, 0.43, 0.46, 0.96,
      Number.isFinite(npc.heading) ? npc.heading : 0, true,
    );
  }
}

function beginBoltScan(projectile, startX, startY, startZ, result) {
  scanStartX = startX;
  scanStartY = startY;
  scanStartZ = startZ;
  scanDeltaX = projectile.x - startX;
  scanDeltaY = projectile.y - startY;
  scanDeltaZ = projectile.z - startZ;
  result.target = null;
  result.fraction = Infinity;
  result.hitMount = false;
  scanResult = result;
}

export function findNPCTargetBoltHit(target, projectile, startX, startY, startZ, result) {
  beginBoltScan(projectile, startX, startY, startZ, result);
  considerBoltTarget(target);
  return result.target;
}

export function findPlayerBoltHit(grid, projectile, startX, startY, startZ, result) {
  beginBoltScan(projectile, startX, startY, startZ, result);
  grid.forEachNearby(
    startX + scanDeltaX * 0.5,
    startZ + scanDeltaZ * 0.5,
    Math.hypot(scanDeltaX, scanDeltaZ) * 0.5 + 2.2,
    considerBoltTarget,
  );
  return result.target;
}
