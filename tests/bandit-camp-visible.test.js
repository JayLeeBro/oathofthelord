import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { isRangedSoldier } from "../src/entities/npc-ranged-recovery.js";
import { canQueueNPCThought, chooseBanditCampThought, queueNPCThought } from "../src/entities/npc-thought.js";
import { updateBanditVillageRaidGoal } from "../src/entities/bandit-village-raid.js";
import { hasRangedShieldGuard } from "../src/entities/combat-guard.js";

const source = readFileSync(
  new URL("../src/core/main-loop.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");

function extract(name, nextName) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start);
  return source.slice(start, end);
}

function campNPC() {
  return {
    alive: true, renderActive: true, banditCampId: 0, banditCampMode: "camp",
    x: 10, z: 20, campTaskPhase: "travel", campGoalX: 15, campGoalZ: 20,
    goalX: 15, goalZ: 20, campCombatScanTimer: 0, targetIndex: -1,
    attackTargetIndex: -1, attackResolved: true, attackTimer: 0,
    thoughtTimer: 0, interactionThoughtTimer: 0, healthBarTimer: 0,
    retaliationTimer: 0, hunger: 100, navPath: [], navPathPending: false,
    navPathRequestId: -1, navRetryTimer: 0,
  };
}

function visibleBrain(npc, overrides = {}) {
  const context = {
    npc, gameStarted: true, elapsed: 0, canQueueNPCThought, chooseBanditCampThought,
    setNPCThought: (actor, thought, duration) => queueNPCThought(actor, thought, duration, 0),
    getNPCCombatTarget: () => null,
    canNPCFightTarget: () => true,
    findVisibleArmedEnemy: () => null,
    updateBanditVillageRaidGoal,
    villageWorkPoints: [{ x: -12, z: -160 }, { x: 12, z: -190 }],
    updateBanditCampRoutine: () => false,
    engageNPC() {},
    moveNPCTo() {},
    ...overrides,
  };
  runInNewContext(
    `${extract("updateNPCBrain", "drawThoughtBubbles")}\nthis.update = updateNPCBrain;`,
    context,
  );
  return context;
}

test("visible camp bandits express their current activity and combat thoughts", () => {
  const npc = campNPC();
  npc.campActivity = "eat";
  npc.campTaskPhase = "act";
  const context = visibleBrain(npc);
  context.update(npc, 0.1);
  assert.equal(npc.thought, chooseBanditCampThought(npc));
  assert.match(npc.thought, /吃/);
  npc.thoughtTimer = 0;
  context.findVisibleArmedEnemy = () => ({ index: 2, alive: true });
  npc.campCombatScanTimer = 0;
  context.update(npc, 0.1);
  assert.match(npc.thought, /敵人/);
});

test("bandit camp visuals hide beyond the configured view distance without removing camps", () => {
  const start = source.indexOf("function updateVegetationVisibility(");
  const end = source.indexOf("\nfunction ", start + 1);
  assert.ok(start >= 0 && end > start);
  const nearCamp = {
    root: { visible: false },
    bounds: { distanceToPoint: () => 99 },
  };
  const farCamp = {
    root: { visible: true },
    bounds: { distanceToPoint: () => 101 },
  };
  const context = {
    npcViewDistance: 100,
    treeGroups: [],
    banditCamps: [nearCamp, farCamp],
    player: { position: { x: 0, y: 1.6, z: 0 } },
    grassViewUniforms: {
      position: { value: { set() {} } },
      distance: { value: 0 },
    },
  };
  runInNewContext(`${source.slice(start, end)}\nupdateVegetationVisibility();`, context);
  assert.equal(nearCamp.root.visible, true);
  assert.equal(farCamp.root.visible, false);
  assert.equal(context.banditCamps.length, 2);
});

test("returning camp bandits attack a visible citizen", () => {
  const npc = campNPC();
  npc.banditCampMode = "return";
  npc.campX = 0;
  npc.campZ = 0;
  const citizen = { index: 2, role: "civilian", alive: true };
  let attacked = null;
  const context = visibleBrain(npc, {
    findVisibleArmedEnemy: () => citizen,
    engageNPC: (_actor, target) => { attacked = target; },
  });
  context.update(npc, 0.1);
  assert.equal(attacked, citizen);
  assert.equal(npc.targetIndex, citizen.index);
  assert.equal(npc.aiState, "engage");
});

