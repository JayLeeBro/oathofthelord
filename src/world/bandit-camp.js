import * as THREE from "three";
import { BANDIT_CAMP_BENCHES } from "../core/bandit-camp-layout.js";

export function createBanditCamp(location, getTerrainHeight) {
  const root = new THREE.Group();
  root.name = "bandit-camp";
  const items = [];
  for (let index = 0; index < 10; index += 1) {
    const angle = index * Math.PI * 2 / 10;
    items.push({
      kind: "stone",
      x: Math.cos(angle) * 0.95,
      z: Math.sin(angle) * 0.95,
      rotation: angle,
      sx: 0.32 + index % 3 * 0.03,
      sy: 0.22,
      sz: 0.27,
    });
  }
  for (const [x, z, rotation, sx, sy, sz] of [
    [0, 0, 0.65, 1.3, 0.24, 0.25],
    [0, 0, -0.65, 1.3, 0.24, 0.25],
    [-0.9, 0, 0, 0.1, 1.15, 0.1],
    [0.9, 0, 0, 0.1, 1.15, 0.1],
  ]) {
    items.push({ kind: "wood", x, z, rotation, sx, sy, sz });
  }
  items.push({ kind: "wood", x: 0, z: 0, rotation: 0, sx: 2.2, sy: 0.08, sz: 0.08, yOffset: 1.04 });
  for (const bench of BANDIT_CAMP_BENCHES) {
    items.push({ kind: "wood", x: bench.x, z: bench.z, rotation: bench.rotation, sx: 2.4, sy: 0.42, sz: 0.55 });
  }
  const tents = [
    { kind: "tent", x: 0, z: 7, rotation: 0 },
    { kind: "tent", x: 7, z: 0, rotation: Math.PI / 2 },
  ];
  items.push(...tents);

  let bottom = Infinity;
  for (const item of items) {
    item.ground = getTerrainHeight(location.x + item.x, location.z + item.z);
    if (!Number.isFinite(item.ground)) {
      throw new Error("Bandit camp terrain height must be finite.");
    }
    bottom = Math.min(bottom, item.ground);
  }
  root.position.set(location.x, bottom, location.z);

  const stoneGeometry = new THREE.DodecahedronGeometry(1, 0);
  stoneGeometry.computeBoundingBox();
  stoneGeometry.translate(0, -stoneGeometry.boundingBox.min.y, 0);
  const woodGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const flameGeometry = new THREE.ConeGeometry(1, 1, 5).translate(0, 0.5, 0);
  const geometries = { stone: stoneGeometry, wood: woodGeometry, flame: flameGeometry };
  const materials = {
    stone: new THREE.MeshStandardMaterial({ color: "#6c6659", roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ color: "#503626", roughness: 1 }),
    flame: new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
  };
  const transform = new THREE.Object3D();
  for (const kind of ["stone", "wood", "flame"]) {
    const matching = items.filter((item) => item.kind === kind);
    const mesh = new THREE.InstancedMesh(geometries[kind], materials[kind], kind === "flame" ? 5 : matching.length);
    mesh.userData.sceneCollision = kind === "wood";
    mesh.receiveShadow = kind !== "flame";
    for (let index = 0; index < matching.length; index += 1) {
      const item = matching[index];
      transform.position.set(item.x, item.ground - bottom + (item.yOffset ?? 0), item.z);
      transform.rotation.set(0, item.rotation, 0);
      transform.scale.set(item.sx, item.sy, item.sz);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    root.add(mesh);
    if (kind === "flame") {
      const colors = ["#ffcf55", "#ff722e", "#fff2ad"];
      for (let index = 0; index < 5; index += 1) {
        mesh.setColorAt(index, new THREE.Color(colors[index % colors.length]));
      }
      root.userData.banditFire = { mesh, transform: new THREE.Object3D(), y: getTerrainHeight(location.x, location.z) - bottom };
      updateBanditCampFire(root, 0);
      mesh.computeBoundingSphere();
    }
  }
  const tentGeometry = new THREE.BufferGeometry();
  tentGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -1.4, 0, -1.7, 0, 2, -1.7, -1.4, 0, 1.7,
    -1.4, 0, 1.7, 0, 2, -1.7, 0, 2, 1.7,
    1.4, 0, -1.7, 1.4, 0, 1.7, 0, 2, -1.7,
    1.4, 0, 1.7, 0, 2, 1.7, 0, 2, -1.7,
    -1.4, 0, 1.7, 0, 2, 1.7, 1.4, 0, 1.7,
    -1.4, 0, -1.7, -0.5, 0, -1.7, 0, 2, -1.7,
    0.5, 0, -1.7, 1.4, 0, -1.7, 0, 2, -1.7,
  ], 3));
  tentGeometry.computeVertexNormals();
  const tentMaterial = new THREE.MeshStandardMaterial({
    color: "#85745a", roughness: 1, side: THREE.DoubleSide,
  });
  for (let index = 0; index < tents.length; index += 1) {
    const tent = tents[index];
    const tentMesh = new THREE.Mesh(tentGeometry, tentMaterial);
    tentMesh.name = `bandit-camp-tent-${index}`;
    tentMesh.position.set(tent.x, tent.ground - bottom, tent.z);
    tentMesh.rotation.y = tent.rotation;
    tentMesh.userData.sceneCollision = true;
    tentMesh.userData.rainOccluder = true;
    tentMesh.castShadow = true;
    tentMesh.receiveShadow = true;
    root.add(tentMesh);
  }
  const roast = new THREE.Mesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: "#834726", roughness: 0.92 }),
  );
  roast.name = "bandit-camp-roast";
  roast.position.set(0, root.userData.banditFire.y + 1.08, 0);
  roast.scale.set(0.64, 0.34, 0.37);
  roast.userData.sceneCollision = false;
  root.add(roast);
  return root;
}

export function updateBanditCampFire(root, nowSeconds) {
  const { mesh, transform, y } = root.userData.banditFire;
  for (let index = 0; index < 5; index += 1) {
    const phase = index * 1.37;
    const flicker = Math.sin(nowSeconds * 13 + phase);
    const width = (0.21 - index * 0.022) * (1 - index * 0.06);
    const height = (0.68 + (index % 2) * 0.14) * (0.9 + index * 0.05);
    transform.position.set(
      Math.sin(index * 2.1) * 0.24,
      y + 0.28 + Math.sin(nowSeconds * 8 + phase) * 0.035,
      Math.cos(index * 1.7) * 0.22,
    );
    transform.rotation.set(0, 0, 0);
    transform.scale.set(width * (1 + flicker * 0.08), height * (1 - flicker * 0.12), width * (1 + flicker * 0.06));
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export function disposeBanditCamp(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse((object) => {
    if (!object.isMesh) return;
    if (object.geometry) geometries.add(object.geometry);
    if (Array.isArray(object.material)) {
      for (const material of object.material) materials.add(material);
    } else if (object.material) {
      materials.add(object.material);
    }
    if (object.isInstancedMesh) object.dispose();
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}
