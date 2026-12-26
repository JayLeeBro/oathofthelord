import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { blocksRangedLineOfSight } from "../src/core/ballistics.js";
import { isOutlyingGarrisonTarget } from "../src/entities/outlying-castle-garrison.js";
import { getNomadRiderHeightOffset } from "../src/entities/nomad-rider-height.js";
import {
  CENTRAL_TOWER_MERLON_COUNT,
  CENTRAL_TOWER_MERLON_RADIUS,
  CENTRAL_TOWER_MERLON_WIDTH,
  lineHitsCentralTowers,
} from "../src/core/central-tower-line-of-sight.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);
const rangedLineOfSightSource = source.match(
  /function hasRangedLineOfSight\(shooter, target\) \{[\s\S]*?\n\}/,
)?.[0];
const targetRangeFunctionsSource = [
  source.match(/function getNPCTargetVisionRange\(npc, target, baseRange\) \{[\s\S]*?\n\}/)?.[0],
  source.match(/function getNPCAttackRange\(npc, target\) \{[\s\S]*?\n\}/)?.[0],
].filter(Boolean).join("\n");

test("central tower projectiles pass through gaps but hit each rotated merlon", () => {
  const scale = 0.4;
  const radius = CENTRAL_TOWER_MERLON_RADIUS * scale;
  const y = 12 + 1.4 * scale + 0.45;
  const towers = {
    positions: [
      { x: -30, z: -30 }, { x: 30, z: -30 },
      { x: -30, z: 30 }, { x: 30, z: 30 },
      { x: -8, z: -30 }, { x: 8, z: -30 },
    ],
    outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale,
  };
  for (const tower of towers.positions) {
    for (let index = 0; index < CENTRAL_TOWER_MERLON_COUNT; index += 1) {
      const angle = index * Math.PI * 2 / CENTRAL_TOWER_MERLON_COUNT;
      const gapAngle = angle + Math.PI / CENTRAL_TOWER_MERLON_COUNT;
      assert.equal(lineHitsCentralTowers(
        tower.x, y, tower.z,
        tower.x + Math.cos(angle) * (radius + 2), y,
        tower.z + Math.sin(angle) * (radius + 2), towers,
      ), true);
      assert.equal(lineHitsCentralTowers(
        tower.x, y, tower.z,
        tower.x + Math.cos(gapAngle) * (radius + 2), y,
        tower.z + Math.sin(gapAngle) * (radius + 2), towers,
      ), false);
    }
  }
});

test("tower merlon collision matches rotated corners and height", () => {
  const scale = 0.4;
  const towers = {
    positions: [{ x: 0, z: 0 }],
    outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale,
  };
  const angle = Math.PI / 6;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const radius = CENTRAL_TOWER_MERLON_RADIUS * scale;
  const halfWidth = CENTRAL_TOWER_MERLON_WIDTH * scale / 2;
  const centerX = cosine * radius;
  const centerZ = sine * radius;
  const y = 12 + 1.4 * scale + 0.45;
  const local = halfWidth * 0.95;
  const cornerX = centerX + cosine * local + sine * local;
  const cornerZ = centerZ - sine * local + cosine * local;
  assert.ok(cornerX - centerX > halfWidth);
  assert.equal(lineHitsCentralTowers(cornerX, y - 0.2, cornerZ, cornerX, y + 0.2, cornerZ, towers), true);

  const outsideX = centerX + halfWidth * 0.9;
  const outsideZ = centerZ + halfWidth * 0.9;
  assert.equal(lineHitsCentralTowers(outsideX, y - 0.2, outsideZ, outsideX, y + 0.2, outsideZ, towers), false);
  assert.equal(lineHitsCentralTowers(0, y + 1, 0, 6, y + 1, 0, towers), false);
  assert.equal(lineHitsCentralTowers(0, 11, 0, 6, 11, 0, towers), true);
});

