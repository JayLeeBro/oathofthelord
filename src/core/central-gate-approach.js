export function getCentralGateLeafWidth(gateUnit) {
  return (13 - 1.5) * gateUnit + 0.42 * gateUnit;
}

export function hasCrossedCentralGate(z, gateDoorZ) {
  return Number.isFinite(gateDoorZ) && z < gateDoorZ;
}

export function getCentralGateApproachWaypoint(
  x,
  z,
  index,
  wallExtent,
  gateApproachHalfWidth,
  finalX,
  finalZ,
  result,
) {
  const exteriorExtent = wallExtent + 8;
  const northStagingZ = -exteriorExtent;
  const side = Math.abs(x) > 0.1 ? Math.sign(x) : index % 2 === 0 ? 1 : -1;

  if (Math.abs(x) <= gateApproachHalfWidth && z <= northStagingZ + 8) {
    result.x = finalX;
    result.z = finalZ;
  } else if (Math.abs(x) <= exteriorExtent - 2 && z > exteriorExtent - 2) {
    result.x = side * exteriorExtent;
    result.z = exteriorExtent;
  } else if (Math.abs(x) > exteriorExtent - 2 && z > northStagingZ + 1) {
    result.x = side * exteriorExtent;
    result.z = northStagingZ;
  } else if (Math.hypot(x, z - northStagingZ) > 2) {
    result.x = 0;
    result.z = northStagingZ;
  } else {
    result.x = finalX;
    result.z = finalZ;
  }
  return result;
}
