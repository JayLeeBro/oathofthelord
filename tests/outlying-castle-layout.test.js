import test from "node:test";
import assert from "node:assert/strict";
import { OUTLYING_CASTLE_LAYOUTS } from "../src/data/outlying-castles.js";
import {
  createOutlyingCastleGateRainShelter,
  getOutlyingCastleGateWalkwayHeight,
} from "../src/world/outlying-castles.js";
import { createOutlyingCastleThrone } from "../src/world/outlying-castle-throne.js";
import {
  createOutlyingCastleCampfireArea,
  OUTLYING_CASTLE_CAMPFIRE_LAYOUT,
} from "../src/world/outlying-castle-campfire.js";
import {
  getNPCFactionPennantColor,
  getNPCFactionPennantWind,
} from "../src/render/npc-faction-pennant.js";
import {
  castleBannerPatterns,
  LORD_FACTION_COLOR,
} from "../src/data/castle-banners.js";
import { createSceneObjectRegistry } from "../src/core/scene-object-registry.js";
import {
  getOutlyingCastleNavigationSurfaces,
  isOutlyingCastleGateBlocked,
  findOutlyingCastleGateAttackTarget,
} from "../src/world/outlying-castle-gate.js";
import { sampleNavigationHeight } from "../src/core/navigation-height.js";
import {
  getOutlyingGateAttackers,
  getOutlyingRockDefenders,
  getOutlyingRockThrowPosition,
  getOutlyingRockThrowVelocity,
} from "../src/entities/castle-rock-defense.js";
import {
  getOutlyingGateAttackPosition,
  getOutlyingHallAttackPosition,
  getOutlyingWorldPosition,
  isPhysicallyInsideOutlyingCastle,
} from "../src/entities/outlying-castle-assault.js";
import {
  constrainOutlyingCastleWallPoint,
  createOutlyingGarrisonPlan,
  getMissingOutlyingGarrisonSpawnIndices,
  getOutlyingFactionArmyLabel,
  isGarrisonInCombat,
  pickMissingOutlyingGarrisonSpawnIndex,
  getOutlyingGarrisonRoute,
  OUTLYING_GARRISON_TOTAL,
  OUTLYING_GARRISON_WALL_COUNT,
} from "../src/entities/outlying-castle-garrison.js";
import * as THREE from "three";

test("timed garrison spawning is blocked only by active combat", () => {
  assert.equal(isGarrisonInCombat([
    { alive: true, aiState: "guard", attackTimer: 0, targetIndex: -1 },
  ]), false);
  assert.equal(isGarrisonInCombat([
    { alive: true, aiState: "engage", attackTimer: 0, targetIndex: -1 },
  ]), true);
  assert.equal(isGarrisonInCombat([
    { alive: true, aiState: "guard", attackTimer: 0.2, targetIndex: -1 },
  ]), true);
  assert.equal(isGarrisonInCombat([
    { alive: true, aiState: "guard", attackTimer: 0, targetIndex: 3 },
  ]), true);
});

test("outlying wall constraints project rotated positions onto a walkable edge", () => {
  const castle = {
    x: 100,
    z: 200,
    wallHalfExtent: 30,
    rotationCosine: 0,
    rotationSine: 1,
  };
  const point = constrainOutlyingCastleWallPoint(castle, 78, 200);

  assert.ok(Math.abs(point.x - 71.5) <= 0.0001);
  assert.ok(Math.abs(point.z - 200) <= 0.0001);
});

test("ranged-transparent collision bounds remain solid for movement", () => {
  const scene = new THREE.Scene();
  const collisionBoxes = [];
  const registry = createSceneObjectRegistry({ scene, collisionBoxes });
  const parapet = new THREE.Mesh(
    new THREE.BoxGeometry(2, 0.75, 0.56),
    new THREE.MeshBasicMaterial(),
  );
  parapet.userData.sceneCollision = true;
  parapet.userData.blocksRangedLineOfSight = false;

  const registration = registry.registerSceneObject(parapet, {
    id: "ranged-transparent-parapet-test",
  });

  assert.equal(registration.collisionBoxes.length, 1);
  assert.equal(
    registration.collisionBoxes[0].blocksRangedLineOfSight,
    false,
  );
  assert.equal(collisionBoxes.length, 1);
});

