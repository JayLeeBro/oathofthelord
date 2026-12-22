import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  FACTIONS,
  getFactionArmyName,
  getFactionRole,
  getOtherCastleAttackFactions,
} from "../src/data/factions.js";
import {
  BANDIT_FACTION_BANNER,
  castleBannerPatterns,
  getLordCastleBannerPattern,
  getOutlyingFactionBannerPattern,
} from "../src/data/castle-banners.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../src/data/outlying-castles.js";

test("castle faction registry records all known attacker factions", () => {
  assert.equal(FACTIONS.lord.id, "lord");
  assert.equal(FACTIONS.bandit.id, "bandit");
  assert.equal(FACTIONS["emerald-covenant"].armyName, "翠林盟");
  assert.equal(FACTIONS["redstone-legion"].armyName, "赤岩軍");
  assert.equal(FACTIONS["frostwolf-clan"].armyName, "霜狼部");
  assert.equal(FACTIONS["sundune-houses"].armyName, "暮砂會");
});

test("registered factions provide role and army labels", () => {
  assert.equal(getFactionRole("lord"), "soldier");
  assert.equal(getFactionRole("bandit"), "bandit");
  assert.equal(getFactionRole("emerald-covenant"), "soldier");
  assert.equal(getFactionArmyName("frostwolf-clan"), "霜狼部");
});

test("attack faction list excludes the defending faction", () => {
  const candidates = getOtherCastleAttackFactions("lord");
  assert.equal(candidates.includes("lord"), false);
  assert.equal(candidates.includes("bandit"), true);
  assert.equal(candidates.includes("emerald-covenant"), true);
});

test("outlying occupation selects the occupying faction's banner", () => {
  for (const layout of OUTLYING_CASTLE_LAYOUTS) {
    assert.equal(
      getOutlyingFactionBannerPattern(layout.faction, 2),
      castleBannerPatterns[layout.bannerPatternIndex],
    );
  }
  assert.deepEqual(getOutlyingFactionBannerPattern("lord", 2), getLordCastleBannerPattern(2));
  assert.equal(getOutlyingFactionBannerPattern("bandit", 2), BANDIT_FACTION_BANNER);
  assert.throws(() => getOutlyingFactionBannerPattern("unknown", 2), /Missing banner pattern/);
});

const mainSource = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

function getMainFunction(name) {
  const start = mainSource.indexOf(`function ${name}(`);
  const end = mainSource.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return mainSource.slice(start, end + 2);
}