test("projectile blocking uses the central tower merlons rather than a solid ring", () => {
  const start = source.indexOf("function getLineBoxIntersection(");
  const end = source.indexOf("function lineHitsOutlyingCastleGate(", start);
  const towers = {
    positions: [{ x: 0, z: 0 }],
    outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale: 0.4,
  };
  const isBlocked = runInNewContext(
    `${source.slice(start, end)}\nisRangedLineBlocked;`,
    {
      wallCollisionBoxes: [], wallTopY: 6.8, stairRailingCollisionBoxes: [],
      stairSolidCollisionBoxes: [], stairWallCollisionBoxes: [],
      towerLintelCollisionBoxes: [], courtyardStructureCollisionBoxes: [],
      blocksRangedLineOfSight, lineHitsOutlyingCastleGate: () => false,
      lineHitsTower: (x1, y1, z1, x2, y2, z2, includeEnd) =>
        lineHitsCentralTowers(x1, y1, z1, x2, y2, z2, towers, false, includeEnd),
      hitsCityWall: () => false,
      THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    },
  );
  const y = 13.01;
  assert.equal(isBlocked(0, y, 0, 6, y, 0), true);
  assert.equal(isBlocked(0, y, 0, 6 * Math.cos(Math.PI / 12), y, 6 * Math.sin(Math.PI / 12)), false);
});

function createLineOfSightHarness(overrides = {}) {
  const context = {
    outlyingCastles: [],
    gateDestroyed: false,
    gateOpenAmount: 0,
    gateTargetOpenAmount: 0,
    elapsed: 0,
    getDynamicGateLineOfSightBoxes: () => [],
    outlyingCastlesById: new Map(),
    isOutlyingWallExteriorRangedTarget: () => false,
    isOutlyingWallGarrison: (npc) =>
      Boolean(npc?.homeCastleId && npc.garrisonLevel === "wall"),
    isPhysicallyInsideOutlyingCastle: (_castle, npc) =>
      Boolean(npc.insideCastle),
    lineIntersectsXZGateRect: () => false,
    isGateBlockingAttack: () => false,
    isRangedLineBlocked: () => true,
    getNomadRiderHeightOffset,
    ...overrides,
  };
  runInNewContext(
    `${rangedLineOfSightSource}; globalThis.testLineOfSight = hasRangedLineOfSight;`,
    context,
  );
  return context.testLineOfSight;
}

test("nearest visible enemy selection skips line-of-sight checks for farther targets", () => {
  const start = source.indexOf("function findVisibleArmedEnemy(");
  const end = source.indexOf("function isExteriorGroundCombatant(", start);
  const near = { index: 1, x: 2, z: 0, groundY: 0 };
  const farther = { index: 2, x: 3, z: 0, groundY: 0 };
  const closerBlocked = { index: 3, x: 1, z: 0, groundY: 0 };
  const checked = [];
  const context = {
    isArmedNPC: () => true,
    illuminatedVisibilityRange: 20,
    gameStarted: false,
    forEachNearbyNPC: (_x, _z, _range, visit) => {
      [near, farther, closerBlocked].forEach(visit);
    },
    canNPCFightTarget: () => true,
    getNPCTargetVisionRange: () => 10,
    hasRangedLineOfSight: (_npc, target) => {
      checked.push(target.index);
      return target !== closerBlocked;
    },
  };
  runInNewContext(source.slice(start, end), context);
  assert.equal(context.findVisibleArmedEnemy({ x: 0, z: 0, groundY: 0 }, 10), near);
  assert.deepEqual(checked, [1, 3]);
});

test("ranged NPC firing range tracks vision and target illumination", () => {
  const ranges = { base: 30, visibility: 20 };
  const context = {
    getNPCBaseVisionRange: () => ranges.base,
    getNPCVisibilityRange: () => ranges.visibility,
  };
  runInNewContext(
    `${targetRangeFunctionsSource}\nthis.getTargetVisionRange = getNPCTargetVisionRange; this.getAttackRange = getNPCAttackRange;`,
    context,
  );
  const rangedNPC = { weaponType: 3 };
  const litTarget = { alive: true };
  assert.equal(context.getTargetVisionRange(rangedNPC, litTarget, ranges.base), 50);
  assert.equal(context.getAttackRange(rangedNPC, litTarget), 50);
  ranges.base = 25;
  ranges.visibility = 10;
  assert.equal(context.getTargetVisionRange(rangedNPC, litTarget, ranges.base), 35);
  assert.equal(context.getAttackRange(rangedNPC, litTarget), 35);
});

