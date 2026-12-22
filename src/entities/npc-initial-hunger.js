export function getInitialSoldierHunger(random = Math.random) {
  return 5 + Math.floor(random() * 96);
}

export function createInitialSoldierHungerAssigner(random = Math.random) {
  const initializedArmorTypes = new Set();
  return (soldierType) => {
    if (
      Number.isInteger(soldierType) &&
      soldierType >= 0 &&
      soldierType <= 2 &&
      !initializedArmorTypes.has(soldierType)
    ) {
      initializedArmorTypes.add(soldierType);
      return 10;
    }
    return getInitialSoldierHunger(random);
  };
}
