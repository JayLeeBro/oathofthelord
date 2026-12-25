const NOMAD_MOUNT_MAX_HEALTH = 100;
const HORSE_FALL_SECONDS = 0.8;
const HORSE_ESCAPE_MILLISECONDS = 15000;

export function createNomadMountState() {
  return {
    phase: "mounted",
    health: NOMAD_MOUNT_MAX_HEALTH,
    corpseRemaining: 0,
    fallProgress: 0,
    escapeExpiresAt: 0,
    revision: 0,
  };
}

export function damageNomadMount(mount, damage, corpseLifetime) {
  if (!Number.isFinite(damage) || damage <= 0) {
    throw new RangeError("Mount damage must be a positive finite number.");
  }
  if (!Number.isFinite(corpseLifetime) || corpseLifetime <= 0) {
    throw new RangeError("Mount corpse lifetime must be a positive finite number.");
  }
  if (mount.phase !== "mounted" && mount.phase !== "fleeing") return false;
  mount.health = Math.max(0, mount.health - damage);
  mount.revision += 1;
  if (mount.health === 0) {
    mount.phase = "dead";
    mount.corpseRemaining = corpseLifetime;
    mount.fallProgress = 0;
    mount.escapeExpiresAt = 0;
  }
  return true;
}

export function releaseNomadMount(mount, now = Date.now()) {
  if (mount.phase !== "mounted") return false;
  if (!Number.isFinite(now)) throw new RangeError("Invalid mount escape start time.");
  mount.phase = "fleeing";
  mount.escapeExpiresAt = now + HORSE_ESCAPE_MILLISECONDS;
  mount.revision += 1;
  return true;
}

export function updateNomadMountEscapeLifetime(mount, now = Date.now()) {
  if (!Number.isFinite(now)) throw new RangeError("Invalid mount escape update time.");
  if (mount.phase !== "fleeing" || now < mount.escapeExpiresAt) return false;
  return finishNomadMountEscape(mount);
}

export function finishNomadMountEscape(mount) {
  if (mount.phase !== "fleeing") return false;
  mount.phase = "removed";
  return true;
}

export function updateNomadMountCorpse(mount, delta) {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Mount update delta must be a non-negative finite number.");
  }
  if (mount.phase !== "dead") return false;
  mount.fallProgress = Math.min(1, mount.fallProgress + delta / HORSE_FALL_SECONDS);
  mount.corpseRemaining = Math.max(0, mount.corpseRemaining - delta);
  if (mount.corpseRemaining === 0) {
    mount.phase = "removed";
    return true;
  }
  return false;
}

export function applyNomadMountWorldState(mount, incoming) {
  if (incoming.revision <= mount.revision) return;
  mount.phase = incoming.phase;
  mount.health = incoming.health;
  mount.corpseRemaining = incoming.corpseRemaining;
  mount.fallProgress = incoming.fallProgress;
  mount.escapeExpiresAt = incoming.escapeExpiresAt;
  mount.revision = incoming.revision;
}

export function applyNomadMountWorkerState(mount, incoming) {
  // Damage and rider changes belong to the main thread; only progress returns from the worker.
  if (incoming.revision !== mount.revision) return;
  if (mount.phase === "dead" && (incoming.phase === "dead" || incoming.phase === "removed")) {
    mount.corpseRemaining = Math.min(mount.corpseRemaining, incoming.corpseRemaining);
    mount.fallProgress = Math.max(mount.fallProgress, incoming.fallProgress);
    if (incoming.phase === "removed") mount.phase = "removed";
  } else if (mount.phase === "fleeing" && incoming.phase === "removed") {
    mount.phase = "removed";
  }
}
