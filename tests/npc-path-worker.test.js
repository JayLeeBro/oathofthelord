import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { sampleNavigationHeight } from "../src/core/navigation-height.js";
import { roadCost } from "../src/core/roads.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";
import { isCentralWallNavigationPosition } from "../src/core/central-wall-navigation.js";
import {
  getOutlyingRampApproachPosition,
  getOutlyingWorldPosition,
  shouldApproachOutlyingGateFromRamp,
} from "../src/entities/outlying-castle-assault.js";

const source = readFileSync(
  new URL("../src/workers/npc-path-worker.js", import.meta.url),
  "utf8",
);

function runPath(obstacles, options = {}) {
  let response = null;
  const self = {
    addEventListener(type, listener) {
      if (type === "message") this.onMessage = listener;
    },
    postMessage(message) {
      response = message;
    },
  };
  runInNewContext(source.replace(/^import .*;\r?\n/gm, ""), {
    self, sampleNavigationHeight, roadCost, createStaticObstacles, isCentralWallNavigationPosition,
  });
  if (options.staticBoxes) {
    sendStaticObstacles({ postMessage: data => self.onMessage({ data }) }, options.staticBoxes);
  }
  self.onMessage({
    data: {
      requestId: 1,
      job: {
        startX: options.startX ?? -3,
        startZ: options.startZ ?? 0,
        goalX: options.goalX ?? 3,
        goalZ: options.goalZ ?? 0,
        radius: options.radius ?? 0.5,
        height: options.height ?? 1.8,
        cellSize: 1,
        maxNodes: options.maxNodes ?? 1200,
        maxMargin: options.maxMargin ?? 18,
        boxes: options.boxes ?? [],
        obstacles,
        terrain: options.terrain ?? null,
        walkableSurfaces: options.walkableSurfaces ?? [],
        centralWall: options.centralWall,
      },
    },
  });
  return response;
}

test("a parallel road beats a shorter cross-country path unless blocked", () => {
  const route = { startX: 6, startZ: -240, goalX: 6, goalZ: -266 };
  const open = runPath([], route);
  assert.ok(open.path.some(point => point.x <= 3));
  const blocked = runPath([], {
    ...route, staticBoxes: new Set([{
      minX: -4, maxX: 4, minZ: -270, maxZ: -236, minY: 0, maxY: 2,
    }]),
  });
  assert.ok(blocked.path.length > 0);
  assert.ok(blocked.path.every(point => point.x > 4));
});

test("tower paths retain configured ground passages", () => {
  const result = runPath([{
    x: 0,
    z: 0,
    radius: 4,
    passageDirections: [[-1, 0], [1, 0]],
    passageHalfAngle: Math.PI / 14,
  }]);

  assert.equal(result.path.length, 6);
  assert.ok(result.path.every((waypoint) => waypoint.z === 0));
});

test("central wall recovery routes around a blocker without dropping to the courtyard", () => {
  const centralWall = { extent: 30, halfWidth: 3, groundY: 7, towerRadius: 4, towers: [] };
  const result = runPath([], {
    startX: -8, startZ: -30, goalX: 8, goalZ: -30,
    centralWall,
    terrain: { formula: "layered-hill", plateauRadius: 100, maxStepHeight: 0.35 },
    boxes: [{
      minX: -1, maxX: 1, minZ: -31, maxZ: -29, minY: 7, maxY: 9,
    }],
    staticBoxes: [{
      minX: -30, maxX: 30, minZ: -33, maxZ: -27, minY: 0, maxY: 7,
    }],
  });
  assert.ok(result.path.length > 0);
  assert.ok(result.path.some(point => Math.abs(point.z + 30) >= 2));
  assert.ok(result.path.every(point => isCentralWallNavigationPosition(centralWall, point.x, point.z)));
  assert.deepEqual(result.path[result.path.length - 1], { x: 8, z: -30 });
});

