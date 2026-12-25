import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  createOutlyingGarrisonPlan,
  constrainOutlyingCastleWallPoint,
  getOutlyingCastleLocalPosition,
  getOutlyingGarrisonRoute,
  getOutlyingGarrisonTarget,
  OUTLYING_GARRISON_WALL_COUNT,
  isOutlyingGarrisonWallPositionWalkable,
} from "../src/entities/outlying-castle-garrison.js";

test("single garrison targets match full routes and existing rotated patrol positions", () => {
  for (const angle of [0, Math.PI / 3, Math.PI / 2]) {
    const castle = {
      id: "outer", faction: "lord", x: 120, z: -80, wallHalfExtent: 30,
      rotationCosine: Math.cos(angle), rotationSine: Math.sin(angle),
    };
    const plan = createOutlyingGarrisonPlan(castle);
    for (const level of ["wall", "ground"]) {
      for (const spawnIndex of [0, 1, 12, 14, 28]) {
        const npc = { garrisonLevel: level, garrisonSpawnIndex: spawnIndex };
        const points = level === "wall" ? plan.wallRoute : plan.groundPoints;
        const route = getOutlyingGarrisonRoute(npc, plan);
        const output = { x: 0, z: 0 };
        for (let index = 0; index < points.length; index += 1) {
          npc.garrisonRouteIndex = index;
          let expected;
          if (level === "wall") {
            const local = getOutlyingCastleLocalPosition(castle, points[index].x, points[index].z);
            const depth = spawnIndex % 2 === 0 ? 0.3 : 0.6;
            if (Math.abs(local.x) >= castle.wallHalfExtent - 0.01) {
              local.x = Math.sign(local.x) * (castle.wallHalfExtent - depth);
            }
            if (Math.abs(local.z) >= castle.wallHalfExtent - 0.01) {
              local.z = Math.sign(local.z) * (castle.wallHalfExtent - depth);
            }
            expected = {
              x: castle.x + castle.rotationCosine * local.x + castle.rotationSine * local.z,
              z: castle.z - castle.rotationSine * local.x + castle.rotationCosine * local.z,
            };
          } else {
            const groundIndex = Math.max(0, spawnIndex - OUTLYING_GARRISON_WALL_COUNT);
            const offset = 0.65 + (groundIndex % 3) * 0.32;
            expected = {
              x: points[index].x + Math.cos(groundIndex * 2.3999632297) * offset,
              z: points[index].z + Math.sin(groundIndex * 2.3999632297) * offset,
            };
          }
          assert.deepEqual(route[index], expected);
          assert.equal(getOutlyingGarrisonTarget(npc, plan, output), output);
          assert.deepEqual(output, expected);
        }
      }
    }
  }
});

test("wall patrol segments keep the NPC body between the parapets on rotated castles", () => {
  for (const angle of [0, Math.PI / 3, Math.PI / 2]) {
    const castle = {
      id: "outer", faction: "lord", x: 120, z: -80, wallHalfExtent: 30,
      rotationCosine: Math.cos(angle), rotationSine: Math.sin(angle),
    };
    const plan = createOutlyingGarrisonPlan(castle);
    for (let spawnIndex = 0; spawnIndex < OUTLYING_GARRISON_WALL_COUNT; spawnIndex++) {
      const route = getOutlyingGarrisonRoute(
        { garrisonLevel: "wall", garrisonSpawnIndex: spawnIndex }, plan,
      );
      for (let index = 0; index < route.length; index++) {
        const start = route[index];
        const end = route[(index + 1) % route.length];
        for (let sample = 0; sample <= 20; sample++) {
          const x = start.x + (end.x - start.x) * sample / 20;
          const z = start.z + (end.z - start.z) * sample / 20;
          assert.equal(isOutlyingGarrisonWallPositionWalkable(castle, x, z), true);
          const local = getOutlyingCastleLocalPosition(castle, x, z);
          const distance = Math.min(
            Math.abs(Math.abs(local.x) - 30), Math.abs(Math.abs(local.z) - 30),
          );
          assert.ok(distance + 0.5 < 1.44);
        }
      }
    }
    const point = {
      x: castle.x + castle.rotationSine * -31.5,
      z: castle.z + castle.rotationCosine * -31.5,
    };
    assert.equal(isOutlyingGarrisonWallPositionWalkable(castle, point.x, point.z), false);
    const constrained = constrainOutlyingCastleWallPoint(castle, point.x, point.z);
    assert.equal(isOutlyingGarrisonWallPositionWalkable(castle, constrained.x, constrained.z), true);
  }
});

test("visible outlying wall guards cannot step into either parapet", () => {
  const source = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url), "utf8",
  );
  const start = source.indexOf("function canNPCMoveTo(");
  const end = source.indexOf("\nfunction getNPCSlopeAdjustedDestination(", start);
  const castle = {
    x: 120, z: -80, wallHalfExtent: 30,
    rotationCosine: 0, rotationSine: 1,
  };
  const context = {
    npcCollisionRadius: 0.3, npcObstaclePadding: 0.1,
    npcCollisionHeight: 1.8, wallTopY: 16, npcCollisionCellSize: 4,
    outlyingCastlesById: new Map([["outer", castle]]),
    npcCollisionGrid: new Map(),
    isOutlyingGarrisonWallPositionWalkable,
    isGroundPatrol: () => false,
    isNPCGroundTransitionWalkable: () => true,
    getNPCGroundHeightAt: () => 11,
    hitsGateDoor: () => false,
    hitsCityWall: () => false,
    hitsOutlyingCastleGate: () => false,
    hitsTower: () => false,
    hitsWallCrenels: () => false,
  };
  const canMove = runInNewContext(`(${source.slice(start, end)})`, context);
  const npc = {
    x: 90, z: -80, groundY: 11, scale: 1,
    homeCastleId: "outer", garrisonLevel: "wall", role: "soldier",
  };
  assert.equal(canMove(npc, 90.6, -80, true), true);
  assert.equal(canMove(npc, 88.5, -80, true), false);
  assert.equal(canMove(npc, 91.5, -80, true), false);
});
