import { createNomadMountRegistry } from "./nomad-mount-registry.js";
import {
  applyNomadMountWorkerState,
  updateNomadMountCorpse,
  updateNomadMountEscapeLifetime,
} from "../entities/nomad-mount.js";

export function createNomadMountCorpses({
  getWorker, isVisible, draw, hide, moveVisible, createNavigation, onRetire, reserveInstances,
  now = Date.now,
}) {
  const registry = createNomadMountRegistry();
  const corpses = [];
  const visible = [];

  function removeVisible(mount) {
    if (!mount.corpseVisible) return;
    hide(mount.index);
    mount.corpseVisible = false;
    mount.corpseDrawn = false;
    const index = visible.indexOf(mount);
    if (index >= 0) visible.splice(index, 1);
  }

  function retire(mount) {
    removeVisible(mount);
    const worker = getWorker();
    if (worker && mount.handoffId > 0) {
      worker.postMessage({
        type: "nomad-mount-retire",
        index: mount.index,
        generation: mount.generation,
        handoffId: mount.handoffId,
        revision: mount.state.revision,
      });
    }
    registry.retire(mount);
    onRetire?.(mount);
    const index = corpses.indexOf(mount);
    if (index >= 0) corpses.splice(index, 1);
  }

  function updateVisibility(mount) {
    const shouldShow = isVisible(mount.x, mount.z, mount.groundY);
    const worker = getWorker();
    if (shouldShow) {
      if (mount.owner === "worker") {
        mount.owner = "waking";
        worker.postMessage({
          type: "nomad-mount-wake",
          index: mount.index,
          generation: mount.generation,
          handoffId: mount.handoffId,
        });
      } else if (mount.owner === "main" && !mount.corpseVisible) {
        mount.corpseVisible = true;
        visible.push(mount);
      }
    } else {
      removeVisible(mount);
      if (mount.owner === "main" && worker) {
        mount.owner = "worker";
        mount.handoffId += 1;
        mount.sequence = -1;
        worker.postMessage({
          type: "nomad-mount-sleep",
          index: mount.index,
          generation: mount.generation,
          handoffId: mount.handoffId,
          x: mount.x,
          z: mount.z,
          groundY: mount.groundY,
          heading: mount.heading,
          state: mount.state,
          ...(mount.state.phase === "fleeing" ? {
            goalX: mount.goalX,
            goalZ: mount.goalZ,
            navigation: mount.navigation,
          } : {}),
        });
      }
    }
  }

  function release(rider, goalX, goalZ) {
    if (
      rider.mount?.phase !== "mounted" ||
      !Number.isFinite(goalX) || !Number.isFinite(goalZ)
    ) {
      throw new TypeError("A mounted nomad and finite escape destination are required.");
    }
    const mount = registry.register(rider);
    registry.release(mount, rider, now());
    mount.goalX = goalX;
    mount.goalZ = goalZ;
    mount.navigation = createNavigation?.(rider, goalX, goalZ);
    if (!mount.navigation) throw new Error("Nomad mount escape navigation is unavailable.");
    mount.movementTargetX = goalX;
    mount.movementTargetZ = goalZ;
    mount.navTargetX = goalX;
    mount.navTargetZ = goalZ;
    mount.owner = "main";
    mount.handoffId = 0;
    mount.sequence = -1;
    mount.corpseVisible = false;
    mount.corpseDrawn = false;
    mount.moving = false;
    rider.mountDetached = true;
    corpses.push(mount);
    reserveInstances?.(registry.size);
    updateVisibility(mount);
    return mount;
  }

  function add(rider, damage, corpseLifetime) {
    if (rider.mount?.phase !== "mounted" || damage < rider.mount.health) {
      throw new Error("A lethal hit on a mounted horse is required.");
    }
    const mount = registry.register(rider);
    registry.damage(mount, rider, damage, corpseLifetime);
    mount.owner = "main";
    mount.handoffId = 0;
    mount.sequence = -1;
    mount.corpseVisible = false;
    mount.corpseDrawn = false;
    rider.mountDetached = true;
    corpses.push(mount);
    reserveInstances?.(registry.size);
    updateVisibility(mount);
    return mount;
  }

  function refreshVisibility() {
    for (let index = 0; index < corpses.length; index += 1) {
      updateVisibility(corpses[index]);
    }
  }

  function applySnapshot(mount, snapshot) {
    if (snapshot.state.revision !== mount.state.revision) return;
    applyNomadMountWorkerState(mount.state, snapshot.state);
    mount.x = snapshot.x;
    mount.z = snapshot.z;
    mount.groundY = snapshot.groundY;
    mount.heading = snapshot.heading;
    mount.moving = snapshot.moving;
    mount.sequence = snapshot.sequence;
  }

  function handleUpdates(updates) {
    for (const snapshot of updates) {
      const mount = registry.getMatching(snapshot.index, snapshot.generation);
      if (!mount || (mount.owner !== "worker" && mount.owner !== "waking") ||
          mount.handoffId !== snapshot.handoffId || snapshot.sequence <= mount.sequence ||
          snapshot.state.revision !== mount.state.revision) continue;
      applySnapshot(mount, snapshot);
      if (mount.state.phase === "removed") retire(mount);
    }
  }

  function handleWake(message) {
    const mount = registry.getMatching(message.index, message.generation);
    if (!mount || mount.owner !== "waking" || mount.handoffId !== message.handoffId) return;
    if (!message.state) {
      console.error("Nomad mount wake returned no state.", message.index);
    } else if (message.state.sequence >= mount.sequence) {
      applySnapshot(mount, message.state);
    }
    mount.owner = "main";
    if (mount.state.phase === "removed") retire(mount);
    else updateVisibility(mount);
  }

  function tickVisible(delta, time) {
    const currentTime = now();
    for (let index = visible.length - 1; index >= 0; index -= 1) {
      const mount = visible[index];
      const needsDraw = !mount.corpseDrawn || mount.state.fallProgress < 1;
      if (mount.state.phase === "fleeing") {
        if (!updateNomadMountEscapeLifetime(mount.state, currentTime)) {
          moveVisible?.(mount, delta);
        }
        if (mount.state.phase !== "removed") {
          draw(mount, time, mount.moving, false, false);
          mount.corpseDrawn = true;
        }
      } else {
        updateNomadMountCorpse(mount.state, delta);
      }
      if (mount.state.phase === "removed") retire(mount);
      else if (needsDraw) {
        if (mount.state.phase !== "fleeing") {
          draw(mount, time, false, false, true);
          mount.corpseDrawn = true;
        }
      }
    }
  }

  function tickWithoutWorker(delta) {
    if (getWorker()) return;
    const currentTime = now();
    for (let index = corpses.length - 1; index >= 0; index -= 1) {
      const mount = corpses[index];
      if (mount.corpseVisible) continue;
      if (mount.state.phase === "fleeing") {
        if (!updateNomadMountEscapeLifetime(mount.state, currentTime)) {
          moveVisible?.(mount, delta);
        }
      }
      else updateNomadMountCorpse(mount.state, delta);
      if (mount.state.phase === "removed") retire(mount);
    }
  }

  function workerUnavailable() {
    for (let index = 0; index < corpses.length; index += 1) {
      const mount = corpses[index];
      mount.owner = "main";
      updateVisibility(mount);
    }
  }

  return {
    add, release, refreshVisibility, handleUpdates, handleWake, tickVisible,
    tickWithoutWorker, workerUnavailable, forEach: registry.forEach,
  };
}
