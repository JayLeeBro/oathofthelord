import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { areAlliedFactions } from "../src/core/faction-relationships.js";
import {
  canDisplayNPCThought,
  canQueueNPCThought,
  chooseBanditCampThought,
  markNPCThoughtDisplayed,
  queueNPCThought,
  updateBanditCampThoughtTimers,
  updateExpeditionThoughtTimers,
} from "../src/entities/npc-thought.js";

function getNPCEnemyCheck(source) {
  const start = source.indexOf("function isNPCEnemyOfCastle(");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end + 2);
}

test("camp bandit thoughts reflect travel, activities and combat", () => {
  for (const [activity, word] of [
    ["patrol", "動靜"], ["eat", "吃"], ["chat", "聊"], ["warm", "暖"],
  ]) {
    const npc = { campActivity: activity, campTaskPhase: "travel" };
    const travelThought = chooseBanditCampThought(npc);
    npc.campTaskPhase = "act";
    const actThought = chooseBanditCampThought(npc);
    assert.match(travelThought, new RegExp(word));
    assert.match(actThought, new RegExp(word));
    assert.notEqual(travelThought, actThought);
  }
  assert.match(chooseBanditCampThought({ aiState: "engage", weaponType: 2 }), /瞄準/);
  assert.match(chooseBanditCampThought({ combatActive: true, weaponType: 0 }), /敵人/);
});

test("routine central patrol thoughts do not repeat the meal-completion announcement", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function chooseNPCThought(");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    npc: { role: "soldier", aiState: "solo-patrol" },
    usesSoldierBehavior: () => true,
  };
  const thought = runInNewContext(`${source.slice(start, end + 2)}\nchooseNPCThought(npc);`, context);
  assert.match(thought, /巡邏/);
  assert.doesNotMatch(thought, /吃飽/);
});

test("camp thought timers continue while offscreen without changing other NPCs", () => {
  const npc = { banditCampId: 0, banditCampMode: "camp", thoughtTimer: 2, interactionThoughtTimer: 1 };
  updateBanditCampThoughtTimers(npc, 0.5);
  assert.equal(npc.thoughtTimer, 1.5);
  assert.equal(npc.interactionThoughtTimer, 0.5);
  updateBanditCampThoughtTimers(npc, 2);
  assert.equal(npc.thoughtTimer, 0);
  assert.equal(npc.interactionThoughtTimer, 0);
  const other = { thoughtTimer: 2, interactionThoughtTimer: 1 };
  updateBanditCampThoughtTimers(other, 1);
  assert.equal(other.thoughtTimer, 2);
});

test("interacting without a focused NPC does not display a prompt", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const interaction = source.slice(
    source.indexOf("function interactWithCrosshairNPC("),
    source.indexOf("function findPlayerAttackTarget("),
  );
  const messages = [];
  const context = {
    crosshairNPCIndex: 5,
    findNPCAtCrosshair: () => null,
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${interaction}\ninteractWithCrosshairNPC();`, context);
  assert.equal(context.crosshairNPCIndex, -1);
  assert.deepEqual(messages, []);
});

test("interacting with a camp bandit uses its current activity rather than an old thought", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const enemyCheck = getNPCEnemyCheck(source);
  const interaction = source.slice(
    source.indexOf("function interactWithCrosshairNPC("),
    source.indexOf("function findPlayerAttackTarget("),
  );
  const npc = {
    alive: true, banditCampId: 0, banditCampMode: "camp",
    campActivity: "patrol", campTaskPhase: "travel",
    thought: "舊的想法", thoughtTimer: 2, healthBarTimer: 0,
  };
  const context = {
    npc, elapsed: 0, crosshairNPCIndex: -1,
    thirdPersonTestMode: true, castleOwner: "lord",
    getNPCFaction: () => "bandit",
    areAlliedFactions,
    canQueueNPCThought, queueNPCThought, chooseBanditCampThought,
    findNPCAtCrosshair: () => npc,
  };
  runInNewContext(`${enemyCheck}\n${interaction}\ninteractWithCrosshairNPC();`, context);
  assert.equal(npc.thought, chooseBanditCampThought(npc));
  assert.equal(npc.interactionThoughtTimer, 5);
});

test("enemy thoughts can only be read in test mode", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const enemyCheck = getNPCEnemyCheck(source);
  const interaction = source.slice(
    source.indexOf("function interactWithCrosshairNPC("),
    source.indexOf("function findPlayerAttackTarget("),
  );
  const npc = {
    alive: true, faction: "bandit", thought: "", thoughtTimer: 0,
    healthBarTimer: 0,
  };
  const messages = [];
  const context = {
    npc, elapsed: 0, crosshairNPCIndex: -1,
    thirdPersonTestMode: false, castleOwner: "lord",
    getNPCFaction: () => npc.faction,
    areAlliedFactions,
    canQueueNPCThought, queueNPCThought,
    findNPCAtCrosshair: () => npc,
    chooseNPCThought: () => "敵人的計畫",
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${enemyCheck}\n${interaction}\ninteractWithCrosshairNPC();`, context);
  assert.equal(npc.thought, "");
  assert.equal(messages.length, 1);
  assert.match(messages[0], /測試模式/);

  context.thirdPersonTestMode = true;
  runInNewContext(`${enemyCheck}\n${interaction}\ninteractWithCrosshairNPC();`, context);
  assert.equal(npc.thought, "敵人的計畫");
});

