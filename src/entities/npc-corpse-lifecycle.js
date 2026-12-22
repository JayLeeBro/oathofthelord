export function isExpiredNPCCorpse(npc) {
  return !npc.alive && npc.corpseTimer <= 0 && npc.scale <= 0;
}

export function canApplyOffscreenNPCUpdate(npc, state) {
  return !isExpiredNPCCorpse(npc) &&
    (npc.alive || state?.alive === false);
}

const combatTargetFields = [
  "targetIndex",
  "attackTargetIndex",
  "actionTargetIndex",
  "retaliationTargetIndex",
  "rangedAimStallTargetIndex",
  "rangedAdvanceTargetIndex",
  "rangedBlockedTargetIndex",
  "rangedFiringTargetIndex",
  "nearestCombatTargetIndex",
  "guardAlertSightingIndex",
];

export function clearRetiredNPCTargets(npc, retiredIndices) {
  let interruptedAttack = false;
  for (const field of combatTargetFields) {
    if (!retiredIndices.has(npc[field])) continue;
    if (field === "attackTargetIndex" || field === "targetIndex" ||
        field === "actionTargetIndex") interruptedAttack = true;
    if (field === "retaliationTargetIndex") npc.retaliationTimer = 0;
    if (field === "rangedAimStallTargetIndex") npc.rangedAimStallTimer = 0;
    if (field === "rangedAdvanceTargetIndex") npc.rangedAdvanceTimer = 0;
    if (field === "rangedBlockedTargetIndex") npc.rangedBlockedTimer = 0;
    if (field === "rangedFiringTargetIndex") npc.rangedFiringActive = false;
    npc[field] = -1;
  }
  if (npc.aiState === "socialize" && retiredIndices.has(npc.taskTargetIndex)) {
    npc.taskTargetIndex = -1;
  }
  if (npc.combatTarget && retiredIndices.has(npc.combatTarget.index)) {
    npc.combatTarget = null;
    npc.combatActive = false;
    interruptedAttack = true;
  }
  if (npc.action && retiredIndices.has(npc.action.index)) npc.action = null;
  if (npc.worldAction && retiredIndices.has(npc.worldAction.targetIndex)) {
    npc.worldAction = null;
  }
  if (interruptedAttack) {
    npc.combatActive = false;
    npc.attackResolved = true;
    npc.attackTimer = 0;
  }
}

export function hasNPCSlotProjectiles(index, arrows, rocks) {
  return arrows.some((projectile) =>
    projectile.active &&
    (projectile.shooterIndex === index || projectile.targetIndex === index)
  ) || rocks.some((rock) =>
    rock.active && (rock.shooterIndex === index || rock.targetIndex === index)
  );
}
