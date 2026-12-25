import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("the bottom controls hint is removed and pause actions remain available", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function pauseGame({ playMusic = true } = {}) {");
  const end = source.indexOf("function handlePointerLockFailure()", start);
  assert.ok(start >= 0 && end > start);
  const classes = new Set(["hidden"]);
  const bodyClasses = new Set(["game-active", "pointer-locked"]);
  const beforeUnloadListeners = new Set();
  const elements = new Map([
    ["#overlay-title", {}],
    ["#overlay-copy", {}],
    ["#button-label", {}],
  ]);
  const messages = [];
  const clearedTimers = [];
  let horseRecoveryCancellations = 0;
  const context = {
    gamePaused: false,
    gameStarted: true,
    pointerLockPending: true,
    pointerLockResumeTimer: 17,
    elapsed: 0,
    performance: { now: () => 0 },
    window: {
      clearTimeout(timer) { clearedTimers.push(timer); },
      addEventListener(type, listener) {
        if (type === "beforeunload") beforeUnloadListeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "beforeunload") beforeUnloadListeners.delete(listener);
      },
    },
    npcOffscreenWorker: { postMessage: (message) => messages.push(message.paused) },
    cancelPlayerBowDraw() {},
    horseUnstick: { cancel() { horseRecoveryCancellations += 1; } },
    keys: { clear() {} },
    toastController: { hide() {} },
    document: {
      body: { classList: {
        add: (value) => bodyClasses.add(value),
        remove: (value) => bodyClasses.delete(value),
      } },
      querySelector: (selector) => elements.get(selector),
    },
    navigator: {},
    overlay: { classList: {
      add: (value) => classes.add(value),
      remove: (value) => classes.delete(value),
    } },
    startTitleMusic() {},
    unstickButton: { hidden: true },
    titleScreenButton: { hidden: true },
  };
  const unloadGuardStart = source.indexOf("const preventActiveGamePageClose = (event) => {");
  const unloadGuardEnd = source.indexOf("\n};", unloadGuardStart) + 3;
  assert.ok(unloadGuardStart >= 0 && unloadGuardEnd > unloadGuardStart);
  runInNewContext(
    `${source.slice(unloadGuardStart, unloadGuardEnd)}\nthis.preventActiveGamePageClose = preventActiveGamePageClose;`,
    context,
  );
  runInNewContext(`${source.slice(start, end)}\npauseGame();`, context);
  assert.equal(context.gamePaused, true);
  assert.equal(context.gameStarted, false);
  assert.equal(context.pointerLockPending, false);
  assert.deepEqual(clearedTimers, [17]);
  assert.equal(horseRecoveryCancellations, 1);
  assert.equal(beforeUnloadListeners.size, 0);
  assert.deepEqual(messages, [true]);
  assert.equal(classes.has("hidden"), false);
  assert.equal(bodyClasses.has("game-active"), false);
  assert.equal(bodyClasses.has("pointer-locked"), false);
  assert.equal(elements.get("#button-label").textContent, "繼續遊戲");
  assert.equal(context.unstickButton.hidden, false);
  assert.equal(context.titleScreenButton.hidden, false);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /class="control-hint"/);
  assert.doesNotMatch(html, /class="overlay-foot"/);
  const resumeStart = source.indexOf("function startGame() {");
  const resumeEnd = source.indexOf("createStartConfirmationDialog({", resumeStart);
  assert.ok(resumeStart >= 0 && resumeEnd > resumeStart);
  const startOrder = [];
  Object.assign(context, {
    gameOver: false,
    godMapViewActive: false,
    citizenNPCs: [{}],
    castleOwner: "lord",
    countLivingTerritoryCitizens: (citizens) => citizens.length,
    getTerritoryDefeatReason: () => null,
    initializeWeaponAudio() { startOrder.push("audio"); },
    rainWeather: null,
    backgroundMusic: null,
    weaponAudioContext: null,
    effectsVolume: 0,
    clock: { getDelta() {} },
    renderer: { domElement: {
      requestPointerLock() {
        startOrder.push("pointer-lock");
      },
    } },
    handlePointerLockFailure() {},
    requestStartPointerLock() { context.renderer.domElement.requestPointerLock(); },
    pointerLockResumeAfter: 0,
  });
  context.elapsed = 100;
  context.dayNightStartElapsed = 24;

  runInNewContext(`${source.slice(resumeStart, resumeEnd)}\nstartGame();`, context);
  assert.deepEqual(startOrder, ["pointer-lock", "audio"]);
  assert.equal(context.pointerLockPending, true);
  assert.equal(context.gamePaused, false);
  assert.equal(context.gameStarted, true);
  assert.equal(context.dayNightStartElapsed, 24);
  assert.equal(beforeUnloadListeners.has(context.preventActiveGamePageClose), true);
  const unloadEvent = { prevented: false, preventDefault() { this.prevented = true; } };
  for (const listener of beforeUnloadListeners) listener(unloadEvent);
  assert.equal(unloadEvent.prevented, true);
  assert.equal(unloadEvent.returnValue, "");
  assert.equal(bodyClasses.has("game-active"), true);
  assert.equal(classes.has("hidden"), true);
  assert.deepEqual(messages, [true, false]);
});

