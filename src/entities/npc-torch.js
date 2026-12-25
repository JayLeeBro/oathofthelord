export const NPC_TORCH_DRAW_DURATION = 0.42;
const NPC_TORCH_VISIBLE_PROGRESS = 0.001;

export function isNPCTorchCarrier(npc, isCentralDefender) {
  return npc.profession !== "recruiter" &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    Boolean(npc.factionExpedition || npc.homeCastleId || isCentralDefender);
}

export function isNPCHoldingTorch(npc) {
  return (
    (npc.torchDrawTimer || 0) / NPC_TORCH_DRAW_DURATION >
    NPC_TORCH_VISIBLE_PROGRESS
  );
}

export function updateNPCTorch(npc, delta, nightStrength, isCentralDefender) {
  if (
    npc.profession === "recruiter" ||
    (npc.aiState === "soldier-eat" && npc.taskPhase === "act")
  ) {
    npc.torchDrawTimer = 0;
    return;
  }
  const state = npc.aiState;
  const rangedDuty = npc.weaponType >= 2 && (
    state === "engage" ||
    (!npc.factionExpedition && (state === "approach" || state === "assault")) ||
    state === "gate-guard" ||
    state === "defend-castle"
  );
  const wantsTorch =
    npc.alive &&
    isNPCTorchCarrier(npc, isCentralDefender) &&
    nightStrength > 0.12 &&
    state !== "close-gate" &&
    state !== "open-gate" &&
    !rangedDuty;
  npc.torchDrawTimer = Math.max(
    0,
    Math.min(
      NPC_TORCH_DRAW_DURATION,
      (npc.torchDrawTimer || 0) + (wantsTorch ? delta : -delta),
    ),
  );
}
