import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createOffscreenNomadMountSimulation } from "../src/workers/nomad-mount-offscreen.js";
import { createNomadMountState, damageNomadMount, releaseNomadMount } from "../src/entities/nomad-mount.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "../src/core/horse-movement-speed.js";

const escapeStep = getHorseRidingSpeed(PLAYER_RUN_SPEED, false) * 0.5;

function createSimulator(overrides = {}) {
  return createOffscreenNomadMountSimulation({
    ensurePath(mount) {
      if (mount.path.length === 0) mount.path.push({ x: mount.goalX, z: mount.goalZ });
    },
    isSegmentWalkable: () => true,
    sampleGroundHeight: (_job, x) => x / 10,
    findRecoveryPoint: () => null,
    now: () => 1000,
    ...overrides,
  });
}

function createHandoff() {
  const state = createNomadMountState();
  releaseNomadMount(state, 1000);
  return {
    index: 1073741824,
    generation: 3,
    handoffId: 1,
    x: 0,
    z: 0,
    groundY: 0,
    heading: 0,
    goalX: escapeStep * 4,
    goalZ: 0,
    navigation: {},
    state,
  };
}

test("mount handoff messages are routed to one stable worker", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("function createNPCOffscreenWorkerPool()");
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  const workers = [];
  class FakeWorker {
    constructor() { this.messages = []; workers.push(this); }
    addEventListener() {}
    postMessage(message) { this.messages.push(message); }
  }
  const context = {
    navigator: { hardwareConcurrency: 3 },
    Worker: FakeWorker,
    URL,
    sendStaticObstacles() {},
    navMeshObstacleBoxes: [],
    treeObstacles: [],
  };
  const poolSource = source.slice(start, end + 2).replace("import.meta.url", '"http://localhost/"');
  runInNewContext(`${poolSource}\nthis.pool = createNPCOffscreenWorkerPool();`, context);
  const index = 1073741824;
  for (const type of ["nomad-mount-sleep", "nomad-mount-sync", "nomad-mount-wake", "nomad-mount-retire"]) {
    context.pool.postMessage({ type, index });
  }
  assert.equal(workers.filter((worker) => worker.messages.length > 0).length, 1);
  assert.equal(workers[index % workers.length].messages.length, 4);
});

test("offscreen riderless mounts follow the shared route and retire after 15 seconds", () => {
  let time = 1000;
  const simulation = createSimulator({ now: () => time });
  const handoff = createHandoff();
  assert.throws(() => simulation.sleep({ ...handoff, speed: 2 }), /handoff/);
  simulation.sleep(handoff);
  const first = simulation.tick(0.5)[0];
  assert.equal(first.x, escapeStep);
  assert.equal(first.groundY, escapeStep / 10);
  assert.equal(first.moving, true);
  simulation.tick(0.5);
  simulation.tick(0.5);
  simulation.tick(0.5);
  const arrived = simulation.tick(0.5)[0];
  assert.equal(arrived.state.phase, "fleeing");
  assert.equal(arrived.moving, false);
  time = 15999;
  assert.equal(simulation.tick(0.5)[0].state.phase, "fleeing");
  time = 16000;
  const escaped = simulation.tick(0.5)[0];
  assert.equal(escaped.state.phase, "removed");
  assert.equal(simulation.retire({ ...handoff, revision: escaped.state.revision }), true);
  assert.deepEqual(simulation.tick(0.5), []);
});

test("a mount waiting for a deferred path does not trigger stuck recovery", () => {
  let recoveries = 0;
  const simulation = createSimulator({
    ensurePath: () => false,
    findRecoveryPoint: () => { recoveries += 1; return null; },
  });
  simulation.sleep(createHandoff());
  for (let i = 0; i < 8; i += 1) {
    const update = simulation.tick(0.5)[0];
    assert.equal(update.x, 0);
    assert.equal(update.moving, false);
  }
  assert.equal(recoveries, 0);
});

test("new damage anchors the corpse and stale updates cannot revive it", () => {
  const simulation = createSimulator();
  const handoff = createHandoff();
  simulation.sleep(handoff);
  simulation.tick(0.5);
  const damaged = { ...handoff.state };
  damageNomadMount(damaged, 100, 1);
  assert.equal(simulation.sync({ ...handoff, x: 0.5, state: damaged }), true);
  assert.equal(simulation.sync(handoff), false);
  const corpse = simulation.tick(0.5)[0];
  assert.equal(corpse.x, 0.5);
  assert.equal(corpse.state.phase, "dead");
  assert.equal(corpse.state.corpseRemaining, 0.5);
  const expired = simulation.tick(0.5)[0];
  assert.equal(expired.state.phase, "removed");
  assert.equal(simulation.retire({ ...handoff, revision: expired.state.revision }), true);
  assert.deepEqual(simulation.tick(0.5), []);
});

test("damage arriving after an escape update prevents stale retirement", () => {
  const simulation = createSimulator({ now: () => 16000 });
  const handoff = createHandoff();
  simulation.sleep({ ...handoff, goalX: 0 });
  const escaped = simulation.tick(0.5)[0];
  const damaged = { ...handoff.state };
  damageNomadMount(damaged, 100, 2);
  assert.equal(simulation.sync({ ...handoff, state: damaged }), true);
  assert.equal(simulation.retire({ ...handoff, revision: escaped.state.revision }), false);
  assert.equal(simulation.tick(0.5)[0].state.phase, "dead");
});

test("nonlethal damage preserves the original escape deadline", () => {
  let time = 5000;
  const simulation = createSimulator({ now: () => time });
  const handoff = createHandoff();
  simulation.sleep(handoff);
  const damaged = { ...handoff.state };
  damageNomadMount(damaged, 10, 2);
  assert.equal(simulation.sync({ ...handoff, state: damaged }), true);
  time = 16000;
  const expired = simulation.tick(0.5)[0];
  assert.equal(expired.state.phase, "removed");
  assert.equal(expired.state.health, 90);
});

test("wake and later sleep require matching generation and a fresh handoff", () => {
  const simulation = createSimulator();
  const handoff = createHandoff();
  simulation.sleep(handoff);
  simulation.tick(0.5);
  assert.equal(simulation.wake({ ...handoff, generation: 2 }), null);
  const awake = simulation.wake(handoff);
  assert.equal(awake.x, escapeStep);
  assert.deepEqual(simulation.tick(0.5), []);
  assert.throws(() => simulation.sleep(handoff), /stale/);
  simulation.sleep({ ...handoff, handoffId: 2, x: awake.x });
  assert.equal(simulation.wake(handoff), null);
  assert.equal(simulation.wake({ ...handoff, handoffId: 2 }).x, escapeStep);
  assert.equal(simulation.retire(handoff), false);
  assert.equal(simulation.retire({ ...handoff, handoffId: 2 }), true);
});

test("blocked movement is not applied and periodically requests a shared recovery point", () => {
  let recoveries = 0;
  const simulation = createSimulator({
    isSegmentWalkable: () => false,
    findRecoveryPoint: () => {
      recoveries += 1;
      return { x: 0, z: 1 };
    },
  });
  simulation.sleep(createHandoff());
  for (let i = 0; i < 6; i += 1) {
    const update = simulation.tick(0.5)[0];
    assert.equal(update.x, 0);
    assert.equal(update.z, 0);
  }
  assert.equal(recoveries, 1);
});
