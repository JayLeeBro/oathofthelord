import * as THREE from "three";

export function createRecruitmentStation() {
  const root = new THREE.Group();
  const chairZ = 1.10;
  const centerZ = (chairZ + 0.33 - 0.525) / 2;
  const wood = new THREE.MeshStandardMaterial({
    color: "#59432f",
    roughness: 0.92,
  });
  const darkWood = new THREE.MeshStandardMaterial({
    color: "#453326",
    roughness: 0.94,
  });

  function addBox(width, height, depth, x, y, z, material, collision = false) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      material,
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.sceneCollision = collision;
    root.add(mesh);
  }

  addBox(2.2, 0.14, 1.05, 0, 0.94, -centerZ, wood, true);
  const tableLegGeometry = new THREE.BoxGeometry(0.13, 0.87, 0.13);
  const tableLegs = new THREE.InstancedMesh(tableLegGeometry, darkWood, 4);
  const chairLegGeometry = new THREE.BoxGeometry(0.1, 0.57, 0.1);
  const chairLegs = new THREE.InstancedMesh(chairLegGeometry, darkWood, 4);
  const matrix = new THREE.Matrix4();
  let index = 0;
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      matrix.makeTranslation(x * 0.92, 0.435, z * 0.39 - centerZ);
      tableLegs.setMatrixAt(index, matrix);
      matrix.makeTranslation(x * 0.25, 0.285, chairZ + z * 0.25 - centerZ);
      chairLegs.setMatrixAt(index, matrix);
      index += 1;
    }
  }
  tableLegs.castShadow = true;
  chairLegs.castShadow = true;
  root.add(tableLegs, chairLegs);
  addBox(0.66, 0.12, 0.66, 0, 0.63, chairZ - centerZ, wood, true);
  addBox(0.66, 0.85, 0.1, 0, 1.075, chairZ + 0.28 - centerZ, darkWood, true);

  return {
    root,
    centerZ,
    chairZ: chairZ - centerZ,
    seatZ: 0.82 - centerZ,
    tableFrontZ: 0.525 - centerZ,
    tableTopY: 1.01,
    officerZ: 2.35 - centerZ,
    dispose() {
      root.removeFromParent();
      root.traverse((child) => child.geometry?.dispose());
      wood.dispose();
      darkWood.dispose();
    },
  };
}
