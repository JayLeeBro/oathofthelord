import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "three";
import { createLordHorseLifecycle } from "../src/entities/lord-horse-lifecycle.js";
import { createCentralLordHorse } from "../src/world/central-lord-horse.js";
import { createHorseRiding } from "../src/entities/horse-riding.js";

test("horse damage, corpse expiry and five-minute respawn form one lifecycle", () => {
  const events = [];
  const horse = createLordHorseLifecycle({
    corpseLifetime: 300,
    onHealthChanged: (health) => events.push(["health", health]),
    onDeath: () => events.push(["death"]),
    onFall: (progress) => events.push(["fall", progress]),
    onCorpseExpired: () => events.push(["dispose"]),
    onRespawnDue: () => events.push(["respawn-due"]),
  });
  assert.equal(horse.health, 150);
  horse.damage(35);
  assert.equal(horse.health, 115);
  horse.damage(150);
  assert.equal(horse.alive, false);
  assert.equal(horse.damage(5), false);
  horse.update(0.4);
  assert.deepEqual(events.at(-1), ["fall", 0.5]);
  horse.update(299.59);
  assert.equal(events.some(([event]) => event === "dispose"), false);
  horse.update(0.02);
  assert.deepEqual(events.slice(-3), [["fall", 1], ["dispose"], ["respawn-due"]]);
  assert.equal(horse.respawn(), true);
  assert.equal(horse.health, 150);
  horse.update(10);
  assert.equal(events.filter(([event]) => event === "respawn-due").length, 1);
});

test("a longer corpse lifetime cannot respawn over an undisposed corpse", () => {
  const events = [];
  const horse = createLordHorseLifecycle({
    corpseLifetime: 350,
    onHealthChanged() {}, onDeath() {}, onFall() {},
    onCorpseExpired: () => events.push("dispose"),
    onRespawnDue: () => events.push("respawn"),
  });
  horse.damage(100);
  horse.update(300);
  assert.deepEqual(events, []);
  assert.equal(horse.respawn(), false);
  horse.update(50);
  assert.deepEqual(events, ["dispose", "respawn"]);
});

test("the lord's horse regenerates one health every 20 damage-free seconds", () => {
  const horse = createLordHorseLifecycle({
    corpseLifetime: 300,
    onHealthChanged() {}, onDeath() {}, onFall() {},
    onCorpseExpired() {}, onRespawnDue() {},
  });
  horse.damage(10);
  horse.update(19);
  assert.equal(horse.health, 140);

  horse.damage(5);
  horse.update(19);
  assert.equal(horse.health, 135);
  horse.update(1);
  assert.equal(horse.health, 136);
  horse.update(20);
  assert.equal(horse.health, 137);
});

test("forced dismount succeeds even without a free side and permits a replacement horse", () => {
  const player = new THREE.Group();
  const visual = new THREE.Group();
  const horse = new THREE.Group();
  horse.position.set(1, 0, 2);
  const changes = [];
  const riding = createHorseRiding({
    player, horse, playerVisual: visual, playerHeightScale: 1,
    setHorseBlocking() {}, canPlaceHorse: () => true, canDismountAt: () => false,
    getTerrainHeight: () => 0, maxStepHeight: 1,
    onMountedChange: (mounted) => changes.push(mounted),
  });
  assert.equal(riding.mount(), true);
  assert.equal(riding.dismount(), false);
  assert.equal(riding.forceDismount(), true);
  assert.equal(riding.mounted, false);
  assert.equal(visual.position.y, 0);
  assert.deepEqual(changes, [true, false]);
  riding.setHorse(null);
  assert.equal(riding.isNearby(0), false);
  const replacement = new THREE.Group();
  replacement.position.set(1, 0, 1);
  riding.setHorse(replacement);
  assert.equal(riding.mount(), true);
});

