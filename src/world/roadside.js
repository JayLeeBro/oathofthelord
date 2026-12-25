import * as THREE from "three";
import { onRoad, roadRadius, roads } from "../core/roads.js";
import { seededRandom } from "../utils/math.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../data/outlying-castles.js";

const TREE_CHUNK_SIZE = 192;
const TREE_POSITION_CELL_SIZE = 3;
const FOREST_TREE_SPACING = 9;
const FOREST_AREA_COUNT = 32;
const TREE_HEIGHT_SCALE = 1.7;

export function paintRoads(material, worldSize) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const context = canvas.getContext("2d");
  context.translate(1024, 1024);
  context.scale(canvas.width / worldSize, canvas.height / worldSize);
  context.lineCap = "round";
  context.lineWidth = roadRadius * 2;
  context.strokeStyle = "white";
  context.beginPath();
  for (const road of roads) {
    context.moveTo(road.x, road.z);
    context.lineTo(road.endX, road.endZ);
  }
  context.stroke();
  const mask = new THREE.CanvasTexture(canvas);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roadMask = { value: mask };
    shader.vertexShader = "varying vec2 roadUV;\n" + shader.vertexShader.replace(
      "#include <uv_vertex>", "#include <uv_vertex>\nroadUV = uv;",
    );
    shader.fragmentShader = "uniform sampler2D roadMask;\nvarying vec2 roadUV;\n" +
      shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        float dirt = texture2D(roadMask, roadUV).a;
        vec3 soil = vec3(0.35, 0.23, 0.12) * (0.65 + sampledDiffuseColor.g);
        diffuseColor.rgb = mix(diffuseColor.rgb, soil, dirt);
      `);
  };
}

export function createGroves(
  terrain,
  worldHalfExtent,
  isVillage,
  registerSceneObject,
  villagePoints = [],
) {
  const random = seededRandom(8712);
  const trunk = new THREE.CylinderGeometry(0.17, 0.26, 2.1, 7).translate(0, 1.05, 0);
  const crown = new THREE.ConeGeometry(1, 1.65, 8);
  const bark = new THREE.MeshStandardMaterial({ color: "#715e48", roughness: 1 });
  const leaves = new THREE.MeshStandardMaterial({ roughness: 1 });
  const colors = ["#657d63", "#758b69", "#87916c"].map(hex => new THREE.Color(hex));
  const matrix = new THREE.Matrix4();
  const groups = [];
  const locations = [];
  const obstacles = new Set();
  const groveCenters = [];
  const treeChunks = new Map();
  const treePositionCells = new Map();
  const forestAreas = [];

  function isNearVillage(x, z) {
    if (isVillage(x, z)) return true;
    for (const point of villagePoints) {
      if (Math.hypot(x - point.x, z - point.z) < 76) return true;
    }
    return false;
  }

  function isNearCastle(x, z) {
    return Math.hypot(x, z) < 125 ||
      OUTLYING_CASTLE_LAYOUTS.some(
        (castle) => Math.hypot(x - castle.x, z - castle.z) < 95,
      );
  }

  function isInsideForestArea(area, x, z) {
    const dx = x - area.x;
    const dz = z - area.z;
    const localX = dx * area.cosine + dz * area.sine;
    const localZ = -dx * area.sine + dz * area.cosine;
    const normalizedX = localX / area.radiusX;
    const normalizedZ = localZ / area.radiusZ;
    const angle = Math.atan2(normalizedZ, normalizedX);
    const edge =
      1 +
      0.16 * Math.sin(angle * 3 + area.phase) +
      0.09 * Math.sin(angle * 5 + area.secondaryPhase) +
      0.05 * Math.cos(angle * 7 + area.tertiaryPhase);
    return normalizedX * normalizedX + normalizedZ * normalizedZ <= edge * edge;
  }

  function isForestAreaCenterClear(area) {
    const clearance = area.placementRadius;
    if (
      Math.abs(area.x) + clearance > worldHalfExtent - 20 ||
      Math.abs(area.z) + clearance > worldHalfExtent - 20 ||
      Math.hypot(area.x, area.z) < 125 + clearance ||
      isVillage(area.x, area.z) ||
      onRoad(area.x, area.z, 12) ||
      terrain.getSlopeAngle(area.x, area.z) > 12
    ) return false;
    for (const castle of OUTLYING_CASTLE_LAYOUTS) {
      if (Math.hypot(area.x - castle.x, area.z - castle.z) < 95 + clearance) {
        return false;
      }
    }
    for (const point of villagePoints) {
      if (Math.hypot(area.x - point.x, area.z - point.z) < 76 + clearance) {
        return false;
      }
    }
    return !forestAreas.some(
      (other) =>
        Math.hypot(area.x - other.x, area.z - other.z) <
        (clearance + other.placementRadius) * 0.78,
    );
  }

  function hasNearbyTree(x, z) {
    const cellX = Math.floor(x / TREE_POSITION_CELL_SIZE);
    const cellZ = Math.floor(z / TREE_POSITION_CELL_SIZE);
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetZ = -1; offsetZ <= 1; offsetZ += 1) {
        const nearbyTrees = treePositionCells.get(
          `${cellX + offsetX}:${cellZ + offsetZ}`,
        );
        if (!nearbyTrees) continue;
        if (nearbyTrees.some(
          (tree) => Math.hypot(tree.x - x, tree.z - z) < 3,
        )) return true;
      }
    }
    return false;
  }

  function addTree(tree) {
    locations.push({ x: tree.x, z: tree.z });
    tree.colorIndices = [
      Math.floor(random() * colors.length),
      Math.floor(random() * colors.length),
      Math.floor(random() * colors.length),
    ];
    const chunkX = Math.floor(tree.x / TREE_CHUNK_SIZE);
    const chunkZ = Math.floor(tree.z / TREE_CHUNK_SIZE);
    const key = `${chunkX}:${chunkZ}`;
    const cellX = Math.floor(tree.x / TREE_POSITION_CELL_SIZE);
    const cellZ = Math.floor(tree.z / TREE_POSITION_CELL_SIZE);
    const positionKey = `${cellX}:${cellZ}`;
    if (!treePositionCells.has(positionKey)) {
      treePositionCells.set(positionKey, []);
    }
    treePositionCells.get(positionKey).push(tree);
    if (!treeChunks.has(key)) {
      treeChunks.set(key, {
        x: (chunkX + 0.5) * TREE_CHUNK_SIZE,
        z: (chunkZ + 0.5) * TREE_CHUNK_SIZE,
        trees: [],
      });
    }
    treeChunks.get(key).trees.push(tree);
  }

  function plant(cx, cz, avoidExisting = false) {
    if (OUTLYING_CASTLE_LAYOUTS.some(
      (castle) => Math.hypot(cx - castle.x, cz - castle.z) < 95,
    )) return;
    if (avoidExisting && groveCenters.some(
      (center) => Math.hypot(cx - center.x, cz - center.z) < 24,
    )) return;
    const trees = [];
    const count = 3 + Math.floor(random() * 3);
    for (let i = 0; i < count * 3 && trees.length < count; i++) {
      const x = cx + random() * 10 - 5;
      const z = cz + random() * 10 - 5;
      if (Math.abs(x) > worldHalfExtent - 20 ||
          Math.abs(z) > worldHalfExtent - 20 ||
          isNearCastle(x, z) ||
          isNearVillage(x, z) ||
          onRoad(x, z, 2) || terrain.getSlopeAngle(x, z) > 12 ||
          (avoidExisting && hasNearbyTree(x, z)) ||
          trees.some(tree => Math.hypot(tree.x - x, tree.z - z) < 3)) continue;
      const y = terrain.getTerrainHeight(x, z);
      trees.push({ x, y, z, scale: 0.85 + random() * 0.6 });
    }
    if (trees.length < 2) return;

    groveCenters.push({ x: cx, z: cz });
    for (const tree of trees) addTree(tree);
  }

  for (const road of roads) {
    for (let d = 70 + random() * 90; d < road.length - 45; d += 235 + random() * 135) {
      const offset = (random() < 0.5 ? -1 : 1) * (10 + random() * 6);
      plant(road.x + road.dx * d - road.dz * offset, road.z + road.dz * d + road.dx * offset);
    }
  }
  for (let i = 0; i < 16; i++) {
    const x = (random() * 2 - 1) * (worldHalfExtent - 20);
    const z = (random() * 2 - 1) * (worldHalfExtent - 20);
    plant(x, z);
  }
  const extraRandom = seededRandom(18523);
  for (const fraction of [0.3, 0.7]) {
    for (const road of roads) {
      if (road.length < 300) continue;
      const distance = road.length * (fraction + (extraRandom() - 0.5) * 0.1);
      const offset = (extraRandom() < 0.5 ? -1 : 1) * (12 + extraRandom() * 4);
      plant(
        road.x + road.dx * distance - road.dz * offset,
        road.z + road.dz * distance + road.dx * offset,
        true,
      );
    }
  }

  const forestRandom = seededRandom(42017);
  for (
    let attempt = 0;
    attempt < FOREST_AREA_COUNT * 80 &&
    forestAreas.length < FOREST_AREA_COUNT;
    attempt += 1
  ) {
    const radiusX = 45 + forestRandom() * 95;
    const radiusZ = 45 + forestRandom() * 95;
    const placementRadius = Math.max(radiusX, radiusZ) * 1.3;
    const area = {
      x: (forestRandom() * 2 - 1) *
        (worldHalfExtent - placementRadius - 20),
      z: (forestRandom() * 2 - 1) *
        (worldHalfExtent - placementRadius - 20),
      radiusX,
      radiusZ,
      placementRadius,
      angle: forestRandom() * Math.PI * 2,
      phase: forestRandom() * Math.PI * 2,
      secondaryPhase: forestRandom() * Math.PI * 2,
      tertiaryPhase: forestRandom() * Math.PI * 2,
      treeCount: 0,
    };
    area.cosine = Math.cos(area.angle);
    area.sine = Math.sin(area.angle);
    if (isForestAreaCenterClear(area)) forestAreas.push(area);
  }

  for (const area of forestAreas) {
    const startX = Math.floor(
      (area.x - area.placementRadius) / FOREST_TREE_SPACING,
    ) * FOREST_TREE_SPACING;
    for (
      let x = startX;
      x <= area.x + area.placementRadius;
      x += FOREST_TREE_SPACING
    ) {
      const startZ = Math.floor(
        (area.z - area.placementRadius) / FOREST_TREE_SPACING,
      ) * FOREST_TREE_SPACING;
      for (
        let z = startZ;
        z <= area.z + area.placementRadius;
        z += FOREST_TREE_SPACING
      ) {
        const treeX = x + (forestRandom() - 0.5) * 7;
        const treeZ = z + (forestRandom() - 0.5) * 7;
        if (
          !isInsideForestArea(area, treeX, treeZ) ||
          Math.abs(treeX) > worldHalfExtent - 20 ||
          Math.abs(treeZ) > worldHalfExtent - 20 ||
          isNearCastle(treeX, treeZ) ||
          isNearVillage(treeX, treeZ) ||
          onRoad(treeX, treeZ, 2) ||
          terrain.getSlopeAngle(treeX, treeZ) > 12 ||
          hasNearbyTree(treeX, treeZ)
        ) continue;
        addTree({
          x: treeX,
          y: terrain.getTerrainHeight(treeX, treeZ),
          z: treeZ,
          scale: 0.85 + random() * 0.6,
        });
        area.treeCount += 1;
      }
    }
  }

  for (const chunk of treeChunks.values()) {
    let bottom = Infinity;
    for (const tree of chunk.trees) bottom = Math.min(bottom, tree.y);
    const group = new THREE.Group();
    group.position.set(chunk.x, bottom, chunk.z);
    group.userData.visibilityRadius = TREE_CHUNK_SIZE * Math.SQRT1_2;
    const trunks = new THREE.InstancedMesh(trunk, bark, chunk.trees.length);
    const crowns = new THREE.InstancedMesh(crown, leaves, chunk.trees.length * 3);
    trunks.userData.sceneCollision = true;
    for (let i = 0; i < chunk.trees.length; i++) {
      const { x, y, z, scale, colorIndices } = chunk.trees[i];
      matrix.makeScale(scale, scale * TREE_HEIGHT_SCALE, scale)
        .setPosition(x - chunk.x, y - bottom, z - chunk.z);
      trunks.setMatrixAt(i, matrix);
      for (let j = 0; j < 3; j++) {
        const width = scale * (1.05 - j * 0.13);
        matrix.makeScale(width, scale * TREE_HEIGHT_SCALE, width)
          .setPosition(
            x - chunk.x,
            y - bottom + scale * TREE_HEIGHT_SCALE * (2.15 + j * 0.82),
            z - chunk.z,
          );
        crowns.setMatrixAt(i * 3 + j, matrix);
        crowns.setColorAt(i * 3 + j, colors[colorIndices[j]]);
      }
    }
    group.add(trunks, crowns);
    const registration = registerSceneObject(group, {
      id: `grove-${groups.length}`,
      groundOriginAligned: true,
    });
    for (const box of registration.collisionBoxes) obstacles.add(box);
    groups.push(group);
  }

  return { groups, locations, obstacles, forestAreas };
}
