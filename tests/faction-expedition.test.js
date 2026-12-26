import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { getCentralGateApproachWaypoint, hasCrossedCentralGate } from "../src/core/central-gate-approach.js";
import { getNPCMaxHealth } from "../src/core/combat-stats.js";
import {
  FACTION_EXPEDITION_POLICY,
  chooseFactionExpeditionRoute,
  chooseFactionExpeditionTarget,
  countAliveFactionExpeditions,
  getInitialFactionExpeditionCount,
  getNextFactionExpeditionDelay,
} from "../src/entities/faction-expedition.js";

test("faction expedition target never selects a same-faction castle", () => {
  const castles = [
    { id: "a", faction: "lord" },
    { id: "b", faction: "nomad" },
    { id: "c", faction: "lord" },
  ];
  for (const roll of [0, 0.5, 0.999]) {
    const target = chooseFactionExpeditionTarget(castles, "lord", () => roll);
    assert.equal(target.faction, "nomad");
  }
  assert.equal(chooseFactionExpeditionTarget(castles.slice(0, 1), "lord", () => 0), null);
});

test("faction expedition policy uses the requested ranges", () => {
  assert.equal(FACTION_EXPEDITION_POLICY.initialDelaySeconds, 60);
  assert.equal(getInitialFactionExpeditionCount(0), 6);
  assert.equal(getInitialFactionExpeditionCount(0.999999), 12);
  assert.equal(getNextFactionExpeditionDelay(0), 180);
  assert.equal(getNextFactionExpeditionDelay(0.5), 390);
  assert.equal(getNextFactionExpeditionDelay(1), 600);
});

test("faction expeditions always target a hostile castle", () => {
  const castles = [
    { id: "home", faction: "lord" },
    { id: "ally", faction: "lord" },
    { id: "enemy", faction: "bandit" },
  ];
  const values = [0.99, 0.1];
  const route = chooseFactionExpeditionRoute(
    castles,
    "lord",
    () => values.shift(),
  );
  assert.equal(route.source.id, "ally");
  assert.equal(route.target.id, "enemy");
});

test("faction expedition cap counts living expedition units only", () => {
  const units = [
    { faction: "lord", alive: true, factionExpedition: true },
    { faction: "lord", alive: false, factionExpedition: true },
    { faction: "lord", alive: true, factionExpedition: false },
  ];
  assert.equal(countAliveFactionExpeditions(units, "lord"), 1);
  assert.equal(FACTION_EXPEDITION_POLICY.maximumAlive, 30);
});

test("manual expeditions do not consume automatic expedition slots", () => {
  const units = [
    { faction: "frostwolf-clan", alive: true, factionExpedition: true },
    {
      faction: "frostwolf-clan",
      alive: true,
      factionExpedition: true,
      manualSpawnKind: "frostwolf",
    },
  ];
  assert.equal(countAliveFactionExpeditions(units, "frostwolf-clan"), 1);
});

test("dead expeditions and former expeditions serving as garrison free slots", () => {
  const units = Array.from({ length: 30 }, () => ({
    faction: "frostwolf-clan",
    alive: true,
    factionExpedition: true,
    occupationGarrison: false,
  }));
  assert.equal(countAliveFactionExpeditions(units, "frostwolf-clan"), 30);
  units[0].alive = false;
  units[1].occupationGarrison = true;
  assert.equal(countAliveFactionExpeditions(units, "frostwolf-clan"), 28);
});

test("source selection avoids closed allied gates without excluding closed enemy targets", () => {
  const castles = [
    { id: "closed-home", faction: "lord", open: false },
    { id: "open-home", faction: "lord", open: true },
    { id: "closed-enemy", faction: "bandit", open: false },
  ];
  const route = chooseFactionExpeditionRoute(castles, "lord", () => 0, (c) => c.open);
  assert.equal(route.source.id, "open-home");
  assert.equal(route.target.id, "closed-enemy");
  castles[1].open = false;
  assert.equal(chooseFactionExpeditionRoute(castles, "lord", () => 0, (c) => c.open), null);
});

const mainSource = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);

function readMainFunction(start, next) {
  return mainSource.slice(
    mainSource.indexOf(`function ${start}(`),
    mainSource.indexOf(`function ${next}(`),
  );
}

test("field attacks synchronize only within the expedition batch", () => {
  const code = [
    readMainFunction("isFactionExpeditionFieldMember", "isFactionExpeditionGroundTarget"),
    readMainFunction("isFactionExpeditionGroundTarget", "getFactionExpeditionGroupTarget"),
    readMainFunction("getFactionExpeditionGroupTarget", "issueFactionExpeditionGroupAttackOrder"),
    readMainFunction("activateFactionExpeditionGroupTarget", "issueFactionExpeditionGroupAttackOrder"),
    readMainFunction("issueFactionExpeditionGroupAttackOrder", "updateVisibleFactionExpedition"),
  ].join("\n");
  const target = {
    index: 90, generation: 3, alive: true, role: "soldier",
    faction: "lord", groundY: 0,
  };
  const members = [
    {
      index: 1, generation: 0, alive: true, factionExpedition: true,
      factionExpeditionBatchId: 12, factionDeparted: true,
      renderActive: true, targetCastleId: "enemy", navPath: [],
    },
    {
      index: 2, generation: 1, alive: true, factionExpedition: true,
      factionExpeditionBatchId: 12, factionDeparted: true,
      renderActive: false, navPath: [],
    },
    {
      index: 3, alive: true, factionExpedition: true,
      factionExpeditionBatchId: 13, factionDeparted: true,
      renderActive: true, navPath: [],
    },
  ];
  const workerMessages = [];
  const pending = new Map([
    ["source", {
      batchId: 12, faction: "frost", remaining: 2, route: {},
    }],
  ]);
  const context = {
    npcCrowd: members,
    pendingCastleExpeditionBatches: pending,
    npcOffscreenWorker: {
      postMessage: (message) => workerMessages.push(message),
    },
    getNPCCombatTarget: (index) => index === target.index ? target : null,
    getInsideOutlyingCastleIds: () => [],
    isPhysicallyInsideAnyOutlyingCastle: () => false,
    isPhysicallyInsideCity: () => false,
    isOnWall: () => false,
    areArmedEnemies: () => true,
    canNPCFightTarget: () => true,
  };
  const issueOrder = runInNewContext(
    `${code}\nissueFactionExpeditionGroupAttackOrder`,
    context,
  );

  assert.equal(issueOrder(members[0], target), true);
  assert.equal(members[0].targetIndex, target.index);
  assert.equal(members[1].factionExpeditionGroupTargetIndex, target.index);
  assert.equal(members[2].factionExpeditionGroupTargetIndex, undefined);
  assert.equal(workerMessages[0].states.length, 1);
  assert.equal(workerMessages[0].states[0].index, 2);
  assert.equal(
    pending.get("source").groupAttackOrder.targetIndex,
    target.index,
  );
  assert.equal(
    pending.get("source").groupAttackOrder.targetGeneration,
    target.generation,
  );
});

