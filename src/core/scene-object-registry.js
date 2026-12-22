import * as THREE from "three";

export function createSceneObjectRegistry({
  scene,
  collisionBoxes,
  onObstaclesChanged,
}) {
  const registrations = new Map();

  function synchronizeObstacleBoxes(registration) {
    for (const previousBox of registration.registeredCollisionBoxes ?? []) {
      const index = collisionBoxes.indexOf(previousBox);
      if (index !== -1) collisionBoxes.splice(index, 1);
    }
    registration.registeredCollisionBoxes = registration.blocksNavigation
      ? registration.collisionBoxes
      : [];
    if (registration.trackObstacleOwner) {
      for (const box of registration.registeredCollisionBoxes) {
        box.sceneObjectId = registration.id;
      }
    }
    collisionBoxes.push(...registration.registeredCollisionBoxes);
    onObstaclesChanged?.(collisionBoxes);
  }

  function calculateCollisionBoxes(object) {
    object.updateWorldMatrix(true, true);
    const markedMeshes = [];
    const explicitBoxes = [];
    object.traverse((child) => {
      for (const box of child.userData.explicitCollisionBoxes ?? []) {
        const transformed = box.clone().applyMatrix4(child.matrixWorld);
        transformed.walkableSurface = box.walkableSurface === true;
        transformed.blocksRangedLineOfSight =
          box.blocksRangedLineOfSight ??
          child.userData.blocksRangedLineOfSight;
        explicitBoxes.push(transformed);
      }
      if (child.isMesh && child.userData.sceneCollision === true) {
        markedMeshes.push(child);
        if (child.isInstancedMesh) {
          const matrix = new THREE.Matrix4();
          child.geometry.computeBoundingBox();
          for (let i = 0; i < child.count; i++) {
            child.getMatrixAt(i, matrix);
            matrix.premultiply(child.matrixWorld);
            explicitBoxes.push(child.geometry.boundingBox.clone().applyMatrix4(matrix));
          }
        }
      }
    });
    const sources = markedMeshes.length > 0
      ? markedMeshes.filter(mesh => !mesh.isInstancedMesh)
      : [object];
    return [...explicitBoxes, ...sources.map((source) => {
      const bounds = new THREE.Box3().setFromObject(source);
      if (bounds.isEmpty()) {
        throw new Error("A registered scene collision source has no geometry bounds.");
      }
      return {
        minX: bounds.min.x,
        maxX: bounds.max.x,
        minY: bounds.min.y,
        maxY: bounds.max.y,
        minZ: bounds.min.z,
        maxZ: bounds.max.z,
        walkableSurface: source.userData.walkableSurface === true,
        navigationFoundation: source.userData.navigationFoundation === true,
        blocksRangedLineOfSight:
          source.userData.blocksRangedLineOfSight,
        fortificationCastleId: source.userData.fortificationCastleId,
      };
    })].map((bounds) => {
      if (bounds instanceof THREE.Box3) {
        return {
          minX: bounds.min.x,
          maxX: bounds.max.x,
          minY: bounds.min.y,
          maxY: bounds.max.y,
          minZ: bounds.min.z,
          maxZ: bounds.max.z,
          walkableSurface: bounds.walkableSurface === true,
          blocksRangedLineOfSight:
            bounds.blocksRangedLineOfSight,
        };
      }
      return bounds;
    });
  }

  function getLocalBottom(object) {
    const rootInverse = object.matrixWorld.clone().invert();
    const bounds = new THREE.Box3();
    object.traverse((child) => {
      if (!child.isMesh || !child.geometry) return;
      child.geometry.computeBoundingBox();
      const rootLocalMatrix = new THREE.Matrix4().multiplyMatrices(
        rootInverse,
        child.matrixWorld,
      );
      if (child.isInstancedMesh && child.count > 0) {
        const instanceMatrix = new THREE.Matrix4();
        for (let index = 0; index < child.count; index += 1) {
          child.getMatrixAt(index, instanceMatrix);
          bounds.union(
            child.geometry.boundingBox
              .clone()
              .applyMatrix4(instanceMatrix)
              .applyMatrix4(rootLocalMatrix),
          );
        }
        return;
      }
      bounds.union(
        child.geometry.boundingBox.clone().applyMatrix4(rootLocalMatrix),
      );
    });
    return bounds.min.y;
  }

  function registerSceneObject(
    object,
    {
      id,
      blocksNavigation = true,
      parent = scene,
      groundOriginAligned = false,
      trackObstacleOwner = false,
    } = {},
  ) {
    if (!object?.isObject3D) {
      throw new TypeError("Scene registration requires a Three.js Object3D.");
    }
    if (!id) {
      throw new TypeError("Registered scene objects require a stable id.");
    }
    if (registrations.has(id)) {
      throw new Error(`Scene object "${id}" is already registered.`);
    }

    parent.add(object);
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.isEmpty()) {
      throw new Error(`Scene object "${id}" has no geometry bounds.`);
    }
    const localBottom = groundOriginAligned
      ? getLocalBottom(object)
      : 0;
    if (
      groundOriginAligned &&
      Math.abs(localBottom) > 0.02
    ) {
      parent.remove(object);
      throw new Error(
        `Ground scene object "${id}" must have its origin at the bottom center; local bottom is ${localBottom}.`,
      );
    }

    const registration = {
      id,
      object,
      bounds,
      blocksNavigation,
      trackObstacleOwner,
      collisionBoxes: blocksNavigation
        ? calculateCollisionBoxes(object)
        : [],
    };
    registrations.set(id, registration);
    synchronizeObstacleBoxes(registration);
    return registration;
  }

  function refreshCollisionBounds(id) {
    const registration = registrations.get(id);
    if (!registration) {
      throw new Error(`Unknown scene object "${id}".`);
    }
    registration.object.updateWorldMatrix(true, true);
    registration.collisionBoxes = registration.blocksNavigation
      ? calculateCollisionBoxes(registration.object)
      : [];
    synchronizeObstacleBoxes(registration);
    return registration.collisionBoxes;
  }

  function unregisterSceneObject(id) {
    const registration = registrations.get(id);
    if (!registration) {
      throw new Error(`Unknown scene object "${id}".`);
    }
    registrations.delete(id);
    registration.object.removeFromParent();
    registration.blocksNavigation = false;
    synchronizeObstacleBoxes(registration);
    return registration;
  }

  return {
    registerSceneObject,
    refreshCollisionBounds,
    unregisterSceneObject,
    getRegisteredObjects: () => [...registrations.values()],
  };
}
