import * as THREE from "three";

export function createCastleBannerTexture(pattern, maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  context.fillStyle = pattern.primary;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(canvas.width, 0);
  context.lineTo(canvas.width, 270);
  context.lineTo(canvas.width / 2, canvas.height);
  context.lineTo(0, 270);
  context.closePath();
  context.fill();
  context.clip();

  context.strokeStyle = "rgba(26, 18, 10, .32)";
  context.lineWidth = 10;
  context.beginPath();
  context.moveTo(5, 5);
  context.lineTo(251, 5);
  context.lineTo(251, 266);
  context.lineTo(128, 311);
  context.lineTo(5, 266);
  context.closePath();
  context.stroke();
  context.fillStyle = pattern.secondary;
  context.strokeStyle = pattern.secondary;
  context.lineCap = "round";
  context.lineJoin = "round";

  const polygon = (points) => {
    context.beginPath();
    points.forEach(([x, y], index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
    context.closePath();
    context.fill();
  };
  const line = (x1, y1, x2, y2, width) => {
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  };

  switch (pattern.motif) {
    case "crown":
      polygon([[48, 196], [66, 116], [98, 160], [128, 98], [158, 160], [190, 116], [208, 196]]);
      context.fillRect(49, 194, 158, 18);
      context.fillRect(62, 216, 132, 10);
      break;
    case "lion":
      polygon([[83, 200], [65, 145], [92, 117], [117, 132], [133, 99], [177, 118], [155, 147], [188, 180], [151, 210], [118, 181]]);
      context.lineWidth = 16;
      context.beginPath();
      context.arc(85, 142, 31, 0, Math.PI * 2);
      context.stroke();
      line(139, 188, 190, 221, 13);
      break;
    case "cross":
      context.fillRect(105, 42, 46, 224);
      context.fillRect(44, 116, 168, 46);
      break;
    case "eagle":
      polygon([[128, 104], [70, 56], [89, 146], [38, 176], [105, 176], [128, 236], [151, 176], [218, 176], [167, 146], [186, 56]]);
      line(128, 105, 128, 236, 12);
      break;
    case "chevron":
      polygon([[0, 56], [128, 170], [256, 56], [256, 112], [128, 224], [0, 112]]);
      break;
    case "quartered":
      context.fillRect(0, 0, 128, 160);
      context.fillRect(128, 160, 128, 160);
      context.fillRect(18, 18, 92, 124);
      context.fillRect(146, 178, 92, 124);
      context.fillStyle = pattern.primary;
      context.fillRect(110, 62, 36, 196);
      context.fillRect(62, 140, 132, 36);
      break;
    case "axes":
      line(91, 66, 171, 248, 16);
      line(165, 66, 85, 248, 16);
      polygon([[38, 82], [103, 54], [112, 111], [58, 133]]);
      polygon([[218, 82], [153, 54], [144, 111], [198, 133]]);
      break;
    case "bandit":
      context.beginPath();
      context.arc(128, 143, 55, 0, Math.PI * 2);
      context.fill();
      context.fillRect(88, 145, 80, 48);
      context.fillStyle = pattern.primary;
      context.beginPath();
      context.arc(105, 142, 14, 0, Math.PI * 2);
      context.arc(151, 142, 14, 0, Math.PI * 2);
      context.fill();
      polygon([[128, 151], [110, 180], [146, 180]]);
      context.strokeStyle = pattern.secondary;
      line(71, 91, 185, 207, 14);
      line(185, 91, 71, 207, 14);
      break;
    case "sun":
      context.beginPath();
      context.arc(128, 112, 57, 0, Math.PI * 2);
      context.fill();
      polygon([[118, 89], [142, 89], [148, 244], [128, 274], [108, 244]]);
      context.fillStyle = pattern.primary;
      line(111, 214, 145, 214, 12);
      break;
    case "fleur":
      polygon([[128, 54], [102, 105], [72, 75], [76, 143], [36, 132], [58, 188], [110, 170], [92, 238], [128, 214], [164, 238], [146, 170], [198, 188], [220, 132], [180, 143], [184, 75], [154, 105]]);
      break;
    case "tower":
      context.fillRect(74, 116, 108, 126);
      context.fillRect(65, 92, 30, 38);
      context.fillRect(113, 82, 30, 48);
      context.fillRect(161, 92, 30, 38);
      context.fillStyle = pattern.primary;
      context.fillRect(112, 185, 32, 57);
      break;
    case "teeth":
      for (let index = 0; index < 5; index += 1) {
        polygon([[index * 52, 60], [(index + 0.5) * 52, 252], [(index + 1) * 52, 60]]);
      }
      break;
    case "star":
      polygon(Array.from({ length: 10 }, (_, index) => {
        const angle = -Math.PI / 2 + index * Math.PI / 5;
        const radius = index % 2 === 0 ? 91 : 39;
        return [128 + Math.cos(angle) * radius, 156 + Math.sin(angle) * radius];
      }));
      break;
    case "redLion":
      polygon([[48, 188], [72, 128], [58, 78], [108, 102], [128, 67], [148, 104], [198, 78], [184, 128], [208, 188], [160, 172], [128, 222], [96, 172]]);
      line(96, 188, 67, 234, 13);
      line(160, 188, 190, 234, 13);
      context.beginPath();
      context.arc(128, 124, 24, 0, Math.PI * 2);
      context.fill();
      break;
    case "dragon":
      context.lineWidth = 24;
      context.beginPath();
      context.moveTo(56, 220);
      context.bezierCurveTo(28, 146, 96, 122, 83, 68);
      context.bezierCurveTo(122, 96, 121, 147, 173, 133);
      context.bezierCurveTo(218, 121, 211, 77, 192, 54);
      context.stroke();
      polygon([[177, 48], [226, 61], [199, 91]]);
      polygon([[121, 101], [166, 91], [143, 132]]);
      break;
    case "stag":
      polygon([[102, 145], [128, 107], [154, 145], [147, 218], [128, 246], [109, 218]]);
      line(128, 109, 82, 55, 11);
      line(128, 109, 174, 55, 11);
      line(88, 68, 59, 62, 9);
      line(79, 58, 68, 32, 9);
      line(168, 68, 197, 62, 9);
      line(177, 58, 188, 32, 9);
      line(105, 142, 79, 182, 12);
      line(151, 142, 177, 182, 12);
      break;
    case "ship":
      context.beginPath();
      context.moveTo(48, 202);
      context.lineTo(208, 202);
      context.lineTo(179, 244);
      context.lineTo(77, 244);
      context.closePath();
      context.fill();
      line(126, 66, 126, 202, 10);
      polygon([[117, 78], [44, 187], [117, 187]]);
      polygon([[137, 94], [199, 187], [137, 187]]);
      break;
    case "swordShield":
      polygon([[54, 84], [202, 84], [184, 214], [128, 260], [72, 214]]);
      polygon([[118, 58], [138, 58], [141, 211], [128, 244], [115, 211]]);
      context.fillStyle = pattern.primary;
      context.fillRect(83, 192, 90, 13);
      break;
    case "rose":
      for (let petal = 0; petal < 8; petal += 1) {
        const angle = petal * Math.PI / 4;
        context.beginPath();
        context.arc(128 + Math.cos(angle) * 38, 150 + Math.sin(angle) * 38, 27, 0, Math.PI * 2);
        context.fill();
      }
      context.fillStyle = pattern.primary;
      context.beginPath();
      context.arc(128, 150, 25, 0, Math.PI * 2);
      context.fill();
      break;
    case "moons":
      context.beginPath();
      context.arc(93, 143, 66, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = pattern.primary;
      context.beginPath();
      context.arc(116, 126, 58, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = pattern.secondary;
      context.beginPath();
      context.arc(163, 143, 66, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = pattern.primary;
      context.beginPath();
      context.arc(140, 126, 58, 0, Math.PI * 2);
      context.fill();
      break;
    case "gateCrest":
      context.fillRect(54, 91, 148, 151);
      context.fillRect(75, 62, 30, 40);
      context.fillRect(113, 49, 30, 53);
      context.fillRect(151, 62, 30, 40);
      context.fillStyle = pattern.primary;
      context.beginPath();
      context.arc(128, 211, 39, Math.PI, 0);
      context.lineTo(167, 242);
      context.lineTo(89, 242);
      context.closePath();
      context.fill();
      break;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  texture.userData = { preview: canvas.toDataURL("image/png") };
  return texture;
}
