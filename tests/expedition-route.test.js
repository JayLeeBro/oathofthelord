import test from "node:test";
import assert from "node:assert/strict";
import { getSquareBypassWaypoint, segmentCrossesSquare } from "../src/entities/expedition-route.js";

test("segment crossing detects lines through the central square", () => {
  assert.equal(segmentCrossesSquare(-100, 0, 100, 0, 30), true);
  assert.equal(segmentCrossesSquare(-100, 50, 100, 50, 30), false);
  assert.equal(segmentCrossesSquare(-100, 31, 100, 31, 30), false);
});

test("bypass is null when the direct route is clear", () => {
  assert.equal(getSquareBypassWaypoint(-100, 60, 100, 60, 30), null);
});

test("bypass returns a corner whose two legs both avoid the central square", () => {
  const start = { x: -120, z: 0 };
  const goal = { x: 120, z: 0 };
  const corner = getSquareBypassWaypoint(start.x, start.z, goal.x, goal.z, 30);
  assert.notEqual(corner, null);
  assert.equal(segmentCrossesSquare(start.x, start.z, corner.x, corner.z, 30), false);
  assert.equal(segmentCrossesSquare(corner.x, corner.z, goal.x, goal.z, 30), false);
});
