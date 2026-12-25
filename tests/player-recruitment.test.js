import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  MAX_PLAYER_RECRUITS,
  advancePlayerRecruitment,
  countLivingPlayerRecruits,
  createPlayerRecruitment,
} from "../src/entities/player-recruitment.js";
import { runtimeTuning } from "../src/config/runtime-tuning.js";
import { canRecruitFromOfficer } from "../src/entities/recruitment-officer.js";
import { chooseCivilianFleeMultiplier, getNPCSpeedMultiplier, getNPCTravelSpeed } from "../src/core/npc-movement-speed.js";
import { combat } from "../src/config/game-config.js";
import {
  findPlayerSiegeSwordHit,
  isPlayerRecruitSiegeActive,
} from "../src/entities/player-recruit-siege.js";
import { getOutlyingGateAttackers } from "../src/entities/castle-rock-defense.js";

const main = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function getFunction(name) {
  const start = main.indexOf(`function ${name}(`);
  const end = main.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return main.slice(start, end + 2);
}

test("outlying gate rocks target hostile recruits near the gate without an attack order", () => {
  for (const rotation of [0, Math.PI / 2]) {
    const castle = {
      id: "outer", faction: "enemy", x: 100, z: 200,
      rotationCosine: Math.cos(rotation), rotationSine: Math.sin(rotation),
      wallHalfExtent: 30, gateDestroyed: false, gateOpenAmount: 0,
    };
    const at = (localX, localZ) => ({
      x: castle.x + castle.rotationCosine * localX + castle.rotationSine * localZ,
      z: castle.z - castle.rotationSine * localX + castle.rotationCosine * localZ,
    });
    const recruit = { alive: true, playerRecruited: true, faction: "lord", ...at(0, -35) };
    const friendly = { ...recruit, faction: "enemy", targetCastleId: castle.id };
    const distant = { ...recruit, ...at(0, -50) };
    const dead = { ...recruit, alive: false };
    assert.deepEqual(getOutlyingGateAttackers(castle, [recruit, friendly, distant, dead]), [recruit]);
    castle.gateOpenAmount = 1;
    assert.deepEqual(getOutlyingGateAttackers(castle, [recruit]), []);
  }
});

test("recruit siege orders expire beyond twenty units", () => {
  const order = { x: 10, z: 5 };
  assert.equal(isPlayerRecruitSiegeActive(order, 30, 5), true);
  assert.equal(isPlayerRecruitSiegeActive(order, 30.001, 5), false);
  assert.equal(isPlayerRecruitSiegeActive(null, 10, 5), false);
  const building = { x: 0, z: 0, bounds: {
    x: 0, z: 0, cosine: 1, sine: 0,
    minX: -8, maxX: 8, minZ: -5, maxZ: 5,
  } };
  assert.equal(isPlayerRecruitSiegeActive(building, 28, 0), true);
  assert.equal(isPlayerRecruitSiegeActive(building, 28.001, 0), false);
});

test("player sword identifies hostile gates and halls, including rotated castles", () => {
  const central = {
    faction: "enemy", gateDestroyed: false, gateHealth: 100, gateOpenAmount: 0,
    gateGroundY: 0, gateTopY: 6, gateHalfWidth: 4, gateZ: -30, gateHalfDepth: 0.5,
    hallGroundY: 0, hallTopY: 7, hallX: 0, hallZ: 20, hallHalfWidth: 8, hallHalfDepth: 5,
  };
  const castle = {
    id: "outer", faction: "enemy", x: 100, z: 100,
    rotationCosine: 0, rotationSine: 1, groundY: 0, foundationHeight: 0,
    wallHalfExtent: 30, gateDestroyed: false, gateHealth: 100, gateOpenAmount: 0, health: 100,
  };
  const hit = {};
  assert.equal(findPlayerSiegeSwordHit({ x: 0, y: 0, z: -32 }, 0, 1, central, [castle], hit), true);
  assert.equal(hit.targetCastleId, "central");
  assert.equal(hit.targetType, "gate");
  assert.equal(findPlayerSiegeSwordHit({ x: 0, y: 0, z: 13 }, 0, 1, central, [castle], hit), true);
  assert.equal(hit.targetType, "hall");
  assert.equal(findPlayerSiegeSwordHit({ x: 66.5, y: 0, z: 100 }, 1, 0, central, [castle], hit), true);
  assert.equal(hit.targetCastleId, "outer");
  assert.equal(hit.targetType, "gate");
  assert.equal(findPlayerSiegeSwordHit({ x: 108, y: 0, z: 100 }, 1, 0, central, [castle], hit), true);
  assert.equal(hit.targetType, "hall");
  assert.equal(findPlayerSiegeSwordHit({ x: 108, y: 0, z: 100 }, -1, 0, central, [castle], hit), false);
  castle.faction = "lord";
  assert.equal(findPlayerSiegeSwordHit({ x: 108, y: 0, z: 100 }, 1, 0, central, [castle], hit), false);
  central.faction = "lord";
  assert.equal(findPlayerSiegeSwordHit({ x: 0, y: 0, z: -32 }, 0, 1, central, [castle], hit), false);
});

