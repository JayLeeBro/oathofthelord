import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  getNPCAttackRangeForTarget,
  getNPCMeleeAttackRange,
  getNPCSpearHitTolerance,
  shouldSwitchRangedNPCToMelee,
} from "../src/entities/npc-melee-range.js";
import { canMoveWhileMeleeAttacking } from "../src/entities/npc-combat-targeting.js";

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
    getNPCAttackRangeForTarget, getNPCSpearHitTolerance,
    THREE: { MathUtils: { clamp: (x, min, max) => Math.max(min, Math.min(max, x)) } },
    getNPCCombatTarget: () => target,
    areArmedEnemies: () => true,
    canNPCFightTarget: () => true,
    isGateBlockingAttack: () => false,
    hasRangedLineOfSight: () => clear,
    isTargetInForwardVision: () => true,
    shouldAttackNomadMount: () => false,
    getNPCAttackDamage: () => 10,
    resolveCombatHit: () => { hits += 1; },
    setNPCThought() {},
  };
  runInNewContext(`${attackProgress}\nupdateNPCAttackProgress(npc, 0);`, context);
  return hits;
}

test("sword hits between NPCs stop at 1.5 while spear reach stays unchanged", () => {
  assert.equal(resolvesHit(1, 2.5), 1);
  assert.equal(resolvesHit(1, 2.8), 0);
  assert.equal(resolvesHit(1, 2.5, false), 0);
  assert.equal(resolvesHit(0, 1.5), 1);
  assert.equal(resolvesHit(0, 1.5001), 0);
});

test("sword and spear range are 2.2 and 2.8 only against the player", () => {
  assert.equal(getNPCAttackRangeForTarget(0, true), 2.2);
  assert.equal(getNPCAttackRangeForTarget(1, true), 2.8);
  assert.equal(getNPCAttackRangeForTarget(0, false), 1.5);
  assert.equal(getNPCAttackRangeForTarget(1, false), 2.6);
  assert.equal(getNPCSpearHitTolerance(1, true), 0);
  assert.equal(getNPCSpearHitTolerance(1, false), 0.1);
});

test("ranged NPCs switch to melee at 2.6 units, including the boundary", () => {
  assert.equal(shouldSwitchRangedNPCToMelee(3, 3, 2.6), true);
  assert.equal(shouldSwitchRangedNPCToMelee(3, 3, 2.6001), false);
  assert.equal(shouldSwitchRangedNPCToMelee(3, 0, 2), false);
});

test("moving melee attacks require a moving target that is not targeting the attacker", () => {
  const attacker = { index: 1 };
  assert.equal(canMoveWhileMeleeAttacking(attacker, { moving: false, targetIndex: -1 }), false);
  assert.equal(canMoveWhileMeleeAttacking(attacker, { moving: true, targetIndex: -1 }), true);
  assert.equal(canMoveWhileMeleeAttacking(attacker, { moving: true, targetIndex: 1 }), false);
  assert.equal(canMoveWhileMeleeAttacking(attacker, {
    moving: true, targetIndex: 2, attackTargetIndex: 1, attackTimer: 0.5,
  }), false);
  assert.equal(canMoveWhileMeleeAttacking(attacker, {
    moving: true, targetIndex: 2, attackTargetIndex: 1, attackTimer: 0,
  }), true);
});

test("a fleeing civilian's threat target is not an attack lock", () => {
  const attacker = { index: 1 };
  const citizen = { role: "civilian", moving: true, targetIndex: 1, fleeTargetIndex: 1 };
  assert.equal(canMoveWhileMeleeAttacking(attacker, citizen), true);
  assert.equal(canMoveWhileMeleeAttacking(attacker, { ...citizen, moving: false }), false);
  assert.equal(canMoveWhileMeleeAttacking(attacker, {
    ...citizen, attackTargetIndex: 1, attackTimer: 0.5,
  }), false);
});
