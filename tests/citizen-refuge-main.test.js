import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { isBanditCitizenTarget } from "../src/entities/bandit-citizen-target.js";
import { isWithinVillageRaidArea } from "../src/entities/bandit-village-raid.js";
import { chooseCivilianFleeMultiplier, getNPCSpeedMultiplier } from "../src/core/npc-movement-speed.js";
import { chooseCitizenEscapePoint, hasCentralRefugeDanger, isCitizenBanditThreat, isCentralRefugeEnemy } from "../src/entities/citizen-refuge.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");

function gameFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function: ${name}`);
  const end = source.indexOf("\n}", start);
  assert.notEqual(end, -1, `Missing function end: ${name}`);
  return source.slice(start, end + 2);
}

function createRefugeContext(overrides = {}) {
  const calls = [];
  const npc = {
    index: 4,
    role: "civilian",
    profession: "citizen",
    refugeCastleId: "central",
    villageWorkPointIndex: 0,
    x: -12,
    z: -140,
    aiState: "village-wander",
    targetIndex: -1,
    fleeTargetIndex: -1,
    refugeState: null,
    refugeSafeTimer: 0,
    refugeBanditNearby: false,
    personality: 0.5,
    navPath: [{ x: -10, z: -139 }],
    moving: true,
    movementState: "walk",
  };
  const context = {
    npc,
    npcCrowd: [npc],
    calls,
    npcMovementSpeedMultiplier: 1.3,
    chooseCivilianFleeMultiplier,
    chooseCitizenEscapePoint,
    hasCentralRefugeDanger,
    isCitizenBanditThreat,
    isCentralRefugeEnemy,
    isWithinVillageRaidArea,
    getNPCFaction: (candidate) => candidate.faction ?? "bandit",
    centralRefugeAreaUnsafe: false,
    citizenEscapePoint: { x: 0, z: 0 },
    worldHalfExtent: 1000,
    isNPCNavigationPositionWalkable: () => true,
    random: () => 0.5,
    villageRaidActive: false,
    centralGateBanditAttacking: false,
    gateDestroyed: false,
    gateOpenAmount: 0,
    gateTargetOpenAmount: 0,
    gateOpeningPending: false,
    refugeGateOpeningServed: false,
    refugeGateManualClosure: false,
    centralCastleHostileNearby: false,
    isPhysicallyInsideCity: (candidate) =>
      Math.abs(candidate.x) < 27.9 && Math.abs(candidate.z) < 27.9,
    invalidateNPCPathRequest: () => calls.push(["invalidate"]),
    moveNPCTo: (candidate, x, z) => calls.push(["move", x, z]),
    requestGateOpening: () => calls.push(["request-open"]),
    getNPCVisionRangeMultiplier: () => 0.8,
    getNPCBaseVisionRange: () => 28 * 0.8,
    gateFaceZ: -32.9,
    gateZ: -30,
    isCentralCastleBattleActive: () => context.centralCastleBattleActive,
    chooseInteriorCitizenWander: (candidate) => {
      candidate.goalX = candidate.x + 2;
      candidate.goalZ = candidate.z + 2;
      candidate.aiState = "castle-wander";
      candidate.taskPhase = "travel";
      calls.push(["wander"]);
    },
    beginVillageCommute: (candidate) => {
      candidate.aiState = "travel-village";
      calls.push(["commute"]);
    },
    wallEdge: 30,
    wallThickness: 4,
    hillSlopeEndRadius: 144,
    gateHalfWidth: 5,
    villageWorkPoints: [{ z: -170 }],
    getCitizenVillageEntryPoint: () => ({ x: -8, z: -160 }),
    getCitizenVillagePoint: () => ({ x: -12, z: -160 }),
    personality: 0.5,
    getNPCRefugeGate: () => ({
      outsideX: 2.9,
      outsideZ: -36.7,
      insideX: 2.9,
      insideZ: -25,
    }),
    ...overrides,
  };
  if (typeof context.centralCastleBattleActive !== "boolean") {
    context.centralCastleBattleActive = false;
  }
  const functions = [
    "isRefugeGateOpeningBlocked",
    "updateCitizenRefuge",
    "getNPCRefugeCastleId",
    "getNPCRefugeGate",
    "getNPCVillageReturn",
    "npcCommutesOutsideCity",
    "findVisibleBanditForCitizen",
    "findVisibleCentralRefugeEnemy",
  ].map(gameFunction).join("\n");
  runInNewContext(`${functions}
    this.game = {
      updateCitizenRefuge,
      getNPCRefugeGate,
      getNPCVillageReturn,
      npcCommutesOutsideCity,
      findVisibleBanditForCitizen,
      findVisibleCentralRefugeEnemy,
    };
  `, context);
  return context;
}

test("citizen threat detection accepts real bandit faction without central siege targeting", () => {
  const bandit = {
    alive: true,
    faction: "bandit",
    role: "bandit",
    targetCastleId: null,
    x: 2,
    z: 0,
    groundY: 0,
  };
  const fakeBandit = {
    alive: true,
    faction: "lord",
    role: "bandit",
    targetCastleId: "central",
    x: 1,
    z: 0,
    groundY: 0,
  };
  const context = createRefugeContext({
    banditNPCs: [fakeBandit, bandit],
    villageWorkPoints: [{ x: 0, z: 0, rotationY: 0 }],
    getNPCFaction: (candidate) => candidate.faction,
    getCitizenVillagePoint: () => ({ x: 0, z: 0 }),
    getNPCTargetVisionRange: (_citizen, _bandit, range) => range,
    hasRangedLineOfSight: () => true,
  });
  context.npc.x = 0;
  context.npc.z = 0;
  const visible = context.game.findVisibleBanditForCitizen(context.npc, 10);
  assert.equal(visible, bandit);
  assert.equal(context.npc.refugeBanditNearby, true);
  assert.doesNotMatch(gameFunction("findVisibleBanditForCitizen"), /isCastleAttacker/);

  context.banditNPCs = [fakeBandit];
  assert.equal(context.game.findVisibleBanditForCitizen(context.npc, 10), null);
});

test("central citizens see nomads and seek refuge without ignoring sight or occupation", () => {
  const nomad = {
    index: 9, alive: true, role: "bandit", faction: "nomad-bandit",
    x: 4, z: -140, groundY: 0,
  };
  const context = createRefugeContext({
    banditNPCs: [nomad],
    villageWorkPoints: [{ x: 0, z: -150, rotationY: 0 }],
    getNPCTargetVisionRange: (_citizen, _bandit, range) => range,
    hasRangedLineOfSight: () => true,
  });
  const { npc, game } = context;
  Object.assign(npc, { x: 0, z: -140, groundY: 0, refugeCastleId: null });
  const threat = game.findVisibleBanditForCitizen(npc, 28);
  assert.equal(threat, nomad);
  assert.equal(game.updateCitizenRefuge(npc, threat, true, 0.1), true);
  assert.equal(npc.refugeCastleId, "central");
  assert.equal(npc.refugeState, "flee");
  assert.equal(npc.fleeTargetIndex, nomad.index);
  assert.equal(context.calls.at(-1)[0], "move");

  context.hasRangedLineOfSight = () => false;
  assert.equal(game.findVisibleBanditForCitizen(npc, 28), null);
  context.hasRangedLineOfSight = () => true;
  nomad.occupationGarrison = true;
  assert.equal(game.findVisibleBanditForCitizen(npc, 28), null);
  nomad.occupationGarrison = false;
  npc.homeCastleId = "outlying";
  assert.equal(game.findVisibleBanditForCitizen(npc, 28), null);
});

test("a central citizen who sees a nomad inside leaves shelter to flee locally", () => {
  const context = createRefugeContext({
    villageWorkPoints: [{ x: 0, z: -150, rotationY: 0 }],
  });
  const nomad = { index: 9, faction: "nomad-bandit" };
  Object.assign(context.npc, {
    x: 0, z: -10, groundY: 0, refugeCastleId: null, refugeState: null,
  });
  assert.equal(context.game.updateCitizenRefuge(context.npc, nomad, true, 0.1, nomad), false);
  assert.equal(context.npc.refugeState, "shelter");
  assert.equal(context.npc.refugeSafeTimer, 0);
  assert.equal(context.calls.some(([type]) => type === "wander"), false);
});

test("refugee waits for bandits to leave the central castle vicinity", () => {
  const bandit = {
    alive: true,
    faction: "bandit",
    role: "bandit",
    x: 0,
    z: -60,
    groundY: 0,
  };
  const context = createRefugeContext({
    banditNPCs: [bandit],
    villageWorkPoints: [{ x: 0, z: -170, rotationY: 0 }],
    wallEdge: 30,
    getNPCFaction: (candidate) => candidate.faction,
    getNPCTargetVisionRange: (_citizen, _bandit, range) => range,
    hasRangedLineOfSight: () => true,
  });
  const { npc, game } = context;
  npc.x = 0;
  npc.z = -10;
  npc.groundY = 0;
  npc.refugeState = "shelter";
  npc.aiState = "castle-wander";
  npc.refugeSafeTimer = 14.9;
  context.gateTargetOpenAmount = 1;
  context.gateOpenAmount = 1;

  game.findVisibleBanditForCitizen(npc, 10);
  game.updateCitizenRefuge(npc, null, false, 1);

  assert.equal(npc.refugeBanditNearby, true);
  assert.equal(npc.refugeState, "shelter");
  assert.equal(npc.refugeSafeTimer, 0);
  assert.equal(context.calls.some(([type]) => type === "commute"), false);

  bandit.x = 200;
  bandit.z = 0;
  game.findVisibleBanditForCitizen(npc, 10);
  game.updateCitizenRefuge(npc, null, false, 15);

  assert.equal(npc.refugeBanditNearby, false);
  assert.equal(npc.refugeState, null);
  assert.equal(npc.aiState, "travel-village");
  assert.equal(context.calls.some(([type]) => type === "commute"), true);
});

test("a fleeing villager who sees a castle intruder escapes outside until the area clears", () => {
  const enemy = {
    index: 9, alive: true, role: "soldier", faction: "other",
    x: 0, z: -25, groundY: 0,
  };
  const lord = { ...enemy, index: 10, faction: "lord" };
  const context = createRefugeContext({
    npcCrowd: [lord, enemy],
    villageWorkPoints: [{ x: 0, z: -150, rotationY: 0 }],
    getNPCFaction: (candidate) => candidate.faction,
    getNPCTargetVisionRange: (_npc, _enemy, range) => range,
    hasRangedLineOfSight: () => true,
  });
  const { npc, game } = context;
  Object.assign(npc, { x: 0, z: -35, groundY: 0, refugeState: "flee", aiState: "flee" });
  const visible = game.findVisibleCentralRefugeEnemy(npc, 28);
  assert.equal(visible, enemy);
  game.updateCitizenRefuge(npc, null, false, 0.1, visible);
  assert.equal(npc.refugeState, "outside");
  assert.ok(Math.hypot(npc.goalX, npc.goalZ) >= 105);
  assert.ok(Math.hypot(npc.goalX, npc.goalZ + 150) >= 90);
  const destination = [npc.goalX, npc.goalZ];
  game.updateCitizenRefuge(npc, null, false, 1);
  assert.deepEqual([npc.goalX, npc.goalZ], destination);
  context.centralRefugeAreaUnsafe = false;
  game.updateCitizenRefuge(npc, null, false, 0.01);
  assert.equal(npc.refugeState, null);
  assert.equal(npc.aiState, "travel-village");
  assert.equal(npc.commutePhase, "village");
});

test("castle refuge sighting requires a non-lord enemy inside and an unobstructed view", () => {
  const enemy = { alive: true, role: "bandit", faction: "nomad-bandit", x: 0, z: -25, groundY: 0 };
  const context = createRefugeContext({
    npcCrowd: [enemy],
    getNPCFaction: (npc) => npc.faction,
    getNPCTargetVisionRange: (_npc, _enemy, range) => range,
    hasRangedLineOfSight: () => false,
  });
  Object.assign(context.npc, { x: 0, z: -35, groundY: 0 });
  assert.equal(context.game.findVisibleCentralRefugeEnemy(context.npc, 28), null);
  context.hasRangedLineOfSight = () => true;
  assert.equal(context.game.findVisibleCentralRefugeEnemy(context.npc, 28), enemy);
  enemy.z = -30;
  assert.equal(context.game.findVisibleCentralRefugeEnemy(context.npc, 28), null);
  enemy.z = -25;
  enemy.faction = "lord";
  assert.equal(context.game.findVisibleCentralRefugeEnemy(context.npc, 28), null);
});

test("a hit does not redirect an outside refugee back to the castle", () => {
  const context = createRefugeContext({ npcOffscreenWorker: null, vacateFireSeat: () => {} });
  Object.assign(context.npc, {
    alive: true, renderActive: true, fireSeatIndex: -1,
    refugeState: "outside", aiState: "flee", goalX: 120, goalZ: -200,
  });
  runInNewContext(`${gameFunction("startCitizenRefuge")}\nthis.startRefuge = startCitizenRefuge;`, context);
  context.startRefuge(context.npc);
  assert.equal(context.npc.refugeState, "outside");
  assert.equal(context.npc.goalX, 120);
  assert.equal(context.npc.goalZ, -200);
});

test("citizen vision uses ground-soldier daylight, night and illumination modifiers", () => {
  const bandit = { index: 9, role: "bandit", faction: "bandit", alive: true, x: 20, z: 0, groundY: 0, scale: 1 };
  const context = createRefugeContext({
    banditNPCs: [bandit],
    villageWorkPoints: [{ x: 0, z: 0, rotationY: 0 }],
    getNPCFaction: (candidate) => candidate.faction,
    hasRangedLineOfSight: () => true,
    wallRangedDayVisionRange: 50,
    npcNightVisionReduction: 30,
    illuminatedVisibilityRange: 10,
    nightStrength: 0,
    lit: false,
    isPositionIlluminated: () => context.lit,
  });
  runInNewContext([
    gameFunction("getNPCVisionRangeMultiplier"),
    gameFunction("getNPCVisibilityRange"),
    gameFunction("getNPCTargetVisionRange"),
    gameFunction("getNPCBaseVisionRange"),
    "this.soldierRange = getNPCBaseVisionRange;",
  ].join("\n"), context);
  context.npc.x = 0;
  context.npc.z = 0;
  context.npc.groundY = 0;
  context.npc.weaponType = -1;
  assert.equal(context.game.findVisibleBanditForCitizen(context.npc, context.soldierRange(context.npc)), bandit);
  context.nightStrength = 1;
  assert.equal(context.game.findVisibleBanditForCitizen(context.npc, context.soldierRange(context.npc)), null);
  context.lit = true;
  assert.equal(context.game.findVisibleBanditForCitizen(context.npc, context.soldierRange(context.npc)), bandit);
});

test("a surviving hit starts castle refuge even without a visible attacker", () => {
  const context = createRefugeContext({ npcOffscreenWorker: null, vacateFireSeat: () => {} });
  Object.assign(context.npc, {
    renderActive: true, alive: true, health: 100, fireSeatIndex: -1,
    refugeCastleId: null, profession: "artisan", villageWorkPointIndex: -1,
  });
  runInNewContext([
    gameFunction("startCitizenRefugeAfterHit"),
    gameFunction("startCitizenRefuge"),
    "this.startRefuge = startCitizenRefugeAfterHit;",
  ].join("\n"), context);
  context.startRefuge(context.npc);
  assert.equal(context.npc.refugeState, "flee");
  assert.equal(context.npc.refugeCastleId, "central");
  assert.equal(context.game.updateCitizenRefuge(context.npc, null, false, 0.1), true);
  assert.equal(context.calls.at(-1)[0], "move");
  assert.ok(Math.abs(context.calls.at(-1)[2] + 36.7) < 1e-9);
});

test("nonlethal damage triggers citizen refuge without requiring line of sight", () => {
  const workerMessages = [];
  const secondResident = {
    index: 5,
    generation: 0,
    alive: true,
    health: 100,
    role: "civilian",
    profession: "citizen",
    villageWorkPointIndex: 1,
    renderActive: true,
    refugeCastleId: "central",
    refugeState: null,
    aiState: "wander",
    navPath: [],
    fireSeatIndex: -1,
    x: -15,
    z: -145,
    moving: true,
    movementState: "walk",
  };
  const offscreenResident = {
    index: 6,
    generation: 2,
    alive: true,
    role: "civilian",
    profession: "citizen",
    villageWorkPointIndex: 2,
    renderActive: false,
    x: -18,
    z: -150,
  };
  const context = createRefugeContext({
    npcOffscreenWorker: {
      postMessage: (message) => workerMessages.push(message),
    },
    vacateFireSeat: () => {},
    getNPCDefense: () => 0,
    isArmedNPC: () => true,
    getNPCRefugeGate: () => ({ insideX: 0, insideZ: 0 }),
    getNPCVillageReturn: () => ({ home: { x: 0, z: 0 } }),
  });
  context.npcCrowd.push(secondResident);
  context.npcCrowd.push(offscreenResident);
  context.villageWorkPoints = [{ x: -12, z: -140 }];
  Object.assign(context.npc, {
    renderActive: true, alive: true, health: 100, fireSeatIndex: -1,
  });
  runInNewContext([
    gameFunction("startCitizenRefugeAfterHit"),
    gameFunction("startCitizenRefuge"),
    gameFunction("applyNPCDamage"),
    "this.hit = applyNPCDamage;",
  ].join("\n"), context);
  context.hit({ alive: true, role: "bandit", weaponType: 0 }, context.npc, 5, false);
  assert.equal(context.npc.health, 95);
  assert.equal(context.npc.refugeState, "flee");
  assert.equal(context.npc.refugeCastleId, "central");
  assert.equal(secondResident.refugeState, "flee");
  assert.equal(secondResident.refugeCastleId, "central");
  assert.equal(workerMessages.length, 1);
  assert.equal(workerMessages[0].index, offscreenResident.index);
  assert.equal(workerMessages[0].generation, offscreenResident.generation);
});

test("a citizen hit outside the village does not trigger collective refuge", () => {
  const secondResident = {
    index: 5,
    alive: true,
    role: "civilian",
    profession: "citizen",
    villageWorkPointIndex: 1,
    renderActive: true,
    refugeState: null,
    aiState: "wander",
    navPath: [],
    fireSeatIndex: -1,
    x: 2,
    z: 0,
  };
  const context = createRefugeContext({ vacateFireSeat: () => {} });
  context.npcCrowd.push(secondResident);
  context.villageWorkPoints = [{ x: 0, z: 0 }];
  Object.assign(context.npc, {
    renderActive: true,
    fireSeatIndex: -1,
    x: 500,
    z: 500,
  });
  runInNewContext([
    gameFunction("startCitizenRefugeAfterHit"),
    gameFunction("startCitizenRefuge"),
    "this.startRefuge = startCitizenRefugeAfterHit;",
  ].join("\n"), context);

  context.startRefuge(context.npc);
  assert.equal(context.npc.refugeState, "flee");
  assert.equal(secondResident.refugeState, null);
});

test("a hit during wake handoff is deferred until the citizen returns to the main thread", () => {
  const context = createRefugeContext({ npcOffscreenWorker: { postMessage() { throw new Error("wake already queued"); } } });
  Object.assign(context.npc, { renderActive: false, offscreenWakePending: true });
  runInNewContext([
    gameFunction("startCitizenRefugeAfterHit"),
    gameFunction("startCitizenRefuge"),
    "this.startRefuge = startCitizenRefugeAfterHit;",
  ].join("\n"), context);
  context.startRefuge(context.npc);
  assert.equal(context.npc.refugeAfterHitPending, true);
  assert.equal(context.npc.refugeState, null);
});

test("artisans and chefs do not enter the village-resident refuge flow", () => {
  const context = createRefugeContext();
  for (const profession of ["artisan", "chef"]) {
    context.npc.profession = profession;
    assert.equal(
      context.game.updateCitizenRefuge(context.npc, { index: 9 }, true, 0.1),
      false,
    );
    assert.equal(context.npc.refugeState, null);
  }
});

test("resident flees by navigation, waits for gate safety, and enters only after opening", () => {
  const context = createRefugeContext();
  const { npc, calls, game } = context;
  assert.equal(game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1), true);
  assert.equal(npc.aiState, "flee");
  assert.equal(npc.refugeState, "flee");
  assert.equal(npc.refugeCastleId, "central");
  assert.equal(calls[calls.length - 1][0], "move");
  assert.equal(calls[calls.length - 1][1], 2.9);
  assert.ok(Math.abs(calls[calls.length - 1][2] + 36.7) < 1e-9);
  assert.equal(npc.x, -12);
  assert.equal(npc.z, -140);

  npc.x = 2.9;
  npc.z = -36.7;
  calls.length = 0;
  context.centralGateBanditAttacking = true;
  game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1);
  assert.equal(calls.some(([type]) => type === "request-open"), false);
  assert.equal(calls.some(([type]) => type === "move"), false);

  context.centralGateBanditAttacking = false;
  game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1);
  assert.equal(context.gateOpeningPending, true);
  assert.equal(calls.filter(([type]) => type === "request-open").length, 1);
  game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1);
  assert.equal(calls.filter(([type]) => type === "request-open").length, 1);

  context.gateTargetOpenAmount = 1;
  context.gateOpenAmount = 1;
  game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1);
  assert.deepEqual(calls[calls.length - 1], ["move", 2.9, -25]);
  npc.z = -35;
  game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1);
  assert.deepEqual(calls[calls.length - 1], ["move", 2.9, -25]);
  assert.equal(npc.z, -35);

  npc.x = 2.9;
  npc.z = -25;
  game.updateCitizenRefuge(npc, null, false, 1);
  assert.equal(npc.aiState, "castle-wander");
  assert.equal(npc.refugeState, "shelter");
});

test("a castle citizen already outside flees toward refuge without an inward snap", () => {
  const context = createRefugeContext();
  const { npc, game, calls } = context;
  npc.refugeCastleId = null;
  npc.aiState = "travel-village";
  assert.equal(game.updateCitizenRefuge(npc, { index: 9 }, true, 0.1), true);
  assert.equal(npc.refugeCastleId, "central");
  assert.equal(npc.refugeState, "flee");
  assert.equal(game.npcCommutesOutsideCity(npc), true);
  assert.deepEqual([npc.x, npc.z], [-12, -140]);
  assert.ok(calls.some(([type]) => type === "move"));

  npc.refugeState = null;
  npc.aiState = "flee";
  assert.equal(game.npcCommutesOutsideCity(npc), true);
});

test("departing castle citizens send refuge data to the offscreen worker", () => {
  const context = createRefugeContext();
  context.npc.refugeCastleId = null;
  context.npc.aiState = "travel-village";
  assert.ok(context.game.getNPCRefugeGate(context.npc));
});

test("an exterior fleeing citizen moves only one normal step instead of clamping to the city", () => {
  const npc = {
    role: "civilian", profession: "citizen", aiState: "flee",
    x: -12, z: -140, groundY: 0, heading: 0, scale: 1, index: 1,
    weaponType: -1, targetIndex: 2, navPath: [], navRetryTimer: 0,
    navTargetX: -12, navTargetZ: -100, navBlockedTimer: 0,
  };
  const context = {
    THREE: { MathUtils: { clamp: (v, min, max) => Math.max(min, Math.min(max, v)) } },
    isPhysicallyInsideCity: () => false,
    overlapsStairArea: () => false, shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour: () => false, isCastleAttacker: () => false,
    isGroundPatrol: () => false, roadWaypoint: () => false,
    isNPCNavigationStepWalkable: () => true,
    getSmoothedNavigationDestination: (_npc, destination) => destination,
    getNPCSlopeAdjustedDestination: (_npc, destination) => destination,
    getNPCMovementSpeed: () => 2, getNPCGroundHeightAt: () => 0,
    isOnOutlyingCastleRamp: () => false, getNPCProximityAvoidance: () => null,
    canNPCMoveTo: () => true, clampCitizenInteriorMovement: () => {},
    updateNPCCollisionGridPosition: () => {}, getNPCMovementState: () => "moving",
    updateNPCStuckDetection: () => {},
    npcCollisionRadius: 0.3, npcObstaclePadding: 0, cityInteriorLimit: 25,
    worldHalfExtent: 300, npcLimit: 71.5, roadStep: {},
  };
  runInNewContext(`${gameFunction("npcCommutesOutsideCity")}\n${gameFunction("moveNPCTo")}\nthis.move = moveNPCTo;`, context);
  context.move(npc, -12, -100, 0.1);
  assert.ok(Math.abs(npc.z - -139.8) < 1e-8);
});

test("refugees retain their own speed when the spotted bandit changes", () => {
  const context = createRefugeContext();
  const { npc, game } = context;
  npc.speed = 0.6;
  game.updateCitizenRefuge(npc, { index: 9, speed: 1.1 }, true, 0.1);
  const firstFleeMultiplier = npc.fleeSpeedMultiplier;
  assert.equal(firstFleeMultiplier, chooseCivilianFleeMultiplier(0.5));
  assert.equal(npc.speed, 0.6);
  context.random = () => 0.9;
  game.updateCitizenRefuge(npc, null, false, 0.1);
  assert.equal(npc.speed, 0.6);
  game.updateCitizenRefuge(npc, { index: 10, speed: 0.9 }, true, 0.1);
  assert.equal(npc.speed, 0.6);
  assert.equal(npc.fleeSpeedMultiplier, firstFleeMultiplier);
  npc.refugeState = null;
  npc.aiState = "village-wander";
  game.updateCitizenRefuge(npc, { index: 10 }, true, 0.1);
  assert.equal(npc.fleeSpeedMultiplier, chooseCivilianFleeMultiplier(0.9));
});

test("citizens run at their individual speeds rather than the threat's speed", () => {
  const context = {
    npcMovementSpeedMultiplier: 1.3,
    getNPCSpeedMultiplier,
  };
  runInNewContext(`${gameFunction("getNPCMovementSpeed")}\nthis.speed = getNPCMovementSpeed;`, context);
  const citizen = { role: "civilian", aiState: "flee", speed: 0.5, fleeSpeedMultiplier: 2.2 };
  assert.equal(context.speed(citizen), 0.5 * 1.3 * 2.2);
  assert.equal(context.speed({ ...citizen, speed: 1.1 }), 1.1 * 1.3 * 2.2);
  citizen.aiState = "wander";
  assert.equal(context.speed(citizen), 0.5 * 1.3);
  assert.equal(context.speed({ ...citizen, role: "bandit", aiState: "flee" }), 0.5 * 1.3 * 1.75);
});

test("visible combat and damage validation recognize hostile bandits attacking citizens", () => {
  const context = { isBanditCitizenTarget, canAttackPlayer: () => false };
  runInNewContext([
    gameFunction("getNPCFaction"),
    gameFunction("isArmedNPC"),
    gameFunction("areOpposingFactions"),
    gameFunction("areArmedEnemies"),
    "this.enemies = areArmedEnemies;",
  ].join("\n"), context);
  const bandit = { role: "bandit", faction: "bandit", alive: true, weaponType: 0 };
  const citizen = { role: "civilian", faction: "civilian", alive: true, weaponType: -1 };
  assert.equal(context.enemies(bandit, citizen), true);
  assert.equal(context.enemies({ ...bandit, role: "soldier" }, citizen), false);
  assert.equal(context.enemies({ ...bandit, faction: "lord" }, citizen), false);
  assert.equal(context.enemies(bandit, { ...citizen, alive: false }), false);
});

test("a central bandit's pending citizen attack survives a competing defender target", () => {
  const citizen = { index: 2, role: "civilian", alive: true, x: 1, z: 0 };
  const defender = { index: 3, role: "soldier", alive: true, x: 2, z: 0 };
  const npc = {
    role: "bandit", faction: "bandit", x: 0, z: 0, attackTimer: 0.4,
    attackResolved: false, attackTargetIndex: 2, targetIndex: 3,
    navPath: [], moving: true,
  };
  const context = {
    isBanditCitizenTarget,
    getNPCCombatTarget: (index) => index === 2 ? citizen : defender,
    isPhysicallyInsideCity: (target) => Math.abs(target.x) < 28,
    canNPCFightTarget: () => true,
    isMeleeWallTarget: () => false,
    canSoldierEngageTarget: () => false,
  };
  runInNewContext([
    gameFunction("getPendingCentralCitizenAttackTarget"),
    gameFunction("getNearestVisibleCombatTarget"),
    gameFunction("engageNPC"),
    "this.engage = engageNPC; this.pending = getPendingCentralCitizenAttackTarget;",
  ].join("\n"), context);
  assert.equal(context.pending(npc), citizen);
  context.engage(npc, defender, 0.1);
  assert.equal(npc.targetIndex, citizen.index);
  assert.equal(npc.attackTargetIndex, citizen.index);
  assert.equal(npc.attackTimer, 0.4);
  assert.equal(npc.attackResolved, false);
  citizen.alive = false;
  assert.equal(context.pending(npc), null);
});

test("stuck citizen recovery starts a detour without changing position", () => {
  const npc = {
    role: "civilian", x: 4, z: 5, navPath: [{ x: 10, z: 5 }],
    navPathPending: true, navPathRequestId: 7,
  };
  const context = {
    npc,
    startNPCStuckDetour(candidate, x, z, isClear) {
      assert.equal(isClear(5, 6), true);
      candidate.stuckDetour = { x: 5, z: 6, goalX: x, goalZ: z };
      return true;
    },
    canNPCMoveTo: () => true,
    isNPCNavigationStepClear: () => true,
    resetNPCStuckTracking: () => {},
    findNearbyWalkableTeleportPoint: () => { throw new Error("citizen must not teleport"); },
  };
  runInNewContext(`${gameFunction("recoverStuckNPC")}\nthis.recover = recoverStuckNPC;`, context);
  context.recover(npc, 10, 5);
  assert.deepEqual([npc.x, npc.z], [4, 5]);
  assert.equal(npc.stuckDetour.goalX, 10);
  assert.equal(npc.navPathPending, false);
});

test("a threatened seated citizen can vacate the seat without relocating", () => {
  const npc = { index: 4, fireSeatIndex: 0, fireApproachTimer: 2, x: 3, z: 5 };
  const seat = { occupiedBy: 4 };
  const context = { fireSeatPoints: [seat] };
  runInNewContext(`${gameFunction("vacateFireSeat")}\nthis.vacate = vacateFireSeat;`, context);
  context.vacate(npc);
  assert.deepEqual([npc.x, npc.z], [3, 5]);
  assert.equal(npc.fireSeatIndex, -1);
  assert.equal(seat.occupiedBy, -1);
});

test("citizens outside the interior boundary are not snapped inward by movement", () => {
  const context = {
    cityInteriorLimit: 28,
    npcCommutesOutsideCity: () => false,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
  };
  runInNewContext(`${gameFunction("clampCitizenInteriorMovement")}\nthis.clamp = clampCitizenInteriorMovement;`, context);
  const citizen = { role: "civilian", x: 40.2, z: -35.2 };
  context.clamp(citizen, 40, -35);
  assert.deepEqual([citizen.x, citizen.z], [40, -35]);
  citizen.x = 39.8;
  citizen.z = -34.8;
  context.clamp(citizen, 40, -35);
  assert.deepEqual([citizen.x, citizen.z], [39.8, -34.8]);
  citizen.x = 29;
  citizen.z = -29;
  context.clamp(citizen, 27.9, -27.9);
  assert.deepEqual([citizen.x, citizen.z], [28, -28]);
});

test("guards can open for refugees when enemies are away from the gate", () => {
  const enemy = { index: 0, alive: true };
  const guard = {
    index: 1, alive: true, x: 0, z: 0, groundY: 0, aiState: "guard",
    patrolSquadId: -1, navPath: [],
  };
  const context = {
    npcCrowd: [enemy, guard], castleDefenderCache: [guard],
    gateOpeningPending: true, gateDestroyed: false,
    gateTargetOpenAmount: 0, gateCloserIndex: -1, gateControlZ: 0,
    centralCastleHostileNearby: true,
    centralGateBanditAttacking: false, villageRefugeWaitingAtGate: true,
    refugeGateOpeningServed: false, refugeGateOpeningRequested: false,
    refugeGateManualClosure: false,
    soldierPatrolSquads: [],
    isCastleAttacker: (npc) => npc === enemy,
    isCastleDefender: (npc) => npc === guard,
    isInsideCity: () => true,
    isPhysicallyInsideCity: () => true, getTerrainHeight: () => 0,
    setNPCThought() {}, syncOffscreenNPCWorld() {},
  };
  runInNewContext(`${gameFunction("findClosestGroundSoldierToGate")}\n${gameFunction("isRefugeGateOpeningBlocked")}\n${gameFunction("requestGateOpening")}\nthis.request = requestGateOpening;`, context);
  guard.role = "soldier";
  context.request();
  assert.equal(context.gateCloserIndex, 1);
  assert.equal(guard.aiState, "open-gate");

  context.gateCloserIndex = -1;
  guard.aiState = "guard";
  context.centralGateBanditAttacking = true;
  context.request();
  assert.equal(context.gateCloserIndex, -1);
});

test("visible castle guards sight distant refugees only within clear vision", () => {
  const refugee = { index: 2, alive: true, role: "civilian", refugeState: "flee", refugeCastleId: "central", x: 0, z: -45, groundY: 0 };
  const guard = { alive: true, role: "soldier", renderActive: true, x: 0, z: -29, groundY: 6 };
  const context = {
    npcCrowd: [guard, refugee], castleDefenderCache: [guard],
    isCastleDefender: () => true, isOnWall: () => true,
    isPhysicallyInsideCity: () => false,
    getNPCBaseVisionRange: () => 50, getNPCTargetVisionRange: (_guard, _target, range) => range,
    hasRangedLineOfSight: () => context.clear,
    clear: true,
  };
  runInNewContext(`${gameFunction("isCentralRefugeeOutside")}\n${gameFunction("findVisibleCentralRefugee")}\nthis.find = findVisibleCentralRefugee;`, context);
  assert.equal(context.find(), refugee);
  context.clear = false;
  assert.equal(context.find(), null);
  context.clear = true;
  guard.renderActive = false;
  assert.equal(context.find(), null);
});

test("opening duty selects the closest physically inside ground defender", () => {
  const outside = { index: 0, alive: true, role: "soldier", x: 0, z: -31, groundY: 0, enteredCity: true };
  const wall = { index: 1, alive: true, role: "soldier", x: 0, z: -29, groundY: 8 };
  const recruiter = { index: 2, alive: true, role: "soldier", profession: "recruiter", x: 0, z: -24, groundY: 0 };
  const nearest = { index: 3, alive: true, role: "soldier", x: 0, z: -22, groundY: 0 };
  const farther = { index: 4, alive: true, role: "soldier", x: 0, z: -10, groundY: 0 };
  const context = {
    npcCrowd: [outside, wall, recruiter, farther, nearest],
    gateControlZ: -25, isCastleDefender: () => true,
    getTerrainHeight: () => 0, isPhysicallyInsideCity: (npc) => npc.z > -30,
  };
  runInNewContext(`${gameFunction("findClosestGroundSoldierToGate")}\nthis.find = findClosestGroundSoldierToGate;`, context);
  assert.equal(context.find(), nearest);
});

test("refuge opening protects the gate for ten seconds and then permits a guard to close it", () => {
  const guard = {
    index: 0, alive: true, role: "soldier", renderActive: false,
    groundY: 0, x: 0, z: 0, aiState: "guard", patrolSquadId: -1, navPath: [],
  };
  const enemy = { index: 1, alive: true, x: 0, z: -35 };
  const context = {
    npcCrowd: [guard, enemy], gateCloserIndex: -1, gateOpeningPending: true,
    refugeGateOpeningRequested: false, refugeGateOpeningServed: false,
    refugeGateManualClosure: false,
    refugeGateProtectionRemaining: 0, gameStarted: true,
    gateDestroyed: false, gateTargetOpenAmount: 0, gateControlZ: 0,
    gateCloseDuration: 3.2, centralGateBanditAttacking: false,
    villageRefugeWaitingAtGate: true, centralCastleHostileNearby: true,
    soldierPatrolSquads: [], getTerrainHeight: () => 0,
    isCastleDefender: (npc) => npc === guard,
    isPhysicallyInsideCity: (npc) => npc === guard,
    isInsideCity: (npc) => npc === guard,
    isDepartingCentralExpedition: () => false,
    moveNPCTo() {}, setNPCThought() {}, syncOffscreenNPCWorld() {},
  };
  runInNewContext([
    gameFunction("findClosestGroundSoldierToGate"),
    gameFunction("isRefugeGateOpeningBlocked"),
    gameFunction("requestGateOpening"),
    gameFunction("requestGateClosure"),
    gameFunction("startRefugeGateProtection"),
    gameFunction("advanceRefugeGateProtection"),
    gameFunction("updateGateOpenDuty"),
    gameFunction("updateGateCloseDuty"),
    "this.open = requestGateOpening; this.close = requestGateClosure;",
    "this.openDuty = updateGateOpenDuty; this.closeDuty = updateGateCloseDuty;",
    "this.advance = advanceRefugeGateProtection;",
  ].join("\n"), context);
  context.open(true);
  assert.equal(context.gateCloserIndex, guard.index);
  context.openDuty(guard, 0.1);
  assert.equal(context.gateTargetOpenAmount, 1);
  assert.equal(context.refugeGateProtectionRemaining, 10);
  context.gameStarted = false;
  context.advance(20);
  assert.equal(context.refugeGateProtectionRemaining, 10);
  context.gameStarted = true;
  context.openDuty(guard, 4);
  assert.equal(context.gateCloserIndex, -1);
  context.advance(9.5);
  assert.equal(context.close(enemy), undefined);
  assert.equal(context.gateCloserIndex, -1);
  context.advance(0.5);
  assert.equal(context.close(enemy), true);
  assert.equal(guard.aiState, "close-gate");
  context.closeDuty(guard, 0.1);
  assert.equal(context.gateTargetOpenAmount, 0);
  context.gateCloserIndex = -1;
  context.gateOpeningPending = true;
  context.open(true);
  assert.equal(context.gateCloserIndex, -1);
  assert.equal(context.gateOpeningPending, false);
  context.centralCastleHostileNearby = false;
  guard.aiState = "guard";
  context.gateOpeningPending = true;
  context.open(true);
  assert.equal(context.gateCloserIndex, guard.index);
});

test("player can close during refuge protection without a pending guard reopening it", () => {
  const guard = { index: 0, alive: true, aiState: "open-gate", navPath: [] };
  const context = {
    npcCrowd: [guard], gateCloserIndex: 0, gateOpeningPending: true,
    refugeGateOpeningRequested: true, refugeGateOpeningServed: true,
    refugeGateManualClosure: false,
    refugeGateProtectionRemaining: 5,
    gateTargetOpenAmount: 1, gateDestroyed: false,
    villageRefugeWaitingAtGate: true, centralGateBanditAttacking: false,
    centralCastleHostileNearby: false,
    player: { position: { x: 0, y: 0, z: -30 } }, wallEdge: 30,
    centralGateInteractionRange: 7,
    centralGateInteractionGroundTolerance: 1.5,
    getTerrainHeight: () => 0,
    showToast() {}, findClosestGroundSoldierToGate: () => guard,
  };
  runInNewContext([
    gameFunction("cancelPendingGateOpening"), gameFunction("isRefugeGateOpeningBlocked"),
    gameFunction("requestGateOpening"),
    gameFunction("toggleGate"),
    "this.toggle = toggleGate; this.open = requestGateOpening;",
  ].join("\n"), context);
  context.toggle();
  assert.equal(context.gateTargetOpenAmount, 0);
  assert.equal(context.refugeGateManualClosure, true);
  assert.equal(context.gateOpeningPending, false);
  assert.equal(guard.aiState, "guard");
  context.gateOpeningPending = true;
  context.open(true);
  assert.equal(context.gateCloserIndex, -1);
  assert.equal(context.gateTargetOpenAmount, 0);
  assert.equal(context.gateOpeningPending, false);
});

test("player can operate the central gate near the ground but not from above it", () => {
  const toasts = [];
  const context = {
    player: { position: { x: 0, y: 0, z: -36 } },
    wallEdge: 30,
    centralGateInteractionRange: 7,
    centralGateInteractionGroundTolerance: 1.5,
    getTerrainHeight: () => 0,
    gateDestroyed: false,
    gateTargetOpenAmount: 0,
    refugeGateOpeningServed: false,
    refugeGateManualClosure: false,
    gateOpeningPending: false,
    showToast: (message) => toasts.push(message),
  };
  runInNewContext([
    gameFunction("isPlayerWithinCentralGateInteractionRange"),
    gameFunction("toggleGate"),
    "this.canUseGate = isPlayerWithinCentralGateInteractionRange; this.toggle = toggleGate;",
  ].join("\n"), context);

  assert.equal(context.canUseGate(), true);
  context.toggle();
  assert.equal(context.gateTargetOpenAmount, 1);

  context.player.position.y = 4.25;
  context.player.position.z = -30;
  assert.equal(context.canUseGate(), false);
  context.toggle();
  assert.equal(context.gateTargetOpenAmount, 1);

  context.player.position.y = 0;
  context.player.position.z = -37.1;
  assert.equal(context.canUseGate(), false);
  context.toggle();
  assert.equal(context.gateTargetOpenAmount, 1);
  assert.equal(toasts.at(-1), "靠近城門後按 E 才能操作。");
});

test("refugees wait when an untargeted hostile is attacking the central gate", () => {
  const enemy = {
    alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    targetCastleId: null, x: 0, z: -30.85,
  };
  const citizen = {
    alive: true, role: "civilian", refugeState: "flee",
    refugeCastleId: "central", x: 0, z: -34,
  };
  let requests = 0;
  const context = {
    npcCrowd: [enemy, citizen], banditCamps: [], castleOwner: "lord",
    hasCentralRefugeDanger: () => false, villageWorkPoints: [], wallEdge: 30,
    nomadInvasionSchedule: { batches: [] }, gameStarted: false,
    areAlliedFactions: (a, b) => a === b,
    villageRefugeThreatScanElapsed: 0, villageRaidActive: false,
    villageRefugeWaitingAtGate: false, centralGateBanditAttacking: false,
    refugeGateOpeningServed: false, refugeGateManualClosure: false,
    centralCastleHostileNearby: true,
    isRefugeGateOpeningBlocked: () => false,
    elapsed: 10, centralGateAttackUntil: 0,
    villageRefugeSightedIndex: -1,
    gateDestroyed: false, gateTargetOpenAmount: 0, gateOpeningPending: false,
    gateCloserIndex: -1, gateHalfWidth: 5, gateFaceZ: -30, gateUnit: 1,
    gateDoorDepth: 1, gateLeafWidth: 5, gateAttackColumnCount: 10,
    gateAttackRankSpacing: 0.9,
    updateCastleThreatStates() {},
    isArmedNPC: (npc) => npc.alive && npc.role === "bandit",
    getNPCFaction: (npc) => npc.faction,
    isInsideCity: () => false, isPhysicallyInsideCity: () => false,
    isCentralRefugeeOutside: (npc) => npc === citizen,
    findVisibleCentralRefugee: () => null,
    cancelPendingGateOpening() {},
    requestGateOpening: () => { requests += 1; },
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
  };
  runInNewContext(`${gameFunction("updateVillageRefugeWorldState")}\nthis.update = updateVillageRefugeWorldState;`, context);
  context.update(0.25);
  assert.equal(context.centralGateBanditAttacking, true);
  assert.equal(requests, 0);
  enemy.attackingClosedGate = true;
  enemy.z = -65;
  context.update(0.25);
  assert.equal(context.centralGateBanditAttacking, false);
  assert.equal(requests, 1);
});

test("a sighted distant refugee keeps the opening request until reaching safety", () => {
  const citizen = { index: 0, alive: true, role: "civilian", refugeState: "flee", refugeCastleId: "central", x: 0, z: -65 };
  const context = {
    npcCrowd: [citizen], villageRefugeThreatScanElapsed: 0, villageRefugeSightedIndex: -1,
    hasCentralRefugeDanger: () => false, villageWorkPoints: [], wallEdge: 30,
    getNPCFaction: (npc) => npc.faction,
    nomadInvasionSchedule: { batches: [] }, gameStarted: false,
    areAlliedFactions: (a, b) => a === b, castleOwner: "lord",
    villageRefugeWaitingAtGate: false, centralGateBanditAttacking: false,
    refugeGateOpeningServed: false, refugeGateManualClosure: false,
    centralCastleHostileNearby: true,
    isRefugeGateOpeningBlocked: () => false,
    elapsed: 10, centralGateAttackUntil: 0,
    villageRaidActive: false, banditCamps: [], gateDestroyed: false,
    gateFaceZ: -30, gateHalfWidth: 3, gateUnit: 1, gateDoorDepth: 1,
    gateAttackColumnCount: 3, gateAttackRankSpacing: 1, gateLeafWidth: 2,
    gateTargetOpenAmount: 0, gateOpeningPending: false, gateCloserIndex: -1,
    updateCastleThreatStates: () => {}, isArmedNPC: () => false,
    isCentralRefugeeOutside: (npc) => npc === citizen && npc.refugeState === "flee",
    findVisibleCentralRefugee: () => context.visible ? citizen : null,
    requestGateOpening: () => { context.requests += 1; },
    cancelPendingGateOpening: () => { context.gateOpeningPending = false; },
    visible: true, requests: 0,
  };
  runInNewContext(`${gameFunction("updateVillageRefugeWorldState")}\nthis.update = updateVillageRefugeWorldState;`, context);
  context.update(0.25);
  assert.equal(context.villageRefugeWaitingAtGate, true);
  assert.equal(context.requests, 1);
  context.visible = false;
  context.update(0.25);
  assert.equal(context.villageRefugeWaitingAtGate, true);
  context.centralGateAttackUntil = 10.75;
  const requestsBeforeHit = context.requests;
  context.update(0.25);
  assert.equal(context.gateOpeningPending, false);
  assert.equal(context.requests, requestsBeforeHit);
  context.elapsed = 11;
  context.update(0.25);
  assert.equal(context.requests, requestsBeforeHit + 1);
  citizen.refugeState = "shelter";
  context.update(0.25);
  assert.equal(context.villageRefugeWaitingAtGate, false);
});

test("a real gate hit immediately cancels opening and briefly prevents reassignment", () => {
  const context = {
    gateDestroyed: false, gateOpeningPending: true, elapsed: 10,
    centralGateAttackUntil: 0, centralGateBanditAttacking: false,
    gateAttackAlertTimer: 0, gateAlertDuration: 8, gateHealth: 100,
    gateHitSide: 0, gateHitAnimationTimer: 0, gateHitAnimationDuration: 1,
    cancelPendingGateOpening() { context.gateOpeningPending = false; },
  };
  runInNewContext(`${gameFunction("damageGate")}\nthis.hit = damageGate;`, context);
  context.hit(10);
  assert.equal(context.centralGateBanditAttacking, true);
  assert.equal(context.gateOpeningPending, false);
  assert.equal(context.centralGateAttackUntil, 10.75);
});

test("shelter stays active during raids or nearby bandits and uses a 15-second safe buffer", () => {
  const context = createRefugeContext();
  const { npc, game } = context;
  npc.x = 0;
  npc.z = -10;
  npc.refugeState = "shelter";
  npc.aiState = "shelter";
  npc.refugeSafeTimer = 12;

  context.villageRaidActive = true;
  game.updateCitizenRefuge(npc, null, false, 1);
  assert.equal(npc.refugeSafeTimer, 0);

  context.villageRaidActive = false;
  npc.refugeBanditNearby = true;
  game.updateCitizenRefuge(npc, null, false, 1);
  assert.equal(npc.refugeSafeTimer, 0);

  npc.refugeBanditNearby = false;
  npc.refugeSafeTimer = 10;
  game.updateCitizenRefuge(npc, { index: 9 }, true, 1);
  assert.equal(npc.refugeSafeTimer, 0);
  assert.equal(npc.refugeState, "shelter");

  game.updateCitizenRefuge(npc, null, false, 14.9);
  assert.equal(npc.refugeState, "shelter");
  assert.equal(npc.aiState, "castle-wander");
  context.gateTargetOpenAmount = 1;
  context.gateOpenAmount = 1;
  game.updateCitizenRefuge(npc, null, false, 0.2);
  assert.equal(npc.refugeState, null);
  assert.equal(npc.refugeSafeTimer, 0);
  assert.equal(npc.fleeTargetIndex, -1);
  assert.equal(npc.aiState, "travel-village");
  assert.equal(context.calls.some(([type]) => type === "commute"), true);
});

test("central castle battle prevents sheltered residents from returning to the village", () => {
  const context = createRefugeContext();
  const { npc, game } = context;
  npc.x = 0;
  npc.z = -10;
  npc.refugeState = "shelter";
  npc.aiState = "castle-wander";
  npc.refugeSafeTimer = 14.9;
  context.gateTargetOpenAmount = 1;
  context.gateOpenAmount = 1;
  context.centralCastleBattleActive = true;

  game.updateCitizenRefuge(npc, null, false, 1);

  assert.equal(npc.refugeState, "shelter");
  assert.equal(npc.refugeSafeTimer, 0);
  assert.equal(npc.aiState, "castle-wander");
  assert.equal(context.calls.some(([type]) => type === "commute"), false);
});

test("offscreen refuge protocol carries exact gate, village, occupation, and run-speed data", () => {
  const context = createRefugeContext();
  const gate = context.game.getNPCRefugeGate(context.npc);
  assert.equal(gate.outsideX, 2.9);
  assert.ok(Math.abs(gate.outsideZ + 36.7) < 1e-9);
  assert.equal(gate.insideX, 2.9);
  assert.equal(gate.insideZ, -25);
  assert.ok(Math.abs(gate.insideHalfExtent - 27.9) < 1e-9);
  assert.ok(Math.abs(gate.threatRange - 22.4) < 1e-9);
  assert.equal(context.game.npcCommutesOutsideCity({
    role: "civilian",
    profession: "citizen",
    refugeState: "flee",
    aiState: "flee",
  }), true);
  assert.equal(context.game.getNPCVillageReturn({
    role: "civilian",
    profession: "artisan",
    villageWorkPointIndex: 0,
  }), null);
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.game.getNPCVillageReturn({
      role: "civilian",
      profession: "citizen",
      villageWorkPointIndex: 0,
    }))),
    {
      entry: { x: -8, z: -160 },
      home: { x: -12, z: -160 },
      road: { x: 0, z: -144 },
      gateAlignmentZ: -31.25,
      gateFaceZ: -32.9,
      gateHalfWidth: 5,
    },
  );

  assert.match(source, /fleeSpeedMultiplier:\s*npc\.fleeSpeedMultiplier/);
  assert.match(source, /villageGateClosed:\s*!gateDestroyed &&\s*\(gateTargetOpenAmount <= 0\.5 \|\| gateOpenAmount < 0\.95\)/);
  assert.match(source, /villageReturn:\s*getNPCVillageReturn\(npc\)/);
  assert.match(source, /refugeGate:\s*getNPCRefugeGate\(npc\)/);
  assert.match(source, /villageRaidActive,\s*centralCastleBattleActive:\s*isCentralCastleBattleActive\(\),\s*villageWorkPoints:\s*villageWorkPointsForOffscreen/);
  assert.match(source, /occupationGarrison:\s*npc\.occupationGarrison === true/);
  assert.match(source, /const activeVillageCampOrder =\s*Number\.isInteger\(npc\.banditCampId\) &&\s*\["village-raid", "return"\]\.includes\(npc\.banditCampMode\)/);
  assert.match(source, /state\.centralPostCombatSiege &&\s*!activeVillageCampOrder/);
  assert.match(source, /activeVillageCampOrder &&\s*\(key === "centralPostCombatPending" \|\| key === "centralPostCombatOrder"\)/);
});
