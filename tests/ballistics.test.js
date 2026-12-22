import test from "node:test";
import assert from "node:assert/strict";
import {
  blocksRangedLineOfSight,
  bowArrowSpeed,
  calculateProjectileVelocity,
  crossbowBoltSpeed,
  projectileGravity,
  segmentHitsSphere,
} from "../src/core/ballistics.js";

function assertIntercept(origin, target, targetVelocity, speed, gravity = projectileGravity) {
  const shot = calculateProjectileVelocity(origin, target, targetVelocity, speed, gravity);
  assert.ok(shot);
  const t = shot.flightTime;
  assert.ok(Math.abs(Math.hypot(shot.x, shot.y, shot.z) - speed) < 1e-6);
  assert.ok(Math.abs(origin.x + shot.x * t - target.x - targetVelocity.x * t) < 1e-6);
  assert.ok(Math.abs(origin.z + shot.z * t - target.z - targetVelocity.z * t) < 1e-6);
  assert.ok(Math.abs(origin.y + shot.y * t - gravity * t * t / 2 - target.y) < 1e-6);
  return shot;
}

test("bow aims upward and falls onto a stationary target", () => {
  const shot = assertIntercept(
    { x: 0, y: 1, z: 0 },
    { x: 25, y: 1, z: 0 },
    { x: 0, z: 0 },
    bowArrowSpeed,
  );
  assert.ok(shot.y > 0);
  assert.ok(shot.y - projectileGravity * shot.flightTime < 0);
});

test("predicts a moving target at a different elevation", () => {
  const shot = assertIntercept(
    { x: 0, y: 9, z: 0 },
    { x: 20, y: 1, z: 5 },
    { x: 1, z: -2 },
    bowArrowSpeed,
  );
  assert.ok(shot.x * shot.flightTime > 20);
  assert.ok(shot.z * shot.flightTime < 5);
});

test("crossbow bolts travel faster in a straight line and lead moving targets", () => {
  const origin = { x: 0, y: 1, z: 0 };
  const target = { x: 25, y: 1, z: 0 };
  const movement = { x: 0, z: 1 };
  const arrow = assertIntercept(origin, target, movement, bowArrowSpeed);
  const bolt = assertIntercept(origin, target, movement, crossbowBoltSpeed, 0);
  assert.ok(bolt.flightTime < arrow.flightTime);
  assert.equal(bolt.y, 0);
  assert.ok(bolt.z > 0);
  const elevated = assertIntercept(origin, { x: 25, y: 5, z: 0 }, movement, crossbowBoltSpeed, 0);
  assert.ok(elevated.y > 0);
});

test("rejects targets outside ballistic range", () => {
  assert.equal(calculateProjectileVelocity(
    { x: 0, y: 1, z: 0 },
    { x: 100, y: 1, z: 0 },
    { x: 0, z: 0 },
    bowArrowSpeed,
  ), null);
});

test("swept collision detects fast projectiles crossing a target", () => {
  const start = { x: 0, y: 1, z: 0 };
  const end = { x: 5, y: 1, z: 0 };
  assert.equal(segmentHitsSphere(start, end, { x: 2, y: 1, z: 0 }, 0.62), true);
  assert.equal(segmentHitsSphere(start, end, { x: 2, y: 2, z: 0 }, 0.62), false);
});

test("ranged collision metadata keeps models but permits selected cover to be transparent", () => {
  assert.equal(blocksRangedLineOfSight({}), true);
  assert.equal(blocksRangedLineOfSight({ blocksRangedLineOfSight: true }), true);
  assert.equal(
    blocksRangedLineOfSight({ blocksRangedLineOfSight: false }),
    false,
  );
});
