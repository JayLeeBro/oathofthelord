import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createNomadMountCorpses } from "../src/core/nomad-mount-corpses.js";
import { createNomadMountState } from "../src/entities/nomad-mount.js";
import { createOffscreenNomadMountSimulation } from "../src/workers/nomad-mount-offscreen.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "../src/core/horse-movement-speed.js";

const mainLoopSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
const visibleEscapeStart = mainLoopSource.indexOf("function updateNomadMountEscape(");
const visibleEscapeEnd = mainLoopSource.indexOf("\nfunction canNPCMoveTo(", visibleEscapeStart);
const visibleEscapeCode = mainLoopSource.slice(visibleEscapeStart, visibleEscapeEnd);

function rider() {
  return {
    index: 4, generation: 1, nomadBandit: true, faction: "nomad-bandit",
    x: 2, z: 3, groundY: 0.5, heading: 1, mount: createNomadMountState(),
  };
}

test("visible escape moves only on walkable ground at the normal horse speed", () => {
  const mount = {
    state: { phase: "fleeing" }, x: 0, z: 0, groundY: 0, heading: 0,
    goalX: 20, goalZ: 0, navPath: [], navPathPending: false,
    navRetryTimer: 0, moving: false, stuckSeconds: 0, stuckWarning: false,
  };
  let gridUpdates = 0;
  const context = {
    mount, PLAYER_RUN_SPEED, getHorseRidingSpeed,
    finishNomadMountEscape() { throw new Error("The distant goal must not finish escape."); },
    isNPCNavigationStepWalkable: () => true,
    hasDynamicNPCObstacle: () => false,
    getNPCGroundHeightAt: (_unit, x) => x / 10,
    updateNPCCollisionGridPosition: () => { gridUpdates += 1; },
    findNomadMountPath() { throw new Error("A clear route needs no path request."); },
  };
  runInNewContext(`${visibleEscapeCode}\nupdateNomadMountEscape(mount, 0.1);`, context);
  assert.equal(mount.x, getHorseRidingSpeed(PLAYER_RUN_SPEED, false) * 0.1);
  assert.equal(mount.groundY, mount.x / 10);
  assert.equal(mount.moving, true);
  assert.equal(gridUpdates, 1);
});

test("reaching a visible escape goal does not remove the horse before expiry", () => {
  const mount = {
    state: { phase: "fleeing" }, x: 20, z: 0,
    goalX: 20, goalZ: 0, moving: true,
  };
  runInNewContext(`${visibleEscapeCode}\nupdateNomadMountEscape(mount, 0.1);`, { mount });
  assert.equal(mount.state.phase, "fleeing");
  assert.equal(mount.moving, false);
});

test("visible escape queues the shared path service when blocked", () => {
  const mount = {
    state: { phase: "fleeing" }, x: 0, z: 0, groundY: 0, heading: 0,
    goalX: 20, goalZ: 0, navPath: [], navPathPending: false,
    navRetryTimer: 0, moving: false, stuckSeconds: 0, stuckWarning: false,
  };
  let pathRequests = 0;
  const context = {
    mount, PLAYER_RUN_SPEED, getHorseRidingSpeed,
    finishNomadMountEscape() {},
    isNPCNavigationStepWalkable: () => false,
    hasDynamicNPCObstacle: () => false,
    getNPCGroundHeightAt: () => 0,
    updateNPCCollisionGridPosition() {},
    findNomadMountPath(unit) { unit.navPathPending = true; pathRequests += 1; },
  };
  runInNewContext(`${visibleEscapeCode}\nupdateNomadMountEscape(mount, 0.5);`, context);
  assert.equal(pathRequests, 1);
  assert.equal(mount.x, 0);
  assert.equal(mount.moving, false);
});

test("a visible escape queues a walkable side-step after repeated blockage", () => {
  const mount = {
    state: { phase: "fleeing" }, x: 0, z: 0, groundY: 0, heading: 0,
    goalX: 20, goalZ: 0, navPath: [], navPathPending: false,
    navRetryTimer: 0, moving: false, stuckSeconds: 0, stuckWarning: false,
    recoverySide: 1, recoveryTargetX: NaN, recoveryTargetZ: NaN,
  };
  let queuedTarget = null;
  const context = {
    mount, PLAYER_RUN_SPEED, getHorseRidingSpeed,
    isNPCNavigationStepWalkable: () => true,
    hasDynamicNPCObstacle: () => false,
    getNPCGroundHeightAt: () => 0,
    findNomadMountPath(_unit, x, z) { queuedTarget = [x, z]; return true; },
  };
  runInNewContext(`${visibleEscapeCode}\nrequestNomadMountRecovery(mount);`, context);
  assert.deepEqual(queuedTarget, [0, 2.5]);
  assert.equal(mount.recoveryTargetX, 0);
  assert.equal(mount.recoveryTargetZ, 2.5);
});