test("central wall paths escape a pushed tower interior through its configured doorway", () => {
  const tower = {
    x: -30, z: -30, radius: 3.66, innerRadius: 3.09,
    passageDirections: [[1, 0], [0, 1]], passageHalfAngle: Math.PI / 14,
  };
  const result = runPath([tower], {
    startX: -31.881614096133738, startZ: -28.381291198955267,
    goalX: -30, goalZ: 30, radius: 0.6,
    centralWall: {
      extent: 30, halfWidth: 2.4, groundY: 6.8,
      towerRadius: 3.18, towers: [tower],
    },
  });
  assert.ok(result.path.length > 0);
  assert.equal(result.path[result.path.length - 1].x, -30);
  assert.equal(result.path[result.path.length - 1].z, 30);
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const collisionSource = mainSource.slice(
    mainSource.indexOf("function hitsTower("),
    mainSource.indexOf("function getTowerInteriorFloorRadius("),
  );
  const hitsTower = runInNewContext(`${collisionSource}\nhitsTower;`, {
    towerPositions: [tower], wallTopY: 6.8, towerPassageTopY: 9.8,
    towerPassageClearanceHeight: 2.4, towerPassageHalfAngle: Math.PI / 14,
    towerInwardWallExtra: 0.48, towerBodyHeight: 12, towerOuterRadius: 4,
    fortificationScale: 0.4, towerRadiusAt: y => 4 - 0.05 * y,
  });
  let previous = { x: -31.881614096133738, z: -28.381291198955267 };
  for (const point of result.path) {
    const samples = Math.max(1, Math.ceil(Math.hypot(point.x - previous.x, point.z - previous.z) / 0.1));
    for (let sample = 1; sample <= samples; sample += 1) {
      const progress = sample / samples;
      assert.equal(hitsTower(
        previous.x + (point.x - previous.x) * progress,
        previous.z + (point.z - previous.z) * progress, 6.8, 1.8, 0.6,
      ), false);
    }
    previous = point;
  }
});

test("tower interior clearance does not make its solid wall passable", () => {
  const result = runPath([{
    x: 0, z: 0, radius: 4, innerRadius: 2.8,
    passageDirections: [[0, 1]], passageHalfAngle: Math.PI / 14,
  }], { startX: -1, startZ: 1, goalX: 6, goalZ: 0 });
  assert.ok(result.path.length > 0);
  assert.ok(result.path.some(point => point.z >= 4));
  assert.equal(result.path[result.path.length - 1].x, 6);
  assert.equal(result.path[result.path.length - 1].z, 0);
});

test("tower paths remain blocked away from configured passages", () => {
  const result = runPath([{
    x: 0,
    z: 0,
    radius: 4,
    passageDirections: [[0, 1]],
    passageHalfAngle: Math.PI / 14,
  }]);

  assert.ok(result.path.length > 0);
  assert.ok(result.path.some((waypoint) => Math.abs(waypoint.z) > 0));
});

test("castle perimeter routes can use space beyond the start and goal line", () => {
  const castleWall = {
    minX: -30,
    maxX: 30,
    minZ: -30,
    maxZ: 30,
  };
  const narrow = runPath([], {
    startX: 0,
    startZ: 40,
    goalX: 0,
    goalZ: -40,
    boxes: [castleWall],
    maxNodes: 12000,
    maxMargin: 18,
  });
  const expanded = runPath([], {
    startX: 0,
    startZ: 40,
    goalX: 0,
    goalZ: -40,
    boxes: [castleWall],
    maxNodes: 12000,
    maxMargin: 48,
  });

  assert.equal(narrow.path.length, 0);
  assert.ok(expanded.path.length > 0);
  assert.ok(expanded.path.some((waypoint) => Math.abs(waypoint.x) > 30));
});

test("castle perimeter searches route around long east west and south walls", () => {
  const castleWall = {
    minX: -30,
    maxX: 30,
    minZ: -30,
    maxZ: 30,
  };
  const starts = [
    { startX: 50, startZ: 0 },
    { startX: -50, startZ: 0 },
    { startX: 0, startZ: 50 },
  ];

  for (const start of starts) {
    const result = runPath([], {
      ...start,
      goalX: 0,
      goalZ: -34,
      boxes: [castleWall],
      maxNodes: 12000,
      maxMargin: 48,
    });
    assert.ok(result.path.length > 0);
    assert.equal(
      result.path.at(-1).z,
      -34,
    );
  }
});

test("pathfinding uses local navigation height for castle collision boxes", () => {
  const elevatedWall = {
    minX: -1,
    maxX: 1,
    minZ: -2,
    maxZ: 2,
    minY: 5,
    maxY: 11,
  };
  const onTerrain = runPath([], {
    boxes: [elevatedWall],
  });
  assert.ok(onTerrain.path.every((waypoint) => waypoint.z === 0));

  const onPlatform = runPath([], {
    boxes: [elevatedWall],
    walkableSurfaces: [{
      x: 0,
      z: 0,
      rotationCosine: 1,
      rotationSine: 0,
      kind: "platform",
      halfWidth: 10,
      startZ: -10,
      endZ: 10,
      topY: 5,
    }],
  });
  assert.ok(onPlatform.path.length > 0);
  assert.ok(onPlatform.path.some((waypoint) => Math.abs(waypoint.z) > 2));
});

