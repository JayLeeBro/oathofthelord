import test from "node:test";
import assert from "node:assert/strict";
import {
  canApplyOffscreenNPCUpdate,
  clearRetiredNPCTargets,
  hasNPCSlotProjectiles,
  isExpiredNPCCorpse,
} from "../src/entities/npc-corpse-lifecycle.js";

test("offscreen corpse ignores stale living and already retired updates", () => {
  const npc = { alive: false, corpseTimer: 300, scale: 1 };
  assert.equal(canApplyOffscreenNPCUpdate(npc, { alive: true }), false);
  assert.equal(canApplyOffscreenNPCUpdate(npc, { alive: false }), true);
  assert.equal(isExpiredNPCCorpse(npc), false);
  npc.corpseTimer = 0;
  assert.equal(isExpiredNPCCorpse(npc), false);
  npc.scale = 0;
  assert.equal(isExpiredNPCCorpse(npc), true);
  assert.equal(canApplyOffscreenNPCUpdate(npc, { alive: false }), false);
});

test("living NPCs are never retired because of old corpse fields", () => {
  const npc = { alive: true, corpseTimer: 0, scale: 0 };
  assert.equal(isExpiredNPCCorpse(npc), false);
  assert.equal(canApplyOffscreenNPCUpdate(npc, { alive: true }), true);
});

test("retiring a slot clears combat and social references without changing unrelated targets", () => {
  const npc = {
    aiState: "socialize", taskTargetIndex: 4, targetIndex: 4,
    attackTargetIndex: 4, rangedAdvanceTargetIndex: 9,
    combatTarget: { index: 4 }, action: { index: 4 },
    worldAction: { type: "gate-rock", targetIndex: 4 },
    attackTimer: 1, attackResolved: false,
  };
  clearRetiredNPCTargets(npc, new Set([4]));
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.attackTargetIndex, -1);
  assert.equal(npc.taskTargetIndex, -1);
  assert.equal(npc.rangedAdvanceTargetIndex, 9);
  assert.equal(npc.combatTarget, null);
  assert.equal(npc.action, null);
  assert.equal(npc.worldAction, null);
  assert.equal(npc.attackResolved, true);
  assert.equal(npc.attackTimer, 0);
});

test("a slot remains unavailable while any active projectile references it", () => {
  const arrows = [{ active: true, shooterIndex: 4, targetIndex: 7 }];
  const rocks = [{ active: true, shooterIndex: 8, targetIndex: 4 }];
  assert.equal(hasNPCSlotProjectiles(4, arrows, rocks), true);
  arrows[0].active = false;
  assert.equal(hasNPCSlotProjectiles(4, arrows, rocks), true);
  rocks[0].active = false;
  assert.equal(hasNPCSlotProjectiles(4, arrows, rocks), false);
});
