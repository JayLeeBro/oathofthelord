import * as THREE from "three";
import { createDenseInstances } from "./dense-instances.js";

export function createNomadHeadwearInstances(scene, initialCapacity) {
  if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
    throw new RangeError("Headwear instance capacity must be a positive integer.");
  }
  const crown = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.225, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: "#51483c", roughness: 0.96 }),
    initialCapacity,
  );
  const trim = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.242, 0.245, 0.11, 8),
    new THREE.MeshStandardMaterial({ color: "#40342a", roughness: 1 }),
    initialCapacity,
  );
  crown.name = "nomad-felt-cap";
  trim.name = "nomad-fur-cap-trim";
  const parts = [crown, trim];
  const localMatrices = [
    new THREE.Matrix4().makeTranslation(0, 1.7, 0),
    new THREE.Matrix4().makeTranslation(0, 1.59, 0),
  ];
  const result = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const controllers = [];
  let capacity = initialCapacity;
  let disposed = false;
  for (const part of parts) {
    part.count = 0;
    part.frustumCulled = false;
    part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    controllers.push(createDenseInstances(part));
    scene.add(part);
  }

  function checkSlot(slot) {
    if (disposed) throw new Error("Nomad headwear instances have been disposed.");
    if (!Number.isInteger(slot) || slot < 0 || slot >= capacity) {
      throw new RangeError("Nomad headwear slot is outside the reserved capacity.");
    }
  }

  function reserve(nextCapacity) {
    if (disposed) throw new Error("Nomad headwear instances have been disposed.");
    if (!Number.isInteger(nextCapacity) || nextCapacity < 1) {
      throw new RangeError("Headwear instance capacity must be a positive integer.");
    }
    if (nextCapacity <= capacity) return;
    for (const controller of controllers) controller.resize(nextCapacity);
    capacity = nextCapacity;
  }

  function setPose(slot, rootMatrix) {
    checkSlot(slot);
    for (let i = 0; i < parts.length; i += 1) {
      result.multiplyMatrices(rootMatrix, localMatrices[i]);
      parts[i].setMatrixAt(slot, result);
    }
  }

  function hide(slot) {
    checkSlot(slot);
    for (const part of parts) part.setMatrixAt(slot, hidden);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const part of parts) {
      part.removeFromParent();
      part.dispose();
      part.geometry.dispose();
      part.material.dispose();
    }
  }

  return { reserve, setPose, hide, dispose };
}
