import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { planRecruitTeleport } from "../src/debug/recruit-teleport.js";
import { updateNPCStuckDetour } from "../src/core/npc-stuck-detour.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function getFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end + 2);
}

function recruit(index, renderActive = false) {
  return {
    index, generation: 1, alive: true, playerRecruited: true, role: "soldier",
    x: -30 - index, z: 0, groundY: 0, scale: 1, renderActive,
    offscreenWakePending: false, pendingRecruitTeleport: null,
    navPath: [{ x: 5, z: 5 }], health: 80,
  };
}

test("recruit teleport reserves distinct safe positions and rejects insufficient space", () => {
  const recruits = Array.from({ length: 8 }, (_, index) => recruit(index));
  const options = {
    recruits, x: 0, z: 0,
    collisionRadius: 0.4,
    playerCollisionRadius: 0.4,
    getTerrainHeight: () => 0,
    isWalkable: (x, z) => !(x > 0 && Math.abs(z) < 0.5),
    isTerrainWalkable: () => true,
    isOccupied: (x, z) => x < -1.5 && Math.abs(z) < 0.5,
  };
  const positions = planRecruitTeleport(options);
  assert.equal(positions.length, 8);
  for (let i = 0; i < positions.length; i += 1) {
    const position = positions[i];
    assert.ok(Math.hypot(position.x, position.z) >= 2 - 1e-8);
    assert.ok(options.isWalkable(position.x, position.z));
    assert.equal(options.isOccupied(position.x, position.z), false);
    for (let j = 0; j < i; j += 1) {
      assert.ok(Math.hypot(position.x - positions[j].x, position.z - positions[j].z) >= 1.05 - 1e-8);
    }
  }
  assert.equal(planRecruitTeleport({ ...options, isWalkable: () => false }), null);
  assert.equal(planRecruitTeleport({ ...options, isTerrainWalkable: () => false }), null);
  const sloped = planRecruitTeleport({ ...options, getTerrainHeight: (x) => x * 0.2 });
  assert.ok(sloped.some((position) => Math.abs(position.groundY) > 0.35));
});

function createHarness() {
  const high = recruit(1, true);
  const low = recruit(2, false);
  const guard = { ...recruit(3), playerRecruited: false, x: 102, z: 100 };
  const dead = { ...recruit(4), alive: false };
  const messages = [];
  const toasts = [];
  const moves = [];
  const position = {
    x: 0, y: 0, z: 0,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; },
  };
  class Vector2 {}
  class Raycaster {
    setFromCamera() {}
    intersectObject() { return [{ point: { x: 100, z: 100 } }]; }
  }
  const context = {
    thirdPersonTestMode: true, gameStarted: true, godMapViewActive: true,
    camera: { updateMatrixWorld() {} }, ground: {},
    renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } },
    THREE: { Vector2, Raycaster, MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    player: { position },
    playerLimit: 1000, worldHalfExtent: 1000,
    playerCollisionHeight: 1.7, playerCollisionRadius: 0.4,
    npcCollisionHeight: 1.8, npcCollisionRadius: 0.4,
    terrainDefaults: { maxStepHeight: 0.35 },
    npcCrowd: [high, low, guard, dead],
    getTerrainHeight: () => 0,
    hitsPlayerObstacle: () => false, overlapsStairArea: () => false, hitsNPC: () => false,
    isNPCSpawnPositionWalkable: () => true,
    isNPCGroundTransitionWalkable: () => true,
    planRecruitTeleport,
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    updateNPCCollisionGridPosition: (npc, x, z) => moves.push([npc.index, x, z]),
    refreshCombatantCaches() {},
    keys: { clear() {} },
    setGodMapViewActive(active) { context.godMapViewActive = active; },
    showToast: (text) => toasts.push(text),
    jumpVelocity: 1, playerGrounded: false, towerLadderClimb: null, towerLadderAutoCooldown: 0,
  };
  const functions = [
    "isRecruitTeleportOccupied", "findRecruitTeleportPositions",
    "resetNPCStuckTracking", "completePendingRecruitTeleport", "teleportPlayerFromMap",
  ].map(getFunction).join("\n");
  runInNewContext(`${functions}\nthis.teleport = teleportPlayerFromMap; this.complete = completePendingRecruitTeleport;`, context);
  return { context, high, low, guard, dead, messages, toasts, moves };
}

test("map teleport waits for offscreen handoff and separates recruits from player and NPCs", () => {
  const { context, high, low, guard, dead, messages, moves } = createHarness();
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  assert.equal(context.player.position.x, 100);
  assert.equal(high.pendingRecruitTeleport, null);
  assert.ok(low.pendingRecruitTeleport);
  assert.equal(low.x, -32);
  assert.equal(low.offscreenWakePending, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "wake");
  assert.equal(messages[0].index, low.index);
  assert.equal(guard.x, 102);
  assert.equal(dead.x, -34);
  low.health = 63;
  low.renderActive = true;
  low.offscreenWakePending = false;
  assert.equal(context.complete(low), true);
  assert.equal(low.health, 63);
  assert.equal(low.aiState, "follow-player");
  assert.equal(low.navPath.length, 0);
  assert.ok(Math.hypot(high.x - 100, high.z - 100) >= 1.05);
  assert.ok(Math.hypot(low.x - 100, low.z - 100) >= 1.05);
  assert.ok(Math.hypot(high.x - low.x, high.z - low.z) >= 1.05 - 1e-8);
  assert.ok(Math.hypot(high.x - guard.x, high.z - guard.z) >= 1.05 - 1e-8);
  assert.ok(Math.hypot(low.x - guard.x, low.z - guard.z) >= 1.05 - 1e-8);
  assert.equal(moves.length, 2);
});

