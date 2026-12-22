export function createVillageRoadSurface(getTerrainHeight, placement) {
  const width = 8.2;
  const startZ = -30.825;
  const endZ = -193.175;
  const columns = Math.ceil(width / 0.5);
  const rows = Math.ceil((startZ - endZ) / 0.5);
  const centerZ = (startZ + endZ) / 2;
  const positions = new Float32Array((columns + 1) * (rows + 1) * 3);
  const indices = new Uint32Array(columns * rows * 6);
  let minimumHeight = Infinity;

  for (let row = 0; row <= rows; row += 1) {
    const z = startZ + (endZ - startZ) * row / rows;
    for (let column = 0; column <= columns; column += 1) {
      const x = -width / 2 + width * column / columns;
      const worldPoint = placement.toWorld({ x, z });
      const height = getTerrainHeight(worldPoint.x, worldPoint.z) + 0.1;
      const offset = (row * (columns + 1) + column) * 3;
      positions[offset] = x;
      positions[offset + 1] = height;
      positions[offset + 2] = z - centerZ;
      minimumHeight = Math.min(minimumHeight, height);
    }
  }
  for (let offset = 1; offset < positions.length; offset += 3) {
    positions[offset] -= minimumHeight;
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const first = row * (columns + 1) + column;
      const next = first + columns + 1;
      const offset = (row * columns + column) * 6;
      indices.set([first, first + 1, next, first + 1, next + 1, next], offset);
    }
  }
  return { positions, indices, centerZ, minimumHeight };
}
