import { NOMAD_INVASION_POLICY } from "./nomad-invasion.js";

export function createNomadInvasionSpawnSearch({
  count, playerLimit, random, getTerrainHeight, canSpawn, canTravel,
}) {
  const positions = [];
  const positionPool = Array.from({ length: count }, () => ({ x: 0, z: 0, groundY: 0 }));
  const edge = playerLimit * 0.86;
  const alongLimit = Math.max(0, edge - 18);
  const destinationLimit = playerLimit * 0.82;
  let phase = "spawn";
  let failure = null;
  const destination = { x: 0, z: 0 };
  let anchorAttempts = 0;
  let memberProbes = 0;
  let destinationProbes = 0;
  let anchorX = 0;
  let anchorZ = 0;
  let needsAnchor = true;

  function advance(budget) {
    if (!Number.isInteger(budget) || budget < 1) {
      throw new RangeError("Nomad spawn search budget must be a positive integer.");
    }
    for (let probe = 0; probe < budget && phase !== "done" && phase !== "failed"; probe += 1) {
      if (phase === "spawn") {
        if (needsAnchor) {
          const side = Math.floor(random() * 4);
          const along = (random() * 2 - 1) * alongLimit;
          anchorX = side === 0 ? edge : side === 1 ? -edge : along;
          anchorZ = side === 2 ? edge : side === 3 ? -edge : along;
          anchorAttempts += 1;
          needsAnchor = false;
        }
        const angle = random() * Math.PI * 2;
        const radius = positions.length === 0 ? random() * 7 : 2.5 + random() * 17;
        const x = anchorX + Math.cos(angle) * radius;
        const z = anchorZ + Math.sin(angle) * radius;
        const groundY = getTerrainHeight(x, z);
        let separated = true;
        for (const member of positions) {
          if (Math.hypot(member.x - x, member.z - z) < 2.5) {
            separated = false;
            break;
          }
        }
        memberProbes += 1;
        if (separated && canSpawn(x, z, groundY)) {
          const position = positionPool[positions.length];
          position.x = x;
          position.z = z;
          position.groundY = groundY;
          positions.push(position);
          memberProbes = 0;
          if (positions.length === count) phase = "destination";
        } else if (memberProbes === 220) {
          if (positions.length >= NOMAD_INVASION_POLICY.minimumMembers) {
            phase = "destination";
          } else if (anchorAttempts === 120) {
            failure = "Unable to find enough walkable positions for a nomad invasion.";
            phase = "failed";
          } else {
            positions.length = 0;
            memberProbes = 0;
            needsAnchor = true;
          }
        }
      } else {
        const x = (random() * 2 - 1) * destinationLimit;
        const z = (random() * 2 - 1) * destinationLimit;
        const groundY = getTerrainHeight(x, z);
        destinationProbes += 1;
        if (canTravel(x, z, groundY, positions[0])) {
          destination.x = x;
          destination.z = z;
          phase = "done";
        } else if (destinationProbes === 600) {
          failure = "Unable to find a walkable nomad invasion destination.";
          phase = "failed";
        }
      }
    }
    return phase;
  }

  return {
    advance,
    positions,
    get destination() { return phase === "done" ? destination : null; },
    get failure() { return failure; },
  };
}
