import * as THREE from "three";

export const OUTLYING_CASTLE_CAMPFIRE_LAYOUT = Object.freeze({
  x: -20.5,
  z: -21.5,
});

function addCollisionMesh(group, geometry, material, position, rotationY = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.y = rotationY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.sceneCollision = true;
  group.add(mesh);
  return mesh;
}

function addBench(group, material, x, z, rotationY) {
  const length = 2.5;
  addCollisionMesh(
    group,
    new THREE.BoxGeometry(length, 0.18, 0.58),
    material,
    [x, 0.58, z],
    rotationY,
  );
  for (const side of [-1, 1]) {
    const localX = side * (length / 2 - 0.25);
    addCollisionMesh(
      group,
      new THREE.BoxGeometry(0.15, 0.58, 0.15),
      material,
      [
        x + Math.cos(rotationY) * localX,
        0.29,
        z + Math.sin(rotationY) * localX,
      ],
      rotationY,
    );
  }
}

function addChair(group, material, x, z, rotationY) {
  addCollisionMesh(
    group,
    new THREE.BoxGeometry(0.76, 0.18, 0.66),
    material,
    [x, 0.58, z],
    rotationY,
  );
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      const localX = sideX * 0.27;
      const localZ = sideZ * 0.22;
      addCollisionMesh(
        group,
        new THREE.BoxGeometry(0.13, 0.58, 0.13),
        material,
        [
          x + Math.cos(rotationY) * localX - Math.sin(rotationY) * localZ,
          0.29,
          z + Math.sin(rotationY) * localX + Math.cos(rotationY) * localZ,
        ],
        rotationY,
      );
    }
  }
}

export function createOutlyingCastleCampfireArea() {
  const root = new THREE.Group();
  root.name = "outlying-castle-campfire";

  const stoneMaterial = new THREE.MeshStandardMaterial({
    color: "#6c6659",
    roughness: 1,
  });
  const logMaterial = new THREE.MeshStandardMaterial({
    color: "#3d2718",
    roughness: 1,
  });
  const furnitureMaterial = new THREE.MeshStandardMaterial({
    color: "#5a3c26",
    roughness: 0.94,
  });

  const fireRadius = 1.15;
  for (let index = 0; index < 12; index += 1) {
    const angle = (index / 12) * Math.PI * 2;
    const stone = addCollisionMesh(
      root,
      new THREE.DodecahedronGeometry(0.3 + (index % 3) * 0.025, 0),
      stoneMaterial,
      [
        Math.cos(angle) * fireRadius,
        0.25,
        Math.sin(angle) * fireRadius,
      ],
      angle,
    );
    stone.name = "campfire-stone";
    stone.userData.sceneCollision = false;
    stone.scale.y = 0.62;
    stone.rotation.x = (index % 2) * 0.14;
  }
  for (const rotationY of [Math.PI / 4, -Math.PI / 4]) {
    const log = addCollisionMesh(
      root,
      new THREE.CylinderGeometry(0.11, 0.16, 1.35, 8),
      logMaterial,
      [0, 0.25, 0],
      rotationY,
    );
    log.rotation.z = Math.PI / 2;
  }

  const flameMaterials = [
    new THREE.MeshBasicMaterial({
      color: "#ffcf55",
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    }),
    new THREE.MeshBasicMaterial({
      color: "#ff722e",
      transparent: true,
      opacity: 0.82,
      toneMapped: false,
    }),
    new THREE.MeshBasicMaterial({
      color: "#fff2ad",
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    }),
  ];
  const flames = [];
  for (let index = 0; index < 5; index += 1) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.21 - index * 0.022, 0.68 + (index % 2) * 0.14, 7),
      flameMaterials[index % flameMaterials.length],
    );
    flame.position.set(
      Math.sin(index * 2.1) * 0.24,
      0.62 + (index % 2) * 0.1,
      Math.cos(index * 1.7) * 0.22,
    );
    flame.userData.baseScaleX = 1 - index * 0.06;
    flame.userData.baseScaleY = 0.9 + index * 0.05;
    flame.userData.baseY = flame.position.y;
    flame.userData.phase = index * 1.37;
    root.add(flame);
    flames.push(flame);
  }

  const light = new THREE.PointLight("#ff8a38", 6.5, 40, 1.7);
  light.position.set(0, 1.05, 0);
  root.add(light);

  addBench(root, furnitureMaterial, 0, 3.05, Math.PI);
  addBench(root, furnitureMaterial, 0, -3.05, 0);
  addChair(root, furnitureMaterial, 2.9, 0, Math.PI / 2);
  addChair(root, furnitureMaterial, -2.9, 0, -Math.PI / 2);

  function updateVisuals(nowSeconds, daylight, nightStrength) {
    for (const flame of flames) {
      const flicker = Math.sin(nowSeconds * 13 + flame.userData.phase);
      flame.scale.set(
        flame.userData.baseScaleX * (1 + flicker * 0.08),
        flame.userData.baseScaleY * (1 - flicker * 0.12),
        flame.userData.baseScaleX * (1 + flicker * 0.06),
      );
      flame.position.y =
        flame.userData.baseY +
        Math.sin(nowSeconds * 8 + flame.userData.phase) * 0.035;
    }
    light.intensity =
      6.5 +
      daylight * 0.8 +
      nightStrength * 14 +
      Math.sin(nowSeconds * 15) * (0.7 + nightStrength * 0.4);
  }

  return { root, updateVisuals };
}
