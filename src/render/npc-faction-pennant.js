import * as THREE from "three";
import {
  castleBannerPatterns,
  LORD_FACTION_COLOR,
} from "../data/castle-banners.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../data/outlying-castles.js";

const FACTION_BANNER_PATTERN_INDICES = Object.freeze({
  ...Object.fromEntries(
    OUTLYING_CASTLE_LAYOUTS.map((layout) => [
      layout.faction,
      layout.bannerPatternIndex,
    ]),
  ),
});

export function getNPCFactionPennantColor(faction, lordBannerPatternIndex = 0) {
  if (faction === "bandit") return "#4a1719";
  if (faction === "lord") return LORD_FACTION_COLOR;
  const patternIndex = FACTION_BANNER_PATTERN_INDICES[faction];
  return castleBannerPatterns[patternIndex]?.primary ?? "#8a8880";
}

export function getNPCFactionPennantWind(nowSeconds, phase) {
  return {
    horizontal:
      Math.sin(nowSeconds * 5.2 + phase) * 0.28 +
      Math.sin(nowSeconds * 8.7 + phase * 1.7) * 0.08,
    vertical:
      Math.sin(nowSeconds * 6.4 + phase * 0.9) * 0.08,
    stretch:
      1 + Math.sin(nowSeconds * 4.1 + phase * 1.3) * 0.05,
  };
}

function createFlagGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([
      0, 0.14, 0,
      0, -0.14, 0,
      0.58, 0, 0,
    ], 3),
  );
  geometry.setIndex([0, 1, 2]);
  geometry.computeVertexNormals();
  return geometry;
}

export function createNPCFactionPennantInstances(capacity) {
  const pole = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.44, 6),
    new THREE.MeshStandardMaterial({
      color: "#8b6b3e",
      roughness: 0.78,
      metalness: 0.08,
    }),
    capacity,
  );
  pole.name = "npc-faction-pennant-poles";
  pole.castShadow = true;

  const flag = new THREE.InstancedMesh(
    createFlagGeometry(),
    new THREE.MeshBasicMaterial({
      color: "#ffffff",
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
    capacity,
  );
  flag.name = "npc-faction-pennant-flags";
  flag.castShadow = true;

  return { pole, flag };
}

export function setNPCFactionPennantColor(
  flag,
  index,
  faction,
  lordBannerPatternIndex = 0,
) {
  flag.setColorAt(
    index,
    new THREE.Color(
      getNPCFactionPennantColor(faction, lordBannerPatternIndex),
    ),
  );
  flag.instanceColor.needsUpdate = true;
}
