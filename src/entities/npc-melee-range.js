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
