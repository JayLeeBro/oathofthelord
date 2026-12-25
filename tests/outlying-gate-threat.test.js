import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { hasNearbyCastleEnemy } from "../src/core/castle-threat.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");
const start = source.indexOf("function updateOutlyingCastleGates(");
const end = source.indexOf("\n}\n", start);
assert.ok(start >= 0 && end > start);

function createHarness() {
  const castle = {
    id: "outer",
    x: 100,
    z: 200,
    wallHalfExtent: 30,
    faction: "bandit",
    gateTargetOpenAmount: 1,
    gateThreatClosed: false,
    gateDestroyed: false,
  };
  const context = {
    outlyingCastles: [castle],
    npcCrowd: [],
    player: { position: { x: 174, z: 200 } },
    playerCombatant: {
      alive: true, isPlayer: true, faction: "lord", x: 174, z: 200,
    },
    playerEnemyMode: false,
    thirdPersonTestMode: true,
    gameStarted: true,
    gateAnimationDamping: 1,
    castleOwner: "lord",
    wallEdge: 30,
    centralCastleHostileNearby: false,
    centralCastleThreatSeen: false,
    gateAttackAlertTimer: 0,
    gateDestroyed: false,
    gateTargetOpenAmount: 1,
    gateCloserIndex: -1,
    gateOpeningPending: false,
    hasNearbyCastleEnemy,
    getNPCFaction: (npc) => npc.faction,
    updateOutlyingGateRockAssignments() {},
    updateOutlyingCastleGate() {},
  };
  runInNewContext(
    `${source.slice(source.indexOf("function isPlayerHostileNearOutlyingCastle("), source.indexOf("function updateVillageRefugeWorldState("))}
    ${source.slice(start, end + 2)}
    this.update = (delta) => { updateCastleThreatStates(); updateOutlyingCastleGates(delta); };`,
    context,
  );
  return { context, castle };
}

test("F4 enemy mode closes a hostile outlying gate only while enabled", () => {
  const { context, castle } = createHarness();
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
  assert.equal(castle.gateThreatClosed, false);
  context.playerEnemyMode = true;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  assert.equal(castle.gateThreatClosed, true);
  castle.faction = "lord";
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
  assert.equal(castle.gateThreatClosed, false);
});

test("normal mode treats the player as a hostile outlying gate threat", () => {
  const { context, castle } = createHarness();
  context.thirdPersonTestMode = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  assert.equal(castle.gateThreatClosed, true);
});

test("allied, inactive or dead players do not close the gate", () => {
  const { context, castle } = createHarness();
  context.playerEnemyMode = true;
  castle.faction = "lord";
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
  castle.faction = "bandit";
  context.gameStarted = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
  context.gameStarted = true;
  context.playerCombatant.alive = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
});

test("an offscreen attacker keeps the gate closed when the player leaves", () => {
  const { context, castle } = createHarness();
  context.npcCrowd.push({
    alive: true,
    renderActive: false,
    role: "soldier",
    faction: "lord",
    weaponType: 0,
    targetCastleId: castle.id,
    x: 100,
    z: 200,
  });
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  context.player.position.x = 200;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  context.npcCrowd[0].alive = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
});

test("each castle remains closed until its own nearby hostile units are gone", () => {
  const { context, castle } = createHarness();
  const enemy = {
    alive: true, role: "soldier", weaponType: 2, faction: "lord",
    targetCastleId: "another-castle", x: 100, z: 200,
  };
  const distantEnemy = { ...enemy, x: 400 };
  context.npcCrowd.push(enemy, distantEnemy);
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  enemy.alive = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
  assert.equal(distantEnemy.alive, true);
});

test("a castle closed during combat reopens when its last nearby enemy dies", () => {
  const { context, castle } = createHarness();
  castle.gateTargetOpenAmount = 0;
  const enemy = {
    alive: true, role: "bandit", weaponType: 0, faction: "lord",
    x: 100, z: 200,
  };
  context.npcCrowd.push(enemy);
  context.update(0.1);
  assert.equal(castle.gateThreatClosed, true);
  enemy.alive = false;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
});