test("mounted nomad invasion archer retains a blocked enemy during combat scans", () => {
  const npc = campNPC();
  Object.assign(npc, {
    banditCampId: null, nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
    nomadBandit: true, mount: { phase: "mounted" }, weaponType: 3,
    targetIndex: 2, combatActive: true,
  });
  const target = { index: 2, x: 10, z: 30, alive: true };
  let engaged = null;
  const context = visibleBrain(npc, {
    getNPCCombatTarget: () => target,
    areArmedEnemies: () => true,
    getNPCAttackRange: () => 40,
    engageNPC: (_npc, enemy) => { engaged = enemy; },
  });
  context.update(npc, 0.1);
  assert.equal(engaged, target);
  assert.equal(npc.targetIndex, target.index);
  target.x = 100;
  engaged = null;
  npc.campCombatScanTimer = 0;
  context.update(npc, 0.1);
  assert.equal(engaged, null);
  assert.equal(npc.targetIndex, -1);
});

test("visible raiders wander in the village and resume attacking detected citizens", () => {
  const npc = campNPC();
  Object.assign(npc, {
    index: 0, banditCampMode: "village-raid", x: 0, z: -175,
    campRaidVillageX: 0, campRaidVillageZ: -175,
  });
  const moves = [];
  let attacked = null;
  const context = visibleBrain(npc, {
    moveNPCTo: (_npc, x, z) => moves.push([x, z]),
    engageNPC: (_npc, target) => { attacked = target; },
  });
  context.update(npc, 0.1);
  assert.deepEqual(moves[0], [0, -160]);
  assert.equal(npc.banditCampMode, "village-raid");
  const citizen = { index: 2, role: "civilian", alive: true };
  context.findVisibleArmedEnemy = () => citizen;
  npc.campCombatScanTimer = 0;
  context.update(npc, 0.1);
  assert.equal(attacked, citizen);
  assert.equal(npc.aiState, "engage");
});

test("camp bandits abandon targets that leave their visible combat range", () => {
  const npc = campNPC();
  Object.assign(npc, {
    targetIndex: 2, attackTargetIndex: 2, attackResolved: false, attackTimer: 0.3,
    navPath: [{ x: 50, z: 20 }], navPathPending: true, navPathRequestId: 7,
  });
  let routineUpdates = 0;
  const context = visibleBrain(npc, {
    getNPCCombatTarget: () => ({ index: 2, alive: true }),
    updateBanditCampRoutine: () => { routineUpdates += 1; return false; },
  });
  context.update(npc, 0.1);
  assert.equal(npc.targetIndex, -1);
  assert.equal(npc.attackTargetIndex, -1);
  assert.equal(npc.attackResolved, true);
  assert.equal(npc.attackTimer, 0);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navPathRequestId, -1);
  assert.equal(routineUpdates, 1);
});

test("a new camp goal invalidates an outstanding path even if goals are close", () => {
  const npc = campNPC();
  Object.assign(npc, {
    navPath: [{ x: 14, z: 20 }], navPathPending: true, navPathRequestId: 9,
    navTargetX: 14, navTargetZ: 20,
  });
  let movementCalls = 0;
  const context = visibleBrain(npc, {
    updateBanditCampRoutine: (actor) => {
      actor.goalX = 15;
      actor.goalZ = 20;
      return true;
    },
    moveNPCTo: () => { movementCalls += 1; },
  });
  context.update(npc, 0.1);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navPathRequestId, -1);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navTargetX, 15);
  assert.equal(movementCalls, 1);
});

