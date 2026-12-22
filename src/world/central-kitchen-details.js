import * as THREE from "three";
import {
  createPlasterTexture,
  createRoofTexture,
  createStoneTexture,
} from "./village-cottage-details.js";

export function createCentralKitchenDetails({
  width, depth, wallHeight, wallThickness, doorWidth, roofRise,
  plasterMaterial, roofMaterial, stoneMaterial, timberMaterial,
}) {
  const root = new THREE.Group();
  const textures = [createPlasterTexture(), createRoofTexture(), createStoneTexture()];
  [plasterMaterial.map, roofMaterial.map, stoneMaterial.map] = textures;

  const darkWood = new THREE.MeshStandardMaterial({
    color: "#33251b",
    roughness: 1,
  });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const timber = [];
  const stone = [];
  const shutters = [];
  const add = (list, x, y, z, sx, sy, sz, rx = 0, rz = 0) => {
    list.push([x, y, z, sx, sy, sz, rx, rz]);
  };
  const frontZ = depth / 2 + wallThickness / 2 + 0.035;
  const sideX = width / 2 + wallThickness / 2 + 0.035;
  const halfWallLength = (width - doorWidth) / 2;

  for (const side of [-1, 1]) {
    const z = side * frontZ;
    for (const end of [-1, 1]) {
      const x = end * (doorWidth / 2 + halfWallLength / 2);
      add(stone, x, 0.32, z, halfWallLength - 0.08, 0.64, 0.06);
      add(timber, end * (width / 2 - 0.18), 1.98, z, 0.18, 3.42, 0.07);
      const braceLength = Math.hypot(width / 2 - 0.35, roofRise - 0.12);
      add(timber, end * (width / 4 - 0.08), wallHeight + roofRise / 2 - 0.02,
        z, braceLength, 0.15, 0.07, 0, -end * Math.atan2(roofRise - 0.12, width / 2 - 0.35));
    }
    add(timber, 0, wallHeight + roofRise / 2 - 0.08, z, 0.16, roofRise - 0.22, 0.07);
    if (side < 0) {
      add(timber, 0, 0.7, z, width - 0.25, 0.16, 0.07);
      add(timber, 0, 1.98, z, 0.16, 2.45, 0.07);
    }
  }

  for (const side of [-1, 1]) {
    const x = side * sideX;
    add(stone, x, 0.32, 0, 0.06, 0.64, depth - 0.1);
    add(timber, x, 0.72, 0, 0.07, 0.16, depth - 0.15);
    add(timber, x, 3.35, 0, 0.07, 0.18, depth - 0.15);
    for (const end of [-1, 1]) {
      add(timber, x, 1.99, end * (depth / 2 - 0.2), 0.07, 3.3, 0.18);
      add(timber, x, 1.99, end * 2.55, 0.07, 2.45, 0.14, end * 0.37);
      add(shutters, x, 2.15, end * 0.9, 0.065, 0.86, 0.72);
      add(timber, x + side * 0.015, 2.15, end * 0.9, 0.07, 0.08, 0.72);
    }
  }

  function addInstances(material, pieces) {
    const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
    const transform = new THREE.Object3D();
    for (let index = 0; index < pieces.length; index += 1) {
      const [x, y, z, sx, sy, sz, rx, rz] = pieces[index];
      transform.position.set(x, y, z);
      transform.rotation.set(rx, 0, rz);
      transform.scale.set(sx, sy, sz);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.userData.sceneCollision = false;
    root.add(mesh);
    return mesh;
  }

  const meshes = [
    addInstances(timberMaterial, timber),
    addInstances(stoneMaterial, stone),
    addInstances(darkWood, shutters),
  ];
  return {
    root,
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      geometry.dispose();
      darkWood.dispose();
      for (const texture of textures) texture.dispose();
    },
  };
}
