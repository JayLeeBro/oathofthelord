import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { canAttackPlayer, canPlayerAttackNPC, canTargetPlayer, PLAYER_COMBATANT_INDEX, updatePlayerCombatMotion } from "../src/entities/player-combat-target.js";
import { createPlayerHitAudio } from "../src/render/player-hit-audio.js";
import { closerCombatTarget } from "../src/entities/npc-combat-targeting.js";
import { isRangedSoldier } from "../src/entities/npc-ranged-recovery.js";
import { bowArrowSpeed, calculateProjectileVelocity, crossbowBoltSpeed, projectileGravity } from "../src/core/ballistics.js";
import { combat } from "../src/config/game-config.js";
import { getNomadRiderHeightOffset } from "../src/entities/nomad-rider-height.js";
import { createNomadMountState, damageNomadMount } from "../src/entities/nomad-mount.js";
import { createNomadMountCorpses } from "../src/core/nomad-mount-corpses.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");

function extract(start, end) {
  return source.slice(source.indexOf(`function ${start}(`), source.indexOf(`function ${end}(`));
}

test("the lord starts with 160 health and 5 defense", () => {
  const start = source.indexOf("const playerCombatant = {");
  const end = source.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    combat, PLAYER_COMBATANT_INDEX,
    player: { position: { x: 0, y: 0, z: 0 } },
    thirdPersonTestMode: true, playerEnemyMode: false, playerTestVulnerable: false,
  };
  const player = runInNewContext(
    `${source.slice(start, end + 3)}\nplayerCombatant;`,
    context,
  );
  assert.equal(player.defense, 5);
  assert.equal(player.maxHealth, 160);
  assert.equal(player.health, 160);
  assert.equal(player.invulnerable, true);
  context.playerTestVulnerable = true;
  assert.equal(player.invulnerable, false);
  context.thirdPersonTestMode = false;
  assert.equal(player.invulnerable, false);
  assert.equal(canAttackPlayer({ alive: true, role: "bandit", weaponType: 0 }, "bandit"), false);
});

test("F4 cycles through hostile-invulnerable, hostile-vulnerable, and neutral-invulnerable states", () => {
  const start = source.indexOf("function advancePlayerEnemyTestMode(");
  const end = source.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start);
  const context = { playerEnemyMode: false, playerTestVulnerable: false };
  runInNewContext(
    `${source.slice(start, end)}\nthis.advance = advancePlayerEnemyTestMode;`,
    context,
  );

  assert.equal(context.advance(), "enemy-invulnerable");
  assert.deepEqual([context.playerEnemyMode, context.playerTestVulnerable], [true, false]);
  assert.equal(context.advance(), "enemy-vulnerable");
  assert.deepEqual([context.playerEnemyMode, context.playerTestVulnerable], [true, true]);
  assert.equal(context.advance(), "neutral");
  assert.deepEqual([context.playerEnemyMode, context.playerTestVulnerable], [false, false]);
  assert.equal(context.advance(), "enemy-invulnerable");
});

test("F4 hostile hits play the existing player injury sound without bypassing test invulnerability", () => {
  const code = extract("applyNPCDamage", "updateNPCProjectiles");
  const player = {
    isPlayer: true, alive: true, invulnerable: true, testEnemyMode: true,
    faction: "lord", health: 100, maxHealth: 100, defense: 5,
  };
  const attacker = {
    alive: true, role: "soldier", weaponType: 0, faction: "bandit",
  };
  let sounds = 0;
  const context = {
    attacker, player, canAttackPlayer, canTargetPlayer,
    getNPCFaction: (unit) => unit.faction,
    playerHealthLabel: {}, playerHealthBar: {},
    playerHitAudio: { play() { sounds += 1; } }, effectsVolume: 1,
  };

  runInNewContext(`${code}\napplyNPCDamage(attacker, player, 20);`, context);

  assert.equal(player.health, 100);
  assert.equal(sounds, 1);
});

test("the lord health HUD starts with a full bar and displays the configured health", () => {
  const start = source.indexOf("playerHealthLabel.textContent =");
  const end = source.indexOf("\nfunction getNPCCombatTarget(", start);
  assert.ok(start >= 0 && end > start);
  const playerHealthLabel = {};
  const playerHealthBar = {};
  runInNewContext(source.slice(start, end), {
    playerCombatant: { health: combat.playerMaxHealth, maxHealth: combat.playerMaxHealth },
    playerHealthLabel,
    playerHealthBar,
  });
  assert.equal(playerHealthLabel.textContent, "160 / 160");
  assert.equal(playerHealthBar.max, 160);
  assert.equal(playerHealthBar.value, 160);

  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const hud = html.indexOf('<div class="player-health-hud">');
  assert.ok(hud > html.indexOf("</header>"));
  assert.ok(hud < html.indexOf('<footer class="bottom-bar">'));
  assert.match(html, /<progress id="player-health-bar"[^>]*aria-label="領主生命值"/);
});

