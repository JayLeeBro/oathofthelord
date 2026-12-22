import * as THREE from "three";

export function createTowerPlatformPlayerTest({
  scene,
  player,
  castles,
  getSurfaceHeight,
  hitsObstacle,
  maxStepHeight,
}) {
  let enabled = false;
  let probe = null;
  let marker = null;
  let targetIndex = 0;
  let report = null;

  const targets = [];
  const movementSpeed = 3.2;

  function disposeObject(object) {
    if (!object) return;
    scene.remove(object);
    object.traverse((child) => {
      if (!child.isMesh) return;
      child.geometry?.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((material) => material.dispose());
      } else {
        child.material?.dispose();
      }
    });
  }

  function createProbe() {
    const clone = player.clone(true);
    clone.name = "tower-platform-player-debug-probe";
    clone.visible = true;
    clone.traverse((child) => {
      if (!child.isMesh) return;
      child.geometry = child.geometry.clone();
      child.material = child.material.clone();
      child.material.transparent = true;
      child.material.opacity = 0.42;
      child.material.color?.offsetHSL(0.22, 0.15, 0.08);
    });

    const markerMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.45, 8),
      new THREE.MeshBasicMaterial({
        color: "#ffd400",
        depthTest: false,
      }),
    );
    markerMesh.position.y = 2.5;
    markerMesh.rotation.z = Math.PI;
    markerMesh.renderOrder = 20;
    clone.add(markerMesh);
    return { clone, markerMesh };
  }

  function buildTargets(castle, cornerX, cornerZ) {
    const towerX = cornerX * castle.wallHalfExtent;
    const towerZ = cornerZ * castle.wallHalfExtent;
    const toWorld = (localX, localZ) => ({
      x:
        castle.x +
        castle.rotationCosine * (towerX + localX) +
        castle.rotationSine * (towerZ + localZ),
      z:
        castle.z -
        castle.rotationSine * (towerX + localX) +
        castle.rotationCosine * (towerZ + localZ),
    });
    const points = [toWorld(0, 0)];
    for (const offset of [-1.72, 1.72]) {
      for (const direction of [-1, 1]) {
        points.push(
          toWorld(0, offset),
          toWorld(direction * 2.7, offset),
          toWorld(0, offset),
          toWorld(0, 0),
          toWorld(offset, 0),
          toWorld(offset, direction * 2.7),
          toWorld(offset, 0),
          toWorld(0, 0),
        );
      }
    }
    return points;
  }

  function enable(options = {}) {
    disable();
    const castle = castles.find(
      (item) => item.id === (options.castleId ?? castles[0].id),
    );
    if (!castle) throw new Error("Debug castle not found.");
    const cornerX = options.cornerX ?? -1;
    const cornerZ = options.cornerZ ?? -1;
    const debugObjects = createProbe();
    probe = debugObjects.clone;
    marker = debugObjects.markerMesh;
    targets.splice(
      0,
      targets.length,
      ...buildTargets(castle, cornerX, cornerZ),
    );
    const start = targets[0];
    probe.position.set(start.x, castle.wallWalkHeight, start.z);
    scene.add(probe);
    enabled = true;
    targetIndex = 1;
    report = {
      castleId: castle.id,
      corner: [cornerX, cornerZ],
      samples: 0,
      blocked: 0,
      dropped: 0,
      minY: probe.position.y,
      maxY: probe.position.y,
      stoppedAt: null,
    };
    return { probe, report };
  }

  function disable() {
    enabled = false;
    marker = null;
    disposeObject(probe);
    probe = null;
    targets.length = 0;
    targetIndex = 0;
  }

  function update(delta) {
    if (!enabled || !probe || targets.length === 0) return;
    const target = targets[targetIndex];
    const dx = target.x - probe.position.x;
    const dz = target.z - probe.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.08) {
      targetIndex = (targetIndex + 1) % targets.length;
      return;
    }

    const step = Math.min(distance, movementSpeed * delta);
    const directionX = dx / distance;
    const directionZ = dz / distance;
    const nextX = probe.position.x + directionX * step;
    const nextZ = probe.position.z + directionZ * step;
    let sampleY = probe.position.y;
    for (let sample = 1; sample <= 8; sample += 1) {
      const progress = sample / 8;
      const sampleX = THREE.MathUtils.lerp(probe.position.x, nextX, progress);
      const sampleZ = THREE.MathUtils.lerp(probe.position.z, nextZ, progress);
      const nextSurface = getSurfaceHeight(sampleX, sampleZ, sampleY);
      const heightChange = nextSurface - sampleY;
      const blocked =
        heightChange > maxStepHeight ||
        hitsObstacle(sampleX, sampleZ, Math.max(sampleY, nextSurface));
      const dropped = heightChange < -maxStepHeight;
      report.samples += 1;
      if (blocked || dropped) {
        report.blocked += blocked ? 1 : 0;
        report.dropped += dropped ? 1 : 0;
        if (!report.stoppedAt) {
          report.stoppedAt = {
            x: sampleX,
            y: sampleY,
            z: sampleZ,
            nextSurface,
            target,
          };
        }
        if (marker) marker.material.color.set(blocked ? "#ff3b30" : "#ff9f0a");
        return;
      }
      sampleY = nextSurface;
    }

    probe.position.x = nextX;
    probe.position.z = nextZ;
    probe.position.y = sampleY;
    report.minY = Math.min(report.minY, probe.position.y);
    report.maxY = Math.max(report.maxY, probe.position.y);
    if (marker) marker.material.color.set("#ffd400");
  }

  return {
    enable,
    disable,
    update,
    isEnabled: () => enabled,
    getReport: () => report ? { ...report } : null,
  };
}