test("central wall archers respect wall collision in high-frequency mode", () => {
  const hasRangedLineOfSight = createLineOfSightHarness();
  const shooter = {
    index: 1,
    x: 0,
    z: -30,
    groundY: 7,
    weaponType: 3,
    role: "soldier",
  };
  const target = {
    index: 2,
    x: 0,
    z: -20,
    groundY: 0,
    targetCastleId: "central",
    faction: "enemy",
    enteredCity: true,
  };

  assert.equal(hasRangedLineOfSight(shooter, target), false);
});

test("line-of-sight cache refreshes when a nomad rider dismounts", () => {
  const heights = [];
  const sight = createLineOfSightHarness({
    isRangedLineBlocked: (_x1, y1, _z1, _x2, y2) => {
      heights.push([y1, y2]);
      return y1 < 2;
    },
  });
  const shooter = {
    index: 1, x: 0, z: 0, groundY: 0, scale: 0.9, alive: true,
    nomadBandit: true, mount: { phase: "mounted" },
  };
  const target = { index: 2, x: 5, z: 0, groundY: 0 };
  assert.equal(sight(shooter, target), true);
  assert.equal(sight(shooter, target), true);
  shooter.mount.phase = "dead";
  assert.equal(sight(shooter, target), false);
  assert.equal(heights.length, 2);
  assert.ok(heights[0][0] > 2);
  assert.equal(heights[1][0], 1.16);
});

test("closed outlying gate blocks ground-to-interior sight but not a clear shot from its wall", () => {
  const hasRangedLineOfSight = createLineOfSightHarness({
    outlyingCastles: [{
      id: "outer",
      gateDestroyed: false,
      gateOpenAmount: 0,
    }],
    isRangedLineBlocked: () => false,
  });
  const shooter = {
    index: 1,
    x: 10,
    z: 10,
    groundY: 7,
    weaponType: 3,
    homeCastleId: "outer",
    garrisonLevel: "wall",
    insideCastle: false,
  };
  const target = {
    index: 2,
    x: 11,
    z: 11,
    groundY: 0,
    insideCastle: true,
  };

  assert.equal(hasRangedLineOfSight({ ...shooter, garrisonLevel: "ground" }, target), false);
  assert.equal(hasRangedLineOfSight(shooter, target), true);
  const blockedLine = createLineOfSightHarness({
    outlyingCastles: [{ id: "outer", gateDestroyed: false, gateOpenAmount: 0 }],
    isRangedLineBlocked: () => true,
  });
  assert.equal(blockedLine({ ...shooter, rangedLineOfSightCache: undefined }, target), false);
  assert.equal(hasRangedLineOfSight({ ...shooter, homeCastleId: "other" }, target), false);
});

test("visible outlying wall guard prioritizes visible intruders over exterior attackers", () => {
  const start = source.indexOf("function findVisibleArmedEnemy(");
  const end = source.indexOf("function isExteriorGroundCombatant(", start);
  const castle = { id: "outer" };
  const exterior = { index: 1, x: 2, z: 0, groundY: 0, targetCastleId: "outer" };
  const interior = { index: 2, x: 9, z: 0, groundY: 0, targetCastleId: "outer", insideCastle: true };
  const context = {
    outlyingCastlesById: new Map([["outer", castle]]),
    isArmedNPC: () => true,
    illuminatedVisibilityRange: 0,
    gameStarted: false,
    forEachNearbyNPC: (_x, _z, _range, visit) => [exterior, interior].forEach(visit),
    canNPCFightTarget: () => true,
    isValidOutlyingWallTarget: (home, target) => target.targetCastleId === home.id,
    isPhysicallyInsideOutlyingCastle: (_home, target) => Boolean(target.insideCastle),
    getNPCTargetVisionRange: () => 20,
    hasRangedLineOfSight: () => true,
  };
  runInNewContext(source.slice(start, end), context);
  const guard = { x: 0, z: 0, groundY: 0 };
  assert.equal(context.findVisibleArmedEnemy(guard, 20, "outer"), interior);
  context.hasRangedLineOfSight = (_guard, target) => target !== interior;
  assert.equal(context.findVisibleArmedEnemy(guard, 20, "outer"), exterior);
});

