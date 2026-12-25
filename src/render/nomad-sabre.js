import * as THREE from "three";

export function createNomadSabreBlade(capacity) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError("Sabre instance capacity must be a positive integer.");
  }
  const shape = new THREE.Shape();
  shape.moveTo(-0.047, 0);
  shape.lineTo(-0.038, 0.22);
  shape.lineTo(-0.016, 0.45);
  shape.lineTo(0.028, 0.66);
  shape.lineTo(0.14, 0.88);
  shape.lineTo(0.105, 0.72);
  shape.lineTo(0.07, 0.55);
  shape.lineTo(0.045, 0.34);
  shape.lineTo(0.044, 0.16);
  shape.lineTo(0.05, 0);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
  geometry.translate(0, 0, -0.0125);
  const material = new THREE.MeshStandardMaterial({
    color: "#a7aaa0", metalness: 0.65, roughness: 0.68,
  });
  const blade = new THREE.InstancedMesh(geometry, material, capacity);
  blade.name = "nomad-sabre-blade";
  return blade;
}
