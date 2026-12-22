import test from "node:test";
import assert from "node:assert/strict";
import {
  createSlopedRailingCollisionBounds,
} from "../src/world/outlying-castle-surfaces.js";

test("sloped railing collision follows the rail in small connected segments", () => {
  const segments = createSlopedRailingCollisionBounds({
    fixed: 12,
    start: -9.2,
    rise: 6.4,
    length: 18.4,
    height: 0.9,
    thickness: 0.18,
    segmentCount: 24,
  });
  assert.equal(segments.length, 24);
  assert.ok(
    segments.every((segment) =>
      segment.maxY - segment.minY < 0.5 &&
      segment.maxZ - segment.minZ < 1
    ),
  );
  assert.ok(
    segments.slice(1).every((segment, index) =>
      segment.minZ <= segments[index].maxZ &&
      segment.minY <= segments[index].maxY + 0.001
    ),
  );
  assert.ok(
    segments.every((segment) =>
      Math.abs((segment.minX + segment.maxX) / 2 - 12) < 1e-10
    ),
  );
});
