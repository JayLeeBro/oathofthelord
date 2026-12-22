import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  beginNPCGuard, canNPCGuard, isGuardThreatInFront, tryNPCGuard, NPC_GUARD_DURATION,
} from "../src/entities/combat-guard.js";
import { SPEAR_GUARD_POSE, SWORD_GUARD_POSE } from "../src/render/npc-guard-pose.js";

test("NPC guards are frontal, use a 55% chance and require shields against arrows", () => {
  for (const weaponType of [0, 1]) {
    const npc = { alive: true, role: "soldier", weaponType, x: 0, z: 0, heading: 0 };
    assert.equal(tryNPCGuard(npc, 0, -2, false, 0.5499), true);
    assert.equal(npc.guardTimer, NPC_GUARD_DURATION);
    assert.equal(tryNPCGuard(npc, 0, -2, false, 0.55), false);
    assert.equal(tryNPCGuard(npc, 0, 2, false, 0), false);
  }
  const npc = { alive: true, role: "bandit", weaponType: 0, carriesShield: true, x: 0, z: 0, heading: 0 };
  assert.equal(canNPCGuard(npc, 0, -3, true), true);
  npc.carriesShield = false;
  assert.equal(canNPCGuard(npc, 0, -3, true), false);
  npc.weaponType = 1;
  npc.carriesShield = true;
  assert.equal(canNPCGuard(npc, 0, -3, true), false);
  npc.alive = false;
  assert.equal(canNPCGuard(npc, 0, -3, false), false);
});

test("starting a guard cancels uncommitted attacks without clearing other world actions", () => {
  const npc = {
    alive: true, role: "soldier", weaponType: 0, x: 0, z: 0, heading: 0,
    attackTimer: 0.4, attackResolved: false, attackTargetIndex: 2,
    action: { index: 2 }, structureAction: { targetType: "gate" },
    worldAction: { type: "gate-rock" },
  };
  assert.equal(tryNPCGuard(npc, 0, -2, false, 0), true);
  assert.equal(npc.attackTimer, 0);
  assert.equal(npc.attackResolved, true);
  assert.equal(npc.attackTargetIndex, -1);
  assert.equal(npc.action, null);
  assert.equal(npc.structureAction, null);
  assert.equal(npc.worldAction, null);
  npc.worldAction = { type: "repair-gate" };
  beginNPCGuard(npc, 1);
  assert.equal(npc.worldAction.type, "repair-gate");
});

test("player sword cannot start an attack while guarding", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(source.indexOf("function attackWithPlayerSword("), source.indexOf("function firePlayerCrossbow("));
  const context = {
    playerSwordEquipped: true, isPlayerGuarding: () => true,
    playerSwordTransitionTimer: 0, playerAttackCooldown: 0, playerAttackTimer: 0,
    gameStarted: true,
  };
  runInNewContext(`${code}\nthis.attack = attackWithPlayerSword;`, context);
  context.attack();
  assert.equal(context.playerAttackTimer, 0);
  assert.equal(context.playerAttackCooldown, 0);
});

test("visible NPC guard cancels a carried-over attack before it can hit", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function updateNPCAttackProgress(");
  const end = source.indexOf("\nfunction ", start + 1);
  const context = {
    beginNPCGuard, THREE: { MathUtils: { clamp: (x, min, max) => Math.min(max, Math.max(min, x)) } },
    npcAttackDuration: 0.5,
    getNPCCombatTarget: () => { throw new Error("guarded attack must not resolve"); },
  };
  runInNewContext(`${source.slice(start, end)}\nthis.update = updateNPCAttackProgress;`, context);
  const npc = {
    guardTimer: 0.8, attackTimer: 0.2, attackResolved: false,
    attackTargetIndex: 5, targetIndex: 5, weaponType: 0,
  };
  context.update(npc, 0.1);
  assert.equal(npc.attackTimer, 0);
  assert.equal(npc.attackTargetIndex, -1);
  assert.equal(npc.attackResolved, true);
});

