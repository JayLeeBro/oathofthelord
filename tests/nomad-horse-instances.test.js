import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createNomadHorseInstances } from "../src/render/nomad-horse-instances.js";
import { createCentralLordHorse } from "../src/world/central-lord-horse.js";

function assertMatrixClose(actual, expected) {
  for (let i = 0; i < 16; i += 1) {
    assert.ok(Math.abs(actual.elements[i] - expected.elements[i]) < 0.00001);
  }
}

test("instanced nomad horses reproduce the lord horse model and gait", () => {
  const scene = new THREE.Scene();
  const pool = createNomadHorseInstances(scene, 2);
  const template = createCentralLordHorse();
  const sources = [];
  template.root.traverse((child) => { if (child.isMesh) sources.push(child); });
  assert.equal(scene.children.length, sources.length);
  assert.ok(scene.children.every((mesh) => mesh.count === 0));

  pool.setPose(0, 4, 2, -3, 0.7, 0.3, true, true, true, 0.4, true);
  template.root.position.set(4, 2, -3);
  template.root.rotation.set(0, 0.7, 0);
  template.fall(0.4, 2);
  template.update(0.3, true, true, true, false, 0, true);
  template.root.updateMatrixWorld(true);
  const actual = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const expected = new THREE.Matrix4();
  for (let i = 0; i < sources.length; i += 1) {
    const source = sources[i];
    const mesh = scene.children[i];
    const count = source.isInstancedMesh ? source.count : 1;
    assert.equal(mesh.count, count);
    for (let segment = 0; segment < count; segment += 1) {
      mesh.getMatrixAt(segment, actual);
      if (source.isInstancedMesh) {
        source.getMatrixAt(segment, local);
        expected.multiplyMatrices(source.matrixWorld, local);
      } else {
        expected.copy(source.matrixWorld);
      }
      assertMatrixClose(actual, expected);
    }
  }
  template.dispose();
  pool.dispose();
});

test("horse instances compact, grow and release shared resources", () => {
  const scene = new THREE.Scene();
  const pool = createNomadHorseInstances(scene, 2);
  const meshes = [...scene.children];
  const geometries = new Set(meshes.map((mesh) => mesh.geometry));
  const materials = new Set(meshes.map((mesh) => mesh.material));
  let disposedGeometries = 0;
  let disposedMaterials = 0;
  for (const geometry of geometries) geometry.addEventListener("dispose", () => { disposedGeometries += 1; });
  for (const material of materials) material.addEventListener("dispose", () => { disposedMaterials += 1; });
  pool.setPose(0, 1, 0, 0, 0, 0, false, false, true);
  pool.setPose(1, 10, 0, 0, 0, 0, false, false, true);
  pool.hide(0);
  const matrix = new THREE.Matrix4();
  for (const mesh of meshes) {
    assert.equal(mesh.count, mesh.name === "nomad-horse-reins" ? 6 : 1);
    mesh.getMatrixAt(0, matrix);
    assert.ok(matrix.elements[12] > 8);
  }
  pool.reserve(4);
  pool.setPose(3, 20, 0, 0, 0, 0, false, false, false);
  pool.setPose(4, 30, 0, 0, 0, 0, false, false, false);
  pool.setPose(5, 40, 0, 0, 0, 0, false, false, false);
  assert.throws(() => pool.setPose(6, 0, 0, 0, 0, 0, false, false, false), RangeError);
  assert.throws(() => pool.setPose(1, NaN, 0, 0, 0, 0, false, false, false), RangeError);
  pool.dispose();
  pool.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(disposedGeometries, geometries.size);
  assert.equal(disposedMaterials, materials.size);
  assert.throws(() => pool.hide(1), /disposed/);
});

test("independent horse identities survive rider slot reuse and hidden slots are reusable", () => {
  const scene = new THREE.Scene();
  const pool = createNomadHorseInstances(scene, 2);
  const horseId = 1073741824;
  pool.setPose(horseId, 12, 0, 0, 0, 0, false, false, false);
  pool.setPose(0, 20, 0, 0, 0, 0, false, false, true);
  pool.hide(0);
  pool.hide(0);
  pool.setPose(0, 30, 0, 0, 0, 0, false, false, true);
  const matrix = new THREE.Matrix4();
  const positions = [];
  const mesh = scene.children[0];
  assert.equal(mesh.count, 2);
  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    positions.push(matrix.elements[12]);
  }
  assert.ok(positions.some((x) => x > 10 && x < 14));
  assert.ok(positions.some((x) => x > 28 && x < 32));
  assert.throws(() => pool.setPose(-1, 0, 0, 0, 0, 0, false, false, false), RangeError);
  pool.dispose();
});
