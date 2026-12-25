import * as THREE from "three";
import { createVillageRoadSurface } from "./village-road.js";
import { addCottageExteriorDetails, createCottageDetailMaterials } from "./village-cottage-details.js";
import { createBurlapSackAssets } from "../render/burlap-sack.js";

const HOUSE_LAYOUT = Object.freeze([
  { id: "west-cottage-1", x: -12, z: -162, rotationY: Math.PI / 2, scale: 0.95, roof: 0 },
  { id: "east-cottage-1", x: 12, z: -155, rotationY: -Math.PI / 2, scale: 1.08, roof: 1 },
  { id: "west-cottage-2", x: -25, z: -154, rotationY: Math.PI / 2, scale: 1.12, roof: 2 },
  { id: "east-cottage-2", x: 27, z: -158, rotationY: -Math.PI / 2, scale: 0.96, roof: 0 },
  { id: "west-cottage-3", x: -17, z: -173, rotationY: Math.PI / 2, scale: 1.02, roof: 1 },
  { id: "east-cottage-3", x: 18, z: -181, rotationY: -Math.PI / 2, scale: 1.14, roof: 2 },
  { id: "west-cottage-4", x: -29, z: -184, rotationY: Math.PI / 2, scale: 1.03, roof: 2 },
  { id: "east-cottage-4", x: 30, z: -188, rotationY: -Math.PI / 2, scale: 1.02, roof: 1 },
  { id: "west-cottage-5", x: -12, z: -193, rotationY: Math.PI / 2, scale: 0.96, roof: 0 },
  { id: "east-cottage-5", x: 11, z: -193, rotationY: -Math.PI / 2, scale: 0.98, roof: 2 },
]);

const HOUSE_WIDTH = 7.4;
const HOUSE_DEPTH = 6.3;

export const villageWorkPoints = Object.freeze(
  HOUSE_LAYOUT.map(({ id, x, z, rotationY, scale }) =>
    Object.freeze({
      id,
      x,
      z,
      rotationY,
      scale,
      width: HOUSE_WIDTH,
      depth: HOUSE_DEPTH,
    }),
  ),
);

function addMesh(
  parent,
  geometry,
  material,
  position,
  castShadow = true,
  sceneCollision = false,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.userData.sceneCollision = sceneCollision;
  parent.add(mesh);
  return mesh;
}

function createMaterials() {
  return {
    plaster: [
      new THREE.MeshStandardMaterial({ color: "#c2ad86", roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: "#a99a79", roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: "#b6a47f", roughness: 1 }),
    ],
    timber: new THREE.MeshStandardMaterial({ color: "#503423", roughness: 0.96 }),
    darkWood: new THREE.MeshStandardMaterial({ color: "#38271c", roughness: 0.98 }),
    stone: new THREE.MeshStandardMaterial({ color: "#777268", roughness: 1 }),
    roof: [
      new THREE.MeshStandardMaterial({ color: "#65432d", roughness: 0.98 }),
      new THREE.MeshStandardMaterial({ color: "#6f5035", roughness: 0.98 }),
      new THREE.MeshStandardMaterial({ color: "#59402e", roughness: 0.98 }),
    ],
    path: new THREE.MeshStandardMaterial({ color: "#7b7051", roughness: 1 }),
    hay: new THREE.MeshStandardMaterial({ color: "#b58a3c", roughness: 1 }),
    crop: new THREE.MeshStandardMaterial({ color: "#b58b42", roughness: 1 }),
    grain: new THREE.MeshStandardMaterial({ color: "#d2ae62", roughness: 1 }),
    soil: new THREE.MeshStandardMaterial({ color: "#59412c", roughness: 1 }),
    water: new THREE.MeshStandardMaterial({
      color: "#456b72",
      roughness: 0.22,
      metalness: 0.05,
    }),
  };
}

