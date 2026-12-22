const stride = 6;
const cellSize = 16;
const key = (x, z) => x + 1024 * z;

export function sendStaticObstacles(worker, boxes) {
  const values = boxes instanceof Map || boxes instanceof Set
    ? [...boxes.values()]
    : Array.from(boxes ?? []);
  const bounds = new Float64Array(values.length * stride);
  let i = 0;
  for (const box of values) {
    bounds[i++] = box.minX;
    bounds[i++] = box.maxX;
    bounds[i++] = box.minY;
    bounds[i++] = box.maxY;
    bounds[i++] = box.minZ;
    bounds[i++] = box.maxZ;
  }
  worker.postMessage({ type: "static-obstacles", bounds }, [bounds.buffer]);
}

export function createStaticObstacles() {
  const cells = new Map();
  const boxes = [];
  function load(bounds) {
    cells.clear();
    boxes.length = 0;
    for (let i = 0; i < bounds.length; i += stride) {
      const box = {
        minX: bounds[i], maxX: bounds[i + 1],
        minY: bounds[i + 2], maxY: bounds[i + 3],
        minZ: bounds[i + 4], maxZ: bounds[i + 5],
      };
      boxes.push(box);
      for (let x = Math.floor(box.minX / cellSize); x <= Math.floor(box.maxX / cellSize); x++) {
        for (let z = Math.floor(box.minZ / cellSize); z <= Math.floor(box.maxZ / cellSize); z++) {
          const id = key(x, z);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(box);
        }
      }
    }
  }
  function blocked(x, z, radius, overlapsBox, groundY, height) {
    for (let cx = Math.floor((x - radius) / cellSize); cx <= Math.floor((x + radius) / cellSize); cx++) {
      for (let cz = Math.floor((z - radius) / cellSize); cz <= Math.floor((z + radius) / cellSize); cz++) {
        const nearby = cells.get(key(cx, cz));
        if (!nearby) continue;
        for (let i = 0; i < nearby.length; i++) {
          const box = nearby[i];
          if (!overlapsBox(x, z, radius, box)) continue;
          if (
            Number.isFinite(groundY) &&
            Number.isFinite(height) &&
            Number.isFinite(box.minY) &&
            Number.isFinite(box.maxY) &&
            (box.maxY <= groundY + 0.02 || box.minY >= groundY + height)
          ) continue;
          return true;
        }
      }
    }
    return false;
  }
  return { load, blocked, boxes };
}
