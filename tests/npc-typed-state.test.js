import test from "node:test";
import assert from "node:assert/strict";
import { createNPCTypedState } from "../src/core/npc-typed-state.js";

test("typed NPC state preserves values after capacity growth", () => {
  const state = createNPCTypedState(1);
  const npc = state.attach({
    index: 0,
    x: 12.5,
    z: -4.25,
    alive: true,
    moving: true,
    weaponType: 3,
    attackCooldown: 1.25,
  });

  state.ensureCapacity(128);

  assert.equal(npc.x, 12.5);
  assert.equal(npc.z, -4.25);
  assert.equal(npc.alive, true);
  assert.equal(npc.moving, true);
  assert.equal(npc.weaponType, 3);
  assert.equal(npc.attackCooldown, 1.25);

  npc.x = 88;
  npc.alive = false;
  npc.attackCooldown = 0;

  assert.equal(npc.x, 88);
  assert.equal(npc.alive, false);
  assert.equal(npc.attackCooldown, 0);
});

test("typed NPC state stores every numeric hot field in typed arrays", () => {
  const state = createNPCTypedState(1);
  const npc = state.attach({
    index: 0,
    x: 1,
    z: 2,
    alive: true,
    attackTimer: 0.3,
    nomadInvasionBatchId: 7,
    nomadInvasionGoalX: 4.5,
    nomadInvasionGoalZ: -8.25,
  });

  assert.ok(state.buffers.float64 instanceof Float64Array);
  assert.ok(state.buffers.float32 instanceof Float32Array);
  assert.ok(state.buffers.index32 instanceof Int32Array);
  assert.ok(state.buffers.uint8 instanceof Uint8Array);
  assert.equal(typeof npc.x, "number");
  assert.equal(typeof npc.attackTimer, "number");
  assert.equal(typeof npc.alive, "boolean");
  assert.equal(npc.nomadInvasionBatchId, 7);
  assert.equal(npc.nomadInvasionGoalX, 4.5);
  assert.equal(npc.nomadInvasionGoalZ, -8.25);
});
