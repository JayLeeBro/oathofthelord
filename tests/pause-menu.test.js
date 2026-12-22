import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("the bottom controls hint is removed and pause actions remain available", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function pauseGame() {");
  const end = source.indexOf("function handlePointerLockFailure()", start);
  assert.ok(start >= 0 && end > start);
  const classes = new Set(["hidden"]);
  const bodyClasses = new Set(["game-active"]);
  const beforeUnloadListeners = new Set();
  const elements = new Map([
    ["#overlay-title", {}],
    ["#overlay-copy", {}],
    ["#button-label", {}],
  ]);
  const messages = [];
  const context = {
    gamePaused: false,
    gameStarted: true,
    window: {
      addEventListener(type, listener) {
        if (type === "beforeunload") beforeUnloadListeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "beforeunload") beforeUnloadListeners.delete(listener);
      },
    },
    npcOffscreenWorker: { postMessage: (message) => messages.push(message.paused) },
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
  assert.equal(beforeUnloadListeners.size, 0);
  assert.deepEqual(messages, [true]);
  assert.equal(classes.has("hidden"), false);
  assert.equal(bodyClasses.has("game-active"), false);
  assert.equal(elements.get("#button-label").textContent, "繼續遊戲");
  assert.equal(context.unstickButton.hidden, false);
  assert.equal(context.titleScreenButton.hidden, false);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /class="control-hint"/);
  assert.doesNotMatch(html, /class="overlay-foot"/);
  const resumeStart = source.indexOf("function startGame() {");
  const resumeEnd = source.indexOf("createStartConfirmationDialog({", resumeStart);
  assert.ok(resumeStart >= 0 && resumeEnd > resumeStart);
  Object.assign(context, {
    gameOver: false,
    citizenNPCs: [{}],
    castleOwner: "lord",
    countLivingTerritoryCitizens: (citizens) => citizens.length,
    getTerritoryDefeatReason: () => null,
    initializeWeaponAudio() {},
    rainWeather: null,
    backgroundMusic: null,
    weaponAudioContext: null,
    effectsVolume: 0,
    clock: { getDelta() {} },
    renderer: { domElement: {} },
    handlePointerLockFailure() {},
  });

  runInNewContext(`${source.slice(resumeStart, resumeEnd)}\nstartGame();`, context);
  assert.equal(context.gamePaused, false);
  assert.equal(context.gameStarted, true);
  assert.equal(beforeUnloadListeners.has(context.preventActiveGamePageClose), true);
  const unloadEvent = { prevented: false, preventDefault() { this.prevented = true; } };
  for (const listener of beforeUnloadListeners) listener(unloadEvent);
  assert.equal(unloadEvent.prevented, true);
  assert.equal(unloadEvent.returnValue, "");
  assert.equal(bodyClasses.has("game-active"), true);
  assert.equal(classes.has("hidden"), true);
  assert.deepEqual(messages, [true, false]);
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
