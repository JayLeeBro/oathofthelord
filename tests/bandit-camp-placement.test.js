import test from "node:test";
import assert from "node:assert/strict";
import { findBanditCampLocation, selectBanditCampLocations } from "../src/world/bandit-camp-placement.js";
import { onRoad } from "../src/core/roads.js";
import { seededRandom } from "../src/utils/math.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../src/data/outlying-castles.js";

test("camps avoid the player's view, castles, village, roads and obstacles", () => {
  const castles = [
    { x: 0, z: 0, clearance: 120 },
    ...OUTLYING_CASTLE_LAYOUTS.map((castle) => ({ ...castle, clearance: 100 })),
  ];
  const obstacles = [{ minX: -500, maxX: 500, minZ: 200, maxZ: 300 }];
  const villagePoints = [{ x: 0, z: -175 }];
  const locations = selectBanditCampLocations({
    random: seededRandom(947),
    halfExtent: 1000,
    viewer: { x: 0, z: 0 },
    viewDistance: 300,
    castles,
    villagePoints,
    obstacles,
    onRoad,
    getTerrainHeight: () => 0,
  });
  assert.ok(locations.length >= 5 && locations.length <= 8);
  for (const [index, camp] of locations.entries()) {
    assert.ok(Math.hypot(camp.x, camp.z) > 309);
    assert.ok(Math.abs(camp.x) <= 991 && Math.abs(camp.z) <= 991);
    assert.ok(castles.every((castle) => Math.hypot(camp.x - castle.x, camp.z - castle.z) >= castle.clearance + 9));
    assert.ok(villagePoints.every((point) => Math.hypot(camp.x - point.x, camp.z - point.z) >= 79));
    assert.equal(onRoad(camp.x, camp.z, 9), false);
    const closestX = Math.max(-500, Math.min(500, camp.x));
    const closestZ = Math.max(200, Math.min(300, camp.z));
    assert.ok(Math.hypot(camp.x - closestX, camp.z - closestZ) > 9);
    for (const other of locations.slice(0, index)) {
      assert.ok(Math.hypot(camp.x - other.x, camp.z - other.z) >= 50);
    }
  }
});

test("placement fails explicitly when no flat location is available", () => {
  assert.throws(() => selectBanditCampLocations({
    random: seededRandom(4),
    halfExtent: 1000,
    viewer: { x: 0, z: 0 },
    viewDistance: 0,
    castles: [],
    villagePoints: [],
    obstacles: [],
    onRoad: () => false,
    getTerrainHeight: (x) => x,
  }), /Unable to place/);
});

test("camp count includes both ends of the requested range", () => {
  for (const [firstValue, expected] of [[0, 5], [0.25, 6], [0.5, 7], [0.75, 8], [0.999999, 8]]) {
    const next = seededRandom(15);
    let first = true;
    const locations = selectBanditCampLocations({
      random: () => {
        if (first) {
          first = false;
          return firstValue;
        }
        return next();
      },
      halfExtent: 1000,
      viewer: { x: 0, z: 0 },
      viewDistance: 100,
      castles: [],
      villagePoints: [],
      obstacles: [],
      onRoad: () => false,
      getTerrainHeight: () => 0,
    });

    assert.equal(locations.length, expected);
  }
});

test("replacement searches are bounded and avoid existing camps and occupied locations", () => {
  const values = [0.75, 0.75, 0.9, 0.9, 0.8, 0.2];
  const options = {
    random: () => values.shift(),
    halfExtent: 1000,
    viewer: { x: 0, z: 0 },
    viewDistance: 100,
    castles: [],
    villagePoints: [],
    obstacles: [],
    onRoad: () => false,
    getTerrainHeight: () => 0,
    isOccupied: (x) => x > 700,
  };
  const existing = [{ x: 495.5, z: 495.5 }];
  assert.equal(findBanditCampLocation(options, existing, 2), null);
  assert.equal(values.length, 2);
  const location = findBanditCampLocation(options, existing, 1);
  assert.ok(location.x > 500 && location.z < -500);
  assert.equal(values.length, 0);
});