test("dead horses retain their own fixed pose until the corpse expires", () => {
  const drawn = [];
  const hidden = [];
  const manager = createNomadMountCorpses({
    getWorker: () => null,
    isVisible: () => true,
    draw: (mount) => drawn.push([mount.x, mount.z, mount.state.fallProgress]),
    hide: (index) => hidden.push(index),
  });
  const owner = rider();
  const horse = manager.add(owner, 100, 2);
  assert.equal(owner.mountDetached, true);
  owner.x = 50;
  owner.mount = createNomadMountState();
  owner.generation += 1;
  manager.tickVisible(0.5, 1);
  assert.deepEqual(drawn[0], [2, 3, 0.625]);
  manager.tickVisible(0.5, 2);
  manager.tickVisible(0.5, 3);
  assert.equal(drawn.length, 2);
  manager.tickVisible(0.5, 4);
  assert.equal(horse.state.phase, "removed");
  assert.deepEqual(hidden, [horse.index]);
  manager.tickVisible(1, 5);
  assert.equal(drawn.length, 2);
});

test("corpse progress transfers atomically between the main thread and Worker", () => {
  let visible = false;
  const sent = [];
  const worker = { postMessage(message) { sent.push(structuredClone(message)); } };
  const simulation = createOffscreenNomadMountSimulation({
    ensurePath() {}, isSegmentWalkable: () => true,
    sampleGroundHeight: () => 0, findRecoveryPoint: () => null,
  });
  const hidden = [];
  const manager = createNomadMountCorpses({
    getWorker: () => worker, isVisible: () => visible,
    draw() {}, hide: (index) => hidden.push(index),
  });
  const owner = rider();
  const horse = manager.add(owner, 100, 3);
  simulation.sleep(sent.shift());
  manager.handleUpdates(simulation.tick(0.5));
  assert.equal(horse.state.corpseRemaining, 2.5);
  visible = true;
  manager.refreshVisibility();
  const wake = sent.shift();
  assert.equal(wake.type, "nomad-mount-wake");
  manager.handleWake({ ...wake, state: simulation.wake(wake) });
  manager.tickVisible(0.5, 1);
  assert.equal(horse.state.corpseRemaining, 2);
  visible = false;
  manager.refreshVisibility();
  const nextSleep = sent.shift();
  assert.equal(nextSleep.handoffId, 2);
  simulation.sleep(nextSleep);
  manager.handleUpdates(simulation.tick(2));
  const retire = sent.shift();
  assert.equal(retire.type, "nomad-mount-retire");
  assert.equal(simulation.retire(retire), true);
  assert.equal(horse.state.phase, "removed");
  assert.deepEqual(hidden, [horse.index]);
});

test("a failed Worker continues offscreen corpse cleanup without double ticking", () => {
  let worker = { postMessage() {} };
  const manager = createNomadMountCorpses({
    getWorker: () => worker, isVisible: () => false, draw() {}, hide() {},
  });
  const horse = manager.add(rider(), 100, 1);
  manager.tickWithoutWorker(0.5);
  assert.equal(horse.state.corpseRemaining, 1);
  worker = null;
  manager.workerUnavailable();
  manager.tickWithoutWorker(0.5);
  assert.equal(horse.state.corpseRemaining, 0.5);
  manager.tickWithoutWorker(0.5);
  assert.equal(horse.state.phase, "removed");
});

test("a rider death releases a visible horse before handing its position to the Worker", () => {
  let visible = true;
  const sent = [];
  const worker = { postMessage(message) { sent.push(structuredClone(message)); } };
  const simulation = createOffscreenNomadMountSimulation({
    ensurePath(mount) {
      if (mount.path.length === 0) mount.path.push({ x: mount.goalX, z: mount.goalZ });
    },
    isSegmentWalkable: () => true,
    sampleGroundHeight: () => 0,
    findRecoveryPoint: () => null,
  });
  const drawn = [];
  const owner = rider();
  const manager = createNomadMountCorpses({
    getWorker: () => worker,
    isVisible: () => visible,
    createNavigation: () => ({}),
    moveVisible(mount) {
      mount.x += 1;
      mount.moving = true;
    },
    draw: (mount, _time, moving) => drawn.push([mount.x, moving]),
    hide() {},
  });
  const horse = manager.release(owner, 12, 3);
  assert.equal(owner.mountDetached, true);
  assert.equal(horse.state.phase, "fleeing");
  assert.deepEqual([horse.x, horse.z], [2, 3]);

  manager.tickVisible(0.1, 1);
  assert.deepEqual(drawn, [[3, true]]);
  visible = false;
  manager.refreshVisibility();
  const sleep = sent.shift();
  assert.equal(sleep.type, "nomad-mount-sleep");
  assert.equal(sleep.goalX, 12);
  simulation.sleep(sleep);
  const update = simulation.tick(0.5)[0];
  manager.handleUpdates([update]);
  assert.ok(horse.x > 3);

  visible = true;
  manager.refreshVisibility();
  const wake = sent.shift();
  manager.handleWake({ ...wake, state: simulation.wake(wake) });
  assert.equal(horse.owner, "main");
  assert.ok(horse.x > 3);
});

