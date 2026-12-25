import { areAlliedFactions } from "../core/faction-relationships.js";

export function shouldStartCentralSiegeAfterCombat(
  npc,
  faction,
  castleOwner,
  wallExtent,
  terrainHeight,
) {
  return Boolean(
    npc.centralPostCombatPending &&
    npc.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    npc.weaponType >= 0 &&
    faction !== "lord" &&
    faction !== "civilian" &&
    !areAlliedFactions(faction, castleOwner) &&
    !npc.centralPostCombatOrder &&
    !npc.wallPatrolMode &&
    npc.garrisonLevel !== "wall" &&
    Number.isFinite(npc.groundY) &&
    Number.isFinite(terrainHeight) &&
    Math.abs(npc.groundY - terrainHeight) <= 0.9 &&
    Math.abs(npc.x) <= wallExtent + 48 &&
    Math.abs(npc.z) <= wallExtent + 48
  );
}

