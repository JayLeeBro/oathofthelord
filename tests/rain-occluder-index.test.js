import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

class Matrix4 {
  constructor(x = 0, z = 0) {
    this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1];
  }
  multiplyMatrices(a, b) {
    this.elements[12] = a.elements[12] + b.elements[12];
    this.elements[14] = a.elements[14] + b.elements[14];
    return this;
  }
}

class Box3 {
  constructor(minX = 0, maxX = 0, minZ = 0, maxZ = 0) {
    this.min = { x: minX, z: minZ };
    this.max = { x: maxX, z: maxZ };
  }
  copy(box) {
    this.min.x = box.min.x;
    this.max.x = box.max.x;
    this.min.z = box.min.z;
    this.max.z = box.max.z;
    return this;
  }
  applyMatrix4(matrix) {
    this.min.x += matrix.elements[12];
    this.max.x += matrix.elements[12];
    this.min.z += matrix.elements[14];
    this.max.z += matrix.elements[14];
    return this;
  }
  isEmpty() {
    return this.max.x < this.min.x || this.max.z < this.min.z;
  }
}

const source = readFileSync(
  new URL("../src/render/rain-occluder-index.js", import.meta.url), "utf8",
).replace(/^import .*;\r?\n/m, "").replace("export function ", "function ");
const rainOccluderHelpers = runInNewContext(
  `${source}\n({ createRainOccluderIndex, isRainOccludedByVolume })`,
  { THREE: { Matrix4, Box3 } },
);
const { createRainOccluderIndex, isRainOccludedByVolume } = rainOccluderHelpers;

function mesh(x, z, box = new Box3(-2, 2, -2, 2)) {
  return {
    matrixWorld: new Matrix4(x, z),
    geometry: {
      boundingBox: box,
      attributes: { position: { version: 0 } },
      computeBoundingBox() {},
    },
  };
}

test("rain shelter volumes block drops only within their footprint and below the roof", () => {
  const shelter = {
    centerX: 0, centerZ: 13, halfWidth: 2, halfDepth: 3,
    rotationCosine: 1, rotationSine: 0,
    boundsHalfWidthX: 2, boundsHalfWidthZ: 3, height: 8,
  };
  assert.equal(isRainOccludedByVolume(shelter, 0, 13, 8), true);
  assert.equal(isRainOccludedByVolume(shelter, -2, 16, 8.06), true);
  assert.equal(isRainOccludedByVolume(shelter, 0, 13, 8.07), false);
  assert.equal(isRainOccludedByVolume(shelter, 2.01, 13, 7), false);
  assert.equal(isRainOccludedByVolume(shelter, 0, 16.01, 7), false);
});

test("rotated castle gate shelter bounds do not mask rain outside the doorway", () => {
  const shelter = {
    centerX: 20, centerZ: 30, halfWidth: 4, halfDepth: 2,
    rotationCosine: 0, rotationSine: 1,
    boundsHalfWidthX: 2, boundsHalfWidthZ: 4, height: 6.4,
  };
  assert.equal(isRainOccludedByVolume(shelter, 21.9, 33.9, 6), true);
  assert.equal(isRainOccludedByVolume(shelter, 22.1, 30, 6), false);
  assert.equal(isRainOccludedByVolume(shelter, 20, 34.1, 6), false);
});

test("roof index narrows candidates while keeping boundaries and negative cells", () => {
  const left = mesh(-16, 0);
  const right = mesh(48, 0);
  const index = createRainOccluderIndex([left, right], 16);
  index.refresh();
  assert.equal(index.getCell(-16, 0).includes(left), true);
  assert.equal(index.getCell(-16, 0).includes(right), false);
  assert.equal(index.getCell(48, 0).includes(right), true);
  assert.equal(index.getCell(0, 80), undefined);
  assert.equal(index.getCell(-18, 0).includes(left), true);
});

test("instance bounds are indexed independently and deduplicated per cell", () => {
  const roof = mesh(0, 0);
  roof.isInstancedMesh = true;
  roof.instanceMatrix = { version: 0 };
  roof.count = 2;
  const instances = [new Matrix4(-50, 0), new Matrix4(50, 0)];
  roof.getMatrixAt = (index, matrix) => {
    matrix.elements = instances[index].elements.slice();
  };
  const index = createRainOccluderIndex([roof], 16);
  index.refresh();
  assert.equal(index.getCell(-50, 0).includes(roof), true);
  assert.equal(index.getCell(50, 0).includes(roof), true);
  assert.equal(index.getCell(0, 0), undefined);
  instances[0].elements[12] = -100;
  roof.instanceMatrix.version += 1;
  index.refresh();
  assert.equal(index.getCell(-50, 0), undefined);
  assert.equal(index.getCell(-100, 0).includes(roof), true);
});

test("changed world matrices and geometry refresh the index", () => {
  const roof = mesh(0, 0);
  const index = createRainOccluderIndex([roof], 16);
  index.refresh();
  roof.matrixWorld.elements[12] = 100;
  index.refresh();
  assert.equal(index.getCell(0, 0), undefined);
  assert.equal(index.getCell(100, 0).includes(roof), true);
  roof.geometry.boundingBox.max.x = 40;
  roof.geometry.attributes.position.version += 1;
  index.refresh();
  assert.equal(index.getCell(140, 0).includes(roof), true);
  roof.geometry.boundingBox.max.x = 2;
  roof.geometry.attributes.position = { version: 1 };
  index.refresh();
  assert.equal(index.getCell(140, 0), undefined);
});

test("unsupported or unbounded roofs retain exact raycasting", () => {
  const skinned = mesh(0, 0);
  skinned.isSkinnedMesh = true;
  const unbounded = mesh(0, 0, new Box3(-Infinity, Infinity, -1, 1));
  const index = createRainOccluderIndex([skinned, unbounded], 16);
  index.refresh();
  assert.equal(index.alwaysCheck.includes(skinned), true);
  assert.equal(index.alwaysCheck.includes(unbounded), true);
});

test("a crowded scene limits raycasts to nearby roofs", () => {
  const roofs = Array.from({ length: 100 }, (_, index) =>
    mesh((index % 10) * 32, Math.floor(index / 10) * 32)
  );
  const index = createRainOccluderIndex(roofs, 16);
  index.refresh();
  let candidates = 0;
  for (const roof of roofs) {
    candidates += index.getCell(
      roof.matrixWorld.elements[12], roof.matrixWorld.elements[14],
    ).length;
  }
  assert.equal(candidates, 100);
});
