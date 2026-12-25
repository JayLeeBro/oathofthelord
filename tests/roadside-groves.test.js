import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { onRoad, roads } from "../src/core/roads.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../src/data/outlying-castles.js";
import { seededRandom } from "../src/utils/math.js";

class Group {
  constructor() {
    this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }) };
    this.children = [];
    this.userData = {};
  }
  add(...children) { this.children.push(...children); }
}
class Geometry {
  translate() { return this; }
}
class Matrix4 {
  makeScale(x, y, z) { this.scale = x; this.scaleY = y; return this; }
  setPosition(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
}
class InstancedMesh {
  constructor(geometry, material, count) {
    this.count = count;
    this.userData = {};
    this.matrices = [];
  }
  setMatrixAt(index, matrix) { this.matrices[index] = { ...matrix }; }
  setColorAt() {}
}
const THREE = {
  Group, Matrix4, InstancedMesh,
  CylinderGeometry: Geometry, ConeGeometry: Geometry,
  MeshStandardMaterial: class {},
  Color: class {},
  MathUtils: {
    smoothstep(value, min, max) {
      const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
      return t * t * (3 - 2 * t);
    },
    radToDeg: value => value * 180 / Math.PI,
  },
};

function loadModule(path, exports, context) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  return runInNewContext(`${source}\n${exports};`, context);
}

test("many irregular forest areas vary in size, avoid settlements, and batch instances", () => {
  const createTerrainSystem = loadModule("../src/world/terrain.js", "createTerrainSystem", { THREE });
  const terrain = createTerrainSystem({ plateauRadius: 49, slopeEndRadius: 144, outerDepth: 16 });
  const createGroves = loadModule("../src/world/roadside.js", "createGroves", {
    THREE, onRoad, roads, seededRandom, OUTLYING_CASTLE_LAYOUTS,
  });
  const ids = new Set();
  const registerSceneObject = (group, options) => {
    assert.equal(options.groundOriginAligned, true);
    assert.equal(ids.has(options.id), false);
    ids.add(options.id);
    const trunks = group.children[0];
    assert.equal(trunks.userData.sceneCollision, true);
    return {
      collisionBoxes: trunks.matrices.map(matrix => {
        const x = group.position.x + matrix.x;
        const z = group.position.z + matrix.z;
        const y = group.position.y + matrix.y;
        return {
          minX: x - 0.26 * matrix.scale, maxX: x + 0.26 * matrix.scale,
          minY: y, maxY: y + 2.1 * matrix.scaleY,
          minZ: z - 0.26 * matrix.scale, maxZ: z + 0.26 * matrix.scale,
        };
      }),
    };
  };
  const isVillage = (x, z) => Math.abs(x) < 45 && z < -108 && z > -198;
  const villagePoints = [{ x: 0, z: -160 }];
  const result = createGroves(
    terrain,
    1000,
    isVillage,
    registerSceneObject,
    villagePoints,
  );
  const forestAreas = result.forestAreas;
  assert.ok(forestAreas.length >= 24);
  const forestTreeCount = forestAreas.reduce(
    (total, area) => total + area.treeCount,
    0,
  );
  const forestAreaSize = forestAreas.reduce(
    (total, area) => total + Math.PI * area.radiusX * area.radiusZ,
    0,
  );
  assert.ok(forestTreeCount / forestAreaSize > 0.008);
  assert.ok(forestTreeCount > result.locations.length * 0.7);
  const areaSizes = forestAreas.map((area) => area.radiusX * area.radiusZ);
  assert.ok(Math.max(...areaSizes) > Math.min(...areaSizes) * 2);
  for (const [xSign, zSign] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    assert.ok(forestAreas.filter((area) =>
      Math.sign(area.x) === xSign &&
      Math.sign(area.z) === zSign).length >= 3);
  }
  for (const area of forestAreas) {
    assert.ok(area.treeCount >= 10);
  }
  assert.ok(result.groups.length < result.locations.length / 5);
  assert.ok(result.locations.some((tree) => onRoad(tree.x, tree.z, 20)));
  assert.equal(result.obstacles.size, result.locations.length);
  for (const tree of result.locations) {
    assert.equal(onRoad(tree.x, tree.z, 2), false);
    assert.equal(isVillage(tree.x, tree.z), false);
    assert.ok(Math.hypot(tree.x, tree.z) >= 125);
    assert.ok(OUTLYING_CASTLE_LAYOUTS.every((castle) =>
      Math.hypot(tree.x - castle.x, tree.z - castle.z) >= 95));
    assert.ok(villagePoints.every((point) =>
      Math.hypot(tree.x - point.x, tree.z - point.z) >= 76));
    assert.ok(terrain.getSlopeAngle(tree.x, tree.z) <= 12);
  }
  for (const group of result.groups) {
    const trunks = group.children[0];
    const crowns = group.children[1];
    assert.equal(crowns.count, trunks.count * 3);
    for (const matrix of trunks.matrices) {
      assert.ok(Math.abs(matrix.scaleY / matrix.scale - 1.7) < 1e-9);
    }
    assert.ok(group.userData.visibilityRadius > 0);
  }
  let bounds;
  sendStaticObstacles({ postMessage(message, transfer) {
    bounds = message.bounds;
    assert.equal(transfer[0], bounds.buffer);
  } }, result.obstacles);
  const workerObstacles = createStaticObstacles();
  workerObstacles.load(bounds);
  assert.equal(workerObstacles.boxes.length, result.locations.length);
  for (const tree of result.locations) {
    assert.equal(workerObstacles.blocked(tree.x, tree.z, 0.2, (x, z, radius, box) =>
      x + radius >= box.minX && x - radius <= box.maxX &&
      z + radius >= box.minZ && z - radius <= box.maxZ), true);
  }
});
