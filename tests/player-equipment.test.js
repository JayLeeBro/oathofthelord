import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createNPCSpatialGrid } from "../src/core/npc-spatial-grid.js";
import { PLAYER_COMBATANT_INDEX, canAttackPlayer, canPlayerAttackNPC } from "../src/entities/player-combat-target.js";
import { segmentHitsSphere } from "../src/core/ballistics.js";
import { lineHitsCentralTowers } from "../src/core/central-tower-line-of-sight.js";
import { getNomadRiderHeightOffset } from "../src/entities/nomad-rider-height.js";
import { createNomadMountCorpses } from "../src/core/nomad-mount-corpses.js";
import { createNomadMountState, damageNomadMount } from "../src/entities/nomad-mount.js";
import {
  PLAYER_BOLT_BLOCKED_NOTICE_SECONDS,
  createPlayerEquipment,
  findNPCTargetBoltHit,
  findPlayerBoltHit,
  takePlayerWeapons,
  togglePlayerBow,
  togglePlayerCrossbow,
  togglePlayerTorch,
} from "../src/entities/player-equipment.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");

function extract(name, next) {
  return source.slice(source.indexOf(`function ${name}(`), source.indexOf(`function ${next}(`));
}

test("crossbow and torch are mutually exclusive and can each be put away", () => {
  const equipment = createPlayerEquipment();
  assert.equal(togglePlayerCrossbow(equipment), false);
  assert.equal(equipment.crossbow, false);
  assert.equal(takePlayerWeapons(equipment), true);
  assert.equal(takePlayerWeapons(equipment), false);
  assert.equal(togglePlayerTorch(equipment), true);
  assert.equal(togglePlayerCrossbow(equipment), true);
  assert.deepEqual(equipment, { weaponsAcquired: true, crossbow: true, bow: false, torch: false });
  assert.equal(togglePlayerCrossbow(equipment), false);
  assert.equal(togglePlayerTorch(equipment), true);
  assert.deepEqual(equipment, { weaponsAcquired: true, crossbow: false, bow: false, torch: true });
  assert.equal(togglePlayerCrossbow(equipment), true);
  assert.equal(togglePlayerTorch(equipment), true);
  assert.deepEqual(equipment, { weaponsAcquired: true, crossbow: false, bow: false, torch: true });
});

test("bow requires the chest and is mutually exclusive with the crossbow and torch", () => {
  const equipment = createPlayerEquipment();
  assert.equal(togglePlayerBow(equipment), false);
  assert.equal(equipment.bow, false);
  takePlayerWeapons(equipment);
  togglePlayerCrossbow(equipment);
  assert.equal(togglePlayerBow(equipment), true);
  assert.equal(equipment.crossbow, false);
  assert.equal(togglePlayerTorch(equipment), true);
  assert.equal(equipment.bow, false);
  assert.equal(togglePlayerBow(equipment), true);
  assert.equal(equipment.torch, false);
  assert.equal(togglePlayerBow(equipment), false);
});

