import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createNomadBanditProfile } from "../src/entities/nomad-bandit.js";
import { getNomadRiderHeightOffset, isNomadProjectileSnapshotCurrent } from "../src/entities/nomad-rider-height.js";
import { runtimeTuning } from "../src/config/runtime-tuning.js";
import { getNPCMovementState, getNPCTravelSpeed } from "../src/core/npc-movement-speed.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "../src/core/horse-movement-speed.js";

function values(...samples) {
  return () => samples.shift();
}

test("bandits cannot push civilians while mounted or on foot", () => {
  const mainLoop = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const start = mainLoop.indexOf("function pushNPCsBlockingMove(");
  const end = mainLoop.indexOf("\nfunction getNPCMovementSpeed(", start);
  assert.ok(start >= 0 && end > start);
  const civilian = {
    alive: true, role: "civilian", x: 0.5, z: 0, groundY: 0, scale: 1,
    navPath: [], navRetryTimer: 0,
  };
  const context = {
    npcCollisionRadius: 0.4, npcCollisionHeight: 1.8,
    HORSE_COLLISION_RADIUS: 0.55, HORSE_RIDER_COLLISION_HEIGHT: 3.1,
    npcCollisionGrid: {
      forEachNearby(_x, _z, _radius, callback) { callback(civilian); },
    },
    getNPCGroundHeightAt: () => 0,
    isRecruitmentOfficerSeated: () => false,
    canNPCMoveTo: () => true,
    updateNPCCollisionGridPosition() {},
  };
  runInNewContext(
    `${mainLoop.slice(start, end)}\nthis.push = pushNPCsBlockingMove;`,
    context,
  );

  for (const banditState of [
    { nomadBandit: true, mount: { phase: "mounted" } },
    { nomadBandit: true, mount: { phase: "dead" } },
    { nomadBandit: false },
  ]) {
    civilian.x = 0.5;
    const nomad = {
      alive: true, role: "bandit",
      x: 0, z: 0, groundY: 0, scale: 1, ...banditState,
    };
    assert.equal(context.push(nomad, 0.2, 0, 1, 0), false);
    assert.equal(civilian.x, 0.5);
  }

  civilian.x = 0.5;
  const ordinarySoldier = {
    alive: true, role: "soldier",
    x: 0, z: 0, groundY: 0, scale: 1,
  };
  assert.equal(context.push(ordinarySoldier, 0.2, 0, 1, 0), true);
  assert.notEqual(civilian.x, 0.5);
});