test("escape expiry survives visibility handoffs and releases the horse", () => {
  let time = 1000;
  let visible = true;
  const sent = [];
  const hidden = [];
  const retired = [];
  const worker = { postMessage(message) { sent.push(structuredClone(message)); } };
  const simulation = createOffscreenNomadMountSimulation({
    now: () => time,
    ensurePath() {}, isSegmentWalkable: () => true,
    sampleGroundHeight: () => 0, findRecoveryPoint: () => null,
  });
  const manager = createNomadMountCorpses({
    now: () => time, getWorker: () => worker, isVisible: () => visible,
    createNavigation: () => ({}), moveVisible() {}, draw() {},
    hide: (index) => hidden.push(index), onRetire: (mount) => retired.push(mount.index),
  });
  const horse = manager.release(rider(), 100, 3);
  time = 6000;
  manager.tickVisible(0.5, 1);
  visible = false;
  manager.refreshVisibility();
  simulation.sleep(sent.shift());
  time = 11000;
  manager.handleUpdates(simulation.tick(0.5));
  visible = true;
  manager.refreshVisibility();
  const wake = sent.shift();
  manager.handleWake({ ...wake, state: simulation.wake(wake) });
  time = 15999;
  manager.tickVisible(0.5, 2);
  assert.equal(horse.state.phase, "fleeing");
  time = 16000;
  manager.tickVisible(0.5, 3);
  assert.equal(horse.state.phase, "removed");
  assert.deepEqual(retired, [horse.index]);
  assert.deepEqual(hidden, [horse.index, horse.index]);
  assert.equal(simulation.retire(sent.shift()), true);
  let remaining = 0;
  manager.forEach(() => { remaining += 1; });
  assert.equal(remaining, 0);
});

test("escape expires without a Worker even when the horse is offscreen", () => {
  let time = 1000;
  const retired = [];
  const manager = createNomadMountCorpses({
    now: () => time, getWorker: () => null, isVisible: () => false,
    createNavigation: () => ({}), moveVisible() {}, draw() {}, hide() {},
    onRetire: (mount) => retired.push(mount.index),
  });
  const horse = manager.release(rider(), 100, 3);
  time = 15999;
  manager.tickWithoutWorker(0.5);
  assert.equal(horse.state.phase, "fleeing");
  time = 16000;
  manager.tickWithoutWorker(0.5);
  assert.equal(horse.state.phase, "removed");
  assert.deepEqual(retired, [horse.index]);
});

test("offscreen escape expiry retires its Worker state and ignores late snapshots", () => {
  let time = 1000;
  const sent = [];
  const retired = [];
  const worker = { postMessage(message) { sent.push(structuredClone(message)); } };
  const simulation = createOffscreenNomadMountSimulation({
    now: () => time, ensurePath() {}, isSegmentWalkable: () => true,
    sampleGroundHeight: () => 0, findRecoveryPoint: () => null,
  });
  const manager = createNomadMountCorpses({
    now: () => time, getWorker: () => worker, isVisible: () => false,
    createNavigation: () => ({}), draw() {}, hide() {},
    onRetire: (mount) => retired.push(mount.index),
  });
  const horse = manager.release(rider(), 100, 3);
  simulation.sleep(sent.shift());
  time = 15999;
  const stale = simulation.tick(0.5);
  manager.handleUpdates(stale);
  assert.equal(horse.state.phase, "fleeing");
  time = 16000;
  manager.handleUpdates(simulation.tick(0.5));
  assert.equal(horse.state.phase, "removed");
  assert.deepEqual(retired, [horse.index]);
  assert.equal(simulation.retire(sent.shift()), true);
  manager.handleUpdates(stale);
  assert.deepEqual(simulation.tick(0.5), []);
  let remaining = 0;
  manager.forEach(() => { remaining += 1; });
  assert.equal(remaining, 0);
});
