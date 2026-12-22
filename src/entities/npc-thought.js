const NPC_THOUGHT_DISPLAY_INTERVAL = 5;

export function canQueueNPCThought(npc, now) {
  return now >= (npc.thoughtNextDisplayAt ?? 0);
}

export function queueNPCThought(npc, thought, duration, now) {
  if (!canQueueNPCThought(npc, now)) return false;
  npc.thought = thought;
  npc.thoughtTimer = duration;
  npc.thoughtDisplayed = false;
  return true;
}

export function canDisplayNPCThought(npc, now) {
  return npc.thoughtDisplayed || canQueueNPCThought(npc, now);
}

export function markNPCThoughtDisplayed(npc, now) {
  if (npc.thoughtDisplayed) return;
  npc.thoughtDisplayed = true;
  npc.thoughtNextDisplayAt = now + NPC_THOUGHT_DISPLAY_INTERVAL;
}

export function chooseBanditCampThought(npc) {
  if (npc.aiState === "engage" || npc.combatActive) {
    return npc.weaponType >= 2
      ? "有人靠近營地，拉開距離瞄準敵人。"
      : "有人靠近營地，先擋住眼前的敵人。";
  }
  const acting = npc.campTaskPhase === "act";
  if (npc.campActivity === "patrol") {
    return acting ? "停下來看看周圍有沒有動靜。" : "繞著營地走一圈，留意附近動靜。";
  }
  if (npc.campActivity === "eat") {
    return acting ? "趁肉還熱，先吃點東西。" : "先回火堆附近，找點烤肉吃。";
  }
  if (npc.campActivity === "chat") {
    return acting ? "和同伴聊聊附近的消息。" : "去火堆旁找同伴聊聊天。";
  }
  if (npc.campActivity === "warm") {
    return acting ? "靠近火堆暖暖身子。" : "先到火堆旁取暖。";
  }
  return "留意營地周圍的動靜。";
}

export function updateBanditCampThoughtTimers(npc, delta) {
  if (!Number.isInteger(npc.banditCampId) || npc.banditCampMode !== "camp") return;
  npc.thoughtTimer = Math.max(0, (npc.thoughtTimer ?? 0) - delta);
  npc.interactionThoughtTimer = Math.max(0, (npc.interactionThoughtTimer ?? 0) - delta);
}

export function updateExpeditionThoughtTimers(npc, delta) {
  if (!npc.factionExpedition) return;
  npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
  npc.interactionThoughtTimer = Math.max(
    0,
    (npc.interactionThoughtTimer || 0) - delta,
  );
}
