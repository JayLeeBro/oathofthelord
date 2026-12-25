import * as THREE from "three";

export function createBurlapSackAssets() {
  const profile = [
    [0, -0.56], [0.25, -0.56], [0.33, -0.52],
    [0.36, -0.43], [0.37, -0.25], [0.36, -0.04],
    [0.34, 0.16], [0.29, 0.28], [0.2, 0.36],
    [0.1, 0.4], [0.09, 0.42], [0.1, 0.43],
    [0.1, 0.45], [0.09, 0.46], [0.12, 0.49],
    [0.17, 0.55], [0.18, 0.61], [0.14, 0.64],
    [0.06, 0.65], [0, 0.65],
  ];
  const geometry = new THREE.LatheGeometry(
    profile.map(([radius, height]) => new THREE.Vector2(radius, height)),
    16,
  );
  const positions = geometry.getAttribute("position");
  const colors = new Float32Array(positions.count * 3);
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const y = positions.getY(index);
    const z = positions.getZ(index);
    const radius = Math.hypot(x, z);
    if (radius > 0) {
      const angle = Math.atan2(z, x);
      const folds = y > 0.27 ? 0.05 : 0.018;
      const width = radius * (1 + Math.cos(angle * 5 + y * 4) * folds);
      positions.setX(index, Math.sign(x) * Math.sqrt(Math.abs(x / radius)) * width);
      positions.setZ(index, Math.sign(z) * Math.sqrt(Math.abs(z / radius)) * width * 0.83);
    }
    const isTie = y > 0.425 && y < 0.455;
    const seam = radius > 0 && x / radius > 0.98 && y < 0.35 && y > -0.5;
    colors[index * 3] = isTie ? 0.42 : seam ? 0.78 : 1;
    colors[index * 3 + 1] = isTie ? 0.33 : seam ? 0.78 : 1;
    colors[index * 3 + 2] = isTie ? 0.22 : seam ? 0.78 : 1;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: "#9b7c54",
    roughness: 1,
    vertexColors: true,
  });

  return {
    geometry,
    material,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
