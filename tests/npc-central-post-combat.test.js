import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { shouldStartCentralSiegeAfterCombat } from "../src/entities/npc-central-post-combat.js";

test("post-combat central siege applies only to nearby hostile ground soldiers", () => {
  const npc = {
    centralPostCombatPending: true,
    alive: true,
    role: "soldier",
    weaponType: 0,
    x: 78,
    z: -78,
    groundY: 0,
  };
  const eligible = (changes = {}, faction = "frost", owner = "lord") =>
    shouldStartCentralSiegeAfterCombat(
      { ...npc, ...changes }, faction, owner, 30, 0,
    );
  assert.equal(eligible(), true);
  assert.equal(eligible({ centralPostCombatPending: false }), false);
  assert.equal(eligible({}, "lord"), false);
  assert.equal(eligible({}, "frost", "frost"), false);
  assert.equal(eligible({}, "nomad-bandit", "bandit"), false);
  assert.equal(eligible({}, "bandit", "nomad-bandit"), false);
  assert.equal(eligible({}, "nomad-bandit", "lord"), true);
  assert.equal(eligible({ role: "civilian" }), false);
  assert.equal(eligible({ x: 78.01 }), false);
  assert.equal(eligible({ groundY: 2 }), false);
  assert.equal(eligible({ garrisonLevel: "wall" }), false);
});

test("visible soldier keeps fighting before switching to the central siege", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const functions = source.slice(
    source.indexOf("function assignPostCombatCentralSiege("),
    source.indexOf("function saveNPCViewDistance("),
  );
  const enemy = { alive: true };
  let visibleEnemy = null;
  let rosterUpdates = 0;
  const npc = {
    alive: true,
    role: "soldier",
    faction: "frost",
    weaponType: 0,
    x: 40,
    z: 0,
    groundY: 0,
    aiState: "engage",
    targetIndex: 1,
    homeCastleId: "frost",
    occupationGarrison: true,
    navPath: [{ x: 1, z: 1 }],
  };
  const context = {
    npc,
    npcCrowd: [null, enemy],
    castleOwner: "lord",
    wallEdge: 30,
    elapsed: 10,
    shouldStartCentralSiegeAfterCombat,
    getNPCFaction: (unit) => unit.faction,
    canNPCFightTarget: () => true,
    findVisibleArmedEnemy: () => visibleEnemy,
    getNPCVisionRangeMultiplier: () => 1,
    getTerrainHeight: () => 0,
    isPhysicallyInsideCity: () => false,
    findAvailableGateAttackSlot: () => 3,
    updateNPCPopulationLabels: () => { rosterUpdates += 1; },
  };
  runInNewContext(`${functions}\ntryAssignPostCombatCentralSiege(npc);`, context);
  assert.equal(npc.targetCastleId, undefined);
  assert.equal(npc.centralPostCombatPending, true);
  enemy.alive = false;
  visibleEnemy = { alive: true };
  runInNewContext("tryAssignPostCombatCentralSiege(npc);", context);
  assert.equal(npc.targetCastleId, undefined);
  visibleEnemy = null;
  runInNewContext("tryAssignPostCombatCentralSiege(npc);", context);
  assert.equal(npc.targetCastleId, "central");
  assert.equal(npc.centralPostCombatOrder, true);
  assert.equal(npc.homeCastleId, null);
  assert.equal(rosterUpdates, 1);
  assert.equal(npc.occupationGarrison, false);
  assert.equal(npc.gateAttackSlot, 3);
  assert.equal(npc.navPath.length, 0);
});

test("an existing central attacker keeps its path when receiving the order", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const assign = source.slice(
    source.indexOf("function assignPostCombatCentralSiege("),
    source.indexOf("function tryAssignPostCombatCentralSiege("),
  );
  const npc = {
    targetCastleId: "central",
    occupationGarrison: false,
    centralPostCombatPending: true,
    navPath: [{ x: 1, z: 2 }],
  };
  runInNewContext(`${assign}\nassignPostCombatCentralSiege(npc);`, { npc });
  assert.equal(npc.centralPostCombatOrder, true);
  assert.equal(npc.centralPostCombatPending, false);
  assert.equal(npc.navPath.length, 1);
});

test("ordered melee attacker pursues a visible exterior enemy beyond melee range", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const brain = source.slice(
    source.indexOf("function updateNPCBrain("),
    source.indexOf("function drawThoughtBubbles("),
  );
  const enemy = { index: 1, x: 20, z: -40, groundY: 0, alive: true };
  const npc = {
    index: 0, x: 0, z: -40, groundY: 0, alive: true, renderActive: true,
    role: "soldier", weaponType: 0, primaryWeaponType: 0,
    targetCastleId: "central", centralPostCombatOrder: true,
    targetIndex: -1, attackTargetIndex: -1, retaliationTargetIndex: -1,
    aiState: "approach", gateExteriorDefenderTimer: 0, aiDecisionTimer: 0,
    thinkTimer: 1, thoughtTimer: 0, attackCooldown: 0, navPath: [],
  };
  let engaged = null;
  runInNewContext(`${brain}\nupdateNPCBrain(npc, 0.1);`, {
    npc, npcCrowd: [npc, enemy], gameStarted: true, castleOwner: "lord",
    nightStrength: 0, gateDestroyed: false, gateOpenAmount: 0,
    gateTargetOpenAmount: 0, THREE: { MathUtils: { clamp: (v, min, max) => Math.max(min, Math.min(max, v)) } },
    tryAssignPostCombatCentralSiege: () => {},
    usesSoldierBehavior: () => true,
    isCastleAttacker: () => true,
    selectNPCIntent: () => ({ mode: "attack-structure", aiState: "approach" }),
    isInsideCity: () => false,
    isPhysicallyInsideCity: () => false,
    shouldCombatantAttackGate: () => true,
    getNPCBaseVisionRange: () => 28,
    findVisibleArmedEnemy: (_npc, _range, _castle, groundOnly) =>
      groundOnly ? enemy : null,
    isOnWall: () => false,
    isExteriorGroundCombatant: () => true,
    areOpposingFactions: () => true,
    canNPCFightTarget: () => true,
    isGateBlockingAttack: () => false,
    getNPCTargetVisionRange: () => 28,
    isCombatantAttackingGate: () => false,
    getNPCFaction: () => "frost",
    isInCentralGateApproachArea: () => true,
    engageNPC: (_npc, target) => { engaged = target; },
  });
  assert.equal(engaged, enemy);
  assert.equal(npc.targetIndex, enemy.index);
});
