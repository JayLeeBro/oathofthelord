import { banditCamp } from "../config/game-config.js";

const CHECK_INTERVAL = 30;

export function createBanditCampReplenishment() {
  return { checkRemaining: CHECK_INTERVAL, spawnRemaining: null };
}

export function advanceBanditCampReplenishment(state, delta, campCount, random) {
  if (!Number.isFinite(delta) || delta < 0 || !Number.isInteger(campCount) || campCount < 0) {
    throw new RangeError("Camp replenishment requires non-negative elapsed time and camp count.");
  }
  if (state.spawnRemaining !== null) {
    if (campCount >= banditCamp.maximum) {
      state.spawnRemaining = null;
      state.checkRemaining = CHECK_INTERVAL;
      return false;
    }
    state.spawnRemaining = Math.max(0, state.spawnRemaining - delta);
    return state.spawnRemaining === 0;
  }

  state.checkRemaining -= delta;
  if (state.checkRemaining > 0) return false;
  const overshoot = -state.checkRemaining;
  state.checkRemaining = CHECK_INTERVAL - overshoot % CHECK_INTERVAL;
  if (campCount >= banditCamp.maximum) return false;

  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError("Camp replenishment random values must be in [0, 1).");
  }
  state.spawnRemaining = Math.max(0, 300 + sample * 300 - overshoot);
  return state.spawnRemaining === 0;
}

export function completeBanditCampReplenishment(state) {
  state.spawnRemaining = null;
  state.checkRemaining = CHECK_INTERVAL;
}
