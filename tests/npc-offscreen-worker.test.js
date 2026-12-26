import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { constrainOutlyingCastleWallPoint, isOutlyingGarrisonTarget } from "../src/entities/outlying-castle-garrison.js";
import { getOutlyingRockThrowPosition } from "../src/entities/castle-rock-defense.js";
import { roadCost, roadWaypoint } from "../src/core/roads.js";
import { findCentralWallRecoveryPoint, isCentralWallNavigationPosition } from "../src/core/central-wall-navigation.js";
import { holdNomadOccupationPatrol, isNomadOccupationGroundPatrol, startNomadOccupationPatrolPause } from "../src/entities/nomad-occupation-patrol.js";
import { createStaticObstacles, sendStaticObstacles } from "../src/core/static-obstacles.js";
import { createCentralTowerNavigationCollisionBoxes } from "../src/core/central-tower-navigation.js";
import { StableMinHeap } from "../src/core/stable-min-heap.js";
import { getCentralGateApproachWaypoint, getCentralGateLeafWidth, hasCrossedCentralGate } from "../src/core/central-gate-approach.js";
import { runtimeTuning } from "../src/config/runtime-tuning.js";
import { world } from "../src/config/game-config.js";
import { chooseCitizenEscapePoint, isCitizenBanditThreat, isCentralRefugeEnemy } from "../src/entities/citizen-refuge.js";
import { areAlliedFactions } from "../src/core/faction-relationships.js";
import {
  findBanditCastleApproach,
  writeBanditCastleApproachGoal,
} from "../src/core/bandit-castle-proximity.js";
import { createOffscreenNomadMountSimulation } from "../src/workers/nomad-mount-offscreen.js";
import { getNomadAttackAimHeight, getNomadRiderHeightOffset, isNomadProjectileSnapshotCurrent, shouldAttackNomadMount } from "../src/entities/nomad-rider-height.js";
import { updateNomadArcherOrbit } from "../src/entities/npc-nomad-archer-orbit.js";
import { lineHitsCentralTowers } from "../src/core/central-tower-line-of-sight.js";
import { hitsPatrolBuilding } from "../src/core/patrol-building-bounds.js";
import {
  NPC_STUCK_FAILSAFE_RADII,
  NPC_STUCK_MIN_MOVEMENT_DISTANCE,
  NPC_STUCK_RECOVERY_RADII,
  isSegmentBlockedByLargeObstacle,
  startNPCStuckDetour,
  updateNPCStuckDetour,
  updateNPCStuckFailsafe,
} from "../src/core/npc-stuck-detour.js";
import { findRangedFiringPosition, isNomadRetreatPosition, isRangedSoldier, isRangedTargetSuppressed, prepareNomadArcherFiringPosition, prepareNomadArcherRetreat, updateRangedBlockedTimer } from "../src/entities/npc-ranged-recovery.js";
import { shouldStartCentralSiegeAfterCombat } from "../src/entities/npc-central-post-combat.js";
import { canAttackPlayer, canTargetPlayer, PLAYER_COMBATANT_INDEX } from "../src/entities/player-combat-target.js";
import { bowArrowSpeed, calculateProjectileVelocity, crossbowBoltSpeed, projectileGravity, projectileMaxAge } from "../src/core/ballistics.js";
import {
  getNPCMeleeAttackRange,
  NPC_RANGED_MELEE_SWITCH_DISTANCE,
  shouldSwitchRangedNPCToMelee,
} from "../src/entities/npc-melee-range.js";
import {
  canMoveWhileMeleeAttacking,
  closerCombatTarget,
} from "../src/entities/npc-combat-targeting.js";
import { updateNPCTorch } from "../src/entities/npc-torch.js";
import {
  canQueueNPCThought,
  queueNPCThought,
  updateBanditCampThoughtTimers,
  updateExpeditionThoughtTimers,
} from "../src/entities/npc-thought.js";
import { clearRetiredNPCTargets } from "../src/entities/npc-corpse-lifecycle.js";
import { isCitizenEnteringVillageHouse } from "../src/entities/citizen-village-commute.js";
import { updateBanditCampRoutine } from "../src/entities/bandit-camp-routine.js";
import {
  hasLivingVillageCivilian,
  isBanditVillageHuntTarget,
  isWithinVillageRaidArea,
  VILLAGE_RAID_RADIUS,
  updateBanditVillageRaidGoal,
} from "../src/entities/bandit-village-raid.js";
import { isBanditCitizenTarget } from "../src/entities/bandit-citizen-target.js";
import { canRecruitFromOfficer, getRecruitmentOfficerDuty, isRecruitmentOfficerSeated } from "../src/entities/recruitment-officer.js";
import { PLAYER_RECRUIT_FOLLOW_RANGE } from "../src/entities/player-recruitment.js";
import { isPlayerRecruitSiegeActive } from "../src/entities/player-recruit-siege.js";
import { BANDIT_CAMP_SEATS } from "../src/core/bandit-camp-layout.js";
import { chooseCivilianFleeMultiplier, getNPCMovementState, getNPCSpeedMultiplier, getNPCTravelSpeed } from "../src/core/npc-movement-speed.js";
import { getHorseRidingSpeed, PLAYER_RUN_SPEED } from "../src/core/horse-movement-speed.js";
import { beginNPCGuard, canNPCGuard, tryNPCGuard, NPC_GUARD_DURATION } from "../src/entities/combat-guard.js";
import {
  applyNomadMountWorldState,
  createNomadMountState,
  damageNomadMount,
  releaseNomadMount,
  updateNomadMountCorpse,
} from "../src/entities/nomad-mount.js";
import {
  CITIZEN_SACK_PICKUP_ARRIVAL_DISTANCE,
  CITIZEN_VILLAGE_WORK_DURATION,
  createCitizenVillageWorkPlan,
  getCitizenVillageWorkThought,
  turnTowardCitizenVillageWork,
} from "../src/entities/citizen-village-work.js";

const rawSource = readFileSync(
  new URL("../src/workers/npc-offscreen-worker.js", import.meta.url),
  "utf8",
);
const source = rawSource.replace(/^import[\s\S]*?;\r?\n/gm, "");

function createWorkerHarness(randomValue, Heap = StableMinHeap, clockStep = 0) {
  const listeners = new Map();
  const messages = [];
  const timers = [];
  const scheduled = [];
  let lastTransfers = [];
  let now = 0;
  const context = {
    createStaticObstacles,
    isCentralWallNavigationPosition,
    findCentralWallRecoveryPoint,
    holdNomadOccupationPatrol,
    isNomadOccupationGroundPatrol,
    startNomadOccupationPatrolPause,
    StableMinHeap: Heap,
    getCentralGateApproachWaypoint,
    getCentralGateLeafWidth,
    hasCrossedCentralGate,
    runtimeTuning,
    world,
    chooseCitizenEscapePoint,
    isCitizenBanditThreat,
    isCentralRefugeEnemy,
    areAlliedFactions,
    findBanditCastleApproach,
    writeBanditCastleApproachGoal,
    createOffscreenNomadMountSimulation,
    getNomadAttackAimHeight,
    getNomadRiderHeightOffset,
    shouldAttackNomadMount,
    updateNomadArcherOrbit,
    chooseCivilianFleeMultiplier,
    getNPCMovementState,
    getNPCSpeedMultiplier,
    getNPCTravelSpeed,
    canNPCGuard,
    beginNPCGuard,
    tryNPCGuard,
    NPC_GUARD_DURATION,
    applyNomadMountWorldState,
    updateNomadMountCorpse,
    CITIZEN_SACK_PICKUP_ARRIVAL_DISTANCE,
    CITIZEN_VILLAGE_WORK_DURATION,
    createCitizenVillageWorkPlan,
    getCitizenVillageWorkThought,
    turnTowardCitizenVillageWork,
    lineHitsCentralTowers,
    hitsPatrolBuilding,
    NPC_STUCK_FAILSAFE_RADII,
    NPC_STUCK_MIN_MOVEMENT_DISTANCE,
    NPC_STUCK_RECOVERY_RADII,
    isSegmentBlockedByLargeObstacle,
    startNPCStuckDetour,
    updateNPCStuckDetour,
    updateNPCStuckFailsafe,
    findRangedFiringPosition,
    isNomadRetreatPosition,
    isRangedSoldier,
    isRangedTargetSuppressed,
    prepareNomadArcherRetreat,
    prepareNomadArcherFiringPosition,
    updateRangedBlockedTimer,
    shouldStartCentralSiegeAfterCombat,
    bowArrowSpeed,
    calculateProjectileVelocity,
    crossbowBoltSpeed,
    projectileGravity,
    projectileMaxAge,
    getNPCMeleeAttackRange,
    NPC_RANGED_MELEE_SWITCH_DISTANCE,
    shouldSwitchRangedNPCToMelee,
    canMoveWhileMeleeAttacking,
    closerCombatTarget,
    updateNPCTorch,
    queueNPCThought,
    updateBanditCampThoughtTimers,
    updateExpeditionThoughtTimers,
    clearRetiredNPCTargets,
    isCitizenEnteringVillageHouse,
    updateBanditCampRoutine,
    hasLivingVillageCivilian,
    isBanditVillageHuntTarget,
    isWithinVillageRaidArea,
    VILLAGE_RAID_RADIUS,
    updateBanditVillageRaidGoal,
    isBanditCitizenTarget,
    getRecruitmentOfficerDuty,
    isRecruitmentOfficerSeated,
    PLAYER_RECRUIT_FOLLOW_RANGE,
    isPlayerRecruitSiegeActive,
    canAttackPlayer,
    canTargetPlayer,
    roadCost,
    roadWaypoint,
    constrainOutlyingCastleWallPoint,
    isOutlyingGarrisonTarget,
    getOutlyingRockThrowPosition,
    selectNPCIntent() {
      return { mode: "advance", aiState: "assault", goalKind: "hall" };
    },
    console,
    Map,
    Math: randomValue === undefined
      ? Math
      : Object.assign(Object.create(Math), { random: () => randomValue }),
    Array,
    Number,
    String,
    ArrayBuffer,
    Float64Array,
    performance: { now: () => {
      now += clockStep;
      return now;
    } },
    self: {
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
      postMessage(message, transfers = []) {
        messages.push(message);
        lastTransfers = transfers;
      },
    },
    setInterval(callback) {
      timers.push(callback);
      return timers.length;
    },
    setTimeout(callback) {
      scheduled.push(callback);
      return scheduled.length;
    },
  };
  runInNewContext(source, context);
  runInNewContext(
    "self.setSimulationState = (index, state) => Object.assign(simulations.get(index), state)",
    context,
  );
  runInNewContext("self.publishUpdates = publishUpdates", context);
  runInNewContext("self.updateStuckFailsafe = (index, delta) => updateOffscreenStuckFailsafe(simulations.get(index), delta)", context);
  runInNewContext(
    "self.getSimulationState = (index) => simulations.get(index)",
    context,
  );
  runInNewContext(
    "self.getCombatant = (index) => combatantsByIndex.get(index)",
    context,
  );
  runInNewContext(
    "self.hasClearRangedShot = hasClearRangedShot; " +
      "self.updateRangedAimStall = updateRangedAimStall; " +
      "self.isWalkable = isWalkable; " +
        "self.isSegmentWalkable = isSegmentWalkable; " +
        "self.sampleTerrainHeight = sampleTerrainHeight; " +
        "self.findPath = findPath; " +
        "self.ensurePath = ensurePath; " +
        "self.getPathFindCalls = () => pathFindCallsThisTick; " +
        "self.getPendingPaths = () => pendingOffscreenPaths.size; " +
        "self.getMaximumPathSlice = () => offscreenWorkerDebug.maximumPathSliceMs; " +
      "self.constrainWallCombatGoal = constrainWallCombatGoal; " +
      "self.clampWallPositionForOffscreenNPC = clampWallPositionForOffscreenNPC",
    context,
  );
  return {
    dispatch(data) {
      listeners.get("message")({ data });
    },
    getLastTransfers() {
      return lastTransfers;
    },
    tick() {
      now += 500;
      timers.forEach((timer) => timer());
      return messages.splice(0);
    },
    publish() {
      lastTransfers = [];
      context.self.publishUpdates();
      return { messages: messages.splice(0), transfers: lastTransfers };
    },
    setSimulationState(index, state) {
      context.self.setSimulationState(index, state);
    },
    getSimulationState(index) {
      return context.self.getSimulationState(index);
    },
    getCombatant(index) {
      return context.self.getCombatant(index);
    },
    updateStuckFailsafe(index, delta) {
      context.self.updateStuckFailsafe(index, delta);
    },
    hasClearRangedShot(simulation, target) {
      return context.self.hasClearRangedShot(simulation, target);
    },
    updateRangedAimStall(simulation, target, delta) {
      return context.self.updateRangedAimStall(simulation, target, delta);
    },
    isWalkable(job, x, z) {
      return context.self.isWalkable(job, x, z);
    },
    isSegmentWalkable(job, startX, startZ, endX, endZ, groundY) {
      return context.self.isSegmentWalkable(job, startX, startZ, endX, endZ, groundY);
    },
    sampleTerrainHeight(terrain, x, z) {
      return context.self.sampleTerrainHeight(terrain, x, z);
    },
    findPath(job, useStableHeap) {
      return context.self.findPath(job, useStableHeap);
    },
    ensurePath(simulation) {
      return context.self.ensurePath(simulation);
    },
    pathFindCalls() {
      return context.self.getPathFindCalls();
    },
    runScheduled() {
      const callback = scheduled.shift();
      if (callback) callback();
      return Boolean(callback);
    },
    pendingPaths() {
      return context.self.getPendingPaths();
    },
    maximumPathSlice() {
      return context.self.getMaximumPathSlice();
    },
    constrainWallCombatGoal(simulation, target) {
      context.self.constrainWallCombatGoal(simulation, target);
    },
    clampWallPositionForOffscreenNPC(simulation) {
      context.self.clampWallPositionForOffscreenNPC(simulation);
    },
  };
}

function createSimulation(overrides = {}) {
  return {
    type: "sleep",
    index: 1,
    x: 0,
    z: 0,
    heading: 0,
    speed: 2,
    alive: true,
    moving: false,
    role: "soldier",
    faction: "lord",
    weaponType: 0,
    aiState: "patrol",
    anchorX: 0,
    anchorZ: 0,
    goalX: 10,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
    routeIndex: 0,
    loopRoute: false,
    pauseAtTarget: 0,
    pauseRemaining: 0,
    taskTimer: 0,
    thinkTimer: 0,
    actionCooldown: 0,
    stationaryAtGoal: false,
    navigation: {
      radius: 0.3,
      cellSize: 1,
      maxNodes: 12000,
      maxMargin: 6,
      boxes: [],
      obstacles: [],
      doorRectangles: [],
      terrain: {
        formula: "layered-hill",
        plateauRadius: 1000,
        slopeEndRadius: 1200,
        outerDepth: 0,
        maxStepHeight: 0.35,
      },
    },
    ...overrides,
  };
}

test("offscreen retaliation countdown is not reset by unchanged main-thread state", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    retaliationTimer: 3,
    retaliationTargetIndex: -1,
    retaliationRevision: 1,
  }));
  worker.tick();
  assert.equal(worker.getSimulationState(1).retaliationTimer, 2.5);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      generation: 0,
      retaliationTimer: 3,
      retaliationTargetIndex: -1,
      retaliationRevision: 1,
    }],
  });
  const updates = worker.tick().find((message) => message.type === "updates");
  assert.equal(worker.getSimulationState(1).retaliationTimer, 2);
  assert.equal(updates.updates[0].retaliationTimer, 2);
  assert.equal(updates.updates[0].retaliationTargetIndex, -1);
  assert.equal(updates.updates[0].retaliationRevision, 1);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      generation: 0,
      retaliationTimer: 3,
      retaliationTargetIndex: 42,
      retaliationRevision: 2,
    }],
  });
  assert.equal(worker.getSimulationState(1).retaliationTimer, 3);
  assert.equal(worker.getSimulationState(1).retaliationTargetIndex, 42);
});

test("central nomad worker pauses only after arrival then chooses a new ground point", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", occupationGarrison: true,
    isCentralDefender: true, wallSide: -1,
    goalX: 0, goalZ: 0, route: [{ x: 0, z: 0 }, { x: 10, z: 0 }], loopRoute: true,
    patrolCooldownTimer: 8,
  }));
  worker.tick();
  const state = worker.getSimulationState(1);
  const pause = state.pauseRemaining;
  assert.ok(pause >= 5 && pause <= 15);
  assert.equal(state.garrisonTargetPause, pause);
  assert.equal(state.route.length, 0);
  assert.equal(state.x, 0);
  for (let tick = 0; tick < Math.ceil(pause / 0.5) - 1; tick += 1) {
    worker.tick();
    assert.equal(state.x, 0);
    assert.equal(state.moving, false);
  }
  worker.tick();
  assert.equal(state.pauseRemaining, 0);
  assert.equal(state.garrisonTargetPause, 0);
  assert.ok(Math.hypot(state.goalX, state.goalZ) > 0.5);
  assert.equal(state.route.length, 0);
});

test("central nomads select independent goals instead of following old invasion or patrol routes", () => {
  const worker = createWorkerHarness(0);
  for (const index of [1, 2]) {
    worker.dispatch(createSimulation({
      index, role: "bandit", faction: "nomad-bandit", occupationGarrison: true,
      isCentralDefender: true, wallSide: -1, aiState: "solo-patrol",
      goalX: 0, goalZ: 0, patrolCooldownTimer: 0,
      route: [{ x: 20, z: 0 }], loopRoute: true,
      nomadInvasionBatchId: 7, nomadInvasionMode: "travel",
      nomadInvasionGoalX: 20, nomadInvasionGoalZ: 0,
    }));
  }
  worker.tick();
  const first = worker.getSimulationState(1);
  const second = worker.getSimulationState(2);
  assert.equal(first.route.length, 0);
  assert.equal(second.route.length, 0);
  assert.notDeepEqual([first.goalX, first.goalZ], [second.goalX, second.goalZ]);
  assert.notDeepEqual([first.goalX, first.goalZ], [20, 0]);
  assert.equal(first.pauseRemaining, 0);
  assert.equal(second.pauseRemaining, 0);
});

test("central nomad worker does not pause when a patrol target cannot be reached", () => {
  const worker = createWorkerHarness(0);
  const navigation = createSimulation().navigation;
  navigation.maxNodes = 1;
  navigation.boxes = [{ minX: 2, maxX: 3, minZ: -100, maxZ: 100 }];
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", occupationGarrison: true,
    isCentralDefender: true, wallSide: -1, aiState: "solo-patrol",
    goalX: 10, goalZ: 0, patrolCooldownTimer: 8, route: [], navigation,
  }));
  worker.setSimulationState(1, { path: [], pathGoalKey: "" });
  for (let tick = 0; tick < 4; tick += 1) {
    worker.tick();
    while (worker.runScheduled()) {}
    assert.equal(worker.getSimulationState(1).pauseRemaining, 0);
  }
});

test("nomad occupation worker pauses inside an outlying castle without leaving its ground route", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", occupationGarrison: true,
    homeCastleId: "outer", garrisonLevel: "ground",
    goalX: 0, goalZ: 0, route: [{ x: 0, z: 0 }, { x: 10, z: 0 }], loopRoute: true,
    navigation: {
      ...createSimulation().navigation,
      garrisonInterior: {
        x: 0, z: 0, halfExtent: 25, groundY: 0,
        rotationCosine: 1, rotationSine: 0,
      },
    },
  }));
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.ok(state.pauseRemaining >= 5 && state.pauseRemaining <= 15);
  assert.equal(state.garrisonRouteIndex, 1);
  worker.tick();
  assert.equal(state.x, 0);
  assert.equal(state.z, 0);
  assert.equal(state.moving, false);
});

test("nomad occupation worker handoff preserves the remaining ground pause", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", occupationGarrison: true,
    isCentralDefender: true, wallSide: -1,
    route: [{ x: 0, z: 0 }, { x: 10, z: 0 }], routeIndex: 1, loopRoute: true,
    state: {
      faction: "nomad-bandit", occupationGarrison: true,
      isCentralDefender: true, wallSide: -1,
      pauseRemaining: 4, garrisonTargetPause: 4, stationaryAtGoal: true,
    },
  }));
  worker.tick();
  assert.equal(worker.getSimulationState(1).x, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.publish().messages.find(message => message.type === "wake-snapshot");
  assert.equal(wake.state.pauseRemaining, 3.5);
  assert.equal(wake.state.garrisonTargetPause, 3.5);
  assert.equal(wake.state.garrisonRouteIndex, 1);
});

test("offscreen detached nomad mount keeps moving after its rider is retired", () => {
  const worker = createWorkerHarness(0);
  const rider = createSimulation({ generation: 4 });
  worker.dispatch(rider);
  const state = createNomadMountState();
  releaseNomadMount(state);
  worker.dispatch({
    type: "nomad-mount-sleep",
    index: 1073741824,
    generation: 4,
    handoffId: 1,
    x: 0,
    z: 0,
    groundY: 0,
    heading: 0,
    goalX: 40,
    goalZ: 0,
    navigation: rider.navigation,
    state,
  });
  worker.dispatch({ type: "retire-npc", index: 1, generation: 4, retirementId: 7 });
  const messages = worker.tick();
  assert.ok(messages.some((message) => message.type === "retire-npc-ack"));
  const mount = messages.find((message) => message.type === "nomad-mount-updates").updates[0];
  assert.equal(mount.x, getHorseRidingSpeed(PLAYER_RUN_SPEED, false) * 0.5);
  assert.equal(mount.state.phase, "fleeing");
  worker.dispatch({
    type: "nomad-mount-wake",
    index: 1073741824,
    generation: 4,
    handoffId: 1,
  });
  const wake = worker.tick().find((message) => message.type === "nomad-mount-wake-snapshot");
  assert.equal(wake.state.x, mount.x);
  assert.equal(wake.state.handoffId, 1);
});

test("offscreen villagers start, perform, and continue village work", () => {
  const worker = createWorkerHarness(0);
  const sites = {
    farm: [{ x: 0, z: 0, faceX: -1, faceZ: 0 }],
    well: { x: 0, z: 0, faceX: -1, faceZ: 0 },
    sackPickup: { x: 0, z: 0, faceX: 1, faceZ: 0 },
    sackDelivery: { x: 0, z: 0, faceX: 1, faceZ: 0 },
  };
  worker.dispatch(createSimulation({
    role: "civilian",
    profession: "citizen",
    aiState: "village-wander",
    taskPhase: "act",
    villageWanderRemaining: 45,
    villageWorkCycle: 2,
    villageReturn: {
      workSites: sites,
      castleReturn: { x: 0, z: 0 },
    },
  }));

  worker.tick();
  worker.tick();
  let state = worker.getSimulationState(1);
  assert.equal(state.aiState, "village-work");
  assert.equal(state.villageWorkType, "farm");
  assert.equal(state.taskPhase, "act");
  assert.equal(state.taskTimer, CITIZEN_VILLAGE_WORK_DURATION.farm);
  assert.equal(state.villageWorkCycle, 3);
  assert.ok(Math.abs(state.heading - Math.PI / 2) < 1e-10);

  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.taskTimer, CITIZEN_VILLAGE_WORK_DURATION.farm - 0.5);

  worker.setSimulationState(1, { taskTimer: 0 });
  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.aiState, "village-wander");
  assert.equal(state.villageWorkType, null);
  assert.equal(state.taskPhase, "rest");
  worker.tick();
  assert.ok(Math.abs(worker.getSimulationState(1).taskTimer - 2.3) < 1e-5);
});

test("offscreen villagers retain their house-exit goal until reaching the doorway", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "civilian",
    profession: "citizen",
    aiState: "village-wander",
    taskPhase: "exit-house",
    goalX: 4,
    goalZ: 0,
    route: [],
    speed: 1,
    taskTimer: 4,
    villageWanderRemaining: 45,
    villageReturn: {
      entry: { x: 4, z: 0 },
      workSites: { farm: [{ x: 10, z: 0 }], well: {}, sackPickup: {}, sackDelivery: {} },
    },
  }));
  worker.tick();
  let state = worker.getSimulationState(1);
  assert.equal(state.taskPhase, "exit-house");
  assert.equal(state.goalX, 4);
  for (let index = 0; index < 15 && state.taskPhase === "exit-house"; index += 1) {
    worker.tick();
    state = worker.getSimulationState(1);
  }
  assert.equal(state.taskPhase, "rest");
  assert.ok(Math.hypot(state.x - 4, state.z) <= 0.3);
});

test("offscreen sack pickup does not start before the villager is close enough", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "civilian",
    profession: "citizen",
    aiState: "village-work",
    taskPhase: "travel",
    villageWorkType: "sack",
    villageWorkPhase: "pickup",
    villageWorkHeading: 0,
    villageWanderRemaining: 45,
    villageReturn: { workSites: {} },
    x: 0.4,
    z: 0,
    goalX: 1,
    goalZ: 0,
    speed: 0,
    route: [],
  }));
  worker.tick();
  assert.equal(worker.getSimulationState(1).taskPhase, "travel");
  worker.setSimulationState(1, { x: 0.7 });
  worker.tick();
  assert.equal(worker.getSimulationState(1).taskPhase, "act");
});

test("offscreen sack work carries the load to its delivery point", () => {
  const worker = createWorkerHarness(0);
  const sites = {
    farm: [{ x: 20, z: 20 }],
    well: { x: 21, z: 21 },
    sackPickup: { x: 0, z: 0, faceX: 2, faceZ: 0 },
    sackDelivery: { x: 2, z: 0, faceX: 4, faceZ: 0 },
  };
  worker.dispatch(createSimulation({
    role: "civilian",
    profession: "citizen",
    aiState: "village-wander",
    taskPhase: "act",
    villageWanderRemaining: 45,
    villageWorkCycle: 1,
    villageReturn: {
      workSites: sites,
      castleReturn: { x: 0, z: 0 },
    },
  }));

  worker.tick();
  worker.tick();
  let state = worker.getSimulationState(1);
  assert.equal(state.villageWorkType, "sack");
  assert.equal(state.villageWorkPhase, "pickup");
  assert.equal(state.taskPhase, "act");
  assert.ok(Math.abs(state.heading + Math.PI / 2) < 1e-10);

  worker.setSimulationState(1, { taskTimer: 0 });
  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.villageWorkPhase, "deliver");
  assert.equal(state.taskPhase, "travel");
  assert.equal(state.goalX, sites.sackDelivery.x);
  assert.equal(state.goalZ, sites.sackDelivery.z);
  assert.ok(Math.abs(state.villageWorkHeading + Math.PI / 2) < 1e-10);
});

test("offscreen guards resolve on the worker tick and survive waking", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 1, generation: 3, x: 0, z: 0, groundY: 0, heading: 0,
    weaponType: 0, carriesShield: true, speed: 0, stationaryAtGoal: true,
  }));
  worker.setSimulationState(1, {
    action: { index: 8 }, structureAction: { targetType: "gate" },
    worldAction: { type: "gate-rock" },
  });
  worker.dispatch({
    type: "guard-attempt", requestId: 7, index: 1, generation: 3,
    sourceX: 0, sourceZ: -2, ranged: true, preparedGuard: true,
  });
  assert.equal(worker.getSimulationState(1).guardTimer, 0);
  const messages = worker.tick();
  const result = messages.find((message) => message.type === "guard-result");
  assert.equal(result.blocked, true);
  assert.equal(result.matched, true);
  const actions = messages.find((message) => message.type === "updates").actions;
  assert.equal(actions.some((action) => action.targetIndex === 8 || action.structure || action.worldAction?.type === "gate-rock"), false);
  assert.ok(Math.abs(worker.getSimulationState(1).guardTimer - NPC_GUARD_DURATION) < 1e-6);
  worker.dispatch({ type: "wake", index: 1, generation: 3 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.ok(Math.abs(wake.state.guardTimer - NPC_GUARD_DURATION) < 1e-6);
  assert.equal(wake.state.carriesShield, true);
});

test("a pending offscreen guard resolves before a wake and rejects rear attacks", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({ index: 1, generation: 2, weaponType: 1, heading: 0 }));
  worker.dispatch({
    type: "guard-attempt", requestId: 9, index: 1, generation: 2,
    sourceX: 0, sourceZ: 2, ranged: false, preparedGuard: true,
  });
  worker.dispatch({ type: "wake", index: 1, generation: 2 });
  const messages = worker.publish().messages;
  assert.equal(messages.find((message) => message.type === "guard-result").blocked, false);
  assert.equal(messages.find((message) => message.type === "wake-snapshot").state.guardTimer, 0);
});

test("offscreen arrow guards require a shield and a visible shooter", () => {
  for (const [carriesShield, occluded, expected] of [
    [true, false, true],
    [false, false, false],
    [true, true, false],
  ]) {
    const worker = createWorkerHarness();
    const simulation = createSimulation({ carriesShield, groundY: 0 });
    simulation.navigation.lineOfSightBoxes = occluded
      ? [{ minX: -1, maxX: 1, minY: 0, maxY: 3, minZ: -1.5, maxZ: -0.5 }]
      : [];
    worker.dispatch(simulation);
    worker.setSimulationState(1, { seed: 1 });
    worker.dispatch({
      type: "guard-attempt", requestId: 10, index: 1, generation: 0,
      sourceX: 0, sourceZ: -2, ranged: true, preparedGuard: null,
      attacker: { x: 0, z: -2, groundY: 0, visibilityRange: 0 },
    });
    worker.dispatch({ type: "pause", paused: true });
    const result = worker.publish().messages.find((message) => message.type === "guard-result");
    assert.equal(result.blocked, expected);
  }
});

test("offscreen torch-bearing shield swords parry melee but cannot shield-block arrows", () => {
  for (const [ranged, expected] of [[false, true], [true, false]]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      weaponType: 0,
      carriesShield: true,
      torchDrawTimer: 0.42,
    }));
    worker.dispatch({
      type: "guard-attempt",
      requestId: 13,
      index: 1,
      generation: 0,
      sourceX: 0,
      sourceZ: -2,
      ranged,
      preparedGuard: true,
    });
    worker.dispatch({ type: "pause", paused: true });
    const result = worker.publish().messages.find((message) => message.type === "guard-result");
    assert.equal(result.blocked, expected);
  }
});

test("offscreen nomad spearmen block arrows only with a shield", () => {
  for (const [carriesShield, expected] of [[true, true], [false, false]]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "bandit", faction: "nomad-bandit", weaponType: 1, carriesShield,
    }));
    worker.dispatch({
      type: "guard-attempt", requestId: 11, index: 1, generation: 0,
      sourceX: 0, sourceZ: -2, ranged: true, preparedGuard: true,
    });
    worker.dispatch({ type: "pause", paused: true });
    const result = worker.publish().messages.find((message) => message.type === "guard-result");
    assert.equal(result.blocked, expected);
  }
});

test("offscreen shielded nomad spear guards retain shield and guard state when waking", () => {
  for (const ranged of [false, true]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "bandit", faction: "nomad-bandit", weaponType: 1, carriesShield: true,
      state: { nomadBandit: true },
    }));
    worker.dispatch({
      type: "guard-attempt", requestId: 12, index: 1, generation: 0,
      sourceX: 0, sourceZ: -2, ranged, preparedGuard: true,
    });
    worker.dispatch({ type: "wake", index: 1, generation: 0 });
    const messages = worker.publish().messages;
    assert.equal(messages.find((message) => message.type === "guard-result").blocked, true);
    const wake = messages.find((message) => message.type === "wake-snapshot");
    assert.equal(wake.state.carriesShield, true);
    assert.equal(wake.state.nomadBandit, true);
    assert.equal(wake.state.weaponType, 1);
    assert.ok(Math.abs(wake.state.guardTimer - NPC_GUARD_DURATION) < 1e-6);
  }
});

test("offscreen mounted nomads travel at lord horse speed and return to foot speed on dismount", () => {
  const worker = createWorkerHarness(0);
  const mount = createNomadMountState();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", speed: 1.3,
    goalX: 40, route: [{ x: 40, z: 0 }],
    state: { mount: structuredClone(mount), nomadBandit: true },
  }));
  worker.tick();
  const mounted = worker.getSimulationState(1);
  assert.ok(Math.abs(mounted.x - PLAYER_RUN_SPEED * 0.5) < 1e-8);
  damageNomadMount(mount, 100, 5);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount }],
  });
  const previousX = mounted.x;
  worker.tick();
  assert.ok(
    Math.abs(mounted.x - previousX - 1.3 * 0.5) < 1e-6,
    `step=${mounted.x - previousX}, state=${mounted.aiState}, phase=${mounted.mount.phase}`,
  );
  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.mount.phase, "dead");
});

test("offscreen riders do not advance a detached nomad horse corpse", () => {
  const worker = createWorkerHarness(0);
  const mount = createNomadMountState();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit",
    state: { mount: structuredClone(mount), nomadBandit: true },
  }));
  damageNomadMount(mount, 100, 3);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount, mountDetached: true }],
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.mountDetached, true);
  assert.equal(simulation.mount.corpseRemaining, 3);
  assert.equal(simulation.mount.fallProgress, 0);
});

test("offscreen mounted nomads pursue at the lord horse sprint speed", () => {
  const worker = createWorkerHarness(0);
  const target = {
    index: 9, x: 25, z: 0, groundY: 0, faction: "lord",
    alive: true, weaponType: 0, role: "soldier",
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", speed: 1.3,
    aiState: "engage", combatActive: true, targetIndex: 9,
    combatTarget: target, visionRange: 50,
    state: { mount: createNomadMountState(), nomadBandit: true },
  }));
  worker.dispatch({ type: "sync-combatants", replace: true, final: true, combatants: [target] });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.aiState, "engage");
  assert.ok(Math.abs(simulation.x - getHorseRidingSpeed(PLAYER_RUN_SPEED, true) * 0.5) < 1e-6);
});

test("ordinary offscreen simulations default expedition group indexes to inactive", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({ factionExpedition: false }));
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.factionExpeditionBatchId, -1);
  assert.equal(simulation.factionExpeditionGroupTargetIndex, -1);
  assert.equal(simulation.factionExpeditionGroupTargetGeneration, -1);
});

test("offscreen expedition members honor a field group target over nearer enemies", () => {
  const worker = createWorkerHarness(0);
  const groupTarget = {
    index: 9, generation: 2, x: 40, z: 0, groundY: 0,
    faction: "lord", alive: true, weaponType: 0, role: "soldier",
    insideOutlyingCastleIds: [],
  };
  const nearerEnemy = {
    index: 10, generation: 1, x: 5, z: 0, groundY: 0,
    faction: "lord", alive: true, weaponType: 0, role: "soldier",
    insideOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    role: "soldier",
    faction: "frost",
    weaponType: 0,
    aiState: "engage",
    factionExpedition: true,
    factionExpeditionBatchId: 3,
    factionExpeditionGroupTargetIndex: groupTarget.index,
    factionExpeditionGroupTargetGeneration: groupTarget.generation,
    departingSource: false,
    enteredCity: false,
    insideCentralCastle: false,
    insideOutlyingCastleIds: [],
    visionRange: 100,
    combatActive: true,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [groupTarget, nearerEnemy],
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.targetIndex, groupTarget.index);
  assert.equal(simulation.combatTarget.index, groupTarget.index);
});

test("offscreen expedition group orders reject a reused target index", () => {
  const worker = createWorkerHarness(0);
  const reusedTarget = {
    index: 9, generation: 4, x: 40, z: 0, groundY: 0,
    faction: "lord", alive: true, weaponType: 0, role: "soldier",
    insideOutlyingCastleIds: [],
  };
  const nearerEnemy = {
    index: 10, generation: 1, x: 5, z: 0, groundY: 0,
    faction: "lord", alive: true, weaponType: 0, role: "soldier",
    insideOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    role: "soldier",
    faction: "frost",
    weaponType: 0,
    aiState: "engage",
    factionExpedition: true,
    factionExpeditionBatchId: 3,
    factionExpeditionGroupTargetIndex: 9,
    factionExpeditionGroupTargetGeneration: 2,
    departingSource: false,
    enteredCity: false,
    insideCentralCastle: false,
    insideOutlyingCastleIds: [],
    visionRange: 100,
    combatActive: true,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [reusedTarget, nearerEnemy],
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.factionExpeditionGroupTargetIndex, -1);
  assert.equal(simulation.targetIndex, nearerEnemy.index);
});

test("offscreen nomad mount damage and corpse progress survive worker handoff", () => {
  const worker = createWorkerHarness();
  const mount = createNomadMountState();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit",
    state: { mount: structuredClone(mount), nomadBandit: true },
  }));
  const initialState = worker.tick().find((entry) => entry.type === "updates").updates[0].state;
  assert.equal(initialState.nomadBandit, true);
  const beforeDamage = structuredClone(initialState.mount);
  assert.equal(beforeDamage.health, 100);
  damageNomadMount(mount, 20, 2);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount: structuredClone(mount) }],
  });
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount: beforeDamage }],
  });
  assert.equal(worker.getSimulationState(1).mount.health, 80);
  damageNomadMount(mount, 80, 2);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 1, mount: structuredClone(mount) }],
  });
  assert.equal(worker.getSimulationState(1).mount.health, 80);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount: structuredClone(mount) }],
  });
  const updated = worker.tick().find((entry) => entry.type === "updates").updates[0].state.mount;
  assert.equal(updated.phase, "dead");
  assert.equal(updated.health, 0);
  assert.equal(updated.corpseRemaining, 1.5);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, mount: structuredClone(mount) }],
  });
  assert.equal(worker.getSimulationState(1).mount.corpseRemaining, 1.5);
  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.publish().messages.find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.nomadBandit, true);
  assert.equal(wake.state.mount.corpseRemaining, 1.5);
  assert.equal(wake.state.mount.revision, mount.revision);
});

test("adding and removing a camp synchronizes navigation and sight for sleeping NPCs", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation();
  simulation.navigation.boxes = [
    { sceneObjectId: "bandit-camp-0" },
    { sceneObjectId: "bandit-camp-1" },
  ];
  simulation.navigation.lineOfSightBoxes = [
    { sceneObjectId: "bandit-camp-0" },
    { sceneObjectId: "other" },
  ];
  worker.dispatch(simulation);
  worker.dispatch({
    type: "add-scene-obstacle",
    boxes: [{ sceneObjectId: "bandit-camp-2" }],
    lineOfSightBoxes: [{ sceneObjectId: "bandit-camp-2" }],
  });
  let navigation = worker.getSimulationState(simulation.index).navigation;
  assert.equal(navigation.boxes.length, 3);
  assert.equal(navigation.lineOfSightBoxes.length, 3);
  assert.equal(navigation.boxes[2].sceneObjectId, "bandit-camp-2");
  worker.dispatch({ type: "remove-scene-obstacle", id: "bandit-camp-0" });
  navigation = worker.getSimulationState(simulation.index).navigation;
  assert.equal(navigation.boxes.length, 2);
  assert.equal(navigation.boxes[0].sceneObjectId, "bandit-camp-1");
  assert.equal(navigation.lineOfSightBoxes.length, 2);
  assert.equal(navigation.lineOfSightBoxes[0].sceneObjectId, "other");
});

test("scene obstacles registered before a sleeping NPC are applied to its navigation", () => {
  const worker = createWorkerHarness();
  const boxes = [{
    sceneObjectId: "bandit-camp-0",
    minX: 105, maxX: 109, minY: 0, maxY: 3, minZ: 197, maxZ: 203,
  }];
  worker.dispatch({
    type: "add-scene-obstacle",
    id: "bandit-camp-0",
    boxes,
    lineOfSightBoxes: boxes,
  });
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    banditCampId: 0,
    banditCampMode: "village-raid",
    x: 100,
    z: 200,
    campRaidVillageX: 220,
    campRaidVillageZ: 200,
    goalX: 220,
    goalZ: 200,
    aiState: "village-raid",
    route: [],
  }));

  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(
    simulation.navigation.boxes.some(
      (box) => box.sceneObjectId === "bandit-camp-0",
    ),
  );
  assert.ok(
    simulation.navigation.lineOfSightBoxes.some(
      (box) => box.sceneObjectId === "bandit-camp-0",
    ),
  );
  assert.equal(
    worker.isWalkable(simulation.navigation, 107, 200),
    false,
  );
  assert.equal(
    worker.isSegmentWalkable(simulation.navigation, 100, 200, 136, 200),
    false,
  );
  assert.ok(simulation.path.length > 0);
  let previousX = simulation.x;
  let previousZ = simulation.z;
  for (const waypoint of simulation.path) {
    assert.equal(
      worker.isSegmentWalkable(
        simulation.navigation,
        previousX,
        previousZ,
        waypoint.x,
        waypoint.z,
      ),
      true,
    );
    previousX = waypoint.x;
    previousZ = waypoint.z;
  }

  worker.dispatch({
    type: "remove-scene-obstacle",
    id: "bandit-camp-0",
  });
  assert.equal(
    worker.isWalkable(simulation.navigation, 107, 200),
    true,
  );
});

test("relocating a horse replaces its offscreen navigation and sight obstacles", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation();
  simulation.navigation.boxes = [
    { sceneObjectId: "central-lord-horse", minX: 1 },
    { sceneObjectId: "other", minX: 3 },
  ];
  simulation.navigation.lineOfSightBoxes = [
    { sceneObjectId: "central-lord-horse", minX: 1 },
    { sceneObjectId: "other", minX: 3 },
  ];
  worker.dispatch(simulation);
  worker.dispatch({
    type: "add-scene-obstacle", id: "central-lord-horse",
    boxes: [{ sceneObjectId: "central-lord-horse", minX: 8 }],
    lineOfSightBoxes: [{ sceneObjectId: "central-lord-horse", minX: 8 }],
  });
  const navigation = worker.getSimulationState(simulation.index).navigation;
  assert.deepEqual(Array.from(navigation.boxes, (box) => box.minX), [3, 8]);
  assert.deepEqual(Array.from(navigation.lineOfSightBoxes, (box) => box.minX), [3, 8]);
});

test("offscreen camp bandits keep their routine across a wake and sleep handoff", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    x: 100, z: 200, groundY: 0,
    role: "bandit", faction: "bandit",
    banditCampId: 0, banditCampMode: "camp",
    campX: 100, campZ: 200, campSlot: 0, campRandomState: 42,
    campActivity: null, campTaskPhase: "travel", campTaskTimer: 0,
    campGoalX: 100, campGoalZ: 200,
    thought: "舊的想法", thoughtTimer: 2, interactionThoughtTimer: 2,
    goalX: 100, goalZ: 200, anchorX: 100, anchorZ: 200,
    route: [], targetCastleId: null, enteredCity: false,
  });
  worker.dispatch(initial);
  const first = worker.tick().find((message) => message.type === "updates").updates[0];
  assert.ok(first.state.campActivity);
  assert.equal(first.state.banditCampId, 0);
  assert.equal(first.state.thoughtTimer, 1.5);
  assert.ok(Math.hypot(first.x - 100, first.z - 200) <= 12.5);
  worker.dispatch({ type: "wake", index: initial.index, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.campActivity, first.state.campActivity);
  assert.equal(wake.state.campTaskTimer, first.state.campTaskTimer);
  assert.equal(wake.state.thoughtTimer, first.state.thoughtTimer);
  worker.dispatch({
    ...initial,
    state: wake.state,
    x: wake.x,
    z: wake.z,
    groundY: wake.groundY,
    goalX: wake.goalX,
    goalZ: wake.goalZ,
  });
  const resumed = worker.tick().find((message) => message.type === "updates").updates[0];
  assert.equal(resumed.state.campActivity, wake.state.campActivity);
  assert.ok(resumed.state.campTaskTimer < wake.state.campTaskTimer);
  assert.equal(resumed.state.thoughtTimer, 1);
  assert.ok(Math.hypot(resumed.x - 100, resumed.z - 200) <= 12.5);
});

test("offscreen camp raid orders preserve position and combat across handoff", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 100, z: 200, groundY: 0,
    role: "bandit", faction: "bandit", generation: 4,
    banditCampId: 0, banditCampMode: "camp",
    campX: 100, campZ: 200, campSlot: 0,
    campRandomState: 42, goalX: 101, goalZ: 200, route: [],
  }));
  const combatTarget = { index: 8, alive: true };
  worker.setSimulationState(1, {
    x: 104, z: 203, health: 27, combatTarget, combatActive: true,
    path: [{ x: 101, z: 200 }], pathGoalKey: "101.0:200.0",
  });
  const order = {
    campOrderRevision: 1, banditCampMode: "village-raid",
    goalX: 120, goalZ: 210, targetCastleId: null,
    campRaidVillageX: 120, campRaidVillageZ: 210,
    factionExpedition: false,
  };
  worker.dispatch({ type: "bandit-camp-order", index: 1, generation: 4, order });
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.x, 104);
  assert.equal(simulation.z, 203);
  assert.equal(simulation.health, 27);
  assert.equal(simulation.combatTarget, combatTarget);
  assert.equal(simulation.combatActive, true);
  assert.equal(simulation.banditCampMode, "village-raid");
  assert.equal(simulation.campOrderRevision, 1);
  assert.equal(simulation.goalX, 120);
  assert.equal(simulation.path.length, 0);

  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 3,
    order: { ...order, campOrderRevision: 2, goalX: 999 },
  });
  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 4,
    order: { ...order, goalX: 999 },
  });
  assert.equal(simulation.goalX, 120);
  worker.dispatch({ type: "wake", index: 1, generation: 4 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.x, 104);
  assert.equal(wake.z, 203);
  assert.equal(wake.state.banditCampMode, "village-raid");
  assert.equal(wake.state.campOrderRevision, 1);
});

test("offscreen camp raiders travel to the village and return without teleporting", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
    x: 100, z: 200, groundY: 0, campX: 100, campZ: 200,
    campRandomState: 42, campSlot: 0, route: [], targetCastleId: null,
    taskPhase: "act", taskTimer: 12, campActivity: "eat",
    campTaskPhase: "act", campTaskTimer: 10, stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 0,
    order: {
      campOrderRevision: 1, banditCampMode: "village-raid", aiState: "village-raid",
      goalX: 120, goalZ: 200, campRaidVillageX: 120, campRaidVillageZ: 200,
      targetCastleId: null,
    },
  });
  worker.setSimulationState(1, {
    aiState: "camp-patrol",
    goalX: 100,
    goalZ: 200,
    route: [{ x: 100, z: 200 }],
    taskPhase: "act",
    campActivity: "eat",
    campTaskPhase: "act",
    stationaryAtGoal: true,
  });
  worker.tick();
  const firstMove = worker.getSimulationState(1);
  assert.equal(firstMove.aiState, "village-raid");
  assert.equal(firstMove.goalX, 120);
  assert.equal(firstMove.goalZ, 200);
  assert.equal(firstMove.route.length, 0);
  assert.equal(firstMove.taskPhase, "travel");
  assert.equal(firstMove.taskTimer, 0);
  assert.equal(firstMove.campActivity, null);
  assert.equal(firstMove.campTaskPhase, "travel");
  assert.equal(firstMove.campTaskTimer, 0);
  assert.equal(firstMove.stationaryAtGoal, false);
  assert.ok(firstMove.x > 100);
  let previousX = firstMove.x;
  for (let i = 0; i < 12; i += 1) {
    worker.tick();
    const currentX = worker.getSimulationState(1).x;
    assert.ok(currentX - previousX <= 1.01);
    previousX = currentX;
  }
  assert.ok(previousX > 108);
  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 0,
    order: {
      campOrderRevision: 2, banditCampMode: "return", aiState: "camp-return",
      goalX: 100, goalZ: 200, targetCastleId: null,
    },
  });
  for (let i = 0; i < 12; i += 1) worker.tick();
  assert.ok(worker.getSimulationState(1).x < 102);
});

test("offscreen raiders do not pursue civilians outside an empty village", () => {
  for (const overrides of [
    {
      role: "bandit",
      faction: "bandit",
      banditCampId: 0,
      banditCampMode: "village-raid",
      campRaidVillageX: 0,
      campRaidVillageZ: 0,
    },
    {
      role: "bandit",
      faction: "nomad-bandit",
      nomadInvasionBatchId: 1,
      nomadInvasionMode: "raid",
      nomadInvasionGoalX: 0,
      nomadInvasionGoalZ: 0,
    },
  ]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      ...overrides,
      x: 59,
      z: 0,
      goalX: 0,
      goalZ: 0,
      route: [],
      villageHuntActive: true,
      villageWorkPoints: [{ x: 0, z: 0 }],
      campRaidVillageX: 0,
      campRaidVillageZ: 0,
      campX: -100,
      campZ: 0,
    }));
    syncTypedCombatants(worker, [{
      index: 2,
      alive: true,
      role: "civilian",
      faction: "civilian",
      weaponType: 0,
      x: 81,
      z: 0,
    }]);

    const result = worker.tick().find((message) => message.type === "updates");
    assert.equal(result.updates[0].state.villageHuntActive, false);
    assert.equal(result.updates[0].state.targetIndex, -1);
    assert.equal(result.actions.some((action) => action.targetIndex === 2), false);
    syncTypedCombatants(worker, [{
      index: 2, alive: true, role: "civilian", faction: "civilian",
      weaponType: 0, x: 80, z: 0,
    }]);
    const nearbyResult = worker.tick().find((message) => message.type === "updates");
    assert.equal(nearbyResult.updates[0].state.villageHuntActive, true);
    assert.equal(nearbyResult.updates[0].state.targetIndex, 2);
  }
});

test("worker wake transfers the complete current navigation path", () => {
  const worker = createWorkerHarness();
  const path = Array.from({ length: 12 }, (_, index) => ({
    x: index + 1,
    z: (index + 1) * 2,
  }));
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    goalX: 12,
    goalZ: 24,
    route: [],
    handoffPath: path,
  }));
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");

  assert.ok(wake.pathBuffer instanceof ArrayBuffer);
  const coordinates = Array.from(new Float64Array(wake.pathBuffer));
  assert.deepEqual(coordinates, path.flatMap(({ x, z }) => [x, z]));
  assert.ok(worker.getLastTransfers().includes(wake.pathBuffer));
});

test("offscreen NPCs sidestep a nearby obstacle before starting a path search", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "soldier",
    faction: "lord",
    aiState: "patrol",
    x: 0,
    z: 0,
    goalX: 10,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 4, maxX: 5, minY: 0, maxY: 4, minZ: -1, maxZ: 1 }],
    },
  }));

  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(simulation.stuckDetour);
  assert.ok(Math.hypot(simulation.x, simulation.z) > 0);
  assert.notEqual(simulation.z, 0);
  assert.equal(worker.pathFindCalls(), 0);
});

test("offscreen camp bandits and villagers use full paths around large static obstacles", () => {
  for (const scenario of [
    {
      name: "camp",
      x: 100, z: 200,
      overrides: {
        role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
        campX: 100, campZ: 200, campSlot: 0, campRandomState: 42,
        campActivity: "patrol", campTaskPhase: "travel", campTaskTimer: 30,
        campGoalX: 114, campGoalZ: 200, aiState: "camp-patrol",
      },
    },
    {
      name: "village",
      x: 20, z: -160,
      overrides: {
        role: "civilian", profession: "citizen", aiState: "village-work",
        taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
      },
    },
  ]) {
    const worker = createWorkerHarness();
    const { x, z } = scenario;
    worker.dispatch({
      type: "static-obstacles",
      bounds: new Float64Array([x + 5, x + 9, 0, 3, z - 3, z + 3]),
    });
    worker.dispatch(createSimulation({
      x, z, goalX: x + 14, goalZ: z, route: [], ...scenario.overrides,
    }));
    let planned = false;
    let arrived = false;
    for (let tick = 0; tick < 30; tick += 1) {
      worker.tick();
      const state = worker.getSimulationState(1);
      assert.equal(worker.isWalkable(state.navigation, state.x, state.z), true, scenario.name);
      if (state.path.length > 1 && !state.stuckDetour) planned = true;
      if (Math.hypot(state.x - (x + 14), state.z - z) < 0.9) {
        arrived = true;
        break;
      }
    }
    assert.ok(planned, `${scenario.name} must use a complete path`);
    assert.ok(arrived, `${scenario.name} must reach its destination`);
  }
});

test("offscreen camp bandits adopt the reachable endpoint when an activity goal is inside an obstacle", () => {
  const worker = createWorkerHarness();
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([106, 110, 0, 3, 198, 202]),
  });
  worker.dispatch(createSimulation({
    x: 100, z: 200, goalX: 108, goalZ: 200, route: [],
    role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
    campX: 100, campZ: 200, campSlot: 0, campRandomState: 42,
    campActivity: "patrol", campTaskPhase: "travel", campTaskTimer: 30,
    campGoalX: 108, campGoalZ: 200, aiState: "camp-patrol",
  }));

  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.notDeepEqual(
    { x: simulation.goalX, z: simulation.goalZ },
    { x: 108, z: 200 },
  );
  assert.deepEqual(
    { x: simulation.campGoalX, z: simulation.campGoalZ },
    { x: simulation.goalX, z: simulation.goalZ },
  );
  assert.equal(
    worker.isWalkable(simulation.navigation, simulation.goalX, simulation.goalZ),
    true,
  );
  assert.ok(simulation.path.length > 0);

  for (let tick = 0; tick < 30; tick += 1) {
    if (worker.getSimulationState(1).campTaskPhase === "act") break;
    worker.tick();
  }
  assert.equal(worker.getSimulationState(1).campTaskPhase, "act");
});

test("offscreen villagers do not replace a large-obstacle path with a road shortcut", () => {
  const worker = createWorkerHarness();
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([-2, 2, 0, 3, -184, -180]),
  });
  worker.dispatch(createSimulation({
    x: 6, z: -140, goalX: 0, goalZ: -200, route: [],
    role: "civilian", profession: "citizen", aiState: "village-work",
    taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
  }));
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.ok(state.path.length > 1);
  assert.deepEqual({ ...state.path[state.path.length - 1] }, { x: 0, z: -200 });
});

test("offscreen garrison paths treat every central tower as a static obstacle", () => {
  const worker = createWorkerHarness();
  const wallEdge = 120 * world.fortificationFootprintScale;
  const sideTowerX = 20 * world.fortificationScale;
  const positions = [
    { x: -wallEdge, z: -wallEdge },
    { x: wallEdge, z: -wallEdge },
    { x: -wallEdge, z: wallEdge },
    { x: wallEdge, z: wallEdge },
    { x: -sideTowerX, z: -wallEdge },
    { x: sideTowerX, z: -wallEdge },
  ];
  const towerBoxes = createCentralTowerNavigationCollisionBoxes({
    positions,
    outerRadius: 10 * world.fortificationScale,
    upperOuterRadius: 8.5 * world.fortificationScale,
    wallTopY: 6,
    passageTopY: 7,
    bodyHeight: 30 * world.fortificationScale,
    topY: 9,
    passageHalfAngle: 0.1,
  });
  sendStaticObstacles({ postMessage: (message) => worker.dispatch(message) }, towerBoxes);
  const job = {
    centralWall: null,
    avoidPatrolBuildings: false,
    garrisonInterior: {
      x: 0, z: 0, halfExtent: 100, groundY: 0,
      rotationCosine: 1, rotationSine: 0,
    },
    radius: 0.3,
    height: 1.8,
    patrolBuildingBoxes: [],
    patrolOriginX: 0,
    patrolOriginZ: 0,
  };
  for (const tower of positions) {
    assert.equal(
      worker.isWalkable(job, tower.x + 10 * world.fortificationScale, tower.z),
      false,
    );
  }
});

test("offscreen camp and village NPCs preserve time-sliced obstacle searches", () => {
  for (const overrides of [
    {
      role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
      campX: -8, campZ: 0, campSlot: 0, campRandomState: 42,
      campActivity: "patrol", campTaskPhase: "travel", campTaskTimer: 30,
      campGoalX: 8, campGoalZ: 0, aiState: "camp-patrol",
    },
    {
      role: "civilian", profession: "citizen", aiState: "village-work",
      taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
    },
  ]) {
    const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
    worker.dispatch({
      type: "static-obstacles",
      bounds: new Float64Array([-2, 2, 0, 3, -3, 3]),
    });
    worker.dispatch(createSimulation({
      x: -8, z: 0, goalX: 8, goalZ: 0, route: [], ...overrides,
    }));
    worker.tick();
    assert.equal(worker.pendingPaths(), 1);
    for (let tick = 0; tick < 10; tick += 1) worker.tick();
    assert.equal(worker.pendingPaths(), 1);
    let slices = 0;
    while (worker.pendingPaths() && slices < 10000) {
      assert.equal(worker.runScheduled(), true);
      slices += 1;
    }
    assert.equal(worker.pendingPaths(), 0);
    assert.ok(worker.getSimulationState(1).path.length > 1);
  }
});

test("offscreen camp patrol replans when a large scene obstacle is registered", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 100, z: 200, goalX: 114, goalZ: 200, route: [],
    role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
    campX: 100, campZ: 200, campSlot: 0, campRandomState: 42,
    campActivity: "patrol", campTaskPhase: "travel", campTaskTimer: 30,
    campGoalX: 114, campGoalZ: 200, aiState: "camp-patrol",
  }));
  worker.dispatch({
    type: "add-scene-obstacle", id: "camp-tent",
    boxes: [{ sceneObjectId: "camp-tent", minX: 105, maxX: 109, minY: 0, maxY: 3, minZ: 197, maxZ: 203 }],
    lineOfSightBoxes: [],
  });
  let arrived = false;
  for (let tick = 0; tick < 30; tick += 1) {
    worker.tick();
    const state = worker.getSimulationState(1);
    assert.equal(worker.isWalkable(state.navigation, state.x, state.z), true);
    if (Math.hypot(state.x - 114, state.z - 200) < 0.9) {
      arrived = true;
      break;
    }
  }
  assert.ok(arrived);
});

test("failed raid pathfinding does not replace the village goal with camp wandering", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    banditCampId: 0,
    banditCampMode: "village-raid",
    x: 0,
    z: 0,
    campX: 0,
    campZ: 0,
    campRaidVillageX: 10,
    campRaidVillageZ: 0,
    goalX: 10,
    goalZ: 0,
    aiState: "village-raid",
    route: [],
    navigation: {
      radius: 0.3,
      cellSize: 1,
      maxNodes: 0,
      maxMargin: 6,
      boxes: [{ minX: 4, maxX: 6, minY: 0, maxY: 4, minZ: -2, maxZ: 2 }],
      obstacles: [],
      doorRectangles: [],
      terrain: {
        formula: "layered-hill",
        plateauRadius: 1000,
        slopeEndRadius: 1200,
        outerDepth: 0,
        maxStepHeight: 0.35,
      },
    },
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.banditCampMode, "village-raid");
  assert.equal(simulation.goalX, 10);
  assert.equal(simulation.goalZ, 0);
  assert.equal(simulation.aiState, "village-raid");
  assert.equal(simulation.path.length, 0);
});

test("offscreen village raiders continue from a reachable point when the raid goal is blocked", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    banditCampId: 0,
    banditCampMode: "village-raid",
    x: 0,
    z: 0,
    campRaidVillageX: 10,
    campRaidVillageZ: 0,
    goalX: 10,
    goalZ: 0,
    aiState: "village-raid",
    route: [],
    villageWorkPoints: [{ x: 10, z: -10 }, { x: 10, z: 10 }],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 9, maxX: 11, minY: 0, maxY: 4, minZ: -1, maxZ: 1 }],
    },
  }));

  worker.tick();
  let simulation = worker.getSimulationState(1);
  assert.notEqual(simulation.goalX, 10);
  assert.ok(simulation.x > 0);

  for (let i = 0; i < 12; i += 1) worker.tick();
  simulation = worker.getSimulationState(1);
  assert.ok(Number.isSafeInteger(simulation.villageRaidWanderStep));
  assert.notEqual(simulation.goalZ, 0);
  assert.ok(simulation.x > 0);
});

test("offscreen village wandering continues through a wake and sleep handoff", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "bandit", faction: "bandit", banditCampId: 0,
    banditCampMode: "village-raid", aiState: "village-raid",
    x: 0, z: 0, campRaidVillageX: 0, campRaidVillageZ: 0,
    goalX: 0, goalZ: 0, route: [],
    villageWorkPoints: [{ x: -12, z: -10 }, { x: 12, z: 10 }],
  });
  worker.dispatch(initial);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(Number.isSafeInteger(simulation.villageRaidWanderStep));
  assert.notEqual(simulation.goalZ, 0);
  const goalZ = simulation.goalZ;
  const step = simulation.villageRaidWanderStep;
  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.villageRaidWanderStep, step);
  assert.equal(wake.state.villageRaidWanderZ, goalZ);
  worker.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  worker.tick();
  assert.equal(worker.getSimulationState(1).villageRaidWanderStep, step);
  assert.equal(worker.getSimulationState(1).goalZ, goalZ);
});

test("distant bandit camp orders move toward the destination in bounded path segments", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    banditCampId: 0,
    banditCampMode: "village-raid",
    x: 0,
    z: 0,
    campRaidVillageX: 120,
    campRaidVillageZ: 0,
    goalX: 120,
    goalZ: 0,
    aiState: "village-raid",
    route: [],
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.goalX, 120);
  assert.ok(simulation.x > 0);
  assert.ok(simulation.x <= 1.01);
});

test("village and returning raiders do not switch to a central siege after combat", () => {
  for (const mode of ["village-raid", "return"]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "bandit", faction: "bandit", weaponType: 0,
      banditCampId: 0, banditCampMode: mode,
      x: 0, z: -35, groundY: 0, goalX: 0, goalZ: -100,
      campRaidVillageX: 0, campRaidVillageZ: -100, campX: 20, campZ: 20,
      route: [], targetCastleId: null, centralCastleFaction: "lord",
      centralSiegeWallExtent: 30, centralPostCombatPending: true,
      centralSiegeTarget: { x: 0, z: -30, attackRadius: 2 },
    }));
    worker.tick();
    const simulation = worker.getSimulationState(1);
    assert.equal(simulation.banditCampMode, mode);
    assert.equal(simulation.targetCastleId, null);
    assert.equal(simulation.centralPostCombatPending, false);
  }
});

test("offscreen camp castle orders enter siege mode and survive wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
    x: 45, z: -55, groundY: 0, campX: 45, campZ: -55,
    campRandomState: 42, campSlot: 0, route: [], targetCastleId: null,
    centralSiegeWallExtent: 30, centralGateApproachHalfWidth: 7,
    centralCastleFaction: "lord", centralGateDoorZ: -31,
  }));
  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 0,
    order: {
      campOrderRevision: 1, banditCampMode: "castle-raid", aiState: "approach",
      factionExpedition: false, factionDeparted: false, targetCastleId: "central",
      castleTarget: { x: 0, z: -31, attackRadius: 2 },
      goalX: 0, goalZ: -31,
    },
  });
  const state = worker.getSimulationState(1);
  assert.equal(state.banditCampMode, "castle-raid");
  assert.equal(state.aiState, "approach");
  assert.equal(state.factionExpedition, false);
  assert.equal(state.factionDeparted, false);
  assert.equal(state.targetCastleId, "central");
  assert.equal(state.castleTarget.z, -31);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.banditCampMode, "castle-raid");
});

test("offscreen camp raiders attack their assigned outer castle", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", banditCampId: 0, banditCampMode: "camp",
    x: 0, z: 0, speed: 2, campX: 0, campZ: 0, route: [],
  }));
  worker.dispatch({
    type: "bandit-camp-order", index: 1, generation: 0,
    order: {
      campOrderRevision: 1, banditCampMode: "castle-raid", aiState: "approach",
      factionExpedition: false, factionDeparted: false, targetCastleId: "outer",
      castleTarget: { x: 10, z: 0, attackRadius: 1.4 },
      goalX: 10, goalZ: 0, combatMode: "attack-castle",
    },
  });
  let attacked = false;
  for (let tick = 0; tick < 12; tick += 1) {
    const update = worker.tick().find((message) => message.type === "updates");
    attacked ||= update.actions.some((action) => action.structure?.targetCastleId === "outer");
  }
  assert.equal(attacked, true);
});

test("offscreen bandits report entering hostile but not allied castle zones", () => {
  const worker = createWorkerHarness();
  worker.dispatch({
    type: "bandit-castle-zones",
    castles: [
      { id: "central", x: 0, z: 0, wallHalfExtent: 30, rotationCosine: 1, rotationSine: 0, faction: "lord" },
      { id: "outer", x: 300, z: 0, wallHalfExtent: 30, rotationCosine: 1, rotationSine: 0, faction: "bandit" },
    ],
  });
  worker.dispatch(createSimulation({
    index: 1, x: 75, z: 0, speed: 0, role: "bandit", faction: "nomad-bandit",
    state: { nomadBandit: true, nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
      nomadInvasionGoalX: 100, nomadInvasionGoalZ: 0 },
  }));
  worker.dispatch(createSimulation({
    index: 2, x: 300, z: 0, speed: 0, role: "bandit", faction: "bandit",
    banditCampId: 0, banditCampMode: "return", campX: 350, campZ: 0,
  }));
  const update = worker.tick().find((message) => message.type === "updates");
  const sightings = update.actions.filter((action) => action.worldAction?.type === "bandit-castle-approach");
  assert.equal(sightings.length, 1);
  assert.equal(sightings[0].actorIndex, 1);
  assert.equal(sightings[0].worldAction.castleId, "central");
});

test("offscreen 30 second failsafe relocates a blocked citizen and preserves its goal on wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    x: 0, z: 0, groundY: 0, goalX: 10, goalZ: 0, taskPhase: "travel",
    route: [], stationaryAtGoal: false,
  }));
  for (let i = 0; i < 59; i += 1) worker.updateStuckFailsafe(1, 0.5);
  assert.equal(worker.getSimulationState(1).x, 0);
  worker.updateStuckFailsafe(1, 0.5);
  const simulation = worker.getSimulationState(1);
  assert.ok(Math.hypot(simulation.x, simulation.z) > 0);
  assert.equal(simulation.goalX, 10);
  assert.equal(simulation.path.length, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.goalX, 10);
});

test("offscreen 30 second failsafe covers active goals inside the former 0.8 distance gap", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    x: 0, z: 0, groundY: 0, goalX: 0.6, goalZ: 0, taskPhase: "travel",
    route: [], stationaryAtGoal: false, insideCentralCastle: true,
  }));
  worker.setSimulationState(1, {
    stuckFailsafeSeconds: 29.5,
    stuckFailsafeX: 0,
    stuckFailsafeZ: 0,
  });
  worker.updateStuckFailsafe(1, 0.5);
  const simulation = worker.getSimulationState(1);
  assert.ok(Math.hypot(simulation.x, simulation.z) > 0);
  assert.equal(simulation.goalX, 0.6);
});

test("the 30 second timer survives worker wake and subsequent sleep", () => {
  const initial = createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    x: 0, z: 0, groundY: 0, goalX: 10, goalZ: 0, taskPhase: "travel",
    route: [], stationaryAtGoal: false,
  });
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  for (let i = 0; i < 40; i += 1) worker.updateStuckFailsafe(1, 0.5);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.stuckFailsafeSeconds, 20);
  const visible = { ...wake.state, x: wake.x, z: wake.z };
  for (let i = 0; i < 19; i += 1) updateNPCStuckFailsafe(visible, 0.5, true);
  assert.equal(visible.stuckFailsafeSeconds, 29.5);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: visible.x, z: visible.z, state: visible });
  resumed.updateStuckFailsafe(1, 0.5);
  assert.ok(Math.hypot(resumed.getSimulationState(1).x, resumed.getSimulationState(1).z) > 0);
  assert.equal(resumed.getSimulationState(1).goalX, 10);
});

test("worker publishes precise stuck anchors for ordinary fractional coordinates", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    x: -123.456789, z: -140.123456, groundY: 0,
    goalX: -113.456789, goalZ: -140.123456, taskPhase: "travel",
    route: [], stationaryAtGoal: false,
  }));
  for (let i = 0; i < 40; i += 1) worker.updateStuckFailsafe(1, 0.5);
  const state = worker.publish().messages.find((message) => message.type === "updates").updates[0].state;
  assert.equal(state.stuckFailsafeSeconds, 20);
  assert.equal(state.stuckFailsafeX, -123.456789);
  assert.equal(state.stuckFailsafeZ, -140.123456);
});

test("offscreen workers do not relocate specialists who are performing tasks", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "chef", aiState: "cook",
    x: 0, z: 0, groundY: 0, goalX: 10, goalZ: 0,
    taskPhase: "act", stationaryAtGoal: true,
  }));
  for (let i = 0; i < 80; i += 1) worker.updateStuckFailsafe(1, 0.5);
  assert.equal(worker.getSimulationState(1).x, 0);
  assert.equal(worker.getSimulationState(1).stuckFailsafeSeconds, 0);
});

test("offscreen village citizens flee to the closed gate, then roam inside the castle", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -42, groundY: 0, goalX: 0, goalZ: -42,
    refugeCastleId: "central",
    route: [], targetCastleId: null, enteredCity: false,
    villageGateClosed: true, villageRaidActive: true, refugeRunSpeed: 4,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -42 }, gateFaceZ: -32, gateHalfWidth: 3 },
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{ index: 2, alive: true, role: "bandit", faction: "bandit", x: 4, z: -42, groundY: 0 }],
    states: [],
  });
  for (let i = 0; i < 8; i += 1) worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.refugeState, "flee");
  assert.equal(simulation.aiState, "flee");
  assert.ok(simulation.z > -42 && simulation.z <= -34.2);
  assert.equal(simulation.moving, false);
  worker.dispatch({ type: "sync-states", states: [{ index: 1, villageGateClosed: false }] });
  for (let i = 0; i < 8; i += 1) worker.tick();
  assert.equal(simulation.refugeState, "shelter");
  assert.equal(simulation.aiState, "castle-wander");
  assert.ok(Math.abs(simulation.z) < 29);
  assert.equal(simulation.refugeSafeTimer, 0);
  assert.notEqual(simulation.goalZ, simulation.z);
});

test("sheltered citizens flee opposite a visible bandit and retain that state on wake", () => {
  for (const faction of ["bandit", "nomad-bandit"]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
      x: 0, z: 0, groundY: 0, goalX: 0, goalZ: 0,
      refugeCastleId: "central", refugeState: "shelter", aiState: "castle-wander",
      route: [], targetCastleId: null,
      refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 28 },
      villageReturn: { home: { x: 0, z: -140 }, entry: { x: 0, z: -130 }, gateFaceZ: -32, gateHalfWidth: 3 },
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true, role: "bandit", faction, weaponType: 0,
      x: 4, z: 0, groundY: 0,
    }]);
    worker.tick();
    const simulation = worker.getSimulationState(1);
    assert.equal(simulation.refugeState, "shelter", faction);
    assert.equal(simulation.aiState, "flee", faction);
    assert.equal(simulation.fleeTargetIndex, 2, faction);
    assert.ok(simulation.goalX < 0, faction);
    assert.ok(simulation.x < 0, faction);
    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.equal(wake.state.aiState, "flee", faction);
    assert.equal(wake.state.fleeTargetIndex, 2, faction);
  }
});

test("offscreen fleeing villagers keep outside refuge across hit and visibility handoff until safe", () => {
  const worker = createWorkerHarness();
  const gate = {
    outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25,
    insideHalfExtent: 29, threatRange: 28, castleThreatRadius: 75,
  };
  const village = {
    home: { x: 0, z: -150 }, entry: { x: 0, z: -148 },
    road: { x: 0, z: -140 }, gateFaceZ: -32, gateHalfWidth: 3,
  };
  const initial = createSimulation({
    role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
    x: 0, z: -32, groundY: 0, aiState: "flee", refugeState: "flee",
    refugeCastleId: "central", villageGateClosed: false, refugeGate: gate,
    villageReturn: village, villageWorkPoints: [{ x: 0, z: -150 }],
    centralRefugeAreaUnsafe: true, visionRange: 28, route: [],
  });
  worker.dispatch(initial);
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "nomad-bandit",
    weaponType: 0, x: 0, z: -25, groundY: 0, insideCentralCastle: true,
  }]);
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.refugeState, "outside");
  assert.equal(state.refugeEscapeGoalReady, true);
  assert.ok(Math.hypot(state.goalX, state.goalZ) >= 105);
  assert.ok(Math.hypot(state.goalX, state.goalZ + 150) >= 90);
  const goal = [state.goalX, state.goalZ];
  worker.dispatch({ type: "citizen-refuge", index: 1, generation: 0, refugeGate: gate, villageReturn: village });
  assert.equal(state.refugeState, "outside");
  assert.deepEqual([state.goalX, state.goalZ], goal);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.refugeState, "outside");
  assert.equal(wake.state.refugeEscapeGoalReady, true);
  assert.deepEqual([wake.goalX, wake.goalZ], goal);

  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state, goalX: wake.goalX, goalZ: wake.goalZ });
  resumed.dispatch({ type: "sync-states", centralRefugeAreaUnsafe: true, states: [{ index: 1 }] });
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).refugeState, "outside");
  resumed.dispatch({ type: "sync-states", centralRefugeAreaUnsafe: false, states: [{ index: 1 }] });
  resumed.tick();
  const returned = resumed.getSimulationState(1);
  assert.equal(returned.refugeState, null);
  assert.equal(returned.aiState, "travel-village");
  assert.equal(returned.commutePhase, "village");
  assert.equal(returned.goalZ, village.entry.z);
});

test("offscreen fleeing villagers do not react to an occluded castle enemy", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
    x: 0, z: -32, groundY: 0, aiState: "flee", refugeState: "flee",
    refugeCastleId: "central", villageGateClosed: true, visionRange: 28,
    refugeGate: {
      outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25,
      insideHalfExtent: 29, threatRange: 28, castleThreatRadius: 75,
    },
    villageReturn: { home: { x: 0, z: -150 } },
    villageWorkPoints: [{ x: 0, z: -150 }],
    dynamicLineOfSightBoxes: [{ minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -30, maxZ: -29 }],
    centralRefugeAreaUnsafe: true, route: [],
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "nomad-bandit",
    weaponType: 0, x: 0, z: -25, groundY: 0, insideCentralCastle: true,
  }]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).refugeState, "flee");
});

test("castle commuters flee without teleporting and keep refuge state on wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    aiState: "travel-village", x: 0, z: -140, groundY: 0,
    refugeCastleId: "central", route: [], targetCastleId: null,
    villageGateClosed: true, refugeRunSpeed: 4,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -140 }, gateFaceZ: -32, gateHalfWidth: 3 },
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 4, z: -140, groundY: 0,
  }]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.refugeState, "flee");
  assert.ok(simulation.z >= -140 && simulation.z <= -138);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.refugeState, "flee");
  assert.equal(wake.state.refugeCastleId, "central");
  assert.ok(wake.z < -135);
});

test("offscreen refugees wait through castle battles and commute home after the safe buffer", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    aiState: "castle-wander", taskPhase: "travel",
    x: 0, z: -10, goalX: 0, goalZ: -10,
    refugeCastleId: "central", refugeState: "shelter",
    refugeSafeTimer: 14.9, villageGateClosed: false,
    centralCastleBattleActive: true,
    refugeGate: {
      outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25,
      insideHalfExtent: 29, threatRange: 14,
    },
    villageReturn: {
      entry: { x: 0, z: -41 },
      home: { x: 0, z: -42 },
      road: { x: 0, z: -40 },
      gateAlignmentZ: -33.25,
      gateFaceZ: -32,
      gateHalfWidth: 3,
    },
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.refugeState, "shelter");
  assert.equal(simulation.refugeSafeTimer, 0);
  assert.equal(simulation.aiState, "castle-wander");

  worker.dispatch({
    type: "sync-states",
    centralCastleBattleActive: false,
    states: [{ index: 1 }],
  });
  for (let tick = 0; tick < 32; tick += 1) worker.tick();
  assert.equal(simulation.refugeState, null);
  assert.equal(simulation.aiState, "travel-village");
  const commuteGoalZ = {
    "approach-gate": -25,
    "align-gate": -33.25,
    "cross-gate": -35,
    "leave-gate": -40,
    village: -41,
    "enter-house": -42,
  }[simulation.commutePhase];
  assert.notEqual(commuteGoalZ, undefined);
  assert.equal(simulation.goalX, 0);
  assert.equal(simulation.goalZ, commuteGoalZ);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, villageGateClosed: true }],
  });
  worker.tick();
  assert.equal(simulation.refugeState, "shelter");
  assert.equal(simulation.aiState, "castle-wander");
});

test("offscreen castle citizens keep their own flee speed across handoffs", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    aiState: "fireside", taskPhase: "act", fireSeatIndex: 2,
    speed: 0.6, goalX: 0, goalZ: 0, route: [], citizenThreatRange: 14,
  });
  worker.dispatch(initial);
  const bandit = {
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 4, z: 0, groundY: 0,
  };
  syncTypedCombatants(worker, [bandit]);
  const message = worker.tick().find((entry) => entry.type === "updates");
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.aiState, "flee");
  assert.equal(simulation.fleeTargetIndex, 2);
  const fleeMultiplier = simulation.fleeSpeedMultiplier;
  assert.ok(fleeMultiplier >= 1.75 && fleeMultiplier <= 2.625);
  assert.ok(Math.abs(simulation.x + simulation.speed * fleeMultiplier * 0.5) < 1e-9);
  assert.ok(message.actions.some((action) => action.worldAction?.leaveInPlace));
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.fleeTargetIndex, 2);
  assert.equal(wake.state.fleeSpeedMultiplier, fleeMultiplier);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  syncTypedCombatants(resumed, [bandit]);
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).fleeSpeedMultiplier, fleeMultiplier);
  assert.ok(Math.abs(
    resumed.getSimulationState(1).x - wake.x +
      resumed.getSimulationState(1).speed * fleeMultiplier * 0.5,
  ) < 1e-9);
  syncTypedCombatants(resumed, []);
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).aiState, "wander");
});

test("offscreen recruitment officer fights and returns across a wake handoff", () => {
  const worker = createWorkerHarness();
  const station = { x: 0, z: 0, chairX: 0, chairZ: -1.25, seatZ: -1.25, heading: 0 };
  const initial = createSimulation({
    role: "soldier", faction: "lord", profession: "recruiter", weaponType: 0,
    primaryWeaponType: 0, hunger: 100,
    torchDrawTimer: 0.42, nightStrength: 1,
    recruitmentStation: station, aiState: "recruitment-desk", taskPhase: "act",
    x: 0, z: 0, goalX: 0, goalZ: 0, route: [],
  });

  worker.dispatch(initial);
  worker.tick();
  assert.equal(worker.getSimulationState(1).aiState, "recruitment-desk");
  assert.equal(worker.getSimulationState(1).moving, false);
  assert.equal(worker.getSimulationState(1).z, station.seatZ);
  assert.equal(worker.getSimulationState(1).torchDrawTimer, 0);
  assert.equal(canRecruitFromOfficer({ ...worker.getSimulationState(1), renderActive: false }), false);

  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 4, z: 0, groundY: 0, insideCentralCastle: true,
  }]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).aiState, "engage");
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.aiState, "engage");
  assert.equal(canRecruitFromOfficer({ ...initial, ...wake.state, renderActive: true }), false);

  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  syncTypedCombatants(resumed, []);
  for (let i = 0; i < 20; i += 1) resumed.tick();
  const officer = resumed.getSimulationState(1);
  assert.equal(officer.aiState, "recruitment-desk");
  assert.ok(Math.hypot(officer.x - station.x, officer.z - station.seatZ) <= 0.3);
  assert.equal(officer.moving, false);
  assert.equal(canRecruitFromOfficer({ ...officer, renderActive: true, offscreenWakePending: true }), false);
  assert.equal(canRecruitFromOfficer({ ...officer, renderActive: true, offscreenWakePending: false }), true);
});

test("offscreen seated officer escapes chair collision before combat and retries blocked exits", () => {
  const worker = createWorkerHarness();
  const station = { x: 0, z: 0, seatZ: -1.25, heading: 0 };
  worker.dispatch(createSimulation({
    role: "soldier", faction: "lord", profession: "recruiter",
    recruitmentStation: station, aiState: "recruitment-desk", taskPhase: "act",
    x: 0, z: -1.25, goalX: 0, goalZ: -1.25, route: [],
  }));
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([-10, 10, 0, 3, -10, 10]),
  });
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 4, z: 0, groundY: 0, insideCentralCastle: true,
  }]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).aiState, "recruitment-desk");
  assert.equal(worker.getSimulationState(1).z, station.seatZ);

  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([-0.5, 0.5, 0, 1.5, -1.75, -0.75]),
  });
  worker.tick();
  const officer = worker.getSimulationState(1);
  assert.equal(officer.aiState, "engage");
  assert.ok(Math.hypot(officer.x, officer.z - station.seatZ) >= 0.8);
  assert.equal(worker.isWalkable(officer.navigation, officer.x, officer.z), true);
});

test("offscreen player recruits follow, fight, and resume after a wake handoff", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    playerRecruited: true, isCentralDefender: false, aiState: "follow-player",
    x: 0, z: 0, goalX: 0, goalZ: 0, route: [], groundY: 0,
  });
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    role: "soldier", faction: "lord", weaponType: -1, x: 20, z: 0,
  };
  worker.dispatch(initial);
  syncTypedCombatants(worker, [player]);
  worker.tick();
  let follower = worker.getSimulationState(1);
  assert.equal(follower.aiState, "follow-player");
  assert.equal(follower.x, initial.speed * getNPCSpeedMultiplier(follower) * 0.5);

  const enemy = {
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 8, z: 0, groundY: 0,
  };
  syncTypedCombatants(worker, [player, enemy]);
  worker.tick();
  follower = worker.getSimulationState(1);
  assert.equal(follower.aiState, "engage");
  assert.equal(follower.targetIndex, enemy.index);

  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.aiState, "engage");
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  syncTypedCombatants(resumed, [player]);
  for (let i = 0; i < 30; i += 1) resumed.tick();
  follower = resumed.getSimulationState(1);
  assert.equal(follower.playerRecruited, true);
  assert.equal(follower.aiState, "follow-player");
  assert.ok(Math.hypot(follower.x - player.x, follower.z - player.z) >= PLAYER_RECRUIT_FOLLOW_RANGE - 0.001, `follower=(${follower.x}, ${follower.z}), goal=(${follower.goalX}, ${follower.goalZ})`);
  assert.ok(Math.hypot(follower.x - player.x, follower.z - player.z) <= PLAYER_RECRUIT_FOLLOW_RANGE + 0.01);
  assert.equal(follower.moving, false);
});

test("offscreen enemies target an unarmed normal-mode lord and stop in test mode", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    isCentralDefender: false, x: 0, z: 0, goalX: 10, goalZ: 0, route: [],
  }));
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    invulnerable: false, role: "soldier", faction: "lord",
    weaponType: -1, x: 1.5, z: 0, groundY: 0,
  };
  syncTypedCombatants(worker, [player]);
  const updates = worker.tick();
  let bandit = worker.getSimulationState(1);
  assert.equal(bandit.targetIndex, PLAYER_COMBATANT_INDEX);
  assert.equal(bandit.aiState, "engage");
  assert.ok(updates.some((message) =>
    message.type === "updates" &&
    message.actions?.some((action) => action.targetIndex === PLAYER_COMBATANT_INDEX)));
  player.invulnerable = true;
  syncTypedCombatants(worker, [player]);
  worker.tick();
  bandit = worker.getSimulationState(1);
  assert.notEqual(bandit.targetIndex, PLAYER_COMBATANT_INDEX);
});

test("offscreen recruits keep following a moving player when other NPCs exhaust the path budget", () => {
  const worker = createWorkerHarness();
  for (let index = 1; index <= 4; index += 1) {
    worker.dispatch(createSimulation({
      index, x: -40, z: index * 3, goalX: 20, goalZ: index * 3,
      route: [], enteredCity: true,
    }));
  }
  for (let index = 10; index < 18; index += 1) {
    worker.dispatch(createSimulation({
      index, playerRecruited: true, isCentralDefender: false,
      aiState: "follow-player", enteredCity: true,
      x: 0, z: index - 14, goalX: 0, goalZ: index - 14, route: [],
    }));
  }
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    role: "soldier", faction: "lord", weaponType: -1, x: 30, z: 0,
  };
  for (let tick = 0; tick < 16; tick += 1) {
    player.x += 1;
    syncTypedCombatants(worker, [player]);
    worker.dispatch({
      type: "sync-states",
      states: Array.from({ length: 12 }, (_, i) => ({
        index: i < 4 ? i + 1 : i + 6,
        generation: 0, alive: true, enteredCity: true,
      })),
    });
    worker.tick();
    for (let index = 10; index < 18; index += 1) {
      const recruit = worker.getSimulationState(index);
      assert.equal(recruit.aiState, "follow-player");
      assert.equal(recruit.goalX, player.x, `tick ${tick}, recruit ${index}`);
      assert.equal(recruit.goalZ, player.z, `tick ${tick}, recruit ${index}`);
    }
  }
  for (let index = 10; index < 18; index += 1) {
    const recruit = worker.getSimulationState(index);
    assert.ok(recruit.x > 5, `recruit ${index} remained at ${recruit.x}`);
  }
});

test("offscreen recruit sync does not discard an active follow path", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    playerRecruited: true, isCentralDefender: false,
    aiState: "follow-player", enteredCity: true, route: [],
    goalX: 20, goalZ: 0,
  }));
  syncTypedCombatants(worker, [{
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    role: "soldier", faction: "lord", weaponType: -1, x: 20, z: 0,
  }]);
  worker.tick();
  const recruit = worker.getSimulationState(1);
  assert.ok(recruit.path.length > 0);
  const path = recruit.path;
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, generation: 0, alive: true, enteredCity: true }],
  });
  assert.equal(recruit.path, path);
  assert.ok(recruit.path.length > 0);
});

test("offscreen recruits wait at the player's current position without recovering toward an old goal", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    playerRecruited: true, isCentralDefender: false, aiState: "follow-player",
    x: 0, z: 0, goalX: 20, goalZ: 0, route: [],
  }));
  syncTypedCombatants(worker, [{
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    role: "soldier", faction: "lord", weaponType: -1, x: 1, z: 0,
  }]);
  for (let i = 0; i < 10; i += 1) worker.tick();
  const recruit = worker.getSimulationState(1);
  assert.equal(recruit.goalX, 1);
  assert.equal(recruit.goalZ, 0);
  assert.equal(recruit.x, 0);
  assert.equal(recruit.z, 0);
  assert.equal(recruit.moving, false);
});

test("offscreen recruits navigate around obstacles and resume following after handoff", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    playerRecruited: true, isCentralDefender: false, aiState: "follow-player",
    x: 0, z: 0, goalX: 24, goalZ: 0, route: [],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 8, maxX: 10, minZ: -3, maxZ: 3 }],
    },
  });
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    role: "soldier", faction: "lord", weaponType: -1, x: 24, z: 0,
  };
  worker.dispatch(initial);
  syncTypedCombatants(worker, [player]);
  let maximumDetour = 0;
  for (let i = 0; i < 8; i += 1) {
    worker.tick();
    maximumDetour = Math.max(maximumDetour, Math.abs(worker.getSimulationState(1).z));
  }
  const follower = worker.getSimulationState(1);
  assert.ok(follower.x > 0);
  assert.ok(maximumDetour > 2);
  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.aiState, "follow-player");
  assert.equal(worker.getSimulationState(1), undefined);
  const resumed = createWorkerHarness();
  resumed.dispatch({
    ...initial, x: wake.x, z: wake.z, groundY: wake.groundY,
    goalX: wake.goalX, goalZ: wake.goalZ,
    handoffPath: Array.from(
      { length: wake.pathBuffer.byteLength / 16 },
      (_, index) => ({
        x: new Float64Array(wake.pathBuffer)[index * 2],
        z: new Float64Array(wake.pathBuffer)[index * 2 + 1],
      }),
    ),
    state: wake.state,
  });
  syncTypedCombatants(resumed, [player]);
  for (let i = 0; i < 30; i += 1) resumed.tick();
  const result = resumed.getSimulationState(1);
  assert.equal(result.aiState, "follow-player");
  assert.ok(Math.hypot(result.x - player.x, result.z - player.z) <= PLAYER_RECRUIT_FOLLOW_RANGE + 0.1);
});

test("offscreen villagers route around house collision bounds", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian",
    profession: "citizen",
    aiState: "village-work",
    taskPhase: "travel",
    x: -8,
    z: 0,
    goalX: 8,
    goalZ: 0,
    route: [],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{
        minX: -3.7,
        maxX: 3.7,
        minZ: -3.15,
        maxZ: 3.15,
        minY: 0,
        maxY: 4,
      }],
    },
  }));

  worker.tick();
  assert.equal(worker.getSimulationState(1).stuckDetour, null);
  let maximumDetour = 0;
  for (let index = 0; index < 11; index += 1) {
    worker.tick();
    maximumDetour = Math.max(
      maximumDetour,
      Math.abs(worker.getSimulationState(1).z),
    );
  }

  const villager = worker.getSimulationState(1);
  assert.ok(maximumDetour > 3.15);
  assert.ok(villager.x > -8);
});

test("offscreen recruit map paths transfer all turns only while subscribed", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({ playerRecruited: true }));
  const path = [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 2, z: 0 }];
  for (let i = 1; i <= 12; i += 1) {
    path.push({ x: 2 + Math.floor(i / 2), z: Math.ceil(i / 2) });
  }
  worker.setSimulationState(1, { path });
  worker.dispatch({ type: "recruit-map-paths", enabled: true });
  let result = worker.publish();
  let update = result.messages.find((message) => message.type === "updates").updates[0];
  const packed = new Float32Array(update.recruitMapPath);
  assert.equal(update.path.length, 8);
  assert.ok(packed.length / 2 > 8);
  assert.equal(packed[0], path[0].x);
  assert.equal(packed[1], path[0].z);
  assert.equal(packed[2], path[2].x);
  assert.equal(packed[3], path[2].z);
  assert.equal(packed[packed.length - 2], path[path.length - 1].x);
  assert.equal(packed[packed.length - 1], path[path.length - 1].z);
  assert.equal(result.transfers[0], update.recruitMapPath);
  worker.setSimulationState(1, { alive: false });
  result = worker.publish();
  update = result.messages.find((message) => message.type === "updates").updates[0];
  assert.equal(update.recruitMapPath, null);
  assert.equal(result.transfers.length, 0);
  worker.setSimulationState(1, { alive: true });
  worker.dispatch({ type: "recruit-map-paths", enabled: false });
  result = worker.publish();
  update = result.messages.find((message) => message.type === "updates").updates[0];
  assert.equal(update.recruitMapPath, null);
  assert.equal(result.transfers.length, 0);
});

test("offscreen recruitment officer ignores gate alerts and pursues only enemies inside", () => {
  const worker = createWorkerHarness();
  const station = { x: 0, z: 0, seatZ: -1.25, heading: 0 };
  worker.dispatch(createSimulation({
    role: "soldier", faction: "lord", profession: "recruiter", weaponType: 0,
    primaryWeaponType: 0, isCentralDefender: true, gateUnderAttack: true,
    gateGuardX: 0, gateGuardZ: -25, centralGatePassable: true,
    recruitmentStation: station, aiState: "recruitment-desk", taskPhase: "act",
    x: 0, z: 0, goalX: 0, goalZ: 0, route: [],
  }));
  const enemy = {
    index: 2, alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 4, z: 0, groundY: 0, insideCentralCastle: false,
  };
  syncTypedCombatants(worker, [enemy]);
  worker.dispatch({ type: "sync-states", states: [{
    index: 1, gateUnderAttack: true, gateGuardX: 0, gateGuardZ: -25,
    gateDutyState: "close-gate",
  }] });
  worker.setSimulationState(1, { retaliationTargetIndex: 2, retaliationTimer: 3 });
  worker.tick();
  assert.equal(worker.getSimulationState(1).aiState, "recruitment-desk");
  assert.equal(worker.getSimulationState(1).moving, false);

  syncTypedCombatants(worker, [{ ...enemy, insideCentralCastle: true }]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).aiState, "engage");
  syncTypedCombatants(worker, [enemy]);
  for (let i = 0; i < 20; i += 1) worker.tick();
  const officer = worker.getSimulationState(1);
  assert.equal(officer.aiState, "recruitment-desk");
  assert.equal(officer.combatActive, false);
  assert.ok(Math.hypot(officer.x - station.x, officer.z - station.seatZ) <= 0.3);
});

test("offscreen recruitment officer rejects stale corpse updates after respawn", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    generation: 4, alive: false, role: "soldier", profession: "recruiter",
    recruitmentStation: { x: 0, z: 0, heading: 0 },
    aiState: "dead", route: [],
  });
  worker.dispatch(initial);
  worker.dispatch({ type: "retire-npc", index: 1, generation: 4, retirementId: 7 });
  assert.ok(worker.tick().some((message) => message.type === "retire-npc-ack"));
  worker.dispatch({ type: "activate-slot", index: 1, generation: 5 });
  worker.dispatch({
    ...initial, generation: 5, alive: true,
    aiState: "recruitment-desk", taskPhase: "act",
  });
  worker.dispatch({ type: "sync-states", states: [{
    index: 1, generation: 4, alive: false, remove: true,
  }] });
  worker.tick();
  const officer = worker.getSimulationState(1);
  assert.equal(officer.generation, 5);
  assert.equal(officer.alive, true);
  assert.equal(officer.aiState, "recruitment-desk");
});

test("offscreen refugees use their own running speed after spotting a bandit", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -42, groundY: 0, route: [], refugeCastleId: "central",
    speed: 0.8, villageGateClosed: true,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -42 } },
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "bandit",
    weaponType: 0, x: 4, z: -42, groundY: 0,
  }]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  const fleeMultiplier = simulation.fleeSpeedMultiplier;
  assert.ok(fleeMultiplier >= 1.75 && fleeMultiplier <= 2.625);
  assert.ok(Math.abs(simulation.z + 42 - simulation.speed * fleeMultiplier * 0.5) < 1e-9);
  syncTypedCombatants(worker, []);
  worker.tick();
  assert.equal(simulation.fleeSpeedMultiplier, fleeMultiplier);
});

test("offscreen central citizens flee visible nomads and retain refuge on handoff", () => {
  const worker = createWorkerHarness();
  const gate = { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 28, castleThreatRadius: 75 };
  const village = { home: { x: 0, z: -150 }, entry: { x: 0, z: -148 } };
  const initial = createSimulation({
    role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
    x: 0, z: -42, groundY: 0, route: [], refugeCastleId: null, visionRange: 28,
    refugeGate: gate, villageReturn: village, villageGateClosed: true,
    villageWorkPoints: [{ x: 0, z: -150 }], centralRefugeAreaUnsafe: true,
  });
  worker.dispatch(initial);
  const nomad = {
    index: 2, alive: true, role: "bandit", faction: "nomad-bandit",
    weaponType: 0, x: 4, z: -42, groundY: 0,
  };
  syncTypedCombatants(worker, [nomad]);
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.refugeState, "flee");
  assert.equal(state.refugeCastleId, "central");
  assert.equal(state.fleeTargetIndex, 2);
  assert.ok(state.z > -42);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.refugeState, "flee");
  assert.equal(wake.state.fleeTargetIndex, 2);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  syncTypedCombatants(resumed, [nomad]);
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).refugeState, "flee");
});

test("offscreen central citizens escape outside when a visible nomad is inside", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
    x: 0, z: -10, groundY: 0, route: [], refugeCastleId: null, visionRange: 28,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 28, castleThreatRadius: 75 },
    villageReturn: { home: { x: 0, z: -150 }, entry: { x: 0, z: -148 } },
    villageWorkPoints: [{ x: 0, z: -150 }], centralRefugeAreaUnsafe: true,
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, role: "bandit", faction: "nomad-bandit",
    weaponType: 0, x: 4, z: -10, groundY: 0,
  }]);
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.refugeState, "outside");
  assert.equal(state.refugeEscapeGoalReady, true);
  assert.ok(Math.hypot(state.goalX, state.goalZ) >= 105);
  const goal = [state.goalX, state.goalZ];
  worker.tick();
  assert.deepEqual([state.goalX, state.goalZ], goal);
});

test("offscreen citizens do not start nomad refuge through walls or beyond vision", () => {
  for (const blocked of [true, false]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "civilian", profession: "citizen", faction: "civilian", weaponType: -1,
      x: 0, z: -42, groundY: 0, route: [], refugeCastleId: null, visionRange: 12,
      refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 12 },
      villageReturn: { home: { x: 0, z: -150 } },
      dynamicLineOfSightBoxes: blocked
        ? [{ minX: 1, maxX: 2, minY: 0, maxY: 3, minZ: -44, maxZ: -40 }]
        : [],
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true, role: "bandit", faction: "nomad-bandit",
      weaponType: 0, x: blocked ? 4 : 20, z: -42, groundY: 0,
    }]);
    worker.tick();
    assert.ok(!worker.getSimulationState(1).refugeState);
  }
});

test("offscreen citizen vision follows the soldier range and illumination updates", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -42, groundY: 0, route: [], refugeCastleId: "central",
    visionRange: 11.2, refugeRunSpeed: 1.2, villageGateClosed: true,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 28 },
    villageReturn: { home: { x: 0, z: -42 } },
  }));
  const bandit = {
    index: 2, alive: true, role: "bandit", faction: "bandit", weaponType: 0,
    x: 20, z: -42, groundY: 0, visibilityRange: 0,
  };
  syncTypedCombatants(worker, [bandit]);
  worker.tick();
  assert.ok(!worker.getSimulationState(1).refugeState);
  syncTypedCombatants(worker, [{ ...bandit, visibilityRange: 10 }]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).refugeState, "flee");
  assert.equal(worker.getSimulationState(1).fleeTargetIndex, 2);
});

test("an offscreen hit starts refuge without sight and survives stale sync and wake", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "civilian", profession: "artisan", weaponType: -1,
    x: 0, z: -42, groundY: 0, route: [], refugeCastleId: null,
    visionRange: 28, refugeRunSpeed: 1.2, villageGateClosed: true,
  });
  const gate = { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 28 };
  worker.dispatch(initial);
  worker.dispatch({ type: "citizen-refuge", index: 1, generation: 1, refugeGate: gate, villageReturn: null });
  assert.ok(!worker.getSimulationState(1).refugeState);
  worker.dispatch({ type: "citizen-refuge", index: 1, generation: 0, refugeGate: gate, villageReturn: null });
  worker.dispatch({ type: "sync-states", states: [{ index: 1, refugeGate: null }] });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.refugeState, "flee");
  assert.equal(simulation.refugeCastleId, "central");
  assert.ok(simulation.z > -42);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.refugeState, "flee");
  assert.equal(wake.state.refugeCastleId, "central");
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state, refugeGate: gate });
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).refugeState, "flee");
  assert.ok(resumed.getSimulationState(1).z > wake.z);
});

test("offscreen refuge persists while the village is threatened and survives wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -25, groundY: 0, route: [],
    refugeState: "shelter", refugeCastleId: "central", refugeSafeTimer: 0,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -42 } },
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{ index: 2, alive: true, role: "bandit", faction: "bandit", x: 0, z: -45, groundY: 0 }],
    states: [],
  });
  for (let i = 0; i < 40; i += 1) worker.tick();
  assert.equal(worker.getSimulationState(1).refugeState, "shelter");
  assert.equal(worker.getSimulationState(1).refugeSafeTimer, 0);
  worker.dispatch({ type: "sync", combatants: [], states: [] });
  for (let i = 0; i < 10; i += 1) worker.tick();
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.refugeState, "shelter");
  assert.equal(wake.state.refugeCastleId, "central");
  assert.equal(wake.state.refugeSafeTimer, 5);
  worker.dispatch({ ...createSimulation({ role: "civilian", profession: "citizen", weaponType: -1 }), state: wake.state, x: wake.x, z: wake.z });
  for (let i = 0; i < 20; i += 1) worker.tick();
  assert.equal(worker.getSimulationState(1).refugeState, null);
  assert.equal(worker.getSimulationState(1).refugeCastleId, "central");
});

test("offscreen shelter remains active during a village raid even without nearby bandits", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -25, groundY: 0, route: [],
    refugeState: "shelter", refugeCastleId: "central", refugeSafeTimer: 10,
    villageRaidActive: true,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -42 } },
  }));
  for (let i = 0; i < 40; i += 1) worker.tick();
  assert.equal(worker.getSimulationState(1).refugeState, "shelter");
  assert.equal(worker.getSimulationState(1).refugeSafeTimer, 0);
});

test("village raid changes reach existing offscreen refugees", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", weaponType: -1,
    x: 0, z: -25, groundY: 0, route: [],
    refugeState: "shelter", refugeCastleId: "central", refugeSafeTimer: 10,
    villageRaidActive: false,
    refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
    villageReturn: { home: { x: 0, z: -42 } },
  }));
  worker.dispatch({ type: "sync-states", villageRaidActive: true, states: [{ index: 1 }] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).refugeSafeTimer, 0);
  worker.dispatch({ type: "sync-states", villageRaidActive: false, states: [{ index: 1 }] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).refugeSafeTimer, 0.5);
});

test("offscreen villagers do not flee friendly garrisons or unseen bandits", () => {
  for (const [occupationGarrison, blocked] of [[true, false], [false, true]]) {
    const worker = createWorkerHarness();
    const navigation = createSimulation().navigation;
    if (blocked) {
      navigation.lineOfSightBoxes = [
        { minX: 1, maxX: 2, minZ: -1, maxZ: 1, minY: 0, maxY: 3 },
      ];
    }
    worker.dispatch(createSimulation({
      role: "civilian", profession: "citizen", weaponType: -1,
      x: 0, z: 0, groundY: 0, route: [], navigation, refugeCastleId: "central",
      refugeGate: { outsideX: 0, outsideZ: -35, insideX: 0, insideZ: -25, insideHalfExtent: 29, threatRange: 14 },
      villageReturn: { home: { x: 0, z: -42 } },
    }));
    worker.dispatch({
      type: "sync",
      combatants: [{ index: 2, alive: true, role: "bandit", faction: "bandit", occupationGarrison, x: 3, z: 0, groundY: 0 }],
      states: [],
    });
    worker.tick();
    assert.ok(!worker.getSimulationState(1).refugeState);
  }
});

test("an unreachable camp goal remains in travel and recovers without teleporting", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    x: 100, z: 200, groundY: 0,
    role: "bandit", faction: "bandit",
    banditCampId: 0, banditCampMode: "camp",
    campX: 100, campZ: 200, campSlot: 0, campRandomState: 42,
    campActivity: "eat", campTaskPhase: "travel", campTaskTimer: 30,
    campGoalX: 110, campGoalZ: 200, taskPhase: "travel",
    goalX: 110, goalZ: 200, anchorX: 100, anchorZ: 200,
    route: [], targetCastleId: null, enteredCity: false,
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 98, maxX: 112, minZ: 198, maxZ: 202, minY: -1, maxY: 3 }],
    },
  });
  worker.dispatch(initial);
  for (let tick = 0; tick < 10; tick += 1) {
    worker.tick();
    const state = worker.getSimulationState(initial.index);
    assert.equal(state.campTaskPhase, "travel");
    assert.equal(state.taskPhase, "travel");
    assert.equal(state.x, 100);
    assert.equal(state.z, 200);
  }
  assert.ok(worker.getSimulationState(initial.index).campTaskTimer < 30);
});

test("offscreen bandits in every camp mode attack nearby citizens", () => {
  for (const mode of ["village-raid", "camp", "return"]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: 0, z: -175, groundY: 0, role: "bandit", faction: "bandit",
      banditCampId: 0, banditCampMode: mode,
      campRaidVillageX: 0, campRaidVillageZ: -175,
      campX: 0, campZ: -175, campSlot: 0, campRandomState: 42,
      campActivity: null, campTaskPhase: "travel", campTaskTimer: 0,
      campGoalX: 0, campGoalZ: -175,
      goalX: 0, goalZ: -175, route: [], targetCastleId: null,
      enteredCity: false,
    }));
    syncTypedCombatants(worker, [{
        index: 2, role: "civilian", faction: "civilian", alive: true,
        x: 0, z: -174, groundY: 0, weaponType: -1,
    }]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.ok(update.actions.some((action) => action.targetIndex === 2), mode);
  }
});

test("village-raiding bandits and nomads pursue fleeing citizens and retarget", () => {
  for (const faction of ["bandit", "nomad-bandit"]) {
    const worker = createWorkerHarness();
    const initial = createSimulation({
      x: 0, z: -175, groundY: 0,
      role: "bandit", faction, weaponType: 0,
      banditCampId: faction === "bandit" ? 0 : null,
      banditCampMode: faction === "bandit" ? "village-raid" : null,
      nomadInvasionBatchId: faction === "nomad-bandit" ? 1 : -1,
      nomadInvasionMode: faction === "nomad-bandit" ? "raid" : null,
      villageWorkPoints: [{ x: 0, z: -175 }, { x: 0, z: -160 }],
      goalX: 0, goalZ: -175, route: [], targetCastleId: null,
    });
    const fartherCitizen = {
      index: 2, role: "civilian", faction: "civilian", alive: true,
      x: 0, z: -125, groundY: 0, weaponType: -1,
    };
    const nearestCitizen = {
      index: 3, role: "civilian", faction: "civilian", alive: true,
      x: 0, z: -135, groundY: 0, weaponType: -1,
    };
    worker.dispatch(initial);
    syncTypedCombatants(worker, [fartherCitizen, nearestCitizen]);
    worker.tick();
    assert.equal(worker.getSimulationState(1).targetIndex, nearestCitizen.index, faction);

    syncTypedCombatants(worker, [
      fartherCitizen,
      { ...nearestCitizen, alive: false },
    ]);
    worker.tick();
    assert.equal(worker.getSimulationState(1).targetIndex, fartherCitizen.index, faction);

    const enemySoldier = {
      index: 4, role: "soldier", faction: "lord", alive: true,
      x: 0, z: -149, groundY: 0, weaponType: 0,
    };
    syncTypedCombatants(worker, [
      fartherCitizen,
      { ...nearestCitizen, alive: false },
      enemySoldier,
    ]);
    worker.tick();
    assert.equal(worker.getSimulationState(1).targetIndex, enemySoldier.index, faction);

    syncTypedCombatants(worker, [
      fartherCitizen,
      { ...nearestCitizen, alive: false },
      { ...enemySoldier, alive: false },
    ]);
    worker.tick();
    assert.equal(worker.getSimulationState(1).targetIndex, fartherCitizen.index, faction);

    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((message) => message.type === "wake-snapshot");
    assert.equal(wake.state.villageHuntActive, true, faction);
  }
});

test("village raiders advance to the central siege approach when no target remains", () => {
  const worker = createWorkerHarness();
  worker.dispatch({
    type: "bandit-castle-zones",
    castles: [{
      id: "central", x: 0, z: 0, wallHalfExtent: 30,
      rotationCosine: 1, rotationSine: 0, faction: "lord",
    }],
  });
  worker.dispatch(createSimulation({
    x: 0, z: -175, groundY: 0, role: "bandit", faction: "bandit",
    banditCampId: 0, banditCampMode: "village-raid",
    campRaidVillageX: 0, campRaidVillageZ: -175,
    villageHuntActive: true,
    villageWorkPoints: [{ x: 0, z: -175 }, { x: 0, z: -160 }],
    goalX: 0, goalZ: -175, route: [], targetCastleId: null,
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.goalZ, -70);
  assert.ok(simulation.z > -175);
});

test("offscreen bandits keep citizen targets through sleep and wake", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    goalX: 20, goalZ: 0, route: [], targetCastleId: null,
  });
  const citizen = {
    index: 2, role: "civilian", faction: "civilian", alive: true,
    x: 1, z: 0, groundY: 0, weaponType: -1,
  };
  worker.dispatch(initial);
  syncTypedCombatants(worker, [citizen]);
  const update = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(update.actions.some((action) => action.targetIndex === citizen.index));
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.targetIndex, citizen.index);
  assert.equal(wake.state.combatActive, true);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  syncTypedCombatants(resumed, [citizen]);
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).targetIndex, citizen.index);
});

test("a central citizen attack handed to the worker resolves exactly once", () => {
  const worker = createWorkerHarness();
  const citizen = {
    index: 2, role: "civilian", faction: "civilian", alive: true,
    insideCentralCastle: true, x: 0, z: -1, groundY: 0, weaponType: -1,
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, heading: 0, insideCentralCastle: true,
    actionCooldown: 1.2, combatTarget: citizen, route: [],
    state: { attackTimer: 0.4, attackResolved: false, attackTargetIndex: 2, targetIndex: 2 },
  }));
  syncTypedCombatants(worker, [citizen]);
  const first = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(first.actions.filter((action) => action.targetIndex === 2).length, 1);
  const state = worker.getSimulationState(1);
  assert.equal(state.attackResolved, true);
  assert.equal(state.attackTargetIndex, -1);
  const second = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(second.actions.filter((action) => action.targetIndex === 2).length, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.attackResolved, true);
  assert.equal(wake.state.attackTargetIndex, -1);
});

test("a handed-off melee attack continues chasing a fleeing citizen and resolves once", () => {
  const worker = createWorkerHarness();
  const citizen = {
    index: 2, role: "civilian", faction: "civilian", alive: true,
    insideCentralCastle: true, x: 0, z: -1.2, groundY: 0, weaponType: -1,
    moving: true, targetIndex: 1, refugeState: "flee",
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, heading: 0, insideCentralCastle: true,
    goalX: citizen.x, goalZ: citizen.z, actionCooldown: 1.2,
    combatTarget: citizen, targetIndex: 2, combatActive: true, aiState: "engage",
    route: [],
    state: { attackTimer: 0.4, attackResolved: false, attackTargetIndex: 2, targetIndex: 2 },
  }));
  syncTypedCombatants(worker, [citizen]);
  const first = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(first.actions.filter((action) => action.targetIndex === 2).length, 1);
  assert.equal(worker.getSimulationState(1).moving, true);
  const second = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(second.actions.filter((action) => action.targetIndex === 2).length, 0);
});

test("a handed-off sword attack hits at 1.5 but not beyond", () => {
  for (const [distance, expected] of [[1.5, true], [1.5001, false]]) {
    const worker = createWorkerHarness();
    const citizen = {
      index: 2, role: "civilian", faction: "civilian", alive: true,
      insideCentralCastle: true, x: 0, z: -distance, groundY: 0, weaponType: -1,
    };
    worker.dispatch(createSimulation({
      role: "bandit", faction: "bandit", weaponType: 0,
      x: 0, z: 0, heading: 0, insideCentralCastle: true,
      actionCooldown: 1.2, combatTarget: citizen, route: [],
      state: { attackTimer: 0.4, attackResolved: false, attackTargetIndex: 2, targetIndex: 2 },
    }));
    syncTypedCombatants(worker, [citizen]);
    const update = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(update.actions.some((action) => action.targetIndex === 2), expected, `distance ${distance}`);
  }
});

test("a handed-off attack misses a dead or out-of-range citizen", () => {
  for (const mode of ["dead", "out-of-range"]) {
    const worker = createWorkerHarness();
    const original = {
      index: 2, role: "civilian", faction: "civilian", alive: true,
      insideCentralCastle: true, x: 0, z: -1, groundY: 0, weaponType: -1,
    };
    worker.dispatch(createSimulation({
      role: "bandit", faction: "bandit", weaponType: 0,
      x: 0, z: 0, heading: 0, insideCentralCastle: true,
      actionCooldown: 1.2, combatTarget: original, route: [],
      state: { attackTimer: 0.4, attackResolved: false, attackTargetIndex: 2, targetIndex: 2 },
    }));
    syncTypedCombatants(worker, [{
      ...original, alive: mode !== "dead", z: mode === "out-of-range" ? -8 : -1,
    }]);
    const update = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(update.actions.some((action) => action.targetIndex === 2), false, mode);
    assert.equal(worker.getSimulationState(1).attackResolved, true, mode);
  }
});

test("offscreen bandits cannot attack citizens through blocked sight", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "bandit", faction: "bandit", weaponType: 2,
    goalX: 0, goalZ: 0, route: [], targetCastleId: null,
  });
  initial.navigation.lineOfSightBoxes = [
    { minX: 1, maxX: 2, minZ: -1, maxZ: 1, minY: 0, maxY: 3 },
  ];
  worker.dispatch(initial);
  syncTypedCombatants(worker, [{
    index: 2, role: "civilian", faction: "civilian", alive: true,
    x: 3, z: 0, groundY: 0, weaponType: -1,
  }]);
  const update = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(!update.actions.some((action) => action.targetIndex === 2));
});

test("offscreen soldier retains armor health through sleep and world sync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({ state: { health: 120, maxHealth: 150 } }));
  worker.dispatch({ type: "sync-states", states: [{ index: 1, health: 95 }] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).health, 95);
  assert.equal(worker.getSimulationState(1).maxHealth, 150);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.health, 95);
  assert.equal(wake.state.maxHealth, 150);
});

test("offscreen death retains corpse lifetime across sync and retires on removal", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation());
  worker.tick();
  const death = {
    index: 1,
    alive: false,
    corpseTimer: 300,
    fallProgress: 0,
  };
  worker.dispatch({ type: "sync-states", states: [death] });
  let update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.alive, false);
  assert.equal(update.updates[0].corpseTimer, 299.5);
  worker.dispatch({ type: "sync-states", states: [death] });
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].corpseTimer, 299);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.alive, false);
  assert.equal(wake.state.corpseTimer, 299);

  worker.dispatch(createSimulation({
    alive: false,
    corpseTimer: 1,
    fallProgress: 1,
  }));
  worker.tick();
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].corpseTimer, 0);
  worker.dispatch({ type: "sync-states", states: [{ index: 1, remove: true }] });
  assert.equal(worker.getSimulationState(1), undefined);
  assert.equal(worker.tick().some((message) => message.type === "updates"), false);
});

test("retirement clears old worker targets and stale messages cannot remove a reused slot", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({ index: 4, generation: 0 }));
  worker.dispatch(createSimulation({ index: 1, generation: 0 }));
  worker.setSimulationState(1, {
    targetIndex: 4,
    attackTargetIndex: 4,
    combatTarget: { index: 4, alive: true },
    action: { index: 4 },
  });
  worker.dispatch({ type: "retire-npc", index: 4, generation: 0, retirementId: 7 });
  assert.equal(worker.getSimulationState(4), undefined);
  assert.equal(worker.getSimulationState(1).targetIndex, -1);
  assert.equal(worker.getSimulationState(1).combatTarget, null);
  assert.equal(worker.getSimulationState(1).action, null);
  worker.dispatch({ type: "sync-states", states: [{ index: 1, retaliationTargetIndex: 4 }] });
  assert.equal(worker.getSimulationState(1).retaliationTargetIndex, -1);
  assert.ok(worker.tick().some((message) =>
    message.type === "retire-npc-ack" && message.retirementId === 7));

  worker.dispatch({ type: "activate-slot", index: 4, generation: 1 });
  worker.dispatch(createSimulation({ index: 4, generation: 1 }));
  worker.dispatch({ type: "sync-states", states: [{ index: 4, generation: 0, remove: true }] });
  worker.dispatch({ type: "retire-npc", index: 4, generation: 0, retirementId: 8 });
  const retirementError = worker.tick().find((message) => message.type === "retire-npc-error");
  assert.equal(retirementError.actualGeneration, 1);
  assert.equal(worker.getSimulationState(4).generation, 1);
  worker.dispatch({ type: "wake", index: 4, generation: 0 });
  assert.equal(worker.getSimulationState(4).generation, 1);
  const staleWake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(staleWake.generation, 0);
  assert.equal(staleWake.state, null);
  worker.dispatch({ type: "wake", index: 4, generation: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.generation, 1);
  assert.equal(wake.state.alive, true);
});

test("offscreen navigation avoids registered campfire bench seat geometry", () => {
  const worker = createWorkerHarness();
  const job = createSimulation().navigation;
  job.height = 1.8;
  job.boxes = [
    { minX: -1.35, maxX: 1.35, minY: 0.49, maxY: 0.67, minZ: -0.31, maxZ: 0.31 },
  ];
  assert.equal(worker.isWalkable(job, 0, 0), false);
  assert.equal(worker.isWalkable(job, 0, 1), true);
});

test("all camp eating approaches remain walkable between benches and both tents", () => {
  const worker = createWorkerHarness();
  const job = createSimulation().navigation;
  job.height = 1.8;
  job.boxes = [
    { minX: -1.2, maxX: 1.2, minZ: -3.475, maxZ: -2.925, minY: 0, maxY: 0.42 },
    { minX: -1.2, maxX: 1.2, minZ: 2.925, maxZ: 3.475, minY: 0, maxY: 0.42 },
    { minX: -3.475, maxX: -2.925, minZ: -1.2, maxZ: 1.2, minY: 0, maxY: 0.42 },
    { minX: 2.925, maxX: 3.475, minZ: -1.2, maxZ: 1.2, minY: 0, maxY: 0.42 },
    { minX: -1.4, maxX: 1.4, minZ: 5.3, maxZ: 8.7, minY: 0, maxY: 2 },
    { minX: 5.3, maxX: 8.7, minZ: -1.4, maxZ: 1.4, minY: 0, maxY: 2 },
  ];
  for (const seat of BANDIT_CAMP_SEATS) {
    assert.equal(worker.isWalkable(job, seat.approachX, seat.approachZ), true);
  }
});

test("offscreen navigation respects foundation ledges and walkable steps", () => {
  const worker = createWorkerHarness();
  const job = createSimulation().navigation;
  job.terrain.maxStepHeight = 1;
  job.boxes = [{
    minX: -2, maxX: 2, minZ: -2, maxZ: 2,
    minY: -2, maxY: 2, walkableSurface: true,
  }];
  job.walkableSurfaces = [{
    x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
    kind: "platform", halfWidth: 2, startZ: -2, endZ: 2, topY: 2,
  }];
  assert.equal(worker.isWalkable(job, 2.2, 0), false);
  assert.equal(worker.isWalkable(job, 0, 0), true);
  job.boxes[0].maxY = 0.5;
  job.walkableSurfaces[0].topY = 0.5;
  assert.equal(worker.isWalkable(job, 2.2, 0), true);
});

test("offscreen segment checks preserve slope, surface, door and obstacle rules", () => {
  const worker = createWorkerHarness();
  const job = createSimulation().navigation;
  job.terrain = {
    minX: 0, minZ: 0, spacing: 1, columns: 3, rows: 2,
    heights: [0, 0.2, 0.4, 0, 0.2, 0.4], maxStepHeight: 0.1,
  };
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), true);
  job.terrain.heights = [0, 2, 4, 0, 2, 4];
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), false);
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0, 0), true);

  job.terrain.heights = [0, 0, 0, 0, 0, 0];
  job.walkableSurfaces = [{
    x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
    kind: "platform", halfWidth: 3, startZ: -1, endZ: 1, topY: 2,
  }];
  job.boxes = [{
    minX: 0.5, maxX: 1.5, minZ: -1, maxZ: 1,
    minY: 0, maxY: 2, walkableSurface: true,
  }];
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), true);
  job.boxes[0].maxY = 3;
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), false);
  job.boxes = [];
  job.obstacles = [{ x: 1, z: 0, radius: 0.4 }];
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), false);
  job.obstacles = [];
  job.doorRectangles = [{ x: 1, z: 0, rotation: 0, halfWidth: 0.2, halfDepth: 0.5 }];
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 2, 0), false);
});

test("offscreen expeditions can pass under static gate lintels but not through them at wall height", () => {
  const worker = createWorkerHarness();
  const job = createSimulation().navigation;
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([3, 5, 3.9, 6.8, -3, 3]),
  });
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 8, 0), true);
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 8, 0, 4), false);
  job.walkableSurfaces = [{
    x: 0, z: 0, rotationCosine: 1, rotationSine: 0,
    kind: "platform", halfWidth: 20, startZ: -20, endZ: 20, topY: 4,
  }];
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 8, 0), false);
  job.walkableSurfaces = [];
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([3, 5, 0, 2, -3, 3]),
  });
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 8, 0), false);
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([3, 5, NaN, NaN, -3, 3]),
  });
  assert.equal(worker.isSegmentWalkable(job, 0, 0, 8, 0), false);
});

test("expeditions from all five castles pass beneath gate structures and reach their exits", () => {
  const worker = createWorkerHarness();
  const cases = [
    { source: "central", x: -2.625, z: 13.2, goalX: 0, goalZ: -40, y: 0,
      box: [-4.65, 4.65, 3.9, 6.8, -32.15, -27.85] },
    { source: "emerald-watch", x: -628.8, z: -622.625, goalX: -580, goalZ: -620, y: -15,
      box: [-592, -591.44, -8.55, -7.8, -646, -594] },
    { source: "redstone-hold", x: 622.625, z: -628.8, goalX: 620, goalZ: -580, y: -15,
      box: [594, 646, -8.46, -7.71, -592, -591.44] },
    { source: "frostwolf-keep", x: -622.625, z: 628.8, goalX: -620, goalZ: 580, y: -15,
      box: [-646, -594, -8.52, -7.77, 591.44, 592] },
    { source: "sun-dune-fort", x: 628.8, z: 622.625, goalX: 580, goalZ: 620, y: -15,
      box: [591.44, 592, -8.42, -7.67, 594, 646] },
  ];
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array(cases.flatMap((entry) => entry.box)),
  });
  const states = [];
  for (const [offset, entry] of cases.entries()) {
    const index = offset + 1;
    const castleTarget = { x: entry.goalX, z: entry.goalZ, attackRadius: 0, entryTarget: true };
    const navigation = createSimulation().navigation;
    navigation.terrain = {
      minX: -1000, minZ: -1000, spacing: 2000, columns: 2, rows: 2,
      heights: [entry.y, entry.y, entry.y, entry.y], maxStepHeight: 0.35,
    };
    worker.dispatch(createSimulation({
      index, x: entry.x, z: entry.z, groundY: entry.y, speed: 4,
      factionExpedition: true, sourceCastleId: entry.source,
      targetCastleId: "enemy", departingSource: true, expeditionSourceGateOpen: true,
      gateUnderAttack: false, castleTarget, goalX: entry.goalX, goalZ: entry.goalZ,
      route: [], navigation,
    }));
    states.push({
      index, sourceCastleId: entry.source, targetCastleId: "enemy",
      departingSource: true, expeditionSourceGateOpen: true,
      gateUnderAttack: false, castleTarget, dynamicLineOfSightBoxes: [],
    });
  }
  for (let tick = 0; tick < 40; tick += 1) {
    worker.dispatch({ type: "sync-states", states });
    worker.tick();
    assert.ok(worker.pathFindCalls() <= 4);
  }
  for (const [offset, entry] of cases.entries()) {
    const simulation = worker.getSimulationState(offset + 1);
    assert.ok(
      Math.hypot(simulation.x - entry.goalX, simulation.z - entry.goalZ) <= 1.2,
      `${entry.source} reached its exit`,
    );
  }
});

test("offscreen terrain heights match the original hill formula around the plateau", () => {
  const worker = createWorkerHarness();
  const terrain = { formula: "layered-hill", plateauRadius: 49, slopeEndRadius: 90, outerDepth: 8 };
  for (const distance of [0, 20, 43.99, 44, 44.1, 45, 49, 54, 80, 100]) {
    for (let step = 0; step < 24; step += 1) {
      const angle = step * Math.PI / 12;
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;
      const actualDistance = Math.hypot(x, z);
      const actualAngle = Math.atan2(z, x);
      const variation = Math.sin(actualAngle * 3 + 0.8) * 3.5 +
        Math.sin(actualAngle * 7 - 1.2) * 1.4;
      const edge = terrain.plateauRadius + variation;
      let expected = 0;
      if (actualDistance > edge) {
        const progress = Math.max(0, Math.min(1,
          (actualDistance - edge) / (terrain.slopeEndRadius + variation * 1.6 - edge)));
        const slope = progress * progress * (3 - 2 * progress);
        const rolling = Math.sin(x * 0.075 + z * 0.024) * 0.45 +
          Math.sin(z * 0.061 - x * 0.018) * 0.32 +
          Math.sin((x + z) * 0.033) * 0.22;
        expected = -terrain.outerDepth * slope + rolling * Math.min(1, slope);
      }
      assert.equal(worker.sampleTerrainHeight(terrain, x, z), expected);
    }
  }
});

test("remote expeditions keep moving when directly walkable segments exceed the A* budget", () => {
  const worker = createWorkerHarness();
  for (let index = 1; index <= 12; index += 1) {
    const z = 100 + index * 2;
    worker.dispatch(createSimulation({
      index,
      x: 200,
      z,
      speed: 2,
      goalX: 400,
      goalZ: z,
      route: [],
      factionExpedition: true,
      factionDeparted: true,
      targetCastleId: `enemy-${index}`,
      castleTarget: { x: 400, z, attackRadius: 0 },
    }));
  }

  for (let tick = 0; tick < 75; tick += 1) {
    worker.tick();
    assert.equal(worker.pathFindCalls(), 0, `tick ${tick}`);
    for (let index = 1; index <= 12; index += 1) {
      const simulation = worker.getSimulationState(index);
      assert.equal(simulation.moving, true, `expedition ${index}, tick ${tick}`);
      assert.ok(simulation.path.length > 0, `expedition ${index}, tick ${tick}`);
      assert.ok(simulation.x > 200, `expedition ${index}, tick ${tick}`);
    }
  }
});

const typedCombatantFields = [
  "index",
  "x",
  "z",
  "groundY",
  "weaponType",
  "visibilityRange",
  "rangedVisionRange",
  "alive",
  "enteredCity",
  "insideCentralCastle",
  "isCentralAttacker",
  "isDepartingCentralExpedition",
  "onCentralWall",
];

function syncTypedCombatants(worker, combatants, closedOutlyingCastleIds = []) {
  const values = new Float64Array(combatants.length * typedCombatantFields.length);
  const metadata = combatants.map((combatant, row) => {
    const offset = row * typedCombatantFields.length;
    values.set([
      combatant.index,
      combatant.x,
      combatant.z,
      combatant.groundY ?? 0,
      combatant.weaponType,
      combatant.visibilityRange ?? 0,
      combatant.rangedVisionRange ?? 0,
      Number(Boolean(combatant.alive)),
      Number(Boolean(combatant.enteredCity)),
      Number(Boolean(combatant.insideCentralCastle)),
      Number(Boolean(combatant.isCentralAttacker)),
      Number(Boolean(combatant.isDepartingCentralExpedition)),
      Number(Boolean(combatant.onCentralWall)),
    ], offset);
    return {
      generation: combatant.generation ?? 0,
      role: combatant.role,
      refugeState: combatant.refugeState,
      refugeCastleId: combatant.refugeCastleId,
      faction: combatant.faction,
      playerRecruited: combatant.playerRecruited === true,
      isPlayer: combatant.isPlayer === true,
      isLordHorse: combatant.isLordHorse === true,
      nomadRiderHeightOffset: combatant.nomadRiderHeightOffset ?? 0,
      nomadMountRevision: combatant.nomadMountRevision,
      nomadMounted: combatant.nomadMounted === true,
      invulnerable: combatant.invulnerable,
      testEnemyMode: combatant.testEnemyMode === true,
      motionVelocityX: combatant.motionVelocityX ?? 0,
      motionVelocityZ: combatant.motionVelocityZ ?? 0,
      moving: combatant.moving,
      targetIndex: combatant.targetIndex,
      attackTargetIndex: combatant.attackTargetIndex,
      attackTimer: combatant.attackTimer,
      homeCastleId: combatant.homeCastleId ?? null,
      garrisonLevel: combatant.garrisonLevel ?? null,
      targetCastleId: combatant.targetCastleId ?? null,
      insideOutlyingCastleIds: combatant.insideOutlyingCastleIds ?? [],
    };
  });
  worker.dispatch({
    type: "sync-combatants-typed",
    fields: typedCombatantFields,
    values: values.buffer,
    metadata,
    closedOutlyingCastleIds,
  });
}

test("offscreen NPCs preserve a mounted nomad horse target in their combat action", () => {
  for (const weaponType of [0, 3]) {
    const target = {
      index: 9, x: weaponType === 0 ? 1 : 10, z: 0, groundY: 0,
      faction: "nomad-bandit", role: "bandit", alive: true, weaponType: 1,
      nomadMounted: true, nomadMountRevision: 3, nomadRiderHeightOffset: 1.1,
    };
    const worker = createWorkerHarness(0);
    worker.dispatch(createSimulation({
      index: 2, weaponType, primaryWeaponType: weaponType, rangedVisionRange: 40,
      combatActive: true, combatTarget: target, targetIndex: target.index, aiState: "engage",
    }));
    syncTypedCombatants(worker, [target]);
    const update = worker.tick().find((message) => message.type === "updates");
    const action = update.actions.find((entry) => entry.targetIndex === target.index);
    assert.ok(action);
    assert.equal(action.targetNomadMount, true);
    assert.equal(action.targetMountRevision, 3);
    if (weaponType >= 2) assert.equal(action.projectile.endY, 1.22);
  }
});

test("offscreen ranged NPCs switch to melee at 2.6 units, including the boundary", () => {
  for (const [distance, expectedWeapon] of [[2.6, 0], [2.6001, 3]]) {
    const worker = createWorkerHarness(0);
    const target = {
      index: 9, x: distance, z: 0, groundY: 0,
      faction: "bandit", role: "bandit", alive: true, weaponType: 0,
    };
    worker.dispatch(createSimulation({
      weaponType: 3,
      primaryWeaponType: 3,
      combatActive: true,
      combatTarget: target,
      targetIndex: target.index,
      aiState: "engage",
    }));
    worker.tick();
    assert.equal(worker.getSimulationState(1).weaponType, expectedWeapon);
  }
});

test("offscreen enemies target the mounted horse and release it after its snapshot disappears", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    isCentralDefender: false, x: 0, z: 0, goalX: 10, goalZ: 0, route: [],
  }));
  const horse = {
    index: 2147483646, generation: 1, isLordHorse: true, alive: true,
    role: "horse", faction: "lord", weaponType: 0, x: 1.5, z: 0, groundY: 0,
  };
  syncTypedCombatants(worker, [horse]);
  const updates = worker.tick();
  assert.equal(worker.getCombatant(horse.index).isLordHorse, true);
  assert.equal(worker.getSimulationState(1).targetIndex, horse.index);
  assert.ok(updates.some((message) =>
    message.actions?.some((action) => action.targetIndex === horse.index &&
      action.targetGeneration === 1)));
  syncTypedCombatants(worker, []);
  worker.tick();
  assert.notEqual(worker.getSimulationState(1).targetIndex, horse.index);
  syncTypedCombatants(worker, [horse]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, horse.index);
});

test("offscreen snapshots preserve the player's test enemy state", () => {
  const worker = createWorkerHarness();
  syncTypedCombatants(worker, [{
    index: PLAYER_COMBATANT_INDEX,
    alive: true,
    role: "soldier",
    faction: "lord",
    isPlayer: true,
    invulnerable: true,
    testEnemyMode: true,
  }]);

  const player = worker.getCombatant(PLAYER_COMBATANT_INDEX);
  assert.equal(player.faction, "lord");
  assert.equal(player.testEnemyMode, true);
  assert.equal(canTargetPlayer(
    { alive: true, role: "soldier", weaponType: 0 },
    "lord",
    player,
  ), false);
  assert.equal(canTargetPlayer(
    { alive: true, role: "soldier", weaponType: 0 },
    "frostwolf-clan",
    player,
  ), true);
});

test("offscreen central guard reports a visible refugee without replacing another action", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    generation: 4, isCentralDefender: true, insideCentralCastle: true,
    x: 0, z: 0, groundY: 0, visionRange: 30,
  }));
  const refugee = {
    index: 2, generation: 3, alive: true, role: "civilian", faction: "civilian",
    weaponType: 0, x: 0, z: -20, groundY: 0,
    refugeState: "flee", refugeCastleId: "central",
  };
  syncTypedCombatants(worker, [refugee]);
  worker.setSimulationState(1, { worldAction: { type: "meal-ready" } });
  let actions = worker.publish().messages.find((message) => message.type === "updates").actions;
  assert.ok(actions.some((action) =>
    action.actorGeneration === 4 &&
    action.worldAction?.type === "central-refuge-sighting" &&
    action.worldAction.targetIndex === 2 &&
    action.worldAction.targetGeneration === 3));
  assert.ok(actions.some((action) => action.worldAction?.type === "meal-ready"));

  syncTypedCombatants(worker, [{ ...refugee, refugeState: null }]);
  actions = worker.publish().messages.find((message) => message.type === "updates").actions;
  assert.equal(actions.some((action) => action.worldAction?.type === "central-refuge-sighting"), false);
  syncTypedCombatants(worker, [{ ...refugee, z: -40 }]);
  actions = worker.publish().messages.find((message) => message.type === "updates").actions;
  assert.equal(actions.some((action) => action.worldAction?.type === "central-refuge-sighting"), false);
});

test("offscreen wall guard respects three-dimensional gate occlusion when sighting refugees", () => {
  const worker = createWorkerHarness();
  const gate = { minX: -2, maxX: 2, minY: 0, maxY: 4, minZ: -4, maxZ: -3 };
  worker.dispatch(createSimulation({
    isCentralDefender: true, wallPatrolMode: true, groundY: 8,
    x: 0, z: 0, visionRange: 40, dynamicLineOfSightBoxes: [gate],
  }));
  const refugee = {
    index: 2, alive: true, role: "civilian", faction: "civilian", weaponType: 0,
    x: 0, z: -15, groundY: 0, refugeState: "flee", refugeCastleId: "central",
  };
  syncTypedCombatants(worker, [refugee]);
  let actions = worker.publish().messages.find((message) => message.type === "updates").actions;
  assert.ok(actions.some((action) => action.worldAction?.type === "central-refuge-sighting"));
  worker.setSimulationState(1, { dynamicLineOfSightBoxes: [{ ...gate, maxY: 15 }] });
  actions = worker.publish().messages.find((message) => message.type === "updates").actions;
  assert.equal(actions.some((action) => action.worldAction?.type === "central-refuge-sighting"), false);
});

test("central siege heap pathfinding preserves original routes and blocked results", () => {
  let heapsCreated = 0;
  class TrackingHeap extends StableMinHeap {
    constructor() {
      super();
      heapsCreated += 1;
    }
  }
  const worker = createWorkerHarness(undefined, TrackingHeap);
  const navigation = createSimulation().navigation;
  const cases = [
    { startX: -5, startZ: 0, goalX: 5, goalZ: 0 },
    {
      startX: -8, startZ: 0, goalX: 8, goalZ: 0,
      boxes: [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }],
    },
    {
      startX: -8, startZ: 0, goalX: 8, goalZ: 0, maxNodes: 1,
      boxes: [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }],
    },
  ];
  for (const [index, route] of cases.entries()) {
    const job = { ...navigation, ...route };
    const original = worker.findPath(job, false);
    const optimized = worker.findPath(job, true);
    assert.equal(JSON.stringify(optimized), JSON.stringify(original));
    assert.equal(original.length > 0, index < 2);
  }
  assert.equal(heapsCreated, cases.length);
});

test("stable heap preserves offscreen routes across varied obstacles and search limits", () => {
  const worker = createWorkerHarness();
  const navigation = createSimulation().navigation;
  for (let seed = 0; seed < 24; seed += 1) {
    const boxes = [];
    for (let index = 0; index < 5; index += 1) {
      const x = ((seed * 7 + index * 11) % 19) - 9;
      const z = ((seed * 13 + index * 5) % 15) - 7;
      boxes.push({ minX: x, maxX: x + 1.2, minZ: z, maxZ: z + 1.2 });
    }
    const job = {
      ...navigation,
      startX: -11,
      startZ: -5 + seed % 4,
      goalX: 11,
      goalZ: 5 - seed % 4,
      maxNodes: seed % 3 === 0 ? 20 : 1000,
      boxes,
    };
    assert.equal(
      JSON.stringify(worker.findPath(job, true)),
      JSON.stringify(worker.findPath(job, false)),
      `route ${seed}`,
    );
  }
});

test("offscreen A* yields within its slice and completes the same route", () => {
  const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
  const navigation = createSimulation().navigation;
  navigation.avoidPatrolBuildings = true;
  navigation.patrolBuildingBoxes = [];
  navigation.boxes = [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }];
  const start = { x: -8, z: 0 };
  const goal = { x: 8, z: 0 };
  const expected = worker.findPath({
    ...navigation, startX: start.x, startZ: start.z, goalX: goal.x, goalZ: goal.z,
  }, true);
  worker.dispatch(createSimulation({
    ...start, goalX: goal.x, goalZ: goal.z, navigation,
  }));
  const simulation = worker.getSimulationState(1);
  assert.equal(worker.ensurePath(simulation), false);
  assert.equal(worker.pendingPaths(), 1);
  assert.equal(simulation.path.length, 0);
  let slices = 0;
  while (worker.pendingPaths() && slices < 10000) {
    assert.equal(worker.runScheduled(), true);
    slices += 1;
  }
  assert.ok(slices > 1);
  assert.equal(worker.pendingPaths(), 0);
  assert.ok(worker.maximumPathSlice() <= 4.5);
  assert.equal(JSON.stringify(simulation.path), JSON.stringify([...expected, goal]));
});

test("queued offscreen paths are cancelled on changed goals and foreground handoff", () => {
  const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
  const navigation = createSimulation().navigation;
  navigation.avoidPatrolBuildings = true;
  navigation.patrolBuildingBoxes = [];
  navigation.boxes = [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }];
  worker.dispatch(createSimulation({ x: -8, z: 0, goalX: 8, goalZ: 0, navigation }));
  const simulation = worker.getSimulationState(1);
  assert.equal(worker.ensurePath(simulation), false);
  simulation.goalZ = 5;
  assert.equal(worker.ensurePath(simulation), false);
  assert.equal(worker.pendingPaths(), 1);
  let slices = 0;
  while (worker.pendingPaths() && slices < 10000) {
    assert.equal(worker.runScheduled(), true);
    slices += 1;
  }
  assert.equal(worker.pendingPaths(), 0);
  assert.deepEqual(
    { ...simulation.path[simulation.path.length - 1] },
    { x: 8, z: 5 },
  );
  simulation.goalZ = -5;
  assert.equal(worker.ensurePath(simulation), false);
  worker.dispatch({ type: "pause", paused: true });
  assert.equal(worker.runScheduled(), true);
  assert.equal(worker.pendingPaths(), 1);
  worker.dispatch({ type: "wake", index: 1 });
  assert.equal(worker.pendingPaths(), 0);
  worker.dispatch({ type: "pause", paused: false });
  while (worker.runScheduled()) {}
  assert.equal(simulation.path.length, 0);
});

test("a paused offscreen mount cancels its pending path when it wakes", () => {
  const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
  const navigation = createSimulation().navigation;
  navigation.avoidPatrolBuildings = true;
  navigation.patrolBuildingBoxes = [];
  navigation.boxes = [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }];
  const state = createNomadMountState();
  releaseNomadMount(state);
  const handoff = {
    type: "nomad-mount-sleep",
    index: 1073741824,
    generation: 1,
    handoffId: 1,
    x: -8,
    z: 0,
    groundY: 0,
    heading: 0,
    goalX: 8,
    goalZ: 0,
    navigation,
    state,
  };
  worker.dispatch(handoff);
  worker.tick();
  assert.equal(worker.pendingPaths(), 1);
  worker.dispatch({ type: "pause", paused: true });
  worker.runScheduled();
  worker.dispatch({ ...handoff, type: "nomad-mount-wake" });
  assert.equal(worker.pendingPaths(), 0);
  worker.dispatch({ type: "pause", paused: false });
  while (worker.runScheduled()) {}
});

test("offscreen path queue discards searches when collision obstacles change", () => {
  const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
  const navigation = createSimulation().navigation;
  navigation.avoidPatrolBuildings = true;
  navigation.patrolBuildingBoxes = [];
  navigation.boxes = [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }];
  worker.dispatch(createSimulation({ x: -8, z: 0, goalX: 8, goalZ: 0, navigation }));
  const simulation = worker.getSimulationState(1);
  assert.equal(worker.ensurePath(simulation), false);
  worker.dispatch({ type: "static-obstacles", bounds: new Float64Array(0) });
  assert.equal(worker.runScheduled(), true);
  assert.equal(worker.pendingPaths(), 0);
  assert.equal(simulation.path.length, 0);
  assert.equal(worker.ensurePath(simulation), false);
  let slices = 0;
  while (worker.pendingPaths() && slices < 10000) {
    assert.equal(worker.runScheduled(), true);
    slices += 1;
  }
  assert.equal(worker.pendingPaths(), 0);
  assert.ok(simulation.path.length > 0);
});

test("non-central offscreen expeditions use the stable heap when their route is blocked", () => {
  let heapsCreated = 0;
  class TrackingHeap extends StableMinHeap {
    constructor() {
      super();
      heapsCreated += 1;
    }
  }
  const worker = createWorkerHarness(undefined, TrackingHeap);
  const navigation = createSimulation().navigation;
  navigation.boxes = [{ minX: 3, maxX: 6, minZ: -3, maxZ: 3 }];
  worker.dispatch(createSimulation({
    targetCastleId: "outer",
    sourceCastleId: "another-outer",
    goalX: 10,
    goalZ: 0,
    navigation,
  }));
  const state = worker.getSimulationState(1);
  state.path = [];
  state.pathGoalKey = "";
  worker.ensurePath(state);
  assert.ok(heapsCreated > 0);
  assert.ok(state.path.length > 0);
});

test("central siege keeps its bypass path until the actual waypoint changes", () => {
  let heapsCreated = 0;
  class TrackingHeap extends StableMinHeap {
    constructor() {
      super();
      heapsCreated += 1;
    }
  }
  const worker = createWorkerHarness(undefined, TrackingHeap);
  const navigation = createSimulation().navigation;
  navigation.avoidPatrolBuildings = true;
  navigation.patrolBuildingBoxes = [];
  navigation.boxes = [
    { minX: 40, maxX: 46, minZ: 5, maxZ: 15 },
  ];
  worker.dispatch(createSimulation({
    x: 50, z: 40,
    faction: "bandit", factionExpedition: true,
    sourceCastleId: "outer", factionDeparted: true,
    expeditionSourceBypassComplete: true,
    targetCastleId: "central",
    castleTarget: { x: 0, z: -38, attackRadius: 0 },
    centralWallExtent: 30,
    navigation,
  }));
  worker.tick();
  assert.ok(worker.pathFindCalls() > 0);
  assert.ok(heapsCreated > 0);
  const first = worker.getSimulationState(1);
  assert.ok(first.path.length > 0);
  assert.equal(first.goalX, 38);
  assert.equal(first.goalZ, -38);
  worker.tick();
  assert.equal(worker.pathFindCalls(), 0);
  const next = worker.getSimulationState(1);
  assert.ok(next.path.length > 0);
  assert.equal(next.goalX, 38);
  assert.equal(next.goalZ, -38);
  worker.setSimulationState(1, { x: 38, z: -38 });
  worker.tick();
  assert.equal(worker.getSimulationState(1).goalX, 0);
  assert.ok(worker.pathFindCalls() > 0);
});

test("siege combat reuses its path until the target or obstacles change", () => {
  for (const targetCastleId of ["central", "outer-target"]) {
    const worker = createWorkerHarness();
    const navigation = createSimulation().navigation;
    navigation.avoidPatrolBuildings = true;
    navigation.patrolBuildingBoxes = [];
    navigation.boxes = [{ minX: 51, maxX: 53, minZ: -51, maxZ: -49 }];
    worker.dispatch(createSimulation({
      x: 50, z: -50, speed: 0.5,
      faction: "bandit", factionExpedition: true,
      factionDeparted: true, sourceCastleId: "outer",
      targetCastleId,
      castleTarget: { x: 0, z: -30, attackRadius: 0 },
      visionRange: 30,
      navigation,
    }));
    const enemy = {
      index: 2, x: 55, z: -50, groundY: 0,
      faction: "lord", alive: true, weaponType: 0,
    };
    worker.dispatch({ type: "sync", combatants: [enemy] });
    worker.tick();
    assert.ok(worker.pathFindCalls() > 0);
    assert.equal(worker.getSimulationState(1).targetIndex, 2);
    assert.ok(worker.getSimulationState(1).path.length > 0);
    worker.tick();
    assert.equal(worker.pathFindCalls(), 0);
    enemy.z = -52;
    worker.dispatch({ type: "sync", combatants: [enemy] });
    worker.tick();
    assert.ok(worker.pathFindCalls() > 0);
    const state = worker.getSimulationState(1);
    assert.equal(state.goalZ, -52);
    assert.ok(state.path.length > 0);
    const waypoint = state.path[0];
    worker.dispatch({
      type: "sync-states",
      states: [{
        index: 1,
        navigation: {
          ...navigation,
          boxes: [...navigation.boxes, {
            minX: waypoint.x - 0.5, maxX: waypoint.x + 0.5,
            minZ: waypoint.z - 0.5, maxZ: waypoint.z + 0.5,
          }],
        },
      }],
    });
    assert.equal(worker.getSimulationState(1).path.length, 0);
    worker.tick();
    assert.ok(worker.pathFindCalls() > 0);
  }
});

test("entered siege attackers keep pursuing defenders without repeated pathfinding", () => {
  for (const targetCastleId of ["central", "outer-target"]) {
    const worker = createWorkerHarness();
    const navigation = createSimulation().navigation;
    navigation.avoidPatrolBuildings = true;
    navigation.patrolBuildingBoxes = [];
    navigation.boxes = [{ minX: 2, maxX: 4, minZ: -1, maxZ: 1 }];
    const insideCentralCastle = targetCastleId === "central";
    const insideOutlyingCastleIds = insideCentralCastle ? [] : [targetCastleId];
    worker.dispatch(createSimulation({
      x: 0, z: 0, speed: 0.5, groundY: 0,
      faction: "bandit", factionExpedition: true,
      factionDeparted: true, sourceCastleId: "source",
      targetCastleId, enteredCity: true, insideCentralCastle,
      insideOutlyingCastleIds,
      castleTarget: { x: 0, z: 10, attackRadius: 1.25 },
      visionRange: 30, navigation,
    }));
    const enemy = {
      index: 2, x: 8, z: 0, groundY: 0, insideCentralCastle,
      insideOutlyingCastleIds, faction: "lord", alive: true, weaponType: 0,
    };
    worker.dispatch({
      type: "sync-combatants", replace: true, final: true,
      combatants: [enemy],
    });
    worker.tick();
    assert.equal(worker.getSimulationState(1).targetIndex, 2, targetCastleId);
    assert.ok(worker.pathFindCalls() > 0, targetCastleId);
    assert.ok(worker.getSimulationState(1).path.length > 0, targetCastleId);
    worker.tick();
    assert.equal(worker.pathFindCalls(), 0, targetCastleId);
    enemy.z = 2;
    worker.dispatch({
      type: "sync-combatants", replace: true, final: true,
      combatants: [enemy],
    });
    worker.tick();
    assert.ok(worker.pathFindCalls() > 0, targetCastleId);
    const state = worker.getSimulationState(1);
    const waypoint = state.path[0];
    assert.ok(waypoint, targetCastleId);
    worker.dispatch({
      type: "sync-states",
      states: [{
        index: 1,
        navigation: {
          ...navigation,
          boxes: [...navigation.boxes, {
            minX: waypoint.x - 0.5, maxX: waypoint.x + 0.5,
            minZ: waypoint.z - 0.5, maxZ: waypoint.z + 0.5,
          }],
        },
      }],
    });
    assert.equal(state.path.length, 0, targetCastleId);
    worker.tick();
    assert.ok(worker.pathFindCalls() > 0, targetCastleId);
    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((message) => message.type === "wake-snapshot");
    assert.equal(wake.state.targetIndex, 2, targetCastleId);
    assert.equal(wake.state.enteredCity, true, targetCastleId);
  }
});

test("offscreen outlying attacker resumes the hall after a defender falls and preserves entry on wake", () => {
  const worker = createWorkerHarness();
  const guard = {
    index: 2, x: 0, z: 3, groundY: 0, faction: "lord", alive: true,
    weaponType: 0, homeCastleId: "outer", garrisonLevel: "ground",
    insideOutlyingCastleIds: ["outer"],
  };
  worker.dispatch(createSimulation({
    x: 0, z: 0, groundY: 0, faction: "bandit", factionExpedition: true,
    factionDeparted: true, targetCastleId: "outer", enteredCity: true,
    insideOutlyingCastleIds: ["outer"], visionRange: 30,
    castleTarget: { x: 0, z: 10, attackRadius: 1.25 },
  }));
  worker.dispatch({ type: "sync-combatants", replace: true, final: true, combatants: [guard] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, 2);
  worker.dispatch({ type: "sync-combatants", replace: true, final: true, combatants: [] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).goalZ, 10);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.enteredCity, true);
  assert.equal(wake.goalZ, 10);
});

test("central siege chooses the same early side in Worker and preserves it on wake", () => {
  for (const side of [-1, 1]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: side * 200, z: 200,
      faction: "bandit", factionExpedition: true,
      sourceCastleId: "outer", factionDeparted: true,
      expeditionSourceBypassComplete: true,
      targetCastleId: "central",
      castleTarget: { x: 0, z: -22, attackRadius: 0 },
      centralWallExtent: 75,
      centralSiegeWallExtent: 30,
      centralGateApproachHalfWidth: 7.576,
    }));
    worker.tick();
    const simulation = worker.getSimulationState(1);
    assert.equal(simulation.goalX, side * 38);
    assert.equal(simulation.goalZ, -38);
    assert.ok(simulation.path.length > 0);
    assert.ok(simulation.path[0].z < Math.abs(simulation.path[0].x) - 3);
    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((message) => message.type === "wake-snapshot");
    assert.equal(wake.goalX, side * 38);
    assert.equal(wake.goalZ, -38);
    assert.equal(wake.state.centralGateApproachHalfWidth, 7.576);
  }
});

test("central siege sync uses the main thread gate corridor width", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 10, z: -35, speed: 0,
    faction: "bandit", factionExpedition: true,
    factionDeparted: true, targetCastleId: "central",
    castleTarget: { x: 0, z: -22, attackRadius: 0 },
    centralSiegeWallExtent: 30,
  }));
  worker.tick();
  assert.equal(worker.getSimulationState(1).goalZ, -38);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, centralGateApproachHalfWidth: 12 }],
  });
  worker.tick();
  assert.equal(worker.getSimulationState(1).goalZ, -22);
});

test("central siege exterior waypoints avoid wall and corner obstacles", () => {
  const worker = createWorkerHarness();
  const navigation = createSimulation().navigation;
  navigation.boxes = [
    { minX: -30, maxX: 30, minZ: -30, maxZ: 30 },
    ...[-30, 30].flatMap((x) =>
      [-30, 30].map((z) => ({
        minX: x - 3, maxX: x + 3, minZ: z - 3, maxZ: z + 3,
      }))),
  ];
  for (const side of [-1, 1]) {
    const legs = [
      [side * 200, 200, side * 38, -38],
      [0, 200, side * 38, 38],
      [side * 38, 38, side * 38, -38],
      [side * 38, -38, 0, -38],
    ];
    for (const [x1, z1, x2, z2] of legs) {
      for (let step = 0; step <= 100; step += 1) {
        const ratio = step / 100;
        assert.equal(worker.isWalkable(navigation, x1 + (x2 - x1) * ratio, z1 + (z2 - z1) * ratio), true);
      }
    }
  }
});

test("offscreen expedition thought timers expire and survive wake handoff", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    factionExpedition: true,
    thought: "遠征命令已下，先確認隊形與出口方向。",
    thoughtTimer: 1.5,
    interactionThoughtTimer: 1,
  }));
  let update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.thoughtTimer, 1);
  assert.equal(update.updates[0].state.interactionThoughtTimer, 0.5);
  worker.dispatch({ type: "pause", paused: true });
  worker.tick();
  worker.dispatch({ type: "pause", paused: false });
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.thoughtTimer, 0.5);
  assert.equal(update.updates[0].state.interactionThoughtTimer, 0);
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.thoughtTimer, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.thoughtTimer, 0);
  assert.equal(wake.state.interactionThoughtTimer, 0);
});

test("thought display cooldown survives offscreen updates and wake handoff", () => {
  for (const factionExpedition of [false, true]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      factionExpedition,
      thought: "hold",
      thoughtTimer: 2,
      thoughtDisplayed: true,
      thoughtNextDisplayAt: 15,
    }));
    const update = worker.tick().find((message) => message.type === "updates");
    assert.equal(update.updates[0].state.thoughtDisplayed, true);
    assert.equal(update.updates[0].state.thoughtNextDisplayAt, 15);
    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((message) => message.type === "wake-snapshot");
    assert.equal(wake.state.thoughtDisplayed, true);
    assert.equal(wake.state.thoughtNextDisplayAt, 15);
    assert.equal(wake.state.thoughtTimer, factionExpedition ? 1.5 : 2);
    assert.equal(canQueueNPCThought(wake.state, 14.999), false);
    assert.equal(canQueueNPCThought(wake.state, 15), true);
  }
});

test("offscreen expedition torch follows day and night through handoff", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    factionExpedition: true,
    nightStrength: 1,
    torchDrawTimer: 0.1,
  }));
  let update = worker.tick().find((message) => message.type === "updates");
  assert.ok(Math.abs(update.updates[0].state.torchDrawTimer - 0.42) < 0.00001);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, factionExpedition: true, nightStrength: 0 }],
  });
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.torchDrawTimer, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.torchDrawTimer, 0);
});

test("offscreen ranged expeditions carry torches on the road and preserve them on wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "soldier",
    weaponType: 3,
    factionExpedition: true,
    sourceCastleId: "outer",
    factionDeparted: true,
    targetCastleId: "another",
    nightStrength: 1,
    torchDrawTimer: 0,
  }));
  let update = worker.tick().find((message) => message.type === "updates");
  assert.ok(Math.abs(update.updates[0].state.torchDrawTimer - 0.42) < 0.00001);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, factionExpedition: true, nightStrength: 0 }],
  });
  update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.torchDrawTimer, 0);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, factionExpedition: true, nightStrength: 1 }],
  });
  update = worker.tick().find((message) => message.type === "updates");
  assert.ok(Math.abs(update.updates[0].state.torchDrawTimer - 0.42) < 0.00001);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.ok(Math.abs(wake.state.torchDrawTimer - 0.42) < 0.00001);
});

test("offscreen soldiers and bandits ignore the player", () => {
  const player = {
    index: PLAYER_COMBATANT_INDEX,
    isPlayer: true,
    x: 0,
    z: 1,
    groundY: 0,
    faction: "lord",
    alive: true,
    weaponType: 0,
    insideCentralCastle: false,
  };
  const enemy = createWorkerHarness();
  enemy.dispatch(createSimulation({
    faction: "frostwolf-clan",
    visionRange: 28,
    actionCooldown: 0,
  }));
  syncTypedCombatants(enemy, [player]);
  const enemyUpdate = enemy.tick().find((message) => message.type === "updates");
  assert.equal(enemyUpdate.actions.length, 0);
  assert.notEqual(enemyUpdate.updates[0].state.targetIndex, PLAYER_COMBATANT_INDEX);

  const ally = createWorkerHarness();
  ally.dispatch(createSimulation({ faction: "lord", visionRange: 28 }));
  syncTypedCombatants(ally, [player]);
  const allyUpdate = ally.tick().find((message) => message.type === "updates");
  assert.equal(allyUpdate.actions.length, 0);
  assert.notEqual(allyUpdate.updates[0].state.targetIndex, PLAYER_COMBATANT_INDEX);

  const bandit = createWorkerHarness();
  bandit.dispatch(createSimulation({ role: "bandit", faction: "bandit", visionRange: 28 }));
  syncTypedCombatants(bandit, [player]);
  const banditUpdate = bandit.tick().find((message) => message.type === "updates");
  assert.equal(banditUpdate.actions.length, 0);
  assert.notEqual(banditUpdate.updates[0].state.targetIndex, PLAYER_COMBATANT_INDEX);
});

test("offscreen bandits preserve their original goal instead of engaging the player", () => {
  const worker = createWorkerHarness();
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    faction: "lord", weaponType: 0, x: 0, z: 1,
  };
  worker.dispatch(createSimulation({ role: "bandit", faction: "bandit", visionRange: 28 }));
  syncTypedCombatants(worker, [player]);
  const firstUpdate = worker.tick().find((message) => message.type === "updates");
  const first = firstUpdate.updates[0].state;
  assert.equal(firstUpdate.actions.length, 0);
  assert.notEqual(first.targetIndex, PLAYER_COMBATANT_INDEX);
  assert.equal(first.playerCombatResumeAiState ?? null, null);
  assert.equal(first.goalX, 10);
  syncTypedCombatants(worker, [{ ...player, x: 1000 }]);
  const second = worker.tick().find((message) => message.type === "updates").updates[0].state;
  assert.equal(second.playerCombatResumeAiState ?? null, null);
  assert.equal(second.goalX, 10);
});

test("offscreen soldiers and bandits drop handed-off player targets and retaliation", () => {
  const player = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    faction: "lord", weaponType: 0, x: 0, z: 1,
  };
  for (const npc of [
    { faction: "frostwolf-clan" },
    { role: "bandit", faction: "bandit" },
  ]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      ...npc,
      visionRange: 28, aiState: "engage",
      combatTarget: player, targetIndex: player.index,
      retaliationTargetIndex: player.index, retaliationTimer: 3,
      playerCombatResumeAiState: "patrol",
      playerCombatResumeGoalX: 10, playerCombatResumeGoalZ: 0,
    }));
    syncTypedCombatants(worker, [player]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.equal(update.actions.length, 0);
    assert.notEqual(update.updates[0].state.targetIndex, player.index);
    assert.equal(update.updates[0].state.retaliationTargetIndex, -1);
    assert.equal(update.updates[0].state.playerCombatResumeAiState ?? null, null);
  }
});

test("offscreen soldiers choose a closer NPC rather than preferring the player", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({ faction: "frostwolf-clan", visionRange: 28 }));
  syncTypedCombatants(worker, [
    { index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, faction: "lord", weaponType: 0, x: 4, z: 0 },
    { index: 2, alive: true, faction: "lord", weaponType: 0, x: 1, z: 0 },
  ]);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.targetIndex, 2);
  assert.equal(update.actions[0].targetIndex, 2);
});

test("offscreen nomadic and regular bandits do not target one another", () => {
  for (const [faction, ally] of [["nomad-bandit", "bandit"], ["bandit", "nomad-bandit"]]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({ role: "bandit", faction, visionRange: 28 }));
    syncTypedCombatants(worker, [
      { index: 2, alive: true, role: "bandit", faction: ally, weaponType: 0, x: 1, z: 0 },
      { index: 3, alive: true, role: "soldier", faction: "lord", weaponType: 0, x: 3, z: 0 },
    ]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.equal(update.updates[0].state.targetIndex, 3);
    assert.ok(update.actions.every((action) => action.targetIndex !== 2));
  }
});

test("offscreen soldiers replace a locked or retaliatory enemy with the closest combatant", () => {
  const worker = createWorkerHarness();
  const oldEnemy = { index: 2, alive: true, faction: "lord", weaponType: 0, x: 8, z: 0 };
  const nearEnemy = { index: 3, alive: true, faction: "lord", weaponType: 0, x: 3, z: 0 };
  const player = { index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, faction: "lord", weaponType: 0, x: 5, z: 0 };
  worker.dispatch(createSimulation({
    faction: "frostwolf-clan", visionRange: 28, aiState: "engage",
    combatTarget: oldEnemy, targetIndex: 2,
    retaliationTargetIndex: 2, retaliationTimer: 3,
  }));
  syncTypedCombatants(worker, [oldEnemy, nearEnemy, player]);
  let state = worker.tick().find((message) => message.type === "updates").updates[0].state;
  assert.equal(state.targetIndex, 3);
  syncTypedCombatants(worker, [oldEnemy, nearEnemy, { ...player, x: 1 }]);
  state = worker.tick().find((message) => message.type === "updates").updates[0].state;
  assert.equal(state.targetIndex, 3);
});

test("offscreen recruits attack the ordered gate or hall while the lord remains nearby", () => {
  for (const targetCastleId of ["central", "sun-dune-fort"]) {
    for (const targetType of ["gate", "hall"]) {
      const worker = createWorkerHarness();
      const siege = {
        revision: 3, targetCastleId, targetType,
        x: 0, z: 0, goalX: 0, goalZ: 0, attackRadius: 1.25,
      };
      worker.dispatch(createSimulation({
        x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
        playerRecruitSiegeTarget: siege, aiState: "follow-player",
      }));
      syncTypedCombatants(worker, [{
        index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
        faction: "lord", weaponType: 0, x: 2, z: 0,
      }]);
      const result = worker.tick().find((message) => message.type === "updates");
      const action = result.actions.find((entry) => entry.structure);
      assert.equal(action?.structure.targetCastleId, targetCastleId);
      assert.equal(action?.structure.targetType, targetType);
      assert.equal(action?.structure.recruitOrderRevision, 3);
    }
  }
});

test("offscreen recruits finish a handed-off guard before attacking structures", () => {
  const worker = createWorkerHarness();
  const siege = {
    revision: 3, targetCastleId: "central", targetType: "gate",
    x: 0, z: 0, goalX: 0, goalZ: 0, attackRadius: 1.25,
  };
  worker.dispatch(createSimulation({
    x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
    playerRecruitSiegeTarget: siege, aiState: "follow-player",
    state: { guardTimer: 0.8, attackTimer: 0.4, attackResolved: false, attackTargetIndex: 3 },
  }));
  syncTypedCombatants(worker, [{
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    faction: "lord", weaponType: 0, x: 2, z: 0,
  }]);
  const guarded = worker.tick().find((message) => message.type === "updates");
  assert.equal(guarded.actions.some((entry) => entry.structure), false);
  assert.ok(guarded.updates[0].state.guardTimer > 0);
  assert.equal(guarded.updates[0].state.attackTargetIndex, -1);
  const resumed = worker.tick().find((message) => message.type === "updates");
  assert.equal(resumed.actions.some((entry) => entry.structure?.targetType === "gate"), true);
});

test("offscreen siege recruits fight ground enemies but melee recruits ignore wall guards", () => {
  for (const onWall of [false, true]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
      playerRecruitSiegeTarget: {
        revision: 1, targetCastleId: "outer", targetType: "gate",
        x: 0, z: 0, goalX: 0, goalZ: 0, attackRadius: 1.25,
      },
    }));
    syncTypedCombatants(worker, [
      { index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, faction: "lord", weaponType: 0, x: 0, z: 2 },
      {
        index: 2, alive: true, faction: "enemy", weaponType: 0,
        x: 1, z: 0, groundY: onWall ? 7 : 0,
        garrisonLevel: onWall ? "wall" : "ground",
      },
    ]);
    const result = worker.tick().find((message) => message.type === "updates");
    assert.equal(result.actions.some((action) => action.targetIndex === 2), !onWall);
    assert.equal(result.actions.some((action) => action.structure), onWall);
  }
});

test("offscreen ranged recruits prioritize wall enemies while assaulting a structure", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 2,
    aiState: "recruit-siege", visionRange: 50, rangedVisionRange: 50,
    playerRecruitSiegeTarget: {
      revision: 1, targetCastleId: "outer", targetType: "gate",
      x: 0, z: 0, goalX: 0, goalZ: 0, attackRadius: 1.25,
    },
  }));
  syncTypedCombatants(worker, [
    { index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, faction: "lord", weaponType: 0, x: 0, z: 2 },
    { index: 2, alive: true, faction: "enemy", weaponType: 2, x: 0, z: 12, groundY: 7, garrisonLevel: "wall" },
  ]);
  const result = worker.tick().find((message) => message.type === "updates");
  assert.equal(result.updates[0].state.targetIndex, 2);
  assert.equal(result.actions.some((action) => action.targetIndex === 2), true);
  assert.equal(result.actions.some((action) => action.structure), false);
});

test("offscreen recruits navigate to a siege target rather than stopping at follow distance", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
    playerRecruitSiegeTarget: {
      revision: 1, targetCastleId: "outer", targetType: "gate",
      x: 8, z: 0, goalX: 8, goalZ: 0, attackRadius: 1.25,
    },
  }));
  syncTypedCombatants(worker, [{
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    faction: "lord", weaponType: 0, x: 8, z: 1,
  }]);
  let attacked = false;
  for (let tick = 0; tick < 20 && !attacked; tick += 1) {
    const update = worker.tick().find((message) => message.type === "updates");
    attacked = update.actions.some((action) => action.structure?.targetType === "gate");
  }
  assert.equal(attacked, true);
});

test("offscreen siege recruits stop when the lord leaves and preserve cooldown over handoff", () => {
  const worker = createWorkerHarness();
  const siege = {
    revision: 1, targetCastleId: "outer", targetType: "hall",
    x: 0, z: 0, goalX: 0, goalZ: 0, attackRadius: 1.25,
  };
  const initial = createSimulation({
    x: 0, z: 0, playerRecruited: true, weaponType: 0, primaryWeaponType: 0,
    playerRecruitSiegeTarget: siege,
  });
  const leader = {
    index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
    faction: "lord", weaponType: 0, x: 0, z: 2,
  };
  worker.dispatch(initial);
  syncTypedCombatants(worker, [leader]);
  assert.ok(worker.tick().find((message) => message.type === "updates").actions.some((action) => action.structure));
  worker.dispatch({ type: "wake", index: initial.index, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.ok(wake.state.gateAttackCooldown > 0);
  worker.dispatch({
    ...initial, state: wake.state, x: wake.x, z: wake.z, groundY: wake.groundY,
    actionCooldown: wake.state.gateAttackCooldown,
  });
  let result = worker.tick().find((message) => message.type === "updates");
  assert.equal(result.actions.some((action) => action.structure), false);
  syncTypedCombatants(worker, [{ ...leader, x: 21, z: 0 }]);
  result = worker.tick().find((message) => message.type === "updates");
  assert.equal(result.updates[0].state.aiState, "follow-player");
  assert.equal(result.actions.some((action) => action.structure), false);
});

test("offscreen outlying wall soldiers ignore the player and target an enemy NPC", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: -20, groundY: 7, faction: "frostwolf-clan",
    weaponType: 2, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, aiState: "outlying-wall-patrol",
    route: [{ x: 0, z: -20 }],
  }));
  syncTypedCombatants(worker, [
    { index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true, faction: "lord", weaponType: 0, x: 0, z: -22, groundY: 0 },
    { index: 2, alive: true, faction: "lord", weaponType: 0, x: 0, z: -35, groundY: 0, targetCastleId: "sun-dune-fort" },
  ]);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.targetIndex, 2);
  assert.equal(update.actions[0].targetIndex, 2);
});

test("offscreen outlying wall guards target hostile recruits without castle orders", () => {
  for (const weaponType of [2, 3]) {
    for (const inside of [false, true]) {
      const worker = createWorkerHarness(0.9);
      const recruit = {
        index: 2, alive: true, faction: "lord", playerRecruited: true,
        weaponType: 0, x: 0, z: inside ? 8 : -35, groundY: 0,
        insideOutlyingCastleIds: inside ? ["sun-dune-fort"] : [],
      };
      worker.dispatch(createSimulation({
        x: 0, z: -20, groundY: 7, faction: "frostwolf-clan",
        weaponType, primaryWeaponType: weaponType, visionRange: 50, rangedVisionRange: 50,
        homeCastleId: "sun-dune-fort", garrisonLevel: "wall", wallPatrolMode: true,
        occupationGarrison: true, enteredCity: true, aiState: "outlying-wall-patrol",
        route: [{ x: 0, z: -20 }],
      }));
      syncTypedCombatants(worker, [recruit]);
      const update = worker.tick().find((message) => message.type === "updates");
      assert.equal(update.updates[0].state.targetIndex, 2);
      assert.equal(update.actions[0]?.targetIndex, 2);
    }
  }
});

test("offscreen outlying gate rocks target hostile recruits but not friendly recruits", () => {
  for (const [guardFaction, shouldAttack] of [["enemy", true], ["lord", false]]) {
    const worker = createWorkerHarness(0.9);
    worker.dispatch(createSimulation({
      x: 0, z: -30, groundY: 7, groundLockedY: 7, faction: guardFaction,
      weaponType: 0, primaryWeaponType: 0, visionRange: 50,
      homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
      occupationGarrison: true, enteredCity: true, aiState: "outlying-wall-patrol",
      centralCastleX: 0, centralCastleZ: 0, centralWallExtent: 30,
      castleRotationCosine: 1, castleRotationSine: 0,
      route: [{ x: 0, z: -30 }],
    }));
    syncTypedCombatants(worker, [{
      index: 2, generation: 3, alive: true, faction: "lord", playerRecruited: true,
      weaponType: 0, x: 0, z: -35, groundY: 0, insideOutlyingCastleIds: [],
    }]);
    const update = worker.tick().find((message) => message.type === "updates");
    const rock = update.actions.find((action) => action.worldAction?.type === "gate-rock");
    assert.equal(Boolean(rock), shouldAttack);
    if (rock) {
      assert.equal(rock.worldAction.targetIndex, 2);
      assert.equal(rock.worldAction.targetGeneration, 3);
    }
  }
});

test("offscreen outlying gate rocks target players in normal or F4 enemy mode", () => {
  for (const [guardFaction, testEnemyMode, playerIsEnemy, shouldAttack] of [
    ["redstone-legion", true, false, true],
    ["redstone-legion", false, true, true],
    ["redstone-legion", false, false, false],
    ["lord", true, true, false],
  ]) {
    const worker = createWorkerHarness(0.9);
    worker.dispatch(createSimulation({
      x: -5, z: -30, groundY: 7, faction: guardFaction,
      weaponType: 2, primaryWeaponType: 2,
      homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
      occupationGarrison: true, enteredCity: true, gateRockCooldown: 0,
      centralCastleX: 0, centralCastleZ: 0, centralWallExtent: 30,
      castleRotationCosine: 1, castleRotationSine: 0,
      outlyingRecruitRockAssignment: {
        targetIndex: PLAYER_COMBATANT_INDEX,
        targetGeneration: 0,
        rank: 0,
        playerIsEnemy,
      },
      route: [{ x: -5, z: -30 }],
    }));
    syncTypedCombatants(worker, [{
      index: PLAYER_COMBATANT_INDEX,
      alive: true,
      role: "soldier",
      faction: "lord",
      isPlayer: true,
      testEnemyMode,
      weaponType: -1,
      x: 0,
      z: -35,
      groundY: 0,
      insideOutlyingCastleIds: [],
    }]);

    const update = worker.tick().find((message) => message.type === "updates");
    const rock = update.actions.find((action) =>
      action.worldAction?.outlyingRecruitDefense
    );
    assert.equal(Boolean(rock), shouldAttack);
    if (rock) {
      assert.equal(rock.worldAction.targetIndex, PLAYER_COMBATANT_INDEX);
    }
  }
});

test("offscreen outlying ranged defenders continue assigned rock defense across handoff", () => {
  const worker = createWorkerHarness(0.9);
  const initial = createSimulation({
    x: -5, z: -30, groundY: 7, groundLockedY: 7, faction: "enemy",
    weaponType: 2, primaryWeaponType: 2,
    homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, aiState: "outlying-wall-patrol",
    centralCastleX: 0, centralCastleZ: 0, centralWallExtent: 30,
    castleRotationCosine: 1, castleRotationSine: 0, gateRockCooldown: 0,
    outlyingRecruitRockAssignment: { targetIndex: 2, targetGeneration: 3, rank: 0 },
    route: [{ x: -5, z: -30 }],
  });
  worker.dispatch(initial);
  const recruit = {
    index: 2, generation: 3, alive: true, faction: "lord", playerRecruited: true,
    weaponType: 0, x: 0, z: -35, groundY: 0, insideOutlyingCastleIds: [],
  };
  syncTypedCombatants(worker, [recruit]);
  const first = worker.tick().find((message) => message.type === "updates");
  const rock = first.actions.find((action) => action.worldAction?.outlyingRecruitDefense);
  assert.equal(rock?.worldAction.targetIndex, 2);
  assert.equal(rock?.worldAction.targetGeneration, 3);
  worker.dispatch({ type: "wake", index: 1, generation: 0 });
  const wake = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.ok(wake.state.gateRockCooldown > 0);
  worker.dispatch({ ...initial, x: wake.x, z: wake.z, state: wake.state });
  const resumed = worker.tick().find((message) => message.type === "updates");
  assert.equal(resumed.actions.some((action) => action.worldAction?.outlyingRecruitDefense), false);
  syncTypedCombatants(worker, [{ ...recruit, faction: "enemy" }]);
  worker.setSimulationState(1, { gateRockCooldown: 0 });
  const friendly = worker.tick().find((message) => message.type === "updates");
  assert.equal(friendly.actions.some((action) => action.worldAction?.outlyingRecruitDefense), false);
});

test("offscreen assigned rock defenders move along the wall and stop after cancellation", () => {
  const worker = createWorkerHarness(0.9);
  worker.dispatch(createSimulation({
    x: -12, z: -30, groundY: 7, groundLockedY: 7, faction: "enemy",
    weaponType: 2, primaryWeaponType: 2,
    homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, centralCastleX: 0, centralCastleZ: 0,
    centralWallExtent: 30, castleRotationCosine: 1, castleRotationSine: 0,
    outlyingRecruitRockAssignment: { targetIndex: 2, targetGeneration: 0, rank: 0 },
    route: [{ x: -12, z: -30 }],
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, faction: "lord", playerRecruited: true,
    weaponType: 0, x: 0, z: -35, groundY: 0,
  }]);
  const first = worker.tick().find((message) => message.type === "updates");
  assert.ok(first.updates[0].x > -12);
  assert.equal(first.actions.some((action) => action.worldAction?.outlyingRecruitDefense), false);
  worker.dispatch({ type: "sync-states", states: [{ index: 1, outlyingRecruitRockAssignment: null }] });
  const cancelled = worker.tick().find((message) => message.type === "updates");
  assert.equal(cancelled.actions.some((action) => action.worldAction?.outlyingRecruitDefense), false);
});

test("offscreen wall guards do not attack friendly or unordered non-recruited soldiers", () => {
  for (const [guardFaction, playerRecruited] of [["lord", true], ["frostwolf-clan", false]]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: 0, z: -20, groundY: 7, faction: guardFaction,
      weaponType: 2, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
      homeCastleId: "sun-dune-fort", garrisonLevel: "wall", wallPatrolMode: true,
      occupationGarrison: true, enteredCity: true, route: [{ x: 0, z: -20 }],
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true, faction: "lord", playerRecruited,
      weaponType: 0, x: 0, z: -35, groundY: 0,
    }]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.notEqual(update.updates[0].state.targetIndex, 2);
    assert.equal(update.actions.length, 0);
  }
});

test("offscreen garrison responds to recruited intruders in central and outlying castles", () => {
  for (const central of [false, true]) {
    const worker = createWorkerHarness();
    const homeCastleId = central ? null : "sun-dune-fort";
    worker.dispatch(createSimulation({
      x: 0, z: 0, groundY: 0, faction: "frostwolf-clan",
      weaponType: 0, visionRange: 50, homeCastleId,
      isCentralDefender: central, occupationGarrison: !central,
      garrisonLevel: "ground", insideCentralCastle: central,
      insideOutlyingCastleIds: central ? [] : [homeCastleId],
      aiState: "fireside", taskPhase: "act", taskTimer: 30,
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true, faction: "lord", playerRecruited: true,
      weaponType: 0, x: 0, z: 1, groundY: 0,
      insideCentralCastle: central,
      insideOutlyingCastleIds: central ? [] : [homeCastleId],
    }]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.equal(update.updates[0].state.targetIndex, 2);
    assert.ok(update.actions.some((action) => action.targetIndex === 2));
  }
});

test("offscreen wall guards retain recruited targets across typed sync and wake handoff", () => {
  const worker = createWorkerHarness(0.9);
  const recruit = {
    index: 2, alive: true, faction: "lord", playerRecruited: true,
    weaponType: 0, x: 0, z: -35, groundY: 0,
  };
  const initial = createSimulation({
    x: 0, z: -20, groundY: 7, faction: "frostwolf-clan",
    weaponType: 2, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, route: [{ x: 0, z: -20 }],
    aiState: "engage", combatActive: true, targetIndex: 2, combatTarget: recruit,
  });
  worker.dispatch(initial);
  const first = worker.tick().find((message) => message.type === "updates");
  assert.equal(first.actions[0]?.targetIndex, 2);
  syncTypedCombatants(worker, [recruit]);
  worker.dispatch({ type: "wake", index: initial.index, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.targetIndex, 2);
  worker.dispatch({
    ...initial, state: wake.state, x: wake.x, z: wake.z, groundY: wake.groundY,
    goalX: wake.goalX, goalZ: wake.goalZ,
  });
  const resumed = worker.tick().find((message) => message.type === "updates");
  assert.equal(resumed.updates[0].state.targetIndex, 2);
  syncTypedCombatants(worker, [{ ...recruit, playerRecruited: false }]);
  const updated = worker.tick().find((message) => message.type === "updates");
  assert.notEqual(updated.updates[0].state.targetIndex, 2);
  assert.equal(updated.actions.some((action) => action.targetIndex === 2), false);
});

test("offscreen ground guards cannot detect recruited followers through a closed gate", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: -20, groundY: 0, faction: "frostwolf-clan",
    weaponType: 2, visionRange: 50, rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort", garrisonLevel: "ground",
    occupationGarrison: true, insideOutlyingCastleIds: ["sun-dune-fort"],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true,
    combatants: [{
      index: 2, alive: true, faction: "lord", playerRecruited: true,
      weaponType: 0, x: 0, z: -40, groundY: 0,
      insideOutlyingCastleIds: [], closedOutlyingCastleIds: ["sun-dune-fort"],
    }],
  });
  const update = worker.tick().find((message) => message.type === "updates");
  assert.notEqual(update.updates[0].state.targetIndex, 2);
  assert.equal(update.actions.some((action) => action.targetIndex === 2), false);
});

test("offscreen wall guards cannot shoot recruited intruders through obstacles", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: -20, groundY: 7, faction: "frostwolf-clan",
    weaponType: 2, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, route: [{ x: 0, z: -20 }],
    dynamicLineOfSightBoxes: [{ minX: -3, maxX: 3, minY: 0, maxY: 8, minZ: -1, maxZ: 1 }],
  }));
  syncTypedCombatants(worker, [{
    index: 2, alive: true, faction: "lord", playerRecruited: true,
    weaponType: 0, x: 0, z: 8, groundY: 0,
    insideOutlyingCastleIds: ["sun-dune-fort"],
  }]);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.actions.some((action) => action.targetIndex === 2), false);
});

test("offscreen bandit archers do not shoot at the player", () => {
  function fire(randomValue, motionVelocityX) {
    const worker = createWorkerHarness(randomValue);
    worker.dispatch(createSimulation({
      role: "bandit", faction: "bandit", weaponType: 2, primaryWeaponType: 2,
      visionRange: 28,
    }));
    syncTypedCombatants(worker, [{
      index: PLAYER_COMBATANT_INDEX, isPlayer: true, alive: true,
      faction: "lord", weaponType: 0, x: 0, z: 10, motionVelocityX,
    }]);
    return worker.tick().find((message) => message.type === "updates");
  }
  for (const result of [fire(0, 4), fire(0.9, 4), fire(0, 0)]) {
    assert.equal(result.actions.length, 0);
    assert.notEqual(
      result.updates[0].state.targetIndex,
      PLAYER_COMBATANT_INDEX,
    );
  }
});

test("offscreen crossbow trails use bolt speed while bow trails remain unchanged", () => {
  function projectile(weaponType) {
    const worker = createWorkerHarness(0.9);
    worker.dispatch(createSimulation({
      faction: "frostwolf-clan", weaponType, primaryWeaponType: weaponType,
      visionRange: 28,
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true, faction: "lord", weaponType: 0, x: 0, z: 10,
    }]);
    return worker.tick().find((message) => message.type === "updates").actions[0].projectile;
  }
  const bolt = projectile(2);
  assert.ok(Math.abs(Math.hypot(
    bolt.endX - bolt.startX,
    bolt.endY - bolt.startY,
    bolt.endZ - bolt.startZ,
  ) / bolt.duration - 57) < 1e-6);
  assert.equal(projectile(3).duration, 0.7);
});

test("offscreen projectile snapshots preserve rider height and mount revisions", () => {
  const worker = createWorkerHarness(0.9);
  const mount = createNomadMountState();
  const rider = {
    nomadBandit: true, alive: true, scale: 0.9, mount,
  };
  worker.dispatch(createSimulation({
    ...rider, faction: "nomad-bandit", role: "bandit", weaponType: 3,
  }));
  const offset = getNomadRiderHeightOffset(rider);
  syncTypedCombatants(worker, [{
    index: 2, alive: true, faction: "lord", weaponType: 0, x: 0, z: 10,
    nomadRiderHeightOffset: offset, nomadMountRevision: 3,
  }]);
  const target = worker.getCombatant(2);
  assert.equal(target.nomadRiderHeightOffset, offset);
  worker.setSimulationState(1, { action: target });
  const action = worker.publish().messages.find((message) => message.type === "updates").actions[0];
  assert.ok(Math.abs(action.projectile.startY - offset - 1.25) < 1e-6);
  assert.equal(action.projectile.endY, offset + 1.05);
  assert.equal(action.actorMountRevision, 0);
  assert.equal(action.targetMountRevision, 3);

  syncTypedCombatants(worker, [{
    index: 2, alive: true, faction: "lord", weaponType: 0, x: 0, z: 10,
    nomadRiderHeightOffset: 0, nomadMountRevision: 4,
  }]);
  assert.equal(worker.getCombatant(2).nomadRiderHeightOffset, 0);
  worker.setSimulationState(1, {
    mount: { ...mount, phase: "dead", revision: 1 },
    action: worker.getCombatant(2),
  });
  const dismounted = worker.publish().messages.find((message) => message.type === "updates").actions[0];
  assert.equal(dismounted.projectile.startY, 1.25);
  assert.equal(dismounted.projectile.endY, 1.05);
  assert.equal(dismounted.actorMountRevision, 1);
  assert.equal(dismounted.targetMountRevision, 4);
});

test("offscreen ranged visibility follows mounted and dismounted rider heights", () => {
  const worker = createWorkerHarness();
  const shooter = {
    x: 0, z: 0, groundY: 0, alive: true, role: "bandit", faction: "nomad-bandit",
    weaponType: 3, nomadBandit: true, scale: 0.9, mount: { phase: "mounted" },
    navigation: {
      lineOfSightBoxes: [{ minX: 4, maxX: 6, minY: 0, maxY: 1.8, minZ: -1, maxZ: 1 }],
    },
  };
  const target = { x: 10, z: 0, groundY: 0, nomadRiderHeightOffset: getNomadRiderHeightOffset(shooter) };
  assert.equal(worker.hasClearRangedShot(shooter, target), true);
  shooter.mount.phase = "dead";
  target.nomadRiderHeightOffset = 0;
  assert.equal(worker.hasClearRangedShot(shooter, target), false);
});

test("offscreen spear soldiers attack at longer reach than sword soldiers", () => {
  function actions(weaponType, distance) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      faction: "frostwolf-clan", weaponType, primaryWeaponType: weaponType,
      visionRange: 28,
    }));
    syncTypedCombatants(worker, [{
      index: 2, alive: true,
      faction: "lord", weaponType: 0, x: distance, z: 0,
    }]);
    return worker.tick().find((message) => message.type === "updates").actions;
  }
  assert.equal(actions(1, 2.4).length, 1);
  assert.equal(actions(1, 2.8).length, 0);
  assert.equal(actions(0, 2.4).length, 0);
  assert.equal(actions(0, 1.7).length, 1);
});

test("a clear offscreen route joins a parallel road without losing its goal", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 6, z: -240, goalX: 6, goalZ: -280, route: [{ x: 6, z: -280 }],
  }));
  const update = worker.tick().find(entry => entry.type === "updates").updates[0];
  assert.ok(update.x < 6 && update.z < -240);
  assert.equal(update.goalX, 6);
  assert.equal(update.goalZ, -280);
});

test("worker applies transferable combatant snapshots", () => {
  const worker = createWorkerHarness();
  const fields = [
    "index",
    "x",
    "z",
    "groundY",
    "weaponType",
    "visibilityRange",
    "rangedVisionRange",
    "alive",
    "enteredCity",
    "insideCentralCastle",
    "isCentralAttacker",
    "isDepartingCentralExpedition",
    "onCentralWall",
  ];
  const values = new Float64Array([
    7, 12, -4, 3, 2, 42, 50, 1, 0, 1, 1, 0, 1,
  ]);
  worker.dispatch({
    type: "sync-combatants-typed",
    fields,
    values: values.buffer,
    metadata: [{
      faction: "bandit",
      homeCastleId: null,
      targetCastleId: "central",
      insideOutlyingCastleIds: [],
    }],
    closedOutlyingCastleIds: ["outer-castle"],
  });
  worker.dispatch(createSimulation({
    index: 1,
    faction: "lord",
    targetCastleId: null,
    weaponType: 3,
    x: 0,
    z: 0,
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(message);
});

test("offscreen ranged units fire within the illuminated vision range", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 1,
    x: 0,
    z: 0,
    weaponType: 3,
    visionRange: 50,
    rangedVisionRange: 50,
    goalX: 0,
    goalZ: 0,
    route: [],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 60,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      visibilityRange: 20,
    }],
  });

  let message;
  let fired = false;
  for (let tick = 0; tick < 15 && !fired; tick += 1) {
    message = worker.tick().find((entry) => entry.type === "updates");
    fired = message.actions.some((action) => action.targetIndex === 2);
  }
  assert.equal(message.updates[0].state.targetIndex, 2);
  assert.equal(fired, true);
  assert.equal(worker.getSimulationState(1).x, 0);
});

test("offscreen ground ranged attackers include illumination in central wall firing range", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 1,
    faction: "lord",
    x: 0,
    z: -90,
    weaponType: 3,
    visionRange: 50,
    rangedVisionRange: 50,
    goalX: 0,
    goalZ: -90,
    route: [],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 0,
      z: -30,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      visibilityRange: 20,
      insideCentralCastle: true,
      onCentralWall: true,
      garrisonLevel: "wall",
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.targetIndex, 2);
});

test("offscreen outlying wall guards include illumination in firing range", () => {
  const worker = createWorkerHarness();
  const attacker = {
    index: 2,
    x: 0,
    z: 37,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    visibilityRange: 20,
    targetCastleId: "sun-dune-fort",
    insideOutlyingCastleIds: ["sun-dune-fort"],
  };
  worker.dispatch(createSimulation({
    index: 1,
    x: 0,
    z: -20,
    groundY: 7,
    weaponType: 2,
    visionRange: 50,
    rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort",
    garrisonLevel: "wall",
    occupationGarrison: true,
    wallPatrolMode: true,
    centralWallExtent: 20,
    insideOutlyingCastleIds: ["sun-dune-fort"],
    goalX: 0,
    goalZ: -20,
    route: [{ x: 0, z: -20 }],
  }));
  syncTypedCombatants(worker, [attacker]);

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.state.targetIndex, 2);
  assert.equal(update.aiState, "engage");
});

test("offscreen worker advances NPC routes without main-thread frames", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation());
  const first = worker.tick().find((message) => message.type === "updates");
  const second = worker.tick().find((message) => message.type === "updates");
  assert(first);
  assert(second);
  assert(second.updates[0].x > first.updates[0].x);
  assert(second.updates[0].moving);
});

test("offscreen garrison patrols until an attacker enters", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    homeCastleId: "sun-dune-fort",
    occupationGarrison: true,
    garrisonLevel: "ground",
    targetCastleId: null,
    castleTarget: null,
    insideOutlyingCastleIds: ["sun-dune-fort"],
    goalX: 0,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
  }));

  const idle = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.ok(idle.x > 0);
  assert.equal(idle.z, 0);
  assert.equal(idle.moving, true);
  assert.equal(idle.aiState, "outlying-ground-patrol");

  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 2,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "sun-dune-fort",
      enteredCity: true,
      insideOutlyingCastleIds: ["sun-dune-fort"],
    }],
  });
  const engaged = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(engaged.aiState, "engage");
  assert.equal(engaged.moving, true);
});

test("offscreen assault follows synchronized outlying ramp staging targets", () => {
  const worker = createWorkerHarness();
  const firstStage = { x: 35.5, z: 35.5, attackRadius: 0, stagingTarget: true };
  const secondStage = { x: 35.5, z: -35.5, attackRadius: 0, stagingTarget: true };
  worker.dispatch(createSimulation({
    index: 6,
    x: 40,
    z: 40,
    targetCastleId: "outer-castle",
    occupationGarrison: false,
    enteredCity: false,
    castleTarget: firstStage,
    goalX: firstStage.x,
    goalZ: firstStage.z,
    route: [],
  }));
  const first = worker.tick().find(entry => entry.type === "updates").updates[0];
  assert.equal(first.goalX, firstStage.x);
  assert.equal(first.goalZ, firstStage.z);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 6,
      targetCastleId: "outer-castle",
      occupationGarrison: false,
      enteredCity: false,
      castleTarget: secondStage,
      goalX: secondStage.x,
      goalZ: secondStage.z,
    }],
  });
  const second = worker.tick().find(entry => entry.type === "updates").updates[0];
  assert.equal(second.goalX, secondStage.x);
  assert.equal(second.goalZ, secondStage.z);
});

test("central low-frequency guard waits for the gate, pursues outside, and keeps its target on wake", () => {
  for (const type of ["sync-states", "sync"]) {
    const worker = createWorkerHarness();
    const gate = {
      castleId: "central", minX: -2, maxX: 2,
      minY: 0, maxY: 4, minZ: -3.2, maxZ: -2.8,
    };
    const target = {
      index: 9, x: 0, z: -12, groundY: 0, faction: "enemy",
      alive: true, weaponType: 0, targetCastleId: "central",
      insideCentralCastle: false,
    };
    const initial = createSimulation({
      x: 0, z: 0, groundY: 0, isCentralDefender: true,
      insideCentralCastle: true, centralInteriorLimit: 3,
      centralGateDoorZ: -3, centralGatePassable: false,
      centralGateDestroyed: false, goalX: 0, goalZ: 0, route: [],
      dynamicLineOfSightBoxes: [gate],
    });
    initial.navigation.boxes.push(gate);
    worker.dispatch(initial);
    syncTypedCombatants(worker, [target]);
    worker.tick();
    assert.notEqual(worker.getSimulationState(1).targetIndex, target.index);
    worker.dispatch({
      type, combatants: [target],
      states: [{
        index: 1, centralGatePassable: true, centralGateDoorZ: -3,
        dynamicLineOfSightBoxes: [],
      }],
    });
    for (let tick = 0; tick < 7; tick += 1) worker.tick();
    const simulation = worker.getSimulationState(1);
    assert.ok(simulation.z < -3, `${type}: guard must cross the former interior limit`);
    assert.equal(simulation.targetIndex, target.index);
    worker.dispatch({ type: "wake", index: 1 });
    const snapshot = worker.tick().find(entry => entry.type === "wake-snapshot");
    assert.equal(snapshot.state.targetIndex, target.index);
    assert.equal(snapshot.state.combatActive, true);
  }
});

test("central low-frequency guard stops when the gate closes and resumes when it reopens", () => {
  const worker = createWorkerHarness();
  const gate = {
    castleId: "central", minX: -2, maxX: 2,
    minY: 0, maxY: 4, minZ: -3.2, maxZ: -2.8,
  };
  const target = {
    index: 9, x: 0, z: -12, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    insideCentralCastle: false,
  };
  worker.dispatch(createSimulation({
    x: 0, z: 0, groundY: 0, isCentralDefender: true,
    insideCentralCastle: true, centralInteriorLimit: 3,
    centralGateDoorZ: -3, centralGatePassable: true,
    centralGateDestroyed: false, goalX: 0, goalZ: 0, route: [],
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, target.index);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, centralGatePassable: false, dynamicLineOfSightBoxes: [gate] }],
  });
  for (let tick = 0; tick < 4; tick += 1) worker.tick();
  let simulation = worker.getSimulationState(1);
  assert.ok(simulation.z > -3);
  assert.notEqual(simulation.targetIndex, target.index);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, centralGatePassable: true, dynamicLineOfSightBoxes: [] }],
  });
  for (let tick = 0; tick < 6; tick += 1) worker.tick();
  simulation = worker.getSimulationState(1);
  assert.ok(simulation.z < -3);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, centralGatePassable: false, dynamicLineOfSightBoxes: [gate] }],
  });
  worker.tick();
  assert.ok(simulation.z < -3, "an exterior guard must not be teleported inside");
  assert.equal(simulation.targetIndex, target.index);
  syncTypedCombatants(worker, []);
  worker.tick();
  assert.ok(simulation.z < -3, "losing the target must not teleport the guard through the gate");
});

test("central low-frequency guard retains its pursuit path around obstacles", () => {
  const worker = createWorkerHarness();
  const navigation = createSimulation().navigation;
  navigation.boxes = [{ minX: -1, maxX: 1, minZ: -5, maxZ: -3 }];
  const target = {
    index: 9, x: 0, z: -12, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    insideCentralCastle: false,
  };
  worker.dispatch(createSimulation({
    x: 0, z: 0, speed: 0.5, groundY: 0, isCentralDefender: true,
    insideCentralCastle: true, centralGatePassable: true,
    centralGateDoorZ: -3, goalX: 0, goalZ: 0, route: [], navigation,
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, target.index);
  assert.ok(worker.pathFindCalls() > 0);
  assert.ok(worker.getSimulationState(1).path.length > 0);
  worker.tick();
  assert.equal(worker.pathFindCalls(), 0);
});

test("central low-frequency guard prioritizes interior enemies and respects exterior sight", () => {
  const worker = createWorkerHarness();
  const outside = {
    index: 9, x: 0, z: -6, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    insideCentralCastle: false,
  };
  const inside = {
    index: 10, x: 8, z: 0, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    insideCentralCastle: true,
  };
  worker.dispatch(createSimulation({
    x: 0, z: 0, groundY: 0, isCentralDefender: true,
    insideCentralCastle: true, centralInteriorLimit: 3,
    centralGateDoorZ: -3, centralGateDestroyed: true,
    goalX: 0, goalZ: 0, route: [],
    dynamicLineOfSightBoxes: [{
      minX: -2, maxX: 2, minY: 0, maxY: 4, minZ: -4, maxZ: -3,
    }],
  }));
  syncTypedCombatants(worker, [inside, outside]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, inside.index);
  syncTypedCombatants(worker, [outside]);
  worker.tick();
  assert.notEqual(worker.getSimulationState(1).targetIndex, outside.index);
  worker.dispatch({ type: "sync-states", states: [{ index: 1, dynamicLineOfSightBoxes: [] }] });
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, outside.index);
});

test("outlying ground garrison pursues outside and keeps its target on wake", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 8, z: 0, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, insideOutlyingCastleIds: [],
    closedOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    index: 6, x: 0, z: 0, groundY: 0, enteredCity: true,
    homeCastleId: "outer-castle", garrisonLevel: "ground",
    occupationGarrison: true, centralInteriorLimit: 3,
    insideOutlyingCastleIds: ["outer-castle"],
    goalX: 0, goalZ: 0, route: [],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true, combatants: [target],
  });
  worker.tick();
  worker.getSimulationState(6).navigation.lineOfSightBoxes = [{
    minX: 3, maxX: 3.2, minY: 0, maxY: 6, minZ: -2, maxZ: 2,
  }];
  let update;
  for (let tick = 0; tick < 6; tick += 1) {
    update = worker.tick().find(entry => entry.type === "updates").updates[0];
  }
  assert.ok(update.x > 3, "the guard can leave the former interior limit");
  assert.equal(update.state.targetIndex, target.index);
  worker.dispatch({ type: "wake", index: 6 });
  const snapshot = worker.tick().find(entry => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.targetIndex, target.index);
  assert.equal(snapshot.state.combatActive, true);
});

test("outlying ground retaliation waits behind a closed gate and resumes when it opens", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 8, z: 0, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, insideOutlyingCastleIds: [],
    closedOutlyingCastleIds: ["outer-castle"],
  };
  const gate = {
    castleId: "outer-castle", minX: 3, maxX: 3.5,
    minY: 0, maxY: 6, minZ: -2, maxZ: 2,
  };
  worker.dispatch(createSimulation({
    index: 6, x: 0, z: 0, groundY: 0, enteredCity: true,
    homeCastleId: "outer-castle", garrisonLevel: "ground",
    occupationGarrison: true, centralInteriorLimit: 3,
    insideOutlyingCastleIds: ["outer-castle"],
    retaliationTargetIndex: target.index, retaliationTimer: 5,
    goalX: 0, goalZ: 0, route: [],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true, combatants: [target],
  });
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 6, enteredCity: true, dynamicLineOfSightBoxes: [gate] }],
  });
  const blocked = worker.tick().find(entry => entry.type === "updates");
  assert.equal(blocked.updates[0].x, 0);
  assert.equal(blocked.updates[0].state.targetIndex, target.index);
  assert.equal(blocked.actions.length, 0);
  assert.ok(worker.getSimulationState(6).navigation.boxes.some(box => box.castleId === "outer-castle"));

  worker.dispatch({
    type: "sync",
    combatants: [{ ...target, closedOutlyingCastleIds: [] }],
    states: [{ index: 6, enteredCity: true, dynamicLineOfSightBoxes: [] }],
  });
  assert.equal(worker.getSimulationState(6).navigation.boxes.some(box => box.castleId === "outer-castle"), false);
  let resumed;
  for (let tick = 0; tick < 6; tick += 1) {
    resumed = worker.tick().find(entry => entry.type === "updates").updates[0];
  }
  assert.ok(resumed.x > 3, "opening or destroying the gate resumes pursuit");
  assert.equal(resumed.state.targetIndex, target.index);
});

test("outlying ground melee follows elevated ground targets without striking across height", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 1, z: 0, groundY: 1.2, faction: "enemy",
    alive: true, weaponType: 0, insideOutlyingCastleIds: [],
    closedOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    index: 6, x: 0, z: 0, groundY: 0, enteredCity: true,
    homeCastleId: "outer-castle", garrisonLevel: "ground",
    occupationGarrison: true, insideOutlyingCastleIds: ["outer-castle"],
    goalX: 0, goalZ: 0, route: [],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true, combatants: [target],
  });
  const result = worker.tick().find(entry => entry.type === "updates");
  assert.equal(result.updates[0].state.targetIndex, target.index);
  assert.equal(result.actions.length, 0);
});

test("offscreen central defenders patrol until an attacker enters central castle", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    homeCastleId: null,
    occupationGarrison: false,
    isCentralDefender: true,
    wallPatrolMode: false,
    targetCastleId: null,
    castleTarget: null,
    insideCentralCastle: true,
    goalX: 0,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
  }));

  const idle = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(idle.moving, true);
  assert.equal(idle.aiState, "solo-patrol");

  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 2,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "central",
      enteredCity: true,
      insideCentralCastle: true,
    }],
  });

  const engaged = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(engaged.aiState, "engage");
  assert.equal(engaged.moving, true);
});

test("central ground patrol takes its handed-off route around a building before waking", () => {
  const worker = createWorkerHarness();
  const building = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
  const init = createSimulation({
    x: -5,
    z: 0,
    isCentralDefender: true,
    insideCentralCastle: true,
    aiState: "solo-patrol",
    goalX: 5,
    goalZ: 0,
    route: [{ x: 5, z: 0 }, { x: 0, z: 0 }],
    loopRoute: true,
    handoffPath: [{ x: 5, z: 0 }],
  });
  init.navigation.patrolBuildingBoxes = [building];
  worker.dispatch(init);

  let reachedCourtyard = false;
  for (let tick = 0; tick < 24; tick += 1) {
    const { updates: [soldier] } = worker.tick().find(entry => entry.type === "updates");
    assert.equal(hitsPatrolBuilding([building], soldier.x, soldier.z, init.navigation.radius), false);
    if (soldier.x >= 4.7) reachedCourtyard = true;
    assert.notDeepEqual([soldier.goalX, soldier.goalZ], [0, 0]);
  }
  assert.ok(reachedCourtyard, "the soldier reaches the outdoor waypoint instead of stopping at the building");

  worker.dispatch({ type: "wake", index: init.index });
  const snapshot = worker.tick().find(entry => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.aiState, "solo-patrol");
  assert.equal(hitsPatrolBuilding([building], snapshot.goalX, snapshot.goalZ, init.navigation.radius), false);
});

test("central ground patrol follows a full path around a large static obstacle", () => {
  const worker = createWorkerHarness();
  const obstacle = { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -3, maxZ: 3 };
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([
      obstacle.minX, obstacle.maxX, obstacle.minY, obstacle.maxY,
      obstacle.minZ, obstacle.maxZ,
    ]),
  });
  const init = createSimulation({
    x: -7, z: 0, isCentralDefender: true, insideCentralCastle: true,
    aiState: "patrol", goalX: 7, goalZ: 0,
    route: [{ x: 7, z: 0 }, { x: 7, z: 8 }], loopRoute: true,
  });
  worker.dispatch(init);

  let followedFullPath = false;
  let reachedGoal = false;
  for (let tick = 0; tick < 30; tick += 1) {
    worker.tick();
    const state = worker.getSimulationState(1);
    assert.equal(worker.isWalkable(state.navigation, state.x, state.z), true);
    if (state.path.length > 1 && !state.stuckDetour) followedFullPath = true;
    if (Math.hypot(state.x - 7, state.z) < 1) {
      reachedGoal = true;
      break;
    }
  }
  assert.ok(followedFullPath, "the worker retains the planned path instead of a short sidestep");
  assert.ok(reachedGoal, "the patrol reaches its original goal without crossing the obstacle");
});

test("central ground patrol recovers a stalled existing path without skipping its goal", () => {
  const worker = createWorkerHarness();
  worker.dispatch({
    type: "static-obstacles",
    bounds: new Float64Array([4.5, 6.5, 0, 3, -3, 3]),
  });
  worker.dispatch(createSimulation({
    x: 0, z: 0, speed: 0, isCentralDefender: true, insideCentralCastle: true,
    aiState: "patrol", goalX: 10, goalZ: 0,
    route: [{ x: 10, z: 0 }, { x: 10, z: 10 }], loopRoute: true,
    handoffPath: [{ x: 4, z: 2 }, { x: 10, z: 0 }],
  }));
  worker.setSimulationState(1, {
    navStuckAnchorX: 0, navStuckAnchorZ: 0, navStuckTimer: 2.5,
  });
  syncTypedCombatants(worker, [{
    index: 2, x: 1, z: 0, groundY: 0, alive: true,
    role: "soldier", faction: "lord", weaponType: 0,
  }]);
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.ok(Math.hypot(state.x, state.z) > 0);
  assert.equal(state.routeIndex, 0);
  assert.deepEqual([state.goalX, state.goalZ], [10, 0]);
  assert.equal(state.navStuckTimer, 0);
  assert.ok(!state.stuckDetour);
  assert.equal(worker.isWalkable(state.navigation, state.x, state.z), true);
  assert.ok(Math.hypot(state.x - 1, state.z) >= state.navigation.radius * 2);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.deepEqual([snapshot.state.goalX, snapshot.state.goalZ], [10, 0]);
});

test("central ground patrol keeps a pending path search while waiting for Worker slices", () => {
  const worker = createWorkerHarness(undefined, StableMinHeap, 0.5);
  const init = createSimulation({
    x: -8, z: 0, isCentralDefender: true, insideCentralCastle: true,
    aiState: "solo-patrol", goalX: 8, goalZ: 0,
    route: [{ x: 8, z: 0 }, { x: 8, z: 8 }], loopRoute: true,
  });
  init.navigation.boxes = [{ minX: -2, maxX: 2, minZ: -3, maxZ: 3 }];
  worker.dispatch(init);
  worker.tick();
  assert.equal(worker.pendingPaths(), 1);
  for (let tick = 0; tick < 10; tick += 1) worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(worker.pendingPaths(), 1);
  assert.equal(state.routeIndex, 0);
  assert.deepEqual([state.goalX, state.goalZ], [8, 0]);
  let slices = 0;
  while (worker.pendingPaths() && slices < 10000) {
    assert.equal(worker.runScheduled(), true);
    slices += 1;
  }
  assert.equal(worker.pendingPaths(), 0);
  assert.ok(state.path.length > 1);
});

test("central ground patrol retains its shared stuck timer across sleep and wake", () => {
  const init = createSimulation({
    speed: 0, isCentralDefender: true, insideCentralCastle: true,
    aiState: "solo-patrol", goalX: 10, goalZ: 0,
    route: [{ x: 10, z: 0 }, { x: 10, z: 10 }], loopRoute: true,
    state: { navStuckTimer: 1.5, navStuckAnchorX: 0, navStuckAnchorZ: 0 },
  });
  const worker = createWorkerHarness();
  worker.dispatch(init);
  worker.tick();
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.publish().messages.find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.navStuckTimer, 2);

  const resumed = createWorkerHarness();
  resumed.dispatch({ ...init, x: snapshot.x, z: snapshot.z, state: snapshot.state });
  resumed.tick();
  assert.equal(resumed.getSimulationState(1).navStuckTimer, 2.5);
  resumed.tick();
  const state = resumed.getSimulationState(1);
  assert.equal(state.navStuckTimer, 0);
  assert.ok(Math.hypot(state.x, state.z) > 0);
  assert.deepEqual([state.goalX, state.goalZ], [10, 0]);
});

test("central ground patrol keeps an unreachable waypoint stable, then advances after a stall", () => {
  const worker = createWorkerHarness();
  const init = createSimulation({
    x: 0,
    z: 0,
    isCentralDefender: true,
    insideCentralCastle: true,
    aiState: "solo-patrol",
    goalX: 10,
    goalZ: 0,
    route: [{ x: 10, z: 0 }, { x: 10, z: 10 }],
    routeIndex: 0,
    routeDirection: 1,
    loopRoute: true,
  });
  init.navigation.maxNodes = 0;
  init.navigation.obstacles = [{ x: 5, z: 0, radius: 1 }];
  worker.dispatch(init);

  for (let tick = 0; tick < 3; tick += 1) {
    const update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
    assert.equal(update.routeIndex, 0);
    assert.deepEqual([update.goalX, update.goalZ], [10, 0]);
  }

  let update;
  for (let tick = 0; tick < 5; tick += 1) {
    update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
  }
  assert.equal(update.routeIndex, 1);
  assert.deepEqual([update.goalX, update.goalZ], [10, 10]);
});

test("outlying ground patrol runs around the hall, skips indoor waypoints, and wakes on the same route", () => {
  const worker = createWorkerHarness();
  const hall = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
  const route = [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 0, z: 6 }];
  const init = createSimulation({
    x: -5,
    occupationGarrison: true,
    homeCastleId: "outer-castle",
    garrisonLevel: "ground",
    garrisonRouteIndex: 0,
    aiState: "outlying-ground-patrol",
    goalX: 0,
    route,
    loopRoute: true,
  });
  init.navigation.patrolBuildingBoxes = [hall];
  init.navigation.garrisonInterior = {
    x: 0, z: 0, rotationCosine: 1, rotationSine: 0, halfExtent: 24, groundY: 0,
  };
  worker.dispatch(init);

  let reachedCourtyard = false;
  for (let tick = 0; tick < 25; tick += 1) {
    const { updates: [soldier] } = worker.tick().find(entry => entry.type === "updates");
    assert.equal(hitsPatrolBuilding([hall], soldier.x, soldier.z, init.navigation.radius), false);
    assert.notDeepEqual([soldier.goalX, soldier.goalZ], [0, 0]);
    if (soldier.x >= 4.7) {
      reachedCourtyard = true;
      assert.equal(soldier.state.garrisonRouteIndex, 1);
      break;
    }
  }
  assert.ok(reachedCourtyard, "the route reaches the opposite side of the hall");
  assert.equal(worker.getSimulationState(init.index).route.length, route.length);

  worker.dispatch({ type: "wake", index: init.index });
  const snapshot = worker.tick().find(entry => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.aiState, "outlying-ground-patrol");
  assert.equal(snapshot.state.garrisonRouteIndex, 1);
  assert.deepEqual([snapshot.goalX, snapshot.goalZ], [5, 0]);
});

test("offscreen capture replaces the patrol footprint with the newly occupied hall", () => {
  const worker = createWorkerHarness();
  const init = createSimulation({ x: 35, targetCastleId: "outer-castle" });
  init.navigation.patrolBuildingBoxes = [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }];
  worker.dispatch(init);
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: init.index,
      occupationGarrison: true,
      homeCastleId: "outer-castle",
      targetCastleId: null,
      garrisonLevel: "ground",
      garrisonRouteVersion: 1,
      garrisonRouteIndex: 0,
      garrisonRoute: [{ x: 40, z: 0 }, { x: 35, z: 5 }],
      goalX: 40,
      goalZ: 0,
      centralCastleX: 40,
      centralCastleZ: 0,
      navigationPatrolBuildingBoxes: [{ minX: 38, maxX: 42, minZ: -2, maxZ: 2 }],
      navigationGarrisonInterior: {
        x: 40, z: 0, rotationCosine: 1, rotationSine: 0, halfExtent: 24, groundY: 0,
      },
    }],
  });
  const { updates: [afterCapture] } = worker.tick().find(entry => entry.type === "updates");
  assert.equal(afterCapture.state.garrisonRouteIndex, 1);
  const { updates: [patroller] } = worker.tick().find(entry => entry.type === "updates");
  assert.deepEqual([patroller.goalX, patroller.goalZ], [35, 5]);
  assert.ok(patroller.z > 0);
});

test("offscreen central guard emits one alert when acquiring an enemy", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    groundY: 0,
    isCentralDefender: true,
    targetCastleId: null,
    goalX: 0,
    goalZ: 0,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9, generation: 3, x: 3, z: 0, groundY: 0, faction: "enemy",
      alive: true, weaponType: 0, enteredCity: true,
      insideCentralCastle: true, targetCastleId: "central",
    }],
  });
  const first = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(first.actions.some((action) => action.actorIndex === 6 && action.guardAlert));
  assert.ok(first.actions.some((action) =>
    action.worldAction?.type === "central-gate-threat" &&
    action.worldAction.targetIndex === 9 &&
    action.worldAction.targetGeneration === 3));
  const second = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(second.actions.some((action) => action.guardAlert), false);
});

test("offscreen guard does not re-alert for a target carried through handoff", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 3, z: 0, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, enteredCity: true,
    insideCentralCastle: true, targetCastleId: "central",
  };
  worker.dispatch(createSimulation({
    index: 6,
    groundY: 0,
    isCentralDefender: true,
    targetCastleId: null,
    combatTarget: target,
    state: { targetIndex: 9, combatActive: true },
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [target],
  });
  const update = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(update.updates[0].state.targetIndex, 9);
  assert.equal(update.actions.some((action) => action.guardAlert), false);
});

test("offscreen central guard reports an exterior sighting once", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    groundY: 0,
    isCentralDefender: true,
    targetCastleId: null,
    goalX: 0,
    goalZ: 0,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9, x: 3, z: 0, groundY: 0, faction: "enemy",
      alive: true, weaponType: 0, isCentralAttacker: true,
      enteredCity: false, insideCentralCastle: false,
    }],
  });
  const first = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(first.actions.some((action) => action.actorIndex === 6 && action.guardAlert));
  assert.equal(first.updates[0].state.guardAlertSightingIndex, 9);
  let repeated = false;
  for (let i = 0; i < 20; i += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates");
    repeated ||= update.actions.some((action) => action.guardAlert);
  }
  assert.equal(repeated, false);
});

test("offscreen central defenders react to physical entry before enteredCity sync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    isCentralDefender: true,
    weaponType: 0,
    wallPatrolMode: false,
    targetCastleId: null,
    occupationGarrison: false,
    goalX: 0,
    goalZ: 0,
    route: [{ x: 0, z: 0 }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 3,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "central",
      enteredCity: false,
      insideCentralCastle: true,
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, 9);
  assert.equal(update.aiState, "engage");
  assert.equal(update.moving, true);
});

test("offscreen all central ground defenders force engage an interior enemy", () => {
  const worker = createWorkerHarness();
  const defenderIndices = [6, 7, 8];
  for (const [offset, index] of defenderIndices.entries()) {
    worker.dispatch(createSimulation({
      index,
      x: 20 + offset,
      z: 20,
      groundY: 0,
      isCentralDefender: true,
      weaponType: 0,
      wallPatrolMode: false,
      targetCastleId: null,
      occupationGarrison: false,
      taskPhase: "act",
      taskTimer: 30,
      visionRange: 1,
      goalX: 20 + offset,
      goalZ: 20,
      route: [],
      handoffPath: [{ x: 20, z: 0 }],
    }));
  }
  const enemy = {
    index: 9,
    x: -20,
    z: -20,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    targetCastleId: "central",
    enteredCity: true,
    insideCentralCastle: true,
  };
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [enemy],
  });

  const updates = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates;
  for (const update of updates) {
    assert.equal(update.state.targetIndex, 9);
    assert.equal(update.aiState, "engage");
    assert.equal(update.goalX, -20);
    assert.equal(update.goalZ, -20);
    assert.equal(
      update.path.some((point) => point.x === 20 && point.z === 0),
      false,
    );
  }
});

test("offscreen melee defenders keep moving toward an entered attacker", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    homeCastleId: null,
    occupationGarrison: false,
    isCentralDefender: true,
    wallPatrolMode: false,
    targetCastleId: null,
    weaponType: 0,
    taskTimer: 20,
    taskPhase: "act",
    goalX: 0,
    goalZ: 0,
    route: [{ x: 0, z: 0 }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 8,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "central",
      enteredCity: true,
      insideCentralCastle: true,
    }],
  });

  const updates = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(updates.state.targetIndex, 9);
  assert.equal(updates.aiState, "engage");
  assert.equal(updates.moving, true);
});

test("offscreen melee attackers keep chasing moving unlocked targets within attack range", () => {
  for (const [weaponType, distance] of [
    [0, 1.2],
    [1, 2.3],
    [2, 20],
  ]) {
    const worker = createWorkerHarness();
    const target = {
      index: 9, x: 0, z: -distance, groundY: 0,
      faction: "lord", role: "soldier", alive: true, weaponType: 0,
      motionVelocityZ: -1, targetIndex: 2,
    };
    worker.dispatch(createSimulation({
      role: "bandit", faction: "bandit", weaponType,
      rangedVisionRange: 40, rangedDrawTimer: weaponType >= 2 ? 1 : 0,
      x: 0, z: 0, heading: 0, goalX: target.x, goalZ: target.z,
      route: [], combatTarget: target, targetIndex: target.index,
      combatActive: true, aiState: "engage", actionCooldown: 0,
    }));
    syncTypedCombatants(worker, [target]);
    const message = worker.tick().find((entry) => entry.type === "updates");
    const simulation = worker.getSimulationState(1);
    assert.ok(
      message.actions.some((action) => action.targetIndex === target.index),
      `weapon ${weaponType} should attack`,
    );
    const shouldMove = weaponType < 2;
    assert.equal(simulation.moving, shouldMove, `weapon ${weaponType} movement`);
    assert.equal(
      simulation.z < 0,
      shouldMove,
      `weapon ${weaponType} pursuit movement`,
    );
  }
});

test("offscreen melee bandits move while attacking fleeing citizens tracking them as threats", () => {
  for (const weaponType of [0, 1]) {
    for (const localTarget of [false, true]) {
      const worker = createWorkerHarness();
      const target = {
        index: 9, x: 0, z: weaponType === 0 ? -1.2 : -2.3, groundY: 0,
        faction: "civilian", role: "civilian", alive: true, weaponType: -1,
        moving: true, motionVelocityZ: -1, targetIndex: 1, refugeState: "flee",
      };
      worker.dispatch(createSimulation({
        role: "bandit", faction: "bandit", weaponType,
        x: 0, z: 0, heading: 0, goalX: target.x, goalZ: target.z,
        route: [], combatTarget: target, targetIndex: target.index,
        combatActive: true, aiState: "engage", actionCooldown: 0,
      }));
      if (localTarget) {
        worker.dispatch(createSimulation({
          ...target, combatActive: false, aiState: "flee",
          goalX: 0, goalZ: -10, route: [],
        }));
        worker.setSimulationState(9, { moving: true, targetIndex: 1 });
      }
      syncTypedCombatants(worker, [{ ...target, moving: !localTarget }]);
      const message = worker.tick().find((entry) => entry.type === "updates");
      const simulation = worker.getSimulationState(1);
      const label = `weapon ${weaponType}, local target ${localTarget}`;
      assert.ok(message.actions.some((action) => action.targetIndex === target.index), label);
      assert.equal(simulation.moving, true, label);
      assert.ok(simulation.z < 0, label);
    }
  }
});

test("offscreen melee soldiers stop within attack range when targeted by moving enemies", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -1.4, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
    motionVelocityZ: -1, targetIndex: 1,
  };
  worker.dispatch(createSimulation({
    role: "soldier", faction: "bandit", weaponType: 0,
    x: 0, z: 0, heading: 0, goalX: target.x, goalZ: target.z,
    route: [], combatTarget: target, targetIndex: target.index,
    combatActive: true, aiState: "engage", actionCooldown: 0,
  }));
  syncTypedCombatants(worker, [target]);
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(message.actions.some((action) => action.targetIndex === target.index));
  assert.equal(worker.getSimulationState(1).moving, false);
});

test("offscreen melee attackers hold distance from stationary non-combatants during cooldown", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -1.4, groundY: 0,
    faction: "civilian", role: "civilian", alive: true, weaponType: -1,
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, heading: 0, goalX: target.x, goalZ: target.z,
    route: [], combatTarget: target, targetIndex: target.index,
    combatActive: true, aiState: "engage", actionCooldown: 2,
  }));
  syncTypedCombatants(worker, [target]);
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(
    message.actions.some((action) => action.targetIndex === target.index),
    false,
  );
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.moving, false);
  assert.equal(simulation.z, 0);
});

test("offscreen melee pursuit stops at actual attack range and reacts to a new lock", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -3, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
    motionVelocityZ: -1, targetIndex: 1,
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "bandit", weaponType: 0,
    x: 0, z: 0, heading: 0, goalX: target.x, goalZ: target.z,
    route: [], combatTarget: target, targetIndex: target.index,
    combatActive: true, aiState: "engage",
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(Math.abs(simulation.z + 1.5) < 0.000001);
  worker.tick();
  assert.equal(simulation.moving, false);

  syncTypedCombatants(worker, [{ ...target, targetIndex: 2 }]);
  worker.tick();
  assert.equal(simulation.moving, true);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  assert.equal(simulation.moving, false);
});

test("offscreen melee central defenders pursue entered attackers around obstacles", () => {
  const worker = createWorkerHarness();
  const attacker = {
    index: 9,
    x: 8,
    z: 0,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    targetCastleId: "central",
    enteredCity: true,
    insideCentralCastle: true,
  };
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    isCentralDefender: true,
    weaponType: 0,
    wallPatrolMode: false,
    insideCentralCastle: true,
    goalX: 0,
    goalZ: 0,
    combatTarget: attacker,
    targetIndex: 9,
    route: [],
    navigation: {
      radius: 0.3,
      cellSize: 1,
      maxNodes: 12000,
      maxMargin: 6,
      boxes: [],
      obstacles: [],
      lineOfSightBoxes: [{
        minX: 3,
        maxX: 4,
        minY: 0,
        maxY: 4,
        minZ: -2,
        maxZ: 2,
      }],
      doorRectangles: [],
      terrain: {
        formula: "layered-hill",
        plateauRadius: 1000,
        slopeEndRadius: 1200,
        outerDepth: 0,
        maxStepHeight: 0.35,
      },
    },
  }));
  syncTypedCombatants(worker, [attacker]);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, 9);
  assert.equal(update.aiState, "engage");
  assert.equal(update.goalX, 8);
  assert.equal(update.goalZ, 0);
});

test("offscreen central wall defenders keep patrolling without a target", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 30,
    z: 0,
    homeCastleId: null,
    occupationGarrison: false,
    isCentralDefender: true,
    wallPatrolMode: true,
    wallSide: 2,
    centralWallExtent: 30,
    groundLockedY: 7,
    targetCastleId: null,
    castleTarget: null,
    goalX: 30,
    goalZ: 0,
    route: [],
  }));

  const idle = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.ok(Math.abs(idle.x - 30) <= 0.01);
  assert.ok(idle.z !== 0);
  assert.equal(idle.moving, true);
  assert.equal(idle.aiState, "wall-patrol");
});

test("visible handoff stops the offscreen expedition owner", () => {
  const worker = createWorkerHarness();
  const combatTarget = {
    index: 12,
    x: 3,
    z: 0,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
  };
  worker.dispatch(createSimulation({
    index: 9,
    x: 0,
    z: 0,
    weaponType: 0,
    targetIndex: 12,
    combatTarget,
    combatActive: true,
    targetCastleId: "enemy",
    occupationGarrison: false,
    castleTarget: { x: 10, z: 0, attackRadius: 1 },
  }));
  assert.ok(worker.tick().some((message) =>
    message.type === "updates" &&
    message.updates.some((update) => update.index === 9)
  ));

  worker.dispatch({ type: "wake", index: 9 });
  const afterWake = worker.tick();
  const snapshot = afterWake.find((message) =>
    message.type === "wake-snapshot" &&
    message.index === 9
  );
  assert.ok(snapshot);
  assert.equal(snapshot.state.targetIndex, 12);
  assert.equal(snapshot.state.combatTarget.index, 12);
  assert.equal(snapshot.state.combatActive, true);
  assert.ok(!afterWake.some((message) =>
    message.type === "updates" &&
    message.updates.some((update) => update.index === 9)
  ));
});

test("manual spawn category survives offscreen simulation and wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    state: { manualSpawnKind: "frostwolf" },
  }));
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.updates[0].state.manualSpawnKind, "frostwolf");

  worker.dispatch({
    type: "sync-states",
    states: [{ index: 9, manualSpawnKind: "frostwolf" }],
  });
  worker.dispatch({ type: "wake", index: 9 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.manualSpawnKind, "frostwolf");
});

test("wall patrol wake snapshot carries the latest route index", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 8,
    x: 30,
    z: 0,
    groundLockedY: 7,
    wallPatrolMode: true,
    homeCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    targetCastleId: null,
    wallSide: 2,
    wallPatrolRouteIndex: 0,
    wallPatrolDirection: 1,
    route: [{ x: 30, z: 0 }, { x: 30, z: 10 }],
    routeIndex: 0,
    loopRoute: true,
    pauseAtTarget: 0,
    goalX: 30,
    goalZ: 0,
  }));
  worker.tick();
  worker.dispatch({ type: "wake", index: 8 });
  const snapshot = worker.tick().find((message) =>
    message.type === "wake-snapshot" &&
    message.index === 8
  );
  assert.ok(snapshot);
  assert.equal(
    snapshot.state.wallPatrolRouteIndex,
    snapshot.routeIndex ?? snapshot.state.routeIndex,
  );
  assert.notEqual(snapshot.state.wallPatrolRouteIndex, -1);
});

test("central wall sleep handoff preserves its patrol route index", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    x: 30,
    z: 15,
    groundY: 7,
    groundLockedY: 7,
    wallPatrolMode: true,
    homeCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    targetCastleId: null,
    wallSide: 2,
    wallPatrolRouteIndex: 0,
    wallPatrolDirection: 1,
    route: [
      { x: 30, z: 10 },
      { x: 30, z: 20 },
      { x: 20, z: 30 },
    ],
    routeIndex: 0,
    loopRoute: true,
    goalX: 30,
    goalZ: 10,
  }));
  worker.dispatch({ type: "wake", index: 9 });
  const snapshot = worker.tick().find((message) =>
    message.type === "wake-snapshot" &&
    message.index === 9
  );
  assert.ok(snapshot);
  assert.equal(snapshot.state.wallPatrolRouteIndex, 0);
});

test("central wall patrol resumes its saved route target after combat", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    x: -19,
    z: -30,
    groundY: 7,
    groundLockedY: 7,
    wallPatrolMode: true,
    homeCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    aiState: "wall-patrol",
    wallSide: 0,
    routeDirection: 1,
    route: [
      { x: -30, z: -30 },
      { x: -8, z: -30 },
      { x: 8, z: -30 },
      { x: 30, z: -30 },
    ],
    routeIndex: 2,
    loopRoute: true,
    goalX: 8,
    goalZ: -30,
  }));
  worker.tick();
  worker.setSimulationState(9, {
    x: -19,
    aiState: "engage",
    combatActive: true,
    routeIndex: 1,
    combatPatrolRouteIndex: 2,
    goalX: 8,
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.aiState, "wall-patrol");
  assert.equal(update.routeIndex, 2);
  assert.equal(update.goalX, 8);
  assert.ok(update.x > -19);
});

test("central wall archer does not snap to another tower while engaging", () => {
  const worker = createWorkerHarness();
  const simulation = {
    wallPatrolMode: true,
    homeCastleId: null,
    weaponType: 3,
    x: -30,
    z: -20,
    groundY: 7,
    groundLockedY: 7,
    wallSide: 3,
    centralWallExtent: 30,
    route: [
      { x: -30, z: -30 },
      { x: 30, z: -30 },
      { x: 30, z: 30 },
      { x: -30, z: 30 },
    ],
    routeIndex: 2,
    routeDirection: 1,
    path: [],
    pathGoalKey: "",
  };
  const target = { alive: true, x: 0, z: 0, groundY: 0 };

  worker.constrainWallCombatGoal(simulation, target);
  worker.clampWallPositionForOffscreenNPC(simulation);

  assert.equal(simulation.x, -30);
  assert.equal(simulation.z, -20);
  assert.equal(simulation.routeIndex, 2);
});

test("central wall archers reconcile stale patrol routes without teleporting", () => {
  const route = [
    { x: -30, z: -30 },
    { x: 30, z: -30 },
    { x: 30, z: 30 },
    { x: -30, z: 30 },
  ];
  for (const direction of [1, -1]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 9, x: -30, z: -20, groundY: 7, groundLockedY: 7,
      speed: 2, weaponType: 3, wallPatrolMode: true, homeCastleId: null,
      occupationGarrison: true, isCentralDefender: true, wallSide: 3,
      centralWallExtent: 30, route, routeIndex: 2, routeDirection: direction,
      loopRoute: true, aiState: "wall-patrol",
    }));
    let previous = { x: -30, z: -20 };
    for (let tick = 0; tick < 4; tick += 1) {
      const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
      assert.ok(Math.hypot(update.x - previous.x, update.z - previous.z) <= 1.001);
      assert.ok(Math.abs(update.x + 30) < 0.001);
      assert.equal(update.groundY, 7);
      assert.ok(direction === 1 ? update.z < previous.z : update.z > previous.z);
      previous = update;
    }
    worker.dispatch({ type: "wake", index: 9 });
    const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.equal(wake.state.wallSide, 3);
    assert.equal(wake.x, previous.x);
    assert.equal(wake.z, previous.z);
  }
});

test("central wall archer turns at the corner and keeps its position across handoff", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    index: 9, x: -30, z: -28, groundY: 7, groundLockedY: 7,
    speed: 2, weaponType: 2, wallPatrolMode: true, homeCastleId: null,
    occupationGarrison: true, isCentralDefender: true, wallSide: 3,
    centralWallExtent: 30, routeDirection: 1, loopRoute: true,
    route: [
      { x: -30, z: -30 }, { x: 30, z: -30 },
      { x: 30, z: 30 }, { x: -30, z: 30 },
    ],
    routeIndex: 0,
  });
  worker.dispatch(initial);
  let previous = { x: initial.x, z: initial.z };
  for (let tick = 0; tick < 5; tick += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
    assert.ok(Math.hypot(update.x - previous.x, update.z - previous.z) <= 1.001);
    assert.ok(Math.min(Math.abs(update.x + 30), Math.abs(update.z + 30)) < 0.1);
    previous = update;
  }
  assert.ok(previous.x > -30);
  worker.dispatch({ type: "wake", index: 9 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.wallSide, 0);
  assert.equal(wake.x, previous.x);
  assert.equal(wake.z, previous.z);
  worker.dispatch({
    ...initial, x: wake.x, z: wake.z, state: wake.state,
    routeIndex: wake.state.wallPatrolRouteIndex,
  });
  const resumed = worker.tick().find((entry) => entry.type === "updates").updates[0];
  assert.ok(Math.hypot(resumed.x - wake.x, resumed.z - wake.z) <= 1.001);
  assert.ok(resumed.x > wake.x);
});

test("central wall wake snapshot preserves its combat patrol resume index", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    wallPatrolMode: true,
    homeCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    route: [{ x: 0, z: -30 }, { x: 8, z: -30 }],
    routeIndex: 1,
    combatPatrolRouteIndex: 0,
  }));
  worker.dispatch({ type: "wake", index: 9 });

  const snapshot = worker.tick().find((message) =>
    message.type === "wake-snapshot" &&
    message.index === 9
  );
  assert.equal(snapshot.state.combatPatrolRouteIndex, 0);
});

test("offscreen outlying wall patrol reaches a corner before turning", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    x: 29.7,
    z: 30,
    groundY: 7,
    groundLockedY: 7,
    speed: 2,
    homeCastleId: "outlying-castle",
    garrisonLevel: "wall",
    wallPatrolMode: true,
    occupationGarrison: true,
    centralWallExtent: 30,
    route: [
      { x: 20, z: 30 },
      { x: 30, z: 30 },
      { x: 30, z: 20 },
    ],
    routeIndex: 1,
    garrisonRouteIndex: 1,
    loopRoute: true,
    goalX: 30,
    goalZ: 30,
  }));

  const corner = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(corner.routeIndex, 1);
  assert.equal(corner.goalX, 30);
  assert.equal(corner.goalZ, 30);
  assert.ok(Math.hypot(corner.x - 30, corner.z - 30) < 0.001);

  const turned = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(turned.routeIndex, 2);
  assert.equal(turned.x, 30);
  assert.ok(turned.z < 30);
});

test("offscreen expeditions engage enemy factions encountered en route", () => {
  for (const faction of ["lord", "emerald-covenant", "sundune-houses"]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 6,
      x: 0,
      z: 0,
      faction,
      weaponType: 0,
      targetCastleId: "far-castle",
      occupationGarrison: false,
      enteredCity: false,
      goalX: 100,
      goalZ: 0,
      route: [],
      castleTarget: { x: 100, z: 0, attackRadius: 1.4 },
    }));
    worker.dispatch({
      type: "sync-combatants",
      replace: true,
      final: true,
      combatants: [{
        index: 9,
        x: 1,
        z: 0,
        groundY: 0,
        faction: `${faction}-enemy`,
        alive: true,
        weaponType: 0,
        targetCastleId: "another-castle",
        enteredCity: false,
        insideOutlyingCastleIds: [],
      }],
    });
    const update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
    assert.equal(update.aiState, "engage");
    assert.equal(update.state.targetIndex, 9);
    assert.equal(update.goalX, 1);
    assert.equal(update.goalZ, 0);
    assert.notEqual(update.goalX, 100);
  }
});

test("offscreen entered expeditions force engage ground defenders inside the city", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    faction: "bandit",
    role: "bandit",
    weaponType: 0,
    targetCastleId: "central",
    occupationGarrison: false,
    enteredCity: true,
    insideCentralCastle: true,
    goalX: 0,
    goalZ: 10,
    route: [],
    castleTarget: { x: 0, z: 10, attackRadius: 1.25 },
    visionRange: 1,
    handoffPath: [{ x: 0, z: 10 }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 8,
      z: 0,
      groundY: 0,
      faction: "lord",
      homeCastleId: null,
      alive: true,
      weaponType: 0,
      targetCastleId: null,
      insideCentralCastle: true,
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, 9);
  assert.equal(update.aiState, "engage");
  assert.equal(update.goalX, 8);
  assert.equal(update.goalZ, 0);
  assert.equal(update.moving, true);
  assert.notEqual(update.goalZ, 10);
});

test("ground melee NPCs do not target central wall defenders", () => {
  for (const weaponType of [0, 3]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 6,
      x: 0,
      z: 0,
      groundY: 0,
      weaponType,
      faction: "bandit",
      visionRange: 50,
      route: [],
      goalX: 0,
      goalZ: 0,
    }));
    worker.dispatch({
      type: "sync-combatants",
      replace: true,
      final: true,
      combatants: [{
        index: 9,
        x: 5,
        z: 0,
        groundY: 7,
        faction: "lord",
        alive: true,
        weaponType: 3,
        onCentralWall: true,
      }],
    });

    const update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
    if (weaponType < 2) {
      assert.equal(update.state.targetIndex, -1);
      assert.notEqual(update.aiState, "engage");
    } else {
      assert.equal(update.state.targetIndex, 9);
      assert.equal(update.aiState, "engage");
    }
  }
});

test("low-frequency melee retaliation ignores central wall defenders", () => {
  const worker = createWorkerHarness();
  const wallTarget = {
    index: 9,
    x: 1,
    z: 0,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 3,
    visibilityRange: 40,
    rangedVisionRange: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: false,
    isDepartingCentralExpedition: false,
    onCentralWall: true,
  };
  worker.dispatch(createSimulation({
    index: 6,
    weaponType: 0,
    faction: "lord",
    targetCastleId: "central",
    enteredCity: true,
    retaliationTargetIndex: wallTarget.index,
    retaliationTimer: 5,
  }));
  syncTypedCombatants(worker, [wallTarget]);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];

  assert.equal(update.state.targetIndex, -1);
  assert.equal(update.state.combatActive, false);
  assert.equal(update.state.retaliationTargetIndex, -1);
});

test("offscreen nomad keeps its pending route while waiting longer than stuck recovery", () => {
  const worker = createWorkerHarness(0, StableMinHeap, 2.1);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 0,
    goalX: 100, goalZ: 0, route: [],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 8, maxX: 12, minZ: -2, maxZ: 2 }],
    },
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 100,
      nomadInvasionGoalZ: 0,
    },
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  const pendingPath = simulation.path;
  assert.equal(worker.pendingPaths(), 1);
  for (let tick = 0; tick < 8; tick += 1) worker.tick();
  assert.equal(worker.pendingPaths(), 1);
  assert.strictEqual(simulation.path, pendingPath);
  assert.equal(simulation.x, 0);
  assert.equal(simulation.z, 0);
  for (let slice = 0; worker.pendingPaths() && slice < 12000; slice += 1) {
    assert.equal(worker.runScheduled(), true);
  }
  assert.equal(worker.pendingPaths(), 0);
  worker.tick();
  assert.ok(Math.hypot(simulation.x, simulation.z) > 0);
});

for (const kind of ["manual", "expedition", "nomad"]) test(`central ${kind} attackers retain a time-sliced wall route while waiting for pathfinding`, () => {
  const worker = createWorkerHarness(0, StableMinHeap, 2.1);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  worker.dispatch(createSimulation({
    x: 34, z: 15, route: [], targetCastleId: "central",
    role: kind === "nomad" ? "bandit" : "soldier",
    faction: "enemy", centralCastleFaction: "lord", castleTarget,
    centralSiegeWallExtent: 30,
    factionExpedition: kind === "expedition",
    state: kind === "nomad" ? { nomadBandit: true } : {},
    navigation: {
      ...createSimulation().navigation,
      maxMargin: 30,
      boxes: [{ minX: 28, maxX: 32, minZ: -30, maxZ: 30 }],
      obstacles: [{ x: 30, z: -30, radius: 4 }],
    },
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  const pendingPath = simulation.path;
  assert.equal(worker.pendingPaths(), 1);
  for (let tick = 0; tick < 8; tick += 1) worker.tick();
  assert.strictEqual(simulation.path, pendingPath);
  for (let slice = 0; worker.pendingPaths() && slice < 12000; slice += 1) {
    assert.equal(worker.runScheduled(), true);
  }
  assert.equal(worker.pendingPaths(), 0);
  worker.tick();
  assert.ok(Math.hypot(simulation.x - 34, simulation.z - 15) > 0);
  let gateAttack = false;
  for (let tick = 0; tick < 160 && !gateAttack; tick += 1) {
    for (let slice = 0; slice < 20 && worker.pendingPaths(); slice += 1) {
      worker.runScheduled();
    }
    const update = worker.tick().find((entry) => entry.type === "updates");
    gateAttack = update.actions.some((action) => action.structure?.targetType === "gate");
  }
  assert.ok(gateAttack, `${kind} attacker did not reach the central gate`);
});

test("offscreen nomad still recovers from a real movement stall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", speed: 0,
    goalX: 20, goalZ: 0, route: [],
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 20,
      nomadInvasionGoalZ: 0,
    },
  }));
  worker.setSimulationState(1, {
    offscreenStuckX: 0, offscreenStuckZ: 0, offscreenStuckTimer: 2.5,
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(simulation.stuckDetour);
  assert.equal(simulation.stuckDetour.goalX, 20);
});

test("changed nomad orders replace pending paths and survive a foreground handoff", () => {
  const worker = createWorkerHarness(0, StableMinHeap, 2.1);
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 0,
    goalX: 100, goalZ: 0, route: [],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 8, maxX: 12, minZ: -2, maxZ: 2 }],
    },
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 100,
      nomadInvasionGoalZ: 0,
    },
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  const oldPath = simulation.path;
  assert.equal(worker.pendingPaths(), 1);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, nomadInvasionGoalX: 100, nomadInvasionGoalZ: 18 }],
  });
  worker.tick();
  assert.equal(worker.pendingPaths(), 1);
  assert.notStrictEqual(simulation.path, oldPath);
  assert.equal(simulation.goalZ, 18);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(worker.pendingPaths(), 0);
  assert.equal(wake.state.nomadInvasionGoalZ, 18);
  assert.equal(wake.state.goalZ, 18);
  while (worker.runScheduled()) {}
  assert.equal(simulation.path.length, 0);
});

test("offscreen nomad melee resumes its invasion after a central wall defender attacks", () => {
  const worker = createWorkerHarness();
  const wallTarget = {
    index: 9, x: 5, z: 0, groundY: 8, faction: "lord",
    role: "soldier", alive: true, weaponType: 3, onCentralWall: true,
  };
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 0,
    retaliationTargetIndex: wallTarget.index, retaliationTimer: 3,
    targetIndex: wallTarget.index, aiState: "engage",
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 30,
      nomadInvasionGoalZ: 0,
    },
  }));
  syncTypedCombatants(worker, [wallTarget]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.retaliationTargetIndex, -1);
  assert.equal(simulation.combatActive, false);
  assert.equal(simulation.goalX, 30);
  assert.ok(simulation.x > 0);
});

test("offscreen nomad switches from invasion combat to central siege and keeps it on wake", () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -32, attackRadius: 1.4 };
  worker.dispatch(createSimulation({
    x: 0, z: -36, goalX: 120, goalZ: -36, route: [{ x: 120, z: -36 }],
    role: "bandit", faction: "nomad-bandit", centralCastleFaction: "lord",
    centralSiegeWallExtent: 30, centralGateDoorZ: -30,
    aiState: "engage", combatActive: true, targetIndex: 9,
    combatTarget: { index: 9, x: 20, z: -36, faction: "lord", alive: true },
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 120, nomadInvasionGoalZ: -36,
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1, faction: "nomad-bandit", centralCastleFaction: "lord",
      nomadInvasionBatchId: 1, nomadInvasionMode: "central-siege",
      nomadInvasionGoalX: 120, nomadInvasionGoalZ: -36,
      targetCastleId: "central", centralPostCombatOrder: true,
      combatMode: "attack-castle", castleTarget,
    }],
  });
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.combatTarget, null);
  assert.equal(simulation.aiState, "approach");
  assert.equal(simulation.route.length, 0);
  assert.equal(simulation.goalZ, -32);

  let gateAttack = false;
  for (let tick = 0; tick < 8; tick += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates");
    gateAttack ||= update.actions.some((entry) =>
      entry.structure?.targetCastleId === "central" &&
      entry.structure?.targetType === "gate"
    );
  }
  assert.ok(simulation.z > -36);
  assert.ok(gateAttack, "the low-frequency attacker must reach and attack the central gate");
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.nomadInvasionMode, "central-siege");
  assert.equal(wake.state.targetCastleId, "central");
  assert.equal(wake.state.centralPostCombatOrder, true);
});

test("offscreen nomad replaces its travel order with an outer castle siege", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    x: 0, z: 0, goalX: 100, goalZ: 0, route: [],
    role: "bandit", faction: "nomad-bandit", weaponType: 0,
    state: { nomadBandit: true, nomadInvasionBatchId: 1,
      nomadInvasionMode: "travel", nomadInvasionGoalX: 100, nomadInvasionGoalZ: 0 },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, banditSiegeRevision: 1, nomadInvasionMode: "castle-siege",
      targetCastleId: "outer", factionExpedition: false,
      castleTarget: { x: 10, z: 0, attackRadius: 1.4 } }],
  });
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.nomadInvasionMode, "castle-siege");
  assert.equal(simulation.targetCastleId, "outer");
  assert.equal(simulation.aiState, "approach");
  let attacked = false;
  for (let tick = 0; tick < 12; tick += 1) {
    const update = worker.tick().find((message) => message.type === "updates");
    attacked ||= update.actions.some((action) => action.structure?.targetCastleId === "outer");
  }
  assert.equal(attacked, true);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.nomadInvasionMode, "castle-siege");
  assert.equal(wake.state.banditSiegeRevision, 1);
});

test("offscreen nomad batch reuses combat paths along the central wall road", () => {
  const worker = createWorkerHarness(0);
  const enemy = {
    index: 99, x: 20, z: -38, groundY: 0, faction: "lord",
    role: "soldier", alive: true, weaponType: 0,
  };
  const orders = [];
  for (let index = 1; index <= 12; index += 1) {
    const order = {
      index, nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
      nomadInvasionGoalX: 120, nomadInvasionGoalZ: -38,
      retaliationTargetIndex: enemy.index, retaliationTimer: 3,
    };
    orders.push(order);
    worker.dispatch(createSimulation({
      index, x: 0, z: -38, goalX: 120, goalZ: -38, route: [], speed: 0.5,
      role: "bandit", faction: "nomad-bandit", weaponType: index % 2,
      combatTarget: enemy, targetIndex: enemy.index, combatActive: true,
      aiState: "engage",
      navigation: {
        ...createSimulation().navigation,
        maxMargin: 48,
        boxes: [
          { minX: -32, maxX: 32, minZ: -32, maxZ: -28 },
          { minX: 4, maxX: 7, minZ: -39, maxZ: -37 },
        ],
      },
      state: { ...order, nomadBandit: true },
    }));
  }
  syncTypedCombatants(worker, [enemy]);
  for (let tick = 0; tick < 6; tick += 1) {
    worker.dispatch({ type: "sync-states", states: orders });
    worker.tick();
    assert.ok(worker.pathFindCalls() <= 4);
  }
  for (const { index } of orders) {
    const npc = worker.getSimulationState(index);
    assert.equal(npc.targetIndex, enemy.index);
    assert.ok(Math.hypot(npc.x, npc.z + 38) > 0);
  }
  assert.equal(worker.pathFindCalls(), 0, "an unchanged combat goal should reuse its path");

  enemy.x += 0.5;
  syncTypedCombatants(worker, [enemy]);
  worker.tick();
  assert.equal(worker.pathFindCalls(), 0, "minor target movement should reuse combat paths");

  enemy.x += 3;
  syncTypedCombatants(worker, [enemy]);
  worker.tick();
  assert.ok(worker.pathFindCalls() > 0, "a moved combat target should trigger replanning");
  for (let tick = 0; tick < 80; tick += 1) {
    worker.dispatch({ type: "sync-states", states: orders });
    worker.tick();
  }
  for (const { index } of orders) {
    const npc = worker.getSimulationState(index);
    assert.ok(npc.x > 8, `nomad ${index} stuck at ${npc.x.toFixed(2)}, ${npc.z.toFixed(2)}`);
    assert.equal(npc.nomadInvasionMode, "travel");
  }
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.nomadInvasionBatchId, 1);
  assert.equal(snapshot.state.nomadInvasionMode, "travel");
  assert.equal(snapshot.state.targetIndex, enemy.index);
});

test("offscreen nomad siege batch keeps combat paths as a defender moves slightly", () => {
  const worker = createWorkerHarness(0);
  const enemy = {
    index: 99, x: 20, z: -38, groundY: 0, faction: "lord",
    role: "soldier", alive: true, weaponType: 0,
  };
  const castleTarget = { x: 0, z: -32, attackRadius: 1.4 };
  const orders = [];
  for (let index = 1; index <= 12; index += 1) {
    const order = {
      index, faction: "nomad-bandit", centralCastleFaction: "lord",
      targetCastleId: "central", centralPostCombatOrder: true, castleTarget,
      nomadInvasionBatchId: 1, nomadInvasionMode: "central-siege",
      nomadInvasionGoalX: 120, nomadInvasionGoalZ: -38,
      retaliationTargetIndex: enemy.index, retaliationTimer: 3,
    };
    orders.push(order);
    worker.dispatch(createSimulation({
      index, x: 0, z: -38, goalX: 120, goalZ: -38, route: [], speed: 0.5,
      role: "bandit", faction: "nomad-bandit", centralCastleFaction: "lord",
      targetCastleId: "central", centralPostCombatOrder: true, castleTarget,
      weaponType: index % 2, combatTarget: enemy, targetIndex: enemy.index,
      combatActive: true, aiState: "engage",
      navigation: {
        ...createSimulation().navigation,
        maxMargin: 48,
        boxes: [
          { minX: -32, maxX: 32, minZ: -32, maxZ: -28 },
          { minX: 4, maxX: 7, minZ: -39, maxZ: -37 },
        ],
      },
      state: { ...order, nomadBandit: true },
    }));
  }
  for (let tick = 0; tick < 12; tick += 1) {
    enemy.z -= 0.05;
    syncTypedCombatants(worker, [enemy]);
    worker.dispatch({ type: "sync-states", states: orders });
    worker.tick();
    assert.ok(worker.pathFindCalls() <= 4);
    if (tick >= 6) {
      assert.equal(worker.pathFindCalls(), 0, "minor target movement must not replan existing paths");
    }
  }
  for (const { index } of orders) {
    const npc = worker.getSimulationState(index);
    assert.equal(npc.targetIndex, enemy.index);
    assert.ok(
      Math.hypot(npc.x, npc.z + 38) > 0,
      `nomad ${index} never moved while its batch pursued the defender`,
    );
  }
  enemy.z -= 4;
  syncTypedCombatants(worker, [enemy]);
  worker.tick();
  assert.ok(worker.pathFindCalls() > 0, "a substantially moved target must trigger replanning");
  const npc = worker.getSimulationState(1);
  const waypoint = npc.path[0];
  assert.ok(waypoint);
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      navigation: {
        ...npc.navigation,
        boxes: [...npc.navigation.boxes, {
          minX: waypoint.x - 0.5, maxX: waypoint.x + 0.5,
          minZ: waypoint.z - 0.5, maxZ: waypoint.z + 0.5,
        }],
      },
    }],
  });
  assert.equal(npc.path.length, 0, "a newly blocked route must be discarded");
  worker.tick();
  assert.ok(worker.pathFindCalls() > 0, "a blocked route must be replanned");
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.nomadInvasionMode, "central-siege");
  assert.equal(wake.state.targetCastleId, "central");
});

test("offscreen nomad siege batch travels around central walls to the gate", () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  const navigation = createSimulation().navigation;
  navigation.maxMargin = 48;
  navigation.boxes = [
    { minX: -30, maxX: 30, minZ: -30, maxZ: 30 },
    ...[-30, 30].flatMap((x) =>
      [-30, 30].map((z) => ({
        minX: x - 3, maxX: x + 3, minZ: z - 3, maxZ: z + 3,
      }))),
  ];
  const orders = [];
  for (let index = 1; index <= 6; index += 1) {
    const order = {
      index, faction: "nomad-bandit", centralCastleFaction: "lord",
      targetCastleId: "central", centralPostCombatOrder: true, castleTarget,
      nomadInvasionBatchId: 1, nomadInvasionMode: "central-siege",
      nomadInvasionGoalX: 100, nomadInvasionGoalZ: 100,
    };
    orders.push(order);
    worker.dispatch(createSimulation({
      index, x: 40 + index * 0.25, z: 40, speed: 2,
      role: "bandit", faction: "nomad-bandit", centralCastleFaction: "lord",
      targetCastleId: "central", centralPostCombatOrder: true, castleTarget,
      centralSiegeWallExtent: 30, route: [], navigation,
      state: { ...order, nomadBandit: true },
    }));
  }
  const attackers = new Set();
  for (let tick = 0; tick < 180; tick += 1) {
    worker.dispatch({ type: "sync-states", states: orders });
    const update = worker.tick().find((entry) => entry.type === "updates");
    for (const action of update.actions) {
      if (action.structure?.targetType === "gate") attackers.add(action.actorIndex);
    }
  }
  for (const { index } of orders) {
    const npc = worker.getSimulationState(index);
    assert.ok(attackers.has(index), `nomad ${index} stopped at ${npc.x.toFixed(2)}, ${npc.z.toFixed(2)}`);
  }
});

for (const mode of ["central-siege", null]) test(`offscreen ${mode ?? "manual"} nomad attackers progress around both walls under pathfinding pressure`, () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  const navigation = {
    ...createSimulation().navigation,
    radius: 0.6,
    maxMargin: 30,
    boxes: [
      { minX: -32, maxX: -28, minZ: -30, maxZ: 30 },
      { minX: 28, maxX: 32, minZ: -30, maxZ: 30 },
      { minX: -30, maxX: 30, minZ: 28, maxZ: 32 },
      { minX: -30, maxX: -8, minZ: -32, maxZ: -28 },
      { minX: 8, maxX: 30, minZ: -32, maxZ: -28 },
    ],
    obstacles: [-30, 30].flatMap((x) =>
      [-30, 30].map((z) => ({ x, z, radius: 4 }))),
  };
  const orders = [];
  for (let index = 1; index <= 12; index += 1) {
    const side = index % 2 ? -1 : 1;
    const order = {
      index, faction: "nomad-bandit", centralCastleFaction: "lord",
      targetCastleId: "central", centralPostCombatOrder: mode !== null, castleTarget,
      nomadInvasionBatchId: mode ? 1 : -1, nomadInvasionMode: mode,
      nomadInvasionGoalX: 100, nomadInvasionGoalZ: 100,
      navigationDoorRectangles: [], dynamicLineOfSightBoxes: [],
    };
    orders.push(order);
    worker.dispatch(createSimulation({
      index, x: side * 34, z: 15 + Math.floor((index - 1) / 2) * 2,
      speed: 2, role: "bandit", faction: "nomad-bandit",
      centralCastleFaction: "lord", targetCastleId: "central",
      centralPostCombatOrder: mode !== null, castleTarget, centralSiegeWallExtent: 30,
      route: [], navigation, state: {
        ...order, nomadBandit: true, mount: createNomadMountState(),
      },
    }));
  }
  for (let index = 20; index < 32; index += 1) {
    worker.dispatch(createSimulation({
      index, x: 100, z: index * 2, speed: 0, route: [],
      faction: "nomad-bandit", targetCastleId: "other",
      castleTarget: { x: 120, z: index * 2, attackRadius: 0 },
    }));
  }
  const attackers = new Set();
  let deferredTicks = 0;
  for (let tick = 0; tick < 50; tick += 1) {
    for (let index = 20; index < 32; index += 1) {
      worker.setSimulationState(index, { path: [], pathGoalKey: "" });
    }
    worker.dispatch({ type: "sync-states", states: orders });
    const update = worker.tick().find((entry) => entry.type === "updates");
    for (const { index } of orders) {
      if (worker.getSimulationState(index).nomadSiegeWaitingForPath) deferredTicks += 1;
    }
    for (const action of update.actions) {
      if (action.structure?.targetType === "gate") attackers.add(action.actorIndex);
    }
  }
  for (const { index } of orders) {
    const npc = worker.getSimulationState(index);
    assert.ok(
      attackers.has(index),
      `nomad ${index} stopped at ${npc.x.toFixed(2)}, ${npc.z.toFixed(2)}; goal ${npc.goalX.toFixed(2)}, ${npc.goalZ.toFixed(2)}`,
    );
  }
  assert.ok(deferredTicks > 0, "the test must exercise the exhausted path budget");
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.nomadBandit, true);
  assert.equal(wake.state.targetCastleId, "central");
  assert.equal(wake.state.nomadInvasionBatchId, mode ? 1 : -1);
  assert.equal(wake.state.nomadInvasionMode, mode);
  assert.ok(wake.state.mount);
});

test("offscreen nomad siege retries after an impassable obstacle is removed", () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  const navigation = {
    ...createSimulation().navigation,
    maxMargin: 12,
    boxes: [{ minX: -100, maxX: 100, minZ: -37.5, maxZ: -36.5 }],
  };
  worker.dispatch(createSimulation({
    x: 0, z: -40, speed: 2, role: "bandit", faction: "nomad-bandit",
    centralCastleFaction: "lord", targetCastleId: "central",
    centralPostCombatOrder: true, castleTarget, centralSiegeWallExtent: 30,
    route: [], navigation,
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      nomadInvasionBatchId: 1, nomadInvasionMode: "central-siege",
    },
  }));
  for (let tick = 0; tick < 8; tick += 1) worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(Math.abs(simulation.x) < 4, "failed paths must not turn into endless sideways movement");
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, navigation: { ...navigation, boxes: [] } }],
  });
  let gateAttack = false;
  for (let tick = 0; tick < 16; tick += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates");
    gateAttack ||= update.actions.some((action) => action.structure?.targetType === "gate");
  }
  assert.ok(gateAttack, "the attacker must resume when the obstruction is removed");
});

test("central attackers do not walk away from the gate while waiting to retry a failed path", () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  worker.dispatch(createSimulation({
    x: 58, z: -6, route: [], targetCastleId: "central",
    faction: "enemy", centralCastleFaction: "lord", castleTarget,
    centralSiegeWallExtent: 30,
    navigation: {
      ...createSimulation().navigation,
      maxNodes: 1,
      boxes: [{ minX: 45, maxX: 50, minZ: -100, maxZ: 100 }],
    },
  }));
  worker.setSimulationState(1, {
    goalX: 38, goalZ: -38, path: [], pathGoalKey: "38.0:-38.0",
    pathReplanRemaining: 2,
  });
  for (let tick = 0; tick < 3; tick += 1) worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.x, 58);
  assert.equal(simulation.z, -6);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, navigation: { ...simulation.navigation, boxes: [] } }],
  });
  let gateAttack = false;
  for (let tick = 0; tick < 80 && !gateAttack; tick += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates");
    gateAttack = update.actions.some((action) => action.structure?.targetType === "gate");
  }
  assert.ok(gateAttack, "the attacker must resume when the obstruction is removed");
});

for (const kind of ["manual", "nomad"]) test(`central ${kind} attacker keeps its route after crossing multiple waypoints around an obstacle`, () => {
  const worker = createWorkerHarness(0);
  const castleTarget = { x: 0, z: -34, attackRadius: 1.4 };
  worker.dispatch(createSimulation({
    x: 40, z: 0,
    speed: kind === "nomad" ? 8.2 : 8.2 / getNPCSpeedMultiplier({ aiState: "approach" }),
    route: [], targetCastleId: "central",
    role: "bandit", faction: "enemy", centralCastleFaction: "lord",
    castleTarget, centralSiegeWallExtent: 30,
    state: kind === "nomad"
      ? { nomadBandit: true, mount: createNomadMountState() }
      : {},
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 38.8, maxX: 39.2, minZ: -1.8, maxZ: -1.4 }],
    },
  }));
  worker.setSimulationState(1, {
    goalX: 38, goalZ: -38, pathGoalKey: "38.0:-38.0",
    path: [
      { x: 40, z: -0.8 },
      { x: 38, z: -0.8 },
      { x: 38, z: -2.4 },
      { x: 38, z: -38 },
    ],
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(
    simulation.x < 38.1 && simulation.z < -2.4,
    `attacker stopped at ${simulation.x}, ${simulation.z}`,
  );
  assert.ok(simulation.path.length > 0, "a completed corner must not invalidate the remaining route");
  assert.equal(simulation.moving, true);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(wake.state.targetCastleId, "central");
  assert.equal(wake.x, simulation.x);
  assert.equal(wake.z, simulation.z);
  assert.ok(wake.pathBuffer.byteLength > 0);
});

test("central attackers do not cross a blocked next path segment", () => {
  const worker = createWorkerHarness(0);
  worker.dispatch(createSimulation({
    x: 40, z: 0, speed: 8.2, route: [], targetCastleId: "central",
    faction: "enemy", centralCastleFaction: "lord",
    castleTarget: { x: 0, z: -34, attackRadius: 1.4 },
    centralSiegeWallExtent: 30,
    navigation: {
      ...createSimulation().navigation,
      boxes: [{ minX: 37.5, maxX: 38.5, minZ: -2, maxZ: -1.5 }],
    },
  }));
  worker.setSimulationState(1, {
    goalX: 38, goalZ: -38, pathGoalKey: "38.0:-38.0",
    path: [{ x: 38, z: -0.8 }, { x: 38, z: -3 }, { x: 38, z: -38 }],
  });
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.ok(simulation.z >= -1.2, "movement must stop before the obstacle");
  for (let tick = 0; tick < 10 && simulation.z > -2.5; tick += 1) {
    const previousX = simulation.x;
    const previousZ = simulation.z;
    worker.tick();
    assert.ok(worker.isSegmentWalkable(
      simulation.navigation, previousX, previousZ, simulation.x, simulation.z,
    ));
  }
  assert.ok(simulation.z < -2.5, "the attacker must find a safe route around the obstacle");
});

test("offscreen nomad replans its combat route when a new obstacle appears", () => {
  const worker = createWorkerHarness(0);
  const enemy = {
    index: 99, x: 20, z: -38, groundY: 0, faction: "lord",
    role: "soldier", alive: true, weaponType: 0,
  };
  const navigation = {
    ...createSimulation().navigation,
    maxMargin: 48,
    boxes: [{ minX: -32, maxX: 32, minZ: -32, maxZ: -28 }],
  };
  worker.dispatch(createSimulation({
    x: 0, z: -38, goalX: 100, goalZ: -38, route: [], speed: 2,
    role: "bandit", faction: "nomad-bandit", weaponType: 0,
    combatTarget: enemy, targetIndex: enemy.index, combatActive: true,
    aiState: "engage", navigation,
    state: {
      nomadBandit: true, nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
      nomadInvasionGoalX: 100, nomadInvasionGoalZ: -38,
    },
  }));
  syncTypedCombatants(worker, [enemy]);
  worker.tick();
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      navigation: {
        ...navigation,
        boxes: [
          ...navigation.boxes,
          { minX: 4, maxX: 7, minZ: -39, maxZ: -37 },
        ],
      },
    }],
  });
  worker.tick();
  assert.ok(worker.pathFindCalls() > 0);
  for (let tick = 0; tick < 15; tick += 1) worker.tick();
  assert.ok(worker.getSimulationState(1).x > 7);
});

test("offscreen nomad archer keeps its combat path against a central wall defender", () => {
  const worker = createWorkerHarness();
  const wallTarget = {
    index: 9, x: 0, z: 0, groundY: 8, faction: "lord",
    role: "soldier", alive: true, weaponType: 3, onCentralWall: true,
  };
  worker.dispatch(createSimulation({
    x: 20, role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: wallTarget, targetIndex: wallTarget.index, aiState: "engage",
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      nomadInvasionBatchId: 1, nomadInvasionMode: "travel",
      nomadInvasionGoalX: 50, nomadInvasionGoalZ: 0,
    },
  }));
  syncTypedCombatants(worker, [wallTarget]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.nomadOrbitActive, true);
  assert.equal(simulation.targetIndex, wallTarget.index);
  simulation.pathReplanRemaining = 10;
  worker.tick();
  assert.equal(simulation.targetIndex, wallTarget.index);
  assert.equal(simulation.moving, true);
  assert.ok(simulation.pathReplanRemaining > 8);

  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.nomadOrbitTargetIndex, wallTarget.index);
  assert.equal(snapshot.state.nomadInvasionMode, "travel");
  const resumed = createWorkerHarness();
  resumed.dispatch(createSimulation({
    x: snapshot.x, z: snapshot.z, role: "bandit", faction: "nomad-bandit",
    weaponType: 3, primaryWeaponType: 3, rangedVisionRange: 40,
    state: snapshot.state,
  }));
  syncTypedCombatants(resumed, [wallTarget]);
  resumed.tick();
  const resumedSimulation = resumed.getSimulationState(1);
  assert.equal(resumedSimulation.targetIndex, wallTarget.index);
  assert.equal(resumedSimulation.moving, true);

  wallTarget.alive = false;
  syncTypedCombatants(resumed, [wallTarget]);
  resumed.tick();
  assert.equal(resumedSimulation.combatActive, false);
  assert.equal(resumedSimulation.aiState, "nomad-invasion-travel");
  assert.equal(resumedSimulation.goalX, 50);
});

test("ground melee garrison cannot target outlying wall soldiers", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    weaponType: 0,
    homeCastleId: "sun-dune-fort",
    garrisonLevel: "ground",
    occupationGarrison: true,
    insideOutlyingCastleIds: ["sun-dune-fort"],
    route: [],
    goalX: 0,
    goalZ: 0,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 1,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 3,
      homeCastleId: "sun-dune-fort",
      garrisonLevel: "wall",
      targetCastleId: "sun-dune-fort",
      insideOutlyingCastleIds: ["sun-dune-fort"],
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, -1);
  assert.notEqual(update.aiState, "engage");
});

test("offscreen entered ranged expeditions close distance before firing", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    faction: "bandit",
    role: "bandit",
    weaponType: 2,
    targetCastleId: "central",
    occupationGarrison: false,
    enteredCity: true,
    insideCentralCastle: true,
    goalX: 0,
    goalZ: 10,
    route: [],
    castleTarget: { x: 0, z: 10, attackRadius: 1.25 },
    visionRange: 50,
    rangedVisionRange: 50,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 25,
      z: 0,
      groundY: 0,
      faction: "lord",
      homeCastleId: null,
      alive: true,
      weaponType: 0,
      targetCastleId: null,
      insideCentralCastle: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.state.targetIndex, 9);
  assert.equal(update.goalX, 25);
  assert.equal(update.moving, true);
  assert.equal(message.actions.length, 0);
});

test("offscreen entered ranged expeditions ignore wall defenders and advance to hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: 0,
    groundY: 0,
    faction: "bandit",
    role: "bandit",
    weaponType: 2,
    targetCastleId: "central",
    occupationGarrison: false,
    enteredCity: true,
    insideCentralCastle: true,
    goalX: 0,
    goalZ: 10,
    route: [],
    castleTarget: { x: 0, z: 10, attackRadius: 1.25 },
    visionRange: 50,
    rangedVisionRange: 50,
    targetIndex: 9,
    combatTarget: {
      index: 9,
      x: 5,
      z: 5,
      groundY: 7,
      faction: "lord",
      alive: true,
      weaponType: 2,
      insideCentralCastle: true,
      homeCastleId: null,
      onCentralWall: true,
    },
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 5,
      z: 5,
      groundY: 7,
      faction: "lord",
      alive: true,
      weaponType: 2,
      insideCentralCastle: true,
      homeCastleId: null,
      onCentralWall: true,
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, -1);
  assert.equal(update.aiState, "assault");
  assert.equal(update.goalX, 0);
  assert.equal(update.goalZ, 10);
  assert.equal(update.moving, true);
});

test("offscreen expedition crossing central perimeter attacks central", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 20,
    z: 20,
    faction: "emerald-covenant",
    centralCastleFaction: "lord",
    centralCastleX: 0,
    centralCastleZ: 0,
    centralWallExtent: 30,
    targetCastleId: "redstone-hold",
    occupationGarrison: false,
    enteredCity: false,
    goalX: 620,
    goalZ: -620,
    route: [],
    castleTarget: {
      x: 620,
      z: -620,
      attackRadius: 1.4,
    },
  }));

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetCastleId, "central");
  assert.equal(update.state.aiState, "approach");
  assert.equal(update.goalZ, -54);
});

test("departing expedition waits at its source while the gate is closed", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 9,
    x: 0,
    z: 5,
    departingSource: true,
    expeditionSourceGateOpen: false,
    targetCastleId: "enemy",
    occupationGarrison: false,
    castleTarget: { x: 0, z: -40, attackRadius: 0, entryTarget: true },
  }));

  const closed = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(closed.x, 0);
  assert.equal(closed.z, 5);
  assert.equal(closed.moving, false);
  assert.equal(closed.aiState, "gate-guard");

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 9,
      departingSource: true,
      expeditionSourceGateOpen: true,
    }],
  });
  const open = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(open.moving, true);
  assert.notEqual(open.aiState, "gate-guard");
});

test("central-bound outlying expeditions keep their departure until reaching the source exit", () => {
  for (const [sourceCastleId, faction, x, z, cosine, sine] of [
    ["frostwolf-keep", "frostwolf-clan", -620, 620, 1, 0],
    ["sun-dune-fort", "sundune-houses", 620, 620, 0, 1],
  ]) {
    const worker = createWorkerHarness();
    const startX = x + sine * -20;
    const startZ = z + cosine * -20;
    const exitX = x + sine * -40;
    const exitZ = z + cosine * -40;
    worker.dispatch(createSimulation({
      index: 9,
      x: startX,
      z: startZ,
      faction,
      sourceCastleId,
      departingSource: true,
      expeditionSourceGateOpen: true,
      expeditionSourceX: x,
      expeditionSourceZ: z,
      expeditionSourceExtent: 30,
      expeditionSourceRotationCosine: cosine,
      expeditionSourceRotationSine: sine,
      targetCastleId: "central",
      centralCastleFaction: "lord",
      occupationGarrison: false,
      castleTarget: { x: exitX, z: exitZ, attackRadius: 0, entryTarget: true },
      route: [],
    }));

    worker.tick();
    const simulation = worker.getSimulationState(9);
    assert.equal(simulation.departingSource, true, sourceCastleId);
    assert.equal(simulation.goalX, exitX, sourceCastleId);
    assert.equal(simulation.goalZ, exitZ, sourceCastleId);
    assert.ok(
      Math.hypot(simulation.x - exitX, simulation.z - exitZ) <
      Math.hypot(startX - exitX, startZ - exitZ),
      sourceCastleId,
    );
    worker.dispatch({ type: "wake", index: 9 });
    const snapshot = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.equal(snapshot.state.departingSource, true, sourceCastleId);
    assert.equal(snapshot.goalX, exitX, sourceCastleId);
    assert.equal(snapshot.goalZ, exitZ, sourceCastleId);
  }
});

test("central-bound outlying expeditions continue forward after departure and wake", () => {
  for (const [sourceCastleId, faction, x, z, cosine, sine] of [
    ["frostwolf-keep", "frostwolf-clan", -620, 620, 1, 0],
    ["sun-dune-fort", "sundune-houses", 620, 620, 0, 1],
  ]) {
    const worker = createWorkerHarness();
    const exitX = x + sine * -40;
    const exitZ = z + cosine * -40;
    worker.dispatch(createSimulation({
      index: 9,
      x: x + sine * -32,
      z: z + cosine * -32,
      speed: 4,
      faction,
      sourceCastleId,
      departingSource: true,
      expeditionSourceGateOpen: true,
      expeditionSourceX: x,
      expeditionSourceZ: z,
      expeditionSourceExtent: 30,
      expeditionSourceRotationCosine: cosine,
      expeditionSourceRotationSine: sine,
      targetCastleId: "central",
      centralCastleFaction: "lord",
      occupationGarrison: false,
      castleTarget: { x: exitX, z: exitZ, attackRadius: 0, entryTarget: true },
      route: [],
    }));

    const simulation = worker.getSimulationState(9);
    for (let tick = 0; tick < 10; tick += 1) {
      worker.tick();
      if (Math.hypot(simulation.x - exitX, simulation.z - exitZ) <= 1.2) break;
    }
    assert.ok(
      Math.hypot(simulation.x - exitX, simulation.z - exitZ) <= 1.2,
      sourceCastleId,
    );
    worker.dispatch({
      type: "sync-states",
      states: [{
        index: 9,
        departingSource: false,
        castleTarget: { x: 0, z: -30, attackRadius: 1.4 },
      }],
    });
    const initialDistance = Math.hypot(simulation.x, simulation.z + 30);
    for (let tick = 0; tick < 4; tick += 1) worker.tick();
    assert.ok(
      Math.hypot(simulation.x, simulation.z + 30) < initialDistance,
      sourceCastleId,
    );
    worker.dispatch({ type: "wake", index: 9 });
    const snapshot = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.equal(snapshot.state.departingSource, false, sourceCastleId);
    assert.ok(
      Math.hypot(snapshot.goalX - exitX, snapshot.goalZ - exitZ) > 10,
      sourceCastleId,
    );
  }
});

test("departing expedition engages an enemy before exiting a castle", () => {
  for (const gateOpen of [false, true]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 9,
      x: 0,
      z: 5,
      faction: "lord",
      weaponType: 0,
      departingSource: true,
      expeditionSourceGateOpen: gateOpen,
      targetCastleId: "enemy",
      occupationGarrison: false,
      castleTarget: { x: 0, z: -40, attackRadius: 0, entryTarget: true },
      visionRange: 30,
    }));
    worker.dispatch({
      type: "sync-combatants",
      replace: true,
      final: true,
      combatants: [{
        index: 12,
        x: 0,
        z: 15,
        groundY: 0,
        faction: "enemy",
        alive: true,
        weaponType: 0,
      }],
    });

    const update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
    assert.equal(update.state.targetIndex, 12);
    assert.equal(update.aiState, "engage");
    assert.equal(update.goalZ, 15);
  }
});

test("offscreen worker routes around complete static collision boxes", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation({
    x: -5,
    z: 0,
    goalX: 5,
    goalZ: 0,
    route: [{ x: 5, z: 0 }],
  });
  simulation.navigation.boxes = [{
    minX: -1,
    maxX: 1,
    minZ: -2,
    maxZ: 2,
  }];
  worker.dispatch(simulation);

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert(message.updates[0].path.length > 0);
  for (const waypoint of message.updates[0].path) {
    assert(
      waypoint.x < -1.3 ||
      waypoint.x > 1.3 ||
      Math.abs(waypoint.z) > 2.3,
    );
  }
});

test("offscreen worker checks collision boxes against local navigation height", () => {
  const wall = {
    minX: -1,
    maxX: 1,
    minZ: -2,
    maxZ: 2,
    minY: 5,
    maxY: 11,
  };
  const terrainWorker = createWorkerHarness();
  terrainWorker.dispatch(createSimulation({
    x: -5,
    z: 0,
    goalX: 5,
    goalZ: 0,
    route: [{ x: 5, z: 0 }],
    navigation: {
      ...createSimulation().navigation,
      height: 1.8,
      boxes: [wall],
    },
  }));
  const terrainUpdate = terrainWorker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.ok(terrainUpdate.path.every((waypoint) => waypoint.z === 0));

  const platformWorker = createWorkerHarness();
  platformWorker.dispatch(createSimulation({
    x: -5,
    z: 0,
    goalX: 5,
    goalZ: 0,
    route: [{ x: 5, z: 0 }],
    navigation: {
      ...createSimulation().navigation,
      height: 1.8,
      boxes: [wall],
      walkableSurfaces: [{
        x: 0,
        z: 0,
        rotationCosine: 1,
        rotationSine: 0,
        kind: "platform",
        halfWidth: 10,
        startZ: -10,
        endZ: 10,
        topY: 5,
      }],
    },
  }));
  const platformUpdate = platformWorker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.ok(platformUpdate.path.some((waypoint) => Math.abs(waypoint.z) > 2));
});

test("offscreen structure targets also use automatic pathfinding", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation({
    x: -5,
    z: 0,
    role: "bandit",
    faction: "bandit",
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 5, z: 0, attackRadius: 2 },
    goalX: 5,
    goalZ: 0,
    route: [],
  });
  simulation.navigation.boxes = [{
    minX: -1,
    maxX: 1,
    minZ: -2,
    maxZ: 2,
  }];
  worker.dispatch(simulation);

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert(message.updates[0].path.length > 1);
  assert(
    message.updates[0].path.some((waypoint) => Math.abs(waypoint.z) > 2),
  );
});

test("low-frequency worker time-slices expedition path replans", () => {
  const worker = createWorkerHarness();
  for (let index = 1; index <= 6; index += 1) {
    worker.dispatch(createSimulation({
      index,
      x: index - 3,
      z: 5,
      goalX: index - 3,
      goalZ: -5,
      route: [],
      departingSource: true,
      targetCastleId: `enemy-${index}`,
      occupationGarrison: false,
      enteredCity: false,
      castleTarget: {
        x: index - 3,
        z: -5,
        attackRadius: 1,
        entryTarget: true,
      },
    }));
  }

  const first = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates;
  assert.equal(first.length, 6);
  assert.ok(worker.pathFindCalls() <= 4);
  for (let tick = 0; tick < 4; tick += 1) {
    worker.tick();
    assert.ok(worker.pathFindCalls() <= 4);
  }
  const progressed = Array.from({ length: 6 }, (_, index) =>
    worker.getSimulationState(index + 1));
  assert.ok(progressed.every((simulation) => simulation.moving));
  assert.ok(progressed.every((simulation) => simulation.z < 5));
});

test("departing expeditions synchronize their source gate without clearing the target gate or unchanged paths", () => {
  for (const [sourceCastleId, targetCastleId] of [
    ["central", "outer"],
    ["outer", "central"],
  ]) {
    for (const type of ["sync-states", "sync"]) {
      const worker = createWorkerHarness();
      const sourceGate = { castleId: sourceCastleId, minX: 3, maxX: 4, minZ: 5, maxZ: 6 };
      const targetGate = { castleId: targetCastleId, minX: 30, maxX: 31, minZ: 5, maxZ: 6 };
      const castleTarget = { x: 10, z: 0, attackRadius: 0, entryTarget: true };
      worker.dispatch(createSimulation({
        factionExpedition: true,
        sourceCastleId,
        targetCastleId,
        departingSource: true,
        expeditionSourceGateOpen: true,
        castleTarget,
        navigation: {
          ...createSimulation().navigation,
          boxes: [sourceGate, targetGate],
        },
      }));
      const simulation = worker.getSimulationState(1);
      const sync = () => worker.dispatch({
        type,
        combatants: [],
        states: [{
          index: 1,
          sourceCastleId,
          targetCastleId,
          departingSource: true,
          expeditionSourceGateOpen: true,
          dynamicLineOfSightBoxes: [targetGate],
          castleTarget,
        }],
      });
      sync();
      assert.equal(simulation.navigation.boxes.some((box) => box.castleId === sourceCastleId), false);
      assert.equal(simulation.navigation.boxes.some((box) => box.castleId === targetCastleId), true);
      simulation.path = [{ x: 2, z: 0 }];
      simulation.pathGoalKey = "10.0:0.0";
      sync();
      assert.equal(simulation.path.length, 1, `${type}: unchanged gate and target`);
      assert.equal(simulation.pathGoalKey, "10.0:0.0");
      worker.dispatch({
        type,
        combatants: [],
        states: [{
          index: 1,
          sourceCastleId,
          targetCastleId,
          departingSource: true,
          dynamicLineOfSightBoxes: [sourceGate, targetGate],
          castleTarget,
        }],
      });
      assert.equal(simulation.navigation.boxes.some((box) => box.castleId === sourceCastleId), true);
      assert.equal(simulation.path.length, 0);
      sync();
      assert.equal(simulation.navigation.boxes.some((box) => box.castleId === sourceCastleId), false);
    }
  }
});

test("open target gate synchronization invalidates a path only when navigation changes", () => {
  for (const [type, targetCastleId] of [
    ["sync-states", "central"],
    ["sync", "outer"],
  ]) {
    const worker = createWorkerHarness();
    const castleTarget = { x: 10, z: 0, attackRadius: 0, entryTarget: true };
    const door = { x: 5, z: 0, halfWidth: 1, halfDepth: 0.2, rotation: 0 };
    worker.dispatch(createSimulation({
      targetCastleId,
      castleTarget,
      navigation: {
        ...createSimulation().navigation,
        boxes: [{ castleId: targetCastleId, minX: 5, maxX: 6, minZ: -1, maxZ: 1 }],
        doorRectangles: [door],
      },
    }));
    const simulation = worker.getSimulationState(1);
    const sync = () => worker.dispatch({
      type,
      combatants: [],
      states: [{ index: 1, targetCastleId, departingSource: false, castleTarget }],
    });
    simulation.path = [{ x: 2, z: 0 }];
    simulation.pathGoalKey = "10.0:0.0";
    sync();
    assert.equal(simulation.navigation.boxes.length, 0);
    assert.equal(simulation.navigation.doorRectangles.length, targetCastleId === "central" ? 0 : 1);
    assert.equal(simulation.path.length, 0);
    simulation.path = [{ x: 2, z: 0 }];
    simulation.pathGoalKey = "10.0:0.0";
    sync();
    assert.equal(simulation.path.length, 1);
    assert.equal(simulation.pathGoalKey, "10.0:0.0");
  }
});

test("expedition pathfinding budget is fair when earlier units repeatedly need replans", () => {
  const worker = createWorkerHarness();
  for (let index = 1; index <= 12; index += 1) {
    worker.dispatch(createSimulation({
      index,
      x: 0,
      z: index * 2,
      goalX: 20,
      goalZ: index * 2,
      route: [],
      factionExpedition: true,
      targetCastleId: `enemy-${index}`,
      castleTarget: { x: 20, z: index * 2, attackRadius: 0 },
    }));
    worker.setSimulationState(index, { path: [], pathGoalKey: "" });
  }
  for (let tick = 0; tick < 3; tick += 1) {
    for (let index = 1; index <= 4; index += 1) {
      worker.setSimulationState(index, { path: [], pathGoalKey: "" });
    }
    worker.tick();
    assert.equal(worker.pathFindCalls(), 4, `tick ${tick}`);
  }
  for (let index = 1; index <= 12; index += 1) {
    assert.ok(worker.getSimulationState(index).x > 0, `expedition ${index} progressed`);
  }
});

test("multiple departing expeditions keep advancing through repeated open-gate syncs", () => {
  const worker = createWorkerHarness();
  const states = [];
  for (let index = 1; index <= 12; index += 1) {
    const x = index * 40;
    const sourceCastleId = `source-${index}`;
    const targetCastleId = `target-${index}`;
    const castleTarget = { x: x + 20, z: 100, attackRadius: 0, entryTarget: true };
    const sourceGate = { castleId: sourceCastleId, minX: x + 2, maxX: x + 3, minZ: 98, maxZ: 102 };
    const targetGate = { castleId: targetCastleId, minX: x + 100, maxX: x + 101, minZ: 98, maxZ: 102 };
    worker.dispatch(createSimulation({
      index, x, z: 100, factionExpedition: true,
      sourceCastleId, targetCastleId, departingSource: true,
      expeditionSourceGateOpen: true,
      expeditionSourceX: x, expeditionSourceZ: 100, expeditionSourceExtent: 30,
      goalX: castleTarget.x, goalZ: castleTarget.z, castleTarget, route: [],
      navigation: { ...createSimulation().navigation, boxes: [sourceGate, targetGate] },
    }));
    states.push({
      index, sourceCastleId, targetCastleId, departingSource: true,
      expeditionSourceGateOpen: true, castleTarget, dynamicLineOfSightBoxes: [targetGate],
    });
  }
  for (let tick = 0; tick < 3; tick += 1) {
    worker.dispatch({ type: "sync-states", states });
    worker.tick();
    assert.ok(worker.pathFindCalls() <= 4);
  }
  for (let index = 1; index <= 12; index += 1) {
    assert.ok(worker.getSimulationState(index).x > index * 40, `expedition ${index} progressed`);
  }
});

test("departing expeditions route around source-castle collision boxes", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 5,
    goalX: 0,
    goalZ: -5,
    route: [],
    departingSource: true,
    targetCastleId: "enemy-castle",
    occupationGarrison: false,
    enteredCity: true,
    castleTarget: {
      x: 0,
      z: -5,
      attackRadius: 0,
      entryTarget: true,
    },
    navigation: {
      ...createSimulation().navigation,
      maxMargin: 12,
      boxes: [{
        minX: -2,
        maxX: 2,
        minZ: -1,
        maxZ: 1,
      }],
    },
  }));

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.aiState, "depart-castle");
  assert.ok(update.path.length > 1);
  assert.ok(update.path.some((waypoint) => Math.abs(waypoint.x) > 2));
  assert.ok(
    update.path.every((waypoint) =>
      waypoint.x < -2.3 ||
      waypoint.x > 2.3 ||
      Math.abs(waypoint.z) > 1.3
    ),
  );
});

test("offscreen expedition keeps the source-castle bypass after sync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 7,
    x: 0,
    z: -40,
    goalX: 598,
    goalZ: 620,
    route: [],
    sourceCastleId: "central",
    departingSource: false,
    expeditionSourceX: 0,
    expeditionSourceZ: 0,
    expeditionSourceExtent: 30,
    expeditionSourceRotationCosine: 1,
    expeditionSourceRotationSine: 0,
    targetCastleId: "enemy-castle",
    occupationGarrison: false,
    enteredCity: false,
    castleTarget: {
      x: 598,
      z: 620,
      attackRadius: 1.4,
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 7,
      sourceCastleId: "central",
      departingSource: false,
      expeditionSourceX: 0,
      expeditionSourceZ: 0,
      expeditionSourceExtent: 30,
      expeditionSourceRotationCosine: 1,
      expeditionSourceRotationSine: 0,
      castleTarget: {
        x: 598,
        z: 620,
        attackRadius: 1.4,
      },
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.goalX, 42);
  assert.equal(update.goalZ, -42);
  assert.ok(update.path.length > 0);
});

test("rotated source castles keep bypass points on the local corner", () => {
  for (const [rotation, center, exit, target, expected] of [
    [
      Math.PI / 2,
      { x: 620, z: 620 },
      { x: 580, z: 620 },
      { x: -598, z: -620 },
      { x: 578, z: 578 },
    ],
    [
      Math.PI * 1.5,
      { x: -620, z: -620 },
      { x: -580, z: -620 },
      { x: 598, z: 620 },
      { x: -578, z: -578 },
    ],
  ]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 8,
      x: exit.x,
      z: exit.z,
      goalX: target.x,
      goalZ: target.z,
      route: [],
      sourceCastleId: "rotated-castle",
      departingSource: false,
      expeditionSourceX: center.x,
      expeditionSourceZ: center.z,
      expeditionSourceExtent: 30,
      expeditionSourceRotationCosine: Math.cos(rotation),
      expeditionSourceRotationSine: Math.sin(rotation),
      targetCastleId: "enemy-castle",
      occupationGarrison: false,
      enteredCity: false,
      castleTarget: {
        x: target.x,
        z: target.z,
        attackRadius: 1.4,
      },
    }));
    const update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
    assert.ok(Math.abs(update.goalX - expected.x) < 0.001);
    assert.ok(Math.abs(update.goalZ - expected.z) < 0.001);
  }
});

test("offscreen movement spends the full tick along a smoothed detour", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    speed: 2,
    x: -5,
    z: 0,
    goalX: 5,
    goalZ: 0,
    route: [{ x: 5, z: 0 }],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{
        minX: -1,
        maxX: 1,
        minZ: -2,
        maxZ: 2,
      }],
    },
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert(
    Math.hypot(update.x + 5, update.z) >= 0.99,
    "a tick should travel close to one full step instead of stopping at one grid point",
  );
});

test("offscreen worker replans when a new obstacle blocks the current path", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    goalX: 10,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
  }));
  worker.tick();
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      navigation: {
        ...createSimulation().navigation,
        boxes: [{
          minX: 3,
          maxX: 7,
          minZ: -1,
          maxZ: 1,
        }],
      },
    }],
  });
  const messages = [];
  for (let index = 0; index < 8; index += 1) {
    messages.push(worker.tick().find((entry) => entry.type === "updates"));
  }
  const latest = messages.at(-1).updates[0];
  assert.ok(latest.x > 7);
  assert.ok(messages.some((message) => Math.abs(message.updates[0].z) > 1));
  assert.ok(latest.path.length > 0 || latest.x >= 9);
});

test("offscreen handoff preserves the current forward route", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 15,
    z: 0,
    goalX: 20,
    goalZ: 0,
    route: [{ x: 10, z: 0 }, { x: 20, z: 0 }],
    routeIndex: 1,
    handoffPath: [{ x: 20, z: 0 }],
    handoffGoalX: 20,
    handoffGoalZ: 0,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.ok(update.x > 15);
  assert.equal(update.goalX, 20);
  assert.equal(update.goalZ, 0);
});

test("offscreen worker owns combat decisions at low frequency", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    goalX: 0,
    route: [{ x: 0, z: 0 }],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync",
    combatants: [
      {
        index: 2,
        x: 1.2,
        z: 0,
        faction: "bandit",
        alive: true,
        weaponType: 0,
      },
    ],
  });
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].actorIndex, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.actions[0].weaponType, 0);
});

test("offscreen worker refreshes dynamic vision for every NPC sync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    goalX: 0,
    goalZ: 0,
    route: [{ x: 0, z: 0 }],
    stationaryAtGoal: true,
    visionRange: 2,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 20,
      z: 0,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      visibilityRange: 0,
    }],
  });
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      visionRange: 28,
      rangedVisionRange: 0,
      faction: "lord",
      role: "soldier",
      weaponType: 0,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.visionRange, 28);
  assert.equal(message.updates[0].goalX, 20);
  assert.equal(message.updates[0].state.targetIndex, 2);
  assert.equal(message.updates[0].moving, true);
});

test("offscreen soldier replans instead of teleporting when stuck", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    speed: 0,
    x: 0,
    z: 0,
    goalX: 10,
    goalZ: 0,
    route: [{ x: 10, z: 0 }],
  }));

  let update = null;
  for (let tick = 0; tick < 6; tick += 1) {
    update = worker.tick().find((entry) => entry.type === "updates");
  }

  assert(update);
  assert.equal(update.updates[0].x, 0);
  assert.equal(update.updates[0].z, 0);
  assert.equal(update.updates[0].path.length, 1);
  assert.equal(update.updates[0].state.offscreenStuckTimer, 0);
});

test("offscreen stuck expedition moves to a nearby walkable recovery point", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation({
    speed: 0,
    x: 0,
    z: 0,
    goalX: 20,
    goalZ: 0,
    route: [{ x: 20, z: 0 }],
    targetCastleId: "enemy-castle",
    occupationGarrison: false,
  });
  simulation.navigation.boxes = [{
    minX: -0.8,
    maxX: 0.8,
    minZ: -0.8,
    maxZ: 0.8,
    minY: 0,
    maxY: 2,
  }];
  worker.dispatch(simulation);

  let update = null;
  for (let tick = 0; tick < 7; tick += 1) {
    update = worker.tick().find((entry) => entry.type === "updates");
  }

  assert(update);
  assert(
    Math.hypot(
      update.updates[0].x,
      update.updates[0].z,
    ) >= 1,
  );
  assert.equal(update.updates[0].state.offscreenStuckTimer, 0);
});

test("offscreen stuck recovery does not teleport beyond 1.8 units", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation({
    speed: 0,
    goalX: 20,
    goalZ: 0,
    route: [{ x: 20, z: 0 }],
    targetCastleId: "enemy-castle",
    occupationGarrison: false,
  });
  simulation.navigation.boxes = [{
    minX: -2,
    maxX: 2,
    minZ: -2,
    maxZ: 2,
    minY: 0,
    maxY: 2,
  }];
  worker.dispatch(simulation);
  worker.setSimulationState(1, {
    offscreenStuckX: 0,
    offscreenStuckZ: 0,
    offscreenStuckTimer: 2.5,
  });
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.x, 0);
  assert.equal(state.z, 0);
  assert.equal(state.offscreenStuckTimer, 0);
});

test("offscreen stuck recovery follows a detour and preserves its goal on wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    speed: 0,
    goalX: 20,
    goalZ: 0,
    route: [{ x: 20, z: 0 }],
  }));
  worker.setSimulationState(1, {
    offscreenStuckX: 0,
    offscreenStuckZ: 0,
    offscreenStuckTimer: 2.5,
  });
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.ok(state.stuckDetour);
  assert.equal(state.stuckDetour.goalX, 20);
  const startZ = state.z;
  worker.setSimulationState(1, { speed: 2 });
  worker.tick();
  assert.notEqual(state.z, startZ);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.stuckDetour.goalX, 20);
  assert.equal(snapshot.state.goalX, 20);
});

test("citizen stuck timing continues across sleep and wake and recovers after three seconds", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    speed: 0, goalX: 20, goalZ: 0, route: [{ x: 20, z: 0 }],
    taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
    state: { navStuckTimer: 2, navStuckAnchorX: 0, navStuckAnchorZ: 0 },
  }));
  worker.tick();
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.navStuckTimer, 2.5);
  assert.equal(snapshot.state.navStuckAnchorX, 0);

  const resumed = createWorkerHarness();
  resumed.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    speed: 0, goalX: 20, goalZ: 0, route: [{ x: 20, z: 0 }],
    taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
    state: snapshot.state,
  }));
  resumed.tick();
  const state = resumed.getSimulationState(1);
  assert.equal(state.navStuckTimer, 0);
  assert.ok(state.stuckDetour);
  assert.deepEqual([state.x, state.z], [0, 0]);
  assert.equal(state.goalX, 20);
});

test("blocked offscreen citizens do not teleport when no detour is walkable", () => {
  const worker = createWorkerHarness();
  const initial = createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    speed: 0, goalX: 20, goalZ: 0, route: [{ x: 20, z: 0 }],
    taskPhase: "travel", taskTimer: 100, thinkTimer: 100,
  });
  initial.navigation.boxes = [{
    minX: -2, maxX: 2, minZ: -2, maxZ: 2, minY: 0, maxY: 2,
  }];
  worker.dispatch(initial);
  worker.setSimulationState(1, { navStuckTimer: 2.5, navStuckAnchorX: 0, navStuckAnchorZ: 0 });
  for (let i = 0; i < 10; i += 1) worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.deepEqual([simulation.x, simulation.z], [0, 0]);
  assert.equal(simulation.stuckDetour, null);
});

test("offscreen citizens performing a task do not trigger stuck recovery", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "village-wander",
    speed: 0, goalX: 20, goalZ: 0, route: [{ x: 20, z: 0 }],
    state: {
      taskPhase: "act", taskTimer: 100,
      navStuckTimer: 2.5, navStuckAnchorX: 0, navStuckAnchorZ: 0,
    },
  }));
  for (let tick = 0; tick < 8; tick += 1) worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.navStuckTimer, 0);
  assert.equal(state.x, 0);
  assert.equal(state.z, 0);
});

test("offscreen citizen progress resets the shared stuck timer", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-village",
    x: 0.25, z: 0, speed: 0, goalX: 20, goalZ: 0,
    state: {
      taskPhase: "travel", navStuckTimer: 2.5,
      navStuckAnchorX: 0, navStuckAnchorZ: 0,
    },
  }));
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.navStuckTimer, 0);
  assert.equal(state.navStuckAnchorX, 0.25);
});

test("offscreen gate-closed return proceeds through the entrance and preserves entry on wake", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "gate-closed-return",
    x: 0, z: 0, speed: 2, goalX: 0, goalZ: 0, route: [{ x: 0, z: 0 }],
    state: {
      commutePhase: "return-village-road", taskPhase: "travel",
      villageReturn: {
        road: { x: 0, z: 0 },
        entry: { x: 2, z: 0 },
        home: { x: 5, z: 0 },
      },
    },
  }));
  worker.tick();
  let state = worker.getSimulationState(1);
  assert.equal(state.commutePhase, "village");
  assert.equal(state.goalX, 2);
  worker.tick();
  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.commutePhase, "enter-house");
  assert.equal(state.goalX, 5);
  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.commutePhase, "enter-house");
  assert.equal(state.goalX, 5);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.commutePhase, "enter-house");
  assert.equal(snapshot.goalX, 5);
  const resumed = createWorkerHarness();
  resumed.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "gate-closed-return",
    x: snapshot.x, z: snapshot.z, speed: 2,
    goalX: snapshot.goalX, goalZ: snapshot.goalZ,
    state: snapshot.state,
  }));
  for (let tick = 0; tick < 4; tick += 1) resumed.tick();
  assert.equal(resumed.getSimulationState(1).aiState, "village-wander");
});

test("offscreen citizen turns back when the central gate closes", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "civilian", profession: "citizen", aiState: "travel-castle",
    x: 0, z: -35, speed: 0, goalX: 0, goalZ: -17,
    state: {
      commutePhase: "approach-gate", villageGateClosed: false,
      villageReturn: {
        road: { x: 0, z: -144 }, entry: { x: -8, z: -160 },
        home: { x: -12, z: -160 }, gateFaceZ: -33, gateHalfWidth: 5,
      },
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, villageGateClosed: true }],
  });
  worker.tick();
  const state = worker.getSimulationState(1);
  assert.equal(state.aiState, "gate-closed-return");
  assert.equal(state.commutePhase, "return-village-road");
  assert.equal(state.goalZ, -144);
});

test("offscreen handoff follows the active detour before resuming the route", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    goalX: 20,
    goalZ: 0,
    route: [{ x: 20, z: 0 }],
    state: {
      stuckDetour: { x: 0, z: 2, goalX: 20, goalZ: 0, remaining: 6 },
      stuckDetourAttempt: 1,
    },
  }));
  const simulation = worker.getSimulationState(1);
  worker.tick();
  assert.ok(simulation.z > 0);
  for (let tick = 0; tick < 4; tick += 1) worker.tick();
  assert.equal(simulation.stuckDetour, null);
  assert.equal(simulation.goalX, 20);
  assert.ok(simulation.x > 0);
});

test("offscreen soldier retains a goal when it has no movement state or path", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    speed: 0,
    x: 0,
    z: 0,
    moving: false,
    goalX: 10,
    goalZ: 0,
    aiState: "guard",
    route: [],
    path: [],
  }));

  let update = null;
  for (let tick = 0; tick < 6; tick += 1) {
    update = worker.tick().find((entry) => entry.type === "updates");
  }

  assert(update);
  assert.equal(update.updates[0].x, 0);
  assert.equal(update.updates[0].goalX, 10);
  assert.equal(update.updates[0].path.length, 1);
});

test("offscreen ground patrol advances through multiple route points", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    speed: 2,
    goalX: 1,
    goalZ: 0,
    route: [{ x: 1, z: 0 }, { x: 2, z: 0 }],
    routeIndex: 0,
    loopRoute: true,
    isCentralDefender: true,
    occupationGarrison: true,
    aiState: "solo-patrol",
  }));

  let update = worker.tick().find((entry) => entry.type === "updates");
  update = worker.tick().find((entry) => entry.type === "updates");
  update = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(update.updates[0].routeIndex, 1);
  assert.equal(update.updates[0].goalX, 2);
  assert.equal(update.updates[0].goalZ, 0);
  assert.equal(update.updates[0].moving, true);
});

test("offscreen vision uses synchronized base range and target illumination", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    weaponType: 3,
    visionRange: 30,
    aiState: "engage",
    route: [{ x: 0, z: 0 }],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 35,
      z: 0,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      visibilityRange: 10,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.targetIndex, 2);
  assert.equal(message.actions.length, 0);
  assert.ok(message.updates[0].x > 0);
});

test("offscreen ground defenders engage physically interior attackers immediately", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    groundY: 0,
    weaponType: 3,
    visionRange: 50,
    isCentralDefender: true,
    wallPatrolMode: false,
    goalX: 0,
    goalZ: 0,
    route: [{ x: 0, z: 0 }],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 10,
      z: 0,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: false,
      insideCentralCastle: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
});

test("offscreen handoff keeps every ranged NPC's active target", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    goalX: 20,
    goalZ: 0,
    weaponType: 3,
    rangedVisionRange: 50,
    aiState: "engage",
    targetIndex: 2,
    route: [{ x: 20, z: 0 }],
    combatTarget: {
      index: 2,
      x: 10,
      z: 0,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: true,
    },
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.updates[0].state.targetIndex, 2);
  assert.equal(message.updates[0].x, 0);
  assert.equal(message.updates[0].moving, false);
});

test("offscreen ranged defender combat overrides gate-duty resync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    goalX: 20,
    goalZ: 0,
    weaponType: 2,
    rangedVisionRange: 50,
    isCentralDefender: true,
    enteredCity: true,
    aiState: "engage",
    targetIndex: 2,
    route: [{ x: 20, z: 0 }],
    taskPhase: "act",
    combatTarget: {
      index: 2,
      x: 10,
      z: 0,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: true,
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      gateDutyState: "close-gate",
      castleTarget: { x: 0, z: 0, attackRadius: 0 },
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.aiState, "engage");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.actions[0].worldAction, undefined);
});

test("offscreen ranged combat cannot pass through a closed gate", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: -10,
    groundY: 0,
    weaponType: 2,
    rangedVisionRange: 50,
    isCentralDefender: true,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: {
      index: 2,
      x: 0,
      z: 10,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: true,
    },
    dynamicLineOfSightBoxes: [{
      minX: -3,
      maxX: 3,
      minY: 0,
      maxY: 4,
      minZ: -1,
      maxZ: 1,
    }],
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 0);
  assert.equal(message.updates[0].state.targetIndex, 2);
});

test("offscreen gate-adjacent wall defenders can shoot through a besieged gate", () => {
  const worker = createWorkerHarness();
  const attacker = {
    index: 2,
    x: 0,
    z: -35,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: true,
    targetCastleId: "central",
  };
  worker.dispatch(createSimulation({
    x: 0,
    z: -30,
    groundY: 7,
    weaponType: 2,
    rangedVisionRange: 50,
    isCentralDefender: true,
    wallPatrolMode: true,
    gateUnderAttack: true,
    centralWallExtent: 30,
    centralCastleX: 0,
    centralCastleZ: 0,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: attacker,
    route: [{ x: 0, z: -30 }],
    dynamicLineOfSightBoxes: [{
      castleId: "central",
      minX: -3,
      maxX: 3,
      minY: 0,
      maxY: 8,
      minZ: -31,
      maxZ: -29,
    }],
  }));
  syncTypedCombatants(worker, [attacker]);

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.targetIndex, 2);
  const shot = message.actions.find((action) => action.targetIndex === 2);
  assert.ok(shot);
  assert.equal(shot.lowFrequencyRangedDefenderShot, true);
});

test("offscreen wall archers resume their ranged weapon after a guarded sword handoff", () => {
  for (const homeCastleId of [null, "redstone-hold", "sun-dune-fort"]) {
    for (const primaryWeaponType of [2, 3]) {
      const worker = createWorkerHarness();
      const target = {
        index: 9, x: 0, z: -40, groundY: 0, faction: "enemy",
        alive: true, weaponType: 0, targetCastleId: homeCastleId ?? "central",
        isCentralAttacker: homeCastleId === null, insideOutlyingCastleIds: [],
      };
      worker.dispatch(createSimulation({
        x: 0, z: -30, groundY: 7, groundLockedY: 7,
        goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
        weaponType: 0, primaryWeaponType, rangedVisionRange: 0, visionRange: 28,
        wallPatrolMode: true, homeCastleId, garrisonLevel: "wall",
        isCentralDefender: homeCastleId === null, gateUnderAttack: true, centralWallExtent: 30,
        combatTarget: target, targetIndex: target.index, combatActive: true,
        aiState: "engage", state: { guardTimer: 0.8 },
      }));
      syncTypedCombatants(worker, [target]);
      const guarded = worker.tick().find((entry) => entry.type === "updates");
      assert.equal(worker.getSimulationState(1).weaponType, primaryWeaponType);
      assert.equal(guarded.actions.some((action) => action.targetIndex === target.index), false);
      const message = worker.tick().find((entry) => entry.type === "updates");
      const shot = message.actions.find((action) => action.targetIndex === target.index);
      assert.equal(shot?.weaponType, primaryWeaponType);
      assert.ok(shot.projectile);
      worker.dispatch({ type: "sync-states", states: [{ index: 1, weaponType: 0 }] });
      worker.tick();
      assert.equal(worker.getSimulationState(1).weaponType, primaryWeaponType);
      worker.dispatch({ type: "wake", index: 1 });
      const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
      assert.equal(wake.state.weaponType, primaryWeaponType);
    }
  }
});

test("offscreen wall archers use synchronized ranged vision immediately after restoring their bow", () => {
  const worker = createWorkerHarness(0.9);
  const target = {
    index: 9, x: 0, z: -55, groundY: 0, faction: "lord", playerRecruited: true,
    role: "soldier", alive: true, weaponType: 2, insideOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    x: 0, z: -27, groundY: 7, groundLockedY: 7, faction: "enemy",
    weaponType: 0, primaryWeaponType: 2, visionRange: 16.8, rangedVisionRange: 47.5,
    homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, centralWallExtent: 30,
    route: [{ x: 0, z: -27 }],
  }));
  syncTypedCombatants(worker, [target]);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.actions.some((action) => action.targetIndex === 9), true);
});

test("offscreen wall archers reacquire distant enemies after ranged vision is synchronized", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -70, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    isCentralAttacker: true, insideOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    x: 0, z: -30, groundY: 7, groundLockedY: 7,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    weaponType: 0, primaryWeaponType: 2, visionRange: 28, rangedVisionRange: 0,
    wallPatrolMode: true, isCentralDefender: true, centralWallExtent: 30,
    combatTarget: target, targetIndex: target.index, combatActive: true, aiState: "engage",
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).weaponType, 2);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, weaponType: 2, visionRange: 50, rangedVisionRange: 50 }],
  });
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.ok(message.actions.some((action) => action.targetIndex === target.index && action.projectile));
});

test("offscreen wall archers keep their sword and guard against nearby melee attackers", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -32, groundY: 7, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    isCentralAttacker: true, insideOutlyingCastleIds: [],
  };
  worker.dispatch(createSimulation({
    x: 0, z: -30, groundY: 7, groundLockedY: 7,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    weaponType: 0, primaryWeaponType: 2, visionRange: 28,
    wallPatrolMode: true, isCentralDefender: true,
    combatTarget: target, targetIndex: target.index, combatActive: true, aiState: "engage",
  }));
  syncTypedCombatants(worker, [target]);
  worker.dispatch({
    type: "guard-attempt", requestId: 1, index: 1, generation: 0,
    sourceX: 0, sourceZ: -32, ranged: false, preparedGuard: true,
  });
  const messages = worker.tick();
  assert.equal(worker.getSimulationState(1).weaponType, 0);
  assert.equal(messages.find((entry) => entry.type === "guard-result").blocked, true);
});

test("offscreen gate-side wall soldiers fire through their own fortifications across the whole side", () => {
  const scenarios = [
    { homeCastleId: null, x: -26, z: -30, castleX: 0, castleZ: 0, cosine: 1, sine: 0, targetX: 0, targetZ: -35 },
    { homeCastleId: null, x: 26, z: -30, castleX: 0, castleZ: 0, cosine: 1, sine: 0, targetX: 0, targetZ: -35 },
    { homeCastleId: "fort", x: 70, z: 174, castleX: 100, castleZ: 200, cosine: 0, sine: 1, targetX: 65, targetZ: 200 },
    { homeCastleId: "fort", x: 70, z: 226, castleX: 100, castleZ: 200, cosine: 0, sine: 1, targetX: 65, targetZ: 200 },
  ];
  for (const scenario of scenarios) {
    const worker = createWorkerHarness();
    const castleId = scenario.homeCastleId ?? "central";
    const target = {
      index: 9, x: scenario.targetX, z: scenario.targetZ, groundY: 0,
      faction: "enemy", alive: true, weaponType: 0, targetCastleId: castleId,
      isCentralAttacker: !scenario.homeCastleId, insideOutlyingCastleIds: [],
    };
    const wallBox = scenario.homeCastleId
      ? { minX: 66, maxX: 69, minZ: 168, maxZ: 232 }
      : { minX: -32, maxX: 32, minZ: -34, maxZ: -33 };
    const initial = createSimulation({
      x: scenario.x, z: scenario.z, groundY: 7, groundLockedY: 7,
      goalX: scenario.x, goalZ: scenario.z,
      route: [{ x: scenario.x, z: scenario.z }],
      weaponType: 2, rangedVisionRange: 50, wallPatrolMode: true,
      isCentralDefender: !scenario.homeCastleId, homeCastleId: scenario.homeCastleId,
      garrisonLevel: "wall", gateUnderAttack: true, centralWallExtent: 30,
      centralCastleX: scenario.castleX, centralCastleZ: scenario.castleZ,
      castleRotationCosine: scenario.cosine, castleRotationSine: scenario.sine,
      combatTarget: target, targetIndex: target.index, combatActive: true, aiState: "engage",
      state: {
        rangedFiringActive: true, rangedFiringTargetIndex: target.index,
        rangedFiringX: scenario.x + 2, rangedFiringZ: scenario.z,
        rangedFiringElapsed: 0.5,
      },
      dynamicLineOfSightBoxes: [{
        ...wallBox, minY: 0, maxY: 9, castleId,
      }],
    });
    initial.navigation.lineOfSightBoxes = [{
      ...wallBox, minY: 0, maxY: 9, fortificationCastleId: castleId,
    }];
    worker.dispatch(initial);
    syncTypedCombatants(worker, [target]);
    const message = worker.tick().find((entry) => entry.type === "updates");
    const shot = message.actions.find((action) => action.targetIndex === target.index);
    assert.ok(shot, `missing shot for ${JSON.stringify(scenario)}`);
    assert.equal(shot.lowFrequencyRangedDefenderShot, true);
    assert.equal(message.updates[0].state.rangedFiringActive, false);
  }
});

test("gate-side wall soldiers still respect unrelated obstacles", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -40, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "central",
    isCentralAttacker: true, insideCentralCastle: false,
  };
  const initial = createSimulation({
    x: 0, z: -30, groundY: 7, groundLockedY: 7,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    weaponType: 2, rangedVisionRange: 50, wallPatrolMode: true,
    isCentralDefender: true, gateUnderAttack: true, centralWallExtent: 30,
    combatTarget: target, targetIndex: 9, combatActive: true, aiState: "engage",
  });
  initial.navigation.lineOfSightBoxes = [{
    minX: -1, maxX: 1, minY: 0, maxY: 9, minZ: -36, maxZ: -34,
  }];
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.some((action) => action.targetIndex === target.index), false);
});

test("offscreen outlying gate-side wall defenders ignore the player through the gate", () => {
  const worker = createWorkerHarness();
  const player = {
    index: 2147483647,
    x: 100,
    z: 166,
    groundY: 0,
    faction: "lord",
    alive: true,
    weaponType: 0,
    isPlayer: true,
  };
  worker.dispatch(createSimulation({
    x: 109,
    z: 170,
    groundY: 7,
    weaponType: 2,
    rangedVisionRange: 50,
    homeCastleId: "redstone-hold",
    wallPatrolMode: true,
    garrisonLevel: "wall",
    gateUnderAttack: true,
    centralWallExtent: 30,
    centralCastleX: 100,
    centralCastleZ: 200,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    faction: "redstone-legion",
    aiState: "outlying-wall-patrol",
    route: [{ x: 109, z: 170 }],
    dynamicLineOfSightBoxes: [{
      castleId: "redstone-hold",
      minX: 96,
      maxX: 104,
      minY: 0,
      maxY: 8,
      minZ: 168,
      maxZ: 172,
    }],
  }));
  syncTypedCombatants(worker, [player]);

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.notEqual(message.updates[0].state.targetIndex, player.index);
  assert.equal(message.actions.length, 0);
});

test("central wall archer keeps its patrol index while engaging", () => {
  const worker = createWorkerHarness();
  const attacker = {
    index: 2,
    x: 0,
    z: -35,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: true,
    targetCastleId: "central",
  };
  worker.dispatch(createSimulation({
    index: 1,
    x: 0,
    z: -30,
    groundY: 7,
    groundLockedY: 7,
    weaponType: 2,
    actionCooldown: 1,
    rangedVisionRange: 50,
    isCentralDefender: true,
    wallPatrolMode: true,
    gateUnderAttack: true,
    centralWallExtent: 30,
    centralCastleX: 0,
    centralCastleZ: 0,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: attacker,
    route: [
      { x: -30, z: -30 },
      { x: 0, z: -30 },
      { x: 30, z: -30 },
      { x: 30, z: 30 },
    ],
    routeIndex: 1,
    wallPatrolRouteIndex: 1,
    loopRoute: true,
  }));
  syncTypedCombatants(worker, [attacker]);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.aiState, "engage");
  assert.equal(update.routeIndex, 1);
  assert.equal(update.state.combatPatrolRouteIndex, 1);
  assert.equal(update.x, 0);
  assert.equal(update.z, -30);
});

test("offscreen wall defenders fire at targets beyond close-combat approach range", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 2,
    x: 0,
    z: 0,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    targetCastleId: "central",
    enteredCity: true,
    insideCentralCastle: true,
  };
  worker.dispatch(createSimulation({
    x: 0,
    z: -30,
    groundY: 7,
    weaponType: 2,
    visionRange: 50,
    rangedVisionRange: 50,
    isCentralDefender: true,
    wallPatrolMode: true,
    groundLockedY: 7,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: target,
    route: [{ x: 0, z: -30 }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [target],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
});

test("offscreen outlying wall defenders interrupt an active task when an attacker enters", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 1,
    x: 0,
    z: -20,
    groundY: 7,
    weaponType: 2,
    visionRange: 50,
    rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort",
    garrisonLevel: "wall",
    occupationGarrison: true,
    wallPatrolMode: true,
    enteredCity: true,
    insideOutlyingCastleIds: ["sun-dune-fort"],
    aiState: "fireside",
    taskPhase: "act",
    taskTimer: 30,
    targetIndex: -1,
    goalX: 0,
    goalZ: -20,
    route: [{ x: 0, z: -20 }],
  }));
  const patrol = worker.tick()
    .find((entry) => entry.type === "updates");
  assert.equal(patrol.actions.length, 0);

  const combatantValues = new Float64Array([
    2, 0, 8, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0,
  ]);
  worker.dispatch({
    type: "sync-combatants-typed",
    fields: [
      "index",
      "x",
      "z",
      "groundY",
      "weaponType",
      "visibilityRange",
      "rangedVisionRange",
      "alive",
      "enteredCity",
      "insideCentralCastle",
      "isCentralAttacker",
      "isDepartingCentralExpedition",
      "onCentralWall",
    ],
    values: combatantValues.buffer,
    metadata: [{
      faction: "bandit",
      targetCastleId: "sun-dune-fort",
      insideOutlyingCastleIds: ["sun-dune-fort"],
    }],
    closedOutlyingCastleIds: ["sun-dune-fort"],
  });
  const response = worker.tick()
    .find((entry) => entry.type === "updates");
  assert.equal(response.updates[0].state.targetIndex, 2);
  assert.equal(response.actions.length, 1);
  assert.equal(response.actions[0].targetIndex, 2);
  assert.equal(response.actions[0].lowFrequencyRangedDefenderShot, true);

  let repeatedShots = 0;
  for (let tick = 0; tick < 4; tick += 1) {
    const next = worker.tick()
      .find((entry) => entry.type === "updates");
    repeatedShots += next.actions.length;
  }
  assert.equal(repeatedShots, 1);
});

test("offscreen wall defenders do not shoot entered enemies through interior obstacles", () => {
  for (const homeCastleId of [null, "sun-dune-fort"]) {
    const worker = createWorkerHarness();
    const attacker = {
      index: 2,
      x: 0,
      z: 8,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: true,
      targetCastleId: homeCastleId ?? "central",
      insideCentralCastle: !homeCastleId,
      insideOutlyingCastleIds: homeCastleId ? [homeCastleId] : [],
    };
    worker.dispatch(createSimulation({
      x: 0,
      z: -20,
      groundY: 7,
      weaponType: 2,
      rangedVisionRange: 50,
      isCentralDefender: !homeCastleId,
      homeCastleId,
      garrisonLevel: "wall",
      wallPatrolMode: true,
      occupationGarrison: Boolean(homeCastleId),
      centralCastleX: 0,
      centralCastleZ: 0,
      centralWallExtent: 30,
      castleRotationCosine: 1,
      castleRotationSine: 0,
      aiState: "engage",
      targetIndex: 2,
      combatTarget: attacker,
      route: [{ x: 0, z: -20 }],
      dynamicLineOfSightBoxes: [{
        minX: -3,
        maxX: 3,
        minY: 0,
        maxY: 8,
        minZ: -1,
        maxZ: 1,
      }],
      navigation: {
        radius: 0.3,
        cellSize: 1,
        maxNodes: 12000,
        maxMargin: 6,
        boxes: [],
        obstacles: [],
        lineOfSightBoxes: [{
          minX: -3,
          maxX: 3,
          minY: 0,
          maxY: 8,
          minZ: -1,
          maxZ: 1,
        }],
        doorRectangles: [],
        terrain: {
          formula: "layered-hill",
          plateauRadius: 1000,
          slopeEndRadius: 1200,
          outerDepth: 0,
          maxStepHeight: 0.35,
        },
      },
    }));
    worker.dispatch({
      type: "sync-combatants",
      replace: true,
      final: true,
      combatants: [attacker],
    });

    const message = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(message.actions.length, 0);
  }
});

test("offscreen outlying wall defenders target exterior attackers within their ranged vision", () => {
  for (const scenario of [
    { z: -35, expectedTargetIndex: 2 },
    { z: -100, expectedTargetIndex: -1 },
  ]) {
    const worker = createWorkerHarness();
    const attacker = {
      index: 2,
      x: 0,
      z: scenario.z,
      groundY: 0,
      faction: "bandit",
      alive: true,
      weaponType: 0,
      enteredCity: false,
      targetCastleId: "sun-dune-fort",
      insideOutlyingCastleIds: [],
    };
    worker.dispatch(createSimulation({
      x: 0,
      z: -20,
      groundY: 7,
      weaponType: 2,
      visionRange: 50,
      rangedVisionRange: 50,
      homeCastleId: "sun-dune-fort",
      garrisonLevel: "wall",
      centralCastleX: 0,
      centralCastleZ: 0,
      centralWallExtent: 30,
      wallPatrolMode: true,
      occupationGarrison: true,
      enteredCity: true,
      aiState: "outlying-wall-patrol",
      targetIndex: -1,
      route: [{ x: 0, z: -20 }],
    }));
    syncTypedCombatants(worker, [attacker]);

    const message = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(
      message.updates[0].state.targetIndex,
      scenario.expectedTargetIndex,
    );
    assert.equal(
      message.actions.length,
      scenario.expectedTargetIndex >= 0 ? 1 : 0,
    );
    if (scenario.expectedTargetIndex >= 0) {
      assert.equal(message.actions[0].targetIndex, 2);
      assert.equal(message.actions[0].lowFrequencyRangedDefenderShot, true);
    }
  }
});

test("offscreen outlying wall guards and ground archers exchange clear shots across a closed boundary", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    for (const [blocked, recruited, role, friendly] of [
      [false, false, "soldier", false], [false, false, "bandit", false],
      [false, true, "soldier", false], [true, false, "soldier", false],
      [true, true, "soldier", false], [false, false, "soldier", true],
    ]) {
      const worker = createWorkerHarness(0.9);
      const cosine = Math.cos(rotation);
      const sine = Math.sin(rotation);
      const at = (x, z) => ({ x: cosine * x + sine * z, z: -sine * x + cosine * z });
      const box = (x, z, halfWidth, halfDepth, maxY) => {
        const center = at(x, z);
        const extentX = Math.abs(cosine) * halfWidth + Math.abs(sine) * halfDepth;
        const extentZ = Math.abs(sine) * halfWidth + Math.abs(cosine) * halfDepth;
        return {
          minX: center.x - extentX, maxX: center.x + extentX,
          minZ: center.z - extentZ, maxZ: center.z + extentZ,
          minY: 0, maxY, fortificationCastleId: "outer",
        };
      };
      const guard = {
        ...at(0, -27), index: 1, groundY: 7, alive: true, role: "soldier",
        faction: friendly ? "lord" : "enemy", weaponType: 2, homeCastleId: "outer",
        garrisonLevel: "wall", insideOutlyingCastleIds: ["outer"],
      };
      const recruit = {
        ...at(0, -50), index: 2, groundY: 0, alive: true, role: "soldier",
        faction: "lord", role, weaponType: 2, playerRecruited: recruited,
        targetCastleId: recruited ? null : "outer",
        insideOutlyingCastleIds: [],
      };
      const navigation = createSimulation().navigation;
      navigation.lineOfSightBoxes = [box(0, -30, 30, 2, 6.4)];
      if (blocked) navigation.lineOfSightBoxes.push(box(0, -40, 4, 1, 10));
      const dynamicLineOfSightBoxes = [{ ...box(0, -32, 4.25, 0.65, 5.8), castleId: "outer" }];
      worker.dispatch(createSimulation({
        ...guard, groundLockedY: 7, primaryWeaponType: 2, visionRange: 50,
        rangedVisionRange: 50, wallPatrolMode: true, occupationGarrison: true,
        enteredCity: true, centralCastleX: 0, centralCastleZ: 0,
        centralWallExtent: 30, castleRotationCosine: cosine, castleRotationSine: sine,
        navigation, dynamicLineOfSightBoxes, route: [at(0, -27)],
      }));
      worker.dispatch(createSimulation({
        ...recruit, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
        aiState: recruited ? "follow-player" : "approach",
        castleTarget: recruited ? null : { x: 0, z: 0, attackRadius: 1.4 },
        navigation, dynamicLineOfSightBoxes,
      }));
      syncTypedCombatants(worker, [guard, recruit], ["outer"]);
      const update = worker.tick().find((message) => message.type === "updates");
      assert.equal(update.actions.some((action) => action.actorIndex === 1 && action.targetIndex === 2), !blocked && !friendly);
      assert.equal(update.actions.some((action) => action.actorIndex === 2 && action.targetIndex === 1), !blocked && !friendly);
    }
  }
});

test("offscreen arrows ignore navigation-only parapets but respect sight-blocking walls", () => {
  const worker = createWorkerHarness(0.9);
  const parapet = {
    minX: 594.1, maxX: 645.9, minY: -8.465, maxY: -7.715,
    minZ: -588.56, maxZ: -588, blocksRangedLineOfSight: false,
  };
  sendStaticObstacles({ postMessage: (message) => worker.dispatch(message) }, [parapet]);
  const navigation = createSimulation().navigation;
  navigation.terrain = {
    minX: 500, minZ: -700, spacing: 200, columns: 2, rows: 2,
    heights: new Float32Array([-15, -15, -15, -15]), maxStepHeight: 0.35,
  };
  navigation.lineOfSightBoxes = [];
  const guard = {
    index: 1, x: 620, z: -590.3, groundY: -8.465, groundLockedY: -8.465,
    alive: true, role: "soldier", faction: "enemy", weaponType: 2,
    homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
    insideOutlyingCastleIds: ["outer"],
  };
  const ground = {
    index: 2, x: 620, z: -565, groundY: -15,
    alive: true, role: "soldier", faction: "lord", weaponType: 2,
    insideOutlyingCastleIds: [], closedOutlyingCastleIds: ["outer"],
  };
  const wallShooter = createSimulation({ ...guard, navigation });
  const groundShooter = createSimulation({ ...ground, navigation });
  assert.equal(worker.hasClearRangedShot(wallShooter, ground), true);
  assert.equal(worker.hasClearRangedShot(groundShooter, guard), true);

  worker.dispatch(createSimulation({
    ...guard, navigation, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
    occupationGarrison: true, enteredCity: true, centralCastleX: 620, centralCastleZ: -620,
    centralWallExtent: 30, route: [{ x: guard.x, z: guard.z }],
  }));
  worker.dispatch(createSimulation({
    ...ground, navigation, primaryWeaponType: 2, visionRange: 50, rangedVisionRange: 50,
  }));
  syncTypedCombatants(worker, [guard, ground], ["outer"]);
  const { actions } = worker.tick().find((message) => message.type === "updates");
  assert.ok(actions.some((action) => action.actorIndex === guard.index && action.targetIndex === ground.index));
  assert.ok(actions.some((action) => action.actorIndex === ground.index && action.targetIndex === guard.index));

  navigation.lineOfSightBoxes.push({
    minX: 618, maxX: 622, minY: -16, maxY: 0, minZ: -578, maxZ: -577,
  });
  assert.equal(worker.hasClearRangedShot(wallShooter, ground), false);
  assert.equal(worker.hasClearRangedShot(groundShooter, guard), false);
});

test("offscreen ranged recruits use illuminated vision range to fire without entering the wall", () => {
  const worker = createWorkerHarness(0.9);
  const navigation = createSimulation().navigation;
  navigation.boxes = [{ minX: -30, maxX: 30, minZ: -32, maxZ: -28 }];
  navigation.lineOfSightBoxes = [{
    minX: -30, maxX: 30, minY: 0, maxY: 6.4, minZ: -32, maxZ: -28,
    fortificationCastleId: "outer",
  }];
  worker.dispatch(createSimulation({
    index: 1, x: 0, z: -65, groundY: 0, faction: "lord",
    playerRecruited: true, role: "soldier", weaponType: 2, primaryWeaponType: 2,
    aiState: "follow-player", visionRange: 30, rangedVisionRange: 30, navigation,
    insideOutlyingCastleIds: [],
  }));
  syncTypedCombatants(worker, [{
    index: 2, x: 0, z: -27, groundY: 7, alive: true, faction: "enemy",
    role: "soldier", weaponType: 2, visibilityRange: 20,
    homeCastleId: "outer", garrisonLevel: "wall", insideOutlyingCastleIds: ["outer"],
  }], ["outer"]);
  const first = worker.tick().find((message) => message.type === "updates");
  assert.equal(first.updates[0].state.targetIndex, 2);
  let fired = false;
  for (let tick = 0; tick < 15 && !fired; tick += 1) {
    const update = worker.tick().find((message) => message.type === "updates");
    fired = update.actions.some((action) => action.targetIndex === 2);
  }
  assert.equal(fired, true);
  assert.ok(worker.getSimulationState(1).z < -32);
});

test("offscreen ground shots use the same near-target courtyard obstruction as visible launch", () => {
  const worker = createWorkerHarness(0.9);
  const box = {
    minX: -0.5, maxX: 0.5, minY: 7.5, maxY: 8.5, minZ: 9.9, maxZ: 10.1,
    courtyardStructure: true,
  };
  const navigation = createSimulation().navigation;
  navigation.lineOfSightBoxes = [box];
  const shooter = { ...createSimulation(), x: 0, z: 0, groundY: 0, weaponType: 2, navigation };
  const target = { index: 2, x: 0, z: 10, groundY: 7, alive: true, homeCastleId: "outer", garrisonLevel: "wall" };
  assert.equal(worker.hasClearRangedShot(shooter, target), false);
  box.minX = 1;
  box.maxX = 2;
  assert.equal(worker.hasClearRangedShot(shooter, target), true);
});

test("offscreen ground archers use 3D vision distance for outlying wall targets", () => {
  const worker = createWorkerHarness(0.9);
  worker.dispatch(createSimulation({
    x: 0, z: -56.5, groundY: 0, faction: "lord", playerRecruited: true,
    weaponType: 2, primaryWeaponType: 2, visionRange: 30, rangedVisionRange: 30,
    aiState: "follow-player", insideOutlyingCastleIds: [],
  }));
  syncTypedCombatants(worker, [{
    index: 2, x: 0, z: -27, groundY: 7, alive: true, faction: "enemy",
    role: "soldier", weaponType: 2, homeCastleId: "outer", garrisonLevel: "wall",
    insideOutlyingCastleIds: ["outer"],
  }], ["outer"]);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.notEqual(update.updates[0].state.targetIndex, 2);
  assert.equal(update.actions.some((action) => action.targetIndex === 2), false);
});

test("outlying wall archers shoot exterior ranged enemies only when the 3D gate path is clear", () => {
  for (const rotation of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    for (const [gateHeight, friendly, ordered] of [
      [5, false, false], [8, false, false], [5, true, false],
      [5, false, true], [8, false, true],
    ]) {
      const worker = createWorkerHarness(0.9);
      const cosine = Math.cos(rotation);
      const sine = Math.sin(rotation);
      const toWorld = (x, z) => ({ x: cosine * x + sine * z, z: -sine * x + cosine * z });
      const guard = toWorld(0, -30);
      const enemy = toWorld(0, -40);
      const center = toWorld(0, -33);
      const extentX = Math.abs(cosine) * 4 + Math.abs(sine);
      const extentZ = Math.abs(sine) * 4 + Math.abs(cosine);
      const gate = {
        minX: center.x - extentX, maxX: center.x + extentX,
        minZ: center.z - extentZ, maxZ: center.z + extentZ,
      };
      worker.dispatch(createSimulation({
        ...guard, groundY: 7, groundLockedY: 7, faction: "defender",
        weaponType: 2, primaryWeaponType: 2, rangedVisionRange: 50,
        homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
        occupationGarrison: true, enteredCity: true, centralCastleX: 0, centralCastleZ: 0,
        gateUnderAttack: ordered,
        centralWallExtent: 30, castleRotationCosine: cosine, castleRotationSine: sine,
        route: [guard], dynamicLineOfSightBoxes: [{
          ...gate, castleId: "outer", minY: 0, maxY: gateHeight,
        }],
      }));
      syncTypedCombatants(worker, [{
        ...enemy, index: 2, alive: true, faction: friendly ? "defender" : "enemy",
        role: "soldier", weaponType: 2, groundY: 0, targetCastleId: ordered ? "outer" : null,
        insideOutlyingCastleIds: [],
      }]);
      const update = worker.tick().find((message) => message.type === "updates");
      const shot = update.actions.find((action) => action.targetIndex === 2);
      assert.equal(Boolean(shot), gateHeight === 5 && !friendly, `rotation=${rotation}, height=${gateHeight}, friendly=${friendly}, ordered=${ordered}`);
    }
  }
});

test("outlying wall archers preserve unordered exterior ranged targets across Worker handoff", () => {
  const worker = createWorkerHarness(0.9);
  const initial = createSimulation({
    x: 0, z: -30, groundY: 7, groundLockedY: 7, faction: "defender",
    weaponType: 2, primaryWeaponType: 2, rangedVisionRange: 50,
    homeCastleId: "outer", garrisonLevel: "wall", wallPatrolMode: true,
    occupationGarrison: true, enteredCity: true, route: [{ x: 0, z: -30 }],
  });
  worker.dispatch(initial);
  syncTypedCombatants(worker, [{
    index: 2, alive: true, faction: "enemy", role: "soldier", weaponType: 2,
    x: 0, z: -40, groundY: 0, targetCastleId: null, insideOutlyingCastleIds: [],
  }]);
  const first = worker.tick().find((message) => message.type === "updates");
  assert.equal(first.actions[0]?.targetIndex, 2);
  worker.dispatch({ type: "wake", index: initial.index, generation: 0 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.targetIndex, 2);
  worker.dispatch({
    ...initial, state: wake.state, x: wake.x, z: wake.z, groundY: wake.groundY,
    goalX: wake.goalX, goalZ: wake.goalZ,
  });
  const resumed = worker.tick().find((message) => message.type === "updates");
  assert.equal(resumed.updates[0].state.targetIndex, 2);
});

test("offscreen outlying wall defenders prioritize intruders over exterior attackers", () => {
  const worker = createWorkerHarness();
  const exteriorAttacker = {
    index: 2,
    x: 0,
    z: -21,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    enteredCity: false,
    targetCastleId: "sun-dune-fort",
    insideOutlyingCastleIds: [],
  };
  const intruder = {
    ...exteriorAttacker,
    index: 3,
    z: 8,
    enteredCity: true,
    insideOutlyingCastleIds: ["sun-dune-fort"],
  };
  worker.dispatch(createSimulation({
    x: 0,
    z: -20,
    groundY: 7,
    weaponType: 2,
    visionRange: 50,
    rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort",
    garrisonLevel: "wall",
    wallPatrolMode: true,
    occupationGarrison: true,
    enteredCity: true,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: exteriorAttacker,
    combatActive: true,
    route: [{ x: 0, z: -20 }],
  }));
  syncTypedCombatants(worker, [exteriorAttacker, intruder]);

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.targetIndex, 3);
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 3);
});

test("offscreen wall defenders restore normal gate line of sight", () => {
  const worker = createWorkerHarness();
  const attacker = {
    index: 2,
    x: 0,
    z: -35,
    groundY: 0,
    faction: "bandit",
    alive: true,
    weaponType: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: true,
    targetCastleId: "central",
  };
  worker.dispatch(createSimulation({
    x: 0,
    z: -30,
    groundY: 7,
    weaponType: 2,
    rangedVisionRange: 50,
    isCentralDefender: true,
    wallPatrolMode: true,
    gateUnderAttack: false,
    centralWallExtent: 30,
    aiState: "engage",
    targetIndex: 2,
    combatTarget: attacker,
    route: [{ x: 0, z: -30 }],
    dynamicLineOfSightBoxes: [{
      castleId: "central",
      minX: -3,
      maxX: 3,
      minY: 0,
      maxY: 8,
      minZ: -31,
      maxZ: -29,
    }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [attacker],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.some((action) => action.targetIndex === 2), false);
});

test("offscreen outlying ground ranged defenders acquire visible exterior attackers", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 6,
    x: 0,
    z: -20,
    groundY: 0,
    weaponType: 2,
    rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort",
    garrisonLevel: "ground",
    occupationGarrison: true,
    wallPatrolMode: false,
    aiState: "garrison-idle",
    insideOutlyingCastleIds: ["sun-dune-fort"],
    goalX: 0,
    goalZ: -20,
    route: [{ x: 0, z: -20 }],
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 0,
      z: -50,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "sun-dune-fort",
      insideOutlyingCastleIds: [],
      closedOutlyingCastleIds: [],
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].state.targetIndex, 9);
  assert.equal(message.updates[0].aiState, "engage");
  assert.equal(message.actions[0].targetIndex, 9);
  assert.equal(
    message.actions[0].lowFrequencyRangedDefenderShot,
    true,
  );
});

test("offscreen outlying ground defenders cannot discover enemies through castle obstacles", () => {
  for (const blocked of [true, false]) {
    const worker = createWorkerHarness();
    const navigation = createSimulation().navigation;
    navigation.lineOfSightBoxes = blocked
      ? [{ minX: -2, maxX: 2, minY: -2, maxY: 3, minZ: -2, maxZ: 2 }]
      : [];
    worker.dispatch(createSimulation({
      x: -5, z: 0, groundY: 0, weaponType: 2,
      visionRange: 50, rangedVisionRange: 50,
      homeCastleId: "sun-dune-fort", garrisonLevel: "ground",
      occupationGarrison: true, insideOutlyingCastleIds: [],
      navigation,
    }));
    worker.dispatch({
      type: "sync-combatants", replace: true, final: true,
      combatants: [{
        index: 9, x: 5, z: 0, groundY: 0, faction: "enemy",
        alive: true, weaponType: 0, targetCastleId: "sun-dune-fort",
        insideOutlyingCastleIds: [], closedOutlyingCastleIds: [],
      }],
    });
    const message = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(message.updates[0].state.targetIndex === 9, !blocked);
    if (blocked) {
      assert.equal(message.actions.some((action) => action.targetIndex === 9), false);
    }
  }
});

test("offscreen outlying ground defenders cannot newly detect through a closed gate", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0, z: -20, groundY: 0, weaponType: 2,
    visionRange: 50, rangedVisionRange: 50,
    homeCastleId: "sun-dune-fort", garrisonLevel: "ground",
    occupationGarrison: true, insideOutlyingCastleIds: ["sun-dune-fort"],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true,
    combatants: [{
      index: 9, x: 0, z: -40, groundY: 0, faction: "enemy",
      alive: true, weaponType: 0, targetCastleId: "sun-dune-fort",
      insideOutlyingCastleIds: [], closedOutlyingCastleIds: ["sun-dune-fort"],
    }],
  });
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.notEqual(message.updates[0].state.targetIndex, 9);
  assert.equal(message.actions.some((action) => action.targetIndex === 9), false);
});

test("offscreen outlying wall defenders do not shoot through obstacles", () => {
  const attacker = {
    index: 9,
    x: 0,
    z: -35,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    targetCastleId: "sun-dune-fort",
    insideOutlyingCastleIds: [],
  };
  const scenarios = [
    {
      x: 30,
      z: 0,
      gateUnderAttack: false,
      obstacle: {
        minX: 15,
        maxX: 18,
        minY: 0,
        maxY: 8,
        minZ: -18,
        maxZ: -14,
      },
      expectedTargetIndex: -1,
    },
    {
      x: 10,
      z: -30,
      gateUnderAttack: true,
      obstacle: {
        minX: 1,
        maxX: 5,
        minY: 0,
        maxY: 8,
        minZ: -34,
        maxZ: -33,
      },
      expectedTargetIndex: 9,
    },
    {
      x: 20,
      z: -30,
      gateUnderAttack: true,
      obstacle: {
        minX: 1,
        maxX: 5,
        minY: 0,
        maxY: 8,
        minZ: -34,
        maxZ: -33,
      },
      expectedTargetIndex: 9,
    },
  ];

  for (const scenario of scenarios) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      index: 6,
      x: scenario.x,
      z: scenario.z,
      groundY: 7,
      weaponType: 2,
      rangedVisionRange: 50,
      homeCastleId: "sun-dune-fort",
      garrisonLevel: "wall",
      occupationGarrison: true,
      wallPatrolMode: true,
      insideOutlyingCastleIds: ["sun-dune-fort"],
      centralCastleX: 0,
      centralCastleZ: 0,
      centralWallExtent: 30,
      gateUnderAttack: scenario.gateUnderAttack,
      dynamicLineOfSightBoxes: [scenario.obstacle],
      aiState: "outlying-wall-patrol",
      goalX: scenario.x,
      goalZ: scenario.z,
      route: [{ x: scenario.x, z: scenario.z }],
    }));
    syncTypedCombatants(worker, [attacker]);

    const message = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(
      message.updates[0].state.targetIndex,
      scenario.expectedTargetIndex,
    );
    assert.equal(message.actions.length, 0);
  }
});

test("offscreen exterior ranged attackers keep fighting instead of attacking the gate", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: 0,
    goalX: 0,
    goalZ: 0,
    role: "bandit",
    faction: "bandit",
    weaponType: 2,
    rangedVisionRange: 50,
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 2 },
    route: [],
    stationaryAtGoal: true,
    combatTarget: {
      index: 2,
      x: 10,
      z: 0,
      groundY: 0,
      faction: "lord",
      alive: true,
      weaponType: 0,
      enteredCity: false,
    },
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.actions[0].structure, undefined);
  assert.equal(message.updates[0].state.aiState, "engage");
});

test("central wall patrol advances around its route instead of wandering", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 10,
    z: 0,
    goalX: 10,
    goalZ: 0,
    route: [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }],
    routeIndex: 1,
    routeDirection: -1,
    loopRoute: true,
    wallPatrolMode: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].routeIndex, 0);
  assert.equal(message.updates[0].goalX, 10);
  assert.equal(message.updates[0].path.length, 0);
});

test("central wall patrol keeps its route while a castle target exists", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 10,
    z: -30,
    goalX: 20,
    goalZ: -30,
    targetCastleId: "central",
    castleTarget: { x: 0, z: 0, attackRadius: 2 },
    route: [
      { x: -30, z: -30 },
      { x: 20, z: -30 },
      { x: 30, z: -30 },
    ],
    routeIndex: 1,
    loopRoute: true,
    wallPatrolMode: true,
    wallSide: 0,
    centralInteriorLimit: 25,
    groundLockedY: 8,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.route.length, 3);
  assert.equal(update.routeIndex, 1);
  assert.equal(update.goalX, 20);
  assert.equal(update.goalZ, -30);
  assert.ok(update.z <= -29.9);
  assert.notEqual(update.x, 0);
});

test("outlying wall patrol resumes its handed-off route after its target disappears", () => {
  const worker = createWorkerHarness();
  const staleTarget = {
    index: 9,
    x: 0,
    z: 0,
    groundY: 0,
    faction: "enemy",
    alive: false,
    weaponType: 0,
    visibilityRange: 40,
    rangedVisionRange: 0,
    enteredCity: true,
    insideCentralCastle: true,
    isCentralAttacker: true,
    isDepartingCentralExpedition: false,
    onCentralWall: false,
  };
  worker.dispatch(createSimulation({
    index: 8,
    x: 0,
    z: 30,
    groundY: 7,
    speed: 2,
    wallPatrolMode: true,
    wallSide: 1,
    homeCastleId: "outlying-castle",
    garrisonLevel: "wall",
    occupationGarrison: true,
    targetIndex: staleTarget.index,
    combatActive: true,
    combatTarget: staleTarget,
    route: [
      { x: -10, z: 30 },
      { x: 0, z: 30 },
      { x: 10, z: 30 },
    ],
    routeIndex: 2,
    garrisonRouteIndex: 0,
    routeDirection: 1,
    loopRoute: true,
    goalX: 10,
    goalZ: 30,
  }));
  syncTypedCombatants(worker, [staleTarget]);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];

  assert.equal(update.goalX, 10);
  assert.equal(update.routeIndex, 2);
  assert.ok(update.x > 0);
});

test("outlying wall patrol keeps its rotated castle route", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 64,
    z: 82,
    goalX: 82,
    goalZ: 70,
    homeCastleId: "forest-castle",
    targetCastleId: "forest-castle",
    castleTarget: { x: 70, z: 76, attackRadius: 2 },
    route: [
      { x: 58, z: 88 },
      { x: 82, z: 70 },
      { x: 88, z: 58 },
    ],
    routeIndex: 1,
    loopRoute: true,
    wallPatrolMode: true,
    wallSide: 0,
    centralCastleX: 70,
    centralCastleZ: 76,
    centralWallExtent: 30,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    groundLockedY: 11,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.route, undefined);
  assert.equal(update.routeIndex, 1);
  assert.equal(update.goalX, 82);
  assert.equal(update.goalZ, 70);
  assert.ok(update.x > 64);
  assert.ok(update.z < 82);
  assert.equal(update.groundY, 11);
});

test("outlying wall patrol turns around corners without crossing merlons", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 88,
    z: 46,
    goalX: 100,
    goalZ: 58,
    homeCastleId: "rotated-castle",
    route: [
      { x: 82, z: 46 },
      { x: 100, z: 58 },
    ],
    routeIndex: 1,
    loopRoute: true,
    wallPatrolMode: true,
    centralCastleX: 70,
    centralCastleZ: 76,
    centralWallExtent: 30,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    groundLockedY: 11,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.ok(
    Math.abs(update.x - 100) < 0.01 ||
    Math.abs(update.z - 46) < 0.01,
  );
});

test("outlying garrison restores its original patrol route after combat", () => {
  const worker = createWorkerHarness();
  const route = [
    { x: 10, z: 0 },
    { x: 20, z: 0 },
    { x: 20, z: 10 },
  ];
  worker.dispatch(createSimulation({
    index: 6,
    x: 10,
    z: 0,
    homeCastleId: "forest-castle",
    occupationGarrison: true,
    garrisonLevel: "ground",
    garrisonRouteIndex: 0,
    goalX: 10,
    goalZ: 0,
    route,
    routeIndex: 0,
    loopRoute: true,
  }));
  worker.tick();
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 9,
      x: 12,
      z: 0,
      groundY: 0,
      faction: "enemy",
      alive: true,
      weaponType: 0,
      targetCastleId: "forest-castle",
      enteredCity: true,
      insideOutlyingCastleIds: ["forest-castle"],
    }],
  });
  worker.tick();
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [],
  });

  const resumed = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(resumed.aiState, "outlying-ground-patrol");
  assert.ok(route.some((point) =>
    point.x === resumed.goalX && point.z === resumed.goalZ
  ));
});

test("outlying wall patrol clamps low-frequency movement to the wall corridor", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 90,
    z: 76,
    goalX: 100,
    goalZ: 106,
    homeCastleId: "rotated-castle",
    route: [{ x: 100, z: 106 }],
    routeIndex: 0,
    loopRoute: true,
    wallPatrolMode: true,
    centralCastleX: 70,
    centralCastleZ: 76,
    centralWallExtent: 30,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    groundLockedY: 11,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.ok(update.x >= 99.2);
  assert.ok(update.x <= 100.8);
  assert.equal(update.groundY, 11);
});

test("central wall patrol cannot cross a tower outside its passage", () => {
  const worker = createWorkerHarness();
  const simulation = createSimulation({
    x: -5,
    z: -30,
    goalX: 5,
    goalZ: -30,
    route: [{ x: 5, z: -30 }],
    routeIndex: 0,
    loopRoute: true,
    wallPatrolMode: true,
    centralCastleX: 0,
    centralCastleZ: 0,
    centralWallExtent: 30,
    groundLockedY: 7,
    navigation: {
      ...createSimulation().navigation,
      obstacles: [{
        x: 0,
        z: -30,
        radius: 4,
        passageDirections: [[0, 1]],
        passageHalfAngle: Math.PI / 14,
      }],
    },
  });

  worker.dispatch(simulation);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.x, -5);
  assert.equal(update.z, -30);
  assert.equal(update.groundY, 7);
  assert.equal(update.moving, false);
});

test("central wall worker detours around a blocker and continues the unchanged patrol route", () => {
    const worker = createWorkerHarness();
    const route = [{ x: 8, z: -30 }, { x: 30, z: -30 }];
    worker.dispatch(createSimulation({
      x: -8, z: -30, goalX: 8, goalZ: -30, route, routeIndex: 0,
      loopRoute: true, wallPatrolMode: true, weaponType: 2,
      wallSide: 0, groundY: 7, groundLockedY: 7, centralWallExtent: 30,
      navigation: {
        ...createSimulation().navigation,
        centralWall: { extent: 30, halfWidth: 3, groundY: 7, towerRadius: 4, towers: [] },
        boxes: [{ minX: -1, maxX: 1, minZ: -31, maxZ: -29, minY: 7, maxY: 9 }],
      },
    }));
    let update;
    let detoured = false;
    for (let tick = 0; tick < 30; tick++) {
      update = worker.tick().find(message => message.type === "updates").updates[0];
      detoured ||= Math.abs(update.z + 30) >= 1.5;
      assert.equal(update.groundY, 7);
      assert.ok(isCentralWallNavigationPosition(
        { extent: 30, halfWidth: 3, towerRadius: 4, towers: [] }, update.x, update.z,
      ));
    }
    assert.equal(detoured, true);
    assert.ok(update.x > 8);
    assert.equal(update.routeIndex, 1);
  });

  test("central wall worker escapes an embedded start without changing height or patrol target", () => {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: 0, z: -30, goalX: 8, goalZ: -30, route: [{ x: 8, z: -30 }],
      routeIndex: 0, loopRoute: true, wallPatrolMode: true, weaponType: 2,
      wallSide: 0, groundY: 7, groundLockedY: 7, centralWallExtent: 30,
      isCentralDefender: true,
      navigation: {
        ...createSimulation().navigation,
        centralWall: { extent: 30, halfWidth: 3, groundY: 7, towerRadius: 4, towers: [] },
        boxes: [{ minX: -1, maxX: 1, minZ: -31, maxZ: -29, minY: 7, maxY: 9 }],
      },
    }));
    let update;
    for (let tick = 0; tick < 64; tick++) {
      update = worker.tick().find(message => message.type === "updates").updates[0];
    }
    assert.ok(update.x > 1);
    assert.equal(update.groundY, 7);
    assert.equal(update.goalX, 8);
    assert.equal(update.goalZ, -30);
    assert.equal(update.routeIndex, 0);
  });
test("offscreen worker recovers missing wall patrol route indices", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    routeIndex: undefined,
    route: [{ x: 3, z: 0 }, { x: 6, z: 0 }],
  }));

  assert.doesNotThrow(() => worker.tick());
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].routeIndex, 0);
  assert.ok(Number.isFinite(message.updates[0].goalX));
  assert.ok(Number.isFinite(message.updates[0].goalZ));
});

test("offscreen attackers keep the siege target after handoff", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    state: {
      targetCastleId: "central",
      occupationGarrison: false,
      enteredCity: false,
      weaponType: 3,
    },
    x: 0,
    z: -30,
    goalX: 0,
    goalZ: 0,
    handoffGoalX: 4,
    handoffGoalZ: -25,
    castleTarget: {
      x: 4,
      z: -25,
      attackRadius: 1.4,
    },
    route: [{ x: 0, z: 0 }],
  }));
  worker.tick();
  const message = worker.tick().find((entry) => entry.type === "updates");

  assert.equal(message.updates[0].goalX, 4);
  assert.equal(message.updates[0].goalZ, -25);
  assert.ok(message.updates[0].z < -25);
});

test("entered ranged attackers prioritize ground defenders over the hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    state: {
      targetCastleId: "central",
      occupationGarrison: false,
      enteredCity: true,
      weaponType: 3,
      faction: "bandit",
    },
    x: 0,
    z: 0,
    groundY: 0,
    goalX: 0,
    goalZ: 20,
    castleTarget: { x: 0, z: 20, attackRadius: 1.25 },
    route: [],
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{
      index: 2,
      x: 0,
      z: 8,
      groundY: 0,
      faction: "lord",
      alive: true,
      weaponType: 1,
      insideCentralCastle: true,
      enteredCity: true,
    }],
  });
  const message = worker.tick().find((entry) => entry.type === "updates");

  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.updates[0].aiState, "engage");
});

test("entered attackers do not attack the hall while an interior defender is present", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    state: {
      targetCastleId: "central",
      occupationGarrison: false,
      enteredCity: true,
      weaponType: 3,
      faction: "bandit",
    },
    x: 0,
    z: 0,
    groundY: 0,
    goalX: 0,
    goalZ: 0,
    castleTarget: { x: 0, z: 0, attackRadius: 1.25 },
    route: [],
    navigation: {
      ...createSimulation().navigation,
      lineOfSightBoxes: [
        { minX: 100, minY: -1, minZ: 100, maxX: 101, maxY: 10, maxZ: 101 },
      ],
    },
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{
      index: 2,
      x: 0,
      z: 0.5,
      groundY: 0,
      faction: "lord",
      alive: true,
      weaponType: 1,
      insideCentralCastle: true,
      enteredCity: true,
    }],
  });
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: true,
      targetCastleId: "central",
      occupationGarrison: false,
      castleTarget: { x: 0, z: 0, attackRadius: 1.25 },
    }],
  });
  worker.tick();
  worker.tick();
  const message = worker.tick().find((entry) => entry.type === "updates");

  assert.equal(message.actions.length === 0 ||
    message.actions.every((action) => !action.structure), true);
});

test("entered attackers ignore unreachable defenders and continue to the hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    state: {
      targetCastleId: "central",
      occupationGarrison: false,
      enteredCity: true,
      faction: "bandit",
    },
    x: 0,
    z: 0,
    groundY: 0,
    goalX: 0,
    goalZ: 20,
    castleTarget: { x: 0, z: 20, attackRadius: 1.25 },
    route: [],
    navigation: {
      ...createSimulation().navigation,
      lineOfSightBoxes: [{
        minX: -2,
        minY: -1,
        minZ: 4,
        maxX: 2,
        maxY: 3,
        maxZ: 5,
      }],
    },
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{
      index: 2,
      x: 0,
      z: 8,
      groundY: 0,
      faction: "lord",
      alive: true,
      weaponType: 0,
      insideCentralCastle: true,
      enteredCity: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].moving, true);
  assert.equal(message.updates[0].aiState, "assault");
  assert.equal(message.updates[0].goalZ, 20);
});

test("entered ranged attackers fight visible defenders before attacking the hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    weaponType: 3,
    x: 0,
    z: 0,
    groundY: 0,
    state: {
      targetCastleId: "central",
      occupationGarrison: false,
      enteredCity: true,
      faction: "bandit",
    },
    targetCastleId: "central",
    enteredCity: true,
    occupationGarrison: false,
    goalX: 0,
    goalZ: 0,
    castleTarget: { x: 0, z: 0, attackRadius: 1.25 },
    route: [],
  }));
  worker.dispatch({
    type: "sync",
    combatants: [{
      index: 2,
      x: 0,
      z: 8,
      groundY: 0,
      faction: "lord",
      alive: true,
      weaponType: 0,
      insideCentralCastle: true,
      enteredCity: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].targetIndex, 2);
  assert.equal(message.actions.every((action) => !action.structure), true);
  assert.equal(message.updates[0].aiState, "engage");
});

test("offscreen attackers emit structure actions at the castle target", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 1.4 },
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].structure.targetCastleId, "central");
  assert.equal(message.actions[0].structure.targetType, "gate");
});

test("offscreen central attackers keep moving outside gate attack range", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    x: 0,
    z: -1.9,
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 1.4 },
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 0);
  assert.equal(message.updates[0].moving, true);
});

test("offscreen ranged attacker at hall clears stale combat lock", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    weaponType: 3,
    targetCastleId: "central",
    enteredCity: true,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 1.25 },
    goalX: 0,
    goalZ: 0,
    route: [],
    combatTarget: {
      index: 2,
      x: 40,
      z: 40,
      groundY: 0,
      faction: "lord",
      alive: false,
      weaponType: 0,
    },
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].structure.targetCastleId, "central");
  assert.equal(message.actions[0].structure.targetType, "hall");
  assert.equal(message.updates[0].state.combatActive, false);
});

test("offscreen attackers pass through an opened gate without attacking it", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 10, attackRadius: 0 },
    goalX: 0,
    goalZ: 10,
    route: [],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 0);
  assert.equal(message.updates[0].moving, true);
});

test("offscreen attackers discard stale gate collisions after breach", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 1.4 },
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: false,
    navigation: {
      ...createSimulation().navigation,
      doorRectangles: [{
        x: 0,
        z: 5,
        halfWidth: 4,
        halfDepth: 1,
        rotation: 0,
      }],
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: false,
      targetCastleId: "central",
      occupationGarrison: false,
      castleTarget: {
        x: 0,
        z: 10,
        attackRadius: 0,
        entryTarget: true,
      },
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 0);
  assert.equal(message.updates[0].goalZ, 10);
  assert.equal(message.updates[0].moving, true);
});

test("offscreen attackers remove destroyed gate boxes before advancing", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    x: 0,
    z: -40,
    castleTarget: { x: 0, z: -32, attackRadius: 1.4 },
    goalX: 0,
    goalZ: -32,
    route: [],
    navigation: {
      ...createSimulation().navigation,
      boxes: [{
        castleId: "central",
        minX: -6,
        maxX: 6,
        minZ: -35,
        maxZ: -34,
      }],
    },
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: false,
      targetCastleId: "central",
      occupationGarrison: false,
      castleTarget: {
        x: 0,
        z: -20,
        attackRadius: 0,
        entryTarget: true,
      },
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.ok(update.z > -40);
  assert.equal(update.goalZ, -20);
  assert.equal(update.moving, true);
});

test("offscreen ranged attackers continue from breached gate to hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    weaponType: 3,
    x: 0,
    z: 0,
    targetCastleId: "central",
    enteredCity: false,
    occupationGarrison: false,
    castleTarget: { x: 0, z: 0, attackRadius: 1.4 },
    goalX: 0,
    goalZ: 0,
    route: [],
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: false,
      targetCastleId: "central",
      occupationGarrison: false,
      castleTarget: {
        x: 0,
        z: 10,
        attackRadius: 0,
        entryTarget: true,
      },
    }],
  });
  let message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].goalZ, 10);
  assert.equal(message.updates[0].moving, true);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: true,
      targetCastleId: "central",
      occupationGarrison: false,
      castleTarget: {
        x: 0,
        z: 20,
        attackRadius: 1.25,
      },
    }],
  });
  message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].goalZ, 20);
  assert.equal(message.updates[0].siegePhase, "hall");
});

test("offscreen central attackers become independent patrols after occupation", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    x: 0,
    z: 14,
    targetCastleId: "central",
    enteredCity: true,
    occupationGarrison: false,
    aiState: "assault",
    castleTarget: { x: 0, z: 14, attackRadius: 1.25 },
    goalX: 0,
    goalZ: 14,
    route: [],
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      targetCastleId: null,
      occupationGarrison: true,
      homeCastleId: null,
      isCentralDefender: true,
      anchorX: 0,
      anchorZ: 0,
      centralCastleX: 0,
      centralCastleZ: 0,
      centralInteriorLimit: 25,
      enteredCity: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.aiState, "solo-patrol");
  assert.equal(update.state.targetCastleId, null);
  assert.equal(update.state.combatActive, false);
  assert.equal(update.goalZ === 14 && update.goalX === 0, false);
});

test("offscreen wall attackers keep wall patrol route after occupation", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit",
    faction: "bandit",
    x: 0,
    z: -30,
    groundY: 7,
    targetCastleId: "central",
    enteredCity: true,
    occupationGarrison: false,
    aiState: "assault",
    route: [],
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      targetCastleId: null,
      occupationGarrison: true,
      homeCastleId: null,
      isCentralDefender: true,
      wallPatrolMode: true,
      groundLockedY: 7,
      wallSide: 0,
      wallPatrolRouteIndex: 1,
      centralWallExtent: 30,
      centralWallRoute: [
        { x: -30, z: -30 },
        { x: 0, z: -30 },
        { x: 30, z: -30 },
      ],
      enteredCity: false,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.aiState, "wall-patrol");
  assert.equal(update.state.wallPatrolMode, true);
  assert.equal(update.groundY, 7);
  assert.equal(update.goalX, 0);
  assert.equal(update.goalZ, -30);
});

test("syncing an engaging central wall garrison preserves its combat route", () => {
  const worker = createWorkerHarness();
  const route = [
    { x: -30, z: -30 },
    { x: 0, z: -30 },
    { x: 30, z: -30 },
    { x: 30, z: 30 },
    { x: -30, z: 30 },
  ];
  worker.dispatch(createSimulation({
    index: 8,
    x: 0,
    z: -30,
    groundY: 7,
    groundLockedY: 7,
    occupationGarrison: true,
    wallPatrolMode: true,
    wallSide: 0,
    wallPatrolDirection: 1,
    route,
    routeIndex: 2,
    loopRoute: true,
  }));
  const target = {
    index: 12,
    x: 0,
    z: -20,
    alive: true,
    faction: "enemy",
  };
  worker.setSimulationState(8, {
    aiState: "engage",
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    actionTargetIndex: target.index,
    routeIndex: 2,
  });

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 8,
      targetCastleId: null,
      occupationGarrison: true,
      homeCastleId: null,
      wallPatrolMode: true,
      wallSide: 0,
      wallPatrolDirection: 1,
      wallPatrolRouteIndex: 0,
      groundLockedY: 7,
      centralWallExtent: 30,
      centralWallRoute: route,
    }],
  });

  const simulation = worker.getSimulationState(8);
  assert.equal(simulation.aiState, "engage");
  assert.equal(simulation.routeIndex, 2);
  assert.equal(simulation.combatTarget.index, target.index);
  assert.equal(simulation.combatActive, true);
});

test("offscreen attackers become outlying garrison without central teleport", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 170,
    z: 180,
    role: "bandit",
    faction: "bandit",
    targetCastleId: "forest-castle",
    enteredCity: true,
    occupationGarrison: false,
    castleTarget: { x: 170, z: 190, attackRadius: 1.25 },
    goalX: 170,
    goalZ: 190,
    route: [],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      x: 170,
      z: 180,
      enteredCity: true,
      homeCastleId: "forest-castle",
      targetCastleId: null,
      occupationGarrison: true,
      garrisonLevel: "ground",
      garrisonSpawnIndex: 0,
      garrisonRouteIndex: 0,
      garrisonGuardPoint: false,
      garrisonRoute: [{ x: 175, z: 175 }, { x: 180, z: 180 }],
      goalX: 175,
      goalZ: 175,
      anchorX: 170,
      anchorZ: 170,
      centralCastleX: 170,
      centralCastleZ: 170,
      centralWallExtent: 30,
      centralInteriorLimit: 25,
      castleRotationCosine: 1,
      castleRotationSine: 0,
      castleTarget: null,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.state.homeCastleId, "forest-castle");
  assert.equal(update.state.targetCastleId, null);
  assert.equal(update.state.occupationGarrison, true);
  assert.equal(update.state.castleTarget, undefined);
  assert.ok(update.x > 100);
  assert.ok(update.z > 100);
});

test("outlying garrison route versions rebuild wall patrol after capture", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 100,
    z: 46,
    goalX: 82,
    goalZ: 46,
    homeCastleId: "forest-castle",
    occupationGarrison: true,
    garrisonLevel: "wall",
    garrisonSpawnIndex: 0,
    garrisonRouteIndex: 2,
    garrisonRouteVersion: 1,
    route: [{ x: 82, z: 46 }, { x: 100, z: 58 }],
    routeIndex: 2 % 2,
    loopRoute: true,
    wallPatrolMode: true,
    centralCastleX: 70,
    centralCastleZ: 76,
    centralWallExtent: 30,
    castleRotationCosine: 1,
    castleRotationSine: 0,
    groundLockedY: 11,
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      enteredCity: true,
      homeCastleId: "forest-castle",
      targetCastleId: null,
      occupationGarrison: true,
      garrisonLevel: "wall",
      garrisonSpawnIndex: 0,
      garrisonRouteIndex: 1,
      garrisonRouteVersion: 2,
      garrisonRoute: [{ x: 82, z: 46 }, { x: 100, z: 58 }],
      goalX: 100,
      goalZ: 58,
      anchorX: 70,
      anchorZ: 76,
      centralCastleX: 70,
      centralCastleZ: 76,
      centralWallExtent: 30,
      centralInteriorLimit: 25,
      castleRotationCosine: 1,
      castleRotationSine: 0,
      groundLockedY: 11,
      castleTarget: null,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.state.garrisonRouteVersion, 2);
  assert.equal(update.routeIndex, 1);
  assert.equal(update.groundY, 11);
  assert.ok(update.x >= 98.5 && update.x <= 101.5);
});

test("offscreen worker advances non-visual NPC timers", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    hunger: 50,
    taskTimer: 0.2,
    thinkTimer: 0.1,
    gatePullTimer: 0.1,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert(message.updates[0].hunger < 50);
  assert.equal(message.updates[0].taskTimer, 0);
  assert.equal(message.updates[0].thinkTimer, 0);
  assert.equal(message.updates[0].gatePullTimer, 0);
});

test("offscreen eating NPC remains locked to its fire seat", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: -25,
    z: -22,
    goalX: 35,
    goalZ: 40,
    aiState: "soldier-eat",
    taskPhase: "act",
    hunger: 50,
    fireSeatIndex: 2,
    fireSeatX: -18,
    fireSeatZ: -23,
    fireSeatHeading: 1.25,
    route: [{ x: 35, z: 40 }],
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.x, -18);
  assert.equal(update.z, -23);
  assert.equal(update.heading, 1.25);
  assert.equal(update.moving, false);
  assert.equal(update.aiState, "soldier-eat");
});

test("offscreen combat interrupts eating and resumes combat from a walkable position", () => {
  const worker = createWorkerHarness();
  const enemy = {
    index: 2,
    alive: true,
    role: "bandit",
    faction: "bandit",
    weaponType: 0,
    x: 4,
    z: 0,
    groundY: 0,
  };
  worker.dispatch(createSimulation({
    role: "soldier",
    profession: "soldier",
    isCentralDefender: true,
    x: 0,
    z: 0,
    groundY: 0,
    aiState: "soldier-eat",
    taskPhase: "act",
    taskTimer: 4,
    fireSeatIndex: 2,
    fireSeatX: 0,
    fireSeatZ: 0,
    fireSeatHeading: 0,
    hunger: 50,
    combatActive: true,
    combatTarget: enemy,
    targetIndex: enemy.index,
    retaliationTargetIndex: enemy.index,
    retaliationTimer: 3,
    route: [],
    stationaryAtGoal: true,
  }));
  syncTypedCombatants(worker, [enemy]);

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.aiState, "engage");
  assert.equal(update.state.fireSeatIndex, -1);
  assert.ok(Math.hypot(update.x, update.z) > 0);
  assert.ok(message.actions.some((action) =>
    action.worldAction?.type === "release-fire-seat" &&
    action.worldAction.leaveInPlace === true));
});

test("offscreen meal completion finds a nearby walkable exit before releasing the seat", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "soldier",
    profession: "soldier",
    isCentralDefender: true,
    x: -18,
    z: -23,
    groundY: 0,
    aiState: "soldier-eat",
    taskPhase: "act",
    hunger: 99.5,
    fireSeatIndex: 2,
    fireSeatX: -18,
    fireSeatZ: -23,
    fireSeatHeading: 1.25,
    route: [],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  const distance = Math.hypot(update.x + 18, update.z + 23);
  assert.ok(distance > 0 && distance <= Math.max(...NPC_STUCK_FAILSAFE_RADII));
  assert.equal(update.aiState, "solo-patrol");
  assert.deepEqual([update.goalX, update.goalZ], [update.x, update.z]);
  assert.equal(update.groundY, 0);
  assert.equal(update.state.fireSeatIndex, -1);
  assert.equal(message.actions[0].worldAction.type, "release-fire-seat");
  assert.equal(message.actions[0].worldAction.leaveInPlace, true);
});

test("offscreen gate alert moves an eating soldier off the seat before guard duty", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "soldier",
    profession: "soldier",
    isCentralDefender: true,
    x: 0,
    z: 0,
    groundY: 0,
    aiState: "soldier-eat",
    taskPhase: "act",
    hunger: 50,
    fireSeatIndex: 2,
    fireSeatX: 0,
    fireSeatZ: 0,
    fireSeatHeading: 0,
    gateGuardX: 0,
    gateGuardZ: -20,
    gateUnderAttack: false,
    route: [],
    stationaryAtGoal: true,
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      isCentralDefender: true,
      gateUnderAttack: true,
      gateGuardX: 0,
      gateGuardZ: -20,
    }],
  });
  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.aiState, "move-to-gate-guard");
  assert.ok(Math.hypot(update.x, update.z) > 0);
  assert.equal(update.state.taskPhase, "travel");
  assert.ok(message.actions.some((action) =>
    action.worldAction?.type === "release-fire-seat" &&
    action.worldAction?.seatIndex === 2 &&
    action.worldAction?.leaveInPlace === true));
});

test("offscreen gate duty emits a world action without main-thread AI", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    aiState: "close-gate",
    targetCastleId: null,
    occupationGarrison: true,
    castleTarget: { x: 0, z: 0, attackRadius: 0 },
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: true,
    gatePullTimer: 0,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions.length, 1);
  assert.equal(message.actions[0].worldAction.type, "close-gate");
});

test("offscreen artisan preserves repair route across world sync and reports repair time", () => {
  for (const type of ["sync-states", "sync"]) {
    const worker = createWorkerHarness();
    const target = { x: 0, z: 0, attackRadius: 0 };
    worker.dispatch(createSimulation({
      x: 4, z: 0, role: "civilian", profession: "artisan",
      aiState: "repair-gate", taskPhase: "travel",
      gateRepairTaskId: 7,
      targetCastleId: null, castleTarget: target, route: [],
    }));
    worker.tick();
    const simulation = worker.getSimulationState(1);
    const route = simulation.path;
    assert.ok(route.length > 0);
    const state = {
      index: 1, gateDutyState: "repair-gate", gateRepairTaskId: 7, castleTarget: target,
    };
    worker.dispatch({ type, states: [state] });
    assert.equal(simulation.path, route);
    let message;
    for (let i = 0; i < 10; i += 1) {
      worker.dispatch({ type, states: [state] });
      message = worker.tick().find((entry) => entry.type === "updates");
      if (message.actions.length) break;
    }
    assert.equal(message.actions[0].worldAction.type, "repair-gate");
    assert.equal(message.actions[0].worldAction.repairTaskId, 7);
    assert.equal(message.actions[0].worldAction.repairSeconds, 0.5);
    assert.equal(message.updates[0].taskPhase, "act");
    worker.dispatch({ type, states: [state] });
    message = worker.tick().find((entry) => entry.type === "updates");
    assert.equal(message.actions[0].worldAction.repairSeconds, 0.5);
    worker.dispatch({
      type, states: [{ index: 1, gateDutyState: null, castleTarget: null }],
    });
    message = worker.tick().find((entry) => entry.type === "updates");
    assert.ok(!message.actions.some((action) => action.worldAction?.type === "repair-gate"));
    worker.dispatch({ type: "wake", index: 1 });
    const snapshot = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.notEqual(snapshot.state.aiState, "repair-gate");
  }
});

test("offscreen central expedition joins gate defense before resuming its route", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    index: 7,
    x: 0,
    z: 5,
    faction: "lord",
    role: "soldier",
    weaponType: 0,
    sourceCastleId: "central",
    departingSource: true,
    expeditionSourceGateOpen: false,
    gateUnderAttack: true,
    gateGuardX: -6,
    gateGuardZ: -22,
    targetCastleId: "sun-dune-fort",
    occupationGarrison: false,
    castleTarget: { x: 0, z: -22, attackRadius: 0 },
    goalX: 620,
    goalZ: 620,
    route: [],
  }));

  const defending = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(defending.aiState, "move-to-gate-guard");
  assert.equal(defending.goalX, -6);
  assert.equal(defending.goalZ, -22);
  assert.ok(defending.moving);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 7,
      gateUnderAttack: false,
      expeditionSourceGateOpen: false,
    }],
  });
  const waiting = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(waiting.aiState, "gate-guard");
  assert.equal(waiting.state.targetCastleId, "sun-dune-fort");

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 7,
      gateUnderAttack: false,
      expeditionSourceGateOpen: true,
    }],
  });
  worker.tick();
  const resumed = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.notEqual(resumed.aiState, "gate-guard");
  assert.equal(resumed.state.targetCastleId, "sun-dune-fort");
});

test("offscreen central expeditions use the gate door boundary when it closes", () => {
  for (const [z, expectedGoalZ] of [
    [-29.9, -20],
    [-30.1, -40],
  ]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      x: 0, z, sourceCastleId: "central", factionExpedition: true,
      departingSource: true, expeditionSourceGateOpen: true,
      centralGateDoorZ: -30, gateUnderAttack: false,
      gateGuardX: 0, gateGuardZ: -20, targetCastleId: "outer",
      castleTarget: { x: 0, z: -40, attackRadius: 0, entryTarget: true },
      route: [], aiState: "depart-castle",
    }));
    worker.dispatch({
      type: "sync-states",
      states: [{ index: 1, expeditionSourceGateOpen: false, gateUnderAttack: true }],
    });
    const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
    if (z > -30) assert.equal(update.aiState, "move-to-gate-guard");
    else assert.notEqual(update.aiState, "move-to-gate-guard");
    assert.equal(update.goalZ, expectedGoalZ, String(z));
    assert.ok(z > -30 ? update.z > z : update.z < z, String(z));
    worker.dispatch({ type: "wake", index: 1 });
    const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
    assert.equal(wake.state.aiState, update.aiState, String(z));
  }
});

test("offscreen guard-bound expeditions hand off combat with visible enemies", () => {
  for (const sourceCastleId of ["central", "outer"]) {
    for (const weaponType of [0, 2]) {
      const worker = createWorkerHarness();
      worker.dispatch(createSimulation({
        factionExpedition: true, sourceCastleId, departingSource: true,
        expeditionSourceGateOpen: false, gateUnderAttack: true,
        insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
        gateGuardX: 2, gateGuardZ: 0, targetCastleId: "other",
        castleTarget: { x: 80, z: 0, attackRadius: 0 },
        aiState: "move-to-gate-guard", weaponType, route: [],
      }));
      worker.dispatch({
        type: "sync-combatants", replace: true, final: true,
        combatants: [{
          index: 2, x: 0, z: 3, groundY: 0, alive: true,
          faction: "enemy", weaponType: 0, targetCastleId: "another",
          insideCentralCastle: true,
          insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
        }],
      });
      const engaging = worker.tick().find((entry) => entry.type === "updates").updates[0];
      assert.equal(engaging.aiState, "engage", `${sourceCastleId}/${weaponType}`);
      assert.equal(engaging.state.targetIndex, 2, `${sourceCastleId}/${weaponType}`);
      worker.dispatch({ type: "wake", index: 1 });
      const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
      assert.equal(wake.state.targetIndex, 2, `${sourceCastleId}/${weaponType}`);
      assert.equal(wake.state.aiState, "engage", `${sourceCastleId}/${weaponType}`);
    }
  }
});

test("offscreen guard-bound expeditions resume duty after the enemy disappears", () => {
  for (const sourceCastleId of ["central", "outer"]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      factionExpedition: true, sourceCastleId, departingSource: true,
      expeditionSourceGateOpen: false, gateUnderAttack: true,
      insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
      gateGuardX: 2, gateGuardZ: 0, targetCastleId: "other",
      castleTarget: { x: 80, z: 0, attackRadius: 0 },
      aiState: "move-to-gate-guard", route: [],
    }));
    worker.dispatch({
      type: "sync-combatants", replace: true, final: true,
      combatants: [{
        index: 2, x: 0, z: 3, groundY: 0, alive: true,
        faction: "enemy", weaponType: 0, targetCastleId: "another",
        insideCentralCastle: true,
        insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
      }],
    });
    worker.tick();
    worker.dispatch({ type: "sync-combatants", replace: true, final: true, combatants: [] });
    const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
    assert.equal(update.state.targetIndex, -1, sourceCastleId);
    assert.ok(["move-to-gate-guard", "gate-guard"].includes(update.aiState), sourceCastleId);
  }
});

test("offscreen guard-bound soldiers do not detect enemies through obstacles", () => {
  for (const sourceCastleId of ["central", "outer"]) {
    const worker = createWorkerHarness();
    const simulation = createSimulation({
      factionExpedition: true, sourceCastleId, departingSource: true,
      expeditionSourceGateOpen: false, gateUnderAttack: true,
      insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
      gateGuardX: 2, gateGuardZ: 0, targetCastleId: "other",
      castleTarget: { x: 80, z: 0, attackRadius: 0 },
      aiState: "move-to-gate-guard", route: [],
    });
    simulation.navigation.lineOfSightBoxes = [
      { minX: -1, maxX: 1, minY: 0, maxY: 3, minZ: 1, maxZ: 2 },
    ];
    worker.dispatch(simulation);
    worker.dispatch({
      type: "sync-combatants", replace: true, final: true,
      combatants: [{
        index: 2, x: 0, z: 3, groundY: 0, alive: true,
        faction: "enemy", weaponType: 0, targetCastleId: "another",
        insideCentralCastle: true,
        insideOutlyingCastleIds: sourceCastleId === "outer" ? ["outer"] : [],
      }],
    });
    const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
    assert.equal(update.state.targetIndex, -1, sourceCastleId);
    assert.notEqual(update.aiState, "engage", sourceCastleId);
  }
});

test("offscreen guard-bound central garrison keeps its combat target", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    occupationGarrison: true, isCentralDefender: true, gateUnderAttack: true,
    gateGuardX: 2, gateGuardZ: 0, targetCastleId: null,
    aiState: "move-to-gate-guard", route: [],
  }));
  worker.dispatch({
    type: "sync-combatants", replace: true, final: true,
    combatants: [{
      index: 2, x: 0, z: 3, groundY: 0, alive: true,
      faction: "enemy", weaponType: 0, insideCentralCastle: true,
    }],
  });
  const update = worker.tick().find((entry) => entry.type === "updates").updates[0];
  assert.equal(update.aiState, "engage");
  assert.equal(update.state.targetIndex, 2);
});

test("offscreen handoff drops patrol state before close-gate duty", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    aiState: "close-gate",
    targetCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    gateUnderAttack: true,
    castleTarget: { x: 0, z: 0, attackRadius: 0 },
    goalX: 0,
    goalZ: 0,
    route: [{ x: 20, z: 20 }, { x: 30, z: 30 }],
    loopRoute: true,
    pauseRemaining: 8,
    stationaryAtGoal: false,
    gatePullTimer: 0,
  }));

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].aiState, "close-gate");
  assert.equal(message.updates[0].pauseRemaining, 0);
  assert.equal(message.actions[0].worldAction.type, "close-gate");
});

test("offscreen close-gate duty is not replaced by combat detection", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 0,
    z: -20,
    aiState: "close-gate",
    targetCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    gateUnderAttack: true,
    castleTarget: { x: 0, z: 0, attackRadius: 0 },
    goalX: 0,
    goalZ: 0,
    route: [],
    stationaryAtGoal: false,
    gatePullTimer: 0,
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    combatants: [{
      index: 2,
      x: 0,
      z: -15,
      groundY: 0,
      alive: true,
      faction: "bandit",
      weaponType: 0,
      enteredCity: false,
      isCentralAttacker: true,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].aiState, "close-gate");
  assert.equal(message.actions.length, 0);
  assert.equal(message.updates[0].moving, true);
});

test("offscreen ground defender accepts a reassigned gate duty", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    aiState: "solo-patrol",
    targetCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    gateUnderAttack: true,
    castleTarget: { x: 0, z: 0, attackRadius: 0 },
    goalX: 0,
    goalZ: 0,
    route: [{ x: 20, z: 20 }],
    stationaryAtGoal: false,
    gatePullTimer: 0,
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      gateDutyState: "close-gate",
      enteredCity: true,
      targetCastleId: null,
      occupationGarrison: true,
      castleTarget: { x: 0, z: 0, attackRadius: 0 },
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].aiState, "close-gate");
  assert.equal(message.actions[0].worldAction.type, "close-gate");
});

test("offscreen central defender reacts when gate attack starts", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    aiState: "solo-patrol",
    targetCastleId: null,
    occupationGarrison: true,
    isCentralDefender: true,
    gateUnderAttack: false,
    gateGuardX: 0,
    gateGuardZ: -20,
    weaponType: 0,
    x: 12,
    z: 12,
    goalX: 18,
    goalZ: 18,
    route: [{ x: 18, z: 18 }],
  }));
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      isCentralDefender: true,
      gateUnderAttack: true,
      gateGuardX: 0,
      gateGuardZ: -20,
    }],
  });

  const message = worker.tick().find((entry) => entry.type === "updates");
  const update = message.updates[0];
  assert.equal(update.aiState, "move-to-gate-guard");
  assert.equal(update.goalX, 0);
  assert.equal(update.goalZ, -20);
  assert.equal(update.state.pauseRemaining, 0);
  assert.equal(update.moving, true);
});

test("ground ranged NPC advances after three seconds without firing", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9,
    x: 0,
    z: 4,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    visibilityRange: 40,
    rangedVisionRange: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: false,
    isDepartingCentralExpedition: false,
    onCentralWall: false,
  };
  worker.dispatch(createSimulation({
    index: 1,
    weaponType: 2,
    rangedVisionRange: 40,
    actionCooldown: 100,
    aiState: "engage",
    combatActive: true,
    targetIndex: target.index,
    combatTarget: target,
    goalX: 20,
    goalZ: 0,
    route: [{ x: 20, z: 0 }],
  }));
  syncTypedCombatants(worker, [target]);

  let update;
  for (let tick = 0; tick < 7; tick += 1) {
    update = worker.tick()
      .find((entry) => entry.type === "updates")
      .updates[0];
  }

  assert.equal(update.state.rangedAdvanceTargetIndex, target.index);
  assert.ok(update.state.rangedAdvanceTimer > 0);
  assert.ok(update.z > 0);
});

test("offscreen ranged aim stall survives changes between living targets", () => {
  const worker = createWorkerHarness();
  const targets = [
    { index: 9, x: 0, z: 10, groundY: 0, faction: "enemy", alive: true, weaponType: 0 },
    { index: 10, x: 0, z: 11, groundY: 0, faction: "enemy", alive: true, weaponType: 0 },
  ];
  worker.dispatch(createSimulation({
    weaponType: 2, rangedVisionRange: 40, actionCooldown: 100,
    aiState: "engage", combatActive: true,
    targetIndex: targets[0].index, combatTarget: targets[0],
  }));
  for (let tick = 0; tick < 6; tick += 1) {
    targets[0].z = tick % 2 === 0 ? 10 : 11;
    targets[1].z = tick % 2 === 0 ? 11 : 10;
    syncTypedCombatants(worker, targets);
    worker.tick();
  }
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.rangedAdvanceTargetIndex, 10);
  assert.ok(simulation.rangedAdvanceTimer > 0);
});

test("offscreen ground archers recover from stationary aim outside attack range", () => {
  const worker = createWorkerHarness();
  const target = { index: 9, x: 0, z: 50 };
  const simulation = {
    x: 0, z: 0, weaponType: 2, moving: false, wallPatrolMode: false,
    rangedAimStallTimer: 0, rangedAimStallTargetIndex: -1,
    targetCastleId: "central", castleTarget: { x: 20, z: 0 },
  };
  for (let tick = 0; tick < 5; tick += 1) {
    assert.equal(worker.updateRangedAimStall(simulation, target, 0.5), false);
  }
  assert.equal(worker.updateRangedAimStall(simulation, target, 0.5), true);
  assert.equal(simulation.rangedAdvanceTargetIndex, target.index);
  assert.equal(simulation.rangedAdvanceTimer, 3);
  assert.equal(simulation.goalX, 20);
});

test("ranged aim-stall progress survives Worker wake and sleep handoff", () => {
  const worker = createWorkerHarness();
  const target = { index: 9, x: 0, z: 10, groundY: 0, faction: "enemy", alive: true, weaponType: 0 };
  const initial = createSimulation({
    weaponType: 2, rangedVisionRange: 40, actionCooldown: 100,
    aiState: "engage", combatActive: true, targetIndex: target.index,
    combatTarget: target,
    state: { rangedAimStallTimer: 2, rangedAimStallTargetIndex: target.index },
  });
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.rangedAimStallTimer, 2.5);
  worker.dispatch({ ...initial, state: wake.state, x: wake.x, z: wake.z });
  worker.tick();
  assert.equal(worker.getSimulationState(1).rangedAdvanceTargetIndex, target.index);
});

test("offscreen rejected ranged actions do not reset the aim-stall recovery", () => {
  const worker = createWorkerHarness();
  const target = { index: 9, x: 0, z: 10, groundY: 0, faction: "enemy", alive: true, weaponType: 0 };
  worker.dispatch(createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
  }));
  syncTypedCombatants(worker, [target]);
  let actionCount = 0;
  for (let tick = 0; tick < 12; tick += 1) {
    const update = worker.tick().find((entry) => entry.type === "updates");
    actionCount += update.actions.filter((action) => action.targetIndex === target.index).length;
    if (worker.getSimulationState(1).rangedAdvanceTargetIndex === target.index) break;
  }
  assert.ok(actionCount >= 2);
  assert.equal(worker.getSimulationState(1).rangedAdvanceTargetIndex, target.index);
});

test("offscreen confirmed shots reset the aim-stall timer without accepting stale confirmations", () => {
  const worker = createWorkerHarness();
  const target = { index: 9, x: 0, z: 10, groundY: 0, faction: "enemy", alive: true, weaponType: 0 };
  const initial = createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { rangedAimStallTimer: 2, rangedAimStallTargetIndex: target.index },
  });
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  const action = worker.tick().find((entry) => entry.type === "updates").actions[0];
  assert.ok(Number.isSafeInteger(action.rangedShotId));
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 2);
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const actionStart = mainSource.indexOf(
    "      if (\n        !attacker ||\n        !target ||",
    mainSource.indexOf("for (const action of event.data.actions"),
  );
  const actionEnd = mainSource.indexOf("\n    }\n    for (const hit of structureHits.values())", actionStart);
  const confirmationStart = mainSource.indexOf("function confirmOffscreenRangedShot(");
  const confirmationEnd = mainSource.indexOf("\nconst npcPathLineMaterials", confirmationStart);
  assert.ok(actionStart >= 0 && actionEnd > actionStart && confirmationEnd > confirmationStart);
  const context = {
    action, attacker: { x: 0, z: 0, groundY: 0, alive: true, renderActive: false },
    target, npcOffscreenWorker: { postMessage: (message) => worker.dispatch(message) },
    getNomadRiderHeightOffset, isNomadProjectileSnapshotCurrent,
    areArmedEnemies: () => true, hasRangedLineOfSight: () => context.clear,
    hasClearProjectileTrajectory: () => true, getDynamicGateLineOfSightBoxes: () => [],
    getNPCAttackRange: () => 40, getNPCProjectileAim: () => ({}),
    getNPCAttackDamage: () => 1, resolveCombatHit() {},
    thirdPersonTestMode: false, godMapViewActive: false, gameOver: false,
    actionGateLineOfSightBoxes: null, clear: false,
  };
  const consume = `${mainSource.slice(confirmationStart, confirmationEnd)}
    function consumeAction() { for (const unused of [1]) { ${mainSource.slice(actionStart, actionEnd)} } }
    consumeAction();`;
  runInNewContext(consume, context);
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 2);
  context.clear = true;
  context.attacker.nomadBandit = true;
  context.attacker.mount = { revision: 1 };
  action.actorMountRevision = 0;
  runInNewContext(consume, context);
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 2);
  context.attacker.mount.revision = 0;
  target.nomadBandit = true;
  target.mount = { revision: 1 };
  action.targetMountRevision = 0;
  runInNewContext(consume, context);
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 2);
  target.mount.revision = 0;
  runInNewContext(consume, context);
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 0);
  worker.dispatch({ type: "wake", index: 1 });
  worker.tick();
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.dispatch({ type: "ranged-shot-accepted", index: 1, shotId: action.rangedShotId });
  assert.equal(worker.getSimulationState(1).rangedAimStallTimer, 2);
});

test("main-thread offscreen shot validation ignores gate intersections at the endpoints", () => {
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const actionStart = mainSource.indexOf(
    "      if (\n        !attacker ||\n        !target ||",
    mainSource.indexOf("for (const action of event.data.actions"),
  );
  const actionEnd = mainSource.indexOf("\n    }\n    for (const hit of structureHits.values())", actionStart);
  const intersectionStart = mainSource.indexOf("function getLineBoxIntersection(");
  const intersectionEnd = mainSource.indexOf("function lineIntersectsXZGateRect(", intersectionStart);
  assert.ok(actionStart >= 0 && actionEnd > actionStart && intersectionStart >= 0 && intersectionEnd > intersectionStart);
  for (const [castleId, minZ, maxZ, expected] of [
    ["outer", -1, 1, true], ["outer", 9.99, 10.1, true],
    ["outer", 4, 6, false], ["central", -1, 1, false],
  ]) {
    let hits = 0;
    const context = {
      action: { projectile: {}, lowFrequencyRangedDefenderShot: false },
      attacker: { x: 0, z: 0, groundY: 0, alive: true, renderActive: false },
      target: { x: 0, z: 10, groundY: 7, alive: true, homeCastleId: "outer", garrisonLevel: "wall" },
      getNomadRiderHeightOffset, isNomadProjectileSnapshotCurrent,
      areArmedEnemies: () => true, hasRangedLineOfSight: () => true,
      hasClearProjectileTrajectory: () => true, isOutlyingWallGarrison: (npc) => npc.garrisonLevel === "wall",
      getDynamicGateLineOfSightBoxes: () => [{ castleId, minX: -1, maxX: 1, minY: 0, maxY: 10, minZ, maxZ }],
      getNPCAttackRange: () => 40, getNPCProjectileAim: () => ({}),
      getNPCAttackDamage: () => 1, resolveCombatHit: () => { hits += 1; },
      confirmOffscreenRangedShot() {}, thirdPersonTestMode: false,
      godMapViewActive: false, gameOver: false, actionGateLineOfSightBoxes: null,
    };
    runInNewContext(`${mainSource.slice(intersectionStart, intersectionEnd)}
      function consume() { for (const unused of [1]) { ${mainSource.slice(actionStart, actionEnd)} } }
      consume();`, context);
    assert.equal(hits > 0, expected, `gate ${castleId} ${minZ}..${maxZ}`);
  }
});

test("blocked ground ranged attacker resumes its castle goal after one second and reacquires", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9,
    x: 0,
    z: 10,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
  };
  const initial = createSimulation({
    weaponType: 2,
    rangedVisionRange: 40,
    targetCastleId: "enemy-fort",
    castleTarget: { x: 30, z: 0, attackRadius: 1 },
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    aiState: "engage",
    goalX: 30,
    goalZ: 0,
    dynamicLineOfSightBoxes: [{
      minX: -100,
      maxX: 100,
      minY: 0,
      maxY: 4,
      minZ: 4,
      maxZ: 6,
    }],
  });
  initial.navigation.boxes.push(initial.dynamicLineOfSightBoxes[0]);
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  let state = worker.getSimulationState(1);
  assert.equal(state.rangedBlockedTimer, 0.5);
  assert.equal(state.rangedAdvanceUntilClear, false);
  worker.tick();
  state = worker.getSimulationState(1);
  assert.equal(state.rangedAdvanceTargetIndex, target.index);
  assert.equal(state.rangedAdvanceUntilClear, true);
  assert.equal(state.goalX, 30);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, dynamicLineOfSightBoxes: [] }],
  });
  const update = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(update.actions[0].targetIndex, target.index);
  assert.equal(state.rangedAdvanceUntilClear, false);
});

test("normal ranged cooldown does not trigger the one-second blocked-shot recovery", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9,
    x: 0,
    z: 10,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
  };
  worker.dispatch(createSimulation({
    weaponType: 2,
    rangedVisionRange: 40,
    targetCastleId: "enemy-fort",
    castleTarget: { x: 30, z: 0, attackRadius: 1 },
    actionCooldown: 1.8,
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    aiState: "engage",
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.rangedBlockedTimer, 0);
  assert.equal(simulation.rangedAdvanceUntilClear, false);
  assert.equal(simulation.targetIndex, target.index);
  worker.tick();
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.actions[0].targetIndex, target.index);
});

test("blocked defender keeps its previous route despite repeated forced target selection", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9,
    x: 0,
    z: 10,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    targetCastleId: "central",
    insideCentralCastle: false,
  };
  const initial = createSimulation({
    weaponType: 2,
    rangedVisionRange: 40,
    isCentralDefender: true,
    centralGateDestroyed: true,
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    aiState: "engage",
    rangedResumeGoalX: 20,
    rangedResumeGoalZ: 0,
    rangedResumeAiState: "solo-patrol",
    route: [],
    dynamicLineOfSightBoxes: [{
      minX: -100,
      maxX: 100,
      minY: 0,
      maxY: 4,
      minZ: 4,
      maxZ: 6,
    }],
  });
  initial.navigation.boxes.push(initial.dynamicLineOfSightBoxes[0]);
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.rangedAdvanceUntilClear, true);
  worker.tick();
  assert.equal(simulation.goalX, 20);
  assert.equal(simulation.goalZ, 0);
  assert.ok(simulation.x > 0);
});

test("blocked-shot timer survives Worker wake and the next sleep handoff", () => {
  const target = {
    index: 9,
    x: 0,
    z: 10,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
  };
  const blockedBox = {
    minX: -100, maxX: 100, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
  };
  const initial = createSimulation({
    weaponType: 2,
    rangedVisionRange: 40,
    targetCastleId: "enemy-fort",
    castleTarget: { x: 30, z: 0, attackRadius: 1 },
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    aiState: "engage",
    dynamicLineOfSightBoxes: [blockedBox],
    rangedResumeGoalX: 30,
    rangedResumeGoalZ: 0,
  });
  initial.navigation.boxes.push(blockedBox);
  const first = createWorkerHarness();
  first.dispatch(initial);
  syncTypedCombatants(first, [target]);
  first.tick();
  first.dispatch({ type: "wake", index: 1 });
  const snapshot = first.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.rangedBlockedTimer, 0.5);

  const second = createWorkerHarness();
  second.dispatch({ ...initial, state: snapshot.state });
  syncTypedCombatants(second, [target]);
  second.tick();
  const simulation = second.getSimulationState(1);
  assert.equal(simulation.rangedAdvanceUntilClear, true);
  assert.equal(simulation.rangedAdvanceTargetIndex, target.index);
  assert.equal(simulation.goalX, 30);
});

test("offscreen mounted nomad archer retreats and completes it after handoff", () => {
  const target = {
    index: 9, x: 0, z: 6, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const initial = createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { nomadBandit: true, mount: createNomadMountState() },
  });
  const first = createWorkerHarness();
  first.dispatch(initial);
  syncTypedCombatants(first, [target]);
  first.tick();
  const moving = first.getSimulationState(1);
  assert.equal(moving.nomadRetreatActive, true);
  assert.ok(Math.hypot(moving.x - target.x, moving.z - target.z) > 6);
  assert.equal(moving.weaponType, 3);
  first.dispatch({ type: "wake", index: 1 });
  const snapshot = first.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.nomadRetreatActive, true);
  assert.equal(snapshot.state.rangedFiringTargetIndex, target.index);
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = mainSource.indexOf("function applyNPCOffscreenState(");
  const applyState = mainSource.slice(start, mainSource.indexOf("function ", start + 10));
  const mainNPC = { alive: true, nomadBandit: true, mount: createNomadMountState() };
  runInNewContext(`${applyState}\napplyNPCOffscreenState(npc, state);`, {
    npc: mainNPC, state: snapshot.state,
    applyNomadMountWorkerState: () => {},
  });
  assert.equal(mainNPC.nomadRetreatActive, true);
  assert.equal(mainNPC.nomadRetreatRetry, snapshot.state.nomadRetreatRetry);
  const second = createWorkerHarness();
  second.dispatch({ ...initial, x: snapshot.x, z: snapshot.z, state: mainNPC });
  syncTypedCombatants(second, [target]);
  const previousDistance = Math.hypot(snapshot.x - target.x, snapshot.z - target.z);
  second.tick();
  const resumed = second.getSimulationState(1);
  assert.ok(Math.hypot(resumed.x - target.x, resumed.z - target.z) >= previousDistance);
  assert.equal(resumed.nomadRetreatActive, false);
  assert.equal(resumed.weaponType, 3);
  let action;
  for (let tick = 0; tick < 5 && !action; tick += 1) {
    const update = second.tick().find((message) => message.type === "updates");
    action = update.actions.find((entry) => entry.targetIndex === target.index);
  }
  assert.ok(action);
});

test("worker continues a visible nomad archer's unfinished retreat", () => {
  const target = {
    index: 9, x: 0, z: 6, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      nomadRetreatActive: true, nomadRetreatRetry: 1,
      rangedFiringActive: true, rangedFiringTargetIndex: target.index,
      rangedFiringX: 0, rangedFiringZ: -12, rangedFiringElapsed: 0.2,
    },
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  const resumed = worker.getSimulationState(1);
  assert.ok(resumed.z < 0);
  assert.equal(resumed.nomadRetreatActive, true);
  assert.equal(resumed.rangedFiringTargetIndex, target.index);
});

test("offscreen mounted nomad fires while its retreat continues", () => {
  const target = {
    index: 9, x: 0, z: 6, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      nomadRetreatActive: true, nomadRetreatRetry: 1,
      rangedFiringActive: true, rangedFiringTargetIndex: target.index,
      rangedFiringX: 0, rangedFiringZ: -12, rangedFiringElapsed: 0.2,
    },
  }));
  syncTypedCombatants(worker, [target]);
  const messages = worker.tick();
  const resumed = worker.getSimulationState(1);
  const update = messages.find((message) => message.type === "updates");
  assert.ok(resumed.z < 0);
  assert.equal(resumed.moving, true);
  assert.ok(update.actions.some((action) => action.targetIndex === target.index && action.projectile));
});

test("offscreen mounted nomad continues moving while firing repeatedly in pursuit", () => {
  const target = {
    index: 9, x: 30, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { nomadBandit: true, mount: createNomadMountState() },
  }));
  let shots = 0;
  for (let tick = 0; tick < 5; tick += 1) {
    syncTypedCombatants(worker, [target]);
    const update = worker.tick().find((message) => message.type === "updates");
    const simulation = worker.getSimulationState(1);
    assert.equal(simulation.moving, true);
    shots += update.actions.filter((action) => action.targetIndex === target.index && action.projectile).length;
    target.x += 5;
  }
  assert.equal(shots, 2);
});

test("offscreen mounted archer circles and fires, retaining orbit on handoff", () => {
  const target = {
    index: 9, x: 0, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const initial = createSimulation({
    x: 12, z: 0, role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { nomadBandit: true, mount: createNomadMountState() },
  });
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  let angularTravel = 0;
  let shots = 0;
  for (let tick = 0; tick < 32; tick += 1) {
    const current = worker.getSimulationState(1);
    const previousAngle = Math.atan2(current.z, current.x);
    syncTypedCombatants(worker, [target]);
    const update = worker.tick().find((message) => message.type === "updates");
    const next = worker.getSimulationState(1);
    const angleDelta = Math.atan2(next.z, next.x) - previousAngle;
    angularTravel += Math.atan2(Math.sin(angleDelta), Math.cos(angleDelta));
    const fired = update.actions.filter((action) => action.targetIndex === target.index && action.projectile);
    if (fired.length) assert.equal(next.moving, true);
    shots += fired.length;
  }
  assert.ok(Math.abs(angularTravel) > 2 * Math.PI);
  assert.ok(shots >= 4);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.nomadOrbitActive, true);
  assert.equal(snapshot.state.nomadOrbitTargetIndex, target.index);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: snapshot.x, z: snapshot.z, state: snapshot.state });
  syncTypedCombatants(resumed, [target]);
  resumed.tick();
  const simulation = resumed.getSimulationState(1);
  assert.equal(simulation.nomadOrbitSide, snapshot.state.nomadOrbitSide);
  assert.equal(simulation.moving, true);
});

test("offscreen mounted archer waits without firing when blocked and resumes after clearance", () => {
  const target = {
    index: 9, x: 0, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const initial = createSimulation({
    x: 12, z: 0, role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { nomadBandit: true, mount: createNomadMountState() },
  });
  initial.navigation.boxes.push({
    sceneObjectId: "orbit-blocker", minX: -20, maxX: 20,
    minY: 0, maxY: 4, minZ: -20, maxZ: 20,
  });
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  for (let tick = 0; tick < 7; tick += 1) {
    syncTypedCombatants(worker, [target]);
    const update = worker.tick().find((message) => message.type === "updates");
    assert.equal(worker.getSimulationState(1).moving, false);
    assert.equal(update.actions.length, 0);
  }
  worker.dispatch({ type: "remove-scene-obstacle", id: "orbit-blocker" });
  let update;
  for (let tick = 0; tick < 3 && !worker.getSimulationState(1).moving; tick += 1) {
    syncTypedCombatants(worker, [target]);
    update = worker.tick().find((message) => message.type === "updates");
  }
  assert.equal(worker.getSimulationState(1).moving, true);
  assert.ok(update.actions.some((action) => action.targetIndex === target.index));
});

test("offscreen mounted nomad keeps pursuing and firing inside a besieged city", () => {
  const target = {
    index: 9, x: 30, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    targetCastleId: "central", enteredCity: true,
    state: { nomadBandit: true, mount: createNomadMountState() },
  }));
  syncTypedCombatants(worker, [target]);
  const update = worker.tick().find((message) => message.type === "updates");
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.moving, true);
  assert.ok(simulation.x > 0);
  assert.ok(update.actions.some((action) => action.targetIndex === target.index && action.projectile));
});

test("worker resolves an unfinished mounted shot once after visibility handoff", () => {
  const target = {
    index: 9, x: 25, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    actionCooldown: 1.5,
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      attackTimer: 0.4, attackResolved: false, attackTargetIndex: target.index,
    },
  }));
  syncTypedCombatants(worker, [target]);
  const first = worker.tick().find((message) => message.type === "updates");
  assert.equal(first.actions.filter((action) => action.targetIndex === target.index).length, 1);
  assert.equal(worker.getSimulationState(1).attackResolved, true);
  const second = worker.tick().find((message) => message.type === "updates");
  assert.equal(second.actions.length, 0);
  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.attackResolved, true);
});

test("worker cancels an unfinished mounted shot when its target is gone", () => {
  const target = {
    index: 9, x: 25, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    actionCooldown: 1.5,
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      attackTimer: 0.4, attackResolved: false, attackTargetIndex: target.index,
    },
  }));
  syncTypedCombatants(worker, []);
  const update = worker.tick().find((message) => message.type === "updates");
  assert.equal(update.actions.length, 0);
  assert.equal(worker.getSimulationState(1).attackResolved, true);
});

test("waking before an unfinished mounted shot preserves it for the main thread", () => {
  const target = {
    index: 9, x: 25, z: 0, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    actionCooldown: 1.5,
    state: {
      nomadBandit: true, mount: createNomadMountState(),
      attackTimer: 0.4, attackResolved: false, attackTargetIndex: target.index,
    },
  }));
  syncTypedCombatants(worker, [target]);
  worker.dispatch({ type: "wake", index: 1 });
  const messages = worker.tick();
  const wake = messages.find((message) => message.type === "wake-snapshot");
  assert.ok(Math.abs(wake.state.attackTimer - 0.4) < 1e-6);
  assert.equal(wake.state.attackResolved, false);
  assert.equal(wake.state.attackTargetIndex, target.index);
  assert.equal(messages.find((message) => message.type === "updates")?.actions.length ?? 0, 0);
});

test("blocked offscreen shooter finds an angle, survives handoff, and fires", () => {
  const target = {
    index: 9, x: 0, z: 10, groundY: 0,
    faction: "enemy", alive: true, weaponType: 0,
  };
  const initial = createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
    }],
  });
  const first = createWorkerHarness();
  first.dispatch(initial);
  syncTypedCombatants(first, [target]);
  first.tick();
  first.tick();
  assert.equal(first.getSimulationState(1).rangedFiringActive, true);
  first.dispatch({ type: "wake", index: 1 });
  const snapshot = first.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.rangedFiringActive, true);
  assert.equal(snapshot.state.rangedFiringTargetIndex, target.index);
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const applyState = mainSource.slice(
    mainSource.indexOf("function applyNPCOffscreenState("),
    mainSource.indexOf("function ", mainSource.indexOf("function applyNPCOffscreenState(") + 10),
  );
  const mainNPC = { alive: true };
  runInNewContext(`${applyState}\napplyNPCOffscreenState(npc, state);`, {
    npc: mainNPC, state: snapshot.state,
  });
  assert.equal(mainNPC.rangedFiringActive, true);
  assert.equal(mainNPC.rangedFiringTargetIndex, target.index);
  assert.equal(mainNPC.rangedFiringX, snapshot.state.rangedFiringX);
  assert.equal(mainNPC.rangedFiringZ, snapshot.state.rangedFiringZ);
  const second = createWorkerHarness();
  second.dispatch({ ...initial, x: snapshot.x, z: snapshot.z, state: mainNPC });
  syncTypedCombatants(second, [target]);
  let action;
  for (let tick = 0; tick < 10 && !action; tick += 1) {
    const update = second.tick().find((entry) => entry.type === "updates");
    action = update.actions.find((entry) => entry.targetIndex === target.index);
  }
  assert.ok(action);
  assert.notEqual(second.getSimulationState(1).x, 0);
});

test("blocked mounted nomad finds a firing angle and preserves it across handoff", () => {
  const target = {
    index: 9, x: 0, z: 15, groundY: 0,
    faction: "lord", role: "soldier", alive: true, weaponType: 0,
  };
  const initial = createSimulation({
    role: "bandit", faction: "nomad-bandit", weaponType: 3,
    primaryWeaponType: 3, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    state: { nomadBandit: true, mount: createNomadMountState() },
    dynamicLineOfSightBoxes: [{
      minX: -2, maxX: 2, minY: 0, maxY: 5, minZ: 5, maxZ: 8,
    }],
  });
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  const moving = worker.getSimulationState(1);
  assert.equal(moving.rangedFiringActive, true);
  assert.equal(moving.rangedFiringTargetIndex, target.index);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(snapshot.state.rangedFiringActive, true);
  const mainSource = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = mainSource.indexOf("function applyNPCOffscreenState(");
  const applyState = mainSource.slice(start, mainSource.indexOf("function ", start + 10));
  const mainNPC = { alive: true, mount: createNomadMountState() };
  runInNewContext(`${applyState}\napplyNPCOffscreenState(npc, state);`, {
    npc: mainNPC, state: snapshot.state, applyNomadMountWorkerState: () => {},
  });
  assert.equal(mainNPC.rangedFiringActive, true);
  assert.equal(mainNPC.rangedFiringTargetIndex, target.index);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: snapshot.x, z: snapshot.z, state: mainNPC });
  syncTypedCombatants(resumed, [target]);
  let action;
  for (let tick = 0; tick < 15 && !action; tick += 1) {
    const update = resumed.tick().find((message) => message.type === "updates");
    action = update.actions.find((entry) => entry.targetIndex === target.index);
  }
  assert.ok(action);
  assert.notEqual(resumed.getSimulationState(1).x, 0);
});

test("ground shooter retains an engaged target across a walkable height difference", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: 10, groundY: 1.2, faction: "enemy",
    alive: true, weaponType: 0, insideCentralCastle: true,
  };
  const initial = createSimulation({
    groundY: 0, weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    targetCastleId: "central", enteredCity: true, insideCentralCastle: true,
    state: {
      targetCastleId: "central", enteredCity: true,
      combatActive: true, targetIndex: target.index,
    },
    castleTarget: { x: 20, z: 20, attackRadius: 1 },
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
    }],
  });
  initial.navigation.terrain = {
    minX: -20, minZ: -20, spacing: 10, columns: 5, rows: 5,
    heights: new Float32Array([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      1.2, 1.2, 1.2, 1.2, 1.2, 2.4, 2.4, 2.4, 2.4, 2.4,
    ]),
    maxStepHeight: 0.35,
  };
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, target.index);
  worker.dispatch({
    type: "sync-states",
    states: [{ index: 1, targetCastleId: "central", enteredCity: true, weaponType: 2 }],
  });
  let action;
  for (let tick = 0; tick < 12 && !action; tick += 1) {
    const message = worker.tick().find((entry) => entry.type === "updates");
    action = message.actions.find((entry) => entry.targetIndex === target.index);
  }
  assert.ok(action);
  assert.notEqual(worker.getSimulationState(1).x, 0);
});

test("ground shooter finds a clear angle around a central tower in low frequency", () => {
  const target = {
    index: 9, x: -30, z: 25, groundY: 6.8, faction: "enemy",
    alive: true, weaponType: 0, insideCentralCastle: true, onCentralWall: true,
    garrisonLevel: "wall",
  };
  const initial = createSimulation({
    x: -44, z: 44, groundY: 0, weaponType: 2, rangedVisionRange: 60,
    combatActive: true, combatTarget: target, targetIndex: target.index,
    aiState: "engage", targetCastleId: "central",
  });
  initial.navigation.centralTowerLineOfSight = {
    positions: [{ x: -30, z: 30 }],
    outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale: 0.4,
  };
  initial.navigation.obstacles.push({ x: -30, z: 30, radius: 4 });
  assert.equal(lineHitsCentralTowers(
    initial.x, initial.groundY + 1.16, initial.z,
    target.x, target.groundY + 0.9, target.z,
    initial.navigation.centralTowerLineOfSight,
  ), true);
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  const first = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(first.actions.length, 0);
  worker.tick();
  assert.equal(worker.getSimulationState(1).rangedFiringActive, true);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.rangedFiringTargetIndex, target.index);
  const resumed = createWorkerHarness();
  resumed.dispatch({ ...initial, x: snapshot.x, z: snapshot.z, state: snapshot.state });
  syncTypedCombatants(resumed, [target]);
  let action;
  for (let tick = 0; tick < 15 && !action; tick += 1) {
    const update = resumed.tick().find((entry) => entry.type === "updates");
    action = update.actions.find((entry) => entry.targetIndex === target.index);
  }
  assert.ok(action);
  const shooter = resumed.getSimulationState(1);
  assert.notEqual(shooter.x, initial.x);
  assert.equal(lineHitsCentralTowers(
    shooter.x, shooter.groundY + 1.16, shooter.z,
    target.x, target.groundY + 0.9, target.z,
    initial.navigation.centralTowerLineOfSight,
  ), false);
});

test("ground shooter keeps its firing-position target when a closer enemy appears", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: 10, groundY: 0,
    faction: "enemy", alive: true, weaponType: 0,
  };
  worker.dispatch(createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
    }],
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  assert.equal(worker.getSimulationState(1).rangedFiringActive, true);
  syncTypedCombatants(worker, [
    target,
    { index: 10, x: 8, z: 0, groundY: 0, faction: "enemy", alive: true, weaponType: 0 },
  ]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.targetIndex, target.index);
  assert.equal(simulation.rangedFiringActive, true);
  assert.notEqual(simulation.x, 0);
});

test("offscreen castle wall archers switch from a blocked target to a clear enemy", () => {
  for (const homeCastleId of [null, "sun-dune-fort"]) {
    for (const weaponType of [2, 3]) {
      const castleId = homeCastleId ?? "central";
      const blocked = {
        index: 9, x: 0, z: 0, groundY: 0, faction: "enemy",
        alive: true, weaponType: 0, targetCastleId: castleId,
        insideCentralCastle: !homeCastleId,
        insideOutlyingCastleIds: homeCastleId ? [homeCastleId] : [],
      };
      const clear = { ...blocked, index: 10, x: 30, z: -8 };
      const initial = createSimulation({
        x: 0, z: -30, groundY: 8, groundLockedY: 8,
        goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
        wallPatrolMode: true, garrisonLevel: "wall",
        isCentralDefender: !homeCastleId, homeCastleId,
        occupationGarrison: Boolean(homeCastleId),
        insideOutlyingCastleIds: homeCastleId ? [homeCastleId] : [],
        centralWallExtent: 30, weaponType, primaryWeaponType: weaponType,
        rangedVisionRange: 50, visionRange: 50,
        combatTarget: blocked, targetIndex: blocked.index, aiState: "engage",
        state: {
          rangedFiringActive: true,
          rangedFiringTargetIndex: blocked.index,
          retaliationTargetIndex: blocked.index,
          retaliationTimer: 10,
        },
      });
      initial.navigation.lineOfSightBoxes = [{
        minX: -7, maxX: 7, minY: 0, maxY: 7, minZ: -23, maxZ: -13,
      }];
      const worker = createWorkerHarness();
      worker.dispatch(initial);
      syncTypedCombatants(worker, [blocked, clear]);
      const first = worker.tick().find((entry) => entry.type === "updates");
      assert.equal(worker.getSimulationState(1).targetIndex, clear.index);
      assert.ok(first.actions.some((action) => action.targetIndex === clear.index && action.projectile));
      assert.equal(worker.getSimulationState(1).rangedFiringActive, false);

      worker.dispatch({ type: "wake", index: 1 });
      const wake = worker.tick().find((entry) => entry.type === "wake-snapshot");
      assert.equal(wake.state.targetIndex, clear.index);
      const resumed = createWorkerHarness();
      resumed.dispatch({ ...initial, combatTarget: clear, state: wake.state });
      syncTypedCombatants(resumed, [blocked, clear]);
      let shots = 0;
      for (let tick = 0; tick < 10; tick += 1) {
        const message = resumed.tick().find((entry) => entry.type === "updates");
        shots += message.actions.filter((action) => action.targetIndex === clear.index && action.projectile).length;
      }
      assert.ok(shots > 0);
      assert.equal(resumed.getSimulationState(1).targetIndex, clear.index);

      syncTypedCombatants(resumed, [blocked]);
      resumed.tick();
      assert.equal(resumed.getSimulationState(1).targetIndex, blocked.index);
      syncTypedCombatants(resumed, [blocked, clear]);
      resumed.tick();
      assert.equal(resumed.getSimulationState(1).targetIndex, clear.index);
    }
  }
});

test("illuminated enemies outside firing range do not displace a blocked wall target", () => {
  const blocked = {
    index: 9, x: 0, z: -10, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "sun-dune-fort",
    insideOutlyingCastleIds: ["sun-dune-fort"],
  };
  const far = { ...blocked, index: 10, x: 32, z: -30, visibilityRange: 20 };
  const initial = createSimulation({
    x: 0, z: -30, groundY: 8, groundLockedY: 8,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    wallPatrolMode: true, garrisonLevel: "wall", homeCastleId: "sun-dune-fort",
    occupationGarrison: true, centralWallExtent: 30,
    insideOutlyingCastleIds: ["sun-dune-fort"], weaponType: 2,
    rangedVisionRange: 30, visionRange: 30,
    combatTarget: blocked, targetIndex: blocked.index, aiState: "engage",
  });
  initial.navigation.lineOfSightBoxes = [{
    minX: -7, maxX: 7, minY: 0, maxY: 7, minZ: -23, maxZ: -13,
  }];
  const worker = createWorkerHarness();
  worker.dispatch(initial);
  syncTypedCombatants(worker, [blocked, far]);
  worker.tick();
  assert.equal(worker.getSimulationState(1).targetIndex, blocked.index);
});

test("blocked offscreen wall shooter searches along the wall before firing", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -40, groundY: 0,
    faction: "enemy", alive: true, weaponType: 0,
  };
  worker.dispatch(createSimulation({
    x: 0, z: -30, groundY: 8, groundLockedY: 8,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    wallPatrolMode: true, wallSide: 0, isCentralDefender: true,
    centralWallExtent: 30, weaponType: 2, rangedVisionRange: 40,
    combatActive: true, combatTarget: target, targetIndex: target.index,
    aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 20, minZ: -36, maxZ: -34,
    }],
  }));
  syncTypedCombatants(worker, [target]);
  let action;
  for (let tick = 0; tick < 12 && !action; tick += 1) {
    const message = worker.tick().find((entry) => entry.type === "updates");
    action = message.actions.find((entry) => entry.targetIndex === target.index);
  }
  const simulation = worker.getSimulationState(1);
  assert.ok(action);
  assert.notEqual(simulation.x, 0);
  assert.equal(simulation.z, -30);
  assert.equal(simulation.groundY, 8);
});

test("offscreen wall firing recovery uses walkway height for collision checks", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: -40, groundY: 0, faction: "enemy",
    alive: true, weaponType: 0, targetCastleId: "fort",
    insideOutlyingCastleIds: [],
  };
  const initial = createSimulation({
    x: 0, z: -30, groundY: 6.4, groundLockedY: 6.4,
    goalX: 0, goalZ: -30, route: [{ x: 0, z: -30 }],
    wallPatrolMode: true, homeCastleId: "fort", garrisonLevel: "wall",
    centralWallExtent: 30, weaponType: 2, rangedVisionRange: 40,
    combatActive: true, combatTarget: target, targetIndex: target.index,
    aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 20, minZ: -36, maxZ: -34,
    }],
  });
  initial.navigation.boxes.push(
    { minX: -30, maxX: 30, minY: 0, maxY: 6.4, minZ: -32, maxZ: -28 },
    { minX: 1, maxX: 6, minY: 6.4, maxY: 9, minZ: -31, maxZ: -29 },
  );
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  let action;
  for (let tick = 0; tick < 12 && !action; tick += 1) {
    const message = worker.tick().find((entry) => entry.type === "updates");
    action = message.actions.find((entry) => entry.targetIndex === target.index);
  }
  const simulation = worker.getSimulationState(1);
  assert.ok(action);
  assert.ok(simulation.x < 0);
  assert.equal(simulation.z, -30);
  assert.equal(simulation.groundY, 6.4);
});

test("offscreen firing checks the projectile path against terrain", () => {
  const worker = createWorkerHarness();
  const heights = new Float32Array([
    0, 0, 2, 0, 0,
    0, 0, 2, 0, 0,
    0, 0, 2, 0, 0,
  ]);
  const simulation = {
    x: -2, z: 0, groundY: 0, weaponType: 2, role: "soldier",
    navigation: {
      terrain: { minX: -2, minZ: -1, spacing: 1, columns: 5, rows: 3, heights },
      walkableSurfaces: [],
    },
  };
  const target = { x: 2, z: 0, groundY: 0, alive: true };
  assert.equal(worker.hasClearRangedShot(simulation, target), false);
  heights.fill(0);
  assert.equal(worker.hasClearRangedShot(simulation, target), true);
});

test("central wall patrol low-frequency shots respect tower merlons and their gaps", () => {
  const worker = createWorkerHarness();
  const y = 12 + 1.4 * 0.4 + 0.45;
  const simulation = {
    x: 0, z: 0, groundY: y - 1.16, weaponType: 2, role: "soldier",
    wallPatrolMode: true, isCentralDefender: true, faction: "lord",
    navigation: {
      centralTowerLineOfSight: {
        positions: [{ x: 0, z: 0 }],
        outerRadius: 4, upperOuterRadius: 3.4, bodyHeight: 12, scale: 0.4,
      },
    },
  };
  const target = {
    x: 6, z: 0, groundY: y - 0.9, alive: true, faction: "enemy",
    targetCastleId: "central", insideCentralCastle: true,
  };
  assert.equal(worker.hasClearRangedShot(simulation, target), false);
  target.x = Math.cos(Math.PI / 12) * 6;
  target.z = Math.sin(Math.PI / 12) * 6;
  assert.equal(worker.hasClearRangedShot(simulation, target), true);
});

test("offscreen firing-position recovery clears when its target dies", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9, x: 0, z: 10, groundY: 0,
    faction: "enemy", alive: true, weaponType: 0,
  };
  worker.dispatch(createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -1, maxX: 1, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
    }],
  }));
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  assert.equal(worker.getSimulationState(1).rangedFiringActive, true);
  syncTypedCombatants(worker, [{ ...target, alive: false }]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.rangedFiringActive, false);
  assert.equal(simulation.rangedFiringTargetIndex, -1);
});

test("offscreen projectile damage preserves a ranged soldier's current target across wake", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 4, x: 0, z: 8, groundY: 0,
    faction: "enemy", alive: true, weaponType: 0,
  };
  const attacker = {
    index: 8, x: 0, z: 15, groundY: 0,
    faction: "enemy", alive: true, weaponType: 2,
  };
  worker.dispatch(createSimulation({
    weaponType: 2, rangedVisionRange: 40, combatActive: true,
    combatTarget: target, targetIndex: target.index, aiState: "engage",
    actionCooldown: 10,
  }));
  syncTypedCombatants(worker, [target, attacker]);
  worker.tick();
  const simulation = worker.getSimulationState(1);
  const shadow = {
    alive: true, role: "soldier", weaponType: 2, defense: 0, health: 100,
    targetIndex: simulation.targetIndex, retaliationTargetIndex: 8, retaliationTimer: 2,
  };
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const damage = source.slice(
    source.indexOf("function applyNPCDamage("),
    source.indexOf("function updateNPCProjectiles("),
  );
  runInNewContext(`${damage}\napplyNPCDamage(attacker, soldier, 10, true, true);`, {
    attacker, soldier: shadow, getNPCCombatTarget: () => target,
    isRangedSoldier,
    areArmedEnemies: () => true, canNPCFightTarget: () => true,
    spawnBloodEffect() {},
    getNPCDefense: (unit) => unit.defense ?? 0,
  });
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1, health: shadow.health,
      retaliationTargetIndex: shadow.retaliationTargetIndex,
      retaliationTimer: shadow.retaliationTimer,
    }],
  });
  worker.tick();
  assert.equal(simulation.targetIndex, target.index);
  assert.equal(simulation.retaliationTargetIndex, -1);
  worker.dispatch({ type: "wake", index: 1 });
  const snapshot = worker.tick().find((entry) => entry.type === "wake-snapshot");
  assert.equal(snapshot.state.targetIndex, target.index);
  assert.equal(snapshot.state.retaliationTargetIndex, -1);
});

test("entered ranged attacker continues toward the hall while a target is suppressed", () => {
  const worker = createWorkerHarness();
  const target = {
    index: 9,
    x: 0,
    z: 10,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    insideCentralCastle: true,
  };
  const initial = createSimulation({
    weaponType: 2,
    rangedVisionRange: 40,
    enteredCity: true,
    targetCastleId: "enemy-fort",
    castleTarget: { x: 20, z: 0, attackRadius: 1 },
    combatActive: true,
    combatTarget: target,
    targetIndex: target.index,
    aiState: "engage",
    dynamicLineOfSightBoxes: [{
      minX: -100, maxX: 100, minY: 0, maxY: 4, minZ: 4, maxZ: 6,
    }],
  });
  initial.navigation.boxes.push(initial.dynamicLineOfSightBoxes[0]);
  worker.dispatch(initial);
  syncTypedCombatants(worker, [target]);
  worker.tick();
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.rangedAdvanceUntilClear, true);
  assert.equal(simulation.goalX, 20);
  assert.ok(simulation.x > 0);
});

test("allied offscreen bandits do not start a post-combat central siege", () => {
  for (const [faction, centralCastleFaction] of [
    ["nomad-bandit", "bandit"],
    ["bandit", "nomad-bandit"],
  ]) {
    const worker = createWorkerHarness();
    worker.dispatch(createSimulation({
      role: "bandit", faction, centralCastleFaction,
      x: 35, z: -40, groundY: 0, centralSiegeWallExtent: 30,
      centralPostCombatPending: true, aiState: "engage",
      centralSiegeTarget: { x: 0, z: -32, attackRadius: 1.4 },
    }));
    worker.tick();
    const simulation = worker.getSimulationState(1);
    assert.notEqual(simulation.targetCastleId, "central");
    assert.notEqual(simulation.centralPostCombatOrder, true);
  }
});

test("offscreen allies do not damage a central castle from a stale siege order", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    role: "bandit", faction: "nomad-bandit", centralCastleFaction: "bandit",
    x: 0, z: -30, groundY: 0, targetCastleId: "central",
    aiState: "approach", actionCooldown: 0, speed: 0,
    castleTarget: { x: 0, z: -30, attackRadius: 2 },
  }));
  const update = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(update.actions.some((entry) => entry.structure), false);
  assert.equal(worker.getSimulationState(1).targetCastleId, null);
});

test("post-combat central siege survives sync and engages exterior ground enemies", () => {
  const worker = createWorkerHarness();
  const enemy = {
    index: 9,
    x: 35,
    z: -35,
    groundY: 0,
    faction: "lord",
    alive: true,
    weaponType: 0,
    insideCentralCastle: false,
  };
  worker.dispatch(createSimulation({
    x: 35,
    z: -40,
    groundY: 0,
    faction: "frost",
    centralCastleFaction: "lord",
    centralSiegeWallExtent: 30,
    centralSiegeTarget: { x: 0, z: -32, attackRadius: 1.4 },
    homeCastleId: "frost-fort",
    garrisonLevel: "ground",
    occupationGarrison: true,
    visionRange: 28,
    aiState: "engage",
    combatTarget: enemy,
    targetIndex: enemy.index,
    combatActive: true,
    insideCentralCastle: false,
  }));
  syncTypedCombatants(worker, [enemy]);
  worker.tick();
  let simulation = worker.getSimulationState(1);
  assert.notEqual(simulation.targetCastleId, "central");
  syncTypedCombatants(worker, []);
  const updates = worker.tick().find((message) => message.type === "updates");
  simulation = worker.getSimulationState(1);
  assert.equal(simulation.targetCastleId, "central");
  assert.equal(simulation.homeCastleId, null);
  assert.equal(simulation.occupationGarrison, false);
  assert.equal(simulation.centralPostCombatOrder, true);
  assert.equal(updates.updates[0].state.centralPostCombatSiege, true);

  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      faction: "frost",
      centralCastleFaction: "lord",
      homeCastleId: "frost-fort",
      targetCastleId: null,
      occupationGarrison: true,
      castleTarget: null,
    }],
  });
  assert.equal(simulation.targetCastleId, "central");
  assert.equal(simulation.homeCastleId, null);
  assert.equal(simulation.castleTarget.z, -32);

  const exteriorEnemy = { ...enemy, x: 20, z: -40 };
  syncTypedCombatants(worker, [exteriorEnemy]);
  worker.tick();
  assert.equal(simulation.targetIndex, exteriorEnemy.index);
  assert.equal(simulation.aiState, "engage");
  syncTypedCombatants(worker, []);
  worker.tick();
  assert.equal(simulation.targetIndex, -1);
  assert.equal(simulation.goalX, 0);
  assert.ok(simulation.goalZ >= -40 && simulation.goalZ <= -32);
  assert.equal(simulation.castleTarget.z, -32);

  worker.dispatch({ type: "wake", index: 1 });
  const wake = worker.tick().find((message) => message.type === "wake-snapshot");
  assert.equal(wake.state.centralPostCombatOrder, true);
});

test("existing low-frequency central attacker keeps its new order across stale sync", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 30,
    z: -40,
    groundY: 0,
    faction: "frost",
    centralCastleFaction: "lord",
    centralSiegeWallExtent: 30,
    centralSiegeTarget: null,
    targetCastleId: "central",
    castleTarget: { x: 0, z: -32, attackRadius: 1.4 },
    aiState: "engage",
    insideCentralCastle: false,
  }));
  worker.tick();
  const simulation = worker.getSimulationState(1);
  assert.equal(simulation.centralPostCombatOrder, true);
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      faction: "frost",
      centralCastleFaction: "lord",
      targetCastleId: "central",
      centralPostCombatOrder: false,
      castleTarget: { x: 0, z: -32, attackRadius: 1.4 },
    }],
  });
  assert.equal(simulation.centralPostCombatOrder, true);
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      faction: "frost",
      centralCastleFaction: "lord",
      targetCastleId: "central",
      centralPostCombatOrder: true,
      castleTarget: { x: 0, z: -32, attackRadius: 1.4 },
    }],
  });
  assert.equal(simulation.centralPostCombatSiege, false);
  assert.equal(simulation.centralPostCombatOrder, true);
});

test("melee attackers do not retain wall targets after entering the central castle", () => {
  const worker = createWorkerHarness();
  const wallTarget = {
    index: 9,
    x: 0,
    z: 4,
    groundY: 0,
    faction: "enemy",
    alive: true,
    weaponType: 0,
    visibilityRange: 40,
    rangedVisionRange: 0,
    enteredCity: false,
    insideCentralCastle: false,
    isCentralAttacker: false,
    isDepartingCentralExpedition: false,
    onCentralWall: true,
  };
  worker.dispatch(createSimulation({
    weaponType: 0,
    targetCastleId: "central",
    enteredCity: true,
    combatActive: true,
    targetIndex: wallTarget.index,
    combatTarget: wallTarget,
  }));
  syncTypedCombatants(worker, [wallTarget]);

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];

  assert.equal(update.state.targetIndex, -1);
  assert.equal(update.state.combatActive, false);
});

test("offscreen outlying expedition inside the city guards the hall and attacks intruders", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    factionExpedition: true,
    sourceCastleId: "outer-castle",
    departingSource: true,
    expeditionSourceGateOpen: false,
    insideOutlyingCastleIds: ["outer-castle"],
    gateGuardX: 0,
    gateGuardZ: 6.5,
    x: 10,
    z: 0,
    goalX: 20,
    goalZ: 20,
    castleTarget: { x: 0, z: -45, attackRadius: 0, entryTarget: true },
    targetCastleId: "distant-castle",
    route: [{ x: 20, z: 20 }],
    navigation: {
      radius: 0.3,
      cellSize: 1,
      maxNodes: 12000,
      maxMargin: 6,
      boxes: [],
      obstacles: [],
      doorRectangles: [],
      garrisonInterior: {
        x: 0,
        z: 0,
        rotationCosine: 1,
        rotationSine: 0,
        halfExtent: 28,
        groundY: 0,
      },
      terrain: {
        formula: "layered-hill",
        plateauRadius: 1000,
        slopeEndRadius: 1200,
        outerDepth: 0,
        maxStepHeight: 0.35,
      },
    },
  }));

  const approaching = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(approaching.aiState, "move-to-gate-guard");
  assert.equal(approaching.goalX, 0);
  assert.equal(approaching.goalZ, 6.5);
  assert.ok(approaching.moving);

  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 0,
      z: 6.5,
      groundY: 0,
      alive: true,
      faction: "bandit",
      weaponType: 0,
      targetCastleId: "outer-castle",
      insideOutlyingCastleIds: ["outer-castle"],
    }],
  });
  worker.dispatch({
    type: "sync-states",
    states: [{
      index: 1,
      insideOutlyingCastleIds: ["outer-castle"],
    }],
  });

  const engaging = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(engaging.aiState, "engage");
  assert.equal(engaging.state.targetIndex, 2);
});

test("offscreen ground expedition does not target outlying wall soldiers", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    factionExpedition: true,
    sourceCastleId: "outer-castle",
    departingSource: true,
    expeditionSourceGateOpen: false,
    insideOutlyingCastleIds: ["outer-castle"],
    gateGuardX: 0,
    gateGuardZ: 6.5,
    weaponType: 0,
    x: 0,
    z: 0,
    targetCastleId: "distant-castle",
    castleTarget: { x: 0, z: -45, attackRadius: 0, entryTarget: true },
  }));
  worker.dispatch({
    type: "sync-combatants",
    replace: true,
    final: true,
    combatants: [{
      index: 2,
      x: 0,
      z: 6.5,
      groundY: 0,
      alive: true,
      faction: "enemy",
      weaponType: 2,
      homeCastleId: "outer-castle",
      garrisonLevel: "wall",
      targetCastleId: "outer-castle",
      insideOutlyingCastleIds: ["outer-castle"],
    }],
  });

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.state.targetIndex, -1);
  assert.notEqual(update.aiState, "engage");
});

test("offscreen outlying expedition outside the city does not retreat to the hall", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    sourceCastleId: "outer-castle",
    departingSource: true,
    expeditionSourceGateOpen: false,
    insideOutlyingCastleIds: [],
    gateGuardX: 0,
    gateGuardZ: 6.5,
    x: 10,
    z: 0,
    castleTarget: { x: 0, z: -45, attackRadius: 0, entryTarget: true },
    targetCastleId: "distant-castle",
  }));

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.aiState, "gate-guard");
  assert.equal(update.goalX, 10);
  assert.equal(update.goalZ, 0);
});

test("offscreen outlying expeditions face their source gate while guarding", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    x: 97,
    z: 206.5,
    heading: 0,
    sourceCastleId: "outer-castle",
    departingSource: true,
    factionExpedition: true,
    expeditionSourceGateOpen: false,
    expeditionSourceX: 100,
    expeditionSourceZ: 200,
    expeditionSourceExtent: 10,
    expeditionSourceRotationCosine: 1,
    expeditionSourceRotationSine: 0,
    insideOutlyingCastleIds: ["outer-castle"],
    gateGuardX: 97,
    gateGuardZ: 206.5,
    goalX: 97,
    goalZ: 206.5,
    route: [],
  }));

  const update = worker.tick()
    .find((entry) => entry.type === "updates")
    .updates[0];
  assert.equal(update.heading, Math.atan2(-3, 18.55));
});

test("offscreen special duties keep their target ahead of old patrol routes", () => {
  const worker = createWorkerHarness();
  worker.dispatch(createSimulation({
    aiState: "close-gate",
    occupationGarrison: true,
    castleTarget: { x: 20, z: 20, attackRadius: 0 },
    goalX: 0,
    goalZ: 0,
    route: [{ x: -10, z: -10 }],
    stationaryAtGoal: true,
  }));
  const message = worker.tick().find((entry) => entry.type === "updates");
  assert.equal(message.updates[0].goalX, 20);
  assert.equal(message.updates[0].goalZ, 20);
});

