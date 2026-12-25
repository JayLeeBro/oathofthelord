import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { areAlliedFactions } from "../src/core/faction-relationships.js";

test("nomadic bandits and regular bandits are distinct allied factions", () => {
  assert.equal(areAlliedFactions("nomad-bandit", "bandit"), true);
  assert.equal(areAlliedFactions("bandit", "nomad-bandit"), true);
  assert.equal(areAlliedFactions("nomad-bandit", "nomad-bandit"), true);
  assert.equal(areAlliedFactions("nomad-bandit", "lord"), false);
  assert.equal(areAlliedFactions("lord", "bandit"), false);
});

test("visible combat treats nomadic and regular bandits as allies", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function areOpposingFactions(");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start);
  const context = {
    areAlliedFactions,
    getNPCFaction: (npc) => npc.faction,
    isBanditCitizenTarget: () => false,
  };
  runInNewContext(`${source.slice(start, end)}\nthis.opposing = areOpposingFactions;`, context);
  assert.equal(context.opposing({ faction: "bandit" }, { faction: "nomad-bandit" }), false);
  assert.equal(context.opposing({ faction: "nomad-bandit" }, { faction: "bandit" }), false);
  assert.equal(context.opposing({ faction: "nomad-bandit" }, { faction: "lord" }), true);
});

test("central castle does not treat allied bandits as attackers", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const extract = (name) => {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf("\n}", start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end + 2);
  };
  const context = {
    castleOwner: "bandit", areAlliedFactions,
    getNPCFaction: (npc) => npc.faction,
  };
  runInNewContext(
    `${extract("isNPCEnemyOfCastle")}\n${extract("isCastleAttacker")}`,
    context,
  );
  const nomad = { faction: "nomad-bandit", targetCastleId: "central" };
  assert.equal(context.isNPCEnemyOfCastle(nomad), false);
  assert.equal(context.isCastleAttacker(nomad), false);
  nomad.faction = "lord";
  assert.equal(context.isNPCEnemyOfCastle(nomad), true);
  assert.equal(context.isCastleAttacker(nomad), true);
  context.castleOwner = "nomad-bandit";
  nomad.faction = "bandit";
  assert.equal(context.isNPCEnemyOfCastle(nomad), false);
  assert.equal(context.isCastleAttacker(nomad), false);
});

test("stale allied central siege orders are cancelled without interrupting combat", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function cancelAlliedCentralSiege(");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    castleOwner: "bandit", areAlliedFactions, getNPCFaction: (npc) => npc.faction,
  };
  runInNewContext(source.slice(start, end + 2), context);
  const npc = {
    faction: "nomad-bandit", targetCastleId: "central", x: 2, z: 3,
    aiState: "approach", centralPostCombatOrder: true,
    navPath: [{ x: 0, z: 0 }], navPathPending: true, navPathRequestId: 7,
  };
  assert.equal(context.cancelAlliedCentralSiege(npc), true);
  assert.equal(npc.targetCastleId, null);
  assert.equal(npc.aiState, "guard");
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathRequestId, -1);
  npc.targetCastleId = "central";
  npc.combatActive = true;
  npc.aiState = "engage";
  npc.navPath.push({ x: 9, z: 9 });
  assert.equal(context.cancelAlliedCentralSiege(npc), true);
  assert.equal(npc.aiState, "engage");
  assert.equal(npc.navPath.length, 1);
  npc.faction = "lord";
  npc.targetCastleId = "central";
  assert.equal(context.cancelAlliedCentralSiege(npc), false);
});

test("a stale Worker siege result cannot retarget an ally after the castle changes owner", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function applyNPCOffscreenState(");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start);
  const npc = { alive: true, role: "bandit", faction: "nomad-bandit" };
  let assigned = false;
  const context = {
    castleOwner: "bandit", areAlliedFactions, getNPCFaction: (unit) => unit.faction,
    assignPostCombatCentralSiege: () => { assigned = true; },
  };
  runInNewContext(source.slice(start, end), context);
  context.applyNPCOffscreenState(npc, { centralPostCombatSiege: true });
  assert.equal(assigned, false);
  context.castleOwner = "lord";
  context.applyNPCOffscreenState(npc, { centralPostCombatSiege: true });
  assert.equal(assigned, true);
});
