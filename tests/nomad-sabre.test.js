import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as THREE from "three";
import { createDenseInstances } from "../src/render/dense-instances.js";
import { createNomadSabreBlade } from "../src/render/nomad-sabre.js";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("sabre blades curve toward the tip and use a compact shared instance mesh", () => {
  const blade = createNomadSabreBlade(2);
  const position = blade.geometry.getAttribute("position");
  let baseMaxX = -Infinity;
  let tipMaxX = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    if (position.getY(i) < 0.1) baseMaxX = Math.max(baseMaxX, position.getX(i));
    if (position.getY(i) > 0.8) tipMaxX = Math.max(tipMaxX, position.getX(i));
  }
  assert.ok(tipMaxX > baseMaxX + 0.08);
  assert.ok(blade.material.roughness >= 0.5);
  blade.count = 0;
  const dense = createDenseInstances(blade);
  const matrix = new THREE.Matrix4().makeTranslation(3, 2, 1);
  blade.setMatrixAt(0, matrix);
  blade.setMatrixAt(1, matrix);
  assert.equal(blade.count, 2);
  blade.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
  assert.equal(blade.count, 1);
  dense.resize(4);
  blade.setMatrixAt(3, matrix);
  assert.equal(blade.count, 2);
  blade.setMatrixAt(1, new THREE.Matrix4().makeScale(0, 0, 0));
  blade.setMatrixAt(3, new THREE.Matrix4().makeScale(0, 0, 0));
  assert.equal(blade.count, 0);
  blade.dispose();
  blade.geometry.dispose();
  blade.material.dispose();
  assert.throws(() => createNomadSabreBlade(0), RangeError);
});

test("nomad sabres follow the same held and guard poses as soldier swords", () => {
  const start = source.indexOf("    if (npc.weaponType === 0) {", source.indexOf("  const hasSheathedSidearm ="));
  const end = source.indexOf("    } else if (npc.weaponType === 1)", start);
  assert.ok(start >= 0 && end > start);
  const code = `${source.slice(start, end)}\n}`;
  const weapon = Object.fromEntries([
    "blade", "sabreBlade", "fuller", "edgeLeft", "edgeRight", "guard",
    "guardEndLeft", "guardEndRight", "grip", "gripWrap", "pommel",
  ].map((name) => [name, name]));
  for (const guarding of [false, true]) {
    const calls = [];
    const context = {
      npc: { weaponType: 0, nomadBandit: false }, weapon, weaponIndex: 2,
      walk: 0.3, swordSlashActive: true, swordWindup: 0.4, swordSweep: 0.3,
      combatMotion: 0.2, attackMotion: 0.1, swordSlashRotationY: 0.6,
      swordSlashTilt: 0.3, swordSlashHandX: 0.2, swordSlashHandY: 1.1,
      swordSlashHandZ: -0.5, guarding,
      SWORD_GUARD_POSE: { rotationZ: 0.4, handX: 0.1, handY: 1.2, handZ: -0.3 },
      setSoldierWeaponPart: (...args) => calls.push(args),
    };
    runInNewContext(code, context);
    const normal = calls.splice(0);
    context.npc.nomadBandit = true;
    runInNewContext(code, context);
    assert.equal(normal[0][0], "blade");
    assert.equal(calls[0][0], "sabreBlade");
    assert.deepEqual(calls[0].slice(1), normal[0].slice(1));
    assert.deepEqual(
      calls.slice(1),
      normal.filter((call) => !["blade", "fuller", "edgeLeft", "edgeRight"].includes(call[0])),
    );
  }
});

