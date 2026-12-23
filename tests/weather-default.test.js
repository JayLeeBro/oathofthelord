import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { weather } from "../src/config/game-config.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);
const start = source.indexOf("let elapsed = 0;");
const end = source.indexOf("spawnInitialOutlyingGarrisons();", start);
assert.ok(start >= 0 && end > start);
const scheduleSource = source.slice(start, end);

function createScheduleContext() {
  const context = {
    defaultWeatherType: weather.defaultType,
    weather,
    gameStarted: false,
    THREE: {
      MathUtils: {
        randFloat(minimum) {
          return minimum;
        },
      },
    },
  };
  runInNewContext(
    `${scheduleSource}
      this.initialRainActive = rainActive;
      this.initialRainSeconds = rainNextStateElapsed;
      this.advanceRainSchedule = updateRainSchedule;
      this.isRainActive = () => rainActive;
      this.getRainSeconds = () => rainNextStateElapsed;`,
    context,
  );
  return context;
}

test("the default weather starts clear until the configured rain interval", () => {
  const context = createScheduleContext();
  assert.equal(context.initialRainActive, false);
  assert.equal(context.initialRainSeconds, weather.rainIntervalMinSeconds);

  context.gameStarted = true;
  context.advanceRainSchedule(weather.rainIntervalMinSeconds);
  assert.equal(context.isRainActive(), true);
  assert.equal(context.getRainSeconds(), weather.rainDurationMinSeconds);
});
