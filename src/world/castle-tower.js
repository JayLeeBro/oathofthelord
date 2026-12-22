import * as THREE from "three";

export const CASTLE_TOWER_WIDTH = 8.2;
const GALLERY_HEIGHT = 3.6;
const ROOF_LIFT = GALLERY_HEIGHT - 2.25;
const WALKWAY_OPENING_HALF_WIDTH = 2;

function addMesh(group, geometry, material, position, collision = false) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.sceneCollision = collision;
  group.add(mesh);
  return mesh;
}

export function createCastleTower(root, x, z, materials, walkwayHeight) {
  const bodyHeight = walkwayHeight - 0.46;
  const galleryFloorY = walkwayHeight - 0.225;
  const roofBaseY = walkwayHeight + 2.65 + ROOF_LIFT;
  const tower = new THREE.Group();
  tower.position.set(x, 0, z);
  root.add(tower);

  addMesh(
    tower,
    new THREE.BoxGeometry(CASTLE_TOWER_WIDTH, bodyHeight, CASTLE_TOWER_WIDTH),
    materials.stone,
    [0, bodyHeight / 2, 0],
    true,
  );
  for (const side of [-1, 1]) {
    addMesh(
      tower,
      new THREE.BoxGeometry(CASTLE_TOWER_WIDTH + 0.35, 0.32, 0.42),
      materials.trim,
      [0, 2.35, side * (CASTLE_TOWER_WIDTH / 2 + 0.02)],
    );
    addMesh(
      tower,
      new THREE.BoxGeometry(CASTLE_TOWER_WIDTH + 0.35, 0.32, 0.42),
      materials.trim,
      [0, 5.7, side * (CASTLE_TOWER_WIDTH / 2 + 0.02)],
    );
    addMesh(
      tower,
      new THREE.BoxGeometry(0.42, 0.32, CASTLE_TOWER_WIDTH + 0.35),
      materials.trim,
      [side * (CASTLE_TOWER_WIDTH / 2 + 0.02), 2.35, 0],
    );
    addMesh(
      tower,
      new THREE.BoxGeometry(0.42, 0.32, CASTLE_TOWER_WIDTH + 0.35),
      materials.trim,
      [side * (CASTLE_TOWER_WIDTH / 2 + 0.02), 5.7, 0],
    );
  }

  const galleryFloor = addMesh(
    tower,
    new THREE.BoxGeometry(CASTLE_TOWER_WIDTH, 0.45, CASTLE_TOWER_WIDTH),
    materials.trim.clone(),
    [0, galleryFloorY, 0],
    true,
  );
  galleryFloor.material.polygonOffset = true;
  galleryFloor.material.polygonOffsetFactor = -3;
  galleryFloor.material.polygonOffsetUnits = -4;
  galleryFloor.userData.walkableSurface = true;

  const platformHalf = CASTLE_TOWER_WIDTH / 2;
  const parapetHeight = 0.9;
  const parapetThickness = 0.58;
  const addParapetSegments = (axis, side, hasOpening) => {
    const fixed =
      side * (platformHalf - parapetThickness / 2);
    const segmentHalfExtent = platformHalf - parapetThickness;
    const segments = hasOpening
      ? [
          [-segmentHalfExtent, -WALKWAY_OPENING_HALF_WIDTH],
          [WALKWAY_OPENING_HALF_WIDTH, segmentHalfExtent],
        ]
      : [[-segmentHalfExtent, segmentHalfExtent]];
    for (const [start, end] of segments) {
      const length = end - start;
      if (length <= 0) continue;
      const along = (start + end) / 2;
      const parapet = addMesh(
        tower,
        axis === "x"
          ? new THREE.BoxGeometry(
              length,
              parapetHeight,
              parapetThickness,
            )
          : new THREE.BoxGeometry(
              parapetThickness,
              parapetHeight,
              length,
            ),
        materials.stone,
        axis === "x"
          ? [along, walkwayHeight + parapetHeight / 2, fixed]
          : [fixed, walkwayHeight + parapetHeight / 2, along],
        true,
      );
      parapet.userData.blocksRangedLineOfSight = false;
    }
  };
  addParapetSegments("z", -Math.sign(x), true);
  addParapetSegments("z", Math.sign(x), false);
  addParapetSegments("x", -Math.sign(z), true);
  addParapetSegments("x", Math.sign(z), false);

  const pillarOffset = 3.75;
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      addMesh(
        tower,
        new THREE.BoxGeometry(0.72, GALLERY_HEIGHT, 0.72),
        materials.stone,
        [
          sideX * pillarOffset,
          walkwayHeight + GALLERY_HEIGHT / 2,
          sideZ * pillarOffset,
        ],
        true,
      );
    }
  }

  for (const side of [-1, 1]) {
    addMesh(
      tower,
      new THREE.BoxGeometry(8.3, 0.38, 0.62),
      materials.stone,
      [0, 8.65 + ROOF_LIFT, side * 4.05],
      false,
    );
    addMesh(
      tower,
      new THREE.BoxGeometry(0.62, 0.38, 8.3),
      materials.stone,
      [side * 4.05, 8.65 + ROOF_LIFT, 0],
      false,
    );
  }

  const roofBase = addMesh(
    tower,
    new THREE.BoxGeometry(10.2, 0.42, 10.2),
    materials.trim,
    [0, roofBaseY, 0],
    false,
  );
  roofBase.userData.rainOccluder = true;
  const roof = addMesh(
    tower,
    new THREE.ConeGeometry(7, 3.7, 4),
    materials.roof,
    [0, roofBaseY + 1.85, 0],
  );
  roof.rotation.y = Math.PI / 4;
  roof.userData.rainOccluder = true;

  return tower;
}
