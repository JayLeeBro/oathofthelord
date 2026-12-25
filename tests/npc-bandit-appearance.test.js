import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");

function between(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first);
  return source.slice(first, last);
}

const factionCode = between("function getNPCFaction(", "\nfunction isArmedNPC(");
const helmetCode = between("function getNPCVisibleHelmetType(", "\nfunction tintNPCHelmet(");
const pennantCode = between("  const showFactionPennant =", "\n  const isCitizen =");
const renderHelmetCode = between("  const visibleHelmetType =", "\n  if (holdingShield)");

test("light and medium bandits use the existing leather cap without changing armor", () => {
  const calls = [];
  const mesh = (name) => ({
    name,
    setMatrixAt(index, matrix) { calls.push([name, index, matrix]); },
  });
  const soldierArmor = [0, 1, 2].map((type) => ({
    helmet: mesh(`${type}-helmet`), helmetRim: mesh(`${type}-rim`),
    helmetSlit: mesh(`${type}-slit`), noseGuard: mesh(`${type}-nose`),
    cheekGuards: mesh(`${type}-cheek`),
  }));
  const context = {
    soldierArmor, index: 4, hiddenInstanceMatrix: "hidden",
    setSoldierPart(part) { calls.push(part.name); },
  };
  runInNewContext(`${factionCode}\n${helmetCode}`, context);
  for (const [faction, type, expected] of [
    ["bandit", 0, "0-helmet"],
    ["bandit", 1, "0-helmet"],
    ["bandit", 2, "2-helmet"],
    ["frostwolf-clan", 1, "1-helmet"],
    ["lord", 1, "1-helmet"],
  ]) {
    calls.length = 0;
    context.npc = { role: "bandit", faction, soldierType: type, helmetType: type };
    runInNewContext(`(function () { ${renderHelmetCode} })();`, context);
    assert.ok(calls.includes(expected), `${faction} armor ${type}`);
    assert.equal(context.npc.soldierType, type);
    assert.equal(context.npc.helmetType, type);
  }
  assert.equal(context.getNPCVisibleHelmetType({ role: "bandit", helmetType: -1 }), -1);
});

test("bandit and nomad pennants are hidden while other factions retain theirs", () => {
  for (const [npc, visible] of [
    [{ role: "bandit", faction: "bandit", alive: true, weaponType: 0 }, false],
    [{ role: "soldier", faction: "bandit", alive: true, weaponType: 2 }, false],
    [{ role: "bandit", faction: "nomad-bandit", nomadBandit: true, mount: { phase: "mounted" }, alive: true, weaponType: 3 }, false],
    [{ role: "bandit", faction: "nomad-bandit", nomadBandit: true, mount: { phase: "dead" }, alive: true, weaponType: 0 }, false],
    [{ role: "bandit", faction: "frostwolf-clan", alive: true, weaponType: 0 }, true],
    [{ role: "soldier", faction: "lord", alive: true, weaponType: 0 }, true],
    [{ role: "soldier", faction: "lord", alive: false, weaponType: 0 }, false],
  ]) {
    const calls = [];
    const mesh = (name) => ({
      name, setMatrixAt(index, matrix) { calls.push([name, index, matrix]); },
    });
    const context = {
      npc, index: 3, elapsed: 0, hiddenInstanceMatrix: "hidden",
      npcFactionPennant: { pole: mesh("pole"), flag: mesh("flag") },
      getNPCFactionPennantWind: () => ({ vertical: 0, horizontal: 0, stretch: 1 }),
      setNPCPart(part) { calls.push(part.name); },
    };
    runInNewContext(`${factionCode}\n${pennantCode}`, context);
    assert.equal(calls.includes("pole"), visible);
    assert.equal(calls.includes("flag"), visible);
    if (!visible) assert.equal(calls.filter((entry) => Array.isArray(entry)).length, 2);
  }
});

test("faction appearance changes clear previous helmet instances", () => {
  const calls = [];
  const mesh = (name) => ({ setMatrixAt(index) { calls.push([name, index]); } });
  const armor = {
    helmet: mesh("helmet"), helmetRim: mesh("rim"), helmetSlit: mesh("slit"),
    noseGuard: mesh("nose"), cheekGuards: mesh("cheek"),
  };
  const clearCode = between("function clearNPCHelmetInstances(", "\nfunction clearNPCArmorInstances(");
  const context = { soldierArmor: [armor], hiddenInstanceMatrix: "hidden" };
  runInNewContext(`${clearCode}\nclearNPCHelmetInstances(3);`, context);
  assert.equal(calls.length, 6);
  assert.ok(calls.some(([name, index]) => name === "cheek" && index === 6));
  assert.ok(calls.some(([name, index]) => name === "cheek" && index === 7));
});
