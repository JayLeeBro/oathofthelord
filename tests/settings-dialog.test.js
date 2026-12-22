import test from "node:test";
import assert from "node:assert/strict";
import { createSettingsDialog } from "../src/ui/settings-dialog.js";

class Element {
  constructor(value = "") {
    this.value = value;
    this.hidden = false;
    this.listeners = new Map();
  }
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

function createHarness() {
  const button = new Element();
  const dialog = new Element();
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const form = new Element();
  const cancel = new Element();
  const error = new Element();
  const musicInput = new Element();
  const effectsInput = new Element();
  const distanceInput = new Element();
  const musicValue = new Element();
  const effectsValue = new Element();
  const distanceValue = new Element();
  let saved = { musicVolume: 0.5, effectsVolume: 0.6, viewDistance: 100 };
  let allowSave = true;
  createSettingsDialog({
    button, dialog, form, cancel, error, musicInput, effectsInput, distanceInput,
    musicValue, effectsValue, distanceValue,
    getSettings: () => saved,
    saveSettings(settings) {
      if (!allowSave) return false;
      saved = settings;
      return true;
    },
  });
  return {
    button, dialog, form, cancel, error, musicInput, effectsInput, distanceInput,
    musicValue, effectsValue, distanceValue,
    getSaved: () => saved,
    denySave: () => { allowSave = false; },
  };
}

test("settings are committed on confirmation and cancellation discards drafts", () => {
  const ui = createHarness();
  ui.button.emit("click");
  assert.equal(ui.dialog.open, true);
  assert.equal(ui.musicValue.value, "50%");
  ui.musicInput.value = "20";
  ui.musicInput.emit("input");
  assert.equal(ui.musicValue.value, "20%");
  assert.equal(ui.getSaved().musicVolume, 0.5);
  ui.cancel.emit("click");
  assert.equal(ui.dialog.open, false);

  ui.button.emit("click");
  assert.equal(ui.musicInput.value, "50");
  ui.musicInput.value = "40";
  const escape = ui.dialog.emit("keydown", { key: "Escape" });
  assert.equal(escape.prevented, true);
  assert.equal(escape.stopped, true);
  assert.equal(ui.dialog.open, false);
  ui.button.emit("click");
  assert.equal(ui.musicInput.value, "50");
  ui.musicInput.value = "25";
  ui.effectsInput.value = "75";
  ui.distanceInput.value = "150";
  ui.distanceInput.emit("input");
  assert.equal(ui.distanceValue.value, "150 m");
  assert.equal(ui.form.emit("submit").prevented, true);
  assert.equal(ui.dialog.open, false);
  assert.deepEqual(ui.getSaved(), { musicVolume: 0.25, effectsVolume: 0.75, viewDistance: 150 });
});

test("a failed save keeps the dialog open and reports the error", () => {
  const ui = createHarness();
  ui.button.emit("click");
  ui.denySave();
  ui.form.emit("submit");
  assert.equal(ui.dialog.open, true);
  assert.equal(ui.error.hidden, false);
  assert.deepEqual(ui.getSaved(), { musicVolume: 0.5, effectsVolume: 0.6, viewDistance: 100 });
});
