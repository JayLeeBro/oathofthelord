import test from "node:test";
import assert from "node:assert/strict";
import { loadClampedNumber, saveNumber } from "../src/utils/storage.js";
import { storageKeys } from "../src/config/game-config.js";

function createStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

test("missing and empty settings restore independent fallback values", () => {
  const storage = createStorage();
  storage.setItem(storageKeys.effectsVolume, "");

  assert.equal(
    loadClampedNumber(storage, storageKeys.musicVolume, 0, 1, 0.5),
    0.5,
  );
  assert.equal(
    loadClampedNumber(storage, storageKeys.effectsVolume, 0, 1, 0.65),
    0.65,
  );
  assert.equal(
    loadClampedNumber(storage, storageKeys.npcViewDistance, 50, 300, 100),
    100,
  );
});

test("music, effects, and NPC view distance persist under separate keys", () => {
  const storage = createStorage();

  assert.equal(saveNumber(storage, storageKeys.musicVolume, 0.25), true);
  saveNumber(storage, storageKeys.effectsVolume, 0.75);
  saveNumber(storage, storageKeys.npcViewDistance, 210);

  assert.equal(
    loadClampedNumber(storage, storageKeys.musicVolume, 0, 1, 0.5),
    0.25,
  );
  assert.equal(
    loadClampedNumber(storage, storageKeys.effectsVolume, 0, 1, 0.5),
    0.75,
  );
  assert.equal(
    loadClampedNumber(storage, storageKeys.npcViewDistance, 50, 300, 100),
    210,
  );
});

test("a storage failure is reported to the settings caller", () => {
  const originalWarn = console.warn;
  let warned = false;
  console.warn = () => { warned = true; };
  try {
    assert.equal(saveNumber({ setItem() { throw new Error("storage unavailable"); } }, "setting", 1), false);
    assert.equal(warned, true);
  } finally {
    console.warn = originalWarn;
  }
});
