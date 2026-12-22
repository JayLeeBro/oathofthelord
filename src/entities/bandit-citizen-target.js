export function isBanditCitizenTarget(attacker, target) {
  return Boolean(
    attacker?.role === "bandit" &&
    (attacker.faction == null || attacker.faction === "bandit") &&
    !attacker.occupationGarrison &&
    target?.alive &&
    target.role === "civilian"
  );
}
