import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("lord hall double doors hinge at the outer edges of the doorway", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const leafStart = source.indexOf("const leafWidth = castleDoorWidth / 2;");
  const start = source.lastIndexOf("for (const side of [-1, 1]) {", leafStart);
  const end = source.indexOf(
    "\nfor (const x of [castleCenter.x - castleDoorWidth / 2",
    start,
  );
  assert.ok(start >= 0 && end > start);

  class Group {
    constructor() {
      this.children = [];
      this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }) };
      this.rotation = {};
    }
    add(child) { this.children.push(child); }
  }
  class Mesh {
    constructor(geometry) {
      this.geometry = geometry;
      this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }) };
      this.rotation = {};
    }
  }
  const hall = new Group();
  runInNewContext(source.slice(start, end), {
    THREE: {
      Group,
      Mesh,
      BoxGeometry: class {
        constructor(width, height, depth) { Object.assign(this, { width, height, depth }); }
      },
    },
    castleDoorWidth: 3.2,
    castleDoorHeight: 3.35,
    castleWallThickness: 0.9,
    castleCenter: { x: 10 },
    castleNorthZ: -20,
    castleDoorMaterial: {},
    castleTrimMaterial: {},
    lordCastle: hall,
  });

  const hinges = hall.children;
  assert.equal(hinges.length, 2);
  for (const [index, side] of [-1, 1].entries()) {
    const hinge = hinges[index];
    const leaf = hinge.children[0];
    const expectedHingeX = 10 + side * 3.2 / 2;
    assert.equal(leaf.geometry.width, 3.2 / 2);
    assert.equal(hinge.position.x, expectedHingeX);
    assert.equal(hinge.position.y, 0);
    assert.equal(hinge.position.z, -20 + 0.9 / 2);
    assert.equal(hinge.rotation.y, side * Math.PI / 2);
    assert.equal(
      hinge.position.x + leaf.position.x + side * leaf.geometry.width / 2,
      expectedHingeX,
    );
    assert.equal(hinge.children.length, 4);
  }
});