test("outlying castles use unique factions and safe spacing", () => {
  assert.equal(OUTLYING_CASTLE_LAYOUTS.length, 4);
  assert.ok(
    OUTLYING_CASTLE_LAYOUTS.every((layout) =>
      [0, Math.PI / 2, Math.PI, Math.PI * 1.5].some((rotation) =>
        Math.abs(layout.rotationY - rotation) < 1e-10
      )
    ),
  );
  assert.ok(
    OUTLYING_CASTLE_LAYOUTS.every((layout) =>
      layout.maxHealth > 0 && layout.maxGateHealth > 0
    ),
  );
  assert.ok(
    OUTLYING_CASTLE_LAYOUTS.every((layout) =>
      Number.isInteger(layout.bannerPatternIndex) &&
      layout.bannerPatternIndex >= 0 &&
      layout.bannerPatternIndex < 20
    ),
  );
  assert.equal(
    new Set(OUTLYING_CASTLE_LAYOUTS.map((layout) => layout.faction)).size,
    OUTLYING_CASTLE_LAYOUTS.length,
  );

  for (const [index, layout] of OUTLYING_CASTLE_LAYOUTS.entries()) {
    assert.ok(Math.hypot(layout.x, layout.z) >= 300);
    assert.ok(Math.abs(layout.x) + 40 <= 1000);
    assert.ok(Math.abs(layout.z) + 40 <= 1000);
    for (const other of OUTLYING_CASTLE_LAYOUTS.slice(index + 1)) {
      assert.ok(Math.hypot(other.x - layout.x, other.z - layout.z) >= 300);
    }
  }
});

test("outlying gate ramps expose shared navigation heights", () => {
  const castle = {
    x: 100,
    z: 200,
    rotationCosine: 0,
    rotationSine: 1,
    wallHalfExtent: 30,
    groundY: -4,
    foundationHeight: 3,
    ramp: {
      centerZ: -43,
      length: 18,
      width: 10.5,
      bottomGroundY: -3.5,
    },
  };
  const surfaces = getOutlyingCastleNavigationSurfaces(castle);
  const sample = (localX, localZ) => {
    const x = castle.x + localZ;
    const z = castle.z - localX;
    return sampleNavigationHeight(-4, surfaces, x, z);
  };

  assert.equal(sample(0, -52), -3.5);
  assert.equal(sample(0, -43), -2.25);
  assert.equal(sample(0, -34), -1);
  assert.equal(sample(0, 0), -1);
  assert.equal(sample(6, -43), -4);
});

test("outlying castle gate lintel keeps wall-top NPCs on a continuous surface", () => {
  const castle = {
    wallWalkHeight: -8.5,
  };

  assert.equal(
    getOutlyingCastleGateWalkwayHeight(
      castle,
      0,
      -30,
      castle.wallWalkHeight,
    ),
    castle.wallWalkHeight,
  );
  assert.equal(
    getOutlyingCastleGateWalkwayHeight(
      castle,
      3.59,
      -30,
      castle.wallWalkHeight,
    ),
    castle.wallWalkHeight,
  );
  assert.equal(
    getOutlyingCastleGateWalkwayHeight(
      castle,
      0,
      -30,
      castle.wallWalkHeight - 3.3,
    ),
    null,
  );
  assert.equal(
    getOutlyingCastleGateWalkwayHeight(
      castle,
      3.61,
      -30,
      castle.wallWalkHeight,
    ),
    null,
  );
});

test("outlying castle gates block movement only while closed", () => {
  const castle = {
    x: 100,
    z: 200,
    rotationCosine: 1,
    rotationSine: 0,
    wallHalfExtent: 30,
    groundY: -4,
    foundationHeight: 1,
    gateOpenAmount: 0,
    gateDestroyed: false,
  };
  assert.equal(
    isOutlyingCastleGateBlocked(castle, 100, 167.95, -3, 1.8),
    true,
  );
  assert.equal(
    isOutlyingCastleGateBlocked(castle, 100, 166, -3, 1.8),
    false,
  );
  castle.gateOpenAmount = 1;
  assert.equal(
    isOutlyingCastleGateBlocked(castle, 100, 167.95, -3, 1.8),
    false,
  );
  castle.gateOpenAmount = 0;
  castle.gateDestroyed = true;
  assert.equal(
    isOutlyingCastleGateBlocked(castle, 100, 167.95, -3, 1.8),
    false,
  );
  castle.gateDestroyed = false;
  castle.gateOpenAmount = 0.4;
  assert.equal(
    isOutlyingCastleGateBlocked(castle, 100, 167.95, -3, 1.8),
    true,
  );
  const hallSlot = getOutlyingHallAttackPosition(
    castle,
    5,
    10,
    1.05,
    1.15,
  );
  assert.ok(Math.hypot(hallSlot.x - 100, hallSlot.z - 200) < 15);
});

