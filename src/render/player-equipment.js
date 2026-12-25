import * as THREE from "three";

export function setPlayerArmPartsVisible(playerArmParts, visible) {
  for (const part of playerArmParts) part.visible = visible;
}

export function createPlayerEquipmentVisuals(player, playerArms, camera, scene, soldierCrossbow, playerSword = null, soldierBow = null) {
  const wood = new THREE.MeshStandardMaterial({ color: "#59402b", roughness: 0.92 });
  const iron = new THREE.MeshStandardMaterial({
    color: "#343433",
    metalness: 0.55,
    roughness: 0.75,
  });
  const flameMaterial = new THREE.MeshBasicMaterial({ color: "#f7a43c" });
  const armDown = new THREE.Vector3(0, -1, 0);
  const armDirection = new THREE.Vector3();
  const torchArmOffsetScale = 0.59 / Math.hypot(0.11, 0.02, 0.22);

  const crossbow = new THREE.Group();
  function addCrossbowPart(name, x, y, z, rotationX = 0, scaleZ = 1) {
    const source = soldierCrossbow[name];
    const part = new THREE.Mesh(source.geometry, source.material);
    part.position.set(x, y, z);
    part.rotation.x = rotationX;
    part.scale.z = scaleZ;
    crossbow.add(part);
  }
  addCrossbowPart("stock", 0, 0, 0, 0, 1.15);
  addCrossbowPart("limbs", 0, 0.01, -0.15);
  addCrossbowPart("string", 0, 0.01, -0.15);
  addCrossbowPart("grip", 0, -0.14, 0.11);
  addCrossbowPart("trigger", 0.08, -0.14, 0.02);
  addCrossbowPart("stirrup", 0, 0.01, -0.2);
  addCrossbowPart("bolt", 0, 0.09, -0.06, 0, 0.84);
  addCrossbowPart("boltTip", 0, 0.09, -0.34, -Math.PI / 2);
  crossbow.position.set(-0.05, 1.44, -0.5);
  player.add(crossbow);

  let bow = null;
  let viewBow = null;
  if (soldierBow) {
    bow = new THREE.Group();
    for (const [name, y, z, rotationX, scaleY] of [
      ["bow", 0, 0, 0, 1],
      ["stringUpper", 0.24, 0, 0, 0.48],
      ["stringLower", -0.24, 0, 0, 0.48],
      ["arrow", 0, -0.27, 0, 1],
      ["arrowTip", 0, -0.57, -Math.PI / 2, 1],
    ]) {
      const source = soldierBow[name];
      const part = new THREE.Mesh(source.geometry, source.material);
      part.position.set(0, y, z);
      part.rotation.x = rotationX;
      part.scale.y = scaleY;
      bow.add(part);
    }
    bow.position.set(-0.05, 1.3, -0.56);
    bow.visible = false;
    player.add(bow);
    viewBow = bow.clone(true);
    viewBow.position.set(0.25, -0.25, -0.9);
    viewBow.visible = false;
    camera.add(viewBow);
  }

  const torch = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.72, 6), wood);
  torch.add(handle);
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.065, 0.17, 7), iron);
  basket.position.y = 0.38;
  torch.add(basket);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 7), flameMaterial);
  flame.position.y = 0.63;
  torch.add(flame);
  torch.position.set(0, -0.55, -0.04);
  playerArms[0].add(torch);

  const viewCrossbow = crossbow.clone(true);
  viewCrossbow.position.set(0, -0.28, -0.85);
  viewCrossbow.rotation.set(0, 0, 0);
  const viewTorch = torch.clone(true);
  viewTorch.position.set(-0.36, -0.3, -0.85);
  viewTorch.rotation.set(0, 0, -0.18);
  viewTorch.scale.set(0.7, 0.7, 0.7);
  const viewWood = wood.clone();
  const viewIron = iron.clone();
  const viewFlameMaterial = flameMaterial.clone();
  for (const material of [viewWood, viewIron, viewFlameMaterial]) {
    material.depthTest = false;
    material.depthWrite = false;
  }
  viewTorch.children[0].material = viewWood;
  viewTorch.children[1].material = viewIron;
  viewTorch.children[2].material = viewFlameMaterial;
  viewTorch.traverse((child) => { child.renderOrder = 1000; });
  camera.add(viewCrossbow, viewTorch);
  scene.add(camera);
  const viewFlame = viewTorch.children[2];
  const viewSwordMaterials = [];
  const viewGuardSword = playerSword?.clone(true) ?? null;
  if (viewGuardSword) {
    viewGuardSword.traverse((child) => {
      if (!child.isMesh) return;
      child.material = child.material.clone();
      child.material.depthTest = false;
      child.material.depthWrite = false;
      child.renderOrder = 1000;
      viewSwordMaterials.push(child.material);
    });
    viewGuardSword.position.set(0.26, -0.5, -0.8);
    viewGuardSword.rotation.set(0.15, 0, 0.8);
    viewGuardSword.scale.set(0.7, 0.7, 0.7);
    viewGuardSword.visible = false;
    camera.add(viewGuardSword);
  }
  crossbow.visible = false;
  torch.visible = false;
  viewCrossbow.visible = false;
  viewTorch.visible = false;

  function dispose() {
    crossbow.removeFromParent();
    torch.removeFromParent();
    viewCrossbow.removeFromParent();
    viewTorch.removeFromParent();
    viewGuardSword?.removeFromParent();
    bow?.removeFromParent();
    viewBow?.removeFromParent();
    torch.traverse((child) => child.geometry?.dispose());
    wood.dispose();
    iron.dispose();
    flameMaterial.dispose();
    viewWood.dispose();
    viewIron.dispose();
    viewFlameMaterial.dispose();
    for (const material of viewSwordMaterials) material.dispose();
  }

  function poseArm(arm, x, y, z) {
    armDirection.set(x - arm.position.x, y - arm.position.y, z - arm.position.z);
    const length = armDirection.length();
    arm.quaternion.setFromUnitVectors(armDown, armDirection.multiplyScalar(1 / length));
    arm.scale.y = length / 0.59;
  }

  function updateBowParts(group, pull, segmentLength, angle, arrowVisible) {
    const upper = group.children[1];
    const lower = group.children[2];
    upper.position.z = lower.position.z = pull * 0.5;
    upper.rotation.x = -angle;
    lower.rotation.x = angle;
    upper.scale.y = lower.scale.y = segmentLength;
    group.children[3].position.z = -0.27 + pull;
    group.children[4].position.z = -0.57 + pull;
    group.children[3].visible = group.children[4].visible = arrowVisible;
  }

  return {
    crossbow,
    bow,
    torch,
    flame,
    viewCrossbow,
    viewBow,
    viewTorch,
    viewGuardSword,
    updateFlame(time) {
      const height = 0.92 + Math.sin(time * 13) * 0.08;
      flame.scale.y = height;
      viewFlame.scale.y = height;
    },
    poseCrossbowArms() {
      poseArm(playerArms[0], -0.06, 1.3, -0.56);
      poseArm(playerArms[1], 0.03, 1.3, -0.39);
    },
    updateBowDraw(attackMotion, arrowVisible) {
      const pull = attackMotion * 0.46;
      const segmentLength = Math.hypot(0.48, pull);
      const angle = Math.atan2(pull, 0.48);
      updateBowParts(bow, pull, segmentLength, angle, arrowVisible);
      updateBowParts(viewBow, pull, segmentLength, angle, arrowVisible);
    },
    poseBowArms(attackMotion = 0) {
      const pull = attackMotion * 0.46;
      poseArm(playerArms[0], -0.05, 1.3, -0.56);
      poseArm(playerArms[1], 0.18, 1.3, -0.56 + pull);
    },
    poseHorseReinArm(index, heightScale, handBob) {
      poseArm(
        playerArms[index],
        index === 0 ? -0.23 : 0.23,
        (0.95 + handBob) / heightScale,
        -0.43,
      );
    },
    poseSwordGuard(hand, grip, limbLengthScale) {
      playerArms[1].rotation.set(Math.PI / 2, 0, 0);
      playerSword.rotation.set(0, 0, Math.PI / 2);
      playerSword.scale.set(1 / limbLengthScale, 1, 1);
      playerSword.position.set(
        hand.position.x + grip.position.y,
        hand.position.y - grip.position.x / limbLengthScale,
        hand.position.z - grip.position.z,
      );
    },
    poseTorchArm(limbLengthScale) {
      const arm = playerArms[0];
      const scale = torchArmOffsetScale * limbLengthScale;
      const x = arm.position.x - 0.11 * scale;
      const y = arm.position.y - 0.02 * scale;
      const z = -0.22 * scale;
      poseArm(arm, x, y, z);
      if (torch.parent !== player) player.add(torch);
      torch.position.set(x, y + 0.33, z);
    },
    restoreTorchParent() {
      if (torch.parent === playerArms[0]) return;
      playerArms[0].add(torch);
      torch.position.set(0, -0.55, -0.04);
    },
    dispose,
  };
}
