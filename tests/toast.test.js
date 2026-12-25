import test from "node:test";
import assert from "node:assert/strict";
import { createToastController } from "../src/ui/toast.js";

function createHarness(t) {
  const previousWindow = globalThis.window;
  const timers = new Map();
  let time = 0;
  let nextId = 0;
  globalThis.window = {
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, at: time + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  const classes = new Set();
  const element = {
    textContent: "",
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
  };
  return {
    element,
    controller: createToastController(element),
    advance(milliseconds) {
      time += milliseconds;
      for (const [id, timer] of timers) {
        if (timer.at > time) continue;
        timers.delete(id);
        timer.callback();
      }
    },
  };
}

test("notifications disappear and clear their status text after three seconds", (t) => {
  const { element, controller, advance } = createHarness(t);
  controller.show("城門已開啟");
  advance(2999);
  assert.equal(element.classList.contains("visible"), true);
  assert.equal(element.textContent, "城門已開啟");
  advance(1);
  assert.equal(element.classList.contains("visible"), false);
  assert.equal(element.textContent, "");
});

test("a new notification receives its own three-second display", (t) => {
  const { element, controller, advance } = createHarness(t);
  controller.show("第一則");
  advance(2000);
  controller.show("第二則");
  advance(1000);
  assert.equal(element.classList.contains("visible"), true);
  assert.equal(element.textContent, "第二則");
  advance(2000);
  assert.equal(element.classList.contains("visible"), false);
  assert.equal(element.textContent, "");
});

test("important death notices each remain visible for three seconds despite other notifications", (t) => {
  const { element, controller, advance } = createHarness(t);
  controller.enqueue("工匠");
  controller.enqueue("廚師");
  controller.show("一般通知");
  controller.show("最新通知");
  advance(2999);
  assert.equal(element.textContent, "工匠");
  advance(1);
  assert.equal(element.textContent, "廚師");
  advance(2999);
  assert.equal(element.textContent, "廚師");
  advance(1);
  assert.equal(element.textContent, "最新通知");
  advance(3000);
  assert.equal(element.textContent, "");
});

test("hiding a toast clears queued notices and their timer", (t) => {
  const { element, controller, advance } = createHarness(t);
  controller.enqueue("工匠");
  controller.enqueue("廚師");
  controller.hide();
  advance(6000);
  assert.equal(element.textContent, "");
  controller.show("新通知");
  assert.equal(element.textContent, "新通知");
});
