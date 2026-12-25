export { getHorseRidingSpeed } from "../core/horse-movement-speed.js";

export const HORSE_RIDER_HEIGHT = 1;
export const HORSE_RIDER_COLLISION_HEIGHT = 3.1;
export const HORSE_COLLISION_RADIUS = 0.55;
export const HORSE_NPC_PUSH_RADIUS = 1.05;

const HORSE_RIDER_TURN_LIMIT = Math.PI * 0.75;

export function clampHorseRiderAim(horseHeading, aimHeading) {
  const difference = Math.atan2(
    Math.sin(aimHeading - horseHeading),
    Math.cos(aimHeading - horseHeading),
  );
  return horseHeading + Math.max(-HORSE_RIDER_TURN_LIMIT, Math.min(HORSE_RIDER_TURN_LIMIT, difference));
}

export function turnHorseRiderCamera(horseHeading, currentHeading, delta) {
  const difference = clampHorseRiderAim(horseHeading, currentHeading) - horseHeading + delta;
  return horseHeading + Math.max(-HORSE_RIDER_TURN_LIMIT, Math.min(HORSE_RIDER_TURN_LIMIT, difference));
}

export function turnHorseToward(current, target, delta) {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  const maxTurn = 2.4 * Math.max(0, delta);
  return current + Math.max(-maxTurn, Math.min(maxTurn, difference));
}

export function createHorseRiding({
  player,
  horse,
  playerVisual,
  playerHeightScale,
  setHorseBlocking,
  canPlaceHorse,
  canDismountAt,
  getTerrainHeight,
  maxStepHeight,
  onMountedChange = () => {},
}) {
  let mounted = false;

  function isNearby(facingAngle) {
    if (!horse) return false;
    const dx = horse.position.x - player.position.x;
    const dz = horse.position.z - player.position.z;
    const distanceSquared = dx * dx + dz * dz;
    return distanceSquared <= 2.6 * 2.6 &&
      Math.abs(horse.position.y - player.position.y) <= 1 &&
      (distanceSquared < 0.01 ||
        (-Math.sin(facingAngle) * dx - Math.cos(facingAngle) * dz) > 0);
  }

  function mount() {
    if (mounted || !horse) return false;
    setHorseBlocking(false);
    if (!canPlaceHorse(horse.position.x, horse.position.z, horse.position.y, horse.rotation.y)) {
      setHorseBlocking(true);
      return false;
    }
    player.position.copy(horse.position);
    playerVisual.position.y = HORSE_RIDER_HEIGHT / playerHeightScale;
    mounted = true;
    onMountedChange(true);
    return true;
  }

  function dismount(force = false) {
    if (!mounted) return false;
    const angle = horse.rotation.y;
    for (let index = 0; index < 8; index += 1) {
      const direction = angle + Math.PI / 2 + index * Math.PI / 4;
      const x = horse.position.x + Math.sin(direction) * 1.8;
      const z = horse.position.z + Math.cos(direction) * 1.8;
      const y = getTerrainHeight(x, z);
      if (Math.abs(y - horse.position.y) > maxStepHeight ||
          !canDismountAt(x, z, y)) continue;
      player.position.set(x, y, z);
      playerVisual.position.y = 0;
      mounted = false;
      if (!force) setHorseBlocking(true);
      onMountedChange(false);
      return true;
    }
    if (force) {
      player.position.copy(horse.position);
      playerVisual.position.y = 0;
      mounted = false;
      onMountedChange(false);
      return true;
    }
    return false;
  }

  function syncHorse(heading) {
    if (!mounted) return;
    horse.position.copy(player.position);
    horse.rotation.y = heading;
  }

  return {
    get mounted() { return mounted; },
    isNearby,
    mount,
    dismount,
    forceDismount: () => dismount(true),
    setHorse(nextHorse) {
      if (mounted) throw new Error("Cannot replace a mounted horse.");
      horse = nextHorse;
    },
    syncHorse,
  };
}