test("thoughts wait five seconds after an actual display, independently per NPC", () => {
  const npc = {};
  const other = {};
  assert.equal(queueNPCThought(npc, "first", 2, 0), true);
  assert.equal(queueNPCThought(npc, "replaced before display", 2, 1), true);
  assert.equal(canDisplayNPCThought(npc, 10), true);
  markNPCThoughtDisplayed(npc, 10);
  markNPCThoughtDisplayed(npc, 12);
  assert.equal(npc.thoughtNextDisplayAt, 15);
  assert.equal(canDisplayNPCThought(npc, 12), true);
  assert.equal(queueNPCThought(npc, "too soon", 2, 14.999), false);
  assert.equal(npc.thought, "replaced before display");
  assert.equal(queueNPCThought(other, "independent", 2, 12), true);
  assert.equal(queueNPCThought(npc, "next", 2, 15), true);
  assert.equal(npc.thoughtDisplayed, false);
  markNPCThoughtDisplayed(npc, 15);
  assert.equal(npc.thoughtNextDisplayAt, 20);
});

test("NPC thought setters and player interaction respect the same cooldown", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const enemyCheck = getNPCEnemyCheck(source);
  const functions = source.slice(
    source.indexOf("function setNPCThought("),
    source.indexOf("function chooseNPCThought("),
  ) + source.slice(
    source.indexOf("function interactWithCrosshairNPC("),
    source.indexOf("function findPlayerAttackTarget("),
  );
  const npc = { alive: true, thought: "", thoughtTimer: 0, healthBarTimer: 0 };
  const messages = [];
  const context = {
    npc, elapsed: 0, crosshairNPCIndex: -1,
    thirdPersonTestMode: false, castleOwner: "lord",
    getNPCFaction: () => "civilian",
    areAlliedFactions,
    canQueueNPCThought, queueNPCThought,
    findNPCAtCrosshair: () => npc,
    chooseNPCThought: () => "chosen",
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${enemyCheck}\n${functions}`, context);
  context.setNPCThought(npc, "first", 2);
  markNPCThoughtDisplayed(npc, 0);
  context.elapsed = 1;
  context.setSoldierDutyThought(npc, "interrupt", 2);
  assert.equal(npc.thought, "first");
  context.interactWithCrosshairNPC();
  assert.equal(npc.thoughtTimer, 2);
  npc.thoughtTimer = 0;
  context.interactWithCrosshairNPC();
  assert.equal(messages.length, 1);
  assert.equal(npc.thoughtTimer, 0);
  context.elapsed = 5;
  context.interactWithCrosshairNPC();
  assert.equal(npc.thought, "chosen");
  assert.equal(npc.thoughtTimer, 5);
  assert.equal(npc.interactionThoughtTimer, 5);
});

test("only the five nearest onscreen NPC thoughts are drawn and start their cooldown", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const draw = source.slice(
    source.indexOf("function drawThoughtBubbles("),
    source.indexOf("function drawArtisanLocator("),
  );
  const drawn = [];
  const thoughtContext = {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {},
    fillRect() {}, strokeRect() {},
    measureText: () => ({ width: 40 }),
    fillText: (text) => drawn.push(text),
  };
  const thoughtWorldPosition = {
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    },
    project() {
      const depth = this.y > 4 ? 1.01 : 0;
      this.y = this.z;
      this.z = depth;
      return this;
    },
  };
  const npc = (x, z, thought, interactionPriority = false) => ({
    x, z, thought, alive: true, renderActive: true, groundY: 0, scale: 1,
    thoughtTimer: 2, thoughtDisplayed: false, thoughtNextDisplayAt: 0,
    interactionThoughtTimer: interactionPriority ? 1 : 0,
  });
  const inside = [];
  for (const z of [-0.8, -0.2, 0.4]) {
    for (const x of [-0.75, -0.25, 0.25, 0.75]) {
      inside.push(npc(x, z, `inside-${inside.length}`));
    }
  }
  inside[0].interactionThoughtTimer = 1;
  const outside = [
    npc(1.01, 0.8, "right", true),
    npc(-1.01, 0.8, "left", true),
    npc(0, 1.01, "top", true),
    npc(0, -1.01, "bottom", true),
    npc(Number.NaN, 0, "invalid", true),
    { ...npc(0, 0, "behind", true), groundY: 3 },
  ];
  const context = {
    gameStarted: true, thoughtContext, thoughtWorldPosition,
    visibleHealthBars: [], visibleHealthBarPool: [],
    window: { innerWidth: 1200, innerHeight: 800 },
    godMapViewActive: false, camera: { position: { x: 0, y: 2.12, z: 0 } },
    mapCastleMarker: { style: { left: "600px", top: "400px" } },
    gateZ: -1000, gateDoorTopY: 0, gateFaceZ: -1000,
    castleCenter: { x: 1000, z: 1000 }, castleWallHeight: 0, castleNorthZ: 0,
    outlyingCastleMapMarkers: [], npcCrowd: [...inside, ...outside],
    npcViewDistance: 48, elapsed: 7, canDisplayNPCThought, markNPCThoughtDisplayed,
    thirdPersonTestMode: false, thirdPersonView: false, crosshairNPCIndex: -1,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
  };
  runInNewContext(`${draw}\ndrawThoughtBubbles();`, context);
  const nearest = [...inside]
    .sort((left, right) => left.x ** 2 + left.z ** 2 - right.x ** 2 - right.z ** 2)
    .slice(0, 5);
  assert.deepEqual(drawn, nearest.map((unit) => unit.thought));
  assert.equal(inside[0].thoughtNextDisplayAt, 0);
  assert.equal(inside.filter((unit) => unit.thoughtNextDisplayAt === 12).length, 5);
  assert.ok(outside.every((unit) => unit.thoughtNextDisplayAt === 0));

  drawn.length = 0;
  const ground = [-0.8, -0.4, 0, 0.4, 0.8]
    .map((x) => npc(x, 0, `ground-${x}`));
  const elevated = { ...npc(-0.1, 0, "elevated", true), groundY: 1.5 };
  context.npcCrowd = [...ground, elevated];
  runInNewContext("drawThoughtBubbles();", context);
  assert.equal(drawn.length, 5);
  assert.equal(drawn.includes("elevated"), false);

  drawn.length = 0;
  context.npcCrowd = [
    npc(-1, 0, "left-edge"), npc(1, 0, "right-edge"),
    npc(0, -1, "bottom-edge"), npc(0, 1, "top-edge"),
  ];
  runInNewContext("drawThoughtBubbles();", context);
  assert.equal(drawn.length, 4);

  drawn.length = 0;
  const mapThought = npc(0, 0, "map-thought");
  context.npcCrowd = [mapThought];
  context.godMapViewActive = true;
  runInNewContext("drawThoughtBubbles();", context);
  assert.equal(drawn.includes("map-thought"), false);
  assert.equal(mapThought.thoughtNextDisplayAt, 0);
});

test("NPC health bars show only after recent damage and stay hidden on the M map", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const draw = source.slice(
    source.indexOf("function drawThoughtBubbles("),
    source.indexOf("function drawArtisanLocator("),
  );
  const healthBars = [];
  const thoughtContext = {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {},
    fillRect() {},
    strokeRect(_left, _top, width, height) {
      if (width === 44 && height === 7) healthBars.push(width);
    },
    measureText: () => ({ width: 40 }),
    fillText() {},
  };
  const thoughtWorldPosition = {
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    },
    project() {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      return this;
    },
  };
  const context = {
    gameStarted: true,
    thoughtContext,
    thoughtWorldPosition,
    visibleHealthBars: [],
    visibleHealthBarPool: [],
    window: { innerWidth: 800, innerHeight: 600 },
    godMapViewActive: false,
    camera: { position: { x: 0, y: 2, z: 0 } },
    mapCastleMarker: { style: { left: "400px", top: "300px" } },
    gateZ: -1000,
    gateDoorTopY: 0,
    gateFaceZ: -1000,
    gateHealth: 500,
    gateMaxHealth: 500,
    castleCenter: { x: 1000, z: 1000 },
    castleWallHeight: 0,
    castleNorthZ: 1000,
    castleHealth: 500,
    castleMaxHealth: 500,
    castleHitAnimationTimer: 0,
    castleOwner: "lord",
    outlyingCastleMapMarkers: [],
    getOutlyingFactionArmyLabel: () => "領主派",
    npcCrowd: [
      {
        x: 0, z: 0, groundY: 0, scale: 1,
        alive: true, renderActive: true,
        health: 100, maxHealth: 100, healthBarTimer: 0.75,
        thought: "", thoughtTimer: 0,
      },
      {
        x: 60, z: 0, groundY: 0, scale: 1,
        alive: true, renderActive: true,
        health: 50, maxHealth: 100, healthBarTimer: 4,
        thought: "", thoughtTimer: 0,
      },
      {
        x: 0, z: 0, groundY: 0, scale: 1,
        alive: true, renderActive: false,
        health: 50, maxHealth: 100, healthBarTimer: 4,
        thought: "", thoughtTimer: 0,
      },
      {
        x: 0, z: 0, groundY: 0, scale: 1,
        alive: true, renderActive: true,
        health: 50, maxHealth: 100, healthBarTimer: 0,
        thought: "", thoughtTimer: 0,
      },
    ],
    npcViewDistance: 100,
    elapsed: 0,
    canDisplayNPCThought,
    markNPCThoughtDisplayed,
    thirdPersonTestMode: false,
    thirdPersonView: false,
    crosshairNPCIndex: -1,
    gateHealthPosition: null,
    castleHealthPosition: null,
    THREE: {
      MathUtils: {
        clamp: (value, minimum, maximum) =>
          Math.max(minimum, Math.min(maximum, value)),
      },
    },
  };

  runInNewContext(`${draw}\ndrawThoughtBubbles();`, context);
  assert.equal(healthBars.length, 1);
  healthBars.length = 0;
  context.godMapViewActive = true;
  runInNewContext("drawThoughtBubbles();", context);
  assert.equal(healthBars.length, 0);
});

test("expedition thoughts and interaction priority expire without affecting other NPCs", () => {
  const npc = {
    factionExpedition: true,
    thought: "遠征命令已下，先確認隊形與出口方向。",
    thoughtTimer: 5,
    interactionThoughtTimer: 2,
  };
  updateExpeditionThoughtTimers(npc, 1);
  assert.equal(npc.thoughtTimer, 4);
  assert.equal(npc.interactionThoughtTimer, 1);
  updateExpeditionThoughtTimers(npc, 4);
  assert.equal(npc.thoughtTimer, 0);
  assert.equal(npc.interactionThoughtTimer, 0);
  assert.notEqual(npc.thought, "");
  npc.factionExpedition = false;
  npc.thoughtTimer = 3;
  updateExpeditionThoughtTimers(npc, 1);
  assert.equal(npc.thoughtTimer, 3);
});