test("bandits do not displace civilians through crowd separation", () => {
  const mainLoop = readFileSync(
    new URL("../src/core/main-loop.js", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const start = mainLoop.indexOf("function applyNPCSeparation(");
  const end = mainLoop.indexOf("\nfunction resetNPCStuckTracking(", start);
  assert.ok(start >= 0 && end > start);
  const civilian = {
    alive: true, role: "civilian", x: 0, z: 0, groundY: 0,
    scale: 1, index: 2,
  };
  const bandit = {
    alive: true, role: "bandit", x: 0.1, z: 0, groundY: 0,
    scale: 1, index: 1,
  };
  const context = {
    npcCollisionRadius: 0.4, npcCollisionHeight: 1.8,
    npcSeparationDistance: 0.36, npcCollisionCellSize: 1.5,
    npcCollisionGrid: { get: () => [civilian, bandit] },
    terrainSystem: { getSlopeAngle: () => 0 },
    isOnOutlyingCastleRamp: () => false,
    isRecruitmentOfficerSeated: () => false,
    isCastleAttacker: () => false,
    isCastleDefender: () => false,
    getNPCFaction: (npc) => npc.faction,
    canNPCMoveTo: () => true,
    clampCitizenInteriorMovement: () => {},
    updateNPCCollisionGridPosition: () => {},
  };
  runInNewContext(
    `${mainLoop.slice(start, end)}\nthis.separate = applyNPCSeparation;`,
    context,
  );

  context.separate(civilian, 1);
  assert.equal(civilian.x, 0);
  assert.equal(civilian.z, 0);
});

test("mounted nomads match the lord horse in visible and offscreen movement", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function getNPCMovementSpeed(");
  const end = source.indexOf("\nfunction ", source.indexOf("\nfunction ", start + 1) + 1);
  assert.ok(start >= 0 && end > start);
  const context = {
    getNPCTravelSpeed,
    npcMovementSpeedMultiplier: runtimeTuning.npcMovementSpeedMultiplier,
  };
  runInNewContext(`${source.slice(start, end)}\nthis.visible = getNPCMovementSpeed; this.offscreen = getNPCOffscreenMovementSpeed;`, context);
  const nomad = {
    role: "bandit", nomadBandit: true, mount: { phase: "mounted" },
    speed: 0.9, aiState: "patrol",
  };
  for (const [aiState, fast] of [["patrol", false], ["approach", false], ["engage", false]]) {
    nomad.aiState = aiState;
    const expected = getHorseRidingSpeed(PLAYER_RUN_SPEED, fast);
    assert.equal(context.visible(nomad), expected);
    assert.equal(getNPCTravelSpeed(nomad, context.offscreen(nomad)), expected);
  }
  nomad.mount.phase = "dead";
  assert.equal(context.visible(nomad), 0.9 * runtimeTuning.npcMovementSpeedMultiplier * 2.625);
  assert.equal(getNPCTravelSpeed(nomad, context.offscreen(nomad)), context.visible(nomad));
  nomad.nomadBandit = false;
  nomad.mount.phase = "mounted";
  assert.equal(context.visible(nomad), 0.9 * runtimeTuning.npcMovementSpeedMultiplier * 2.625);
});

test("mounted nomads pursue enemies at normal horse speed for every weapon and orbit state", () => {
  const npc = {
    role: "bandit", nomadBandit: true, mount: { phase: "mounted" },
    aiState: "engage", weaponType: 0, nomadOrbitActive: false,
  };
  for (const weaponType of [0, 1, 3]) {
    npc.weaponType = weaponType;
    for (const nomadOrbitActive of [false, true]) {
      npc.nomadOrbitActive = nomadOrbitActive;
      assert.equal(getNPCMovementState(npc), "walk");
      assert.equal(getNPCTravelSpeed(npc, 1), getHorseRidingSpeed(PLAYER_RUN_SPEED, false));
    }
  }
  npc.mount.phase = "dead";
  assert.equal(getNPCMovementState(npc), "run");
});

test("nomadic bandits use only sabres, spears or bows with light or no armor", () => {
  for (const [sample, weapon] of [[0, 0], [1 / 3, 1], [2 / 3, 3], [0.999, 3]]) {
    for (const [armor, expected] of [[0, -1], [0.5, 0]]) {
      const npc = createNomadBanditProfile(values(sample, armor, 0));
      assert.equal(npc.faction, "nomad-bandit");
      assert.equal(npc.weaponType, weapon);
      assert.equal(npc.primaryWeaponType, weapon);
      assert.equal(npc.soldierType, expected);
      assert.equal(npc.helmetType, -1);
      assert.equal(npc.carriesShield, weapon === 1);
      assert.equal(npc.mount.phase, "mounted");
      assert.equal(npc.mount.health, 100);
    }
  }
  assert.equal(createNomadBanditProfile(values(0.5, 0, 0.5)).carriesShield, false);
  assert.throws(() => createNomadBanditProfile(() => 1), RangeError);
});

test("stale worker shots are rejected after either nomad mount changes", () => {
  const attacker = { nomadBandit: true, mount: { revision: 1 } };
  const target = { nomadBandit: true, mount: { revision: 3 } };
  const action = { actorMountRevision: 1, targetMountRevision: 3 };
  assert.equal(isNomadProjectileSnapshotCurrent(action, attacker, target), true);
  attacker.mount.revision += 1;
  assert.equal(isNomadProjectileSnapshotCurrent(action, attacker, target), false);
  attacker.mount.revision -= 1;
  target.mount.revision += 1;
  assert.equal(isNomadProjectileSnapshotCurrent(action, attacker, target), false);
  assert.equal(isNomadProjectileSnapshotCurrent({}, {}, {}), true);
});

test("main-thread offscreen snapshot includes nomad identity and the mount", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function getNPCOffscreenState(");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start);
  const npc = {
    ...createNomadBanditProfile(values(0.9, 0.6)),
    index: 4, x: 2, z: 3, groundY: 0, fireSeatIndex: -1,
  };
  const context = {
    npc, fireSeatPoints: [], outlyingCastlesById: new Map(),
    getNPCVillageReturn: () => null,
    getNPCRefugeGate: () => null,
    getNPCRefugeCastleId: () => null,
    getNPCOffscreenMovementSpeed: () => 1,
    getNPCFaction: (unit) => unit.faction,
    getOffscreenRecruitRockAssignment: () => null,
    getInsideOutlyingCastleIds: () => [],
    isPhysicallyInsideCity: () => false,
    isExpeditionSourceGateOpen: () => false,
    getCentralPostCombatSiegeTarget: () => null,
    gateDestroyed: false, gateTargetOpenAmount: 0, gateOpenAmount: 0,
    nightStrength: 0, wallTopY: 7, wallEdge: 30, wallThickness: 2,
    gateFaceZ: -30, gateDoorInset: 1, gateLeafWidth: 3, castleOwner: "lord",
  };
  const snapshot = runInNewContext(`${source.slice(start, end)}\ngetNPCOffscreenState(npc);`, context);
  const cloned = structuredClone(snapshot);
  assert.equal(cloned.nomadBandit, true);
  assert.equal(cloned.faction, "nomad-bandit");
  assert.equal(cloned.weaponType, 3);
  assert.equal(cloned.mount.phase, "mounted");
  assert.equal(cloned.mount.health, 100);
});

test("clearing nomad visuals also hides their shared cap and mounted horse", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function clearNPCVisualInstances(");
  const end = source.indexOf("\nconst maximumSceneCorpses", start);
  assert.ok(start >= 0 && end > start);
  const hiddenSlots = [];
  const hiddenHorses = [];
  const context = {
    nomadHeadwearInstances: { hide: (slot) => hiddenSlots.push(slot) },
    nomadHorseInstances: { hide: (slot) => hiddenHorses.push(slot) },
    hiddenInstanceMatrix: {},
    soldierShields: {},
    clearNPCArmorInstances() {},
    clearNPCWeaponInstances() {},
  };
  for (const name of [
    "npcBodies", "npcNecks", "npcHeads", "npcNoses", "npcMouths",
    "npcCitizenHairCaps", "npcCitizenLongHair", "npcCitizenBangs",
    "npcCitizenBeards", "npcCitizenSkirts", "npcArtisanHammerHandles",
    "npcArtisanHammerHeads", "soldierFood", "soldierFoodBone",
    "npcTorchHandles", "npcTorchFlames", "npcEyes", "npcPupils",
    "npcArms", "npcHands", "npcLegs", "npcBoots", "npcCitizenHairSides",
  ]) context[name] = { setMatrixAt() {} };
  context.npcFactionPennant = {
    pole: { setMatrixAt() {} },
    flag: { setMatrixAt() {} },
  };
  runInNewContext(`${source.slice(start, end)}\nthis.clear = clearNPCVisualInstances;`, context);
  const nomad = { index: 4, nomadBandit: true, nomadHorseVisible: true };
  context.clear(nomad);
  context.clear({ index: 5, nomadBandit: false });
  assert.deepEqual(hiddenSlots, [4]);
  assert.deepEqual(hiddenHorses, [4]);
  assert.equal(nomad.nomadHorseVisible, false);
});

test("visible mounted nomads update their horse and hide it when unmounted", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function updateNPCInstances(");
  const end = source.indexOf("  const guarding =", start);
  assert.ok(start >= 0 && end > start);
  const poses = [];
  const hidden = [];
  const context = {
    elapsed: 3,
    nomadHorseInstances: {
      setPose: (...args) => poses.push(args),
      hide: (slot) => hidden.push(slot),
    },
  };
  runInNewContext(`${source.slice(start, end)}\nreturn { mountedNomad, walk };\n}\nthis.update = updateNPCInstances;`, context);
  const npc = {
    index: 4, x: 2, z: 3, groundY: 1, heading: 0.7,
    renderActive: true, alive: true, moving: true, movementState: "run",
    nomadBandit: true, mount: { phase: "mounted" }, nomadHorseVisible: false,
  };
  const result = context.update(4, npc, 0, 0.8);
  assert.equal(result.mountedNomad, true);
  assert.equal(result.walk, 0);
  assert.deepEqual(poses[0], [4, 2, 1, 3, 0.7, 3, true, true, false]);
  assert.equal(npc.nomadHorseVisible, true);
  npc.mount.phase = "dead";
  context.update(4, npc, 0, 0.8);
  context.update(4, npc, 0, 0.8);
  assert.deepEqual(hidden, [4]);
  assert.equal(npc.nomadHorseVisible, false);
});

test("mounted rider hips match the lord's saddle height and legs straddle the horse", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("  npcRootTransform.position.set(", source.indexOf("function updateNPCInstances("));
  const end = source.indexOf("  npcRootTransform.rotation.set(", start);
  const legStart = source.indexOf("    if (mountedNomad) {\n      setNPCPartBetween(\n        npcLegs", end);
  const legEnd = source.indexOf("    } else if (sittingByFire || sittingAtRecruitmentDesk)", legStart);
  assert.ok(start >= 0 && end > start && legStart > end && legEnd > legStart);
  const position = [];
  const legs = [];
  const context = {
    npc: { x: 2, z: 3, groundY: 4, heading: 0, scale: 0.9, alive: true, nomadBandit: true, mount: { phase: "mounted" } },
    getNomadRiderHeightOffset,
    npcRootTransform: { position: { set: (...args) => position.push(args) } },
    lungeDistance: 0, bob: 0, mountedNomad: true,
    HORSE_RIDER_HEIGHT: 1, lordHeightScale: 0.92,
    sittingAtRecruitmentDesk: false, sittingByFire: false, campFireside: false,
    campSeat: null, taskActive: false,
    nomadMountedLegSpread: Math.sin(0.55) * 0.52,
    nomadMountedLegDrop: Math.cos(0.55) * Math.cos(0.6) * 0.52,
    nomadMountedLegForward: Math.cos(0.55) * Math.sin(0.6) * 0.52,
    hipY: 0.58, pairIndex: 0, npcLegs: {}, npcBoots: {},
    setNPCPartBetween: (...args) => legs.push(args),
    setNPCPart() {},
  };
  runInNewContext(source.slice(start, end), context);
  assert.ok(Math.abs(position[0][1] + context.npc.scale * 0.58 - (4 + 1 + 0.97 * runtimeTuning.lordHeightScale)) < 1e-10);
  const legPose = `${source.slice(legStart, legEnd)}\n}`;
  context.side = -1;
  runInNewContext(legPose, context);
  context.side = 1;
  runInNewContext(legPose, context);
  assert.ok(legs[0][5] < -0.3);
  assert.ok(legs[1][5] > 0.3);
  assert.equal(legs[0][6], legs[1][6]);
  assert.equal(legs[0][7], legs[1][7]);
});