test("dead horse falls onto the ground and disposes its geometry and materials", () => {
  const horse = createCentralLordHorse();
  const geometries = new Set();
  const materials = new Set();
  horse.root.traverse((child) => {
    if (child.geometry) geometries.add(child.geometry);
    if (child.material) materials.add(child.material);
  });
  let disposedGeometries = 0;
  let disposedMaterials = 0;
  for (const geometry of geometries) geometry.addEventListener("dispose", () => { disposedGeometries += 1; });
  for (const material of materials) material.addEventListener("dispose", () => { disposedMaterials += 1; });
  horse.fall(1, 0);
  assert.equal(horse.root.rotation.z, Math.PI / 2);
  const bounds = new THREE.Box3().setFromObject(horse.root);
  assert.ok(bounds.min.y > -0.1 && bounds.min.y < 0.15, `corpse bottom: ${bounds.min.y}`);
  horse.dispose();
  assert.equal(disposedGeometries, geometries.size);
  assert.equal(disposedMaterials, materials.size);
});

test("visible enemies can select the mounted horse and drop it after dismount", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function updateVisiblePlayerCombat(");
  const end = source.indexOf("\nfunction findRecruitmentOfficerInteriorTarget(", start);
  assert.ok(start >= 0 && end > start);
  const targets = [];
  const horse = { index: 2147483646, isLordHorse: true, x: 1, z: 0, groundY: 0, alive: true };
  const player = { index: 2147483647, isPlayer: true, x: 1, z: 0, groundY: 1, alive: true };
  const context = {
    LORD_HORSE_COMBATANT_INDEX: horse.index, PLAYER_COMBATANT_INDEX: player.index,
    lordHorseCombatant: horse, playerCombatant: player, gameStarted: true,
    horseRiding: { mounted: true }, getNPCCombatTarget: () => null,
    areArmedEnemies: () => context.horseRiding.mounted,
    canNPCFightTarget: () => true, canTargetPlayer: () => true,
    getNPCFaction: () => "bandit", getNPCTargetVisionRange: () => 20,
    getNPCBaseVisionRange: () => 20, hasRangedLineOfSight: () => true,
    findVisibleArmedEnemy: () => null, engageNPC(_npc, target) { targets.push(target); },
  };
  runInNewContext(source.slice(start, end), context);
  const npc = {
    index: 2, x: 0, z: 0, groundY: 0, targetIndex: -1,
    playerCombatSightTimer: 0, aiState: "wander", goalX: 0, goalZ: 0,
    navPath: [], attackTargetIndex: -1,
  };
  assert.equal(context.updateVisiblePlayerCombat(npc, 0.5), true);
  assert.equal(targets[0], horse);
  context.horseRiding.mounted = false;
  assert.equal(context.updateVisiblePlayerCombat(npc, 0.5), false);
  assert.equal(npc.targetIndex, -1);
});

test("mounted horse protection follows the player's F4 vulnerability", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("const lordHorseCombatant = {");
  const end = source.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    LORD_HORSE_COMBATANT_INDEX: 2147483646,
    horseRiding: { mounted: true },
    playerCombatant: { invulnerable: true },
  };
  const horse = runInNewContext(`${source.slice(start, end + 3)}\nlordHorseCombatant;`, context);
  assert.equal(horse.invulnerable, true);
  context.playerCombatant.invulnerable = false;
  assert.equal(horse.invulnerable, false);
  context.playerCombatant.invulnerable = true;
  context.horseRiding.mounted = false;
  assert.equal(horse.invulnerable, false);
});