test("guard-bound expeditions engage visible enemies and resume duty when they die", () => {
  const code = [
    readMainFunction("engageVisibleGuardDutyEnemy", "updateVisibleFactionExpedition"),
    readMainFunction("updateVisibleFactionExpedition", "moveNPCTo"),
  ].join("\n");
  for (const sourceCastleId of ["central", "outer"]) {
    const enemy = { index: 2, alive: true };
    const npc = {
      index: 1, alive: true, renderActive: true, factionExpedition: true,
      factionDeparted: false, sourceCastleId, aiState: "move-to-gate-guard",
      aiDecisionTimer: 0, targetIndex: -1, navPath: [{ x: 1, z: 1 }],
    };
    const castle = { x: 0, z: 0, rotationCosine: 1, rotationSine: 0 };
    let attacks = 0;
    let moves = 0;
    const context = {
      npc, npcCrowd: [null, npc, enemy],
      hasCrossedCentralGate, gateFaceZ: -30, gateDoorInset: 0.5,
      tryAssignPostCombatCentralSiege() {}, retargetExpeditionCrossingCentral() {},
      isExpeditionSourceGateOpen: () => false,
      findVisibleArmedEnemy: () => enemy.alive ? enemy : null,
      canNPCFightTarget: () => true,
      engageNPC: () => { attacks += 1; },
      findNearestInteriorCentralAttacker: () => null,
      findNearestInteriorOutlyingAttacker: () => null,
      outlyingCastlesById: new Map([["outer", castle]]),
      isPhysicallyInsideOutlyingCastle: () => true,
      getGateGuardPosition: () => ({ x: 0, z: 5 }),
      moveNPCTo: () => { moves += 1; return 5; },
    };
    const update = runInNewContext(`${code}\nupdateVisibleFactionExpedition`, context);
    update(npc, 0.5);
    assert.equal(attacks, 1, sourceCastleId);
    assert.equal(npc.targetIndex, 2, sourceCastleId);
    assert.equal(npc.aiState, "engage", sourceCastleId);
    enemy.alive = false;
    update(npc, 0.5);
    assert.equal(npc.targetIndex, -1, sourceCastleId);
    assert.equal(npc.combatActive, false, sourceCastleId);
    assert.equal(npc.aiState, "move-to-gate-guard", sourceCastleId);
    assert.equal(moves, 1, sourceCastleId);
  }
});

test("central expedition wake does not replace active combat with guard pose", () => {
  const code = readMainFunction("updateCentralExpeditionGuardPose", "isInteriorGroundGateGuard");
  const npc = {
    factionExpedition: true, sourceCastleId: "central", factionDeparted: false,
    combatActive: true, targetIndex: 2, aiState: "engage",
  };
  const context = {
    npc, getNPCCombatTarget: () => ({ alive: true }),
    hasCrossedCentralGate, gateFaceZ: -30, gateDoorInset: 0.5,
  };
  assert.equal(runInNewContext(`${code}\nupdateCentralExpeditionGuardPose(npc);`, context), false);
  assert.equal(npc.aiState, "engage");
});

test("visible central expeditions face the gate while guarding the hall", () => {
  const code = [
    readMainFunction("engageVisibleGuardDutyEnemy", "updateVisibleFactionExpedition"),
    readMainFunction("updateVisibleFactionExpedition", "moveNPCTo"),
    readMainFunction("updateCentralExpeditionGuardPose", "isInteriorGroundGateGuard"),
  ].join("\n");
  const npc = {
    index: 1, x: 3, z: 5, alive: true, renderActive: true,
    factionExpedition: true, factionDeparted: false, sourceCastleId: "central",
    aiState: "move-to-gate-guard", aiDecisionTimer: 1, targetIndex: -1,
    navPath: [], navPathPending: false, navPathRequestId: -1,
    combatActive: false,
  };
  const context = {
    npc, npcCrowd: [null, npc], hasCrossedCentralGate,
    gateFaceZ: -30, gateDoorInset: 0.5,
    tryAssignPostCombatCentralSiege() {},
    retargetExpeditionCrossingCentral() {},
    isExpeditionSourceGateOpen: () => false,
    findNearestInteriorCentralAttacker: () => null,
    getGateGuardPosition: () => ({ x: 3, z: 5 }),
    moveNPCTo: () => 0,
    getNPCCombatTarget: () => null,
  };
  runInNewContext(`${code}\nupdateVisibleFactionExpedition(npc, 0.5);`, context);
  assert.equal(npc.aiState, "gate-guard");
  assert.equal(npc.heading, Math.atan2(3, 35));
});

