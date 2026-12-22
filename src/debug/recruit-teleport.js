export function planRecruitTeleport({
  recruits,
  x,
  z,
  collisionRadius,
  playerCollisionRadius,
  getTerrainHeight,
  isWalkable,
  isTerrainWalkable,
  isOccupied,
  reserved = [],
}) {
  const positions = [];
  for (const npc of recruits) {
    let position = null;
    for (let radius = 2; radius <= 14 && !position; radius += 1.5) {
      for (let index = 0; index < 24; index += 1) {
        const angle = index * Math.PI / 12;
        const candidateX = x + Math.cos(angle) * radius;
        const candidateZ = z + Math.sin(angle) * radius;
        const candidateY = getTerrainHeight(candidateX, candidateZ);
        if (
          radius < collisionRadius * npc.scale + playerCollisionRadius + 0.25 ||
          !isWalkable(candidateX, candidateZ, candidateY) ||
          !isTerrainWalkable(npc, x, z, candidateX, candidateZ) ||
          isOccupied(candidateX, candidateZ, candidateY, npc)
        ) continue;
        const separated = (other) => {
          const distance = collisionRadius * (npc.scale + other.npc.scale) + 0.25;
          return Math.hypot(candidateX - other.x, candidateZ - other.z) >= distance;
        };
        if (!positions.every(separated) || !reserved.every(separated)) continue;
        position = { npc, x: candidateX, z: candidateZ, groundY: candidateY };
        break;
      }
    }
    if (!position) return null;
    positions.push(position);
  }
  return positions;
}
