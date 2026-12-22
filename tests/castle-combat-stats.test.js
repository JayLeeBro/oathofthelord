import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { getGateHitDamage, getNPCMaxHealth } from "../src/core/combat-stats.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url), "utf8",
).replace(/\r\n/g, "\n");

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end + 2);
}

test("armor health applies to soldiers of either faction without changing civilians", () => {
  for (const role of ["soldier", "bandit"]) {
    assert.deepEqual([-1, 0, 1, 2].map((armor) => getNPCMaxHealth(role, armor)), [
      100, 100, 120, 150,
    ]);
  }
  assert.equal(getNPCMaxHealth("civilian", 2), 100);
});

test("high-frequency attacks reduce each central and outlying gate hit separately", () => {
  const centralHits = [];
  const castle = { id: "outer", x: 0, gateHealth: 100, gateHitAnimationDuration: 1 };
  const context = {
    getGateHitDamage,
    pendingGateDamage: 0,
    pendingGateImpactX: 0,
    pendingOutlyingGateHits: new Map(),
    damageGate: (damage) => centralHits.push(damage),
    castle,
  };
  runInNewContext([
    extractFunction("queueCentralGateDamage"),
    extractFunction("queueOutlyingGateDamage"),
    extractFunction("applyPendingGateDamage"),
    "queueCentralGateDamage(13, 0); queueCentralGateDamage(5, 0);",
    "queueOutlyingGateDamage(castle, 18, 0); queueOutlyingGateDamage(castle, 6, 0);",
    "applyPendingGateDamage();",
  ].join("\n"), context);
  assert.deepEqual(centralHits, [8]);
  assert.equal(castle.gateHealth, 87);
  assert.equal(context.pendingOutlyingGateHits.size, 0);
});

test("offscreen structure actions apply gate defense per hit but not to halls", () => {
  const start = source.indexOf("      if (action.structure) {");
  const end = source.indexOf("      if (\n        !attacker ||\n        !target ||", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    actions: [
      { structure: { targetCastleId: "central", targetType: "gate" }, damage: 13 },
      { structure: { targetCastleId: "central", targetType: "gate" }, damage: 5 },
      { structure: { targetCastleId: "outer", targetType: "gate" }, damage: 18 },
      { structure: { targetCastleId: "outer", targetType: "gate" }, damage: 6 },
      { structure: { targetCastleId: "outer", targetType: "hall" }, damage: 13 },
    ],
    structureHits: new Map(),
    getGateHitDamage,
    getNPCAttackDamage: (attacker) => attacker.damage,
    worldStateChanged: false,
  };
  runInNewContext(
    `for (const action of actions) {
      const attacker = { x: 0, damage: action.damage };
      ${source.slice(start, end)}
    }`,
    context,
  );
  assert.equal(context.structureHits.get("central:gate").damage, 8);
  assert.equal(context.structureHits.get("outer:gate").damage, 13);
  assert.equal(context.structureHits.get("outer:hall").damage, 13);
});