test("Alt camera rotation prevents sword and ranged attacks until released", () => {
  const start = source.indexOf('renderer.domElement.addEventListener("mousedown"');
  const end = source.indexOf('renderer.domElement.addEventListener("contextmenu"', start);
  assert.ok(start >= 0 && end > start);
  const attacks = [];
  let handler;
  const context = {
    renderer: { domElement: { addEventListener(_type, callback) { handler = callback; } } },
    document: { pointerLockElement: null }, mouseLookFallback: true,
    gameStarted: true, godMapViewActive: false, thirdPersonView: true,
    orbitingThirdPerson: false, playerEquipment: { crossbow: false, bow: false },
    attackWithPlayerSword: () => attacks.push("sword"),
    firePlayerCrossbow: () => attacks.push("crossbow"),
    firePlayerBow: () => attacks.push("bow"),
  };
  runInNewContext(source.slice(start, end), context);
  for (const weapon of ["sword", "crossbow", "bow"]) {
    context.playerEquipment.crossbow = weapon === "crossbow";
    context.playerEquipment.bow = weapon === "bow";
    let prevented = false;
    handler({ button: 0, altKey: true, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    context.orbitingThirdPerson = true;
    handler({ button: 0, altKey: false, preventDefault() {} });
    assert.equal(attacks.length, 0);
    context.orbitingThirdPerson = false;
    handler({ button: 0, altKey: false, preventDefault() {} });
    assert.equal(attacks.pop(), weapon);
  }
});

test("lord chest grants all three weapons once, only from inside the hall", () => {
  const equipment = createPlayerEquipment();
  const messages = [];
  let opened = 0;
  const context = {
    player: { position: { x: -3.4, y: 0.1, z: 22 } },
    playerEquipment: equipment,
    lordChest: { root: { position: { x: -3.4, y: 0.1, z: 23.2 } }, open() { opened += 1; } },
    castleCenter: { x: 0 }, castleWidth: 16, castleSideWallThickness: 1.6,
    castleNorthZ: 15, castleSouthZ: 25, castleWallThickness: 0.9,
    takePlayerWeapons,
    showToast: (message) => messages.push(message),
  };
  runInNewContext(`${extract("isPlayerNearLordChest", "toggleGate")}\nthis.interact = interactWithLordChest;`, context);
  context.player.position.z = 25.1;
  assert.equal(context.interact(), false);
  assert.equal(equipment.weaponsAcquired, false);
  context.player.position.z = 22;
  assert.equal(context.interact(), true);
  assert.equal(equipment.weaponsAcquired, true);
  assert.equal(opened, 1);
  assert.equal(context.interact(), true);
  assert.equal(opened, 1);
  assert.match(messages[1], /已領取/);
});

test("player torch light follows movement without changing intensity", () => {
  const position = { x: 0, y: 0, z: 0 };
  const light = {
    userData: {},
    position: { copy(value) { Object.assign(this, value); } },
  };
  const context = {
    soldierTorchLights: [light],
    playerEquipmentVisuals: { flame: { getWorldPosition(out) { Object.assign(out, position); } } },
    playerTorchPosition: {},
    PLAYER_COMBATANT_INDEX,
    nightStrength: 1,
    THREE: { MathUtils: {
      clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
      lerp: (a, b, t) => a + (b - a) * t,
      smoothstep(value, min, max) {
        const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
        return t * t * (3 - 2 * t);
      },
    } },
  };
  const playerTorchStart = source.indexOf("function updatePlayerTorchLight(");
  const playerTorchEnd = source.indexOf("\n}", playerTorchStart);
  assert.ok(playerTorchStart >= 0 && playerTorchEnd > playerTorchStart);
  runInNewContext(
    `${extract("updateSoldierTorchLight", "updateActiveSoldierTorchLights")}
     ${source.slice(playerTorchStart, playerTorchEnd + 2)}
     this.refresh = updatePlayerTorchLight;
     this.refreshNPC = updateSoldierTorchLight;`,
    context,
  );
  context.refresh();
  const initialIntensity = light.intensity;
  const npcLight = { userData: {}, position: { set() {} } };
  context.refreshNPC(npcLight, { x: 0, z: 0, groundY: 0, heading: 0, torchDrawTimer: 0.42 });
  assert.ok(initialIntensity > 8);
  assert.ok(initialIntensity >= npcLight.intensity * 1.5);
  position.x = 2;
  position.z = -3;
  context.refresh();
  assert.equal(light.position.x, 2);
  assert.equal(light.position.z, -3);
  assert.equal(light.userData.worldX, 2);
  assert.equal(light.intensity, initialIntensity);
});

test("swept bolt hits the nearest living NPC even when crossing several grid cells", () => {
  const grid = createNPCSpatialGrid(1.5);
  const near = { alive: true, x: 3, z: 0, groundY: 0 };
  const far = { alive: true, x: 8, z: 0, groundY: 0 };
  grid.add(far);
  grid.add({ alive: false, x: 1, z: 0, groundY: 0 });
  grid.add(near);
  const result = {};
  assert.equal(findPlayerBoltHit(grid, { x: 10, y: 0.82, z: 0 }, 0, 0.82, 0, result), near);
  assert.ok(result.fraction > 0.2 && result.fraction < 0.3);
  assert.equal(findPlayerBoltHit(grid, { x: 10, y: 4, z: 0 }, 0, 4, 0, result), null);
});

test("player bolts hit the nomad rider at saddle height and track dismounts", () => {
  const grid = createNPCSpatialGrid(1.5);
  const rider = {
    alive: true, x: 3, z: 0, groundY: 0, scale: 0.9,
    nomadBandit: true, mount: { phase: "mounted" },
  };
  grid.add(rider);
  const height = 0.82 + getNomadRiderHeightOffset(rider);
  const result = {};
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: height, z: 0 }, 0, height, 0, result), rider);
  assert.equal(result.hitMount, false);
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: 0.82, z: 0 }, 0, 0.82, 0, result), rider);
  assert.equal(result.hitMount, true);
  rider.mount.phase = "dead";
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: height, z: 0 }, 0, height, 0, result), null);
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: 0.82, z: 0 }, 0, 0.82, 0, result), rider);
  assert.equal(result.hitMount, false);
});

