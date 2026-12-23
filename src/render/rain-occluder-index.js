import * as THREE from "three";

export function isRainOccludedByVolume(volume, x, z, y) {
  const deltaX = x - volume.centerX;
  const deltaZ = z - volume.centerZ;
  if (
    Math.abs(deltaX) > volume.boundsHalfWidthX ||
    Math.abs(deltaZ) > volume.boundsHalfWidthZ
  ) return false;
  const localX =
    volume.rotationCosine * deltaX - volume.rotationSine * deltaZ;
  const localZ =
    volume.rotationSine * deltaX + volume.rotationCosine * deltaZ;
  return (
    Math.abs(localX) <= volume.halfWidth &&
    Math.abs(localZ) <= volume.halfDepth &&
    y <= volume.height + 0.06
  );
}

export function createRainOccluderIndex(objects, cellSize = 16) {
  const cells = new Map();
  const alwaysCheck = [];
  const entries = objects.map((object) => ({
    object,
    matrix: new Float64Array(16),
    geometry: null,
    position: null,
    positionVersion: -1,
    instanceVersion: -1,
    count: -1,
  }));
  const bounds = new THREE.Box3();
  const instanceMatrix = new THREE.Matrix4();
  const worldMatrix = new THREE.Matrix4();
  let initialized = false;

  function addToCells(object, box) {
    if (
      box.isEmpty() ||
      !Number.isFinite(box.min.x) || !Number.isFinite(box.max.x) ||
      !Number.isFinite(box.min.z) || !Number.isFinite(box.max.z)
    ) return false;
    const minX = Math.floor(box.min.x / cellSize);
    const maxX = Math.floor(box.max.x / cellSize);
    const minZ = Math.floor(box.min.z / cellSize);
    const maxZ = Math.floor(box.max.z / cellSize);
    if (
      !Number.isSafeInteger(minX) || !Number.isSafeInteger(maxX) ||
      !Number.isSafeInteger(minZ) || !Number.isSafeInteger(maxZ)
    ) return false;
    if ((maxX - minX + 1) * (maxZ - minZ + 1) > 4096) return false;
    for (let x = minX; x <= maxX; x += 1) {
      let column = cells.get(x);
      if (!column) {
        column = new Map();
        cells.set(x, column);
      }
      for (let z = minZ; z <= maxZ; z += 1) {
        let cell = column.get(z);
        if (!cell) {
          cell = [];
          column.set(z, cell);
        }
        if (!cell.includes(object)) cell.push(object);
      }
    }
    return true;
  }

  function rebuild() {
    cells.clear();
    alwaysCheck.length = 0;
    for (const entry of entries) {
      const object = entry.object;
      const geometry = object.geometry;
      entry.matrix.set(object.matrixWorld.elements);
      entry.geometry = geometry;
      entry.position = geometry?.attributes?.position ?? null;
      entry.positionVersion = geometry?.attributes?.position?.version ?? -1;
      entry.instanceVersion = object.instanceMatrix?.version ?? -1;
      entry.count = object.count ?? -1;
      if (!geometry || object.isSkinnedMesh || object.morphTargetInfluences) {
        alwaysCheck.push(object);
        continue;
      }
      geometry.computeBoundingBox();
      if (!geometry.boundingBox) {
        alwaysCheck.push(object);
        continue;
      }
      if (object.isInstancedMesh) {
        let indexed = true;
        for (let index = 0; index < object.count; index += 1) {
          object.getMatrixAt(index, instanceMatrix);
          worldMatrix.multiplyMatrices(object.matrixWorld, instanceMatrix);
          bounds.copy(geometry.boundingBox).applyMatrix4(worldMatrix);
          if (!addToCells(object, bounds)) {
            indexed = false;
            break;
          }
        }
        if (!indexed) alwaysCheck.push(object);
      } else {
        bounds.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
        if (!addToCells(object, bounds)) alwaysCheck.push(object);
      }
    }
    initialized = true;
  }

  function refresh() {
    if (!initialized) {
      rebuild();
      return;
    }
    for (const entry of entries) {
      const object = entry.object;
      if (
        entry.geometry !== object.geometry ||
        entry.position !== (object.geometry?.attributes?.position ?? null) ||
        entry.positionVersion !== (object.geometry?.attributes?.position?.version ?? -1) ||
        entry.instanceVersion !== (object.instanceMatrix?.version ?? -1) ||
        entry.count !== (object.count ?? -1)
      ) {
        rebuild();
        return;
      }
      const elements = object.matrixWorld.elements;
      for (let index = 0; index < 16; index += 1) {
        if (entry.matrix[index] !== elements[index]) {
          rebuild();
          return;
        }
      }
    }
  }

  function getCell(x, z) {
    return cells.get(Math.floor(x / cellSize))?.get(Math.floor(z / cellSize));
  }

  return { refresh, getCell, alwaysCheck };
}
