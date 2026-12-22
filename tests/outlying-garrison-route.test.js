import test from "node:test";
import assert from "node:assert/strict";
import {
  createOutlyingGarrisonPlan,
  getOutlyingCastleLocalPosition,
  getOutlyingGarrisonRoute,
  getOutlyingGarrisonTarget,
  OUTLYING_GARRISON_WALL_COUNT,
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
            const depth = spawnIndex % 2 === 0 ? 0.3 : 1.5;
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