test("mounted horse bolt hitboxes rotate with the horse and choose the nearest hit", () => {
  const grid = createNPCSpatialGrid(1.5);
  const rider = {
    alive: true, x: 3, z: 0, groundY: 0, scale: 1, heading: 0,
    nomadBandit: true, mount: { phase: "mounted" },
  };
  const other = { alive: true, x: 4, z: 0, groundY: 0 };
  grid.add(other);
  grid.add(rider);
  const result = {};
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: 1.22, z: 0.7 }, 0, 1.22, 0.7, result), rider);
  assert.equal(result.hitMount, true);
  rider.heading = Math.PI / 2;
  assert.equal(findPlayerBoltHit(grid, { x: 6, y: 1.22, z: 0.7 }, 0, 1.22, 0.7, result), null);
  assert.equal(result.hitMount, false);
  assert.equal(findPlayerBoltHit(grid, { x: 3, y: 1.22, z: 0 }, 3, 1.22, 0, result), rider);
  assert.equal(result.fraction, 0);
});

function projectileHarness(npcs, blocked = false) {
  const grid = createNPCSpatialGrid(1.5);
  for (const npc of npcs) grid.add(npc);
  const projectile = {
    active: true, shooterIndex: PLAYER_COMBATANT_INDEX, targetIndex: -1,
    x: 0, y: 0.82, z: 0, velocityX: 10, velocityY: 0, velocityZ: 0,
    gravity: 0, age: 0, damage: 18,
    direction: { set() { return this; }, normalize() { return this; } },
  };
  const hits = [];
  const messages = [];
  const toasts = [];
  const corpses = createNomadMountCorpses({
    getWorker: () => null, isVisible: () => true, draw() {}, hide() {},
  });
  const mesh = { setMatrixAt() {} };
  const context = {
    arrowProjectileSlots: [projectile], npcCollisionGrid: grid,
    playerBoltHit: {}, playerCombatant: { index: PLAYER_COMBATANT_INDEX },
    PLAYER_COMBATANT_INDEX, PLAYER_BOLT_BLOCKED_NOTICE_SECONDS, findPlayerBoltHit,
    findNPCTargetBoltHit, canPlayerAttackNPC,
    areOpposingFactions: (attacker, target) => attacker.faction !== target.faction,
    getNomadRiderHeightOffset,
    getNPCFaction: (npc) => npc.faction,
    getNPCCombatTarget: () => null, npcCrowd: [],
    getSurfaceHeight: () => -1, hitsGateDoor: () => false,
    isRangedLineBlocked: (...args) => typeof blocked === "function" ? blocked(...args) : blocked,
    isCourtyardStructureBlockingLine: () => false,
    showToast: (message) => toasts.push(message),
    projectileMaxAge: 5, hiddenInstanceMatrix: {},
    arrowProjectileShafts: mesh, arrowProjectileTips: mesh, arrowProjectileGlows: mesh,
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    applyNPCDamage(_attacker, target, damage) {
      target.health -= damage;
      hits.push(target);
    },
    resolveCombatHit: (...args) => context.applyNPCDamage(...args),
    prepareProjectileGuard() {},
    findPlayerProjectileGuardTarget: () => null,
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    nomadMountCorpses: corpses, damageNomadMount, corpseLifetime: 3,
    nomadHorseInstances: { hide() {} }, spawnBloodEffect() {},
    isPositionWithinNPCViewDistance: () => true,
    renderNPCProjectile() {},
  };
  runInNewContext(`${extract("isProjectileSegmentBlocked", "updateMapProjectileTrails")}\nthis.update = updateNPCProjectiles;`, context);
  return { context, projectile, hits, messages, toasts, corpses };
}