test("the quest board pause and input do not start title music", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const pauseStart = source.indexOf("function pauseGame({ playMusic = true } = {}) {");
  const pauseEnd = source.indexOf("\nfunction pauseGameFromEscape()", pauseStart);
  const inputStart = source.indexOf('window.addEventListener("pointerdown", () => {');
  const inputEnd = source.indexOf("\nupdateNPCViewDistanceControl(loadNPCViewDistance());", inputStart);
  assert.ok(pauseStart >= 0 && pauseEnd > pauseStart);
  assert.ok(inputStart >= 0 && inputEnd > inputStart);

  const inputHandlers = {};
  const overlayClasses = new Set();
  const counts = { title: 0, initialize: 0, effects: 0 };
  const context = {
    gamePaused: false,
    gameStarted: true,
    pointerLockPending: false,
    pointerLockResumeTimer: 0,
    preventActiveGamePageClose() {},
    window: {
      clearTimeout() {},
      removeEventListener() {},
      addEventListener(type, handler) { inputHandlers[type] = handler; },
    },
    cancelPlayerBowDraw() {},
    horseUnstick: { cancel() {} },
    playerGuardHeld: false,
    npcOffscreenWorker: null,
    keys: { clear() {} },
    toastController: { hide() {} },
    document: {
      body: { classList: { remove() {} } },
      querySelector: () => ({ textContent: "" }),
    },
    navigator: {},
    overlay: { classList: {
      add: (value) => overlayClasses.add(value),
      remove: (value) => overlayClasses.delete(value),
      contains: (value) => overlayClasses.has(value),
    } },
    startTitleMusic() { counts.title += 1; },
    initializeWeaponAudio() { counts.initialize += 1; },
    rainWeather: { startAudio() { counts.effects += 1; } },
    weaponAudioContext: {},
    effectsVolume: 0.5,
    unstickButton: { hidden: true },
    titleScreenButton: { hidden: true },
    questBoard: { isOpen: () => true },
  };

  runInNewContext(
    `${source.slice(pauseStart, pauseEnd)}\npauseGame({ playMusic: false });`,
    context,
  );
  runInNewContext(source.slice(inputStart, inputEnd), context);
  inputHandlers.pointerdown();
  inputHandlers.keydown();
  assert.deepEqual(counts, { title: 0, initialize: 0, effects: 0 });

  context.questBoard.isOpen = () => false;
  inputHandlers.pointerdown();
  inputHandlers.keydown();
  assert.deepEqual(counts, { title: 2, initialize: 2, effects: 2 });
});

test("test mode toggles the diagnostic HUD state", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function setThirdPersonTestMode(enabled) {");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const classes = new Set();
  const context = {
    thirdPersonTestMode: false,
    playerEnemyMode: true,
    playerTestVulnerable: true,
    gameStarted: false,
    syncOffscreenNPCWorld() {},
    syncNPCMapVisualVisibility() {},
    syncRecruitMapPathSubscription() {},
    document: { body: { classList: {
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    } } },
  };
  runInNewContext(`${source.slice(start, end + 2)}\nthis.setMode = setThirdPersonTestMode;`, context);
  context.setMode(true);
  assert.equal(context.thirdPersonTestMode, true);
  assert.equal(classes.has("test-mode"), true);
  context.setMode(false);
  assert.equal(context.thirdPersonTestMode, false);
  assert.equal(context.playerEnemyMode, false);
  assert.equal(context.playerTestVulnerable, false);
  assert.equal(classes.has("test-mode"), false);
});

test("Escape waits for pointer unlock before showing the pause menu", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const pauseStart = source.indexOf("function pauseGameFromEscape() {");
  const pauseEnd = source.indexOf("\n}", pauseStart) + 2;
  const lockHandlerStart = source.indexOf('document.addEventListener("pointerlockchange", () => {');
  const lockHandlerEnd = source.indexOf('\ndocument.addEventListener("pointerlockerror"', lockHandlerStart);
  assert.ok(pauseStart >= 0 && pauseEnd > pauseStart);
  assert.ok(lockHandlerStart >= 0 && lockHandlerEnd > lockHandlerStart);

  const canvas = {};
  const actions = [];
  let pointerLockChangeHandler;
  const context = {
    document: {
      pointerLockElement: canvas,
      body: { classList: { add() {}, remove() {} } },
      addEventListener(type, handler) {
        if (type === "pointerlockchange") pointerLockChangeHandler = handler;
      },
      exitPointerLock() {
        actions.push("unlock-requested");
        this.pointerLockElement = null;
      },
    },
    renderer: { domElement: canvas },
    hasPointerLock: true,
    suppressPointerUnlockPause: true,
    suppressPointerUnlockPauseTimer: 1,
    window: { clearTimeout() { actions.push("clear-suppression"); } },
    gameOver: false,
    gameStarted: true,
    godMapViewActive: false,
    mouseLookFallback: false,
    pointerLockPending: false,
    navigator: {},
    performance: { now: () => 100 },
    pauseGame() {
      actions.push("paused");
      context.gameStarted = false;
    },
  };
  runInNewContext(
    `${source.slice(pauseStart, pauseEnd)}\n${source.slice(lockHandlerStart, lockHandlerEnd)}\npauseGameFromEscape();`,
    context,
  );

  assert.deepEqual(actions, ["clear-suppression", "unlock-requested"]);
  pointerLockChangeHandler();
  assert.deepEqual(actions, ["clear-suppression", "unlock-requested", "paused"]);
  assert.equal(context.gameStarted, false);
  assert.equal(context.pointerLockResumeAfter, 1400);
});