test("a recruit siege order stays cancelled after the lord leaves or takes the castle", () => {
  const context = {
    isPlayerRecruitSiegeActive,
    playerRecruitSiegeOrder: { targetCastleId: "outer", targetType: "hall", x: 0, z: 0 },
    player: { position: { x: 21, z: 0 } },
    outlyingCastlesById: new Map([["outer", { faction: "enemy" }]]),
    gameStarted: true,
  };
  runInNewContext(`${getFunction("getActivePlayerRecruitSiegeOrder")}\nthis.active = getActivePlayerRecruitSiegeOrder;`, context);
  assert.equal(context.active(), null);
  context.player.position.x = 0;
  assert.equal(context.active(), null);
  context.playerRecruitSiegeOrder = { targetCastleId: "outer", targetType: "hall", x: 0, z: 0 };
  context.outlyingCastlesById.get("outer").faction = "lord";
  assert.equal(context.active(), null);
});

test("visible recruits attack structures with cooldown and ignore inaccessible wall enemies", () => {
  const npc = {
    index: 4, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
    aiState: "follow-player", goalX: 0, goalZ: 0, navPath: [],
    gateAttackCooldown: 0, x: 0, z: 0, groundY: 0,
  };
  const target = { targetCastleId: "outer", targetType: "gate", goalX: 1, goalZ: 0, x: 2, z: 0, attackRadius: 1.4 };
  let hits = 0;
  const context = {
    npc, target, outlyingCastlesById: new Map([["outer", {}]]),
    moveNPCTo: () => 1,
    getNPCAttackDamage: () => 10,
    queueOutlyingGateDamage: () => { hits += 1; },
    random: () => 0, npcAttackDuration: 0.5,
    playWeaponSound() {}, scheduleWeaponSound() {},
    isPhysicallyInsideCity: () => true,
    canSoldierEngageTarget: () => true,
    isOnWall: (unit) => unit.onWall === true,
  };
  runInNewContext(
    `${getFunction("isMeleeWallTarget")}\n${getFunction("canNPCFightTarget")}\n` +
    `${getFunction("updatePlayerRecruitSiege")}\n` +
    "this.updateSiege = updatePlayerRecruitSiege; this.canFight = canNPCFightTarget;",
    context,
  );
  assert.equal(context.canFight(npc, { onWall: true, groundY: 7 }), false);
  assert.equal(context.canFight(npc, { onWall: false, groundY: 0 }), true);
  npc.guardTimer = 0.8;
  context.updateSiege(npc, 0.5, target);
  assert.equal(hits, 0);
  npc.guardTimer = 0;
  context.updateSiege(npc, 0.5, target);
  context.updateSiege(npc, 0.5, target);
  assert.equal(hits, 1);
  assert.equal(npc.aiState, "recruit-siege");
  assert.deepEqual([npc.goalX, npc.goalZ], [1, 0]);
  npc.primaryWeaponType = 2;
  assert.equal(context.canFight(npc, { onWall: true, groundY: 7 }), true);
});

test("central capture does not convert recruited followers into garrison", () => {
  const recruit = {
    alive: true, role: "soldier", playerRecruited: true,
    faction: "lord", occupationGarrison: false, aiState: "follow-player",
  };
  const context = {
    npcCrowd: [recruit], gateRockDefenderIndices: [],
    refreshCombatantCaches() {}, updateNPCPopulationLabels() {},
    restartOccupationGarrisonPatrols() {},
  };
  runInNewContext(`${getFunction("assignCastleGarrison")}\nthis.assign = assignCastleGarrison;`, context);
  context.assign("enemy");
  assert.equal(recruit.faction, "lord");
  assert.equal(recruit.occupationGarrison, false);
  assert.equal(recruit.aiState, "follow-player");
});

test("recruitment reserve grows every three minutes, pauses during battle, and caps at eight", () => {
  const state = createPlayerRecruitment();
  assert.equal(state.available, 3);
  advancePlayerRecruitment(state, 179.9, false);
  assert.equal(state.available, 3);
  advancePlayerRecruitment(state, 0.1, false);
  assert.equal(state.available, 4);
  advancePlayerRecruitment(state, 60, false);
  advancePlayerRecruitment(state, 500, true);
  advancePlayerRecruitment(state, 5, false);
  assert.equal(state.elapsed, 60);
  advancePlayerRecruitment(state, 119.9, false);
  assert.equal(state.available, 4);
  advancePlayerRecruitment(state, 0.1, false);
  assert.equal(state.available, 5);
  advancePlayerRecruitment(state, 1000, false);
  assert.equal(state.available, 8);
  assert.equal(state.elapsed, 0);
  advancePlayerRecruitment(state, 500, false);
  state.available -= 1;
  advancePlayerRecruitment(state, 179, false);
  assert.equal(state.available, 7);
  advancePlayerRecruitment(state, 1, false);
  assert.equal(state.available, 8);
});

