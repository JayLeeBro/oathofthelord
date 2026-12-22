import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
const start = source.indexOf("  const idleBreathing =", source.indexOf("function updateNPCInstances("));
const end = source.indexOf("  const lungeDistance =", start);
assert.ok(start >= 0 && end > start);
const breathingCode = source.slice(start, end);

function breathing(npc, elapsed, assignedGateDuty = false, sittingAtRecruitmentDesk = false) {
  return runInNewContext(
    `${breathingCode}\n({ idleBreathing, idleBreathMotion });`,
    { npc, elapsed, assignedGateDuty, sittingAtRecruitmentDesk },
  );
}

test("idle citizens use the same breathing motion as soldiers", () => {
  const npc = { alive: true, moving: false, attackTimer: 0, phase: 0, role: "soldier" };
  const soldier = breathing(npc, Math.PI / 4.4);
  for (const gender of ["male", "female"]) {
    const citizen = breathing({ ...npc, role: "civilian", gender }, Math.PI / 4.4);
    assert.equal(citizen.idleBreathing, true);
    assert.equal(citizen.idleBreathMotion, soldier.idleBreathMotion);
    assert.ok(citizen.idleBreathMotion > 0.99);
    assert.ok(breathing({ ...npc, role: "civilian", gender }, 0).idleBreathMotion < 0.01);
  }
});

test("the seated recruitment officer keeps their hands steady on the desk", () => {
  const npc = { alive: true, moving: false, attackTimer: 0, phase: 0 };
  assert.equal(breathing(npc, 1, false, true).idleBreathing, false);
});

test("citizen breathing stops during movement, attacks, gate duty, or death", () => {
  const npc = { alive: true, moving: false, attackTimer: 0, phase: 0, role: "civilian" };
  for (const [state, gateDuty] of [
    [{ ...npc, moving: true }, false],
    [{ ...npc, attackTimer: 1 }, false],
    [{ ...npc, alive: false }, false],
    [npc, true],
  ]) {
    const result = breathing(state, Math.PI / 4.4, gateDuty);
    assert.equal(result.idleBreathing, false);
    assert.equal(result.idleBreathMotion, 0);
  }
});

test("running leg animation peaks later than the previous faster stride", () => {
  const animationStart = source.indexOf('    const running = npc.movementState === "run";');
  const animationEnd = source.indexOf("    updateNPCInstances(", animationStart);
  assert.ok(animationStart >= 0 && animationEnd > animationStart);
  const animationCode = source.slice(animationStart, animationEnd);
  const npc = { alive: true, moving: true, movementState: "run", phase: 0 };
  const previousPeak = Math.PI / (2 * 6 * 1.65 * 1.5);
  const strideAt = (elapsed) => runInNewContext(`${animationCode}\nwalk;`, {
    npc, elapsed, npcRunAnimationSpeedMultiplier: 1.65,
  });
  assert.ok(strideAt(previousPeak * 1.25) > strideAt(previousPeak));
});
