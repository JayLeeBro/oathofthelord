import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createCentralLordHorse } from "../src/world/central-lord-horse.js";

test("the horse legs and saddle meet its body and remain grounded", () => {
  const horse = createCentralLordHorse();
  const body = horse.root.getObjectByName("horse-body");
  const blanket = horse.root.getObjectByName("horse-saddle-blanket");
  const legs = [];
  horse.root.traverse((child) => {
    if (child.name === "horse-leg") legs.push(child);
  });
  assert.equal(legs.length, 4);
  for (const leg of legs) {
    const position = leg.getWorldPosition(new THREE.Vector3());
    const top = new THREE.Box3().setFromObject(leg).max.y;
    const bodyDistance =
      (position.x / (0.58 * body.scale.x)) ** 2 +
      ((top - body.position.y) / (0.58 * body.scale.y)) ** 2 +
      (position.z / (0.58 * body.scale.z)) ** 2;
    assert.ok(bodyDistance < 1);
    assert.ok(top - body.position.y > -0.15);
    assert.ok(Math.abs(new THREE.Box3().setFromObject(leg.parent).min.y) < 0.02);
  }
  assert.ok(new THREE.Box3().setFromObject(body).intersectsBox(
    new THREE.Box3().setFromObject(blanket),
  ));
  assert.ok(Math.abs(new THREE.Box3().setFromObject(horse.root).min.y) < 0.02);
  horse.dispose();
});

test("the horse moves its legs while traveling and returns them to rest", () => {
  const horse = createCentralLordHorse();
  const legs = [];
  horse.root.traverse((child) => {
    if (child.name === "horse-leg") legs.push(child);
  });
  horse.update(Math.PI / 16, true);
  assert.ok(legs.some((leg) => Math.abs(leg.parent.rotation.x) > 0.1));
  assert.equal(legs[0].parent.rotation.x, legs[2].parent.rotation.x);
  assert.equal(legs[1].parent.rotation.x, legs[3].parent.rotation.x);
  assert.equal(legs[0].parent.rotation.x, -legs[1].parent.rotation.x);
  horse.update(Math.PI / 16, false);
  assert.ok(legs.every((leg) => leg.parent.rotation.x === 0));
  horse.dispose();
});

test("the bridle follows the head and the reins connect to the rider's hands", () => {
  const horse = createCentralLordHorse();
  const head = horse.root.getObjectByName("horse-head-and-neck");
  const reins = horse.root.getObjectByName("horse-reins");
  const noseband = horse.root.getObjectByName("horse-bridle-noseband");
  assert.equal(noseband.parent, head);
  assert.equal(horse.root.getObjectByName("horse-bridle-cheeks"), undefined);
  const matrix = new THREE.Matrix4();
  const endpoint = (index, y) => {
    reins.getMatrixAt(index, matrix);
    return new THREE.Vector3(0, y, 0).applyMatrix4(matrix);
  };
  horse.update(0.3, true, false, true, false, 0.01);
  const attachment = noseband.localToWorld(new THREE.Vector3(-0.17, 0, 0));
  assert.ok(endpoint(0, -0.5).distanceTo(attachment) < 1e-6);
  assert.ok(endpoint(2, 0.5).distanceTo(new THREE.Vector3(-0.23, 1.96, -0.43)) < 1e-6);
  assert.ok(endpoint(5, 0.5).distanceTo(new THREE.Vector3(0.23, 1.96, -0.43)) < 1e-6);
  for (const side of [0, 3]) {
    assert.ok(endpoint(side, 0.5).distanceTo(endpoint(side + 1, -0.5)) < 1e-6);
    assert.ok(endpoint(side + 1, 0.5).distanceTo(endpoint(side + 2, -0.5)) < 1e-6);
  }
  const neck = horse.root.getObjectByName("horse-neck");
  neck.material.side = THREE.DoubleSide;
  const ray = new THREE.Raycaster();
  for (const [time, moving, held, torch] of [
    [0, false, false, false],
    [0.3, true, true, false],
    [0.3, true, true, true],
    [0.6, true, true, false],
  ]) {
    horse.update(time, moving, false, held, torch);
    horse.root.updateMatrixWorld(true);
    for (let index = 0; index < 6; index += 1) {
      const start = endpoint(index, -0.5);
      const direction = endpoint(index, 0.5).sub(start);
      ray.set(start, direction.clone().normalize());
      ray.near = 0.015;
      ray.far = direction.length() - 0.015;
      assert.equal(ray.intersectObject(neck).length, 0, `rein ${index} crosses the neck`);
    }
  }
  neck.material.side = THREE.FrontSide;
  horse.update(0.3, false, false, true, true, 0);
  assert.ok(endpoint(2, 0.5).distanceTo(new THREE.Vector3(0.23, 1.95, -0.43)) < 1e-6);
  horse.update(0.3, false, false, true, false, 0, true);
  for (const index of [2, 5]) {
    assert.ok(endpoint(index, 0.5).distanceTo(new THREE.Vector3(-0.23, 1.95, -0.43)) < 1e-6);
  }
  horse.update(0.3);
  assert.ok(endpoint(2, 0.5).distanceTo(new THREE.Vector3(-0.23, 1.75, 0.05)) < 1e-6);
  horse.dispose();
});