test("test-mode invulnerability blocks attacks while normal mode allows armed enemies", () => {
  const npc = { alive: true, role: "soldier", weaponType: 0 };
  const player = { isPlayer: true, alive: true, invulnerable: false };
  assert.equal(canAttackPlayer(npc, "frostwolf-clan", player), true);
  assert.equal(canAttackPlayer({ ...npc, role: "bandit" }, "bandit", player), true);
  assert.equal(canAttackPlayer(npc, "frostwolf-clan", { ...player, invulnerable: true }), false);
  assert.equal(canAttackPlayer(npc, "lord", player), false);
  assert.equal(canAttackPlayer({ ...npc, role: "civilian" }, "frostwolf-clan", player), false);
  assert.equal(canAttackPlayer({ ...npc, alive: false }, "frostwolf-clan", player), false);
  assert.equal(canAttackPlayer({ ...npc, weaponType: -1 }, "frostwolf-clan", player), false);
  assert.equal(canAttackPlayer(npc, "bandit", { ...player, alive: false }), false);
});

test("F4 enemy mode lets armed NPCs target the invulnerable player without enabling damage", () => {
  const npc = { alive: true, role: "soldier", weaponType: 0 };
  const player = {
    isPlayer: true, alive: true, invulnerable: true, testEnemyMode: true,
  };

  assert.equal(canTargetPlayer(npc, "lord", player), false);
  assert.equal(canTargetPlayer(npc, "frostwolf-clan", player), true);
  assert.equal(canTargetPlayer(npc, "civilian", player), false);
  assert.equal(canTargetPlayer({ ...npc, role: "civilian" }, "lord", player), false);
  assert.equal(canTargetPlayer({ ...npc, weaponType: -1 }, "lord", player), false);
  assert.equal(canTargetPlayer(npc, "lord", { ...player, alive: false }), false);
  assert.equal(canAttackPlayer(npc, "lord", player), false);
});

test("lord damage applies defense, updates health and ends the game at zero", () => {
  const code = extract("applyNPCDamage", "updateNPCProjectiles");
  const player = {
    isPlayer: true, alive: true, invulnerable: false,
    defense: 5, health: 160, maxHealth: 160,
  };
  const attacker = { role: "bandit", alive: true, weaponType: 0, faction: "bandit" };
  const playerHealthLabel = {};
  const playerHealthBar = { max: 160, value: 160 };
  const defeats = [];
  let blood = 0;
  const playerHealthRegenTimer = 27;
  const context = {
    attacker, player, playerHealthLabel, playerHealthBar, canAttackPlayer,
    playerHealthRegenTimer,
    getNPCFaction: (unit) => unit.faction,
    spawnBloodEffect: () => { blood += 1; },
    playerHitAudio: { play() {} }, effectsVolume: 1,
    finishTerritoryGame: (reason) => defeats.push(reason),
  };
  runInNewContext(`${code}\napplyNPCDamage(attacker, player, 15);`, context);
  assert.equal(player.health, 150);
  assert.equal(playerHealthLabel.textContent, "150 / 160");
  assert.equal(playerHealthBar.value, 150);
  assert.equal(context.playerHealthRegenTimer, 0);
  assert.equal(blood, 1);
  player.invulnerable = true;
  context.playerHealthRegenTimer = 22;
  runInNewContext("applyNPCDamage(attacker, player, 500);", context);
  assert.equal(player.health, 150);
  assert.equal(playerHealthBar.value, 150);
  assert.equal(context.playerHealthRegenTimer, 22);
  assert.equal(blood, 1);
  player.invulnerable = false;
  runInNewContext("applyNPCDamage(attacker, player, 500); applyNPCDamage(attacker, player, 500);", context);
  assert.equal(player.health, 0);
  assert.equal(player.alive, false);
  assert.equal(playerHealthLabel.textContent, "0 / 160");
  assert.equal(playerHealthBar.value, 0);
  assert.deepEqual(defeats, ["lord"]);
});

test("the lord regenerates one health every 30 active seconds up to the maximum", () => {
  const code = extract("updatePlayerHealthRegeneration", "applyNPCDamage");
  const playerCombatant = { alive: true, health: 158, maxHealth: 160 };
  const playerHealthLabel = {};
  const playerHealthBar = { value: 158 };
  const context = {
    PLAYER_HEALTH_REGEN_INTERVAL: 30,
    playerHealthRegenTimer: 0,
    playerCombatant,
    playerHealthLabel,
    playerHealthBar,
    gameStarted: true,
    gameOver: false,
  };
  runInNewContext(`${code}\nupdatePlayerHealthRegeneration(29.5);`, context);
  assert.equal(playerCombatant.health, 158);
  runInNewContext("updatePlayerHealthRegeneration(0.5);", context);
  assert.equal(playerCombatant.health, 159);
  assert.equal(playerHealthLabel.textContent, "159 / 160");
  assert.equal(playerHealthBar.value, 159);
  runInNewContext("updatePlayerHealthRegeneration(30);", context);
  assert.equal(playerCombatant.health, 160);
  assert.equal(context.playerHealthRegenTimer, 0);
  runInNewContext("updatePlayerHealthRegeneration(30);", context);
  assert.equal(playerCombatant.health, 160);
  assert.equal(context.playerHealthRegenTimer, 0);
});

