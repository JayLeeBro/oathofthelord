export function countLivingTerritoryCitizens(citizens) {
  let count = 0;
  for (const citizen of citizens) {
    if (
      citizen.alive &&
      citizen.role === "civilian" &&
      citizen.profession !== "artisan" &&
      citizen.profession !== "chef"
    ) count += 1;
  }
  return count;
}

export function getTerritoryDefeatReason(population, castleOwner) {
  if (castleOwner !== "lord") return "castle";
  if (population === 0) return "population";
  return null;
}

export function hasLordCapturedAllCastles(centralCastleOwner, outlyingCastles) {
  return (
    centralCastleOwner === "lord" &&
    outlyingCastles.every((castle) => castle.faction === "lord")
  );
}
