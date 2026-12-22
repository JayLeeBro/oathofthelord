import * as THREE from "three";

export function createLordChest() {
  const root = new THREE.Group();
  root.name = "central-lord-chest";
  const wood = new THREE.MeshStandardMaterial({ color: "#513723", roughness: 0.94 });
  const iron = new THREE.MeshStandardMaterial({
    color: "#34312d",
    metalness: 0.55,
    roughness: 0.78,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.66, 0.86), wood);
  body.position.y = 0.33;
  body.castShadow = true;
  body.receiveShadow = true;
  body.userData.sceneCollision = true;
  root.add(body);

  const lid = new THREE.Group();
  lid.position.set(0, 0.66, 0.43);
  root.add(lid);
  const lidWood = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.2, 0.9), wood);
  lidWood.position.set(0, 0.1, -0.43);
  lidWood.castShadow = true;
  lidWood.receiveShadow = true;
  lid.add(lidWood);
  for (const x of [-0.48, 0.48]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.215, 0.91), iron);
    band.position.set(x, 0.105, -0.43);
    lid.add(band);
  }
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.25, 0.035), iron);
  clasp.position.set(0, 0.64, -0.448);
  root.add(clasp);

  return {
    root,
    open() { lid.rotation.x = Math.PI * 0.55; },
    dispose() {
      root.removeFromParent();
      root.traverse((child) => child.geometry?.dispose());
      wood.dispose();
      iron.dispose();
    },
  };
}