test("visible enemies can target an unarmed lord outside test mode", () => {
  const npc = {
    alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, groundY: 0, aiState: "patrol", goalX: 20, goalZ: 5,
    targetIndex: -1, navPath: [], playerCombatSightTimer: 0,
  };
  const playerCombatant = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, invulnerable: false,
    weaponType: -1, x: 3, z: 0, groundY: 0,
  };
  let engaged = false;
  const context = {
    npc, playerCombatant, PLAYER_COMBATANT_INDEX, canAttackPlayer, canTargetPlayer, gameStarted: true,
    getNPCFaction: (unit) => unit.faction, canNPCFightTarget: () => true,
    getNPCBaseVisionRange: () => 28, getNPCTargetVisionRange: () => 28,
    hasRangedLineOfSight: () => true, findVisibleArmedEnemy: () => null,
    engageNPC: () => { engaged = true; },
  };
  const code = extract("updateVisiblePlayerCombat", "updateNPCBrain");
  assert.equal(runInNewContext(`${code}\nupdateVisiblePlayerCombat(npc, 0.1);`, context), true);
  assert.equal(npc.targetIndex, PLAYER_COMBATANT_INDEX);
  assert.equal(engaged, true);
  playerCombatant.invulnerable = true;
  assert.equal(runInNewContext("updateVisiblePlayerCombat(npc, 0.1);", context), false);
  assert.equal(npc.targetIndex, -1);
});

test("a visible melee strike damages an unarmed lord and test mode blocks the same strike", () => {
  const npc = {
    alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, groundY: 0, aiState: "engage", targetIndex: PLAYER_COMBATANT_INDEX,
    attackTargetIndex: PLAYER_COMBATANT_INDEX, attackResolved: false,
    attackTimer: 0.4, heading: 0, renderActive: true,
  };
  const player = {
    isPlayer: true, alive: true, invulnerable: false, role: "soldier", faction: "lord",
    weaponType: -1, x: 1, z: 0, groundY: 0, health: 160, maxHealth: 160, defense: 5,
  };
  const context = {
    npc, player, canAttackPlayer, canTargetPlayer, playerHealthLabel: {}, playerHealthBar: {},
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    getNPCFaction: (unit) => unit.faction,
    areOpposingFactions: (a, b) => a.faction !== b.faction,
    isBanditCitizenTarget: () => false,
    getNPCCombatTarget: () => player, canNPCFightTarget: () => true,
    isGateBlockingAttack: () => false, isTargetInForwardVision: () => true,
    getNPCMeleeAttackRange: () => 1.5, getNPCAttackDamage: () => 15,
    npcAttackDuration: 0.5, playWeaponSound() {}, spawnBloodEffect() {},
    playerHitAudio: null, effectsVolume: 1, setNPCThought() {},
    resolveCombatHit: (...args) => context.applyNPCDamage(...args),
  };
  const armedStart = source.indexOf("function isArmedNPC(");
  const armedEnd = source.indexOf("\n}", armedStart) + 2;
  const enemiesStart = source.indexOf("function areArmedEnemies(");
  const enemiesEnd = source.indexOf("\n}", enemiesStart) + 2;
  const code =
    source.slice(armedStart, armedEnd) + "\n" +
    source.slice(enemiesStart, enemiesEnd) + "\n" +
    extract("applyNPCDamage", "updateNPCProjectiles") +
    extract("updateNPCAttackProgress", "updateVisiblePlayerCombat");
  runInNewContext(`${code}\nupdateNPCAttackProgress(npc, 0.2);`, context);
  assert.equal(player.health, 150);
  player.invulnerable = true;
  npc.attackTargetIndex = PLAYER_COMBATANT_INDEX;
  npc.attackResolved = false;
  npc.attackTimer = 0.4;
  runInNewContext("updateNPCAttackProgress(npc, 0.2);", context);
  assert.equal(player.health, 150);
});

test("player combat velocity follows actual movement and stops at obstacles", () => {
  const player = { x: 1, z: -2 };
  updatePlayerCombatMotion(player, 0, 0, 0.5);
  assert.equal(player.moving, true);
  assert.equal(player.motionVelocityX, 2);
  assert.equal(player.motionVelocityZ, -4);
  updatePlayerCombatMotion(player, 1, -2, 0.5);
  assert.equal(player.moving, false);
  assert.equal(player.motionVelocityX, 0);
  assert.equal(player.motionVelocityZ, 0);
  player.x = 0;
  updatePlayerCombatMotion(player, 1, -2, 0.5);
  assert.equal(player.motionVelocityX, -2);
});

test("visible ranged aim uses the player's current direction only when leading", () => {
  const code = extract("getNPCProjectileAim", "hasClearProjectileTrajectory");
  const shooter = { weaponType: 2, x: 0, z: 0, groundY: 0, heading: 0, rangedLeadTarget: true };
  const target = {
    index: PLAYER_COMBATANT_INDEX, x: 10, z: 0, groundY: 0, moving: true,
    motionVelocityX: 0, motionVelocityZ: 4,
  };
  const velocities = [];
  const context = {
    shooter, target, elapsed: 0, crossbowBoltSpeed: 28, bowArrowSpeed: 34,
    projectileGravity: 9.8, getNomadRiderHeightOffset,
    calculateProjectileVelocity(_origin, _target, velocity) {
      velocities.push(velocity.z);
      return { x: 1, y: 0, z: velocity.z };
    },
  };
  runInNewContext(`${code}\ngetNPCProjectileAim(shooter, target);`, context);
  target.motionVelocityZ = -4;
  runInNewContext("getNPCProjectileAim(shooter, target);", context);
  shooter.rangedLeadTarget = false;
  runInNewContext("getNPCProjectileAim(shooter, target);", context);
  assert.deepEqual(velocities, [4, -4, 0]);
});