function createCottage(layout, materials, cottageMaterials) {
  const house = new THREE.Group();
  const width = HOUSE_WIDTH;
  const depth = HOUSE_DEPTH;
  const wallHeight = 3.5;
  const foundationHeight = 0.18;
  const roofRise = 2.15;
  const roofMaterial = cottageMaterials.roof[layout.roof % cottageMaterials.roof.length];
  const plasterMaterial =
    cottageMaterials.plaster[layout.roof % cottageMaterials.plaster.length];
  const wallThickness = 0.28;
  const doorWidth = 1.85;
  const doorHeight = 2.5;

  addMesh(
    house,
    new THREE.BoxGeometry(width + 0.5, foundationHeight, depth + 0.5),
    cottageMaterials.stone,
    [0, foundationHeight / 2, 0],
  );
  addMesh(
    house,
    new THREE.BoxGeometry(wallThickness, wallHeight, depth),
    plasterMaterial,
    [
      -width / 2 + wallThickness / 2,
      foundationHeight + wallHeight / 2,
      0,
    ],
    true,
    true,
  );
  addMesh(
    house,
    new THREE.BoxGeometry(wallThickness, wallHeight, depth),
    plasterMaterial,
    [
      width / 2 - wallThickness / 2,
      foundationHeight + wallHeight / 2,
      0,
    ],
    true,
    true,
  );
  addMesh(
    house,
    new THREE.BoxGeometry(width, wallHeight, wallThickness),
    plasterMaterial,
    [0, foundationHeight + wallHeight / 2, -depth / 2 + wallThickness / 2],
    true,
    true,
  );
  const doorwaySideWidth = (width - doorWidth) / 2;
  for (const side of [-1, 1]) {
    addMesh(
      house,
      new THREE.BoxGeometry(doorwaySideWidth, wallHeight, wallThickness),
      plasterMaterial,
      [
        side * (doorWidth / 2 + doorwaySideWidth / 2),
        foundationHeight + wallHeight / 2,
        depth / 2 - wallThickness / 2,
      ],
      true,
      true,
    );
    addMesh(
      house,
      new THREE.BoxGeometry(0.22, wallHeight + 0.08, 0.26),
      materials.timber,
      [side * (width / 2 - 0.14), foundationHeight + wallHeight / 2, depth / 2 + 0.04],
    );
  }
  addMesh(
    house,
    new THREE.BoxGeometry(doorWidth, wallHeight - doorHeight, wallThickness),
    plasterMaterial,
    [
      0,
      foundationHeight + doorHeight + (wallHeight - doorHeight) / 2,
      depth / 2 - wallThickness / 2,
    ],
    true,
    true,
  );
  addMesh(
    house,
    new THREE.BoxGeometry(width + 0.05, 0.2, 0.25),
    materials.timber,
    [0, wallHeight - 0.15, depth / 2 + 0.04],
  );
  addMesh(
    house,
    new THREE.BoxGeometry(doorWidth - 0.12, doorHeight - 0.08, 0.12),
    materials.darkWood,
    [
      -doorWidth / 2 + 0.06,
      foundationHeight + (doorHeight - 0.08) / 2,
      depth / 2 - (doorWidth - 0.12) / 2,
    ],
  );
  const openDoor = house.children.at(-1);
  openDoor.rotation.y = Math.PI / 2;
  for (const side of [-1, 1]) {
    addMesh(
      house,
      new THREE.BoxGeometry(0.78, 0.78, 0.11),
      materials.darkWood,
      [side * 2.1, 2.05, depth / 2 + 0.09],
    );
    addMesh(
      house,
      new THREE.BoxGeometry(0.08, 0.82, 0.12),
      materials.timber,
      [side * 2.1, 2.05, depth / 2 + 0.15],
    );
  }

  const roofSlope = Math.hypot(width / 2, roofRise);
  const roofAngle = Math.atan2(roofRise, width / 2);
  for (const side of [-1, 1]) {
    const roof = addMesh(
      house,
      new THREE.BoxGeometry(roofSlope + 0.65, 0.2, depth + 0.8),
      roofMaterial,
      [
        side * width / 4,
        foundationHeight + wallHeight + roofRise / 2,
        0,
      ],
    );
    roof.rotation.z = -side * roofAngle;
    roof.userData.sceneCollision = true;
    roof.userData.rainOccluder = true;
  }

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-width / 2, 0);
  gableShape.lineTo(0, roofRise);
  gableShape.lineTo(width / 2, 0);
  gableShape.closePath();
  const gableGeometry = new THREE.ExtrudeGeometry(gableShape, {
    depth: wallThickness,
    bevelEnabled: false,
  });
  for (const side of [-1, 1]) {
    addMesh(
      house,
      gableGeometry,
      plasterMaterial,
      [
        0,
        foundationHeight + wallHeight,
        side > 0
          ? depth / 2 - wallThickness
          : -depth / 2,
      ],
      true,
      true,
    );
  }

  const chimney = addMesh(
    house,
    new THREE.BoxGeometry(0.9, 2.25, 0.9),
    cottageMaterials.stone,
    [-2.15, wallHeight + 1.35, -1.25],
  );
  chimney.rotation.y = 0.04;

  addCottageExteriorDetails(house, cottageMaterials);
  house.scale.setScalar(layout.scale);
  return house;
}