test("living player recruits are counted separately from guards and dead recruits", () => {
  const npcs = [
    { alive: true, playerRecruited: true },
    { alive: false, playerRecruited: true },
    { alive: true, role: "soldier", faction: "lord" },
  ];
  assert.equal(countLivingPlayerRecruits(npcs), 1);
  const context = { castleOwner: "lord", getNPCFaction: (npc) => npc.faction };
  runInNewContext(`${getFunction("isCastleDefender")}\nthis.isDefender = isCastleDefender;`, context);
  assert.equal(context.isDefender({ ...npcs[0], faction: "lord" }), false);
  assert.equal(context.isDefender(npcs[2]), true);
});

test("visible recruits use the ordinary soldier running speed", () => {
  const context = {
    npcMovementSpeedMultiplier: runtimeTuning.npcMovementSpeedMultiplier,
    getNPCSpeedMultiplier,
    getNPCTravelSpeed,
  };
  runInNewContext(`${getFunction("getNPCMovementSpeed")}\n${getFunction("getNPCOffscreenMovementSpeed")}\nthis.visibleSpeed = getNPCMovementSpeed; this.offscreenSpeed = getNPCOffscreenMovementSpeed;`, context);
  const recruit = { speed: 1, playerRecruited: true, aiState: "follow-player" };
  const soldier = { speed: 1, aiState: "engage" };
  assert.equal(context.visibleSpeed(recruit), context.visibleSpeed(soldier));
  assert.equal(context.offscreenSpeed(recruit) * getNPCSpeedMultiplier(recruit), context.visibleSpeed(soldier));
  assert.equal(runtimeTuning.npcRunStates.has(recruit.aiState), true);
  recruit.aiState = "engage";
  assert.equal(context.offscreenSpeed(recruit) * getNPCSpeedMultiplier(recruit), context.visibleSpeed(soldier));
});

test("pursuit and follow run faster than fast walking while civilian flee speeds stay in range", () => {
  const walker = { role: "soldier", aiState: "patrol" };
  assert.equal(getNPCSpeedMultiplier(walker), 1);
  walker.aiState = "approach";
  assert.equal(getNPCSpeedMultiplier(walker), combat.runSpeedMultiplier);
  for (const aiState of ["engage", "follow-player"]) {
    walker.aiState = aiState;
    assert.equal(getNPCSpeedMultiplier(walker), combat.runSpeedMultiplier * 1.5);
  }
  const civilian = { role: "civilian", aiState: "flee" };
  for (const sample of [0, 0.5, 1]) {
    civilian.fleeSpeedMultiplier = chooseCivilianFleeMultiplier(sample);
    assert.ok(civilian.fleeSpeedMultiplier >= combat.runSpeedMultiplier);
    assert.ok(civilian.fleeSpeedMultiplier <= combat.sprintSpeedMultiplier);
    assert.equal(getNPCSpeedMultiplier(civilian), civilian.fleeSpeedMultiplier);
  }
});

