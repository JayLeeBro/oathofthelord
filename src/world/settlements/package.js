import * as THREE from "three";
import { castleVillageDefinition } from "./definition.js";
import { createSettlementPlacement } from "./placement.js";

const CASTLE_LAYOUT = Object.freeze({
  keep: Object.freeze({ x: 0, z: 18 }),
  gate: Object.freeze({ x: 0, z: -30 }),
  exteriorSpawn: Object.freeze({ x: 0, z: -78 }),
  garrison: Object.freeze({ x: 0, z: 0 }),
});

export function createCastleVillagePackage({
  id,
  scene,
  position = {},
  rotationY = 0,
  createVillage,
  getTerrainHeight,
  registerSceneObject,
  registerModel,
}) {
  if (!id) throw new TypeError("A castle-village package requires an id.");
  if (!scene?.isScene) throw new TypeError("A Three.js scene is required.");

  const placement = createSettlementPlacement({
    x: position.x,
    z: position.z,
    rotationY,
  });
  const root = new THREE.Group();
  root.name = id;
  root.position.set(placement.x, 0, placement.z);
  root.rotation.y = placement.rotationY;
  scene.add(root);

  const village =
    createVillage?.({
      scene: root,
      id: `${id}-village`,
      getTerrainHeight,
      registerSceneObject,
      placement,
    }) ?? null;
  const model =
    registerModel?.({
      id,
      root,
      placement,
      toWorld: placement.toWorld,
      getTerrainHeight,
    }) ?? null;
  const anchors = Object.fromEntries(
    Object.entries(CASTLE_LAYOUT).map(([name, point]) => [
      name,
      placement.toWorld(point),
    ]),
  );
  const workPoints = (village?.workPoints ?? []).map((point) => ({
    ...point,
    x: placement.toWorld(point).x,
    z: placement.toWorld(point).z,
    rotationY: placement.toWorld(point).rotationY,
  }));

  return Object.freeze({
    id,
    definition: castleVillageDefinition,
    root,
    model,
    village,
    placement,
    anchors,
    workPoints,
    workSites: village?.workSites ?? null,
    spawn: Object.freeze({
      attacker: anchors.exteriorSpawn,
      defender: anchors.garrison,
    }),
  });
}

export { CASTLE_LAYOUT };
