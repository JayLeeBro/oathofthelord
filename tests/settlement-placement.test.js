import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "three";
import { world } from "../src/config/game-config.js";
import { createSettlementPlacement } from "../src/world/settlements/placement.js";
import { createCastleVillagePackage } from "../src/world/settlements/package.js";
import { createVillage } from "../src/world/village.js";
import { createSceneObjectRegistry } from "../src/core/scene-object-registry.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";

test("settlement placement translates and rotates local coordinates", () => {
  const placement = createSettlementPlacement({
    x: 100,
    z: -40,
    rotationY: Math.PI / 2,
  });
  const point = placement.toWorld({
    id: "north-gate",
    x: 0,
    z: -10,
    rotationY: Math.PI,
  });

  assert.equal(point.id, "north-gate");
  assert.ok(Math.abs(point.x - 90) < 1e-10);
  assert.ok(Math.abs(point.z - -40) < 1e-10);
  assert.ok(Math.abs(point.rotationY - Math.PI * 1.5) < 1e-10);
});

test("settlement placement can round-trip runtime world coordinates", () => {
  const placement = createSettlementPlacement({
    x: -25,
    z: 80,
    rotationY: -0.63,
  });
  const local = { x: 12, z: -19, rotationY: 0.2 };
  const restored = placement.fromWorld(placement.toWorld(local));

  assert.ok(Math.abs(restored.x - local.x) < 1e-10);
  assert.ok(Math.abs(restored.z - local.z) < 1e-10);
  assert.ok(Math.abs(restored.rotationY - local.rotationY) < 1e-10);
});

test("castle-village package exposes village work sites", () => {
  const workSites = {
    farm: [{ x: 1, z: 2 }],
    well: { x: 3, z: 4 },
    sackPickup: { x: 5, z: 6 },
    sackDelivery: { x: 7, z: 8 },
  };
  const result = createCastleVillagePackage({
    id: "test-settlement",
    scene: new THREE.Scene(),
    createVillage: () => ({ workPoints: [], workSites }),
  });
  assert.equal(result.workSites, workSites);
});