function createOutlyingBannerHarness() {
  const pendingLoads = [];
  const marker = {
    image: {},
    attributes: {},
    querySelector(selector) {
      return selector === "img" ? this.image : null;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
  };
  const oldTexture = { dispose() { this.disposed = true; } };
  const castle = {
    name: "外城",
    faction: "lord",
    factionName: "領主軍",
    bannerMaterial: { map: oldTexture },
  };
  const context = {
    outlyingCastleMapMarkers: [{ castle, marker }],
    selectedCastleBannerPattern: 2,
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    getOutlyingFactionBannerPattern,
    createBanditBannerPreview: () => "bandit-preview",
    createCastleBannerTexture: (pattern) => ({
      pattern,
      userData: { preview: `${pattern.name}-preview` },
      dispose() { this.disposed = true; },
    }),
    THREE: {
      SRGBColorSpace: "srgb",
      TextureLoader: class {
        load(_url, callback) { pendingLoads.push(callback); }
      },
    },
  };
  runInNewContext(
    `${getMainFunction("updateOutlyingCastleFactionVisuals")}\nthis.update = updateOutlyingCastleFactionVisuals;`,
    context,
  );
  return { context, castle, marker, oldTexture, pendingLoads };
}

test("outlying 3D and map banners update together after successive captures", () => {
  const { context, castle, marker, oldTexture } = createOutlyingBannerHarness();
  for (const layout of OUTLYING_CASTLE_LAYOUTS) {
    castle.faction = layout.faction;
    castle.factionName = layout.factionName;
    context.update(castle);
    const pattern = castleBannerPatterns[layout.bannerPatternIndex];
    assert.equal(castle.bannerMaterial.map.pattern, pattern);
    assert.equal(marker.image.src, `${pattern.name}-preview`);
    assert.match(marker.image.alt, new RegExp(layout.factionName));
    assert.match(marker.attributes["aria-label"], new RegExp(layout.factionName));
  }
  assert.equal(oldTexture.disposed, true);
  castle.faction = "lord";
  castle.factionName = "領主軍";
  context.update(castle);
  assert.deepEqual(castle.bannerMaterial.map.pattern, getLordCastleBannerPattern(2));
});

test("outlying castle capture applies the occupier banner through the shared damage handler", () => {
  const { context, castle, marker } = createOutlyingBannerHarness();
  Object.assign(castle, {
    id: "outer",
    health: 1,
    maxHealth: 500,
    maxGateHealth: 500,
  });
  marker.querySelector = (selector) => selector === "img"
    ? marker.image
    : { replaceChildren(value) { marker.factionLabel = value; } };
  Object.assign(context, {
    getNPCFaction: (npc) => npc.faction,
    getOutlyingFactionArmyLabel: () => "霜狼部",
    getFactionSpawningPolicy: () => ({
      defenderSpawnMinSeconds: 1,
      defenderSpawnMaxSeconds: 2,
    }),
    outlyingGarrisonReplenishmentTimers: new Map(),
    outlyingGarrisonPlans: new Map(),
    npcCrowd: [],
    random: () => 0,
    refreshCombatantCaches() {},
    updateNPCPopulationLabels() {},
    syncOffscreenNPCWorld() {},
    updateOutlyingCastleFactionVisuals: context.update,
    setNPCThought() {},
    showToast() {},
  });
  runInNewContext(
    `${getMainFunction("damageOutlyingCastle")}\nthis.damage = damageOutlyingCastle;`,
    context,
  );
  context.damage(castle, { faction: "frostwolf-clan" }, 1);
  const frostwolf = OUTLYING_CASTLE_LAYOUTS.find((layout) => layout.faction === "frostwolf-clan");
  assert.equal(castle.faction, frostwolf.faction);
  assert.equal(castle.bannerMaterial.map.pattern, castleBannerPatterns[frostwolf.bannerPatternIndex]);
  assert.equal(marker.factionLabel, "霜狼部");
  assert.match(marker.image.alt, /霜狼部/);
});

test("capturing an outlying castle does not convert camp raiders into garrison", () => {
  const { context, castle, marker } = createOutlyingBannerHarness();
  Object.assign(castle, {
    id: "outer", health: 1, maxHealth: 500, maxGateHealth: 500,
  });
  marker.querySelector = (selector) => selector === "img"
    ? marker.image : { replaceChildren() {} };
  const campRaider = {
    alive: true, role: "bandit", faction: "bandit", banditCampId: 0,
    targetCastleId: "outer", occupationGarrison: false,
  };
  const ordinaryRaider = {
    alive: true, role: "bandit", faction: "bandit",
    targetCastleId: "outer", occupationGarrison: false, navPath: [],
  };
  Object.assign(context, {
    getNPCFaction: (npc) => npc.faction,
    getNPCFactionArmyLabel: () => "強盜",
    getOutlyingFactionArmyLabel: () => "強盜",
    getFactionSpawningPolicy: () => ({
      defenderSpawnMinSeconds: 1, defenderSpawnMaxSeconds: 2,
    }),
    outlyingGarrisonReplenishmentTimers: new Map(),
    outlyingGarrisonPlans: new Map(),
    npcCrowd: [campRaider, ordinaryRaider],
    random: () => 0,
    refreshCombatantCaches() {},
    updateNPCPopulationLabels() {},
    updateNPCFactionAppearance() {},
    syncOffscreenNPCWorld() {},
    updateOutlyingCastleFactionVisuals: context.update,
    setNPCThought() {},
    showToast() {},
  });
  runInNewContext(
    `${getMainFunction("damageOutlyingCastle")}\nthis.damage = damageOutlyingCastle;`,
    context,
  );
  context.damage(castle, campRaider, 1);
  assert.equal(campRaider.occupationGarrison, false);
  assert.equal(campRaider.targetCastleId, "outer");
  assert.equal(ordinaryRaider.occupationGarrison, true);
  assert.equal(ordinaryRaider.homeCastleId, "outer");
});

test("central capture leaves camp raiders out of the new garrison", () => {
  const campRaider = {
    alive: true, role: "bandit", faction: "bandit", banditCampId: 0,
    occupationGarrison: false, targetCastleId: "central",
  };
  const ordinaryRaider = {
    alive: true, role: "bandit", faction: "bandit", occupationGarrison: false,
    x: 0, z: 0, groundY: 0, navPath: [],
  };
  const context = {
    npcCrowd: [campRaider, ordinaryRaider],
    gateRockDefenderIndices: [],
    gateCloserIndex: -1,
    gateOpeningPending: false,
    gateAttackAlertTimer: 0,
    wallEdge: 30,
    wallTopY: 5,
    isPhysicallyInsideCity: () => true,
    isOnWall: () => false,
    getNPCFaction: (npc) => npc.faction,
    getNPCFactionArmyLabel: () => "強盜",
    updateNPCFactionAppearance() {},
    refreshCombatantCaches() {},
    updateNPCPopulationLabels() {},
    restartOccupationGarrisonPatrols() {},
  };
  runInNewContext(
    `${getMainFunction("assignCastleGarrison")}\nthis.assign = assignCastleGarrison;`,
    context,
  );
  context.assign("bandit");
  assert.equal(campRaider.occupationGarrison, false);
  assert.equal(campRaider.targetCastleId, "central");
  assert.equal(ordinaryRaider.occupationGarrison, true);
});

test("central capture updates both banners for each occupying faction", () => {
  const previous = { dispose() { this.disposed = true; } };
  let defeatChecks = 0;
  const context = {
    castleOwner: "lord",
    castleHealth: 1,
    castleMaxHealth: 1,
    castleDefenseAlert: true,
    gateHitAnimationDuration: 1,
    selectedCastleBannerPattern: 2,
    castleBannerMaterial: { map: previous },
    mapCastleBanner: {},
    mapCastleFaction: {},
    mapCastleMarker: { setAttribute(_name, value) { this.label = value; } },
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    getOutlyingFactionBannerPattern,
    getNPCFaction: (npc) => npc.faction,
    getNPCFactionName: (faction) => faction,
    getNPCFactionArmyLabel: (faction) => faction,
    createBanditBannerPreview: () => "bandit-preview",
    createCastleBannerTexture: (pattern) => ({
      pattern, userData: { preview: `${pattern.name}-preview` },
      dispose() { this.disposed = true; },
    }),
    assignCastleGarrison() {},
    rebuildNPCCollisionGrid() {},
    getNextSoldierSpawnDelay: () => 1,
    setNPCThought() {},
    showToast() {},
    checkTerritoryDefeat() { defeatChecks += 1; },
  };
  runInNewContext([
    getMainFunction("updateCastleBannerMaterial"),
    getMainFunction("updateMapCastleFactionMarker"),
    getMainFunction("damageCastle"),
    "this.capture = damageCastle;",
  ].join("\n"), context);
  for (const faction of ["bandit", ...OUTLYING_CASTLE_LAYOUTS.map((layout) => layout.faction), "lord"]) {
    context.castleDefenseAlert = true;
    context.capture(1, { faction });
    const pattern = getOutlyingFactionBannerPattern(faction, 2);
    assert.deepEqual(context.castleBannerMaterial.map.pattern, pattern);
    assert.equal(
      context.mapCastleBanner.src,
      faction === "bandit" ? "bandit-preview" : `${pattern.name}-preview`,
    );
    assert.equal(context.mapCastleFaction.textContent, faction === "lord" ? "領主派" : faction);
  }
  assert.equal(previous.disposed, true);
  assert.equal(defeatChecks, OUTLYING_CASTLE_LAYOUTS.length + 2);
});

test("changing the lord banner refreshes only lord-owned outlying castles", () => {
  const updated = [];
  const castles = [{ faction: "lord" }, { faction: "frostwolf-clan" }];
  const options = [0, 2].map((index) => ({
    dataset: { pattern: String(index) },
    classList: { toggle() {} },
    setAttribute() {},
    querySelector: () => ({ src: `lord-banner-${index}` }),
  }));
  const context = {
    selectedCastleBannerPattern: 0,
    updateCastleBannerMaterial() {},
    window: { localStorage: { setItem() {} } },
    castleBannerStorageKey: "banner",
    bannerSelectionLabel: {},
    castleBannerPatterns,
    updateMapCastleFactionMarker() {},
    outlyingCastles: castles,
    updateOutlyingCastleFactionVisuals: (castle) => updated.push(castle),
    npcCrowd: [],
    bannerPatternGrid: { querySelectorAll: () => options },
    titleLordBanner: {},
    closeCastleBannerPicker() {},
    showToast() {},
  };
  runInNewContext(
    `${getMainFunction("updateCastleBannerSelection")}\nthis.select = updateCastleBannerSelection;`,
    context,
  );
  context.select(0, false);
  assert.equal(context.titleLordBanner.src, "lord-banner-0");
  context.select(2);
  assert.equal(context.titleLordBanner.src, "lord-banner-2");
  assert.deepEqual(updated, [castles[0]]);
});

test("a delayed bandit texture cannot overwrite a later capture", () => {
  const { context, castle, marker, pendingLoads } = createOutlyingBannerHarness();
  castle.faction = "bandit";
  castle.factionName = "強盜";
  context.update(castle);
  castle.faction = "frostwolf-clan";
  castle.factionName = "霜狼部";
  context.update(castle);
  const frostwolfTexture = castle.bannerMaterial.map;
  const delayedTexture = { dispose() { this.disposed = true; } };
  pendingLoads[0](delayedTexture);
  assert.equal(delayedTexture.disposed, true);
  assert.equal(castle.bannerMaterial.map, frostwolfTexture);
  assert.match(marker.image.alt, /霜狼部/);
});

test("an older bandit load cannot replace a newer bandit capture", () => {
  const { context, castle, pendingLoads } = createOutlyingBannerHarness();
  castle.faction = "bandit";
  context.update(castle);
  castle.faction = "frostwolf-clan";
  context.update(castle);
  castle.faction = "bandit";
  context.update(castle);
  const staleTexture = { dispose() { this.disposed = true; } };
  pendingLoads[0](staleTexture);
  assert.equal(staleTexture.disposed, true);
  const currentTexture = { dispose() { this.disposed = true; } };
  pendingLoads[1](currentTexture);
  assert.equal(castle.bannerMaterial.map, currentTexture);
});