test("outlying gate rain shelter follows the raised gate lintel", () => {
  const layout = {
    x: 120,
    z: -80,
    rotationY: Math.PI / 2,
  };
  const shelter = createOutlyingCastleGateRainShelter(layout, -9, 2.5);

  assert.ok(Math.abs(shelter.height - (-0.1)) < 1e-10);
  assert.ok(Math.abs(shelter.centerX - 90) < 1e-10);
  assert.ok(Math.abs(shelter.centerZ + 80) < 1e-10);
  assert.equal(shelter.halfWidth, 4);
  assert.equal(shelter.halfDepth, 2);
});

test("hostile player can select only a closed different-faction outlying gate", () => {
  const castle = {
    id: "redstone-hold",
    faction: "redstone-legion",
    x: 100,
    z: 200,
    rotationCosine: 1,
    rotationSine: 0,
    wallHalfExtent: 30,
    gateHealth: 500,
    gateOpenAmount: 0,
    gateDestroyed: false,
  };
  assert.equal(
    findOutlyingCastleGateAttackTarget(
      [castle],
      100,
      168,
      0,
      -1,
      "lord",
    ),
    castle,
  );
  castle.faction = "lord";
  assert.equal(
    findOutlyingCastleGateAttackTarget(
      [castle],
      100,
      168,
      0,
      -1,
      "lord",
    ),
    null,
  );
  castle.faction = "redstone-legion";
  castle.gateOpenAmount = 1;
  assert.equal(
    findOutlyingCastleGateAttackTarget(
      [castle],
      100,
      168,
      0,
      -1,
      "lord",
    ),
    null,
  );
});

test("outlying castle campfire sits inside the gate on the left near the tower", () => {
  assert.ok(OUTLYING_CASTLE_CAMPFIRE_LAYOUT.x < -17);
  assert.ok(OUTLYING_CASTLE_CAMPFIRE_LAYOUT.x > -26);
  assert.ok(OUTLYING_CASTLE_CAMPFIRE_LAYOUT.z > -27);
  assert.ok(OUTLYING_CASTLE_CAMPFIRE_LAYOUT.z < -18);

  const { root, updateVisuals } = createOutlyingCastleCampfireArea();
  const bounds = new THREE.Box3().setFromObject(root);
  assert.ok(bounds.min.y >= -1e-6);
  assert.ok(bounds.max.y > 1);
  assert.ok(
    root.children.some(
      (child) => child.isMesh && child.userData.sceneCollision === true,
    ),
  );
  const stones = root.children.filter((child) => child.name === "campfire-stone");
  assert.equal(stones.length, 12);
  assert.ok(
    stones.every((stone) => stone.userData.sceneCollision === false),
  );
  assert.doesNotThrow(() => updateVisuals(1.5, 0.4, 0.6));
});

test("outlying castle factions provide distinct NPC pennant colors", () => {
  for (const layout of OUTLYING_CASTLE_LAYOUTS) {
    assert.equal(
      getNPCFactionPennantColor(layout.faction),
      castleBannerPatterns[layout.bannerPatternIndex].primary,
    );
  }
  assert.equal(
    getNPCFactionPennantColor("lord", 8),
    LORD_FACTION_COLOR,
  );
  assert.equal(getNPCFactionPennantColor("bandit"), "#4a1719");
  assert.equal(
    new Set(
      OUTLYING_CASTLE_LAYOUTS.map((layout) =>
        getNPCFactionPennantColor(layout.faction)
      ),
    ).size,
    OUTLYING_CASTLE_LAYOUTS.length,
  );
});

test("NPC faction pennants use phase-offset wind animation", () => {
  const first = getNPCFactionPennantWind(1.25, 0);
  const second = getNPCFactionPennantWind(1.25, 2);
  assert.notEqual(first.horizontal, second.horizontal);
  assert.ok(Math.abs(first.vertical) <= 0.08);
  assert.ok(first.stretch >= 0.95 && first.stretch <= 1.05);
});

test("outlying army labels follow their castle faction", () => {
  assert.equal(getOutlyingFactionArmyLabel("emerald-covenant"), "翠林盟");
  assert.equal(getOutlyingFactionArmyLabel("redstone-legion"), "赤岩軍");
  assert.equal(getOutlyingFactionArmyLabel("frostwolf-clan"), "霜狼部");
  assert.equal(getOutlyingFactionArmyLabel("sundune-houses"), "暮砂會");
  assert.equal(getOutlyingFactionArmyLabel("lord"), "領主軍");
  assert.equal(getOutlyingFactionArmyLabel("bandit"), "強盜");
});

