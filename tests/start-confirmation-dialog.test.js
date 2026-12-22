import test from "node:test";
import assert from "node:assert/strict";
import { createStartConfirmationDialog } from "../src/ui/start-confirmation-dialog.js";

class Element {
  constructor() {
    this.listeners = new Map();
    this.open = false;
    this.hidden = false;
    this.classList = {
      add: () => { this.hidden = true; },
      remove: () => { this.hidden = false; },
    };
  }
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  emit(type) { this.listeners.get(type)?.(); }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.emit("close");
  }
}

test("starting requires confirmation while resuming a paused game does not", () => {
  const startButton = new Element();
  const dialog = new Element();
  const confirmButton = new Element();
  const overlay = new Element();
  const calls = [];
  let gamePaused = false;
  createStartConfirmationDialog({
    startButton,
    dialog,
    confirmButton,
    overlay,
    isGamePaused: () => gamePaused,
    startGame: () => calls.push("start"),
  });

  startButton.emit("click");
  assert.equal(dialog.open, true);
  assert.equal(overlay.hidden, true);
  assert.deepEqual(calls, []);
  confirmButton.emit("click");
  assert.equal(dialog.open, false);
  assert.equal(overlay.hidden, true);
  assert.deepEqual(calls, ["start"]);

  overlay.hidden = false;
  startButton.emit("click");
  dialog.close();
  assert.equal(overlay.hidden, false);
  assert.deepEqual(calls, ["start"]);

  gamePaused = true;
  startButton.emit("click");
  assert.equal(dialog.open, false);
  assert.deepEqual(calls, ["start", "start"]);
});