test("camp bandits move outside the central castle without being clamped or teleported", () => {
  for (const id of [0, 3]) {
    const npc = {
      ...campNPC(), banditCampId: id, x: -360, z: 568, groundY: -16,
      index: 1, scale: 1, heading: 0, role: "bandit", profession: "citizen",
      aiState: "camp-patrol", weaponType: 0, targetIndex: -1,
      navTargetX: -370, navTargetZ: 568, navBlockedTimer: 0,
    };
    const context = {
      npc, Math,
      clampCitizenInteriorMovement() {},
      THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
      npcCollisionRadius: 0.3, npcObstaclePadding: 0.1,
      cityInteriorLimit: 60, worldHalfExtent: 1000, npcLimit: 71.5,
      getNPCMovementState: () => "walk", roadStep: {},
      npcCommutesOutsideCity: () => false,
      overlapsStairArea: () => false, shouldCombatantAttackGate: () => false,
      updateNPCStuckDetour: () => false, isCastleAttacker: () => false,
      isBanditCampTravel: () => false,
      isGroundPatrol: () => false, roadWaypoint: () => false,
      isNPCNavigationStepWalkable: () => true,
      getSmoothedNavigationDestination: (_npc, point) => point,
      getNPCSlopeAdjustedDestination: (_npc, point) => point,
      getNPCMovementSpeed: () => 1,
      getNPCGroundHeightAt: () => -16, isOnOutlyingCastleRamp: () => false,
      getNPCProximityAvoidance: () => null, canNPCMoveTo: () => true,
      updateNPCCollisionGridPosition() {}, updateNPCStuckDetection() {},
    };
    runInNewContext(
      `${extract("moveNPCTo", "moveNPCAwayFrom")}\nmoveNPCTo(npc, -370, 568, 0.5);`,
      context,
    );
    assert.ok(npc.x < -360 && npc.x >= -360.5);
    assert.equal(npc.z, 568);
    assert.equal(npc.moving, true);
  }
});

test("visible raid and return paths request bounded segments without changing the order target", () => {
  for (const [mode, state] of [["village-raid", "village-raid"], ["return", "camp-return"]]) {
    const jobs = [];
    const context = {
      npcPathWorker: { postMessage: (message) => jobs.push(message) },
      npcNavigationPendingCount: 0,
      npcNavigationWorkerLimit: 4,
      npcNavigationRequestId: 0,
      createNPCNavigationJob: (_npc, x, z) => ({ goalX: x, goalZ: z }),
    };
    runInNewContext(
      `${extract("isBanditCampTravel", "canNPCMoveTo")}\nthis.find = findNPCPath;`,
      context,
    );
    const npc = {
      banditCampId: 0, banditCampMode: mode, aiState: state,
      x: 0, z: 0, navPathPending: false,
    };
    context.find(npc, 120, 0);
    assert.equal(jobs[0].job.goalX, 36);
    assert.equal(jobs[0].job.goalZ, 0);
    assert.equal(npc.pendingNavTargetX, 120);
    assert.equal(npc.pendingNavTargetZ, 0);
    npc.navPathPending = false;
    context.find(npc, 40, 0);
    assert.equal(jobs[1].job.goalX, 40);
    npc.navPathPending = false;
    npc.aiState = "engage";
    context.find(npc, 120, 0);
    assert.equal(jobs[2].job.goalX, 120);
  }
});

