import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createBurlapSackAssets } from "../src/render/burlap-sack.js";
import { createSceneObjectRegistry } from "../src/core/scene-object-registry.js";
import { createVillage } from "../src/world/village.js";

test("sack assets provide a gathered cloth shape and dispose their resources", () => {
  const assets = createBurlapSackAssets();
  const positions = assets.geometry.getAttribute("position");
  const radiusAt = (height) => {
    let radius = 0;
    for (let index = 0; index < positions.count; index += 1) {
      if (Math.abs(positions.getY(index) - height) < 0.001) {
        radius = Math.max(radius, Math.hypot(positions.getX(index), positions.getZ(index)));
      }
    }
    return radius;
  };
  assert.ok(radiusAt(-0.25) > radiusAt(0.43) * 2);
  assert.ok(radiusAt(0.61) > radiusAt(0.43));
  assert.equal(assets.material.map, null);
  assert.ok(assets.geometry.getAttribute("color"));

  const disposed = [];
  assets.geometry.addEventListener("dispose", () => disposed.push("geometry"));
  assets.material.addEventListener("dispose", () => disposed.push("material"));
  assets.dispose();
  assert.deepEqual(disposed, ["geometry", "material"]);
});

test("village sacks are horizontally instanced and registered on the ground", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { getContext: () => ({ fillRect() {} }) };
    },
  };
  try {
    const scene = new THREE.Scene();
    const collisionBoxes = [];
    const registry = createSceneObjectRegistry({ scene, collisionBoxes });
    const village = createVillage({
      scene,
      getTerrainHeight: () => 0,
      registerSceneObject: registry.registerSceneObject,
    });
    const registration = village.registrations.find(
      (item) => item.id === "village-prop-grain-sacks",
    );
    assert.ok(registration);
    const stack = registration.object;
    assert.equal(stack.children.length, 1);
    const sacks = stack.children[0];
    assert.ok(sacks.isInstancedMesh);
    assert.equal(sacks.count, 3);
    const matrix = new THREE.Matrix4();
    const axis = new THREE.Vector3();
    const heights = [];
    for (let index = 0; index < sacks.count; index += 1) {
      sacks.getMatrixAt(index, matrix);
      axis.set(0, 1, 0).transformDirection(matrix);
      assert.ok(Math.abs(axis.y) < 1e-6);
      heights.push(matrix.elements[13]);
    }
    assert.ok(heights[2] > heights[0]);
    assert.ok(Math.abs(new THREE.Box3().setFromObject(stack).min.y) < 1e-5);
    assert.ok(registration.collisionBoxes.length > 0);
    const pickup = village.workSites.sackPickup;
    const sackBox = registration.collisionBoxes[0];
    const clearance = sackBox.minX - pickup.x;
    const largestCitizenRadius = 0.4 * 1.06 + 0.18;
    assert.ok(clearance > largestCitizenRadius);
    assert.ok(clearance < 0.9);
    assert.ok(pickup.faceX > pickup.x);
    village.dispose();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