function createWell(materials) {
  const well = new THREE.Group();
  for (let index = 0; index < 12; index += 1) {
    const angle = index / 12 * Math.PI * 2;
    const stone = addMesh(
      well,
      new THREE.DodecahedronGeometry(0.46, 0),
      materials.stone,
      [Math.cos(angle) * 1.08, 0.43, Math.sin(angle) * 1.08],
    );
    stone.scale.set(1, 0.92, 0.72);
    stone.rotation.y = -angle;
  }
  addMesh(
    well,
    new THREE.CylinderGeometry(0.84, 0.84, 0.05, 20),
    materials.water,
    [0, 0.1, 0],
    false,
  );
  for (const side of [-1, 1]) {
    addMesh(
      well,
      new THREE.BoxGeometry(0.16, 2.65, 0.16),
      materials.timber,
      [side * 1.05, 1.325, 0],
    );
  }
  addMesh(
    well,
    new THREE.BoxGeometry(2.65, 0.18, 0.24),
    materials.timber,
    [0, 2.55, 0],
  );
  const roofRise = 0.85;
  for (const side of [-1, 1]) {
    const roof = addMesh(
      well,
      new THREE.BoxGeometry(1.55, 0.16, 2.4),
      materials.roof[0],
      [side * 0.65, 2.9, 0],
    );
    roof.rotation.z = -side * Math.atan2(roofRise, 1.3);
    roof.userData.rainOccluder = true;
  }
  return well;
}

function createFenceSection(materials, length) {
  const fence = new THREE.Group();
  const railLength = length - 0.15;
  const postCount = Math.max(2, Math.round(length / 2.25));
  for (let index = 0; index < postCount; index += 1) {
    const x = -length / 2 + length * index / (postCount - 1);
    addMesh(
      fence,
      new THREE.BoxGeometry(0.17, 1.25, 0.17),
      materials.darkWood,
      [x, 0.625, 0],
    );
  }
  for (const y of [0.42, 0.9]) {
    addMesh(
      fence,
      new THREE.BoxGeometry(railLength, 0.12, 0.12),
      materials.timber,
      [0, y, 0],
    );
  }
  return fence;
}

function createSignpost(materials) {
  const signpost = new THREE.Group();
  addMesh(
    signpost,
    new THREE.BoxGeometry(0.22, 2.55, 0.22),
    materials.darkWood,
    [0, 1.275, 0],
  );
  addMesh(
    signpost,
    new THREE.BoxGeometry(2.15, 0.7, 0.16),
    materials.timber,
    [0.65, 2.1, 0],
  );
  return signpost;
}

function createBarrel(materials) {
  const barrel = new THREE.Group();
  addMesh(
    barrel,
    new THREE.CylinderGeometry(0.46, 0.42, 1.08, 12),
    materials.timber,
    [0, 0.54, 0],
  );
  for (const y of [0.18, 0.9]) {
    addMesh(
      barrel,
      new THREE.TorusGeometry(0.45, 0.035, 6, 12),
      materials.darkWood,
      [0, y, 0],
    ).rotation.x = Math.PI / 2;
  }
  return barrel;
}

