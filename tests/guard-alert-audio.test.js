import test from "node:test";
import assert from "node:assert/strict";
import { createGuardAlertAudio } from "../src/render/guard-alert-audio.js";

test("guard alerts follow their source, respect volume and distance, and do not overlap", async () => {
  const nodes = [];
  function node() {
    const result = {
      connect() {},
      disconnect() { this.disconnected = true; },
      addEventListener(type, handler) { this[type] = handler; },
      start() { this.started = true; },
      gain: { setValueAtTime(value) { this.value = value; } },
      positionX: { setValueAtTime(value) { this.value = value; } },
      positionY: { setValueAtTime(value) { this.value = value; } },
      positionZ: { setValueAtTime(value) { this.value = value; } },
    };
    nodes.push(result);
    return result;
  }
  const context = {
    state: "running",
    currentTime: 0,
    destination: {},
    decodeAudioData: async () => ({}),
    createBufferSource: node,
    createGain: node,
    createPanner: node,
  };
  const audio = createGuardAlertAudio(context, async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(0),
  }));
  await new Promise((resolve) => setImmediate(resolve));
  const guard = { x: 10, groundY: 2, z: 0 };
  const listener = { x: 0, y: 0, z: 0 };

  assert.equal(audio.play(guard, listener, 0), false);
  assert.equal(audio.play({ ...guard, x: 101 }, listener, 1), false);
  assert.equal(audio.play(guard, listener, 0.5), true);
  const [source, gain, panner] = nodes;
  assert.equal(panner.distanceModel, "linear");
  assert.equal(panner.maxDistance, 100);
  assert.equal(panner.positionX.value, 10);
  assert.equal(panner.positionY.value, 3.5);
  assert.equal(audio.play(guard, listener, 1), false);
  guard.x = 12;
  audio.update(0);
  assert.equal(panner.positionX.value, 12);
  assert.equal(gain.gain.value, 0);
  source.ended();
  assert.equal(source.disconnected, true);
  assert.equal(audio.play(guard, listener, 1), false);
  context.currentTime = 8;
  assert.equal(audio.play(guard, listener, 1), true);
});