test("visible outlying expeditions face their source gate while guarding", () => {
  const code = [
    readMainFunction("engageVisibleGuardDutyEnemy", "updateVisibleFactionExpedition"),
    readMainFunction("updateVisibleFactionExpedition", "moveNPCTo"),
    readMainFunction("updateOutlyingExpeditionGuardPose", "isInteriorGroundGateGuard"),
  ].join("\n");
  const castle = {
    id: "outer", x: 100, z: 200, wallHalfExtent: 10,
    rotationCosine: 1, rotationSine: 0,
  };
  const npc = {
    index: 1, x: 97, z: 206.5, alive: true, renderActive: true,
    factionExpedition: true, factionDeparted: false, sourceCastleId: "outer",
    aiState: "move-to-gate-guard", aiDecisionTimer: 1, targetIndex: -1,
    navPath: [], navPathPending: false, navPathRequestId: -1,
    combatActive: false,
  };
  const context = {
    npc, npcCrowd: [null, npc], hasCrossedCentralGate,
    gateFaceZ: -30, gateDoorInset: 0.5,
    tryAssignPostCombatCentralSiege() {},
    retargetExpeditionCrossingCentral() {},
    isExpeditionSourceGateOpen: () => false,
    findNearestInteriorOutlyingAttacker: () => null,
    isPhysicallyInsideOutlyingCastle: () => true,
    outlyingCastlesById: new Map([["outer", castle]]),
    moveNPCTo: () => 0,
    getNPCCombatTarget: () => null,
  };
  runInNewContext(`${code}\nupdateVisibleFactionExpedition(npc, 0.5);`, context);
  assert.equal(npc.aiState, "gate-guard");
  assert.equal(npc.heading, Math.atan2(-3, 18.55));
});

test("central expeditions outside the gate continue departure when it closes", () => {
  const code = [
    readMainFunction("engageVisibleGuardDutyEnemy", "updateVisibleFactionExpedition"),
    readMainFunction("updateVisibleFactionExpedition", "moveNPCTo"),
  ].join("\n");
  for (const [z, expectedZ, expectedState] of [
    [-29.4, -20, "move-to-gate-guard"],
    [-29.6, -40, "depart-castle"],
  ]) {
    const npc = {
      index: 1, x: 0, z, alive: true, renderActive: true,
      factionExpedition: true, factionDeparted: false,
      sourceCastleId: "central", targetCastleId: "outer",
      aiState: "depart-castle", aiDecisionTimer: 0, targetIndex: -1,
      navPath: [], enteredCity: false,
    };
    const moves = [];
    const context = {
      npc, npcCrowd: [null, npc], hasCrossedCentralGate,
      gateFaceZ: -30, gateDoorInset: 0.5,
      tryAssignPostCombatCentralSiege() {}, retargetExpeditionCrossingCentral() {},
      isExpeditionSourceGateOpen: () => false,
      findVisibleArmedEnemy: () => null,
      findNearestInteriorCentralAttacker: () => null,
      getGateGuardPosition: () => ({ x: 0, z: -20 }),
      outlyingCastlesById: new Map(),
      getExpeditionSourceExitTarget: () => ({ x: 0, z: -40 }),
      moveNPCTo: (_npc, x, targetZ) => { moves.push({ x, z: targetZ }); return 5; },
    };
    runInNewContext(`${code}\nupdateVisibleFactionExpedition(npc, 0.5);`, context);
    assert.equal(npc.aiState, expectedState);
    assert.equal(moves[0].z, expectedZ);
  }
});

test("outlying expedition combat does not accumulate time for post-combat siege movement", () => {
  const source = mainSource.replace(/\r\n/g, "\n");
  const start = source.indexOf("    npc.brainDelta = (npc.brainDelta || 0) + delta;");
  const end = source.indexOf(
    "\n    if (\n      npc.factionExpedition &&\n      npc.targetCastleId === \"central\"",
    start,
  );
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = {
    npc: { brainDelta: 0, factionExpedition: true, targetCastleId: "outer", targetIndex: 2, x: 0 },
    delta: 1 / 60,
    index: 0,
    npcBrainFrame: 0,
    expeditionHandled: true,
    updateNPCAttackProgress() {},
    updateVisiblePlayerCombat: () => false,
    updateVisibleFactionExpedition: () => context.expeditionHandled,
    applyNPCSeparation() {},
    updateNPCBrain: (npc, elapsed) => { calls.push(elapsed); npc.x += 2 * elapsed; },
    castleExteriorAssaultTest: { recordBrainUpdate() {} },
    performance: { now: () => 0 },
    PLAYER_COMBATANT_INDEX: -2,
  };
  const update = runInNewContext(
    `(function () { ${source.slice(start, end)} })`,
    context,
  );
  for (let frame = 0; frame < 300; frame += 1) {
    context.npcBrainFrame += 1;
    update();
  }
  context.expeditionHandled = false;
  for (let frame = 0; frame < 2; frame += 1) {
    context.npcBrainFrame += 1;
    update();
  }
  assert.equal(calls.length, 1);
  assert.ok(calls[0] <= 2 / 60 + 1e-10);
  assert.ok(context.npc.x <= 4 / 60 + 1e-10);
});

test("central attackers select an exterior side before reaching the walls", () => {
  const result = { x: 0, z: 0 };
  const waypoint = (x, z, index = 0) => {
    getCentralGateApproachWaypoint(x, z, index, 30, 7.576, 0, -22, result);
    return [result.x, result.z];
  };
  assert.deepEqual(waypoint(-200, 200), [-38, -38]);
  assert.deepEqual(waypoint(200, 200), [38, -38]);
  assert.deepEqual(waypoint(0, 200), [38, 38]);
  assert.deepEqual(waypoint(0, 200, 1), [-38, 38]);
  assert.deepEqual(waypoint(38, 38), [38, -38]);
  assert.deepEqual(waypoint(38, -38), [0, -38]);
  assert.deepEqual(waypoint(10, -35), [0, -38]);
  assert.deepEqual(waypoint(0, -38), [0, -22]);
});

