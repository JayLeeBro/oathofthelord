import test from "node:test";
import assert from "node:assert/strict";
import { createNPCSpatialGrid } from "../src/core/npc-spatial-grid.js";

function originalQuery(npcs, size, x, z, radius) {
  const cells = new Map();
  for (const npc of npcs) {
    const key = `${Math.floor(npc.x / size)}:${Math.floor(npc.z / size)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(npc);
  }
  const result = [];
  for (let cellX = Math.floor((x - radius) / size); cellX <= Math.floor((x + radius) / size); cellX += 1) {
    for (let cellZ = Math.floor((z - radius) / size); cellZ <= Math.floor((z + radius) / size); cellZ += 1) {
      result.push(...(cells.get(`${cellX}:${cellZ}`) ?? []));
    }
  }
  return result;
}

test("nearby searches preserve the original cell bounds and iteration order", () => {
  const size = 1.5;
  const grid = createNPCSpatialGrid(size);
  const npcs = Array.from({ length: 180 }, (_, index) => ({
    index,
    x: ((index * 47) % 97) - 48,
    z: ((index * 31) % 83) - 41,
  }));
  npcs.push({ index: 180, x: -0.5, z: -0.5 }, { index: 181, x: -0.1, z: -0.1 });
  for (const npc of npcs) grid.add(npc);
  for (const [x, z, radius] of [
    [0, 0, 0], [-1.5, 1.5, 2], [0, 0, 28],
    [15, -12, 80], [-70, 40, 35],
  ]) {
    const actual = [];
    grid.forEachNearby(x, z, radius, (npc) => actual.push(npc));
    assert.deepEqual(actual, originalQuery(npcs, size, x, z, radius));
  }
});

test("moving and rebuilding keep both local and wide queries synchronized", () => {
  const grid = createNPCSpatialGrid(1.5);
  const first = { x: 0, z: 0 };
  const second = { x: 0, z: 0 };
  grid.add(first);
  grid.add(second);
  grid.remove(first, first.x, first.z);
  first.x = -3;
  first.z = 5;
  grid.add(first);
  const actual = [];
  grid.forEachNearby(0, 0, 20, (npc) => actual.push(npc));
  assert.deepEqual(actual, [first, second]);
  assert.equal(grid.get("0:0").length, 1);
  assert.equal(grid.get("0:0")[0], second);
  grid.remove(second, second.x, second.z);
  assert.equal(grid.get("0:0"), undefined);
  grid.clear();
  actual.length = 0;
  grid.forEachNearby(0, 0, 20, (npc) => actual.push(npc));
  assert.deepEqual(actual, []);
  grid.add(second);
  grid.forEachNearby(0, 0, 0, (npc) => actual.push(npc));
  assert.deepEqual(actual, [second]);
});
