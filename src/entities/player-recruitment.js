export const MAX_PLAYER_RECRUITS = 8;
export const PLAYER_RECRUIT_FOLLOW_RANGE = 3;

export function createPlayerRecruitment() {
  return { available: 3, elapsed: 0, battlePaused: false };
}

export function advancePlayerRecruitment(state, delta, battleActive) {
  if (battleActive) {
    state.battlePaused = true;
    return false;
  }
  if (state.battlePaused) {
    state.battlePaused = false;
    return false;
  }
  if (state.available >= MAX_PLAYER_RECRUITS) {
    state.elapsed = 0;
    return false;
  }
  state.elapsed += delta;
  const added = Math.min(
    MAX_PLAYER_RECRUITS - state.available,
    Math.floor(state.elapsed / 180),
  );
  if (added === 0) return false;
  state.available += added;
  state.elapsed = state.available === MAX_PLAYER_RECRUITS
    ? 0
    : state.elapsed - added * 180;
  return true;
}

export function countLivingPlayerRecruits(npcs) {
  let count = 0;
  for (const npc of npcs) {
    if (npc.alive && npc.playerRecruited) count += 1;
  }
  return count;
}
