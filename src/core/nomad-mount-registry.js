import { damageNomadMount, releaseNomadMount } from "../entities/nomad-mount.js";

const FIRST_MOUNT_INDEX = 1073741824;
const LAST_MOUNT_INDEX = 2147483645;

function validPose(rider) {
  return Number.isFinite(rider.x) && Number.isFinite(rider.z) &&
    Number.isFinite(rider.groundY) && Number.isFinite(rider.heading);
}

export function createNomadMountRegistry() {
  const mounts = new Map();
  const byRider = new Map();
  const lastRiderGeneration = new Map();
  let nextIndex = FIRST_MOUNT_INDEX;

  function register(rider) {
    if (
      !rider?.nomadBandit ||
      !Number.isSafeInteger(rider.index) || rider.index < 0 || rider.index >= FIRST_MOUNT_INDEX ||
      !Number.isSafeInteger(rider.generation) || rider.generation < 0 ||
      rider.faction !== "nomad-bandit" ||
      !rider.mount || rider.mount.phase !== "mounted" ||
      !Number.isFinite(rider.mount.health) || rider.mount.health <= 0 ||
      !Number.isSafeInteger(rider.mount.revision) || rider.mount.revision < 0 ||
      !validPose(rider)
    ) {
      throw new TypeError("A mounted nomad with a valid identity and position is required.");
    }
    if (nextIndex > LAST_MOUNT_INDEX) throw new RangeError("Nomad mount combatant indices exhausted.");
    const lastGeneration = lastRiderGeneration.get(rider.index);
    if (lastGeneration !== undefined && rider.generation <= lastGeneration) {
      throw new Error("This rider generation already had a registered mount.");
    }
    let generations = byRider.get(rider.index);
    if (!generations) {
      generations = new Map();
      byRider.set(rider.index, generations);
    }
    const state = rider.mount;
    const mount = {
      index: nextIndex++,
      generation: 0,
      isNomadMount: true,
      role: "horse",
      faction: rider.faction,
      weaponType: 0,
      scale: rider.scale,
      homeCastleId: null,
      garrisonLevel: null,
      factionExpedition: false,
      aiState: "nomad-mount-flee",
      navPath: [],
      navPathPending: false,
      navPathRequestId: -1,
      navTargetX: rider.x,
      navTargetZ: rider.z,
      pendingNavTargetX: rider.x,
      pendingNavTargetZ: rider.z,
      navRetryTimer: 0,
      movementTargetX: rider.x,
      movementTargetZ: rider.z,
      moving: false,
      speed: rider.speed,
      stuckSeconds: 0,
      recoveryTargetX: NaN,
      recoveryTargetZ: NaN,
      recoverySide: (nextIndex & 1) === 0 ? 1 : -1,
      riderIndex: rider.index,
      riderGeneration: rider.generation,
      state,
      x: rider.x,
      z: rider.z,
      groundY: rider.groundY,
      heading: rider.heading,
      get health() { return state.health; },
      get alive() { return state.phase === "mounted" || state.phase === "fleeing"; },
    };
    mounts.set(mount.index, mount);
    generations.set(rider.generation, mount);
    lastRiderGeneration.set(rider.index, rider.generation);
    return mount;
  }

  function get(index) {
    return mounts.get(index) ?? null;
  }

  function getMatching(index, generation) {
    const mount = mounts.get(index);
    return mount && mount.generation === generation ? mount : null;
  }

  function getForRider(index, generation) {
    return byRider.get(index)?.get(generation) ?? null;
  }

  function syncMountedPose(mount, rider) {
    if (mounts.get(mount?.index) !== mount) throw new Error("Mount is not registered.");
    if (
      mount.state.phase !== "mounted" ||
      rider?.index !== mount.riderIndex ||
      rider.generation !== mount.riderGeneration ||
      rider.mount !== mount.state ||
      !validPose(rider)
    ) {
      throw new Error("Mounted pose must come from the matching rider generation.");
    }
    mount.x = rider.x;
    mount.z = rider.z;
    mount.groundY = rider.groundY;
    mount.heading = rider.heading;
  }

  function release(mount, rider, now) {
    syncMountedPose(mount, rider);
    return releaseNomadMount(mount.state, now);
  }

  function damage(mount, rider, amount, corpseLifetime) {
    if (mounts.get(mount?.index) !== mount) throw new Error("Mount is not registered.");
    if (mount.state.phase === "mounted") syncMountedPose(mount, rider);
    return damageNomadMount(mount.state, amount, corpseLifetime);
  }

  function retire(mount) {
    if (mounts.get(mount?.index) !== mount) return false;
    if (mount.state.phase !== "removed") {
      throw new Error("A live mount or unexpired mount corpse cannot be retired.");
    }
    mounts.delete(mount.index);
    const generations = byRider.get(mount.riderIndex);
    generations.delete(mount.riderGeneration);
    if (generations.size === 0) byRider.delete(mount.riderIndex);
    return true;
  }

  function forEach(callback) {
    mounts.forEach(callback);
  }

  return {
    register, get, getMatching, getForRider, syncMountedPose, release, damage,
    retire, forEach, get size() { return mounts.size; },
  };
}
