export function selectNPCIntent({
  isAttacker = false,
  isDefender = false,
  enteredCity = false,
  gateBlocked = false,
  hasCombatTarget = false,
  atStructureTarget = false,
  targetAlive = false,
} = {}) {
  if (hasCombatTarget && targetAlive) {
    return {
      mode: "combat",
      aiState: "engage",
      goalKind: "combatant",
    };
  }
  if (isAttacker && !enteredCity && gateBlocked) {
    return {
      mode: "attack-structure",
      aiState: "approach",
      goalKind: "gate",
    };
  }
  if (isAttacker) {
    return {
      mode: atStructureTarget ? "attack-structure" : "advance",
      aiState: "assault",
      goalKind: "hall",
    };
  }
  if (isDefender && enteredCity) {
    return {
      mode: "duty",
      aiState: "defend-castle",
      goalKind: "defend",
    };
  }
  return {
    mode: "duty",
    aiState: null,
    goalKind: "duty",
  };
}