test("central assault approaches both sides for closed, open and destroyed gates", () => {
  const code = [
    readMainFunction("getCentralGateApproachTarget", "findFactionExpeditionSpawnPosition"),
    readMainFunction("getCentralGateResumePosition", "isInCentralGateApproachArea"),
    readMainFunction("updateCentralFactionExpeditionAssault", "isDepartingCentralExpedition"),
  ].join("\n");
  for (const gate of ["closed", "open", "destroyed"]) {
    for (const side of [-1, 1]) {
      const moves = [];
      const context = {
        getCentralGateApproachWaypoint,
        centralGateApproachWaypoint: { x: 0, z: 0 },
        centralGateResumeTarget: { x: 0, z: 0 },
        centralGateEntryTarget: { x: 0, z: -22 },
        wallEdge: 30,
        gateLeafWidth: 3.576,
        gateZ: -30,
        gateFaceZ: -30,
        gateDestroyed: gate === "destroyed",
        gateOpenAmount: gate === "closed" ? 0 : 1,
        gateTargetOpenAmount: gate === "closed" ? 0 : 1,
        elapsed: 10,
        npcCrowd: [],
        isFactionExpeditionAttackingCentral: () => true,
        isPhysicallyInsideCity: () => false,
        isInCentralGateApproachArea: () => false,
        isCombatantAttackingGate: () => false,
        findVisibleArmedEnemy: () => null,
        getGateAttackPosition: () => ({ gateExteriorZ: -30, targetX: 1, targetZ: -31 }),
        moveNPCTo: (...args) => moves.push(args),
        THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
      };
      const npc = {
        x: side * 200, z: 200, index: 1, targetCastleId: "central",
        enteredCity: false, targetIndex: -1, factionAttackReadyAt: 0,
        navPath: [{ x: 25, z: 25 }], navRetryTimer: 0.4,
      };
      context.npc = npc;
      runInNewContext(`${code}\nupdateCentralFactionExpeditionAssault(npc, 0.016);`, context);
      assert.equal(moves.length, 1, gate);
      assert.deepEqual(moves[0].slice(1, 3), [side * 38, -38], gate);
      assert.equal(moves[0][5], true, gate);
      assert.equal(npc.navPath.length, 1, gate);
      assert.equal(npc.navRetryTimer, 0.4, gate);
    }
  }
});

test("central attacker brain keeps its path while routing around every gate state", () => {
  const condition = mainSource.indexOf(
    "    isCastleAttacker(npc) &&",
    mainSource.indexOf("function updateNPCBrain("),
  );
  const start = mainSource.lastIndexOf("  if (", condition);
  const end = mainSource.indexOf("  if (updateCentralFactionExpeditionAssault(npc, delta))", start);
  assert.ok(start >= 0 && end > start);
  const code = [
    readMainFunction("getCentralGateApproachTarget", "findFactionExpeditionSpawnPosition"),
    readMainFunction("getCentralGateResumePosition", "isInCentralGateApproachArea"),
    `function updateAttacker(npc, delta) {\n${mainSource.slice(start, end)}\n}`,
  ].join("\n");
  for (const gate of ["closed", "open", "destroyed"]) {
    const moves = [];
    const context = {
      getCentralGateApproachWaypoint,
      centralGateApproachWaypoint: { x: 0, z: 0 },
      centralGateResumeTarget: { x: 0, z: 0 },
      centralGateEntryTarget: { x: 0, z: -22 },
      wallEdge: 30,
      gateLeafWidth: 3.576,
      gateZ: -30,
      gateDestroyed: gate === "destroyed",
      gateOpenAmount: gate === "closed" ? 0 : 1,
      gateTargetOpenAmount: gate === "closed" ? 0 : 1,
      hasExteriorDefender: false,
      validRetainedExteriorDefender: null,
      isCastleAttacker: () => true,
      isPhysicallyInsideCity: () => false,
      isInCentralGateApproachArea: () => false,
      findVisibleArmedEnemy: () => null,
      getGateAttackPosition: () => ({ gateExteriorZ: -30, targetX: 1, targetZ: -31 }),
      moveNPCTo: (...args) => moves.push(args),
    };
    const npc = {
      x: -200, z: 200, index: 1, targetCastleId: "central",
      enteredCity: false, targetIndex: -1,
      navPath: [{ x: -40, z: 0 }], navRetryTimer: 0.4,
    };
    context.npc = npc;
    runInNewContext(`${code}\nupdateAttacker(npc, 0.016);`, context);
    assert.deepEqual(moves[0].slice(1, 3), [-38, -38], gate);
    assert.equal(moves[0][5], true, gate);
    assert.equal(npc.navPath.length, 1, gate);
    assert.equal(npc.navRetryTimer, 0.4, gate);
  }
});

