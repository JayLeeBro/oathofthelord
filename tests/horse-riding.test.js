import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "three";
import { clampHorseRiderAim, createHorseRiding, getHorseRidingSpeed, turnHorseRiderCamera, turnHorseToward } from "../src/entities/horse-riding.js";
import { PLAYER_RUN_SPEED } from "../src/core/horse-movement-speed.js";
import { createPlayerEquipmentVisuals } from "../src/render/player-equipment.js";

function setup(options = {}) {
  const player = new THREE.Group();
  const horse = new THREE.Group();
  const playerVisual = new THREE.Group();
  horse.position.set(0, 0, -2);
  const blocking = [];
  const riding = createHorseRiding({
    player,
    horse,
    playerVisual,
    playerHeightScale: 1,
    setHorseBlocking: (value) => blocking.push(value),
    canPlaceHorse: () => options.canPlaceHorse !== false,
    canDismountAt: options.canDismountAt ?? (() => true),
    getTerrainHeight: options.getTerrainHeight ?? (() => 0),
    maxStepHeight: 0.5,
  });
  return { player, horse, playerVisual, riding, blocking };
}

test("horse trot matches the lord's run and sprint is 1.5 times faster", () => {
  assert.equal(getHorseRidingSpeed(8.2, false), 8.2);
  assert.equal(getHorseRidingSpeed(8.2, true), 8.2 * 1.5);
});

test("horse turns gradually by the shortest route without overshooting", () => {
  assert.ok(Math.abs(turnHorseToward(0, Math.PI / 2, 0.1) - 0.24) < 1e-10);
  assert.ok(Math.abs(turnHorseToward(0, -0.1, 0.1) + 0.1) < 1e-10);
  assert.ok(turnHorseToward(Math.PI - 0.05, -Math.PI + 0.05, 0.01) > Math.PI - 0.05);
  assert.equal(turnHorseToward(0, 1, 0), 0);
});

test("mounted weapon aim stays within 135 degrees on either side of the horse", () => {
  const limit = Math.PI * 0.75;
  for (const horse of [0, Math.PI - 0.1, -Math.PI + 0.1, 12]) {
    for (const difference of [-Math.PI, -2.8, -limit, -1, 0, 1, limit, 2.8, Math.PI]) {
      const actual = clampHorseRiderAim(horse, horse + difference) - horse;
      assert.ok(Math.abs(actual) <= limit + 1e-10);
      if (Math.abs(difference) < Math.PI) {
        assert.ok(Math.abs(actual - Math.max(-limit, Math.min(limit, difference))) < 1e-10);
      }
    }
    let aim = horse;
    for (let index = 0; index < 100; index += 1) {
      aim = clampHorseRiderAim(horse, aim + 0.1);
    }
    assert.ok(Math.abs(aim - horse - limit) < 1e-10);
  }
});

test("mounted camera limits both views regardless of equipment and releases after dismount", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function constrainMountedCamera()");
  const end = source.indexOf('document.addEventListener("mousemove"', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    clampHorseRiderAim, horseRiding: { mounted: true }, mountedHorseHeading: 0,
    playerSwordEquipped: true, playerSwordTransitionTimer: 0,
    playerEquipment: { crossbow: false, torch: false },
    thirdPersonView: true, cameraAngle: 3, thirdPersonOrbitAngle: -3,
  };
  runInNewContext(source.slice(start, end), context);
  runInNewContext("constrainMountedCamera()", context);
  assert.ok(Math.abs(context.cameraAngle - Math.PI * 0.75) < 1e-10);
  assert.ok(Math.abs(context.thirdPersonOrbitAngle + Math.PI * 0.75) < 1e-10);
  context.playerSwordEquipped = false;
  context.playerEquipment.torch = true;
  context.cameraAngle = 3;
  context.thirdPersonOrbitAngle = -3;
  runInNewContext("constrainMountedCamera()", context);
  assert.ok(Math.abs(context.cameraAngle - Math.PI * 0.75) < 1e-10);
  assert.ok(Math.abs(context.thirdPersonOrbitAngle + Math.PI * 0.75) < 1e-10);
  context.playerEquipment.crossbow = true;
  context.horseRiding.mounted = false;
  context.cameraAngle = 3;
  context.thirdPersonOrbitAngle = -3;
  runInNewContext("constrainMountedCamera()", context);
  assert.equal(context.cameraAngle, 3);
  assert.equal(context.thirdPersonOrbitAngle, -3);
});