test("spear guard points left with both hands on the horizontal shaft", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const handStart = source.indexOf("} else if (guarding && npc.weaponType === 1) {");
  const handEnd = source.indexOf("setNPCPartBetween(", handStart);
  const handCode = source.slice(handStart + "} else if (guarding && npc.weaponType === 1) {".length, handEnd);
  const weaponStart = source.indexOf("} else if (npc.weaponType === 1) {", source.indexOf("const swordHandX = guarding"));
  const weaponEnd = source.indexOf("} else if (npc.weaponType === 2) {", weaponStart);
  const weaponCode = source.slice(weaponStart + "} else if (npc.weaponType === 1) {".length, weaponEnd);
  assert.ok(handStart >= 0 && handEnd > handStart && weaponStart >= 0 && weaponEnd > weaponStart);
  const hands = [-1, 1].map((side) => {
    const context = { side, SPEAR_GUARD_POSE, handX: 0, handY: 0, handZ: 0 };
    runInNewContext(handCode, context);
    return [context.handX, context.handY, context.handZ];
  });
  const parts = [];
  runInNewContext(weaponCode, {
    guarding: true, SPEAR_GUARD_POSE, weapon: { shaft: "shaft", tip: "tip", collar: "collar" },
    weaponIndex: 0, setSoldierWeaponPart: (...args) => parts.push(args),
  });
  assert.deepEqual(parts.map((part) => part[0]), ["shaft", "tip", "collar"]);
  const shaft = parts[0];
  const axisX = -Math.sin(shaft[13]);
  const axisY = Math.cos(shaft[13]);
  assert.ok(Math.abs(axisY) < 1e-10);
  assert.ok(parts[1][2] + parts[1][7] * axisX < 0);
  for (const [x, y, z] of hands) {
    assert.ok(Math.abs(y - shaft[3]) < 1e-10);
    assert.ok(Math.abs(z - shaft[4]) < 1e-10 && z < 0);
    const offset = (x - shaft[2]) / axisX;
    assert.ok(offset >= 0.05 - 1.09 && offset <= 0.05 + 1.09);
  }
  for (const part of parts) {
    assert.deepEqual(part.slice(2, 6), shaft.slice(2, 6));
    assert.equal(part[13], shaft[13]);
  }
});

test("sword guard extends the arm forward and holds the horizontal sword by its grip", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const branch = "} else if (guarding && side > 0) {";
  const handStart = source.indexOf(branch);
  const armorStart = source.indexOf(branch, handStart + branch.length);
  const handEnd = source.indexOf("setNPCPartBetween(", handStart);
  const armorEnd = source.indexOf("} else if (holdingShield", armorStart);
  const weaponStart = source.indexOf("const armAngle = swordSlashActive", armorEnd);
  const weaponEnd = source.indexOf("} else if (npc.weaponType === 1) {", weaponStart);
  assert.ok(handStart >= 0 && armorStart > handStart && handEnd > handStart &&
    armorEnd > armorStart && weaponStart > armorEnd && weaponEnd > weaponStart);
  const hands = [
    source.slice(handStart + branch.length, handEnd),
    source.slice(armorStart + branch.length, armorEnd),
  ].map((code) => {
    const context = { SWORD_GUARD_POSE, handX: 0, handY: 0, handZ: 0 };
    runInNewContext(code, context);
    return [context.handX, context.handY, context.handZ];
  });
  const parts = [];
  const weapon = Object.fromEntries([
    "blade", "fuller", "edgeLeft", "edgeRight", "guard", "guardEndLeft",
    "guardEndRight", "grip", "gripWrap", "pommel",
  ].map((name) => [name, name]));
  runInNewContext(source.slice(weaponStart, weaponEnd), {
    guarding: true, SWORD_GUARD_POSE, weapon, weaponIndex: 0,
    swordSlashActive: true, walk: 0, swordWindup: 0, swordSweep: 0,
    combatMotion: 0, attackMotion: 0, swordSlashTilt: 0.6,
    setSoldierWeaponPart: (...args) => parts.push(args),
  });
  const grip = parts.find((part) => part[0] === "grip");
  assert.ok(grip);
  for (const hand of hands) {
    assert.deepEqual(hand, [0.2, 0.96, -0.49]);
    assert.deepEqual(hand, grip.slice(2, 5));
  }
  assert.equal(grip[5], 0);
  assert.ok(Math.abs(Math.cos(grip[13])) < 1e-10);
  assert.equal(grip[14], 0);
  assert.deepEqual(grip.slice(6, 9), [0, 0, 0]);
  for (const part of parts) {
    assert.deepEqual(part.slice(2, 6), grip.slice(2, 6));
    assert.equal(part[13], grip[13]);
    assert.equal(part[14], grip[14]);
  }
});

