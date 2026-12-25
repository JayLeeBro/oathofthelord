import test from "node:test";
import assert from "node:assert/strict";
import {
  chooseCitizenEscapePoint,
  hasCentralRefugeDanger,
  isCentralRefugeEnemy,
} from "../src/entities/citizen-refuge.js";

test("outside refuge points clear the castle and every village danger zone by 30 metres", () => {
  const village = [{ x: -30, z: -140 }, { x: 25, z: -165 }, { x: 5, z: -190 }];
  for (let direction = 0; direction < 24; direction += 1) {
    let calls = 0;
    const result = {};
    assert.equal(chooseCitizenEscapePoint(
      village, 75, 1000, () => calls++ % 2 === 0 ? direction / 24 : 0,
      () => true, result,
    ), true);
    assert.ok(Math.hypot(result.x, result.z) >= 105);
    for (const point of village) {
      assert.ok(Math.hypot(result.x - point.x, result.z - point.z) >= 90);
    }
  }
});

test("refuge danger checks every village point and excludes lord troops and civilians", () => {
  const village = [{ x: 0, z: -150 }, { x: 80, z: -150 }];
  const soldier = { alive: true, role: "soldier", faction: "other", x: 130, z: -150 };
  const lord = { ...soldier, faction: "lord", x: 0, z: 0 };
  assert.equal(isCentralRefugeEnemy(lord), false);
  assert.equal(hasCentralRefugeDanger([lord, soldier], village, 75, (npc) => npc.faction), true);
  soldier.x = 200;
  assert.equal(hasCentralRefugeDanger([lord, soldier], village, 75, (npc) => npc.faction), false);
  soldier.x = 0;
  soldier.z = -70;
  assert.equal(hasCentralRefugeDanger([soldier], village, 75, (npc) => npc.faction), true);
});

test("outside refuge refuses blocked destinations and invalid configuration", () => {
  const result = {};
  assert.equal(chooseCitizenEscapePoint(
    [{ x: 0, z: -150 }], 75, 1000, () => 0.5, () => false, result,
  ), false);
  assert.throws(() => chooseCitizenEscapePoint([], 75, 1000, () => 0, () => true, result), /refuge/);
});