test("visible crossbow bolts use the reduced speed", () => {
  const shooter = { weaponType: 2, x: 0, z: 0, groundY: 0, heading: 0 };
  const target = { index: 2, x: 25, z: 0, groundY: 0, moving: false };
  const code = extract("getNPCProjectileAim", "hasClearProjectileTrajectory");
  const aim = runInNewContext(`${code}\ngetNPCProjectileAim(shooter, target);`, {
    shooter, target, elapsed: 0, crossbowBoltSpeed, bowArrowSpeed,
    projectileGravity, calculateProjectileVelocity, getNomadRiderHeightOffset,
  });
  const distance = Math.hypot(
    target.x - aim.origin.x,
    target.groundY + 0.82 - aim.origin.y,
    target.z - aim.origin.z,
  );
  assert.ok(aim.velocity.flightTime < distance / 42);
  assert.ok(Math.abs(distance / aim.velocity.flightTime - 57) < 1e-6);
});

test("visible projectile aim and its cache follow both riders mounting and dismounting", () => {
  const code = extract("getNPCProjectileAim", "hasClearProjectileTrajectory");
  const makeRider = (index, x) => ({
    index, x, z: 0, groundY: 0, heading: 0, scale: 0.9, alive: true,
    weaponType: 3, nomadBandit: true, mount: { phase: "mounted" },
  });
  const shooter = makeRider(1, 0);
  const target = makeRider(2, 10);
  const elevations = [];
  const context = {
    shooter, target, elapsed: 0, bowArrowSpeed, crossbowBoltSpeed, projectileGravity,
    getNomadRiderHeightOffset,
    calculateProjectileVelocity(origin, destination) {
      elevations.push([origin.y, destination.y]);
      return { x: 1, y: 0, z: 0 };
    },
  };
  const aim = runInNewContext(`${code}\ngetNPCProjectileAim;`, context);
  aim(shooter, target);
  aim(shooter, target);
  assert.equal(elevations.length, 1);
  assert.ok(elevations[0][0] > 2);
  assert.ok(elevations[0][1] > 1.5);
  shooter.mount.phase = "dead";
  aim(shooter, target);
  target.mount.phase = "dead";
  aim(shooter, target);
  assert.equal(elevations.length, 3);
  assert.equal(elevations[1][0], 1.16);
  assert.equal(elevations[2][1], 0.82);
});

test("visible bandits ignore the player and keep their previous goal", () => {
  const npc = {
    alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, groundY: 0, aiState: "patrol", goalX: 20, goalZ: 5,
    targetIndex: -1, navPath: [{ x: 3, z: 1 }],
  };
  const playerCombatant = { index: PLAYER_COMBATANT_INDEX, x: 3, z: 0, groundY: 0 };
  let engaged = false;
  const context = {
    npc, playerCombatant, PLAYER_COMBATANT_INDEX, canAttackPlayer, canTargetPlayer,
    gameStarted: true,
    getNPCFaction: (unit) => unit.faction,
    canNPCFightTarget: () => true,
    getNPCBaseVisionRange: () => 28,
    getNPCTargetVisionRange: () => 28,
    hasRangedLineOfSight: () => true,
    findVisibleArmedEnemy: () => null,
    engageNPC: () => { engaged = true; },
  };
  const code = extract("updateVisiblePlayerCombat", "updateNPCBrain");
  assert.equal(runInNewContext(`${code}\nupdateVisiblePlayerCombat(npc, 0.1);`, context), false);
  assert.equal(engaged, false);
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.goalX, 20);
  assert.equal(npc.aiState, "patrol");
  npc.targetIndex = PLAYER_COMBATANT_INDEX;
  npc.playerCombatResumeAiState = "patrol";
  npc.playerCombatResumeGoalX = 20;
  npc.playerCombatResumeGoalZ = 5;
  assert.equal(runInNewContext("updateVisiblePlayerCombat(npc, 0.1);", context), false);
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.playerCombatResumeAiState, null);
  assert.equal(npc.goalX, 20);
});

test("visible bandits retain NPC targets and ignore the player", () => {
  const npc = {
    alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, groundY: 0, aiState: "patrol", goalX: 20, goalZ: 5,
    targetIndex: 2, navPath: [],
  };
  const playerCombatant = { index: PLAYER_COMBATANT_INDEX, x: 5, z: 0, groundY: 0 };
  const enemy = { index: 2, alive: true, x: 2, z: 0, groundY: 0 };
  let engaged = false;
  const context = {
    npc, playerCombatant, PLAYER_COMBATANT_INDEX, canAttackPlayer, canTargetPlayer, gameStarted: true,
    getNPCFaction: (unit) => unit.faction,
    getNPCCombatTarget: () => enemy,
    areArmedEnemies: () => true,
    canNPCFightTarget: () => true,
    getNPCBaseVisionRange: () => 28,
    getNPCTargetVisionRange: () => 28,
    hasRangedLineOfSight: () => true,
    findVisibleArmedEnemy: () => enemy,
    engageNPC: () => { engaged = true; },
  };
  const code = extract("updateVisiblePlayerCombat", "updateNPCBrain");
  assert.equal(runInNewContext(`${code}\nupdateVisiblePlayerCombat(npc, 0.3);`, context), false);
  assert.equal(npc.targetIndex, 2);
  npc.targetIndex = -1;
  assert.equal(runInNewContext("updateVisiblePlayerCombat(npc, 0.3);", context), false);
  assert.equal(engaged, false);
  enemy.x = 8;
  assert.equal(runInNewContext("updateVisiblePlayerCombat(npc, 0.3);", context), false);
  assert.equal(npc.targetIndex, -1);
});

