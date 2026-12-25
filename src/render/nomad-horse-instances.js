import * as THREE from "three";
import { createCentralLordHorse } from "../world/central-lord-horse.js";
import { createDenseInstances } from "./dense-instances.js";

export function createNomadHorseInstances(scene, initialCapacity) {
  if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
    throw new RangeError("Horse instance capacity must be a positive integer.");
  }
  const template = createCentralLordHorse();
  const parts = [];
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const localMatrix = new THREE.Matrix4();
  const worldMatrix = new THREE.Matrix4();
  const slotsByHorse = new Map();
  const freeSlots = [];
  let nextSlot = 0;
  let capacity = initialCapacity;
  let disposed = false;

  template.root.traverse((source) => {
    if (!source.isMesh) return;
    const segments = source.isInstancedMesh ? source.count : 1;
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, capacity * segments);
    mesh.name = `nomad-${source.name || "horse-part"}`;
    mesh.castShadow = source.castShadow;
    mesh.receiveShadow = source.receiveShadow;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    const dense = createDenseInstances(mesh);
    parts.push({ source, segments, mesh, dense });
    scene.add(mesh);
  });

  function checkHorseId(horseId) {
    if (disposed) throw new Error("Horse instances have been disposed.");
    if (!Number.isSafeInteger(horseId) || horseId < 0) {
      throw new RangeError("Horse instance identity must be a non-negative safe integer.");
    }
  }

  function getSlot(horseId) {
    let slot = slotsByHorse.get(horseId);
    if (slot !== undefined) return slot;
    if (freeSlots.length > 0) {
      slot = freeSlots.pop();
    } else {
      if (nextSlot >= capacity) {
        throw new RangeError("Horse instance capacity is exhausted; reserve more slots before rendering.");
      }
      slot = nextSlot++;
    }
    slotsByHorse.set(horseId, slot);
    return slot;
  }

  function reserve(nextCapacity) {
    if (disposed) throw new Error("Horse instances have been disposed.");
    if (!Number.isInteger(nextCapacity) || nextCapacity < 1) {
      throw new RangeError("Horse instance capacity must be a positive integer.");
    }
    if (nextCapacity <= capacity) return;
    for (const part of parts) part.dense.resize(nextCapacity * part.segments);
    capacity = nextCapacity;
  }

  function setPose(
    horseId,
    x,
    groundY,
    z,
    heading,
    time,
    moving,
    fast,
    reinsHeld,
    fallProgress = 0,
    singleHandReins = false,
  ) {
    checkHorseId(horseId);
    if (
      !Number.isFinite(x) || !Number.isFinite(groundY) || !Number.isFinite(z) ||
      !Number.isFinite(heading) || !Number.isFinite(time) ||
      !Number.isFinite(fallProgress) || fallProgress < 0 || fallProgress > 1
    ) {
      throw new RangeError("Horse pose coordinates, time, and fall progress must be valid.");
    }
    const slot = getSlot(horseId);
    template.root.position.set(x, groundY, z);
    template.root.rotation.set(0, heading, 0);
    template.fall(fallProgress, groundY);
    template.update(time, moving, fast, reinsHeld, false, 0, singleHandReins);
    template.root.updateMatrixWorld(true);
    for (const part of parts) {
      const base = slot * part.segments;
      if (part.source.isInstancedMesh) {
        for (let segment = 0; segment < part.segments; segment += 1) {
          part.source.getMatrixAt(segment, localMatrix);
          worldMatrix.multiplyMatrices(part.source.matrixWorld, localMatrix);
          part.mesh.setMatrixAt(base + segment, worldMatrix);
        }
      } else {
        part.mesh.setMatrixAt(base, part.source.matrixWorld);
      }
    }
  }

  function hide(horseId) {
    checkHorseId(horseId);
    const slot = slotsByHorse.get(horseId);
    if (slot === undefined) return;
    for (const part of parts) {
      const base = slot * part.segments;
      for (let segment = 0; segment < part.segments; segment += 1) {
        part.mesh.setMatrixAt(base + segment, hiddenMatrix);
      }
    }
    slotsByHorse.delete(horseId);
    freeSlots.push(slot);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    slotsByHorse.clear();
    freeSlots.length = 0;
    for (const part of parts) {
      part.mesh.removeFromParent();
      part.mesh.dispose();
    }
    template.dispose();
  }

  return { reserve, setPose, hide, dispose };
}
