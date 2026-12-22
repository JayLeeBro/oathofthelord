export function createWeaponSoundLimiter({
  maxConcurrentSounds = 6,
  duplicateWindowMs = 110,
  spatialCellSize = 3.5,
} = {}) {
  let activeSounds = 0;
  const latestSounds = new Map();

  function tryAcquire(weaponType, event, sourcePosition, now = performance.now()) {
    const x = Number.isFinite(sourcePosition?.x) ? sourcePosition.x : 0;
    const z = Number.isFinite(sourcePosition?.z) ? sourcePosition.z : 0;
    const key =
      `${weaponType}:${event}:` +
      `${Math.floor(x / spatialCellSize)}:${Math.floor(z / spatialCellSize)}`;
    const previousTime = latestSounds.get(key);
    if (
      activeSounds >= maxConcurrentSounds ||
      (
        previousTime !== undefined &&
        now - previousTime < duplicateWindowMs
      )
    ) {
      return null;
    }

    latestSounds.set(key, now);
    if (latestSounds.size > 512) {
      for (const [soundKey, timestamp] of latestSounds) {
        if (now - timestamp >= duplicateWindowMs) latestSounds.delete(soundKey);
      }
    }
    activeSounds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      activeSounds = Math.max(0, activeSounds - 1);
    };
  }

  return {
    tryAcquire,
    get activeSounds() {
      return activeSounds;
    },
  };
}
