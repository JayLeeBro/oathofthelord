import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");
const start = source.indexOf("function applyNPCSeparation(");
const end = source.indexOf("\n}\n", start);
const applyNPCSeparation = source.slice(start, end + 2);

function createHarness(npcs) {
  const context = {
    npcCollisionRadius: 0.4,
    npcCollisionHeight: 1.8,
    npcSeparationDistance: 0.36,
    npcCollisionCellSize: 1.5,
    npcCollisionGrid: { get: () => npcs },
    terrainSystem: { getSlopeAngle: () => 0 },
    isOnOutlyingCastleRamp: () => false,
    isRecruitmentOfficerSeated: () => false,
    isCastleAttacker: (npc) => npc.centralAttacker === true,
    isCastleDefender: (npc) => npc.centralDefender === true,
    getNPCFaction: (npc) => npc.faction,
    canNPCMoveTo: () => true,
    clampCitizenInteriorMovement: () => {},
    updateNPCCollisionGridPosition: () => {},
  };
  return runInNewContext(
    `${applyNPCSeparation}\napplyNPCSeparation;`,
    context,
  );
}

function soldier(faction, centralStatus = {}) {
  return {
    alive: true,
    role: "soldier",
    faction,
    x: 0,
    z: 0,
    groundY: 0,
    scale: 1,
    index: 1,
    ...centralStatus,
  };
}

test("central soldiers from different factions do not push each other", () => {
  const defender = soldier("lord", { centralDefender: true });
  const attacker = soldier("bandit", { centralAttacker: true, x: 0.1 });
  const separate = createHarness([defender, attacker]);

  separate(defender, 1);
  separate(attacker, 1);

  assert.equal(defender.x, 0);
  assert.equal(defender.z, 0);
  assert.equal(attacker.x, 0.1);
  assert.equal(attacker.z, 0);
});

test("same-faction and non-central soldiers retain separation behavior", () => {
  const first = soldier("lord", { centralDefender: true });
  const second = soldier("lord", { centralDefender: true, x: 0.1 });
  const separateSameFaction = createHarness([first, second]);
  separateSameFaction(first, 1);
  assert.notEqual(first.x, 0);

  const outsideFirst = soldier("lord");
  const outsideSecond = soldier("bandit", { x: 0.1 });
  const separateOutside = createHarness([outsideFirst, outsideSecond]);
  separateOutside(outsideFirst, 1);
  assert.notEqual(outsideFirst.x, 0);
});
