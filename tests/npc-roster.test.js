import test from "node:test";
import assert from "node:assert/strict";
import { formatOutlyingGarrisonRoster } from "../src/ui/npc-roster.js";

test("outlying garrison roster counts living ground and wall guards regardless of simulation frequency", () => {
  const castles = [{ id: "a", name: "甲城" }, { id: "b", name: "乙城" }];
  const guards = [
    { alive: true, role: "soldier", homeCastleId: "a", garrisonLevel: "ground", renderActive: true },
    { alive: true, role: "bandit", homeCastleId: "a", garrisonLevel: "wall", renderActive: false },
    { alive: true, role: "soldier", homeCastleId: "a", garrisonLevel: "ground", manualSpawnKind: "soldier" },
    { alive: false, role: "soldier", homeCastleId: "a", garrisonLevel: "wall" },
    { alive: true, role: "civilian", homeCastleId: "a", garrisonLevel: "ground" },
    { alive: true, role: "soldier", homeCastleId: "other", garrisonLevel: "wall" },
  ];
  assert.equal(
    formatOutlyingGarrisonRoster(castles, guards),
    "甲城 地面 2 · 城牆 1\n乙城 地面 0 · 城牆 0",
  );
  guards[1].alive = false;
  guards[0].homeCastleId = "b";
  assert.equal(
    formatOutlyingGarrisonRoster(castles, guards),
    "甲城 地面 1 · 城牆 0\n乙城 地面 1 · 城牆 0",
  );
});
