export const HORSE_UNSTICK_HOLD_MS = 2000;

const SEARCH_DIRECTIONS = 32;
const SEARCH_RADIUS_STEP = 0.5;
const SEARCH_RADIUS_COUNT = 24;
const SEARCH_SLICE_LIMIT = 8;
const SEARCH_SLICE_MS = 3;

export function createHorseUnstickController({
  getPosition,
  getHeading,
  getSurfaceHeight,
  maxStepHeight,
  canUse,
  isPositionCurrent,
  canPlace,
  onTap,
  onSearch,
  onRecovered,
  onFailure,
  onCancelled,
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  clear = (timer) => globalThis.clearTimeout(timer),
  now = () => performance.now(),
}) {
  let holdTimer = null;
  let searchTimer = null;
  let holding = false;
  let triggered = false;
  let searching = false;
  let holdStartedAt = 0;
  let originX = 0;
  let originY = 0;
  let originZ = 0;
  let originSurface = 0;
  let candidateIndex = 0;

  function advanceSearch() {
    searchTimer = null;
    if (!searching) return;
    if (!canUse() || !isPositionCurrent(originX, originY, originZ)) {
      searching = false;
      onCancelled();
      return;
    }

    const started = now();
    let checked = 0;
    const count = SEARCH_DIRECTIONS * SEARCH_RADIUS_COUNT;
    while (candidateIndex < count && checked < SEARCH_SLICE_LIMIT &&
      (checked === 0 || now() - started < SEARCH_SLICE_MS)) {
      const radius = (Math.floor(candidateIndex / SEARCH_DIRECTIONS) + 1) * SEARCH_RADIUS_STEP;
      const angle = (candidateIndex % SEARCH_DIRECTIONS) * Math.PI * 2 / SEARCH_DIRECTIONS;
      candidateIndex += 1;
      checked += 1;
      const x = originX + Math.cos(angle) * radius;
      const z = originZ + Math.sin(angle) * radius;
      const y = getSurfaceHeight(x, z, originY);
      if (!Number.isFinite(y) || Math.abs(y - originSurface) > maxStepHeight) continue;
      const heading = getHeading();
      if (!canPlace(x, z, y, heading)) continue;
      searching = false;
      onRecovered(x, y, z, heading);
      return;
    }
    if (candidateIndex >= count) {
      searching = false;
      onFailure();
      return;
    }
    searchTimer = schedule(advanceSearch, 0);
  }

  function startSearch() {
    const position = getPosition();
    originX = position.x;
    originY = position.y;
    originZ = position.z;
    originSurface = getSurfaceHeight(originX, originZ, originY);
    if (!Number.isFinite(originSurface)) {
      onFailure();
      return;
    }
    candidateIndex = 0;
    searching = true;
    onSearch();
    searchTimer = schedule(advanceSearch, 0);
  }

  function press() {
    if (holding || searching || !canUse()) return;
    holding = true;
    triggered = false;
    holdStartedAt = now();
    holdTimer = schedule(() => {
      holdTimer = null;
      if (!holding || !canUse()) return;
      triggered = true;
      startSearch();
    }, HORSE_UNSTICK_HOLD_MS);
  }

  function release() {
    if (!holding) return;
    if (holdTimer !== null) clear(holdTimer);
    holdTimer = null;
    holding = false;
    if (!triggered && canUse()) {
      if (now() - holdStartedAt >= HORSE_UNSTICK_HOLD_MS) {
        triggered = true;
        startSearch();
      } else {
        onTap();
      }
    }
  }

  function cancel() {
    if (holdTimer !== null) clear(holdTimer);
    if (searchTimer !== null) clear(searchTimer);
    holdTimer = null;
    searchTimer = null;
    holding = false;
    triggered = false;
    searching = false;
  }

  return { press, release, cancel };
}
