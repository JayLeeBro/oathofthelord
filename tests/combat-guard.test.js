import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  beginNPCGuard, canNPCGuard, hasRangedShieldGuard, isGuardThreatInFront, tryNPCGuard, NPC_GUARD_DURATION,
} from "../src/entities/combat-guard.js";
import { isNPCHoldingTorch, NPC_TORCH_DRAW_DURATION } from "../src/entities/npc-torch.js";
import { SPEAR_GUARD_POSE, SWORD_GUARD_POSE } from "../src/render/npc-guard-pose.js";
import { createNomadMountState, releaseNomadMount } from "../src/entities/nomad-mount.js";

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
  npc.faction = "nomad-bandit";
  assert.equal(canNPCGuard(npc, 0, -3, true), true);
  assert.equal(canNPCGuard(npc, 0, 3, true), false);
  npc.carriesShield = false;
  assert.equal(canNPCGuard(npc, 0, -3, true), false);
  npc.alive = false;
  assert.equal(canNPCGuard(npc, 0, -3, false), false);
});

test("torch-bearing shield swords parry melee with the sword instead of blocking arrows", () => {
  const { context, attacker, npc } = makeHarness();
  npc.carriesShield = true;
  npc.torchDrawTimer = 0.42;

  context.resolve(attacker, npc, 15);
  assert.equal(npc.health, 99);
  assert.equal(npc.guardTimer, NPC_GUARD_DURATION);

  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  const torchDrawProgress =");
  const end = source.indexOf("  const shieldOnlySpearGuard =", start);
  assert.ok(start >= 0 && end > start);
  const visualContext = {
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    npc, guarding: true, inCombat: false, soldierEating: false, assignedGateDuty: false,
    hasRangedShieldGuard, isNPCHoldingTorch, NPC_TORCH_DRAW_DURATION,
  };
  runInNewContext(
    `${source.slice(start, end)}\nthis.result = { holdingTorch, holdingShield };`,
    visualContext,
  );
  assert.equal(visualContext.result.holdingTorch, true);
  assert.equal(visualContext.result.holdingShield, false);

  const arrowHarness = makeHarness();
  arrowHarness.npc.carriesShield = true;
  arrowHarness.npc.torchDrawTimer = 0.42;
  arrowHarness.context.resolve(arrowHarness.attacker, arrowHarness.npc, 15, true, true);
  assert.equal(arrowHarness.npc.health, 90);
  assert.equal(arrowHarness.npc.guardTimer, undefined);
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
  const handBranch = "} else if (guarding && npc.weaponType === 1 && !shieldOnlySpearGuard) {";
  const handStart = source.indexOf(handBranch);
  const handEnd = source.indexOf("setNPCPartBetween(", handStart);
  const handCode = source.slice(handStart + handBranch.length, handEnd);
  const weaponStart = source.indexOf("} else if (npc.weaponType === 1) {", source.indexOf("const swordHandX = guarding"));
  const weaponEnd = source.indexOf("} else if (npc.weaponType === 2) {", weaponStart);
  const weaponCode = source.slice(weaponStart + "} else if (npc.weaponType === 1) {".length, weaponEnd);
  assert.ok(handStart >= 0 && handEnd > handStart && weaponStart >= 0 && weaponEnd > weaponStart);
  const hands = [-1, 1].map((side) => {
    const context = { side, SPEAR_GUARD_POSE, holdingShield: false, handX: 0, handY: 0, handZ: 0 };
    runInNewContext(handCode, context);
    return [context.handX, context.handY, context.handZ];
  });
  const parts = [];
  runInNewContext(weaponCode, {
    guarding: true, shieldOnlySpearGuard: false, SPEAR_GUARD_POSE, weapon: { shaft: "shaft", tip: "tip", collar: "collar" },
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
  const branch = "} else if (guarding && side > 0 && !shieldOnlySpearGuard) {";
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
    npc: { nomadBandit: false }, guarding: true, SWORD_GUARD_POSE, weapon, weaponIndex: 0,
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

test("shielded nomad spearmen raise only the shield while their spear stays in the normal grip", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const flagStart = source.indexOf("  const shieldOnlySpearGuard =");
  const flagEnd = source.indexOf(";", flagStart);
  const branch = "} else if (guarding && npc.weaponType === 1 && !shieldOnlySpearGuard) {";
  const skinStart = source.indexOf(branch);
  const armorStart = source.indexOf(branch, skinStart + branch.length);
  const skinEnd = source.indexOf("} else if (swordSlashActive", skinStart);
  const armorEnd = source.indexOf("} else if (rangedTransitionActive", armorStart);
  const weaponStart = source.indexOf("} else if (npc.weaponType === 1) {", source.indexOf("const swordHandX = guarding"));
  const weaponEnd = source.indexOf("} else if (npc.weaponType === 2) {", weaponStart);
  assert.ok(flagStart >= 0 && flagEnd > flagStart && skinStart >= 0 && armorStart > skinStart &&
    skinEnd > skinStart && armorEnd > armorStart && weaponEnd > weaponStart);
  const flagCode = `${source.slice(flagStart, flagEnd + 1)}\nthis.result = shieldOnlySpearGuard;`;
  const skinCode = `if (false) {${source.slice(skinStart, skinEnd)}}`;
  const armorCode = `if (false) {${source.slice(armorStart, armorEnd)}}`;
  const weaponCode = source.slice(weaponStart + "} else if (npc.weaponType === 1) {".length, weaponEnd);

  for (const [faction, holdingShield, shieldOnly] of [
    ["nomad-bandit", true, true],
    ["nomad-bandit", false, false],
    ["lord", true, false],
  ]) {
    const npc = { weaponType: 1, faction };
    const flagContext = { npc, guarding: true, holdingShield };
    runInNewContext(flagCode, flagContext);
    assert.equal(flagContext.result, shieldOnly);
    const hands = [];
    for (const code of [skinCode, armorCode]) {
      for (const side of [-1, 1]) {
        const context = {
          npc, guarding: true, holdingShield, shieldOnlySpearGuard: shieldOnly, side,
          SPEAR_GUARD_POSE, SWORD_GUARD_POSE, inCombat: true, spearPose: 1,
          mountedLancerAttackPose: false,
          spearThrustMotion: 0, combatMotion: 0, spearRearOffset: 0,
          handX: side * 0.3, handY: 0, handZ: 0,
          npcArms: {}, pairIndex: 0, shoulderX: 0, shoulderY: 0,
          setNPCPartBetween() {},
        };
        runInNewContext(code, context);
        hands.push([context.handX, context.handY, context.handZ]);
      }
    }
    const parts = [];
    runInNewContext(weaponCode, {
      guarding: true, shieldOnlySpearGuard: shieldOnly, SPEAR_GUARD_POSE,
      spearPose: 1, spearThrustMotion: 0, mountedLancerAttackTilt: 0,
      combatMotion: 0, spearRearOffset: 0,
      weapon: { shaft: "shaft", tip: "tip", collar: "collar" }, weaponIndex: 0,
      setSoldierWeaponPart: (...args) => parts.push(args),
    });
    const shaft = parts[0];
    if (shieldOnly) {
      assert.deepEqual(hands[0], [-0.08, 1.18, -0.51]);
      assert.deepEqual(hands[2], hands[0]);
      assert.deepEqual(hands[1], shaft.slice(2, 5));
      assert.deepEqual(hands[3], hands[1]);
      assert.equal(shaft[5], -Math.PI / 2);
      assert.equal(shaft[13], 0);
    } else {
      assert.equal(shaft[13], SPEAR_GUARD_POSE.rotationZ);
    }
  }

  const mountedAttackParts = [];
  runInNewContext(weaponCode, {
    guarding: false, shieldOnlySpearGuard: false, SPEAR_GUARD_POSE,
    spearPose: 1, spearThrustMotion: 1, mountedLancerAttackTilt: 0.28,
    combatMotion: 0, spearRearOffset: 0,
    weapon: { shaft: "shaft", tip: "tip", collar: "collar" }, weaponIndex: 0,
    setSoldierWeaponPart: (...args) => mountedAttackParts.push(args),
  });
  assert.ok(mountedAttackParts[0][5] < -Math.PI / 2);

  for (const code of [skinCode, armorCode]) {
    const context = {
      npc: { weaponType: 1 },
      guarding: false,
      holdingShield: false,
      shieldOnlySpearGuard: false,
      mountedLancerAttackPose: true,
      side: -1,
      SPEAR_GUARD_POSE,
      SWORD_GUARD_POSE,
      inCombat: true,
      spearPose: 1,
      spearThrustMotion: 1,
      combatMotion: 0,
      spearRearOffset: 0,
      handX: -0.3,
      handY: 0.8,
      handZ: -0.3,
      npcArms: {},
      pairIndex: 0,
      shoulderX: -0.2,
      shoulderY: 0.96,
      setNPCPartBetween() {},
    };
    runInNewContext(code, context);
    assert.equal(context.handX, -0.3);
  }
});

test("mounted lancer attack stance is one-handed and tilts down only during a thrust", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  );
  const updateStart = source.indexOf("function updateNPCInstances(");
  const start = source.indexOf("  const mountedLancerAttackPose =", updateStart);
  const end = source.indexOf("  const fleeing =", start);
  assert.ok(start >= 0 && end > start);
  const code = `${source.slice(start, end)}\n({ mountedLancerAttackPose, mountedLancerAttackTilt });`;
  const getAttackPose = (npc, mountedNomad, inCombat, attackMotion) => {
    const mountedLancer = mountedNomad && npc.weaponType === 1;
    return runInNewContext(code, {
      npc, mountedLancer, inCombat, attackMotion,
      isPhysicallyInsideCity: actor => Boolean(actor.insideCentralCastle),
    });
  };

  const centralAttack = getAttackPose(
    { weaponType: 1, attackTimer: 0.5, insideCentralCastle: true }, true, true, 0.5,
  );
  assert.equal(centralAttack.mountedLancerAttackTilt, 0.2);
  const centralPeak = getAttackPose(
    { weaponType: 1, attackTimer: 0.5, insideCentralCastle: true }, true, true, 1,
  );
  const outerPeak = getAttackPose(
    { weaponType: 1, attackTimer: 0.5 }, true, true, 1,
  );
  const tipDrop = 1.26 * (
    Math.cos(-Math.PI / 2 + 0.2 - outerPeak.mountedLancerAttackTilt) -
    Math.cos(-Math.PI / 2 + 0.2 - centralPeak.mountedLancerAttackTilt)
  );
  assert.ok(tipDrop > 0.1 && tipDrop < 0.2);
  const mountedLancerPose =
    getAttackPose({ weaponType: 1, attackTimer: 0.5 }, true, true, 0.5);
  assert.equal(mountedLancerPose.mountedLancerAttackPose, true);
  assert.equal(mountedLancerPose.mountedLancerAttackTilt, 0.14);
  const attackStanceBetweenThrusts =
    getAttackPose({ weaponType: 1, attackTimer: 0 }, true, true, 0);
  assert.equal(attackStanceBetweenThrusts.mountedLancerAttackPose, true);
  assert.equal(attackStanceBetweenThrusts.mountedLancerAttackTilt, 0);
  for (const pose of [
    getAttackPose({ weaponType: 1, attackTimer: 0.5 }, false, true, 1),
    getAttackPose({ weaponType: 3, attackTimer: 0.5 }, true, true, 1),
    getAttackPose({ weaponType: 1, attackTimer: 0.5 }, true, false, 1),
  ]) {
    assert.equal(pose.mountedLancerAttackPose, false);
    assert.equal(pose.mountedLancerAttackTilt, 0);
  }

  const sourcePoseStart = source.indexOf("  const spearUsingBothHands =", updateStart);
  const sourcePoseEnd = source.indexOf(";", sourcePoseStart);
  const handsTogether = runInNewContext(
    `${source.slice(sourcePoseStart, sourcePoseEnd + 1)}\nspearUsingBothHands;`,
    { npc: { weaponType: 1 }, spearPose: 1, mountedLancerAttackPose: true },
  );
  const handsTogetherWhenNotAttacking = runInNewContext(
    `${source.slice(sourcePoseStart, sourcePoseEnd + 1)}\nspearUsingBothHands;`,
    { npc: { weaponType: 1 }, spearPose: 1, mountedLancerAttackPose: false },
  );
  assert.equal(handsTogether, false);
  assert.equal(handsTogetherWhenNotAttacking, true);
});

test("mounted lancer grips the reins with the free hand except while guarding", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  const mountedLancerReins =");
  const end = source.indexOf(";", start);
  assert.ok(start >= 0 && end > start);
  const code = `${source.slice(start, end + 1)}\nmountedLancerReins;`;
  const pose = (mountedLancer, guarding, holdingShield, holdingTorch = false) =>
    runInNewContext(code, { mountedLancer, guarding, holdingShield, holdingTorch });

  assert.equal(pose(true, false, false), true);
  assert.equal(pose(true, true, false), false);
  assert.equal(pose(true, false, true), false);
  assert.equal(pose(true, false, false, true), false);
  assert.equal(pose(false, false, false), false);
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
    beginNPCGuard, canNPCGuard, hasRangedShieldGuard, isGuardThreatInFront, tryNPCGuard, NPC_GUARD_DURATION,
    npcCrowd: [attacker, npc], pendingGuardHits: new Map(), nextGuardHitId: 0,
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    getNPCCombatTarget: (index) => index === player.index ? player : [attacker, npc][index],
    random: () => 0.1, canAttackPlayer: () => true, getNPCFaction: () => "enemy",
    isRangedSoldier: () => false, isArmedNPC: () => false, isCastleDefender: () => false,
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

test("visible nomad spearmen can block arrows with a shield", () => {
  const { context, attacker, npc } = makeHarness();
  npc.role = "bandit";
  npc.faction = "nomad-bandit";
  npc.weaponType = 1;
  context.resolve(attacker, npc, 15, true, true, true);
  assert.equal(npc.health, 99);
  npc.carriesShield = false;
  context.resolve(attacker, npc, 15, true, true, true);
  assert.equal(npc.health, 89);
});

test("a killed rider releases its living mount", () => {
  const { context, attacker, npc } = makeHarness();
  npc.role = "bandit";
  npc.faction = "nomad-bandit";
  npc.mount = createNomadMountState();
  npc.health = 1;
  Object.assign(context, {
    releaseNomadMount,
    corpseLifetime: 300,
    gateCloserIndex: -1,
    isCastleAttacker: () => false,
    updateNPCPopulationLabels() {},
    setNPCThought() {},
    enforceSceneCorpseLimit() {},
    syncOffscreenNPCWorld() {},
  });
  context.resolve(attacker, npc, 15, false, false, false);
  assert.equal(npc.alive, false);
  assert.equal(npc.mount.phase, "fleeing");
  assert.equal(npc.mount.revision, 1);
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
