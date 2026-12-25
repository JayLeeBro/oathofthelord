import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceBanditCampReplenishment,
  completeBanditCampReplenishment,
  createBanditCampReplenishment,
} from "../src/entities/bandit-camp-replenishment.js";

test("a shortage is checked after 30 seconds, then waits a random 5 to 10 minutes", () => {
  for (const [sample, delay] of [[0, 300], [0.5, 450], [0.999999, 599.9997]]) {
    const state = createBanditCampReplenishment();
    assert.equal(advanceBanditCampReplenishment(state, 29.5, 4, () => sample), false);
    assert.equal(advanceBanditCampReplenishment(state, 0.5, 4, () => sample), false);
    assert.ok(Math.abs(state.spawnRemaining - delay) < 1e-9);
    assert.equal(advanceBanditCampReplenishment(state, delay - 0.1, 4, () => sample), false);
    assert.equal(advanceBanditCampReplenishment(state, 0.101, 4, () => sample), true);
    assert.equal(advanceBanditCampReplenishment(state, 0.5, 4, () => sample), true);
  }
});

test("replenishment continues below eight and starts a fresh interval after each camp", () => {
  const state = createBanditCampReplenishment();
  assert.equal(advanceBanditCampReplenishment(state, 60, 8, () => 0), false);
  assert.equal(advanceBanditCampReplenishment(state, 30, 6, () => 0), false);
  assert.equal(advanceBanditCampReplenishment(state, 100, 8, () => 0), false);
  assert.equal(state.spawnRemaining, null);
  assert.equal(advanceBanditCampReplenishment(state, 330, 6, () => 0), true);
  completeBanditCampReplenishment(state);
  assert.equal(advanceBanditCampReplenishment(state, 329.5, 7, () => 0), false);
  assert.equal(advanceBanditCampReplenishment(state, 0.5, 7, () => 0), true);
  completeBanditCampReplenishment(state);
  assert.equal(advanceBanditCampReplenishment(state, 1000, 8, () => 0), false);
});