test("visible castle guards recognize hostile recruits without a castle order", () => {
  const recruit = {
    index: 2, x: 0, z: 8, groundY: 0, alive: true,
    faction: "lord", playerRecruited: true, insideCastle: true,
  };
  const context = {
    isOutlyingGarrisonTarget,
    npcCrowd: [recruit],
    outlyingCastlesById: new Map([["outer", { id: "outer" }]]),
    isArmedNPC: () => true,
    illuminatedVisibilityRange: 0,
    gameStarted: false,
    forEachNearbyNPC: (_x, _z, _range, visit) => visit(recruit),
    canNPCFightTarget: (guard, target) => guard.faction !== target.faction,
    areOpposingFactions: (guard, target) => guard.faction !== target.faction,
    isCastleAttacker: (target) => target.targetCastleId === "central",
    isPhysicallyInsideCity: (target) => target.insideCastle,
    isPhysicallyInsideOutlyingCastle: (_castle, target) => target.insideCastle,
    canSoldierEngageTarget: (guard, target) => guard.faction !== target.faction,
    getNPCTargetVisionRange: () => 20,
    hasRangedLineOfSight: () => true,
  };
  const predicate = source.match(/function isValidOutlyingWallTarget\(castle, target\) \{[\s\S]*?\n\}/)?.[0];
  const exterior = source.match(/function isOutlyingWallExteriorRangedTarget\(castle, target\) \{[\s\S]*?\n\}/)?.[0];
  const start = source.indexOf("function findVisibleArmedEnemy(");
  const end = source.indexOf("function findInteriorGroundDefenderForAttacker(", start);
  runInNewContext(`${predicate}\n${exterior}\n${source.slice(start, end)}`, context);
  const enemyGuard = { x: 0, z: 0, groundY: 0, faction: "frostwolf-clan" };
  const friendlyGuard = { ...enemyGuard, faction: "lord" };
  const castle = { id: "outer" };
  assert.equal(context.findVisibleArmedEnemy(enemyGuard, 20, "outer"), recruit);
  assert.equal(context.findNearestInteriorOutlyingAttacker(enemyGuard, castle), recruit);
  assert.equal(context.findNearestInteriorCentralAttacker(enemyGuard), recruit);
  assert.equal(context.findVisibleArmedEnemy(friendlyGuard, 20, "outer"), null);
  assert.equal(context.findNearestInteriorOutlyingAttacker(friendlyGuard, castle), null);
  assert.equal(context.findNearestInteriorCentralAttacker(friendlyGuard), null);
  recruit.playerRecruited = false;
  assert.equal(context.findVisibleArmedEnemy(enemyGuard, 20, "outer"), null);
  assert.equal(context.findNearestInteriorOutlyingAttacker(enemyGuard, castle), null);
  assert.equal(context.findNearestInteriorCentralAttacker(enemyGuard), null);
});