test("the head and neck bob with the horse's gait but not while standing", () => {
  const horse = createCentralLordHorse();
  const headAndNeck = horse.root.getObjectByName("horse-head-and-neck");
  const time = Math.PI / 16;
  horse.update(time, false);
  const idleAngle = headAndNeck.rotation.x;
  horse.update(time, true);
  assert.ok(headAndNeck.rotation.x - idleAngle > 0.04);
  horse.update(time, false);
  assert.equal(headAndNeck.rotation.x, idleAngle);
  horse.dispose();
});

test("idle breathing moves the head and neck together without moving the saddle", () => {
  const horse = createCentralLordHorse();
  const body = horse.root.getObjectByName("horse-body");
  const saddle = horse.root.getObjectByName("horse-saddle-blanket");
  const neck = horse.root.getObjectByName("horse-neck");
  const mane = horse.root.getObjectByName("horse-mane");
  horse.update(0);
  const initialScale = body.scale.x;
  const saddleY = saddle.position.y;
  const headPosition = neck.localToWorld(new THREE.Vector3(0, 0.92, -0.55));
  const neckPosition = neck.localToWorld(new THREE.Vector3(0, 0.47, -0.23));
  const distance = headPosition.distanceTo(neckPosition);
  horse.update(Math.PI / 3);
  assert.ok(body.scale.x > initialScale);
  assert.ok(neck.localToWorld(new THREE.Vector3(0, 0.92, -0.55)).distanceTo(headPosition) > 0.005);
  assert.ok(neck.localToWorld(new THREE.Vector3(0, 0.47, -0.23)).distanceTo(neckPosition) > 0.005);
  assert.ok(Math.abs(neck.localToWorld(new THREE.Vector3(0, 0.92, -0.55)).distanceTo(
    neck.localToWorld(new THREE.Vector3(0, 0.47, -0.23)),
  ) - distance) < 1e-8);
  assert.equal(mane.parent, neck.parent);
  assert.equal(saddle.position.y, saddleY);
  assert.equal(horse.root.position.y, 0);
  horse.dispose();
});

test("the head and neck form one closed mesh with the muzzle and mane attached", () => {
  const horse = createCentralLordHorse();
  const neck = horse.root.getObjectByName("horse-neck");
  const muzzle = horse.root.getObjectByName("horse-muzzle");
  const mane = horse.root.getObjectByName("horse-mane");
  assert.equal(horse.root.getObjectByName("horse-head"), undefined);
  const edges = new Map();
  const indices = neck.geometry.index.array;
  for (let index = 0; index < indices.length; index += 3) {
    for (let edge = 0; edge < 3; edge += 1) {
      const a = indices[index + edge];
      const b = indices[index + (edge + 1) % 3];
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  assert.ok([...edges.values()].every((count) => count === 2));
  assert.ok(new THREE.Box3().setFromObject(neck).intersectsBox(
    new THREE.Box3().setFromObject(muzzle),
  ));
  assert.ok(new THREE.Box3().setFromObject(neck).intersectsBox(
    new THREE.Box3().setFromObject(mane),
  ));
  const maneBounds = new THREE.Box3().setFromObject(mane);
  const neckBounds = new THREE.Box3().setFromObject(neck);
  assert.ok(maneBounds.max.y > neckBounds.min.y);
  assert.ok(maneBounds.min.y < neckBounds.max.y);
  horse.root.traverse((part) => {
    if (part.isMesh) assert.notEqual(part.material.color.getHex(), 0x856b3e);
  });
  horse.dispose();
});
