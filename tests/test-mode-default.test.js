import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
);
const start = source.indexOf("let thirdPersonTestMode =");
const end = source.indexOf("\ndocument.body.classList.toggle", start);
assert.ok(start >= 0 && end > start);
const modeInitialization = source.slice(start, end);

function getTestMode(search) {
  const context = {
    window: { location: { search } },
    URLSearchParams,
  };
  runInNewContext(
    `${modeInitialization}\nthis.enabled = thirdPersonTestMode;`,
    context,
  );
  return context.enabled;
}

test("the game defaults to test mode and ?testmode=0 selects normal mode", () => {
  assert.equal(getTestMode(""), true);
  assert.equal(getTestMode("?vscode-livepreview=true"), true);
  assert.equal(getTestMode("?testmode=0"), false);
  assert.equal(getTestMode("?testmode=1"), true);
});