test("visible siege attackers retain paths to unchanged combat targets inside and outside castles", () => {
  const start = mainSource.indexOf("function updateVisibleFactionExpedition(");
  const condition = mainSource.indexOf("npc.targetIndex >= 0 &&", start);
  const branchStart = mainSource.lastIndexOf("  if (", condition);
  const branchEnd = mainSource.indexOf("  if (npc.targetIndex >= 0)", condition);
  assert.ok(start >= 0 && condition > start && branchEnd > branchStart);
  const code = `function updateCombat(npc, retainedCombatTarget, delta) {
    ${mainSource.slice(branchStart, branchEnd)}
  }`;
  for (const targetCastleId of ["central", "outer-target"]) {
    for (const enteredCity of [false, true]) {
      const target = { index: 4, alive: true, x: 8, z: 2 };
      const npc = {
        targetCastleId, enteredCity, targetIndex: 4,
        aiState: "engage", navTargetX: 8, navTargetZ: 2,
        navPath: [{ x: 1, z: 1 }], navRetryTimer: 0.3,
      };
      let engagements = 0;
      const context = {
        npc, target, areOpposingFactions: () => true,
        canNPCFightTarget: () => true,
        engageNPC: () => { engagements += 1; },
      };
      runInNewContext(`${code}\nupdateCombat(npc, target, 0.5);`, context);
      assert.equal(npc.navPath.length, 1);
      assert.equal(npc.navRetryTimer, 0.3);
      target.x = 9;
      runInNewContext("updateCombat(npc, target, 0.5);", context);
      assert.equal(npc.navPath.length, 0);
      assert.equal(npc.navRetryTimer, 0);
      assert.equal(engagements, 2);
    }
  }
});

test("destroyed central gate permits expeditions to depart", () => {
  const code = readMainFunction("isExpeditionSourceGateOpen", "getExpeditionSourceBypassTarget");
  const context = {
    gateDestroyed: true,
    gateTargetOpenAmount: 0,
    outlyingCastlesById: new Map(),
  };
  assert.equal(runInNewContext(`${code}\nisExpeditionSourceGateOpen("central");`, context), true);
  context.gateDestroyed = false;
  assert.equal(runInNewContext(`${code}\nisExpeditionSourceGateOpen("central");`, context), false);
  context.gateTargetOpenAmount = 1;
  assert.equal(runInNewContext(`${code}\nisExpeditionSourceGateOpen("central");`, context), true);
});

test("central expedition timer resumes only when the gate is open or destroyed", () => {
  const code = readMainFunction("isCentralExpeditionGateOpen", "getExpeditionSourceBypassTarget");
  const context = { gateDestroyed: false, gateTargetOpenAmount: 1, gateOpenAmount: 0 };
  const isOpen = runInNewContext(`${code}\nisCentralExpeditionGateOpen`, context);
  assert.equal(isOpen(), false);
  context.gateOpenAmount = 0.95;
  assert.equal(isOpen(), true);
  context.gateTargetOpenAmount = 0;
  assert.equal(isOpen(), false);
  context.gateDestroyed = true;
  assert.equal(isOpen(), true);
});

test("initialization schedules the first expedition batch after one minute for every castle", () => {
  const code = readMainFunction("initializeFactionExpeditions", "processFactionExpeditionInitialization");
  const castles = [
    { id: "central", faction: "lord" },
    { id: "allied", faction: "lord" },
    { id: "enemy", faction: "frost" },
  ];
  const context = {
    getFactionCastles: () => castles,
    castleExpeditionTimers: new Map(),
    pendingCastleExpeditionBatches: new Map(),
    FACTION_EXPEDITION_POLICY,
  };
  runInNewContext(`${code}\ninitializeFactionExpeditions();`, context);
  assert.equal(context.castleExpeditionTimers.get("central"), 60);
  assert.equal(context.castleExpeditionTimers.get("allied"), 60);
  assert.equal(context.castleExpeditionTimers.get("enemy"), 60);
  assert.equal(context.pendingCastleExpeditionBatches.size, 0);
});

test("castle timers continue independently while a faction is at its cap", () => {
  const code = readMainFunction("updateFactionExpeditions", "updateOutlyingGarrisonReinforcements");
  const npcs = Array.from({ length: 30 }, () => ({
    faction: "frost", alive: true, factionExpedition: true,
  }));
  const pending = new Map([["sand", { remaining: 3 }]]);
  const timers = new Map([["frost", 10], ["sand", 7], ["central", 2]]);
  const castles = [
    { id: "frost", faction: "frost" },
    { id: "sand", faction: "sand" },
    { id: "central", faction: "lord" },
  ];
  const context = {
    npcCrowd: npcs,
    castleExpeditionTimers: timers,
    pendingCastleExpeditionBatches: pending,
    factionExpeditionBatchSequence: 0,
    getFactionCastles: () => castles,
    countAliveFactionExpeditions,
    chooseFactionExpeditionRoute,
    getNextFactionExpeditionDelay,
    getInitialFactionExpeditionCount,
    FACTION_EXPEDITION_POLICY,
    isFactionExpeditionSourceAvailable: () => true,
    random: () => 0,
    console,
  };
  runInNewContext(`${code}\nupdateFactionExpeditions(3);`, context);
  assert.equal(timers.get("frost"), 7);
  assert.equal(timers.get("sand"), 7);
  assert.equal(pending.has("central"), true);
  npcs[0].alive = false;
  runInNewContext("updateFactionExpeditions(4);", context);
  assert.equal(timers.get("frost"), 3);
  runInNewContext("updateFactionExpeditions(3);", context);
  assert.equal(pending.get("frost").remaining, 6);
  assert.equal(timers.get("frost"), 180);
});

test("central expedition timer counts only open-gate time and resumes without reset", () => {
  const code = readMainFunction("updateFactionExpeditions", "updateOutlyingGarrisonReinforcements");
  const castles = [{ id: "central", faction: "lord" }, { id: "outer", faction: "enemy" }];
  const timers = new Map([["central", 1], ["outer", 10]]);
  const pending = new Map();
  const context = {
    npcCrowd: [], castleExpeditionTimers: timers, pendingCastleExpeditionBatches: pending,
    factionExpeditionBatchSequence: 0,
    getFactionCastles: () => castles, countAliveFactionExpeditions,
    chooseFactionExpeditionRoute, getNextFactionExpeditionDelay,
    getInitialFactionExpeditionCount, FACTION_EXPEDITION_POLICY,
    isFactionExpeditionSourceAvailable: () => true, random: () => 0, console,
  };
  const update = runInNewContext(`${code}\nupdateFactionExpeditions`, context);
  update(0.5, 0, false);
  assert.equal(timers.get("central"), 1);
  assert.equal(timers.get("outer"), 9.5);
  update(0.5, 0.25, false);
  assert.equal(timers.get("central"), 0.75);
  update(1, 0.75, false);
  assert.equal(timers.get("central"), 0);
  assert.equal(pending.has("central"), false);
  update(0.5, 0, false);
  assert.equal(timers.get("central"), 0);
  update(0.5, 0.5, true);
  assert.equal(pending.get("central").route.source.id, "central");
});

