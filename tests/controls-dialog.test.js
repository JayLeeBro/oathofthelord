import test from "node:test";
import assert from "node:assert/strict";
import { createControlsDialog } from "../src/ui/controls-dialog.js";

class Element {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  emit(type, properties = {}) {
    const event = {
      ...properties,
      preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; },
    };
    this.listeners.get(type)(event);
    return event;
  }
}

test("operation hints open from the pause menu and close without resuming", () => {
  const button = new Element();
  const dialog = new Element();
  const close = new Element();
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  createControlsDialog({ button, dialog, close });

  button.emit("click");
  assert.equal(dialog.open, true);
  close.emit("click");
  assert.equal(dialog.open, false);
  button.emit("click");
  const escape = dialog.emit("keydown", { key: "Escape" });
  assert.equal(dialog.open, false);
  assert.equal(escape.prevented, true);
  assert.equal(escape.stopped, true);
});
