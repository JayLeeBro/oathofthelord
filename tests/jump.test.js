import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { canJumpFromGround } from "../src/entities/player-jump.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");

test("player can jump only while grounded state is stable", () => {
  assert.equal(canJumpFromGround(true), true);
});

test("player cannot jump again after leaving the support surface", () => {
  assert.equal(canJumpFromGround(false), false);
});

test("map toggling preserves an airborne player's vertical velocity", () => {
  const start = source.indexOf("function setGodMapViewActive(");
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  const context = {
    godMapViewActive: false, godMapDragging: false, godMapProjectionDirty: false,
    keys: { clear() {} }, npcPathLines: new Map(),
    jumpVelocity: -6, playerGrounded: false,
    document: { body: { classList: { toggle() {}, remove() {} } } },
    renderer: { domElement: {} },
    mapReturnButton: {}, mapDragHint: {}, player: { position: { x: 1, z: 2 } },
    scene: {}, worldFog: {}, camera: { up: { set() {} } },
    gameStarted: false,
    window: { clearTimeout() {}, setTimeout() {} },
    suppressPointerUnlockPauseTimer: 0,
    updateNPCVisibility() {},
    syncNPCMapVisualVisibility() {},
    syncRecruitMapPathSubscription() {},
    cancelPlayerBowDraw() {},
  };
  runInNewContext(`${source.slice(start, end + 2)}
    setGodMapViewActive(true);
    setGodMapViewActive(false);`, context);
  assert.equal(context.jumpVelocity, -6);
  assert.equal(context.playerGrounded, false);
});

test("player keeps falling with the map open and lands on the resolved surface", () => {
  const start = source.indexOf("  if (gameStarted && !bannerPickerOpen) {\n    const groundHeight");
  const end = source.indexOf("  if (gameStarted && !godMapViewActive && !bannerPickerOpen) {", start);
  assert.ok(start >= 0 && end > start);
  const step = source.slice(start, end);
  const context = {
    gameStarted: true, godMapViewActive: true, bannerPickerOpen: false,
    towerLadderClimb: null, player: { position: { x: 1, y: 8, z: 2 } },
    playerGrounded: false, jumpVelocity: -2, delta: 0.1,
    getPlayerSurfaceHeight: () => 3,
    resolvePlayerVerticalMotion: (_x, _z, _start, next) => next,
  };
  runInNewContext(step, context);
  assert.equal(context.player.position.y, 7.8);
  assert.equal(context.jumpVelocity, -4);
  for (let frame = 0; frame < 20; frame += 1) runInNewContext(step, context);
  assert.equal(context.player.position.y, 3);
  assert.equal(context.jumpVelocity, 0);
  assert.equal(context.playerGrounded, true);
});
