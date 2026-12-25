import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { runtimeTuning } from "../src/config/runtime-tuning.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url), "utf8",
).replace(/\r\n/g, "\n");

function extract(name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

test("NPC weapons use the requested bonus before existing defense", () => {
  const attackStart = source.indexOf("function getNPCAttackDamage(");
  const attackEnd = source.indexOf("\n}", attackStart);
  assert.ok(attackStart >= 0 && attackEnd > attackStart);
  const attack = source.slice(attackStart, attackEnd + 2);
  const damage = extract("applyNPCDamage", "updateNPCProjectiles");
  const context = {
    npcWeaponAttackBonus: runtimeTuning.npcWeaponAttackBonus,
    npcSpearHeavyArmorBonus: runtimeTuning.npcSpearHeavyArmorBonus,
    npcSpearMountedBonus: runtimeTuning.npcSpearMountedBonus,
    isRangedSoldier: () => false,
    isArmedNPC: () => true,
    areArmedEnemies: () => false,
    spawnBloodEffect() {},
    getNPCDefense: (npc) => npc.defense,
  };
  runInNewContext(`${attack}\n${damage}\nthis.attack = getNPCAttackDamage; this.hit = applyNPCDamage;`, context);
  for (const [weaponType, rawDamage] of [[0, 13], [1, 13], [2, 16], [3, 13]]) {
    const attacker = { alive: true, role: "soldier", weaponType };
    const target = { alive: true, role: "soldier", weaponType: 0, health: 100, defense: 3 };
    assert.equal(context.attack(attacker), rawDamage);
    context.hit(attacker, target, context.attack(attacker), false);
    assert.equal(target.health, 100 - (rawDamage - 3));
  }
  const spear = { alive: true, role: "soldier", weaponType: 1 };
  for (const [armor, expectedDamage] of [[-1, 13], [0, 13], [1, 13], [2, 15]]) {
    const target = { alive: true, role: "bandit", soldierType: armor, health: 100, defense: 3 };
    context.hit(spear, target, context.attack(spear, target), false);
    assert.equal(target.health, 100 - (expectedDamage - 3));
  }
  assert.equal(context.attack({ weaponType: 0 }, { soldierType: 2 }), 13);
});

test("spears add three damage to mounted NPCs and horses without changing other targets", () => {
  const attackStart = source.indexOf("function getNPCAttackDamage(");
  const attackEnd = source.indexOf("\n}", attackStart);
  const context = {
    npcWeaponAttackBonus: runtimeTuning.npcWeaponAttackBonus,
    npcSpearHeavyArmorBonus: runtimeTuning.npcSpearHeavyArmorBonus,
    npcSpearMountedBonus: runtimeTuning.npcSpearMountedBonus,
  };
  runInNewContext(`${source.slice(attackStart, attackEnd + 2)}\nthis.attack = getNPCAttackDamage;`, context);
  const spear = { weaponType: 1 };
  const rider = { soldierType: 0, mount: { phase: "mounted" } };
  assert.equal(context.attack(spear, rider), 16);
  assert.equal(context.attack(spear, { ...rider, soldierType: 2 }), 18);
  assert.equal(context.attack(spear, { nomadMounted: true }), 16);
  assert.equal(context.attack(spear, { isLordHorse: true }), 16);
  assert.equal(context.attack(spear, { isNomadMount: true }), 16);
  assert.equal(context.attack(spear, { role: "horse" }), 16);
  assert.equal(context.attack(spear, { mount: { phase: "dead" } }), 13);
  assert.equal(context.attack(spear, { isPlayer: true, mount: { phase: "mounted" } }), 13);
  assert.equal(context.attack({ weaponType: 0 }, rider), 13);
});

test("offscreen melee damage includes the heavy armor bonus without changing ranged damage", () => {
  const attackStart = source.indexOf("function getNPCAttackDamage(");
  const attackEnd = source.indexOf("\n}", attackStart);
  const actionStart = source.indexOf("        resolveCombatHit(\n          attacker, target,");
  const actionEnd = source.indexOf("\n        );", actionStart);
  assert.ok(attackStart >= 0 && attackEnd > attackStart && actionStart >= 0 && actionEnd > actionStart);
  const context = {
    npcWeaponAttackBonus: runtimeTuning.npcWeaponAttackBonus,
    npcSpearHeavyArmorBonus: runtimeTuning.npcSpearHeavyArmorBonus,
    npcSpearMountedBonus: runtimeTuning.npcSpearMountedBonus,
    attacker: { weaponType: 1 },
    target: { soldierType: 2 },
    action: { projectile: null },
    resolveCombatHit: (_attacker, _target, damage) => { context.damage = damage; },
  };
  const code = `${source.slice(attackStart, attackEnd + 2)}\n${source.slice(actionStart, actionEnd + "\n        );".length)}`;
  runInNewContext(code, context);
  assert.equal(context.damage, 15);
  context.action.projectile = {};
  runInNewContext(code, context);
  assert.equal(context.damage, 13);
});

test("offscreen spear actions apply the mounted bonus to either rider or horse", () => {
  const attackStart = source.indexOf("function getNPCAttackDamage(");
  const attackEnd = source.indexOf("\n}", attackStart);
  const actionStart = source.indexOf("      if (action.targetNomadMount) {", attackEnd);
  const actionEnd = source.indexOf("\n      if (gameOver)", actionStart);
  assert.ok(actionStart >= 0 && actionEnd > actionStart);
  const target = { mount: { phase: "mounted" } };
  const context = {
    npcWeaponAttackBonus: runtimeTuning.npcWeaponAttackBonus,
    npcSpearHeavyArmorBonus: runtimeTuning.npcSpearHeavyArmorBonus,
    npcSpearMountedBonus: runtimeTuning.npcSpearMountedBonus,
    attacker: { weaponType: 1 },
    target,
    action: { targetNomadMount: false, projectile: null },
    resolveCombatHit: (_attacker, _target, damage) => { context.damage = damage; },
    damageNomadMountedHorse: (_attacker, _target, damage) => { context.damage = damage; },
  };
  const code = `${source.slice(attackStart, attackEnd + 2)}\n${source.slice(actionStart, actionEnd)}`;
  runInNewContext(code, context);
  assert.equal(context.damage, 16);
  context.action.targetNomadMount = true;
  runInNewContext(code, context);
  assert.equal(context.damage, 16);
  context.action.projectile = {};
  runInNewContext(code, context);
  assert.equal(context.damage, 13);
});

test("visible spear strikes apply the heavy armor bonus", () => {
  const attackStart = source.indexOf("function getNPCAttackDamage(");
  const attackEnd = source.indexOf("\n}", attackStart);
  const progress = extract("updateNPCAttackProgress", "updateVisiblePlayerCombat");
  assert.ok(attackStart >= 0 && attackEnd > attackStart);
  const npc = {
    weaponType: 1, x: 0, z: 0, groundY: 0, aiState: "engage",
    attackTimer: 0.4, attackTargetIndex: 2, targetIndex: 2,
    attackResolved: false, renderActive: false,
  };
  const target = {
    x: 1, z: 0, groundY: 0, alive: true, renderActive: false, soldierType: 2,
  };
  const context = {
    npc, npcAttackDuration: 1,
    npcWeaponAttackBonus: runtimeTuning.npcWeaponAttackBonus,
    npcSpearHeavyArmorBonus: runtimeTuning.npcSpearHeavyArmorBonus,
    npcSpearMountedBonus: runtimeTuning.npcSpearMountedBonus,
    THREE: { MathUtils: { clamp: (x, min, max) => Math.max(min, Math.min(max, x)) } },
    getNPCCombatTarget: () => target,
    areArmedEnemies: () => true,
    canNPCFightTarget: () => true,
    isGateBlockingAttack: () => false,
    isTargetInForwardVision: () => true,
    getNPCMeleeAttackRange: () => 2.7,
    shouldAttackNomadMount: () => false,
    resolveCombatHit: (_attacker, _target, damage) => { context.damage = damage; },
    setNPCThought() {},
  };
  runInNewContext(
    `${source.slice(attackStart, attackEnd + 2)}\n${progress}\nupdateNPCAttackProgress(npc, 0);`,
    context,
  );
  assert.equal(context.damage, 15);
  target.soldierType = 0;
  target.mount = { phase: "mounted" };
  npc.attackTimer = 0.4;
  npc.attackTargetIndex = 2;
  npc.attackResolved = false;
  runInNewContext(
    `${source.slice(attackStart, attackEnd + 2)}\n${progress}\nupdateNPCAttackProgress(npc, 0);`,
    context,
  );
  assert.equal(context.damage, 16);
  context.shouldAttackNomadMount = () => true;
  context.damageNomadMountedHorse = (_attacker, _target, damage) => { context.damage = damage; };
  npc.attackTimer = 0.4;
  npc.attackTargetIndex = 2;
  npc.attackResolved = false;
  runInNewContext(
    `${source.slice(attackStart, attackEnd + 2)}\n${progress}\nupdateNPCAttackProgress(npc, 0);`,
    context,
  );
  assert.equal(context.damage, 16);
});