test("visible outlying wall guards keep exterior ranged targets across wake and use 3D gate blocking", () => {
  const castle = { id: "outer", gateDestroyed: false, gateOpenAmount: 0 };
  const target = { index: 2, alive: true, faction: "enemy", weaponType: 2, insideCastle: false, x: 0, z: -40, groundY: 0 };
  const guard = { index: 1, homeCastleId: "outer", garrisonLevel: "wall", insideCastle: true, x: 0, z: -30, groundY: 7 };
  const predicate = source.match(/function isValidOutlyingWallTarget\(castle, target\) \{[\s\S]*?\n\}/)?.[0];
  const exterior = source.match(/function isOutlyingWallExteriorRangedTarget\(castle, target\) \{[\s\S]*?\n\}/)?.[0];
  const context = {
    isOutlyingGarrisonTarget,
    isPhysicallyInsideOutlyingCastle: (_castle, npc) => Boolean(npc.insideCastle),
  };
  runInNewContext(`${predicate}\n${exterior}`, context);
  assert.equal(context.isValidOutlyingWallTarget(castle, target), true);
  assert.equal(context.isValidOutlyingWallTarget(castle, { ...target, weaponType: 0 }), false);
  assert.equal(context.isValidOutlyingWallTarget(castle, { ...target, insideCastle: true }), false);
  const lineOfSight = createLineOfSightHarness({
    outlyingCastles: [castle], outlyingCastlesById: new Map([["outer", castle]]),
    isOutlyingWallExteriorRangedTarget: context.isOutlyingWallExteriorRangedTarget,
    getDynamicGateLineOfSightBoxes: () => [{ castleId: "outer" }],
    lineIntersectsXZGateRect: () => true,
    isRangedLineBlocked: () => false,
  });
  assert.equal(lineOfSight(guard, target), true);
  const blockedLine = createLineOfSightHarness({
    outlyingCastles: [castle], outlyingCastlesById: new Map([["outer", castle]]),
    isOutlyingWallExteriorRangedTarget: context.isOutlyingWallExteriorRangedTarget,
    getDynamicGateLineOfSightBoxes: () => [{ castleId: "outer" }],
    lineIntersectsXZGateRect: () => true,
    isRangedLineBlocked: () => true,
  });
  assert.equal(blockedLine({ ...guard, rangedLineOfSightCache: undefined }, target), false);
});

test("ground ranged shooters can see outlying wall guards across a closed boundary only with a clear 3D shot", () => {
  const castle = { id: "outer", gateDestroyed: false, gateOpenAmount: 0 };
  const shooter = { index: 1, weaponType: 2, x: 0, z: -50, groundY: 0, insideCastle: false };
  const target = { index: 2, alive: true, homeCastleId: "outer", garrisonLevel: "wall", x: 0, z: -27, groundY: 7, insideCastle: true };
  const clear = createLineOfSightHarness({
    outlyingCastles: [castle], outlyingCastlesById: new Map([["outer", castle]]),
    isRangedLineBlocked: () => false,
  });
  assert.equal(clear(shooter, target), true);
  const blocked = createLineOfSightHarness({
    outlyingCastles: [castle], outlyingCastlesById: new Map([["outer", castle]]),
    isRangedLineBlocked: () => true,
  });
  assert.equal(blocked({ ...shooter, rangedLineOfSightCache: undefined }, target), false);
  assert.equal(clear({ ...shooter, weaponType: 0, rangedLineOfSightCache: undefined }, target), false);
});

test("outlying wall guard interrupts an exterior firing lock for a visible intruder", () => {
  const text = source.replace(/\r\n/g, "\n");
  const start = text.indexOf("  if (\n    npc.aiDecisionTimer <= 0 &&\n    npc.weaponType >= 2 &&\n    isOutlyingWallGarrison(npc)");
  const end = text.indexOf("  if (npc.rangedFiringTargetIndex >= 0 && npc.weaponType >= 2)", start);
  assert.ok(start >= 0 && end > start);
  const outside = { index: 2, alive: true };
  const intruder = { index: 3, alive: true, insideCastle: true };
  const npc = {
    homeCastleId: "outer", weaponType: 2, aiDecisionTimer: 0,
    targetIndex: 2, rangedFiringTargetIndex: 2, rangedFiringActive: true,
    retaliationTimer: 1, retaliationTargetIndex: 2, attackTargetIndex: 2,
    attackTimer: 0.3, attackResolved: false,
  };
  const context = {
    npc, outlyingCastlesById: new Map([["outer", {}]]),
    isOutlyingWallGarrison: () => true,
    getNPCCombatTarget: () => outside,
    isPhysicallyInsideOutlyingCastle: (_castle, target) => Boolean(target.insideCastle),
    findVisibleOutlyingWallTarget: () => intruder,
    getNPCRangedVisionRange: () => 50,
    random: () => 0,
  };
  runInNewContext(text.slice(start, end), context);
  assert.equal(npc.targetIndex, 3);
  assert.equal(npc.rangedFiringTargetIndex, -1);
  assert.equal(npc.retaliationTargetIndex, -1);
  assert.equal(npc.attackResolved, true);
});

