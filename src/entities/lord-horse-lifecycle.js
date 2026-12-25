export const LORD_HORSE_MAX_HEALTH = 150;
export const LORD_HORSE_RESPAWN_SECONDS = 300;
const LORD_HORSE_REGEN_INTERVAL_SECONDS = 20;

export function createLordHorseLifecycle({
  corpseLifetime,
  onHealthChanged,
  onDeath,
  onFall,
  onCorpseExpired,
  onRespawnDue,
}) {
  let health = LORD_HORSE_MAX_HEALTH;
  let deadElapsed = 0;
  let corpsePresent = false;
  let respawnRequested = false;
  let regenElapsed = 0;

  function damage(amount) {
    if (health <= 0 || !Number.isFinite(amount) || amount <= 0) return false;
    regenElapsed = 0;
    health = Math.max(0, health - amount);
    onHealthChanged(health);
    if (health === 0) {
      deadElapsed = 0;
      corpsePresent = true;
      respawnRequested = false;
      onDeath();
    }
    return true;
  }

  function update(delta) {
    if (health > 0) {
      if (health >= LORD_HORSE_MAX_HEALTH) {
        regenElapsed = 0;
        return;
      }
      regenElapsed += Math.max(0, delta);
      while (
        health < LORD_HORSE_MAX_HEALTH &&
        regenElapsed >= LORD_HORSE_REGEN_INTERVAL_SECONDS
      ) {
        regenElapsed -= LORD_HORSE_REGEN_INTERVAL_SECONDS;
        health = Math.min(LORD_HORSE_MAX_HEALTH, health + 1);
        onHealthChanged(health);
      }
      if (health >= LORD_HORSE_MAX_HEALTH) regenElapsed = 0;
      return;
    }
    deadElapsed += Math.max(0, delta);
    if (corpsePresent) {
      if (deadElapsed < 0.8) onFall(deadElapsed / 0.8);
      else if (deadElapsed - delta < 0.8) onFall(1);
      if (deadElapsed >= corpseLifetime) {
        corpsePresent = false;
        onCorpseExpired();
      }
    }
    if (deadElapsed >= LORD_HORSE_RESPAWN_SECONDS && !corpsePresent && !respawnRequested) {
      respawnRequested = true;
      onRespawnDue();
    }
  }

  function respawn() {
    if (health > 0 || !respawnRequested || corpsePresent) return false;
    health = LORD_HORSE_MAX_HEALTH;
    regenElapsed = 0;
    onHealthChanged(health);
    return true;
  }

  return {
    get health() { return health; },
    get alive() { return health > 0; },
    damage,
    update,
    respawn,
  };
}