test("map teleport aborts without enough space and remains test-mode only", () => {
  const { context, high, low, messages, toasts } = createHarness();
  context.isNPCSpawnPositionWalkable = () => false;
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  assert.equal(context.player.position.x, 0);
  assert.equal(high.pendingRecruitTeleport, null);
  assert.equal(low.pendingRecruitTeleport, null);
  assert.equal(messages.length, 0);
  assert.match(toasts[0], /安全空間/);
  context.thirdPersonTestMode = false;
  context.isNPCSpawnPositionWalkable = () => true;
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  assert.equal(context.player.position.x, 0);
});

test("a delayed worker wake replans if an NPC occupied the reserved position", () => {
  const { context, low, guard } = createHarness();
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  const destination = low.pendingRecruitTeleport;
  guard.x = destination.x;
  guard.z = destination.z;
  low.renderActive = true;
  low.offscreenWakePending = false;
  assert.equal(context.complete(low), true);
  assert.ok(Math.hypot(low.x - guard.x, low.z - guard.z) >= 1.05 - 1e-8);
});

test("an already-pending worker wake is reused for the teleport", () => {
  const { context, low, messages } = createHarness();
  low.offscreenWakePending = true;
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  assert.ok(low.pendingRecruitTeleport);
  assert.equal(messages.length, 0);
  low.renderActive = true;
  low.offscreenWakePending = false;
  assert.equal(context.complete(low), true);
  assert.ok(Math.hypot(low.x - 100, low.z - 100) >= 1.05);
});

test("teleport discards stale stuck and detour state for high and low frequency recruits", () => {
  const { context, high, low, moves } = createHarness();
  for (const npc of [high, low]) {
    npc.navStuckAnchorX = npc.x;
    npc.navStuckAnchorZ = npc.z;
    npc.navStuckTimer = 2.9;
    npc.stuckDetour = { x: -40, z: 0, goalX: 108, goalZ: 100, remaining: 5 };
    npc.stuckDetourAttempt = 3;
    npc.heading = 0;
  }
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  low.renderActive = true;
  low.offscreenWakePending = false;
  context.complete(low);
  for (const npc of [high, low]) {
    assert.equal(npc.navStuckTimer, 0);
    assert.equal(npc.navStuckAnchorX, npc.x);
    assert.equal(npc.navStuckAnchorZ, npc.z);
    assert.equal(npc.stuckDetour, null);
    assert.equal(npc.stuckDetourAttempt, 0);
    assert.equal(npc.health, 80);
  }
  assert.equal(moves.length, 2);
});

test("teleported recruits follow outside the city movement limit without snapping back", () => {
  const { context, high, low, moves } = createHarness();
  for (const npc of [high, low]) npc.heading = 0;
  Object.assign(context, {
    npcLimit: 71.5, cityInteriorLimit: 25, npcObstaclePadding: 0.1,
    npcStuckDisplacement: 0.2, npcStuckDuration: 3,
    getNPCMovementState: () => "run", roadStep: {},
    npcCommutesOutsideCity: () => false,
    shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour,
    isCastleAttacker: () => false, isGroundPatrol: () => false,
    roadWaypoint: () => false, isNPCNavigationStepWalkable: () => true,
    getSmoothedNavigationDestination: (npc, point) => point,
    getNPCSlopeAdjustedDestination: (npc, point) => point,
    getNPCMovementSpeed: () => 4, getNPCGroundHeightAt: () => 0,
    isOnOutlyingCastleRamp: () => false, getNPCProximityAvoidance: () => null,
    canNPCMoveTo: () => true,
    recoverStuckNPC: () => { throw new Error("unexpected stuck recovery"); },
  });
  runInNewContext(
    `${getFunction("updateNPCStuckDetection")}\n${getFunction("clampCitizenInteriorMovement")}\n${getFunction("moveNPCTo")}\nthis.move = moveNPCTo;`,
    context,
  );
  context.teleport({ button: 0, clientX: 400, clientY: 300 });
  low.renderActive = true;
  low.offscreenWakePending = false;
  context.complete(low);
  context.player.position.x += 8;
  for (const npc of [high, low]) {
    const x = npc.x;
    const z = npc.z;
    context.move(npc, context.player.position.x, context.player.position.z, 0.1, 3);
    assert.ok(Math.hypot(npc.x - x, npc.z - z) <= 0.41);
    assert.ok(npc.x > x);
    assert.equal(npc.health, 80);
  }
  assert.equal(moves.length, 4);
});
