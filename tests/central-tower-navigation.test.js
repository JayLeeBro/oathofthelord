import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createCentralTowerNavigationCollisionBoxes } from "../src/core/central-tower-navigation.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";

const mainLoopSource = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);

test("central tower navigation matches the 72-segment tower and opens only the passage band", () => {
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

  assert.equal(boxes.length, 72 * 3 + 66);
  assert.ok(boxes.some((box) => box.minY === 0 && box.maxY === 12));
  assert.ok(boxes.some((box) => box.minY === 12 && box.maxY === 19.5));
  assert.ok(boxes.some((box) => box.minY === 19.5 && box.maxY === 30));
  assert.ok(boxes.some((box) => box.minY === 30 && box.maxY === 31.4));

  const pointOnTower = (height, radius) => {
    const angle = Math.PI / 72;
    const x = 50 + Math.sin(angle) * radius;
    const z = -50 + Math.cos(angle) * radius;
    return boxes.some((box) =>
      box.minY <= height && box.maxY >= height &&
      box.minX <= x && box.maxX >= x &&
      box.minZ <= z && box.maxZ >= z,
    );
  };
  const radiusAt = (height) => 10 + (8.5 - 10) * height / 30;

  assert.equal(pointOnTower(6, radiusAt(6)), true);
  assert.equal(pointOnTower(15, radiusAt(15)), false);
  assert.equal(pointOnTower(24, radiusAt(24)), true);
  assert.equal(pointOnTower(30.7, 10), true);
});

test("player tower collision follows the solid base, doorway, and sloped upper wall", () => {
  const context = {
    towerPositions: [{ x: 0, z: 0, passageDirections: [[0, 1]] }],
    wallTopY: 8,
    towerPassageTopY: 11,
    towerPassageClearanceHeight: 2.4,
    towerBodyHeight: 12,
    towerOuterRadius: 4,
    towerUpperOuterRadius: 3.4,
    towerInwardWallExtra: 0.48,
    fortificationScale: 0.4,
    towerPassageHalfAngle: Math.PI / 14,
    towerRadiusAt: (height) => 4 + (3.4 - 4) * height / 12,
  };
  const start = mainLoopSource.indexOf("function hitsTower(");
  const end = mainLoopSource.indexOf("function hitsNPC(", start);
  assert.ok(start >= 0 && end > start);
  runInNewContext(
    `${mainLoopSource.slice(start, end)}\nthis.hitsTower = hitsTower;`,
    context,
  );

  assert.equal(context.hitsTower(0, 3.9, 0, 1, 0.2), true);
  assert.equal(context.hitsTower(0, 3.5, 8.1, 1, 0.2), false);
  assert.equal(context.hitsTower(0, 3.55, 10.1, 1, 0.1), true);
});

test("jumping toward the sloped tower wall stops before the actor enters the wall", () => {
  const context = {
    towerPositions: [{ x: 0, z: 0, passageDirections: [[1, 0], [-1, 0]] }],
    wallTopY: 8,
    towerPassageTopY: 11,
    towerPassageClearanceHeight: 2.4,
    towerBodyHeight: 12,
    towerTopY: 12.56,
    towerOuterRadius: 4,
    towerUpperOuterRadius: 3.4,
    towerInwardWallExtra: 0.48,
    fortificationScale: 0.4,
    towerPassageHalfAngle: Math.PI / 14,
    towerRadiusAt: (height) => 4 + (3.4 - 4) * height / 12,
    wallCollisionBoxes: [],
    stairRailingCollisionBoxes: [],
    stairSolidCollisionBoxes: [],
    stairWallCollisionBoxes: [],
    towerLintelCollisionBoxes: [],
    getNearbyStructureCollisionBoxes: () => [],
    getCollisionBoxYBounds: () => ({ minY: 0, maxY: 0 }),
    overlapsCollisionBoxXZ: () => false,
    horseRiding: null,
    HORSE_RIDER_COLLISION_HEIGHT: 1.8,
    HORSE_COLLISION_RADIUS: 0.5,
    playerCollisionHeight: 1.8,
    playerCollisionRadius: 0.2,
    stairRiser: 0.1,
    towerLadderClimb: null,
    jumpVelocity: 5,
  };
  const hitsTowerStart = mainLoopSource.indexOf("function hitsTower(");
  const hitsTowerEnd = mainLoopSource.indexOf("function hitsNPC(", hitsTowerStart);
  const floorRadiusStart =
    mainLoopSource.indexOf("function getTowerInteriorFloorRadius(");
  const floorRadiusEnd = mainLoopSource.indexOf("function hitsNPC(", floorRadiusStart);
  const verticalStart =
    mainLoopSource.indexOf("function resolvePlayerVerticalMotion(");
  const verticalEnd = mainLoopSource.indexOf("\nconst pairCount", verticalStart);
  assert.ok(hitsTowerStart >= 0 && hitsTowerEnd > hitsTowerStart);
  assert.ok(floorRadiusStart >= 0 && floorRadiusEnd > floorRadiusStart);
  assert.ok(verticalStart >= 0 && verticalEnd > verticalStart);
  runInNewContext(
    `${mainLoopSource.slice(hitsTowerStart, hitsTowerEnd)}
     ${mainLoopSource.slice(floorRadiusStart, floorRadiusEnd)}
     ${mainLoopSource.slice(verticalStart, verticalEnd)}
     this.resolveTowerJump = resolvePlayerVerticalMotion;
     this.getTowerInteriorFloorRadius = getTowerInteriorFloorRadius;`,
    context,
  );

  const resolvedY = context.resolveTowerJump(0, 2.8, 8, 10.5);
  assert.ok(resolvedY > 8 && resolvedY < 10.5);
  assert.equal(context.jumpVelocity, 0);
  assert.equal(context.getTowerInteriorFloorRadius(0.2), 2.92);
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
