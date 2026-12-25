export const RECRUITMENT_OFFICER_RESPAWN_SECONDS = 300;

export function isRecruitmentOfficerSeated(npc) {
  return npc.alive && npc.profession === "recruiter" &&
    npc.aiState === "recruitment-desk" && npc.taskPhase === "act";
}

export function canRecruitFromOfficer(npc) {
  return npc.renderActive && !npc.offscreenWakePending &&
    isRecruitmentOfficerSeated(npc);
}

export function advanceRecruitmentOfficerRespawn(state, battleActive, delta) {
  if (battleActive) {
    state.remaining = RECRUITMENT_OFFICER_RESPAWN_SECONDS;
    state.inBattle = true;
    return false;
  }
  if (state.inBattle) {
    state.inBattle = false;
    return false;
  }
  const remaining = state.remaining - delta;
  state.remaining = remaining <= 1e-9 ? 0 : remaining;
  return state.remaining === 0;
}

export function getRecruitmentOfficerDuty(npc) {
  if (
    npc.profession !== "recruiter" ||
    npc.role !== "soldier" ||
    !npc.alive
  ) return null;

  const station = npc.recruitmentStation;
  if (
    !station ||
    !Number.isFinite(station.x) ||
    !Number.isFinite(station.z) ||
    !Number.isFinite(station.seatZ)
  ) {
    throw new Error("Recruitment officer is missing a valid station.");
  }
  if (isRecruitmentOfficerSeated(npc)) return "seated";
  return Math.hypot(npc.x - station.x, npc.z - station.z) <= 0.3
    ? "seated"
    : "return";
}

