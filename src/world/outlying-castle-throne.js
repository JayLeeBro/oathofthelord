import * as THREE from "three";

function addThronePart(root, geometry, material, x, y, z) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  part.castShadow = true;
  part.receiveShadow = true;
  root.add(part);
  return part;
}

export function createOutlyingCastleThrone({
  woodMaterial,
  baseMaterial,
}) {
  const root = new THREE.Group();
  root.name = "outlying-castle-throne";

  addThronePart(
    root,
    new THREE.BoxGeometry(1.45, 0.35, 1.1),
    woodMaterial,
    0,
    0.9,
    0,
  );
  addThronePart(
    root,
    new THREE.BoxGeometry(1.55, 2.3, 0.25),
    woodMaterial,
    0,
    1.85,
    0.4,
  );

  for (const side of [-1, 1]) {
    for (const depth of [-1, 1]) {
      addThronePart(
        root,
        new THREE.BoxGeometry(0.22, 0.92, 0.22),
        woodMaterial,
        side * 0.52,
        0.47,
        depth * 0.35,
      );
    }
    addThronePart(
      root,
      new THREE.BoxGeometry(0.18, 0.9, 0.18),
      woodMaterial,
      side * 0.68,
      0.92,
      0.05,
    );
    addThronePart(
      root,
      new THREE.BoxGeometry(0.24, 0.18, 1.08),
      woodMaterial,
      side * 0.68,
      1.38,
      0.03,
    );
  }

  for (const depth of [-0.35, 0.35]) {
    addThronePart(
      root,
      new THREE.BoxGeometry(1.18, 0.16, 0.16),
      woodMaterial,
      0,
      0.3,
      depth,
    );
  }
  addThronePart(
    root,
    new THREE.BoxGeometry(2.05, 0.22, 1.75),
    baseMaterial,
    0,
    0.11,
    0,
  );
  return root;
}