test("player bolts damage the mounted horse, dismount its rider, and synchronize offscreen state", () => {
  const rider = {
    index: 4, generation: 1, alive: true, x: 3, z: 0, groundY: 0, heading: 0, scale: 1,
    role: "bandit", faction: "nomad-bandit", nomadBandit: true,
    renderActive: false, health: 80, mount: createNomadMountState(),
  };
  rider.mount.health = 20;
  const first = projectileHarness([rider]);
  first.context.update(0.5);
  assert.equal(rider.health, 80);
  assert.equal(rider.mount.health, 2);
  assert.equal(rider.mount.phase, "mounted");
  assert.equal(first.messages[0].states[0].mount.health, 2);
  const second = projectileHarness([rider]);
  second.context.update(0.5);
  assert.equal(rider.health, 80);
  assert.equal(rider.mount.phase, "dead");
  assert.equal(rider.mountDetached, true);
  assert.equal(second.messages[0].states[0].mountDetached, true);
  second.corpses.tickVisible(0.5, 1);
  assert.equal(rider.mount.corpseRemaining, 2.5);
});

test("NPC bolts hit the mounted horse without damaging its rider", () => {
  const rider = {
    index: 4, generation: 1, alive: true, x: 3, z: 0, groundY: 0, heading: 0, scale: 1,
    role: "bandit", faction: "nomad-bandit", nomadBandit: true,
    renderActive: false, health: 80, mount: createNomadMountState(),
  };
  const harness = projectileHarness([rider]);
  const initialHorseHealth = rider.mount.health;
  harness.context.npcCrowd.push({ index: 0, faction: "lord", renderActive: true });
  harness.context.getNPCCombatTarget = () => rider;
  harness.projectile.shooterIndex = 0;
  harness.projectile.targetIndex = rider.index;
  harness.projectile.targetGeneration = rider.generation;
  harness.context.update(0.5);
  assert.equal(rider.health, 80);
  assert.equal(rider.mount.health, initialHorseHealth - harness.projectile.damage);
  assert.equal(harness.messages[0].states[0].mount, rider.mount);
});

test("player bolt warns only when an obstacle stops it within 0.03 seconds", () => {
  for (const speed of [10, 57]) {
    for (const [impactTime, expected] of [[0.029, true], [0.031, false]]) {
      for (const delta of [0.01, 0.04, 0.25]) {
        const obstacleX = speed * impactTime;
        const harness = projectileHarness([], (startX, _startY, _startZ, endX) =>
          startX <= obstacleX && endX >= obstacleX,
        );
        harness.projectile.velocityX = speed;
        while (harness.projectile.active) harness.context.update(delta);
        assert.equal(harness.toasts.length, expected ? 1 : 0, `${speed}m/s at ${impactTime}s, delta ${delta}`);
        if (expected) assert.equal(harness.toasts[0], "射線有障礙物，弩矢無法射出。");
      }
    }
  }
});

