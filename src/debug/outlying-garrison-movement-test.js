import * as THREE from "three";

export function createOutlyingGarrisonMovementTest({
  scene,
  player,
  getCastle,
  getGarrison,
  getPlan,
  getPlayerSurfaceHeight,
  hitsObstacle,
}) {
  let enabled = false;
  let probe = null;
  let markers = [];
  let castle = null;
  let plan = null;
  let npc = null;
  let targetIndex = 0;
  let report = null;
  let routeMode = "garrison";
  const speed = 3.2;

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
    clone.name = "outlying-garrison-player-debug-probe";
    clone.visible = true;
    clone.traverse((child) => {
      if (!child.isMesh) return;
      child.geometry = child.geometry.clone();
      child.material = child.material.clone();
      child.material.transparent = true;
      child.material.opacity = 0.42;
      child.material.color?.offsetHSL(0.15, 0.2, 0.08);
    });
    const marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.45, 8),
      new THREE.MeshBasicMaterial({ color: "#ffd400", depthTest: false }),
    );
    marker.position.y = 2.5;
    marker.rotation.z = Math.PI;
    marker.renderOrder = 20;
    clone.add(marker);
    return clone;
  }

  function getTargets() {
    if (routeMode !== "ramp") {
      return npc.garrisonLevel === "wall"
        ? plan.wallRoute
        : plan.groundPoints;
    }
    const rampStartZ = castle.ramp.centerZ - castle.ramp.length / 2;
    const rampEndZ = castle.ramp.centerZ + castle.ramp.length / 2;
    return [
      { localX: 0, localZ: rampStartZ - 1 },
      { localX: 0, localZ: rampStartZ + 0.15 },
      { localX: 0, localZ: (rampStartZ + rampEndZ) / 2 },
      { localX: 0, localZ: rampEndZ - 0.15 },
      { localX: 0, localZ: -castle.wallHalfExtent + 1 },
    ].map((point) => ({
      x:
        castle.x +
        castle.rotationCosine * point.localX +
        castle.rotationSine * point.localZ,
      z:
        castle.z -
        castle.rotationSine * point.localX +
        castle.rotationCosine * point.localZ,
    }));
  }

  function addTargetMarkers() {
    const targets = getTargets();
    markers = targets.slice(0, 5).map((point, index) => {
      const marker = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.12, 1.8, 8),
        new THREE.MeshBasicMaterial({
          color: index === 0 ? "#ffd400" : "#ff3b30",
          depthTest: false,
        }),
      );
      marker.position.set(
        point.x,
        getPlayerSurfaceHeight(point.x, point.z, castle.groundY) + 0.9,
        point.z,
      );
      marker.renderOrder = 20;
      scene.add(marker);
      return marker;
    });
  }

  function enable(options = {}) {
    disable();
    castle = getCastle(options.castleId);
    if (!castle) throw new Error("Debug outlying castle not found.");
    plan = getPlan(castle.id);
    routeMode = options.route === "ramp" ? "ramp" : "garrison";
    npc = getGarrison(
      castle.id,
      routeMode === "ramp" ? "ground" : options.level ?? "ground",
    );
    if (!plan || !npc) throw new Error("Debug outlying garrison not found.");
    probe = createProbe();
    const targets = getTargets();
    const start = targets[0];
    probe.position.set(
      start.x,
      getPlayerSurfaceHeight(start.x, start.z, castle.groundY),
      start.z,
    );
    scene.add(probe);
    addTargetMarkers();
    npc.debugTestBot = true;
    npc.renderActive = true;
    enabled = true;
    targetIndex = 1;
    report = {
      castleId: castle.id,
      routeMode,
      npcIndex: npc.index,
      playerSamples: 0,
      blocked: 0,
      dropped: 0,
      npcSamples: 0,
      npcMinimumY: npc.groundY,
      npcMaximumY: npc.groundY,
      stoppedAt: null,
      wallCollisionChecks: 0,
      wallCollisionBlocked: 0,
    };
    const wallActorY = castle.groundY + castle.foundationHeight;
    const wallExtent = castle.wallHalfExtent;
    for (const local of [
      { x: -wallExtent, z: 0 },
      { x: wallExtent, z: 0 },
      { x: -wallExtent * 0.6, z: -wallExtent },
      { x: 0, z: wallExtent },
    ]) {
      const worldX =
        castle.x +
        castle.rotationCosine * local.x +
        castle.rotationSine * local.z;
      const worldZ =
        castle.z -
        castle.rotationSine * local.x +
        castle.rotationCosine * local.z;
      report.wallCollisionChecks += 1;
      if (hitsObstacle(worldX, worldZ, wallActorY)) {
        report.wallCollisionBlocked += 1;
      }
    }
    return report;
  }

  function disable() {
    enabled = false;
    if (npc) npc.debugTestBot = false;
    disposeObject(probe);
    markers.forEach(disposeObject);
    probe = null;
    markers = [];
    npc = null;
  }

  function update(delta) {
    if (!enabled || !probe || !report) return;
    const targets = getTargets().slice(0, 5);
    const target = targets[targetIndex];
    if (!target) return;
    const dx = target.x - probe.position.x;
    const dz = target.z - probe.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.08) {
      targetIndex = (targetIndex + 1) % targets.length;
      return;
    }

    const step = Math.min(distance, speed * delta);
    const nextX = probe.position.x + dx / distance * step;
    const nextZ = probe.position.z + dz / distance * step;
    const nextY = getPlayerSurfaceHeight(nextX, nextZ, probe.position.y);
    report.playerSamples += 1;
    if (hitsObstacle(nextX, nextZ, probe.position.y)) {
      report.blocked += 1;
      report.stoppedAt ??= { x: nextX, y: probe.position.y, z: nextZ };
      return;
    }
    if (nextY < probe.position.y - 0.35) {
      report.dropped += 1;
      report.stoppedAt ??= { x: nextX, y: nextY, z: nextZ };
      return;
    }
    probe.position.set(nextX, nextY, nextZ);
    report.npcSamples += 1;
    report.npcMinimumY = Math.min(report.npcMinimumY, npc.groundY);
    report.npcMaximumY = Math.max(report.npcMaximumY, npc.groundY);
  }

  return {
    enable,
    disable,
    update,
    getReport: () => report ? { ...report } : null,
  };
}
