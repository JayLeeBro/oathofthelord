import * as THREE from "three";

let recastInitialization;

function collectNavMeshSurfaces(sources) {
  const surfaces = [];
  for (const source of sources) {
    if (!source) continue;
    source.updateWorldMatrix(true, true);
    const addSurface = (object) => {
      if (!object.userData?.navMeshSurface) return;
      const bounds = object.userData.navMeshBounds;
      if (!bounds || !object.geometry?.parameters) {
        surfaces.push(object);
        return;
      }
      const { width, height } = object.geometry.parameters;
      const boundedMesh = object.clone(false);
      boundedMesh.geometry = object.geometry.clone();
      boundedMesh.geometry.scale(
        bounds.width / width,
        bounds.height / height,
        1,
      );
      boundedMesh.updateMatrixWorld(true);
      boundedMesh.userData.isNavMeshBoundedClone = true;
      surfaces.push(boundedMesh);
    };
    addSurface(source);
    source.traverse((object) => {
      if (object !== source) addSurface(object);
    });
  }
  return surfaces;
}

export async function createNavigationSystem(scene, sources, options = {}) {
  if (!recastInitialization) {
    recastInitialization = Promise.all([
      import("recast-navigation"),
      import("@recast-navigation/three"),
    ]).then(async ([recast, helpers]) => {
      await recast.init();
      return helpers;
    });
  }
  const {
    NavMeshHelper,
    threeToSoloNavMesh,
  } = await recastInitialization;

  const surfaces = collectNavMeshSurfaces(sources);
  if (surfaces.length === 0) {
    throw new Error("No meshes have been marked as NavMesh surfaces.");
  }

  scene.updateMatrixWorld(true);
  const obstacleMaterial = new THREE.MeshBasicMaterial();
  const obstacleMeshes = (options.obstacles ?? []).map((box) => {
    const width = box.maxX - box.minX;
    const height = box.maxY - box.minY;
    const depth = box.maxZ - box.minZ;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      obstacleMaterial,
    );
    mesh.position.set(
      (box.minX + box.maxX) / 2,
      (box.minY + box.maxY) / 2,
      (box.minZ + box.maxZ) / 2,
    );
    mesh.updateMatrixWorld(true);
    return mesh;
  });
  const { success, navMesh, error } = threeToSoloNavMesh(
    [...surfaces, ...obstacleMeshes],
    {
    cs: options.cellSize ?? 0.3,
    ch: options.cellHeight ?? 0.1,
    walkableSlopeAngle: options.walkableSlopeAngle ?? 55,
    walkableHeight: options.walkableHeight ?? 1.8,
    walkableClimb: options.walkableClimb ?? 0.35,
    walkableRadius: options.walkableRadius ?? 0.45,
    maxEdgeLen: options.maxEdgeLen ?? 12,
    maxSimplificationError: options.maxSimplificationError ?? 1.3,
    minRegionArea: options.minRegionArea ?? 8,
    mergeRegionArea: options.mergeRegionArea ?? 20,
    },
  );
  obstacleMaterial.dispose();
  obstacleMeshes.forEach((mesh) => mesh.geometry.dispose());
  if (!success || !navMesh) {
    throw new Error(`NavMesh generation failed${error ? `: ${error}` : "."}`);
  }

  const helperMaterial = new THREE.MeshBasicMaterial({
    color: options.helperColor ?? "#00d9ff",
    transparent: true,
    opacity: options.helperOpacity ?? 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
    wireframe: options.helperWireframe ?? true,
  });
  const helper = new NavMeshHelper(navMesh, {
    navMeshMaterial: helperMaterial,
  });
  helper.position.y += options.helperOffsetY ?? 0.035;
  helper.renderOrder = 8;
  helper.visible = options.helperVisible ?? false;
  scene.add(helper);

  return {
    navMesh,
    helper,
    surfaces,
    obstacleCount: obstacleMeshes.length,
    setHelperVisible(visible) {
      helper.visible = visible;
    },
    dispose() {
      scene.remove(helper);
      helper.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
      navMesh.destroy();
    },
  };
}