function makeHarness() {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const code = source.slice(source.indexOf("function canSeeGuardAttacker("), source.indexOf("function isProjectileSegmentBlocked("));
  const messages = [];
  const attacker = { index: 0, alive: true, role: "bandit", weaponType: 0, x: 0, z: -2, groundY: 0 };
  const npc = {
    index: 1, generation: 1, alive: true, role: "soldier", weaponType: 0, carriesShield: true,
    x: 0, z: 0, groundY: 0, heading: 0, health: 100, defense: 5, renderActive: true,
  };
  const player = {
    index: 2147483647, isPlayer: true, alive: true, x: 0, z: 0, groundY: 0,
    heading: 0, health: 100, maxHealth: 100, defense: 5,
  };
  const context = {
    beginNPCGuard, canNPCGuard, isGuardThreatInFront, tryNPCGuard, NPC_GUARD_DURATION,
    npcCrowd: [attacker, npc], pendingGuardHits: new Map(), nextGuardHitId: 0,
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    getNPCCombatTarget: (index) => index === player.index ? player : [attacker, npc][index],
    random: () => 0.1, canAttackPlayer: () => true, getNPCFaction: () => "enemy",
    isRangedSoldier: () => false, isArmedNPC: () => false,
    getNPCDefense: (target) => target.defense,
    getNPCBaseVisionRange: () => 28, getNPCTargetVisionRange: (_npc, _target, range) => range,
    getNPCVisibilityRange: () => 0, getInsideOutlyingCastleIds: () => [],
    getClosedOutlyingCastleIds: () => [],
    hasRangedLineOfSight: () => true, spawnBloodEffect() {}, showToast() {},
    playerHealthLabel: {}, playerHealthBar: {}, playerHitAudio: null, effectsVolume: 1,
    playerGuardHeld: true, gameStarted: true, gamePaused: false, godMapViewActive: false,
    overlay: { classList: { contains: () => true } },
    playerSwordEquipped: true, playerSwordTransitionTimer: 0, playerAttackTimer: 0,
    console,
  };
  runInNewContext(`${code}\nthis.resolve = resolveCombatHit; this.reply = handleGuardResult;`, context);
  return { context, attacker, npc, player, messages };
}

test("player blocks only frontal melee while holding an equipped sword", () => {
  const { context, attacker, player } = makeHarness();
  context.resolve(attacker, player, 15);
  assert.equal(player.health, 99);
  attacker.z = 2;
  context.resolve(attacker, player, 15);
  assert.equal(player.health, 89);
  attacker.z = -2;
  context.resolve(attacker, player, 15, true, true);
  assert.equal(player.health, 79);
  context.playerGuardHeld = false;
  context.resolve(attacker, player, 15);
  assert.equal(player.health, 69);
});

test("visible NPC blocking applies exactly one damage and does not reroll a prepared arrow", () => {
  const { context, attacker, npc } = makeHarness();
  context.resolve(attacker, npc, 15);
  assert.equal(npc.health, 99);
  context.resolve(attacker, npc, 15, true, true, false);
  assert.equal(npc.health, 89);
  context.resolve(attacker, npc, 15, true, true, true);
  assert.equal(npc.health, 88);
  context.hasRangedLineOfSight = () => false;
  context.resolve(attacker, npc, 15, true, true);
  assert.equal(npc.health, 78);
});

test("offscreen guard results apply damage once and survive a wake handoff", () => {
  const { context, attacker, npc, messages } = makeHarness();
  npc.renderActive = false;
  context.resolve(attacker, npc, 15);
  assert.equal(npc.health, 100);
  const request = messages[0];
  assert.equal(request.type, "guard-attempt");
  npc.renderActive = true;
  context.reply({ requestId: request.requestId, index: npc.index, generation: npc.generation, matched: true, blocked: true });
  assert.equal(npc.health, 99);
  assert.equal(npc.guardTimer, NPC_GUARD_DURATION);
  context.reply({ requestId: request.requestId, index: npc.index, generation: npc.generation, matched: true, blocked: true });
  assert.equal(npc.health, 99);
  assert.equal(context.pendingGuardHits.size, 0);
});
