export const FACTIONS = Object.freeze({
  lord: Object.freeze({
    id: "lord",
    name: "領主派",
    armyName: "領主軍",
    role: "soldier",
  }),
  bandit: Object.freeze({
    id: "bandit",
    name: "強盜",
    armyName: "強盜",
    role: "bandit",
  }),
  "nomad-bandit": Object.freeze({
    id: "nomad-bandit",
    name: "游牧盜匪派",
    armyName: "游牧盜匪",
    role: "bandit",
  }),
  "emerald-covenant": Object.freeze({
    id: "emerald-covenant",
    name: "翠林盟",
    armyName: "翠林盟",
    role: "soldier",
  }),
  "redstone-legion": Object.freeze({
    id: "redstone-legion",
    name: "赤岩軍",
    armyName: "赤岩軍",
    role: "soldier",
  }),
  "frostwolf-clan": Object.freeze({
    id: "frostwolf-clan",
    name: "霜狼部",
    armyName: "霜狼部",
    role: "soldier",
  }),
  "sundune-houses": Object.freeze({
    id: "sundune-houses",
    name: "暮砂會",
    armyName: "暮砂會",
    role: "soldier",
  }),
});

export function getFactionDefinition(factionId) {
  return FACTIONS[factionId] ?? null;
}

export function getFactionRole(factionId) {
  return getFactionDefinition(factionId)?.role ?? null;
}

export function getFactionName(factionId) {
  return getFactionDefinition(factionId)?.name ?? factionId ?? "未知派系";
}

export function getFactionArmyName(factionId) {
  return getFactionDefinition(factionId)?.armyName ?? factionId ?? "未知軍隊";
}

export function getOtherCastleAttackFactions(defenderFactionId) {
  return Object.freeze(
    Object.values(FACTIONS)
      .map((faction) => faction.id)
      .filter((factionId) => factionId !== defenderFactionId),
  );
}
