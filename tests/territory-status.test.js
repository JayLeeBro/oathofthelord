import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  countLivingTerritoryCitizens,
  getTerritoryDefeatReason,
  hasLordCapturedAllCastles,
} from "../src/core/territory-status.js";
import { showDefeatScreen } from "../src/ui/defeat-screen.js";
import { showVictoryScreen } from "../src/ui/victory-screen.js";

test("population excludes artisans and chefs while counting visible and offscreen civilians", () => {
  const citizens = [
    { role: "civilian", profession: "citizen", alive: true, renderActive: false },
    { role: "civilian", profession: "citizen", alive: true, renderActive: true },
    { role: "civilian", profession: "artisan", alive: true },
    { role: "civilian", profession: "chef", alive: true },
    { role: "civilian", alive: false },
    { role: "soldier", alive: true },
  ];
  assert.equal(countLivingTerritoryCitizens(citizens), 2);
  assert.equal(countLivingTerritoryCitizens(citizens.slice(2)), 0);
  assert.equal(getTerritoryDefeatReason(countLivingTerritoryCitizens(citizens.slice(2)), "lord"), "population");
});

test("either a captured central castle or zero people ends the game", () => {
  assert.equal(getTerritoryDefeatReason(1, "lord"), null);
  assert.equal(getTerritoryDefeatReason(0, "lord"), "population");
  assert.equal(getTerritoryDefeatReason(5, "bandit"), "castle");
  assert.equal(getTerritoryDefeatReason(5, "frostwolf-clan"), "castle");
});

test("the lord wins only after taking the central and every outlying castle", () => {
  const outlyingCastles = [
    { faction: "lord" }, { faction: "lord" }, { faction: "lord" },
    { faction: "lord" },
  ];
  assert.equal(hasLordCapturedAllCastles("lord", outlyingCastles), true);
  assert.equal(hasLordCapturedAllCastles("bandit", outlyingCastles), false);
  outlyingCastles[2].faction = "frostwolf-clan";
  assert.equal(hasLordCapturedAllCastles("lord", outlyingCastles), false);
});

test("Ctrl+W is consumed before it can become a movement input", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf('window.addEventListener("keydown", (event) => {');
  const end = source.indexOf('  if (event.code === "F4"', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end).replace(
    'window.addEventListener("keydown", (event) => {',
    "this.handle = (event) => {",
  );
  const context = {
    keys: new Set(["KeyW"]),
  };
  runInNewContext(`${handler}\n};`, context);
  const event = {
    ctrlKey: true,
    altKey: false,
    code: "KeyW",
    prevented: false,
    stopped: false,
    preventDefault() { this.prevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  };
  context.handle(event);

  assert.equal(event.prevented, true);
  assert.equal(event.stopped, true);
  assert.equal(context.keys.has("KeyW"), false);
});

test("claiming every castle ends an active game with victory", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function checkTerritoryVictory()");
  const end = source.indexOf("\nfunction handlePointerLockFailure()", start);
  assert.ok(start >= 0 && end > start);
  const outlyingCastles = [
    { faction: "lord" }, { faction: "lord" }, { faction: "lord" },
    { faction: "bandit" },
  ];
  const reasons = [];
  const context = {
    gameStarted: true,
    gameOver: false,
    castleOwner: "lord",
    outlyingCastles,
    hasLordCapturedAllCastles,
    finishTerritoryGame: (reason) => reasons.push(reason),
  };
  runInNewContext(
    `${source.slice(start, end)}\nthis.check = checkTerritoryVictory;`,
    context,
  );
  assert.equal(context.check(), false);
  assert.deepEqual(reasons, []);
  outlyingCastles[3].faction = "lord";
  assert.equal(context.check(), true);
  assert.deepEqual(reasons, ["victory"]);
  context.gameOver = true;
  assert.equal(context.check(), false);
});

test("citizen death updates population after main-thread or worker handoff", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  function extract(name, nextName) {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf(`\nfunction ${nextName}(`, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  }
  for (const offscreen of [false, true]) {
    const npc = { role: "civilian", alive: true, health: 1, index: 1 };
    const calls = [];
    const context = {
      npc,
      getNPCDefense: () => 0,
      random: () => 0.5,
      corpseLifetime: 10,
      gateCloserIndex: -1,
      isCastleAttacker: () => false,
      scheduleSpecialistRespawn() {},
      performance: { now: () => 0 },
      updateNPCPopulationLabels() { calls.push("population"); },
      checkTerritoryDefeat() { calls.push("defeat"); },
      setNPCThought() {},
      enforceSceneCorpseLimit() {},
      syncOffscreenNPCWorld() {},
    };
    if (offscreen) {
      context.state = { alive: false };
      runInNewContext(`${extract("applyNPCOffscreenState", "findNearbyWalkableMealExitPosition")}\napplyNPCOffscreenState(npc, state);`, context);
    } else {
      runInNewContext(`${extract("applyNPCDamage", "updateNPCProjectiles")}\napplyNPCDamage(null, npc, 5, false);`, context);
    }
    assert.equal(npc.alive, false);
    assert.deepEqual(calls, ["population", "defeat"]);
  }
});

