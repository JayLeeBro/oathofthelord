import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { world } from "../src/config/game-config.js";

test("central east wall has two inward-facing torches without changing the south wall", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const end = source.indexOf("const soldierTorchLights");
  const start = source.lastIndexOf("for (const run of wallRuns) {", end);
  assert.ok(start >= 0 && end > start);
  const wallEdge = 120 * world.fortificationFootprintScale;
  const wallThickness = 10 * world.fortificationScale;
  const torches = [];
  runInNewContext(source.slice(start, end), {
    wallEdge,
    wallThickness,
    wallTopY: 17 * world.fortificationScale,
    wallRuns: [
      { axis: "x", fixed: wallEdge, start: -wallEdge, end: wallEdge },
      { axis: "z", fixed: wallEdge, start: -wallEdge, end: wallEdge },
    ],
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    scene: null,
    addWallTorch: (_scene, x, y, z, rotation) => torches.push({ x, y, z, rotation }),
  });
  assert.equal(torches.length, 2);
  assert.deepEqual(torches.map(({ x, z, rotation }) => [x, z, rotation]), [
    [wallEdge - wallThickness / 2, -6, Math.PI / 2],
    [wallEdge - wallThickness / 2, 6, Math.PI / 2],
  ]);
});

test("each central tower has an inward-facing torch beside its ladder and away from passages", () => {
  const source = readFileSync(new URL("../src/world/central-tower-ladder-torches.js", import.meta.url), "utf8");
  const getPlacement = runInNewContext(
    source.replace('import * as THREE from "three";', "")
      .replaceAll("export function ", "function ") + "\ngetLadderTorchPlacement",
  );
  const scale = world.fortificationScale;
  const edge = 120 * world.fortificationFootprintScale;
  const wallTopY = 17 * scale;
  const radiusAt = (height) => 10 * scale - (1.5 * scale) * height / (30 * scale);
  const wallThickness = 1.2 * scale;
  const ladderRadius = 8.5 * scale - 1.45;
  const towers = [
    { x: -edge, z: -edge, passageDirections: [[1, 0], [0, 1]] },
    { x: edge, z: -edge, passageDirections: [[-1, 0], [0, 1]] },
    { x: -edge, z: edge, passageDirections: [[1, 0], [0, -1]] },
    { x: edge, z: edge, passageDirections: [[-1, 0], [0, -1]] },
    { x: -20 * scale, z: -edge, passageDirections: [[-1, 0], [1, 0]], gate: true },
    { x: 20 * scale, z: -edge, passageDirections: [[-1, 0], [1, 0]], gate: true },
  ];
  assert.equal(towers.length, 6);
  for (const tower of towers) {
    const [entranceX, entranceZ] = tower.passageDirections[0];
    const directionX = tower.gate ? 0 : -entranceX;
    const directionZ = tower.gate ? 1 : -entranceZ;
    const ladder = {
      tower,
      baseX: tower.x + directionX * (ladderRadius - 0.35),
      baseZ: tower.z + directionZ * (ladderRadius - 0.35),
    };
    const torch = getPlacement(ladder, wallTopY, radiusAt, wallThickness);
    const dx = torch.x - tower.x;
    const dz = torch.z - tower.z;
    const radius = Math.hypot(dx, dz);
    assert.ok(Math.abs(radius - (radiusAt(torch.y) - wallThickness - 0.02)) < 1e-10);
    assert.ok(Math.abs(torch.rotationY - Math.atan2(dx, dz)) < 1e-10);
    assert.ok(Math.hypot(torch.x - ladder.baseX, torch.z - ladder.baseZ) > 1.4);
    for (const [x, z] of tower.passageDirections) {
      const difference = Math.atan2(Math.sin(torch.rotationY - Math.atan2(x, z)), Math.cos(torch.rotationY - Math.atan2(x, z)));
      assert.ok(Math.abs(difference) > Math.PI / 14 + 0.1);
    }
  }
});

test("tower torch lights reuse a bounded pool and match wall torch brightness", () => {
  const source = readFileSync(new URL("../src/world/central-tower-ladder-torches.js", import.meta.url), "utf8");
  class PointLight {
    constructor(color, intensity, distance) {
      this.color = color;
      this.intensity = intensity;
      this.distance = distance;
      this.position = { copy(position) { Object.assign(this, position); } };
    }
  }
  const createPool = runInNewContext(
    source.replace('import * as THREE from "three";', "")
      .replaceAll("export function ", "function ") + "\ncreateTowerTorchLightPool",
    { THREE: { PointLight } },
  );
  const lights = [];
  const positions = [0, 10, 20, 30, 40, 50].map((x) => ({ x, y: 1, z: 0 }));
  const pool = createPool({ add: (light) => lights.push(light) }, positions);
  assert.equal(lights.length, 3);
  pool.selectNearest({ x: 49, y: 1, z: 0 });
  assert.deepEqual(lights.map((light) => light.position.x), [50, 40, 30]);
  assert.ok(lights.every((light) => light.color === "#ffb35f" && light.distance === 38 * 0.9));

  pool.update(0, 1, 1);
  const expected = (4.5 + 10) * (
    0.92 + Math.sin(5 * 1.37) * 0.08 + Math.sin(5 * 0.71) * 0.04
  );
  assert.ok(Math.abs(lights[0].intensity - expected) < 1e-10);
  pool.update(1, 0, 0);
  assert.ok(lights.every((light) => light.intensity === 0));

  pool.selectNearest({ x: 1, y: 1, z: 0 });
  assert.deepEqual(lights.map((light) => light.position.x), [0, 10, 20]);
  assert.equal(lights.length, 3);
});
