import test from "node:test";
import assert from "node:assert/strict";
import {
  findBanditCastleApproach,
  isInsideBanditCastleApproach,
  isOutsideBanditCastleApproaches,
  writeBanditCastleApproachGoal,
} from "../src/core/bandit-castle-proximity.js";

const castles = [
  { id: "central", x: 0, z: 0, wallHalfExtent: 30, rotationCosine: 1, rotationSine: 0, faction: "lord" },
  { id: "outer", x: 300, z: 0, wallHalfExtent: 20, rotationCosine: 0, rotationSine: 1, faction: "bandit" },
];

test("castle approach uses each castle's rotated wall extent plus 48 metres", () => {
  assert.equal(isInsideBanditCastleApproach(78, -78, castles[0]), true);
  assert.equal(isInsideBanditCastleApproach(78.01, 0, castles[0]), false);
  assert.equal(isInsideBanditCastleApproach(368, 68, castles[1]), true);
  assert.equal(isInsideBanditCastleApproach(368.01, 0, castles[1]), false);
});

test("destinations exclude even allied castle zones and formation clearance", () => {
  assert.equal(isOutsideBanditCastleApproaches(300, 0, castles), false);
  assert.equal(isOutsideBanditCastleApproaches(82, 0, castles, 5.5), false);
  assert.equal(isOutsideBanditCastleApproaches(84, 0, castles, 5.5), true);
});

test("attack detection ignores allied castles and chooses a hostile castle", () => {
  assert.equal(findBanditCastleApproach(300, 0, "nomad-bandit", castles), null);
  assert.equal(findBanditCastleApproach(0, 0, "bandit", castles).id, "central");
});

test("village fallback destination stays outside the wall inside the siege approach", () => {
  const goal = { x: 0, z: 0 };
  writeBanditCastleApproachGoal(goal, 0, -200, castles[0]);
  assert.equal(isInsideBanditCastleApproach(goal.x, goal.z, castles[0]), true);
  assert.ok(Math.abs(goal.z) > castles[0].wallHalfExtent);

  writeBanditCastleApproachGoal(goal, 200, 0, castles[1]);
  assert.equal(isInsideBanditCastleApproach(goal.x, goal.z, castles[1]), true);
  const localX = castles[1].rotationCosine * (goal.x - castles[1].x) -
    castles[1].rotationSine * (goal.z - castles[1].z);
  const localZ = castles[1].rotationSine * (goal.x - castles[1].x) +
    castles[1].rotationCosine * (goal.z - castles[1].z);
  assert.ok(Math.max(Math.abs(localX), Math.abs(localZ)) > castles[1].wallHalfExtent);
});