function createSackStack(sackAssets) {
  const stack = new THREE.Group();
  const sacks = [
    { x: -0.04, y: 0, z: -0.3, scale: [1, 1, 1], rotationY: -0.08 },
    { x: 0.04, y: 0, z: 0.3, scale: [1, 0.96, 1], rotationY: 0.08 },
    { x: 0, y: 0.55, z: 0, scale: [0.96, 0.98, 0.96], rotationY: 0.03 },
  ];
  const sackBodies = new THREE.InstancedMesh(
    sackAssets.geometry,
    sackAssets.material,
    sacks.length,
  );
  const transform = new THREE.Object3D();
  for (const [index, sack] of sacks.entries()) {
    transform.position.set(sack.x, sack.y, sack.z);
    transform.rotation.set(0, sack.rotationY, Math.PI / 2);
    transform.scale.set(...sack.scale);
    transform.updateMatrix();
    sackBodies.setMatrixAt(index, transform.matrix);
  }
  sackBodies.instanceMatrix.needsUpdate = true;
  sackBodies.castShadow = true;
  sackBodies.receiveShadow = true;
  stack.add(sackBodies);
  stack.updateWorldMatrix(true, true);
  const localBottom = new THREE.Box3().setFromObject(stack).min.y;
  for (const sack of stack.children) {
    sack.position.y -= localBottom;
  }
  return stack;
}

function createCrateStack(materials) {
  const stack = new THREE.Group();
  const cratePositions = [
    [0, 0, 0],
    [1.05, 0, 0.08],
    [0.54, 0.92, -0.02],
  ];
  for (const [x, y, z] of cratePositions) {
    addMesh(
      stack,
      new THREE.BoxGeometry(0.92, 0.92, 0.92),
      materials.timber,
      [x, y + 0.46, z],
    );
    for (const offset of [-0.34, 0.34]) {
      addMesh(
        stack,
        new THREE.BoxGeometry(0.08, 0.94, 0.95),
        materials.darkWood,
        [x + offset, y + 0.46, z],
      );
    }
  }
  return stack;
}

function createWoodPile(materials) {
  const pile = new THREE.Group();
  const layers = [
    { count: 3, y: 0.15, spacing: 0.3, z: 0.02 },
    { count: 2, y: 0.4, spacing: 0.3, z: 0 },
    { count: 1, y: 0.65, spacing: 0.3, z: -0.02 },
  ];
  for (const [layerIndex, layer] of layers.entries()) {
    for (let index = 0; index < layer.count; index += 1) {
      const length = 1.55 + ((index + layerIndex) % 3) * 0.1;
      const log = addMesh(
        pile,
        new THREE.CylinderGeometry(0.145, 0.145, length, 8),
        materials.timber,
        [
          (index - (layer.count - 1) / 2) * layer.spacing,
          layer.y,
          layer.z,
        ],
      );
      log.rotation.x = Math.PI / 2;
    }
  }
  return pile;
}

function createHayStack(materials) {
  const stack = new THREE.Group();
  for (let index = 0; index < 3; index += 1) {
    const bale = addMesh(
      stack,
      new THREE.CylinderGeometry(0.65, 0.65, 1.45, 16),
      materials.hay,
      [(index - 1) * 1.08, 0.65, 0],
    );
    bale.rotation.z = Math.PI / 2;
  }
  return stack;
}

