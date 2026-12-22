import * as THREE from "three";
import { seededRandom } from "../utils/math.js";

function createTexture(draw) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create cottage texture.");
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createRoofTexture() {
  return createTexture((context) => {
    const random = seededRandom(7823);
    context.fillStyle = "#b8b8b8";
    context.fillRect(0, 0, 512, 512);
    const rowHeight = 32;
    const tileWidth = 58;
    for (let row = 0; row < 16; row += 1) {
      const offset = row % 2 ? -tileWidth / 2 : 0;
      for (let x = offset; x < 512; x += tileWidth) {
        const shade = Math.floor(190 + random() * 48);
        const y = row * rowHeight;
        context.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
        context.fillRect(x + 1, y + 1, tileWidth - 2, rowHeight - 2);
        context.fillStyle = "rgba(40, 35, 30, 0.18)";
        context.fillRect(x + 2, y + rowHeight - 4, tileWidth - 4, 2);
        context.fillRect(x + 1, y + 2, 1, rowHeight - 5);
        context.fillStyle = "rgba(255, 255, 255, 0.12)";
        context.fillRect(x + 4, y + 3, tileWidth - 8, 1);
        for (let mark = 0; mark < 3; mark += 1) {
          context.fillStyle = "rgba(40, 35, 30, 0.12)";
          context.fillRect(x + 5 + random() * 46, y + 5 + random() * 20, 1, 3 + random() * 5);
        }
      }
    }
  });
}

export function createPlasterTexture() {
  return createTexture((context) => {
    const random = seededRandom(4091);
    context.fillStyle = "#eeeeee";
    context.fillRect(0, 0, 512, 512);
    for (let index = 0; index < 2800; index += 1) {
      const shade = Math.floor(150 + random() * 85);
      context.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.13)`;
      const size = 1 + random() * 4;
      context.fillRect(random() * 512, random() * 512, size, size);
    }
  });
}

export function createStoneTexture() {
  return createTexture((context) => {
    const random = seededRandom(2659);
    context.fillStyle = "#a9a9a9";
    context.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 9; row += 1) {
      const y = row * 57;
      let x = row % 2 ? -55 : 0;
      while (x < 512) {
        const width = 72 + Math.floor(random() * 48);
        const shade = Math.floor(190 + random() * 40);
        context.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
        context.fillRect(x + 2, y + 2, width - 4, 53);
        context.fillStyle = "rgba(255, 255, 255, 0.12)";
        context.fillRect(x + 5, y + 5, width - 10, 2);
        context.fillStyle = "rgba(40, 40, 40, 0.12)";
        context.fillRect(x + 4, y + 50, width - 8, 2);
        x += width;
      }
    }
  });
}

export function createCottageDetailMaterials(materials) {
  const roofMap = createRoofTexture();
  const plasterMap = createPlasterTexture();
  const stoneMap = createStoneTexture();
  return {
    roof: materials.roof.map((material) => {
      const clone = material.clone();
      clone.map = roofMap;
      return clone;
    }),
    plaster: materials.plaster.map((material) => {
      const clone = material.clone();
      clone.map = plasterMap;
      return clone;
    }),
    stone: Object.assign(materials.stone.clone(), { map: stoneMap }),
    timber: materials.timber,
    darkWood: materials.darkWood,
    box: new THREE.BoxGeometry(1, 1, 1),
  };
}

function addInstances(house, geometry, material, pieces) {
  const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
  const transform = new THREE.Object3D();
  for (let index = 0; index < pieces.length; index += 1) {
    const [x, y, z, width, height, depth, rotationX = 0, rotationZ = 0] = pieces[index];
    transform.position.set(x, y, z);
    transform.rotation.set(rotationX, 0, rotationZ);
    transform.scale.set(width, height, depth);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.userData.sceneCollision = false;
  house.add(mesh);
}

export function addCottageExteriorDetails(house, materials) {
  const timber = [];
  const darkWood = [];
  const add = (pieces, x, y, z, width, height, depth, rotationX = 0, rotationZ = 0) => {
    pieces.push([x, y, z, width, height, depth, rotationX, rotationZ]);
  };

  for (const side of [-1, 1]) {
    const z = side * 3.22;
    add(timber, 0, 3.48, z, 7.24, 0.18, 0.14);
    if (side < 0) {
      add(timber, 0, 0.42, z, 7.24, 0.17, 0.14);
    } else {
      for (const half of [-1, 1]) {
        add(timber, half * 2.30, 0.42, z, 2.62, 0.17, 0.14);
        add(timber, half * 1.01, 1.43, z, 0.16, 2.5, 0.14);
        add(timber, half * 2.1, 2.05, 3.29, 1.00, 0.09, 0.10);
        for (const edge of [-1, 1]) {
          add(timber, half * 2.1 + edge * 0.46, 2.05, 3.27, 0.11, 0.96, 0.12);
          add(darkWood, half * 2.1 + edge * 0.66, 2.05, 3.23, 0.29, 0.91, 0.10);
        }
      }
      add(timber, 0, 2.74, z, 2.16, 0.19, 0.14);
    }
    for (const half of [-1, 1]) {
      add(timber, half * 3.57, 1.87, z, 0.19, 3.30, 0.14);
      add(timber, half * 2.94, 1.82, z, 0.16, 2.74, 0.12, 0, half * 0.38);
      add(timber, half * 1.72, 4.71, z, 0.17, 4.0, 0.12, 0, half * 1.04);
    }
    add(timber, 0, 4.53, z, 0.14, 1.62, 0.12);
  }

  for (const side of [-1, 1]) {
    const x = side * 3.73;
    add(timber, x, 3.48, 0, 0.14, 0.18, 6.12);
    add(timber, x, 0.42, 0, 0.14, 0.17, 6.12);
    for (const end of [-1, 1]) {
      add(timber, x, 1.87, end * 2.95, 0.14, 3.30, 0.19);
      add(timber, x, 1.82, end * 1.90, 0.12, 2.74, 0.16, end * 0.38);
    }
    add(darkWood, side * 3.72, 2.03, 0, 0.10, 0.90, 0.90);
    add(timber, side * 3.79, 2.03, 0, 0.10, 0.98, 0.09);
    add(timber, side * 3.79, 2.03, 0, 0.10, 0.09, 0.98);
    for (const edge of [-1, 1]) {
      add(darkWood, side * 3.74, 2.03, edge * 0.66, 0.10, 0.91, 0.29);
      add(timber, side * 3.77, 2.03, edge * 0.46, 0.12, 0.96, 0.11);
    }
  }

  addInstances(house, materials.box, materials.timber, timber);
  addInstances(house, materials.box, materials.darkWood, darkWood);
}
