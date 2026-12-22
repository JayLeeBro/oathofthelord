import test from "node:test";
import assert from "node:assert/strict";
import { createLoadingController } from "../src/ui/loading-progress.js";

function createFixture(hidden = false) {
  const elements = Object.fromEntries(
    ["loading", "loading-progress", "loading-progress-fill", "loading-label", "loading-count"]
      .map((id) => [id, {
        textContent: "",
        style: {},
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
      }]),
  );
  elements["loading-progress"].attributes["aria-valuetext"] = "downloading";
  const timers = new Map();
  const frames = new Map();
  let nextId = 0;
  const document = { hidden, querySelector: (selector) => elements[selector.slice(1)] };
  const window = {
    setTimeout(callback) { const id = ++nextId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(callback) { const id = ++nextId; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  return { elements, timers, frames, document, window };
}

test("loading progress becomes determinate and yields through a paint", async () => {
  const { elements, timers, frames, document, window } = createFixture();
  const loading = createLoadingController(document, window);
  const pending = loading.update(3, "building");
  assert.equal(elements["loading-label"].textContent, "building");
  assert.equal(elements["loading-count"].textContent, "3 / 8");
  assert.equal(elements["loading-progress"].attributes["aria-valuenow"], "3");
  assert.equal(elements["loading-progress"].attributes["aria-valuetext"], undefined);
  assert.equal(elements["loading-progress-fill"].style.width, "37.5%");

  const frame = frames.values().next().value;
  frame();
  assert.equal(timers.size, 1);
  timers.values().next().value();
  await pending;
});

test("loading can yield while the page is hidden or animation frames stall", async () => {
  const hidden = createFixture(true);
  const hiddenPending = createLoadingController(hidden.document, hidden.window).yieldFrame();
  assert.equal(hidden.frames.size, 0);
  hidden.timers.values().next().value();
  await hiddenPending;

  const stalled = createFixture();
  const stalledPending = createLoadingController(stalled.document, stalled.window).yieldFrame();
  stalled.timers.values().next().value();
  await stalledPending;
  assert.equal(stalled.frames.size, 0);
});

test("startup work uses the scheduler when available and otherwise a timer", async () => {
  const fixture = createFixture();
  let scheduled = false;
  fixture.window.scheduler = { yield: async () => { scheduled = true; } };
  await createLoadingController(fixture.document, fixture.window).yieldWork();
  assert.equal(scheduled, true);

  delete fixture.window.scheduler;
  const pending = createLoadingController(fixture.document, fixture.window).yieldWork();
  fixture.timers.values().next().value();
  await pending;
});

test("missing loading elements fail explicitly", () => {
  assert.throws(
    () => createLoadingController({ querySelector: () => null }, {}),
    /Loading progress elements are missing/,
  );
});
