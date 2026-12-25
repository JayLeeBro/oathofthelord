import { createNomadMountState } from "./nomad-mount.js";

function randomUnit(random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Nomadic bandit random values must be in [0, 1).");
  }
  return value;
}

export function createNomadBanditProfile(random) {
  const weapons = [0, 1, 3];
  const weaponType = weapons[Math.floor(randomUnit(random) * weapons.length)];
  const soldierType = randomUnit(random) < 0.5 ? -1 : 0;
  const carriesShield = weaponType === 1 && randomUnit(random) < 0.5;
  return {
    role: "bandit",
    faction: "nomad-bandit",
    nomadBandit: true,
    soldierType,
    helmetType: -1,
    weaponType,
    primaryWeaponType: weaponType,
    carriesShield,
    mount: createNomadMountState(),
  };
}