test("the protected mounted horse is not an enemy or included in worker combatants", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const enemiesStart = source.indexOf("function areArmedEnemies(");
  const enemiesEnd = source.indexOf("\n}", enemiesStart);
  const syncStart = source.indexOf("  if (gameStarted) {\n    combatants.push(playerCombatant);");
  const syncEnd = source.indexOf("\n  let expiredOffscreenStates;", syncStart);
  assert.ok(enemiesStart >= 0 && enemiesEnd > enemiesStart && syncStart >= 0 && syncEnd > syncStart);
  const horse = { isLordHorse: true, alive: true, invulnerable: true };
  const attacker = { alive: true };
  const context = {
    horseRiding: { mounted: true }, lordHorseLifecycle: { alive: true },
    lordHorseCombatant: horse, playerCombatant: {}, combatants: [], gameStarted: true,
    isArmedNPC: () => true, areOpposingFactions: () => true,
  };
  const areEnemies = runInNewContext(
    `${source.slice(enemiesStart, enemiesEnd + 2)}\nareArmedEnemies;`, context,
  );
  assert.equal(areEnemies(attacker, horse), false);
  runInNewContext(source.slice(syncStart, syncEnd), context);
  assert.deepEqual(context.combatants, [context.playerCombatant]);

  horse.invulnerable = false;
  assert.equal(areEnemies(attacker, horse), true);
  context.combatants.length = 0;
  runInNewContext(source.slice(syncStart, syncEnd), context);
  assert.deepEqual(context.combatants, [context.playerCombatant, horse]);
  context.horseRiding.mounted = false;
  assert.equal(areEnemies(attacker, horse), false);
});

test("visible enemies target the invulnerable rider instead of the protected horse", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function updateVisiblePlayerCombat(");
  const end = source.indexOf("\nfunction findRecruitmentOfficerInteriorTarget(", start);
  assert.ok(start >= 0 && end > start);
  const horse = { index: 2147483646, isLordHorse: true, invulnerable: true, alive: true, x: 1, z: 0, groundY: 0 };
  const player = { index: 2147483647, isPlayer: true, alive: true, x: 1, z: 0, groundY: 1 };
  const engaged = [];
  const context = {
    LORD_HORSE_COMBATANT_INDEX: horse.index, PLAYER_COMBATANT_INDEX: player.index,
    lordHorseCombatant: horse, playerCombatant: player, gameStarted: true,
    horseRiding: { mounted: true }, getNPCCombatTarget: () => null,
    areArmedEnemies: (_npc, target) => !target.invulnerable,
    canNPCFightTarget: () => true, canTargetPlayer: () => true,
    getNPCFaction: () => "bandit", getNPCTargetVisionRange: () => 20,
    getNPCBaseVisionRange: () => 20, hasRangedLineOfSight: () => true,
    findVisibleArmedEnemy: () => null, engageNPC(_npc, target) { engaged.push(target); },
  };
  runInNewContext(source.slice(start, end), context);
  const npc = {
    index: 2, x: 0, z: 0, groundY: 0, targetIndex: horse.index,
    playerCombatSightTimer: 0, aiState: "engage", goalX: 0, goalZ: 0,
    navPath: [], attackTargetIndex: horse.index,
  };
  assert.equal(context.updateVisiblePlayerCombat(npc, 0.5), false);
  assert.equal(npc.targetIndex, -1);
  assert.equal(context.updateVisiblePlayerCombat(npc, 0.5), true);
  assert.equal(engaged[0], player);
  npc.targetIndex = -1;
  horse.invulnerable = false;
  assert.equal(context.updateVisiblePlayerCombat(npc, 0.5), true);
  assert.equal(engaged[1], horse);
});

test("horse hits apply hostile damage without reducing the lord's health", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function applyNPCDamage(");
  const end = source.indexOf("\nfunction isProjectileSegmentBlocked(", start);
  assert.ok(start >= 0 && end > start);
  let health = 100;
  let bloodEffects = 0;
  const player = { health: 100 };
  const context = {
    lordHorseLifecycle: {
      damage(amount) {
        if (!Number.isFinite(amount) || amount <= 0 || health <= 0) return false;
        health -= amount;
        return true;
      },
    },
    areOpposingFactions: (attacker) => attacker.faction === "bandit",
    spawnBloodEffect() { bloodEffects += 1; },
  };
  runInNewContext(source.slice(start, end), context);
  const horse = { isLordHorse: true, alive: true };
  context.applyNPCDamage({ faction: "lord" }, horse, 10);
  assert.equal(health, 100);
  assert.equal(bloodEffects, 0);
  horse.invulnerable = true;
  context.applyNPCDamage({ faction: "bandit" }, horse, 25);
  assert.equal(health, 100);
  assert.equal(bloodEffects, 0);
  horse.invulnerable = false;
  context.applyNPCDamage({ faction: "bandit" }, horse, 25);
  assert.equal(health, 75);
  assert.equal(bloodEffects, 1);
  context.applyNPCDamage({ faction: "bandit" }, horse, 0);
  assert.equal(health, 75);
  assert.equal(bloodEffects, 1);
  assert.equal(player.health, 100);
});

