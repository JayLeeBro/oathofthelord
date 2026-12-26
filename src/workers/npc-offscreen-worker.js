import { roadCost, roadWaypoint } from "../core/roads.js";
import { createStaticObstacles } from "../core/static-obstacles.js";
import { findCentralWallRecoveryPoint, isCentralWallNavigationPosition } from "../core/central-wall-navigation.js";
import { holdNomadOccupationPatrol, isNomadOccupationGroundPatrol, startNomadOccupationPatrolPause } from "../entities/nomad-occupation-patrol.js";
import {
  findBanditCastleApproach,
  writeBanditCastleApproachGoal,
} from "../core/bandit-castle-proximity.js";
import { StableMinHeap } from "../core/stable-min-heap.js";
import { getCentralGateApproachWaypoint, getCentralGateLeafWidth, hasCrossedCentralGate } from "../core/central-gate-approach.js";
import { getSquareBypassWaypoint, segmentCrossesSquare } from "../entities/expedition-route.js";
import { runtimeTuning } from "../config/runtime-tuning.js";
import { world } from "../config/game-config.js";
import { chooseCitizenEscapePoint, isCitizenBanditThreat, isCentralRefugeEnemy } from "../entities/citizen-refuge.js";
import { lineHitsCentralTowers } from "../core/central-tower-line-of-sight.js";
import { hitsPatrolBuilding } from "../core/patrol-building-bounds.js";
import { constrainOutlyingCastleWallPoint } from "../entities/outlying-castle-garrison.js";
import {
  NPC_STUCK_FAILSAFE_RADII,
  NPC_STUCK_MIN_MOVEMENT_DISTANCE,
  NPC_STUCK_RECOVERY_RADII,
  isSegmentBlockedByLargeObstacle,
  startNPCStuckDetour,
  updateNPCStuckDetour,
  updateNPCStuckFailsafe,
} from "../core/npc-stuck-detour.js";
import { findRangedFiringPosition, isNomadRetreatPosition, isRangedSoldier, isRangedTargetSuppressed, prepareNomadArcherFiringPosition, prepareNomadArcherRetreat, updateRangedBlockedTimer } from "../entities/npc-ranged-recovery.js";
import { shouldStartCentralSiegeAfterCombat } from "../entities/npc-central-post-combat.js";
import {
  getNPCAttackRangeForTarget,
  getNPCSpearHitTolerance,
  NPC_RANGED_MELEE_SWITCH_DISTANCE,
  shouldSwitchRangedNPCToMelee,
} from "../entities/npc-melee-range.js";
import {
  canMoveWhileMeleeAttacking,
  closerCombatTarget,
} from "../entities/npc-combat-targeting.js";
import { bowArrowSpeed, calculateProjectileVelocity, crossbowBoltSpeed, projectileGravity, projectileMaxAge } from "../core/ballistics.js";
import { canTargetPlayer } from "../entities/player-combat-target.js";
import { updateNPCTorch } from "../entities/npc-torch.js";
import {
  queueNPCThought,
  updateBanditCampThoughtTimers,
  updateExpeditionThoughtTimers,
} from "../entities/npc-thought.js";
import { clearRetiredNPCTargets } from "../entities/npc-corpse-lifecycle.js";
import { isCitizenEnteringVillageHouse } from "../entities/citizen-village-commute.js";
import {
  CITIZEN_SACK_PICKUP_ARRIVAL_DISTANCE,
  CITIZEN_VILLAGE_WORK_DURATION,
  createCitizenVillageWorkPlan,
  getCitizenVillageWorkThought,
  turnTowardCitizenVillageWork,
} from "../entities/citizen-village-work.js";
import { updateBanditCampRoutine } from "../entities/bandit-camp-routine.js";
import {
  hasLivingVillageCivilian,
  isBanditVillageHuntTarget,
  isWithinVillageRaidArea,
  VILLAGE_RAID_RADIUS,
  updateBanditVillageRaidGoal,
} from "../entities/bandit-village-raid.js";
import { isBanditCitizenTarget } from "../entities/bandit-citizen-target.js";
import { getRecruitmentOfficerDuty, isRecruitmentOfficerSeated } from "../entities/recruitment-officer.js";
import { PLAYER_RECRUIT_FOLLOW_RANGE } from "../entities/player-recruitment.js";
import { isPlayerRecruitSiegeActive } from "../entities/player-recruit-siege.js";
import { isOutlyingGarrisonTarget } from "../entities/outlying-castle-garrison.js";
import { getOutlyingRockThrowPosition } from "../entities/castle-rock-defense.js";
import { chooseCivilianFleeMultiplier, getNPCMovementState, getNPCTravelSpeed } from "../core/npc-movement-speed.js";
import { beginNPCGuard, canNPCGuard, tryNPCGuard } from "../entities/combat-guard.js";
import { areAlliedFactions } from "../core/faction-relationships.js";
import { applyNomadMountWorldState, updateNomadMountCorpse } from "../entities/nomad-mount.js";
import { getNomadAttackAimHeight, getNomadRiderHeightOffset, shouldAttackNomadMount } from "../entities/nomad-rider-height.js";
import { updateNomadArcherOrbit } from "../entities/npc-nomad-archer-orbit.js";
import { createOffscreenNomadMountSimulation } from "./nomad-mount-offscreen.js";

const staticObstacles = createStaticObstacles();
let banditCastleZones = [];
const banditVillageSiegeGoal = { x: 0, z: 0 };
const offscreenNomadMounts = createOffscreenNomadMountSimulation({
  ensurePath,
  isSegmentWalkable,
  sampleGroundHeight: (job, x, z) =>
    sampleNavigationHeight(sampleTerrainHeight(job.terrain, x, z), job.walkableSurfaces, x, z),
  findRecoveryPoint: findOffscreenRecoveryPoint,
});

const SIMULATION_TYPED_FIELDS = {
  index32: [
    "index",
    "weaponType",
    "primaryWeaponType",
    "weaponIndex",
    "targetIndex",
    "attackTargetIndex",
    "retaliationTargetIndex",
    "rangedAimStallTargetIndex",
    "rangedAdvanceTargetIndex",
    "gateAttackSlot",
    "garrisonSpawnIndex",
    "garrisonRouteIndex",
    "wallSide",
    "wallPatrolRouteIndex",
    "wallPatrolSegmentIndex",
    "wallTowerEntryIndex",
    "wallTowerExitIndex",
    "fireSeatIndex",
    "taskTargetIndex",
    "nomadInvasionBatchId",
    "factionExpeditionBatchId",
    "factionExpeditionGroupTargetIndex",
    "factionExpeditionGroupTargetGeneration",
  ],
  float64: [
    "x",
    "z",
    "groundY",
    "heading",
    "motionSampleX",
    "motionSampleZ",
    "goalX",
    "goalZ",
    "navTargetX",
    "navTargetZ",
    "nomadInvasionGoalX",
    "nomadInvasionGoalZ",
    "stuckFailsafeX",
    "stuckFailsafeZ",
  ],
  float32: [
    "speed",
    "scale",
    "health",
    "maxHealth",
    "hunger",
    "fallProgress",
    "corpseTimer",
    "gateAttackCooldown",
    "gateRockCooldown",
    "aiDecisionTimer",
    "attackCooldown",
    "attackTimer",
    "guardTimer",
    "gatePullTimer",
    "thinkTimer",
    "thoughtTimer",
    "taskTimer",
    "navRetryTimer",
    "navBlockedTimer",
    "navStuckTimer",
    "navStuckAnchorX",
    "navStuckAnchorZ",
    "stuckFailsafeSeconds",
    "patrolPause",
    "patrolCooldownTimer",
    "fireSeatCooldown",
    "chefCookingCooldown",
    "rangedDrawTimer",
    "rangedAimAngle",
    "rangedAimStallTimer",
    "rangedAdvanceTimer",
    "torchDrawTimer",
    "retaliationTimer",
  ],
  uint8: [
    "alive",
    "moving",
    "enteredCity",
    "attackingClosedGate",
    "attackingClosedGate",
    "occupationGarrison",
    "attackResolved",
    "pendingSidearm",
    "rangedLeadTarget",
    "factionExpedition",
    "factionDeparted",
    "villageHuntActive",
  ],
};

function createSimulationTypedState() {
  const attached = new WeakSet();
  let capacity = 512;
  const createArrays = (nextCapacity) => ({
    index32: new Int32Array(
      nextCapacity * SIMULATION_TYPED_FIELDS.index32.length,
    ),
    float64: new Float64Array(
      nextCapacity * SIMULATION_TYPED_FIELDS.float64.length,
    ),
    float32: new Float32Array(
      nextCapacity * SIMULATION_TYPED_FIELDS.float32.length,
    ),
    uint8: new Uint8Array(
      nextCapacity * SIMULATION_TYPED_FIELDS.uint8.length,
    ),
  });
  let arrays = createArrays(capacity);
  return {
    attach(simulation, index) {
      if (attached.has(simulation)) return simulation;
      if (index >= capacity) {
        const nextCapacity = Math.max(
          capacity * 2,
          index + 1,
        );
        const nextArrays = createArrays(nextCapacity);
        for (const kind of Object.keys(arrays)) {
          nextArrays[kind].set(arrays[kind]);
        }

        arrays = nextArrays;
        capacity = nextCapacity;
      }
      const initialValues = {};
      for (const kind of Object.keys(SIMULATION_TYPED_FIELDS)) {
        const fields = SIMULATION_TYPED_FIELDS[kind];
        for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 1) {
          const field = fields[fieldIndex];
          initialValues[field] = simulation[field];
          const offset = index * fields.length + fieldIndex;
          Object.defineProperty(simulation, field, {
            configurable: true,
            enumerable: true,
            get() {
              const value = arrays[kind][offset];
              return kind === "uint8" ? value !== 0 : value;
            },
            set(value) {
              arrays[kind][offset] =
                kind === "uint8"
                  ? value ? 1 : 0
                  : Number.isFinite(value) ? value : 0;
            },
          });
        }
      }
      for (const [field, value] of Object.entries(initialValues)) {
        simulation[field] = value;
      }
      attached.add(simulation);
      return simulation;
    },
  };
}

const simulationTypedState = createSimulationTypedState();

function selectNPCIntent({
  isAttacker = false,
  isDefender = false,
  enteredCity = false,
  gateBlocked = false,
  hasCombatTarget = false,
  atStructureTarget = false,
  targetAlive = false,
} = {}) {
  if (hasCombatTarget && targetAlive) {
    return { mode: "combat", aiState: "engage", goalKind: "combatant" };
  }
  if (isAttacker && !enteredCity && gateBlocked) {
    return { mode: "attack-structure", aiState: "approach", goalKind: "gate" };
  }
  if (isAttacker) {
    return {
      mode: atStructureTarget ? "attack-structure" : "advance",
      aiState: "assault",
      goalKind: "hall",
    };
  }
  if (isDefender && enteredCity) {
    return { mode: "duty", aiState: "defend-castle", goalKind: "defend" };
  }
  return { mode: "duty", aiState: null, goalKind: "duty" };
}

function canLowFrequencyOutlyingGroundDefenderShootExterior(
  simulation,
  target,
) {
  return Boolean(
    !simulation.wallPatrolMode &&
    simulation.weaponType >= 2 &&
    simulation.homeCastleId &&
    target?.alive &&
    !areAlliedFactions(target.faction, simulation.faction) &&
    target.targetCastleId === simulation.homeCastleId &&
    !target.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
  );
}

function sampleNavigationHeight(terrainHeight, surfaces, x, z) {
  let height = null;
  for (const surface of surfaces ?? []) {
    const dx = x - surface.x;
    const dz = z - surface.z;
    const localX =
      surface.rotationCosine * dx - surface.rotationSine * dz;
    const localZ =
      surface.rotationSine * dx + surface.rotationCosine * dz;
    if (
      Math.abs(localX) > surface.halfWidth ||
      localZ < surface.startZ ||
      localZ > surface.endZ
    ) continue;
    const candidate = surface.kind === "ramp"
      ? surface.bottomY +
        (surface.topY - surface.bottomY) *
          Math.max(
            0,
            Math.min(
              1,
              (localZ - surface.startZ) /
                (surface.endZ - surface.startZ),
            ),
          )
      : surface.topY;
    height = height === null ? candidate : Math.max(height, candidate);
  }
  return height === null ? terrainHeight : Math.max(terrainHeight, height);
}

const TICK_SECONDS = 0.5;
const citizenEscapePoint = { x: 0, z: 0 };
const COMBAT_CELL_SIZE = 24;
const simulations = new Map();
const retiredNPCIndices = new Set();
let rangedShotSequence = 0;
let previousTime = performance.now();
let combatants = [];
let pendingCombatants = [];
let hasCombatantSnapshot = false;
const combatantsByIndex = new Map();
let combatantSyncGeneration = 0;
let combatSpatialIndex = new Map();
let combatSpatialIndexDirty = true;
let simulationPaused = false;
const pendingGuardRequests = [];
let publishRecruitMapPaths = false;
let pathReplansThisTick = 0;
let recruitPathReplansThisTick = 0;
let recruitUpdateOffset = 0;
const recruitUpdateOrder = [];
let otherUpdateOffset = 0;
const otherUpdateOrder = [];
let pathFindCallsThisTick = 0;
let targetScansThisTick = 0;
let nearbyQueriesThisTick = 0;
const pendingOffscreenPaths = new Map();
const offscreenPathQueue = [];
const OFFSCREEN_PATH_SLICE_MS = 4;
let offscreenPathTimer = null;
let navigationRevision = 0;
const dynamicSceneObstacles = new Map();
const staticObstacleBounds = new Set();
const offscreenWorkerDebug = {
  tickCount: 0,
  lastTickDurationMs: 0,
  maximumTickDurationMs: 0,
  lastIntervalMs: 0,
  maximumIntervalMs: 0,
  lastPathFindCalls: 0,
  maximumPathFindCalls: 0,
  lastTargetScans: 0,
  maximumTargetScans: 0,
  lastNearbyQueries: 0,
  maximumNearbyQueries: 0,
  simulationCount: 0,
  combatantCount: 0,
  pathCacheSize: 0,
  maximumPathSliceMs: 0,
  pendingPaths: 0,
};

function hasStaticObstacleBounds(box) {
  return staticObstacleBounds.has(
    [
      box.minX, box.maxX, box.minY, box.maxY, box.minZ, box.maxZ,
    ].map((value) => Number.isFinite(value) ? value : "NaN").join(":"),
  );
}

function indexStaticObstacleBounds() {
  staticObstacleBounds.clear();
  for (const box of staticObstacles.boxes) {
    staticObstacleBounds.add(
      [
        box.minX, box.maxX, box.minY, box.maxY, box.minZ, box.maxZ,
      ].map((value) => Number.isFinite(value) ? value : "NaN").join(":"),
    );
  }
}

function applyDynamicSceneObstacle(simulation, id, obstacle) {
  const navigation = simulation.navigation;
  if (!navigation) return;
  navigation.boxes = (navigation.boxes ?? []).filter(
    (box) => box.sceneObjectId !== id,
  );
  navigation.boxes.push(
    ...obstacle.boxes.filter((box) => !hasStaticObstacleBounds(box)),
  );
  if (obstacle.lineOfSightBoxes.length > 0) {
    navigation.lineOfSightBoxes = (
      navigation.lineOfSightBoxes ?? []
    ).filter((box) => box.sceneObjectId !== id);
    navigation.lineOfSightBoxes.push(...obstacle.lineOfSightBoxes);
  }
}

function addDynamicSceneObstacle(message) {
  const id = message.id ??
    message.boxes?.find((box) => typeof box.sceneObjectId === "string")
      ?.sceneObjectId;
  if (!id) {
    console.warn("Offscreen scene obstacle requires a stable scene object ID.");
    return;
  }
  const boxes = (message.boxes ?? []).map((box) =>
    box.sceneObjectId === id ? box : { ...box, sceneObjectId: id }
  );
  const lineOfSightBoxes = (message.lineOfSightBoxes ?? []).map((box) =>
    box.sceneObjectId === id ? box : { ...box, sceneObjectId: id }
  );
  const obstacle = { boxes, lineOfSightBoxes };
  dynamicSceneObstacles.set(id, obstacle);
  for (const simulation of simulations.values()) {
    applyDynamicSceneObstacle(simulation, id, obstacle);
  }
}

const pathCache = new Map();
const MAX_PATH_CACHE_SIZE = 64;
const PENDING_CENTRAL_SIEGE_STATE_KEYS = new Set([
  "enteredCity", "homeCastleId", "targetCastleId", "occupationGarrison",
  "garrisonLevel", "isCentralDefender", "departingSource", "combatMode",
  "factionAttackReadyAt", "expeditionSourceBypassComplete",
  "centralPostCombatOrder",
]);
const PUBLISHED_STATE_KEYS = [
  "heading",
  "alive",
  "mount",
  "nomadBandit",
  "banditCampId",
  "banditCampMode",
  "banditSiegeRevision",
  "campOrderRevision",
  "nomadInvasionBatchId",
  "nomadInvasionMode",
  "nomadInvasionGoalX",
  "nomadInvasionGoalZ",
  "campRaidVillageX",
  "campRaidVillageZ",
  "villageHuntActive",
  "campX",
  "campZ",
  "campSlot",
  "campRandomState",
  "campActivity",
  "campTaskPhase",
  "campTaskTimer",
  "campGoalX",
  "campGoalZ",
  "villageRaidWanderStep",
  "villageRaidWanderX",
  "villageRaidWanderZ",
  "refugeCastleId",
  "refugeState",
  "refugeSafeTimer",
  "refugeEscapeGoalReady",
  "refugeEscapeRetry",
  "refugeEscapeWarning",
  "fleeTargetIndex",
  "fleeSpeedMultiplier",
  "manualSpawnKind",
  "moving",
  "movementState",
  "aiState",
  "combatMode",
  "combatActive",
  "centralPostCombatPending",
  "centralPostCombatSiege",
  "centralPostCombatOrder",
  "playerCombatResumeAiState",
  "playerCombatResumeGoalX",
  "playerCombatResumeGoalZ",
  "rangedLeadTarget",
  "aiDecisionTimer",
  "taskPhase",
  "taskTimer",
  "thinkTimer",
  "thought",
  "thoughtTimer",
  "interactionThoughtTimer",
  "thoughtDisplayed",
  "thoughtNextDisplayAt",
  "attackCooldown",
  "attackTimer",
  "guardTimer",
  "torchDrawTimer",
  "attackResolved",
  "attackTargetIndex",
  "targetIndex",
  "actionTargetIndex",
  "weaponType",
  "retaliationTargetIndex",
  "retaliationTimer",
  "health",
  "fallProgress",
  "corpseTimer",
  "hunger",
  "goalX",
  "goalZ",
  "navTargetX",
  "navTargetZ",
  "navRetryTimer",
  "navBlockedTimer",
  "navStuckTimer",
  "navStuckAnchorX",
  "navStuckAnchorZ",
  "stuckFailsafeX",
  "stuckFailsafeZ",
  "stuckFailsafeSeconds",
  "stuckDetour",
  "stuckDetourAttempt",
  "enteredCity",
  "occupationGarrison",
  "garrisonRouteIndex",
  "garrisonTargetPause",
  "gateAttackCooldown",
  "gateRockCooldown",
  "gatePullTimer",
  "gateRepairTaskId",
  "wallSide",
  "wallPatrolDirection",
  "wallPatrolRouteIndex",
  "combatPatrolRouteIndex",
  "wallPatrolSegmentIndex",
  "wallTowerEntryIndex",
  "wallTowerExitIndex",
  "patrolPause",
  "patrolCooldownTimer",
  "fireSeatIndex",
  "fireSeatCooldown",
  "chefCookingCooldown",
  "routine",
  "planCount",
  "taskTargetIndex",
  "villageWanderRemaining",
  "villageWorkCycle",
  "villageWorkType",
  "villageWorkPhase",
  "villageWorkDestinationX",
  "villageWorkDestinationZ",
  "villageWorkHeading",
  "villageWorkDestinationHeading",
  "cityWanderRemaining",
  "commutePhase",
  "commuteReleaseTimer",
  "wanderGoalX",
  "wanderGoalZ",
  "wanderGoalTimer",
  "wanderBlockedTimer",
  "stationaryAtGoal",
  "pauseRemaining",
  "pendingSidearm",
  "rangedDrawTimer",
  "rangedAimStallTimer",
  "rangedAimStallTargetIndex",
  "rangedAdvanceTimer",
  "rangedAdvanceTargetIndex",
  "rangedAdvanceUntilClear",
  "rangedBlockedTimer",
  "rangedBlockedTargetIndex",
  "rangedFiringTargetIndex",
  "rangedFiringActive",
  "rangedFiringX",
  "rangedFiringZ",
  "rangedFiringElapsed",
  "nomadRetreatActive",
  "nomadRetreatRetry",
  "nomadOrbitActive",
  "nomadOrbitTargetIndex",
  "nomadOrbitX",
  "nomadOrbitZ",
  "nomadOrbitCenterX",
  "nomadOrbitCenterZ",
  "nomadOrbitRetry",
  "nomadOrbitSide",
  "nomadOrbitBlockedTime",
  "rangedResumeGoalX",
  "rangedResumeGoalZ",
  "rangedResumeAiState",
  "expeditionSourceBypassComplete",
  "guardAlertSightingIndex",
];
const TYPED_COMBATANT_FIELDS_KEY =
  "index|x|z|groundY|weaponType|visibilityRange|rangedVisionRange|" +
  "alive|enteredCity|insideCentralCastle|isCentralAttacker|" +
  "isDepartingCentralExpedition|onCentralWall";

function createPublishedState(simulation) {
  const state = {};
  for (const key of PUBLISHED_STATE_KEYS) {
    if (simulation[key] !== undefined) state[key] = simulation[key];
  }
  state.movementState = simulation.moving
    ? getNPCMovementState(simulation)
    : "idle";
  return state;
}

function getPathCacheKey(job) {
  return [
    Math.round(job.startX / job.cellSize),
    Math.round(job.startZ / job.cellSize),
    Math.round(job.goalX / job.cellSize),
    Math.round(job.goalZ / job.cellSize),
    Math.round(job.radius * 10),
  ].join(":");
}

function randomFor(simulation) {
  simulation.seed = (simulation.seed * 16807) % 2147483647;
  return (simulation.seed - 1) / 2147483646;
}

function overlapsBox(x, z, radius, box) {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

function overlapsRotatedBox(x, z, radius, box) {
  const dx = x - box.x;
  const dz = z - box.z;
  const cosine = Math.cos(box.rotation);
  const sine = Math.sin(box.rotation);
  const localX = cosine * dx - sine * dz;
  const localZ = sine * dx + cosine * dz;
  const outsideX = Math.max(Math.abs(localX) - box.halfWidth, 0);
  const outsideZ = Math.max(Math.abs(localZ) - box.halfDepth, 0);
  return outsideX * outsideX + outsideZ * outsideZ < radius * radius;
}

function overlapsPointCircle(x, z, radius, obstacle) {
  const dx = x - obstacle.x;
  const dz = z - obstacle.z;
  const distanceSquared = dx * dx + dz * dz;
  const blockedRadius = radius + obstacle.radius;
  if (distanceSquared >= blockedRadius * blockedRadius) return false;
  if (!obstacle.passageDirections?.length) return true;
  const distance = Math.sqrt(distanceSquared);
  if (
    Number.isFinite(obstacle.innerRadius) &&
    obstacle.innerRadius > 0 &&
    distance + radius <= obstacle.innerRadius
  ) return false;
  if (distance < 0.001) return false;
  const angle = (Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2);
  const openingHalfAngle =
    obstacle.passageHalfAngle +
    Math.asin(Math.min(1, radius / Math.max(distance, radius)));
  return !obstacle.passageDirections.some(([directionX, directionZ]) => {
    const openingAngle =
      (Math.atan2(directionX, directionZ) + Math.PI * 2) % (Math.PI * 2);
    const difference = Math.abs(angle - openingAngle);
    return Math.min(difference, Math.PI * 2 - difference) < openingHalfAngle;
  });
}

function lineIntersectsBox(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  box,
  minFraction = 0.015,
  maxFraction = 0.985,
) {
  let near = 0;
  let far = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const start = axis === 0 ? startX : axis === 1 ? startY : startZ;
    const end = axis === 0 ? endX : axis === 1 ? endY : endZ;
    const minimum = axis === 0 ? box.minX : axis === 1 ? box.minY : box.minZ;
    const maximum = axis === 0 ? box.maxX : axis === 1 ? box.maxY : box.maxZ;
    const delta = end - start;
    if (Math.abs(delta) < 0.000001) {
      if (start < minimum || start > maximum) return false;
      continue;
    }
    let entry = (minimum - start) / delta;
    let exit = (maximum - start) / delta;
    if (entry > exit) {
      const previousEntry = entry;
      entry = exit;
      exit = previousEntry;
    }
    near = Math.max(near, entry);
    far = Math.min(far, exit);
    if (near > far) return false;
  }
  return near > minFraction && near < maxFraction;
}

function lineIntersectsXZRect(startX, startZ, endX, endZ, box) {
  let near = 0;
  let far = 1;
  const start = [startX, startZ];
  const end = [endX, endZ];
  const minimum = [box.minX, box.minZ];
  const maximum = [box.maxX, box.maxZ];
  for (let axis = 0; axis < 2; axis += 1) {
    const delta = end[axis] - start[axis];
    if (Math.abs(delta) < 0.000001) {
      if (start[axis] < minimum[axis] || start[axis] > maximum[axis]) return false;
      continue;
    }
    let entry = (minimum[axis] - start[axis]) / delta;
    let exit = (maximum[axis] - start[axis]) / delta;
    if (entry > exit) [entry, exit] = [exit, entry];
    near = Math.max(near, entry);
    far = Math.min(far, exit);
    if (near > far) return false;
  }
  return near < 0.985 && far > 0.015;
}

function isOutlyingWallExteriorRangedTarget(simulation, target) {
  return Boolean(
    simulation.wallPatrolMode &&
    simulation.homeCastleId &&
    !target?.isPlayer &&
    target?.alive &&
    target.weaponType >= 2 &&
    target.faction !== "civilian" &&
    !areAlliedFactions(target.faction, simulation.faction) &&
    !target.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
  );
}

function canOutlyingGroundRangedSeeWall(simulation, target, castleId) {
  return Boolean(
    simulation.weaponType >= 2 &&
    !simulation.wallPatrolMode &&
    !simulation.insideOutlyingCastleIds?.includes(castleId) &&
    target?.homeCastleId === castleId &&
    target.garrisonLevel === "wall"
  );
}

function hasLineOfSight(simulation, target) {
  if (canLowFrequencyWallDefenderBypassObstacle(simulation, target)) {
    return true;
  }
  if (centralWallBlocksLowFrequencyRangedLine(simulation, target)) {
    return false;
  }
  if (!simulation.wallPatrolMode) {
    for (const castleId of target.closedOutlyingCastleIds ?? []) {
      const simulationInside =
        simulation.insideOutlyingCastleIds?.includes(castleId) ?? false;
      const targetInside =
        target.insideOutlyingCastleIds?.includes(castleId) ?? false;
      if (
        simulationInside !== targetInside &&
        !canOutlyingGroundRangedSeeWall(simulation, target, castleId)
      ) return false;
    }
  }
  if (
    simulation.wallPatrolMode &&
    !(simulation.isCentralDefender && target.refugeState === "flee" &&
      target.refugeCastleId === "central") &&
    (simulation.dynamicLineOfSightBoxes ?? []).some((box) =>
      !(isOutlyingWallExteriorRangedTarget(simulation, target) &&
        box.castleId === simulation.homeCastleId) &&
      lineIntersectsXZRect(
        simulation.x,
        simulation.z,
        target.x,
        target.z,
        box,
      )
    )
  ) return false;
  const startY = simulation.groundY + getNomadRiderHeightOffset(simulation) + 1.16;
  const endY = getNomadAttackAimHeight(simulation, target, 0.9);
  return (
    !rangedShotIntersectsBoxes(simulation, target, startY, endY, simulation.navigation?.lineOfSightBoxes) &&
    !rangedShotIntersectsBoxes(simulation, target, startY, endY, simulation.dynamicLineOfSightBoxes)
  );
}

function hasClearRangedShot(simulation, target) {
  if (!hasLineOfSight(simulation, target)) return false;
  if (!isRangedSoldier(simulation, simulation.isCentralDefender)) return true;
  const startY = simulation.groundY + getNomadRiderHeightOffset(simulation) + 1.16;
  const endY = getNomadAttackAimHeight(simulation, target, 0.9);
  if (
    (!simulation.wallPatrolMode || (simulation.isCentralDefender && !simulation.homeCastleId)) &&
    lineHitsCentralTowers(
      simulation.x, startY, simulation.z,
      target.x, endY, target.z,
      simulation.navigation?.centralTowerLineOfSight,
      simulation.wallPatrolMode,
    )
  ) return false;
  const ignoredCastleId = canLowFrequencyWallDefenderBypassGate(simulation, target)
    ? simulation.homeCastleId ?? "central"
    : null;
  if (
    rangedShotIntersectsBoxes(simulation, target, startY, endY, simulation.navigation?.lineOfSightBoxes, ignoredCastleId) ||
    rangedShotIntersectsBoxes(simulation, target, startY, endY, simulation.dynamicLineOfSightBoxes, ignoredCastleId)
  ) return false;
  const lineOfSightBoxes = simulation.navigation?.lineOfSightBoxes;
  if (target.homeCastleId && target.garrisonLevel === "wall" && lineOfSightBoxes) {
    for (const box of lineOfSightBoxes) {
      if (
        box.courtyardStructure &&
        lineIntersectsBox(
          simulation.x, startY, simulation.z,
          target.x, (target.groundY ?? 0) + getNomadRiderHeightOffset(target) + 0.82, target.z,
          box, 0.001, 0.999,
        )
      ) return false;
    }
  }
  const terrain = simulation.navigation?.terrain;
  if (!terrain) return true;
  const dx = target.x - simulation.x;
  const dz = target.z - simulation.z;
  const distance = Math.hypot(dx, dz) || 1;
  const originX = simulation.x + dx / distance * 0.55;
  const originZ = simulation.z + dz / distance * 0.55;
  const shotX = target.x - originX;
  const shotZ = target.z - originZ;
  const horizontalDistance = Math.hypot(shotX, shotZ);
  const verticalDistance = (target.groundY ?? 0) + getNomadRiderHeightOffset(target) + 0.82 - startY;
  const gravity = simulation.weaponType === 2 ? 0 : projectileGravity;
  const speed = simulation.weaponType === 2 ? crossbowBoltSpeed : bowArrowSpeed;
  let flightTime;
  let velocityY;
  if (gravity === 0) {
    flightTime = Math.hypot(horizontalDistance, verticalDistance) / speed;
    velocityY = verticalDistance / flightTime;
  } else {
    const speedSquared = speed * speed;
    const discriminant = speedSquared * speedSquared - gravity * (
      gravity * horizontalDistance * horizontalDistance +
      2 * verticalDistance * speedSquared
    );
    if (discriminant < 0 || horizontalDistance < 0.0001) return false;
    const tangent = (
      gravity * horizontalDistance * horizontalDistance +
      2 * verticalDistance * speedSquared
    ) / (horizontalDistance * (speedSquared + Math.sqrt(discriminant)));
    const horizontalSpeed = speed / Math.sqrt(1 + tangent * tangent);
    flightTime = horizontalDistance / horizontalSpeed;
    velocityY = tangent * horizontalSpeed;
  }
  if (!Number.isFinite(flightTime) || flightTime <= 0 || flightTime > projectileMaxAge) return false;
  const samples = Math.max(4, Math.ceil(flightTime / 0.035));
  for (let sample = 1; sample < samples; sample += 1) {
    const time = flightTime * sample / samples;
    const progress = time / flightTime;
    const x = originX + shotX * progress;
    const z = originZ + shotZ * progress;
    const y = startY + velocityY * time - gravity * time * time / 2;
    const surface = sampleNavigationHeight(
      sampleTerrainHeight(terrain, x, z),
      simulation.navigation.walkableSurfaces,
      x,
      z,
    );
    if (y <= surface + 0.045) return false;
  }
  return true;
}

function rangedShotIntersectsBoxes(simulation, target, startY, endY, boxes, ignoredCastleId = null) {
  if (!boxes) return false;
  for (const box of boxes) {
    if (
      ignoredCastleId &&
      (
        box.fortificationCastleId === ignoredCastleId ||
        box.castleId === ignoredCastleId
      )
    ) continue;
    if (lineIntersectsBox(
      simulation.x, startY, simulation.z, target.x, endY, target.z, box,
    )) return true;
  }
  return false;
}

function findOffscreenRangedFiringPosition(simulation, target, retreat = false) {
  const wall = simulation.wallPatrolMode
    ? {
        x: simulation.centralCastleX ?? 0,
        z: simulation.centralCastleZ ?? 0,
        cosine: simulation.castleRotationCosine ?? 1,
        sine: simulation.castleRotationSine ?? 0,
        extent: simulation.centralWallExtent ?? 30,
      }
    : null;
  const probe = Object.create(simulation);
  Object.defineProperties(probe, {
    x: { value: simulation.x, writable: true },
    z: { value: simulation.z, writable: true },
    groundY: { value: simulation.groundY, writable: true },
  });
  return findRangedFiringPosition(simulation, target, wall, (_npc, _target, x, z) => {
    const job = simulation.navigation;
    if (
      !job ||
      (retreat && !isNomadRetreatPosition(simulation, target, x, z)) ||
      Math.hypot(target.x - x, target.z - z) > getCombatVisionRange(simulation, target) ||
      !isSegmentWalkable(
        job, simulation.x, simulation.z, x, z,
        simulation.wallPatrolMode ? simulation.groundLockedY : null,
      )
    ) {
      return false;
    }
    probe.x = x;
    probe.z = z;
    probe.groundY = simulation.groundLockedY !== null
      ? simulation.groundY
      : isInsideGarrisonInterior(job, x, z)
        ? job.garrisonInterior.groundY
        : sampleNavigationHeight(
            sampleTerrainHeight(job.terrain, x, z), job.walkableSurfaces, x, z,
          );
    return hasClearRangedShot(probe, target);
  });
}

function findOffscreenNomadRetreatPosition(simulation, target) {
  return findOffscreenRangedFiringPosition(simulation, target, true);
}

function moveOffscreenRangedFiringPosition(simulation, target, delta) {
  const dx = simulation.rangedFiringX - simulation.x;
  const dz = simulation.rangedFiringZ - simulation.z;
  const distance = Math.hypot(dx, dz);
  simulation.rangedFiringElapsed = (simulation.rangedFiringElapsed ?? 0) + delta;
  if (distance <= 0.4 || simulation.rangedFiringElapsed >= 8) return false;
  const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
  const x = simulation.x + dx / distance * step;
  const z = simulation.z + dz / distance * step;
  const job = simulation.navigation;
  if (!job || !isSegmentWalkable(
    job, simulation.x, simulation.z, x, z,
    simulation.wallPatrolMode ? simulation.groundLockedY : null,
  )) {
    return false;
  }
  simulation.x = x;
  simulation.z = z;
  if (simulation.groundLockedY === null && job.terrain) {
    simulation.groundY = isInsideGarrisonInterior(job, x, z)
      ? job.garrisonInterior.groundY
      : sampleNavigationHeight(
          sampleTerrainHeight(job.terrain, x, z), job.walkableSurfaces, x, z,
        );
  }
  simulation.heading = simulation.nomadRetreatActive &&
    simulation.nomadBandit && simulation.mount?.phase === "mounted" &&
    simulation.weaponType === 3
    ? Math.atan2(-dx, -dz)
    : Math.atan2(-(target.x - x), -(target.z - z));
  simulation.moving = true;
  if (
    simulation.nomadRetreatActive &&
    simulation.nomadBandit &&
    simulation.mount?.phase === "mounted" &&
    simulation.weaponType === 3
  ) {
    if (
      simulation.actionCooldown <= 0 &&
      (simulation.attackResolved !== false || !(simulation.attackTimer > 0)) &&
      !(simulation.guardTimer > 0) &&
      Math.hypot(target.x - x, target.z - z) <= getCombatVisionRange(simulation, target) &&
      hasClearRangedShot(simulation, target)
    ) {
      simulation.actionCooldown = 1.8;
      simulation.action = target;
    }
  } else {
    simulation.action = null;
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
  }
  return true;
}

function resolveOffscreenNomadPendingShot(simulation, target, delta) {
  if (!(simulation.attackTimer > 0) || simulation.attackResolved) return;
  simulation.attackTimer = Math.max(0, simulation.attackTimer - delta);
  if (simulation.attackTimer > runtimeTuning.npcAttackDuration * 0.5) return;
  if (!simulation.moving) {
    simulation.attackTimer = runtimeTuning.npcAttackDuration * 0.5;
    return;
  }
  simulation.attackResolved = true;
  if (
    target?.index === simulation.attackTargetIndex &&
    Math.hypot(target.x - simulation.x, target.z - simulation.z) <=
      getCombatVisionRange(simulation, target) &&
    hasClearRangedShot(simulation, target)
  ) simulation.action = target;
}

function isOffscreenNomadOrbitWalkable(simulation, x, z) {
  return Boolean(simulation.navigation &&
    isWalkable(simulation.navigation, x, z, simulation.x, simulation.z));
}

function updateOffscreenNomadArcherOrbit(simulation, target, delta) {
  const previousX = simulation.nomadOrbitX;
  const previousZ = simulation.nomadOrbitZ;
  const previousTarget = simulation.nomadOrbitTargetIndex;
  const hasWaypoint = updateNomadArcherOrbit(
    simulation, target, delta, isOffscreenNomadOrbitWalkable,
  );
  simulation.combatTarget = target;
  simulation.targetIndex = target.index;
  simulation.actionTargetIndex = target.index;
  simulation.combatActive = true;
  simulation.aiState = "engage";
  simulation.moving = false;
  if (!hasWaypoint && simulation.nomadSiegeWaitingForPath) {
    simulation.nomadSiegeWaitingForPath = false;
  }
  if (hasWaypoint) {
    if (
      previousX !== simulation.nomadOrbitX || previousZ !== simulation.nomadOrbitZ ||
      previousTarget !== simulation.nomadOrbitTargetIndex
    ) {
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      simulation.pathReplanRemaining = 0;
    }
    simulation.goalX = simulation.nomadOrbitX;
    simulation.goalZ = simulation.nomadOrbitZ;
    if (ensurePath(simulation) === false &&
        (isNomadCentralSiege(simulation) || pendingOffscreenPaths.has(simulation))) {
      return;
    }
    while (simulation.path.length > 0 &&
      Math.hypot(simulation.path[0].x - simulation.x, simulation.path[0].z - simulation.z) < 0.3) {
      simulation.path.shift();
    }
    const waypoint = simulation.path[0];
    if (waypoint) {
      const dx = waypoint.x - simulation.x;
      const dz = waypoint.z - simulation.z;
      const distance = Math.hypot(dx, dz);
      const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
      const x = distance > 0 ? simulation.x + dx / distance * step : simulation.x;
      const z = distance > 0 ? simulation.z + dz / distance * step : simulation.z;
      if (step > 0 && isSegmentWalkable(simulation.navigation, simulation.x, simulation.z, x, z)) {
        simulation.x = x;
        simulation.z = z;
        simulation.heading = Math.atan2(-dx, -dz);
        simulation.groundY = isInsideGarrisonInterior(simulation.navigation, x, z)
          ? simulation.navigation.garrisonInterior.groundY
          : sampleNavigationHeight(
              sampleTerrainHeight(simulation.navigation.terrain, x, z),
              simulation.navigation.walkableSurfaces, x, z,
            );
        simulation.moving = true;
      } else {
        simulation.path.length = 0;
        simulation.pathGoalKey = "";
      }
    }
  }
  if (simulation.moving) {
    simulation.nomadOrbitBlockedTime = 0;
  } else {
    simulation.nomadOrbitBlockedTime = (simulation.nomadOrbitBlockedTime ?? 0) + delta;
    if (simulation.nomadOrbitBlockedTime >= 3) {
      simulation.nomadOrbitBlockedTime = 0;
      simulation.nomadOrbitSide = simulation.nomadOrbitSide === 1 ? -1 : 1;
      simulation.nomadOrbitActive = false;
      simulation.nomadOrbitRetry = 0;
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      simulation.pathReplanRemaining = 0;
    }
  }
  const pendingShot = simulation.attackTimer > 0 && !simulation.attackResolved;
  resolveOffscreenNomadPendingShot(simulation, target, delta);
  if (
    simulation.moving && !pendingShot && !simulation.action &&
    simulation.actionCooldown <= 0 && !(simulation.guardTimer > 0) &&
    Math.hypot(target.x - simulation.x, target.z - simulation.z) <=
      getCombatVisionRange(simulation, target) &&
    hasClearRangedShot(simulation, target)
  ) {
    simulation.actionCooldown = 1.8;
    simulation.action = target;
  }
}

function canLowFrequencyWallDefenderBypassObstacle(simulation, target) {
  if (isOutlyingWallExteriorRangedTarget(simulation, target)) return false;
  if (
    !simulation.wallPatrolMode ||
    simulation.weaponType < 2 ||
    !target?.alive ||
    areAlliedFactions(target.faction, simulation.faction)
  ) {
    return false;
  }
  const defendingCentralInterior =
    simulation.isCentralDefender &&
    !simulation.homeCastleId &&
    (target.targetCastleId === "central" || target.playerRecruited === true) &&
    target.insideCentralCastle === true;
  const defendingOutlyingInterior =
    Boolean(simulation.homeCastleId) &&
    isOutlyingGarrisonTarget(simulation.homeCastleId, target) &&
    target.insideOutlyingCastleIds?.includes(simulation.homeCastleId);
  if (defendingCentralInterior || defendingOutlyingInterior) return true;
  return canLowFrequencyWallDefenderBypassGate(simulation, target);
}

function canLowFrequencyWallDefenderBypassGate(simulation, target) {
  if (
    !simulation.wallPatrolMode ||
    simulation.weaponType < 2 ||
    !target?.alive ||
    areAlliedFactions(target.faction, simulation.faction)
  ) return false;
  if (
    !simulation.gateUnderAttack ||
    target.enteredCity === true ||
    target.insideCentralCastle === true
  ) {
    return false;
  }
  const defendingCentralGate =
    simulation.isCentralDefender &&
    !simulation.homeCastleId &&
    target.isCentralAttacker === true;
  const defendingOutlyingGate =
    Boolean(simulation.homeCastleId) &&
    (
      target.targetCastleId === simulation.homeCastleId ||
      target.isPlayer
    );
  if (!defendingCentralGate && !defendingOutlyingGate) return false;
  const originX = simulation.centralCastleX ?? 0;
  const originZ = simulation.centralCastleZ ?? 0;
  const cosine = simulation.castleRotationCosine ?? 1;
  const sine = simulation.castleRotationSine ?? 0;
  const deltaX = simulation.x - originX;
  const deltaZ = simulation.z - originZ;
  const localX = cosine * deltaX - sine * deltaZ;
  const localZ = sine * deltaX + cosine * deltaZ;
  const extent = simulation.centralWallExtent ?? 30;
  return (
    Math.abs(localX) <= extent + 0.5 &&
    Math.abs(localZ + extent) <= 3.5
  );
}

function canLowFrequencyGroundRangedTargetCentralWall(simulation, target) {
  return Boolean(
    simulation.weaponType >= 2 &&
    !simulation.wallPatrolMode &&
    !simulation.occupationGarrison &&
    target?.alive &&
    !areAlliedFactions(target.faction, simulation.faction) &&
    target.insideCentralCastle === true &&
    target.onCentralWall === true
  );
}

function getLowFrequencyCentralWallFiringPosition(simulation, target) {
  if (!canLowFrequencyGroundRangedTargetCentralWall(simulation, target)) return null;
  const extent = simulation.centralWallExtent ?? 30;
  const distanceNorth = Math.abs(target.z + extent);
  const distanceSouth = Math.abs(target.z - extent);
  const distanceWest = Math.abs(target.x + extent);
  const distanceEast = Math.abs(target.x - extent);
  const minimum = Math.min(distanceNorth, distanceSouth, distanceWest, distanceEast);
  const offset = simulation.insideCentralCastle ? 5 : 7;
  if (minimum === distanceNorth) {
    return {
      x: Math.max(-extent + 2, Math.min(extent - 2, target.x)),
      z: -extent + (simulation.insideCentralCastle ? offset : -offset),
    };
  }
  if (minimum === distanceSouth) {
    return {
      x: Math.max(-extent + 2, Math.min(extent - 2, target.x)),
      z: extent - (simulation.insideCentralCastle ? offset : -offset),
    };
  }
  if (minimum === distanceWest) {
    return {
      x: -extent + (simulation.insideCentralCastle ? offset : -offset),
      z: Math.max(-extent + 2, Math.min(extent - 2, target.z)),
    };
  }
  return {
    x: extent - (simulation.insideCentralCastle ? offset : -offset),
    z: Math.max(-extent + 2, Math.min(extent - 2, target.z)),
  };
}

function centralWallBlocksLowFrequencyRangedLine(simulation, target) {
  if (
    !target?.onCentralWall ||
    simulation.wallPatrolMode ||
    simulation.insideCentralCastle === true
  ) return false;
  const extent = simulation.centralWallExtent ?? 30;
  const thickness = 5;
  const wallHeight = 20;
  const distances = [
    Math.abs(target.z + extent),
    Math.abs(target.z - extent),
    Math.abs(target.x + extent),
    Math.abs(target.x - extent),
  ];
  const targetSide = distances.indexOf(Math.min(...distances));
  const walls = [
    { minX: -extent, maxX: extent, minZ: -extent - thickness, maxZ: -extent + thickness },
    { minX: -extent, maxX: extent, minZ: extent - thickness, maxZ: extent + thickness },
    { minX: -extent - thickness, maxX: -extent + thickness, minZ: -extent, maxZ: extent },
    { minX: extent - thickness, maxX: extent + thickness, minZ: -extent, maxZ: extent },
  ];
  return walls.some((wall, side) =>
    side !== targetSide &&
    lineIntersectsBox(
      simulation.x,
      simulation.groundY + getNomadRiderHeightOffset(simulation) + 1.16,
      simulation.z,
      target.x,
      target.groundY + getNomadRiderHeightOffset(target) + 0.9,
      target.z,
      {
        minX: wall.minX,
        maxX: wall.maxX,
        minY: 0,
        maxY: wallHeight,
        minZ: wall.minZ,
        maxZ: wall.maxZ,
      },
    )
  );
}

function crossesClosedGateGeometry(simulation, target) {
  if (
    canLowFrequencyWallDefenderBypassObstacle(simulation, target)
  ) {
    return false;
  }
  return (simulation.dynamicLineOfSightBoxes ?? []).some((box) =>
    (
      simulation.wallPatrolMode &&
      !(isOutlyingWallExteriorRangedTarget(simulation, target) &&
        box.castleId === simulation.homeCastleId)
        ? lineIntersectsXZRect(
            simulation.x,
            simulation.z,
            target.x,
            target.z,
            box,
          )
        : lineIntersectsBox(
      simulation.x,
      simulation.groundY + getNomadRiderHeightOffset(simulation) + 1.16,
      simulation.z,
      target.x,
      target.groundY + getNomadRiderHeightOffset(target) + 0.9,
      target.z,
      box,
        )
    )
  );
}

function crossesClosedOutlyingBoundary(simulation, target) {
  if (simulation.wallPatrolMode) return false;
  if (
    simulation.weaponType >= 2 &&
    simulation.homeCastleId &&
    target.targetCastleId === simulation.homeCastleId
  ) {
    return false;
  }
  for (const castleId of target.closedOutlyingCastleIds ?? []) {
    const simulationInside =
      simulation.insideOutlyingCastleIds?.includes(castleId) ?? false;
    const targetInside =
      target.insideOutlyingCastleIds?.includes(castleId) ?? false;
    if (
      simulationInside !== targetInside &&
      !canOutlyingGroundRangedSeeWall(simulation, target, castleId)
    ) return true;
  }
  return false;
}

function sharesOutlyingCastleInterior(simulation, target) {
  if (!simulation.homeCastleId) return false;
  const castleId = simulation.homeCastleId;
  return Boolean(
    target.insideOutlyingCastleIds?.includes(castleId) &&
    (
      target.homeCastleId === castleId ||
      isOutlyingGarrisonTarget(castleId, target)
    ) &&
    (
      simulation.wallPatrolMode ||
      simulation.insideOutlyingCastleIds?.includes(castleId)
    )
  );
}

function canMeleePursueInsideSameCastle(simulation, target) {
  if (simulation.weaponType >= 2 || simulation.wallPatrolMode) return false;
  if (isMeleeWallTarget(simulation, target)) {
    return false;
  }
  if (
    Math.abs((target.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9
  ) return false;
  return Boolean(
    (
      simulation.homeCastleId &&
      simulation.insideOutlyingCastleIds?.includes(simulation.homeCastleId) &&
      target.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
    ) ||
    (
      simulation.isCentralDefender &&
      !simulation.homeCastleId &&
      (target.targetCastleId === "central" || target.playerRecruited === true) &&
      target.insideCentralCastle === true
    ) ||
    (
      simulation.targetCastleId === "central" &&
      simulation.enteredCity &&
      target.homeCastleId === null &&
      target.insideCentralCastle === true
    )
  );
}

function isMeleeWallTarget(simulation, target) {
  return (
    simulation.weaponType < 2 &&
    !simulation.wallPatrolMode &&
    (
      target.onCentralWall === true ||
      target.garrisonLevel === "wall"
    )
  );
}

function constrainWallCombatGoal(simulation, target) {
  if (
    !simulation.wallPatrolMode ||
    simulation.weaponType < 2 ||
    !target
  ) {
    return;
  }
  simulation.goalX = simulation.x;
  simulation.goalZ = simulation.z;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.moving = false;
}

function sampleTerrainHeight(terrain, x, z) {
  if (!terrain) return 0;
  if (terrain.formula === "layered-hill") {
    const distanceFromCenter = Math.hypot(x, z);
    if (distanceFromCenter < terrain.plateauRadius - 5) return 0;
    const angle = Math.atan2(z, x);
    const edgeVariation =
      Math.sin(angle * 3 + 0.8) * 3.5 +
      Math.sin(angle * 7 - 1.2) * 1.4;
    const plateauEdge = terrain.plateauRadius + edgeVariation;
    if (distanceFromCenter <= plateauEdge) return 0;
    const progress = Math.max(
      0,
      Math.min(
        1,
        (distanceFromCenter - plateauEdge) /
          (terrain.slopeEndRadius + edgeVariation * 1.6 - plateauEdge),
      ),
    );
    const slope = progress * progress * (3 - 2 * progress);
    const rollingGround =
      Math.sin(x * 0.075 + z * 0.024) * 0.45 +
      Math.sin(z * 0.061 - x * 0.018) * 0.32 +
      (Math.sin((x + z) * 0.033) * 0.22);
    return -terrain.outerDepth * slope + rollingGround * Math.min(1, slope);
  }
  const column = (x - terrain.minX) / terrain.spacing;
  const row = (z - terrain.minZ) / terrain.spacing;
  const minColumn = Math.floor(column);
  const minRow = Math.floor(row);
  const column0 = Math.max(0, Math.min(terrain.columns - 1, minColumn));
  const row0 = Math.max(0, Math.min(terrain.rows - 1, minRow));
  const column1 = Math.max(0, Math.min(terrain.columns - 1, column0 + 1));
  const row1 = Math.max(0, Math.min(terrain.rows - 1, row0 + 1));
  const tx = Math.max(0, Math.min(1, column - minColumn));
  const tz = Math.max(0, Math.min(1, row - minRow));
  const index = (heightRow, heightColumn) => heightRow * terrain.columns + heightColumn;
  const top =
    terrain.heights[index(row0, column0)] +
    (terrain.heights[index(row0, column1)] - terrain.heights[index(row0, column0)]) * tx;
  const bottom =
    terrain.heights[index(row1, column0)] +
    (terrain.heights[index(row1, column1)] - terrain.heights[index(row1, column0)]) * tx;
  return top + (bottom - top) * tz;
}

function isWalkable(job, x, z, originX = job.patrolOriginX, originZ = job.patrolOriginZ, groundYOverride = null) {
  if (!isCentralWallNavigationPosition(job.centralWall, x, z)) return false;
  if (
    job.avoidPatrolBuildings &&
    hitsPatrolBuilding(job.patrolBuildingBoxes, x, z, job.radius, originX, originZ)
  ) return false;
  const inGarrisonInterior = isInsideGarrisonInterior(job, x, z);
  const groundY = job.centralWall?.groundY ?? (Number.isFinite(groundYOverride)
    ? groundYOverride
    : inGarrisonInterior ? job.garrisonInterior.groundY : sampleNavigationHeight(
        sampleTerrainHeight(job.terrain, x, z), job.walkableSurfaces, x, z,
      ));
  if (staticObstacles.blocked(
    x, z, job.radius, overlapsBox, groundY, job.height ?? 1.8,
  )) return false;
  if (inGarrisonInterior && !job.avoidPatrolBuildings) return true;
  for (const box of job.boxes) {
    if (!overlapsBox(x, z, job.radius, box)) continue;
    if (
      !Number.isFinite(box.minY) ||
      !Number.isFinite(box.maxY)
    ) {
      return false;
    }
    if (
      box.walkableSurface &&
      groundY >= box.maxY - job.terrain.maxStepHeight - 0.0001
    ) continue;
    if (
      box.maxY > groundY + 0.02 &&
      box.minY < groundY + (job.height ?? 1.8)
    ) return false;
  }
  for (const obstacle of job.obstacles) {
    if (overlapsPointCircle(x, z, job.radius, obstacle)) return false;
  }
  if (job.doorRectangles) {
    for (const box of job.doorRectangles) {
      if (overlapsRotatedBox(x, z, job.radius, box)) return false;
    }
  }
  return true;
}

function isInsideGarrisonInterior(job, x, z) {
  const interior = job?.garrisonInterior;
  if (!interior) return false;
  const deltaX = x - interior.x;
  const deltaZ = z - interior.z;
  const localX =
    interior.rotationCosine * deltaX -
    interior.rotationSine * deltaZ;
  const localZ =
    interior.rotationSine * deltaX +
    interior.rotationCosine * deltaZ;
  return (
    Math.abs(localX) <= interior.halfExtent &&
    Math.abs(localZ) <= interior.halfExtent
  );
}

function isSegmentWalkable(job, startX, startZ, endX, endZ, groundYOverride = null) {
  groundYOverride = job.centralWall?.groundY ?? groundYOverride;
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const samples = Math.max(1, Math.ceil(distance / Math.max(0.25, job.cellSize * 0.35)));
  let previousX = startX;
  let previousZ = startZ;
  let previousHeight =
    Number.isFinite(groundYOverride)
      ? groundYOverride
      : isInsideGarrisonInterior(job, startX, startZ)
      ? job.garrisonInterior.groundY
      : sampleNavigationHeight(
          sampleTerrainHeight(job.terrain, startX, startZ),
          job.walkableSurfaces,
          startX,
          startZ,
        );
  for (let sample = 1; sample <= samples; sample += 1) {
    const progress = sample / samples;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    const height =
      Number.isFinite(groundYOverride)
        ? groundYOverride
        : isInsideGarrisonInterior(job, x, z)
        ? job.garrisonInterior.groundY
        : sampleNavigationHeight(
            sampleTerrainHeight(job.terrain, x, z),
            job.walkableSurfaces,
            x,
            z,
          );
    if (
      !isWalkable(job, x, z, previousX, previousZ, height) ||
      Math.abs(height - previousHeight) > job.terrain.maxStepHeight
    ) {
      return false;
    }
    previousHeight = height;
    previousX = x;
    previousZ = z;
  }
  return true;
}

function findPath(job, useStableHeap = false) {
  const search = calculatePath(job, useStableHeap);
  let result = search.next();
  while (!result.done) result = search.next();
  return result.value;
}

function* calculatePath(job, useStableHeap) {
  const cellSize = job.cellSize;
  const startX = Math.round(job.startX / cellSize);
  const startZ = Math.round(job.startZ / cellSize);
  const goalX = Math.round(job.goalX / cellSize);
  const goalZ = Math.round(job.goalZ / cellSize);
  const margin = job.maxMargin ?? 18;
  const bounds = {
    minX: Math.min(startX, goalX) - margin,
    maxX: Math.max(startX, goalX) + margin,
    minZ: Math.min(startZ, goalZ) - margin,
    maxZ: Math.max(startZ, goalZ) + margin,
  };
  const walkable = new Map();
  const keyOf = (x, z) => `${x}:${z}`;
  const cellWalkable = (x, z) => {
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
      return false;
    }
    const key = keyOf(x, z);
    if (!walkable.has(key)) walkable.set(key, isWalkable(job, x * cellSize, z * cellSize));
    return walkable.get(key);
  };
  function* findNearby(centerX, centerZ, fromX, fromZ) {
    let result = null;
    let bestDistance = Infinity;
    for (let offsetX = -4; offsetX <= 4; offsetX += 1) {
      for (let offsetZ = -4; offsetZ <= 4; offsetZ += 1) {
        yield;
        const x = centerX + offsetX;
        const z = centerZ + offsetZ;
        if (!cellWalkable(x, z)) continue;
        if (
          fromX !== null &&
          !isSegmentWalkable(job, fromX, fromZ, x * cellSize, z * cellSize)
        ) continue;
        const distance = Math.hypot(x - centerX, z - centerZ);
        if (distance < bestDistance) {
          result = { x, z };
          bestDistance = distance;
        }
      }
    }
    return result;
  }
  const start = yield* findNearby(startX, startZ, job.startX, job.startZ);
  const goal = yield* findNearby(goalX, goalZ, null, null);
  if (!start || !goal) return [];
  const startKey = keyOf(start.x, start.z);
  const goalKey = keyOf(goal.x, goal.z);
  const open = [];
  const heap = useStableHeap ? new StableMinHeap() : null;
  const pushOpen = (node) => {
    if (heap) {
      heap.push(node, node.cost + Math.hypot(node.x - goal.x, node.z - goal.z));
    } else {
      open.push(node);
    }
  };
  pushOpen({ x: start.x, z: start.z, cost: 0 });
  const bestCost = new Map([[startKey, 0]]);
  const cameFrom = new Map();
  const neighbors = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ];
  let expanded = 0;
  while ((heap ? heap.size : open.length) > 0 && expanded < job.maxNodes) {
    yield;
    let current;
    if (heap) {
      current = heap.pop();
    } else {
      let bestIndex = 0;
      for (let index = 1; index < open.length; index += 1) {
        if (
          open[index].cost +
            Math.hypot(open[index].x - goal.x, open[index].z - goal.z) <
          open[bestIndex].cost +
            Math.hypot(open[bestIndex].x - goal.x, open[bestIndex].z - goal.z)
        ) bestIndex = index;
      }
      current = open.splice(bestIndex, 1)[0];
    }
    const currentKey = keyOf(current.x, current.z);
    if (current.cost !== bestCost.get(currentKey)) continue;
    if (currentKey === goalKey) break;
    expanded += 1;
    for (const [offsetX, offsetZ] of neighbors) {
      const x = current.x + offsetX;
      const z = current.z + offsetZ;
      const diagonal = offsetX !== 0 && offsetZ !== 0;
      if (!cellWalkable(x, z)) continue;
      if (diagonal && (!cellWalkable(current.x + offsetX, current.z) ||
        !cellWalkable(current.x, current.z + offsetZ))) continue;
      if (!isSegmentWalkable(
        job,
        current.x * cellSize,
        current.z * cellSize,
        x * cellSize,
        z * cellSize,
      )) continue;
      const nextKey = keyOf(x, z);
      const cost = current.cost + (diagonal ? Math.SQRT2 : 1) * roadCost(x * cellSize, z * cellSize);
      if (cost >= (bestCost.get(nextKey) ?? Infinity)) continue;
      bestCost.set(nextKey, cost);
      cameFrom.set(nextKey, currentKey);
      pushOpen({ x, z, cost });
    }
  }
  if (!bestCost.has(goalKey)) return [];
  const path = [];
  let key = goalKey;
  while (key !== startKey) {
    const [x, z] = key.split(":").map(Number);
    path.push({ x: x * cellSize, z: z * cellSize });
    key = cameFrom.get(key);
    if (!key) return [];
  }
  path.reverse();
  return path;
}

function cancelOffscreenPath(simulation) {
  const task = pendingOffscreenPaths.get(simulation);
  if (!task) return;
  pendingOffscreenPaths.delete(simulation);
  const index = offscreenPathQueue.indexOf(task);
  if (index >= 0) offscreenPathQueue.splice(index, 1);
  task.search.return();
}

function isOffscreenPathCurrent(task) {
  const simulation = task.simulation;
  const active = (simulations.get(simulation.index) === simulation && simulation.alive) ||
    offscreenNomadMounts.owns(simulation);
  return active &&
    simulation.navigation === task.navigation &&
    navigationRevision === task.navigationRevision &&
    simulation.path === task.path &&
    simulation.pathGoalKey === task.goalKey &&
    `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}` === task.goalKey &&
    Math.hypot(simulation.x - task.startX, simulation.z - task.startZ) < 0.3;
}

function runOffscreenPathSlice(task) {
  const startedAt = performance.now();
  let result;
  do {
    result = task.search.next();
  } while (!result.done && performance.now() - startedAt < OFFSCREEN_PATH_SLICE_MS);
  offscreenWorkerDebug.maximumPathSliceMs = Math.max(
    offscreenWorkerDebug.maximumPathSliceMs,
    performance.now() - startedAt,
  );
  if (result.done) {
    pendingOffscreenPaths.delete(task.simulation);
    const simulation = task.simulation;
    if (
      result.value === "resolved-bandit-camp-goal" &&
      simulation.banditCampMode === "camp" &&
      simulation.campTaskPhase === "travel" &&
      simulation.pathGoalKey === task.goalKey &&
      `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}` === task.goalKey &&
      simulation.path.length > 0
    ) {
      const endpoint = simulation.path[simulation.path.length - 1];
      simulation.campGoalX = endpoint.x;
      simulation.campGoalZ = endpoint.z;
      simulation.goalX = endpoint.x;
      simulation.goalZ = endpoint.z;
      simulation.pathGoalKey = `${endpoint.x.toFixed(1)}:${endpoint.z.toFixed(1)}`;
    }
    if (
      result.value === "blocked-village-raid-goal" &&
      simulation.pathGoalKey === task.goalKey &&
      `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}` === task.goalKey &&
      simulation.path.length > 0
    ) {
      const endpoint = simulation.path[simulation.path.length - 1];
      if (!Number.isSafeInteger(simulation.villageRaidWanderStep)) {
        simulation.villageRaidWanderStep = -1;
      }
      simulation.villageRaidWanderX = endpoint.x;
      simulation.villageRaidWanderZ = endpoint.z;
      simulation.goalX = endpoint.x;
      simulation.goalZ = endpoint.z;
      simulation.pathGoalKey = `${endpoint.x.toFixed(1)}:${endpoint.z.toFixed(1)}`;
    }
  }
  return result.done;
}

function scheduleOffscreenPaths() {
  if (simulationPaused || offscreenPathTimer !== null || offscreenPathQueue.length === 0) return;
  offscreenPathTimer = setTimeout(() => {
    offscreenPathTimer = null;
    if (simulationPaused) return;
    const task = offscreenPathQueue.shift();
    if (!task) return;
    if (!isOffscreenPathCurrent(task)) {
      cancelOffscreenPath(task.simulation);
    } else if (!runOffscreenPathSlice(task)) {
      offscreenPathQueue.push(task);
    }
    scheduleOffscreenPaths();
  }, 0);
}

function smoothOffscreenPath(simulation) {
  if (simulation.wallPatrolMode) return;
  if (simulation.path.length < 2 || !simulation.navigation) return;
  const maximumLookahead = Math.min(simulation.path.length, 8);
  let targetIndex = 0;
  for (let index = 0; index < maximumLookahead; index += 1) {
    const point = simulation.path[index];
    if (
      !isSegmentWalkable(
        simulation.navigation,
        simulation.x,
        simulation.z,
        point.x,
        point.z,
      )
    ) break;
    targetIndex = index;
  }
  if (targetIndex > 0) simulation.path.splice(0, targetIndex);
}

function getNearestWallPatrolRouteIndex(route, x, z, direction) {
  if (!Array.isArray(route) || route.length === 0) return 0;
  const routeDirection = direction === -1 ? -1 : 1;
  let nearestDistance = Infinity;
  let routeIndex = 0;
  for (let index = 0; index < route.length; index += 1) {
    const nextIndex =
      (index + routeDirection + route.length) % route.length;
    const start = route[index];
    const end = route[nextIndex];
    const deltaX = end.x - start.x;
    const deltaZ = end.z - start.z;
    const lengthSquared = deltaX * deltaX + deltaZ * deltaZ;
    const progress = lengthSquared > 0
      ? Math.max(0, Math.min(
          1,
          ((x - start.x) * deltaX + (z - start.z) * deltaZ) /
            lengthSquared,
        ))
      : 0;
    const distance = Math.hypot(
      x - (start.x + deltaX * progress),
      z - (start.z + deltaZ * progress),
    );
    if (distance < nearestDistance) {
      nearestDistance = distance;
      routeIndex = nextIndex;
    }
  }
  return routeIndex;
}

function beginSimulation(message) {
  const { state: incomingState, ...messageData } = message;
  const state = incomingState ?? {};
  const wallPatrolMode = Boolean(
    state.wallPatrolMode ?? message.wallPatrolMode
  );
  const isAttacker =
    Boolean(state.targetCastleId) &&
    !state.occupationGarrison &&
    !message.centralExpeditionGuardDuty &&
    !wallPatrolMode;
  const gateDuty = ["close-gate", "open-gate", "repair-gate"].includes(
    state.aiState ?? message.aiState,
  );
  const route = isAttacker || gateDuty
    ? []
    : Array.isArray(message.route) ? message.route : [];
  const requestedRouteIndex = Number(message.routeIndex);
  let routeIndex =
    Number.isFinite(requestedRouteIndex) && route.length > 0
      ? (
          Math.trunc(requestedRouteIndex) + route.length
        ) % route.length
      : 0;
  const handoffPath = Array.isArray(message.handoffPath)
    ? message.handoffPath.filter((point) =>
        Number.isFinite(point?.x) &&
        Number.isFinite(point?.z) &&
        Math.hypot(point.x - message.x, point.z - message.z) >= 0.3
      )
    : [];
  const handoffGoalX = Number.isFinite(message.handoffGoalX)
    ? message.handoffGoalX
    : message.goalX;
  const handoffGoalZ = Number.isFinite(message.handoffGoalZ)
    ? message.handoffGoalZ
    : message.goalZ;
  const centralApproach = (state.targetCastleId ?? message.targetCastleId) === "central" &&
    !(state.departingSource ?? message.departingSource) &&
    !(state.enteredCity ?? message.enteredCity) && !message.combatTarget?.alive;
  const joinRoad = !centralApproach && !wallPatrolMode && !handoffPath.length && message.navigation &&
    roadWaypoint(message.x, message.z, handoffGoalX, handoffGoalZ, roadStep) &&
    isSegmentWalkable(message.navigation, message.x, message.z, roadStep.x, roadStep.z) &&
    !isOffscreenLargeObstacleRoute({
      ...message, ...state, goalX: handoffGoalX, goalZ: handoffGoalZ,
    });
  const initialPath = handoffPath.length > 0
    ? handoffPath
    : (
        Number.isFinite(handoffGoalX) &&
        Number.isFinite(handoffGoalZ) &&
        Math.hypot(
          handoffGoalX - message.x,
          handoffGoalZ - message.z,
        ) >= 0.3
          ? [joinRoad ? { ...roadStep } : { x: handoffGoalX, z: handoffGoalZ }]
          : []
      );
  const simulation = {
    ...messageData,
    ...state,
    factionExpeditionBatchId:
      Number.isSafeInteger(state.factionExpeditionBatchId)
        ? state.factionExpeditionBatchId
        : Number.isSafeInteger(messageData.factionExpeditionBatchId)
          ? messageData.factionExpeditionBatchId
          : -1,
    factionExpeditionGroupTargetIndex:
      Number.isInteger(state.factionExpeditionGroupTargetIndex)
        ? state.factionExpeditionGroupTargetIndex
        : Number.isInteger(messageData.factionExpeditionGroupTargetIndex)
          ? messageData.factionExpeditionGroupTargetIndex
          : -1,
    factionExpeditionGroupTargetGeneration:
      Number.isInteger(state.factionExpeditionGroupTargetGeneration)
        ? state.factionExpeditionGroupTargetGeneration
        : Number.isInteger(messageData.factionExpeditionGroupTargetGeneration)
          ? messageData.factionExpeditionGroupTargetGeneration
          : -1,
    seed: Math.max(1, (message.index + 1) * 2654435761 % 2147483647),
    route: message.combatTarget && !wallPatrolMode ? [] : route,
    patrolRoute:
      (
        (state.homeCastleId ?? message.homeCastleId) ||
        ((state.isCentralDefender ?? message.isCentralDefender) && !wallPatrolMode)
      ) &&
      route.length > 0
        ? route
        : [],
    routeIndex,
    path: initialPath,
    pathGoalKey: initialPath.length > 0 &&
      Number.isFinite(handoffGoalX) &&
      Number.isFinite(handoffGoalZ)
        ? `${handoffGoalX.toFixed(1)}:${handoffGoalZ.toFixed(1)}`
        : "",
    pauseRemaining:
      isAttacker ||
      gateDuty ||
      state.isCentralDefender ||
      state.homeCastleId
        ? 0
        : message.pauseRemaining ?? 0,
    actionCooldown: message.actionCooldown ?? 0,
    rangedAimStallTimer: state.rangedAimStallTimer ?? 0,
    rangedAimStallTargetIndex: state.rangedAimStallTargetIndex ?? -1,
    rangedAdvanceTimer: state.rangedAdvanceTimer ?? 0,
    rangedAdvanceTargetIndex: state.rangedAdvanceTargetIndex ?? -1,
    actionTargetIndex:
      message.combatTarget?.index ??
      state.targetIndex ??
      -1,
    combatActive:
      Boolean(message.combatTarget) ||
      Boolean(state.combatActive),
    attackTimer: Number.isFinite(state.attackTimer)
      ? state.attackTimer
      : 0,
    attackResolved:
      state.attackResolved !== undefined
        ? Boolean(state.attackResolved)
        : !message.combatTarget,
    targetIndex:
      message.combatTarget?.index ??
      state.targetIndex ??
      state.attackTargetIndex ??
      -1,
    goalX: handoffGoalX,
    goalZ: handoffGoalZ,
    routeDirection: message.routeDirection === -1 ? -1 : 1,
    wallPatrolMode,
    taskPhase: isAttacker || gateDuty
      ? "travel"
      : state.taskPhase ?? message.taskPhase ?? "travel",
    hunger: Number.isFinite(message.hunger) ? message.hunger : 100,
    corpseTimer: Number.isFinite(message.corpseTimer) ? message.corpseTimer : 0,
    fallProgress: Number.isFinite(message.fallProgress) ? message.fallProgress : 0,
    gatePullTimer: Number.isFinite(message.gatePullTimer) ? message.gatePullTimer : 0,
    aiState: message.combatTarget
      ? "engage"
      : message.centralExpeditionGuardDuty
        ? "move-to-gate-guard"
      : isAttacker
        ? (state.enteredCity ? "assault" : "approach")
        : state.aiState ?? message.aiState ?? "idle",
    groundLockedY: isAttacker ? null : Number.isFinite(message.groundLockedY)
      ? message.groundLockedY
      : null,
  };
  for (const [id, obstacle] of dynamicSceneObstacles) {
    applyDynamicSceneObstacle(simulation, id, obstacle);
  }
  if (!gateDuty && isNomadOccupationGroundPatrol(simulation)) {
    simulation.pauseRemaining = state.pauseRemaining ?? state.garrisonTargetPause ?? message.pauseRemaining ?? 0;
    simulation.garrisonTargetPause = simulation.pauseRemaining;
    simulation.garrisonRouteIndex = routeIndex;
    simulation.stationaryAtGoal = simulation.pauseRemaining > 0;
    if (!simulation.homeCastleId) {
      simulation.route = [];
      simulation.patrolRoute = [];
      simulation.loopRoute = false;
    }
  }
  simulationTypedState.attach(simulation, message.index);
  simulations.set(message.index, simulation);
}

function updatePatrolNavigation(simulation, combatTarget = simulation.combatTarget) {
  const job = simulation.navigation;
  if (!job?.patrolBuildingBoxes?.length) return false;
  const active =
    !simulation.wallPatrolMode && !simulation.targetCastleId &&
    !combatTarget && !simulation.combatActive &&
    (
      simulation.homeCastleId
        ? simulation.garrisonLevel === "ground" && simulation.aiState === "outlying-ground-patrol"
        : simulation.isCentralDefender &&
          (simulation.aiState === "solo-patrol" || simulation.aiState === "city-patrol")
    );
  job.avoidPatrolBuildings = active;
  job.patrolOriginX = simulation.x;
  job.patrolOriginZ = simulation.z;
  return active;
}

function isOutdoorPatrolGoal(job, x, z) {
  return Number.isFinite(x) && Number.isFinite(z) &&
    isWalkable(job, x, z, NaN, NaN);
}

function chooseWanderGoal(simulation) {
  const centralNomad =
    isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId;
  if (!centralNomad && restoreGarrisonPatrolRoute(simulation)) {
    return;
  }
  simulation.route = [];
  simulation.path = [];
  simulation.pathGoalKey = "";
  const occupiedInterior =
    simulation.occupationGarrison ||
    (
      simulation.isCentralDefender &&
      !simulation.homeCastleId &&
      !simulation.wallPatrolMode
    );
  const job = simulation.navigation;
  const outdoorPatrol = updatePatrolNavigation(simulation);
  const limit = occupiedInterior ? simulation.centralInteriorLimit ?? 25 : Infinity;
  const centerX = simulation.centralCastleX ?? 0;
  const centerZ = simulation.centralCastleZ ?? 0;
  simulation.goalX = simulation.x;
  simulation.goalZ = simulation.z;
  let foundGoal = false;
  for (let attempt = 0; attempt < (outdoorPatrol || centralNomad ? 16 : 1); attempt += 1) {
    const radius = 5 + randomFor(simulation) * (occupiedInterior ? 10 : 15);
    const angle = randomFor(simulation) * Math.PI * 2;
    const rawX = (centralNomad ? simulation.x : simulation.anchorX) + Math.cos(angle) * radius;
    const rawZ = (centralNomad ? simulation.z : simulation.anchorZ) + Math.sin(angle) * radius;
    const x = Math.max(centerX - limit, Math.min(centerX + limit, rawX));
    const z = Math.max(centerZ - limit, Math.min(centerZ + limit, rawZ));
    if ((outdoorPatrol || centralNomad) && (!job || !isOutdoorPatrolGoal(job, x, z))) continue;
    if (centralNomad && Math.hypot(x - simulation.x, z - simulation.z) <= 0.5) continue;
    simulation.goalX = x;
    simulation.goalZ = z;
    foundGoal = true;
    break;
  }
  simulation.pathGoalKey = "";
  simulation.pauseRemaining =
    simulation.occupationGarrison ||
    simulation.isCentralDefender ||
    simulation.homeCastleId
      ? 0
      : 2 + randomFor(simulation) * 6;
  if (isNomadOccupationGroundPatrol(simulation)) {
    simulation.patrolCooldownTimer = centralNomad && !foundGoal ? 0 : 8;
  }
  if (centralNomad) {
    if (!foundGoal && !simulation.patrolGoalWarning) {
      console.warn("Central nomad patrol could not find a walkable waypoint", simulation.index);
      simulation.patrolGoalWarning = true;
    } else if (foundGoal) {
      simulation.patrolGoalWarning = false;
    }
  }
}

function restoreGarrisonPatrolRoute(simulation) {
  if (
    (isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId) ||
    !Array.isArray(simulation.patrolRoute) ||
    simulation.patrolRoute.length === 0
  ) {
    return false;
  }
  simulation.route = simulation.patrolRoute;
  simulation.loopRoute = true;
  simulation.routeIndex =
    (
      (
        Number.isFinite(simulation.garrisonRouteIndex)
          ? Math.trunc(simulation.garrisonRouteIndex)
          : Number.isFinite(simulation.routeIndex)
            ? Math.trunc(simulation.routeIndex)
            : 0
      ) + simulation.route.length
    ) % simulation.route.length;
  simulation.loopRoute = true;
  simulation.stationaryAtGoal = false;
  const target = simulation.route[simulation.routeIndex];
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pauseRemaining = 0;
  return true;
}

function clampInteriorPosition(simulation) {
  if (
    (simulation.isCentralDefender && !simulation.homeCastleId) ||
    (simulation.homeCastleId && simulation.garrisonLevel === "ground") ||
    simulation.wallPatrolMode ||
    simulation.targetCastleId ||
    ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState) ||
    !(
      simulation.occupationGarrison ||
      (
        simulation.isCentralDefender &&
        !simulation.homeCastleId
      )
    )
  ) return;
  const interiorLimit = simulation.centralInteriorLimit ?? 25;
  const centerX = simulation.centralCastleX ?? 0;
  const centerZ = simulation.centralCastleZ ?? 0;
  simulation.x = Math.max(
    centerX - interiorLimit,
    Math.min(centerX + interiorLimit, simulation.x),
  );
  simulation.z = Math.max(
    centerZ - interiorLimit,
    Math.min(centerZ + interiorLimit, simulation.z),
  );
  simulation.goalX = Math.max(
    centerX - interiorLimit,
    Math.min(centerX + interiorLimit, simulation.goalX),
  );
  simulation.goalZ = Math.max(
    centerZ - interiorLimit,
    Math.min(centerZ + interiorLimit, simulation.goalZ),
  );
}

function syncGarrisonGate(simulation, boxes) {
  const castleId = simulation.departingSource && simulation.sourceCastleId
    ? simulation.sourceCastleId
    : simulation.homeCastleId && simulation.garrisonLevel === "ground"
    ? simulation.homeCastleId
    : simulation.isCentralDefender && !simulation.homeCastleId && !simulation.wallPatrolMode
      ? "central"
      : null;
  if (
    !castleId ||
    !simulation.navigation ||
    !Array.isArray(boxes)
  ) return;
  const gate = boxes.find((box) => box.castleId === castleId);
  const navigationBoxes = simulation.navigation.boxes ?? [];
  const wasClosed = navigationBoxes.some((box) => box.castleId === castleId);
  if (Boolean(gate) === wasClosed) return;
  simulation.navigation.boxes = navigationBoxes.filter(
    (box) => box.castleId !== castleId,
  );
  if (gate) simulation.navigation.boxes.push(gate);
  simulation.path = [];
  simulation.pathGoalKey = "";
}

function syncGarrisonNavigation(simulation, state) {
  if (!simulation.navigation) return;
  if (state.navigationPatrolBuildingBoxes !== undefined) {
    simulation.navigation.patrolBuildingBoxes = state.navigationPatrolBuildingBoxes;
    simulation.navigation.avoidPatrolBuildings = false;
  }
  if (state.navigationGarrisonInterior !== undefined) {
    simulation.navigation.garrisonInterior = state.navigationGarrisonInterior;
  }
}

function syncGarrisonTransition(simulation, state) {
  const sameRouteVersion =
    state.garrisonRouteVersion === undefined ||
    state.garrisonRouteVersion === simulation.garrisonRouteVersion;
  if (
    !state.occupationGarrison ||
    !state.homeCastleId ||
    (
      simulation.occupationGarrison &&
      simulation.homeCastleId === state.homeCastleId &&
      !simulation.targetCastleId &&
      sameRouteVersion
    )
  ) return false;

  simulation.homeCastleId = state.homeCastleId;
  simulation.targetCastleId = null;
  simulation.occupationGarrison = true;
  simulation.garrisonLevel = state.garrisonLevel ?? "ground";
  simulation.garrisonSpawnIndex = state.garrisonSpawnIndex ?? 0;
  simulation.garrisonRouteIndex = state.garrisonRouteIndex ?? 0;
  simulation.garrisonRouteVersion = state.garrisonRouteVersion;
  syncGarrisonNavigation(simulation, state);
  simulation.route = Array.isArray(state.garrisonRoute)
    ? state.garrisonRoute
    : [];
  simulation.patrolRoute = simulation.route.slice();
  simulation.routeIndex = simulation.route.length > 0
    ? (
        Math.trunc(simulation.garrisonRouteIndex) +
        simulation.route.length
      ) % simulation.route.length
    : 0;
  simulation.garrisonRouteIndex = simulation.routeIndex;
  simulation.routeDirection = 1;
  simulation.loopRoute = true;
  simulation.stationaryAtGoal = false;
  simulation.anchorX = state.anchorX ?? state.x ?? simulation.x;
  simulation.anchorZ = state.anchorZ ?? state.z ?? simulation.z;
  simulation.centralCastleX = state.centralCastleX ?? 0;
  simulation.centralCastleZ = state.centralCastleZ ?? 0;
  simulation.centralWallExtent = state.centralWallExtent;
  simulation.centralInteriorLimit = state.centralInteriorLimit;
  simulation.castleRotationCosine = state.castleRotationCosine ?? 1;
  simulation.castleRotationSine = state.castleRotationSine ?? 0;
  simulation.wallPatrolMode = simulation.garrisonLevel === "wall";
  simulation.groundLockedY = simulation.wallPatrolMode
    ? state.groundLockedY ?? simulation.groundY
    : null;
  simulation.goalX = state.goalX ?? simulation.goalX;
  simulation.goalZ = state.goalZ ?? simulation.goalZ;
  simulation.aiState = simulation.wallPatrolMode
    ? "outlying-wall-patrol"
    : "outlying-ground-patrol";
  simulation.castleTarget = null;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pauseRemaining = 0;
  return true;
}

function syncCentralGarrisonTransition(simulation, state) {
  if (
    !state.occupationGarrison ||
    state.homeCastleId ||
    state.targetCastleId
  ) return false;
  const needsTransition =
    Boolean(simulation.targetCastleId) ||
    !simulation.occupationGarrison ||
    Boolean(state.wallPatrolMode) !== Boolean(simulation.wallPatrolMode) ||
    (state.wallPatrolMode && simulation.route.length === 0);
  if (!needsTransition) return false;
  simulation.targetCastleId = null;
  simulation.occupationGarrison = true;
  simulation.homeCastleId = null;
  syncGarrisonNavigation(simulation, state);
  simulation.isCentralDefender = true;
  simulation.wallPatrolMode = Boolean(state.wallPatrolMode);
  simulation.wallSide = state.wallSide ?? simulation.wallSide;
  simulation.wallPatrolDirection =
    state.wallPatrolDirection === -1 ? -1 : 1;
  simulation.routeDirection = simulation.wallPatrolDirection;
  simulation.groundLockedY = simulation.wallPatrolMode
    ? state.groundLockedY ?? simulation.groundY
    : null;
  simulation.aiState = simulation.wallPatrolMode
    ? "wall-patrol"
    : "solo-patrol";
  simulation.taskPhase = "travel";
  simulation.combatTarget = null;
  simulation.combatPatrolRouteIndex = null;
  simulation.combatActive = false;
  simulation.actionTargetIndex = -1;
  simulation.targetIndex = -1;
  simulation.action = null;
  simulation.structureAction = null;
  simulation.route = simulation.wallPatrolMode
    ? (
        Array.isArray(state.centralWallRoute)
          ? state.centralWallRoute
          : []
      )
    : [];
  if (isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId) {
    simulation.patrolRoute = [];
  }
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.routeIndex =
    simulation.wallPatrolMode && simulation.route.length > 0
      ? getNearestWallPatrolRouteIndex(
          simulation.route,
          simulation.x,
          simulation.z,
          simulation.routeDirection,
        )
      : 0;
  if (simulation.wallPatrolMode) {
    simulation.wallPatrolRouteIndex = simulation.routeIndex;
  }
  simulation.loopRoute = simulation.wallPatrolMode;
  simulation.stationaryAtGoal = false;
  simulation.pauseRemaining = 0;
  simulation.anchorX = state.anchorX ?? 0;
  simulation.anchorZ = state.anchorZ ?? 0;
  simulation.centralCastleX = state.centralCastleX ?? 0;
  simulation.centralCastleZ = state.centralCastleZ ?? 0;
  simulation.centralInteriorLimit =
    state.centralInteriorLimit ?? simulation.centralInteriorLimit ?? 25;
  if (simulation.wallPatrolMode && simulation.route.length > 0) {
    const point = simulation.route[
      simulation.routeIndex % simulation.route.length
    ];
    simulation.goalX = point.x;
    simulation.goalZ = point.z;
  } else {
    chooseWanderGoal(simulation);
  }
  return true;
}

function clearPassableCastleGate(simulation, castleId) {
  if (!simulation.navigation || !castleId) return false;
  const boxes = simulation.navigation.boxes ?? [];
  const hasGateBoxes = boxes.some((box) => box.castleId === castleId);
  const hasCentralDoors =
    castleId === "central" && simulation.navigation.doorRectangles?.length > 0;
  if (hasGateBoxes) {
    simulation.navigation.boxes = boxes.filter((box) => box.castleId !== castleId);
  }
  if (hasCentralDoors) simulation.navigation.doorRectangles = [];
  const sightBoxes = simulation.dynamicLineOfSightBoxes ?? [];
  if (sightBoxes.some((box) => box.castleId === castleId)) {
    simulation.dynamicLineOfSightBoxes = sightBoxes.filter((box) => box.castleId !== castleId);
  }
  return hasGateBoxes || hasCentralDoors;
}

function clampWallPosition(simulation) {
  if (!simulation.wallPatrolMode) return;
  if (simulation.homeCastleId) {
    const constrained = constrainOutlyingCastleWallPoint(
      {
        x: simulation.centralCastleX ?? 0,
        z: simulation.centralCastleZ ?? 0,
        wallHalfExtent: simulation.centralWallExtent,
        rotationCosine: simulation.castleRotationCosine ?? 1,
        rotationSine: simulation.castleRotationSine ?? 0,
      },
      simulation.x,
      simulation.z,
    );
    simulation.x = constrained.x;
    simulation.z = constrained.z;
    simulation.groundY = simulation.groundLockedY ?? simulation.groundY;
    simulation.groundLockedY = simulation.groundY;
    return;
  }
  const centerX = simulation.centralCastleX ?? 0;
  const centerZ = simulation.centralCastleZ ?? 0;
  const halfExtent =
    simulation.centralWallExtent ??
    (simulation.centralInteriorLimit ?? 25) + 5;
  const x = simulation.x - centerX;
  const z = simulation.z - centerZ;
  const routeLength = simulation.route?.length ?? 0;
  const routeIndex =
    (
      (
        Number.isFinite(simulation.routeIndex)
          ? Math.trunc(simulation.routeIndex)
          : 0
      ) + routeLength
    ) % Math.max(1, routeLength);
  const routeDirection = simulation.routeDirection < 0 ? -1 : 1;
  const previous = routeLength > 0
    ? simulation.route[
        (routeIndex - routeDirection + routeLength) % routeLength
      ]
    : null;
  const target = routeLength > 0 ? simulation.route[routeIndex] : null;
  let wallSide = simulation.wallSide;
  if (
    previous &&
    target &&
    !simulation.homeCastleId
  ) {
    const arrivedAtTarget =
      Math.hypot(
        simulation.x - target.x,
        simulation.z - target.z,
      ) <= 0.35;
    if (arrivedAtTarget) {
      const next = simulation.route[
        (routeIndex + routeDirection + routeLength) % routeLength
      ];
      if (next) {
        wallSide = Math.abs(next.z - target.z) < 0.01
          ? (target.z < centerZ ? 0 : 1)
          : (next.x > target.x ? 2 : 3);
      }
    } else if (Math.abs(target.z - previous.z) < 0.01) {
      wallSide = target.z < centerZ ? 0 : 1;
    } else if (Math.abs(target.x - previous.x) < 0.01) {
      wallSide = target.x > centerX ? 2 : 3;
    }
  } else if (previous && target) {
    wallSide = Math.abs(target.z - previous.z) < 0.01
      ? (target.z < centerZ ? 0 : 1)
      : (target.x > centerX ? 2 : 3);
  }
  simulation.wallSide = wallSide;
  if (wallSide === 0) {
    simulation.x = Math.max(
      centerX - halfExtent,
      Math.min(centerX + halfExtent, simulation.x),
    );
    simulation.z = centerZ - halfExtent;
    return;
  } else if (wallSide === 1) {
    simulation.x = Math.max(
      centerX - halfExtent,
      Math.min(centerX + halfExtent, simulation.x),
    );
    simulation.z = centerZ + halfExtent;
    return;
  } else if (wallSide === 2) {
    simulation.x = centerX + halfExtent;
    simulation.z = Math.max(
      centerZ - halfExtent,
      Math.min(centerZ + halfExtent, simulation.z),
    );
    return;
  } else if (wallSide === 3) {
    simulation.x = centerX - halfExtent;
    simulation.z = Math.max(
      centerZ - halfExtent,
      Math.min(centerZ + halfExtent, simulation.z),
    );
    return;
  } else {
    const distances = [
      Math.abs(x + halfExtent),
      Math.abs(x - halfExtent),
      Math.abs(z + halfExtent),
      Math.abs(z - halfExtent),
    ];
    const nearest = distances.indexOf(Math.min(...distances));
    if (nearest === 0) simulation.x = centerX - halfExtent;
    else if (nearest === 1) simulation.x = centerX + halfExtent;
    else if (nearest === 2) simulation.z = centerZ - halfExtent;
    else simulation.z = centerZ + halfExtent;
  }
  simulation.groundY = simulation.groundLockedY ?? simulation.groundY;
  simulation.groundLockedY = simulation.groundY;
}

function clampWallPositionForOffscreenNPC(simulation) {
  if (
    simulation.wallPatrolMode &&
    !simulation.homeCastleId &&
    simulation.weaponType >= 2
  ) return;
  clampWallPosition(simulation);
}

function getCastleLocalPoint(simulation, x, z) {
  const deltaX = x - (simulation.centralCastleX ?? 0);
  const deltaZ = z - (simulation.centralCastleZ ?? 0);
  const cosine = simulation.castleRotationCosine ?? 1;
  const sine = simulation.castleRotationSine ?? 0;
  return {
    x: cosine * deltaX - sine * deltaZ,
    z: sine * deltaX + cosine * deltaZ,
  };
}

function getCastleWorldPoint(simulation, localX, localZ) {
  const cosine = simulation.castleRotationCosine ?? 1;
  const sine = simulation.castleRotationSine ?? 0;
  return {
    x:
      (simulation.centralCastleX ?? 0) +
      cosine * localX +
      sine * localZ,
    z:
      (simulation.centralCastleZ ?? 0) -
      sine * localX +
      cosine * localZ,
  };
}

function updateWallDefenderHeading(simulation, target) {
  if (!simulation.wallPatrolMode || simulation.weaponType < 2) return;
  let outwardX;
  let outwardZ;
  if (target?.alive) {
    outwardX = target.x - simulation.x;
    outwardZ = target.z - simulation.z;
  } else if (simulation.homeCastleId) {
    const local = getCastleLocalPoint(
      simulation,
      simulation.x,
      simulation.z,
    );
    const extent = simulation.centralWallExtent ?? 30;
    const distances = [
      Math.abs(local.z + extent),
      Math.abs(local.z - extent),
      Math.abs(local.x - extent),
      Math.abs(local.x + extent),
    ];
    const side = distances.indexOf(Math.min(...distances));
    const localX =
      side === 2 ? 1 :
      side === 3 ? -1 :
      0;
    const localZ =
      side === 0 ? -1 :
      side === 1 ? 1 :
      0;
    const cosine = simulation.castleRotationCosine ?? 1;
    const sine = simulation.castleRotationSine ?? 0;
    outwardX = cosine * localX + sine * localZ;
    outwardZ = -sine * localX + cosine * localZ;
  } else {
    if (simulation.wallSide === 0) {
      outwardX = 0;
      outwardZ = -1;
    } else if (simulation.wallSide === 1) {
      outwardX = 0;
      outwardZ = 1;
    } else if (simulation.wallSide === 2) {
      outwardX = 1;
      outwardZ = 0;
    } else {
      outwardX = -1;
      outwardZ = 0;
    }
  }
  if (Math.hypot(outwardX, outwardZ) > 0.001) {
    simulation.heading = Math.atan2(-outwardX, -outwardZ);
  }
}

function getExpeditionSourceBypassWaypoint(simulation, target) {
  if (
    simulation.departingSource ||
    simulation.expeditionSourceBypassComplete ||
    !simulation.sourceCastleId ||
    !Number.isFinite(simulation.expeditionSourceX) ||
    !target
  ) return null;
  const deltaX = simulation.x - simulation.expeditionSourceX;
  const deltaZ = simulation.z - simulation.expeditionSourceZ;
  const cosine = simulation.expeditionSourceRotationCosine ?? 1;
  const sine = simulation.expeditionSourceRotationSine ?? 0;
  const localX = cosine * deltaX - sine * deltaZ;
  const localZ = sine * deltaX + cosine * deltaZ;
  const extent = (simulation.expeditionSourceExtent ?? 30) + 12;
  if (
    Math.abs(localX) > extent - 0.1 ||
    localZ < -extent + 0.1
  ) return null;
  const targetDeltaX = target.x - simulation.expeditionSourceX;
  const targetDeltaZ = target.z - simulation.expeditionSourceZ;
  const targetLocalX = cosine * targetDeltaX - sine * targetDeltaZ;
  const cornerX = targetLocalX >= 0 ? extent : -extent;
  return {
    x:
      simulation.expeditionSourceX +
      cosine * cornerX +
      sine * (-extent),
    z:
      simulation.expeditionSourceZ +
      -sine * cornerX +
      cosine * (-extent),
  };
}

function getOutlyingWallPath(simulation) {
  const goal = { x: simulation.goalX, z: simulation.goalZ };
  const startLocal = getCastleLocalPoint(
    simulation,
    simulation.x,
    simulation.z,
  );
  const goalLocal = getCastleLocalPoint(simulation, goal.x, goal.z);
  const extent = simulation.centralWallExtent ?? 25;
  const sideDistances = (local) => [
    Math.abs(local.z + extent),
    Math.abs(local.z - extent),
    Math.abs(local.x - extent),
    Math.abs(local.x + extent),
  ];
  const startDistances = sideDistances(startLocal);
  const goalDistances = sideDistances(goalLocal);
  const startSide = startDistances.indexOf(Math.min(...startDistances));
  const goalSide = goalDistances.indexOf(Math.min(...goalDistances));
  if (startSide === goalSide) return [goal];
  const cornerX =
    startSide === 2 || startSide === 3
      ? startLocal.x
      : goalLocal.x;
  const cornerZ =
    startSide === 0 || startSide === 1
      ? startLocal.z
      : goalLocal.z;
  return [
    getCastleWorldPoint(simulation, cornerX, cornerZ),
    goal,
  ];
}

function updateOffscreenRecruitRockDefense(simulation, delta) {
  const assignment = simulation.outlyingRecruitRockAssignment;
  if (!assignment || !simulation.homeCastleId || !simulation.wallPatrolMode) return false;
  const target = combatantsByIndex.get(assignment.targetIndex);
  if (
    !target?.alive ||
    (
      !target.playerRecruited &&
      !(
        target.isPlayer &&
        (target.testEnemyMode || assignment.playerIsEnemy === true)
      )
    ) ||
    (target.generation ?? 0) !== assignment.targetGeneration ||
    areAlliedFactions(target.faction, simulation.faction)
  ) return false;
  const castle = {
    x: simulation.centralCastleX,
    z: simulation.centralCastleZ,
    wallHalfExtent: simulation.centralWallExtent,
    rotationCosine: simulation.castleRotationCosine,
    rotationSine: simulation.castleRotationSine,
  };
  const position = getOutlyingRockThrowPosition(castle, target, assignment.rank);
  simulation.gateRockCooldown = Math.max(0, (simulation.gateRockCooldown ?? 0) - delta);
  simulation.attackCooldown = Math.max(0, (simulation.attackCooldown ?? 0) - delta);
  simulation.actionCooldown = Math.max(0, (simulation.actionCooldown ?? 0) - delta);
  simulation.attackTimer = Math.max(0, (simulation.attackTimer ?? 0) - delta);
  simulation.aiState = "outlying-gate-rock-defense";
  simulation.goalX = position.x;
  simulation.goalZ = position.z;
  if (Math.hypot(position.x - simulation.x, position.z - simulation.z) > 0.7) {
    const route = simulation.route;
    const routeIndex = simulation.routeIndex;
    const garrisonRouteIndex = simulation.garrisonRouteIndex;
    simulation.route = getOutlyingWallPath(simulation);
    simulation.routeIndex = 0;
    updateWallRoutePatrol(simulation, delta);
    simulation.route = route;
    simulation.routeIndex = routeIndex;
    simulation.garrisonRouteIndex = garrisonRouteIndex;
    return true;
  }
  simulation.moving = false;
  simulation.heading = Math.atan2(-(target.x - simulation.x), -(target.z - simulation.z));
  if (simulation.gateRockCooldown <= 0 && !(simulation.guardTimer > 0)) {
    simulation.worldAction = {
      type: "gate-rock",
      targetIndex: target.index,
      targetGeneration: target.generation ?? 0,
      outlyingRecruitDefense: true,
    };
    simulation.gateRockCooldown = runtimeTuning.gateRockCooldown[0] +
      randomFor(simulation) * (runtimeTuning.gateRockCooldown[1] - runtimeTuning.gateRockCooldown[0]);
    simulation.attackTimer = 0.5;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
  }
  return true;
}

function hasNomadInvasionOrder(simulation) {
  return !(isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId) &&
    Number.isInteger(simulation.nomadInvasionBatchId) &&
    simulation.nomadInvasionBatchId >= 0 &&
    ["travel", "wait", "raid"].includes(simulation.nomadInvasionMode);
}

function getVillageRaidSiegeGoal(simulation) {
  const castle = banditCastleZones[0];
  if (
    !simulation.villageHuntActive ||
    !castle ||
    areAlliedFactions(simulation.faction, castle.faction)
  ) return false;
  writeBanditCastleApproachGoal(
    banditVillageSiegeGoal,
    simulation.campRaidVillageX ?? 0,
    simulation.campRaidVillageZ ?? 0,
    castle,
  );
  return true;
}

function setNomadInvasionOrderGoal(simulation) {
  if (!hasNomadInvasionOrder(simulation)) return false;
  const mode = simulation.nomadInvasionMode;
  if (mode === "raid") {
    updateBanditVillageRaidGoal(simulation, simulation.villageWorkPoints);
  }
  const wandering = mode === "raid" &&
    Number.isSafeInteger(simulation.villageRaidWanderStep);
  const goalX = mode === "raid"
    ? wandering ? simulation.villageRaidWanderX : simulation.campRaidVillageX
    : simulation.nomadInvasionGoalX;
  const goalZ = mode === "raid"
    ? wandering ? simulation.villageRaidWanderZ : simulation.campRaidVillageZ
    : simulation.nomadInvasionGoalZ;
  const advanceToSiege = mode === "raid" &&
    !simulation.combatTarget?.alive &&
    getVillageRaidSiegeGoal(simulation);
  const orderedGoalX = advanceToSiege ? banditVillageSiegeGoal.x : goalX;
  const orderedGoalZ = advanceToSiege ? banditVillageSiegeGoal.z : goalZ;
  if (!Number.isFinite(orderedGoalX) || !Number.isFinite(orderedGoalZ)) {
    throw new Error("Nomad invasion requires a finite destination.");
  }
  const aiState = mode === "raid"
    ? "village-raid"
    : mode === "wait"
      ? "nomad-invasion-wait"
      : "nomad-invasion-travel";
  if (
    simulation.goalX !== orderedGoalX ||
    simulation.goalZ !== orderedGoalZ ||
    simulation.aiState !== aiState ||
    simulation.route.length > 0
  ) {
    simulation.path.length = 0;
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    simulation.route.length = 0;
    simulation.routeIndex = 0;
    simulation.loopRoute = false;
  }
  simulation.aiState = aiState;
  simulation.goalX = orderedGoalX;
  simulation.goalZ = orderedGoalZ;
  simulation.taskPhase = "travel";
  simulation.taskTimer = 0;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  return true;
}

function setBanditCampOrderGoal(simulation) {
  if (
    !Number.isInteger(simulation.banditCampId) ||
    (simulation.banditCampMode !== "village-raid" &&
      simulation.banditCampMode !== "return")
  ) {
    return false;
  }
  const returning = simulation.banditCampMode === "return";
  if (!returning) updateBanditVillageRaidGoal(simulation, simulation.villageWorkPoints);
  const wandering = Number.isSafeInteger(simulation.villageRaidWanderStep);
  const goalX = returning ? simulation.campX :
    wandering ? simulation.villageRaidWanderX : simulation.campRaidVillageX;
  const goalZ = returning ? simulation.campZ :
    wandering ? simulation.villageRaidWanderZ : simulation.campRaidVillageZ;
  const advanceToSiege = !returning &&
    !simulation.combatTarget?.alive &&
    getVillageRaidSiegeGoal(simulation);
  const orderedGoalX = advanceToSiege ? banditVillageSiegeGoal.x : goalX;
  const orderedGoalZ = advanceToSiege ? banditVillageSiegeGoal.z : goalZ;
  if (!Number.isFinite(orderedGoalX) || !Number.isFinite(orderedGoalZ)) return false;
  const aiState = returning ? "camp-return" : "village-raid";
  if (
    simulation.goalX !== orderedGoalX ||
    simulation.goalZ !== orderedGoalZ ||
    simulation.aiState !== aiState ||
    simulation.route.length > 0
  ) {
    simulation.path.length = 0;
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    simulation.route.length = 0;
    simulation.routeIndex = 0;
    simulation.loopRoute = false;
  }
  simulation.aiState = aiState;
  simulation.goalX = orderedGoalX;
  simulation.goalZ = orderedGoalZ;
  simulation.taskPhase = "travel";
  simulation.taskTimer = 0;
  simulation.campActivity = null;
  simulation.campTaskPhase = "travel";
  simulation.campTaskTimer = 0;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  return true;
}

function chooseGoal(simulation) {
  if (hasNomadInvasionOrder(simulation)) {
    return setNomadInvasionOrderGoal(simulation);
  }
  if (
    Number.isInteger(simulation.banditCampId) &&
    (simulation.banditCampMode === "village-raid" ||
      simulation.banditCampMode === "return")
  ) {
    return setBanditCampOrderGoal(simulation);
  }
  if (simulation.playerRecruited) {
    const leader = combatants.find((candidate) => candidate.isPlayer && candidate.alive);
    if (!leader) return false;
    const siege = simulation.playerRecruitSiegeTarget;
    if (siege && isPlayerRecruitSiegeActive(siege, leader.x, leader.z)) {
      simulation.aiState = "recruit-siege";
      simulation.taskPhase = "travel";
      simulation.pauseRemaining = 0;
      simulation.stationaryAtGoal = false;
      if (Math.hypot(siege.goalX - simulation.x, siege.goalZ - simulation.z) <= siege.attackRadius) {
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.moving = false;
        simulation.heading = Math.atan2(-(siege.x - simulation.x), -(siege.z - simulation.z));
        if (!(simulation.guardTimer > 0) && simulation.actionCooldown <= 0 && (simulation.gateAttackCooldown ?? 0) <= 0) {
          if (simulation.primaryWeaponType >= 2 && simulation.weaponType >= 2) {
            simulation.weaponType = 0;
            simulation.rangedDrawTimer = 0;
            simulation.pendingSidearm = false;
          }
          simulation.actionCooldown = 3.5;
          simulation.gateAttackCooldown = 3.5;
          simulation.structureAction = {
            targetCastleId: siege.targetCastleId,
            targetType: siege.targetType,
            recruitOrderRevision: siege.revision,
          };
          simulation.attackTimer = 0.5;
          simulation.attackResolved = true;
          simulation.attackTargetIndex = -1;
        }
        return false;
      }
      if (simulation.goalX !== siege.goalX || simulation.goalZ !== siege.goalZ) {
        simulation.path = [];
        simulation.pathGoalKey = "";
      }
      simulation.goalX = siege.goalX;
      simulation.goalZ = siege.goalZ;
      return true;
    }
    simulation.aiState = "follow-player";
    simulation.taskPhase = "travel";
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = false;
    simulation.route = [];
    if (Math.hypot(leader.x - simulation.x, leader.z - simulation.z) <= PLAYER_RECRUIT_FOLLOW_RANGE) {
      simulation.goalX = leader.x;
      simulation.goalZ = leader.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
      return false;
    }
    if (
      !Number.isFinite(simulation.goalX) ||
      !Number.isFinite(simulation.goalZ) ||
      Math.hypot(leader.x - simulation.goalX, leader.z - simulation.goalZ) > 4
    ) {
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.goalX = leader.x;
    simulation.goalZ = leader.z;
    return true;
  }
  const continuousDefender =
    simulation.occupationGarrison ||
    simulation.isCentralDefender ||
    simulation.homeCastleId;
  if (continuousDefender && !isNomadOccupationGroundPatrol(simulation)) {
    simulation.pauseRemaining = 0;
  }
  if (simulation.pauseRemaining > 0) return false;
  if (isNomadOccupationGroundPatrol(simulation) &&
      simulation.stationaryAtGoal && simulation.route.length === 0) {
    simulation.stationaryAtGoal = false;
    chooseWanderGoal(simulation);
  }
  if (
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    !hasCrossedCentralGate(simulation.z, simulation.centralGateDoorZ) &&
    simulation.expeditionSourceGateOpen === false &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    simulation.aiState = "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.route = [];
    return true;
  }
  if (
    simulation.departingSource &&
    simulation.sourceCastleId &&
    simulation.sourceCastleId !== "central" &&
    simulation.expeditionSourceGateOpen === false &&
    simulation.insideOutlyingCastleIds?.includes(
      simulation.sourceCastleId,
    ) &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    const guardDistance = Math.hypot(
      simulation.gateGuardX - simulation.x,
      simulation.gateGuardZ - simulation.z,
    );
    simulation.aiState =
      guardDistance <= 0.8 ? "gate-guard" : "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.route = [];
    return true;
  }
  if (
    simulation.isCentralDefender &&
    simulation.profession !== "recruiter" &&
    simulation.gateUnderAttack &&
    !simulation.forcedInteriorEngagement &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    !simulation.wallPatrolMode &&
    !["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState) &&
    simulation.weaponType < 2 &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    const atGateGuard =
      simulation.aiState === "gate-guard" &&
      Math.hypot(
        simulation.gateGuardX - simulation.x,
        simulation.gateGuardZ - simulation.z,
      ) <= 0.8;
    if (atGateGuard) {
      simulation.routeDirection =
        simulation.routeDirection < 0 ? 1 : -1;
      simulation.goalX =
        simulation.gateGuardX + simulation.routeDirection * 3.5;
    } else {
      simulation.goalX = simulation.gateGuardX;
    }
    simulation.goalZ = simulation.gateGuardZ;
    return true;
  }
  if (
    simulation.wallPatrolMode &&
    (!Array.isArray(simulation.route) || simulation.route.length === 0)
  ) {
    const extent = simulation.centralWallExtent ?? 30;
    const localPosition = getCastleLocalPoint(
      simulation,
      simulation.x,
      simulation.z,
    );
    const side = Number.isInteger(simulation.wallSide) &&
      simulation.wallSide >= 0 &&
      simulation.wallSide <= 3
      ? simulation.wallSide
      : (
          Math.abs(Math.abs(localPosition.x) - extent) >=
          Math.abs(Math.abs(localPosition.z) - extent)
            ? localPosition.z < 0 ? 0 : 1
            : localPosition.x > 0 ? 2 : 3
        );
    if (side < 2) {
      const z = side === 0 ? -extent : extent;
      simulation.route = [
        getCastleWorldPoint(simulation, -extent, z),
        getCastleWorldPoint(simulation, extent, z),
      ];
    } else {
      const x = side === 2 ? extent : -extent;
      simulation.route = [
        getCastleWorldPoint(simulation, x, -extent),
        getCastleWorldPoint(simulation, x, extent),
      ];
    }
    simulation.routeIndex =
      simulation.routeDirection < 0 ? simulation.route.length - 1 : 0;
    simulation.loopRoute = true;
    simulation.stationaryAtGoal = false;
  }
  if (
    simulation.castleTarget &&
    (
      simulation.targetCastleId ||
      simulation.aiState === "close-gate" ||
      simulation.aiState === "open-gate" ||
      simulation.aiState === "repair-gate"
    ) &&
    !simulation.wallPatrolMode
  ) {
    const pathTarget =
      getExpeditionSourceBypassWaypoint(
        simulation,
        simulation.castleTarget,
      ) ?? simulation.castleTarget;
    simulation.goalX = pathTarget.x;
    simulation.goalZ = pathTarget.z;
    return true;
  }
  if (simulation.route.length > 0) {
    const routeIndex =
      (
        (
          Number.isFinite(simulation.routeIndex)
            ? Math.trunc(simulation.routeIndex)
            : 0
        ) + simulation.route.length
      ) % simulation.route.length;
    const target = simulation.route[routeIndex];
    if (
      !target || !Number.isFinite(target.x) || !Number.isFinite(target.z) ||
      (
        simulation.navigation?.avoidPatrolBuildings &&
        !isOutdoorPatrolGoal(simulation.navigation, target.x, target.z)
      )
    ) {
      if (simulation.homeCastleId && simulation.navigation?.avoidPatrolBuildings) {
        simulation.routeIndex =
          (routeIndex + simulation.routeDirection + simulation.route.length) % simulation.route.length;
        simulation.garrisonRouteIndex = simulation.routeIndex;
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.goalX = simulation.x;
        simulation.goalZ = simulation.z;
        return false;
      }
      if (target && simulation.navigation?.avoidPatrolBuildings) {
        simulation.route.splice(routeIndex, 1);
        simulation.patrolRoute = simulation.route;
      } else {
        simulation.route = [];
      }
      if (simulation.route.length > 0) {
        simulation.routeIndex = routeIndex % simulation.route.length;
        simulation.path = [];
        simulation.pathGoalKey = "";
      } else {
        chooseWanderGoal(simulation);
      }
      return false;
    }
    simulation.goalX = target.x;
    simulation.goalZ = target.z;
  } else if (
    !Number.isFinite(simulation.goalX) ||
    !Number.isFinite(simulation.goalZ) ||
    (
      simulation.navigation?.avoidPatrolBuildings &&
      !isOutdoorPatrolGoal(simulation.navigation, simulation.goalX, simulation.goalZ)
    )
  ) {
    chooseWanderGoal(simulation);
    simulation.pauseRemaining = 0;
  }
  return true;
}

function continuousDefenderPatrol(simulation) {
  return Boolean(
    simulation.occupationGarrison ||
    simulation.isCentralDefender ||
    simulation.homeCastleId
  );
}

function updateOutlyingGroundPatrol(simulation, delta) {
  if (
    !simulation.homeCastleId ||
    simulation.wallPatrolMode ||
    ["move-to-gate-guard", "gate-guard"].includes(simulation.aiState) ||
    !Array.isArray(simulation.route) ||
    simulation.route.length === 0
  ) {
    return false;
  }
  const centralGroundDefender =
    !simulation.homeCastleId && simulation.isCentralDefender;
  if (
    simulation.homeCastleId &&
    !isInsideGarrisonInterior(
      simulation.navigation ?? {},
      simulation.x,
      simulation.z,
    )
  ) {
    return false;
  }
  if (holdNomadOccupationPatrol(simulation, 0)) return true;
  const routeIndex =
    (
      (
        Number.isFinite(simulation.routeIndex)
          ? Math.trunc(simulation.routeIndex)
          : 0
      ) + simulation.route.length
    ) % simulation.route.length;
  let target = simulation.route[routeIndex];
  if (
    !target ||
    (
      simulation.homeCastleId &&
      !isInsideGarrisonInterior(
        simulation.navigation ?? {},
        target.x,
        target.z,
      )
    )
  ) {
    return false;
  }
  simulation.routeIndex = routeIndex;
  simulation.garrisonRouteIndex = routeIndex;
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  let deltaX = target.x - simulation.x;
  let deltaZ = target.z - simulation.z;
  let distance = Math.hypot(deltaX, deltaZ);
  if (distance <= 0.35) {
    simulation.routeIndex =
      (routeIndex + simulation.routeDirection + simulation.route.length) %
      simulation.route.length;
    simulation.garrisonRouteIndex = simulation.routeIndex;
    if (isNomadOccupationGroundPatrol(simulation) &&
        startNomadOccupationPatrolPause(simulation, randomFor(simulation))) {
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      return true;
    }
    target = simulation.route[simulation.routeIndex];
    simulation.goalX = target.x;
    simulation.goalZ = target.z;
    deltaX = target.x - simulation.x;
    deltaZ = target.z - simulation.z;
    distance = Math.hypot(deltaX, deltaZ);
  }
  if (
    simulation.navigation?.avoidPatrolBuildings &&
    (
      !isOutdoorPatrolGoal(simulation.navigation, target.x, target.z) ||
      !isSegmentWalkable(simulation.navigation, simulation.x, simulation.z, target.x, target.z)
    )
  ) return false;
  if (distance > 0.0001) {
    const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
    simulation.x += deltaX / distance * step;
    simulation.z += deltaZ / distance * step;
    simulation.heading = Math.atan2(-deltaX, -deltaZ);
    simulation.moving = true;
    simulation.path = [{ x: target.x, z: target.z }];
    simulation.pathGoalKey =
      `${target.x.toFixed(1)}:${target.z.toFixed(1)}`;
  } else {
    simulation.moving = false;
    simulation.path = [];
  }
  if (
    !centralGroundDefender &&
    simulation.navigation?.garrisonInterior?.groundY !== undefined
  ) {
    simulation.groundY =
      simulation.navigation.garrisonInterior.groundY;
  }
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  return true;
}

function updateWallRoutePatrol(simulation, delta) {
  if (
    !simulation.wallPatrolMode ||
    !Array.isArray(simulation.route) ||
    simulation.route.length === 0
  ) {
    return false;
  }
  let routeIndex =
    (
      (
        Number.isFinite(simulation.routeIndex)
          ? Math.trunc(simulation.routeIndex)
          : 0
      ) + simulation.route.length
    ) % simulation.route.length;
  const centralRangedWallPatrol =
    !simulation.homeCastleId && simulation.weaponType >= 2;
  if (centralRangedWallPatrol && simulation.route.length > 1 &&
      !simulation.navigation?.centralWall) {
    routeIndex = getNearestWallPatrolRouteIndex(
      simulation.route,
      simulation.x,
      simulation.z,
      simulation.routeDirection,
    );
  }
  let target = simulation.route[routeIndex];
  let deltaX = target.x - simulation.x;
  let deltaZ = target.z - simulation.z;
  let distance = Math.hypot(deltaX, deltaZ);
  const routeArrivalDistance =
    simulation.homeCastleId || centralRangedWallPatrol ? 0.1 : 0.35;
  if (distance <= routeArrivalDistance) {
    routeIndex =
      (
        routeIndex +
        simulation.routeDirection +
        simulation.route.length
      ) % simulation.route.length;
    target = simulation.route[routeIndex];
    deltaX = target.x - simulation.x;
    deltaZ = target.z - simulation.z;
    distance = Math.hypot(deltaX, deltaZ);
  }
  if (centralRangedWallPatrol && simulation.route.length > 1) {
    const previous = simulation.route[
      (routeIndex - simulation.routeDirection + simulation.route.length) %
        simulation.route.length
    ];
    if (Math.abs(target.z - previous.z) < 0.01) {
      simulation.wallSide = target.z < (simulation.centralCastleZ ?? 0) ? 0 : 1;
    } else if (Math.abs(target.x - previous.x) < 0.01) {
      simulation.wallSide = target.x > (simulation.centralCastleX ?? 0) ? 2 : 3;
    }
  }
  if (!simulation.homeCastleId) {
    const centerX = simulation.centralCastleX ?? 0;
    const centerZ = simulation.centralCastleZ ?? 0;
    const extent =
      simulation.centralWallExtent ??
      (simulation.centralInteriorLimit ?? 25) + 5;
    const previousIndex =
      (
        routeIndex -
        simulation.routeDirection +
        simulation.route.length
      ) % simulation.route.length;
    const previous = simulation.route[previousIndex];
    const cornerTangentX =
      Math.abs(previous.z - target.z) < 0.01
        ? target.x - previous.x
        : 0;
    const cornerTangentZ =
      Math.abs(previous.x - target.x) < 0.01
        ? target.z - previous.z
        : 0;
    if (
      Math.abs(simulation.x - (centerX - extent)) <= 0.1 &&
      Math.abs(simulation.z - (centerZ + extent)) <= 0.1 &&
      Math.abs(cornerTangentX) > 0.01 &&
      Math.abs(cornerTangentZ) <= 0.01
    ) {
      simulation.wallSide = 1;
    }
  }
  simulation.routeIndex = routeIndex;
  simulation.garrisonRouteIndex = routeIndex;
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  if (simulation.navigation?.centralWall) {
    simulation.wallPatrolRouteIndex = routeIndex;
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = false;
    simulation.groundY = simulation.groundLockedY ?? simulation.groundY;
    if (ensurePath(simulation) === false) {
      simulation.moving = false;
      return true;
    }
    while (simulation.path.length > 0 &&
      Math.hypot(simulation.path[0].x - simulation.x,
        simulation.path[0].z - simulation.z) < 0.15) {
      simulation.path.shift();
    }
    const waypoint = simulation.path[0];
    simulation.moving = false;
    if (!waypoint) return true;
    deltaX = waypoint.x - simulation.x;
    deltaZ = waypoint.z - simulation.z;
    distance = Math.hypot(deltaX, deltaZ);
    if (distance <= 0.0001) return true;
    const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
    const nextX = simulation.x + deltaX / distance * step;
    const nextZ = simulation.z + deltaZ / distance * step;
    if (isSegmentWalkable(simulation.navigation, simulation.x, simulation.z, nextX, nextZ)) {
      simulation.x = nextX;
      simulation.z = nextZ;
      simulation.heading = Math.atan2(-deltaX, -deltaZ);
      simulation.moving = true;
    } else {
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      simulation.pathReplanRemaining = 0.5;
    }
    return true;
  }
  if (distance > 0.0001) {
    const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
    simulation.x += deltaX / distance * step;
    simulation.z += deltaZ / distance * step;
    simulation.heading = Math.atan2(-deltaX, -deltaZ);
    simulation.moving = true;
  } else {
    simulation.moving = false;
  }
  clampWallPositionForOffscreenNPC(simulation);
  simulation.path = [{ x: target.x, z: target.z }];
  simulation.pathGoalKey =
    `${target.x.toFixed(1)}:${target.z.toFixed(1)}`;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  return true;
}

function updateCentralGatePatrol(simulation, delta) {
  if (
    !simulation.isCentralDefender ||
    simulation.homeCastleId ||
    simulation.wallPatrolMode ||
    !simulation.gateUnderAttack ||
    simulation.weaponType >= 2 ||
    !Number.isFinite(simulation.gateGuardX) ||
    !Number.isFinite(simulation.gateGuardZ)
  ) {
    return false;
  }
  const direction = simulation.gatePatrolDirection < 0 ? -1 : 1;
  let targetX = simulation.gateGuardX + direction * 3.5;
  let deltaX = targetX - simulation.x;
  const deltaZ = simulation.gateGuardZ - simulation.z;
  let distance = Math.hypot(deltaX, deltaZ);
  if (distance <= 0.35) {
    simulation.gatePatrolDirection = -direction;
    targetX = simulation.gateGuardX - direction * 3.5;
    deltaX = targetX - simulation.x;
    distance = Math.hypot(deltaX, deltaZ);
  }
  simulation.aiState = "gate-guard";
  simulation.goalX = targetX;
  simulation.goalZ = simulation.gateGuardZ;
  const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
  if (distance > 0.0001) {
    simulation.x += deltaX / distance * step;
    simulation.z += deltaZ / distance * step;
    simulation.heading = Math.atan2(-deltaX, -deltaZ);
    simulation.moving = true;
  }
  simulation.path = [{ x: targetX, z: simulation.gateGuardZ }];
  simulation.pathGoalKey =
    `${targetX.toFixed(1)}:${simulation.gateGuardZ.toFixed(1)}`;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  return true;
}

function getCombatVisionRange(simulation, target) {
  const baseRange =
    (simulation.weaponType >= 2 && simulation.rangedVisionRange > 0
      ? simulation.rangedVisionRange
      : simulation.visionRange) ??
      (
        simulation.weaponType >= 2
          ? Math.max(18, simulation.rangedVisionRange ?? 50)
          : 28
      );
  return Math.max(
    0,
    baseRange + (target?.visibilityRange ?? 0),
  );
}

function getCombatDetectionRange(simulation, target) {
  return getCombatVisionRange(simulation, target);
}

function getCombatTargetDetectionDistance(simulation, target) {
  const deltaX = target.x - simulation.x;
  const deltaZ = target.z - simulation.z;
  if (
    (simulation.weaponType >= 2 &&
      target.homeCastleId &&
      target.garrisonLevel === "wall") ||
    simulation.homeCastleId &&
    (
      simulation.garrisonLevel === "ground" ||
      (simulation.garrisonLevel === "wall" && simulation.weaponType >= 2)
    )
  ) {
    return Math.hypot(
      deltaX,
      deltaZ,
      (target.groundY ?? 0) - (simulation.groundY ?? 0),
    );
  }
  return Math.hypot(deltaX, deltaZ);
}

function getCombatCellKey(x, z) {
  return `${Math.floor(x / COMBAT_CELL_SIZE)}:${Math.floor(z / COMBAT_CELL_SIZE)}`;
}

function rebuildCombatSpatialIndex() {
  combatSpatialIndex = new Map();
  for (const combatant of combatants) {
    if (!combatant.alive) continue;
    const key = getCombatCellKey(combatant.x, combatant.z);
    const cell = combatSpatialIndex.get(key);
    if (cell) cell.push(combatant);
    else combatSpatialIndex.set(key, [combatant]);
  }
  combatSpatialIndexDirty = false;
}

function applyTypedCombatantSnapshot(message) {
    if (!(message.values instanceof ArrayBuffer)) return;
    const fields = Array.isArray(message.fields) ? message.fields : [];
    if (fields.join("|") !== TYPED_COMBATANT_FIELDS_KEY) return;
    const values = new Float64Array(message.values);
    const stride = fields.length;
    const metadata = Array.isArray(message.metadata) ? message.metadata : [];
    if (stride === 0 || values.length % stride !== 0) return;
    combatantSyncGeneration += 1;
    hasCombatantSnapshot = true;
    combatants.length = 0;
    for (let offset = 0, row = 0; offset < values.length; offset += stride, row += 1) {
      const index = Math.trunc(values[offset + 0]);
      if (retiredNPCIndices.has(index)) continue;
      const meta = metadata[row] ?? {};
      const combatant = combatantsByIndex.get(index) ?? {};
      combatant.index = index;
      combatant.generation = meta.generation ?? 0;
      combatant.x = values[offset + 1];
      combatant.z = values[offset + 2];
      combatant.groundY = values[offset + 3];
      combatant.weaponType = values[offset + 4];
      combatant.visibilityRange = values[offset + 5];
      combatant.rangedVisionRange = values[offset + 6];
      combatant.alive = values[offset + 7] !== 0;
      combatant.enteredCity = values[offset + 8] !== 0;
      combatant.insideCentralCastle = values[offset + 9] !== 0;
      combatant.isCentralAttacker = values[offset + 10] !== 0;
      combatant.isDepartingCentralExpedition = values[offset + 11] !== 0;
      combatant.onCentralWall = values[offset + 12] !== 0;
      combatant.role = meta.role;
      combatant.refugeState = meta.refugeState;
      combatant.refugeCastleId = meta.refugeCastleId;
      combatant.faction = meta.faction;
      combatant.playerRecruited = meta.playerRecruited === true;
      combatant.occupationGarrison = meta.occupationGarrison === true;
      combatant.isPlayer = meta.isPlayer === true;
      combatant.isLordHorse = meta.isLordHorse === true;
      combatant.nomadRiderHeightOffset = meta.nomadRiderHeightOffset ?? 0;
      combatant.nomadMountRevision = meta.nomadMountRevision;
      combatant.nomadMounted = meta.nomadMounted === true;
      combatant.invulnerable = meta.invulnerable !== false;
      combatant.testEnemyMode = meta.testEnemyMode === true;
      combatant.motionVelocityX = meta.motionVelocityX ?? 0;
      combatant.motionVelocityZ = meta.motionVelocityZ ?? 0;
      combatant.moving = meta.moving ??
        (Math.hypot(combatant.motionVelocityX, combatant.motionVelocityZ) > 0.01);
      combatant.targetIndex = meta.targetIndex;
      combatant.attackTargetIndex = meta.attackTargetIndex;
      combatant.attackTimer = meta.attackTimer;
      combatant.homeCastleId = meta.homeCastleId;
      combatant.garrisonLevel = meta.garrisonLevel;
      combatant.targetCastleId = meta.targetCastleId;
      combatant.insideOutlyingCastleIds =
        meta.insideOutlyingCastleIds ?? [];
      combatant.closedOutlyingCastleIds =
        message.closedOutlyingCastleIds ?? [];
      combatant.syncGeneration = combatantSyncGeneration;
      combatantsByIndex.set(index, combatant);
      combatants.push(combatant);
    }
    for (const [index, combatant] of combatantsByIndex) {
      if (combatant.syncGeneration !== combatantSyncGeneration) {
        combatantsByIndex.delete(index);
      }
    }
    combatSpatialIndexDirty = true;
    for (const simulation of simulations.values()) {
      if (
        simulation.combatTarget &&
        (
          !combatantsByIndex.get(simulation.combatTarget.index)?.alive ||
          (
            simulation.combatTarget.isPlayer &&
            !canTargetPlayer(
              simulation,
              simulation.faction,
              combatantsByIndex.get(simulation.combatTarget.index),
            )
          )
        )
      ) {
        simulation.combatTarget = null;
        simulation.combatActive = false;
        simulation.actionTargetIndex = -1;
        simulation.targetIndex = -1;
      }
    }
}

function getNearbyCombatants(x, z, radius) {
  nearbyQueriesThisTick += 1;
  if (combatSpatialIndexDirty) rebuildCombatSpatialIndex();
  const centerX = Math.floor(x / COMBAT_CELL_SIZE);
  const centerZ = Math.floor(z / COMBAT_CELL_SIZE);
  const cellRadius = Math.ceil(radius / COMBAT_CELL_SIZE);
  const nearby = [];
  for (let cellX = centerX - cellRadius; cellX <= centerX + cellRadius; cellX += 1) {
    for (let cellZ = centerZ - cellRadius; cellZ <= centerZ + cellRadius; cellZ += 1) {
      const cell = combatSpatialIndex.get(`${cellX}:${cellZ}`);
      if (cell) nearby.push(...cell);
    }
  }
  return nearby;
}

function isOutsideOutlyingWallTarget(simulation, target) {
  if (isOutlyingWallExteriorRangedTarget(simulation, target)) return false;
  const isExteriorSiegeTarget =
    isOutlyingGarrisonTarget(simulation.homeCastleId, target) &&
    target.weaponType >= 0 &&
    !areAlliedFactions(target.faction, simulation.faction);
  return Boolean(
    simulation.wallPatrolMode &&
    simulation.homeCastleId &&
    !target?.isPlayer &&
    (
      !isOutlyingGarrisonTarget(simulation.homeCastleId, target) ||
      (
        !target?.insideOutlyingCastleIds?.includes(simulation.homeCastleId) &&
        !isExteriorSiegeTarget
      )
    )
  );
}

function findVisibleGuardDutyTarget(simulation) {
  let selected = null;
  let nearestDistance = Infinity;
  const candidates = getNearbyCombatants(
    simulation.x,
    simulation.z,
    getCombatDetectionRange(simulation, null) + 20,
  );
  for (const target of candidates) {
    if (
      target.index === simulation.index ||
      !target.alive ||
      (target.isPlayer && !canTargetPlayer(simulation, simulation.faction, target)) ||
      (target.weaponType < 0 && !target.isPlayer) ||
      areAlliedFactions(target.faction, simulation.faction) ||
      target.faction === "civilian" ||
      isMeleeWallTarget(simulation, target) ||
      isOutsideOutlyingWallTarget(simulation, target) ||
      crossesClosedOutlyingBoundary(simulation, target) ||
      crossesClosedGateGeometry(simulation, target)
    ) continue;
    const heightDifference = (target.groundY ?? 0) - (simulation.groundY ?? 0);
    if (simulation.weaponType < 2 && Math.abs(heightDifference) > 0.9) continue;
    const distance = Math.hypot(
      target.x - simulation.x,
      heightDifference,
      target.z - simulation.z,
    );
    if (
      distance >= nearestDistance ||
      distance > getCombatDetectionRange(simulation, target) ||
      !hasLineOfSight(simulation, target)
    ) continue;
    selected = target;
    nearestDistance = distance;
  }
  return selected;
}

function isOutlyingInteriorTarget(simulation, target) {
  return Boolean(
    simulation.homeCastleId &&
    target?.targetCastleId === simulation.homeCastleId &&
    target.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
  );
}

function resetOffscreenStuckTracking(simulation) {
  if (
    simulation.role === "civilian" ||
    (simulation.isCentralDefender && !simulation.homeCastleId && !simulation.wallPatrolMode)
  ) {
    simulation.navStuckTimer = 0;
    simulation.navStuckAnchorX = simulation.x;
    simulation.navStuckAnchorZ = simulation.z;
    return;
  }
  simulation.offscreenStuckTimer = 0;
  simulation.offscreenStuckX = simulation.x;
  simulation.offscreenStuckZ = simulation.z;
}

function findOffscreenRecoveryPoint(simulation, avoidNPCs = false) {
  if (!simulation.navigation) return null;
  const job = simulation.navigation;
  for (const radius of NPC_STUCK_RECOVERY_RADII) {
    for (let angleIndex = 0; angleIndex < 16; angleIndex += 1) {
      const angle = angleIndex * Math.PI / 8;
      const x = simulation.x + Math.cos(angle) * radius;
      const z = simulation.z + Math.sin(angle) * radius;
      if (!isWalkable(job, x, z) ||
          !isSegmentWalkable(job, simulation.x, simulation.z, x, z)) continue;
      if (avoidNPCs) {
        let occupied = false;
        for (const other of combatants) {
          if (!other.alive || other.index === simulation.index ||
              Math.abs((other.groundY ?? 0) - (simulation.groundY ?? 0)) > 1.8) continue;
          if (Math.hypot(other.x - x, other.z - z) < job.radius * 2) {
            occupied = true;
            break;
          }
        }
        if (occupied) continue;
      }
      return { x, z };
    }
  }
  if (!simulation.targetCastleId || simulation.occupationGarrison) {
    return null;
  }
  let best = null;
  let bestScore = Infinity;
  for (const radius of NPC_STUCK_RECOVERY_RADII) {
    for (let angleIndex = 0; angleIndex < 16; angleIndex += 1) {
      const angle = angleIndex * Math.PI / 8;
      const x = simulation.x + Math.cos(angle) * radius;
      const z = simulation.z + Math.sin(angle) * radius;
      if (!isWalkable(job, x, z)) continue;
      const targetDistance = Math.hypot(
        simulation.goalX - x,
        simulation.goalZ - z,
      );
      const score = targetDistance + radius * 0.04;
      if (score >= bestScore) continue;
      bestScore = score;
      best = { x, z };
    }
  }
  return best;
}

function findOffscreenMealExitPoint(simulation, allowDetachedRecovery = false) {
  const job = simulation.navigation;
  if (!job) return null;
  for (const radius of NPC_STUCK_FAILSAFE_RADII) {
    for (let angleIndex = 0; angleIndex < 16; angleIndex += 1) {
      const angle = angleIndex * Math.PI / 8;
      const x = simulation.x + Math.cos(angle) * radius;
      const z = simulation.z + Math.sin(angle) * radius;
      if (
        !isWalkable(job, x, z, simulation.x, simulation.z) ||
        (!allowDetachedRecovery &&
          !isSegmentWalkable(job, simulation.x, simulation.z, x, z))
      ) continue;
      let occupied = false;
      for (const other of combatants) {
        if (
          !other.alive ||
          other.index === simulation.index ||
          Math.abs((other.groundY ?? 0) - (simulation.groundY ?? 0)) > 1.8
        ) continue;
        if (Math.hypot(other.x - x, other.z - z) < job.radius * 2) {
          occupied = true;
          break;
        }
      }
      if (!occupied) return { x, z };
    }
  }
  return null;
}

function findOffscreenMealExitPosition(simulation, allowDetachedRecovery = false) {
  const position = findOffscreenMealExitPoint(simulation, allowDetachedRecovery);
  if (!position) return null;
  const job = simulation.navigation;
  position.groundY = sampleNavigationHeight(
    sampleTerrainHeight(job.terrain, position.x, position.z),
    job.walkableSurfaces,
    position.x,
    position.z,
  );
  return position;
}

function exitOffscreenRecruitmentSeat(simulation) {
  if (!isRecruitmentOfficerSeated(simulation)) return true;
  const position = findOffscreenMealExitPosition(simulation, true);
  if (!position) {
    simulation.moving = false;
    return false;
  }
  simulation.x = position.x;
  simulation.z = position.z;
  simulation.groundY = position.groundY;
  simulation.path.length = 0;
  simulation.pathGoalKey = "";
  return true;
}

function interruptOffscreenSoldierMeal(simulation) {
  if (simulation.aiState !== "soldier-eat") return true;
  if (simulation.fireSeatIndex >= 0 || simulation.taskPhase === "act") {
    const position = findOffscreenMealExitPosition(simulation);
    if (!position) return false;
    simulation.x = position.x;
    simulation.z = position.z;
    simulation.groundY = position.groundY;
    if (simulation.fireSeatIndex >= 0) {
      simulation.worldAction = {
        type: "release-fire-seat",
        actorIndex: simulation.index,
        seatIndex: simulation.fireSeatIndex,
        leaveInPlace: true,
      };
    }
    simulation.fireSeatIndex = -1;
  }
  simulation.taskPhase = "travel";
  simulation.taskTimer = 0;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.route = [];
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  simulation.moving = false;
  simulation.movementState = "idle";
  return true;
}

function prepareOffscreenSoldierForGateAlert(simulation) {
  if (
    simulation.aiState !== "soldier-eat" ||
    !simulation.isCentralDefender ||
    simulation.homeCastleId
  ) return true;
  return interruptOffscreenSoldierMeal(simulation);
}

function isOffscreenLargeObstacleRoute(simulation) {
  const job = simulation.navigation;
  if (!job) return false;
  const { x, z, goalX, goalZ } = simulation;
  const radius = job.radius ?? 0;
  if (isSegmentBlockedByLargeObstacle(x, z, goalX, goalZ, job.boxes, radius, null, job.obstacles)) {
    return true;
  }
  if (simulation.homeCastleId) return false;
  return isSegmentBlockedByLargeObstacle(x, z, goalX, goalZ, staticObstacles.boxes, radius) ||
    (job.avoidPatrolBuildings &&
      isSegmentBlockedByLargeObstacle(x, z, goalX, goalZ, job.patrolBuildingBoxes, radius));
}

function updateOffscreenStuckRecovery(simulation, delta) {
  if (
    ((simulation.nomadBandit || simulation.targetCastleId === "central" ||
      (!simulation.homeCastleId &&
        (simulation.isCentralDefender || simulation.role === "civilian" ||
          Number.isInteger(simulation.banditCampId)))) &&
      pendingOffscreenPaths.has(simulation)) ||
    (isNomadCentralSiege(simulation) && simulation.nomadSiegeWaitingForPath)
  ) {
    resetOffscreenStuckTracking(simulation);
    return;
  }
  if (
    (simulation.wallPatrolMode && !simulation.navigation?.centralWall) ||
    !simulation.alive ||
    !Number.isFinite(simulation.goalX) ||
    !Number.isFinite(simulation.goalZ)
  ) {
    resetOffscreenStuckTracking(simulation);
    return;
  }
  const targetDistance = Math.hypot(
    simulation.goalX - simulation.x,
    simulation.goalZ - simulation.z,
  );
  const combatTarget = simulation.combatTarget;
  const combatAttackRange =
    simulation.weaponType >= 2
      ? getCombatVisionRange(simulation, combatTarget)
     : getNPCAttackRangeForTarget(simulation.weaponType, combatTarget?.isPlayer === true);
  const campRoutineActive =
    Number.isInteger(simulation.banditCampId) &&
    simulation.banditCampMode === "camp";
  const intentionallyStationary =
    simulation.stationaryAtGoal ||
    (simulation.playerRecruited &&
      simulation.aiState === "follow-player" &&
      targetDistance <= PLAYER_RECRUIT_FOLLOW_RANGE + 0.001) ||
    (campRoutineActive
      ? simulation.campTaskPhase === "act"
      : simulation.taskPhase === "act") ||
    (simulation.role === "civilian" && simulation.pauseRemaining > 0) ||
    ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState) ||
    (
      simulation.combatActive &&
      simulation.aiState === "engage" &&
      Boolean(combatTarget) &&
      Math.hypot(
        combatTarget.x - simulation.x,
        combatTarget.z - simulation.z,
      ) <= combatAttackRange &&
      (
        simulation.weaponType < 2 ||
        hasLineOfSight(simulation, combatTarget)
      )
    );
  if (targetDistance <= 0.8 || intentionallyStationary) {
    resetOffscreenStuckTracking(simulation);
    return;
  }
  const usesSharedStuckTracking = simulation.role === "civilian" ||
    (simulation.isCentralDefender && !simulation.homeCastleId && !simulation.wallPatrolMode);
  const anchorX = usesSharedStuckTracking ? simulation.navStuckAnchorX : simulation.offscreenStuckX;
  const anchorZ = usesSharedStuckTracking ? simulation.navStuckAnchorZ : simulation.offscreenStuckZ;
  if (!Number.isFinite(anchorX) || !Number.isFinite(anchorZ)) {
    resetOffscreenStuckTracking(simulation);
    return;
  }
  if (
    Math.hypot(
      simulation.x - anchorX,
      simulation.z - anchorZ,
    ) >= (usesSharedStuckTracking ? runtimeTuning.npcStuckDisplacement : 0.5)
  ) {
    resetOffscreenStuckTracking(simulation);
    return;
  }
  if (usesSharedStuckTracking) {
    simulation.navStuckTimer = (simulation.navStuckTimer || 0) + delta;
    if (simulation.navStuckTimer < runtimeTuning.npcStuckDuration) return;
  } else {
    simulation.offscreenStuckTimer =
      (simulation.offscreenStuckTimer ?? 0) + delta;
    if (simulation.offscreenStuckTimer < 3) return;
  }
  if (simulation.navigation?.centralWall) {
    const job = simulation.navigation;
    if (!isWalkable(job, simulation.x, simulation.z)) {
      const point = findCentralWallRecoveryPoint(
        job.centralWall, simulation.x, simulation.z, simulation.goalX, simulation.goalZ,
        (x, z) => {
          if (!isWalkable(job, x, z)) return false;
          for (const other of combatants) {
            if (other.alive && other.index !== simulation.index &&
              Math.abs((other.groundY ?? 0) - simulation.groundY) <= 1.8 &&
              Math.hypot(other.x - x, other.z - z) < job.radius * 2) return false;
          }
          return true;
        },
      );
      if (point) {
        simulation.x = point.x;
        simulation.z = point.z;
        cancelOffscreenPath(simulation);
      }
    }
    if (!pendingOffscreenPaths.has(simulation)) {
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      simulation.pathReplanRemaining = 0;
      simulation.stuckDetour = null;
      ensurePath(simulation);
    }
    resetOffscreenStuckTracking(simulation);
    return;
  }
  if (
    simulation.isCentralDefender &&
    !simulation.homeCastleId &&
    !simulation.wallPatrolMode &&
    !simulation.targetCastleId &&
    !simulation.combatTarget?.alive &&
    !simulation.combatActive &&
    simulation.loopRoute &&
    simulation.route.length > 1 &&
    simulation.path.length === 0 &&
    !pendingOffscreenPaths.has(simulation)
  ) {
    simulation.routeIndex =
      (
        simulation.routeIndex +
        simulation.routeDirection +
        simulation.route.length
      ) % simulation.route.length;
    simulation.goalX = simulation.route[simulation.routeIndex].x;
    simulation.goalZ = simulation.route[simulation.routeIndex].z;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    simulation.pauseRemaining = 0;
    simulation.moving = false;
    resetOffscreenStuckTracking(simulation);
    return;
  }
  const largeObstacleRoute = isOffscreenLargeObstacleRoute(simulation);
  const centralGroundPathStalled =
    !simulation.homeCastleId && !simulation.wallPatrolMode &&
    (simulation.isCentralDefender || simulation.insideCentralCastle) &&
    simulation.path.length > 0;
  if (largeObstacleRoute && !centralGroundPathStalled) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    simulation.stuckDetour = null;
    simulation.moving = false;
    resetOffscreenStuckTracking(simulation);
    return;
  }
  if ((campRoutineActive || simulation.role === "civilian") &&
      !(largeObstacleRoute && centralGroundPathStalled)) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    if (simulation.navigation) {
      startNPCStuckDetour(
        simulation,
        simulation.goalX,
        simulation.goalZ,
        (x, z) => isSegmentWalkable(
          simulation.navigation, simulation.x, simulation.z, x, z,
        ),
      );
    }
    resetOffscreenStuckTracking(simulation);
    return;
  }
  const recoveryPoint = findOffscreenRecoveryPoint(simulation, centralGroundPathStalled);
  if (recoveryPoint) {
    simulation.x = recoveryPoint.x;
    simulation.z = recoveryPoint.z;
    if (
      simulation.groundLockedY === null &&
      simulation.navigation?.terrain
    ) {
      simulation.groundY = sampleNavigationHeight(
        sampleTerrainHeight(
          simulation.navigation.terrain,
          simulation.x,
          simulation.z,
        ),
        simulation.navigation.walkableSurfaces,
        simulation.x,
        simulation.z,
      );
    }
    simulation.moving = true;
  }
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  if (recoveryPoint && simulation.navigation && !largeObstacleRoute) {
    startNPCStuckDetour(
      simulation,
      simulation.goalX,
      simulation.goalZ,
      (x, z) => isSegmentWalkable(
        simulation.navigation, simulation.x, simulation.z, x, z,
      ),
    );
  }
  resetOffscreenStuckTracking(simulation);
}

function isSuppressedRangedTarget(simulation, target) {
  return Boolean(target) && isRangedTargetSuppressed(
    simulation,
    target.index,
    Boolean(
      simulation.rangedAdvanceUntilClear &&
      simulation.rangedAdvanceTargetIndex === target.index &&
      hasClearRangedShot(simulation, target)
    ),
  );
}

function resumeBlockedRangedRoute(simulation) {
  if (simulation.targetCastleId && !simulation.occupationGarrison) return;
  if (simulation.route.length > 0) return;
  if (restoreGarrisonPatrolRoute(simulation)) return;
  if (
    !Number.isFinite(simulation.rangedResumeGoalX) ||
    !Number.isFinite(simulation.rangedResumeGoalZ)
  ) return;
  simulation.goalX = simulation.rangedResumeGoalX;
  simulation.goalZ = simulation.rangedResumeGoalZ;
  if (!(isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId)) {
    simulation.route = [{
      x: simulation.rangedResumeGoalX,
      z: simulation.rangedResumeGoalZ,
    }];
  }
  simulation.routeIndex = 0;
  simulation.loopRoute = false;
  simulation.stationaryAtGoal = false;
}

function isCentralGroundExitBlocked(simulation, target) {
  if (
    !simulation.isCentralDefender ||
    simulation.homeCastleId ||
    simulation.wallPatrolMode ||
    target.insideCentralCastle === true ||
    (target.insideCentralCastle === undefined && target.enteredCity === true) ||
    simulation.centralGatePassable === true ||
    simulation.centralGateDestroyed === true
  ) return false;
  return Number.isFinite(simulation.centralGateDoorZ)
    ? !hasCrossedCentralGate(simulation.z, simulation.centralGateDoorZ)
    : simulation.insideCentralCastle !== false;
}

function findRecruitmentOfficerInteriorTarget(simulation) {
  let closest = null;
  let closestDistance = Infinity;
  for (const target of combatants) {
    if (
      !target.alive ||
      target.index === simulation.index ||
      target.insideCentralCastle !== true ||
      (target.weaponType < 0 && !target.isPlayer) ||
      target.faction === "civilian" ||
      areAlliedFactions(target.faction, simulation.faction) ||
      (target.isPlayer && !canTargetPlayer(simulation, simulation.faction, target)) ||
      isMeleeWallTarget(simulation, target) ||
      Math.abs((target.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9
    ) continue;
    const dx = target.x - simulation.x;
    const dz = target.z - simulation.z;
    const distance = dx * dx + dz * dz;
    if (distance < closestDistance) {
      closest = target;
      closestDistance = distance;
    }
  }
  return closest;
}

function selectCombatTarget(simulation) {
  targetScansThisTick += 1;
  if (
    !simulation.alive ||
    simulation.weaponType < 0 ||
    (
      !simulation.combatTarget &&
      ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState)
    )
  ) return null;
  const factionExpeditionGroupTarget =
    getFactionExpeditionGroupCombatTarget(simulation);
  if (factionExpeditionGroupTarget) {
    if (
      simulation.combatTarget?.index !== factionExpeditionGroupTarget.index
    ) {
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.action = null;
      simulation.attackTargetIndex = -1;
      simulation.attackResolved = true;
      simulation.attackTimer = 0;
      simulation.goalX = factionExpeditionGroupTarget.x;
      simulation.goalZ = factionExpeditionGroupTarget.z;
    }
    simulation.targetIndex = factionExpeditionGroupTarget.index;
    simulation.actionTargetIndex = factionExpeditionGroupTarget.index;
    simulation.combatTarget = factionExpeditionGroupTarget;
    simulation.combatActive = true;
    simulation.aiState = "engage";
    return factionExpeditionGroupTarget;
  }
  let selected = null;
  let bestDistance = Infinity;
  const wallRangedDefender =
    simulation.wallPatrolMode &&
    isRangedSoldier(simulation, simulation.isCentralDefender);
  let clearWallTarget = null;
  let clearWallTargetDistance = Infinity;
  let lockedBlockedTarget = false;
  const handoffTarget = simulation.combatTarget;
  const outlyingGroundDefender = Boolean(
    simulation.homeCastleId &&
    simulation.garrisonLevel === "ground" &&
    !simulation.wallPatrolMode
  );
  const synchronizedHandoffTarget = handoffTarget
    ? combatants.find((target) => target.index === handoffTarget.index)
    : null;
  const preferredCandidate = synchronizedHandoffTarget ??
    (hasCombatantSnapshot ? null : handoffTarget);
  const preferredGroundRangedTarget =
    preferredCandidate &&
    simulation.combatActive &&
    !simulation.wallPatrolMode &&
    isRangedSoldier(simulation, simulation.isCentralDefender) &&
    preferredCandidate.onCentralWall !== true &&
    preferredCandidate.garrisonLevel !== "wall";
  const outlyingWallRangedDefender =
    Boolean(
      simulation.homeCastleId &&
      simulation.wallPatrolMode &&
      simulation.weaponType >= 2
    );
  const canStartVillageHunt =
    simulation.role === "bandit" &&
    !simulation.occupationGarrison &&
    !simulation.targetCastleId &&
    (
      simulation.faction == null ||
      simulation.faction === "bandit" ||
      simulation.faction === "nomad-bandit"
    );
  const checkingVillageHunt = canStartVillageHunt &&
    (simulation.villageHuntActive ||
      isWithinVillageRaidArea(simulation, simulation.villageWorkPoints));
  const villageHuntActive = checkingVillageHunt &&
    hasLivingVillageCivilian(combatants, simulation.villageWorkPoints);
  if (checkingVillageHunt) {
    simulation.villageHuntActive = villageHuntActive;
  }
  const suppressVillageCitizenPursuit =
    checkingVillageHunt && !villageHuntActive;
  const candidateSearchRadius = Math.max(
    getCombatDetectionRange(simulation, null) + 20,
    villageHuntActive ? 2 * VILLAGE_RAID_RADIUS : 0,
  );
  const preferredTarget =
    simulation.enteredCity &&
    !outlyingWallRangedDefender &&
    !outlyingGroundDefender &&
    preferredCandidate &&
    !preferredGroundRangedTarget &&
    simulation.rangedFiringTargetIndex !== preferredCandidate.index &&
    Math.abs(
      (preferredCandidate.groundY ?? 0) -
      (simulation.groundY ?? 0)
    ) > 0.9
      ? null
      : preferredCandidate;
  const candidates = preferredTarget
    ? [
        preferredTarget,
        ...getNearbyCombatants(
          simulation.x,
          simulation.z,
          candidateSearchRadius,
        ).filter((target) => target.index !== preferredTarget.index),
      ]
    : getNearbyCombatants(
        simulation.x,
        simulation.z,
        candidateSearchRadius,
      );
  let nearestVillageCitizen = null;
  let nearestVillageCitizenDistance = Infinity;
  for (const target of candidates) {
      if (isSuppressedRangedTarget(simulation, target)) continue;
      const isPreferredTarget = target.index === preferredTarget?.index;
      const citizenTarget = isBanditCitizenTarget(simulation, target);
      if (suppressVillageCitizenPursuit && citizenTarget) continue;
      const villageCitizenTarget = villageHuntActive &&
        isBanditVillageHuntTarget(
          simulation,
          target,
          simulation.villageWorkPoints,
        );
      if (
        target.index === simulation.index ||
        !target.alive ||
        (simulation.profession === "recruiter" && target.insideCentralCastle !== true) ||
        (target.isPlayer && !canTargetPlayer(simulation, simulation.faction, target)) ||
        (target.weaponType < 0 && !citizenTarget && !target.isPlayer) ||
        isOutsideOutlyingWallTarget(simulation, target) ||
        (
          !simulation.wallPatrolMode &&
          simulation.weaponType < 2 &&
          isMeleeWallTarget(simulation, target)
        ) ||
        (
          simulation.isCentralDefender &&
          simulation.wallPatrolMode &&
          simulation.weaponType >= 2 &&
          target.targetCastleId &&
          target.targetCastleId !== "central"
        ) ||
        (
          isCentralGroundExitBlocked(simulation, target)
        ) ||
        (
          !outlyingGroundDefender &&
          (
            simulation.weaponType < 2 ||
            (
              simulation.enteredCity &&
              !outlyingWallRangedDefender &&
              !(isPreferredTarget && preferredGroundRangedTarget) &&
              simulation.rangedFiringTargetIndex !== target.index
            )
          ) &&
          Math.abs((target.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9
        ) ||
        areAlliedFactions(target.faction, simulation.faction) ||
        (target.faction === "civilian" && !citizenTarget) ||
        (
          crossesClosedOutlyingBoundary(simulation, target) &&
          !(outlyingGroundDefender && isPreferredTarget && simulation.combatActive) &&
          !(isPreferredTarget && isRangedSoldier(simulation, simulation.isCentralDefender) && simulation.combatActive) &&
          !canLowFrequencyOutlyingGroundDefenderShootExterior(
            simulation,
            target,
          )
        ) ||
        (
          !hasLineOfSight(simulation, target) &&
          !(outlyingGroundDefender && isPreferredTarget && simulation.combatActive) &&
          !(
            simulation.weaponType >= 2 &&
            (
              sharesOutlyingCastleInterior(simulation, target) ||
              (isPreferredTarget && isRangedSoldier(simulation, simulation.isCentralDefender) && simulation.combatActive) ||
              (
                isPreferredTarget &&
                simulation.targetCastleId &&
                !simulation.occupationGarrison &&
                simulation.combatActive
              )
            )
          ) &&
          !canMeleePursueInsideSameCastle(simulation, target)
        )
      ) continue;
      const distance = Math.hypot(
        target.x - simulation.x,
        target.z - simulation.z,
      );
      const detectionDistance =
        getCombatTargetDetectionDistance(simulation, target);
      if (
        !villageCitizenTarget &&
        detectionDistance > getCombatDetectionRange(simulation, target)
      ) continue;
      if (villageCitizenTarget) {
        if (distance < nearestVillageCitizenDistance) {
          nearestVillageCitizen = target;
          nearestVillageCitizenDistance = distance;
        }
        continue;
      }
      const firingLock =
        isPreferredTarget &&
        target.index === simulation.rangedFiringTargetIndex &&
        isRangedSoldier(simulation, simulation.isCentralDefender);
      const targetDistance = Math.hypot(
        target.x - simulation.x,
        (target.groundY ?? 0) - (simulation.groundY ?? 0),
        target.z - simulation.z,
      );
      if (
        !firingLock &&
        simulation.targetCastleId &&
        !simulation.occupationGarrison &&
        !simulation.enteredCity
      ) {
        const attackRange =
          simulation.weaponType >= 2
            ? getCombatVisionRange(simulation, target)
           : getNPCAttackRangeForTarget(simulation.weaponType, target.isPlayer === true);
        const isRoadsideEncounter =
          target.targetCastleId !== simulation.targetCastleId ||
          !areAlliedFactions(target.faction, simulation.faction);
        if (
          !isRoadsideEncounter &&
          distance > attackRange
        ) continue;
      }
      if (
        wallRangedDefender &&
        distance <= getCombatVisionRange(simulation, target) &&
        (targetDistance < clearWallTargetDistance || firingLock) &&
        hasClearRangedShot(simulation, target)
      ) {
        clearWallTarget = target;
        clearWallTargetDistance = targetDistance;
      }
      if (firingLock) {
        selected = target;
        if (!wallRangedDefender || clearWallTarget === target) break;
        lockedBlockedTarget = true;
        continue;
      }
      if (lockedBlockedTarget || targetDistance >= bestDistance) continue;
      selected = target;
      bestDistance = targetDistance;
    }
  if (!selected) selected = nearestVillageCitizen;
  if (clearWallTarget) selected = clearWallTarget;
  if (selected) {
    simulation.targetIndex = selected.index;
    simulation.combatTarget = selected;
  } else {
    simulation.targetIndex = -1;
    simulation.combatTarget = null;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
  }
  return selected;
}

function isFactionExpeditionSimulationInField(simulation) {
  return Boolean(
    simulation.factionExpedition &&
    !simulation.departingSource &&
    !simulation.enteredCity &&
    !simulation.insideCentralCastle &&
    !simulation.insideOutlyingCastleIds?.length &&
    !simulation.wallPatrolMode &&
    simulation.garrisonLevel !== "wall"
  );
}

function isFactionExpeditionGroupCombatant(target, faction) {
  return Boolean(
    target?.alive &&
    (target.role === "soldier" || target.role === "bandit") &&
    !target.isPlayer &&
    !target.isLordHorse &&
    !target.enteredCity &&
    !target.insideCentralCastle &&
    !target.insideOutlyingCastleIds?.length &&
    !target.onCentralWall &&
    target.garrisonLevel !== "wall" &&
    !areAlliedFactions(faction, target.faction)
  );
}

function getFactionExpeditionGroupCombatTarget(simulation) {
  if (
    !simulation.factionExpedition ||
    !Number.isSafeInteger(simulation.factionExpeditionBatchId) ||
    simulation.factionExpeditionBatchId < 0 ||
    !Number.isInteger(simulation.factionExpeditionGroupTargetIndex) ||
    simulation.factionExpeditionGroupTargetIndex < 0
  ) return null;
  if (!isFactionExpeditionSimulationInField(simulation)) {
    if (!simulation.departingSource) {
      simulation.factionExpeditionGroupTargetIndex = -1;
      simulation.factionExpeditionGroupTargetGeneration = -1;
    }
    return null;
  }
  const target = combatantsByIndex.get(
    simulation.factionExpeditionGroupTargetIndex,
  );
  if (!target) {
    if (hasCombatantSnapshot) {
      simulation.factionExpeditionGroupTargetIndex = -1;
      simulation.factionExpeditionGroupTargetGeneration = -1;
    }
    return null;
  }
  if (
    (target.generation ?? 0) !==
      simulation.factionExpeditionGroupTargetGeneration ||
    !isFactionExpeditionGroupCombatant(target, simulation.faction)
  ) {
    simulation.factionExpeditionGroupTargetIndex = -1;
    simulation.factionExpeditionGroupTargetGeneration = -1;
    return null;
  }
  if (
    Math.hypot(target.x - simulation.x, target.z - simulation.z) >
    getCombatVisionRange(simulation, null)
  ) {
    return null;
  }
  return target;
}

const roadStep = { x: 0, z: 0 };
const centralGateApproachWaypoint = { x: 0, z: 0 };
const centralBypassKeepCorner = { x: 0, z: 0 };

function isNomadCentralSiege(simulation) {
  return simulation.nomadBandit &&
    (simulation.nomadInvasionMode == null ||
      simulation.nomadInvasionMode === "central-siege") &&
    simulation.targetCastleId === "central" &&
    !simulation.occupationGarrison;
}

function canReuseNomadMeleeCombatPath(simulation, target) {
  return (
    hasNomadInvasionOrder(simulation) ||
    isNomadCentralSiege(simulation)
  ) &&
    simulation.weaponType < 2 &&
    Boolean(simulation.pathGoalKey) &&
    simulation.path.length > 0 &&
    Math.hypot(target.x - simulation.goalX, target.z - simulation.goalZ) <= 3;
}

function setCombatPathGoal(simulation, target) {
  if (canReuseNomadMeleeCombatPath(simulation, target)) return;
  if (
    simulation.weaponType >= 2 &&
    !simulation.wallPatrolMode &&
    target.homeCastleId &&
    target.garrisonLevel === "wall"
  ) {
    const dx = target.x - simulation.x;
    const dz = target.z - simulation.z;
    const distance = Math.hypot(dx, dz);
    const attackRange = getCombatVisionRange(simulation, target);
    if (distance > attackRange) {
      const advance = Math.min(distance, distance - attackRange + 1);
      const goalX = simulation.x + dx / distance * advance;
      const goalZ = simulation.z + dz / distance * advance;
      if (Math.hypot(goalX - simulation.goalX, goalZ - simulation.goalZ) > 1) {
        simulation.goalX = goalX;
        simulation.goalZ = goalZ;
        simulation.path = [];
        simulation.pathGoalKey = "";
      }
      return;
    }
  }
  const unchangedCombatGoal =
    (
      (Boolean(simulation.targetCastleId) && !simulation.occupationGarrison) ||
      (simulation.isCentralDefender && !simulation.homeCastleId) ||
      hasNomadInvasionOrder(simulation)
    ) &&
    simulation.goalX === target.x &&
    simulation.goalZ === target.z;
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  if (!unchangedCombatGoal) simulation.pathGoalKey = "";
}

function startOffscreenObstacleDetour(simulation) {
  const job = simulation.navigation;
  if (
    !job ||
    simulation.wallPatrolMode ||
    !Number.isFinite(simulation.goalX) ||
    !Number.isFinite(simulation.goalZ)
  ) return false;
  let largeObstacleRoute = false;
  if (simulation.stuckDetour) {
    largeObstacleRoute = isOffscreenLargeObstacleRoute(simulation);
    if (!largeObstacleRoute) return false;
    simulation.stuckDetour = null;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    cancelOffscreenPath(simulation);
  }
  const distance = Math.hypot(
    simulation.goalX - simulation.x,
    simulation.goalZ - simulation.z,
  );
  if (distance <= 1) return false;
  if (simulation.path.length > 0) {
    const first = simulation.path[0];
    if (isSegmentWalkable(job, simulation.x, simulation.z, first.x, first.z)) {
      return false;
    }
    simulation.path.length = 0;
    simulation.pathGoalKey = "";
  }
  const probeDistance = Math.min(6, distance);
  const probeRatio = probeDistance / distance;
  const probeX =
    simulation.x + (simulation.goalX - simulation.x) * probeRatio;
  const probeZ =
    simulation.z + (simulation.goalZ - simulation.z) * probeRatio;
  if (isSegmentWalkable(job, simulation.x, simulation.z, probeX, probeZ)) {
    return false;
  }
  if (
    largeObstacleRoute ||
    isOffscreenLargeObstacleRoute(simulation)
  ) return false;
  const started = startNPCStuckDetour(
    simulation,
    simulation.goalX,
    simulation.goalZ,
    (x, z) =>
      isWalkable(job, x, z, simulation.x, simulation.z) &&
      isSegmentWalkable(job, simulation.x, simulation.z, x, z),
  );
  if (started) cancelOffscreenPath(simulation);
  return started;
}

function ensurePath(simulation) {
  if (simulation.combatTarget?.alive && !simulation.wallPatrolMode && !simulation.nomadOrbitActive) {
    setCombatPathGoal(simulation, simulation.combatTarget);
  }
  const sourceBypass =
    simulation.combatTarget?.alive ||
    simulation.targetCastleId === "central"
      ? null
      : getExpeditionSourceBypassWaypoint(
          simulation,
          simulation.castleTarget,
        );
  const centralApproach =
    simulation.targetCastleId === "central" &&
    !simulation.departingSource &&
    !simulation.enteredCity &&
    !simulation.combatTarget?.alive;
  if (centralApproach) {
    getCentralGateApproachWaypoint(
      simulation.x, simulation.z, simulation.index,
      simulation.centralSiegeWallExtent ?? 30,
      simulation.centralGateApproachHalfWidth ?? getCentralGateLeafWidth(runtimeTuning.gateUnit) + 4,
      simulation.castleTarget.x, simulation.castleTarget.z,
      centralGateApproachWaypoint,
    );
    simulation.goalX = centralGateApproachWaypoint.x;
    simulation.goalZ = centralGateApproachWaypoint.z;
  }
  if (
    simulation.sourceCastleId &&
    !simulation.departingSource &&
    !simulation.expeditionSourceBypassComplete &&
    sourceBypass
  ) {
    const currentBypassDistance = Math.hypot(
      sourceBypass.x - simulation.x,
      sourceBypass.z - simulation.z,
    );
    if (
      currentBypassDistance <= 1.25
    ) {
      simulation.expeditionSourceBypassComplete = true;
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
  }
  if (
    !simulation.combatTarget?.alive &&
    sourceBypass &&
    !simulation.expeditionSourceBypassComplete &&
    (
      simulation.goalX !== sourceBypass.x ||
      simulation.goalZ !== sourceBypass.z
    )
  ) {
    simulation.goalX = sourceBypass.x;
    simulation.goalZ = sourceBypass.z;
    simulation.path = [];
    simulation.pathGoalKey = "";
  }
  const centralBypassApplies =
    simulation.targetCastleId &&
    simulation.targetCastleId !== "central" &&
    !simulation.departingSource &&
    !simulation.enteredCity &&
    !simulation.occupationGarrison &&
    !simulation.wallPatrolMode &&
    !simulation.combatTarget?.alive &&
    !(sourceBypass && !simulation.expeditionSourceBypassComplete);
  if (centralBypassApplies) {
    const keptCorner = Number.isFinite(simulation.centralBypassX)
      ? centralBypassKeepCorner
      : null;
    if (keptCorner) {
      keptCorner.x = simulation.centralBypassX;
      keptCorner.z = simulation.centralBypassZ;
    }
    const keepCurrent =
      keptCorner &&
      Math.hypot(keptCorner.x - simulation.x, keptCorner.z - simulation.z) > 1.25 &&
      !segmentCrossesSquare(simulation.x, simulation.z, keptCorner.x, keptCorner.z, simulation.centralSiegeWallExtent ?? 30) &&
      !segmentCrossesSquare(keptCorner.x, keptCorner.z, simulation.castleTarget.x, simulation.castleTarget.z, simulation.centralSiegeWallExtent ?? 30);
    const bypass = keepCurrent
      ? keptCorner
      : getSquareBypassWaypoint(
          simulation.x, simulation.z,
          simulation.castleTarget.x, simulation.castleTarget.z,
          simulation.centralSiegeWallExtent ?? 30,
        );
    if (bypass && Math.hypot(bypass.x - simulation.x, bypass.z - simulation.z) > 1.25) {
      simulation.centralBypassX = bypass.x;
      simulation.centralBypassZ = bypass.z;
      if (!Number.isFinite(simulation.centralPreBypassGoalX)) {
        simulation.centralPreBypassGoalX = simulation.goalX;
        simulation.centralPreBypassGoalZ = simulation.goalZ;
      }
      if (simulation.goalX !== bypass.x || simulation.goalZ !== bypass.z) {
        simulation.goalX = bypass.x;
        simulation.goalZ = bypass.z;
        simulation.path = [];
        simulation.pathGoalKey = "";
      }
    } else {
      simulation.centralBypassX = NaN;
      simulation.centralBypassZ = NaN;
      if (Number.isFinite(simulation.centralPreBypassGoalX)) {
        if (
          simulation.goalX !== simulation.centralPreBypassGoalX ||
          simulation.goalZ !== simulation.centralPreBypassGoalZ
        ) {
          simulation.goalX = simulation.centralPreBypassGoalX;
          simulation.goalZ = simulation.centralPreBypassGoalZ;
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
        simulation.centralPreBypassGoalX = NaN;
        simulation.centralPreBypassGoalZ = NaN;
      }
    }
  }
  startOffscreenObstacleDetour(simulation);
  const goalKey = `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}`;
  const detour = simulation.stuckDetour;
  if (
    !simulation.wallPatrolMode &&
    detour &&
    detour.remaining > 0 &&
    Math.hypot(
      simulation.goalX - detour.goalX,
      simulation.goalZ - detour.goalZ,
    ) <= 4 &&
    Math.hypot(simulation.x - detour.x, simulation.z - detour.z) >= 0.55
  ) {
    cancelOffscreenPath(simulation);
    simulation.path.length = 1;
    simulation.path[0] = detour;
    simulation.pathGoalKey = goalKey;
    return;
  }
  const pendingPath = pendingOffscreenPaths.get(simulation);
  if (pendingPath) {
    if (pendingPath.goalKey === goalKey && isOffscreenPathCurrent(pendingPath)) {
      return false;
    }
    cancelOffscreenPath(simulation);
  }
  const isExpedition =
    Boolean(simulation.targetCastleId) &&
    !simulation.occupationGarrison &&
    !simulation.wallPatrolMode;
  const isBanditCampOrder =
    Number.isInteger(simulation.banditCampId) &&
    (simulation.banditCampMode === "village-raid" ||
      simulation.banditCampMode === "return") ||
    hasNomadInvasionOrder(simulation);
  const isCentralGateApproach =
    (
      simulation.isCentralDefender ||
      (
        simulation.departingSource &&
        simulation.sourceCastleId === "central"
      )
    ) &&
    simulation.gateUnderAttack &&
    !simulation.wallPatrolMode &&
    simulation.aiState === "move-to-gate-guard";
  if (
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    !hasCrossedCentralGate(simulation.z, simulation.centralGateDoorZ) &&
    simulation.expeditionSourceGateOpen === false &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    const guardDistance = Math.hypot(
      simulation.gateGuardX - simulation.x,
      simulation.gateGuardZ - simulation.z,
    );
    if (guardDistance <= 2.5) {
      simulation.goalX = simulation.gateGuardX;
      simulation.goalZ = simulation.gateGuardZ;
      simulation.path = guardDistance > 0.2
        ? [{ x: simulation.gateGuardX, z: simulation.gateGuardZ }]
        : [];
      simulation.pathGoalKey =
        `${simulation.gateGuardX.toFixed(1)}:${simulation.gateGuardZ.toFixed(1)}`;
      simulation.pathReplanRemaining = 0.25;
      return;
    }
  }
  if (simulation.wallPatrolMode && !simulation.navigation?.centralWall) {
    simulation.pathGoalKey = goalKey;
    simulation.pathReplanRemaining = 0;
    simulation.groundY = simulation.groundLockedY ?? simulation.groundY;
    simulation.path = simulation.homeCastleId
      ? getOutlyingWallPath(simulation)
      : [{ x: simulation.goalX, z: simulation.goalZ }];
    return;
  }
  simulation.pathReplanRemaining = Math.max(
    0,
    (simulation.pathReplanRemaining ?? 0) - TICK_SECONDS,
  );
  const fullDistance = Math.hypot(
    simulation.goalX - simulation.x,
    simulation.goalZ - simulation.z,
  );
  const segmentedLongRoute =
    fullDistance > 80 &&
    (isExpedition || isBanditCampOrder) &&
    !simulation.enteredCity;
  const nearSegmentEnd =
    segmentedLongRoute &&
    simulation.path.length === 1 &&
    Math.hypot(
      simulation.path[0].x - simulation.x,
      simulation.path[0].z - simulation.z,
    ) <= 1.25;
  if (
    !nearSegmentEnd &&
    simulation.pathGoalKey === goalKey &&
    (
      simulation.pathReplanRemaining > 0 ||
      (
        simulation.path.length > 0 &&
        (
          isExpedition ||
          !simulation.navigation ||
          isSegmentWalkable(
            simulation.navigation,
            simulation.x,
            simulation.z,
            simulation.path[0].x,
            simulation.path[0].z,
          )
        )
      )
    )
  ) {
    if (simulation.nomadSiegeWaitingForPath) simulation.nomadSiegeWaitingForPath = false;
    return;
  }
  if (segmentedLongRoute && simulation.navigation) {
    if (
      !centralApproach &&
      !simulation.navigation.centralWall &&
      !simulation.navigation.avoidPatrolBuildings &&
      roadWaypoint(
        simulation.x,
        simulation.z,
        simulation.goalX,
        simulation.goalZ,
        roadStep,
      ) &&
      isSegmentWalkable(
        simulation.navigation,
        simulation.x,
        simulation.z,
        roadStep.x,
        roadStep.z,
      ) &&
      !isOffscreenLargeObstacleRoute(simulation)
    ) {
      simulation.pathGoalKey = goalKey;
      simulation.path.length = 0;
      simulation.path.push({ x: roadStep.x, z: roadStep.z });
      simulation.pathReplanRemaining = 0.5;
      return;
    }
    const segmentRatio = 36 / fullDistance;
    const segmentGoalX =
      simulation.x + (simulation.goalX - simulation.x) * segmentRatio;
    const segmentGoalZ =
      simulation.z + (simulation.goalZ - simulation.z) * segmentRatio;
    if (
      isSegmentWalkable(
        simulation.navigation,
        simulation.x,
        simulation.z,
        segmentGoalX,
        segmentGoalZ,
      )
    ) {
      simulation.pathGoalKey = goalKey;
      simulation.path.length = 0;
      simulation.path.push({ x: segmentGoalX, z: segmentGoalZ });
      simulation.pathReplanRemaining = 0.5;
      return;
    }
  }
  if (
    simulation.playerRecruited &&
    simulation.aiState === "follow-player" &&
    recruitPathReplansThisTick >= 2
  ) return;
  if (
    pathReplansThisTick >= 4 &&
    !simulation.forcedInteriorEngagement &&
    !isCentralGateApproach
  ) {
    simulation.pathReplanRemaining =
      0.5 + (Math.abs(simulation.index) % 6) * 0.25;
    if (isNomadCentralSiege(simulation)) {
      simulation.nomadSiegeWaitingForPath = true;
    }
    return false;
  }
  if (simulation.nomadSiegeWaitingForPath) simulation.nomadSiegeWaitingForPath = false;
  pathReplansThisTick += 1;
  if (simulation.playerRecruited && simulation.aiState === "follow-player") {
    recruitPathReplansThisTick += 1;
  }
  pathFindCallsThisTick += 1;
  simulation.pathGoalKey = goalKey;
  simulation.path = [];
  if (!simulation.navigation) return;
  if (
    !centralApproach &&
    !simulation.navigation.centralWall &&
    !simulation.navigation.avoidPatrolBuildings &&
    roadWaypoint(simulation.x, simulation.z, simulation.goalX, simulation.goalZ, roadStep) &&
    isSegmentWalkable(simulation.navigation, simulation.x, simulation.z, roadStep.x, roadStep.z) &&
    !isOffscreenLargeObstacleRoute(simulation)
  ) {
    simulation.path.push({ x: roadStep.x, z: roadStep.z });
    simulation.pathReplanRemaining = 0.5;
    return;
  }
  const task = {
    simulation,
    goalKey,
    navigation: simulation.navigation,
    navigationRevision,
    path: simulation.path,
    startX: simulation.x,
    startZ: simulation.z,
    search: planOffscreenPath(simulation, fullDistance, isExpedition, isBanditCampOrder),
  };
  pendingOffscreenPaths.set(simulation, task);
  if (runOffscreenPathSlice(task)) return;
  offscreenPathQueue.push(task);
  scheduleOffscreenPaths();
  return false;
}

function* planOffscreenPath(simulation, fullDistance, isExpedition, isBanditCampOrder) {
  if (
    fullDistance > 80 &&
    (isExpedition || isBanditCampOrder) &&
    !simulation.enteredCity
  ) {
    const stepDistance = 36;
    const ratio = stepDistance / fullDistance;
    const intermediateGoal = {
      x: simulation.x +
        (simulation.goalX - simulation.x) * ratio,
      z: simulation.z +
        (simulation.goalZ - simulation.z) * ratio,
    };
    const job = {
      ...simulation.navigation,
      startX: simulation.x,
      startZ: simulation.z,
      goalX: intermediateGoal.x,
      goalZ: intermediateGoal.z,
    };
    const cacheKey = getPathCacheKey(job);
    const cachedPath = isExpedition ? pathCache.get(cacheKey) : null;
    if (cachedPath) {
      simulation.path = cachedPath.map((point) => ({ ...point }));
      simulation.pathReplanRemaining = 0.5;
      return;
    }
    let path;
    if (isSegmentWalkable(
      job,
      simulation.x,
      simulation.z,
      intermediateGoal.x,
      intermediateGoal.z,
    )) {
      path = [intermediateGoal];
    } else {
      path = yield* calculatePath(job, true);
      if (path.length > 0) {
        const endpoint = path[path.length - 1];
        if (isSegmentWalkable(
          job,
          endpoint.x,
          endpoint.z,
          intermediateGoal.x,
          intermediateGoal.z,
        )) {
          path.push(intermediateGoal);
        }
      }
    }
    simulation.pathReplanRemaining = 0.5;
    if (path.length > 0) {
      simulation.path = path;
      pathCache.set(
        cacheKey,
        path.map((point) => ({ ...point })),
      );
      if (pathCache.size > MAX_PATH_CACHE_SIZE) {
        pathCache.delete(pathCache.keys().next().value);
      }
      return;
    }
  }
  const job = {
    ...simulation.navigation,
    startX: simulation.x,
    startZ: simulation.z,
    goalX: simulation.goalX,
    goalZ: simulation.goalZ,
  };
  const cacheKey = getPathCacheKey(job);
  if (simulation.targetCastleId && !simulation.occupationGarrison) {
    job.maxNodes = Math.min(job.maxNodes ?? 12000, 4000);
  }
  if (isSegmentWalkable(job, simulation.x, simulation.z, simulation.goalX, simulation.goalZ)) {
    simulation.path = [{ x: simulation.goalX, z: simulation.goalZ }];
  } else {
    simulation.path = yield* calculatePath(job, true);
    if (simulation.path.length > 0) {
      const endpoint = simulation.path[simulation.path.length - 1];
      const endpointReachesGoal = isSegmentWalkable(
        job,
        endpoint.x,
        endpoint.z,
        simulation.goalX,
        simulation.goalZ,
      );
      if (
        simulation.banditCampMode === "camp" &&
        simulation.campTaskPhase === "travel" &&
        !endpointReachesGoal
      ) {
        return "resolved-bandit-camp-goal";
      }
      if (
        isBanditCampOrder &&
        simulation.aiState === "village-raid" &&
        !endpointReachesGoal
      ) {
        return "blocked-village-raid-goal";
      }
      if (!job.centralWall || endpointReachesGoal) {
        simulation.path.push({ x: simulation.goalX, z: simulation.goalZ });
      }
    }
  }
  if (simulation.path.length === 0) {
    simulation.pathReplanRemaining =
      simulation.targetCastleId && !simulation.occupationGarrison
        ? 1.5 + (Math.abs(simulation.index) % 6) * 0.35
        : 2;
    simulation.pauseRemaining =
      (simulation.targetCastleId && !simulation.occupationGarrison) ||
      (isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId)
        ? 0
        : 2;
  } else if (isExpedition) {
    pathCache.set(
      cacheKey,
      simulation.path.map((point) => ({ ...point })),
    );
    if (pathCache.size > MAX_PATH_CACHE_SIZE) {
      pathCache.delete(pathCache.keys().next().value);
    }
  }
}

function getCentralBypassWaypoint(simulation) {
  if (
    simulation.sourceCastleId !== "central" ||
    simulation.departingSource ||
    (simulation.centralBypassStage ?? 0) >= 2
  ) return null;
  const extent = (simulation.centralWallExtent ?? 30) + 10;
  const side =
    simulation.goalX !== 0
      ? Math.sign(simulation.goalX)
      : (Math.abs(simulation.index) % 2 ? 1 : -1);
  const sideX = side * extent;
  if (Math.abs(simulation.x - sideX) > 1.5) {
    return { x: sideX, z: -extent };
  }
  if (simulation.z < extent - 0.75) {
    simulation.centralBypassStage = 1;
    return { x: sideX, z: extent };
  }
  simulation.centralBypassStage = 2;
  return { x: simulation.goalX, z: simulation.goalZ };
}

function updateGateDuty(simulation, delta) {
  const target = simulation.castleTarget;
  if (!target) {
    simulation.moving = false;
    return true;
  }
  simulation.route = [];
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  simulation.gatePullTimer = Math.max(
    0,
    (simulation.gatePullTimer ?? 0) - delta,
  );
  const distanceToTarget = Math.hypot(
    target.x - simulation.x,
    target.z - simulation.z,
  );
  if (distanceToTarget <= 0.65) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.moving = false;
    if (simulation.aiState === "repair-gate") {
      simulation.taskPhase = "act";
      simulation.worldAction = {
        type: "repair-gate",
        targetCastleId: "central",
        repairTaskId: simulation.gateRepairTaskId,
        repairSeconds: delta,
      };
    } else if (simulation.gatePullTimer <= 0) {
      simulation.gatePullTimer = 3.2;
      simulation.worldAction = {
        type: simulation.aiState,
        targetCastleId: simulation.targetCastleId ?? "central",
      };
    }
    return true;
  }
  ensurePath(simulation);
  while (
    simulation.path.length > 0 &&
    Math.hypot(
      simulation.path[0].x - simulation.x,
      simulation.path[0].z - simulation.z,
    ) < 0.3
  ) {
    simulation.path.shift();
  }
  const waypoint = simulation.path[0];
  if (!waypoint) {
    simulation.moving = false;
    return true;
  }
  const deltaX = waypoint.x - simulation.x;
  const deltaZ = waypoint.z - simulation.z;
  const distance = Math.hypot(deltaX, deltaZ);
  const step = Math.min(distance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
  if (distance > 0.0001 && step > 0) {
    simulation.x += deltaX / distance * step;
    simulation.z += deltaZ / distance * step;
    simulation.heading = Math.atan2(-deltaX, -deltaZ);
  }
  simulation.moving = step > 0.0001;
  if (
    simulation.groundLockedY === null &&
    simulation.navigation?.terrain
  ) {
    simulation.groundY = sampleNavigationHeight(
      sampleTerrainHeight(
        simulation.navigation.terrain,
        simulation.x,
        simulation.z,
      ),
      simulation.navigation.walkableSurfaces,
      simulation.x,
      simulation.z,
    );
  }
  return true;
}

function updateTaskState(simulation, delta) {
  if (
    simulation.aiState === "soldier-eat" &&
    simulation.isCentralDefender &&
    simulation.profession !== "recruiter" &&
    simulation.gateUnderAttack &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    !simulation.wallPatrolMode &&
    simulation.weaponType < 2 &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    if (!prepareOffscreenSoldierForGateAlert(simulation)) {
      return true;
    }
    simulation.aiState = "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    return false;
  }
  if (
    ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState)
  ) return false;
  if (simulation.taskPhase !== "act") return false;
  if (
    (
      simulation.aiState === "soldier-eat" ||
      simulation.aiState === "fireside"
    ) &&
    Number.isFinite(simulation.fireSeatX) &&
    Number.isFinite(simulation.fireSeatZ)
  ) {
    simulation.x = simulation.fireSeatX;
    simulation.z = simulation.fireSeatZ;
    simulation.heading =
      simulation.fireSeatHeading ?? simulation.heading;
    simulation.goalX = simulation.fireSeatX;
    simulation.goalZ = simulation.fireSeatZ;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.moving = false;
  }
  if (simulation.aiState === "soldier-eat") {
    simulation.hunger = Math.min(100, simulation.hunger + delta * 6);
    if (simulation.hunger >= 100) {
      const exitPosition = findOffscreenMealExitPosition(simulation);
      if (!exitPosition) {
        simulation.hunger = 99.5;
        simulation.moving = false;
        return true;
      }
      const seatIndex = simulation.fireSeatIndex;
      if (seatIndex >= 0) {
        simulation.worldAction = {
          type: "release-fire-seat",
          actorIndex: simulation.index,
          seatIndex,
          leaveInPlace: true,
        };
      }
      simulation.x = exitPosition.x;
      simulation.z = exitPosition.z;
      simulation.groundY = exitPosition.groundY;
      simulation.goalX = exitPosition.x;
      simulation.goalZ = exitPosition.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.fireSeatIndex = -1;
      simulation.aiState = "solo-patrol";
      simulation.taskPhase = "travel";
      simulation.taskTimer = 0;
      simulation.patrolCooldownTimer = 0;
    }
    simulation.moving = false;
    return true;
  }
  if (simulation.aiState === "cook") {
    if (simulation.taskTimer <= 0) {
      simulation.worldAction = { type: "meal-ready", actorIndex: simulation.index };
      simulation.aiState = "wander";
      simulation.taskPhase = "travel";
      simulation.thinkTimer = 0;
    }
    simulation.moving = false;
    return true;
  }
  if (simulation.taskTimer <= 0) {
    if (
      simulation.aiState === "fireside" ||
      simulation.aiState === "gather" ||
      simulation.aiState === "socialize" ||
      simulation.aiState === "observe" ||
      simulation.aiState === "explore" ||
      simulation.aiState === "village-wander" ||
      simulation.aiState === "castle-wander"
    ) {
      if (
        simulation.aiState === "fireside" &&
        simulation.fireSeatIndex >= 0
      ) {
        simulation.worldAction = {
          type: "release-fire-seat",
          actorIndex: simulation.index,
          seatIndex: simulation.fireSeatIndex,
        };
        simulation.fireSeatIndex = -1;
      }
      simulation.aiState =
        simulation.role === "civilian" ? "wander" : "guard";
      simulation.taskPhase = "travel";
      simulation.taskTimer = 0;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.route = [];
    } else {
      simulation.taskPhase = "travel";
    }
  }
  simulation.moving = false;
  return true;
}

function updateRangedAimStall(simulation, target, delta) {
  if (
    simulation.weaponType < 2 ||
    simulation.wallPatrolMode ||
    !target ||
    simulation.moving
  ) {
    simulation.rangedAimStallTimer = 0;
    return false;
  }
  if (simulation.rangedAimStallTargetIndex !== target.index) {
    simulation.rangedAimStallTargetIndex = target.index;
  }
  simulation.rangedAimStallTimer += delta;
  if (simulation.rangedAimStallTimer < 3) return false;

  simulation.rangedAdvanceTargetIndex = target.index;
  simulation.rangedAdvanceTimer = 3;
  simulation.rangedAimStallTimer = 0;
  simulation.rangedDrawTimer = 0;
  simulation.attackTimer = 0;
  simulation.attackResolved = true;
  simulation.attackTargetIndex = -1;
  simulation.combatTarget = null;
  simulation.targetIndex = -1;
  simulation.actionTargetIndex = -1;
  simulation.combatActive = false;
  simulation.action = null;
  const resumeTarget =
    simulation.targetCastleId &&
    !simulation.occupationGarrison
      ? simulation.castleTarget
      : null;
  if (resumeTarget) {
    simulation.goalX = resumeTarget.x;
    simulation.goalZ = resumeTarget.z;
  } else {
    simulation.route = [{ x: target.x, z: target.z }];
    simulation.routeIndex = 0;
    simulation.loopRoute = false;
    simulation.stationaryAtGoal = false;
  }
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.aiState = simulation.enteredCity ? "assault" : "approach";
  return true;
}

function findCitizenBanditThreat(simulation, range) {
  const candidates = getNearbyCombatants(
    simulation.x, simulation.z, range + 20,
  );
  let threat = null;
  let nearestDistance = Infinity;
  for (const candidate of candidates) {
    if (
      !isCitizenBanditThreat(candidate, simulation) ||
      Math.abs((candidate.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9
    ) continue;
    const distance = Math.hypot(
      candidate.x - simulation.x,
      candidate.z - simulation.z,
      (candidate.groundY ?? 0) - (simulation.groundY ?? 0),
    );
    if (
      distance >= nearestDistance ||
      distance > range + (candidate.visibilityRange ?? 0) ||
      !hasLineOfSight(simulation, candidate)
    ) continue;
    threat = candidate;
    nearestDistance = distance;
  }
  return threat;
}

function leaveCitizenFireSeat(simulation) {
  if (!(simulation.fireSeatIndex >= 0)) return;
  simulation.worldAction = {
    type: "release-fire-seat",
    actorIndex: simulation.index,
    seatIndex: simulation.fireSeatIndex,
    leaveInPlace: true,
  };
  simulation.fireSeatIndex = -1;
}

function chooseCitizenRefugeWanderGoal(simulation) {
  const job = simulation.navigation;
  const centerX = simulation.centralCastleX ?? 0;
  const centerZ = simulation.centralCastleZ ?? 0;
  const limit = Math.max(6, (simulation.centralInteriorLimit ?? 25) - 4);
  let goalX = simulation.x;
  let goalZ = simulation.z;
  if (job) {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const candidateX =
        centerX + (randomFor(simulation) * 2 - 1) * limit;
      const candidateZ =
        centerZ + (randomFor(simulation) * 2 - 1) * limit;
      if (!isWalkable(job, candidateX, candidateZ)) continue;
      goalX = candidateX;
      goalZ = candidateZ;
      break;
    }
  }
  simulation.goalX = goalX;
  simulation.goalZ = goalZ;
  simulation.aiState = "castle-wander";
  simulation.taskPhase = "travel";
  simulation.taskTimer = 0;
  simulation.route = [];
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
}

function updateOffscreenCitizenCommute(simulation) {
  const village = simulation.villageReturn;
  const gate = simulation.refugeGate;
  if (
    simulation.role !== "civilian" ||
    simulation.profession !== "citizen" ||
    simulation.aiState !== "travel-village" ||
    !village?.entry ||
    !village?.home ||
    !village?.road ||
    !gate
  ) return;

  let phase = simulation.commutePhase;
  const previousPhase = phase;
  if (![
    "approach-gate",
    "align-gate",
    "cross-gate",
    "leave-gate",
    "village",
    "enter-house",
  ].includes(phase)) {
    phase = "approach-gate";
  }
  if (
    simulation.villageGateClosed &&
    ["approach-gate", "align-gate", "cross-gate"].includes(phase) &&
    Math.abs(simulation.x - (simulation.centralCastleX ?? 0)) <
      gate.insideHalfExtent &&
    Math.abs(simulation.z - (simulation.centralCastleZ ?? 0)) <
      gate.insideHalfExtent
  ) {
    simulation.refugeState = "shelter";
    simulation.refugeSafeTimer = 15;
    chooseCitizenRefugeWanderGoal(simulation);
    return;
  }

  let goalX = gate.insideX;
  let goalZ = gate.insideZ;
  if (
    phase === "approach-gate" &&
    Math.hypot(simulation.x - goalX, simulation.z - goalZ) <= 1.8
  ) {
    phase = "align-gate";
  }
  if (phase === "align-gate") {
    goalX = gate.insideX;
    goalZ = village.gateAlignmentZ ?? village.gateFaceZ - 1.25;
    if (simulation.z <= goalZ + 0.9) phase = "cross-gate";
  }
  if (phase === "cross-gate") {
    goalX = gate.outsideX;
    goalZ = gate.outsideZ;
    if (simulation.z <= goalZ + 0.9) phase = "leave-gate";
  }
  if (phase === "leave-gate") {
    goalX = village.road.x;
    goalZ = village.road.z;
    if (simulation.z <= goalZ + 1) phase = "village";
  }
  if (phase === "village") {
    if (isCitizenEnteringVillageHouse(
      simulation,
      village.entry.x,
      village.entry.z,
    )) {
      phase = "enter-house";
    } else {
      goalX = village.entry.x;
      goalZ = village.entry.z;
    }
  }
  if (phase === "enter-house") {
    goalX = village.home.x;
    goalZ = village.home.z;
    if (Math.hypot(simulation.x - goalX, simulation.z - goalZ) <= 0.7) {
      simulation.aiState = "village-wander";
      simulation.taskPhase = "travel";
      simulation.taskTimer = 0;
      simulation.villageWanderRemaining = Math.max(
        48,
        simulation.villageWanderRemaining || 0,
      );
      simulation.anchorX = goalX;
      simulation.anchorZ = goalZ;
      simulation.goalX = goalX;
      simulation.goalZ = goalZ;
      simulation.route = [];
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.stationaryAtGoal = false;
      beginOffscreenVillageHouseExit(simulation);
      return;
    }
  }
  simulation.commutePhase = phase;
  if (phase !== previousPhase) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
  }
  simulation.goalX = goalX;
  simulation.goalZ = goalZ;
  simulation.taskPhase = "travel";
  simulation.stationaryAtGoal = false;
  simulation.pauseRemaining = 0;
  simulation.route = [];
}

function beginOffscreenVillageHouseExit(simulation) {
  const entry = simulation.villageReturn.entry;
  simulation.aiState = "village-wander";
  simulation.taskPhase = "exit-house";
  simulation.goalX = entry.x;
  simulation.goalZ = entry.z;
  simulation.route = [];
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
}

function startOffscreenCitizenVillageWork(simulation) {
  const plan = createCitizenVillageWorkPlan(
    simulation.index,
    simulation.villageWorkCycle,
    simulation.villageReturn.workSites,
  );
  simulation.villageWorkCycle = plan.cycle;
  simulation.villageWorkType = plan.type;
  simulation.villageWorkPhase = plan.phase;
  simulation.villageWorkDestinationX = plan.destinationX ?? 0;
  simulation.villageWorkDestinationZ = plan.destinationZ ?? 0;
  simulation.villageWorkHeading = plan.heading;
  simulation.villageWorkDestinationHeading =
    plan.destinationHeading ?? plan.heading;
  simulation.aiState = "village-work";
  simulation.taskPhase = "travel";
  simulation.taskTimer = 0;
  simulation.goalX = plan.targetX;
  simulation.goalZ = plan.targetZ;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  simulation.route = [];
  simulation.stationaryAtGoal = false;
  simulation.moving = false;
  queueNPCThought(
    simulation,
    getCitizenVillageWorkThought(plan.type, plan.phase),
    3.2,
    simulation.thoughtNextDisplayAt ?? 0,
  );
}

function returnOffscreenCitizenToCastle(simulation) {
  const target = simulation.villageReturn.castleReturn;
  if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) {
    throw new Error("Offscreen village citizen return requires a castle gate target.");
  }
  simulation.aiState = "travel-castle";
  simulation.taskPhase = "travel";
  simulation.goalX = target.x;
  simulation.goalZ = target.z;
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  simulation.route = [];
  simulation.stationaryAtGoal = false;
  simulation.moving = false;
}

function updateOffscreenCitizenWork(simulation, delta) {
  if (
    simulation.role !== "civilian" ||
    simulation.profession !== "citizen" ||
    !simulation.villageReturn?.workSites
  ) return false;

  if (simulation.aiState === "village-wander") {
    if (simulation.taskPhase === "exit-house") {
      if (Math.hypot(
        simulation.goalX - simulation.x,
        simulation.goalZ - simulation.z,
      ) > 0.3) return false;
      simulation.taskPhase = "rest";
      simulation.taskTimer = Math.max(2, simulation.taskTimer || 0);
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.moving = false;
      return true;
    }
    if (simulation.taskPhase !== "act" && simulation.taskPhase !== "rest") {
      return false;
    }
    simulation.taskTimer = Math.max(
      0,
      (simulation.taskTimer ?? 0) - delta,
    );
    simulation.villageWanderRemaining = Math.max(
      0,
      (simulation.villageWanderRemaining || 0) - delta,
    );
    simulation.moving = false;
    if (simulation.taskTimer > 0) return true;
    if (simulation.villageWanderRemaining <= 0) {
      returnOffscreenCitizenToCastle(simulation);
      return true;
    }
    startOffscreenCitizenVillageWork(simulation);
    return true;
  }

  if (simulation.aiState !== "village-work") return false;
  simulation.villageWanderRemaining = Math.max(
    0,
    (simulation.villageWanderRemaining || 0) - delta,
  );
  if (
    simulation.taskPhase === "travel" &&
    Math.hypot(
      simulation.goalX - simulation.x,
      simulation.goalZ - simulation.z,
    ) <= (
      simulation.villageWorkType === "sack" &&
      simulation.villageWorkPhase === "pickup"
        ? CITIZEN_SACK_PICKUP_ARRIVAL_DISTANCE
        : 0.65
    )
  ) {
    simulation.taskPhase = "act";
    simulation.taskTimer = simulation.villageWorkType === "sack"
      ? simulation.villageWorkPhase === "pickup"
        ? CITIZEN_VILLAGE_WORK_DURATION.sackPickup
        : CITIZEN_VILLAGE_WORK_DURATION.sackDelivery
      : CITIZEN_VILLAGE_WORK_DURATION[simulation.villageWorkType];
    simulation.heading = turnTowardCitizenVillageWork(
      simulation.heading,
      simulation.villageWorkHeading,
      delta,
    );
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.moving = false;
    queueNPCThought(
      simulation,
      getCitizenVillageWorkThought(
        simulation.villageWorkType,
        simulation.villageWorkType === "sack" &&
          simulation.villageWorkPhase === "deliver"
          ? "deliver"
          : "act",
      ),
      3.2,
      simulation.thoughtNextDisplayAt ?? 0,
    );
    return true;
  }
  if (simulation.taskPhase !== "act") return false;
  simulation.heading = turnTowardCitizenVillageWork(
    simulation.heading,
    simulation.villageWorkHeading,
    delta,
  );
  simulation.taskTimer = Math.max(
    0,
    (simulation.taskTimer ?? 0) - delta,
  );
  simulation.moving = false;
  if (simulation.taskTimer > 0) return true;
  if (
    simulation.villageWorkType === "sack" &&
    simulation.villageWorkPhase === "pickup"
  ) {
    simulation.villageWorkPhase = "deliver";
    simulation.villageWorkHeading =
      simulation.villageWorkDestinationHeading;
    simulation.taskPhase = "travel";
    simulation.goalX = simulation.villageWorkDestinationX;
    simulation.goalZ = simulation.villageWorkDestinationZ;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    queueNPCThought(
      simulation,
      getCitizenVillageWorkThought("sack", "deliver"),
      3.2,
      simulation.thoughtNextDisplayAt ?? 0,
    );
    return true;
  }

  simulation.villageWorkType = null;
  simulation.villageWorkPhase = null;
  if (simulation.villageWanderRemaining <= 0) {
    returnOffscreenCitizenToCastle(simulation);
  } else {
    simulation.aiState = "village-wander";
    simulation.taskPhase = "rest";
    simulation.taskTimer = 2.8;
    simulation.goalX = simulation.x;
    simulation.goalZ = simulation.z;
    queueNPCThought(
      simulation,
      "工作先告一段落，歇口氣再接著忙。",
      2.8,
      simulation.thoughtNextDisplayAt ?? 0,
    );
  }
  return true;
}

function hasManagedCitizenGoal(simulation) {
  return simulation.role === "civilian" &&
    (
      simulation.aiState === "travel-village" ||
      simulation.aiState === "village-work" ||
      simulation.aiState === "travel-castle" ||
      simulation.aiState === "gate-closed-return" ||
      simulation.refugeState === "outside" ||
      (
        simulation.aiState === "village-wander" &&
        simulation.taskPhase === "exit-house"
      ) ||
      (
        simulation.refugeState === "shelter" &&
        (simulation.aiState === "castle-wander" || simulation.aiState === "flee")
      )
    );
}

function findVisibleCentralRefugeEnemy(simulation, range, gate) {
  for (const candidate of combatants) {
    if (!isCentralRefugeEnemy(candidate) ||
        Math.abs(candidate.x) >= gate.insideHalfExtent ||
        Math.abs(candidate.z) >= gate.insideHalfExtent) continue;
    const distance = Math.hypot(
      candidate.x - simulation.x,
      (candidate.groundY ?? 0) - (simulation.groundY ?? 0),
      candidate.z - simulation.z,
    );
    if (distance <= range + (candidate.visibilityRange ?? 0) &&
        hasLineOfSight(simulation, candidate)) return candidate;
  }
  return null;
}

function updateCitizenRefuge(simulation, delta) {
  const gate = simulation.refugeGate;
  const village = simulation.villageReturn;
  if (
    !simulation.alive ||
    simulation.role !== "civilian" ||
    !gate ||
    (!simulation.refugeState && (simulation.profession !== "citizen" || !village)) ||
    (simulation.refugeCastleId !== "central" &&
      (simulation.homeCastleId || simulation.profession !== "citizen"))
  ) return false;

  const threat = findCitizenBanditThreat(simulation, simulation.visionRange ?? gate.threatRange);
  if (simulation.refugeCastleId !== "central" && threat?.faction !== "nomad-bandit") return false;
  if (threat) leaveCitizenFireSeat(simulation);
  if (
    threat && simulation.refugeState !== "outside" &&
    Math.abs(simulation.x) < gate.insideHalfExtent &&
    Math.abs(simulation.z) < gate.insideHalfExtent
  ) {
    simulation.refugeCastleId = "central";
    simulation.refugeState = "shelter";
    simulation.refugeSafeTimer = 0;
    return false;
  }
  if (threat && !simulation.refugeState) {
    if (simulation.aiState !== "flee") {
      simulation.fleeSpeedMultiplier =
        chooseCivilianFleeMultiplier(randomFor(simulation));
    }
    simulation.refugeCastleId = "central";
    simulation.refugeState = "flee";
    simulation.refugeSafeTimer = 0;
    simulation.fleeTargetIndex = threat.index;
    simulation.route = [];
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pauseRemaining = 0;
  }
  if (!simulation.refugeState) return false;

  if (
    simulation.profession === "citizen" &&
    simulation.refugeState !== "outside" &&
    (simulation.refugeState === "flee" || threat?.faction === "nomad-bandit") &&
    findVisibleCentralRefugeEnemy(simulation, simulation.visionRange ?? gate.threatRange, gate)
  ) {
    simulation.refugeState = "outside";
    simulation.centralRefugeAreaUnsafe = true;
    simulation.refugeEscapeGoalReady = false;
    simulation.refugeEscapeRetry = 0;
    simulation.refugeEscapeWarning = false;
    simulation.route = [];
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
  }
  if (simulation.refugeState === "outside") {
    if (simulation.centralRefugeAreaUnsafe === false) {
      simulation.refugeState = null;
      simulation.refugeEscapeGoalReady = false;
      simulation.refugeSafeTimer = 0;
      simulation.fleeTargetIndex = -1;
      simulation.targetIndex = -1;
      simulation.aiState = "travel-village";
      simulation.commutePhase = "village";
      simulation.taskPhase = "travel";
      simulation.goalX = village.entry.x;
      simulation.goalZ = village.entry.z;
      simulation.route = [];
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.pathReplanRemaining = 0;
      simulation.pauseRemaining = 0;
      simulation.stationaryAtGoal = false;
      return false;
    }
    simulation.aiState = "flee";
    simulation.refugeEscapeRetry = Math.max(0, (simulation.refugeEscapeRetry ?? 0) - delta);
    if (!simulation.refugeEscapeGoalReady && simulation.refugeEscapeRetry <= 0) {
      if (simulation.navigation && chooseCitizenEscapePoint(
        simulation.villageWorkPoints, gate.castleThreatRadius, world.halfExtent,
        () => randomFor(simulation),
        (x, z) => isWalkable(simulation.navigation, x, z),
        citizenEscapePoint,
      )) {
        simulation.goalX = citizenEscapePoint.x;
        simulation.goalZ = citizenEscapePoint.z;
        simulation.refugeEscapeGoalReady = true;
        simulation.refugeEscapeWarning = false;
        simulation.route = [];
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pathReplanRemaining = 0;
      } else {
        simulation.refugeEscapeRetry = 1;
        if (!simulation.refugeEscapeWarning) {
          console.warn("Offscreen citizen could not find a walkable outside refuge.", simulation.index);
          simulation.refugeEscapeWarning = true;
        }
      }
    }
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = true;
    if (!simulation.refugeEscapeGoalReady ||
        Math.hypot(simulation.goalX - simulation.x, simulation.goalZ - simulation.z) <= 0.8) {
      simulation.moving = false;
      simulation.movementState = "idle";
      return true;
    }
    simulation.movementState = getNPCMovementState(simulation);
    return false;
  }

  if (
    Math.abs(simulation.x) < gate.insideHalfExtent &&
    Math.abs(simulation.z) < gate.insideHalfExtent
  ) {
    simulation.refugeState = "shelter";
    let unsafe =
      Boolean(threat) ||
      simulation.centralCastleBattleActive === true ||
      simulation.villageRaidActive === true;
    if (!unsafe && village?.home) {
      for (const candidate of getNearbyCombatants(village.home.x, village.home.z, 60)) {
        if (
          isCitizenBanditThreat(candidate, simulation) &&
          Math.hypot(candidate.x - village.home.x, candidate.z - village.home.z) <= 60
        ) {
          unsafe = true;
          break;
        }
      }
    }
    simulation.refugeSafeTimer = unsafe ? 0 : (simulation.refugeSafeTimer ?? 0) + delta;
    if (simulation.refugeSafeTimer >= 15 && !simulation.villageGateClosed) {
      simulation.refugeState = null;
      simulation.fleeTargetIndex = -1;
      if (simulation.profession === "citizen" && village?.home && gate) {
        simulation.aiState = "travel-village";
        simulation.commutePhase = "approach-gate";
        simulation.taskPhase = "travel";
        simulation.taskTimer = 0;
        simulation.goalX = gate.insideX;
        simulation.goalZ = gate.insideZ;
        simulation.route = [];
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pathReplanRemaining = 0;
        simulation.pauseRemaining = 0;
        simulation.stationaryAtGoal = false;
      } else {
        simulation.aiState = "wander";
        simulation.goalX = NaN;
        simulation.goalZ = NaN;
        simulation.stationaryAtGoal = false;
      }
      return false;
    }
    simulation.targetIndex = -1;
    simulation.fleeTargetIndex = -1;
    if (
      simulation.aiState !== "castle-wander" ||
      simulation.taskPhase !== "travel" ||
      !Number.isFinite(simulation.goalX) ||
      !Number.isFinite(simulation.goalZ) ||
      Math.hypot(
        simulation.goalX - simulation.x,
        simulation.goalZ - simulation.z,
      ) <= 0.8
    ) {
      chooseCitizenRefugeWanderGoal(simulation);
    }
    simulation.refugeState = "shelter";
    simulation.aiState = "castle-wander";
    simulation.taskPhase = "travel";
    simulation.taskTimer = 0;
    simulation.stationaryAtGoal = false;
    simulation.pauseRemaining = 0;
    return false;
  }

  simulation.refugeState = "flee";
  simulation.aiState = "flee";
  if (threat) simulation.fleeTargetIndex = threat.index;
  const x = simulation.villageGateClosed ? gate.outsideX : gate.insideX;
  const z = simulation.villageGateClosed ? gate.outsideZ : gate.insideZ;
  if (simulation.goalX !== x || simulation.goalZ !== z) {
    simulation.goalX = x;
    simulation.goalZ = z;
    simulation.route = [];
    simulation.path = [];
    simulation.pathGoalKey = "";
  }
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = true;
  if (simulation.villageGateClosed && Math.hypot(simulation.x - x, simulation.z - z) <= 0.8) {
    simulation.moving = false;
    simulation.movementState = "idle";
    return true;
  }
  simulation.movementState = getNPCMovementState(simulation);
  return false;
}

function updateCitizenFlee(simulation) {
  if (
    !simulation.alive || simulation.role !== "civilian" ||
    (simulation.refugeState && simulation.refugeState !== "shelter") ||
    (!simulation.refugeState && simulation.refugeCastleId === "central" &&
      simulation.refugeGate && simulation.villageReturn)
  ) return;
  const threat = findCitizenBanditThreat(simulation, simulation.visionRange ?? 28);
  if (!threat) {
    if (simulation.aiState === "flee") {
      simulation.fleeTargetIndex = -1;
      simulation.targetIndex = -1;
      simulation.aiState = "wander";
      simulation.goalX = NaN;
      simulation.goalZ = NaN;
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    return;
  }

  const dx = simulation.x - threat.x;
  const dz = simulation.z - threat.z;
  const distance = Math.hypot(dx, dz) || 1;
  let goalX = simulation.x + dx / distance * 8;
  let goalZ = simulation.z + dz / distance * 8;
  if (simulation.refugeState === "shelter" && simulation.refugeGate) {
    const limit = simulation.refugeGate.insideHalfExtent - 0.9;
    goalX = Math.max(-limit, Math.min(limit, goalX));
    goalZ = Math.max(-limit, Math.min(limit, goalZ));
  }
  leaveCitizenFireSeat(simulation);
  if (simulation.aiState !== "flee") {
    simulation.fleeSpeedMultiplier =
      chooseCivilianFleeMultiplier(randomFor(simulation));
  }
  if (simulation.aiState !== "flee" || simulation.fleeTargetIndex !== threat.index) {
    simulation.path = [];
    simulation.pathGoalKey = "";
  }
  simulation.aiState = "flee";
  simulation.fleeTargetIndex = threat.index;
  simulation.targetIndex = threat.index;
  simulation.goalX = goalX;
  simulation.goalZ = goalZ;
  simulation.route = [];
  simulation.pauseRemaining = 0;
  simulation.stationaryAtGoal = false;
  simulation.taskPhase = "travel";
}

function resolvePendingCentralCitizenAttack(simulation, delta) {
  if (
    simulation.role !== "bandit" || simulation.insideCentralCastle !== true ||
    !(simulation.attackTimer > 0) || simulation.attackResolved ||
    !(simulation.attackTargetIndex >= 0)
  ) return false;
  const handoffTarget = simulation.combatTarget?.index === simulation.attackTargetIndex
    ? simulation.combatTarget
    : null;
  const target = combatantsByIndex.get(simulation.attackTargetIndex) ??
    (!hasCombatantSnapshot ? handoffTarget : null);
  if (!isBanditCitizenTarget(simulation, target) &&
      !isBanditCitizenTarget(simulation, handoffTarget)) return false;
  const continuePursuit = simulation.weaponType < 2 && target?.alive &&
    target.insideCentralCastle === true &&
    canMoveWhileMeleeAttacking(
      simulation,
      simulations.get(target.index) ?? target,
    );
  if (!continuePursuit) {
    simulation.actionCooldown = Math.max(0, simulation.actionCooldown - delta);
  }
  simulation.attackTimer = Math.max(0, simulation.attackTimer - delta);
  if (simulation.attackTimer > runtimeTuning.npcAttackDuration * 0.5) {
    return continuePursuit ? "continue" : "handled";
  }
  simulation.attackResolved = true;
  simulation.attackTargetIndex = -1;
  if (!target?.alive || target.insideCentralCastle !== true) {
    simulation.moving = false;
    return "handled";
  }
  const dx = target.x - simulation.x;
  const dz = target.z - simulation.z;
  const distance = Math.hypot(dx, dz);
  const forward = distance <= 0.001 ||
    (dx * -Math.sin(simulation.heading) + dz * -Math.cos(simulation.heading)) / distance >= -0.001;
  const inRange = simulation.weaponType >= 2
    ? distance <= getCombatVisionRange(simulation, target) && hasClearRangedShot(simulation, target)
    : distance <= getNPCAttackRangeForTarget(simulation.weaponType, target.isPlayer === true) +
        getNPCSpearHitTolerance(simulation.weaponType, target.isPlayer === true) &&
      Math.abs((target.groundY ?? 0) - (simulation.groundY ?? 0)) <= 0.9 &&
      (simulation.weaponType !== 1 || distance <= 1.9 || hasLineOfSight(simulation, target));
  if (forward && inRange && !crossesClosedGateGeometry(simulation, target)) {
    simulation.action = target;
  }
  if (continuePursuit) return "continue";
  simulation.moving = false;
  return "handled";
}

function updateSimulation(simulation, delta) {
  if (
    simulation.targetCastleId === "central" &&
    simulation.faction !== simulation.centralCastleFaction &&
    areAlliedFactions(simulation.faction, simulation.centralCastleFaction)
  ) {
    simulation.targetCastleId = null;
    simulation.castleTarget = null;
    simulation.centralPostCombatPending = false;
    simulation.centralPostCombatOrder = false;
    simulation.structureAction = null;
    if (!simulation.combatActive) {
      simulation.aiState = "guard";
      simulation.goalX = simulation.x;
      simulation.goalZ = simulation.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
  }
  if (simulation.playerRecruited) {
    simulation.gateAttackCooldown = Math.max(0, (simulation.gateAttackCooldown ?? 0) - delta);
  }
  if (
    simulation.playerRecruited && simulation.aiState === "recruit-siege" &&
    simulation.primaryWeaponType >= 2 && simulation.weaponType === 0
  ) {
    simulation.weaponType = simulation.primaryWeaponType;
    simulation.rangedDrawTimer = 0;
    simulation.pendingSidearm = false;
  }
  if (simulation.guardTimer > 0) beginNPCGuard(simulation, simulation.guardTimer);
  simulation.guardTimer = Math.max(0, (simulation.guardTimer || 0) - delta);
  const pendingCitizenAttack = resolvePendingCentralCitizenAttack(simulation, delta);
  if (pendingCitizenAttack === "handled") return;
  if (updateOffscreenRecruitRockDefense(simulation, delta)) return;
  if (updateCitizenRefuge(simulation, delta)) return;
  updateCitizenFlee(simulation);
  updateOffscreenCitizenCommute(simulation);
  if (updateOffscreenCitizenWork(simulation, delta)) return;
  const campRoutineActive =
    Number.isInteger(simulation.banditCampId) &&
    simulation.banditCampMode === "camp";
  const campNonCastleOrder =
    Number.isInteger(simulation.banditCampId) &&
    (simulation.banditCampMode === "village-raid" ||
      simulation.banditCampMode === "return") ||
    hasNomadInvasionOrder(simulation);
  const previousAiState = simulation.aiState;
  const previousGoalX = simulation.goalX;
  const previousGoalZ = simulation.goalZ;
  const nomadInvasionOrder = hasNomadInvasionOrder(simulation);
  if (
    campNonCastleOrder &&
    !(nomadInvasionOrder && (simulation.combatActive || simulation.combatTarget)) &&
    !(nomadInvasionOrder
      ? setNomadInvasionOrderGoal(simulation)
      : setBanditCampOrderGoal(simulation))
  ) {
    throw new Error("Non-castle raid requires a finite destination.");
  }
  const outsideCentralGate =
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    hasCrossedCentralGate(simulation.z, simulation.centralGateDoorZ);
  if (!campNonCastleOrder && (simulation.aiState === "engage" || simulation.combatTarget)) {
    simulation.centralPostCombatPending = true;
  }
  if (campNonCastleOrder) simulation.centralPostCombatPending = false;
  if (simulation.centralPostCombatPending) {
    const terrainHeight =
      simulation.faction !== "lord" &&
      !areAlliedFactions(simulation.faction, simulation.centralCastleFaction) &&
      !simulation.centralPostCombatOrder &&
      simulation.navigation
      ? sampleTerrainHeight(
          simulation.navigation.terrain,
          simulation.x,
          simulation.z,
        )
      : NaN;
    const eligible = shouldStartCentralSiegeAfterCombat(
      simulation,
      simulation.faction,
      simulation.centralCastleFaction,
      simulation.centralSiegeWallExtent,
      terrainHeight,
    );
    if (eligible && !selectCombatTarget(simulation)) {
      if (
        simulation.targetCastleId === "central" &&
        !simulation.occupationGarrison
      ) {
        simulation.centralPostCombatPending = false;
        simulation.centralPostCombatSiege = true;
        simulation.centralPostCombatOrder = true;
      } else if (simulation.centralSiegeTarget) {
        simulation.centralPostCombatPending = false;
        simulation.centralPostCombatSiege = true;
        simulation.centralPostCombatOrder = true;
        simulation.targetCastleId = "central";
        simulation.homeCastleId = null;
        simulation.garrisonLevel = null;
        simulation.occupationGarrison = false;
        simulation.isCentralDefender = false;
        simulation.departingSource = false;
        simulation.expeditionSourceBypassComplete = true;
        simulation.factionDeparted = true;
        simulation.enteredCity = simulation.insideCentralCastle === true;
        simulation.combatMode = "attack-castle";
        simulation.combatActive = false;
        simulation.combatTarget = null;
        simulation.targetIndex = -1;
        simulation.actionTargetIndex = -1;
        simulation.retaliationTargetIndex = -1;
        simulation.retaliationTimer = 0;
        simulation.aiState = simulation.enteredCity ? "assault" : "approach";
        simulation.castleTarget = simulation.centralSiegeTarget;
        simulation.goalX = simulation.castleTarget.x;
        simulation.goalZ = simulation.castleTarget.z;
        simulation.route = [];
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pauseRemaining = 0;
        simulation.stationaryAtGoal = false;
      }
    } else if (!eligible && !simulation.combatTarget) {
      simulation.centralPostCombatPending = false;
    }
  }
  if (
    simulation.weaponType >= 2 &&
    !simulation.wallPatrolMode &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    !simulation.rangedAdvanceUntilClear &&
    Number.isFinite(simulation.goalX) &&
    Number.isFinite(simulation.goalZ)
  ) {
    simulation.rangedResumeGoalX = simulation.goalX;
    simulation.rangedResumeGoalZ = simulation.goalZ;
    simulation.rangedResumeAiState = simulation.aiState;
  }
  simulation.rangedAdvanceTimer = Math.max(
    0,
    (simulation.rangedAdvanceTimer ?? 0) - delta,
  );
  if (simulation.rangedAdvanceTimer <= 0) {
    simulation.rangedAdvanceTargetIndex = -1;
    simulation.rangedAdvanceUntilClear = false;
  }
  updateWallDefenderHeading(simulation, simulation.combatTarget);
  simulation.retaliationTimer = Math.max(
    0,
    (simulation.retaliationTimer ?? 0) - delta,
  );
  const retaliationTarget =
    simulation.retaliationTimer > 0 &&
    Number.isInteger(simulation.retaliationTargetIndex) &&
    simulation.retaliationTargetIndex >= 0
      ? combatants.find(
          (target) =>
            target.index === simulation.retaliationTargetIndex &&
            target.alive &&
            (simulation.profession !== "recruiter" || target.insideCentralCastle === true) &&
            (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
            !areAlliedFactions(target.faction, simulation.faction) &&
            !isMeleeWallTarget(simulation, target) &&
            !isOutsideOutlyingWallTarget(simulation, target) &&
            !isCentralGroundExitBlocked(simulation, target),
        ) ?? null
      : null;
  if (!retaliationTarget && simulation.retaliationTargetIndex >= 0) {
    simulation.retaliationTargetIndex = -1;
    simulation.retaliationTimer = 0;
  }
  const centralExpeditionGuardDuty = Boolean(
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    !outsideCentralGate &&
    simulation.expeditionSourceGateOpen === false
  );
  const centralExpeditionInteriorEnemy =
    centralExpeditionGuardDuty
    ? combatants
        .filter((target) =>
          target.alive &&
          (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
          !areAlliedFactions(target.faction, simulation.faction) &&
          target.faction !== "civilian" &&
          target.weaponType >= 0 &&
          !isMeleeWallTarget(simulation, target) &&
          (target.targetCastleId === "central" || target.playerRecruited === true) &&
          target.insideCentralCastle === true
        )
        .sort((a, b) =>
          Math.hypot(a.x - simulation.x, a.z - simulation.z) -
          Math.hypot(b.x - simulation.x, b.z - simulation.z)
        )[0] ?? null
    : null;
  const outlyingExpeditionGuardDuty = Boolean(
    simulation.departingSource &&
    simulation.sourceCastleId &&
    simulation.sourceCastleId !== "central" &&
    simulation.expeditionSourceGateOpen === false &&
    simulation.insideOutlyingCastleIds?.includes(
      simulation.sourceCastleId,
    )
  );
  const outlyingExpeditionInteriorEnemy = outlyingExpeditionGuardDuty
    ? combatants
        .filter((target) =>
          target.alive &&
          (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
          !areAlliedFactions(target.faction, simulation.faction) &&
          target.faction !== "civilian" &&
          target.weaponType >= 0 &&
          isOutlyingGarrisonTarget(simulation.sourceCastleId, target) &&
          !(
            simulation.weaponType < 2 &&
            target.homeCastleId &&
            target.garrisonLevel === "wall"
          ) &&
          target.insideOutlyingCastleIds?.includes(
            simulation.sourceCastleId,
          )
        )
        .sort((a, b) =>
          Math.hypot(a.x - simulation.x, a.z - simulation.z) -
          Math.hypot(b.x - simulation.x, b.z - simulation.z)
        )[0] ?? null
    : null;
  const guardDutyTarget =
    (simulation.role === "soldier" || simulation.role === "bandit") &&
    (
      (simulation.aiState === "move-to-gate-guard" && !outsideCentralGate) ||
      centralExpeditionGuardDuty ||
      outlyingExpeditionGuardDuty
    )
      ? findVisibleGuardDutyTarget(simulation)
      : null;
  const centralExpeditionApproachingGuard =
    centralExpeditionGuardDuty &&
    !centralExpeditionInteriorEnemy &&
    !guardDutyTarget &&
    Math.hypot(
      simulation.gateGuardX - simulation.x,
      simulation.gateGuardZ - simulation.z,
    ) > 0.8;
  if (guardDutyTarget) {
    if (simulation.combatTarget?.index !== guardDutyTarget.index) {
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.combatTarget = guardDutyTarget;
    simulation.targetIndex = guardDutyTarget.index;
    simulation.actionTargetIndex = guardDutyTarget.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
  }
  if (
    centralExpeditionGuardDuty &&
    !centralExpeditionInteriorEnemy &&
    !guardDutyTarget &&
    !simulation.combatTarget &&
    Math.hypot(
      simulation.gateGuardX - simulation.x,
      simulation.gateGuardZ - simulation.z,
    ) <= 3
  ) {
    const guardDeltaX = simulation.gateGuardX - simulation.x;
    const guardDeltaZ = simulation.gateGuardZ - simulation.z;
    const guardDistance = Math.hypot(guardDeltaX, guardDeltaZ);
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.aiState = "move-to-gate-guard";
    if (guardDistance <= 0.35) {
      simulation.aiState = "gate-guard";
      simulation.x = simulation.gateGuardX;
      simulation.z = simulation.gateGuardZ;
      simulation.moving = false;
      simulation.heading = Math.atan2(
        simulation.x - simulation.centralCastleX,
        simulation.z - (simulation.centralCastleZ - simulation.centralWallExtent),
      );
      return;
    }
    const step = Math.min(guardDistance, getNPCTravelSpeed(simulation, simulation.speed) * delta);
    simulation.x += guardDeltaX / guardDistance * step;
    simulation.z += guardDeltaZ / guardDistance * step;
    simulation.heading = Math.atan2(
      simulation.x - simulation.centralCastleX,
      simulation.z - (simulation.centralCastleZ - simulation.centralWallExtent),
    );
    simulation.moving = true;
    return;
  }
  if (centralExpeditionApproachingGuard) {
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
  }
  if (centralExpeditionInteriorEnemy && !guardDutyTarget) {
    simulation.combatTarget = centralExpeditionInteriorEnemy;
    simulation.targetIndex = centralExpeditionInteriorEnemy.index;
    simulation.actionTargetIndex = centralExpeditionInteriorEnemy.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
    simulation.goalX = centralExpeditionInteriorEnemy.x;
    simulation.goalZ = centralExpeditionInteriorEnemy.z;
    simulation.path = [];
    simulation.pathGoalKey = "";
  }
  const departureEnemy =
    simulation.departingSource && !centralExpeditionApproachingGuard
      ? guardDutyTarget ?? (outlyingExpeditionGuardDuty
        ? outlyingExpeditionInteriorEnemy
        : getNearbyCombatants(
            simulation.x,
            simulation.z,
            getCombatVisionRange(simulation, null),
          )
          .filter((target) =>
            target.alive &&
            (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
            !areAlliedFactions(target.faction, simulation.faction) &&
            target.faction !== "civilian" &&
            target.weaponType >= 0 &&
            !isMeleeWallTarget(simulation, target) &&
            (
              simulation.sourceCastleId !== "central" ||
              outsideCentralGate ||
              simulation.expeditionSourceGateOpen === true ||
              target.insideCentralCastle === true
            ) &&
            (
              simulation.weaponType < 2 ||
              hasLineOfSight(simulation, target)
            )
          )
          .sort((a, b) =>
            Math.hypot(a.x - simulation.x, a.z - simulation.z) -
            Math.hypot(b.x - simulation.x, b.z - simulation.z)
          )[0] ?? null)
      : null;
  if (departureEnemy) {
    if (simulation.combatTarget?.index !== departureEnemy.index) {
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.combatTarget = departureEnemy;
    simulation.targetIndex = departureEnemy.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
    simulation.goalX = departureEnemy.x;
    simulation.goalZ = departureEnemy.z;
    simulation.route = [];
  }
  if (outlyingExpeditionGuardDuty && !departureEnemy) {
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
    simulation.aiState = "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.route = [];
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pauseRemaining = 0;
  }
  if (
    simulation.targetCastleId === "central" &&
    !simulation.departingSource &&
    simulation.faction !== "civilian" &&
    !areAlliedFactions(simulation.faction, simulation.centralCastleFaction)
  ) {
    simulation.expeditionSourceBypassComplete = true;
    simulation.combatMode = "attack-castle";
    simulation.factionAttackReadyAt = -1;
  }
  if (
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    !outsideCentralGate &&
    simulation.gateUnderAttack &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    !departureEnemy
  ) {
    simulation.aiState = "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = false;
  } else if (
    simulation.departingSource &&
    simulation.sourceCastleId === "central" &&
    !outsideCentralGate &&
    simulation.expeditionSourceGateOpen === false &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    !departureEnemy
  ) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.aiState = "move-to-gate-guard";
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = false;
  } else if (
    simulation.departingSource &&
    simulation.expeditionSourceGateOpen === false &&
    !departureEnemy &&
    !outsideCentralGate &&
    !outlyingExpeditionGuardDuty
  ) {
    simulation.moving = false;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.goalX = simulation.x;
    simulation.goalZ = simulation.z;
    simulation.aiState = "gate-guard";
    return;
  }
  if (
    simulation.departingSource &&
    !outlyingExpeditionGuardDuty &&
    (
      simulation.sourceCastleId !== "central" ||
      outsideCentralGate ||
      (
        simulation.gateUnderAttack === false &&
        simulation.expeditionSourceGateOpen === true
      )
    ) &&
    !departureEnemy &&
    simulation.castleTarget &&
    Number.isFinite(simulation.speed)
  ) {
    const deltaX = simulation.castleTarget.x - simulation.x;
    const deltaZ = simulation.castleTarget.z - simulation.z;
    const distance = Math.hypot(deltaX, deltaZ);
    if (distance <= 0.65) {
      simulation.moving = false;
      simulation.path = [];
      return;
    }
    simulation.goalX = simulation.castleTarget.x;
    simulation.goalZ = simulation.castleTarget.z;
    simulation.aiState = "depart-castle";
  }
  const hostileEntryInsideHomeCastle =
    simulation.occupationGarrison &&
    simulation.homeCastleId &&
    combatants.some((target) =>
      target.alive &&
      (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
      !areAlliedFactions(target.faction, simulation.faction) &&
      isOutlyingGarrisonTarget(simulation.homeCastleId, target) &&
      target.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
    );
  const hostileEntryInsideCentralCastle =
    simulation.isCentralDefender &&
    !simulation.homeCastleId &&
    combatants.some((target) =>
      target.alive &&
      (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
      !areAlliedFactions(target.faction, simulation.faction) &&
      (target.targetCastleId === "central" || target.playerRecruited === true) &&
      target.insideCentralCastle === true
    );
  const isLowFrequencyDefender =
    !campNonCastleOrder &&
    (
      simulation.occupationGarrison ||
      (
        simulation.isCentralDefender &&
        !simulation.homeCastleId &&
        !simulation.targetCastleId
      )
    );
  const outlyingWallDefenderRespondingToEntry =
    Boolean(
      simulation.homeCastleId &&
      simulation.wallPatrolMode &&
      simulation.weaponType >= 2 &&
      hostileEntryInsideHomeCastle
    );
  const outlyingSiegeTarget =
    simulation.homeCastleId &&
    simulation.weaponType >= 2 &&
    !simulation.wallPatrolMode &&
    !simulation.insideCentralCastle
      ? combatants
          .filter((target) =>
            target.alive &&
            (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
            !areAlliedFactions(target.faction, simulation.faction) &&
            target.weaponType >= 0 &&
            target.targetCastleId === simulation.homeCastleId &&
            !target.insideOutlyingCastleIds?.includes(
              simulation.homeCastleId,
            ) &&
            hasLineOfSight(simulation, target) &&
            Math.hypot(
              target.x - simulation.x,
              target.z - simulation.z,
            ) <= getCombatVisionRange(simulation, target)
          )
          .sort((a, b) =>
            Math.hypot(a.x - simulation.x, a.z - simulation.z) -
            Math.hypot(b.x - simulation.x, b.z - simulation.z)
          )[0] ?? null
      : null;
  const forceInteriorEngagement =
    Boolean(
      hostileEntryInsideHomeCastle ||
      hostileEntryInsideCentralCastle
    ) &&
    !simulation.wallPatrolMode &&
    simulation.groundY < 7;
  const enteredExpeditionTarget =
    simulation.targetCastleId &&
    !simulation.occupationGarrison &&
    !simulation.wallPatrolMode &&
    (
      simulation.enteredCity ||
      (
        simulation.targetCastleId === "central" &&
        simulation.insideCentralCastle === true
      )
    )
      ? combatants
          .filter((target) =>
            target.alive &&
            (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
            !areAlliedFactions(target.faction, simulation.faction) &&
            target.weaponType >= 0 &&
            !isMeleeWallTarget(simulation, target) &&
            Math.abs(
              (target.groundY ?? 0) -
              (simulation.groundY ?? 0)
            ) <= 0.9 &&
            (
              (
                simulation.targetCastleId === "central" &&
                target.insideCentralCastle === true
              ) ||
              (
                simulation.targetCastleId !== "central" &&
                target.insideOutlyingCastleIds?.includes(
                  simulation.targetCastleId,
                )
              )
            )
          )
          .sort((a, b) =>
            Math.hypot(a.x - simulation.x, a.z - simulation.z) -
            Math.hypot(b.x - simulation.x, b.z - simulation.z)
          )[0] ?? null
      : null;
  const forcedInteriorTarget = simulation.profession === "recruiter"
    ? findRecruitmentOfficerInteriorTarget(simulation)
    : forceInteriorEngagement
    ? combatants
        .filter((target) =>
          target.alive &&
          (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
          !areAlliedFactions(target.faction, simulation.faction) &&
          !isMeleeWallTarget(simulation, target) &&
          (
            (
              simulation.homeCastleId &&
              isOutlyingGarrisonTarget(simulation.homeCastleId, target) &&
              target.insideOutlyingCastleIds?.includes(
                simulation.homeCastleId,
              )
            ) ||
            (
              !simulation.homeCastleId &&
              (target.targetCastleId === "central" || target.playerRecruited === true) &&
              target.insideCentralCastle === true
            )
          )
        )
        .sort((a, b) =>
          Math.hypot(a.x - simulation.x, a.z - simulation.z) -
          Math.hypot(b.x - simulation.x, b.z - simulation.z)
        )[0] ?? null
    : enteredExpeditionTarget;
  const continuousDefender =
    simulation.profession !== "recruiter" &&
    isLowFrequencyDefender &&
    !outlyingSiegeTarget &&
    (
      !hostileEntryInsideHomeCastle ||
      outlyingWallDefenderRespondingToEntry
    ) &&
    !hostileEntryInsideCentralCastle &&
    !simulation.combatActive &&
    !simulation.combatTarget &&
    (simulation.retaliationTimer ?? 0) <= 0 &&
    !["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState);
  if (continuousDefender) {
    if (
      (simulation.homeCastleId || simulation.isCentralDefender) &&
      simulation.route.length === 0
    ) {
      restoreGarrisonPatrolRoute(simulation);
    }
    if (!isNomadOccupationGroundPatrol(simulation)) {
      simulation.stationaryAtGoal = false;
      simulation.pauseRemaining = 0;
    }
    simulation.aiState = simulation.wallPatrolMode
      ? (
          simulation.homeCastleId
            ? "outlying-wall-patrol"
            : "wall-patrol"
        )
      : (
          simulation.homeCastleId
            ? "outlying-ground-patrol"
            : "solo-patrol"
        );
  }
  clampWallPositionForOffscreenNPC(simulation);
  clampInteriorPosition(simulation);
  simulation.taskTimer = Math.max(0, (simulation.taskTimer ?? 0) - delta);
  simulation.thinkTimer = Math.max(0, (simulation.thinkTimer ?? 0) - delta);
  simulation.actionCooldown = Math.max(0, simulation.actionCooldown - delta);
  simulation.pauseRemaining = Math.max(0, simulation.pauseRemaining - delta);
  if (isNomadOccupationGroundPatrol(simulation)) {
    simulation.garrisonTargetPause = simulation.pauseRemaining;
  }
  if (
    simulation.aiState === "travel-castle" &&
    simulation.villageGateClosed &&
    simulation.villageReturn &&
    simulation.z < simulation.villageReturn.gateFaceZ + 2 &&
    Math.abs(simulation.x) <= simulation.villageReturn.gateHalfWidth + 2.5 &&
    Math.abs(simulation.z - simulation.villageReturn.gateFaceZ) <= 18
  ) {
    simulation.aiState = "gate-closed-return";
    simulation.commutePhase = "return-village-road";
    simulation.taskPhase = "travel";
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
  }
  if (
    simulation.villageReturn &&
    (
      simulation.aiState === "gate-closed-return" ||
      (
        simulation.aiState === "travel-village" &&
        (simulation.commutePhase === "village" || simulation.commutePhase === "enter-house")
      )
    )
  ) {
    const { road, entry, home } = simulation.villageReturn;
    if (
      simulation.commutePhase === "return-village-road" &&
      Math.hypot(simulation.x - road.x, simulation.z - road.z) <= 1
    ) {
      simulation.commutePhase = "village";
    }
    let target = road;
    if (simulation.commutePhase === "village" || simulation.commutePhase === "enter-house") {
      target = isCitizenEnteringVillageHouse(simulation, entry.x, entry.z)
        ? home
        : entry;
    }
    if (
      simulation.commutePhase === "enter-house" &&
      Math.hypot(simulation.x - home.x, simulation.z - home.z) <= 0.7
    ) {
      simulation.aiState = "village-wander";
      simulation.taskPhase = "travel";
      simulation.villageWanderRemaining = Math.max(
        48,
        simulation.villageWanderRemaining || 0,
      );
      simulation.anchorX = home.x;
      simulation.anchorZ = home.z;
      beginOffscreenVillageHouseExit(simulation);
    } else {
      if (simulation.goalX !== target.x || simulation.goalZ !== target.z) {
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pathReplanRemaining = 0;
      }
      simulation.goalX = target.x;
      simulation.goalZ = target.z;
      simulation.route = [];
      simulation.stationaryAtGoal = false;
    }
  }
  updatePatrolNavigation(simulation);
  updateOffscreenStuckRecovery(simulation, delta);
  if (!simulation.alive) {
    simulation.moving = false;
    simulation.corpseTimer = Math.max(0, simulation.corpseTimer - delta);
    simulation.fallProgress = Math.min(1, simulation.fallProgress + delta / 0.45);
    return;
  }
  if (
    simulation.combatTarget &&
    isCentralGroundExitBlocked(simulation, simulation.combatTarget)
  ) {
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
    simulation.attackTargetIndex = -1;
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.action = null;
    simulation.goalX = simulation.x;
    simulation.goalZ = simulation.z;
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.aiState = "solo-patrol";
  }
  const previousCombatTargetIndex = simulation.combatTarget?.index ?? simulation.targetIndex;
  let lockedCombatTarget =
    simulation.combatTarget || continuousDefender || retaliationTarget ||
    (
      simulation.factionExpedition === true &&
      simulation.factionExpeditionGroupTargetIndex >= 0
    ) ||
    (simulation.role === "bandit" && simulation.faction === "bandit") ||
    forcedInteriorTarget || outlyingSiegeTarget
      ? selectCombatTarget(simulation)
      : null;
  if (
    simulation.wallPatrolMode &&
    simulation.primaryWeaponType >= 2 &&
    simulation.weaponType === 0
  ) {
    const targetIndex = simulation.combatTarget?.index ?? simulation.targetIndex;
    const trackedTarget = lockedCombatTarget ??
      combatantsByIndex.get(targetIndex) ??
      (hasCombatantSnapshot ? null : simulation.combatTarget);
    if (
      !trackedTarget?.alive ||
      Math.abs((trackedTarget.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9 ||
      Math.hypot(
        trackedTarget.x - simulation.x,
        trackedTarget.z - simulation.z,
      ) >= 4.2
    ) {
      simulation.weaponType = simulation.primaryWeaponType;
      simulation.pendingSidearm = false;
      simulation.rangedDrawTimer = 0;
      lockedCombatTarget = selectCombatTarget(simulation);
    }
  }
  const hasRangedFiringLock = Boolean(
    lockedCombatTarget &&
    lockedCombatTarget.index === simulation.rangedFiringTargetIndex &&
    isRangedSoldier(simulation, simulation.isCentralDefender)
  );
  if (
    hostileEntryInsideCentralCastle &&
    forcedInteriorTarget &&
    !isSuppressedRangedTarget(simulation, forcedInteriorTarget)
  ) {
    lockedCombatTarget = forcedInteriorTarget;
  } else if (!hasRangedFiringLock && !isSuppressedRangedTarget(simulation, forcedInteriorTarget)) {
    lockedCombatTarget = closerCombatTarget(simulation, lockedCombatTarget, forcedInteriorTarget);
  }
  if (!hasRangedFiringLock && !isSuppressedRangedTarget(simulation, outlyingSiegeTarget)) {
    lockedCombatTarget = closerCombatTarget(simulation, lockedCombatTarget, outlyingSiegeTarget);
  }
  if (
    !hasRangedFiringLock &&
    !(hostileEntryInsideCentralCastle && forcedInteriorTarget) &&
    !isSuppressedRangedTarget(simulation, retaliationTarget) &&
    !(
      simulation.wallPatrolMode &&
      isRangedSoldier(simulation, simulation.isCentralDefender) &&
      lockedCombatTarget &&
      retaliationTarget &&
      lockedCombatTarget.index !== retaliationTarget.index &&
      hasClearRangedShot(simulation, lockedCombatTarget) &&
      !hasClearRangedShot(simulation, retaliationTarget)
    )
  ) {
    lockedCombatTarget = closerCombatTarget(simulation, lockedCombatTarget, retaliationTarget);
  }
  const factionExpeditionGroupTarget =
    getFactionExpeditionGroupCombatTarget(simulation);
  if (factionExpeditionGroupTarget) {
    lockedCombatTarget = factionExpeditionGroupTarget;
  }
  if (
    simulation.isCentralDefender &&
    lockedCombatTarget &&
    lockedCombatTarget.index !== previousCombatTargetIndex
  ) {
    simulation.guardAlert = true;
  }
  if (forcedInteriorTarget && lockedCombatTarget?.index === forcedInteriorTarget.index) {
    if (
      simulation.combatTarget?.index !== forcedInteriorTarget.index ||
      simulation.forcedInteriorTargetKey !== forcedInteriorTarget.index
    ) {
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.forcedInteriorEngagement = true;
    simulation.forcedInteriorTargetKey = forcedInteriorTarget.index;
    simulation.stationaryAtGoal = false;
    simulation.route = [];
    simulation.pauseRemaining = 0;
    setCombatPathGoal(simulation, forcedInteriorTarget);
  } else {
    simulation.forcedInteriorEngagement = false;
    simulation.forcedInteriorTargetKey = -1;
  }
  if (outlyingSiegeTarget && lockedCombatTarget?.index === outlyingSiegeTarget.index) {
    simulation.stationaryAtGoal = false;
    simulation.goalX = outlyingSiegeTarget.x;
    simulation.goalZ = outlyingSiegeTarget.z;
    simulation.pathGoalKey = "";
  }
  if (retaliationTarget && lockedCombatTarget?.index === retaliationTarget.index) {
    if (simulation.combatTarget?.index !== retaliationTarget.index) {
      if (!simulation.wallPatrolMode) simulation.route = [];
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.pauseRemaining = 0;
    if (!canReuseNomadMeleeCombatPath(simulation, retaliationTarget)) {
      simulation.goalX = retaliationTarget.x;
      simulation.goalZ = retaliationTarget.z;
    }
    if (
      simulation.wallPatrolMode &&
      simulation.weaponType < 2 &&
      !(simulation.guardTimer > 0) &&
      simulation.actionCooldown <= 0 &&
      Math.hypot(
        retaliationTarget.x - simulation.x,
        retaliationTarget.z - simulation.z,
      ) <= 20
    ) {
      simulation.actionCooldown = 3.2;
      simulation.worldAction = {
        type: "gate-rock",
        targetIndex: retaliationTarget.index,
      };
    }
  }
  const hasRangedCombatLock = Boolean(lockedCombatTarget);
  if (hasRangedCombatLock) {
    if (!exitOffscreenRecruitmentSeat(simulation)) return;
    if (
      simulation.aiState === "soldier-eat" &&
      !interruptOffscreenSoldierMeal(simulation)
    ) {
      simulation.combatActive = false;
      simulation.combatTarget = null;
      simulation.actionTargetIndex = -1;
      simulation.moving = false;
      return;
    }
    simulation.combatActive = true;
    simulation.aiState = "engage";
    simulation.actionTargetIndex = lockedCombatTarget.index;
  }
  if (
    !hasRangedCombatLock &&
    ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState) &&
    updateGateDuty(simulation, delta)
  ) return;

  if (
    simulation.targetCastleId &&
    !simulation.occupationGarrison &&
    !simulation.wallPatrolMode
  ) {
    simulation.route = [];
    simulation.pauseRemaining = 0;
    simulation.stationaryAtGoal = false;
  } else if (
    !hasRangedCombatLock &&
    !campRoutineActive &&
    !campNonCastleOrder &&
    simulation.profession !== "recruiter" &&
    !simulation.playerRecruited &&
    updateTaskState(simulation, delta)
  ) {
    return;
  }

  if (
    !hasRangedCombatLock &&
    simulation.isCentralDefender &&
    simulation.profession !== "recruiter" &&
    simulation.gateUnderAttack &&
    !simulation.wallPatrolMode &&
    simulation.weaponType < 2 &&
    Number.isFinite(simulation.gateGuardX) &&
    Number.isFinite(simulation.gateGuardZ)
  ) {
    simulation.aiState = "move-to-gate-guard";
    simulation.goalX = simulation.gateGuardX;
    simulation.goalZ = simulation.gateGuardZ;
    simulation.pathGoalKey = "";
    simulation.route = [];
  }

  if (simulation.role === "soldier" || simulation.role === "bandit") {
    simulation.hunger = Math.max(0, simulation.hunger - delta * 0.1);
  }
  simulation.gatePullTimer = Math.max(0, simulation.gatePullTimer - delta);

  if (
    (simulation.aiState === "close-gate" || simulation.aiState === "open-gate") &&
    simulation.castleTarget
  ) {
    const distance = Math.hypot(
      simulation.castleTarget.x - simulation.x,
      simulation.castleTarget.z - simulation.z,
    );
    if (distance <= 0.65 && simulation.gatePullTimer <= 0) {
      simulation.gatePullTimer = 3.2;
      simulation.worldAction = {
        type: simulation.aiState,
        targetCastleId: simulation.targetCastleId ?? "central",
      };
      simulation.moving = false;
      return;
    }
    simulation.goalX = simulation.castleTarget.x;
    simulation.goalZ = simulation.castleTarget.z;
  }

  simulation.gateSightingCooldown = Math.max(
    0,
    (simulation.gateSightingCooldown ?? 0) - delta,
  );
  const centralGateThreat = (
    simulation.isCentralDefender &&
    simulation.profession !== "recruiter" &&
    simulation.gateSightingCooldown <= 0
  ) ? getNearbyCombatants(
    simulation.x,
    simulation.z,
    simulation.weaponType >= 2 ? 50 : 28,
  ).find((target) =>
    target.alive &&
    !target.isDepartingCentralExpedition &&
    target.isCentralAttacker &&
    !target.enteredCity &&
    !target.insideCentralCastle &&
    !areAlliedFactions(target.faction, simulation.faction) &&
    Math.hypot(
      target.x - simulation.x,
      target.z - simulation.z,
    ) <= (simulation.weaponType >= 2 ? 50 : 28)
  ) : null;
  if (
    centralGateThreat
  ) {
    if (
      simulation.guardAlertSightingIndex !== centralGateThreat.index &&
      hasLineOfSight(simulation, centralGateThreat)
    ) {
      simulation.guardAlert = true;
      simulation.guardAlertSightingIndex = centralGateThreat.index;
    }
    simulation.gateSightingCooldown = 8;
    simulation.worldAction = {
      type: "central-gate-threat",
      actorIndex: simulation.index,
      targetIndex: centralGateThreat.index,
      targetGeneration: centralGateThreat.generation ?? 0,
    };
  } else if (simulation.gateSightingCooldown <= 0) {
    simulation.guardAlertSightingIndex = -1;
  }

  if (
    simulation.wallPatrolMode &&
    simulation.weaponType < 2 &&
    !(simulation.guardTimer > 0) &&
    simulation.actionCooldown <= 0
  ) {
    const rockTarget = getNearbyCombatants(
      simulation.x,
      simulation.z,
      20,
    )
      .filter((target) =>
        target.alive &&
        (!target.isPlayer || canTargetPlayer(simulation, simulation.faction, target)) &&
        !areAlliedFactions(target.faction, simulation.faction) &&
        target.faction !== "civilian" &&
        !crossesClosedGateGeometry(simulation, target) &&
        Math.hypot(
          target.x - simulation.x,
          target.z - simulation.z,
        ) <= 20
      )
      .sort((left, right) =>
        Math.hypot(left.x - simulation.x, left.z - simulation.z) -
        Math.hypot(right.x - simulation.x, right.z - simulation.z)
      )[0];
    if (rockTarget) {
      simulation.actionCooldown = 3.2;
      simulation.worldAction = {
        type: "gate-rock",
        targetIndex: rockTarget.index,
        targetGeneration: rockTarget.generation ?? 0,
      };
    }
  }

  if (
    simulation.profession === "artisan" &&
    simulation.aiState === "repair-gate"
  ) {
    const repairTarget = simulation.castleTarget;
    if (
      repairTarget &&
      Math.hypot(
        repairTarget.x - simulation.x,
        repairTarget.z - simulation.z,
      ) <= 0.65
    ) {
      simulation.worldAction = {
        type: "repair-gate",
        targetCastleId: simulation.targetCastleId ?? "central",
      };
      simulation.moving = false;
      return;
    }
  }

  const civilianRefugeActive =
    simulation.role === "civilian" &&
    Boolean(
      simulation.refugeState ||
      simulation.aiState === "travel-village"
    );
  if (civilianRefugeActive) {
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
    simulation.action = null;
  }
  let selectedCombatTarget =
    civilianRefugeActive || centralExpeditionApproachingGuard
      ? null
      : (
          lockedCombatTarget ??
          selectCombatTarget(simulation)
        );
  const selectedTargetDistance = selectedCombatTarget
    ? Math.hypot(
        selectedCombatTarget.x - simulation.x,
        selectedCombatTarget.z - simulation.z,
      )
    : Infinity;
  if (
    selectedCombatTarget && simulation.nomadBandit &&
    simulation.mount?.phase === "mounted" &&
    simulation.primaryWeaponType === 3 && simulation.weaponType !== 3 &&
    selectedTargetDistance > NPC_RANGED_MELEE_SWITCH_DISTANCE
  ) {
    simulation.weaponType = 3;
    simulation.pendingSidearm = false;
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
  }
  if (
    shouldSwitchRangedNPCToMelee(
      simulation.primaryWeaponType,
      simulation.weaponType,
      selectedTargetDistance,
    )
  ) {
    simulation.weaponType = 0;
    simulation.pendingSidearm = false;
    simulation.rangedDrawTimer = 0;
    simulation.rangedFiringActive = false;
    simulation.rangedFiringTargetIndex = -1;
    simulation.rangedAdvanceTimer = 0;
    simulation.rangedAdvanceTargetIndex = -1;
    simulation.rangedAdvanceUntilClear = false;
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
    simulation.attackCooldown = Math.max(simulation.attackCooldown, 0.15);
  } else if (
    selectedCombatTarget &&
    simulation.primaryWeaponType >= 2 &&
    simulation.weaponType === 0 &&
    selectedTargetDistance > NPC_RANGED_MELEE_SWITCH_DISTANCE &&
    (
      Math.abs(
        (selectedCombatTarget.groundY ?? 0) - (simulation.groundY ?? 0),
      ) > 0.9 ||
      selectedTargetDistance >= 4.2
    )
  ) {
    simulation.weaponType = simulation.primaryWeaponType;
    simulation.pendingSidearm = false;
    simulation.rangedDrawTimer = 0;
  }
  const nomadMountedArcher =
    simulation.nomadBandit &&
    simulation.mount?.phase === "mounted" &&
    simulation.weaponType === 3;
  if (
    nomadMountedArcher && simulation.attackTimer > 0 &&
    !simulation.attackResolved &&
    selectedCombatTarget?.index !== simulation.attackTargetIndex
  ) {
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
  }
  if (selectedCombatTarget && !exitOffscreenRecruitmentSeat(simulation)) return;
  if (
    selectedCombatTarget &&
    simulation.homeCastleId &&
    simulation.garrisonLevel === "ground" &&
    !simulation.wallPatrolMode &&
    simulation.dynamicLineOfSightBoxes?.some(
      (box) => box.castleId === simulation.homeCastleId,
    ) &&
    simulation.insideOutlyingCastleIds?.includes(simulation.homeCastleId) &&
    !selectedCombatTarget.insideOutlyingCastleIds?.includes(simulation.homeCastleId)
  ) {
    if (
      getCombatTargetDetectionDistance(simulation, selectedCombatTarget) <=
      getCombatDetectionRange(simulation, selectedCombatTarget)
    ) {
      simulation.combatTarget = selectedCombatTarget;
      simulation.targetIndex = selectedCombatTarget.index;
      simulation.combatActive = true;
      simulation.aiState = "engage";
      simulation.action = null;
      simulation.moving = false;
      return;
    }
    selectedCombatTarget = null;
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.retaliationTargetIndex = -1;
    simulation.retaliationTimer = 0;
    simulation.combatActive = false;
  }
  if (!nomadMountedArcher && isSuppressedRangedTarget(simulation, selectedCombatTarget)) {
    selectedCombatTarget = null;
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
    if (simulation.rangedAdvanceUntilClear) {
      resumeBlockedRangedRoute(simulation);
    }
  }
  if (!selectedCombatTarget || simulation.weaponType < 2) {
    simulation.rangedAimStallTimer = 0;
    simulation.rangedAimStallTargetIndex = -1;
  }
  if (
    !selectedCombatTarget ||
    simulation.weaponType < 2 ||
    (!isRangedSoldier(simulation, simulation.isCentralDefender) && simulation.wallPatrolMode) ||
    Math.hypot(
      selectedCombatTarget.x - simulation.x,
      selectedCombatTarget.z - simulation.z,
    ) > getCombatVisionRange(simulation, selectedCombatTarget)
  ) {
    simulation.rangedBlockedTimer = 0;
    simulation.rangedBlockedTargetIndex = -1;
  }
  if (
    simulation.nomadBandit &&
    prepareNomadArcherRetreat(
      simulation, selectedCombatTarget, delta, findOffscreenNomadRetreatPosition,
    )
  ) {
    simulation.nomadOrbitActive = false;
    simulation.combatTarget = selectedCombatTarget;
    simulation.targetIndex = selectedCombatTarget.index;
    simulation.actionTargetIndex = selectedCombatTarget.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
    if (moveOffscreenRangedFiringPosition(simulation, selectedCombatTarget, delta)) {
      resolveOffscreenNomadPendingShot(simulation, selectedCombatTarget, delta);
      return;
    }
    simulation.nomadRetreatActive = false;
    simulation.rangedFiringActive = false;
  }
  if (nomadMountedArcher && selectedCombatTarget) {
    simulation.nomadRetreatActive = false;
    const blocked = Math.hypot(
      selectedCombatTarget.x - simulation.x,
      selectedCombatTarget.z - simulation.z,
    ) <= getCombatVisionRange(simulation, selectedCombatTarget) &&
      !hasClearRangedShot(simulation, selectedCombatTarget);
    if (prepareNomadArcherFiringPosition(
      simulation, selectedCombatTarget, delta, blocked, findOffscreenRangedFiringPosition,
    )) {
      simulation.combatTarget = selectedCombatTarget;
      simulation.targetIndex = selectedCombatTarget.index;
      simulation.actionTargetIndex = selectedCombatTarget.index;
      simulation.combatActive = true;
      simulation.aiState = "engage";
      if (moveOffscreenRangedFiringPosition(simulation, selectedCombatTarget, delta)) {
        return;
      }
      simulation.rangedFiringActive = false;
      simulation.rangedFiringTargetIndex = -1;
    }
    updateOffscreenNomadArcherOrbit(simulation, selectedCombatTarget, delta);
    return;
  }
  if (nomadMountedArcher && !selectedCombatTarget) {
    simulation.rangedFiringActive = false;
    simulation.rangedFiringTargetIndex = -1;
    simulation.rangedBlockedTimer = 0;
    simulation.rangedBlockedTargetIndex = -1;
  }
  simulation.nomadOrbitActive = false;
  const rangedShotBlocked = Boolean(
    selectedCombatTarget &&
    simulation.weaponType >= 2 &&
    Math.hypot(
      selectedCombatTarget.x - simulation.x,
      selectedCombatTarget.z - simulation.z,
    ) <= getCombatVisionRange(simulation, selectedCombatTarget) &&
    !hasClearRangedShot(simulation, selectedCombatTarget)
  );
  const rangedSoldier = isRangedSoldier(simulation, simulation.isCentralDefender);
  if (
    !rangedSoldier ||
    !rangedShotBlocked ||
    simulation.rangedFiringTargetIndex !== selectedCombatTarget.index
  ) {
    simulation.rangedFiringActive = false;
    simulation.rangedFiringTargetIndex = rangedSoldier && rangedShotBlocked
      ? selectedCombatTarget.index
      : -1;
    simulation.rangedFiringElapsed = 0;
  }
  if (rangedShotBlocked && simulation.rangedFiringActive) {
    simulation.combatTarget = selectedCombatTarget;
    simulation.targetIndex = selectedCombatTarget.index;
    simulation.actionTargetIndex = selectedCombatTarget.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
    if (moveOffscreenRangedFiringPosition(simulation, selectedCombatTarget, delta)) {
      return;
    }
    simulation.rangedFiringActive = false;
  }
  if (
    selectedCombatTarget &&
    simulation.weaponType >= 2 &&
    (rangedSoldier || !simulation.wallPatrolMode) &&
    Math.hypot(
      selectedCombatTarget.x - simulation.x,
      selectedCombatTarget.z - simulation.z,
    ) <= getCombatVisionRange(simulation, selectedCombatTarget) &&
    updateRangedBlockedTimer(
      simulation,
      selectedCombatTarget.index,
      rangedShotBlocked,
      delta,
    )
  ) {
    if (rangedSoldier && findOffscreenRangedFiringPosition(simulation, selectedCombatTarget)) {
      simulation.rangedAdvanceTimer = 0;
      simulation.rangedAdvanceTargetIndex = -1;
      simulation.rangedAdvanceUntilClear = false;
      simulation.rangedFiringActive = true;
      simulation.combatTarget = selectedCombatTarget;
      simulation.targetIndex = selectedCombatTarget.index;
      simulation.actionTargetIndex = selectedCombatTarget.index;
      simulation.combatActive = true;
      simulation.aiState = "engage";
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.action = null;
      simulation.moving = false;
      return;
    }
    simulation.rangedFiringTargetIndex = -1;
    if (simulation.wallPatrolMode) {
      simulation.rangedAdvanceTimer = 0;
      simulation.rangedAdvanceTargetIndex = -1;
      simulation.rangedAdvanceUntilClear = false;
      simulation.moving = false;
      return;
    }
    simulation.rangedDrawTimer = 0;
    simulation.attackTimer = 0;
    simulation.attackResolved = true;
    simulation.attackTargetIndex = -1;
    simulation.retaliationTargetIndex = -1;
    simulation.retaliationTimer = 0;
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
    simulation.action = null;
    simulation.path = [];
    simulation.pathGoalKey = "";
    resumeBlockedRangedRoute(simulation);
    simulation.aiState = simulation.targetCastleId && !simulation.occupationGarrison
      ? simulation.enteredCity ? "assault" : "approach"
      : simulation.rangedResumeAiState ?? "solo-patrol";
    selectedCombatTarget = null;
  }
  if (selectedCombatTarget?.isPlayer && !simulation.playerCombatResumeAiState) {
    simulation.playerCombatResumeAiState = previousAiState;
    simulation.playerCombatResumeGoalX = previousGoalX;
    simulation.playerCombatResumeGoalZ = previousGoalZ;
  } else if (!selectedCombatTarget && simulation.playerCombatResumeAiState) {
    if (
      !simulation.rangedAdvanceUntilClear &&
      (!simulation.targetCastleId || simulation.occupationGarrison)
    ) {
      simulation.aiState = simulation.playerCombatResumeAiState;
      if (!restoreGarrisonPatrolRoute(simulation)) {
        simulation.goalX = simulation.playerCombatResumeGoalX;
        simulation.goalZ = simulation.playerCombatResumeGoalZ;
        if (!(isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId)) {
          simulation.route = [{
            x: simulation.goalX,
            z: simulation.goalZ,
          }];
        }
        simulation.routeIndex = 0;
        simulation.loopRoute = false;
        simulation.stationaryAtGoal = false;
      }
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    simulation.playerCombatResumeAiState = null;
  }
  if (selectedCombatTarget) {
    if (
      simulation.wallPatrolMode &&
      !simulation.homeCastleId &&
      !Number.isInteger(simulation.combatPatrolRouteIndex)
    ) {
      simulation.combatPatrolRouteIndex = simulation.routeIndex;
    }
    if (
      simulation.targetCastleId &&
      !simulation.occupationGarrison
    ) {
      simulation.combatMode = "attack-castle";
    }
    simulation.combatTarget = selectedCombatTarget;
    simulation.targetIndex = selectedCombatTarget.index;
    simulation.combatActive = true;
    simulation.aiState = "engage";
  }
  if (!selectedCombatTarget) {
    if (simulation.profession === "recruiter") {
      simulation.combatTarget = null;
      simulation.targetIndex = -1;
      simulation.actionTargetIndex = -1;
      simulation.attackTargetIndex = -1;
      simulation.attackTimer = 0;
      simulation.attackResolved = true;
      simulation.combatActive = false;
      simulation.action = null;
    }
    const recruitmentDuty = getRecruitmentOfficerDuty(simulation);
    if (recruitmentDuty === "seated") {
      simulation.x = simulation.recruitmentStation.x;
      simulation.z = simulation.recruitmentStation.seatZ;
      simulation.goalX = simulation.x;
      simulation.goalZ = simulation.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.aiState = "recruitment-desk";
      simulation.taskPhase = "act";
      simulation.heading = simulation.recruitmentStation.heading;
      simulation.combatActive = false;
      simulation.targetIndex = -1;
      simulation.moving = false;
      return;
    }
    if (recruitmentDuty === "return") {
      if (simulation.aiState !== "recruitment-return") {
        simulation.path = [];
        simulation.pathGoalKey = "";
      }
      simulation.aiState = "recruitment-return";
      simulation.taskPhase = "travel";
      simulation.goalX = simulation.recruitmentStation.x;
      simulation.goalZ = simulation.recruitmentStation.z;
      simulation.route = [];
      simulation.pauseRemaining = 0;
    }
  }
  if (campRoutineActive && !selectedCombatTarget) {
    if (
      updateBanditCampRoutine(
        simulation,
        delta,
        findOffscreenMealExitPosition,
      )
    ) {
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      simulation.route.length = 0;
      simulation.pauseRemaining = 0;
      simulation.stationaryAtGoal = false;
    }
    if (simulation.campTaskPhase === "act") {
      simulation.path.length = 0;
      simulation.moving = false;
      return;
    }
  }
  const intent = selectNPCIntent({
    isAttacker:
      Boolean(simulation.targetCastleId) &&
      !simulation.occupationGarrison,
    isDefender: Boolean(simulation.isCentralDefender),
    enteredCity: Boolean(simulation.enteredCity),
    gateBlocked:
      Boolean(simulation.targetCastleId) &&
      !simulation.enteredCity &&
      !simulation.castleTarget?.entryTarget,
    hasCombatTarget: Boolean(selectedCombatTarget),
    targetAlive: Boolean(selectedCombatTarget?.alive),
    atStructureTarget:
      Boolean(simulation.castleTarget) &&
      Math.hypot(
        simulation.castleTarget.x - simulation.x,
        simulation.castleTarget.z - simulation.z,
      ) <= simulation.castleTarget.attackRadius,
  });
  const movingNomadArcher =
    simulation.nomadBandit &&
    simulation.mount?.phase === "mounted" &&
    simulation.weaponType === 3;
  let meleeApproachLimit = Infinity;

  if (simulation.enteredCity) {
    const combatTarget = selectedCombatTarget;
    if (combatTarget) {
      const attackRange =
        simulation.weaponType >= 2
          ? (
              getCombatVisionRange(simulation, combatTarget)
            )
          : getNPCAttackRangeForTarget(simulation.weaponType, combatTarget.isPlayer === true);
      const distance = Math.hypot(
        combatTarget.x - simulation.x,
        combatTarget.z - simulation.z,
      );
      simulation.combatActive = true;
      simulation.aiState = "engage";
      simulation.actionTargetIndex = combatTarget.index;
      const clearShot = simulation.weaponType >= 2
        ? hasClearRangedShot(simulation, combatTarget)
        : hasLineOfSight(simulation, combatTarget);
      const holdMeleeRange =
        simulation.weaponType < 2 &&
        !canMoveWhileMeleeAttacking(
          simulation,
          simulations.get(combatTarget.index) ?? combatTarget,
        );
      meleeApproachLimit = holdMeleeRange
        ? Math.max(0, distance - attackRange)
        : Infinity;
      if (simulation.wallPatrolMode) simulation.pauseRemaining = 0;
      if (
        !pendingCitizenAttack &&
        distance <= attackRange &&
        (simulation.weaponType >= 2 ||
          Math.abs((combatTarget.groundY ?? 0) - (simulation.groundY ?? 0)) <= 0.9) &&
        simulation.actionCooldown <= 0 &&
        !(simulation.guardTimer > 0) &&
        (
          simulation.weaponType < 2 ||
          clearShot
        ) &&
        (simulation.weaponType !== 1 || distance <= 1.9 || clearShot)
      ) {
        simulation.actionCooldown =
          simulation.weaponType >= 2 ? 1.8 : 0.9;
        simulation.action = combatTarget;
        if (
          !movingNomadArcher &&
          (
            simulation.weaponType >= 2 ||
            (
              holdMeleeRange &&
              distance <= attackRange
            )
          )
        ) {
          simulation.moving = false;
          return;
        }
      }
      if (
        !movingNomadArcher &&
        holdMeleeRange &&
        distance <= attackRange
      ) {
        simulation.moving = false;
        simulation.path.length = 0;
        simulation.pathGoalKey = "";
        return;
      }
      if (
        !movingNomadArcher &&
        simulation.targetCastleId &&
        !simulation.occupationGarrison &&
        simulation.weaponType >= 2 &&
        distance <= attackRange &&
        clearShot
      ) {
        updateRangedAimStall(simulation, combatTarget, delta);
      }
      if (
        !movingNomadArcher &&
        simulation.targetCastleId &&
        !simulation.occupationGarrison &&
        simulation.weaponType >= 2 &&
        distance <= attackRange &&
        clearShot
      ) {
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.moving = false;
        return;
      }
      if (
        distance > attackRange ||
        (simulation.weaponType < 2 && !holdMeleeRange) ||
        (simulation.weaponType < 2 &&
          Math.abs((combatTarget.groundY ?? 0) - (simulation.groundY ?? 0)) > 0.9) ||
        (simulation.weaponType >= 2 && !clearShot)
      ) {
        if (
          simulation.wallPatrolMode &&
          combatTarget.insideCentralCastle === true
        ) {
          simulation.path = [];
          simulation.pathGoalKey = "";
          simulation.goalX = simulation.x;
          simulation.goalZ = simulation.z;
          simulation.moving = false;
        } else if (
          !simulation.wallPatrolMode &&
          simulation.weaponType >= 2 &&
          combatTarget.onCentralWall === true
        ) {
          const firingPosition =
            getLowFrequencyCentralWallFiringPosition(
              simulation,
              combatTarget,
            );
          if (firingPosition) {
            simulation.goalX = firingPosition.x;
            simulation.goalZ = firingPosition.z;
            simulation.path = [];
            simulation.pathGoalKey = "";
          } else {
            simulation.moving = false;
          }
        } else if (simulation.wallPatrolMode) {
          simulation.goalX = simulation.x;
          simulation.goalZ = simulation.z;
          simulation.path = [];
          simulation.pathGoalKey = "";
          simulation.moving = false;
        } else if (!simulation.wallPatrolMode) {
          setCombatPathGoal(simulation, combatTarget);
        }
      }
    }
  }

  if (
    simulation.targetCastleId &&
    !simulation.occupationGarrison &&
    !selectedCombatTarget &&
    !centralExpeditionGuardDuty
  ) {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
    simulation.targetIndex = -1;
    if (
      simulation.targetCastleId !== "central" &&
      simulation.enteredCity &&
      getNearbyCombatants(
        simulation.x,
        simulation.z,
        getCombatVisionRange(simulation, null),
      ).some((candidate) =>
        candidate.alive &&
        candidate.insideCentralCastle === true &&
        !areAlliedFactions(candidate.faction, simulation.faction) &&
        !(
          simulation.rangedAdvanceUntilClear &&
          candidate.index === simulation.rangedAdvanceTargetIndex
        ) &&
        Math.abs((candidate.groundY ?? 0) - (simulation.groundY ?? 0)) <= 0.9
      )
    ) {
      simulation.moving = false;
      return;
    }
    simulation.aiState =
      intent.aiState ?? (simulation.enteredCity ? "assault" : "approach");
    const target = simulation.castleTarget;
    if (target) {
      const distance = Math.hypot(
        target.x - simulation.x,
        target.z - simulation.z,
      );
      if (
        target.attackRadius > 0 &&
        distance <= target.attackRadius &&
        simulation.actionCooldown <= 0 &&
        !(simulation.guardTimer > 0)
      ) {
        if (
          !simulation.enteredCity &&
          simulation.primaryWeaponType >= 2 &&
          simulation.weaponType >= 2
        ) {
          simulation.weaponType = 0;
          simulation.actionCooldown = Math.max(
            simulation.actionCooldown,
            0.15,
          );
        }
        simulation.actionCooldown = 3.5;
        simulation.structureAction = {
          targetCastleId: simulation.targetCastleId,
          targetType: simulation.enteredCity ? "hall" : "gate",
        };
        simulation.attackTimer = 0.5;
        simulation.attackResolved = true;
        simulation.attackTargetIndex = -1;
        simulation.moving = false;
        return;
      }
      const sourceBypass = getExpeditionSourceBypassWaypoint(
        simulation,
        target,
      );
      const pathTarget = sourceBypass ?? target;
      if (
        simulation.goalX !== pathTarget.x ||
        simulation.goalZ !== pathTarget.z
      ) {
        simulation.goalX = pathTarget.x;
        simulation.goalZ = pathTarget.z;
        if (simulation.targetCastleId !== "central" || simulation.enteredCity) {
          simulation.pathGoalKey = "";
        }
      }
    }
  }

  let target =
    centralExpeditionApproachingGuard
      ? null
      : (
          selectedCombatTarget
        );
  if (isSuppressedRangedTarget(simulation, target)) {
    target = null;
    simulation.combatTarget = null;
    simulation.targetIndex = -1;
    simulation.actionTargetIndex = -1;
    simulation.combatActive = false;
  }
  updatePatrolNavigation(simulation, target);
  if (
    !target &&
    simulation.wallPatrolMode &&
    !simulation.homeCastleId &&
    simulation.route.length > 0 &&
    (
      simulation.aiState === "engage" ||
      Number.isInteger(simulation.combatPatrolRouteIndex)
    )
  ) {
    if (Number.isInteger(simulation.combatPatrolRouteIndex)) {
      simulation.routeIndex =
        (
          simulation.combatPatrolRouteIndex + simulation.route.length
        ) % simulation.route.length;
    }
    simulation.combatPatrolRouteIndex = null;
    simulation.wallPatrolRouteIndex = simulation.routeIndex;
    simulation.aiState = "wall-patrol";
  }
  if (
    !target &&
    updateWallRoutePatrol(simulation, delta)
  ) {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
    return;
  }
  if (
    !target &&
    !forcedInteriorTarget &&
    !outlyingSiegeTarget &&
    !simulation.targetCastleId &&
    !campNonCastleOrder &&
    !["move-to-gate-guard", "gate-guard"].includes(simulation.aiState) &&
    (
      simulation.occupationGarrison ||
      simulation.isCentralDefender
    ) &&
    updateOutlyingGroundPatrol(simulation, delta)
  ) {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
    return;
  }
  if (target) {
    updateWallDefenderHeading(simulation, target);
    simulation.combatTarget = target;
    simulation.targetIndex = target.index;
    simulation.actionTargetIndex = target.index;
    simulation.combatActive = true;
    const attackRange =
      simulation.weaponType >= 2
        ? (
            getCombatVisionRange(simulation, target)
          )
        : getNPCAttackRangeForTarget(simulation.weaponType, target.isPlayer === true);
    const distance = Math.hypot(target.x - simulation.x, target.z - simulation.z);
    simulation.aiState = "engage";
    if (
      simulation.weaponType >= 2 &&
      !simulation.wallPatrolMode &&
      target.homeCastleId &&
      target.garrisonLevel === "wall" &&
      distance > attackRange
    ) {
      setCombatPathGoal(simulation, target);
    } else if (
      (simulation.goalX !== target.x ||
        simulation.goalZ !== target.z) &&
      !canReuseNomadMeleeCombatPath(simulation, target)
    ) {
      simulation.goalX = target.x;
      simulation.goalZ = target.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    const clearShot = simulation.weaponType >= 2
      ? hasClearRangedShot(simulation, target)
      : hasLineOfSight(simulation, target);
    const holdMeleeRange =
      simulation.weaponType < 2 &&
      !canMoveWhileMeleeAttacking(
        simulation,
        simulations.get(target.index) ?? target,
      );
    meleeApproachLimit = holdMeleeRange
      ? Math.max(0, distance - attackRange)
      : Infinity;
    const holdRangedPosition =
      simulation.weaponType >= 2 &&
      !simulation.wallPatrolMode &&
      clearShot &&
      distance <= Math.min(14, attackRange * 0.35) + 0.15;
    if (holdRangedPosition) {
      simulation.moving = false;
      simulation.path = [];
      simulation.pathGoalKey = "";
    }
    if (simulation.wallPatrolMode && simulation.weaponType >= 2) {
      simulation.goalX = simulation.x;
      simulation.goalZ = simulation.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.moving = false;
    }
    if (
      simulation.weaponType >= 2 &&
      !movingNomadArcher &&
      simulation.targetCastleId &&
      !simulation.occupationGarrison &&
      !simulation.wallPatrolMode &&
      distance <= attackRange &&
      (
        !simulation.departingSource ||
        simulation.expeditionSourceGateOpen === false
      )
    ) {
      simulation.goalX = simulation.x;
      simulation.goalZ = simulation.z;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.moving = false;
    }
    if (simulation.wallPatrolMode) simulation.pauseRemaining = 0;
    if (
      !pendingCitizenAttack &&
      distance <= attackRange &&
      (simulation.weaponType >= 2 ||
        Math.abs((target.groundY ?? 0) - (simulation.groundY ?? 0)) <= 0.9) &&
      simulation.actionCooldown <= 0 &&
      !(simulation.guardTimer > 0) &&
      (
        simulation.weaponType < 2 ||
        clearShot
      ) &&
      (simulation.weaponType !== 1 || distance <= 1.9 || clearShot)
    ) {
      simulation.actionCooldown = simulation.weaponType >= 2 ? 1.8 : 0.9;
      simulation.action = target;
      if (
        !movingNomadArcher &&
        (
          simulation.weaponType >= 2 ||
          (
            holdMeleeRange &&
            distance <= attackRange
          )
        )
      ) {
        simulation.moving = false;
        return;
      }
    }
    if (
      !movingNomadArcher &&
      holdMeleeRange &&
      distance <= attackRange
    ) {
      simulation.moving = false;
      simulation.path.length = 0;
      simulation.pathGoalKey = "";
      return;
    }
    if (
      updateRangedAimStall(simulation, target, delta)
    ) target = null;
    if (holdRangedPosition && target) return;
    if (
      simulation.weaponType >= 2 &&
      !movingNomadArcher &&
      simulation.targetCastleId &&
      !simulation.occupationGarrison &&
      !simulation.wallPatrolMode &&
      distance <= attackRange &&
      target
    ) {
      simulation.moving = false;
      return;
    }
    if (
      target &&
      (
        distance > attackRange ||
        (simulation.weaponType >= 2 && !clearShot)
      )
    ) {
      if (simulation.wallPatrolMode && !clearShot) {
        simulation.goalX = simulation.x;
        simulation.goalZ = simulation.z;
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.moving = false;
      } else if (!simulation.wallPatrolMode) {
        setCombatPathGoal(simulation, target);
      }
    }
  } else if (hasManagedCitizenGoal(simulation)) {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
  } else if (!campRoutineActive && !chooseGoal(simulation)) {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
    simulation.moving = false;
    return;
  } else {
    simulation.combatActive = false;
    simulation.actionTargetIndex = -1;
  }

  if (simulation.wallPatrolMode) {
    simulation.groundY = simulation.groundLockedY ?? simulation.groundY;
  }
  constrainWallCombatGoal(simulation, target);
  updateWallDefenderHeading(simulation, target);
  if (ensurePath(simulation) === false &&
      (isNomadCentralSiege(simulation) || pendingOffscreenPaths.has(simulation))) {
    simulation.moving = false;
    return;
  }
  const hadStuckDetour = Boolean(simulation.stuckDetour);
  if (updateNPCStuckDetour(
    simulation, simulation.goalX, simulation.goalZ, delta,
  )) {
    simulation.path.length = 1;
    simulation.path[0] = simulation.stuckDetour;
  } else if (hadStuckDetour) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.pathReplanRemaining = 0;
    if (ensurePath(simulation) === false &&
        (isNomadCentralSiege(simulation) || pendingOffscreenPaths.has(simulation))) {
      simulation.moving = false;
      return;
    }
  }
  while (simulation.path.length > 0) {
    const first = simulation.path[0];
    if (Math.hypot(first.x - simulation.x, first.z - simulation.z) >= 0.3) break;
    simulation.path.shift();
  }
  const waypoint = simulation.path[0];
  if (!waypoint) {
    simulation.moving = false;
    if (
      simulation.isCentralDefender &&
      !simulation.homeCastleId &&
      !simulation.wallPatrolMode &&
      !simulation.targetCastleId &&
      !simulation.combatTarget?.alive &&
      !simulation.combatActive &&
      simulation.route.length > 0 &&
      simulation.loopRoute &&
      Math.hypot(
        simulation.goalX - simulation.x,
        simulation.goalZ - simulation.z,
      ) > 0.6
    ) {
      return;
    }
    if (
      simulation.aiState === "move-to-gate-guard" &&
      simulation.gateUnderAttack
    ) {
      const distanceToGuard =
        Math.hypot(
          simulation.gateGuardX - simulation.x,
          simulation.gateGuardZ - simulation.z,
        );
      if (distanceToGuard <= 0.8) {
        simulation.aiState = "gate-guard";
        simulation.moving = false;
      } else {
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pauseRemaining = 0;
      }
      return;
    }
    if (
      simulation.targetCastleId &&
      !simulation.occupationGarrison &&
      !simulation.wallPatrolMode
    ) {
      return;
    }
    if (simulation.wallPatrolMode) {
      clampWallPositionForOffscreenNPC(simulation);
      clampInteriorPosition(simulation);
    }
    if (
      !campRoutineActive &&
      simulation.taskPhase === "travel" &&
      [
        "gather",
        "socialize",
        "fireside",
        "explore",
        "observe",
        "soldier-eat",
        "cook",
      ].includes(simulation.aiState)
    ) {
      simulation.taskPhase = "act";
      simulation.taskTimer = Math.max(
        simulation.taskTimer,
        simulation.aiState === "soldier-eat" ? 3 : 4,
      );
      return;
    }
    if (
      simulation.homeCastleId &&
      !simulation.wallPatrolMode &&
      Math.hypot(
        simulation.goalX - simulation.x,
        simulation.goalZ - simulation.z,
      ) > 0.6
    ) {
      const recoveryPoint = findOffscreenRecoveryPoint(simulation);
      if (recoveryPoint) {
        simulation.path = [recoveryPoint];
        simulation.pathGoalKey =
          `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}`;
        simulation.moving = true;
        return;
      }
    }
    if (!target && !simulation.combatActive && !campRoutineActive && !simulation.playerRecruited) {
      const centralNomad =
        isNomadOccupationGroundPatrol(simulation) && !simulation.homeCastleId;
      if (centralNomad && Math.hypot(
        simulation.goalX - simulation.x,
        simulation.goalZ - simulation.z,
      ) > 0.5) {
        return;
      }
      if (simulation.route.length > 0 && simulation.loopRoute) {
        simulation.routeIndex =
          (
            simulation.routeIndex +
            simulation.routeDirection +
            simulation.route.length
          ) % simulation.route.length;
        if (simulation.homeCastleId) {
          simulation.garrisonRouteIndex = simulation.routeIndex;
        }
        simulation.pathGoalKey = "";
        if (!isNomadOccupationGroundPatrol(simulation) ||
            !startNomadOccupationPatrolPause(simulation, randomFor(simulation))) {
          simulation.pauseRemaining = continuousDefenderPatrol(simulation)
            ? 0
            : simulation.pauseAtTarget ?? 0;
        }
      } else if (
        !campNonCastleOrder &&
        !hasManagedCitizenGoal(simulation) &&
        !simulation.stationaryAtGoal
      ) {
        if (isNomadOccupationGroundPatrol(simulation) &&
            (!centralNomad || simulation.patrolCooldownTimer > 0) &&
            startNomadOccupationPatrolPause(simulation, randomFor(simulation))) {
          simulation.patrolCooldownTimer = 0;
        } else {
          chooseWanderGoal(simulation);
        }
      }
    }
    return;
  }

  smoothOffscreenPath(simulation);
  const nextWaypoint = simulation.path[0];
  const smoothedDeltaX = nextWaypoint.x - simulation.x;
  const smoothedDeltaZ = nextWaypoint.z - simulation.z;
  const smoothedDistance = Math.hypot(smoothedDeltaX, smoothedDeltaZ);
  let remainingDistance =
    getNPCTravelSpeed(simulation, simulation.speed) * delta;
  remainingDistance = Math.min(remainingDistance, meleeApproachLimit);
  if (simulation.playerRecruited && !target && simulation.aiState === "follow-player") {
    remainingDistance = Math.min(
      remainingDistance,
      Math.max(0, Math.hypot(simulation.goalX - simulation.x, simulation.goalZ - simulation.z) - PLAYER_RECRUIT_FOLLOW_RANGE),
    );
  }
  let step = 0;
  if (smoothedDistance > 0.0001) {
    const moveDistance = Math.min(smoothedDistance, remainingDistance);
    if (
      !simulation.navigation ||
      (
        !isSegmentWalkable(
          simulation.navigation,
          simulation.x,
          simulation.z,
          nextWaypoint.x,
          nextWaypoint.z,
        )
      )
    ) {
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.moving = false;
      return;
    }
    step = moveDistance;
    simulation.x += smoothedDeltaX / smoothedDistance * moveDistance;
    simulation.z += smoothedDeltaZ / smoothedDistance * moveDistance;
    remainingDistance -= moveDistance;
  }
  while (
    remainingDistance > 0.0001 &&
    simulation.path.length > 0 &&
    Math.hypot(
      simulation.path[0].x - simulation.x,
      simulation.path[0].z - simulation.z,
    ) < 0.3
  ) {
    simulation.path.shift();
    const point = simulation.path[0];
    if (!point) break;
    if (
      !simulation.wallPatrolMode &&
      !isSegmentWalkable(
        simulation.navigation,
        simulation.x,
        simulation.z,
        point.x,
        point.z,
      )
    ) break;
    const nextX = point.x - simulation.x;
    const nextZ = point.z - simulation.z;
    const nextDistance = Math.hypot(nextX, nextZ);
    const nextStep = Math.min(nextDistance, remainingDistance);
    if (nextDistance <= 0.0001) continue;
    simulation.x += nextX / nextDistance * nextStep;
    simulation.z += nextZ / nextDistance * nextStep;
    remainingDistance -= nextStep;
    step += nextStep;
  }
  if (smoothedDistance > 0.0001) {
    simulation.heading = Math.atan2(-smoothedDeltaX, -smoothedDeltaZ);
  }
  if (
    simulation.targetCastleId !== "central" &&
    simulation.navigation && !simulation.navigation.avoidPatrolBuildings &&
    !isSegmentWalkable(
      simulation.navigation,
      simulation.x,
      simulation.z,
      waypoint.x,
      waypoint.z,
    )
  ) {
    simulation.path = [];
    simulation.pathGoalKey = "";
    simulation.moving = false;
    return;
  }
  if (
    simulation.groundLockedY === null &&
    simulation.navigation?.terrain
  ) {
    simulation.groundY = sampleNavigationHeight(
      sampleTerrainHeight(
        simulation.navigation.terrain,
        simulation.x,
        simulation.z,
      ),
      simulation.navigation.walkableSurfaces,
      simulation.x,
      simulation.z,
    );
  } else if (simulation.groundLockedY !== null) {
    simulation.groundY = simulation.groundLockedY;
  }
  clampWallPositionForOffscreenNPC(simulation);
  if (
    simulation.profession === "citizen" &&
    simulation.taskTimer === 0 &&
    simulation.role === "civilian" &&
    simulation.taskPhase !== "exit-house" &&
    !simulation.targetCastleId
  ) {
    simulation.taskTimer = 8 + randomFor(simulation) * 12;
    simulation.taskPhase = "travel";
  }
  simulation.moving = step > 0.0001;
}

function findVisibleCentralRefugee(simulation) {
  if (
    !simulation.alive ||
    !simulation.isCentralDefender ||
    simulation.homeCastleId ||
    simulation.profession === "recruiter" ||
    (simulation.role !== "soldier" && simulation.role !== "bandit") ||
    (!simulation.wallPatrolMode && !simulation.insideCentralCastle)
  ) return null;
  for (const target of combatants) {
    if (
      !target.alive ||
      target.role !== "civilian" ||
      target.refugeState !== "flee" ||
      target.refugeCastleId !== "central" ||
      target.insideCentralCastle
    ) continue;
    if (
      Math.hypot(
        simulation.x - target.x,
        (simulation.groundY ?? 0) - (target.groundY ?? 0),
        simulation.z - target.z,
      ) <= getCombatDetectionRange(simulation, target) &&
      hasLineOfSight(simulation, target)
    ) return target;
  }
  return null;
}

function publishUpdates() {
  const updates = [];
  const actions = [];
  const transfers = [];
  let refugeeSighted = false;
  let refugeePresent = false;
  for (const target of combatants) {
    if (target.alive && target.role === "civilian" &&
        target.refugeState === "flee" &&
        target.refugeCastleId === "central" &&
        !target.insideCentralCastle) {
      refugeePresent = true;
      break;
    }
  }
  for (const simulation of simulations.values()) {
    if (simulation.banditCastleApproachId) {
      actions.push({
        actorIndex: simulation.index,
        actorGeneration: simulation.generation ?? 0,
        worldAction: { type: "bandit-castle-approach", castleId: simulation.banditCastleApproachId },
      });
      simulation.banditCastleApproachId = null;
    }
    const refugee = refugeePresent && !refugeeSighted
      ? findVisibleCentralRefugee(simulation)
      : null;
    if (refugee) {
      refugeeSighted = true;
      actions.push({
        actorIndex: simulation.index,
        actorGeneration: simulation.generation ?? 0,
        worldAction: {
          type: "central-refuge-sighting",
          targetIndex: refugee.index,
          targetGeneration: refugee.generation ?? 0,
        },
      });
    }
    if (simulation.guardAlert) {
      actions.push({ actorIndex: simulation.index, actorGeneration: simulation.generation ?? 0, guardAlert: true });
      simulation.guardAlert = false;
    }
    if (simulation.worldAction) {
      actions.push({
        actorIndex: simulation.index,
        actorGeneration: simulation.generation ?? 0,
        worldAction: simulation.worldAction,
      });
      simulation.worldAction = null;
    }
    if (simulation.structureAction) {
      actions.push({
        actorIndex: simulation.index,
        actorGeneration: simulation.generation ?? 0,
        structure: simulation.structureAction,
        weaponType: simulation.weaponType,
      });
      simulation.structureAction = null;
    }
    if (simulation.action) {
      if (crossesClosedGateGeometry(simulation, simulation.action)) {
        simulation.combatTarget = null;
        simulation.combatActive = false;
        simulation.actionTargetIndex = -1;
        simulation.targetIndex = -1;
        simulation.action = null;
      }
    }
    if (simulation.action) {
      const target = simulation.action;
      const startY = (simulation.groundY ?? 0) + getNomadRiderHeightOffset(simulation) + 1.25;
      const targetNomadMount = shouldAttackNomadMount(simulation, target);
      const endY = getNomadAttackAimHeight(simulation, target, 1.05);
      const leadPlayer =
        simulation.weaponType >= 2 &&
        target.isPlayer &&
        target.moving &&
        Math.random() < 0.42;
      const aim = leadPlayer
        ? calculateProjectileVelocity(
            { x: simulation.x, y: startY, z: simulation.z },
            { x: target.x, y: endY, z: target.z },
            { x: target.motionVelocityX, z: target.motionVelocityZ },
            simulation.weaponType === 2 ? crossbowBoltSpeed : bowArrowSpeed,
            simulation.weaponType === 2 ? 0 : projectileGravity,
          )
        : null;
      let rangedShotId = null;
      if (simulation.weaponType >= 2) {
        rangedShotId = ++rangedShotSequence;
        if (simulation.firstRangedShotId === undefined) {
          simulation.firstRangedShotId = rangedShotId;
        }
        simulation.lastRangedShotId = rangedShotId;
      }
      actions.push({
        actorIndex: simulation.index,
        actorGeneration: simulation.generation ?? 0,
        targetIndex: simulation.action.index,
        targetGeneration: simulation.action.generation ?? 0,
        actorMountRevision: simulation.nomadBandit ? simulation.mount?.revision : undefined,
        targetMountRevision: target.nomadMountRevision ??
          (target.nomadBandit ? target.mount?.revision : undefined),
        targetNomadMount,
        weaponType: simulation.weaponType,
        rangedShotId,
        lowFrequencyRangedDefenderShot:
          simulation.weaponType >= 2 &&
          (
            simulation.wallPatrolMode ||
            canLowFrequencyOutlyingGroundDefenderShootExterior(
              simulation,
              simulation.action,
            ) ||
            canLowFrequencyGroundRangedTargetCentralWall(
              simulation,
              simulation.action,
            )
          ),
        projectile:
          simulation.weaponType >= 2
            ? {
                startX: simulation.x,
                startY,
                startZ: simulation.z,
                endX: target.x + (aim ? target.motionVelocityX * aim.flightTime : 0),
                endY,
                endZ: target.z + (aim ? target.motionVelocityZ * aim.flightTime : 0),
                duration: aim?.flightTime ?? (
                  simulation.weaponType === 2
                    ? Math.max(0.001, Math.hypot(
                        target.x - simulation.x,
                        endY - startY,
                        target.z - simulation.z,
                      ) / crossbowBoltSpeed)
                    : 0.7
                ),
                kind: simulation.weaponType === 2 ? "bolt" : "arrow",
              }
            : null,
      });
      if (simulation.weaponType >= 2) {
        if (target.isPlayer) simulation.rangedLeadTarget = Boolean(aim);
      }
      simulation.action = null;
    }
    const state = createPublishedState(simulation);
    const bypassWaypoint = getCentralBypassWaypoint(simulation);
    const publishedPath =
      simulation.path.length > 0
        ? simulation.path.slice(0, 8)
        : bypassWaypoint
          ? [bypassWaypoint]
          : [];
    let recruitMapPath = null;
    if (publishRecruitMapPaths && simulation.alive && simulation.playerRecruited) {
      const path = simulation.path;
      let count = path.length > 0 ? 1 : 0;
      for (let i = 1; i < path.length - 1; i += 1) {
        const before = path[i - 1];
        const point = path[i];
        const after = path[i + 1];
        const dx = point.x - before.x;
        const dz = point.z - before.z;
        const nextX = after.x - point.x;
        const nextZ = after.z - point.z;
        if (dx * nextZ !== dz * nextX || dx * nextX + dz * nextZ <= 0) count += 1;
      }
      if (path.length > 1) count += 1;
      const packed = new Float32Array(count * 2);
      let offset = 0;
      for (let i = 0; i < path.length; i += 1) {
        if (i > 0 && i < path.length - 1) {
          const before = path[i - 1];
          const point = path[i];
          const after = path[i + 1];
          const dx = point.x - before.x;
          const dz = point.z - before.z;
          const nextX = after.x - point.x;
          const nextZ = after.z - point.z;
          if (dx * nextZ === dz * nextX && dx * nextX + dz * nextZ > 0) continue;
        }
        packed[offset++] = path[i].x;
        packed[offset++] = path[i].z;
      }
      recruitMapPath = packed.buffer;
      transfers.push(recruitMapPath);
    }
    updates.push({
      state,
      index: simulation.index,
      generation: simulation.generation ?? 0,
      x: simulation.x,
      z: simulation.z,
      groundY: simulation.groundY,
      heading: simulation.heading,
      moving: simulation.moving,
      routeIndex: simulation.routeIndex,
      taskTimer: simulation.taskTimer,
      thinkTimer: simulation.thinkTimer,
      pauseRemaining: simulation.pauseRemaining,
      goalX: simulation.goalX,
      goalZ: simulation.goalZ,
      aiState: simulation.aiState,
      siegePhase: simulation.targetCastleId
        ? simulation.enteredCity ? "hall" : "gate"
        : "duty",
      siegeTargetDistance:
        simulation.castleTarget
          ? Math.hypot(
              simulation.castleTarget.x - simulation.x,
              simulation.castleTarget.z - simulation.z,
            )
          : null,
      path: publishedPath,
      recruitMapPath,
      movementTargetX:
        publishedPath[0]?.x ?? simulation.goalX,
      movementTargetZ:
        publishedPath[0]?.z ?? simulation.goalZ,
      actionCooldown: simulation.actionCooldown,
      retaliationTargetIndex: simulation.retaliationTargetIndex,
      retaliationTimer: simulation.retaliationTimer,
      retaliationRevision: simulation.retaliationRevision ?? 0,
      hunger: simulation.hunger,
      corpseTimer: simulation.corpseTimer,
      fallProgress: simulation.fallProgress,
      taskPhase: simulation.taskPhase,
      gatePullTimer: simulation.gatePullTimer,
    });
  }
  if (updates.length > 0 || actions.length > 0) {
    self.postMessage({ type: "updates", updates, actions }, transfers);
  }
}

function syncRetaliationState(simulation, state) {
  if (!Number.isSafeInteger(state.retaliationRevision)) return;
  const stateRetaliationRevision = state.retaliationRevision;
  if (
    stateRetaliationRevision !==
      (simulation.retaliationRevision ?? 0) ||
    (
      state.retaliationTargetIndex === -1 &&
      simulation.retaliationTargetIndex >= 0
    )
  ) {
    simulation.retaliationRevision = stateRetaliationRevision;
    simulation.retaliationTargetIndex =
      Number.isInteger(state.retaliationTargetIndex)
        ? state.retaliationTargetIndex
        : -1;
    simulation.retaliationTimer = Number.isFinite(state.retaliationTimer)
      ? Math.max(0, state.retaliationTimer)
      : 0;
  }
}

function processGuardRequests() {
  for (const message of pendingGuardRequests) {
    const simulation = simulations.get(message.index);
    const matches = simulation &&
      (simulation.generation ?? 0) === (message.generation ?? 0);
    let blocked = false;
    if (matches) {
      const source = message.attacker;
      const canSee = !message.ranged || message.preparedGuard !== null || (
        source &&
        Math.hypot(source.x - simulation.x, source.groundY - simulation.groundY, source.z - simulation.z) <=
          getCombatVisionRange(simulation, source) &&
        hasLineOfSight(simulation, source)
      );
      if (canSee) {
        blocked = message.preparedGuard === null
          ? tryNPCGuard(simulation, message.sourceX, message.sourceZ, message.ranged, randomFor(simulation))
          : message.preparedGuard &&
            canNPCGuard(simulation, message.sourceX, message.sourceZ, message.ranged);
      }
      if (blocked) beginNPCGuard(simulation);
    }
    self.postMessage({
      type: "guard-result",
      requestId: message.requestId,
      index: message.index,
      generation: message.generation,
      matched: Boolean(matches),
      blocked,
    });
  }
  pendingGuardRequests.length = 0;
}

self.addEventListener("message", (event) => {
  const message = event.data;
  if (message.type === "bandit-castle-zones") {
    banditCastleZones = message.castles;
  } else if (message.type === "static-obstacles") {
    navigationRevision += 1;
    staticObstacles.load(message.bounds);
    indexStaticObstacleBounds();
    for (const simulation of simulations.values()) {
      for (const [id, obstacle] of dynamicSceneObstacles) {
        applyDynamicSceneObstacle(simulation, id, obstacle);
      }
    }
  } else if (message.type === "add-scene-obstacle") {
    navigationRevision += 1;
    addDynamicSceneObstacle(message);
  } else if (message.type === "remove-scene-obstacle") {
    navigationRevision += 1;
    dynamicSceneObstacles.delete(message.id);
    for (const simulation of simulations.values()) {
      if (!simulation.navigation) continue;
      if (simulation.navigation.boxes) {
        simulation.navigation.boxes = simulation.navigation.boxes.filter(
          (box) => box.sceneObjectId !== message.id,
        );
      }
      if (simulation.navigation.lineOfSightBoxes) {
        simulation.navigation.lineOfSightBoxes = simulation.navigation.lineOfSightBoxes.filter(
          (box) => box.sceneObjectId !== message.id,
        );
      }
    }
  } else if (message.type === "recruit-map-paths") {
    publishRecruitMapPaths = Boolean(message.enabled);
  } else if (message.type === "pause") {
    if (message.paused) processGuardRequests();
    simulationPaused = Boolean(message.paused);
    previousTime = performance.now();
    if (!simulationPaused) scheduleOffscreenPaths();
  } else if (message.type === "nomad-mount-sleep") {
    offscreenNomadMounts.sleep(message);
  } else if (message.type === "nomad-mount-sync") {
    const mount = offscreenNomadMounts.get(message.index);
    if (offscreenNomadMounts.sync(message) && !offscreenNomadMounts.owns(mount)) {
      cancelOffscreenPath(mount);
    }
  } else if (message.type === "nomad-mount-wake") {
    const mount = offscreenNomadMounts.get(message.index);
    const state = offscreenNomadMounts.wake(message);
    if (state) cancelOffscreenPath(mount);
    self.postMessage({
      type: "nomad-mount-wake-snapshot",
      index: message.index,
      generation: message.generation,
      handoffId: message.handoffId,
      state,
    });
  } else if (message.type === "nomad-mount-retire") {
    const mount = offscreenNomadMounts.get(message.index);
    if (offscreenNomadMounts.retire(message) && mount) cancelOffscreenPath(mount);
  } else if (message.type === "sleep") {
    beginSimulation(message);
    clearRetiredNPCTargets(simulations.get(message.index), retiredNPCIndices);
  } else if (message.type === "guard-attempt") {
    pendingGuardRequests.push(message);
  } else if (message.type === "citizen-refuge") {
    const simulation = simulations.get(message.index);
    if (
      simulation && simulation.alive && simulation.role === "civilian" &&
      (simulation.generation ?? 0) === (message.generation ?? 0)
    ) {
      const beganRefuge = !simulation.refugeState || simulation.refugeState === "shelter";
      if (beganRefuge && simulation.aiState !== "flee") {
        simulation.fleeSpeedMultiplier =
          chooseCivilianFleeMultiplier(randomFor(simulation));
      }
      simulation.refugeCastleId = "central";
      simulation.refugeGate = message.refugeGate;
      simulation.villageReturn = message.villageReturn;
      if (simulation.refugeState === "outside") return;
      simulation.refugeState = "flee";
      simulation.refugeSafeTimer = 0;
      simulation.aiState = "flee";
      leaveCitizenFireSeat(simulation);
      if (beganRefuge) {
        simulation.route = [];
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pauseRemaining = 0;
        simulation.taskPhase = "travel";
      }
    }
  } else if (message.type === "bandit-camp-order") {
    const simulation = simulations.get(message.index);
    const order = message.order;
    if (
      simulation &&
      (simulation.generation ?? 0) === (message.generation ?? 0) &&
      Number.isInteger(simulation.banditCampId) &&
      order &&
      Number.isSafeInteger(order.campOrderRevision) &&
      order.campOrderRevision > (simulation.campOrderRevision ?? 0)
    ) {
      const safeOrder = order;
      for (const key of [
        "campOrderRevision", "banditCampMode", "banditSiegeRevision", "factionExpedition",
        "factionExpeditionBatchId", "factionExpeditionGroupTargetIndex",
        "factionExpeditionGroupTargetGeneration",
        "targetCastleId", "castleTarget", "goalX", "goalZ", "aiState",
        "sourceCastleId",
        "campRaidVillageX", "campRaidVillageZ", "gateAttackSlot",
        "combatMode", "factionDeparted", "factionAttackReadyAt",
        "expeditionSourceBypassComplete", "enteredCity", "occupationGarrison",
      ]) {
        if (Object.prototype.hasOwnProperty.call(safeOrder, key)) {
          simulation[key] = safeOrder[key];
        }
      }
      if (safeOrder.factionExpedition !== true) {
        simulation.factionExpeditionBatchId = -1;
        simulation.factionExpeditionGroupTargetIndex = -1;
        simulation.factionExpeditionGroupTargetGeneration = -1;
      }
      simulation.route = [];
      simulation.villageRaidWanderStep = null;
      simulation.villageRaidWanderX = null;
      simulation.villageRaidWanderZ = null;
      simulation.routeIndex = 0;
      simulation.loopRoute = false;
      simulation.path = [];
      simulation.pathGoalKey = "";
      simulation.pauseRemaining = 0;
      simulation.taskPhase = "travel";
      simulation.taskTimer = 0;
      simulation.campActivity = null;
      simulation.campTaskPhase = "travel";
      simulation.campTaskTimer = 0;
      simulation.stationaryAtGoal = false;
      simulation.centralPostCombatPending = false;
      simulation.centralPostCombatSiege = false;
      simulation.centralPostCombatOrder = false;
    }
  } else if (message.type === "retire-npc") {
    processGuardRequests();
    const simulation = simulations.get(message.index);
    if (simulation && (simulation.generation ?? 0) !== message.generation) {
      self.postMessage({
        type: "retire-npc-error",
        retirementId: message.retirementId,
        index: message.index,
        expectedGeneration: message.generation,
        actualGeneration: simulation.generation ?? 0,
      });
      return;
    }
    retiredNPCIndices.add(message.index);
    if (simulation) {
      cancelOffscreenPath(simulation);
      simulations.delete(message.index);
    }
    combatants = combatants.filter((npc) => npc.index !== message.index);
    pendingCombatants = pendingCombatants.filter((npc) => npc.index !== message.index);
    combatantsByIndex.delete(message.index);
    combatSpatialIndexDirty = true;
    for (const other of simulations.values()) clearRetiredNPCTargets(other, retiredNPCIndices);
    self.postMessage({ type: "retire-npc-ack", retirementId: message.retirementId });
  } else if (message.type === "activate-slot") {
    retiredNPCIndices.delete(message.index);
  } else if (message.type === "ranged-shot-accepted") {
    const simulation = simulations.get(message.index);
    if (
      simulation &&
      (simulation.generation ?? 0) === (message.generation ?? 0) &&
      Number.isSafeInteger(message.shotId) &&
      message.shotId >= simulation.firstRangedShotId &&
      message.shotId <= simulation.lastRangedShotId &&
      message.shotId > (simulation.lastAcceptedRangedShotId ?? 0)
    ) {
      simulation.lastAcceptedRangedShotId = message.shotId;
      simulation.rangedAimStallTimer = 0;
    }
  } else if (message.type === "sync-combatants-typed") {
    applyTypedCombatantSnapshot(message);
  } else if (
    message.type === "sync-combatants"
  ) {
    const incoming = Array.isArray(message.combatants)
      ? message.combatants
      : [];
    if (message.replace) pendingCombatants = [];
    pendingCombatants.push(...incoming);
    if (message.final) {
      combatants = pendingCombatants.filter((npc) => !retiredNPCIndices.has(npc.index));
      hasCombatantSnapshot = true;
      pendingCombatants = [];
      combatSpatialIndexDirty = true;
      combatantsByIndex.clear();
      for (const combatant of combatants) {
        combatantsByIndex.set(combatant.index, combatant);
      }
      const validTargets = new Map(
        combatants.map((target) => [target.index, target]),
      );
      for (const simulation of simulations.values()) {
        if (
          simulation.combatTarget &&
          !validTargets.get(simulation.combatTarget.index)?.alive
        ) {
          simulation.combatTarget = null;
          simulation.combatActive = false;
          simulation.actionTargetIndex = -1;
          simulation.targetIndex = -1;
        }
      }
    }
  } else if (
    message.type === "sync-states"
  ) {
    for (const state of message.states ?? []) {
      const simulation = simulations.get(state.index);
      if (!simulation) continue;
      if (state.generation !== undefined &&
          (simulation.generation ?? 0) !== state.generation) continue;
      if (typeof message.villageRaidActive === "boolean") {
        simulation.villageRaidActive = message.villageRaidActive;
      }
      if (typeof message.centralCastleBattleActive === "boolean") {
        simulation.centralCastleBattleActive =
          message.centralCastleBattleActive;
      }
      if (typeof message.centralRefugeAreaUnsafe === "boolean") {
        simulation.centralRefugeAreaUnsafe = message.centralRefugeAreaUnsafe;
      }
      if (state.remove) {
        cancelOffscreenPath(simulation);
        simulations.delete(state.index);
        continue;
      }
      if (state.mount) {
        if (simulation.mount) applyNomadMountWorldState(simulation.mount, state.mount);
        else simulation.mount = { ...state.mount };
      }
      if (simulation.alive && state.alive === false) {
        if (Number.isFinite(state.corpseTimer)) {
          simulation.corpseTimer = state.corpseTimer;
        }
        if (Number.isFinite(state.fallProgress)) {
          simulation.fallProgress = state.fallProgress;
        }
      }
      const enteringNomadCentralSiege =
        ((state.banditSiegeRevision ?? 0) > (simulation.banditSiegeRevision ?? 0) ||
          (["central-siege", "castle-siege"].includes(state.nomadInvasionMode) &&
            state.nomadInvasionMode !== simulation.nomadInvasionMode)) &&
        Boolean(state.targetCastleId);
      if (enteringNomadCentralSiege) simulation.centralPostCombatSiege = false;
      const worldOwnedKeys = [
        "alive",
        "health",
        "mountDetached",
        "manualSpawnKind",
        "playerRecruited",
        "playerRecruitSiegeTarget",
        "enteredCity",
        "homeCastleId",
        "targetCastleId",
        "occupationGarrison",
        "garrisonLevel",
        "garrisonSpawnIndex",
        "garrisonRouteIndex",
        "garrisonGuardPoint",
        "isCentralDefender",
        "gateUnderAttack",
        "centralGateDestroyed",
        "centralGatePassable",
        "villageGateClosed",
        "villageRaidActive",
        "villageReturn",
        "refugeGate",
        "gateGuardX",
        "gateGuardZ",
        "faction",
        "sourceCastleId",
        "departingSource",
        "factionAttackReadyAt",
        "combatMode",
        "expeditionSourceGateOpen",
        "centralGateDoorZ",
        "centralCastleFaction",
        "centralSiegeWallExtent",
        "centralGateApproachHalfWidth",
        "centralSiegeTarget",
        "centralPostCombatOrder",
        "expeditionSourceX",
        "expeditionSourceZ",
        "expeditionSourceExtent",
        "expeditionSourceRotationCosine",
        "expeditionSourceRotationSine",
        "expeditionSourceBypassComplete",
        "role",
        "factionExpedition",
        "factionExpeditionBatchId",
        "factionExpeditionGroupTargetIndex",
        "factionExpeditionGroupTargetGeneration",
        "banditSiegeRevision",
        "nomadInvasionBatchId",
        "nomadInvasionMode",
        "nomadInvasionGoalX",
        "nomadInvasionGoalZ",
        "campRaidVillageX",
        "campRaidVillageZ",
        "villageRaidWanderStep",
        "villageRaidWanderX",
        "villageRaidWanderZ",
        "nightStrength",
        "weaponType",
        "visionRange",
        "rangedVisionRange",
        "insideOutlyingCastleIds",
        "outlyingRecruitRockAssignment",
        "insideCentralCastle",
        "profession",
        "wallPatrolMode",
        "combatPatrolRouteIndex",
        "fireSeatIndex",
        "fireSeatX",
        "fireSeatZ",
        "fireSeatHeading",
      ];
      const awaitingCentralSiegeConfirmation =
        simulation.centralPostCombatSiege &&
        state.centralPostCombatOrder !== true &&
        !areAlliedFactions(state.faction, state.centralCastleFaction);
      if (!awaitingCentralSiegeConfirmation) {
        simulation.centralPostCombatSiege = false;
      }
      const transitionedToGarrison =
        !awaitingCentralSiegeConfirmation &&
        (
          syncCentralGarrisonTransition(simulation, state) ||
          syncGarrisonTransition(simulation, state)
        );
      syncRetaliationState(simulation, state);
      for (const [key, value] of Object.entries(state)) {
        if (
          value === undefined ||
          !worldOwnedKeys.includes(key) ||
          (
            awaitingCentralSiegeConfirmation &&
            PENDING_CENTRAL_SIEGE_STATE_KEYS.has(key)
          )
        ) continue;
        if (key === "refugeGate" && !value && simulation.refugeState) continue;
        simulation[key] = value;
      }
      if (
        state.navigationDoorRectangles &&
        simulation.navigation
      ) {
        simulation.navigation.doorRectangles =
          state.navigationDoorRectangles;
      }
      if (state.navigation) {
        simulation.navigation = state.navigation;
        const nextWaypoint = simulation.path[0];
        if (
          nextWaypoint &&
          !isSegmentWalkable(
            state.navigation,
            simulation.x,
            simulation.z,
            nextWaypoint.x,
            nextWaypoint.z,
          )
        ) {
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
      }
      const nextCastleTarget =
        awaitingCentralSiegeConfirmation
          ? simulation.castleTarget
          : Object.prototype.hasOwnProperty.call(state, "castleTarget")
            ? state.castleTarget
            : simulation.castleTarget;
      if (
        nextCastleTarget?.x !== simulation.castleTarget?.x ||
        nextCastleTarget?.z !== simulation.castleTarget?.z ||
        nextCastleTarget?.attackRadius !== simulation.castleTarget?.attackRadius
      ) {
        simulation.path = [];
        simulation.pathGoalKey = "";
        if (
          nextCastleTarget?.entryTarget &&
          simulation.targetCastleId &&
          !simulation.enteredCity
        ) {
          simulation.combatTarget = null;
          simulation.combatActive = false;
          simulation.actionTargetIndex = -1;
          simulation.targetIndex = -1;
          simulation.action = null;
          simulation.structureAction = null;
          simulation.pauseRemaining = 0;
          simulation.stationaryAtGoal = false;
          simulation.aiState = "approach";
          simulation.goalX = nextCastleTarget.x;
          simulation.goalZ = nextCastleTarget.z;
        }
      }
      simulation.castleTarget = transitionedToGarrison
        ? null
        : nextCastleTarget;
      if (enteringNomadCentralSiege && !transitionedToGarrison) {
        simulation.combatTarget = null;
        simulation.combatActive = false;
        simulation.targetIndex = -1;
        simulation.actionTargetIndex = -1;
        simulation.attackTargetIndex = -1;
        simulation.attackTimer = 0;
        simulation.attackResolved = true;
        simulation.retaliationTargetIndex = -1;
        simulation.retaliationTimer = 0;
        simulation.action = null;
        simulation.structureAction = null;
        simulation.route = [];
        simulation.path = [];
        simulation.pathGoalKey = "";
        simulation.pauseRemaining = 0;
        simulation.stationaryAtGoal = false;
        simulation.aiState = simulation.enteredCity ? "assault" : "approach";
        if (simulation.castleTarget) {
          simulation.goalX = simulation.castleTarget.x;
          simulation.goalZ = simulation.castleTarget.z;
        }
      }
      if (
        simulation.castleTarget?.entryTarget &&
        simulation.primaryWeaponType >= 2 &&
        simulation.weaponType === 0
      ) {
        simulation.weaponType = simulation.primaryWeaponType;
      }
      if (state.gateDutyState && !simulation.combatActive && simulation.profession !== "recruiter") {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          const continuingRepair =
            state.gateDutyState === "repair-gate" &&
            simulation.aiState === "repair-gate" &&
            simulation.gateRepairTaskId === state.gateRepairTaskId;
          simulation.aiState = state.gateDutyState;
          simulation.gateRepairTaskId = state.gateRepairTaskId;
          if (!continuingRepair) {
            simulation.taskPhase = "travel";
            simulation.route = [];
            simulation.path = [];
            simulation.pathGoalKey = "";
          }
          simulation.pauseRemaining = 0;
        }
      } else if (
        ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState)
      ) {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          simulation.aiState = "move-to-gate-guard";
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
      } else if (
        simulation.isCentralDefender &&
        simulation.profession !== "recruiter" &&
        simulation.gateUnderAttack &&
        !simulation.departingSource &&
        !simulation.combatActive &&
        !simulation.combatTarget &&
        !simulation.wallPatrolMode &&
        simulation.weaponType < 2 &&
        Number.isFinite(simulation.gateGuardX) &&
        Number.isFinite(simulation.gateGuardZ)
      ) {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          simulation.aiState = "move-to-gate-guard";
          simulation.goalX = simulation.gateGuardX;
          simulation.goalZ = simulation.gateGuardZ;
          simulation.path = [];
          simulation.pathGoalKey = "";
          simulation.pauseRemaining = 0;
          simulation.stationaryAtGoal = false;
        }
      } else if (
        simulation.isCentralDefender &&
        !simulation.gateUnderAttack &&
        ["move-to-gate-guard", "gate-guard"].includes(simulation.aiState) &&
        !simulation.combatActive &&
        !simulation.combatTarget
      ) {
        simulation.aiState = simulation.wallPatrolMode
          ? "wall-patrol"
          : "solo-patrol";
        restoreGarrisonPatrolRoute(simulation);
        simulation.pauseRemaining = 0;
        simulation.stationaryAtGoal = false;
      }
      if (state.navigation) simulation.navigation = state.navigation;
      if (
        simulation.navigation &&
        (!simulation.playerRecruited || simulation.targetCastleId) &&
        !simulation.departingSource &&
        (
          nextCastleTarget?.entryTarget ||
          state.enteredCity
        )
      ) {
        const gateChanged = clearPassableCastleGate(
          simulation,
          simulation.targetCastleId,
        );
        if (gateChanged || state.navigation) {
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
      }
      if (
        state.wallPatrolMode &&
        Number.isFinite(state.groundLockedY)
      ) {
        simulation.wallPatrolMode = true;
        simulation.groundLockedY = state.groundLockedY;
        simulation.groundY = state.groundLockedY;
      }
      if (Array.isArray(state.dynamicLineOfSightBoxes)) {
        simulation.dynamicLineOfSightBoxes =
          state.dynamicLineOfSightBoxes;
        syncGarrisonGate(simulation, state.dynamicLineOfSightBoxes);
      }
      if (
        simulation.combatTarget &&
        crossesClosedOutlyingBoundary(
          simulation,
          combatants.find(
            (target) => target.index === simulation.combatTarget.index,
          ) ?? simulation.combatTarget,
        )
      ) {
        simulation.combatTarget = null;
        simulation.combatActive = false;
        simulation.actionTargetIndex = -1;
        simulation.targetIndex = -1;
        simulation.action = null;
      }
      clearRetiredNPCTargets(simulation, retiredNPCIndices);
    }
  } else if (message.type === "sync") {
    combatants = Array.isArray(message.combatants)
      ? message.combatants.filter((npc) => !retiredNPCIndices.has(npc.index))
      : [];
    hasCombatantSnapshot = true;
    pendingCombatants = [];
    combatSpatialIndexDirty = true;
    combatantsByIndex.clear();
    for (const combatant of combatants) {
      combatantsByIndex.set(combatant.index, combatant);
    }
    for (const state of message.states ?? []) {
      const simulation = simulations.get(state.index);
      if (!simulation) continue;
      if (typeof message.centralRefugeAreaUnsafe === "boolean") {
        simulation.centralRefugeAreaUnsafe = message.centralRefugeAreaUnsafe;
      }
      const worldOwnedKeys = [
        "alive",
        "health",
        "playerRecruited",
        "playerRecruitSiegeTarget",
        "enteredCity",
        "homeCastleId",
        "targetCastleId",
        "occupationGarrison",
        "garrisonLevel",
        "garrisonSpawnIndex",
        "garrisonRouteIndex",
        "garrisonGuardPoint",
        "isCentralDefender",
        "gateUnderAttack",
        "centralGateDestroyed",
        "centralGatePassable",
        "centralGateDoorZ",
        "villageGateClosed",
        "villageRaidActive",
        "refugeGate",
        "gateGuardX",
        "gateGuardZ",
        "faction",
        "sourceCastleId",
        "departingSource",
        "factionAttackReadyAt",
        "combatMode",
        "expeditionSourceGateOpen",
        "centralCastleFaction",
        "expeditionSourceX",
        "expeditionSourceZ",
        "expeditionSourceExtent",
        "expeditionSourceRotationCosine",
        "expeditionSourceRotationSine",
        "expeditionSourceBypassComplete",
        "role",
        "weaponType",
        "visionRange",
        "rangedVisionRange",
        "insideOutlyingCastleIds",
        "insideCentralCastle",
        "profession",
        "wallPatrolMode",
        "combatPatrolRouteIndex",
        "fireSeatIndex",
        "fireSeatX",
        "fireSeatZ",
        "fireSeatHeading",
      ];
      const transitionedToGarrison =
        syncCentralGarrisonTransition(simulation, state) ||
        syncGarrisonTransition(simulation, state);
      syncRetaliationState(simulation, state);
      for (const [key, value] of Object.entries(state)) {
        if (
          value === undefined ||
          !worldOwnedKeys.includes(key)
        ) continue;
        simulation[key] = value;
      }
      if (
        state.navigationDoorRectangles &&
        simulation.navigation
      ) {
        simulation.navigation.doorRectangles =
          state.navigationDoorRectangles;
      }
      if (Array.isArray(state.dynamicLineOfSightBoxes)) {
        simulation.dynamicLineOfSightBoxes = state.dynamicLineOfSightBoxes;
        syncGarrisonGate(simulation, state.dynamicLineOfSightBoxes);
      }
      const nextCastleTarget = Object.prototype.hasOwnProperty.call(
        state,
        "castleTarget",
      )
        ? state.castleTarget
        : simulation.castleTarget;
      if (
        nextCastleTarget?.x !== simulation.castleTarget?.x ||
        nextCastleTarget?.z !== simulation.castleTarget?.z ||
        nextCastleTarget?.attackRadius !== simulation.castleTarget?.attackRadius
      ) {
        simulation.path = [];
        simulation.pathGoalKey = "";
        if (
          nextCastleTarget?.entryTarget &&
          simulation.targetCastleId &&
          !simulation.enteredCity
        ) {
          simulation.combatTarget = null;
          simulation.combatActive = false;
          simulation.actionTargetIndex = -1;
          simulation.targetIndex = -1;
          simulation.action = null;
          simulation.structureAction = null;
          simulation.pauseRemaining = 0;
          simulation.stationaryAtGoal = false;
          simulation.aiState = "approach";
          simulation.goalX = nextCastleTarget.x;
          simulation.goalZ = nextCastleTarget.z;
        }
      }
      simulation.enteredCity = state.enteredCity;
      simulation.castleTarget = transitionedToGarrison
        ? null
        : nextCastleTarget;
      if (
        simulation.castleTarget?.entryTarget &&
        simulation.primaryWeaponType >= 2 &&
        simulation.weaponType === 0
      ) {
        simulation.weaponType = simulation.primaryWeaponType;
      }
      if (state.gateDutyState && !simulation.combatActive) {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          const continuingRepair =
            state.gateDutyState === "repair-gate" &&
            simulation.aiState === "repair-gate" &&
            simulation.gateRepairTaskId === state.gateRepairTaskId;
          simulation.aiState = state.gateDutyState;
          simulation.gateRepairTaskId = state.gateRepairTaskId;
          if (!continuingRepair) {
            simulation.taskPhase = "travel";
            simulation.route = [];
            simulation.path = [];
            simulation.pathGoalKey = "";
          }
          simulation.pauseRemaining = 0;
        }
      } else if (
        ["close-gate", "open-gate", "repair-gate"].includes(simulation.aiState)
      ) {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          simulation.aiState = "move-to-gate-guard";
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
      } else if (
        simulation.isCentralDefender &&
        simulation.gateUnderAttack &&
        !simulation.departingSource &&
        !simulation.combatActive &&
        !simulation.combatTarget &&
        !simulation.wallPatrolMode &&
        simulation.weaponType < 2 &&
        Number.isFinite(simulation.gateGuardX) &&
        Number.isFinite(simulation.gateGuardZ)
      ) {
        if (prepareOffscreenSoldierForGateAlert(simulation)) {
          simulation.aiState = "move-to-gate-guard";
          simulation.goalX = simulation.gateGuardX;
          simulation.goalZ = simulation.gateGuardZ;
          simulation.path = [];
          simulation.pathGoalKey = "";
          simulation.pauseRemaining = 0;
          simulation.stationaryAtGoal = false;
        }
      } else if (
        simulation.isCentralDefender &&
        !simulation.gateUnderAttack &&
        ["move-to-gate-guard", "gate-guard"].includes(simulation.aiState) &&
        !simulation.combatActive &&
        !simulation.combatTarget
      ) {
        simulation.aiState = simulation.wallPatrolMode
          ? "wall-patrol"
          : "solo-patrol";
        restoreGarrisonPatrolRoute(simulation);
        simulation.pauseRemaining = 0;
        simulation.stationaryAtGoal = false;
      }
      if (state.navigation) simulation.navigation = state.navigation;
      if (
        simulation.navigation &&
        !simulation.departingSource &&
        (
          nextCastleTarget?.entryTarget ||
          state.enteredCity
        )
      ) {
        const gateChanged = clearPassableCastleGate(
          simulation,
          simulation.targetCastleId,
        );
        if (gateChanged || state.navigation) {
          simulation.path = [];
          simulation.pathGoalKey = "";
        }
      }
      if (
        state.wallPatrolMode &&
        Number.isFinite(state.groundLockedY)
      ) {
        simulation.groundLockedY = state.groundLockedY;
        simulation.groundY = state.groundLockedY;
      }
      clearRetiredNPCTargets(simulation, retiredNPCIndices);
      if (state.remove) {
        cancelOffscreenPath(simulation);
        simulations.delete(state.index);
      }
    }
  } else if (message.type === "wake") {
    processGuardRequests();
    const candidate = simulations.get(message.index);
    const simulation = candidate &&
      (candidate.generation ?? 0) === (message.generation ?? 0) ? candidate : null;
    if (simulation) {
      clearRetiredNPCTargets(simulation, retiredNPCIndices);
      const state = { ...simulation };
      if (simulation.wallPatrolMode) {
        state.wallPatrolRouteIndex = simulation.routeIndex;
        state.wallPatrolDirection = simulation.routeDirection;
      }
      if (simulation.homeCastleId) {
        state.garrisonRouteIndex = simulation.routeIndex;
      }
      delete state.state;
      delete state.route;
      delete state.path;
      delete state.navigation;
      delete state.castleTarget;
      delete state.action;
      delete state.structureAction;
      delete state.worldAction;
      const wakePathGoalKey =
        Number.isFinite(simulation.goalX) &&
        Number.isFinite(simulation.goalZ)
          ? `${simulation.goalX.toFixed(1)}:${simulation.goalZ.toFixed(1)}`
          : "";
      const wakePath = simulation.pathGoalKey === wakePathGoalKey
        ? simulation.path
        : [];
      const packedWakePath = new Float64Array(wakePath.length * 2);
      for (let index = 0; index < wakePath.length; index += 1) {
        packedWakePath[index * 2] = wakePath[index].x;
        packedWakePath[index * 2 + 1] = wakePath[index].z;
      }
      self.postMessage({
        type: "wake-snapshot",
        index: simulation.index,
        generation: simulation.generation ?? 0,
        state,
        x: simulation.x,
        z: simulation.z,
        groundY: simulation.groundY,
        heading: simulation.heading,
        moving: simulation.moving,
        goalX: simulation.goalX,
        goalZ: simulation.goalZ,
        pathBuffer: packedWakePath.buffer,
        movementTargetX: wakePath[0]?.x ?? simulation.goalX,
        movementTargetZ: wakePath[0]?.z ?? simulation.goalZ,
        pendingAction: simulation.action
          ? {
              targetIndex: simulation.action.index,
              weaponType: simulation.weaponType,
            }
          : null,
        pendingStructureAction: simulation.structureAction
          ? { ...simulation.structureAction }
          : null,
        pendingWorldAction: simulation.worldAction
          ? { ...simulation.worldAction }
          : null,
      }, [packedWakePath.buffer]);
    } else {
      self.postMessage({
        type: "wake-snapshot",
        index: message.index,
        generation: message.generation ?? 0,
        state: null,
      });
    }
    if (simulation) {
      cancelOffscreenPath(simulation);
      simulations.delete(message.index);
    }
  } else if (message.type === "clear") {
    processGuardRequests();
    for (const simulation of pendingOffscreenPaths.keys()) {
      cancelOffscreenPath(simulation);
    }
    simulations.clear();
    retiredNPCIndices.clear();
    combatants = [];
    hasCombatantSnapshot = false;
    pendingCombatants = [];
    combatantsByIndex.clear();
    combatSpatialIndex.clear();
    combatSpatialIndexDirty = true;
  }
});

function updateOffscreenSimulation(simulation, delta) {
  if (!simulation.mountDetached && simulation.mount?.phase === "dead") {
    updateNomadMountCorpse(simulation.mount, delta);
  }
  updateExpeditionThoughtTimers(simulation, delta);
  if (!simulation.factionExpedition) updateBanditCampThoughtTimers(simulation, delta);
  updateSimulation(simulation, delta);
  if (simulation.alive && simulation.role === "bandit" &&
      !simulation.targetCastleId && !simulation.occupationGarrison &&
      !simulation.homeCastleId && !simulation.playerRecruited) {
    const zone = findBanditCastleApproach(
      simulation.x, simulation.z, simulation.faction, banditCastleZones,
    );
    if (zone) simulation.banditCastleApproachId = zone.id;
  }
  updateOffscreenStuckFailsafe(simulation, delta);
  updateOutlyingExpeditionGuardHeading(simulation);
  updateNPCTorch(
    simulation,
    delta,
    simulation.nightStrength,
    simulation.isCentralDefender,
  );
}

function updateOutlyingExpeditionGuardHeading(simulation) {
  if (
    !simulation.factionExpedition ||
    !simulation.departingSource ||
    !simulation.sourceCastleId ||
    simulation.sourceCastleId === "central" ||
    simulation.expeditionSourceGateOpen !== false ||
    !simulation.insideOutlyingCastleIds?.includes(simulation.sourceCastleId) ||
    simulation.combatActive ||
    simulation.combatTarget?.alive ||
    !Number.isFinite(simulation.expeditionSourceX) ||
    !Number.isFinite(simulation.expeditionSourceZ)
  ) return;
  const gateLocalZ = -(simulation.expeditionSourceExtent ?? 30) - 2.05;
  const gateX =
    simulation.expeditionSourceX +
    (simulation.expeditionSourceRotationSine ?? 0) * gateLocalZ;
  const gateZ =
    simulation.expeditionSourceZ +
    (simulation.expeditionSourceRotationCosine ?? 1) * gateLocalZ;
  simulation.heading = Math.atan2(
    simulation.x - gateX,
    simulation.z - gateZ,
  );
}

function updateOffscreenStuckFailsafe(simulation, delta) {
  const centralWallPatrol = Boolean(simulation.navigation?.centralWall);
  if (pendingOffscreenPaths.has(simulation) && !centralWallPatrol) {
    updateNPCStuckFailsafe(simulation, 0, false);
    return;
  }
  const isCentralCitadelNPC =
    simulation.isCentralDefender ||
    simulation.insideCentralCastle ||
    simulation.targetCastleId === "central" ||
    simulation.refugeCastleId === "central";
  const minimumTargetDistance = isCentralCitadelNPC
    ? NPC_STUCK_MIN_MOVEMENT_DISTANCE
    : 0.8;
  const recoveryRadii = isCentralCitadelNPC
    ? NPC_STUCK_FAILSAFE_RADII
    : NPC_STUCK_RECOVERY_RADII;
  const distance = Math.hypot(
    simulation.goalX - simulation.x,
    simulation.goalZ - simulation.z,
  );
  const combatTarget = simulation.combatTarget;
  const inCombatRange = simulation.combatActive && combatTarget?.alive &&
    Math.hypot(combatTarget.x - simulation.x, combatTarget.z - simulation.z) <=
      (simulation.weaponType >= 2
        ? getCombatVisionRange(simulation, combatTarget)
        :         getNPCAttackRangeForTarget(simulation.weaponType, combatTarget.isPlayer === true));
  const hasUnreachedGoal = Number.isFinite(simulation.goalX) && Number.isFinite(simulation.goalZ) && distance > minimumTargetDistance;
  const active = simulation.alive &&
    hasUnreachedGoal &&
    !inCombatRange &&
    !(isNomadCentralSiege(simulation) && simulation.nomadSiegeWaitingForPath) &&
    !(simulation.playerRecruited && simulation.aiState === "follow-player" &&
      distance <= PLAYER_RECRUIT_FOLLOW_RANGE);
  if (!updateNPCStuckFailsafe(
    simulation, delta, active,
    centralWallPatrol ? NPC_STUCK_MIN_MOVEMENT_DISTANCE : 0,
  )) return;
  const job = simulation.navigation;
  let point = null;
  if (job) {
    const height = simulation.wallPatrolMode ? simulation.groundY : null;
    for (const radius of recoveryRadii) {
      for (let angle = 0; angle < 16; angle += 1) {
        const x = simulation.x + Math.cos(angle * Math.PI / 8) * radius;
        const z = simulation.z + Math.sin(angle * Math.PI / 8) * radius;
        if (simulation.wallPatrolMode && !centralWallPatrol) {
          const dx = x - (simulation.centralCastleX ?? 0);
          const dz = z - (simulation.centralCastleZ ?? 0);
          const cosine = simulation.castleRotationCosine ?? 1;
          const sine = simulation.castleRotationSine ?? 0;
          const localX = cosine * dx - sine * dz;
          const localZ = sine * dx + cosine * dz;
          const extent = simulation.centralWallExtent ?? 30;
          if (Math.abs(Math.max(Math.abs(localX), Math.abs(localZ)) - extent) > 1) continue;
        }
        if (!isWalkable(job, x, z, simulation.x, simulation.z, height) ||
            (!centralWallPatrol &&
              !isSegmentWalkable(job, simulation.x, simulation.z, x, z, height))) continue;
        let occupied = false;
        for (const other of combatants) {
          if (!other.alive || other.index === simulation.index ||
              Math.abs((other.groundY ?? 0) - (simulation.groundY ?? 0)) > 1.8) continue;
          if (Math.hypot(other.x - x, other.z - z) < job.radius * 2) {
            occupied = true;
            break;
          }
        }
        if (occupied) continue;
        point = { x, z };
        break;
      }
      if (point) break;
    }
  }
  if (!point) {
    if (!simulation.stuckFailsafeWarning) {
      console.warn("Offscreen NPC stuck recovery could not find a nearby walkable position.", simulation.index);
      simulation.stuckFailsafeWarning = true;
    }
    simulation.stuckFailsafeSeconds = 29;
    return;
  }
  simulation.x = point.x;
  simulation.z = point.z;
  if (!simulation.wallPatrolMode && job.terrain) {
    simulation.groundY = sampleNavigationHeight(
      sampleTerrainHeight(job.terrain, point.x, point.z),
      job.walkableSurfaces, point.x, point.z,
    );
  }
  simulation.path = [];
  simulation.pathGoalKey = "";
  simulation.pathReplanRemaining = 0;
  simulation.stuckDetour = null;
  simulation.stuckFailsafeWarning = false;
  resetOffscreenStuckTracking(simulation);
  updateNPCStuckFailsafe(simulation, 0, false);
}

setInterval(() => {
  const tickStartedAt = performance.now();
  const now = performance.now();
  const delta = Math.min(2, Math.max(0, (now - previousTime) / 1000));
  offscreenWorkerDebug.lastIntervalMs = now - previousTime;
  offscreenWorkerDebug.maximumIntervalMs = Math.max(
    offscreenWorkerDebug.maximumIntervalMs,
    offscreenWorkerDebug.lastIntervalMs,
  );
  previousTime = now;
  if (simulationPaused) return;
  pathReplansThisTick = 0;
  recruitPathReplansThisTick = 0;
  pathFindCallsThisTick = 0;
  targetScansThisTick = 0;
  nearbyQueriesThisTick = 0;
  recruitUpdateOrder.length = 0;
  otherUpdateOrder.length = 0;
  for (const simulation of simulations.values()) {
    if (simulation.playerRecruited && simulation.alive) {
      recruitUpdateOrder.push(simulation);
    } else {
      otherUpdateOrder.push(simulation);
    }
  }
  const recruitCount = recruitUpdateOrder.length;
  if (recruitCount > 0) {
    const start = recruitUpdateOffset % recruitCount;
    for (let i = 0; i < recruitCount; i += 1) {
      updateOffscreenSimulation(recruitUpdateOrder[(start + i) % recruitCount], delta);
    }
    recruitUpdateOffset = (start + 2) % recruitCount;
  }
  const mountUpdates = offscreenNomadMounts.tick(delta);
  const otherCount = otherUpdateOrder.length;
  if (otherCount > 0) {
    const start = otherUpdateOffset % otherCount;
    const advance = Math.max(1, 4 - pathReplansThisTick);
    for (let i = 0; i < otherCount; i += 1) {
      updateOffscreenSimulation(otherUpdateOrder[(start + i) % otherCount], delta);
    }
    otherUpdateOffset = (start + advance) % otherCount;
  }
  processGuardRequests();
  if (mountUpdates.length > 0) {
    self.postMessage({ type: "nomad-mount-updates", updates: mountUpdates });
  }
  publishUpdates();
  const duration = performance.now() - tickStartedAt;
  offscreenWorkerDebug.tickCount += 1;
  offscreenWorkerDebug.lastTickDurationMs = duration;
  offscreenWorkerDebug.maximumTickDurationMs = Math.max(
    offscreenWorkerDebug.maximumTickDurationMs,
    duration,
  );
  offscreenWorkerDebug.lastPathFindCalls = pathFindCallsThisTick;
  offscreenWorkerDebug.maximumPathFindCalls = Math.max(
    offscreenWorkerDebug.maximumPathFindCalls,
    pathFindCallsThisTick,
  );
  offscreenWorkerDebug.lastTargetScans = targetScansThisTick;
  offscreenWorkerDebug.maximumTargetScans = Math.max(
    offscreenWorkerDebug.maximumTargetScans,
    targetScansThisTick,
  );
  offscreenWorkerDebug.lastNearbyQueries = nearbyQueriesThisTick;
  offscreenWorkerDebug.maximumNearbyQueries = Math.max(
    offscreenWorkerDebug.maximumNearbyQueries,
    nearbyQueriesThisTick,
  );
  offscreenWorkerDebug.simulationCount = simulations.size;
  offscreenWorkerDebug.combatantCount = combatants.length;
  offscreenWorkerDebug.pathCacheSize = pathCache.size;
  offscreenWorkerDebug.pendingPaths = pendingOffscreenPaths.size;
  if (offscreenWorkerDebug.tickCount % 2 === 0) {
    self.postMessage({
      type: "debug-report",
      report: { ...offscreenWorkerDebug },
    });
  }
}, TICK_SECONDS * 1000);
