import test from "node:test";
import assert from "node:assert/strict";
import { clamp, seededRandom, smoothRange } from "../src/utils/math.js";

test("clamp keeps values inside the requested range", () => {
  assert.equal(clamp(-1, 0, 1), 0);
  assert.equal(clamp(0.5, 0, 1), 0.5);
  assert.equal(clamp(2, 0, 1), 1);
});

test("smoothRange eases and clamps values", () => {
  assert.equal(smoothRange(-1, 0, 1), 0);
  assert.equal(smoothRange(0.5, 0, 1), 0.5);
  assert.equal(smoothRange(2, 0, 1), 1);
});

test("seededRandom produces a repeatable sequence", () => {
  const first = seededRandom(2026);
  const second = seededRandom(2026);
  assert.deepEqual(
    Array.from({ length: 6 }, first),
    Array.from({ length: 6 }, second),
  );
});
