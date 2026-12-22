import * as THREE from "three";

export function getLadderTorchPlacement(ladder, wallTopY, towerRadiusAt, wallThickness) {
  const { tower } = ladder;
  const angle = Math.atan2(ladder.baseX - tower.x, ladder.baseZ - tower.z) + 0.5;
  const y = wallTopY + 1.65;
  const radius = towerRadiusAt(y) - wallThickness - 0.02;
  return {
    x: tower.x + Math.sin(angle) * radius,
    y,
    z: tower.z + Math.cos(angle) * radius,
    rotationY: angle,
  };
}

export function createTowerTorchLightPool(root, positions) {
  const lights = [];
  const selected = new Int16Array(Math.min(3, positions.length));
  selected.fill(-1);
  for (let index = 0; index < selected.length; index += 1) {
    const light = new THREE.PointLight("#ffb35f", 0, 38 * 0.9);
    root.add(light);
    lights.push(light);
  }

  function selectNearest(cameraPosition) {
    selected.fill(-1);
    for (let index = 0; index < lights.length; index += 1) {
      let nearest = -1;
      let nearestDistance = Infinity;
      for (let candidate = 0; candidate < positions.length; candidate += 1) {
        let alreadySelected = false;
        for (let previous = 0; previous < index; previous += 1) {
          if (selected[previous] === candidate) {
            alreadySelected = true;
            break;
          }
        }
        if (alreadySelected) continue;
        const position = positions[candidate];
        const dx = cameraPosition.x - position.x;
        const dy = cameraPosition.y - position.y;
        const dz = cameraPosition.z - position.z;
        const distance = dx * dx + dy * dy + dz * dz;
        if (distance < nearestDistance) {
          nearest = candidate;
          nearestDistance = distance;
        }
      }
      selected[index] = nearest;
      if (nearest !== -1) lights[index].position.copy(positions[nearest]);
    }
  }

  function update(nowSeconds, nightStrength, torchIgnition) {
    for (let index = 0; index < lights.length; index += 1) {
      const sourceIndex = selected[index];
      if (sourceIndex < 0) {
        lights[index].intensity = 0;
        continue;
      }
      const flicker =
        0.92 +
        Math.sin(nowSeconds * 15 + sourceIndex * 1.37) * 0.08 +
        Math.sin(nowSeconds * 23 + sourceIndex * 0.71) * 0.04;
      lights[index].intensity = (4.5 + nightStrength * 10) * flicker * torchIgnition;
    }
  }

  return { selectNearest, update };
}

export function createCentralTowerLadderTorches({
  ladders,
  wallTopY,
  towerRadiusAt,
  wallThickness,
  metalMaterial,
}) {
  const root = new THREE.Group();
  const flameMaterial = new THREE.MeshBasicMaterial({
    color: "#ff9b4a",
    toneMapped: false,
  });
  const geometries = [
    new THREE.BoxGeometry(0.24, 0.62, 0.12),
    new THREE.CylinderGeometry(0.045, 0.045, 0.4, 7),
    new THREE.CylinderGeometry(0.055, 0.07, 0.58, 7),
    new THREE.CylinderGeometry(0.19, 0.1, 0.12, 10, 1, false),
    new THREE.ConeGeometry(0.16, 0.58, 7),
  ];
  const parts = [
    { y: -0.1, z: 0.02, rotationX: 0 },
    { y: 0.02, z: -0.18, rotationX: Math.PI / 2 },
    { y: 0, z: -0.22, rotationX: -0.28 },
    { y: 0.31, z: -0.3, rotationX: 0 },
  ];
  const instances = parts.map((_, index) => {
    const mesh = new THREE.InstancedMesh(geometries[index], metalMaterial, ladders.length);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  });
  const mount = new THREE.Object3D();
  const part = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const flames = [];
  const lightPositions = [];
  for (let index = 0; index < ladders.length; index += 1) {
    const placement = getLadderTorchPlacement(
      ladders[index], wallTopY, towerRadiusAt, wallThickness,
    );
    mount.position.set(placement.x, placement.y, placement.z);
    mount.rotation.y = placement.rotationY;
    mount.scale.setScalar(0.9);
    mount.updateMatrix();
    for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
      const settings = parts[partIndex];
      part.position.set(0, settings.y, settings.z);
      part.rotation.set(settings.rotationX, 0, 0);
      part.updateMatrix();
      matrix.multiplyMatrices(mount.matrix, part.matrix);
      instances[partIndex].setMatrixAt(index, matrix);
    }

    const flameMount = new THREE.Group();
    flameMount.position.copy(mount.position);
    flameMount.rotation.y = placement.rotationY;
    flameMount.scale.setScalar(0.9);
    const flame = new THREE.Mesh(geometries[4], flameMaterial);
    flame.position.set(0, 0.66, -0.3);
    flame.userData.baseY = flame.position.y;
    flame.userData.phase = index * 1.37;
    flameMount.add(flame);
    root.add(flameMount);
    flames.push(flame);
    lightPositions.push({
      x: placement.x - Math.sin(placement.rotationY) * 0.27,
      y: placement.y + 0.594,
      z: placement.z - Math.cos(placement.rotationY) * 0.27,
    });
  }
  for (const mesh of instances) mesh.instanceMatrix.needsUpdate = true;
  const lightPool = createTowerTorchLightPool(root, lightPositions);

  return {
    root,
    flames,
    lightPool,
    dispose() {
      for (const mesh of instances) mesh.dispose();
      for (const geometry of geometries) geometry.dispose();
      flameMaterial.dispose();
    },
  };
}