test("large camera movements stop at the current side instead of wrapping behind the horse", () => {
  const limit = Math.PI * 0.75;
  for (const horse of [0, Math.PI - 0.1, -Math.PI + 0.1, 12]) {
    assert.ok(Math.abs(turnHorseRiderCamera(horse, horse, 10) - horse - limit) < 1e-10);
    assert.ok(Math.abs(turnHorseRiderCamera(horse, horse, -10) - horse + limit) < 1e-10);
    assert.ok(Math.abs(turnHorseRiderCamera(horse, horse + limit, -0.5) - horse - (limit - 0.5)) < 1e-10);
  }
});

test("mouse look respects mounted limits and ALT does not start orbit while mounted", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function constrainMountedCamera()");
  const end = source.indexOf("function setGodMapViewActive(", start);
  assert.ok(start >= 0 && end > start);
  let mousemove;
  const context = {
    THREE, clampHorseRiderAim, turnHorseRiderCamera,
    document: { addEventListener(_type, callback) { mousemove = callback; } },
    renderer: { domElement: {} }, gameStarted: true, bannerPickerOpen: false,
    recruitmentPickerOpen: false, mouseLookFallback: true, godMapViewActive: false,
    horseRiding: { mounted: true }, mountedHorseHeading: 3,
    thirdPersonView: false, orbitingThirdPerson: false,
    cameraAngle: 3, cameraPitch: 0, playerFacingAngle: 3,
    thirdPersonOrbitAngle: 3, thirdPersonOrbitPitch: 0,
  };
  runInNewContext(source.slice(start, end), context);
  mousemove({ movementX: -5000, movementY: 0, altKey: false });
  assert.ok(Math.abs(context.cameraAngle - 3 - Math.PI * 0.75) < 1e-10);
  mousemove({ movementX: 100, movementY: 0, altKey: false });
  assert.ok(Math.abs(context.cameraAngle - 3 - Math.PI * 0.75 + 0.25) < 1e-10);
  context.thirdPersonView = true;
  context.orbitingThirdPerson = true;
  mousemove({ movementX: 5000, movementY: 0, altKey: true });
  assert.ok(Math.abs(context.thirdPersonOrbitAngle - 3 + Math.PI * 0.75) < 1e-10);
  assert.equal(context.cameraAngle, context.thirdPersonOrbitAngle);
  context.horseRiding.mounted = false;
  mousemove({ movementX: 5000, movementY: 0, altKey: true });
  assert.ok(context.thirdPersonOrbitAngle < 3 - Math.PI * 2);
});

test("ALT starts third-person orbit only while on foot", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf('  if (event.code === "AltLeft" || event.code === "AltRight") {');
  const end = source.indexOf('  if (event.code === "Escape"', start);
  assert.ok(start >= 0 && end > start);
  for (const mounted of [true, false]) {
    const context = {
      event: { code: "AltLeft", preventDefault() {} },
      cancelPlayerBowDraw() {},
      gameStarted: true,
      suppressPointerUnlockPauseTimer: null,
      window: { clearTimeout() {} },
      thirdPersonView: true,
      horseRiding: { mounted },
      orbitingThirdPerson: false,
    };
    runInNewContext(source.slice(start, end), context);
    assert.equal(context.orbitingThirdPerson, !mounted);
  }
});

test("mounted upper body follows weapon aim and returns upright when unarmed", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  const mountedWeapon = horseRiding.mounted &&");
  const end = source.indexOf("  const crossbowInHand =", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    clampHorseRiderAim, horseRiding: { mounted: true }, mountedHorseHeading: 0.2,
    playerSwordEquipped: true, playerSwordTransitionTimer: 0,
    playerEquipment: { crossbow: false, torch: false }, thirdPersonView: true,
    godMapViewActive: false, thirdPersonOrbitAngle: 2, cameraAngle: -1,
    playerUpperBody: new THREE.Group(),
  };
  const update = () => runInNewContext(`(function () { ${source.slice(start, end)} })()`, context);
  update();
  assert.ok(Math.abs(context.playerUpperBody.rotation.y - 1.8) < 1e-10);
  assert.equal(context.playerUpperBody.rotation.x, 0);
  context.playerSwordEquipped = false;
  context.playerEquipment.torch = true;
  update();
  assert.equal(context.playerUpperBody.rotation.y, 0);
  assert.equal(context.playerUpperBody.rotation.x, 0);
  context.playerEquipment.crossbow = true;
  context.horseRiding.mounted = false;
  update();
  assert.equal(context.playerUpperBody.rotation.y, 0);
});

