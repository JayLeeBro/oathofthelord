import test from "node:test";
import assert from "node:assert/strict";
import { createQuestBoard } from "../src/ui/quest-board.js";

class Element {
  constructor() {
    this.listeners = new Map();
    this.children = [];
    this.open = false;
  }
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  setAttribute() {}
  focus() {}
  emit(type, event = {}) { this.listeners.get(type)?.(event); }
}

function createHarness() {
  const dialog = new Element();
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => {
    dialog.open = false;
    dialog.emit("close");
  };
  const sounds = [];
  let closeCount = 0;
  const board = createQuestBoard({
    documentRoot: { createElement: () => new Element() },
    dialog,
    list: new Element(),
    closeButton: new Element(),
    targetMarkerLayer: { getContext: () => ({}) },
    playPageTurnSound: () => sounds.push("page-turn"),
    onClose: () => { closeCount += 1; },
  });
  return { board, dialog, sounds, getCloseCount: () => closeCount };
}

test("the quest board plays a page-turn sound when opened and closed", () => {
  const ui = createHarness();
  ui.board.open([{
    id: "quest",
    category: "目標",
    title: "任務",
    description: "說明",
    trackable: false,
  }]);
  assert.equal(ui.dialog.open, true);
  assert.deepEqual(ui.sounds, ["page-turn"]);

  ui.board.close();
  assert.equal(ui.dialog.open, false);
  assert.deepEqual(ui.sounds, ["page-turn", "page-turn"]);
  assert.equal(ui.getCloseCount(), 1);
});

test("closing an already closed quest board does not play another sound", () => {
  const ui = createHarness();
  ui.board.close();
  assert.deepEqual(ui.sounds, []);
});

test("a target in front of the camera beyond the far plane is not treated as behind", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
  try {
    const created = [];
    const drawn = [];
    const dialog = new Element();
    const board = createQuestBoard({
      documentRoot: {
        createElement: () => {
          const element = new Element();
          created.push(element);
          return element;
        },
      },
      dialog,
      list: new Element(),
      closeButton: new Element(),
      targetMarkerLayer: {
        getContext: () => ({
          clearRect() {},
          setTransform() {},
          fillText: (text, x, y) => drawn.push({ text, x, y }),
        }),
      },
      playPageTurnSound() {},
    });
    board.open([{ id: "quest", category: "目標", title: "任務", description: "說明", trackable: true }]);
    created.find((element) => element.className === "quest-track-button").emit("click");
    board.updateTargetMarkers(
      [{ x: 0, y: 0, z: 0 }],
      () => ({ x: 0.3, y: 0, z: 1.5, behind: false }),
    );
    assert.equal(drawn.length, 1);
    assert.equal(drawn[0].x, 650);
    assert.equal(drawn[0].y, 400);
  } finally {
    globalThis.window = previousWindow;
  }
});
