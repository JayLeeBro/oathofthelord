import {
  applyNomadMountWorldState,
  updateNomadMountCorpse,
  updateNomadMountEscapeLifetime,
} from "../entities/nomad-mount.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "../core/horse-movement-speed.js";

const ESCAPE_SPEED = getHorseRidingSpeed(PLAYER_RUN_SPEED, false);

export function createOffscreenNomadMountSimulation({
  ensurePath,
  isSegmentWalkable,
  sampleGroundHeight,
  findRecoveryPoint,
  now = Date.now,
}) {
  const mounts = new Map();
  const lastHandoffs = new Map();
  const updateOrder = [];
  let updateOffset = 0;

  function validState(state) {
    return state && Number.isSafeInteger(state.revision) && state.revision >= 0 &&
      ["fleeing", "dead", "removed"].includes(state.phase) &&
      Number.isFinite(state.health) && state.health >= 0 &&
      Number.isFinite(state.corpseRemaining) && state.corpseRemaining >= 0 &&
      Number.isFinite(state.fallProgress) && state.fallProgress >= 0 && state.fallProgress <= 1 &&
      (state.phase !== "fleeing" || (state.health > 0 && Number.isFinite(state.escapeExpiresAt))) &&
      (state.phase !== "dead" || state.health === 0);
  }

  function sleep(message) {
    if (
      !Number.isSafeInteger(message.index) || message.index < 0 ||
      !Number.isSafeInteger(message.generation) || message.generation < 0 ||
      !Number.isSafeInteger(message.handoffId) || message.handoffId < 1 ||
      !validState(message.state) || message.state.phase === "removed" ||
      !Number.isFinite(message.x) || !Number.isFinite(message.z) ||
      !Number.isFinite(message.groundY) || !Number.isFinite(message.heading) ||
      (message.state.phase === "fleeing" && (
        !message.navigation || !Number.isFinite(message.goalX) ||
        !Number.isFinite(message.goalZ) ||
        (message.speed !== undefined && message.speed !== ESCAPE_SPEED)
      ))
    ) {
      throw new TypeError("Invalid offscreen nomad mount handoff.");
    }
    if (mounts.has(message.index) || message.handoffId <= (lastHandoffs.get(message.index) ?? 0)) {
      throw new Error("Nomad mount handoff is already active or stale.");
    }
    lastHandoffs.set(message.index, message.handoffId);
    mounts.set(message.index, {
      index: message.index,
      generation: message.generation,
      handoffId: message.handoffId,
      sequence: 0,
      state: { ...message.state },
      x: message.x,
      z: message.z,
      groundY: message.groundY,
      heading: message.heading,
      goalX: message.goalX,
      goalZ: message.goalZ,
      speed: ESCAPE_SPEED,
      navigation: message.navigation,
      path: [],
      pathGoalKey: "",
      pathReplanRemaining: 0,
      stuckSeconds: 0,
      stuckWarning: false,
      moving: false,
    });
  }

  function matching(message) {
    const mount = mounts.get(message.index);
    return mount &&
      mount.generation === message.generation &&
      mount.handoffId === message.handoffId ? mount : null;
  }

  function sync(message) {
    const mount = matching(message);
    if (!mount) return false;
    if (!validState(message.state)) throw new TypeError("Invalid authoritative nomad mount state.");
    if (message.state.revision <= mount.state.revision) return false;
    if (mount.state.phase === "dead" && message.state.phase === "fleeing") {
      throw new Error("A dead nomad mount cannot be revived.");
    }
    if (
      message.state.phase === "dead" &&
      (!Number.isFinite(message.x) || !Number.isFinite(message.z) ||
        !Number.isFinite(message.groundY) || !Number.isFinite(message.heading))
    ) throw new TypeError("A dead mount requires its authoritative position.");
    applyNomadMountWorldState(mount.state, message.state);
    if (mount.state.phase === "dead") {
      mount.x = message.x;
      mount.z = message.z;
      mount.groundY = message.groundY;
      mount.heading = message.heading;
      mount.path.length = 0;
      mount.moving = false;
    }
    return true;
  }

  function snapshot(mount) {
    return {
      index: mount.index,
      generation: mount.generation,
      handoffId: mount.handoffId,
      sequence: mount.sequence,
      x: mount.x,
      z: mount.z,
      groundY: mount.groundY,
      heading: mount.heading,
      moving: mount.moving,
      state: { ...mount.state },
    };
  }

  function wake(message) {
    const mount = matching(message);
    if (!mount) return null;
    mounts.delete(mount.index);
    const index = updateOrder.indexOf(mount);
    if (index >= 0) updateOrder.splice(index, 1);
    return snapshot(mount);
  }

  function retire(message) {
    const active = mounts.get(message.index);
    if (active) {
      if (
        matching(message) !== active || active.state.phase !== "removed" ||
        active.state.revision !== message.revision
      ) return false;
      mounts.delete(message.index);
    } else if (lastHandoffs.get(message.index) !== message.handoffId) {
      return false;
    }
    lastHandoffs.delete(message.index);
    const index = updateOrder.indexOf(active);
    if (index >= 0) updateOrder.splice(index, 1);
    return true;
  }

  function tick(delta) {
    if (!Number.isFinite(delta) || delta < 0) throw new RangeError("Invalid mount simulation delta.");
    const updates = [];
    const currentTime = now();
    updateOrder.length = 0;
    for (const mount of mounts.values()) updateOrder.push(mount);
    const count = updateOrder.length;
    for (let i = 0; i < count; i += 1) {
      const mount = updateOrder[(updateOffset + i) % count];
      if (mount.state.phase === "dead") {
        updateNomadMountCorpse(mount.state, delta);
      } else if (mount.state.phase === "fleeing") {
        const distanceToGoal = Math.hypot(mount.goalX - mount.x, mount.goalZ - mount.z);
        if (updateNomadMountEscapeLifetime(mount.state, currentTime) || distanceToGoal <= 0.75) {
          mount.moving = false;
        } else {
          if (ensurePath(mount) === false) {
            mount.moving = false;
            mount.sequence += 1;
            updates.push(snapshot(mount));
            continue;
          }
          while (mount.path.length > 0 &&
            Math.hypot(mount.path[0].x - mount.x, mount.path[0].z - mount.z) < 0.3) {
            mount.path.shift();
          }
          const waypoint = mount.path[0];
          const dx = waypoint ? waypoint.x - mount.x : 0;
          const dz = waypoint ? waypoint.z - mount.z : 0;
          const distance = Math.hypot(dx, dz);
          const step = Math.min(distance, mount.speed * delta);
          const nextX = distance > 0 ? mount.x + dx / distance * step : mount.x;
          const nextZ = distance > 0 ? mount.z + dz / distance * step : mount.z;
          mount.moving = step > 0 &&
            isSegmentWalkable(mount.navigation, mount.x, mount.z, nextX, nextZ);
          if (mount.moving) {
            mount.x = nextX;
            mount.z = nextZ;
            mount.heading = Math.atan2(-dx, -dz);
            mount.groundY = sampleGroundHeight(mount.navigation, nextX, nextZ);
            mount.stuckSeconds = 0;
            mount.stuckWarning = false;
          } else {
            mount.stuckSeconds += delta;
            if (waypoint) {
              mount.path.length = 0;
              mount.pathGoalKey = "";
              mount.pathReplanRemaining = 0;
            }
            if (mount.stuckSeconds >= 3) {
              const recovery = findRecoveryPoint(mount);
              if (recovery) {
                mount.path.length = 0;
                mount.path.push(recovery);
                mount.pathGoalKey = `${mount.goalX.toFixed(1)}:${mount.goalZ.toFixed(1)}`;
              } else if (!mount.stuckWarning) {
                console.warn("Offscreen nomad mount could not find a walkable escape route.", mount.index);
                mount.stuckWarning = true;
              }
              mount.stuckSeconds = 0;
            }
          }
        }
      }
      mount.sequence += 1;
      updates.push(snapshot(mount));
    }
    if (count > 0) updateOffset = (updateOffset + 1) % count;
    return updates;
  }

  return {
    sleep,
    sync,
    wake,
    retire,
    tick,
    get: (index) => mounts.get(index),
    owns: (mount) => mounts.get(mount.index) === mount && mount.state.phase === "fleeing",
  };
}