test("visible raiders only probe the nearby portion of a distant unobstructed route", () => {
  const npc = {
    ...campNPC(), banditCampMode: "village-raid", aiState: "village-raid",
    x: 0, z: 0, index: 1, scale: 1, heading: 0, role: "bandit", profession: "citizen",
    weaponType: 0, navTargetX: 120, navTargetZ: 0, navBlockedTimer: 0,
  };
  const probes = [];
  const context = {
    npc, Math,
    THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } },
    npcCollisionRadius: 0.3, npcObstaclePadding: 0.1,
    cityInteriorLimit: 60, worldHalfExtent: 1000, npcLimit: 71.5,
    getNPCMovementState: () => "walk", roadStep: {},
    npcCommutesOutsideCity: () => false,
    overlapsStairArea: () => false, shouldCombatantAttackGate: () => false,
    updateNPCStuckDetour: () => false, isCastleAttacker: () => false,
    isBanditCampTravel: () => true,
    isGroundPatrol: () => false, roadWaypoint: () => false,
    isNPCNavigationStepWalkable: (_npc, x, z, endX, endZ) => {
      probes.push(Math.hypot(endX - x, endZ - z));
      return true;
    },
    getSmoothedNavigationDestination: (_npc, point) => point,
    getNPCSlopeAdjustedDestination: (_npc, point) => point,
    getNPCMovementSpeed: () => 1,
    getNPCGroundHeightAt: () => 0, isOnOutlyingCastleRamp: () => false,
    getNPCProximityAvoidance: () => null, canNPCMoveTo: () => true,
    clampCitizenInteriorMovement() {},
    updateNPCCollisionGridPosition() {}, updateNPCStuckDetection() {},
  };
  runInNewContext(
    `${extract("moveNPCTo", "moveNPCAwayFrom")}\nmoveNPCTo(npc, 120, 0, 0.5);`,
    context,
  );
  assert.equal(probes[0], 6);
  assert.equal(npc.x, 0.5);
  assert.equal(npc.moving, true);
});

test("waking during a camp activity does not trigger stuck recovery", () => {
  const npc = campNPC();
  Object.assign(npc, {
    campTaskPhase: "act", handoffRecoveryActive: true, handoffRecoveryTimer: 2.9,
    moving: false, combatActive: false,
  });
  const context = { npc };
  runInNewContext(
    `${extract("updateHandoffRecovery", "pushNPCsFromPlayer")}\nthis.update = updateHandoffRecovery;`,
    context,
  );
  context.update(npc, 0.2);
  assert.equal(npc.handoffRecoveryActive, false);
  assert.equal(npc.handoffRecoveryTimer, 0);
  assert.equal(npc.x, 10);
  assert.equal(npc.z, 20);
});

test("stuck recovery preserves the camp destination when waking in transit", () => {
  const npc = campNPC();
  Object.assign(npc, {
    handoffRecoveryActive: true, handoffRecoveryTimer: 2.9,
    handoffRecoveryX: 10, handoffRecoveryZ: 20, moving: false,
    combatActive: false, factionExpedition: false,
  });
  let destination;
  const context = {
    npc, arrowProjectileSlots: [], getOffscreenCastleTarget: () => null,
    isOnWall: () => false,
    recoverStuckNPC: (_npc, x, z) => { destination = [x, z]; },
  };
  runInNewContext(
    `${extract("updateHandoffRecovery", "pushNPCsFromPlayer")}\nthis.update = updateHandoffRecovery;`,
    context,
  );
  context.update(npc, 0.2);
  assert.deepEqual(destination, [15, 20]);
});

test("a stuck camp bandit replans without teleporting", () => {
  const npc = campNPC();
  Object.assign(npc, {
    navPath: [{ x: 11, z: 20 }], navPathPending: true, navPathRequestId: 5,
    navBlockedTimer: 2, moving: true,
  });
  let detourTarget;
  const context = {
    npc,
    startNPCStuckDetour: (_npc, x, z) => { detourTarget = [x, z]; return true; },
    resetNPCStuckTracking() {},
  };
  runInNewContext(
    `${extract("recoverStuckNPC", "updateNPCStuckDetection")}\nthis.recover = recoverStuckNPC;`,
    context,
  );
  context.recover(npc, 15, 20);
  assert.deepEqual(detourTarget, [15, 20]);
  assert.equal(npc.x, 10);
  assert.equal(npc.z, 20);
  assert.equal(npc.navPath.length, 0);
  assert.equal(npc.navPathPending, false);
  assert.equal(npc.navPathRequestId, -1);
});

test("camp ranged bandits use the shared blocked-shot recovery", () => {
  const npc = { role: "bandit", weaponType: 2, banditCampId: 0 };
  assert.equal(isRangedSoldier(npc), true);
  assert.equal(isRangedSoldier({ ...npc, weaponType: 0 }), false);
  assert.equal(isRangedSoldier({ role: "bandit", weaponType: 2 }), false);
});

