import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHorseUnstickController, HORSE_UNSTICK_HOLD_MS } from "../src/entities/horse-unstick.js";

function setup(options = {}) {
  let time = 0;
  let nextId = 0;
  const timers = new Map();
  const position = { x: 10, y: 4, z: 20 };
  const events = [];
  let checks = 0;
  const controller = createHorseUnstickController({
    getPosition: () => position,
    getHeading: () => 0.7,
    getSurfaceHeight: options.getSurfaceHeight ?? (() => 4),
    maxStepHeight: 1,
    canUse: options.canUse ?? (() => true),
    isPositionCurrent: (x, y, z) => position.x === x && position.y === y && position.z === z,
    canPlace: (x, z, y, heading) => {
      checks += 1;
      return options.canPlace?.(x, z, y, heading) ?? true;
    },
    onTap: () => events.push("tap"),
    onSearch: () => events.push("search"),
    onRecovered: (x, y, z, heading) => events.push({ x, y, z, heading }),
    onFailure: () => events.push("failure"),
    onCancelled: () => events.push("cancelled"),
    schedule(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, due: time + delay });
      return id;
    },
    clear: (id) => timers.delete(id),
    now: () => time,
  });
  function runNext() {
    const entry = [...timers.entries()].sort((a, b) => a[1].due - b[1].due)[0];
    if (!entry) return false;
    timers.delete(entry[0]);
    time = Math.max(time, entry[1].due);
    entry[1].callback();
    return true;
  }
  function drain() {
    let remaining = 200;
    while (runNext()) assert.ok(--remaining > 0, "search did not finish");
  }
  return {
    controller, position, events, runNext, drain,
    setTime(value) { time = value; },
    get checks() { return checks; },
    get pending() { return timers.size; },
  };
}

test("a short E press mounts without starting a recovery", () => {
  const state = setup();
  state.controller.press();
  state.controller.press();
  state.setTime(HORSE_UNSTICK_HOLD_MS - 1);
  state.controller.release();
  state.drain();
  assert.deepEqual(state.events, ["tap"]);
  assert.equal(state.checks, 0);
});

test("holding E searches in slices and recovers at the nearest safe position", () => {
  const state = setup({
    getSurfaceHeight: (x, z) => Math.hypot(x - 10, z - 20) > 0 &&
      Math.hypot(x - 10, z - 20) < 0.75 ? 7 : 4,
    canPlace: (x, z) => Math.hypot(x - 10, z - 20) >= 1,
  });
  state.controller.press();
  state.runNext();
  assert.deepEqual(state.events, ["search"]);
  state.controller.release();
  state.drain();
  assert.deepEqual(state.events, ["search", { x: 11, y: 4, z: 20, heading: 0.7 }]);
});

test("a delayed timer cannot turn a long press into an accidental mount", () => {
  const state = setup();
  state.controller.press();
  state.setTime(HORSE_UNSTICK_HOLD_MS + 50);
  state.controller.release();
  state.drain();
  assert.deepEqual(state.events, ["search", { x: 10.5, y: 4, z: 20, heading: 0.7 }]);
});

test("failure is reported and an exhaustive search yields between batches", () => {
  const state = setup({ canPlace: () => false });
  state.controller.press();
  state.runNext();
  state.runNext();
  assert.equal(state.checks, 8);
  assert.equal(state.pending, 1);
  state.controller.release();
  state.drain();
  assert.equal(state.checks, 32 * 24);
  assert.deepEqual(state.events, ["search", "failure"]);
});

test("cancellation and movement prevent delayed recovery or mounting", () => {
  const beforeHold = setup();
  beforeHold.controller.press();
  beforeHold.controller.cancel();
  beforeHold.controller.release();
  beforeHold.drain();
  assert.deepEqual(beforeHold.events, []);

  const moving = setup({ canPlace: () => false });
  moving.controller.press();
  moving.runNext();
  moving.runNext();
  moving.position.x += 1;
  moving.drain();
  moving.controller.release();
  assert.deepEqual(moving.events, ["search", "cancelled"]);

  const duringSearch = setup({ canPlace: () => false });
  duringSearch.controller.press();
  duringSearch.runNext();
  duringSearch.runNext();
  duringSearch.controller.cancel();
  duringSearch.controller.release();
  duringSearch.drain();
  assert.deepEqual(duringSearch.events, ["search"]);
});