test("upright mounted hands reach the reins without stretching", () => {
  const player = new THREE.Group();
  const visual = new THREE.Group();
  const upperBody = new THREE.Group();
  player.scale.y = 0.92;
  visual.position.y = 1 / 0.92;
  player.add(visual);
  visual.add(upperBody);
  const arms = [-1, 1].map((side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.43, 1.5, 0);
    const hand = new THREE.Group();
    hand.position.y = -0.59;
    arm.add(hand);
    upperBody.add(arm);
    return arm;
  });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const crossbow = {};
  for (const name of ["stock", "limbs", "string", "grip", "trigger", "stirrup", "bolt", "boltTip"]) {
    crossbow[name] = new THREE.Mesh(geometry, material);
  }
  const visuals = createPlayerEquipmentVisuals(upperBody, arms, new THREE.Group(), new THREE.Group(), crossbow);
  for (let index = 0; index < arms.length; index += 1) {
    visuals.poseHorseReinArm(index, player.scale.y, 0.01);
    const hand = arms[index].children[0].getWorldPosition(new THREE.Vector3());
    assert.ok(hand.distanceTo(new THREE.Vector3(index === 0 ? -0.23 : 0.23, 1.96, -0.43)) < 1e-10);
    assert.ok(Math.abs(arms[index].scale.y - 1.12) < 0.1);
  }
  visuals.dispose();
  geometry.dispose();
  material.dispose();
});

test("mounted reins use both free hands or only the hand without a torch", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  if (horseRiding.mounted && !mountedWeapon) {");
  const end = source.indexOf("  playerSword.scale.x = 1;", start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = {
    horseRiding: { mounted: true }, mountedWeapon: false,
    playerEquipment: { torch: false }, lordHeightScale: 0.92,
    reinHandBob: 0,
    playerEquipmentVisuals: { poseHorseReinArm(index) { calls.push(index); } },
  };
  const update = () => runInNewContext(source.slice(start, end), context);
  update();
  assert.deepEqual(calls.splice(0), [0, 1]);
  context.playerEquipment.torch = true;
  update();
  assert.deepEqual(calls.splice(0), [1]);
  context.mountedWeapon = true;
  update();
  context.horseRiding.mounted = false;
  context.mountedWeapon = false;
  update();
  assert.deepEqual(calls, []);
});

test("the horse can turn in place while obstacles block translation", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("  const previousPlayerX = player.position.x;");
  const end = source.indexOf("  if (gameStarted && !bannerPickerOpen && !recruitmentPickerOpen) {", start);
  assert.ok(start >= 0 && end > start);
  let collisionChecks = 0;
  const context = {
    THREE, gameStarted: true, godMapViewActive: false,
    bannerPickerOpen: false, recruitmentPickerOpen: false,
    player: { position: new THREE.Vector3() }, playerGrounded: true,
    forward: new THREE.Vector3(), right: new THREE.Vector3(), moveDirection: new THREE.Vector3(),
    keys: new Set(["KeyA"]), cameraAngle: 0, thirdPersonView: false,
    thirdPersonOrbitAngle: 0, towerLadderClimb: null,
    horseRiding: { mounted: true }, mountedHorseHeading: 0,
    getHorseRidingSpeed, PLAYER_RUN_SPEED, turnHorseToward, delta: 0.1, playerLimit: 100,
    stairRiser: 0.4, getPlayerSurfaceHeight: () => 0,
    horsePositionBlocked: () => { collisionChecks += 1; return true; },
  };
  const step = `(function () {\n${source.slice(start, end)}\n})();`;
  for (let frame = 0; frame < 10; frame += 1) runInNewContext(step, context);
  assert.ok(Math.abs(context.mountedHorseHeading - Math.PI / 2) < 1e-10);
  assert.equal(context.player.position.length(), 0);
  assert.ok(collisionChecks > 0);
});

