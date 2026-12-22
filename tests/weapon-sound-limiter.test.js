import test from "node:test";
import assert from "node:assert/strict";
import { createWeaponSoundLimiter } from "../src/audio/weapon-sound-limiter.js";

test("weapon sounds are coalesced for nearby simultaneous attacks", () => {
  const limiter = createWeaponSoundLimiter({
    maxConcurrentSounds: 6,
    duplicateWindowMs: 100,
    spatialCellSize: 4,
  });
  const release = limiter.tryAcquire(0, "hit", { x: 0, z: 0 }, 1000);

  assert.equal(typeof release, "function");
  assert.equal(
    limiter.tryAcquire(0, "hit", { x: 2, z: 2 }, 1025),
    null,
  );
  assert.equal(limiter.activeSounds, 1);
  release();
  assert.equal(limiter.activeSounds, 0);
});

test("weapon sound concurrency is bounded and released idempotently", () => {
  const limiter = createWeaponSoundLimiter({
    maxConcurrentSounds: 2,
    duplicateWindowMs: 0,
  });
  const first = limiter.tryAcquire(0, "hit", { x: 0, z: 0 }, 1000);
  const second = limiter.tryAcquire(1, "hit", { x: 20, z: 0 }, 1000);

  assert.equal(
    limiter.tryAcquire(2, "hit", { x: 40, z: 0 }, 1000),
    null,
  );
  assert.equal(limiter.activeSounds, 2);
  first();
  first();
  assert.equal(limiter.activeSounds, 1);
  second();
  assert.equal(limiter.activeSounds, 0);
});