test("static gate lintels block only actors at the same height", () => {
  const lintel = {
    minX: -1, maxX: 1, minZ: -2, maxZ: 2, minY: 3.9, maxY: 6.8,
  };
  const onGround = runPath([], { staticBoxes: [lintel] });
  assert.ok(onGround.path.length > 0);
  assert.ok(onGround.path.every((point) => point.z === 0));

  const onWall = runPath([], {
    staticBoxes: [lintel],
    walkableSurfaces: [{
      x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
      kind: "platform", halfWidth: 10, startZ: -10, endZ: 10, topY: 4,
    }],
  });
  assert.ok(onWall.path.length > 0);
  assert.ok(onWall.path.some((point) => Math.abs(point.z) > 2));
});

test("castle foundation ledges block the actor radius but reachable surfaces do not", () => {
  const foundation = {
    minX: -2, maxX: 2, minZ: -2, maxZ: 2,
    minY: -2, maxY: 2, walkableSurface: true,
  };
  const terrain = {
    formula: "layered-hill",
    plateauRadius: 1000,
    slopeEndRadius: 1200,
    outerDepth: 0,
    maxStepHeight: 1,
    sampleSpacing: 0.18,
  };
  const surface = {
    x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
    kind: "platform", halfWidth: 2, startZ: -2, endZ: 2, topY: 2,
  };
  const route = {
    startX: -5, startZ: 0, goalX: 5, goalZ: 0,
    terrain, walkableSurfaces: [surface], boxes: [foundation],
  };
  const around = runPath([], route);
  assert.ok(around.path.length > 0);
  assert.ok(around.path.some((point) => Math.abs(point.z) >= 3));
  assert.ok(around.path.every((point) =>
    Math.abs(point.x) >= 3 || Math.abs(point.z) >= 3
  ));

  const lowFoundation = { ...foundation, maxY: 0.5 };
  const across = runPath([], {
    ...route,
    boxes: [lowFoundation],
    walkableSurfaces: [{ ...surface, topY: 0.5 }],
  });
  assert.ok(across.path.length > 0);
  assert.ok(across.path.some((point) =>
    Math.abs(point.x) <= 2 && Math.abs(point.z) <= 2
  ));
});

test("castle attackers climb only through the ramp collision slices", () => {
  const terrain = {
    formula: "layered-hill",
    plateauRadius: 1000,
    slopeEndRadius: 1200,
    outerDepth: 0,
    maxStepHeight: 0.35,
    sampleSpacing: 0.18,
  };
  const rampStartZ = -12;
  const rampEndZ = -4;
  const foundationTop = 2;
  const rampSlices = [];
  for (let index = 0; index < 8; index += 1) {
    const start = index / 8;
    const end = (index + 1) / 8;
    rampSlices.push({
      minX: -3,
      maxX: 3,
      minZ: rampStartZ + (rampEndZ - rampStartZ) * start,
      maxZ: rampStartZ + (rampEndZ - rampStartZ) * end,
      minY: foundationTop * start - 0.35,
      maxY: foundationTop * end,
      walkableSurface: true,
    });
  }
  const foundation = {
    minX: -5, maxX: 5, minZ: -4, maxZ: 6,
    minY: 0, maxY: foundationTop, walkableSurface: true,
  };
  const result = runPath([], {
    startX: 0,
    startZ: -15,
    goalX: 0,
    goalZ: -3,
    terrain,
    boxes: [...rampSlices, foundation],
    walkableSurfaces: [
      {
        x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
        kind: "ramp", halfWidth: 3,
        startZ: rampStartZ, endZ: rampEndZ,
        bottomY: 0, topY: foundationTop,
      },
      {
        x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
        kind: "platform", halfWidth: 5,
        startZ: -4, endZ: 6, topY: foundationTop,
      },
    ],
  });
  assert.ok(result.path.length > 0);
  assert.ok(result.path.every((point) =>
    point.z > -12.5 && point.z <= -4
      ? Math.abs(point.x) <= 3
      : true
  ));
  assert.ok(result.path.some((point) =>
    point.z >= -4 && Math.abs(point.x) <= 1
  ));
});

