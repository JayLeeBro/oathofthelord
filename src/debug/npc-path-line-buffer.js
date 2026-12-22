export function reserveNPCPathPositions(geometry, requiredPoints) {
  const attribute = geometry.getAttribute("position");
  if (attribute.count >= requiredPoints) return attribute.array;
  let capacity = Math.max(1, attribute.count);
  while (capacity < requiredPoints) capacity *= 2;
  const positions = new Float32Array(capacity * 3);
  positions.set(attribute.array);
  const replacement = new attribute.constructor(positions, 3);
  replacement.setUsage(attribute.usage);
  geometry.dispose();
  geometry.setAttribute("position", replacement);
  return positions;
}

export function writeNPCPathPoint(positions, index, x, y, z) {
  const offset = index * 3;
  positions[offset] = x;
  positions[offset + 1] = y;
  positions[offset + 2] = z;
}
