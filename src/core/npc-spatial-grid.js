export function createNPCSpatialGrid(cellSize) {
  const cells = new Map();
  const orderedCells = [];

  function findCellIndex(cellX, cellZ) {
    let low = 0;
    let high = orderedCells.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const cell = orderedCells[middle];
      if (cell.cellX < cellX || (cell.cellX === cellX && cell.cellZ < cellZ)) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  function add(npc) {
    const cellX = Math.floor(npc.x / cellSize);
    const cellZ = Math.floor(npc.z / cellSize);
    const key = `${cellX}:${cellZ}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = [];
      cell.cellX = cellX;
      cell.cellZ = cellZ;
      cells.set(key, cell);
      orderedCells.splice(findCellIndex(cellX, cellZ), 0, cell);
    }
    cell.push(npc);
  }

  function remove(npc, x, z) {
    const cellX = Math.floor(x / cellSize);
    const cellZ = Math.floor(z / cellSize);
    const key = `${cellX}:${cellZ}`;
    const cell = cells.get(key);
    if (!cell) return;
    const index = cell.indexOf(npc);
    if (index >= 0) cell.splice(index, 1);
    if (cell.length === 0) {
      cells.delete(key);
      orderedCells.splice(findCellIndex(cellX, cellZ), 1);
    }
  }

  function forEachNearby(x, z, radius, callback) {
    const minX = Math.floor((x - radius) / cellSize);
    const maxX = Math.floor((x + radius) / cellSize);
    const minZ = Math.floor((z - radius) / cellSize);
    const maxZ = Math.floor((z + radius) / cellSize);
    const cellCount = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (cellCount > orderedCells.length) {
      for (let index = findCellIndex(minX, minZ); index < orderedCells.length; index += 1) {
        const cell = orderedCells[index];
        if (cell.cellX > maxX) break;
        if (cell.cellZ < minZ || cell.cellZ > maxZ) continue;
        for (const npc of cell) callback(npc);
      }
      return;
    }
    for (let cellX = minX; cellX <= maxX; cellX += 1) {
      for (let cellZ = minZ; cellZ <= maxZ; cellZ += 1) {
        const cell = cells.get(`${cellX}:${cellZ}`);
        if (!cell) continue;
        for (const npc of cell) callback(npc);
      }
    }
  }

  return {
    get(key) { return cells.get(key); },
    clear() {
      cells.clear();
      orderedCells.length = 0;
    },
    add,
    remove,
    forEachNearby,
  };
}