test("outlying wall combat keeps an interior target over a closer exterior target", () => {
  const start = source.indexOf("function getNearestVisibleCombatTarget(");
  const end = source.indexOf("function engageNPC(", start);
  const inside = { index: 3, alive: true, insideCastle: true };
  const outside = { index: 2, alive: true, insideCastle: false };
  const npc = {
    homeCastleId: "outer", nearestCombatScanTimer: 1,
    nearestCombatTargetIndex: 2, rangedFiringTargetIndex: -1,
    attackTargetIndex: -1, rangedAdvanceTimer: 0,
  };
  const context = {
    npc, inside, outside,
    isRangedSoldier: () => false,
    getNPCCombatTarget: () => outside,
    canNPCFightTarget: () => true,
    isOutlyingWallGarrison: () => true,
    outlyingCastlesById: new Map([["outer", {}]]),
    isPhysicallyInsideOutlyingCastle: (_castle, target) => target.insideCastle,
    closerCombatTarget: (_npc, _target, nearest) => nearest,
  };
  assert.equal(
    runInNewContext(`${source.slice(start, end)}\ngetNearestVisibleCombatTarget(npc, inside, 0.1);`, context),
    inside,
  );
});

test("Worker line-of-sight boxes identify their owning castle walls", () => {
  const start = source.indexOf("function getLineOfSightBoxes()");
  const end = source.indexOf("function getDynamicGateLineOfSightBoxes()", start);
  const wall = { minX: -1, maxX: 1, minY: 0, maxY: 5, minZ: -1, maxZ: 1 };
  const building = { minX: 3, maxX: 4, minY: 0, maxY: 5, minZ: 3, maxZ: 4 };
  const outerWall = { ...building, fortificationCastleId: "outer" };
  const castle = {
    id: "outer", x: 100, z: 200, wallHalfExtent: 30,
    rotationCosine: 1, rotationSine: 0, groundY: 0, foundationHeight: 1,
  };
  const boxes = runInNewContext(
    `let cachedLineOfSightBoxes = null;\n${source.slice(start, end)}\ngetLineOfSightBoxes();`,
    {
      wallCollisionBoxes: [wall], wallTopY: 7,
      stairRailingCollisionBoxes: [], stairSolidCollisionBoxes: [],
      stairWallCollisionBoxes: [], towerLintelCollisionBoxes: [],
      courtyardStructureCollisionBoxes: [building, outerWall], treeObstacles: new Set(),
      blocksRangedLineOfSight: () => true, outlyingCastles: [castle],
      getOutlyingWorldPosition: (item, x, z) => ({ x: item.x + x, z: item.z + z }),
    },
  );
  assert.equal(boxes[0].fortificationCastleId, "central");
  assert.equal(boxes[0].courtyardStructure, false);
  assert.equal(boxes[1].fortificationCastleId, undefined);
  assert.equal(boxes[1].courtyardStructure, true);
  assert.equal(boxes[2].fortificationCastleId, "outer");
  assert.equal(boxes.filter((box) => box.fortificationCastleId === "outer").length, 5);
});

test("scene collision registration preserves fortification ownership", () => {
  const registrySource = readFileSync(
    new URL("../src/core/scene-object-registry.js", import.meta.url),
    "utf8",
  ).replace('import * as THREE from "three";', "")
    .replace("export function createSceneObjectRegistry", "function createSceneObjectRegistry");
  class Box3 {
    setFromObject(source) {
      this.min = { x: 0, y: 0, z: 0 };
      this.max = { x: 1, y: 1, z: 1 };
      return this;
    }
    isEmpty() { return false; }
  }
  const createRegistry = runInNewContext(
    `${registrySource}\ncreateSceneObjectRegistry;`,
    { THREE: { Box3 } },
  );
  const children = [
    { isMesh: true, userData: { sceneCollision: true, fortificationCastleId: "outer" } },
    { isMesh: true, userData: { sceneCollision: true } },
  ];
  const object = {
    isObject3D: true,
    updateWorldMatrix() {},
    traverse(callback) { children.forEach(callback); },
  };
  const collisionBoxes = [];
  const registry = createRegistry({ scene: { add() {} }, collisionBoxes });
  registry.registerSceneObject(object, { id: "outer" });
  assert.equal(collisionBoxes[0].fortificationCastleId, "outer");
  assert.equal(collisionBoxes[1].fortificationCastleId, undefined);
  registry.refreshCollisionBounds("outer");
  assert.equal(collisionBoxes[0].fortificationCastleId, "outer");
});