test("outlying assault routes side approaches through the ramp entrance", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const castle = {
      x: 100,
      z: 200,
      rotationCosine: Math.cos(rotation),
      rotationSine: Math.sin(rotation),
      wallHalfExtent: 30,
      ramp: { centerZ: -43, length: 18, width: 10.5 },
    };
    const side = getOutlyingWorldPosition(castle, 42, 0);
    const sideRampWaypoint = getOutlyingRampApproachPosition(castle, side);
    assert.ok(
      sideRampWaypoint.x !== getOutlyingRampApproachPosition(castle).x ||
      sideRampWaypoint.z !== getOutlyingRampApproachPosition(castle).z,
    );
    const frontCorner = getOutlyingWorldPosition(castle, 35, -56);
    const ramp = getOutlyingRampApproachPosition(castle, frontCorner);
    assert.equal(shouldApproachOutlyingGateFromRamp(castle, side), true);
    assert.equal(shouldApproachOutlyingGateFromRamp(castle, ramp), false);
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const onRamp = getOutlyingWorldPosition(
        castle,
        0,
        castle.ramp.centerZ -
          castle.ramp.length / 2 +
          castle.ramp.length * progress,
      );
      assert.equal(
        shouldApproachOutlyingGateFromRamp(castle, onRamp),
        false,
      );
    }
    const gate = getOutlyingWorldPosition(castle, 0, -33.5);
    assert.equal(shouldApproachOutlyingGateFromRamp(castle, gate), false);

    const rear = getOutlyingWorldPosition(castle, 0, 42);
    const rearCorner = getOutlyingRampApproachPosition(castle, rear);
    const localRearCorner = {
      x: getOutlyingLocalForTest(castle, rearCorner).x,
      z: getOutlyingLocalForTest(castle, rearCorner).z,
    };
    assert.ok(Math.abs(localRearCorner.x) < 36);
    assert.ok(Math.abs(localRearCorner.z) < 36);
    const sideCorner = getOutlyingRampApproachPosition(castle, rearCorner);
    const rampBottom = getOutlyingRampApproachPosition(castle, sideCorner);
    assert.equal(shouldApproachOutlyingGateFromRamp(castle, rampBottom), false);
  }
});

test("outlying assault keeps corner waypoints until the tower is cleared", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const castle = {
      x: 100, z: 200,
      rotationCosine: Math.cos(rotation), rotationSine: Math.sin(rotation),
      wallHalfExtent: 30, towerHalfWidth: 4.1,
      ramp: { centerZ: -43, length: 18, width: 10.5 },
    };
    for (const side of [-1, 1]) {
      const rear = getOutlyingWorldPosition(castle, side * 31.2, 36);
      const rearTarget = getOutlyingLocalForTest(
        castle, getOutlyingRampApproachPosition(castle, rear),
      );
      assert.ok(rearTarget.z > 34.1);
      assert.ok(side * rearTarget.x > 34.1);

      const front = getOutlyingWorldPosition(castle, side * 35.5, -31.2);
      const frontTarget = getOutlyingLocalForTest(
        castle, getOutlyingRampApproachPosition(castle, front),
      );
      assert.ok(frontTarget.z < -34.1);
      assert.ok(side * frontTarget.x > 34.1);

      const cleared = getOutlyingWorldPosition(castle, side * 35.5, -35.2);
      const next = getOutlyingLocalForTest(
        castle, getOutlyingRampApproachPosition(castle, cleared),
      );
      assert.ok(Math.abs(next.x) < 0.001);
      assert.ok(next.z < -52);
    }
  }
});

test("outlying staged approaches clear the foundation and towers before reaching the ramp", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const castle = {
      x: 100, z: 200,
      rotationCosine: Math.cos(rotation), rotationSine: Math.sin(rotation),
      wallHalfExtent: 30, towerHalfWidth: 4.1,
      ramp: { centerZ: -43, length: 18, width: 10.5 },
    };
    for (const side of [-1, 1]) {
      for (const start of [[side * 0.1, 40], [side * 40, 0]]) {
        let npc = getOutlyingWorldPosition(castle, start[0], start[1]);
        let reachedRamp = false;
        for (let step = 0; step < 1000; step += 1) {
          if (!shouldApproachOutlyingGateFromRamp(castle, npc)) {
            reachedRamp = true;
            break;
          }
          const target = getOutlyingRampApproachPosition(castle, npc);
          const dx = target.x - npc.x;
          const dz = target.z - npc.z;
          const distance = Math.hypot(dx, dz);
          assert.ok(distance > 0.35, "staging point stopped before switching");
          const advance = Math.min(0.25, distance);
          npc = { x: npc.x + dx / distance * advance, z: npc.z + dz / distance * advance };
          const local = getOutlyingLocalForTest(castle, npc);
          for (const halfExtent of [34, 34.1]) {
            const dxFromCorner = Math.max(Math.abs(local.x) - halfExtent, 0);
            const dzFromCorner = Math.max(Math.abs(local.z) - halfExtent, 0);
            assert.ok(Math.hypot(dxFromCorner, dzFromCorner) >= 0.58);
          }
        }
        assert.equal(reachedRamp, true);
      }
    }
  }
});

function getOutlyingLocalForTest(castle, point) {
  const dx = point.x - castle.x;
  const dz = point.z - castle.z;
  return {
    x: castle.rotationCosine * dx - castle.rotationSine * dz,
    z: castle.rotationSine * dx + castle.rotationCosine * dz,
  };
}
