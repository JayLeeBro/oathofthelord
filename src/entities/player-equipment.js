export const PLAYER_BOLT_BLOCKED_NOTICE_SECONDS = 0.03;

export function createPlayerEquipment() {
  return { weaponsAcquired: false, crossbow: false, torch: false };
}

export function takePlayerWeapons(equipment) {
  if (equipment.weaponsAcquired) return false;
  equipment.weaponsAcquired = true;
  return true;
}

export function togglePlayerCrossbow(equipment) {
  if (!equipment.weaponsAcquired) return false;
  equipment.crossbow = !equipment.crossbow;
  if (equipment.crossbow) equipment.torch = false;
  return equipment.crossbow;
}

export function togglePlayerTorch(equipment) {
  equipment.torch = !equipment.torch;
  if (equipment.torch) equipment.crossbow = false;
  return equipment.torch;
}

let scanStartX = 0;
let scanStartY = 0;
let scanStartZ = 0;
let scanDeltaX = 0;
let scanDeltaY = 0;
let scanDeltaZ = 0;
let scanLengthSquared = 0;
let scanResult = null;

function considerBoltTarget(npc) {
  if (!npc.alive) return;
  const x = scanStartX - npc.x;
  const y = scanStartY - (npc.groundY + 0.82);
  const z = scanStartZ - npc.z;
  const c = x * x + y * y + z * z - 0.62 * 0.62;
  let fraction = 0;
  if (c > 0) {
    if (scanLengthSquared === 0) return;
    const b = x * scanDeltaX + y * scanDeltaY + z * scanDeltaZ;
    const discriminant = b * b - scanLengthSquared * c;
    if (discriminant < 0) return;
    fraction = (-b - Math.sqrt(discriminant)) / scanLengthSquared;
    if (fraction < 0 || fraction > 1) return;
  }
  if (fraction < scanResult.fraction) {
    scanResult.target = npc;
    scanResult.fraction = fraction;
  }
}

export function findPlayerBoltHit(grid, projectile, startX, startY, startZ, result) {
  scanStartX = startX;
  scanStartY = startY;
  scanStartZ = startZ;
  scanDeltaX = projectile.x - startX;
  scanDeltaY = projectile.y - startY;
  scanDeltaZ = projectile.z - startZ;
  scanLengthSquared =
    scanDeltaX * scanDeltaX + scanDeltaY * scanDeltaY + scanDeltaZ * scanDeltaZ;
  result.target = null;
  result.fraction = Infinity;
  scanResult = result;
  grid.forEachNearby(
    startX + scanDeltaX * 0.5,
    startZ + scanDeltaZ * 0.5,
    Math.hypot(scanDeltaX, scanDeltaZ) * 0.5 + 2.2,
    considerBoltTarget,
  );
  return result.target;
}