test("mounted A and D steering follows the horse heading instead of a 270-degree camera", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf("  const previousPlayerX = player.position.x;");
  const end = source.indexOf("  if (gameStarted && !bannerPickerOpen && !recruitmentPickerOpen) {", start);
  assert.ok(start >= 0 && end > start);
  const step = `(function () {\n${source.slice(start, end)}\n})();`;
  for (const [key, expectedHeading] of [
    ["KeyD", -Math.PI / 2],
    ["KeyA", Math.PI / 2],
  ]) {
    const context = {
      THREE, gameStarted: true, godMapViewActive: false,
      bannerPickerOpen: false, recruitmentPickerOpen: false,
      player: { position: new THREE.Vector3() }, playerGrounded: true,
      forward: new THREE.Vector3(), right: new THREE.Vector3(), moveDirection: new THREE.Vector3(),
      keys: new Set([key]), cameraAngle: 0, thirdPersonView: true,
      thirdPersonOrbitAngle: Math.PI * 1.5, towerLadderClimb: null,
      horseRiding: { mounted: true }, mountedHorseHeading: 0,
      getHorseRidingSpeed, PLAYER_RUN_SPEED, turnHorseToward, delta: 1, playerLimit: 100,
      stairRiser: 0.4, getPlayerSurfaceHeight: () => 0,
      horsePositionBlocked: () => false,
    };
    runInNewContext(step, context);
    assert.ok(Math.abs(context.mountedHorseHeading - expectedHeading) < 1e-10);
  }
});

test("mounting requires a nearby horse in front of the player", () => {
  const { riding, player } = setup();
  assert.equal(riding.isNearby(0), true);
  assert.equal(riding.isNearby(Math.PI), false);
  player.position.z = 3;
  assert.equal(riding.isNearby(0), false);
});

test("mounting, moving and dismounting keep the horse and rider together", () => {
  const { player, horse, playerVisual, riding, blocking } = setup();
  assert.equal(riding.mount(), true);
  assert.equal(riding.mounted, true);
  assert.equal(playerVisual.position.y, 1);
  assert.deepEqual(blocking, [false]);
  player.position.set(5, 0, 8);
  riding.syncHorse(Math.PI / 2);
  assert.deepEqual(horse.position.toArray(), [5, 0, 8]);
  assert.equal(horse.rotation.y, Math.PI / 2);
  assert.equal(riding.dismount(), true);
  assert.equal(riding.mounted, false);
  assert.equal(playerVisual.position.y, 0);
  assert.ok(player.position.distanceTo(horse.position) > 1.7);
  assert.deepEqual(blocking, [false, true]);
});

test("blocked mounting restores the obstacle and blocked dismount keeps the rider mounted", () => {
  const blockedMount = setup({ canPlaceHorse: false });
  assert.equal(blockedMount.riding.mount(), false);
  assert.equal(blockedMount.riding.mounted, false);
  assert.deepEqual(blockedMount.blocking, [false, true]);
  const blockedExit = setup({ canDismountAt: () => false });
  assert.equal(blockedExit.riding.mount(), true);
  assert.equal(blockedExit.riding.dismount(), false);
  assert.equal(blockedExit.riding.mounted, true);
  assert.deepEqual(blockedExit.blocking, [false]);
});

test("dismount skips unsafe heights and tries other directions", () => {
  let attempts = 0;
  const { player, riding } = setup({
    getTerrainHeight: (x) => x > 0 ? 2 : 0,
    canDismountAt: () => { attempts += 1; return true; },
  });
  assert.equal(riding.mount(), true);
  assert.equal(riding.dismount(), true);
  assert.ok(player.position.x <= 0);
  assert.equal(attempts, 1);
});

test("mounted pushing preserves NPC goals and waits for worker handoff", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("const playerPushAngleOffsets =");
  const end = source.indexOf("function pushNPCsBlockingMove(", start);
  assert.ok(start >= 0 && end > start);
  const npc = {
    alive: true, renderActive: true, offscreenWakePending: false,
    x: 0.8, z: 0, groundY: 0, scale: 1, fireSeatIndex: -1,
    goalX: 10, goalZ: 5, navPath: [{ x: 4, z: 5 }], navPathPending: true,
  };
  const pending = { ...npc, x: -0.8, offscreenWakePending: true, navPath: [] };
  let gridUpdates = 0;
  const context = {
    npcCrowd: [npc, pending], player: { position: { x: 0, y: 0, z: 0 } },
    horseRiding: { mounted: true },
    HORSE_RIDER_COLLISION_HEIGHT: 3.1, HORSE_NPC_PUSH_RADIUS: 1.05,
    playerCollisionHeight: 1.7, playerCollisionRadius: 0.4,
    npcCollisionHeight: 1.8, npcCollisionRadius: 0.4,
    isRecruitmentOfficerSeated: () => false,
    canNPCMoveTo: () => true,
    clampCitizenInteriorMovement() {},
    invalidateNPCPathRequest(unit) { unit.navPathPending = false; },
    getNPCGroundHeightAt: () => 0.25,
    updateNPCCollisionGridPosition() { gridUpdates += 1; },
  };
  runInNewContext(`${source.slice(start, end)}\npushNPCsFromPlayer(1, 0);`, context);
  assert.ok(npc.x > 1.45);
  assert.equal(npc.groundY, 0.25);
  assert.equal(npc.goalX, 10);
  assert.equal(npc.goalZ, 5);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(gridUpdates, 1);
  assert.equal(pending.x, -0.8);
});