test("defeat pauses the game and only offers a return to the title", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function finishTerritoryGame(reason) {");
  const end = source.indexOf("function handlePointerLockFailure()", start);
  assert.ok(start >= 0 && end > start);
  for (const reason of ["population", "castle"]) {
    const title = {};
    const copy = {};
    const elements = new Map([["#overlay-title", title], ["#overlay-copy", copy]]);
    const context = {
      gameStarted: true,
      gameOver: false,
      castleOwner: reason === "castle" ? "bandit" : "lord",
      citizenNPCs: [
        { role: "civilian", profession: "citizen", alive: reason !== "population" },
        { role: "civilian", profession: "artisan", alive: true },
        { role: "civilian", profession: "chef", alive: true },
      ],
      countLivingTerritoryCitizens,
      getTerritoryDefeatReason,
      showDefeatScreen,
      pauseGame() { context.gameStarted = false; context.pauses += 1; },
      pauses: 0,
      bannerPickerOpen: false,
      recruitmentPickerOpen: false,
      renderer: { domElement: {} },
      document: { pointerLockElement: null, querySelector: (selector) => elements.get(selector) },
      startButton: {},
      unstickButton: {},
      titleScreenButton: {},
    };
    runInNewContext(`${source.slice(start, end)}\nthis.check = checkTerritoryDefeat;`, context);
    assert.equal(context.check(), true);
    assert.equal(context.gameOver, true);
    assert.equal(context.pauses, 1);
    assert.equal(title.textContent, "遊戲失敗");
    assert.match(copy.textContent, reason === "castle" ? /中央城塞/ : /平民/);
    assert.equal(context.startButton.hidden, true);
    assert.equal(context.unstickButton.hidden, true);
    assert.equal(context.titleScreenButton.hidden, false);
    assert.equal(context.check(), false);
    assert.equal(context.pauses, 1);
  }
});

test("victory screen offers only a return to the title", () => {
  const elements = {
    title: {}, copy: {}, startButton: {}, unstickButton: {}, titleScreenButton: {},
  };
  showVictoryScreen(elements);
  assert.equal(elements.title.textContent, "遊戲勝利");
  assert.match(elements.copy.textContent, /佔領所有城塞/);
  assert.equal(elements.startButton.hidden, true);
  assert.equal(elements.unstickButton.hidden, true);
  assert.equal(elements.titleScreenButton.hidden, false);
});

test("F6 declares victory only in test mode and only once", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf('window.addEventListener("keydown", (event) => {');
  const end = source.indexOf("  if (settingsDialog.open) return;", start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = {
    thirdPersonTestMode: true,
    gameOver: false,
    settingsDialog: { open: true, close() { this.open = false; } },
    finishTerritoryGame: (reason) => calls.push(reason),
  };
  const handler = source.slice(start, end).replace(
    'window.addEventListener("keydown", (event) => {',
    "this.handle = (event) => {",
  );
  runInNewContext(`${handler}\n};`, context);
  const press = (code, repeat = false) => {
    const event = { code, repeat, prevented: false, preventDefault() { this.prevented = true; } };
    context.handle(event);
    return event.prevented;
  };

  assert.equal(press("F6"), true);
  assert.deepEqual(calls, ["victory"]);
  assert.equal(context.settingsDialog.open, false);
  assert.equal(press("F6", true), false);
  context.gameOver = true;
  assert.equal(press("F6"), false);
  context.gameOver = false;
  context.thirdPersonTestMode = false;
  assert.equal(press("F6"), false);
  assert.deepEqual(calls, ["victory"]);
});

test("F7 triggers the defeat screen only in test mode", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf('window.addEventListener("keydown", (event) => {');
  const end = source.indexOf("  if (settingsDialog.open) return;", start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = {
    thirdPersonTestMode: true,
    gameOver: false,
    settingsDialog: { open: true, close() { this.open = false; } },
    finishTerritoryGame: (reason) => calls.push(reason),
  };
  const handler = source.slice(start, end).replace(
    'window.addEventListener("keydown", (event) => {',
    "this.handle = (event) => {",
  );
  runInNewContext(`${handler}\n};`, context);
  const press = (code, repeat = false) => {
    const event = { code, repeat, prevented: false, preventDefault() { this.prevented = true; } };
    context.handle(event);
    return event.prevented;
  };
  assert.equal(press("F7"), true);
  assert.deepEqual(calls, ["test"]);
  assert.equal(context.settingsDialog.open, false);
  assert.equal(press("F7", true), false);
  context.gameOver = true;
  assert.equal(press("F7"), false);
  context.gameOver = false;
  context.thirdPersonTestMode = false;
  assert.equal(press("F7"), false);
  assert.deepEqual(calls, ["test"]);

  const elements = { title: {}, copy: {}, startButton: {}, unstickButton: {}, titleScreenButton: {} };
  showDefeatScreen(elements, "test");
  assert.match(elements.copy.textContent, /測試模式/);
  assert.equal(elements.title.textContent, "遊戲失敗");
  showDefeatScreen(elements, "lord");
  assert.match(elements.copy.textContent, /領主已戰死/);
});
