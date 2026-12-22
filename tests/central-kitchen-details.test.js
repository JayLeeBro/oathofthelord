import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("central kitchen details preserve building bounds and doorway and release their resources", () => {
  const source = readFileSync(new URL("../src/world/central-kitchen-details.js", import.meta.url), "utf8")
    .replace(/import\s+(?:\*\s+as\s+THREE|\{[\s\S]*?\})\s+from\s+"[^"]+";\r?\n/g, "")
    .replace(/^export /gm, "");
  const disposable = () => ({ disposed: false, dispose() { this.disposed = true; } });
  class Transform {
    constructor() {
      const vector = () => ({ set(...values) { this.values = values; } });
      this.position = vector();
      this.rotation = vector();
      this.scale = vector();
    }
    updateMatrix() {
      this.matrix = {
        position: this.position.values,
        rotation: this.rotation.values,
        scale: this.scale.values,
      };
    }
  }
  class Instances {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.matrices = Array(count);
      this.instanceMatrix = {};
      this.userData = {};
    }
    setMatrixAt(index, matrix) { this.matrices[index] = matrix; }
    dispose() { this.disposed = true; }
  }
  class Group {
    constructor() { this.children = []; }
    add(mesh) { this.children.push(mesh); }
  }
  const textures = Array.from({ length: 3 }, disposable);
  const create = runInNewContext(`${source}\ncreateCentralKitchenDetails;`, {
    THREE: {
      Group, Object3D: Transform, InstancedMesh: Instances,
      BoxGeometry: class { dispose() { this.disposed = true; } },
      MeshStandardMaterial: class { dispose() { this.disposed = true; } },
    },
    createPlasterTexture: () => textures[0],
    createRoofTexture: () => textures[1],
    createStoneTexture: () => textures[2],
  });
  const plasterMaterial = {}, roofMaterial = {}, stoneMaterial = {}, timberMaterial = {};
  const details = create({
    width: 11, depth: 8, wallHeight: 3.8, wallThickness: 0.55,
    doorWidth: 2.4, roofRise: 2.1,
    plasterMaterial, roofMaterial, stoneMaterial, timberMaterial,
  });
  assert.equal(plasterMaterial.map, textures[0]);
  assert.equal(roofMaterial.map, textures[1]);
  assert.equal(stoneMaterial.map, textures[2]);
  assert.equal(details.root.children.length, 3);
  for (const mesh of details.root.children) {
    assert.equal(mesh.userData.sceneCollision, false);
    for (const { position: [x, y, z], rotation: [rx, , rz], scale: [w, h, d] } of mesh.matrices) {
      const cx = Math.abs(Math.cos(rx)), sx = Math.abs(Math.sin(rx));
      const cz = Math.abs(Math.cos(rz)), sz = Math.abs(Math.sin(rz));
      const ex = (cz * w + sz * h) / 2;
      const ey = (cx * sz * w + cx * cz * h + sx * d) / 2;
      const ez = (sx * sz * w + sx * cz * h + cx * d) / 2;
      assert.ok(Math.abs(x) + ex <= 5.8626467);
      assert.ok(y - ey >= -0.04 && y + ey <= 6.118268);
      assert.ok(Math.abs(z) + ez <= 4.6);
      if (z - ez > 4 && y - ey < 2.85) {
        assert.ok(x + ex <= -1.2 || x - ex >= 1.2, "front doorway stays clear");
      }
    }
  }
  const meshes = details.root.children;
  details.dispose();
  assert.ok(meshes.every((mesh) => mesh.disposed));
  assert.ok(meshes[0].geometry.disposed);
  assert.ok(meshes[2].material.disposed);
  assert.ok(textures.every((texture) => texture.disposed));
});
