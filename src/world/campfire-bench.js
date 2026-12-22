import * as THREE from "three";

export function createCampfireBench(material, length = 2.7) {
  const bench = new THREE.Group();
  const seat = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.18, 0.62),
    material,
  );
  seat.position.y = 0.58;
  seat.castShadow = true;
  seat.receiveShadow = true;
  seat.userData.sceneCollision = true;
  bench.add(seat);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.58, 0.16),
      material,
    );
    leg.position.set(side * (length / 2 - 0.28), 0.29, 0.12);
    leg.castShadow = true;
    leg.receiveShadow = true;
    leg.userData.sceneCollision = true;
    bench.add(leg);
  }
  return bench;
}