function createHandCart(materials) {
  const cart = new THREE.Group();
  cart.name = "village-hand-cart";
  const wheelRadius = 0.65;
  const wheelCenterZ = 0.32;
  const wheelAssembly = new THREE.Group();
  wheelAssembly.name = "handcart-wheel-assembly";
  cart.add(wheelAssembly);
  const tiltPivot = new THREE.Group();
  tiltPivot.name = "handcart-tilt-pivot";
  tiltPivot.position.set(0, wheelRadius, wheelCenterZ);
  const frame = new THREE.Group();
  frame.name = "handcart-frame";
  frame.position.set(0, -wheelRadius, -wheelCenterZ);
  tiltPivot.add(frame);
  cart.add(tiltPivot);

  const bed = addMesh(
    frame,
    new THREE.BoxGeometry(1.55, 0.12, 2.25),
    materials.timber,
    [0, 0.85, 0],
    true,
    true,
  );
  bed.name = "handcart-bed";
  for (const side of [-1, 1]) {
    const sideBoard = addMesh(
      frame,
      new THREE.BoxGeometry(0.12, 0.7, 2.25),
      materials.darkWood,
      [side * 0.78, 1.12, 0],
      true,
      true,
    );
    sideBoard.name = "handcart-side-board";
    const wheel = addMesh(
      wheelAssembly,
      new THREE.TorusGeometry(0.55, 0.1, 8, 16),
      materials.darkWood,
      [side * 0.95, wheelRadius, wheelCenterZ],
      true,
      true,
    );
    wheel.name = "handcart-wheel";
    wheel.rotation.y = Math.PI / 2;
    const handle = addMesh(
      frame,
      new THREE.BoxGeometry(0.12, 0.12, 2.2),
      materials.timber,
      [side * 0.55, 0.92, 2.05],
      true,
      true,
    );
    handle.name = "handcart-handle";
  }

  const axle = addMesh(
    wheelAssembly,
    new THREE.CylinderGeometry(0.09, 0.09, 2.05, 8),
    materials.darkWood,
    [0, wheelRadius, wheelCenterZ],
    true,
    true,
  );
  axle.name = "handcart-axle";
  axle.rotation.z = Math.PI / 2;

  const hubs = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.22, 8),
    materials.timber,
    2,
  );
  hubs.name = "handcart-wheel-hubs";
  hubs.userData.sceneCollision = true;
  hubs.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const hubTransform = new THREE.Object3D();
  hubTransform.rotation.z = Math.PI / 2;
  for (let index = 0; index < 2; index += 1) {
    hubTransform.position.set(
      (index === 0 ? -1 : 1) * 0.95,
      wheelRadius,
      wheelCenterZ,
    );
    hubTransform.updateMatrix();
    hubs.setMatrixAt(index, hubTransform.matrix);
  }
  wheelAssembly.add(hubs);

  const spokeCount = 8;
  const spokeLength = 0.36;
  const spokeRadius = 0.29;
  const spokes = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.035, 0.035, spokeLength, 6),
    materials.timber,
    spokeCount * 2,
  );
  spokes.name = "handcart-wheel-spokes";
  spokes.userData.sceneCollision = true;
  spokes.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const spokeAxis = new THREE.Vector3(0, 1, 0);
  const spokeDirection = new THREE.Vector3();
  const spokeTransform = new THREE.Object3D();
  let spokeIndex = 0;
  for (const side of [-1, 1]) {
    for (let index = 0; index < spokeCount; index += 1) {
      const angle = (index / spokeCount) * Math.PI * 2;
      const directionY = Math.cos(angle);
      const directionZ = Math.sin(angle);
      spokeTransform.position.set(
        side * 0.95,
        wheelRadius + directionY * spokeRadius,
        wheelCenterZ + directionZ * spokeRadius,
      );
      spokeDirection.set(0, directionY, directionZ);
      spokeTransform.quaternion.setFromUnitVectors(spokeAxis, spokeDirection);
      spokeTransform.updateMatrix();
      spokes.setMatrixAt(spokeIndex, spokeTransform.matrix);
      spokeIndex += 1;
    }
  }
  wheelAssembly.add(spokes);

  const handleEndY = 0.92 - wheelRadius - 0.06;
  const handleEndZ = 2.05 + 2.2 / 2 - wheelCenterZ;
  const tiltAngle =
    Math.atan2(handleEndY, handleEndZ) +
    Math.asin(wheelRadius / Math.hypot(handleEndY, handleEndZ));
  tiltPivot.rotation.x = tiltAngle;
  cart.updateMatrixWorld(true);
  const bottomOffset = new THREE.Box3().setFromObject(cart).min.y;
  frame.position.y -= bottomOffset / Math.cos(tiltAngle);
  return cart;
}

