import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);

function extract(startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

const openQuestBoard = extract(
  "function openQuestBoard() {",
  "\n}\n\nconst pointerLockFailureMessage",
);
const pauseGameFromEscape = extract(
  "function pauseGameFromEscape() {",
  "\nfunction releasePointerLockBeforeEscapeDefault",
);
const releasePointerLockBeforeEscapeDefault = extract(
  "function releasePointerLockBeforeEscapeDefault(event) {",
  "\nfunction finishTerritoryGame",
);
const startGame = extract(
  "function startGame() {",
  "\ncreateStartConfirmationDialog({",
);
const keydownHandler = extract(
  'window.addEventListener("keydown", (event) => {',
  '\n});\n\nwindow.addEventListener("wheel"',
);

function createKeyboardHarness() {
  const calls = [];
  let keydown;
  const context = {
    gameStarted: true,
    gameOver: false,
    godMapViewActive: true,
    questBoard: {
      isOpen: () => false,
      open: (quests) => calls.push(["quest-open", quests]),
    },
    controlsDialog: { open: false },
    settingsDialog: { open: false },
    recruitmentPickerOpen: false,
    bannerPickerOpen: false,
    thirdPersonTestMode: false,
    getCentralQuestEntries: () => {
      calls.push(["get-quests"]);
      return ["quest-entry"];
    },
    pauseGame: (options) => {
      calls.push(["pause", options]);
      context.gameStarted = false;
    },
    setGodMapViewActive: (active) => {
      calls.push(["close-map", active]);
      context.godMapViewActive = active;
    },
    updateQuestObjectiveMarker: () => calls.push(["update-markers"]),
    document: {
      pointerLockElement: null,
      body: { classList: { add: (value) => calls.push(["body-add", value]) } },
      exitPointerLock: () => calls.push(["exit-pointer-lock"]),
    },
    renderer: { domElement: {} },
    overlay: { classList: { add: (value) => calls.push(["overlay-add", value]) } },
    window: {
      addEventListener(type, listener) {
        if (type === "keydown") keydown = listener;
      },
    },
  };

  runInNewContext(
    `${openQuestBoard}\n${pauseGameFromEscape}\n${keydownHandler}`,
    context,
  );
  return { calls, context, keydown };
}

function createKeyEvent(code) {
  return {
    code,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

test("J opens the quest board after closing the active map", () => {
  const { calls, context, keydown } = createKeyboardHarness();
  const event = createKeyEvent("KeyJ");

  keydown(event);

  const callNames = calls.map(([name]) => name);
  assert.ok(callNames.indexOf("pause") < callNames.indexOf("close-map"));
  assert.ok(callNames.indexOf("close-map") < callNames.indexOf("quest-open"));
  assert.equal(context.godMapViewActive, false);
  assert.equal(event.defaultPrevented, true);
});

test("Escape from the map opens the pause screen and keeps map mode active", () => {
  const { calls, context, keydown } = createKeyboardHarness();
  const event = createKeyEvent("Escape");

  keydown(event);

  assert.equal(context.godMapViewActive, true);
  assert.equal(calls.some(([name]) => name === "pause"), true);
  assert.equal(calls.some(([name]) => name === "close-map"), false);
  assert.equal(event.defaultPrevented, true);
});

test("Escape on the map is not consumed by pointer-lock unlock handling", () => {
  const canvas = {};
  const actions = [];
  const context = {
    event: {
      code: "Escape",
      preventDefault() { actions.push("prevent-default"); },
      stopImmediatePropagation() { actions.push("stop-immediate"); },
    },
    gameStarted: true,
    godMapViewActive: true,
    controlsDialog: { open: false },
    settingsDialog: { open: false },
    recruitmentPickerOpen: false,
    bannerPickerOpen: false,
    hasPointerLock: true,
    renderer: { domElement: canvas },
    document: {
      pointerLockElement: canvas,
      exitPointerLock() { actions.push("exit-pointer-lock"); },
    },
    window: { clearTimeout() { actions.push("clear-timer"); } },
    suppressPointerUnlockPause: false,
    suppressPointerUnlockPauseTimer: 1,
  };

  runInNewContext(
    `${releasePointerLockBeforeEscapeDefault}\nreleasePointerLockBeforeEscapeDefault(event);`,
    context,
  );

  assert.deepEqual(actions, []);
});

function createMapResumeContext() {
  let pointerLockRequests = 0;
  let unstickHandler;
  const context = {
    gameOver: false,
    citizenNPCs: [],
    castleOwner: "lord",
    countLivingTerritoryCitizens: () => 0,
    getTerritoryDefeatReason: () => null,
    godMapViewActive: true,
    mouseLookFallback: false,
    pointerLockPending: false,
    renderer: {
      domElement: {
        requestPointerLock() {
          pointerLockRequests += 1;
        },
      },
    },
    requestStartPointerLock() {
      pointerLockRequests += 1;
    },
    pointerLockResumeAfter: 0,
    performance: { now: () => 10 },
    initializeWeaponAudio() {},
    npcOffscreenWorker: null,
    rainWeather: null,
    backgroundMusic: null,
    weaponAudioContext: null,
    effectsVolume: 0,
    gamePaused: true,
    gameStarted: false,
    elapsed: 0,
    dayNightStartElapsed: 0,
    window: { addEventListener() {} },
    preventActiveGamePageClose() {},
    banditCampReplenishmentLastTime: 0,
    recruitmentRespawnLastTime: null,
    playerRecruitmentLastTime: null,
    document: {
      hidden: false,
      body: { classList: { add() {} } },
    },
    overlay: { classList: { add() {} } },
    keys: { clear() {} },
    clock: { getDelta() {} },
    unstickButton: {
      addEventListener(_type, handler) {
        unstickHandler = handler;
      },
    },
    escapeStuckPosition: () => true,
  };

  return {
    context,
    getPointerLockRequests: () => pointerLockRequests,
    runUnstickHandler() {
      unstickHandler();
    },
  };
}

test("continue and stuck escape keep the cursor visible when resuming the map", () => {
  const continueHarness = createMapResumeContext();
  runInNewContext(`${startGame}\nstartGame();`, continueHarness.context);
  assert.equal(continueHarness.getPointerLockRequests(), 0);
  assert.equal(continueHarness.context.pointerLockPending, false);
  assert.equal(continueHarness.context.godMapViewActive, true);

  const unstickHarness = createMapResumeContext();
  runInNewContext(
    `${startGame}\nunstickButton.addEventListener("click", () => {
      if (escapeStuckPosition()) startGame();
    });`,
    unstickHarness.context,
  );
  unstickHarness.runUnstickHandler();
  assert.equal(unstickHarness.getPointerLockRequests(), 0);
  assert.equal(unstickHarness.context.pointerLockPending, false);
  assert.equal(unstickHarness.context.godMapViewActive, true);
});