test("outlying castle throne is bottom-center origin aligned", () => {
  const material = new THREE.MeshBasicMaterial();
  const throne = createOutlyingCastleThrone({
    woodMaterial: material,
    baseMaterial: material,
  });
  throne.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(throne);

  assert.ok(Math.abs(bounds.min.y) <= 0.0001);
  assert.ok(Math.abs((bounds.min.x + bounds.max.x) / 2) <= 0.0001);
  assert.ok(Math.abs((bounds.min.z + bounds.max.z) / 2) <= 0.0001);
});

test("outlying castles reuse central garrison population and wall split", () => {
  for (const layout of OUTLYING_CASTLE_LAYOUTS) {
    const plan = createOutlyingGarrisonPlan({
      ...layout,
      rotationCosine: Math.cos(layout.rotationY),
      rotationSine: Math.sin(layout.rotationY),
      wallHalfExtent: 30,
    });
    assert.equal(plan.faction, layout.faction);
    assert.equal(plan.spawnPoints.length, OUTLYING_GARRISON_TOTAL);
    assert.equal(plan.wallPoints.length, OUTLYING_GARRISON_WALL_COUNT);
    assert.equal(
      plan.spawnPoints.filter((point) => point.level === "wall").length,
      12,
    );
    assert.equal(
      plan.spawnPoints.filter((point) => point.level === "ground").length,
      15,
    );
  }
});

test("outlying garrison replenishment detects missing slots and fills only one", () => {
  const layout = OUTLYING_CASTLE_LAYOUTS[0];
  const plan = createOutlyingGarrisonPlan({
    ...layout,
    rotationCosine: Math.cos(layout.rotationY),
    rotationSine: Math.sin(layout.rotationY),
    wallHalfExtent: 30,
  });
  const garrison = [
    ...plan.spawnPoints
      .slice(0, 8)
      .map((point, garrisonSpawnIndex) => ({
        alive: true,
        garrisonSpawnIndex,
        garrisonLevel: point.level,
      })),
    ...plan.spawnPoints
      .slice(12, 15)
      .map((point, offset) => ({
        alive: true,
        garrisonSpawnIndex: 12 + offset,
        garrisonLevel: point.level,
      })),
  ];

  const missing = getMissingOutlyingGarrisonSpawnIndices(garrison, plan);
  assert.deepEqual(
    missing.slice(0, 4),
    [8, 9, 10, 11],
  );
  assert.ok(missing.includes(15));
  assert.equal(
    pickMissingOutlyingGarrisonSpawnIndex(garrison, plan, 0),
    8,
  );
  assert.equal(
    pickMissingOutlyingGarrisonSpawnIndex(garrison, plan, 1),
    26,
  );
  assert.ok(missing.every((index, position) =>
    position === 0 ||
    missing[position - 1] < index
  ));
});

test("outlying wall patrol routes include corners without diagonal cuts", () => {
  for (const layout of OUTLYING_CASTLE_LAYOUTS) {
    const plan = createOutlyingGarrisonPlan({
      ...layout,
      rotationCosine: Math.cos(layout.rotationY),
      rotationSine: Math.sin(layout.rotationY),
      wallHalfExtent: 30,
    });
    assert.equal(plan.wallRoute.length, 16);
    for (const garrisonSpawnIndex of [0, 1]) {
      const route = getOutlyingGarrisonRoute({
        garrisonLevel: "wall",
        garrisonSpawnIndex,
      }, plan);
      const localRoute = route.map((point) => ({
        x:
          plan.rotationCosine * (point.x - plan.castleX) -
          plan.rotationSine * (point.z - plan.castleZ),
        z:
          plan.rotationSine * (point.x - plan.castleX) +
          plan.rotationCosine * (point.z - plan.castleZ),
      }));
      for (let index = 0; index < localRoute.length; index += 1) {
        const next = localRoute[(index + 1) % localRoute.length];
        const current = localRoute[index];
        assert.ok(
          Math.abs(next.x - current.x) < 0.001 ||
          Math.abs(next.z - current.z) < 0.001,
        );
      }
    }
  }
});