test("central gate opens after its last nearby enemy dies even if another enemy is far away", () => {
  const { context } = createHarness();
  const enemy = {
    index: 0, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 10, z: 0,
  };
  const guard = {
    index: 1, alive: true, role: "soldier", faction: "lord", weaponType: 0,
    groundY: 0, x: 0, z: 0, aiState: "guard", patrolSquadId: -1, navPath: [],
  };
  const distant = { ...enemy, index: 2, x: 500, targetCastleId: "central" };
  Object.assign(context, {
    npcCrowd: [enemy, guard, distant], gateTargetOpenAmount: 0,
    centralGateBanditAttacking: false, villageRefugeWaitingAtGate: false,
    gateControlZ: 0, soldierPatrolSquads: [],
    isCastleDefender: (npc) => npc === guard,
    isInsideCity: () => true,
    findClosestGroundSoldierToGate: () => guard,
    refugeGateOpeningServed: false,
    refugeGateOpeningRequested: false,
    refugeGateManualClosure: false,
    isRefugeGateOpeningBlocked: () => false,
    setNPCThought() {}, syncOffscreenNPCWorld() {},
  });
  const openStart = source.indexOf("function requestGateOpening(");
  const openEnd = source.indexOf("\n}\n", openStart);
  runInNewContext(`${source.slice(openStart, openEnd + 2)}\nthis.request = requestGateOpening;`, context);
  context.update(0.1);
  context.gateOpeningPending = true;
  context.request();
  assert.equal(context.gateCloserIndex, -1);
  enemy.alive = false;
  context.update(0.1);
  context.request();
  assert.equal(context.centralCastleHostileNearby, false);
  assert.equal(context.gateCloserIndex, guard.index);
  assert.equal(guard.aiState, "open-gate");
});

test("castle threat checks ignore allies, civilians, dead and out-of-range enemies", () => {
  const npc = { alive: true, role: "soldier", weaponType: 0, faction: "enemy", x: 75, z: 0 };
  const nearby = (units) => hasNearbyCastleEnemy(units, 0, 0, 75, "lord", (unit) => unit.faction);
  assert.equal(nearby([npc]), true);
  assert.equal(nearby([{ ...npc, x: 75.01 }]), false);
  assert.equal(nearby([{ ...npc, alive: false }]), false);
  assert.equal(nearby([{ ...npc, faction: "lord" }]), false);
  assert.equal(nearby([{ ...npc, faction: "civilian" }]), false);
  assert.equal(nearby([{ ...npc, role: "civilian" }]), false);
  assert.equal(nearby([{ ...npc, weaponType: -1 }]), false);
  const nearBanditCastle = (units) => hasNearbyCastleEnemy(units, 0, 0, 75, "bandit", (unit) => unit.faction);
  assert.equal(nearBanditCastle([{ ...npc, faction: "nomad-bandit" }]), false);
  assert.equal(nearBanditCastle([{ ...npc, faction: "lord" }]), true);
});