test("the time cutoff detects actual wall and tower collisions at the 0.03-second boundary", () => {
  for (const kind of ["wall", "tower"]) {
    for (const [impactTime, expected] of [[0.0299, true], [0.03, true], [0.0301, false]]) {
      const harness = projectileHarness([]);
      const tower = {
        positions: [{ x: 0, z: 0 }],
        outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale: 0.4,
      };
      const obstacleX = kind === "tower" ? 8.7 * 0.4 - 1.4 * 0.4 : 57 * impactTime;
      if (kind === "tower") {
        harness.projectile.x = obstacleX - 57 * impactTime;
        harness.projectile.y = 13.01;
      }
      Object.assign(harness.context, {
        wallCollisionBoxes: kind === "wall" ? [{
          minX: obstacleX, maxX: obstacleX + 0.2,
          minY: 0, maxY: 2, minZ: -1, maxZ: 1,
        }] : [],
        wallTopY: 6.8,
        stairRailingCollisionBoxes: [], stairSolidCollisionBoxes: [],
        stairWallCollisionBoxes: [], towerLintelCollisionBoxes: [],
        courtyardStructureCollisionBoxes: [],
        blocksRangedLineOfSight: () => true,
        lineHitsOutlyingCastleGate: () => false,
        lineHitsTower: (x1, y1, z1, x2, y2, z2, includeEnd) =>
          kind === "tower" && lineHitsCentralTowers(x1, y1, z1, x2, y2, z2, tower, false, includeEnd),
        hitsCityWall: () => false,
      });
      runInNewContext(
        `${extract("getLineBoxIntersection", "lineHitsOutlyingCastleGate")}\nthis.isRangedLineBlocked = isRangedLineBlocked;`,
        harness.context,
      );
      harness.projectile.velocityX = 57;
      harness.context.update(0.04);
      assert.equal(harness.toasts.length, expected ? 1 : 0, `${kind} collision at ${impactTime}s`);
    }
  }
});

test("gates, structures and terrain trigger the warning only during the first 0.03 seconds", () => {
  for (const kind of ["gate", "structure", "terrain"]) {
    for (const obstacleX of [0.2, 0.4]) {
      const harness = projectileHarness([]);
      if (kind === "gate") {
        harness.context.hitsGateDoor = (x) => x >= obstacleX;
      } else if (kind === "structure") {
        harness.context.isCourtyardStructureBlockingLine =
          (startX, _startY, _startZ, endX) => startX <= obstacleX && endX >= obstacleX;
      } else {
        harness.context.getSurfaceHeight = (x) => x >= obstacleX ? 1 : -1;
      }
      harness.context.update(0.25);
      assert.equal(harness.toasts.length, obstacleX < 0.3 ? 1 : 0, `${kind} at ${obstacleX}m`);
    }
  }
});

test("the 0.03-second check stays accurate when a nearby NPC truncates the flight segment", () => {
  for (const [impactTime, expected] of [[0.029, true], [0.031, false]]) {
    const enemy = {
      index: 4, alive: true, role: "bandit", faction: "bandit",
      x: 8, z: 0, groundY: 0, health: 50, renderActive: true,
    };
    const obstacleX = 57 * impactTime;
    const harness = projectileHarness([enemy], (startX, _startY, _startZ, endX) =>
      startX <= obstacleX && endX >= obstacleX,
    );
    harness.projectile.velocityX = 57;
    harness.context.update(0.25);
    assert.equal(harness.toasts.length, expected ? 1 : 0);
    assert.equal(harness.hits.length, 0);
  }
});

test("a nearby NPC hit or an NPC projectile never displays the blocked-bolt warning", () => {
  const enemy = { index: 4, alive: true, role: "bandit", faction: "bandit", x: 1, z: 0, groundY: 0, health: 50, renderActive: true };
  const playerShot = projectileHarness([enemy]);
  playerShot.context.update(0.1);
  assert.equal(playerShot.hits.length, 1);
  assert.equal(playerShot.toasts.length, 0);

  const npcShot = projectileHarness([], true);
  npcShot.projectile.shooterIndex = 0;
  npcShot.context.npcCrowd.push({ alive: true, renderActive: true });
  npcShot.context.update(0.1);
  assert.equal(npcShot.projectile.active, false);
  assert.equal(npcShot.toasts.length, 0);
});

