import * as THREE from "three";

export function createChainmailTexture(isBumpMap = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  context.fillStyle = isBumpMap ? "#454545" : "#aeb6b5";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const ringWidth = 15;
  const ringHeight = 25;
  const columnSpacing = 22;
  const rowSpacing = 15;
  for (let row = -1; row < 19; row += 1) {
    const y = row * rowSpacing + (row % 2 === 0 ? 0 : -2);
    for (let column = -1; column < 13; column += 1) {
      const x =
        column * columnSpacing +
        (row % 2 === 0 ? 0 : columnSpacing / 2);
      context.lineWidth = 5;
      context.strokeStyle = isBumpMap ? "#e4e4e4" : "#586160";
      context.beginPath();
      context.ellipse(
        x,
        y + 1.5,
        ringWidth / 2,
        ringHeight / 2,
        0.42,
        0,
        Math.PI * 2,
      );
      context.stroke();

      context.lineWidth = 2;
      context.strokeStyle = isBumpMap ? "#f5f5f5" : "#d8ddda";
      context.beginPath();
      context.ellipse(
        x - 1.1,
        y - 1.1,
        ringWidth / 2,
        ringHeight / 2,
        0.42,
        Math.PI * 1.08,
        Math.PI * 1.82,
      );
      context.stroke();

      context.lineWidth = 1.25;
      context.strokeStyle = isBumpMap ? "#ffffff" : "#f3f2e8";
      context.beginPath();
      context.ellipse(
        x - 1.8,
        y - 1.8,
        ringWidth / 2 - 1,
        ringHeight / 2 - 1,
        0.42,
        Math.PI * 1.16,
        Math.PI * 1.62,
      );
      context.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3.5, 3.5);
  texture.anisotropy = 8;
  if (!isBumpMap) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
