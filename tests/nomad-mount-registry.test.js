import test from "node:test";
import assert from "node:assert/strict";
import { createNomadMountRegistry } from "../src/core/nomad-mount-registry.js";
import {
  applyNomadMountWorkerState,
  createNomadMountState,
  finishNomadMountEscape,
  updateNomadMountCorpse,
} from "../src/entities/nomad-mount.js";

function rider(index, generation = 0) {
  return {
    index, generation, nomadBandit: true, faction: "nomad-bandit",
    x: index, z: 2, groundY: 3, heading: 0.4,
    mount: createNomadMountState(),
  };
}

test("mount combatants have independent int32 identities even after a rider slot is reused", () => {
  const registry = createNomadMountRegistry();
  const original = rider(4);
  const first = registry.register(original);
  const second = registry.register(rider(5));
  registry.release(first, original);
  const replacement = rider(4, 1);
  const third = registry.register(replacement);
  assert.notEqual(first.index, second.index);
  assert.notEqual(first.index, third.index);
  assert.ok(first.index >= 0 && third.index < 2147483646);
  assert.equal(first.index | 0, first.index);
  assert.equal(registry.getForRider(4, 0), first);
  assert.equal(registry.getForRider(4, 1), third);
  assert.equal(registry.get(first.index), first);
  assert.equal(registry.getMatching(first.index, first.generation), first);
  assert.equal(registry.getMatching(first.index, first.generation + 1), null);
  assert.throws(() => registry.register(replacement), /already/);
  finishNomadMountEscape(first.state);
  assert.equal(registry.retire(first), true);
  assert.equal(registry.getForRider(4, 1), third);
});

test("death fixes the mount position and never damages or follows the rider", () => {
  const registry = createNomadMountRegistry();
  const owner = rider(2);
  const mount = registry.register(owner);
  owner.x = 8;
  owner.z = -4;
  assert.equal(registry.damage(mount, owner, 35, 3), true);
  assert.equal(mount.health, 65);
  assert.equal(owner.mount.health, 65);
  assert.equal(registry.damage(mount, owner, 65, 3), true);
  assert.equal(mount.alive, false);
  assert.equal(owner.mount.phase, "dead");
  owner.x = 100;
  assert.equal(mount.x, 8);
  assert.equal(mount.z, -4);
  assert.throws(() => registry.syncMountedPose(mount, owner), /matching rider/);
  assert.throws(() => registry.retire(mount), /unexpired/);
  updateNomadMountCorpse(owner.mount, 3);
  assert.equal(registry.retire(mount), true);
  assert.equal(registry.get(mount.index), null);
  assert.equal(registry.retire(mount), false);
  owner.mount = createNomadMountState();
  assert.throws(() => registry.register(owner), /already/);
});

test("released horses retain their own state and survive rider reuse until explicitly removed", () => {
  const registry = createNomadMountRegistry();
  const owner = rider(7, 2);
  const mount = registry.register(owner);
  owner.x = -9;
  assert.equal(registry.release(mount, owner), true);
  owner.generation = 3;
  owner.mount = createNomadMountState();
  owner.x = 99;
  assert.equal(mount.x, -9);
  assert.equal(mount.alive, true);
  assert.throws(() => registry.syncMountedPose(mount, owner), /matching rider/);
  assert.equal(registry.damage(mount, null, 20, 3), true);
  assert.equal(mount.health, 80);
  assert.equal(owner.mount.health, 100);
  assert.throws(() => registry.retire(mount), /live mount/);
  assert.equal(finishNomadMountEscape(mount.state), true);
  assert.equal(registry.retire(mount), true);
});

test("mount snapshots survive structured cloning and reject invalid rider state", () => {
  const registry = createNomadMountRegistry();
  const owner = rider(1);
  const mount = registry.register(owner);
  const snapshot = structuredClone(mount);
  assert.equal(snapshot.index, mount.index);
  assert.equal(snapshot.riderGeneration, 0);
  assert.equal(snapshot.health, 100);
  assert.equal(snapshot.alive, true);
  registry.damage(mount, owner, 100, 3);
  applyNomadMountWorkerState(mount.state, snapshot.state);
  assert.equal(mount.health, 0);
  assert.equal(mount.state.phase, "dead");
  owner.generation = 1;
  assert.throws(() => registry.syncMountedPose(mount, owner), /matching rider/);
  assert.throws(() => registry.register({ ...rider(3), x: NaN }), TypeError);
});