test("enemy projectiles damage the lord only outside test mode", () => {
  for (const invulnerable of [false, true]) {
    const attacker = { index: 0, alive: true, role: "bandit", faction: "bandit", weaponType: 2, renderActive: true };
    const player = {
      index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, invulnerable,
      faction: "lord", x: 3, z: 0, groundY: 0, defense: 5, health: 160, maxHealth: 160,
    };
    const { context, projectile } = projectileHarness([]);
    projectile.shooterIndex = 0;
    projectile.targetIndex = PLAYER_COMBATANT_INDEX;
    Object.assign(context, {
      npcCrowd: [attacker], playerCombatant: player, canAttackPlayer, segmentHitsSphere,
      getNPCCombatTarget: () => player,
      areOpposingFactions: (a, b) => a.faction !== b.faction,
      playerHealthLabel: {}, playerHealthBar: {}, spawnBloodEffect() {}, playerHitAudio: null, effectsVolume: 1,
    });
    runInNewContext(`${extract("applyNPCDamage", "updateNPCProjectiles")}\nthis.applyNPCDamage = applyNPCDamage;`, context);
    context.update(0.4);
    assert.equal(player.health, invulnerable ? 160 : 147);
    assert.equal(projectile.active, false);
  }
});

test("player crossbow adds a small upward elevation and follows a gravity-driven arc", () => {
  class Vector {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) { Object.assign(this, { x, y, z }); return this; }
    copy(other) { return this.set(other.x, other.y, other.z); }
    addScaledVector(other, scale) {
      return this.set(this.x + other.x * scale, this.y + other.y * scale, this.z + other.z * scale);
    }
    normalize() {
      const length = Math.hypot(this.x, this.y, this.z);
      return this.set(this.x / length, this.y / length, this.z / length);
    }
  }
  for (const pitch of [-0.35, 0, 0.35]) {
    const { context, projectile } = projectileHarness([]);
    projectile.active = false;
    projectile.direction = new Vector();
    Object.assign(context, {
      playerEquipment: { crossbow: true }, playerSwordTransitionTimer: 0,
      horseRiding: { mounted: false },
      isPlayerGuarding: () => false,
      playerAttackCooldown: 0, playerAttackTimer: 0, gameStarted: true,
      overlay: { classList: { contains: () => true } },
      camera: {
        position: { x: 0, y: 1.35, z: 0 },
        updateMatrixWorld() {},
        getWorldDirection(out) { out.set(0, Math.sin(pitch), -Math.cos(pitch)); },
      },
      player: { position: { x: 0, y: 0, z: 0 } },
      playerCombatant: { groundY: 0 },
      playerBoltDirection: new Vector(), playerBoltAim: new Vector(),
      crossbowBoltSpeed: 57, projectileGravity: 9.8,
      playWeaponSound() {}, showToast() {},
    });
    runInNewContext(`${extract("firePlayerCrossbow", "damageGate")}\nthis.fire = firePlayerCrossbow;`, context);
    context.isPlayerGuarding = () => true;
    context.fire();
    assert.equal(projectile.active, false);
    context.isPlayerGuarding = () => false;
    context.fire();
    assert.equal(projectile.active, true);
    assert.equal(projectile.gravity, 9.8);
    assert.ok(Math.abs(Math.hypot(projectile.velocityX, projectile.velocityY, projectile.velocityZ) - 57) < 1e-10);
    const originalAimAngle = Math.atan2(50 * Math.sin(pitch), 50 * Math.cos(pitch) - 0.48 * Math.cos(pitch));
    const actualAngle = Math.atan2(projectile.velocityY, Math.hypot(projectile.velocityX, projectile.velocityZ));
    assert.ok(actualAngle > originalAimAngle && actualAngle - originalAimAngle < 0.03);
    const startY = projectile.y;
    const initialVelocityY = projectile.velocityY;
    context.update(0.1);
    assert.ok(Math.abs(projectile.y - (startY + initialVelocityY * 0.1 - 0.5 * 9.8 * 0.01)) < 1e-10);
    assert.ok(projectile.velocityY < initialVelocityY);
  }
});

