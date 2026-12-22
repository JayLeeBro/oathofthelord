export function getNPCMeleeAttackRange(weaponType) {
  return weaponType === 1 ? 2.6 : 1.8;
}

export function getNPCMeleePreferredRange(weaponType) {
  return weaponType === 1 ? 2.25 : 1.15;
}
