const WEAPON_MARKER_LABELS = ["劍", "槍", "弩", "弓"];

function setNPCMapMarkerLabel(marker, npc, getFactionLabel) {
  const markerLabel = npc.profession === "recruiter"
    ? "招募官"
    : WEAPON_MARKER_LABELS[npc.weaponType] ?? "兵";
  const unitLabel = npc.profession === "recruiter"
    ? markerLabel
    : `${markerLabel}兵`;
  marker.querySelector(".map-npc-marker-label").textContent = markerLabel;
  marker.setAttribute("aria-label", `${getFactionLabel(npc)}${unitLabel}`);
}

export function createNPCMapMarkers(documentRoot) {
  const layer = documentRoot.createElement("div");
  layer.className = "map-npc-layer";
  layer.setAttribute("aria-label", "士兵位置圖層");
  layer.hidden = true;
  documentRoot.body.append(layer);

  const markers = new Map();
  const projectileMarkers = [];
  const pathMarkers = new Map();

  function hide() {
    if (!layer.hidden) layer.hidden = true;
  }

  function getMarker(npc) {
    let marker = markers.get(npc.index);
    if (!marker) {
      marker = documentRoot.createElement("span");
      marker.className = "map-npc-marker";
      marker.innerHTML = `
        <span class="map-npc-marker-core" aria-hidden="true"></span>
        <span class="map-npc-marker-label"></span>
      `;
      marker.setAttribute("role", "img");
      layer.append(marker);
      markers.set(npc.index, marker);
    }
    return marker;
  }

  function placeMarker(marker, projected) {
    const visible =
      projected &&
      Number.isFinite(projected.x) &&
      Number.isFinite(projected.y) &&
      Number.isFinite(projected.z) &&
      projected.z >= -1 &&
      projected.z <= 1 &&
      Math.abs(projected.x) <= 1.12 &&
      Math.abs(projected.y) <= 1.12;
    marker.hidden = !visible;
    if (!visible) return;
    marker.style.left = `${(projected.x * 0.5 + 0.5) * window.innerWidth}px`;
    marker.style.top = `${(-projected.y * 0.5 + 0.5) * window.innerHeight}px`;
  }

  function getProjectileMarker(index) {
    let marker = projectileMarkers[index];
    if (!marker) {
      marker = documentRoot.createElement("span");
      marker.className = "map-projectile-marker";
      marker.innerHTML = `
        <span class="map-projectile-marker-line" aria-hidden="true"></span>
        <span class="map-projectile-marker-tip" aria-hidden="true"></span>
      `;
      marker.setAttribute("role", "img");
      layer.append(marker);
      projectileMarkers[index] = marker;
    }
    return marker;
  }

  function getPathMarker(npc) {
    let marker = pathMarkers.get(npc.index);
    if (!marker) {
      marker = documentRoot.createElement("div");
      marker.className = "map-npc-path";
      marker.innerHTML = '<svg aria-hidden="true"><polyline></polyline></svg>';
      layer.append(marker);
      pathMarkers.set(npc.index, marker);
    }
    return marker;
  }

  function updatePath(npc, project, getColor, includeTarget) {
    const waypoints = Array.isArray(npc.navPath) ? npc.navPath : [];
    const packed = !includeTarget && !npc.renderActive &&
      npc.playerRecruitmentMapPath instanceof Float32Array
      ? npc.playerRecruitmentMapPath : null;
    const waypointCount = packed ? packed.length / 2 : waypoints.length;
    const targetX = Number.isFinite(npc.movementTargetX)
      ? npc.movementTargetX
      : Number.isFinite(npc.goalX) ? npc.goalX : null;
    const targetZ = Number.isFinite(npc.movementTargetZ)
      ? npc.movementTargetZ
      : Number.isFinite(npc.goalZ) ? npc.goalZ : null;
    const addTarget = targetX !== null && targetZ !== null &&
      (includeTarget || (waypointCount === 0 && npc.moving));
    if (waypointCount === 0 && !addTarget) return;

    const coordinates = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    function addPoint(x, y, z) {
      const point = project(x, y, z);
      if (!point || point.z < -1 || point.z > 1 ||
          !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
          (includeTarget && (Math.abs(point.x) > 1.12 || Math.abs(point.y) > 1.12))) return;
      const screenX = (point.x * 0.5 + 0.5) * window.innerWidth;
      const screenY = (-point.y * 0.5 + 0.5) * window.innerHeight;
      minX = Math.min(minX, screenX);
      maxX = Math.max(maxX, screenX);
      minY = Math.min(minY, screenY);
      maxY = Math.max(maxY, screenY);
      coordinates.push(`${screenX},${screenY}`);
    }
    addPoint(npc.x, npc.groundY, npc.z);
    if (packed) {
      for (let i = 0; i < packed.length; i += 2) {
        addPoint(packed[i], npc.groundY, packed[i + 1]);
      }
    } else {
      for (const waypoint of waypoints) {
        addPoint(waypoint.x, waypoint.y ?? npc.groundY, waypoint.z);
      }
    }
    const lastX = packed && packed.length > 0
      ? packed[packed.length - 2] : waypoints[waypoints.length - 1]?.x ?? npc.x;
    const lastZ = packed && packed.length > 0
      ? packed[packed.length - 1] : waypoints[waypoints.length - 1]?.z ?? npc.z;
    if (addTarget && Math.hypot(targetX - lastX, targetZ - lastZ) > 0.35) {
      addPoint(targetX, npc.groundY, targetZ);
    }
    if (coordinates.length < 2 || maxX < 0 || minX > window.innerWidth ||
        maxY < 0 || minY > window.innerHeight) return;

    const pathMarker = getPathMarker(npc);
    pathMarker.hidden = false;
    pathMarker.style.setProperty("--npc-path-color", getColor(npc));
    const svg = pathMarker.querySelector("svg");
    const polyline = pathMarker.querySelector("polyline");
    svg.setAttribute("viewBox", `0 0 ${window.innerWidth} ${window.innerHeight}`);
    svg.style.width = `${window.innerWidth}px`;
    svg.style.height = `${window.innerHeight}px`;
    polyline.setAttribute("points", coordinates.join(" "));
  }

  function updateVisible(options) {
    const { npcs, isVisible, project, getColor, getFactionLabel } = options;
    if (layer.hidden) layer.hidden = false;
    for (const marker of markers.values()) {
      marker.hidden = true;
      marker.mapActive = false;
    }
    for (const marker of pathMarkers.values()) marker.hidden = true;

    for (const npc of npcs) {
      if (npc?.alive && npc.role === "soldier" && npc.playerRecruited) {
        updatePath(npc, project, getColor, false);
      }
      if (
        !npc?.alive ||
        (npc.role !== "soldier" && npc.role !== "bandit") ||
        npc.weaponType < 0 ||
        !isVisible(npc)
      ) continue;
      const marker = getMarker(npc);
      marker.mapNPC = npc;
      marker.mapActive = true;
      placeMarker(marker, project(npc.x, npc.groundY, npc.z));
      marker.style.setProperty("--npc-faction-color", getColor(npc));
      setNPCMapMarkerLabel(marker, npc, getFactionLabel);
    }
    updateProjectiles(options);
  }

  function updatePositions(project) {
    if (layer.hidden) return;
    for (const marker of markers.values()) {
      if (!marker.mapActive) continue;
      const npc = marker.mapNPC;
      if (!npc?.alive) {
        marker.mapActive = false;
        marker.hidden = true;
        continue;
      }
      placeMarker(marker, project(npc.x, npc.groundY, npc.z));
    }
  }

  function update(options) {
    const { npcs, project, getColor, getFactionLabel, active } = options;
    if (!active) {
      hide();
      return;
    }
    if (layer.hidden) layer.hidden = false;

    const visibleIndices = new Set();
    for (const marker of pathMarkers.values()) marker.hidden = true;
    for (const npc of npcs) {
      if (
        !npc?.alive ||
        !["soldier", "bandit"].includes(npc.role) ||
        npc.weaponType < 0
      ) {
        const staleMarker = markers.get(npc?.index);
        if (staleMarker) {
          staleMarker.hidden = true;
          staleMarker.removeAttribute("aria-label");
        }
        const stalePath = pathMarkers.get(npc?.index);
        if (stalePath) {
          stalePath.hidden = true;
          stalePath.querySelector("polyline")?.removeAttribute("points");
        }
        continue;
      }
      const marker = getMarker(npc);
      const projected = project(npc.x, npc.groundY, npc.z);
      if (
        !projected ||
        projected.z < -1 ||
        projected.z > 1 ||
        Math.abs(projected.x) > 1.12 ||
        Math.abs(projected.y) > 1.12
      ) {
        marker.hidden = true;
        continue;
      }

      visibleIndices.add(npc.index);
      marker.hidden = false;
      marker.style.left = `${(projected.x * 0.5 + 0.5) * window.innerWidth}px`;
      marker.style.top = `${(-projected.y * 0.5 + 0.5) * window.innerHeight}px`;
      marker.style.setProperty("--npc-faction-color", getColor(npc));
      setNPCMapMarkerLabel(marker, npc, getFactionLabel);

      updatePath(npc, project, getColor, true);
    }

    for (const [index, marker] of markers) {
      if (!visibleIndices.has(index)) marker.hidden = true;
    }
    updateProjectiles(options);
  }

  function updateProjectiles({
    projectiles,
    projectileTrails,
    isProjectileVisible,
    project,
    getColor,
    getProjectileInfo,
    getFactionLabel,
  }) {
    let visibleProjectileCount = 0;
    const projectileCount = projectiles?.length ?? 0;
    const trailCount = projectileTrails?.length ?? 0;
    for (let index = 0; index < projectileCount + trailCount; index += 1) {
      const projectile = index < projectileCount
        ? projectiles[index]
        : projectileTrails[index - projectileCount];
      if (!projectile?.active || (isProjectileVisible && !isProjectileVisible(projectile))) continue;
      const info = getProjectileInfo(projectile);
      const projected = project(projectile.x, projectile.y, projectile.z);
      if (
        !info ||
        !projected ||
        projected.z < -1 ||
        projected.z > 1 ||
        Math.abs(projected.x) > 1.12 ||
        Math.abs(projected.y) > 1.12
      ) continue;
      const marker = getProjectileMarker(visibleProjectileCount);
      visibleProjectileCount += 1;
      marker.hidden = false;
      marker.style.left = `${(projected.x * 0.5 + 0.5) * window.innerWidth}px`;
      marker.style.top = `${(-projected.y * 0.5 + 0.5) * window.innerHeight}px`;
      marker.style.transform = `translate(-50%, -50%) rotate(${
        Math.atan2(
          projectile.direction.z,
          projectile.direction.x,
        ) * 180 / Math.PI
      }deg)`;
      marker.style.setProperty("--projectile-faction-color", getColor(info.shooter));
      marker.setAttribute(
        "aria-label",
        `${getFactionLabel(info.shooter)}${info.kind === "bolt" ? "弩矢" : "箭矢"}`,
      );
    }
    for (
      let index = visibleProjectileCount;
      index < projectileMarkers.length;
      index += 1
    ) {
      projectileMarkers[index].hidden = true;
    }
  }

  function dispose() {
    markers.clear();
    projectileMarkers.length = 0;
    pathMarkers.clear();
    layer.remove();
  }

  return { update, updateVisible, updatePositions, hide, dispose };
}