test("player bow uses NPC bow damage and speed, including while mounted", () => {
  const { context, projectile } = projectileHarness([]);
  projectile.active = false;
  const direction = {
    x: 0, y: 0, z: 0,
    set(x, y, z) { Object.assign(this, { x, y, z }); return this; },
    normalize() {
      const length = Math.hypot(this.x, this.y, this.z);
      this.x /= length; this.y /= length; this.z /= length; return this;
    },
    copy(value) { Object.assign(this, value); return this; },
    addScaledVector(value, scale) {
      this.x += value.x * scale; this.y += value.y * scale; this.z += value.z * scale; return this;
    },
  };
  projectile.direction = Object.create(direction);
  Object.assign(context, {
    playerEquipment: { bow: true, crossbow: false }, horseRiding: { mounted: true },
    playerSwordTransitionTimer: 0, playerAttackCooldown: 0, playerAttackTimer: 0,
    playerBowShotPending: false, playerBowDrawProgress: 0, playerBowReleaseRemaining: 0,
    playerBowReleasePull: 0, npcAttackDuration: 0.5,
    gamePaused: false, thirdPersonView: true, godMapViewActive: false, bannerPickerOpen: false, recruitmentPickerOpen: false,
    settingsDialog: { open: false }, orbitingThirdPerson: false, keys: new Set(),
    isPlayerGuarding: () => false, gameStarted: true,
    overlay: { classList: { contains: () => true } },
    camera: { position: { x: 0, y: 2.35, z: 0 }, updateMatrixWorld() {},
      getWorldDirection(out) { out.set(0, 0, -1); } },
    player: { position: { x: 0, y: 0, z: 0 } },
    playerCombatant: { groundY: 1, weaponType: 3 },
    playerBoltDirection: Object.create(direction), playerBoltAim: Object.create(direction),
    bowArrowSpeed: 34, crossbowBoltSpeed: 57, projectileGravity: 9.8,
    getNPCAttackDamage: (attacker) => 1 + [12, 12, 15, 12][attacker.weaponType],
    playWeaponSound() {}, showToast() {},
  });
  const updateStart = source.indexOf("  if (playerBowShotPending) {", source.indexOf("function update(delta"));
  const updateEnd = source.indexOf("  fpsElapsed += delta;", updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart);
  runInNewContext(`${extract("firePlayerCrossbow", "damageGate")}\nthis.fireBow = firePlayerBow; this.releaseBow = releasePlayerBowDraw; this.cancelBow = cancelPlayerBowDraw; this.advanceDraw = (delta) => { ${source.slice(updateStart, updateEnd)} };`, context);
  const mouseUpStart = source.indexOf('window.addEventListener("mouseup",');
  const mouseUpEnd = source.indexOf("\n});", mouseUpStart) + 4;
  assert.ok(mouseUpStart >= 0 && mouseUpEnd > mouseUpStart);
  let mouseUp;
  context.window = { addEventListener(_type, callback) { mouseUp = callback; } };
  runInNewContext(source.slice(mouseUpStart, mouseUpEnd), context);
  context.fireBow();
  assert.equal(projectile.active, false);
  assert.equal(context.playerBowShotPending, true);
  context.advanceDraw(0.125);
  assert.equal(context.playerBowDrawProgress, 0.5);
  context.advanceDraw(1);
  assert.equal(context.playerBowDrawProgress, 1);
  assert.equal(projectile.active, false);
  mouseUp({ button: 0, altKey: false });
  assert.equal(projectile.active, true);
  assert.equal(projectile.y, 2.35);
  assert.equal(projectile.kind, "arrow");
  assert.equal(projectile.damage, 13);
  assert.equal(projectile.gravity, 9.8);
  assert.ok(Math.abs(Math.hypot(projectile.velocityX, projectile.velocityY, projectile.velocityZ) - 34) < 1e-10);
  assert.equal(context.playerBowReleaseRemaining, 0.25);
  assert.equal(context.playerBowReleasePull, 1);
  mouseUp({ button: 0, altKey: false });
  assert.equal(context.playerAttackCooldown, 1.8);
  projectile.active = false;
  context.playerAttackCooldown = 0;
  context.fireBow();
  context.keys.add("AltLeft");
  mouseUp({ button: 0, altKey: true });
  assert.equal(projectile.active, false);
  assert.equal(context.playerBowShotPending, false);
  context.keys.clear();
  context.fireBow();
  context.cancelBow();
  context.releaseBow();
  assert.equal(projectile.active, false);
  context.fireBow();
  context.advanceDraw(0.125);
  context.releaseBow();
  assert.ok(Math.abs(Math.hypot(projectile.velocityX, projectile.velocityY, projectile.velocityZ) - 17) < 1e-10);
  assert.equal(projectile.damage, 13);
  projectile.active = false;
  context.playerAttackCooldown = 0;
  context.fireBow();
  context.releaseBow();
  assert.equal(Math.hypot(projectile.velocityX, projectile.velocityY, projectile.velocityZ), 0);
  projectile.active = false;
  context.playerAttackCooldown = 0;
  context.thirdPersonView = false;
  context.playerBowMuzzle = Object.create(direction);
  const muzzle = { x: 0.25, y: 2.1, z: -1.1 };
  let drawAtRelease = -1;
  context.playerEquipmentVisuals = {
    updateBowDraw(value) { drawAtRelease = value; },
    viewBow: { children: [null, null, null, null, {
      getWorldPosition(out) { out.set(muzzle.x, muzzle.y, muzzle.z); },
    }] },
  };
  context.fireBow();
  context.playerBowDrawProgress = 1;
  context.releaseBow();
  assert.equal(drawAtRelease, 1);
  assert.deepEqual([projectile.x, projectile.y, projectile.z], [muzzle.x, muzzle.y, muzzle.z]);
  const aim = [-muzzle.x, 2.35 - muzzle.y, -50 - muzzle.z];
  const length = Math.hypot(...aim);
  assert.ok(Math.abs(projectile.direction.x - aim[0] / length) < 1e-10);
  assert.ok(Math.abs(projectile.direction.y - aim[1] / length) < 1e-10);
  assert.ok(Math.abs(projectile.direction.z - aim[2] / length) < 1e-10);
  projectile.active = false;
  context.playerAttackCooldown = 0;
  context.isProjectileSegmentBlocked = () => true;
  let blockedMessage = "";
  context.showToast = (message) => { blockedMessage = message; };
  context.fireBow();
  context.advanceDraw(0.25);
  context.releaseBow();
  assert.equal(projectile.active, false);
  assert.match(blockedMessage, /障礙物/);
});

