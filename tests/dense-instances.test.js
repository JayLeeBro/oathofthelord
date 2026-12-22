import test from "node:test";
import assert from "node:assert/strict";
import { createDenseInstances } from "../src/render/dense-instances.js";

class Attribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = array.length / itemSize;
    this.version = 0;
    this.updateRanges = [];
    this.onUploadCallback = () => {};
    this.usage = 35048;
  }
  set needsUpdate(value) {
    if (value) this.version += 1;
  }
  setUsage(usage) { this.usage = usage; }
  onUpload(callback) { this.onUploadCallback = callback; }
  clearUpdateRanges() { this.updateRanges.length = 0; }
}

function matrix(x, scale = 1) {
  return { elements: [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, x, 0, 0, 1] };
}

function mesh(capacity) {
  return {
    count: capacity,
    instanceMatrix: new Attribute(new Float32Array(capacity * 16), 16),
    instanceColor: null,
    disposedAttributes: [],
    dispose() {
      this.disposedAttributes.push([this.instanceMatrix, this.instanceColor]);
    },
  };
}

function upload(mesh) {
  mesh.instanceMatrix.onUploadCallback();
  mesh.instanceColor?.onUploadCallback();
}

test("sparse NPC indices and paired limbs submit only occupied slots", () => {
  const instances = mesh(100);
  createDenseInstances(instances);
  instances.setMatrixAt(92, matrix(12));
  instances.setMatrixAt(93, matrix(13));
  assert.equal(instances.count, 2);
  assert.equal(instances.instanceMatrix.array[12], 12);
  assert.equal(instances.instanceMatrix.array[28], 13);
  assert.equal(instances.instanceMatrix.count, 100);
  instances.setMatrixAt(92, matrix(0, 0));
  assert.equal(instances.count, 1);
  assert.equal(instances.instanceMatrix.array[12], 13);
  instances.setMatrixAt(93, matrix(18));
  assert.equal(instances.instanceMatrix.array[12], 18);
  instances.setMatrixAt(92, matrix(20));
  assert.equal(instances.count, 2);
  assert.equal(instances.instanceMatrix.array[28], 20);
});

test("colors follow swapped NPCs and survive offscreen hide and return", () => {
  const instances = mesh(16);
  createDenseInstances(instances);
  instances.setColorAt(9, { r: 1, g: 0, b: 0 });
  instances.setColorAt(12, { r: 0, g: 0, b: 1 });
  instances.setMatrixAt(9, matrix(9));
  instances.setMatrixAt(12, matrix(12));
  upload(instances);
  instances.setMatrixAt(9, matrix(0, 0));
  assert.deepEqual([...instances.instanceColor.array.slice(0, 3)], [0, 0, 1]);
  instances.setColorAt(9, { r: 0, g: 1, b: 0 });
  instances.setMatrixAt(9, matrix(9));
  assert.deepEqual([...instances.instanceColor.array.slice(3, 6)], [0, 1, 0]);
  instances.setColorAt(12, { r: 1, g: 1, b: 0 });
  assert.deepEqual([...instances.instanceColor.array.slice(0, 3)], [1, 1, 0]);
});

test("growth disposes old instance buffers without losing occupied slots or hidden colors", () => {
  const instances = mesh(4);
  const controller = createDenseInstances(instances);
  instances.setMatrixAt(3, matrix(3));
  instances.setColorAt(3, { r: 1, g: 0, b: 0 });
  instances.setColorAt(2, { r: 0, g: 1, b: 0 });
  const oldMatrix = instances.instanceMatrix;
  const oldColor = instances.instanceColor;
  controller.resize(12);
  assert.deepEqual(instances.disposedAttributes, [[oldMatrix, oldColor]]);
  assert.equal(instances.count, 1);
  assert.equal(instances.instanceMatrix.count, 12);
  assert.equal(instances.instanceMatrix.array[12], 3);
  instances.setMatrixAt(2, matrix(2));
  instances.setMatrixAt(11, matrix(11));
  assert.equal(instances.count, 3);
  assert.deepEqual([...instances.instanceColor.array.slice(3, 6)], [0, 1, 0]);
  assert.deepEqual([...instances.instanceColor.array.slice(6, 9)], [1, 1, 1]);
  instances.setMatrixAt(3, matrix(0, 0));
  instances.setMatrixAt(11, matrix(15));
  assert.equal(instances.instanceMatrix.array[12], 15);
});

test("unchanged corpse poses do not upload and changed ranges reuse one object", () => {
  const instances = mesh(128);
  createDenseInstances(instances);
  instances.setMatrixAt(127, matrix(0.1));
  const range = instances.instanceMatrix.updateRanges[0];
  upload(instances);
  const version = instances.instanceMatrix.version;
  instances.setMatrixAt(127, matrix(0.1));
  assert.equal(instances.instanceMatrix.version, version);
  assert.equal(instances.instanceMatrix.updateRanges.length, 0);
  instances.setMatrixAt(127, matrix(0.2));
  instances.setMatrixAt(2, matrix(2));
  assert.equal(instances.instanceMatrix.updateRanges[0], range);
  assert.deepEqual(range, { start: 0, count: 32 });
  assert.equal(instances.instanceMatrix.version, version + 1);
});

test("existing matrices are packed with their colors and invalid indices are explicit errors", () => {
  const instances = mesh(8);
  instances.instanceMatrix.array.set(matrix(5).elements, 5 * 16);
  instances.instanceColor = new Attribute(new Float32Array(24).fill(1), 3);
  instances.instanceColor.array.set([0, 1, 0], 5 * 3);
  createDenseInstances(instances);
  assert.equal(instances.count, 1);
  assert.equal(instances.instanceMatrix.array[12], 5);
  assert.deepEqual([...instances.instanceColor.array.slice(0, 3)], [0, 1, 0]);
  assert.throws(() => instances.setMatrixAt(8, matrix(8)), RangeError);
  assert.throws(() => instances.setColorAt(-1, { r: 1, g: 1, b: 1 }), RangeError);
  instances.setMatrixAt(5, matrix(0, 0));
  assert.equal(instances.count, 0);
});
