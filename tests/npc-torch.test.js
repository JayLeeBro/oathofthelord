import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { isNPCTorchCarrier, updateNPCTorch } from "../src/entities/npc-torch.js";

test("expeditions and ordinary soldiers use the same torch rules", () => {
  for (const npc of [
    { role: "soldier", factionExpedition: true },
    { role: "bandit", factionExpedition: true },
    { role: "soldier", homeCastleId: "fort" },
  ]) {
    Object.assign(npc, { alive: true, weaponType: 0, aiState: "patrol", torchDrawTimer: 0 });
    assert.equal(isNPCTorchCarrier(npc, false), true);
    updateNPCTorch(npc, 0.21, 0.8, false);
    assert.equal(npc.torchDrawTimer, 0.21);
    updateNPCTorch(npc, 0.21, 0.8, false);
    assert.equal(npc.torchDrawTimer, 0.42);
    updateNPCTorch(npc, 0.42, 0, false);
    assert.equal(npc.torchDrawTimer, 0);
  }
  assert.equal(isNPCTorchCarrier({ role: "civilian", factionExpedition: true }, false), false);
  assert.equal(isNPCTorchCarrier({ role: "bandit" }, false), false);
});

test("the recruitment officer never carries a torch, including after a handoff", () => {
  const npc = {
    role: "soldier", profession: "recruiter", alive: true,
    weaponType: 0, aiState: "recruitment-desk", torchDrawTimer: 0.42,
  };
  assert.equal(isNPCTorchCarrier(npc, true), false);
  updateNPCTorch(npc, 0.01, 1, true);
  assert.equal(npc.torchDrawTimer, 0);
  npc.aiState = "engage";
  updateNPCTorch(npc, 1, 1, true);
  assert.equal(npc.torchDrawTimer, 0);
});

test("seated soldiers put their torch away while approaching soldiers keep it", () => {
  const npc = {
    role: "soldier", homeCastleId: "central", alive: true, weaponType: 0,
    aiState: "soldier-eat", taskPhase: "travel", torchDrawTimer: 0,
  };
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0.42);

  npc.taskPhase = "act";
  updateNPCTorch(npc, 0.01, 1, false);
  assert.equal(npc.torchDrawTimer, 0);

  npc.aiState = "patrol";
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0.42);
});

test("ranged and gate duties put the torch away without changing melee behavior", () => {
  const npc = {
    role: "soldier", factionExpedition: true, alive: true, weaponType: 2,
    aiState: "engage", torchDrawTimer: 0.42,
  };
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0);
  npc.weaponType = 0;
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0.42);
  npc.aiState = "open-gate";
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0);
  npc.aiState = "patrol";
  npc.alive = false;
  updateNPCTorch(npc, 0.42, 1, false);
  assert.equal(npc.torchDrawTimer, 0);
});

test("ranged expeditions carry torches while traveling, but not during combat", () => {
  for (const weaponType of [2, 3]) {
    const npc = {
      role: "soldier", factionExpedition: true, sourceCastleId: "outer",
      alive: true, weaponType, torchDrawTimer: 0,
    };
    for (const aiState of ["depart-castle", "approach", "assault"]) {
      npc.aiState = aiState;
      updateNPCTorch(npc, 0.42, 1, false);
      assert.equal(npc.torchDrawTimer, 0.42, aiState);
    }
    npc.aiState = "engage";
    updateNPCTorch(npc, 0.42, 1, false);
    assert.equal(npc.torchDrawTimer, 0);
    npc.aiState = "gate-guard";
    updateNPCTorch(npc, 0.42, 1, false);
    assert.equal(npc.torchDrawTimer, 0);
    npc.aiState = "approach";
    updateNPCTorch(npc, 0.42, 1, false);
    assert.equal(npc.torchDrawTimer, 0.42);
    updateNPCTorch(npc, 0.42, 0, false);
    assert.equal(npc.torchDrawTimer, 0);
  }
  const nonExpedition = {
    role: "soldier", homeCastleId: "outer", alive: true,
    weaponType: 3, aiState: "approach", torchDrawTimer: 0,
  };
  updateNPCTorch(nonExpedition, 0.42, 1, false);
  assert.equal(nonExpedition.torchDrawTimer, 0);
});

test("active NPC torch lights follow movement steadily and release offscreen NPCs", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("function updateSoldierTorchLight(");
  const end = source.indexOf("function updatePlayerTorchLight(", start);
  const soldier = {
    role: "soldier", homeCastleId: "central", alive: true, renderActive: true,
    x: 1, groundY: 0, z: 2, heading: 0, torchDrawTimer: 0.42,
  };
  const light = {
    userData: { npcIndex: 0 },
    position: { set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
  };
  const playerLight = { userData: { npcIndex: 2147483647 }, intensity: 5 };
  const context = {
    soldierTorchLights: [light, playerLight],
    npcCrowd: [soldier],
    PLAYER_COMBATANT_INDEX: 2147483647,
    nightStrength: 1,
    isNPCTorchCarrier,
    isCastleDefender: () => false,
    THREE: { MathUtils: {
      clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
      lerp: (a, b, t) => a + (b - a) * t,
      smoothstep(value, min, max) {
        const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
        return t * t * (3 - 2 * t);
      },
    } },
  };
  runInNewContext(`${source.slice(start, end)}\nthis.refresh = updateActiveSoldierTorchLights;`, context);
  context.refresh();
  assert.equal(light.intensity, 4.6);
  const previousX = light.position.x;
  soldier.x += 3;
  context.refresh();
  assert.equal(light.position.x, previousX + 3);
  assert.equal(light.intensity, 4.6);
  soldier.renderActive = false;
  context.refresh();
  assert.equal(light.intensity, 0);
  assert.equal(light.userData.npcIndex, -1);
  assert.equal(playerLight.intensity, 5);
});

test("NPC torch flames animate without changing their light", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("  if (holdingTorch) {\n", source.indexOf("function updateNPCInstances("));
  const end = source.indexOf("\n  } else {", start);
  assert.ok(start >= 0 && end > start);
  const flame = {};
  const light = { intensity: 4.6 };
  const context = {
    holdingTorch: true,
    torchDrawProgress: 1,
    elapsed: 0,
    npc: { phase: 0 },
    npcTorchFlames: flame,
    npcTorchHandles: {},
    index: 0,
    light,
    THREE: { MathUtils: {
      lerp: (a, b, t) => a + (b - a) * t,
      smoothstep: (value, min, max) => Math.max(0, Math.min(1, (value - min) / (max - min))),
    } },
    setNPCPart(part, _index, _x, _y, _z, _rotation, scale) {
      if (part === flame) flame.scale = scale;
    },
  };
  runInNewContext(`this.render = function() { ${source.slice(start, end)}\n} };`, context);
  context.render();
  const firstScale = flame.scale;
  context.elapsed = 0.1;
  context.render();
  assert.notEqual(flame.scale, firstScale);
  assert.equal(light.intensity, 4.6);
});