test("death unregisters the horse, disposes its corpse and registers a new horse on the west side", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("let lordHorseDeathGroundY = 0;");
  const end = source.indexOf("\nlet horseUnstickPromptShown", start);
  assert.ok(start >= 0 && end > start);
  const scene = new THREE.Group();
  const oldRoot = new THREE.Group();
  oldRoot.position.set(10, 0, 20);
  scene.add(oldRoot);
  let disposed = false;
  let unregistered = 0;
  let newHorse = null;
  const timers = [];
  const notices = [];
  const context = {
    createLordHorseLifecycle, LORD_HORSE_MAX_HEALTH: 150,
    LORD_HORSE_COMBATANT_INDEX: 2147483646, corpseLifetime: 300,
    centralLordHorse: {
      root: oldRoot,
      fall(progress) { oldRoot.rotation.z = progress * Math.PI / 2; },
      dispose() { oldRoot.removeFromParent(); disposed = true; },
    },
    lordHorseHealthValue: {}, lordHorseHealthBar: {},
    horseUnstick: { cancel() {} },
    horseRiding: {
      forceDismount() { return true; },
      setHorse(root) { this.horse = root; },
    },
    jumpVelocity: -4, playerGrounded: false,
    unregisterCentralHorse() { unregistered += 1; oldRoot.removeFromParent(); },
    syncCentralHorseObstacles() {}, scene, npcCrowd: [],
    clearRetiredNPCTargets() {}, syncOffscreenNPCWorld() {},
    showToast: (message) => notices.push(message),
    setTimeout(callback) { timers.push(callback); return timers.length; },
    gameStarted: true, document: { hidden: false },
    getTerrainHeight: () => 0, getPlayerSurfaceHeight: () => 0,
    centralLordHorseX: -20, castleCenter: { z: 5 }, terrainDefaults: { maxStepHeight: 1 },
    performance: { now: () => 0 }, canRecoverHorseAt: () => true,
    createCentralLordHorse() {
      newHorse = { root: new THREE.Group() };
      return newHorse;
    },
    sceneObjectRegistry: {
      registerSceneObject(root) { scene.add(root); return { collisionBoxes: [] }; },
    },
    navMeshObstacleBoxes: [], centralHorseRegistration: null,
    lordHorseGeneration: 0, lordHorseRespawnTimer: null,
  };
  runInNewContext(`${source.slice(start, end)}\nglobalThis.life = lordHorseLifecycle;`, context);
  context.life.damage(150);
  assert.equal(unregistered, 1);
  assert.equal(context.horseRiding.horse, null);
  assert.equal(context.jumpVelocity, 0);
  assert.equal(context.playerGrounded, true);
  assert.equal(oldRoot.parent, scene);
  context.life.update(300);
  assert.equal(disposed, true);
  assert.equal(context.centralLordHorse, null);
  assert.equal(timers.length, 1);
  timers.shift()();
  assert.equal(context.life.health, 150);
  assert.equal(context.horseRiding.horse, newHorse.root);
  assert.deepEqual(newHorse.root.position.toArray(), [-20, 0, 5]);
  assert.equal(context.lordHorseGeneration, 1);
  assert.equal(notices.length, 2);
});