test("engaged bandits switch to the nearest visible NPC instead of the player", () => {
  const npc = {
    x: 0, z: 0, groundY: 0, alive: true, role: "bandit",
    faction: "bandit", weaponType: 0,
  };
  const farEnemy = { index: 2, x: 8, z: 0, groundY: 0, alive: true };
  const nearEnemy = { index: 3, x: 3, z: 0, groundY: 0, alive: true };
  const playerCombatant = { index: PLAYER_COMBATANT_INDEX, x: 5, z: 0, groundY: 0, alive: true };
  const targets = new Map([[2, farEnemy], [3, nearEnemy], [PLAYER_COMBATANT_INDEX, playerCombatant]]);
  const context = {
    npc, farEnemy, playerCombatant, PLAYER_COMBATANT_INDEX,
    canAttackPlayer, canTargetPlayer, closerCombatTarget, gameStarted: true,
    getNPCFaction: (unit) => unit.faction,
    canNPCFightTarget: () => true,
    getNPCBaseVisionRange: () => 28,
    getNPCTargetVisionRange: () => 28,
    hasRangedLineOfSight: () => true,
    isGateBlockingAttack: () => false,
    hasClearProjectileTrajectory: () => false,
    isOutlyingWallGarrison: () => false,
    findVisibleArmedEnemy: () => nearEnemy,
    getNPCCombatTarget: (index) => targets.get(index),
  };
  const code = extract("getNearestVisibleCombatTarget", "engageNPC");
  assert.equal(runInNewContext(`${code}\ngetNearestVisibleCombatTarget(npc, farEnemy, 0.3);`, context), nearEnemy);
  playerCombatant.x = 1;
  assert.equal(runInNewContext("getNearestVisibleCombatTarget(npc, farEnemy, 0.3);", context), nearEnemy);
});

test("worker state handoff invalidates the visible combat target cache", () => {
  const npc = { alive: true, nearestCombatScanTimer: 0.2, nearestCombatTargetIndex: 4 };
  const state = {};
  const code = extract("applyNPCOffscreenState", "registerOffscreenNPCSimulation");
  runInNewContext(`${code}\napplyNPCOffscreenState(npc, state);`, { npc, state });
  assert.equal(npc.nearestCombatScanTimer, 0);
  assert.equal(npc.nearestCombatTargetIndex, -1);
});

test("a bandit cannot damage or trigger player-hit effects", () => {
  const code = extract("applyNPCDamage", "updateNPCProjectiles");
  const player = { isPlayer: true, health: 100 };
  let blood = 0;
  let sounds = 0;
  runInNewContext(`${code}\napplyNPCDamage(attacker, player, 50, false);`, {
    attacker: { role: "bandit", alive: true, weaponType: 0, faction: "bandit" },
    player, effectsVolume: 0.5, canAttackPlayer,
    getNPCFaction: (unit) => unit.faction,
    spawnBloodEffect: () => { blood += 1; },
    playerHitAudio: { play: () => { sounds += 1; } },
  });
  assert.equal(player.health, 100);
  assert.equal(blood, 0);
  assert.equal(sounds, 0);
});

test("offscreen ranged attacks launch a projectile instead of immediately hitting the player", () => {
  const start = source.indexOf("if (target.isPlayer && action.projectile)");
  const end = source.indexOf("if ((thirdPersonTestMode || godMapViewActive) && action.projectile)", start);
  const branch = source.slice(start, end);
  let launches = 0;
  let instantHits = 0;
  const attacker = { attackCooldown: 0 };
  runInNewContext(`for (const unused of [1]) { ${branch} instantHit(); }`, {
    attacker,
    target: { isPlayer: true },
    action: { projectile: {} },
    launchNPCProjectile: () => { launches += 1; return "launched"; },
    confirmOffscreenRangedShot() {},
    instantHit: () => { instantHits += 1; },
  });
  assert.equal(launches, 1);
  assert.equal(instantHits, 0);
});

test("player injury recordings load locally, respect volume, and limit overlapping cries", async () => {
  let started = 0;
  const requested = [];
  const context = {
    currentTime: 1, state: "running", destination: {},
    decodeAudioData: async () => ({}),
    createBufferSource: () => ({
      connect() {}, disconnect() {}, addEventListener() {},
      start() { started += 1; },
    }),
    createGain: () => ({ gain: {}, connect() {}, disconnect() {} }),
  };
  const sound = createPlayerHitAudio(context, async (url) => {
    requested.push(url);
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
  });
  sound.play(0.5);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requested.length, 3);
  assert.ok(requested.every((path) => path.includes("/assets/audio/player-hit-")));
  assert.equal(started, 1);
  sound.play(0.5);
  assert.equal(started, 1);
  context.currentTime += 0.6;
  sound.play(0);
  assert.equal(started, 1);
  sound.play(0.5);
  assert.equal(started, 2);
});