function createCropPlot(materials, rows = 5, columns = 6) {
  const plot = new THREE.Group();
  addMesh(
    plot,
    new THREE.BoxGeometry(columns * 0.72 + 0.8, 0.08, rows * 0.72 + 0.8),
    materials.soil,
    [0, 0.04, 0],
    false,
  );
  const count = rows * columns * 2;
  const stalks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.025, 0.035, 1, 5),
    materials.crop,
    count,
  );
  const grains = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.075, 0.3, 5),
    materials.grain,
    count,
  );
  const transform = new THREE.Object3D();
  let index = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = (column - (columns - 1) / 2) * 0.72;
      const z = (row - (rows - 1) / 2) * 0.72;
      const height = 0.82 + ((row * 7 + column * 3) % 5) * 0.06;
      for (const side of [-1, 1]) {
        transform.position.set(x + side * 0.055, 0.08 + height / 2, z);
        transform.rotation.set(0, 0, side * 0.045);
        transform.scale.set(1, height, 1);
        transform.updateMatrix();
        stalks.setMatrixAt(index, transform.matrix);
        transform.position.set(x + side * 0.06, 0.1 + height, z);
        transform.rotation.set(0, 0, Math.PI);
        transform.scale.set(1, 1, 1);
        transform.updateMatrix();
        grains.setMatrixAt(index, transform.matrix);
        index += 1;
      }
    }
  }
  stalks.instanceMatrix.needsUpdate = true;
  grains.instanceMatrix.needsUpdate = true;
  stalks.receiveShadow = true;
  grains.receiveShadow = true;
  plot.add(stalks, grains);
  return plot;
}

