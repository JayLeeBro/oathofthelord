export function createSettlementPlacement({ x = 0, z = 0, rotationY = 0 } = {}) {
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);

  function toWorld(point) {
    return {
      ...point,
      x: x + cos * point.x + sin * point.z,
      z: z - sin * point.x + cos * point.z,
      rotationY:
        point.rotationY == null ? rotationY : point.rotationY + rotationY,
    };
  }

  function fromWorld(point) {
    const offsetX = point.x - x;
    const offsetZ = point.z - z;
    return {
      ...point,
      x: cos * offsetX - sin * offsetZ,
      z: sin * offsetX + cos * offsetZ,
      rotationY:
        point.rotationY == null ? 0 : point.rotationY - rotationY,
    };
  }

  return Object.freeze({
    x,
    z,
    rotationY,
    toWorld,
    fromWorld,
  });
}