test("player injury audio module loads when evaluated from a non-file module URL", async () => {
  const audioSource = readFileSync(
    new URL("../src/render/player-hit-audio.js", import.meta.url),
    "utf8",
  );
  const encoded = Buffer.from(audioSource).toString("base64");
  const module = await import(`data:text/javascript;base64,${encoded}`);
  assert.equal(typeof module.createPlayerHitAudio, "function");
});

test("player sword targets enemy-faction soldiers but not lord soldiers", () => {
  const code = extract("findPlayerAttackTarget", "attackWithPlayerSword");
  const ally = { index: 1, alive: true, role: "soldier", faction: "lord", weaponType: 0, x: 0, z: -0.5, groundY: 0 };
  const enemy = { index: 2, alive: true, role: "soldier", faction: "frostwolf-clan", weaponType: -1, x: 0, z: -1, groundY: 0 };
  class Vector3 { constructor() { this.x = 0; this.y = 0; this.z = -1; } }
  const context = {
    npcCrowd: [ally, enemy],
    player: { position: { x: 0, y: 0, z: 0 } },
    playerCombatant: { groundY: 0 },
    camera: { updateMatrixWorld() {}, getWorldDirection() {} },
    THREE: { Vector3 },
    canPlayerAttackNPC,
    getNPCFaction: (npc) => npc.faction,
  };
  assert.equal(runInNewContext(`${code}\nfindPlayerAttackTarget();`, context), enemy);
});

test("player sword aim distinguishes a mounted nomad horse from its rider", () => {
  const code = extract("findPlayerAttackTarget", "attackWithPlayerSword");
  const rider = {
    index: 4, alive: true, role: "bandit", faction: "nomad-bandit",
    x: 0, z: -1.5, groundY: 0, scale: 1,
    nomadBandit: true, mount: createNomadMountState(),
  };
  class Vector3 { constructor() { this.x = 0; this.y = 0; this.z = -1; } }
  const aim = { x: 0, y: 0, z: -1 };
  const result = {};
  const context = {
    npcCrowd: [rider], result,
    player: { position: { x: 0, y: 0, z: 0 } },
    playerCombatant: { groundY: 0 },
    camera: { updateMatrixWorld() {}, getWorldDirection: (out) => Object.assign(out, aim) },
    THREE: { Vector3 }, canPlayerAttackNPC, getNomadRiderHeightOffset,
    getNPCFaction: (npc) => npc.faction,
  };
  runInNewContext(`${code}\nthis.select = () => findPlayerAttackTarget(result);`, context);
  assert.equal(context.select(), rider);
  assert.equal(result.hitMount, true);

  const dy = rider.groundY + 1.05 + getNomadRiderHeightOffset(rider) - 1.2;
  const length = Math.hypot(dy, rider.z);
  aim.y = dy / length;
  aim.z = rider.z / length;
  assert.equal(context.select(), rider);
  assert.equal(result.hitMount, false);

  rider.mount.phase = "dead";
  aim.y = 0;
  aim.z = -1;
  assert.equal(context.select(), rider);
  assert.equal(result.hitMount, false);
  rider.alive = false;
  result.hitMount = true;
  assert.equal(context.select(), null);
  assert.equal(result.hitMount, false);
});

test("player sword damages the horse without damaging its rider and retains the corpse", () => {
  const attackCode = extract("attackWithPlayerSword", "damageGate");
  const mountDamageCode = extract("damageNomadMountedHorse", "updateNPCProjectiles");
  const rider = {
    index: 4, generation: 1, alive: true, role: "bandit", faction: "nomad-bandit",
    nomadBandit: true, renderActive: false, nomadHorseVisible: true,
    x: 0, z: -1, groundY: 0, heading: 0, health: 80, mount: createNomadMountState(),
  };
  rider.mount.health = 20;
  const hidden = [];
  const messages = [];
  let bloodEffects = 0;
  const corpses = createNomadMountCorpses({
    getWorker: () => null, isVisible: () => true, draw() {}, hide() {},
  });
  const context = {
    player: { position: { x: 0, y: 0, z: 0 } },
    playerCombatant: { index: PLAYER_COMBATANT_INDEX, isPlayer: true, x: 0, z: 0 },
    playerSwordEquipped: true, playerSwordTransitionTimer: 0,
    playerAttackCooldown: 0, playerSwordHit: {}, gameStarted: true,
    isPlayerGuarding: () => false,
    findPlayerAttackTarget: (result) => { result.hitMount = true; return rider; },
    damageNomadMount, nomadMountCorpses: corpses, corpseLifetime: 3,
    nomadHorseInstances: { hide: (index) => hidden.push(index) },
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    window: { setTimeout() {} }, playWeaponSound() {}, showToast() {},
    spawnBloodEffect() { bloodEffects += 1; },
    resolveCombatHit() { throw new Error("The rider must not receive the horse's damage."); },
  };
  runInNewContext(
    `${mountDamageCode}\n${attackCode}\nthis.attack = attackWithPlayerSword; this.damageMount = damageNomadMountedHorse;`,
    context,
  );
  context.attack();
  assert.equal(rider.mount.health, 2);
  assert.equal(rider.health, 80);
  assert.equal(bloodEffects, 1);
  context.playerAttackCooldown = 0;
  context.attack();
  assert.equal(rider.health, 80);
  assert.equal(rider.mount.phase, "dead");
  assert.equal(bloodEffects, 2);
  assert.equal(context.damageMount({ x: -1, z: 0 }, rider, 10), false);
  assert.equal(bloodEffects, 2);
  assert.equal(rider.mountDetached, true);
  assert.deepEqual(hidden, [rider.index]);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].states[0].mountDetached, true);
  corpses.tickVisible(0.5, 1);
  assert.equal(rider.mount.corpseRemaining, 2.5);
});