export function createVillage({
  scene,
  id = "village",
  getTerrainHeight,
  registerSceneObject,
  placement = {
    toWorld: (point) => point,
  },
}) {
  const materials = createMaterials();
  const cottageMaterials = createCottageDetailMaterials(materials);
  const registrations = [];

  const settle = (object, x, z, rotationY = 0, scale = 1) => {
    const worldPoint = placement.toWorld({ x, z });
    const inverseRotation = placement.rotationY ?? 0;
    const rootX = placement.x ?? 0;
    const rootZ = placement.z ?? 0;
    const cosine = Math.cos(inverseRotation);
    const sine = Math.sin(inverseRotation);
    const localOffsetX = worldPoint.x - rootX;
    const localOffsetZ = worldPoint.z - rootZ;
    object.position.set(
      cosine * localOffsetX - sine * localOffsetZ,
      getTerrainHeight(worldPoint.x, worldPoint.z),
      sine * localOffsetX + cosine * localOffsetZ,
    );
    object.rotation.y = rotationY;
    object.scale.multiplyScalar(scale);
    return object;
  };

  for (const layout of HOUSE_LAYOUT) {
    registrations.push(registerSceneObject(
      settle(
        createCottage(layout, materials, cottageMaterials),
        layout.x,
        layout.z,
        layout.rotationY,
      ),
      {
        id: `${id}-house-${layout.id}`,
        parent: scene,
        groundOriginAligned: true,
      },
    ));
  }

  const well = settle(createWell(materials), 7.5, -166, 0.12);
  registrations.push(registerSceneObject(well, {
    id: `${id}-community-well`,
    parent: scene,
    groundOriginAligned: true,
  }));

  const fenceSections = [
    { x: -36, z: -134, rotationY: 0.1, length: 8 },
    { x: 37, z: -143, rotationY: -0.12, length: 10 },
    { x: -34, z: -161, rotationY: Math.PI / 2 + 0.08, length: 9 },
    { x: 35, z: -176, rotationY: Math.PI / 2 - 0.06, length: 8 },
    { x: -35, z: -194, rotationY: 0.04, length: 6 },
    { x: 35, z: -194, rotationY: -0.04, length: 6 },
  ];
  for (const [index, section] of fenceSections.entries()) {
    registrations.push(registerSceneObject(
      settle(
        createFenceSection(materials, section.length),
        section.x,
        section.z,
        section.rotationY,
      ),
      {
        id: `${id}-fence-${index + 1}`,
        parent: scene,
        groundOriginAligned: true,
      },
    ));
  }

  const signpost = settle(createSignpost(materials), -7.5, -120, 0);
  registrations.push(registerSceneObject(signpost, {
    id: `${id}-road-sign`,
    parent: scene,
    groundOriginAligned: true,
  }));

  const propPlacements = [
    { id: "west-hay", factory: createHayStack, x: -31, z: -136, rotationY: 0.12 },
    { id: "east-cart", factory: createHandCart, x: 31, z: -137, rotationY: -0.72 },
    { id: "west-logs", factory: createWoodPile, x: -36, z: -148, rotationY: 0.18 },
    { id: "east-crates", factory: createCrateStack, x: 35, z: -160, rotationY: -0.1 },
    { id: "west-barrels", factory: createBarrel, x: -28, z: -170, rotationY: 0 },
    { id: "east-logs", factory: createWoodPile, x: 30, z: -179, rotationY: -0.22 },
    { id: "west-rear-hay", factory: createHayStack, x: -40, z: -190, rotationY: 0.08 },
    { id: "east-rear-hay", factory: createHayStack, x: 42, z: -190, rotationY: -0.12 },
    { id: "west-rear-barrel", factory: createBarrel, x: -38, z: -181, rotationY: 0 },
    { id: "east-rear-crates", factory: createCrateStack, x: 39, z: -185, rotationY: 0.14 },
    { id: "east-rear-logs", factory: createWoodPile, x: 40, z: -178, rotationY: 0.2 },
    { id: "west-cart", factory: createHandCart, x: -40, z: -150, rotationY: 0.4 },
  ];
  const sackAssets = createBurlapSackAssets();
  propPlacements.push({
    id: "grain-sacks",
    factory: () => createSackStack(sackAssets),
    x: 31,
    z: -167,
    rotationY: -0.12,
  });
  for (const placement of propPlacements) {
    registrations.push(registerSceneObject(
      settle(
        placement.factory(materials),
        placement.x,
        placement.z,
        placement.rotationY,
      ),
      {
        id: `${id}-prop-${placement.id}`,
        parent: scene,
        groundOriginAligned: true,
      },
    ));
  }

  const cropPlots = [
    { x: -47, z: -144, rotationY: 0.04 },
    { x: 43, z: -161, rotationY: -0.05 },
    { x: -43, z: -180, rotationY: 0.1 },
    { x: -40, z: -167, rotationY: -0.06 },
    { x: 42, z: -171, rotationY: 0.05 },
  ];
  for (const [index, plot] of cropPlots.entries()) {
    registrations.push(registerSceneObject(
      settle(
        createCropPlot(materials),
        plot.x,
        plot.z,
        plot.rotationY,
      ),
      {
        id: `${id}-crop-plot-${index + 1}`,
        parent: scene,
        blocksNavigation: false,
        groundOriginAligned: true,
      },
    ));
  }

  const toWorldSite = (x, z) => placement.toWorld({ x, z });
  const makeWorkSite = (x, z, faceX, faceZ) => {
    const target = toWorldSite(x, z);
    const facing = toWorldSite(faceX, faceZ);
    return {
      ...target,
      faceX: facing.x,
      faceZ: facing.z,
    };
  };
  const workSites = {
    farm: cropPlots.map((plot) => makeWorkSite(
      plot.x + Math.cos(plot.rotationY) * 3.35,
      plot.z - Math.sin(plot.rotationY) * 3.35,
      plot.x,
      plot.z,
    )),
    well: makeWorkSite(9.7, -166, 7.5, -166),
    sackPickup: makeWorkSite(29.45, -167, 31, -167),
    sackDelivery: makeWorkSite(27.5, -137, 31, -137),
  };

  const road = createVillageRoadSurface(getTerrainHeight, placement);
  const roadGeometry = new THREE.BufferGeometry();
  roadGeometry.setAttribute("position", new THREE.BufferAttribute(road.positions, 3));
  roadGeometry.setIndex(new THREE.BufferAttribute(road.indices, 1));
  roadGeometry.computeVertexNormals();
  const path = new THREE.Mesh(roadGeometry, materials.path);
  path.receiveShadow = true;
  path.position.set(0, road.minimumHeight, road.centerZ);
  registrations.push(registerSceneObject(path, {
    id: `${id}-road`,
    parent: scene,
    blocksNavigation: false,
    groundOriginAligned: true,
  }));

  return {
    registrations,
    workPoints: villageWorkPoints.map((point) => ({ ...point })),
    workSites,
    dispose: sackAssets.dispose,
  };
}