test("central expedition batches pause at a closed gate without blocking other castles", () => {
  const code = readMainFunction("processFactionExpeditionInitialization", "updateFactionExpeditions");
  const pending = new Map([
    ["central", { faction: "lord", remaining: 2, route: { id: "central" } }],
    ["outer", { faction: "enemy", remaining: 1, route: { id: "outer" } }],
  ]);
  const spawned = [];
  const context = {
    gameStarted: true, pendingCastleExpeditionBatches: pending,
    factionExpeditionInitializationElapsed: 0, castleExpeditionTimers: new Map(),
    isCentralExpeditionGateOpen: () => context.open,
    spawnFactionExpeditionUnit: (_faction, route) => { spawned.push(route.id); return true; },
  };
  const process = runInNewContext(`${code}\nprocessFactionExpeditionInitialization`, context);
  process(0.25);
  assert.deepEqual(spawned, ["outer"]);
  assert.equal(pending.get("central").remaining, 2);
  process(0.25);
  assert.deepEqual(spawned, ["outer"]);
  context.open = true;
  process(0.25);
  assert.deepEqual(spawned, ["outer", "central"]);
  assert.equal(pending.get("central").remaining, 1);
});

test("processing a partial batch passes and retains its group attack order", () => {
  const code = readMainFunction("processFactionExpeditionInitialization", "updateFactionExpeditions");
  const groupAttackOrder = { targetIndex: 8, targetGeneration: 2 };
  const pending = new Map([["source", {
    faction: "frost",
    remaining: 2,
    batchId: 22,
    route: {},
    groupAttackOrder,
  }]]);
  let spawned;
  const context = {
    gameStarted: true,
    pendingCastleExpeditionBatches: pending,
    factionExpeditionInitializationElapsed: 0,
    castleExpeditionTimers: new Map(),
    spawnFactionExpeditionUnit: (...args) => { spawned = args; return true; },
  };
  runInNewContext(`${code}\nprocessFactionExpeditionInitialization(0.25);`, context);
  assert.equal(spawned[2], 22);
  assert.equal(spawned[3].targetIndex, 8);
  assert.equal(pending.get("source").remaining, 1);
  assert.equal(pending.get("source").groupAttackOrder.targetGeneration, 2);
});

test("each castle, including allied castles, uses its own expedition timer", () => {
  const code = readMainFunction("updateFactionExpeditions", "updateOutlyingGarrisonReinforcements");
  const castles = [
    { id: "central", faction: "lord" },
    { id: "allied", faction: "lord" },
    { id: "enemy", faction: "frost" },
  ];
  const pending = new Map();
  const context = {
    npcCrowd: [],
    castleExpeditionTimers: new Map([["central", 300], ["allied", 450], ["enemy", 600]]),
    pendingCastleExpeditionBatches: pending,
    factionExpeditionBatchSequence: 0,
    getFactionCastles: () => castles,
    countAliveFactionExpeditions, chooseFactionExpeditionRoute,
    getNextFactionExpeditionDelay, getInitialFactionExpeditionCount,
    FACTION_EXPEDITION_POLICY,
    isFactionExpeditionSourceAvailable: () => true,
    random: () => 0,
    console,
  };
  runInNewContext(`${code}\nupdateFactionExpeditions(299);`, context);
  assert.equal(pending.size, 0);
  runInNewContext("updateFactionExpeditions(1);", context);
  assert.equal(pending.get("central").route.source.id, "central");
  const centralBatchId = pending.get("central").batchId;
  assert.ok(Number.isSafeInteger(centralBatchId));
  assert.equal(pending.has("allied"), false);
  runInNewContext("updateFactionExpeditions(150);", context);
  assert.equal(pending.get("allied").route.source.id, "allied");
  assert.notEqual(pending.get("allied").batchId, centralBatchId);
  assert.equal(pending.has("enemy"), false);
  runInNewContext("updateFactionExpeditions(150);", context);
  assert.equal(pending.get("enemy").route.source.id, "enemy");
  assert.notEqual(pending.get("enemy").batchId, pending.get("allied").batchId);
});

test("outer castles keep independent random cycles while the central gate is closed", () => {
  const code = readMainFunction("updateFactionExpeditions", "updateOutlyingGarrisonReinforcements");
  const castles = [
    { id: "central", faction: "lord" },
    { id: "allied", faction: "lord" },
    { id: "enemy", faction: "frost" },
  ];
  const timers = new Map([["central", 200], ["allied", 1], ["enemy", 500]]);
  const pending = new Map();
  const values = [0, 0, 0.5, 0.6, 0, 0, 0.5, 0.3];
  const context = {
    npcCrowd: [], castleExpeditionTimers: timers, pendingCastleExpeditionBatches: pending,
    factionExpeditionBatchSequence: 0,
    getFactionCastles: () => castles, countAliveFactionExpeditions,
    chooseFactionExpeditionRoute, getNextFactionExpeditionDelay,
    getInitialFactionExpeditionCount, FACTION_EXPEDITION_POLICY,
    isFactionExpeditionSourceAvailable: (castle) => castle.id !== "central",
    random: () => {
      assert.ok(values.length > 0, "unexpected random draw");
      return values.shift();
    },
    console,
  };
  const update = runInNewContext(`${code}\nupdateFactionExpeditions`, context);
  update(1, 0, false);
  assert.equal(timers.get("central"), 200);
  assert.equal(timers.get("enemy"), 499);
  assert.equal(pending.get("allied").route.source.id, "allied");
  assert.equal(timers.get("allied"), 432);

  pending.delete("allied");
  update(480, 0, false);
  assert.equal(timers.get("central"), 200);
  assert.equal(timers.get("enemy"), 19);
  assert.equal(pending.get("allied").route.source.id, "allied");
  assert.equal(timers.get("allied"), 306);
  assert.equal(values.length, 0);
});

