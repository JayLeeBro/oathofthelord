import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { world } from "../src/config/game-config.js";

test("central gate jambs meet the bridge without overlapping its faces", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("const gateJambMaterial =");
  const end = source.indexOf("const gateOpeningHalfWidth =", start);
  assert.ok(start >= 0 && end > start);
  const meshes = [];
  const collisions = [];
  class Mesh {
    constructor(geometry) {
      this.geometry = geometry;
      this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }) };
    }
  }
  const gateUnit = world.fortificationScale * world.gateScale;
  const gateDoorTopY = 13 * gateUnit;
  runInNewContext(source.slice(start, end), {
    THREE: {
      Mesh,
      MeshStandardMaterial: class {},
      BoxGeometry: class {
        constructor(width, height, depth) { Object.assign(this, { width, height, depth }); }
      },
    },
    gateUnit,
    gateDoorTopY,
    gateZ: -30,
    wallThickness: 10 * world.fortificationScale,
    scene: { add: mesh => meshes.push(mesh) },
    addWallCollisionBox: (...args) => collisions.push(args),
  });
  assert.equal(meshes.length, 2);
  for (const mesh of meshes) {
    assert.equal(mesh.position.y - mesh.geometry.height / 2, 0);
    assert.equal(mesh.position.y + mesh.geometry.height / 2, gateDoorTopY);
  }
  assert.equal(collisions.length, 2);
  for (const collision of collisions) assert.equal(collision[5], 14.5 * gateUnit);
});
