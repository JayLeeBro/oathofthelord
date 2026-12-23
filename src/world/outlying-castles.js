import * as THREE from "three";
import { createCastleBannerTexture } from "../render/castle-banner.js";
import { CASTLE_TOWER_WIDTH, createCastleTower } from "./castle-tower.js";
import { createSlopedRailingCollisionBounds } from "./outlying-castle-surfaces.js";
import { createOutlyingCastleThrone } from "./outlying-castle-throne.js";
import { characterScale } from "../config/game-config.js";
import { getPatrolBuildingFootprint } from "../core/patrol-building-bounds.js";
import {
  createOutlyingCastleCampfireArea,
  OUTLYING_CASTLE_CAMPFIRE_LAYOUT,
} from "./outlying-castle-campfire.js";

const FOOTPRINT = 60;
const HALF_FOOTPRINT = FOOTPRINT / 2;
const WALL_HEIGHT = 6.4;
const WALL_THICKNESS = 4;
const GATE_WIDTH = 8;
const HALL_WIDTH = 16;
const HALL_DEPTH = 10;
const WALL_BLOCK_OFFSET = 0.1;
const WALL_BLOCK_DEPTH = 0.22;

export function getOutlyingCastleGateWalkwayHeight(
  castle,
  localX,
  localZ,
  actorY,
) {
  const inGatePassage =
    Math.abs(localX) < 3.6 &&
    Math.abs(localZ + HALF_FOOTPRINT) <= WALL_THICKNESS + 0.2;
  if (
    !inGatePassage ||
    !Number.isFinite(actorY) ||
    actorY < castle.wallWalkHeight - WALL_HEIGHT / 2
  ) {
    return null;
  }
  return castle.wallWalkHeight;
}

export function createOutlyingCastleGateRainShelter(
  layout,
  groundY,
  foundationHeight,
) {
  const cosine = Math.cos(layout.rotationY);
  const sine = Math.sin(layout.rotationY);
  return Object.freeze({
    centerX: layout.x + sine * -HALF_FOOTPRINT,
    centerZ: layout.z + cosine * -HALF_FOOTPRINT,
    halfWidth: GATE_WIDTH / 2,
    halfDepth: WALL_THICKNESS / 2,
    rotationCosine: cosine,
    rotationSine: sine,
    height: groundY + foundationHeight + WALL_HEIGHT,
  });
}

function addBox(root, geometry, material, x, y, z, blocksNavigation = true) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  geometry.computeBoundingBox();
  const boundsSize = geometry.boundingBox.getSize(new THREE.Vector3());
  const boundsVolume = boundsSize.x * boundsSize.y * boundsSize.z;
  mesh.castShadow = boundsSize.y >= 4 && boundsVolume >= 160;
  mesh.receiveShadow = true;
  mesh.userData.sceneCollision = blocksNavigation;
  root.add(mesh);
  return mesh;
}

function disableDynamicShadowReception(object) {
  object.traverse((child) => {
    if (!child.isMesh) return;
    child.receiveShadow = false;
  });
}

function createBannerGeometry() {
  const geometry = new THREE.ShapeGeometry(new THREE.Shape([
    new THREE.Vector2(-0.9, 1.35),
    new THREE.Vector2(0.9, 1.35),
    new THREE.Vector2(0.9, -0.93),
    new THREE.Vector2(0, -1.35),
    new THREE.Vector2(-0.9, -0.93),
  ]));
  const positions = geometry.getAttribute("position");
  const uvs = geometry.getAttribute("uv");
  for (let index = 0; index < positions.count; index += 1) {
    uvs.setXY(
      index,
      (positions.getX(index) + 0.9) / 1.8,
      positions.getY(index),
    );
  }
  uvs.needsUpdate = true;
  return geometry;
}

function createHall(materials) {
  const root = new THREE.Group();
  root.name = "outlying-castle-hall";
  addBox(
    root,
    new THREE.BoxGeometry(HALL_WIDTH - 0.8, 0.12, HALL_DEPTH - 0.8),
    materials.floor,
    0,
    0.06,
    15,
    false,
  );
  const doorwayWidth = 3.2;
  const doorwaySideWidth = (HALL_WIDTH - doorwayWidth) / 2;
  for (const side of [-1, 1]) {
    addBox(
      root,
      new THREE.BoxGeometry(doorwaySideWidth, 7, 0.9),
      materials.stone,
      side * (doorwayWidth / 2 + doorwaySideWidth / 2),
      3.5,
      10.45,
    );
  }
  addBox(
    root,
    new THREE.BoxGeometry(doorwayWidth, 3.6, 0.9),
    materials.stone,
    0,
    5.2,
    10.45,
  );
  addBox(
    root,
    new THREE.BoxGeometry(HALL_WIDTH, 7, 0.9),
    materials.stone,
    0,
    3.5,
    19.55,
  );
  for (const side of [-1, 1]) {
    addBox(
      root,
      new THREE.BoxGeometry(1.4, 7, HALL_DEPTH),
      materials.stone,
      side * (HALL_WIDTH / 2 - 0.7),
      3.5,
      15,
    );
  }

  for (const side of [-1, 1]) {
    const roof = addBox(
      root,
      new THREE.BoxGeometry(9.2, 0.3, HALL_DEPTH + 1.2),
      materials.roof,
      side * 4.1,
      8.2,
      15,
      false,
    );
    roof.rotation.z = side * -0.29;
    roof.userData.rainOccluder = true;
  }
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-HALL_WIDTH / 2 - 0.25, 0);
  gableShape.lineTo(0, 2.9);
  gableShape.lineTo(HALL_WIDTH / 2 + 0.25, 0);
  gableShape.closePath();
  for (const z of [9.95, 19.15]) {
    const gable = addBox(
      root,
      new THREE.ExtrudeGeometry(gableShape, {
        depth: 0.8,
        bevelEnabled: false,
      }),
      materials.stone,
      0,
      7,
      z,
    );
    gable.position.z = z;
  }

  const bannerPole = addBox(
    root,
    new THREE.CylinderGeometry(0.07, 0.08, 3.6, 6),
    materials.stone,
    0,
    11.1,
    9.85,
    false,
  );
  bannerPole.castShadow = false;
  const banner = addBox(
    root,
    createBannerGeometry(),
    materials.banner,
    0,
    11.25,
    9.79,
    false,
  );
  banner.rotation.y = Math.PI;
  banner.castShadow = false;

  const plaque = addBox(
    root,
    new THREE.BoxGeometry(4.8, 1.1, 0.12),
    materials.stone,
    0,
    4.8,
    9.92,
    false,
  );
  plaque.castShadow = false;
  root.position.z = 15;
  for (const child of root.children) child.position.z -= root.position.z;
  return root;
}

