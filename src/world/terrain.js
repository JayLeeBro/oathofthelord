import * as THREE from "three";

export const terrainDefaults = Object.freeze({
  maxStepHeight: 1.0,
  maxSlopeAngle: 70,
  sampleSpacing: 0.18,
});

export function createTerrainSystem({
  plateauRadius,
  slopeEndRadius,
  outerDepth,
  maxStepHeight = terrainDefaults.maxStepHeight,
  maxSlopeAngle = terrainDefaults.maxSlopeAngle,
}) {
  function getTerrainHeight(x, z) {
    const distanceFromCenter = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const edgeVariation =
      Math.sin(angle * 3 + 0.8) * 3.5 +
      Math.sin(angle * 7 - 1.2) * 1.4;
    const plateauEdge = plateauRadius + edgeVariation;
    if (distanceFromCenter <= plateauEdge) return 0;
    const slope = THREE.MathUtils.smoothstep(
      distanceFromCenter,
      plateauEdge,
      slopeEndRadius + edgeVariation * 1.6,
    );
    const rollingGround =
      Math.sin(x * 0.075 + z * 0.024) * 0.45 +
      Math.sin(z * 0.061 - x * 0.018) * 0.32 +
      Math.sin((x + z) * 0.033) * 0.22;
    return -outerDepth * slope + rollingGround * Math.min(1, slope);
  }

  function getTerrainGradient(x, z) {
    const sampleDistance = 0.2;
    return {
      x:
        (
          getTerrainHeight(x + sampleDistance, z) -
          getTerrainHeight(x - sampleDistance, z)
        ) / (sampleDistance * 2),
      z:
        (
          getTerrainHeight(x, z + sampleDistance) -
          getTerrainHeight(x, z - sampleDistance)
        ) / (sampleDistance * 2),
    };
  }

  function getSlopeAngle(x, z) {
    const gradient = getTerrainGradient(x, z);
    return THREE.MathUtils.radToDeg(
      Math.atan(Math.hypot(gradient.x, gradient.z)),
    );
  }

  function isTransitionWalkable(startX, startZ, endX, endZ) {
    const distance = Math.hypot(endX - startX, endZ - startZ);
    if (distance < 0.0001) return true;
    const startHeight = getTerrainHeight(startX, startZ);
    const endHeight = getTerrainHeight(endX, endZ);
    const sampleCount = Math.max(
      1,
      Math.ceil(distance / terrainDefaults.sampleSpacing),
    );
    let previousHeight = startHeight;
    for (let sample = 1; sample <= sampleCount; sample += 1) {
      const progress = sample / sampleCount;
      const x = THREE.MathUtils.lerp(startX, endX, progress);
      const z = THREE.MathUtils.lerp(startZ, endZ, progress);
      const height = getTerrainHeight(x, z);
      const segmentDistance = distance / sampleCount;
      const stepHeight = Math.abs(height - previousHeight);
      if (stepHeight > maxStepHeight) {
        return false;
      }
      previousHeight = height;
    }
    return true;
  }

  function registerTerrainMesh(mesh) {
    mesh.userData.navMeshSurface = true;
    mesh.userData.navMeshKind = "terrain";
    mesh.userData.terrainCollision = true;
    mesh.userData.getTerrainHeight = getTerrainHeight;
    return mesh;
  }

  function createHeightSamples(minX, minZ, maxX, maxZ, spacing) {
    const columns = Math.ceil((maxX - minX) / spacing) + 1;
    const rows = Math.ceil((maxZ - minZ) / spacing) + 1;
    const heights = new Float32Array(columns * rows);
    for (let row = 0; row < rows; row += 1) {
      const z = minZ + row * spacing;
      for (let column = 0; column < columns; column += 1) {
        heights[row * columns + column] =
          getTerrainHeight(minX + column * spacing, z);
      }
    }
    return { minX, minZ, spacing, columns, rows, heights };
  }

  return {
    getTerrainHeight,
    getTerrainGradient,
    getSlopeAngle,
    isTransitionWalkable,
    registerTerrainMesh,
    createHeightSamples,
    maxStepHeight,
    maxSlopeAngle,
    navigationProfile: {
      formula: "layered-hill",
      plateauRadius,
      slopeEndRadius,
      outerDepth,
      sampleSpacing: terrainDefaults.sampleSpacing,
      maxStepHeight,
      maxSlopeAngle,
    },
  };
}