test("resuming during the browser unlock cooldown keeps the first click and delays the lock request", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function startGame() {");
  const end = source.indexOf("createStartConfirmationDialog({", start);
  assert.ok(start >= 0 && end > start);
  let scheduled;
  const actions = [];
  const context = {
    gameOver: false,
    godMapViewActive: false,
    citizenNPCs: [],
    castleOwner: "lord",
    countLivingTerritoryCitizens: () => 0,
    getTerritoryDefeatReason: () => null,
    mouseLookFallback: false,
    pointerLockPending: false,
    pointerLockResumeAfter: 1600,
    performance: { now: () => 700 },
    renderer: { domElement: { requestPointerLock() {} } },
    requestStartPointerLock() { actions.push("lock"); },
    pointerLockWaitingMessage: "waiting",
    showToast(message) { actions.push(message); },
    window: {
      setTimeout(callback, delay) {
        scheduled = { callback, delay };
        return 1;
      },
      addEventListener() {},
    },
    initializeWeaponAudio() {},
    npcOffscreenWorker: null,
    rainWeather: null,
    backgroundMusic: null,
    gamePaused: true,
    gameStarted: false,
    elapsed: 0,
    preventActiveGamePageClose() {},
    document: { hidden: false, body: { classList: { add() {} } } },
    overlay: { classList: { add() {} } },
    keys: { clear() {} },
    clock: { getDelta() {} },
  };
  runInNewContext(`${source.slice(start, end)}\nstartGame();`, context);
  assert.deepEqual(actions, ["waiting"]);
  assert.equal(scheduled.delay, 900);
  assert.equal(context.gameStarted, true);
  scheduled.callback();
  assert.deepEqual(actions, ["waiting", "lock"]);
  assert.equal(context.pointerLockResumeTimer, 0);
});

test("Escape cancels the browser unlock gesture and requests a script-driven unlock", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function releasePointerLockBeforeEscapeDefault(event) {");
  const end = source.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start);

  const canvas = {};
  const actions = [];
  const context = {
    gameStarted: true,
    godMapViewActive: false,
    controlsDialog: { open: false },
    settingsDialog: { open: false },
    recruitmentPickerOpen: false,
    bannerPickerOpen: false,
    hasPointerLock: true,
    document: {
      pointerLockElement: canvas,
      exitPointerLock() { actions.push("exit"); },
    },
    renderer: { domElement: canvas },
    suppressPointerUnlockPause: true,
    suppressPointerUnlockPauseTimer: 1,
    window: { clearTimeout() { actions.push("clear-suppression"); } },
  };
  const event = {
    code: "Escape",
    preventDefault() { actions.push("prevent-default"); },
    stopImmediatePropagation() { actions.push("stop-propagation"); },
  };
  runInNewContext(
    `${source.slice(start, end)}\nreleasePointerLockBeforeEscapeDefault(event);`,
    { ...context, event },
  );
  assert.deepEqual(actions, [
    "prevent-default",
    "stop-propagation",
    "clear-suppression",
    "exit",
  ]);
});

test("a late pointer-lock error cannot override a successful lock", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("const pointerLockFailureMessage = ");
  const end = source.indexOf("\nfunction startGame()", start);
  assert.ok(start >= 0 && end > start);

  const canvas = {};
  const failureMessage = "無法鎖定滑鼠；直接移動滑鼠環顧，按 ESC 釋放控制。";
  const bodyClasses = new Set();
  const context = {
    pointerLockPending: true,
    hasPointerLock: false,
    mouseLookFallback: true,
    renderer: { domElement: canvas },
    document: {
      pointerLockElement: canvas,
      body: { classList: {
        add: (value) => bodyClasses.add(value),
        remove: (value) => bodyClasses.delete(value),
      } },
    },
    toastElement: { textContent: failureMessage },
    toastController: { hide() {} },
    showToast() { throw new Error("A stale failure must not be shown."); },
  };
  runInNewContext(`${source.slice(start, end)}\nhandlePointerLockFailure();`, context);

  assert.equal(context.pointerLockPending, false);
  assert.equal(context.hasPointerLock, true);
  assert.equal(context.mouseLookFallback, false);
  assert.equal(context.toastElement.textContent, "");
  assert.equal(bodyClasses.has("pointer-locked"), true);
});