function createFortress(
  layout,
  groundY,
  foundationHeight,
  bannerPatterns,
  maxAnisotropy,
  rampData,
) {
  const root = new THREE.Group();
  root.name = layout.id;
  root.position.set(layout.x, groundY, layout.z);
  root.rotation.y = layout.rotationY;

  const materials = {
    stone: new THREE.MeshStandardMaterial({
      color: "#77746b",
      roughness: 0.96,
    }),
    wallStone: ["#858176", "#706d65", "#928c7e", "#66645d"].map(
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.98,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
    ),
    trim: new THREE.MeshStandardMaterial({
      color: "#46433c",
      roughness: 0.92,
    }),
    floor: new THREE.MeshStandardMaterial({
      color: "#686153",
      roughness: 1,
    }),
    roof: new THREE.MeshStandardMaterial({
      color: layout.roofColor,
      roughness: 0.9,
    }),
    banner: new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: createCastleBannerTexture(
        bannerPatterns[layout.bannerPatternIndex],
        maxAnisotropy,
      ),
      side: THREE.DoubleSide,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    }),
    gate: new THREE.MeshStandardMaterial({
      color: "#4b3022",
      roughness: 0.88,
    }),
    gatePlank: ["#69452d", "#765035", "#583924", "#80583a"].map(
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.88,
        }),
    ),
    gateMetal: new THREE.MeshStandardMaterial({
      color: "#434644",
      metalness: 0.72,
      roughness: 0.36,
    }),
    gateHandle: new THREE.MeshStandardMaterial({
      color: "#b28a52",
      metalness: 0.66,
      roughness: 0.34,
    }),
  };

  const wallBlockInstances = [];
  const wallBlockTransform = new THREE.Object3D();
  const addWallBlockPattern = (
    length,
    horizontal,
    fixed,
    faceOffset,
    from = 0,
    center = 0,
  ) => {
    const blockWidth = 2.4;
    const blockHeight = 0.72;
    for (let row = 0; row < 7; row += 1) {
      const stagger = row % 2 === 0 ? 0 : blockWidth / 2;
      for (
        let along = -length / 2 + blockWidth / 2 + stagger;
        along < length / 2;
        along += blockWidth
      ) {
        const geometryHalfWidth = 1.16;
        const clippedMin = Math.max(-length / 2, along - geometryHalfWidth);
        const clippedMax = Math.min(length / 2, along + geometryHalfWidth);
        const clippedWidth = clippedMax - clippedMin;
        if (clippedWidth <= 0) continue;
        const clippedAlong = (clippedMin + clippedMax) / 2;
        wallBlockTransform.position.set(
          horizontal ? center + clippedAlong : fixed + faceOffset,
          0.5 + row * 0.84,
          horizontal ? fixed + faceOffset : clippedAlong,
        );
        wallBlockTransform.rotation.set(
          0,
          horizontal ? 0 : Math.PI / 2,
          0,
        );
        wallBlockTransform.scale.set(
          clippedWidth / (geometryHalfWidth * 2),
          1,
          1,
        );
        wallBlockTransform.updateMatrix();
        wallBlockInstances.push({
          matrix: wallBlockTransform.matrix.clone(),
          color: materials.wallStone[
            Math.abs(
              Math.floor(along * 3 + row * 7 + from),
            ) % materials.wallStone.length
          ].color,
        });
        wallBlockTransform.scale.set(1, 1, 1);
      }
    }
  };

  const towerHalfWidth = CASTLE_TOWER_WIDTH / 2;
  const towerWallEdge = HALF_FOOTPRINT - towerHalfWidth;
  const frontWallLength = towerWallEdge - GATE_WIDTH / 2;
  const frontWallCenter = (towerWallEdge + GATE_WIDTH / 2) / 2;
  for (const side of [-1, 1]) {
    const frontWall = addBox(
      root,
      new THREE.BoxGeometry(frontWallLength, WALL_HEIGHT, WALL_THICKNESS),
      materials.stone,
      side * frontWallCenter,
      WALL_HEIGHT / 2,
      -HALF_FOOTPRINT,
    );
    frontWall.userData.fortificationCastleId = layout.id;
    addWallBlockPattern(
      frontWallLength,
      true,
      -HALF_FOOTPRINT,
      -WALL_THICKNESS / 2 - WALL_BLOCK_OFFSET,
      side + 2,
      side * frontWallCenter,
    );
    addWallBlockPattern(
      frontWallLength,
      true,
      -HALF_FOOTPRINT,
      WALL_THICKNESS / 2 + WALL_BLOCK_OFFSET,
      side + 5,
      side * frontWallCenter,
    );
  }
  const rearWall = addBox(
    root,
    new THREE.BoxGeometry(towerWallEdge * 2, WALL_HEIGHT, WALL_THICKNESS),
    materials.stone,
    0,
    WALL_HEIGHT / 2,
    HALF_FOOTPRINT,
  );
  rearWall.userData.fortificationCastleId = layout.id;
  addWallBlockPattern(
    towerWallEdge * 2,
    true,
    HALF_FOOTPRINT,
    WALL_THICKNESS / 2 + WALL_BLOCK_OFFSET,
    2,
  );
  addWallBlockPattern(
    towerWallEdge * 2,
    true,
    HALF_FOOTPRINT,
    -WALL_THICKNESS / 2 - WALL_BLOCK_OFFSET,
    4,
  );
  for (const side of [-1, 1]) {
    const sideWallVisual = addBox(
      root,
      new THREE.BoxGeometry(
        WALL_THICKNESS,
        WALL_HEIGHT,
        towerWallEdge * 2,
      ),
      materials.stone,
      side * HALF_FOOTPRINT,
      WALL_HEIGHT / 2,
      0,
      true,
    );
    sideWallVisual.name = `outlying-castle-side-wall-${side < 0 ? "west" : "east"}`;
    sideWallVisual.userData.fortificationCastleId = layout.id;
    for (const faceOffset of [
      -WALL_THICKNESS / 2 - WALL_BLOCK_OFFSET,
      WALL_THICKNESS / 2 + WALL_BLOCK_OFFSET,
    ]) {
      addWallBlockPattern(
        towerWallEdge * 2,
        false,
        side * HALF_FOOTPRINT,
        faceOffset,
        side + 3,
      );
    }
  }
  const wallBlocks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.32, 0.67, WALL_BLOCK_DEPTH),
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.98,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    wallBlockInstances.length,
  );
  for (const [index, instance] of wallBlockInstances.entries()) {
    wallBlocks.setMatrixAt(index, instance.matrix);
    wallBlocks.setColorAt(index, instance.color);
  }
  wallBlocks.instanceMatrix.needsUpdate = true;
  if (wallBlocks.instanceColor) wallBlocks.instanceColor.needsUpdate = true;
  wallBlocks.castShadow = false;
  wallBlocks.receiveShadow = false;
  wallBlocks.frustumCulled = false;
  root.add(wallBlocks);

  const wallMerlonInstances = [];
  const wallMerlonCollisionBoxes = [];
  for (const x of [-HALF_FOOTPRINT, HALF_FOOTPRINT]) {
    for (const z of [-HALF_FOOTPRINT, HALF_FOOTPRINT]) {
      const tower = createCastleTower(root, x, z, materials, WALL_HEIGHT);
      tower.traverse((child) => {
        if (child.isMesh) child.userData.fortificationCastleId = layout.id;
      });
    }
  }

  const stairs = [];
  const stairCount = 32;
  const stairWallTop = WALL_HEIGHT;
  const stairRise = stairWallTop / stairCount;
  const stairWidth = 2.8;
  const walkwayHalfWidth = WALL_THICKNESS / 2;
  const parapetOffset = walkwayHalfWidth - 0.28;
  const stairLandings = [];
  const stairRailingCollisionBoxes = [];
  const stairTreadMatrices = [];
  const stairSupportMatrices = [];
  const stairInstanceTransform = new THREE.Object3D();
  const stairRuns = [
    { axis: "z", wallSide: -1, fixed: -HALF_FOOTPRINT, direction: 1 },
    { axis: "z", wallSide: 1, fixed: HALF_FOOTPRINT, direction: 1 },
  ];
  for (const run of stairRuns) {
      const fixedWallOffset =
        -run.wallSide * (WALL_THICKNESS / 2 + stairWidth / 2);
      const startAlong = -9.2;
      const stairRun = 18.4 / (stairCount - 1);
      for (let index = 0; index < stairCount; index += 1) {
        const along = startAlong + run.direction * index * stairRun;
        const topY = (index + 1) * stairRise;
        stairInstanceTransform.position.set(
          run.axis === "x" ? along : run.fixed + fixedWallOffset,
          topY - 0.09,
          run.axis === "x" ? run.fixed + fixedWallOffset : along,
        );
        stairInstanceTransform.rotation.set(
          0,
          run.axis === "x" ? Math.PI / 2 : 0,
          0,
        );
        stairInstanceTransform.scale.set(1, 1, 1);
        stairInstanceTransform.updateMatrix();
        stairTreadMatrices.push(stairInstanceTransform.matrix.clone());

        stairInstanceTransform.position.y =
          Math.max(0.025, (topY - 0.18) / 2);
        stairInstanceTransform.scale.set(1, Math.max(0.05, topY - 0.18), 1);
        stairInstanceTransform.updateMatrix();
        stairSupportMatrices.push(stairInstanceTransform.matrix.clone());
        stairInstanceTransform.scale.set(1, 1, 1);
      }
      const stairFixed = run.fixed + fixedWallOffset;
      const outwardEdge =
        run.fixed + run.wallSide * WALL_THICKNESS / 2;
      const stairOuterEdge =
        stairFixed - run.wallSide * stairWidth / 2;
      const landingMin = Math.min(outwardEdge, stairOuterEdge);
      const landingMax = Math.max(outwardEdge, stairOuterEdge);
      const landingFixed = (landingMin + landingMax) / 2;
      const inwardShift = -run.wallSide * WALL_THICKNESS / 2;
      const landingSpan = stairWidth;
      const stairEnd = startAlong +
        run.direction * (stairCount - 1) * stairRun;
      const landingAlong =
        stairEnd +
        run.direction *
          (stairRun / 2 + stairWidth / 2 - 0.02);
      const landing = addBox(
        root,
        new THREE.BoxGeometry(
          run.axis === "x" ? stairWidth : landingSpan,
          0.02,
          run.axis === "x" ? landingSpan : stairWidth,
        ),
        materials.trim,
        run.axis === "x"
          ? landingAlong
          : landingFixed + inwardShift,
        WALL_HEIGHT - 0.01,
        run.axis === "x" ? landingFixed : landingAlong + run.direction * 0.02,
        true,
      );
      landing.userData.walkableSurface = true;
      landing.castShadow = false;
      const landingCenterX =
        run.axis === "x" ? landingAlong : landingFixed + inwardShift;
      const landingCenterZ =
        run.axis === "x" ? landingFixed : landingAlong;
      const landingSupport = addBox(
        root,
        new THREE.BoxGeometry(
          run.axis === "x" ? stairWidth : landingSpan - 0.04,
          WALL_HEIGHT - 0.02,
          run.axis === "x" ? landingSpan - 0.04 : stairWidth,
        ),
        materials.stone,
        landingCenterX,
        (WALL_HEIGHT - 0.02) / 2,
        landingCenterZ,
        true,
      );
      landingSupport.userData.walkableSurface = false;
      landingSupport.castShadow = false;
      const landingBricks = new THREE.InstancedMesh(
        new THREE.BoxGeometry(stairWidth / 3 - 0.08, 0.67, 0.18),
        new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.98 }),
        21,
      );
      const landingBrickTransform = new THREE.Object3D();
      let landingBrickIndex = 0;
      for (let row = 0; row < 7; row += 1) {
        for (let column = 0; column < 3; column += 1) {
          landingBrickTransform.position.set(
            landingCenterX - stairWidth / 3 + column * stairWidth / 3,
            0.5 + row * 0.84,
            landingCenterZ + stairWidth / 2 + 0.11,
          );
          landingBrickTransform.updateMatrix();
          landingBricks.setMatrixAt(landingBrickIndex, landingBrickTransform.matrix);
          landingBricks.setColorAt(
            landingBrickIndex,
            materials.wallStone[(row + column) % materials.wallStone.length].color,
          );
          landingBrickIndex += 1;
        }
      }
      landingBricks.instanceMatrix.needsUpdate = true;
      if (landingBricks.instanceColor) landingBricks.instanceColor.needsUpdate = true;
      landingBricks.castShadow = false;
      landingBricks.receiveShadow = false;
      root.add(landingBricks);
      const railingHeight = 0.9;
      const railingThickness = 0.18;
      const stairLength = 18.4;
      const railAngle = -Math.atan2(stairWallTop, stairLength);
      for (const side of [-1, 1]) {
        if (side === run.wallSide) continue;
        const railing = addBox(
          root,
          new THREE.BoxGeometry(
            railingThickness,
            railingThickness,
            Math.hypot(stairLength, stairWallTop),
          ),
          materials.trim,
          stairFixed + side * (stairWidth / 2 - railingThickness / 2),
          stairWallTop / 2 + railingHeight,
          (startAlong + stairEnd) / 2,
          false,
        );
        railing.rotation.x = railAngle;
        for (const bounds of createSlopedRailingCollisionBounds({
          fixed:
            stairFixed +
            side * (stairWidth / 2 - railingThickness / 2),
          start: startAlong,
          rise: stairWallTop,
          length: stairLength,
          height: railingHeight,
          thickness: railingThickness,
          segmentCount: 24,
        })) {
          stairRailingCollisionBoxes.push(
            new THREE.Box3(
              new THREE.Vector3(bounds.minX, bounds.minY, bounds.minZ),
              new THREE.Vector3(bounds.maxX, bounds.maxY, bounds.maxZ),
            ),
          );
        }
        for (
          let postIndex = 0;
          postIndex <= 4;
          postIndex += 1
        ) {
          const progress = postIndex / 4;
          const postZ = startAlong + stairLength * progress;
          addBox(
            root,
            new THREE.BoxGeometry(
              railingThickness,
              railingHeight,
              railingThickness,
            ),
            materials.trim,
            stairFixed + side * (stairWidth / 2 - railingThickness / 2),
            stairWallTop * progress + railingHeight / 2,
            postZ,
          );
        }
      }
      for (const side of [-1, 1]) {
        if (side === run.wallSide) continue;
        addBox(
          root,
          new THREE.BoxGeometry(
            railingThickness,
            railingHeight,
            landingSpan,
          ),
          materials.stone,
          landingCenterX + side * (landingSpan / 2 - railingThickness / 2),
          WALL_HEIGHT + railingHeight / 2,
          landingCenterZ,
          true,
        );
      }
      addBox(
        root,
        new THREE.BoxGeometry(
          landingSpan - railingThickness * 2,
          railingHeight,
          railingThickness,
        ),
        materials.stone,
        landingCenterX,
        WALL_HEIGHT + railingHeight / 2,
        landingCenterZ +
          run.direction * (landingSpan / 2 - railingThickness / 2),
        true,
      );
      stairs.push(
        Object.freeze({
          axis: run.axis,
          fixed: run.fixed + fixedWallOffset,
          start: startAlong,
          end: startAlong + run.direction * (stairCount - 1) * stairRun,
          direction: run.direction,
          width: stairWidth,
          count: stairCount,
          rise: stairRise,
          run: stairRun,
          landing: Object.freeze({
            fixed: landingFixed + inwardShift,
            along: landingAlong,
            span: landingSpan,
          }),
        }),
      );
      stairLandings.push({
        axis: run.axis,
        fixed: run.fixed,
        along: landingAlong,
        width: stairWidth,
      });
  }
  for (const side of [-1, 1]) {
    const wallX = side * HALF_FOOTPRINT;
    const landing = stairLandings.find(
      (item) => item.axis === "z" && item.fixed === wallX
    );
    const gapClearance = WALL_THICKNESS + stairWidth / 2 + 0.8;
    const gapMin = (landing?.along ?? 0) - gapClearance;
    const gapMax = (landing?.along ?? 0) + gapClearance;
    for (const [start, end] of [
      [-towerWallEdge, Math.min(gapMin, towerWallEdge)],
      [Math.max(gapMax, -towerWallEdge), towerWallEdge],
    ]) {
      if (end <= start) continue;
      addBox(
        root,
        new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, end - start),
        materials.stone,
        wallX,
        WALL_HEIGHT / 2,
        (start + end) / 2,
        true,
      );
    }
  }
  const treadDepth = 18.4 / (stairCount - 1) + 0.06;
  const stairTreads = new THREE.InstancedMesh(
    new THREE.BoxGeometry(stairWidth, 0.18, treadDepth),
    materials.trim,
    stairTreadMatrices.length,
  );
  for (const [index, matrix] of stairTreadMatrices.entries()) {
    stairTreads.setMatrixAt(index, matrix);
  }
  stairTreads.instanceMatrix.needsUpdate = true;
  stairTreads.castShadow = false;
  stairTreads.receiveShadow = false;
  stairTreads.userData.navMeshSurface = true;
  root.add(stairTreads);

  const stairSupports = new THREE.InstancedMesh(
    new THREE.BoxGeometry(stairWidth, 1, treadDepth),
    materials.stone,
    stairSupportMatrices.length,
  );
  for (const [index, matrix] of stairSupportMatrices.entries()) {
    stairSupports.setMatrixAt(index, matrix);
  }
  stairSupports.instanceMatrix.needsUpdate = true;
  stairSupports.castShadow = false;
  stairSupports.receiveShadow = false;
  root.add(stairSupports);
  const gateDoors = [];
  for (const side of [-1, 1]) {
    const door = new THREE.Group();
    door.position.set(
      side * (GATE_WIDTH / 2 + 0.05),
      0.05,
      -HALF_FOOTPRINT - 2.05,
    );
    door.rotation.y = side * Math.PI / 2;
    door.userData.side = side;
    door.userData.baseX = door.position.x;
    door.userData.baseY = door.position.y;
    door.userData.baseZ = door.position.z;
    gateDoors.push(door);
    root.add(door);
    const leafWidth = GATE_WIDTH / 2 + 0.18;
    const leafHeight = 5.8;
    const leafCenterX = -side * leafWidth / 2;
    const leaf = addBox(
      door,
      new THREE.BoxGeometry(leafWidth, leafHeight, 0.65),
      materials.gate,
      leafCenterX,
      leafHeight / 2,
      0,
      false,
    );
    leaf.castShadow = true;

    const gatePlanks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(leafWidth / 8 - 0.015, leafHeight - 0.2, 0.1),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.88 }),
      16,
    );
    const gateDetailTransform = new THREE.Object3D();
    let gateDetailIndex = 0;
    for (let plank = 0; plank < 8; plank += 1) {
      for (const face of [-1, 1]) {
        gateDetailTransform.position.set(
          leafCenterX + (plank - 3.5) * (leafWidth / 8),
          leafHeight / 2,
          face * 0.38,
        );
        gateDetailTransform.updateMatrix();
        gatePlanks.setMatrixAt(gateDetailIndex, gateDetailTransform.matrix);
        gatePlanks.setColorAt(
          gateDetailIndex,
          materials.gatePlank[plank % materials.gatePlank.length].color,
        );
        gateDetailIndex += 1;
      }
    }
    gatePlanks.instanceMatrix.needsUpdate = true;
    if (gatePlanks.instanceColor) gatePlanks.instanceColor.needsUpdate = true;
    gatePlanks.castShadow = false;
    gatePlanks.receiveShadow = false;
    door.add(gatePlanks);
    for (const y of [1.05, 2.9, 4.75]) {
      for (const face of [-1, 1]) {
        addBox(
          door,
          new THREE.BoxGeometry(leafWidth * 0.98, 0.18, 0.16),
          materials.gateMetal,
          leafCenterX,
          y,
          face * 0.44,
          false,
        );
      }
    }
    for (const face of [-1, 1]) {
      for (const angle of [-Math.PI / 4, Math.PI / 4]) {
        const brace = addBox(
          door,
          new THREE.BoxGeometry(leafWidth, 0.16, 0.16),
          materials.gateMetal,
          leafCenterX,
          leafHeight / 2,
          face * 0.45,
          false,
        );
        brace.rotation.z = angle;
      }
      addBox(
        door,
        new THREE.TorusGeometry(0.22, 0.04, 6, 12),
        materials.gateHandle,
        leafCenterX,
        leafHeight / 2 - 0.15,
        face * 0.56,
        false,
      );
    }
  }
  const gateLintel = addBox(
    root,
    new THREE.BoxGeometry(GATE_WIDTH, 0.6, WALL_THICKNESS),
    materials.trim,
    0,
    6.1,
    -HALF_FOOTPRINT,
    true,
  );
  gateLintel.userData.walkableSurface = true;
  gateLintel.userData.navMeshSurface = true;
  gateLintel.userData.fortificationCastleId = layout.id;
  const gateCollisionBridge = addBox(
    root,
    new THREE.BoxGeometry(GATE_WIDTH + 0.8, 0.6, WALL_THICKNESS),
    materials.trim,
    0,
    6.1,
    -HALF_FOOTPRINT,
  );
  gateCollisionBridge.visible = false;
  gateCollisionBridge.userData.walkableSurface = true;
  gateCollisionBridge.userData.fortificationCastleId = layout.id;

  for (const z of [-HALF_FOOTPRINT, HALF_FOOTPRINT]) {
    for (const sideOffset of [-parapetOffset, parapetOffset]) {
      const gaps = stairLandings
        .filter((landing) =>
          landing.axis === "x" && landing.fixed === z
        )
        .map((landing) => [
          landing.along - stairWidth / 2,
          landing.along + stairWidth / 2,
        ]);
      const towerEntry =
        towerWallEdge;
      gaps.push([towerEntry, HALF_FOOTPRINT]);
      gaps.push([-HALF_FOOTPRINT, -towerEntry]);
      let segmentStart = -HALF_FOOTPRINT;
      for (const gap of gaps.sort((left, right) => left[0] - right[0])) {
        if (gap[0] > segmentStart) {
          const segmentEnd = gap[0];
          const parapet = addBox(
            root,
            new THREE.BoxGeometry(segmentEnd - segmentStart, 0.75, 0.56),
            materials.stone,
            (segmentStart + segmentEnd) / 2,
            WALL_HEIGHT + 0.375,
            z + sideOffset,
            true,
          );
          parapet.userData.blocksRangedLineOfSight = false;
        }
        segmentStart = gap[1];
      }
      if (segmentStart < HALF_FOOTPRINT) {
        const parapet = addBox(
          root,
          new THREE.BoxGeometry(HALF_FOOTPRINT - segmentStart, 0.75, 0.56),
          materials.stone,
          (segmentStart + HALF_FOOTPRINT) / 2,
          WALL_HEIGHT + 0.375,
          z + sideOffset,
          true,
        );
        parapet.userData.blocksRangedLineOfSight = false;
      }
    }
    for (let along = -30; along <= 30; along += 1.6) {
      if (z < 0 && Math.abs(along) <= GATE_WIDTH / 2) continue;
      if (
        Math.abs(along) >=
          towerWallEdge
      ) continue;
      for (const sideOffset of [-parapetOffset, parapetOffset]) {
        const inwardGap =
          stairLandings.some((landing) =>
            landing.axis === "x" &&
            landing.fixed === z &&
            Math.abs(along - landing.along) <= stairWidth / 2
          );
        const inwardOffset = -Math.sign(z) * parapetOffset;
        if (inwardGap && sideOffset === inwardOffset) continue;
        wallBlockTransform.position.set(
          along,
          WALL_HEIGHT + 0.75 + 1.08 / 2,
          z + sideOffset,
        );
        wallBlockTransform.rotation.set(0, 0, 0);
        wallBlockTransform.updateMatrix();
        wallMerlonInstances.push({
          matrix: wallBlockTransform.matrix.clone(),
          color: materials.wallStone[
            Math.abs(Math.floor(along / 6)) % materials.wallStone.length
          ].color,
        });
        const collisionBox = new THREE.Box3(
          new THREE.Vector3(
            along - 0.36,
            WALL_HEIGHT + 0.75,
            z + sideOffset - 0.28,
          ),
          new THREE.Vector3(
            along + 0.36,
            WALL_HEIGHT + 0.75 + 1.08,
            z + sideOffset + 0.28,
          ),
        );
        collisionBox.blocksRangedLineOfSight = false;
        wallMerlonCollisionBoxes.push(collisionBox);
      }
    }
    for (const along of [-towerWallEdge + 0.36, towerWallEdge - 0.36]) {
      for (const sideOffset of [-parapetOffset, parapetOffset]) {
        wallBlockTransform.position.set(
          along,
          WALL_HEIGHT + 0.75 + 1.08 / 2,
          z + sideOffset,
        );
        wallBlockTransform.rotation.set(0, 0, 0);
        wallBlockTransform.updateMatrix();
        wallMerlonInstances.push({
          matrix: wallBlockTransform.matrix.clone(),
          color: materials.wallStone[
            Math.abs(Math.floor(along / 6)) % materials.wallStone.length
          ].color,
        });
      }
    }
  }
  for (const x of [-HALF_FOOTPRINT, HALF_FOOTPRINT]) {
    for (const sideOffset of [-parapetOffset, parapetOffset]) {
      const inwardOffset = -Math.sign(x) * parapetOffset;
      const isInnerSide = sideOffset === inwardOffset;
      const gaps = isInnerSide
        ? stairLandings
            .filter((landing) =>
              landing.axis === "z" && landing.fixed === x
            )
            .map((landing) => [
              landing.along - stairWidth / 2 - 0.8,
              landing.along + stairWidth / 2 + 0.8,
            ])
        : [];
      const towerEntry =
        towerWallEdge;
      gaps.push([towerEntry, HALF_FOOTPRINT]);
      gaps.push([-HALF_FOOTPRINT, -towerEntry]);
      let segmentStart = -HALF_FOOTPRINT;
      for (const gap of gaps.sort((left, right) => left[0] - right[0])) {
        if (gap[0] > segmentStart) {
          const segmentEnd = gap[0];
          const parapet = addBox(
            root,
            new THREE.BoxGeometry(0.56, 0.75, segmentEnd - segmentStart),
            materials.stone,
            x + sideOffset,
            WALL_HEIGHT + 0.375,
            (segmentStart + segmentEnd) / 2,
            true,
          );
          parapet.userData.blocksRangedLineOfSight = false;
        }
        segmentStart = gap[1];
      }
      if (segmentStart < HALF_FOOTPRINT) {
        const parapet = addBox(
          root,
          new THREE.BoxGeometry(0.56, 0.75, HALF_FOOTPRINT - segmentStart),
          materials.stone,
          x + sideOffset,
          WALL_HEIGHT + 0.375,
          (segmentStart + HALF_FOOTPRINT) / 2,
          true,
        );
        parapet.userData.blocksRangedLineOfSight = false;
      }
    }
    for (let along = -30; along <= 30; along += 1.6) {
      if (
        Math.abs(along) >=
          towerWallEdge
      ) continue;
      for (const sideOffset of [-parapetOffset, parapetOffset]) {
        const inwardOffset = -Math.sign(x) * parapetOffset;
        if (
          sideOffset === inwardOffset &&
          stairLandings.some((landing) =>
            landing.axis === "z" &&
            landing.fixed === x &&
            Math.abs(along - landing.along) <= stairWidth / 2 + 0.8
          )
        ) continue;
        wallBlockTransform.position.set(
          x + sideOffset,
          WALL_HEIGHT + 0.75 + 1.08 / 2,
          along,
        );
        wallBlockTransform.rotation.set(0, Math.PI / 2, 0);
        wallBlockTransform.updateMatrix();
        wallMerlonInstances.push({
          matrix: wallBlockTransform.matrix.clone(),
          color: materials.wallStone[
            Math.abs(Math.floor(along / 6 + 2)) % materials.wallStone.length
          ].color,
        });
        const collisionBox = new THREE.Box3(
          new THREE.Vector3(
            x + sideOffset - 0.28,
            WALL_HEIGHT + 0.75,
            along - 0.36,
          ),
          new THREE.Vector3(
            x + sideOffset + 0.28,
            WALL_HEIGHT + 0.75 + 1.08,
            along + 0.36,
          ),
        );
        collisionBox.blocksRangedLineOfSight = false;
        wallMerlonCollisionBoxes.push(collisionBox);
      }
    }
    for (const along of [-towerWallEdge + 0.36, towerWallEdge - 0.36]) {
      for (const sideOffset of [-parapetOffset, parapetOffset]) {
        wallBlockTransform.position.set(
          x + sideOffset,
          WALL_HEIGHT + 0.75 + 1.08 / 2,
          along,
        );
        wallBlockTransform.rotation.set(0, Math.PI / 2, 0);
        wallBlockTransform.updateMatrix();
        wallMerlonInstances.push({
          matrix: wallBlockTransform.matrix.clone(),
          color: materials.wallStone[
            Math.abs(Math.floor(along / 6 + 2)) % materials.wallStone.length
          ].color,
        });
      }
    }
  }
  const wallMerlons = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.72, 1.08, 0.56),
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.98,
    }),
    wallMerlonInstances.length,
  );
  for (const [index, instance] of wallMerlonInstances.entries()) {
    wallMerlons.setMatrixAt(index, instance.matrix);
    wallMerlons.setColorAt(index, instance.color);
  }
  wallMerlons.instanceMatrix.needsUpdate = true;
  if (wallMerlons.instanceColor) wallMerlons.instanceColor.needsUpdate = true;
  wallMerlons.castShadow = false;
  wallMerlons.receiveShadow = false;
  wallMerlons.frustumCulled = false;
  wallMerlons.userData.sceneCollision = false;
  wallMerlons.userData.explicitCollisionBoxes =
    wallMerlonCollisionBoxes.filter((box) => {
      return ![-HALF_FOOTPRINT, HALF_FOOTPRINT].some((towerX) =>
        [-HALF_FOOTPRINT, HALF_FOOTPRINT].some((towerZ) =>
          box.max.x >= towerX - 4.1 &&
          box.min.x <= towerX + 4.1 &&
          box.max.z >= towerZ - 4.1 &&
          box.min.z <= towerZ + 4.1
        )
      );
    });
  root.add(wallMerlons);
  const hall = createHall(materials);
  root.add(hall);
  const throne = createOutlyingCastleThrone({
    woodMaterial: materials.gate,
    baseMaterial: materials.trim,
  });
  throne.position.set(0, 0.12, 17.8);
  throne.userData.blocksRangedLineOfSight = false;
  root.add(throne);

  for (const child of root.children) {
    child.position.y += foundationHeight;
  }
  const foundation = addBox(
    root,
    new THREE.BoxGeometry(FOOTPRINT + 8, foundationHeight, FOOTPRINT + 8),
    materials.trim,
    0,
    foundationHeight / 2,
    0,
  );
  foundation.userData.walkableSurface = true;
  foundation.userData.navigationFoundation = true;
  const rampLength = rampData.length;
  const rampWidth = rampData.width;
  const rampThickness = 0.35;
  const rampStartZ = rampData.centerZ - rampLength / 2;
  const rampEndZ = rampData.centerZ + rampLength / 2;
  const rampBottomHeight = 0;
  const rampTopHeight = foundationHeight;
  const halfRampWidth = rampWidth / 2;
  const rampGeometry = new THREE.BufferGeometry();
  rampGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([
      -halfRampWidth, rampBottomHeight, rampStartZ,
      halfRampWidth, rampBottomHeight, rampStartZ,
      -halfRampWidth, rampBottomHeight + rampThickness, rampStartZ,
      halfRampWidth, rampBottomHeight + rampThickness, rampStartZ,
      -halfRampWidth, rampTopHeight - rampThickness, rampEndZ,
      halfRampWidth, rampTopHeight - rampThickness, rampEndZ,
      -halfRampWidth, rampTopHeight, rampEndZ,
      halfRampWidth, rampTopHeight, rampEndZ,
    ], 3),
  );
  rampGeometry.setIndex([
    2, 7, 3, 2, 6, 7,
    0, 5, 4, 0, 1, 5,
    0, 4, 6, 0, 6, 2,
    1, 3, 7, 1, 7, 5,
    4, 5, 7, 4, 7, 6,
    0, 2, 3, 0, 3, 1,
  ]);
  rampGeometry.computeVertexNormals();
  const rampMaterial = materials.stone.clone();
  rampMaterial.side = THREE.DoubleSide;
  const ramp = new THREE.Mesh(rampGeometry, rampMaterial);
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  root.add(ramp);
  ramp.userData.navMeshSurface = true;
  ramp.userData.navMeshKind = "outlying-castle-ramp";
  ramp.userData.walkableSurface = true;
  const rampCollisionBoxes = [];
  const collisionSliceCount = 18;
  for (let index = 0; index < collisionSliceCount; index += 1) {
    const progressStart = index / collisionSliceCount;
    const progressEnd = (index + 1) / collisionSliceCount;
    const zMin = rampStartZ + (rampEndZ - rampStartZ) * progressStart;
    const zMax = rampStartZ + (rampEndZ - rampStartZ) * progressEnd;
    const sliceBottom = rampBottomHeight +
      (rampTopHeight - rampBottomHeight) * progressStart -
      rampThickness;
    const sliceTop = rampBottomHeight +
      (rampTopHeight - rampBottomHeight) * progressEnd;
    const box = new THREE.Box3(
      new THREE.Vector3(-halfRampWidth, sliceBottom, zMin),
      new THREE.Vector3(halfRampWidth, sliceTop, zMax),
    );
    box.walkableSurface = true;
    rampCollisionBoxes.push(box);
  }
  root.userData.explicitCollisionBoxes = [
    ...stairRailingCollisionBoxes.map((box) => {
      const shifted = box.clone();
      shifted.min.y += foundationHeight;
      shifted.max.y += foundationHeight;
      return shifted;
    }),
    ...rampCollisionBoxes,
  ];

  disableDynamicShadowReception(root);
  return {
    root,
    hall,
    throne,
    stairs,
    gateDoors,
    bannerMaterial: materials.banner,
  };
}

