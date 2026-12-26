export const NPC_RANGED_MELEE_SWITCH_DISTANCE = 2.6;

export function shouldSwitchRangedNPCToMelee(
  primaryWeaponType,
  weaponType,
  distance,
) {
  return (
    primaryWeaponType >= 2 &&
    weaponType >= 2 &&
    distance <= NPC_RANGED_MELEE_SWITCH_DISTANCE
  );
}

export function getNPCMeleeAttackRange(weaponType) {
  return weaponType === 1 ? 2.6 : 1.5;
}

export const NPC_SWORD_VS_PLAYER_ATTACK_RANGE = 2.2;
export const NPC_SPEAR_VS_PLAYER_ATTACK_RANGE = 2.8;

export function getNPCAttackRangeForTarget(weaponType, targetIsPlayer) {
  if (targetIsPlayer && weaponType === 0) return NPC_SWORD_VS_PLAYER_ATTACK_RANGE;
  if (targetIsPlayer && weaponType === 1) return NPC_SPEAR_VS_PLAYER_ATTACK_RANGE;
  return getNPCMeleeAttackRange(weaponType);
}

export function getNPCSpearHitTolerance(weaponType, targetIsPlayer) {
  return weaponType === 1 && !targetIsPlayer ? 0.1 : 0;
}
