export const PLAYER_COMBATANT_INDEX = 2147483647;

export function canPlayerAttackNPC(npc, faction) {
  return Boolean(
    npc?.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    faction !== "lord" &&
    faction !== "civilian"
  );
}

export function canTargetPlayer(npc, faction, player) {
  return Boolean(
    player?.isPlayer &&
    player.alive &&
    npc?.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    npc.weaponType >= 0 &&
    faction !== "lord" &&
    faction !== "civilian" &&
    (player.testEnemyMode === true || player.invulnerable === false)
  );
}

export function canAttackPlayer(npc, faction, player) {
  return Boolean(
    player?.isPlayer &&
    player.alive &&
    player.invulnerable === false &&
    npc?.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    npc.weaponType >= 0 &&
    faction !== "lord" &&
    faction !== "civilian"
  );
}

export function updatePlayerCombatMotion(combatant, previousX, previousZ, delta) {
  combatant.motionVelocityX = delta > 0 ? (combatant.x - previousX) / delta : 0;
  combatant.motionVelocityZ = delta > 0 ? (combatant.z - previousZ) / delta : 0;
  combatant.moving =
    Math.hypot(combatant.motionVelocityX, combatant.motionVelocityZ) > 0.01;
}
