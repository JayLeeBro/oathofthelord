function getLocalSurfacePoint(surface, x, z) {
  const deltaX = x - surface.x;
  const deltaZ = z - surface.z;
  return {
    x:
      surface.rotationCosine * deltaX -
      surface.rotationSine * deltaZ,
    z:
      surface.rotationSine * deltaX +
      surface.rotationCosine * deltaZ,
  };
}

export function getNavigationSurfaceHeight(surfaces, x, z) {
  let height = null;
  for (const surface of surfaces ?? []) {
    const local = getLocalSurfacePoint(surface, x, z);
    if (
      Math.abs(local.x) > surface.halfWidth ||
      local.z < surface.startZ ||
      local.z > surface.endZ
    ) {
      continue;
    }
    const candidate =
      surface.kind === "ramp"
        ? surface.bottomY +
          (surface.topY - surface.bottomY) *
            Math.max(0, Math.min(1, (local.z - surface.startZ) /
              (surface.endZ - surface.startZ)))
        : surface.topY;
    height = height === null ? candidate : Math.max(height, candidate);
  }
  return height;
}

export function sampleNavigationHeight(terrainHeight, surfaces, x, z) {
  const surfaceHeight = getNavigationSurfaceHeight(surfaces, x, z);
  return surfaceHeight === null
    ? terrainHeight
    : Math.max(terrainHeight, surfaceHeight);
}