test("a dead nomad rider leaves its horse fleeing away from the attacker", () => {
  const start = source.indexOf("function getNomadMountEscapeGoal(");
  const end = source.indexOf("\nfunction updateNPCProjectiles(", start);
  assert.ok(start >= 0 && end > start);
  const target = {
    index: 4, generation: 1, alive: true, role: "bandit", profession: "citizen",
    faction: "nomad-bandit", nomadBandit: true, weaponType: 0,
    x: 0, z: 0, groundY: 0, heading: 0, scale: 1, speed: 1,
    health: 1, defense: 0, navPath: [], patrolSquadId: -1,
    targetIndex: -1, attackTargetIndex: -1, mount: createNomadMountState(),
  };
  const attacker = { index: 9, alive: true, faction: "lord", x: -2, z: 0, targetIndex: -1 };
  const manager = createNomadMountCorpses({
    getWorker: () => null,
    isVisible: () => true,
    createNavigation: () => ({}),
    draw() {}, hide() {},
  });
  const context = {
    target, attacker, nomadMountCorpses: manager,
    THREE: { MathUtils: { clamp: (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value)) } },
    getNPCFaction: (unit) => unit.faction,
    getNPCDefense: (unit) => unit.defense,
    isArmedNPC: () => false,
    isCastleAttacker: () => false,
    gateDestroyed: true,
    gateCloserIndex: -1,
    corpseLifetime: 3,
    random: () => 0.5,
    spawnBloodEffect() {},
    updateNPCPopulationLabels() {},
    enforceSceneCorpseLimit() {},
    syncOffscreenNPCWorld() {},
    setNPCThought() {},
  };
  runInNewContext(`${source.slice(start, end)}\napplyNPCDamage(attacker, target, 2);`, context);
  let escapedMount = null;
  manager.forEach((mount) => { escapedMount = mount; });
  assert.equal(target.alive, false);
  assert.equal(target.mount.phase, "fleeing");
  assert.equal(target.mountDetached, true);
  assert.deepEqual([target.x, target.z], [0, 0]);
  assert.equal(escapedMount.x, 0);
  assert.equal(escapedMount.goalX, 36);
  assert.equal(escapedMount.goalZ, 0);
});

test("a player sword hit damages a soldier without provoking retaliation", () => {
  const damageCode = extract("applyNPCDamage", "updateNPCProjectiles");
  const attackCode = extract("attackWithPlayerSword", "damageGate");
  const enemy = {
    alive: true, role: "soldier", weaponType: 0, defense: 3, health: 100,
    faction: "frostwolf-clan", aiState: "patrol", goalX: 20, goalZ: 5,
    navPath: [], patrolSquadId: -1,
    fireSeatIndex: -1,
  };
  const playerCombatant = { index: PLAYER_COMBATANT_INDEX, alive: true, isPlayer: true };
  const context = {
    enemy, playerCombatant,
    player: { position: { x: 0, y: 0, z: 0 } },
    playerSwordEquipped: true, playerSwordTransitionTimer: 0,
    playerAttackCooldown: 0, playerSwordHit: {}, gameStarted: true,
    isPlayerGuarding: () => false,
    resolveCombatHit: (...args) => context.applyNPCDamage(...args),
    window: { setTimeout() {} },
    playWeaponSound() {}, showToast() {}, spawnBloodEffect() {},
    findPlayerAttackTarget: () => enemy,
    canAttackPlayer, canTargetPlayer, getNPCFaction: (unit) => unit.faction,
    isArmedNPC: () => true,
    areArmedEnemies: () => true,
    getNPCDefense: (unit) => unit.defense ?? 0,
  };
  runInNewContext(`${damageCode}\n${attackCode}\nattackWithPlayerSword();`, context);
  assert.equal(enemy.health, 85);
  assert.equal(enemy.retaliationTargetIndex, undefined);
  assert.equal(enemy.playerCombatResumeAiState, undefined);
  assert.equal(enemy.aiState, "patrol");
  assert.deepEqual([enemy.goalX, enemy.goalZ], [20, 5]);
});