test("recovery requires horse clearance, nearby NPC clearance and an exit", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function horseRecoveryHitsPlayer(");
  const end = source.indexOf("\nconst horseDismountBounds", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    playerLimit: 100, HORSE_RIDER_COLLISION_HEIGHT: 3.1, HORSE_NPC_PUSH_RADIUS: 1.05,
    stairRiser: 0.5, playerCollisionHeight: 1.7, playerCollisionRadius: 0.4,
    player: { position: { x: 9, y: 0, z: 9 } },
    horsePositionBlocked(_x, _z, _y, _heading, ignored) {
      assert.equal(ignored, "central-lord-horse");
      return false;
    },
    hitsNPC(_x, _z, _y, _height, _radius, includeOffscreen) {
      assert.equal(includeOffscreen, true);
      return false;
    },
    getPlayerSurfaceHeight: () => 0,
  };
  runInNewContext(source.slice(start, end), context);
  assert.equal(context.canRecoverHorseAt(0, 0, 0, 0), true);
  assert.equal(context.canRecoverHorseAt(101, 0, 0, 0), false);
  context.player.position.x = 0;
  context.player.position.z = 0;
  assert.equal(context.canRecoverHorseAt(0, 0, 0, 0), false);
  context.player.position.x = 9;
  context.player.position.z = 9;
  context.hitsNPC = () => true;
  assert.equal(context.canRecoverHorseAt(0, 0, 0, 0), false);
  context.hitsNPC = () => false;
  context.horsePositionBlocked = (x, z) => x !== 0 || z !== 0;
  assert.equal(context.canRecoverHorseAt(0, 0, 0, 0), false);
  context.horsePositionBlocked = () => false;
  context.getPlayerSurfaceHeight = () => 2;
  assert.equal(context.canRecoverHorseAt(0, 0, 0, 0), false);
});

test("recovery ignores the horse's own obstacle but still blocks other objects", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function hitsCollisionBoxes(");
  const end = source.indexOf("\nfunction getLineBoxIntersection(", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    overlapsCollisionBoxXZ: () => true,
    terrainDefaults: { maxStepHeight: 1 },
  };
  runInNewContext(source.slice(start, end), context);
  const horse = { sceneObjectId: "central-lord-horse", minY: 0, maxY: 2 };
  const obstacle = { sceneObjectId: "other", minY: 0, maxY: 2 };
  assert.equal(context.hitsCollisionBoxes([horse], 0, 0, 0, 2, 0.5), true);
  assert.equal(context.hitsCollisionBoxes([horse], 0, 0, 0, 2, 0.5, "central-lord-horse"), false);
  assert.equal(context.hitsCollisionBoxes([horse, obstacle], 0, 0, 0, 2, 0.5, "central-lord-horse"), true);
});

test("only an unmounted nearby player can recover the horse without moving the player", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("const horseUnstick = createHorseUnstickController({");
  const end = source.indexOf("\nlet lordHorseDeathGroundY", start);
  assert.ok(start >= 0 && end > start);
  let options;
  const player = { position: { x: 1, y: 0, z: 2 } };
  const horse = { root: { position: { x: 2, y: 0, z: 2 }, rotation: { y: 0.7 } } };
  const messages = [];
  const moves = [];
  const context = {
    createHorseUnstickController(value) { options = value; return {}; },
    player, centralLordHorse: horse, lordHorseLifecycle: { alive: true },
    horseRiding: { mounted: false, isNearby: () => true, mount: () => true },
    mountedHorseHeading: 0.7, getPlayerSurfaceHeight: () => 0,
    terrainDefaults: { maxStepHeight: 1 }, canRecoverHorseAt: () => true,
    setCentralHorseBlocking(...args) { moves.push(args); },
    jumpVelocity: -4, playerGrounded: true, showToast: (message) => messages.push(message),
    gameStarted: true, document: { hidden: false },
    overlay: { classList: { contains: () => true } },
    controlsDialog: { open: false }, settingsDialog: { open: false },
    bannerPickerOpen: false, recruitmentPickerOpen: false,
    godMapViewActive: false, towerLadderClimb: null,
  };
  runInNewContext(source.slice(start, end), context);
  assert.equal(options.canUse(), true);
  context.horseRiding.mounted = true;
  assert.equal(options.canUse(), false);
  context.horseRiding.mounted = false;
  player.position.x = -10;
  assert.equal(options.canUse(), false);
  player.position.x = 1;
  options.onRecovered(3, 0.25, 7, 0.7);
  assert.deepEqual(moves, [[true, 3, 0.25, 7]]);
  assert.deepEqual(player.position, { x: 1, y: 0, z: 2 });
  assert.equal(context.jumpVelocity, -4);
  assert.equal(context.playerGrounded, true);
  assert.equal(context.horseRiding.mounted, false);
  assert.equal(messages.length, 1);
});

test("E starts the hold only beside an unmounted horse and still dismounts normally", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf('  if (event.code === "KeyE" && gameStarted');
  const end = source.indexOf("  if (event.altKey &&", start);
  assert.ok(start >= 0 && end > start);
  let pressed = 0;
  let dismounted = 0;
  const context = {
    event: { code: "KeyE", repeat: false, preventDefault() {} },
    gameStarted: true, overlay: { classList: { contains: () => true } },
    horseRiding: {
      mounted: true, isNearby: () => true,
      dismount() { dismounted += 1; return true; },
    },
    horseUnstick: { press() { pressed += 1; } },
    playerGrounded: true, godMapViewActive: false, cameraAngle: 0,
    startTowerLadderClimb: () => false, interactWithLordChest: () => false,
    showToast() {},
  };
  const execute = () => runInNewContext(`(function () { ${source.slice(start, end)} })()`, context);
  execute();
  assert.equal(dismounted, 1);
  assert.equal(pressed, 0);
  context.horseRiding.mounted = false;
  execute();
  assert.equal(dismounted, 1);
  assert.equal(pressed, 1);
});