test("a partially spawned expedition batch cannot retry after only 30 seconds", () => {
  const code = readMainFunction("processFactionExpeditionInitialization", "updateFactionExpeditions");
  const pending = new Map([["fort", { faction: "frost", remaining: 5, route: {} }]]);
  const timers = new Map([["fort", 600]]);
  const context = {
    gameStarted: true,
    pendingCastleExpeditionBatches: pending,
    factionExpeditionInitializationElapsed: 0,
    castleExpeditionTimers: timers,
    spawnFactionExpeditionUnit: () => false,
    getNextFactionExpeditionDelay,
    random: () => 0,
  };
  runInNewContext(`${code}\nprocessFactionExpeditionInitialization(0.25);`, context);
  assert.equal(pending.has("fort"), false);
  assert.equal(timers.get("fort"), 180);
});

test("a castle batch cannot spawn from an allied castle after its source changes owner", () => {
  const code = readMainFunction("spawnFactionExpeditionUnit", "isFactionExpeditionSourceAvailable");
  const castles = [
    { id: "old", faction: "enemy" },
    { id: "blocked", faction: "frost" },
    { id: "open", faction: "frost" },
  ];
  let spawnOptions;
  let registered;
  const context = {
    npcCrowd: [],
    FACTION_EXPEDITION_POLICY,
    countAliveFactionExpeditions,
    chooseFactionExpeditionRoute,
    getFactionCastles: () => castles,
    ensureNPCSpawnCapacity: () => {},
    isExpeditionSourceGateOpen: () => true,
    isFactionExpeditionSourceAvailable: () => true,
    findFactionExpeditionSpawnPosition: (castle) =>
      castle.id === "open" ? { x: 2, z: 3, groundY: 0 } : null,
    spawnFactionNPC: (_role, _x, _z, options) => {
      spawnOptions = options;
      return { navPath: [] };
    },
    getFactionRole: () => "soldier",
    getFactionArmyName: () => "frost",
    getExpeditionSourceExitTarget: () => ({ x: 4, z: 5 }),
    registerOffscreenNPCSimulation: (npc) => { registered = npc; },
    setNPCThought: () => {},
    random: () => 0,
    console,
  };
  const oldRoute = {
    source: { id: "old", faction: "frost" },
    target: { id: "open", faction: "enemy" },
  };
  context.oldRoute = oldRoute;
  assert.equal(runInNewContext(`${code}\nspawnFactionExpeditionUnit("frost", oldRoute);`, context), false);
  assert.equal(registered, undefined);
  assert.equal(spawnOptions, undefined);
});

test("a castle batch retargets from the same source if its target becomes friendly", () => {
  const code = readMainFunction("spawnFactionExpeditionUnit", "isFactionExpeditionSourceAvailable");
  const castles = [
    { id: "home", faction: "lord" },
    { id: "ally", faction: "lord" },
    { id: "enemy", faction: "frost" },
  ];
  const groupTarget = { index: 9, generation: 1, alive: true };
  let spawned;
  const context = {
    npcCrowd: [], FACTION_EXPEDITION_POLICY, countAliveFactionExpeditions,
    chooseFactionExpeditionRoute, getFactionCastles: () => castles,
    ensureNPCSpawnCapacity() {}, isExpeditionSourceGateOpen: () => true,
    isFactionExpeditionSourceAvailable: () => true,
    findFactionExpeditionSpawnPosition: () => ({ x: 0, z: 0, groundY: 0 }),
    spawnFactionNPC: (_role, _x, _z, options) => {
      spawned = { options, navPath: [] };
      return spawned;
    },
    getFactionRole: () => "soldier", getFactionArmyName: () => "lord",
    getExpeditionSourceExitTarget: () => ({ x: 1, z: 1 }),
    getNPCCombatTarget: (index) => index === groupTarget.index ? groupTarget : null,
    isFactionExpeditionGroundTarget: () => true,
    registerOffscreenNPCSimulation() {}, setNPCThought() {}, random: () => 0,
    console,
    oldRoute: { source: castles[0], target: castles[1] },
  };
  assert.equal(runInNewContext(
    `${code}\nspawnFactionExpeditionUnit("lord", oldRoute, 44, {
      targetIndex: 9, targetGeneration: 1,
    });`,
    context,
  ), true);
  assert.equal(spawned.sourceCastleId, "home");
  assert.equal(spawned.factionExpeditionBatchId, 44);
  assert.equal(spawned.factionExpeditionGroupTargetIndex, 9);
  assert.equal(spawned.options.targetCastleId, "enemy");
});