export function createOutlyingCastleSystem({
  layouts,
  getTerrainHeight,
  registerSceneObject,
  bannerPatterns,
  maxAnisotropy = 1,
}) {
  if (!Array.isArray(layouts) || layouts.length === 0) {
    throw new TypeError("Outlying castles require layout definitions.");
  }
  if (!Array.isArray(bannerPatterns) || bannerPatterns.length === 0) {
    throw new TypeError("Outlying castles require banner patterns.");
  }

  return layouts.map((layout) => {
    const terrainHeights = [];
    const sampleExtent = HALF_FOOTPRINT + 6;
    const cosine = Math.cos(layout.rotationY);
    const sine = Math.sin(layout.rotationY);
    for (let localX = -sampleExtent; localX <= sampleExtent; localX += 6) {
      for (let localZ = -sampleExtent; localZ <= sampleExtent; localZ += 6) {
        terrainHeights.push(
          getTerrainHeight(
            layout.x + cosine * localX + sine * localZ,
            layout.z - sine * localX + cosine * localZ,
          ),
        );
      }
    }
    const rampLength = 18;
    const rampBuriedDepth = 1.25;
    const foundationHalfExtent = (FOOTPRINT + 8) / 2;
    const rampEndZ = -foundationHalfExtent;
    const rampCenterZ = rampEndZ - rampLength / 2;
    const rampBottomLocalZ = rampCenterZ - rampLength / 2;
    const rampBottomX = layout.x + sine * rampBottomLocalZ;
    const rampBottomZ = layout.z + cosine * rampBottomLocalZ;
    const rampBottomGroundY = getTerrainHeight(rampBottomX, rampBottomZ);
    const rampBuriedBottomY = rampBottomGroundY - rampBuriedDepth;
    terrainHeights.push(rampBuriedBottomY);
    const groundY = Math.min(...terrainHeights);
    const highestTerrainY = Math.max(...terrainHeights);
    const foundationHeight = Math.max(0.35, highestTerrainY - groundY + 0.2);
    const rampData = Object.freeze({
      length: rampLength,
      width: GATE_WIDTH + 2.5,
      rise:
        groundY +
        foundationHeight -
        (rampBuriedBottomY + 0.35),
      centerZ: rampCenterZ,
      bottomGroundY: rampBuriedBottomY + 0.35,
      bottomLocalY: 0.35,
    });
    const {
      root,
      hall,
      throne,
      stairs,
      gateDoors,
      bannerMaterial,
    } = createFortress(
      layout,
      groundY,
      foundationHeight,
      bannerPatterns,
      maxAnisotropy,
      rampData,
    );
    const registration = registerSceneObject(root, {
      id: `outlying-castle-${layout.id}`,
      blocksNavigation: true,
      groundOriginAligned: true,
    });
    const hallRegistration = registerSceneObject(hall, {
      id: `outlying-castle-${layout.id}-hall`,
      // The fortress already registers the hall's physical collision meshes.
      blocksNavigation: false,
      parent: root,
      groundOriginAligned: true,
    });
    const throneRegistration = registerSceneObject(throne, {
      id: `outlying-castle-${layout.id}-throne`,
      blocksNavigation: true,
      parent: root,
      groundOriginAligned: true,
    });
    const campfireArea = createOutlyingCastleCampfireArea();
    campfireArea.root.position.set(
      OUTLYING_CASTLE_CAMPFIRE_LAYOUT.x,
      foundationHeight,
      OUTLYING_CASTLE_CAMPFIRE_LAYOUT.z,
    );
    const campfireRegistration = registerSceneObject(campfireArea.root, {
      id: `outlying-castle-${layout.id}-campfire`,
      blocksNavigation: true,
      parent: root,
      groundOriginAligned: true,
    });
    return {
      ...layout,
      rotationCosine: cosine,
      rotationSine: sine,
      groundY,
      foundationHeight,
      ramp: rampData,
      stairs,
      wallHalfExtent: HALF_FOOTPRINT,
      towerHalfWidth: CASTLE_TOWER_WIDTH / 2,
      wallWalkHeight:
        groundY + foundationHeight + WALL_HEIGHT,
      parapetHeight: 0.75,
      merlonHeight: 1.08,
      parapetOffset: WALL_THICKNESS / 2 - 0.28,
      wallWalkwayHalfWidth: WALL_THICKNESS / 2,
      health: layout.maxHealth,
      gateHealth: layout.maxGateHealth,
      gateOpenAmount: 1,
      gateTargetOpenAmount: 1,
      gateDestroyed: false,
      gateCollapseProgress: 0,
      gateRainShelter: createOutlyingCastleGateRainShelter(
        layout,
        groundY,
        foundationHeight,
      ),
      gateHitAnimationTimer: 0,
      gateHitAnimationDuration: 0.22,
      gateHitSide: 1,
      gateThreatClosed: false,
      gateDoors,
      bannerMaterial,
      root,
      garrisonInterior: {
        castleId: layout.id,
        x: layout.x,
        z: layout.z,
        rotationCosine: cosine,
        rotationSine: sine,
        halfExtent: HALF_FOOTPRINT - 5,
        groundY: groundY + foundationHeight,
      },
      patrolBuildingBoxes: [getPatrolBuildingFootprint(hallRegistration.bounds)],
      throne,
      registration,
      throneRegistration,
      campfireArea,
      campfireRegistration,
      updateCampfireVisuals: campfireArea.updateVisuals,
      gateMarker: Object.freeze({
        x:
          layout.x +
          Math.sin(layout.rotationY) * -HALF_FOOTPRINT,
        y: groundY + foundationHeight + 7.4,
        z:
          layout.z +
          Math.cos(layout.rotationY) * -HALF_FOOTPRINT,
      }),
      hallMarker: Object.freeze({
        x: layout.x + Math.sin(layout.rotationY) * 15,
        y: groundY + foundationHeight + 11,
        z: layout.z + Math.cos(layout.rotationY) * 15,
      }),
    };
  });
}