test("player bolt respects friendly bodies, walls, and offscreen health sync", () => {
  const enemy = { index: 4, alive: true, role: "bandit", faction: "bandit", x: 4, z: 0, groundY: 0, health: 50, renderActive: false, generation: 3 };
  let harness = projectileHarness([enemy]);
  harness.context.update(1);
  assert.deepEqual(harness.hits, [enemy]);
  assert.equal(enemy.health, 32);
  assert.equal(harness.messages[0].states[0].health, 32);
  assert.equal(harness.messages[0].states[0].generation, 3);

  const ally = { index: 5, alive: true, role: "soldier", faction: "lord", x: 2, z: 0, groundY: 0, health: 50, renderActive: true };
  harness = projectileHarness([enemy, ally]);
  harness.context.update(1);
  assert.equal(harness.hits.length, 0);
  assert.equal(harness.projectile.active, false);

  harness = projectileHarness([enemy], true);
  harness.context.update(1);
  assert.equal(harness.hits.length, 0);
  assert.equal(harness.projectile.active, false);
});

test("stale worker snapshots cannot restore damage applied by the main thread", () => {
  const npc = { alive: true, health: 32 };
  const state = { alive: true, health: 50 };
  runInNewContext(`${extract("applyNPCOffscreenState", "findNearbyWalkableMealExitPosition")}\napplyNPCOffscreenState(npc, state);`, { npc, state });
  assert.equal(npc.health, 32);
});
