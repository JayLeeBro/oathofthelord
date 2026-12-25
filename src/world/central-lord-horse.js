import * as THREE from "three";

function addHorsePart(root, geometry, material, position, scale, rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

function createHorseHeadAndNeckGeometry() {
  const rings = [
    [-0.20, 0.03, 0.16, 0.18],
    [0.05, -0.03, 0.25, 0.30],
    [0.30, -0.14, 0.26, 0.30],
    [0.55, -0.30, 0.25, 0.30],
    [0.80, -0.43, 0.25, 0.31],
    [0.95, -0.54, 0.22, 0.33],
    [1.10, -0.51, 0.15, 0.24],
  ];
  const segments = 16;
  const positions = [];
  const indices = [];
  for (const [y, centerZ, radiusX, radiusZ] of rings) {
    for (let segment = 0; segment < segments; segment += 1) {
      const angle = segment * Math.PI * 2 / segments;
      positions.push(Math.cos(angle) * radiusX, y, centerZ + Math.sin(angle) * radiusZ);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    for (let segment = 0; segment < segments; segment += 1) {
      const next = (segment + 1) % segments;
      const lower = ring * segments + segment;
      const lowerNext = ring * segments + next;
      const upper = (ring + 1) * segments + segment;
      const upperNext = (ring + 1) * segments + next;
      indices.push(lower, upper, lowerNext, lowerNext, upper, upperNext);
    }
  }
  const bottom = positions.length / 3;
  positions.push(0, -0.28, 0.05);
  const top = positions.length / 3;
  positions.push(0, 1.18, -0.5);
  const lastRing = (rings.length - 1) * segments;
  for (let segment = 0; segment < segments; segment += 1) {
    const next = (segment + 1) % segments;
    indices.push(bottom, segment, next, top, lastRing + next, lastRing + segment);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createCentralLordHorse() {
  const root = new THREE.Group();
  root.name = "central-lord-horse";
  const coat = new THREE.MeshStandardMaterial({ color: "#68472f", roughness: 0.92 });
  const darkCoat = new THREE.MeshStandardMaterial({ color: "#36271e", roughness: 0.96 });
  const leather = new THREE.MeshStandardMaterial({ color: "#3d2a20", roughness: 0.9 });
  const reinLeather = new THREE.MeshStandardMaterial({ color: "#a0825b", roughness: 0.94 });
  const wool = new THREE.MeshStandardMaterial({ color: "#6b3030", roughness: 0.98 });

  const body = addHorsePart(root, new THREE.SphereGeometry(0.58, 12, 8), coat, [0, 1.22, 0], [0.74, 0.78, 1.65]);
  body.name = "horse-body";
  const headAndNeck = new THREE.Group();
  headAndNeck.name = "horse-head-and-neck";
  headAndNeck.position.set(0, 1.05, -0.65);
  root.add(headAndNeck);
  const neck = addHorsePart(
    headAndNeck,
    createHorseHeadAndNeckGeometry(),
    coat,
    [0, 0, 0],
    [1, 1, 1],
  );
  neck.name = "horse-neck";
  const muzzle = addHorsePart(headAndNeck, new THREE.SphereGeometry(0.17, 8, 6), darkCoat, [0, 0.78, -0.78], [0.9, 0.72, 0.94]);
  muzzle.name = "horse-muzzle";
  const noseband = addHorsePart(
    headAndNeck,
    new THREE.TorusGeometry(0.17, 0.015, 4, 10),
    reinLeather,
    [0, 0.78, -0.8],
    [0.98, 0.8, 1],
  );
  noseband.name = "horse-bridle-noseband";

  const reinAxis = new THREE.Vector3(0, 1, 0);
  const reinDirection = new THREE.Vector3();
  const reinTransform = new THREE.Object3D();
  function setStrap(mesh, index, ax, ay, az, bx, by, bz) {
    reinDirection.set(bx - ax, by - ay, bz - az);
    const length = reinDirection.length();
    reinTransform.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    reinTransform.scale.set(1, length, 1);
    reinTransform.quaternion.setFromUnitVectors(reinAxis, reinDirection.multiplyScalar(1 / length));
    reinTransform.updateMatrix();
    mesh.setMatrixAt(index, reinTransform.matrix);
  }
  const reins = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.012, 0.012, 1, 5),
    reinLeather,
    6,
  );
  reins.name = "horse-reins";
  reins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  reins.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, -0.5), 2);
  root.add(reins);
  function updateReins(held, torch, handBob, singleHandReins) {
    const angle = headAndNeck.rotation.x;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const startY = 1.05 + cosine * 0.78 + sine * 0.8;
    const startZ = -0.65 + sine * 0.78 - cosine * 0.8;
    const cheekY = 1.05 + cosine * 0.86 + sine * 0.52;
    const cheekZ = -0.65 + sine * 0.86 - cosine * 0.52;
    for (let side = 0; side < 2; side += 1) {
      const startX = side === 0 ? -0.1666 : 0.1666;
      const guideX = side === 0 ? -0.29 : 0.29;
      const endX = held
        ? (singleHandReins ? -0.23 : side === 0 && !torch ? -0.23 : 0.23)
        : (side === 0 ? -0.23 : 0.23);
      const endY = held ? 1.95 + handBob : 1.75;
      const endZ = held ? -0.43 : 0.05;
      setStrap(reins, side * 3, startX, startY, startZ, guideX, cheekY, cheekZ);
      setStrap(reins, side * 3 + 1, guideX, cheekY, cheekZ, guideX, 1.87, -0.83);
      setStrap(reins, side * 3 + 2, guideX, 1.87, -0.83, endX, endY, endZ);
    }
    reins.instanceMatrix.needsUpdate = true;
  }
  updateReins(false, false, 0);

  for (const side of [-1, 1]) {
    addHorsePart(
      headAndNeck,
      new THREE.ConeGeometry(0.08, 0.26, 5),
      coat,
      [side * 0.14, 1.17, -0.52],
      [0.78, 1, 0.78],
      [0.12, 0, side * -0.2],
    );
    addHorsePart(headAndNeck, new THREE.SphereGeometry(0.035, 6, 5), leather, [side * 0.22, 0.95, -0.66], [1, 1, 0.65]);
  }
  const maneShape = new THREE.Shape();
  maneShape.moveTo(0.38, 1);
  maneShape.lineTo(0.29, 1.07);
  maneShape.lineTo(0, 0.83);
  maneShape.lineTo(-0.23, 0.48);
  maneShape.lineTo(0.04, 0.5);
  maneShape.lineTo(0.17, 0.8);
  maneShape.closePath();
  const maneGeometry = new THREE.ExtrudeGeometry(maneShape, { depth: 0.24, bevelEnabled: false });
  maneGeometry.rotateY(Math.PI / 2);
  maneGeometry.translate(-0.12, 0, 0);
  const mane = addHorsePart(headAndNeck, maneGeometry, darkCoat, [0, 0, 0], [1, 1, 1]);
  mane.name = "horse-mane";
  addHorsePart(
    root,
    new THREE.CapsuleGeometry(0.075, 0.82, 2, 6),
    darkCoat,
    [0, 0.95, 0.86],
    [0.72, 1, 0.72],
    [-0.3, 0, 0],
  );

  const legPivots = [];
  for (const x of [-0.25, 0.25]) {
    for (const z of [-0.62, 0.62]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 1.12, z);
      root.add(pivot);
      legPivots.push(pivot);
      const leg = addHorsePart(
        pivot,
        new THREE.CapsuleGeometry(0.12, 0.88, 2, 6),
        coat,
        [0, -0.56, 0],
        [0.84, 1, 0.9],
      );
      leg.name = "horse-leg";
      addHorsePart(
        pivot,
        new THREE.BoxGeometry(0.22, 0.16, 0.28),
        leather,
        [0, -1.04, -0.015],
        [1, 1, 1],
      );
    }
  }

  const blanket = addHorsePart(root, new THREE.BoxGeometry(0.8, 0.12, 1.1), wool, [0, 1.6, 0.05], [1, 1, 1]);
  blanket.name = "horse-saddle-blanket";
  addHorsePart(root, new THREE.SphereGeometry(0.38, 10, 6), leather, [0, 1.73, 0.02], [0.92, 0.48, 0.86]);
  for (const side of [-1, 1]) {
    addHorsePart(
      root,
      new THREE.CylinderGeometry(0.025, 0.035, 0.68, 6),
      leather,
      [side * 0.32, 1.39, 0.05],
      [1, 1, 1],
      [0, 0, side * -0.1],
    );
  }

  return {
    root,
    fall(progress, groundY) {
      const angle = Math.min(1, Math.max(0, progress)) * Math.PI / 2;
      root.rotation.z = angle;
      root.position.y = groundY + Math.sin(angle) * 0.55;
    },
    update(
      nowSeconds,
      moving = false,
      fast = false,
      reinsHeld = false,
      torch = false,
      handBob = 0,
      singleHandReins = false,
    ) {
      const breathing = Math.sin(nowSeconds * 1.5);
      body.scale.x = 0.74 * (1 + breathing * 0.012);
      body.scale.y = 0.78 * (1 + breathing * 0.012);
      const gait = moving ? Math.sin(nowSeconds * (fast ? 12 : 8)) : 0;
      headAndNeck.rotation.x = breathing * 0.015 + gait * (fast ? 0.065 : 0.05);
      updateReins(reinsHeld, torch, handBob, singleHandReins);
      const stride = gait * 0.42;
      legPivots[0].rotation.x = stride;
      legPivots[1].rotation.x = -stride;
      legPivots[2].rotation.x = stride;
      legPivots[3].rotation.x = -stride;
    },
    dispose() {
      root.removeFromParent();
      root.traverse((child) => {
        if (child.isInstancedMesh) child.dispose();
        child.geometry?.dispose();
      });
      for (const material of [coat, darkCoat, leather, reinLeather, wool]) {
        material.dispose();
      }
    },
  };
}