test("horse collision includes NPCs awaiting an offscreen handoff", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function hitsNPC(");
  const end = source.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    npcCrowd: [{ alive: true, renderActive: false, offscreenWakePending: true, x: 0, z: 0, groundY: 0, scale: 1 }],
    npcCollisionHeight: 1.8,
    npcCollisionRadius: 0.4,
  };
  assert.equal(runInNewContext(`${source.slice(start, end + 2)}\nhitsNPC(0, 0, 0, 3.1, 1.05, true);`, context), true);
  assert.equal(runInNewContext("hitsNPC(0, 0, 0, 1.7, 0.4);", context), false);
});

test("mounted riders can aim a sword at nearby enemies", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function findPlayerAttackTarget(");
  const end = source.indexOf("function attackWithPlayerSword(", start);
  assert.ok(start >= 0 && end > start);
  const enemy = { x: 0, z: -1.2, groundY: 0, alive: true };
  const context = {
    THREE,
    npcCrowd: [enemy],
    player: { position: new THREE.Vector3() },
    playerCombatant: { groundY: 1 },
    camera: {
      updateMatrixWorld() {},
      getWorldDirection(direction) { direction.set(0, -1.15, -1.2).normalize(); },
    },
    getNPCFaction: () => "bandit",
    canPlayerAttackNPC: () => true,
  };
  assert.equal(runInNewContext(`${source.slice(start, end)}\nfindPlayerAttackTarget();`, context), enemy);
});

test("a crossbow cannot be fired while mounted", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function firePlayerCrossbow(");
  const end = source.indexOf("function damageGate(", start);
  assert.ok(start >= 0 && end > start);
  const projectile = { active: false, direction: new THREE.Vector3() };
  const context = {
    playerEquipment: { crossbow: true }, horseRiding: { mounted: true }, playerSwordTransitionTimer: 0,
    playerAttackCooldown: 0, playerAttackTimer: 0, gameStarted: true,
    overlay: { classList: { contains: () => true } },
    arrowProjectileSlots: [projectile],
    player: { position: new THREE.Vector3(2, 0, 3) },
    playerCombatant: { groundY: 1 }, PLAYER_COMBATANT_INDEX: 2147483647,
    camera: {
      position: new THREE.Vector3(2, 2.8, 3),
      updateMatrixWorld() {},
      getWorldDirection(direction) { direction.set(0, 0, -1); },
    },
    playerBoltDirection: new THREE.Vector3(), playerBoltAim: new THREE.Vector3(),
    crossbowBoltSpeed: 20, projectileGravity: 9.8,
    isPlayerGuarding: () => false,
    findPlayerProjectileGuardTarget: () => null,
    prepareProjectileGuard() {}, playWeaponSound() {}, renderNPCProjectile() {},
  };
  runInNewContext(`${source.slice(start, end)}\nfirePlayerCrossbow();`, context);
  assert.equal(projectile.active, false);
});

test("mounting puts away a crossbow without affecting the bow", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("  onMountedChange(mounted) {");
  const end = source.indexOf("\n  },\n});", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    lordHorseHealth: { hidden: true },
    playerEquipment: { crossbow: true, bow: false },
    playerCombatant: { weaponType: 2 },
    playerAttackTimer: 0.2,
  };
  const handler = runInNewContext(`({${source.slice(start, end + 4)}}).onMountedChange`, context);
  handler(true);
  assert.equal(context.playerEquipment.crossbow, false);
  assert.equal(context.playerCombatant.weaponType, -1);
  assert.equal(context.playerAttackTimer, 0);
  context.playerEquipment.bow = true;
  context.playerCombatant.weaponType = 3;
  handler(true);
  assert.equal(context.playerEquipment.bow, true);
  assert.equal(context.playerCombatant.weaponType, 3);
});
