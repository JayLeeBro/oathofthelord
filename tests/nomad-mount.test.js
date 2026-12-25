import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  applyNomadMountWorkerState,
  applyNomadMountWorldState,
  createNomadMountState,
  damageNomadMount,
  finishNomadMountEscape,
  releaseNomadMount,
  updateNomadMountCorpse,
} from "../src/entities/nomad-mount.js";

test("mount death ends the mounted state and expires after the configured corpse lifetime", () => {
  const mount = createNomadMountState();
  assert.equal(damageNomadMount(mount, 30, 5), true);
  assert.equal(mount.phase, "mounted");
  assert.equal(mount.health, 70);
  assert.equal(damageNomadMount(mount, 70, 5), true);
  assert.equal(mount.phase, "dead");
  assert.equal(mount.health, 0);
  assert.equal(damageNomadMount(mount, 1, 5), false);
  assert.equal(updateNomadMountCorpse(mount, 0.4), false);
  assert.equal(mount.fallProgress, 0.5);
  assert.equal(updateNomadMountCorpse(mount, 4.5), false);
  assert.equal(mount.fallProgress, 1);
  assert.equal(updateNomadMountCorpse(mount, 0.1), true);
  assert.equal(mount.phase, "removed");
  assert.equal(updateNomadMountCorpse(mount, 10), false);
});

test("mount handoff preserves newer main-thread damage and monotonic corpse progress", () => {
  const mount = createNomadMountState();
  const worker = structuredClone(mount);
  damageNomadMount(mount, 100, 5);
  applyNomadMountWorkerState(mount, worker);
  assert.equal(mount.phase, "dead");
  assert.equal(mount.health, 0);

  applyNomadMountWorldState(worker, mount);
  updateNomadMountCorpse(worker, 0.5);
  const earlier = structuredClone(worker);
  updateNomadMountCorpse(worker, 0.5);
  applyNomadMountWorkerState(mount, worker);
  assert.equal(mount.corpseRemaining, 4);
  assert.equal(mount.fallProgress, 1);
  applyNomadMountWorldState(worker, earlier);
  applyNomadMountWorkerState(mount, earlier);
  assert.equal(worker.corpseRemaining, 4);
  assert.equal(mount.corpseRemaining, 4);

  updateNomadMountCorpse(worker, 4);
  applyNomadMountWorkerState(mount, worker);
  applyNomadMountWorkerState(mount, earlier);
  assert.equal(mount.phase, "removed");
});

test("main-thread NPC handoff applies corpse progress without accepting stale health", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function applyNPCOffscreenState(");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start);
  const npc = { alive: true, role: "bandit", mount: createNomadMountState() };
  const context = { npc, applyNomadMountWorkerState };
  runInNewContext(`${source.slice(start, end)}\nthis.apply = applyNPCOffscreenState;`, context);
  const oldMount = structuredClone(npc.mount);
  damageNomadMount(npc.mount, 100, 5);
  context.apply(npc, { mount: oldMount });
  assert.equal(npc.mount.phase, "dead");
  assert.equal(npc.mount.health, 0);
  const workerMount = structuredClone(npc.mount);
  updateNomadMountCorpse(workerMount, 0.5);
  context.apply(npc, { mount: workerMount });
  assert.equal(npc.mount.corpseRemaining, 4.5);
  assert.equal(npc.mount.fallProgress, 0.625);
});

test("a riderless living mount can flee or die but cannot respawn", () => {
  const mount = createNomadMountState();
  assert.equal(releaseNomadMount(mount), true);
  assert.equal(mount.phase, "fleeing");
  assert.equal(releaseNomadMount(mount), false);
  assert.equal(damageNomadMount(mount, 100, 2), true);
  assert.equal(mount.phase, "dead");
  assert.equal(finishNomadMountEscape(mount), false);
  assert.equal(updateNomadMountCorpse(mount, 2), true);
  assert.equal(releaseNomadMount(mount), false);
  assert.equal(damageNomadMount(mount, 1, 2), false);

  const escaped = createNomadMountState();
  releaseNomadMount(escaped);
  assert.equal(finishNomadMountEscape(escaped), true);
  assert.equal(finishNomadMountEscape(escaped), false);
  assert.equal(escaped.phase, "removed");
});

test("mount state survives a structured-clone handoff and rejects invalid timing", () => {
  const original = createNomadMountState();
  damageNomadMount(original, 100, 3);
  updateNomadMountCorpse(original, 0.4);
  const handedOff = structuredClone(original);
  assert.deepEqual(handedOff, original);
  assert.equal(updateNomadMountCorpse(handedOff, 2.6), true);
  assert.equal(original.phase, "dead");
  assert.throws(() => damageNomadMount(original, NaN, 3), RangeError);
  assert.throws(() => damageNomadMount(original, 1, 0), RangeError);
  assert.throws(() => updateNomadMountCorpse(original, Infinity), RangeError);
});
