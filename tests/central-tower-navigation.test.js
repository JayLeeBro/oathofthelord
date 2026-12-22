import test from "node:test";
import assert from "node:assert/strict";
import { createCentralTowerNavigationCollisionBoxes } from "../src/core/central-tower-navigation.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";

test("central tower navigation includes every vertical collision section and preserves passages", () => {
  const boxes = createCentralTowerNavigationCollisionBoxes({
    positions: [{
      x: 50,
      z: -50,
      passageDirections: [[0, 1]],
    }],
    outerRadius: 10,
    upperOuterRadius: 8.5,
    wallTopY: 12,
    passageTopY: 19.5,
    bodyHeight: 30,
    topY: 31.4,
    passageHalfAngle: Math.PI / 14,
  });

  assert.ok(boxes.some((box) => box.minY === 0 && box.maxY === 12));
  assert.ok(boxes.some((box) => box.minY === 12 && box.maxY === 19.5));
  assert.ok(boxes.some((box) => box.minY === 19.5 && box.maxY === 30));
  assert.ok(boxes.some((box) => box.minY === 30 && box.maxY === 31.4));
  assert.ok(boxes.every((box) => box.maxX > 50 || box.minX < 50));

  const southPassageBlocked = boxes.some((box) =>
    box.minY === 0 &&
    box.maxY === 12 &&
    box.minZ <= -40 &&
    box.maxZ >= -40,
  );
  assert.equal(southPassageBlocked, false);
});

test("static obstacle transport accepts array navigation obstacles", () => {
  let bounds;
  sendStaticObstacles({
    postMessage(message) {
      bounds = message.bounds;
    },
  }, [
    { minX: 40, maxX: 60, minY: 0, maxY: 31, minZ: -60, maxZ: -40 },
  ]);

  const obstacles = createStaticObstacles();
  obstacles.load(bounds);
  assert.equal(obstacles.boxes.length, 1);
  assert.equal(obstacles.blocked(50, -50, 1, (x, z, radius, box) =>
    x - radius < box.maxX &&
    x + radius > box.minX &&
    z - radius < box.maxZ &&
    z + radius > box.minZ,
  ), true);
});