test("all cottage walls reach worker navigation while doorways remain passable", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { getContext: () => ({ fillRect() {} }) };
    },
  };
  try {
    const scene = new THREE.Scene();
    const collisionBoxes = [];
    const registry = createSceneObjectRegistry({ scene, collisionBoxes });
    const village = createVillage({
      scene,
      getTerrainHeight: () => 0,
      registerSceneObject: registry.registerSceneObject,
    });
    const obstacles = createStaticObstacles();
    sendStaticObstacles({
      postMessage(message) { obstacles.load(message.bounds); },
    }, collisionBoxes);
    const overlaps = (x, z, radius, box) => {
      const dx = x - Math.max(box.minX, Math.min(x, box.maxX));
      const dz = z - Math.max(box.minZ, Math.min(z, box.maxZ));
      return dx * dx + dz * dz < radius * radius;
    };
    for (const house of village.workPoints) {
      const blocked = (localX, localZ) => {
        const x = house.x + (
          Math.cos(house.rotationY) * localX + Math.sin(house.rotationY) * localZ
        ) * house.scale;
        const z = house.z + (
          -Math.sin(house.rotationY) * localX + Math.cos(house.rotationY) * localZ
        ) * house.scale;
        return obstacles.blocked(x, z, 0.6, overlaps, 0, 1.9);
      };
      for (const [x, z] of [[-3.56, 0], [3.56, 0], [0, -3.01], [-2, 3.01], [2, 3.01]]) {
        assert.ok(blocked(x, z), `${house.id} wall is not blocked`);
      }
      for (let z = 0; z <= 4; z += 0.2) {
        assert.equal(blocked(0, z), false, `${house.id} doorway is blocked`);
      }
    }
    village.dispose();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("village hand carts have spoked wheels and ground-resting tilted handles", () => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      return { getContext: () => ({ fillRect() {} }) };
    },
  };
  let village;
  try {
    const scene = new THREE.Scene();
    const collisionBoxes = [];
    const registry = createSceneObjectRegistry({ scene, collisionBoxes });
    village = createVillage({
      scene,
      getTerrainHeight: () => 0,
      registerSceneObject: registry.registerSceneObject,
    });
    const cartRegistration = village.registrations.find(
      (registration) => registration.id === "village-prop-east-cart",
    );
    const cart = cartRegistration.object;
    const pivot = cart.getObjectByName("handcart-tilt-pivot");
    const hubs = cart.getObjectByName("handcart-wheel-hubs");
    const spokes = cart.getObjectByName("handcart-wheel-spokes");
    const axle = cart.getObjectByName("handcart-axle");
    const bed = cart.getObjectByName("handcart-bed");
    const handles = [];
    cart.traverse((part) => {
      if (part.name === "handcart-handle") handles.push(part);
    });

    assert.ok(pivot.rotation.x > 0.25);
    assert.ok(cartRegistration.collisionBoxes.length >= 24);
    assert.ok(cartRegistration.collisionBoxes.every((box) =>
      box.minX !== cartRegistration.bounds.min.x ||
      box.maxX !== cartRegistration.bounds.max.x ||
      box.minY !== cartRegistration.bounds.min.y ||
      box.maxY !== cartRegistration.bounds.max.y ||
      box.minZ !== cartRegistration.bounds.min.z ||
      box.maxZ !== cartRegistration.bounds.max.z,
    ));
    assert.equal(hubs.count, 2);
    assert.equal(spokes.count, 16);
    assert.ok(axle);
    const hubMatrix = new THREE.Matrix4();
    for (let index = 0; index < hubs.count; index += 1) {
      hubs.getMatrixAt(index, hubMatrix);
      assert.ok(Math.abs(Math.abs(hubMatrix.elements[12]) - 0.95) < 1e-6);
      assert.ok(Math.abs(hubMatrix.elements[13] - 0.65) < 1e-6);
    }
    const spokeMatrix = new THREE.Matrix4();
    for (let index = 0; index < spokes.count; index += 1) {
      spokes.getMatrixAt(index, spokeMatrix);
      const spokeRadius = Math.hypot(
        spokeMatrix.elements[13] - 0.65,
        spokeMatrix.elements[14] - 0.32,
      );
      assert.ok(Math.abs(spokeRadius - 0.29) < 1e-6);
    }
    assert.equal(bed.parent.parent, pivot);
    assert.equal(handles.length, 2);
    for (const handle of handles) {
      const bounds = new THREE.Box3().setFromObject(handle);
      assert.ok(Math.abs(bounds.min.y) < 0.02);
    }
  } finally {
    village?.dispose();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("village cottages stand beyond the hill slope without overlapping each other or the road", () => {
  const source = readFileSync(new URL("../src/world/village.js", import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  const houses = runInNewContext(`${source}\nvillageWorkPoints;`);
  assert.equal(houses.length, 10);
  for (const house of houses) {
    const halfX = 3.55 * house.scale;
    const halfZ = 4.2 * house.scale;
    assert.ok(Math.abs(house.x) - halfX > 4.1, `${house.id} overlaps the road`);
    for (let ix = 0; ix <= 20; ix += 1) {
      for (let iz = 0; iz <= 20; iz += 1) {
        const x = house.x + (ix / 10 - 1) * halfX;
        const z = house.z + (iz / 10 - 1) * halfZ;
        const angle = Math.atan2(z, x);
        const variation = Math.sin(angle * 3 + 0.8) * 3.5 +
          Math.sin(angle * 7 - 1.2) * 1.4;
        assert.ok(
          Math.hypot(x, z) > world.hillSlopeEndRadius + variation * 1.6,
          `${house.id} overlaps the hill slope`,
        );
      }
    }
    for (const other of houses) {
      if (house.id >= other.id) continue;
      assert.ok(
        Math.abs(house.x - other.x) > 3.55 * (house.scale + other.scale) ||
        Math.abs(house.z - other.z) > 4.2 * (house.scale + other.scale),
        `${house.id} overlaps ${other.id}`,
      );
    }
  }
});

test("new cottage entrances remain reachable from the village road", () => {
  const source = readFileSync(new URL("../src/world/village.js", import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  const houses = runInNewContext(`${source}\nvillageWorkPoints;`);
  const spacing = 0.5;
  const minX = -44;
  const minZ = -198;
  const columns = 177;
  const rows = 107;
  const visited = new Uint8Array(columns * rows);
  const queue = new Int32Array(visited.length);
  const cellIndex = (x, z) =>
    Math.round((z - minZ) / spacing) * columns + Math.round((x - minX) / spacing);
  const blocked = (x, z) => houses.some((house) =>
    Math.abs(x - house.x) < 3.15 * house.scale + 0.58 &&
    Math.abs(z - house.z) < 3.7 * house.scale + 0.58,
  );
  const start = cellIndex(0, -160);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  visited[start] = 1;
  while (head < tail) {
    const current = queue[head++];
    const column = current % columns;
    const row = Math.floor(current / columns);
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nextX = column + dx;
      const nextZ = row + dz;
      if (nextX < 0 || nextX >= columns || nextZ < 0 || nextZ >= rows) continue;
      const next = nextZ * columns + nextX;
      if (visited[next] || blocked(minX + nextX * spacing, minZ + nextZ * spacing)) continue;
      visited[next] = 1;
      queue[tail++] = next;
    }
  }
  for (const house of houses.filter((point) => /cottage-[45]$/.test(point.id))) {
    const distance = house.depth * house.scale / 2 + 0.9;
    const x = house.x + Math.sin(house.rotationY) * distance;
    const z = house.z + Math.cos(house.rotationY) * distance;
    assert.equal(visited[cellIndex(x, z)], 1, `${house.id} has no accessible entry`);
  }
});

test("crop plots batch stalks and grain without changing their placement", () => {
  const source = readFileSync(new URL("../src/world/village.js", import.meta.url), "utf8");
  const start = source.indexOf("function addMesh(");
  const end = source.indexOf("\nfunction createMaterials(", start);
  const cropStart = source.indexOf("function createCropPlot(");
  const cropEnd = source.indexOf("\nexport function createVillage(", cropStart);
  class Object3D {
    constructor() {
      const vector = () => ({ set(...values) { this.values = values; } });
      this.position = vector();
      this.rotation = vector();
      this.scale = vector();
      this.userData = {};
      this.children = [];
    }
    add(...objects) { this.children.push(...objects); }
    updateMatrix() {
      this.matrix = {
        position: this.position.values,
        rotation: this.rotation.values,
        scale: this.scale.values,
      };
    }
  }
  class Mesh extends Object3D {}
  class InstancedMesh extends Mesh {
    constructor(_geometry, _material, count) {
      super();
      this.matrices = Array(count);
      this.instanceMatrix = {};
    }
    setMatrixAt(index, matrix) { this.matrices[index] = matrix; }
  }
  const createCropPlot = runInNewContext(
    `${source.slice(start, end)}\n${source.slice(cropStart, cropEnd)}\ncreateCropPlot;`,
    { THREE: {
      Group: Object3D, Object3D, Mesh, InstancedMesh,
      BoxGeometry: class {}, CylinderGeometry: class {}, ConeGeometry: class {},
    } },
  );
  const plot = createCropPlot({ soil: {}, crop: {}, grain: {} });
  assert.equal(plot.children.length, 3);
  const [, stalks, grains] = plot.children;
  assert.equal(stalks.matrices.length, 60);
  assert.equal(grains.matrices.length, 60);
  assert.ok(Math.abs(stalks.matrices[0].position[1] - 0.49) < 1e-10);
  assert.ok(Math.abs(grains.matrices[0].position[1] - 0.92) < 1e-10);
  assert.equal(stalks.instanceMatrix.needsUpdate, true);
  assert.equal(grains.instanceMatrix.needsUpdate, true);
});

test("cottage exterior details stay inside the original bounds without adding collision", () => {
  const source = readFileSync(new URL("../src/world/village-cottage-details.js", import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  class Transform {
    constructor() {
      const vector = () => ({
        set(...values) { this.values = values; },
      });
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
    constructor(_geometry, _material, count) {
      this.matrices = Array(count);
      this.instanceMatrix = {};
      this.userData = {};
    }
    setMatrixAt(index, matrix) { this.matrices[index] = matrix; }
  }
  const addDetails = runInNewContext(`${source}\naddCottageExteriorDetails;`, {
    THREE: { InstancedMesh: Instances, Object3D: Transform },
  });
  const meshes = [];
  addDetails({ add(mesh) { meshes.push(mesh); } }, { box: {}, timber: {}, darkWood: {} });
  assert.ok(meshes.length > 0);
  for (const mesh of meshes) {
    assert.equal(mesh.userData.sceneCollision, false);
    for (const { position: [x, y, z], rotation: [rx, , rz], scale: [w, h, d] } of mesh.matrices) {
      const cx = Math.abs(Math.cos(rx));
      const sx = Math.abs(Math.sin(rx));
      const cz = Math.abs(Math.cos(rz));
      const sz = Math.abs(Math.sin(rz));
      const extentX = (cz * w + sz * h) / 2;
      const extentY = (cx * sz * w + cx * cz * h + sx * d) / 2;
      const extentZ = (sx * sz * w + sx * cz * h + cx * d) / 2;
      assert.ok(Math.abs(x) + extentX <= 4.031245);
      assert.ok(y - extentY >= 0);
      assert.ok(y + extentY <= 6.079749);
      assert.ok(Math.abs(z) + extentZ <= 3.55);
    }
  }
});