test("a ranged soldier keeps its living target when hit by a projectile", () => {
  const damageCode = extract("applyNPCDamage", "updateNPCProjectiles");
  const currentTarget = { index: 4, alive: true };
  const attacker = { index: 8, alive: true };
  const soldier = {
    alive: true, role: "soldier", weaponType: 2, defense: 0, health: 100,
    targetIndex: 4, retaliationTargetIndex: 7, retaliationTimer: 2,
    aiState: "engage", navPath: [], patrolSquadId: -1,
    fireSeatIndex: -1,
  };
  const context = {
    attacker, soldier, getNPCCombatTarget: () => currentTarget,
    isRangedSoldier,
    isArmedNPC: () => true, areArmedEnemies: () => true,
    canNPCFightTarget: () => true, spawnBloodEffect() {},
    getNPCDefense: (unit) => unit.defense ?? 0,
  };
  runInNewContext(`${damageCode}\napplyNPCDamage(attacker, soldier, 10, true, true);`, context);
  assert.equal(soldier.health, 90);
  assert.equal(soldier.targetIndex, 4);
  assert.equal(soldier.retaliationTargetIndex, -1);
  assert.equal(soldier.retaliationTimer, 0);

  currentTarget.alive = false;
  runInNewContext(`${damageCode}\napplyNPCDamage(attacker, soldier, 10, true, true);`, context);
  assert.equal(soldier.targetIndex, 8);
  assert.equal(soldier.retaliationTargetIndex, 8);

  currentTarget.alive = true;
  soldier.targetIndex = 4;
  runInNewContext(`${damageCode}\napplyNPCDamage(attacker, soldier, 10);`, context);
  assert.equal(soldier.targetIndex, 8);
});

test("soldiers and bandits share the fortification wall and tower defense category", () => {
  const defenseStart = source.indexOf("function isFortificationSoldierClass(");
  const defenseEnd = source.indexOf("function isNPCOnWallLevel(", defenseStart);
  const defenseCode = source.slice(defenseStart, defenseEnd);
  const centralCastleWall = {
    primaryWeaponType: 2,
    weaponType: 2,
    defense: 3,
    role: "soldier",
    homeCastleId: null,
    x: 30,
    z: -30,
    groundY: 7,
  };
  const outlyingCastle = {
    id: "fort",
    x: 100,
    z: 200,
    rotationCosine: 1,
    rotationSine: 0,
    wallWalkHeight: 6.5,
    wallWalkwayHalfWidth: 1.25,
    wallHalfExtent: 24,
    towerHalfWidth: 4.1,
  };
  const outlyingWallSoldier = {
    primaryWeaponType: 3,
    weaponType: 3,
    defense: 4,
    role: "soldier",
    homeCastleId: outlyingCastle.id,
    x: 124,
    z: 210,
    groundY: 6.5,
  };
  const context = {
    centralCastleWall,
    outlyingWallSoldier,
    wallTopY: 7,
    isWallWalkwayPosition: (x, z) => x === 30 && z === -30,
    isOnWall: (npc) => npc.groundY >= 6.9,
    outlyingCastles: [outlyingCastle],
    outlyingCastlesById: new Map([[outlyingCastle.id, outlyingCastle]]),
    towerPositions: [{ x: -30, z: -30 }],
    towerOuterRadius: 10,
    npcCollisionRadius: 0.35,
  };
  runInNewContext(`${defenseCode}
    centralOnWall = getNPCDefense(centralCastleWall);
    outlyingOnWall = getNPCDefense(outlyingWallSoldier);
    centralCastleWall.z = 0;
    centralOffWall = getNPCDefense(centralCastleWall);
    outlyingWallSoldier.groundY = 0;
    outlyingOffWall = getNPCDefense(outlyingWallSoldier);
    outlyingWallSoldier.groundY = 6.5;
    outlyingWallSoldier.x = 110;
    outlyingInside = getNPCDefense(outlyingWallSoldier);
    centralTowerSoldier = { ...centralCastleWall, x: -30, z: -30, groundY: 31.4 };
    centralTowerDefense = getNPCDefense(centralTowerSoldier);
    centralTowerMeleeDefense = getNPCDefense({
      ...centralTowerSoldier,
      primaryWeaponType: 0,
      weaponType: 0,
    });
    centralTowerBanditDefense = getNPCDefense({
      ...centralTowerSoldier,
      role: "bandit",
    });
    centralTowerSoldier.groundY = 0;
    centralTowerLeftDefense = getNPCDefense(centralTowerSoldier);
    centralWallBanditDefense = getNPCDefense({
      ...centralCastleWall,
      x: 30,
      z: -30,
      role: "bandit",
    });
    outlyingWallSoldier.x = 124;
    outlyingWallSoldier.z = 224;
    outlyingWallSoldier.groundY = 6.5;
    outlyingTowerDefense = getNPCDefense(outlyingWallSoldier);
    outlyingTowerMeleeDefense = getNPCDefense({
      ...outlyingWallSoldier,
      primaryWeaponType: 0,
      weaponType: 0,
    });
    outlyingTowerBanditDefense = getNPCDefense({
      ...outlyingWallSoldier,
      role: "bandit",
    });
    outlyingWallSoldier.groundY = 0;
    outlyingTowerLeftDefense = getNPCDefense(outlyingWallSoldier);
  `, context);
  assert.equal(context.centralOnWall, 5);
  assert.equal(context.outlyingOnWall, 6);
  assert.equal(context.centralOffWall, 3);
  assert.equal(context.outlyingOffWall, 4);
  assert.equal(context.outlyingInside, 4);
  assert.equal(context.centralTowerDefense, 5);
  assert.equal(context.centralTowerMeleeDefense, 5);
  assert.equal(context.centralTowerBanditDefense, 5);
  assert.equal(context.centralTowerLeftDefense, 3);
  assert.equal(context.centralWallBanditDefense, 5);
  assert.equal(context.outlyingTowerDefense, 6);
  assert.equal(context.outlyingTowerMeleeDefense, 6);
  assert.equal(context.outlyingTowerBanditDefense, 6);
  assert.equal(context.outlyingTowerLeftDefense, 4);
});
