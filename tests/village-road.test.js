import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { world } from "../src/config/game-config.js";
import { createSettlementPlacement } from "../src/world/settlements/placement.js";
import { createVillageRoadSurface } from "../src/world/village-road.js";

const source = readFileSync(new URL("../src/world/terrain.js", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/gm, "")
  .replace(/^export /gm, "");
const createTerrainSystem = runInNewContext(`${source}\ncreateTerrainSystem;`, {
  THREE: { MathUtils: {
    smoothstep(value, min, max) {
      const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
      return t * t * (3 - 2 * t);
    },
  } },
});
const terrain = createTerrainSystem({
  plateauRadius: world.hillPlateauRadius,
  slopeEndRadius: world.hillSlopeEndRadius,
  outerDepth: world.hillOuterDepth,
});

function renderedTerrainHeight(x, z) {
  const spacing = world.halfExtent * 2 / 320;
  const minX = Math.floor(x / spacing) * spacing;
  const minZ = Math.floor(z / spacing) * spacing;
  const u = (x - minX) / spacing;
  const v = (z - minZ) / spacing;
  const h = terrain.getTerrainHeight;
  const a = h(minX, minZ);
  const b = h(minX + spacing, minZ);
  const c = h(minX, minZ + spacing);
  const d = h(minX + spacing, minZ + spacing);
  return u + v <= 1
    ? a + (b - a) * u + (c - a) * v
    : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

test("village road continuously covers the rendered slope without floating far above the terrain", () => {
  const surface = createVillageRoadSurface(
    terrain.getTerrainHeight,
    createSettlementPlacement(),
  );
  const { positions, indices, centerZ, minimumHeight } = surface;
  assert.equal(positions.length / 3, 18 * 326);
  assert.equal(indices.length, 17 * 325 * 6);
  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = indices[offset] * 3;
    const b = indices[offset + 1] * 3;
    const c = indices[offset + 2] * 3;
    for (const [wa, wb, wc] of [[1, 0, 0], [0.5, 0.5, 0], [1 / 3, 1 / 3, 1 / 3]]) {
      const x = positions[a] * wa + positions[b] * wb + positions[c] * wc;
      const z = positions[a + 2] * wa + positions[b + 2] * wb + positions[c + 2] * wc + centerZ;
      const height = positions[a + 1] * wa + positions[b + 1] * wb +
        positions[c + 1] * wc + minimumHeight;
      assert.ok(height - renderedTerrainHeight(x, z) > 0.01, `${x}, ${z}`);
      assert.ok(height - terrain.getTerrainHeight(x, z) < 0.11, `${x}, ${z}`);
    }
  }
});

test("road vertices follow terrain under translated and rotated settlement placement", () => {
  const placement = createSettlementPlacement({ x: 35, z: -40, rotationY: 0.8 });
  const height = (x, z) => x * 0.02 + z * 0.04;
  const surface = createVillageRoadSurface(height, placement);
  for (let offset = 0; offset < surface.positions.length; offset += 39) {
    const point = placement.toWorld({
      x: surface.positions[offset],
      z: surface.positions[offset + 2] + surface.centerZ,
    });
    assert.ok(Math.abs(
      surface.positions[offset + 1] + surface.minimumHeight - height(point.x, point.z) - 0.1,
    ) < 0.00001);
  }
});