test("outlying ground patrols use separate slots at shared waypoints", () => {
  const layout = OUTLYING_CASTLE_LAYOUTS[0];
  const plan = createOutlyingGarrisonPlan({
    ...layout,
    rotationCosine: Math.cos(layout.rotationY),
    rotationSine: Math.sin(layout.rotationY),
    wallHalfExtent: 30,
  });

  test("outlying gate rock defense selects gate attackers and wall defenders", () => {
    const castle = {
      id: "test-castle",
      faction: "redstone-legion",
      x: 100,
      z: 200,
      rotationCosine: 1,
      rotationSine: 0,
      wallHalfExtent: 30,
      gateDestroyed: false,
      gateOpenAmount: 0,
    };
    const attacker = {
      alive: true,
      targetCastleId: "test-castle",
      x: 102,
      z: 162,
      groundY: 0,
    };
    const unrelatedAttacker = {
      alive: true,
      targetCastleId: "test-castle",
      x: 130,
      z: 220,
      groundY: 0,
    };
    const defender = {
      alive: true,
      homeCastleId: "test-castle",
      garrisonLevel: "wall",
      primaryWeaponType: 2,
      x: 112,
      z: 170,
    };
    assert.deepEqual(
      getOutlyingGateAttackers(
        castle,
        [attacker, unrelatedAttacker],
      ),
      [attacker],
    );
    const hostilePlayer = {
      alive: true,
      isPlayer: true,
      faction: "lord",
      testEnemyMode: false,
      x: 98,
      z: 166,
      groundY: 0,
    };
    assert.deepEqual(
      getOutlyingGateAttackers(
        castle,
        [attacker, unrelatedAttacker],
        hostilePlayer,
      ),
      [attacker],
    );
    assert.deepEqual(
      getOutlyingGateAttackers(
        castle,
        [attacker, unrelatedAttacker],
        hostilePlayer,
        true,
      ),
      [hostilePlayer, attacker],
    );
    hostilePlayer.testEnemyMode = true;
    assert.deepEqual(
      getOutlyingGateAttackers(
        castle,
        [attacker, unrelatedAttacker],
        hostilePlayer,
      ),
      [hostilePlayer, attacker],
    );
    hostilePlayer.faction = "redstone-legion";
    assert.deepEqual(
      getOutlyingGateAttackers(
        castle,
        [attacker, unrelatedAttacker],
        hostilePlayer,
      ),
      [attacker],
    );
    assert.deepEqual(
      getOutlyingRockDefenders(castle, [defender], 2),
      [defender],
    );
    const throwPosition = getOutlyingRockThrowPosition(
      castle,
      attacker,
      0,
    );
    assert.equal(throwPosition.z, 170);
    const velocity = getOutlyingRockThrowVelocity(
      { x: throwPosition.x, y: 10, z: throwPosition.z },
      attacker,
      9.8,
    );
    assert.ok(Number.isFinite(velocity.x));
    assert.ok(Number.isFinite(velocity.y));
    assert.ok(Number.isFinite(velocity.z));
  });

  test("outlying assault slots rotate with the castle and keep ranks separate", () => {
    const castle = {
      x: 100,
      z: 200,
      rotationCosine: 0,
      rotationSine: 1,
      wallHalfExtent: 30,
    };
    const first = getOutlyingGateAttackPosition(
      castle,
      0,
      10,
      1.05,
      1.15,
    );
    const secondRank = getOutlyingGateAttackPosition(
      castle,
      10,
      10,
      1.05,
      1.15,
    );
    assert.ok(first.x < 100);
    assert.ok(secondRank.x < first.x);
    assert.equal(
      isPhysicallyInsideOutlyingCastle(
        castle,
        getOutlyingWorldPosition(castle, 0, 0),
      ),
      true,
    );
  });
  const first = getOutlyingGarrisonRoute({
    garrisonLevel: "ground",
    garrisonSpawnIndex: OUTLYING_GARRISON_WALL_COUNT,
    garrisonGuardPoint: false,
  }, plan);
  const second = getOutlyingGarrisonRoute({
    garrisonLevel: "ground",
    garrisonSpawnIndex: OUTLYING_GARRISON_WALL_COUNT + 1,
    garrisonGuardPoint: false,
  }, plan);

  assert.equal(first.length, plan.groundPoints.length);
  assert.ok(first.every((point, index) =>
    Math.hypot(
      point.x - second[index].x,
      point.z - second[index].z,
    ) > 0.8
  ));
  const firstWall = getOutlyingGarrisonRoute({
    garrisonLevel: "wall",
    garrisonSpawnIndex: 0,
    garrisonGuardPoint: false,
  }, plan);
  const secondWall = getOutlyingGarrisonRoute({
    garrisonLevel: "wall",
    garrisonSpawnIndex: 1,
    garrisonGuardPoint: false,
  }, plan);
  assert.ok(firstWall.every((point, index) =>
    Math.hypot(
      point.x - secondWall[index].x,
      point.z - secondWall[index].z,
    ) >= 1.15
  ));
});
