export const PLAYER_RUN_SPEED = 8.2;

export function getHorseRidingSpeed(playerRunSpeed, fast) {
  return playerRunSpeed * (fast ? 1.5 : 1);
}