test("occupied castle expeditions spawn the soldier type for their faction", () => {
  const code = readMainFunction("spawnFactionExpeditionUnit", "isFactionExpeditionSourceAvailable");
  const spawns = [];
  let castles = [];
  const context = {
    npcCrowd: [],
    FACTION_EXPEDITION_POLICY,
    countAliveFactionExpeditions,
    chooseFactionExpeditionRoute,
    getFactionCastles: () => castles,
    ensureNPCSpawnCapacity() {},
    isExpeditionSourceGateOpen: () => true,
    isFactionExpeditionSourceAvailable: () => true,
    findFactionExpeditionSpawnPosition: () => ({ x: 0, z: 0, groundY: 0 }),
    spawnFactionNPC: (role, _x, _z, options) => {
      const npc = { role, options, navPath: [] };
      spawns.push(npc);
      return npc;
    },
    getFactionRole: (faction) => faction === "lord" ? "soldier" : "bandit",
    getFactionArmyName: (faction) => faction,
    getExpeditionSourceExitTarget: () => ({ x: 1, z: 1 }),
    registerOffscreenNPCSimulation() {},
    setNPCThought() {},
    random: () => 0,
    console,
  };
  const spawn = runInNewContext(`${code}\nspawnFactionExpeditionUnit`, context);

  for (const [faction, targetFaction, isNomadBandit] of [
    ["nomad-bandit", "bandit", true],
    ["bandit", "nomad-bandit", false],
  ]) {
    const source = { id: `${faction}-castle`, faction };
    const target = { id: `${targetFaction}-castle`, faction: targetFaction };
    castles = [source, target];
    assert.equal(spawn(faction, { source, target }), true);
    const spawned = spawns[spawns.length - 1];
    assert.equal(spawned.role, "bandit");
    assert.equal(spawned.options.faction, faction);
    assert.equal(spawned.options.nomadBandit, isNomadBandit);
  }
});

test("reusing a dead expedition resets its identity and initializes randomized soldier skin", () => {
  const code = readMainFunction("spawnFactionNPC", "spawnOutlyingGarrisonUnit");
  const recycled = {
    index: 0,
    role: "soldier",
    weaponIndex: 0,
    alive: false,
    factionExpedition: true,
    factionDeparted: true,
    sourceCastleId: "old",
    expeditionSourceBypassComplete: true,
  };
  class Color {
    setHSL() { return this; }
    clone() { return new Color(); }
    multiplyScalar() { return this; }
  }
  const colorParts = Object.fromEntries([
    "npcBodies", "npcNecks", "npcHeads", "npcNoses", "npcArms",
    "npcLegs", "npcHands", "npcCitizenHairCaps", "npcCitizenLongHair",
    "npcCitizenBangs", "npcCitizenBeards", "npcCitizenSkirts", "npcCitizenHairSides",
  ].map((name) => [name, {
    colors: new Map(),
    setColorAt(index, color) { this.colors.set(index, color); },
    instanceColor: {},
  }]));
  const context = {
    thirdPersonTestMode: false,
    castleOwner: "frost",
    wallEdge: 30,
    wallTopY: 7,
    maxNPCCount: 1,
    npcCrowd: [recycled],
    soldierNPCs: [recycled],
    banditNPCs: [],
    citizenNPCs: [],
    artisanNPCs: [],
    chefNPCs: [],
    npcRetiredIndexScratch: new Set(),
    clearRetiredNPCTargets() {},
    npcCollisionGrid: { remove() {} },
    fireSeatPoints: [],
    gateCloserIndex: -1,
    crosshairNPCIndex: -1,
    artisanRepairIndex: -1,
    npcOffscreenWorker: null,
    addNPCToCollisionGrid() {},
    refreshCombatantCaches() {},
    soldierArmorDefense: [1, 2, 3],
    THREE: { Color },
    skinTones: [new Color(), new Color()],
    citizenHairColors: [new Color()],
    npcMaxHealth: 100,
    npcFactionPennant: { flag: {} },
    selectedCastleBannerPattern: 0,
    random: () => 0,
    findReusableNPC: () => recycled,
    getNPCFactionArmyLabel: () => "frost",
    getNPCDefenseBonus: () => 0,
    getNPCMaxHealth,
    npcTypedState: { attach: () => {} },
    clearNPCArmorInstances: () => {},
    tintNPCHelmet: () => {},
    setNPCFactionPennantColor: () => {},
    getNPCFaction: (npc) => npc.faction,
    updateNPCPopulationLabels: () => {},
    arrowProjectileSlots: [],
    gateRockSlots: [],
    ...colorParts,
  };
  const result = runInNewContext(
    `${code}\nspawnFactionNPC("soldier", 0, 0, {
      faction: "frost", defender: true, groundY: 0,
      skipSpawnWalkability: true, lightweightSpawn: true,
    });`,
    context,
  );
  assert.equal(result, recycled);
  assert.equal(recycled.alive, true);
  assert.equal(recycled.factionExpedition, false);
  assert.equal(recycled.factionDeparted, false);
  assert.equal(recycled.sourceCastleId, null);
  assert.equal(recycled.expeditionSourceBypassComplete, false);
  assert.equal(countAliveFactionExpeditions([recycled], "frost"), 0);
  for (const lightweightSpawn of [false, true]) {
    for (const randomValue of [0, 0.5, 0.99]) {
      context.random = () => randomValue;
      context.lightweightSpawn = lightweightSpawn;
      runInNewContext(
        `${code}\nspawnFactionNPC("soldier", 0, 0, {
          faction: "frost", defender: true, groundY: 0,
          skipSpawnWalkability: true, lightweightSpawn, weaponType: 0,
        });`,
        context,
      );
      const expectedSkin = context.skinTones[randomValue === 0 ? 0 : 1];
      assert.equal(recycled.maxHealth, [100, 120, 150][recycled.soldierType]);
      assert.equal(recycled.health, recycled.maxHealth);
      for (const name of ["npcHeads", "npcNecks", "npcNoses"]) {
        assert.equal(colorParts[name].colors.get(0), expectedSkin);
      }
      assert.equal(colorParts.npcHands.colors.get(0), expectedSkin);
      assert.equal(colorParts.npcHands.colors.get(1), expectedSkin);
    }
  }
});
