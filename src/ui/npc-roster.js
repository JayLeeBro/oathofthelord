export function formatOutlyingGarrisonRoster(castles, npcs) {
  const counts = new Map(
    castles.map((castle) => [castle.id, { ground: 0, wall: 0 }]),
  );
  for (const npc of npcs) {
    if (!npc.alive || (npc.role !== "soldier" && npc.role !== "bandit")) continue;
    const count = counts.get(npc.homeCastleId);
    if (count && (npc.garrisonLevel === "ground" || npc.garrisonLevel === "wall")) {
      count[npc.garrisonLevel] += 1;
    }
  }
  return castles.map((castle) => {
    const count = counts.get(castle.id);
    return `${castle.name} 地面 ${count.ground} · 城牆 ${count.wall}`;
  }).join("\n");
}