test("stale Worker gate commands cannot close a safe gate or open it into danger", () => {
  const actionStart = source.indexOf(
    '        } else if (\n          action.worldAction.type === "central-gate-threat"',
  );
  const actionEnd = source.indexOf(
    '        } else if (\n          action.worldAction.type === "repair-gate"',
    actionStart,
  );
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  const commands = `if (false) {\n${source.slice(actionStart, actionEnd)}\n}`;
  const attacker = { index: 1, aiState: "close-gate", gatePullTimer: 1 };
  const enemy = { index: 2, generation: 3, alive: true };
  const context = {
    action: { worldAction: {
      type: "central-gate-threat", targetCastleId: "central",
      targetIndex: 2, targetGeneration: 3,
    } },
    attacker, gateDestroyed: false, gateTargetOpenAmount: 1,
    gateOpeningPending: false, gateCloserIndex: 1, gateAttackAlertTimer: 0,
    centralGateBanditAttacking: false, centralCastleHostileNearby: true,
    villageRefugeWaitingAtGate: false, worldStateChanged: false,
    refugeGateOpeningServed: false, refugeGateOpeningRequested: false,
    refugeGateProtectionRemaining: 0, npcCrowd: [null, attacker, enemy],
    closureRequests: 0,
    requestGateClosure: (target) => {
      assert.equal(target, enemy);
      context.closureRequests += 1;
      return true;
    },
    enemyNearby: false,
    hasCentralCastleEnemy: () => context.enemyNearby,
  };
  const protectionStart = source.indexOf("function startRefugeGateProtection(");
  const protectionEnd = source.indexOf("\n}\n", protectionStart);
  runInNewContext(`${source.slice(protectionStart, protectionEnd + 2)}\nthis.startRefugeGateProtection = startRefugeGateProtection;`, context);
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 1);
  context.enemyNearby = true;
  context.refugeGateProtectionRemaining = 0.01;
  runInNewContext(commands, context);
  assert.equal(context.closureRequests, 0);
  context.refugeGateProtectionRemaining = 0;
  runInNewContext(commands, context);
  assert.equal(context.closureRequests, 1);
  assert.equal(context.gateTargetOpenAmount, 1);
  context.action.worldAction.targetGeneration = 2;
  runInNewContext(commands, context);
  assert.equal(context.closureRequests, 1);
  context.enemyNearby = false;
  context.action.worldAction.type = "close-gate";
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 1);
  assert.equal(context.gateCloserIndex, -1);
  assert.equal(attacker.aiState, "guard");

  context.enemyNearby = true;
  attacker.aiState = "close-gate";
  context.gateCloserIndex = attacker.index;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 0);

  context.action.worldAction.type = "open-gate";
  context.gateOpeningPending = true;
  context.gateCloserIndex = attacker.index;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 0);
  context.enemyNearby = false;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 1);

  context.gateTargetOpenAmount = 0;
  context.gateOpeningPending = true;
  context.gateCloserIndex = attacker.index;
  context.villageRefugeWaitingAtGate = true;
  context.refugeGateOpeningRequested = true;
  context.enemyNearby = true;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 1);
  assert.equal(context.refugeGateProtectionRemaining, 10);
  assert.equal(context.refugeGateOpeningServed, true);
  context.action.worldAction.type = "close-gate";
  context.gateCloserIndex = attacker.index;
  attacker.aiState = "close-gate";
  context.refugeGateProtectionRemaining = 0.01;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 1);
  context.refugeGateProtectionRemaining = 0;
  runInNewContext(commands, context);
  assert.equal(context.gateTargetOpenAmount, 0);
});

test("F4 enemy mode exposes a hostile player as an outlying gate threat", () => {
  const { context, castle } = createHarness();
  const gateStart = source.indexOf("function isOutlyingGateUnderAttack(");
  const gateEnd = source.indexOf("\n}\n", gateStart);
  const playerThreatStart = source.indexOf("function isPlayerHostileNearOutlyingCastle(");
  const playerThreatEnd = source.indexOf("\n}\n", playerThreatStart);
  const playerEnemyStart = source.indexOf("function isPlayerOutlyingCastleEnemy(");
  const playerEnemyEnd = source.indexOf("\n}\n", playerEnemyStart);
  assert.ok(
    gateStart >= 0 && gateEnd > gateStart &&
    playerThreatStart >= 0 && playerThreatEnd > playerThreatStart &&
    playerEnemyStart >= 0 && playerEnemyEnd > playerEnemyStart,
  );
  context.getOutlyingWorldPosition = (currentCastle) => ({
    x: currentCastle.x,
    z: currentCastle.z - currentCastle.wallHalfExtent - 1.25,
  });
  context.player.position.x = castle.x;
  context.player.position.z = castle.z - castle.wallHalfExtent - 1.25;
  context.playerCombatant.x = castle.x;
  context.playerCombatant.z = castle.z - castle.wallHalfExtent - 1.25;
  runInNewContext(
    `${source.slice(gateStart, gateEnd + 2)}
    ${source.slice(playerThreatStart, playerThreatEnd + 2)}
    ${source.slice(playerEnemyStart, playerEnemyEnd + 2)}
    this.isUnderAttack = isOutlyingGateUnderAttack;`,
    context,
  );
  assert.equal(context.isUnderAttack(castle), false);
  context.playerEnemyMode = true;
  assert.equal(context.isUnderAttack(castle), true);
  castle.faction = "lord";
  assert.equal(context.isUnderAttack(castle), false);
  castle.faction = "bandit";
  context.playerEnemyMode = false;
  context.npcCrowd.push({
    alive: true, targetCastleId: castle.id, enteredCity: false,
    faction: "lord", x: context.player.position.x, z: context.player.position.z,
  });
  assert.equal(context.isUnderAttack(castle), true);
});

test("manual closure and destroyed gates are not reopened", () => {
  const { context, castle } = createHarness();
  context.player.position.x = 200;
  castle.gateTargetOpenAmount = 0;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 0);
  castle.gateDestroyed = true;
  castle.gateTargetOpenAmount = 1;
  context.player.position.x = 100;
  context.update(0.1);
  assert.equal(castle.gateTargetOpenAmount, 1);
});