test("sheathed and dropped nomad sidearms select the curved blade", () => {
  const sheathedStart = source.indexOf("  if (hasSheathedSidearm) {");
  const sheathedEnd = source.indexOf("\n\n  if (\n    !npc.alive", sheathedStart);
  const droppedStart = source.indexOf("    for (const [part, x, y, z] of npc.nomadBandit ?", sheathedEnd);
  const droppedEnd = source.indexOf("\n  } else if (npc.weaponType === 1", droppedStart);
  assert.ok(sheathedStart >= 0 && sheathedEnd > sheathedStart && droppedEnd > droppedStart);
  const standard = [["straight", 0, 0, 0]];
  const sabre = [["curved", 0, 0, 0]];
  const selected = [];
  const part = { setMatrixAt: () => selected.push("dropped") };
  const context = {
    npc: { role: "bandit", weaponIndex: 1, nomadBandit: true },
    hasSheathedSidearm: true, soldierSwordPartOffsets: standard, nomadSabrePartOffsets: sabre,
    setSoldierWeaponPart: (name) => selected.push(name),
    npcPartTransform: { position: { set() {} }, rotation: { set() {} }, scale: { set() {} }, updateMatrix() {}, matrix: {} },
    npcInstanceMatrix: { multiplyMatrices() {} }, weaponRootTransform: { matrix: {} }, weaponIndex: 1,
  };
  runInNewContext(source.slice(sheathedStart, sheathedEnd), context);
  assert.deepEqual(selected, ["curved"]);
  context.nomadSabrePartOffsets = [[part, 0, 0, 0]];
  runInNewContext(source.slice(droppedStart, droppedEnd), context);
  assert.deepEqual(selected, ["curved", "dropped"]);
});

test("clearing an NPC weapon removes its sabre without affecting other slots", () => {
  const blade = createNomadSabreBlade(2);
  blade.count = 0;
  createDenseInstances(blade);
  const visible = new THREE.Matrix4().makeTranslation(3, 0, 0);
  blade.setMatrixAt(0, visible);
  blade.setMatrixAt(1, visible);
  const start = source.indexOf("function clearNPCWeaponInstances(");
  const end = source.indexOf("function hideNPCWeaponsForEating(", start);
  assert.ok(start >= 0 && end > start);
  runInNewContext(`${source.slice(start, end)}\nclearNPCWeaponInstances({ weaponIndex: 0 });`, {
    soldierWeaponParts: [[blade]],
    hiddenInstanceMatrix: new THREE.Matrix4().makeScale(0, 0, 0),
  });
  assert.equal(blade.count, 1);
  const matrix = new THREE.Matrix4();
  blade.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 3);
  blade.dispose();
  blade.geometry.dispose();
  blade.material.dispose();
});

test("page cleanup disposes the sabre assets but preserves them for back-forward cache", () => {
  const start = source.indexOf('window.addEventListener("pagehide"', source.indexOf("const npcInstances ="));
  const end = source.indexOf("const soldierInstances =", start);
  assert.ok(start >= 0 && end > start);
  const blade = createNomadSabreBlade(1);
  const disposals = [];
  blade.addEventListener("dispose", () => disposals.push("mesh"));
  blade.geometry.addEventListener("dispose", () => disposals.push("geometry"));
  blade.material.addEventListener("dispose", () => disposals.push("material"));
  const other = () => ({ geometry: { dispose() {} }, material: { dispose() {} } });
  let handler;
  const removed = [];
  const context = {
    window: { addEventListener(_type, callback) { handler = callback; } },
    scene: { remove: (object) => removed.push(object) },
    soldierWeapons: [{ sabreBlade: blade }],
    npcVillageHoeHandles: other(), npcVillageHoeBlades: other(),
    npcVillageWaterBuckets: other(), npcVillageWaterBucketHandles: other(),
    npcVillageCarriedSacks: other(), npcVillageSackAssets: { dispose() {} },
  };
  runInNewContext(source.slice(start, end), context);
  handler({ persisted: true });
  assert.equal(removed.length, 0);
  assert.deepEqual(disposals, []);
  handler({ persisted: false });
  assert.equal(removed[0], blade);
  assert.deepEqual(disposals, ["mesh", "geometry", "material"]);
});
