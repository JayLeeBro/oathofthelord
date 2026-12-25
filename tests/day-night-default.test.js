import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { dayNight } from "../src/config/game-config.js";

test("the day begins in daylight regardless of time spent on the title screen", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  const phase = initialDayNightPhase +");
  const end = source.indexOf("  const moonHeight = -sunHeight;", start);
  const startGame = source.indexOf("  if (!gameStarted) dayNightStartElapsed = elapsed;");
  assert.ok(start >= 0 && end > start && startGame >= 0);

  const context = {
    initialDayNightPhase: dayNight.initialPhase,
    dayNightCycleDurationSeconds: dayNight.phaseDurationSeconds * 2,
    dayNightStartElapsed: null,
    nowSeconds: 600,
    elapsed: 600,
    gameStarted: false,
  };
  const sunHeight = () => runInNewContext(`${source.slice(start, end)}\nsunHeight;`, context);
  assert.ok(sunHeight() > 0.9);
  runInNewContext(source.slice(startGame, source.indexOf("\n", startGame)), context);
  context.gameStarted = true;
  assert.ok(sunHeight() > 0.9);
  context.nowSeconds += dayNight.phaseDurationSeconds;
  assert.ok(sunHeight() < -0.9);
  context.elapsed = context.nowSeconds;
  runInNewContext(source.slice(startGame, source.indexOf("\n", startGame)), context);
  assert.ok(sunHeight() < -0.9);
});
