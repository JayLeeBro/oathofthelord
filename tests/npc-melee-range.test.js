import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { getNPCMeleeAttackRange } from "../src/entities/npc-melee-range.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
const start = source.indexOf("function updateNPCAttackProgress(");
const end = source.indexOf("function updateVisiblePlayerCombat(", start);
const attackProgress = source.slice(start, end);

function resolvesHit(weaponType, distance, clear = true) {
  let hits = 0;
  const npc = {
    weaponType, x: 0, z: 0, groundY: 0, aiState: "engage",
    attackTimer: 0.4, attackTargetIndex: 2, targetIndex: 2,
    attackResolved: false, renderActive: false,
  };
  const target = { x: distance, z: 0, groundY: 0, alive: true, renderActive: false };
  const context = {
    npc, npcAttackDuration: 1, getNPCMeleeAttackRange,
    THREE: { MathUtils: { clamp: (x, min, max) => Math.max(min, Math.min(max, x)) } },
    getNPCCombatTarget: () => target,
    areArmedEnemies: () => true,
    canNPCFightTarget: () => true,
    isGateBlockingAttack: () => false,
    hasRangedLineOfSight: () => clear,
    isTargetInForwardVision: () => true,
    getNPCAttackDamage: () => 10,
    resolveCombatHit: () => { hits += 1; },
    setNPCThought() {},
  };
  runInNewContext(`${attackProgress}\nupdateNPCAttackProgress(npc, 0);`, context);
  return hits;
}

test("spear hits at its extended reach while sword reach stays unchanged", () => {
  assert.equal(resolvesHit(1, 2.5), 1);
  assert.equal(resolvesHit(1, 2.8), 0);
  assert.equal(resolvesHit(1, 2.5, false), 0);
  assert.equal(resolvesHit(0, 2.5), 0);
  assert.equal(resolvesHit(0, 1.8), 1);
});
