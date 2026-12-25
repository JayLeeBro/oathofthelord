import test from "node:test";
import assert from "node:assert/strict";
import { createCastleHealthBarLayout, updateCastleHealthBarLayout } from "../src/ui/castle-health-bar-layout.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../src/data/outlying-castles.js";

function createContext() {
  return {
    font: "",
    measurements: 0,
    measureText(text) {
      this.measurements += 1;
      return { width: text.length * Number.parseInt(this.font.match(/\d+px/)[0], 10) };
    },
  };
}

test("castle gate and hall headers reserve space between long labels and health readings", () => {
  for (const scale of [0.72, 1]) {
    for (const name of [...OUTLYING_CASTLE_LAYOUTS.map(castle => castle.name), "游牧盜匪派"]) {
      for (const type of ["城門", "領主大廳"]) {
        const context = createContext();
        const layout = createCastleHealthBarLayout();
        const width = updateCastleHealthBarLayout(context, layout, name, type, 500, 500, scale, 148);
        const labelRight = 7 * scale + context.measureText(layout.label).width;
        const healthLeft = width - 7 * scale - context.measureText(layout.healthText).width;
        assert.ok(healthLeft - labelRight >= 10 * scale - 0.0001);
      }
    }
  }
});

test("castle health layouts widen when ownership names or health digits grow", () => {
  const context = createContext();
  const layout = createCastleHealthBarLayout();
  const original = updateCastleHealthBarLayout(context, layout, "強盜", "領主大廳", 1, 500, 1, 148);
  const captured = updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 500, 500, 1, 148);
  assert.ok(captured > original);
  assert.equal(layout.label, "游牧盜匪派 · 領主大廳");
  const increased = updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 10000, 10000, 1, 148);
  assert.ok(increased > captured);
});

test("unchanged castle headers reuse measured text while distance scale changes", () => {
  const context = createContext();
  const layout = createCastleHealthBarLayout();
  updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 500, 500, 1, 148);
  const measurements = context.measurements;
  context.font = "12px sans-serif";
  updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 500, 500, 0.99, 148);
  assert.equal(context.measurements, measurements);
  assert.equal(context.font, layout.font);
  updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 499, 500, 0.99, 148);
  assert.equal(context.measurements, measurements + 1);
  updateCastleHealthBarLayout(context, layout, "游牧盜匪派", "領主大廳", 499, 500, 0.72, 148);
  assert.equal(context.measurements, measurements + 3);
});
