import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createNomadHeadwearInstances } from "../src/render/nomad-headwear-instances.js";

test("nomad caps follow the rider transform and compact when hidden", () => {
  const scene = new THREE.Scene();
  const caps = createNomadHeadwearInstances(scene, 2);
  const parts = [...scene.children];
  assert.equal(parts.length, 2);
  assert.ok(parts.every((part) => part.count === 0));
  const transform = new THREE.Matrix4().makeTranslation(4, 2, -3);
  caps.setPose(0, transform);
  caps.setPose(1, new THREE.Matrix4().makeTranslation(9, 0, 0));
  caps.hide(0);
  const actual = new THREE.Matrix4();
  for (const part of parts) {
    assert.equal(part.count, 1);
    part.getMatrixAt(0, actual);
    assert.equal(actual.elements[12], 9);
  }
  caps.reserve(4);
  const tilted = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  caps.setPose(3, tilted);
  parts[0].getMatrixAt(1, actual);
  assert.ok(Math.abs(actual.elements[12] + 1.7) < 0.00001);
  assert.throws(() => caps.hide(4), RangeError);
  caps.dispose();
  assert.equal(scene.children.length, 0);
});

test("nomad cap instance buffers and shared assets are disposed once", () => {
  const scene = new THREE.Scene();
  const caps = createNomadHeadwearInstances(scene, 1);
  const parts = [...scene.children];
  let geometryDisposals = 0;
  let materialDisposals = 0;
  let meshDisposals = 0;
  for (const part of parts) {
    part.addEventListener("dispose", () => { meshDisposals += 1; });
    part.geometry.addEventListener("dispose", () => { geometryDisposals += 1; });
    part.material.addEventListener("dispose", () => { materialDisposals += 1; });
  }
  caps.dispose();
  caps.dispose();
  assert.equal(meshDisposals, 2);
  assert.equal(geometryDisposals, 2);
  assert.equal(materialDisposals, 2);
  assert.throws(() => caps.setPose(0, new THREE.Matrix4()), /disposed/);
});
