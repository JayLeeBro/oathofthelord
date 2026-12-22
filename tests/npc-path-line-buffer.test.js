import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { reserveNPCPathPositions, writeNPCPathPoint } from "../src/debug/npc-path-line-buffer.js";

test("long NPC paths release the old GPU attribute before growing and reuse capacity", () => {
  class Attribute {
    constructor(array, itemSize) {
      this.array = array;
      this.count = array.length / itemSize;
      this.usage = 35048;
    }
    setUsage(usage) { this.usage = usage; }
  }
  let position = new Attribute(new Float32Array(6), 3);
  const original = position;
  let disposed = null;
  const geometry = {
    getAttribute() { return position; },
    setAttribute(_name, attribute) { position = attribute; },
    dispose() { disposed = position; },
  };
  writeNPCPathPoint(position.array, 0, 1, 2, 3);
  const expanded = reserveNPCPathPositions(geometry, 11);
  assert.equal(disposed, original);
  assert.ok(position.count >= 11);
  assert.deepEqual([...expanded.slice(0, 3)], [1, 2, 3]);
  writeNPCPathPoint(expanded, 10, 8, 9, 10);
  assert.deepEqual([...expanded.slice(30, 33)], [8, 9, 10]);
  assert.equal(reserveNPCPathPositions(geometry, 12), expanded);
  assert.equal(disposed, original);
});

test("normal first-person paths are limited to living visible player recruits", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("function updateNPCPathLine(");
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  class Attribute {
    constructor(array, itemSize) {
      this.array = array;
      this.count = array.length / itemSize;
    }
  }
  class Geometry {
    setAttribute(_name, attribute) { this.attribute = attribute; }
    getAttribute() { return this.attribute; }
    setDrawRange() {}
    dispose() { this.disposed = true; }
  }
  class Line {
    constructor(geometry, material) { this.geometry = geometry; this.material = material; }
  }
  const lines = new Map();
  const context = {
    thirdPersonTestMode: false, thirdPersonView: false, godMapViewActive: false,
    npcPathLines: lines,
    isPositionWithinNPCViewDistance: (x) => x <= 100,
    THREE: { BufferGeometry: Geometry, BufferAttribute: Attribute, Line },
    npcPathLineMaterials: { soldier: {}, citizen: {} },
    scene: { add() {}, remove() {} },
    npcBrainFrame: 0,
    reserveNPCPathPositions, writeNPCPathPoint,
    getNPCGroundHeightAt: () => 0,
  };
  runInNewContext(`${source.slice(start, end + 2)}\nthis.update = updateNPCPathLine;`, context);
  const recruit = {
    index: 1, alive: true, playerRecruited: true, role: "soldier",
    renderActive: true, x: 0, z: 0, groundY: 0, scale: 1, moving: true,
    navPath: [{ x: 4, z: 0 }], movementTargetX: 4, movementTargetZ: 0,
  };
  context.update(recruit);
  const line = lines.get(1);
  assert.equal(line.visible, true);
  context.thirdPersonView = true;
  context.update(recruit);
  assert.equal(line.visible, false);
  context.thirdPersonView = false;
  recruit.x = 101;
  context.update(recruit);
  assert.equal(line.visible, false);
  recruit.x = 0;
  recruit.renderActive = false;
  context.update(recruit);
  assert.equal(line.visible, false);
  recruit.renderActive = true;
  context.update(recruit);
  assert.equal(line.visible, true);
  const guard = { ...recruit, index: 2, playerRecruited: false };
  context.update(guard);
  assert.equal(lines.has(2), false);
  recruit.alive = false;
  context.update(recruit);
  assert.equal(lines.has(1), false);
  assert.equal(line.geometry.disposed, true);
  context.thirdPersonTestMode = true;
  context.update(guard);
  assert.equal(lines.get(2).visible, true);
  context.godMapViewActive = true;
  context.update(guard);
  assert.equal(lines.get(2).visible, false);
});