test("camp bandits sit when eating and gesture while chatting", () => {
  const start = source.indexOf("  const taskActive =", source.indexOf("function updateNPCInstances("));
  const end = source.indexOf("  const taskLean =", start);
  assert.ok(start >= 0 && end > start);
  const code = source.slice(start, end);
  const npc = {
    alive: true, taskPhase: "act", aiState: "soldier-eat",
    weaponType: 0, banditCampId: 0, banditCampMode: "camp", phase: 0, campSlot: 0,
  };
  const pose = (actor) => runInNewContext(
    `${code}\n({ sittingByFire, soldierEating, taskArmMotion });`,
    { npc: actor, elapsed: Math.PI / 8, delta: 0,
      THREE: { MathUtils: { clamp: (value, min, max) => Math.max(min, Math.min(max, value)) } } },
  );
  assert.equal(pose(npc).sittingByFire, true);
  assert.equal(pose(npc).soldierEating, true);
  assert.ok(pose({ ...npc, aiState: "socialize" }).taskArmMotion > 0);
  assert.equal(pose({ ...npc, banditCampId: undefined }).sittingByFire, true);
});

test("armored soldiers use the seated eating hand and leg poses", () => {
  const armorStart = source.indexOf(
    "const armor = soldierArmor[npc.soldierType];",
    source.indexOf("function updateNPCInstances("),
  );
  const renderStart = source.indexOf("function updateNPCInstances(");
  const shieldStart = source.indexOf("const holdingShield =", renderStart);
  const shieldEnd = source.indexOf(";", shieldStart);
  assert.ok(shieldStart > renderStart && shieldEnd > shieldStart);
  const shouldHoldShield = (soldierEating) => runInNewContext(
    `${source.slice(shieldStart, shieldEnd + 1)} holdingShield;`,
    {
      npc: { alive: true, role: "soldier", weaponType: 0, carriesShield: true },
      hasRangedShieldGuard,
      holdingTorch: false,
      assignedGateDuty: false,
      soldierEating,
    },
  );
  assert.equal(shouldHoldShield(true), false);
  assert.equal(shouldHoldShield(false), true);

  const sidearmStart = source.indexOf("const hasSheathedSidearm =", armorStart);
  const sidearmEnd = source.indexOf(";", sidearmStart);
  assert.ok(sidearmStart > armorStart && sidearmEnd > sidearmStart);
  assert.match(source.slice(sidearmStart, sidearmEnd), /!soldierEating/);

  const hideWeaponsStart = source.indexOf("function hideNPCWeaponsForEating(npc) {");
  const hideWeaponsEnd = source.indexOf("\n}", hideWeaponsStart) + 2;
  assert.ok(hideWeaponsStart >= 0 && hideWeaponsEnd > hideWeaponsStart);
  let clearCount = 0;
  const weaponContext = { clearNPCWeaponInstances: () => { clearCount += 1; } };
  runInNewContext(
    `${source.slice(hideWeaponsStart, hideWeaponsEnd)}\nthis.hide = hideNPCWeaponsForEating;`,
    weaponContext,
  );
  const eatingNPC = { eatingWeaponsHidden: false };
  weaponContext.hide(eatingNPC);
  weaponContext.hide(eatingNPC);
  assert.equal(clearCount, 1);
  assert.equal(eatingNPC.eatingWeaponsHidden, true);
  assert.match(source, /else if \(soldierEating\) \{\s*hideNPCWeaponsForEating\(npc\);/);
  assert.match(
    source,
    /if \(npc\.soldierType === 2\) \{\s*npcArms\.setMatrixAt\(pairIndex, hiddenInstanceMatrix\);\s*npcHands\.setMatrixAt\(pairIndex, hiddenInstanceMatrix\);\s*if \(!sittingByFire\) \{\s*npcLegs\.setMatrixAt\(pairIndex, hiddenInstanceMatrix\);\s*npcBoots\.setMatrixAt\(pairIndex, hiddenInstanceMatrix\);\s*\}\s*\}/,
  );

  const handStart = source.indexOf("if (sittingAtRecruitmentDesk) {", armorStart);
  const handEnd = source.indexOf("} else if (assignedGateDuty)", handStart);
  assert.ok(armorStart >= 0 && handStart > armorStart && handEnd > handStart);

  const handCode = `${source.slice(handStart, handEnd)}}`;
  const handPose = runInNewContext(
    `let handX = side * 0.3, handY = 0.7, handZ = 0;
     ${handCode}
     ({ handX, handY, handZ });`,
    {
      side: 1,
      sittingAtRecruitmentDesk: false,
      sittingByFire: true,
      soldierEating: true,
      soldierEatingHandX: 0.11,
      soldierEatingHandY: 1.31,
      soldierEatingHandZ: -0.235,
    },
  );
  assert.equal(handPose.handX, 0.11);
  assert.equal(handPose.handY, 1.31);
  assert.equal(handPose.handZ, -0.235);

  const thighStart = source.indexOf(
    "if (sittingByFire) {",
    source.indexOf("const legAngle = sittingByFire ?", armorStart),
  );
  const thighEnd = source.indexOf("} else {", thighStart);
  assert.ok(thighStart > armorStart && thighEnd > thighStart);
  let thighPose;
  runInNewContext(
    `${source.slice(thighStart, thighEnd)}}`,
    {
      sittingByFire: true,
      armor: { thighPlates: {} },
      pairIndex: 1,
      side: -1,
      setNPCPartBetween: (_part, _index, sx, sy, sz, ex, ey, ez, length) => {
        thighPose = { sx, sy, sz, ex, ey, ez, length };
      },
    },
  );
  assert.equal(thighPose.sx, -0.12);
  assert.equal(thighPose.sy, 0.58);
  assert.equal(thighPose.sz, 0);
  assert.equal(thighPose.ex, -0.12);
  assert.equal(thighPose.ey, 0.26);
  assert.equal(thighPose.ez, -0.24);
  assert.equal(thighPose.length, 0.43);

  const sabatonCall = source.indexOf(
    "setSoldierPart(armor.sabatons, pairIndex, side * 0.12, -0.12, -0.54);",
    armorStart,
  );
  const sabatonStart = source.lastIndexOf("if (sittingByFire) {", sabatonCall);
  const sabatonEnd = source.indexOf("} else {", sabatonStart);
  assert.ok(sabatonCall > armorStart && sabatonStart > armorStart && sabatonEnd > sabatonStart);
  let sabatonPosition;
  runInNewContext(
    `${source.slice(sabatonStart, sabatonEnd)}}`,
    {
      armor: { sabatons: {} },
      pairIndex: 0,
      side: 1,
      sittingByFire: true,
      setSoldierPart: (_part, _index, x, y, z) => { sabatonPosition = { x, y, z }; },
    },
  );
  assert.equal(sabatonPosition.x, 0.12);
  assert.equal(sabatonPosition.y, -0.12);
  assert.equal(sabatonPosition.z, -0.54);

  const greaveAnchor = source.indexOf("armor.greaves, pairIndex", armorStart);
  const greaveStart = source.indexOf("} else if (sittingByFire) {", greaveAnchor);
  const greaveEnd = source.indexOf("} else {", greaveStart);
  assert.ok(greaveStart > greaveAnchor && greaveEnd > greaveStart);
  let greavePose;
  runInNewContext(
    `${source.slice(greaveStart, greaveEnd + 1).replace(/^} else if/, "if")}`,
    {
      sittingByFire: true,
      armor: { greaves: {} },
      pairIndex: 1,
      side: -1,
      npc: { soldierType: 2 },
      setNPCPartBetween: (_part, _index, sx, sy, sz, ex, ey, ez, length) => {
        greavePose = { sx, sy, sz, ex, ey, ez, length };
      },
    },
  );
  assert.equal(greavePose.sx, -0.12);
  assert.equal(greavePose.sy, 0.26);
  assert.equal(greavePose.sz, -0.24);
  assert.equal(greavePose.ex, -0.12);
  assert.equal(greavePose.ey, -0.06);
  assert.equal(greavePose.ez, -0.48);
  assert.equal(greavePose.length, 0.46);
});
