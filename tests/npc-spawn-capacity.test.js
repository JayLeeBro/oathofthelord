import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  getMissingOutlyingGarrisonSpawnIndices,
  OUTLYING_GARRISON_TOTAL,
  OUTLYING_GARRISON_WALL_COUNT,
} from "../src/entities/outlying-castle-garrison.js";
import {
  chooseFactionExpeditionRoute,
  countAliveFactionExpeditions,
  FACTION_EXPEDITION_POLICY,
} from "../src/entities/faction-expedition.js";
import { clearRetiredNPCTargets, hasNPCSlotProjectiles, isExpiredNPCCorpse } from "../src/entities/npc-corpse-lifecycle.js";
import { getNPCMaxHealth } from "../src/core/combat-stats.js";
import {
  createPlayerEquipment,
  takePlayerWeapons,
  togglePlayerCrossbow,
  togglePlayerTorch,
} from "../src/entities/player-equipment.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

function getFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1);
  return source.slice(start, end + 2);
}

test("test-spawn shortcuts use 6, 7 and 8 without the removed invasion key", () => {
  const start = source.indexOf('  if (gameStarted && overlay.classList.contains("hidden") && !event.repeat) {');
  const end = source.indexOf('  if (["Space", "ArrowUp"', start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = {
    gameStarted: true,
    overlay: { classList: { contains: () => true } },
    thirdPersonTestMode: true,
    spawnTestNPC: (role) => calls.push(role),
    spawnTestFrostwolfExpedition: () => calls.push("frostwolf"),
    showToast: (message) => calls.push(message),
    playerEquipment: createPlayerEquipment(),
    playerCombatant: { weaponType: 0 },
    playerSwordTransitionTimer: 0,
    playerSwordEquipped: false,
    playerAttackTimer: 0,
    togglePlayerCrossbow,
    togglePlayerTorch,
    updateSoldierTorchLights() {},
  };
  runInNewContext(`this.handle = function(event) {\n${source.slice(start, end)}\n};`, context);
  const press = (code, repeat = false) => {
    let prevented = false;
    context.handle({ code, repeat, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  for (const [digit, expected] of [["6", "soldier"], ["7", "bandit"], ["8", "frostwolf"]]) {
    for (const prefix of ["Digit", "Numpad"]) {
      assert.equal(press(prefix + digit), true);
      assert.equal(calls.pop(), expected);
    }
  }
  for (const digit of ["3", "4", "5"]) {
    assert.equal(press("Digit" + digit), false);
    assert.equal(press("Numpad" + digit), false);
  }
  assert.equal(press("Digit6", true), false);
  context.thirdPersonTestMode = false;
  assert.equal(press("Digit6"), true);
  assert.match(calls.pop(), /測試模式/);
  assert.equal(calls.length, 0);

  assert.equal(press("Digit1"), true);
  assert.match(calls.pop(), /寶箱/);
  assert.equal(press("Digit2"), true);
  assert.match(calls.pop(), /寶箱/);
  assert.equal(context.playerEquipment.crossbow, false);
  takePlayerWeapons(context.playerEquipment);
  for (const prefix of ["Digit", "Numpad"]) {
    assert.equal(press(prefix + "2"), true);
    assert.equal(context.playerEquipment.crossbow, true);
    calls.pop();
    assert.equal(press(prefix + "0"), true);
    assert.equal(context.playerEquipment.torch, true);
    assert.equal(context.playerEquipment.crossbow, false);
    calls.pop();
    assert.equal(press(prefix + "0"), true);
    assert.equal(context.playerEquipment.torch, false);
    calls.pop();
  }

  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /觸發入侵/);
});

function createCapacityHarness(npcs, maxNPCCount, maxArmedNPCCount) {
  const context = {
    npcCrowd: npcs,
    maxNPCCount,
    armedNPCCount: 0,
    maxArmedNPCCount,
    getNPCMaxHealth,
    npcTypedState: { ensureCapacity() {} },
    npcInstances: [],
    arrowProjectileCapacity: 0,
    arrowProjectileShafts: {},
    arrowProjectileTips: {},
    arrowProjectileGlows: {},
    arrowProjectileSlots: [],
    gateRockSlots: [],
    clearRetiredNPCTargets,
    hasNPCSlotProjectiles,
    isExpiredNPCCorpse,
    resizeInstancedMesh() {},
    THREE: { Vector3: class Vector3 {} },
  };
  runInNewContext(
    [
      getFunction("findReusableNPC"),
      getFunction("findAvailableWeaponIndex"),
      getFunction("ensureNPCSpawnCapacity"),
      "this.ensure = ensureNPCSpawnCapacity;",
      "this.availableWeapon = findAvailableWeaponIndex;",
      "this.reusable = findReusableNPC;",
    ].join("\n"),
    context,
  );
  return context;
}

test("outlying manual spawns grow capacity when a dead NPC is not reused", () => {
  const harness = createCapacityHarness([
    { alive: false, profession: "citizen", role: "soldier", weaponIndex: 0 },
  ], 2, 1);

  harness.ensure(0, "soldier");

  assert.ok(harness.maxNPCCount > 2);
  assert.equal(harness.availableWeapon(null), 1);
});

test("automatic expedition capacity does not count a dead NPC's weapon unless it is reused", () => {
  const harness = createCapacityHarness([
    { alive: false, profession: "citizen", role: "soldier", weaponIndex: 0 },
  ], 2, 1);

  harness.ensure();

  assert.ok(harness.maxNPCCount > 2);
  assert.equal(harness.availableWeapon(null), 1);
});

test("civilian capacity does not grow merely because weapon slots are full", () => {
  const harness = createCapacityHarness([
    { alive: true, role: "soldier", weaponIndex: 0 },
  ], 2, 1);
  harness.ensure(0, "civilian");
  assert.equal(harness.maxNPCCount, 2);
  assert.equal(harness.maxArmedNPCCount, 1);
});

test("central wall candidates use the same wall validation when spawned", () => {
  const validations = [];
  const context = {
    getFactionRole: () => "soldier",
    castleOwner: "lord",
    npcCrowd: [],
    random: () => 0.5,
    wallEdge: 30,
    wallTopY: 7,
    getWallPatrolRanges: () => [[-10, 10]],
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    isNPCSpawnPositionWalkable: (x, z, y, wall) => {
      validations.push({ x, z, y, wall });
      return wall && y === 7;
    },
    thirdPersonTestMode: false,
    getSurfaceHeight: () => 0,
    findReusableNPC: () => null,
    maxNPCCount: 0,
  };
  runInNewContext([
    getFunction("findFactionSpawnPosition"),
    getFunction("spawnFactionNPC"),
    "this.findPosition = findFactionSpawnPosition;",
    "this.spawn = spawnFactionNPC;",
  ].join("\n"), context);
  const position = context.findPosition("lord", { location: "wall" });
  assert.ok(position);
  assert.equal(context.spawn("soldier", position.x, position.z, { faction: "lord" }), false);
  assert.deepEqual(validations.map((entry) => [entry.y, entry.wall]), [[7, true], [7, true]]);
});

test("central replenishment grows capacity and distinguishes invalid positions", () => {
  const toasts = [];
  let grew = 0;
  const context = {
    requestGateOpening() {},
    castleOwner: "lord",
    getFactionSpawningPolicy: () => ({ meleeLimit: 0, rangedLimit: 1 }),
    getFactionRole: () => "soldier",
    soldierSpawnTimer: 0,
    isCentralGarrisonInCombat: () => false,
    getNextSoldierSpawnDelay: () => 10,
    npcCrowd: [],
    wallPatrolSoldierCount: 1,
    random: () => 0,
    thirdPersonTestMode: false,
    findFactionSpawnPosition: () => ({ x: 30, z: 0 }),
    ensureNPCSpawnCapacity: () => { grew += 1; },
    spawnFactionNPC: () => false,
    findReusableNPC: () => null,
    maxNPCCount: 10,
    findAvailableWeaponIndex: () => 0,
    showToast: (message) => toasts.push(message),
  };
  runInNewContext(`${getFunction("updateFactionSpawning")}\nthis.update = updateFactionSpawning;`, context);
  context.update(1);
  assert.equal(grew, 1);
  assert.match(toasts.pop(), /位置/);
  context.soldierSpawnTimer = 0;
  context.maxNPCCount = 0;
  context.update(1);
  assert.match(toasts.pop(), /容量/);
});

test("offscreen artisan repair advances only from worker results and preserves partial health", () => {
  const artisan = {
    index: 0, alive: true, profession: "artisan", renderActive: false,
    aiState: "repair-gate", taskPhase: "act", navPath: [],
    x: 0, z: 0,
  };
  let finished = 0;
  let synced = 0;
  const context = {
    npcCrowd: [artisan], artisanRepairIndex: 0, gateControlZ: 0,
    gateHealth: 50, gateMaxHealth: 100, gateDestroyed: true,
    gateRepairProgress: 0.5, gateRepairDuration: 10,
    banditRaidEncountered: true, banditRaidCleared: false,
    centralCastleHostileNearby: false,
    isCastleAttacker: () => false,
    finishCentralGateRepair() { finished += 1; },
    restoreExteriorGarrisonPatrols() {},
    setNPCThought() {}, showToast() {},
    syncOffscreenNPCWorld() { synced += 1; },
  };
  runInNewContext([
    getFunction("updateBanditRaidState"),
    getFunction("advanceArtisanGateRepair"),
    "this.updateRaid = updateBanditRaidState;",
    "this.advance = advanceArtisanGateRepair;",
  ].join("\n"), context);
  context.updateRaid();
  assert.equal(context.gateHealth, 50);
  context.advance(artisan, 0.5);
  assert.equal(context.gateHealth, 55);
  assert.equal(context.artisanRepairIndex, 0);
  context.advance(artisan, 4.5);
  assert.equal(finished, 1);
  assert.equal(synced, 1);
  assert.equal(context.artisanRepairIndex, -1);
  assert.equal(artisan.aiState, "wander");
});

test("multiple factions spawn expeditions after a gate breach leaves a dead armed NPC", () => {
  const dead = {
    index: 0, alive: false, profession: "citizen", role: "soldier",
    weaponIndex: 0, faction: "defender",
  };
  const context = createCapacityHarness([dead], 100, 1);
  const castles = [
    { id: "breached", faction: "defender", gateDestroyed: true },
    { id: "north", faction: "north", gateTargetOpenAmount: 1 },
    { id: "south", faction: "south", gateTargetOpenAmount: 1 },
  ];
  class Color {
    setHSL() { return this; }
    clone() { return new Color(); }
    multiplyScalar() { return this; }
  }
  const colorParts = Object.fromEntries([
    "npcBodies", "npcNecks", "npcHeads", "npcNoses", "npcArms",
    "npcLegs", "npcHands", "npcCitizenHairCaps", "npcCitizenLongHair",
    "npcCitizenBangs", "npcCitizenBeards", "npcCitizenSkirts", "npcCitizenHairSides",
  ].map((name) => [name, { setColorAt() {}, instanceColor: {} }]));
  Object.assign(context, {
    castles,
    FACTION_EXPEDITION_POLICY,
    chooseFactionExpeditionRoute,
    countAliveFactionExpeditions,
    npcTypedState: { ensureCapacity() {}, attach() {} },
    THREE: { Color, Vector3: class Vector3 {} },
    thirdPersonTestMode: false,
    castleOwner: "defender",
    wallEdge: 120,
    wallTopY: 7,
    soldierArmorDefense: [1, 2],
    skinTones: [new Color()],
    citizenHairColors: [new Color()],
    npcMaxHealth: 100,
    npcFactionPennant: { flag: {} },
    selectedCastleBannerPattern: 0,
    soldierNPCs: [dead],
    banditNPCs: [],
    citizenNPCs: [],
    random: () => 0,
    getFactionCastles: () => castles,
    isExpeditionSourceGateOpen: (id) => {
      const castle = castles.find((item) => item.id === id);
      return castle.gateDestroyed || castle.gateTargetOpenAmount > 0.5;
    },
    isFactionExpeditionSourceAvailable: (castle) =>
      castle.gateDestroyed || castle.gateTargetOpenAmount > 0.5,
    findFactionExpeditionSpawnPosition: (castle) => ({
      x: castle.id === "north" ? 10 : 20, z: 0, groundY: 0,
    }),
    getExpeditionSourceExitTarget: () => ({ x: 0, z: 5 }),
    getFactionRole: () => "soldier",
    getFactionArmyName: (faction) => faction,
    getNPCFactionArmyLabel: (faction) => faction,
    getNPCDefenseBonus: () => 0,
    getNPCFaction: (npc) => npc.faction,
    clearNPCArmorInstances() {},
    tintNPCHelmet() {},
    setNPCFactionPennantColor() {},
    updateNPCPopulationLabels() {},
    setNPCThought() {},
    registerOffscreenNPCSimulation() {},
    console,
    ...colorParts,
  });
  runInNewContext([
    getFunction("findAvailableGateAttackSlot"),
    getFunction("spawnFactionNPC"),
    getFunction("spawnFactionExpeditionUnit"),
    "this.spawnExpedition = spawnFactionExpeditionUnit;",
  ].join("\n"), context);

  assert.equal(context.spawnExpedition("north", {
    source: castles[1], target: castles[0],
  }), true);
  assert.equal(context.spawnExpedition("south", {
    source: castles[2], target: castles[0],
  }), true);
  assert.deepEqual(
    context.npcCrowd.filter((npc) => npc.factionExpedition).map((npc) => npc.faction),
    ["north", "south"],
  );
});

test("outlying manual spawns reuse the selected NPC when capacity is full", () => {
  const npc = {
    alive: false,
    corpseTimer: 0,
    scale: 0,
    recycleReady: true,
    profession: "citizen",
    role: "soldier",
    weaponIndex: 0,
  };
  const harness = createCapacityHarness([npc], 1, 1);

  harness.ensure(0, "soldier");

  assert.equal(harness.maxNPCCount, 1);
});

test("only retired, vanished corpses are reusable, even with unused capacity", () => {
  const npc = {
    index: 0, alive: false, corpseTimer: 2, scale: 1,
    recycleReady: true, profession: "citizen", role: "soldier", weaponIndex: 0,
  };
  const harness = createCapacityHarness([npc], 10, 10);
  assert.equal(harness.reusable("soldier"), null);
  npc.corpseTimer = 0;
  npc.scale = 0;
  npc.recycleReady = false;
  assert.equal(harness.reusable("soldier"), null);
  npc.recycleReady = true;
  npc.recyclePinned = true;
  assert.equal(harness.reusable("soldier"), null);
  npc.recyclePinned = false;
  harness.arrowProjectileSlots.push({ active: true, shooterIndex: 0, targetIndex: 2 });
  assert.equal(harness.reusable("soldier"), null);
  harness.arrowProjectileSlots[0].active = false;
  assert.equal(harness.reusable("soldier"), npc);
  harness.ensure(0, "soldier");
  assert.equal(harness.maxNPCCount, 10);
});

test("lightweight spawning reuses the expired slot and resets its prior NPC state", () => {
  const npc = {
    index: 0, alive: false, corpseTimer: 0, scale: 0, recycleReady: true,
    generation: 3, profession: "artisan", role: "civilian", weaponIndex: -1,
    x: 2, z: 3, oldExpeditionFlag: true,
  };
  const other = { alive: true, targetIndex: 0, attackTargetIndex: 0, attackTimer: 1 };
  const context = createCapacityHarness([npc, other], 20, 20);
  const messages = [];
  class Color {
    setHSL() { return this; }
    clone() { return new Color(); }
    multiplyScalar() { return this; }
  }
  const parts = Object.fromEntries([
    "npcBodies", "npcNecks", "npcHeads", "npcNoses", "npcArms", "npcLegs",
    "npcHands", "npcCitizenHairCaps", "npcCitizenLongHair", "npcCitizenBangs",
    "npcCitizenBeards", "npcCitizenSkirts", "npcCitizenHairSides",
  ].map((name) => [name, { setColorAt() {}, instanceColor: {} }]));
  Object.assign(context, {
    npcRetiredIndexScratch: new Set(),
    npcTypedState: { ensureCapacity() {}, attach() {} },
    npcCollisionGrid: { remove() {} },
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    fireSeatPoints: [{ occupiedBy: 0 }],
    gateCloserIndex: -1,
    crosshairNPCIndex: 0,
    artisanRepairIndex: 0,
    gateRepairProgress: 0.5,
    banditRaidCleared: true,
    soldierNPCs: [], banditNPCs: [], citizenNPCs: [npc], artisanNPCs: [npc], chefNPCs: [],
    addNPCToCollisionGrid() {}, refreshCombatantCaches() {},
    THREE: { Color, Vector3: class Vector3 {} },
    thirdPersonTestMode: false, castleOwner: "lord", wallEdge: 120, wallTopY: 7,
    soldierArmorDefense: [1, 2], skinTones: [new Color()], citizenHairColors: [new Color()],
    npcMaxHealth: 100, npcFactionPennant: { flag: {} }, selectedCastleBannerPattern: 0,
    random: () => 0, getNPCDefenseBonus: () => 0, getNPCFaction: (unit) => unit.faction,
    getNPCFactionArmyLabel: () => "army", clearNPCArmorInstances() {}, tintNPCHelmet() {},
    setNPCFactionPennantColor() {}, updateNPCPopulationLabels() {},
    ...parts,
  });
  runInNewContext([
    getFunction("findAvailableGateAttackSlot"),
    getFunction("spawnFactionNPC"),
    "this.spawn = spawnFactionNPC;",
  ].join("\n"), context);
  const spawned = context.spawn("soldier", 8, 9, {
    faction: "lord", defender: true, groundY: 0, skipSpawnWalkability: true,
    lightweightSpawn: true, renderActive: false, unlimited: true,
  });
  assert.equal(spawned, npc);
  assert.equal(context.npcCrowd.length, 2);
  assert.equal(spawned.generation, 4);
  assert.equal(spawned.oldExpeditionFlag, undefined);
  assert.equal(other.targetIndex, -1);
  assert.equal(other.attackResolved, true);
  assert.equal(context.fireSeatPoints[0].occupiedBy, -1);
  assert.equal(context.crosshairNPCIndex, -1);
  assert.equal(context.artisanRepairIndex, -1);
  assert.equal(context.gateRepairProgress, 0);
  assert.equal(context.artisanNPCs.length, 0);
  assert.equal(context.citizenNPCs.length, 0);
  assert.equal(context.soldierNPCs[0], npc);
  assert.equal(messages[0].type, "activate-slot");
  assert.equal(messages[0].generation, 4);
});

test("slot retirement waits for every Worker and ignores duplicate acknowledgements", () => {
  const workers = [];
  class FakeWorker {
    constructor() { this.listeners = {}; this.messages = []; workers.push(this); }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    postMessage(message) { this.messages.push(message); }
    reply(message) { this.listeners.message({ data: message }); }
    terminate() {}
  }
  const context = {
    navigator: { hardwareConcurrency: 3 }, Worker: FakeWorker, URL,
    document: { baseURI: "http://localhost/" },
    sendStaticObstacles() {}, treeObstacles: [],
  };
  runInNewContext(`${getFunction("createNPCOffscreenWorkerPool")}\nthis.pool = createNPCOffscreenWorkerPool();`, context);
  const received = [];
  context.pool.addEventListener("message", (event) => received.push(event.data));
  context.pool.postMessage({ type: "retire-npc", index: 5, generation: 2 });
  const retirementId = workers[0].messages[0].retirementId;
  assert.ok(workers.every((worker) => worker.messages[0].retirementId === retirementId));
  workers[1].reply({ type: "retire-npc-ack", retirementId });
  workers[1].reply({ type: "retire-npc-ack", retirementId });
  workers[2].reply({ type: "retire-npc-ack", retirementId });
  assert.equal(received.length, 0);
  workers[0].reply({ type: "retire-npc-ack", retirementId });
  assert.equal(received.length, 1);
  assert.equal(received[0].index, 5);
  assert.equal(received[0].generation, 2);
  context.pool.postMessage({ type: "wake", index: 5, generation: 2 });
  assert.equal(workers.filter((worker) => worker.messages.some((item) => item.type === "wake")).length, 1);
  assert.equal(workers[2].messages.at(-1).type, "wake");
});

test("assault test pins its NPC while switching to offscreen simulation", () => {
  const debugSource = readFileSync(
    new URL("../src/debug/castle-exterior-assault-test.js", import.meta.url), "utf8",
  ).replace(/^import .*;\r?\n/m, "").replace("export function ", "function ");
  const npc = { navPath: [], x: 0, z: 0 };
  const probe = { position: { set() {} }, traverse() {} };
  const context = {
    scene: { add() {}, remove() {} },
    player: { clone: () => probe },
    getCastles: () => [{ id: "central", x: 0, z: 0, wallHalfExtent: 10 }],
    spawnAttacker: () => npc,
    getSurfaceHeight: () => 0,
    getBlockReason() {},
    clearNPC() {},
    setOffscreen: (unit) => { unit.debugTestBot = false; },
  };
  runInNewContext(`${debugSource}\nthis.test = createCastleExteriorAssaultTest(this);`, context);
  context.test.enable({ sides: ["rear"] });
  assert.equal(npc.recyclePinned, true);
  context.test.setLowFrequency(true);
  assert.equal(npc.debugTestBot, false);
  assert.equal(npc.recyclePinned, true);
  context.test.disable();
  assert.equal(npc.recyclePinned, false);
});

test("capacity validation checks the actual role-specific reusable NPC", () => {
  const harness = createCapacityHarness([
    { alive: false, corpseTimer: 0, scale: 0, recycleReady: true, profession: "citizen", role: "bandit", weaponIndex: 0 },
    { alive: false, corpseTimer: 0, scale: 0, recycleReady: true, profession: "citizen", role: "soldier", weaponIndex: -1 },
  ], 2, 1);

  harness.ensure(0, "soldier");

  assert.ok(harness.maxNPCCount > 2);
  assert.equal(harness.availableWeapon(null), 1);
});

test("manual spawning continues through multiple capacity expansions", () => {
  const harness = createCapacityHarness([
    { alive: false, profession: "citizen", role: "soldier", weaponIndex: 0 },
  ], 2, 1);

  for (let index = 0; index < 600; index += 1) {
    harness.ensure(0, "soldier");
    const reused = harness.npcCrowd.length >= harness.maxNPCCount
      ? harness.reusable("soldier")
      : null;
    const weaponIndex = reused?.weaponIndex >= 0
      ? reused.weaponIndex
      : harness.availableWeapon(reused);
    assert.ok(weaponIndex >= 0, `spawn ${index + 1} has no weapon slot`);
    const npc = reused ?? {};
    Object.assign(npc, {
      alive: true,
      profession: "citizen",
      role: "soldier",
      weaponIndex,
    });
    if (!reused) harness.npcCrowd.push(npc);
  }
  assert.equal(harness.npcCrowd.filter((npc) => npc.alive).length, 600);
});

test("capacity validation is enabled only for manual spawns near outlying castles", () => {
  let spawnOptions;
  const context = {
    findCrosshairSpawnPoint: () => ({ x: 1, y: 0, z: 1 }),
    wallThickness: 2,
    fortificationScale: 1,
    wallTopY: 7,
    wallEdge: 30,
    getNearestAttackCastle: (_x, _z, excludedFaction) => ({
      id: excludedFaction ? context.targetId : context.castleId,
      faction: "lord",
    }),
    spawnFactionNPC: (_role, _x, _z, options) => {
      spawnOptions = options;
      return {};
    },
    getFactionCastles: () => [],
    elapsed: 0,
    showToast() {},
    castleId: "outlying-castle",
    targetId: "central",
  };
  runInNewContext(`${getFunction("spawnTestNPC")}\nthis.spawn = spawnTestNPC;`, context);

  context.spawn("soldier");
  assert.equal(spawnOptions.validateSpawnCapacity, true);
  assert.equal(spawnOptions.manualSpawnKind, "soldier");

  context.spawn("bandit");
  assert.equal(spawnOptions.manualSpawnKind, "bandit");

  context.spawn("soldier", { faction: "frostwolf-clan", expedition: true });
  assert.equal(spawnOptions.manualSpawnKind, "frostwolf");

  context.castleId = "central";
  context.targetId = "outlying-castle";
  context.spawn("soldier");
  assert.equal(spawnOptions.validateSpawnCapacity, false);
  assert.equal(spawnOptions.manualSpawnKind, null);
  context.spawn("soldier", { faction: "frostwolf-clan", expedition: true });
  assert.equal(spawnOptions.manualSpawnKind, null);
});

test("roster removes manual counts while retaining the central defender count", () => {
  const context = {
    npcCrowd: [
      { alive: true, role: "soldier", defender: true },
      { alive: true, role: "soldier", defender: true, manualSpawnKind: "soldier" },
      { alive: true, role: "bandit", attacker: true, manualSpawnKind: "bandit" },
      { alive: true, role: "soldier", manualSpawnKind: "frostwolf" },
      { alive: false, role: "soldier", manualSpawnKind: "soldier" },
    ],
    npcCountLabel: {},
    territoryPopulationLabel: {},
    citizenNPCs: [],
    countLivingTerritoryCitizens: (citizens) => citizens.filter((npc) => npc.alive).length,
    npcRosterLabel: {},
    outlyingGarrisonLabel: {},
    outlyingCastles: [],
    formatOutlyingGarrisonRoster: () => "",
    artisanNPCs: [],
    chefNPCs: [],
    castleOwner: "lord",
    worldSize: 2000,
    isCastleDefender: (npc) => npc.defender,
    isCastleAttacker: (npc) => npc.attacker,
    getNPCFactionArmyLabel: () => "領主軍",
  };
  runInNewContext(`${getFunction("updateNPCPopulationLabels")}\nthis.update = updateNPCPopulationLabels;`, context);
  context.update();
  assert.equal(context.npcCountLabel.textContent, "4 NPC");
  assert.match(context.npcRosterLabel.textContent, /1 名領主軍/);
  assert.doesNotMatch(context.npcRosterLabel.textContent, /手動/);
});

test("manual soldiers do not occupy outlying automatic garrison slots", () => {
  const plan = {
    spawnPoints: Array.from({ length: OUTLYING_GARRISON_TOTAL }, (_, index) => ({
      level: index < OUTLYING_GARRISON_WALL_COUNT ? "wall" : "ground",
    })),
  };
  const slot = OUTLYING_GARRISON_WALL_COUNT;
  const manual = {
    alive: true,
    garrisonSpawnIndex: slot,
    garrisonLevel: "ground",
    manualSpawnKind: "soldier",
  };
  assert.ok(getMissingOutlyingGarrisonSpawnIndices([manual], plan).includes(slot));
  assert.ok(!getMissingOutlyingGarrisonSpawnIndices([
    { ...manual, manualSpawnKind: null },
  ], plan).includes(slot));
});