test("unregistering a scene object removes its collision boxes and notifies navigation", () => {
  const registrySource = readFileSync(
    new URL("../src/core/scene-object-registry.js", import.meta.url),
    "utf8",
  ).replace('import * as THREE from "three";', "")
    .replace("export function createSceneObjectRegistry", "function createSceneObjectRegistry");
  class Box3 {
    setFromObject() {
      this.min = { x: 0, y: 0, z: 0 };
      this.max = { x: 1, y: 1, z: 1 };
      return this;
    }
    isEmpty() { return false; }
  }
  const createRegistry = runInNewContext(`${registrySource}\ncreateSceneObjectRegistry;`, { THREE: { Box3 } });
  const collisionBoxes = [{ minX: -1 }];
  const changes = [];
  let detached = false;
  const object = {
    isObject3D: true,
    updateWorldMatrix() {},
    traverse(callback) { callback({ isMesh: true, userData: { sceneCollision: true } }); },
    removeFromParent() { detached = true; },
  };
  const registry = createRegistry({
    scene: { add() {} }, collisionBoxes,
    onObstaclesChanged: (boxes) => changes.push(boxes.length),
  });
  registry.registerSceneObject(object, { id: "bandit-camp-0", trackObstacleOwner: true });
  assert.equal(collisionBoxes[1].sceneObjectId, "bandit-camp-0");
  registry.unregisterSceneObject("bandit-camp-0");
  assert.equal(detached, true);
  assert.equal(collisionBoxes.length, 1);
  assert.deepEqual(changes, [2, 1]);
  assert.equal(registry.getRegisteredObjects().length, 0);
  assert.throws(() => registry.unregisterSceneObject("bandit-camp-0"), /Unknown scene object/);
});

test("outlying foundation blocks high-frequency sight only where the ray intersects it", () => {
  const worldSource = readFileSync(
    new URL("../src/world/outlying-castles.js", import.meta.url),
    "utf8",
  );
  const start = worldSource.indexOf("  const foundation = addBox(");
  const end = worldSource.indexOf("  const rampLength =", start);
  const foundation = runInNewContext(
    `${worldSource.slice(start, end)}\nfoundation;`,
    {
      root: {}, FOOTPRINT: 60, foundationHeight: 4, materials: { trim: {} },
      THREE: { BoxGeometry: class {} },
      addBox: () => ({ userData: {} }),
    },
  );
  const box = {
    minX: -4, maxX: 4, minY: -2, maxY: 2, minZ: -4, maxZ: 4,
    blocksRangedLineOfSight: foundation.userData.blocksRangedLineOfSight,
  };
  const intersectionStart = source.indexOf("function getLineBoxIntersection(");
  const intersectionEnd = source.indexOf("function lineHitsOutlyingCastleGate(", intersectionStart);
  const isBlocked = runInNewContext(
    `${source.slice(intersectionStart, intersectionEnd)}\nisRangedLineBlocked;`,
    {
      wallCollisionBoxes: [], wallTopY: 7, stairRailingCollisionBoxes: [],
      stairSolidCollisionBoxes: [], stairWallCollisionBoxes: [],
      towerLintelCollisionBoxes: [], courtyardStructureCollisionBoxes: [box],
      blocksRangedLineOfSight, lineHitsOutlyingCastleGate: () => false,
      lineHitsTower: () => false, hitsCityWall: () => false,
      THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    },
  );
  assert.equal(isBlocked(-6, 1, 0, 6, 1, 0), true);
  assert.equal(isBlocked(-6, 3, 0, 6, 3, 0), false);
  box.blocksRangedLineOfSight = false;
  assert.equal(isBlocked(-6, 1, 0, 6, 1, 0), false);
});