test("horse recovery and mount prompts remain separate and follow interaction state", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("let horseUnstickPromptShown = false;");
  const end = source.indexOf("\nfunction isPlayerWithinCentralGateInteractionRange", start);
  assert.ok(start >= 0 && end > start);
  let visibilityWrites = 0;
  let hidden = true;
  const context = {
    gameStarted: true, player: { position: { x: 0, z: 0 } }, wallEdge: 10,
    isPlayerWithinCentralGateInteractionRange: () => false, gateDestroyed: false,
    getNearbyOutlyingCastleGate: () => null, findNearbyTowerLadder: () => null,
    isPlayerNearLordChest: () => false, playerGrounded: true, towerLadderClimb: null,
    horseRiding: { mounted: false, isNearby: () => true }, cameraAngle: 0,
    npcCrowd: [], crosshairNPCIndex: -1, godMapViewActive: false,
    bannerPickerOpen: false, recruitmentPickerOpen: false, castleBannerFocused: false,
    gatePrompt: {}, gatePromptLabel: {},
    horseUnstickPrompt: {
      get hidden() { return hidden; },
      set hidden(value) { hidden = value; visibilityWrites += 1; },
    },
  };
  runInNewContext(source.slice(start, end), context);
  context.updateInteractionPrompt();
  assert.equal(context.gatePrompt.hidden, false);
  assert.equal(context.gatePromptLabel.textContent, "騎上馬");
  assert.equal(context.horseUnstickPrompt.hidden, false);
  context.updateInteractionPrompt();
  assert.equal(visibilityWrites, 1);
  context.horseRiding.mounted = true;
  context.updateInteractionPrompt();
  assert.equal(context.gatePrompt.hidden, true);
  assert.equal(context.horseUnstickPrompt.hidden, true);
  context.isPlayerWithinCentralGateInteractionRange = () => true;
  context.updateInteractionPrompt();
  assert.equal(context.gatePrompt.hidden, true);
  context.isPlayerWithinCentralGateInteractionRange = () => false;
  context.horseRiding.mounted = false;
  context.updateInteractionPrompt();
  assert.equal(context.gatePrompt.hidden, false);
  assert.equal(context.gatePromptLabel.textContent, "騎上馬");
  context.isPlayerNearLordChest = () => true;
  context.playerEquipment = { weaponsAcquired: false };
  context.updateInteractionPrompt();
  assert.equal(context.horseUnstickPrompt.hidden, true);
});

test("moving an unmounted horse replaces the main and worker obstacle registrations", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function unregisterCentralHorse(");
  const end = source.indexOf("\nfunction horsePositionBlocked(", start);
  assert.ok(start >= 0 && end > start);
  const oldBox = { sceneObjectId: "central-lord-horse", x: 1 };
  const newBox = { sceneObjectId: "central-lord-horse", x: 3 };
  const otherBox = { sceneObjectId: "other", x: 2 };
  const messages = [];
  const updates = [];
  const root = { position: { set(x, y, z) { Object.assign(this, { x, y, z }); } } };
  const context = {
    centralLordHorse: { root, update() {} }, elapsed: 0,
    navMeshObstacleBoxes: [oldBox, otherBox], treeObstacles: [],
    sceneObjectRegistry: {
      unregisterSceneObject: () => ({ collisionBoxes: [oldBox] }),
      registerSceneObject(object, options) {
        assert.equal(object.position.x, 3);
        assert.equal(options.blocksNavigation, true);
        return { blocksNavigation: options.blocksNavigation, collisionBoxes: [newBox] };
      },
    },
    centralHorseRegistration: null, cachedLineOfSightBoxes: [],
    npcPathWorker: {}, sendStaticObstacles(_worker, boxes) { updates.push(boxes); },
    npcOffscreenWorker: {
      replaceStaticObstacles(boxes) { updates.push(boxes); },
      postMessage(message) { messages.push(message); },
    },
    blocksRangedLineOfSight: () => true,
  };
  runInNewContext(`${source.slice(start, end)}\nsetCentralHorseBlocking(true, 3, 0.25, 7);`, context);
  assert.deepEqual(context.navMeshObstacleBoxes, [otherBox, newBox]);
  assert.equal(updates.length, 2);
  assert.equal(updates[0].includes(oldBox), false);
  assert.equal(updates[0].includes(newBox), true);
  assert.equal(messages[0].type, "add-scene-obstacle");
  assert.equal(messages[0].id, "central-lord-horse");
  assert.equal(messages[0].boxes[0], newBox);
});
