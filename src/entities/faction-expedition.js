export const FACTION_EXPEDITION_POLICY = Object.freeze({
  initialMinimum: 6,
  initialMaximum: 12,
  initialDelaySeconds: 60,
  spawnMinimumSeconds: 180,
  spawnMaximumSeconds: 600,
  maximumAlive: 30,
});

export function getInitialFactionExpeditionCount(randomValue = Math.random()) {
  const normalized = Math.max(0, Math.min(0.999999999, randomValue));
  return FACTION_EXPEDITION_POLICY.initialMinimum +
    Math.floor(
      normalized *
        (
          FACTION_EXPEDITION_POLICY.initialMaximum -
          FACTION_EXPEDITION_POLICY.initialMinimum +
          1
        ),
    );
}

export function getNextFactionExpeditionDelay(randomValue = Math.random()) {
  const normalized = Math.max(0, Math.min(1, randomValue));
  return FACTION_EXPEDITION_POLICY.spawnMinimumSeconds +
    normalized *
      (
        FACTION_EXPEDITION_POLICY.spawnMaximumSeconds -
        FACTION_EXPEDITION_POLICY.spawnMinimumSeconds
      );
}

export function chooseFactionExpeditionRoute(
  castles,
  faction,
  randomValue = Math.random(),
  isSourceAvailable = () => true,
) {
  const sources = (castles ?? []).filter(
    (castle) => castle.faction === faction && isSourceAvailable(castle),
  );
  const targets = (castles ?? []).filter((castle) => castle.faction !== faction);
  if (sources.length === 0 || targets.length === 0) return null;
  const pick = (items) =>
    items[Math.min(
      items.length - 1,
      Math.floor(Math.max(0, randomValue()) * items.length),
    )];
  return { source: pick(sources), target: pick(targets) };
}

export function chooseFactionExpeditionTarget(
  castles,
  faction,
  randomValue = Math.random(),
) {
  const targets = (castles ?? []).filter((castle) => castle.faction !== faction);
  if (targets.length === 0) return null;
  return targets[Math.min(
    targets.length - 1,
    Math.floor(Math.max(0, randomValue()) * targets.length),
  )];
}

export function countAliveFactionExpeditions(npcs, faction) {
  let count = 0;
  for (const npc of npcs ?? []) {
    if (
      npc?.alive &&
      !npc.manualSpawnKind &&
      npc.factionExpedition === true &&
      !npc.occupationGarrison &&
      npc.faction === faction
    ) count += 1;
  }
  return count;
}
