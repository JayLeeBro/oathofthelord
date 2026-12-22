import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { BANDIT_CAMP_BENCHES } from "../src/core/bandit-camp-layout.js";

class Vector {
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

class Object3D {
  constructor() {
    this.position = new Vector();
    this.rotation = new Vector();
    this.scale = new Vector();
    this.userData = {};
  }

  updateMatrix() {
    this.matrix = {
      position: { ...this.position },
      rotation: { ...this.rotation },
      scale: { ...this.scale },
    };
  }
}

class Group extends Object3D {
  constructor() {
    super();
    this.children = [];
  }

  add(child) {
    this.children.push(child);
  }
}

class Geometry {
  constructor() {
    this.bottom = -0.5;
  }

  computeBoundingBox() {
    this.boundingBox = { min: { y: this.bottom } };
  }

  translate(_x, y) {
    this.bottom += y;
    return this;
  }

  setAttribute(name, attribute) {
    this[name] = attribute;
  }

  computeVertexNormals() {}
}

class InstancedMesh {
  constructor(geometry, material, count) {
    this.geometry = geometry;
    this.material = material;
    this.count = count;
    this.userData = {};
    this.instanceMatrix = {};
    this.matrices = [];
  }

  setMatrixAt(index, matrix) {
    this.matrices[index] = matrix;
  }

  setColorAt(index, color) {
    this.colors ??= [];
    this.colors[index] = color;
  }

  computeBoundingSphere() {}
}

class Material {
  constructor(options) {
    Object.assign(this, options);
  }
}

class Mesh extends Object3D {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

const source = readFileSync(
  new URL("../src/world/bandit-camp.js", import.meta.url),
  "utf8",
).replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
const { createBanditCamp, updateBanditCampFire, disposeBanditCamp } = runInNewContext(`${source}\n({ createBanditCamp, updateBanditCampFire, disposeBanditCamp })`, {
  BANDIT_CAMP_BENCHES,
  THREE: {
    Group,
    Object3D,
    InstancedMesh,
    DodecahedronGeometry: Geometry,
    BoxGeometry: Geometry,
    ConeGeometry: Geometry,
    BufferGeometry: Geometry,
    Float32BufferAttribute: class {
      constructor(array, size) { this.array = array; this.itemSize = size; }
    },
    Mesh,
    MeshStandardMaterial: Material,
    MeshBasicMaterial: Material,
    Color: class { constructor(value) { this.value = value; } },
  },
});

test("camp pieces follow the ground and only solid pieces block navigation", () => {
  const ground = (x, z) => 3 + (x - 100) * 0.1 + (z - 200) * 0.1;
  const camp = createBanditCamp({ x: 100, z: 200 }, ground);
  assert.equal(camp.position.x, 100);
  assert.equal(camp.position.z, 200);
  assert.equal(camp.children.length, 6);
  assert.equal(camp.children[0].userData.sceneCollision, false);
  assert.equal(camp.children[1].userData.sceneCollision, true);
  assert.equal(camp.children[2].userData.sceneCollision, false);
  for (const tent of camp.children.slice(3, 5)) {
    assert.match(tent.name, /^bandit-camp-tent-/);
    assert.equal(tent.userData.sceneCollision, true);
    assert.equal(tent.userData.rainOccluder, true);
  }
  assert.equal(camp.children[3].geometry, camp.children[4].geometry);
  assert.equal(camp.children[3].material, camp.children[4].material);
  assert.equal(camp.children[3].position.z, 7);
  assert.equal(camp.children[4].position.x, 7);
  assert.equal(camp.children[4].position.z, 0);
  assert.equal(camp.children[4].rotation.y, Math.PI / 2);
  assert.equal(camp.children[5].name, "bandit-camp-roast");
  assert.equal(camp.children[5].userData.sceneCollision, false);
  assert.ok(camp.children[1].matrices.some((matrix) =>
    matrix.scale.x === 2.2 && matrix.scale.y === 0.08 && matrix.scale.z === 0.08
  ));
  let minimum = Infinity;
  for (const mesh of camp.children.slice(0, 2)) {
    assert.equal(mesh.geometry.bottom, 0);
    for (const matrix of mesh.matrices) {
      const position = matrix.position;
      minimum = Math.min(minimum, position.y);
      const offset = camp.position.y + position.y -
        ground(camp.position.x + position.x, camp.position.z + position.z);
      assert.ok(Math.abs(offset) < 1e-10 || Math.abs(offset - 1.04) < 1e-10);
    }
  }
  for (const tent of camp.children.slice(3, 5)) {
    minimum = Math.min(minimum, tent.position.y);
    assert.ok(Math.abs(
      camp.position.y + tent.position.y -
      ground(camp.position.x + tent.position.x, camp.position.z + tent.position.z),
    ) < 1e-10);
  }
  assert.equal(minimum, 0);
});

test("campfire has five bright non-colliding flames that flicker together", () => {
  const camp = createBanditCamp({ x: 0, z: 0 }, () => 0);
  const flame = camp.children[2];
  assert.equal(flame.count, 5);
  assert.equal(flame.userData.sceneCollision, false);
  assert.equal(flame.material.toneMapped, false);
  assert.equal(flame.colors.length, 5);
  const before = flame.matrices[0];
  updateBanditCampFire(camp, 0.1);
  assert.notDeepEqual(flame.matrices[0], before);
});

test("camp construction rejects invalid terrain heights", () => {
  assert.throws(
    () => createBanditCamp({ x: 0, z: 0 }, () => NaN),
    /terrain height must be finite/,
  );
});

test("camp disposal releases shared geometry and materials once and disposes instances", () => {
  const disposed = [];
  const geometry = { dispose: () => disposed.push("geometry") };
  const material = { dispose: () => disposed.push("material") };
  const meshes = [
    { isMesh: true, isInstancedMesh: true, geometry, material, dispose: () => disposed.push("instances") },
    { isMesh: true, geometry, material },
  ];
  disposeBanditCamp({ traverse: (visit) => meshes.forEach(visit) });
  assert.deepEqual(disposed, ["instances", "geometry", "material"]);
});