test("recruitment prompt and menu require the officer to be seated and synchronized", () => {
  const officer = {
    alive: true, profession: "recruiter", renderActive: true,
    aiState: "engage", taskPhase: "act",
  };
  let opened = 0;
  const messages = [];
  const context = {
    gameStarted: true, thirdPersonTestMode: false, castleOwner: "lord",
    recruitmentOfficer: officer, canRecruitFromOfficer,
    getNPCFaction: (npc) => npc.faction ?? "civilian",
    npcCrowd: [officer], crosshairNPCIndex: 0,
    player: { position: { x: 0, z: 0 } }, wallEdge: 100,
    gateDestroyed: false, towerLadderClimb: false, castleBannerFocused: false,
    getNearbyOutlyingCastleGate: () => null, findNearbyTowerLadder: () => null,
    isPlayerNearLordChest: () => false,
    gatePrompt: {}, gatePromptLabel: {}, recruitmentPromptText: "徵兵",
    playerRecruitment: createPlayerRecruitment(), countLivingPlayerRecruits,
    updatePlayerRecruitment() {}, performance: { now: () => 0 },
    recruitmentMenu: { open() { opened += 1; } },
    keys: { clear() {} },
    document: { body: { classList: { add() {} } } },
    renderer: { domElement: {} },
    showToast: (message) => messages.push(message),
  };
  runInNewContext(
    `${getFunction("isNPCEnemyOfCastle")}\n${getFunction("updateInteractionPrompt")}\n${getFunction("openRecruitmentPicker")}\n` +
    "this.updatePrompt = updateInteractionPrompt; this.openPicker = openRecruitmentPicker;",
    context,
  );
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, true);
  context.openPicker();
  assert.equal(opened, 0);
  assert.match(messages.pop(), /不在招募椅上/);

  officer.aiState = "recruitment-desk";
  officer.taskPhase = "travel";
  context.openPicker();
  assert.equal(opened, 0);
  officer.taskPhase = "act";
  officer.renderActive = false;
  context.openPicker();
  assert.equal(opened, 0);
  officer.renderActive = true;
  officer.offscreenWakePending = true;
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, true);
  context.openPicker();
  assert.equal(opened, 0);
  officer.offscreenWakePending = false;
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, false);
  assert.equal(context.gatePromptLabel.textContent, "徵兵");
  context.openPicker();
  assert.equal(opened, 1);
  officer.alive = false;
  context.openPicker();
  assert.equal(opened, 1);

  context.npcCrowd[0] = { alive: true, profession: "citizen" };
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, false);
  assert.equal(context.gatePromptLabel.textContent, "了解他的想法");
  context.npcCrowd[0] = { alive: true, faction: "bandit", role: "bandit" };
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, true);
  context.thirdPersonTestMode = true;
  context.updatePrompt(100);
  assert.equal(context.gatePrompt.hidden, false);
  assert.equal(context.gatePromptLabel.textContent, "了解他的想法");
});

test("recruitment validates location, limits, and weapons before consuming reserve", () => {
  const npcs = [];
  let walkable = false;
  let spawnSucceeds = true;
  let lastError = "";
  let rebuilds = 0;
  const context = {
    recruitmentPickerOpen: true,
    gameStarted: true,
    recruitmentOfficer: {
      alive: true, profession: "recruiter", renderActive: true,
      aiState: "recruitment-desk", taskPhase: "act",
    },
    canRecruitFromOfficer,
    playerRecruitment: createPlayerRecruitment(),
    npcCrowd: npcs,
    player: { position: { x: 0, y: 0, z: 0 } },
    terrainDefaults: { maxStepHeight: 0.35 },
    performance: { now: () => 0 },
    updatePlayerRecruitment() {},
    countLivingPlayerRecruits,
    MAX_PLAYER_RECRUITS,
    recruitmentMenu: {
      showError(message) { lastError = message; },
      render() {},
    },
    getSurfaceHeight: () => 0,
    isNPCSpawnPositionWalkable: () => walkable,
    spawnFactionNPC(role, x, z, options) {
      if (!spawnSucceeds) return false;
      const npc = { alive: true, role, x, z, ...options };
      npcs.push(npc);
      return npc;
    },
    rebuildNPCCollisionGrid() { rebuilds += 1; },
    refreshCombatantCaches() {},
    recruitmentPromptText: "",
  };
  runInNewContext(`${getFunction("recruitPlayerSoldier")}\nthis.recruit = recruitPlayerSoldier;`, context);
  context.recruitmentOfficer.aiState = "recruitment-return";
  context.recruit(0);
  assert.match(lastError, /不在招募椅上/);
  assert.equal(context.playerRecruitment.available, 3);
  assert.equal(npcs.length, 0);
  context.recruitmentOfficer.aiState = "recruitment-desk";
  context.recruitmentOfficer.offscreenWakePending = true;
  context.recruit(0);
  assert.equal(context.playerRecruitment.available, 3);
  assert.equal(npcs.length, 0);
  context.recruitmentOfficer.offscreenWakePending = false;
  context.recruit(0);
  assert.equal(context.playerRecruitment.available, 3);
  assert.ok(lastError);
  walkable = true;
  spawnSucceeds = false;
  context.recruit(0);
  assert.equal(context.playerRecruitment.available, 3);
  spawnSucceeds = true;
  context.playerRecruitment.available = 8;
  for (let weapon = 0; weapon < 4; weapon += 1) context.recruit(weapon);
  assert.deepEqual(npcs.map((npc) => npc.weaponType), [0, 1, 2, 3]);
  assert.equal(context.playerRecruitment.available, 4);
  assert.equal(context.recruitmentPromptText, "徵兵　(可徵兵數4)");
  assert.equal(rebuilds, 4);
  for (let i = 0; i < 4; i += 1) npcs.push({ alive: true, playerRecruited: true });
  context.recruit(0);
  assert.equal(npcs.length, 8);
  assert.equal(context.playerRecruitment.available, 4);
  npcs[0].alive = false;
  context.recruit(0);
  assert.equal(countLivingPlayerRecruits(npcs), 8);
  assert.equal(context.playerRecruitment.available, 3);
});
