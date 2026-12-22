import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialSoldierHungerAssigner,
  getInitialSoldierHunger,
} from "../src/entities/npc-initial-hunger.js";

test("initial soldier hunger is a randomized integer from 5 through 100", () => {
  assert.equal(getInitialSoldierHunger(() => 0), 5);
  assert.equal(getInitialSoldierHunger(() => 0.5), 53);
  assert.equal(getInitialSoldierHunger(() => 1 - Number.EPSILON), 100);
});

test("one initial soldier of each armor type starts at hunger 10", () => {
  const randomValues = [0, 0.5, 1 - Number.EPSILON];
  let randomIndex = 0;
  const assignHunger = createInitialSoldierHungerAssigner(
    () => randomValues[randomIndex++],
  );

  assert.equal(assignHunger(0), 10);
  assert.equal(assignHunger(1), 10);
  assert.equal(assignHunger(2), 10);
  assert.equal(assignHunger(0), 5);
  assert.equal(assignHunger(1), 53);
  assert.equal(assignHunger(2), 100);
  assert.equal(randomIndex, 3);
});
