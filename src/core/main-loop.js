import * as THREE from "three";
import { createDenseInstances } from "../render/dense-instances.js";
import { SPEAR_GUARD_POSE, SWORD_GUARD_POSE } from "../render/npc-guard-pose.js";
import { reserveNPCPathPositions, writeNPCPathPoint } from "../debug/npc-path-line-buffer.js";
import { planRecruitTeleport } from "../debug/recruit-teleport.js";
import { createNavigationSystem } from "./navigation.js";
import { createNPCSpatialGrid } from "./npc-spatial-grid.js";
import { beginNPCGuard, canNPCGuard, isGuardThreatInFront, tryNPCGuard } from "../entities/combat-guard.js";
import {
  createInitialSoldierHungerAssigner,
  getInitialSoldierHunger,
} from "../entities/npc-initial-hunger.js";
import { findSpecialistRespawnPosition, scheduleSpecialistRespawn } from "../entities/specialist-respawn.js";
import {
  advanceCitizenReplenishment,
  completeCitizenReplenishment,
  createCitizenReplenishment,
  findVillageCitizenSpawnPosition,
} from "../entities/citizen-replenishment.js";
import { getGateHitDamage, getNPCMaxHealth } from "./combat-stats.js";
import { chooseCivilianFleeMultiplier, getNPCMovementState, getNPCSpeedMultiplier } from "./npc-movement-speed.js";
import { hasNearbyCastleEnemy } from "./castle-threat.js";
import {
  countLivingTerritoryCitizens,
  getTerritoryDefeatReason,
  hasLordCapturedAllCastles,
} from "./territory-status.js";
import { onRoad, roadCost, roadWaypoint } from "./roads.js";
import { sendStaticObstacles } from "./static-obstacles.js";
import { createCentralTowerNavigationCollisionBoxes } from "./central-tower-navigation.js";
import {
  CENTRAL_TOWER_MERLON_COUNT,
  CENTRAL_TOWER_MERLON_HEIGHT,
  CENTRAL_TOWER_MERLON_RADIUS,
  CENTRAL_TOWER_MERLON_WIDTH,
  lineHitsCentralTowers,
} from "./central-tower-line-of-sight.js";
import { getCentralGateApproachWaypoint, getCentralGateLeafWidth, hasCrossedCentralGate } from "./central-gate-approach.js";
import {
  blocksPatrolPosition,
  getPatrolBuildingFootprint,
  hitsPatrolBuilding,
} from "./patrol-building-bounds.js";
import {
  NPC_STUCK_FAILSAFE_RADII,
  NPC_STUCK_RECOVERY_RADII,
  startNPCStuckDetour,
  updateNPCStuckDetour,
  updateNPCStuckFailsafe,
} from "./npc-stuck-detour.js";
import { createGroves, paintRoads } from "../world/roadside.js";
import { createCentralTowerLadderTorches } from "../world/central-tower-ladder-torches.js";
import { createCentralKitchenDetails } from "../world/central-kitchen-details.js";
import { createCampfireBench } from "../world/campfire-bench.js";
import { createRecruitmentStation } from "../world/recruitment-station.js";
import { createLordChest } from "../world/lord-chest.js";
import { createBanditCamp, disposeBanditCamp, updateBanditCampFire } from "../world/bandit-camp.js";
import { hasBanditNearVillage, updateBanditVillageRaidGoal } from "../entities/bandit-village-raid.js";
import { BANDIT_CAMP_SEATS } from "./bandit-camp-layout.js";
import { findBanditCampLocation, selectBanditCampLocations } from "../world/bandit-camp-placement.js";
import { createSceneObjectRegistry } from "./scene-object-registry.js";
import {
  createNPCTypedState,
  NPC_COMBATANT_SYNC_FIELDS,
} from "./npc-typed-state.js";
import {
  createTerrainSystem,
  terrainDefaults,
} from "../world/terrain.js";
import { createVillage } from "../world/village.js";
import {
  createOutlyingCastleSystem,
  getOutlyingCastleGateWalkwayHeight,
} from "../world/outlying-castles.js";
import {
  getOutlyingCastleGateDistance,
  getOutlyingCastleNavigationSurfaces,
  isOutlyingCastleGateBlocked,
  updateOutlyingCastleGate,
} from "../world/outlying-castle-gate.js";
import {
  getOutlyingGateAttackers,
  getOutlyingRockDefenders,
  getOutlyingRockOrigin,
  getOutlyingRockThrowPosition,
  getOutlyingRockThrowVelocity,
} from "../entities/castle-rock-defense.js";
import {
  getOutlyingGateAttackPosition,
  getOutlyingRampApproachPosition,
  getOutlyingHallAttackPosition,
  getOutlyingWorldPosition,
  isAtOutlyingGateFront,
  shouldApproachOutlyingGateFromRamp,
  isPhysicallyInsideOutlyingCastle,
} from "../entities/outlying-castle-assault.js";
import { createCastleVillagePackage } from "../world/settlements/index.js";
import { OUTLYING_CASTLE_LAYOUTS } from "../data/outlying-castles.js";
import {
  combat,
  dayNight,
  storageKeys,
  weather,
} from "../config/game-config.js";
import { runtimeTuning } from "../config/runtime-tuning.js";
import { seededRandom, smoothRange } from "../utils/math.js";
import { loadClampedNumber, saveNumber } from "../utils/storage.js";
import { createGameElements } from "../ui/elements.js";
import { createSettingsDialog } from "../ui/settings-dialog.js";
import { createControlsDialog } from "../ui/controls-dialog.js";
import { createStartConfirmationDialog } from "../ui/start-confirmation-dialog.js";
import { createRecruitmentMenu } from "../ui/recruitment-menu.js";
import { showDefeatScreen } from "../ui/defeat-screen.js";
import { showVictoryScreen } from "../ui/victory-screen.js";
import { createToastController } from "../ui/toast.js";
import { createNPCMapMarkers } from "../ui/npc-map-markers.js";
import { formatOutlyingGarrisonRoster } from "../ui/npc-roster.js";
import { createPlayerHitAudio } from "../render/player-hit-audio.js";
import { createGuardAlertAudio } from "../render/guard-alert-audio.js";
import { selectNPCIntent } from "../entities/npc-ai-state.js";
import { updateBanditCampRoutine } from "../entities/bandit-camp-routine.js";
import {
  advanceRecruitmentOfficerRespawn,
  getRecruitmentOfficerDuty,
  isRecruitmentOfficerSeated,
  canRecruitFromOfficer,
} from "../entities/recruitment-officer.js";
import {
  MAX_PLAYER_RECRUITS,
  PLAYER_RECRUIT_FOLLOW_RANGE,
  advancePlayerRecruitment,
  countLivingPlayerRecruits,
  createPlayerRecruitment,
} from "../entities/player-recruitment.js";
import {
  findPlayerSiegeSwordHit,
  isPlayerRecruitSiegeActive,
} from "../entities/player-recruit-siege.js";
import {
  BANDIT_CAMP_EVENT,
  advanceBanditCampSchedule,
  createBanditCampSchedule,
} from "../entities/bandit-camp-schedule.js";
import {
  advanceBanditCampReplenishment,
  completeBanditCampReplenishment,
  createBanditCampReplenishment,
} from "../entities/bandit-camp-replenishment.js";
import { isBanditCitizenTarget } from "../entities/bandit-citizen-target.js";
import { isCitizenEnteringVillageHouse } from "../entities/citizen-village-commute.js";
import {
  canApplyOffscreenNPCUpdate,
  clearRetiredNPCTargets,
  hasNPCSlotProjectiles,
  isExpiredNPCCorpse,
} from "../entities/npc-corpse-lifecycle.js";
import {
  findRangedFiringPosition,
  isRangedSoldier,
  isRangedTargetSuppressed,
  updateRangedBlockedTimer,
} from "../entities/npc-ranged-recovery.js";
import { shouldStartCentralSiegeAfterCombat } from "../entities/npc-central-post-combat.js";
import { getNPCMeleeAttackRange, getNPCMeleePreferredRange } from "../entities/npc-melee-range.js";
import { closerCombatTarget } from "../entities/npc-combat-targeting.js";
import { isNPCTorchCarrier, updateNPCTorch } from "../entities/npc-torch.js";
import {
  canDisplayNPCThought,
  canQueueNPCThought,
  chooseBanditCampThought,
  markNPCThoughtDisplayed,
  queueNPCThought,
  updateExpeditionThoughtTimers,
} from "../entities/npc-thought.js";
import {
  PLAYER_COMBATANT_INDEX,
  canAttackPlayer,
  canPlayerAttackNPC,
  canTargetPlayer,
  updatePlayerCombatMotion,
} from "../entities/player-combat-target.js";
import {
  PLAYER_BOLT_BLOCKED_NOTICE_SECONDS,
  createPlayerEquipment,
  findPlayerBoltHit,
  takePlayerWeapons,
  togglePlayerCrossbow,
  togglePlayerTorch,
} from "../entities/player-equipment.js";
import {
  createPlayerEquipmentVisuals,
  setPlayerArmPartsVisible,
} from "../render/player-equipment.js";
import {
  FACTION_EXPEDITION_POLICY,
  chooseFactionExpeditionRoute,
  countAliveFactionExpeditions,
  getInitialFactionExpeditionCount,
  getNextFactionExpeditionDelay,
} from "../entities/faction-expedition.js";
import { createEmbeddedAudioUrl } from "../audio/embedded-audio.js";
import { createWeaponSoundLimiter } from "../audio/weapon-sound-limiter.js";
import { canJumpFromGround } from "../entities/player-jump.js";
import { createTowerPlatformPlayerTest } from "../debug/tower-platform-player-test.js";
import { createOutlyingCastleJumpTest } from "../debug/outlying-castle-jump-test.js";
import { createOutlyingGarrisonMovementTest } from "../debug/outlying-garrison-movement-test.js";
import { createCastleExteriorAssaultTest } from "../debug/castle-exterior-assault-test.js";
import {
  castleBannerPatterns,
  createBanditBannerPreview,
  getLordCastleBannerPattern,
  getOutlyingFactionBannerPattern,
} from "../data/castle-banners.js";
import { createCastleBannerTexture } from "../render/castle-banner.js";
import { createChainmailTexture } from "../render/chainmail-texture.js";
import { createRainWeather } from "../render/rain-weather.js";
import {
  blocksRangedLineOfSight,
  bowArrowSpeed,
  calculateProjectileVelocity,
  crossbowBoltSpeed,
  projectileGravity,
  projectileMaxAge,
  segmentHitsSphere,
} from "./ballistics.js";
import {
  createNPCFactionPennantInstances,
  getNPCFactionPennantColor,
  getNPCFactionPennantWind,
  setNPCFactionPennantColor,
} from "../render/npc-faction-pennant.js";
import {
  getFactionArmyName,
  getFactionName as getRegisteredFactionName,
  getFactionRole as getRegisteredFactionRole,
  getOtherCastleAttackFactions,
} from "../data/factions.js";
import {
  constrainOutlyingCastleWallPoint,
  createOutlyingGarrisonPlan,
  getMissingOutlyingGarrisonSpawnIndices,
  isGarrisonInCombat,
  getOutlyingGarrisonRoute,
  getOutlyingFactionArmyLabel,
  isOutlyingGarrisonTarget,
  pickMissingOutlyingGarrisonSpawnIndex,
  getOutlyingCastleLocalPosition,
  getOutlyingCastleGarrisonSurface,
  getOutlyingGarrisonTarget,
  OUTLYING_GARRISON_WALL_COUNT,
  OUTLYING_GARRISON_TOTAL,
} from "../entities/outlying-castle-garrison.js";

await window.updateLoadingProgress(1, "遊戲程式載入完成");

const {
  mount,
  overlay,
  titleLordBanner,
  startButton,
  startConfirmationDialog,
  startConfirmationButton,
  unstickButton,
  titleScreenButton,
  settingsButton,
  settingsDialog,
  controlsButton,
  controlsDialog,
  controlsClose,
  settingsForm,
  settingsCancel,
  settingsError,
  coordinatesLabel,
  headingIndicator,
  headingLabel,
  fpsLabel,
  fpsState,
  fpsMeter,
  npcCountLabel,
  territoryPopulationLabel,
  playerHealthLabel,
  playerHealthBar,
  npcRosterLabel,
  outlyingGarrisonLabel,
  gatePrompt,
  gatePromptLabel,
  recruitmentPicker,
  recruitmentAvailable,
  recruitmentCount,
  recruitmentStatus,
  mapReturnButton,
  mapDragHint,
  mapPlayerMarker,
  mapCastleMarker,
  mapCastleBanner,
  mapCastleFaction,
  bannerPicker,
  bannerPatternGrid,
  bannerPickerClose,
  bannerPickerCancel,
  bannerSelectionLabel,
  toastElement,
  loading,
  thoughtCanvas,
  musicVolumeInput,
  effectsVolumeInput,
  viewDistanceInput,
  musicVolumeValue,
  effectsVolumeValue,
  viewDistanceValue,
} = createGameElements(document);
const toastController = createToastController(toastElement);
let crosshairNPCIndex = -1;
let castleBannerFocused = false;
let bannerPickerOpen = false;
let recruitmentPickerOpen = false;
const thoughtContext = thoughtCanvas.getContext("2d");
const {
  minimumNPCViewDistance,
  maximumNPCViewDistance,
  defaultNPCViewDistance,
  npcViewDistanceStorageKey,
  soldierCount,
  wallPatrolSoldierCount,
  citizenCount,
  artisanCount,
  chefCount,
  castleCitizenCount,
  villageCitizenCount,
  crowdNPCCount,
  banditCount,
  soldierMeleePopulationLimit,
  soldierRangedPopulationLimit,
  factionSpawning,
  armedNPCCount,
  totalNPCs,
  testNPCSpawnCapacity,
  npcMovementSpeedMultiplier,
  npcCollisionRadius,
  npcCollisionHeight,
  npcObstaclePadding,
  npcSeparationDistance,
  npcStuckDuration,
  npcStuckDisplacement,
  gateAttackColumnCount,
  gateAttackSlotSpacing,
  gateAttackRankSpacing,
  castleAttackColumnCount,
  castleAttackSlotSpacing,
  castleAttackRankSpacing,
  gateRockCapacity,
  gateRockDamage,
  gateRockCooldown,
  gateRockDefenderLimit,
  playerCollisionRadius,
  playerCollisionHeight,
  lordHeightScale,
  lordTorsoHeightScale,
  lordLimbLengthScale,
  npcDefaultDefense,
  wallRangedDayVisionRange,
  illuminatedVisibilityRange,
  npcNightVisionReduction,
  npcRangedHeightBonusPerMeter,
  soldierArmorDefense,
  shieldDefenseBonus,
  npcWeaponAttackBonus,
  npcSpearHeavyArmorBonus,
  npcRunAnimationSpeedMultiplier,
  npcAttackDuration,
  corpseLifetime,
  worldHalfExtent,
  worldSize,
  playerLimit,
  fortificationScale,
  gateScale,
  gateUnit,
  hillPlateauRadius,
  hillSlopeEndRadius,
  hillOuterDepth,
  fortificationFootprintScale,
  npcAreaScale,
  npcLimit,
  npcSpawnHalfExtent,
  banditSpawnMinDistance,
  banditSpawnMaxDistance,
  banditSpawnMinSeconds,
  banditSpawnMaxSeconds,
  gateMaxHealth,
  gateAnimationDamping,
  gateHitAnimationDuration,
  gateAlertDuration,
  gateRepairDuration,
  gateCloseDuration,
  castleMaxHealth,
} = runtimeTuning;
let maxNPCCount = totalNPCs + testNPCSpawnCapacity + 1;
let maxArmedNPCCount = armedNPCCount + testNPCSpawnCapacity + 1;
let gateHealth = gateMaxHealth;
let gateOpenAmount = 1;
let gateTargetOpenAmount = 1;
let gateDestroyed = false;
let gateCollapseProgress = 0;
let gateHitAnimationTimer = 0;
let gateHitSide = 1;
let pendingGateDamage = 0;
let pendingGateImpactX = 0;
const pendingOutlyingGateHits = new Map();
let gateAttackAlertTimer = 0;
let gateRockDefenderIndices = [];
let gateCloserIndex = -1;
let gateOpeningPending = false;
let refugeGateOpeningRequested = false;
let refugeGateOpeningServed = false;
let refugeGateManualClosure = false;
let refugeGateProtectionRemaining = 0;
let centralCastleHostileNearby = false;
let centralCastleThreatSeen = false;
let villageRaidActive = false;
let villageBanditAlertActive = false;
let centralGateBanditAttacking = false;
let centralGateAttackUntil = 0;
let villageRefugeWaitingAtGate = false;
let villageRefugeSightedIndex = -1;
let villageRefugeThreatScanElapsed = 0;
let artisanRepairIndex = -1;
let banditRaidEncountered = false;
let banditRaidCleared = false;
let gateRepairProgress = 0;
let gateRepairTaskId = 0;
let castleHealth = castleMaxHealth;
let castleOwner = "lord";
let castleHitAnimationTimer = 0;
let castleDefenseAlert = false;

let weaponAudioContext = null;
let playerHitAudio = null;
let guardAlertAudio = null;
let weaponNoiseBuffer = null;
let weaponAudioUnavailableWarned = false;
const weaponSoundLimiter = createWeaponSoundLimiter();
let backgroundMusic = null;
let backgroundMusicIndex = -1;
let backgroundMusicLoadPromise = null;
let backgroundMusicObjectUrl = null;
let musicVolume = 0.5;
let effectsVolume = 0.5;
const musicVolumeStorageKey = storageKeys.musicVolume;
const effectsVolumeStorageKey = storageKeys.effectsVolume;
const weaponEffectsGain = 3.3;
let npcViewDistance = defaultNPCViewDistance;
const backgroundMusicTrackLoaders = [
  () => import("../../assets/music/music-track-1.js"),
  () => import("../../assets/music/music-track-2.js"),
];

function loadNPCViewDistance() {
  return loadClampedNumber(
    localStorage,
    npcViewDistanceStorageKey,
    minimumNPCViewDistance,
    maximumNPCViewDistance,
    defaultNPCViewDistance,
  );
}

function retargetExpeditionCrossingCentral(npc) {
  if (
    Number.isInteger(npc.banditCampId) ||
    !npc.factionExpedition ||
    !npc.factionDeparted ||
    npc.targetCastleId === "central" ||
    getNPCFaction(npc) === castleOwner
  ) return false;
  const approachExtent = wallEdge + 48;
  if (
    Math.abs(npc.x) > approachExtent ||
    Math.abs(npc.z) > approachExtent
  ) return false;
  npc.targetCastleId = "central";
  npc.enteredCity = false;
  npc.combatMode = "attack-castle";
  npc.aiState = "approach";
  npc.goalX = 0;
  npc.goalZ = gateZ - 4;
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
  npc.factionAttackReadyAt = elapsed;
  return true;
}

function assignPostCombatCentralSiege(npc) {
  npc.centralPostCombatPending = false;
  npc.centralPostCombatOrder = true;
  if (npc.targetCastleId === "central" && !npc.occupationGarrison) return;
  const wasOutlyingGarrison = Boolean(npc.homeCastleId);
  npc.targetCastleId = "central";
  npc.homeCastleId = null;
  npc.garrisonLevel = null;
  npc.occupationGarrison = false;
  npc.defender = false;
  npc.enteredCity = isPhysicallyInsideCity(npc);
  if (npc.factionExpedition) npc.factionDeparted = true;
  npc.expeditionSourceBypassComplete = true;
  npc.factionAttackReadyAt = elapsed;
  npc.gateAttackSlot = findAvailableGateAttackSlot(npc, "central");
  npc.combatMode = "attack-castle";
  npc.combatActive = false;
  npc.targetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.retaliationTargetIndex = -1;
  npc.retaliationTimer = 0;
  npc.aiState = npc.enteredCity ? "assault" : "approach";
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
  if (wasOutlyingGarrison) updateNPCPopulationLabels();
}

function tryAssignPostCombatCentralSiege(npc) {
  if (Number.isInteger(npc.banditCampId)) return;
  if (npc.aiState === "engage") npc.centralPostCombatPending = true;
  if (!npc.centralPostCombatPending) return;
  const currentTarget = npc.targetIndex >= 0
    ? npcCrowd[npc.targetIndex]
    : null;
  if (
    (currentTarget?.alive && canNPCFightTarget(npc, currentTarget)) ||
    findVisibleArmedEnemy(
      npc,
      npc.weaponType >= 2
        ? getNPCRangedVisionRange(npc)
        : 28 * getNPCVisionRangeMultiplier(),
    )
  ) return;
  if (shouldStartCentralSiegeAfterCombat(
    npc,
    getNPCFaction(npc),
    castleOwner,
    wallEdge,
    getTerrainHeight(npc.x, npc.z),
  )) {
    assignPostCombatCentralSiege(npc);
  } else {
    npc.centralPostCombatPending = false;
  }
}

function saveNPCViewDistance(distance) {
  return saveNumber(localStorage, npcViewDistanceStorageKey, distance);
}

function updateNPCViewDistanceControl(distance) {
  npcViewDistance = THREE.MathUtils.clamp(
    distance,
    minimumNPCViewDistance,
    maximumNPCViewDistance,
  );
  viewDistanceInput.value = String(npcViewDistance);
  viewDistanceValue.value = `${Math.round(npcViewDistance)} m`;
}

function updateMusicVolumeControl(volume) {
  musicVolume = THREE.MathUtils.clamp(volume, 0, 1);
  const percentage = Math.round(musicVolume * 100);
  musicVolumeInput.value = String(percentage);
  musicVolumeValue.value = `${percentage}%`;
  if (backgroundMusic) backgroundMusic.volume = musicVolume;
}

function updateEffectsVolumeControl(volume) {
  effectsVolume = THREE.MathUtils.clamp(volume, 0, 1);
  const percentage = Math.round(effectsVolume * 100);
  effectsVolumeInput.value = String(percentage);
  effectsVolumeValue.value = `${percentage}%`;
  rainWeather?.setVolume(effectsVolume);
}

async function playNextBackgroundTrack() {
  if (gameStarted || backgroundMusicLoadPromise) return;
  const previousIndex = backgroundMusicIndex;
  if (backgroundMusicTrackLoaders.length > 1) {
    do {
      backgroundMusicIndex = Math.floor(Math.random() * backgroundMusicTrackLoaders.length);
    } while (backgroundMusicIndex === previousIndex);
  } else {
    backgroundMusicIndex = 0;
  }
  backgroundMusicLoadPromise = backgroundMusicTrackLoaders[backgroundMusicIndex]();
  try {
    const { default: track } = await backgroundMusicLoadPromise;
    if (gameStarted) return;
    const nextUrl = createEmbeddedAudioUrl(track);
    if (backgroundMusicObjectUrl) URL.revokeObjectURL(backgroundMusicObjectUrl);
    backgroundMusicObjectUrl = nextUrl;
    backgroundMusic.src = nextUrl;
    backgroundMusic.volume = musicVolume;
    backgroundMusic.play().catch((error) => {
      if (error.name !== "NotAllowedError") {
        console.warn("Title music could not start.", error);
      }
    });
  } catch (error) {
    console.error("Unable to load embedded title music.", error);
  } finally {
    backgroundMusicLoadPromise = null;
  }
}

function canOutlyingGateSideWallArcherEngage(archer, target) {
  if (
    !isOutlyingWallGarrison(archer) ||
    !target?.alive ||
    !target.isPlayer
  ) return false;
  const castle = outlyingCastlesById.get(archer.homeCastleId);
  if (
    !castle ||
    castle.gateDestroyed ||
    castle.gateOpenAmount >= 0.95 ||
    getNPCFaction(target) === castle.faction
  ) return false;
  const archerLocal = getOutlyingCastleLocalPosition(
    castle,
    archer.x,
    archer.z,
  );
  const targetLocal = getOutlyingCastleLocalPosition(
    castle,
    target.x,
    target.z,
  );
  return (
    Math.abs(archerLocal.x) <= 18.5 &&
    Math.abs(archerLocal.z + castle.wallHalfExtent) <= 4 &&
    Math.abs(targetLocal.x) <= 14 &&
    targetLocal.z <= -castle.wallHalfExtent + 1 &&
    targetLocal.z >= -castle.wallHalfExtent - 16
  );
}

function findVisibleOutlyingWallTarget(npc, range) {
  return npc.homeCastleId
    ? findVisibleArmedEnemy(npc, range, npc.homeCastleId)
    : null;
}

function isValidOutlyingWallTarget(castle, target) {
  return Boolean(
    castle &&
    (
      isOutlyingGarrisonTarget(castle.id, target) ||
      isOutlyingWallExteriorRangedTarget(castle, target)
    )
  );
}

function isOutlyingWallExteriorRangedTarget(castle, target) {
  return Boolean(
    castle &&
    target?.alive &&
    !target.isPlayer &&
    target.weaponType >= 2 &&
    target.faction !== "civilian" &&
    !isPhysicallyInsideOutlyingCastle(castle, target)
  );
}

function startTitleMusic() {
  if (!backgroundMusic) {
    backgroundMusic = new Audio();
    backgroundMusic.preload = "auto";
    backgroundMusic.volume = musicVolume;
    backgroundMusic.addEventListener("ended", playNextBackgroundTrack);
  }

  if (gameStarted) return;
  if (backgroundMusic.src) {
    backgroundMusic.play().catch((error) => {
      if (error.name !== "NotAllowedError") {
        console.warn("Title music could not resume.", error);
      }
    });
  } else {
    playNextBackgroundTrack();
  }
}

const scheduledWeaponSounds = [];

function scheduleWeaponSound(
  weaponType,
  event,
  sourcePosition,
  throttleCrowd,
  delayMs,
) {
  scheduledWeaponSounds.push({
    dueAt: performance.now() + delayMs,
    weaponType,
    event,
    sourcePosition,
    throttleCrowd,
  });
  if (scheduledWeaponSounds.length > 64) {
    scheduledWeaponSounds.splice(0, scheduledWeaponSounds.length - 64);
  }
}

function updateScheduledWeaponSounds() {
  const now = performance.now();
  let pendingIndex = 0;
  while (pendingIndex < scheduledWeaponSounds.length) {
    const sound = scheduledWeaponSounds[pendingIndex];
    if (sound.dueAt > now) {
      pendingIndex += 1;
      continue;
    }
    scheduledWeaponSounds.splice(pendingIndex, 1);
    playWeaponSound(
      sound.weaponType,
      sound.event,
      sound.sourcePosition,
      sound.throttleCrowd,
    );
  }
}

function initializeWeaponAudio() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) {
    if (!weaponAudioUnavailableWarned) {
      console.warn("Web Audio API is unavailable; weapon sounds are disabled.");
      weaponAudioUnavailableWarned = true;
    }
    return;
  }

  if (!weaponAudioContext) {
    weaponAudioContext = new AudioContextConstructor();
    playerHitAudio = createPlayerHitAudio(weaponAudioContext);
    guardAlertAudio = createGuardAlertAudio(weaponAudioContext);
    weaponNoiseBuffer = weaponAudioContext.createBuffer(
      1,
      Math.ceil(weaponAudioContext.sampleRate * 0.5),
      weaponAudioContext.sampleRate,
    );
    const noiseSamples = weaponNoiseBuffer.getChannelData(0);
    for (let index = 0; index < noiseSamples.length; index += 1) {
      noiseSamples[index] = Math.random() * 2 - 1;
    }
  }

  if (weaponAudioContext.state === "suspended") {
    weaponAudioContext.resume().catch((error) => {
      console.error("Unable to resume weapon audio.", error);
    });
  }
}

const audioListenerDirection = new THREE.Vector3();
const audioListenerUp = new THREE.Vector3();

function updateWeaponAudioListener() {
  const listener = weaponAudioContext.listener;
  camera.updateMatrixWorld(true);
  const direction = camera.getWorldDirection(audioListenerDirection);
  const up = audioListenerUp.set(0, 1, 0).transformDirection(camera.matrixWorld);
  if (
    listener.positionX &&
    listener.positionY &&
    listener.positionZ &&
    listener.forwardX &&
    listener.forwardY &&
    listener.forwardZ &&
    listener.upX &&
    listener.upY &&
    listener.upZ
  ) {
    const now = weaponAudioContext.currentTime;
    listener.positionX.setValueAtTime(camera.position.x, now);
    listener.positionY.setValueAtTime(camera.position.y, now);
    listener.positionZ.setValueAtTime(camera.position.z, now);
    listener.forwardX.setValueAtTime(direction.x, now);
    listener.forwardY.setValueAtTime(direction.y, now);
    listener.forwardZ.setValueAtTime(direction.z, now);
    listener.upX.setValueAtTime(up.x, now);
    listener.upY.setValueAtTime(up.y, now);
    listener.upZ.setValueAtTime(up.z, now);
  } else {
    listener.setPosition(camera.position.x, camera.position.y, camera.position.z);
    listener.setOrientation(direction.x, direction.y, direction.z, up.x, up.y, up.z);
  }
}

function createWeaponAudioOutput(context, sourcePosition) {
  updateWeaponAudioListener();
  const panner = context.createPanner();
  const delay = context.createDelay(1);
  const sourceX = sourcePosition?.x ?? camera.position.x;
  const sourceY = sourcePosition
    ? (sourcePosition.groundY ?? sourcePosition.y ?? camera.position.y) + 1.05
    : camera.position.y;
  const sourceZ = sourcePosition?.z ?? camera.position.z;
  const sourceDistance = Math.hypot(
    sourceX - camera.position.x,
    sourceY - camera.position.y,
    sourceZ - camera.position.z,
  );

  panner.panningModel = "HRTF";
  panner.distanceModel = "inverse";
  panner.refDistance = 3;
  panner.maxDistance = npcViewDistance;
  panner.rolloffFactor = 1.25;
  if (panner.positionX) {
    const now = context.currentTime;
    panner.positionX.setValueAtTime(sourceX, now);
    panner.positionY.setValueAtTime(sourceY, now);
    panner.positionZ.setValueAtTime(sourceZ, now);
  } else {
    panner.setPosition(sourceX, sourceY, sourceZ);
  }
  delay.delayTime.value = Math.min(sourceDistance / 343, 0.9);
  delay.connect(panner);
  panner.connect(context.destination);

  return {
    input: delay,
    dispose: () => {
      delay.disconnect();
      panner.disconnect();
    },
  };

}

function playWeaponTone(context, now, output, type, startFrequency, endFrequency, duration, volume) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(startFrequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(
    Math.max(0.0001, volume * effectsVolume * weaponEffectsGain),
    now + 0.006,
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  oscillator.connect(gain);
  gain.connect(output);
  oscillator.start(now);
  oscillator.stop(now + duration);
  oscillator.addEventListener("ended", () => {
    oscillator.disconnect();
    gain.disconnect();
  }, { once: true });
}

function playWeaponNoise(context, now, output, duration, volume, filterType, cutoff) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = weaponNoiseBuffer;
  filter.type = filterType;
  filter.frequency.setValueAtTime(cutoff, now);
  gain.gain.setValueAtTime(Math.max(0.0001, volume * effectsVolume * weaponEffectsGain), now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(output);
  source.start(now);
  source.stop(now + duration);
  source.addEventListener("ended", () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  }, { once: true });
}

function playSwordSwingLayer(
  context,
  now,
  output,
  duration,
  volume,
  startCutoff,
  endCutoff,
  filterType,
) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = weaponNoiseBuffer;
  filter.type = filterType;
  filter.Q.setValueAtTime(1.8, now);
  filter.frequency.setValueAtTime(startCutoff, now);
  filter.frequency.exponentialRampToValueAtTime(endCutoff, now + duration);
  const peakVolume = Math.max(0.0001, volume * effectsVolume * weaponEffectsGain);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakVolume, now + duration * 0.22);
  gain.gain.exponentialRampToValueAtTime(peakVolume * 0.55, now + duration * 0.58);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(output);
  source.start(now);
  source.stop(now + duration);
  source.addEventListener("ended", () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  }, { once: true });
}

function playWeaponSound(
  weaponType,
  event,
  sourcePosition = null,
  throttleCrowd = false,
) {
  if (effectsVolume <= 0) return;
  const context = weaponAudioContext;
  if (!context || context.state !== "running") return;
  if (sourcePosition) {
    const sourceX = sourcePosition.x;
    const sourceY = (sourcePosition.groundY ?? sourcePosition.y ?? camera.position.y) + 1.05;
    const sourceZ = sourcePosition.z;
    const sourceDistanceSquared =
      (sourceX - camera.position.x) ** 2 +
      (sourceY - camera.position.y) ** 2 +
      (sourceZ - camera.position.z) ** 2;
    if (sourceDistanceSquared > npcViewDistance * npcViewDistance) return;
  }

  let releaseSound = () => {};
  if (throttleCrowd) {
    releaseSound = weaponSoundLimiter.tryAcquire(
      weaponType,
      event,
      sourcePosition,
    );
    if (!releaseSound) return;
  }

  const now = context.currentTime;
  const audioOutput = createWeaponAudioOutput(context, sourcePosition);
  let duration = 0.2;
  if (event === "swing" && weaponType === 0) {
    duration = 0.32;
    playSwordSwingLayer(
      context,
      now,
      audioOutput.input,
      0.32,
      0.12,
      520,
      5600,
      "bandpass",
    );
    playSwordSwingLayer(
      context,
      now + 0.018,
      audioOutput.input,
      0.2,
      0.055,
      2800,
      8200,
      "highpass",
    );
    playSwordSwingLayer(
      context,
      now + 0.035,
      audioOutput.input,
      0.17,
      0.038,
      260,
      980,
      "lowpass",
    );
  } else if (event === "fire") {
    if (weaponType === 2) {
      duration = 0.12;
      playWeaponNoise(context, now, audioOutput.input, 0.1, 0.075, "bandpass", 1500);
      playWeaponTone(context, now, audioOutput.input, "triangle", 145, 75, 0.12, 0.065);
    } else {
      duration = 0.16;
      playWeaponNoise(context, now, audioOutput.input, 0.08, 0.045, "highpass", 1300);
      playWeaponTone(context, now, audioOutput.input, "triangle", 520, 260, 0.16, 0.04);
    }
  } else {
    if (weaponType === 1) {
      duration = 0.18;
      playWeaponNoise(context, now, audioOutput.input, 0.12, 0.09, "lowpass", 700);
      playWeaponTone(context, now, audioOutput.input, "sine", 150, 65, 0.18, 0.085);
    } else {
      duration = 0.13;
      playWeaponNoise(context, now, audioOutput.input, 0.1, 0.055, "highpass", 900);
      playWeaponTone(context, now, audioOutput.input, "triangle", 1050, 360, 0.13, 0.065);
    }
  }
  window.setTimeout(() => {
    audioOutput.dispose();
    releaseSound();
  }, (duration + 1) * 1000);
}

function playStoneImpactSound(sourcePosition) {
  if (effectsVolume <= 0) return;
  const context = weaponAudioContext;
  if (!context || context.state !== "running") return;
  const sourceDistanceSquared =
    (sourcePosition.x - camera.position.x) ** 2 +
    (sourcePosition.groundY + 1.05 - camera.position.y) ** 2 +
    (sourcePosition.z - camera.position.z) ** 2;
  if (sourceDistanceSquared > npcViewDistance * npcViewDistance) return;
  const releaseSound = weaponSoundLimiter.tryAcquire(
    "stone",
    "impact",
    sourcePosition,
  );
  if (!releaseSound) return;

  const now = context.currentTime;
  const audioOutput = createWeaponAudioOutput(context, sourcePosition);
  const duration = 0.28;
  playWeaponNoise(context, now, audioOutput.input, 0.22, 0.15, "lowpass", 520);
  playWeaponNoise(context, now, audioOutput.input, 0.1, 0.07, "bandpass", 1350);
  playWeaponTone(context, now, audioOutput.input, "sine", 125, 45, duration, 0.16);
  window.setTimeout(() => {
    audioOutput.dispose();
    releaseSound();
  }, (duration + 1) * 1000);
}

const scene = new THREE.Scene();
scene.background = new THREE.Color("#b5c8bb");
const worldFog = new THREE.Fog("#b5c8bb", 150, 820);
scene.fog = worldFog;

const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 1100);
camera.position.set(0, 1.95, 0);
camera.rotation.order = "YXZ";

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
let renderPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(renderPixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = true;
renderer.shadowMap.needsUpdate = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
mount.appendChild(renderer.domElement);

function resizeThoughtCanvas() {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  thoughtCanvas.width = Math.round(window.innerWidth * pixelRatio);
  thoughtCanvas.height = Math.round(window.innerHeight * pixelRatio);
  thoughtContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

resizeThoughtCanvas();
await window.updateLoadingProgress(2, "正在建立天空與光照");

const hemisphereLight = new THREE.HemisphereLight("#e3f2e7", "#807d64", 2.1);
scene.add(hemisphereLight);
const sunlight = new THREE.DirectionalLight("#fff1d2", 3.2);
sunlight.position.set(-18, 30, 13);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(1024, 1024);
sunlight.shadow.camera.left = -38;
sunlight.shadow.camera.right = 38;
sunlight.shadow.camera.top = 38;
sunlight.shadow.camera.bottom = -38;
sunlight.shadow.normalBias = 0.04;
scene.add(sunlight);
scene.add(sunlight.target);

const moonlight = new THREE.DirectionalLight("#9fc4ff", 0);
moonlight.position.set(18, 30, -13);
moonlight.shadow.mapSize.set(1024, 1024);
moonlight.shadow.camera.left = -38;
moonlight.shadow.camera.right = 38;
moonlight.shadow.camera.top = 38;
moonlight.shadow.camera.bottom = -38;
moonlight.shadow.normalBias = 0.06;
scene.add(moonlight);
scene.add(moonlight.target);

const dayNightPhaseDurationSeconds = dayNight.phaseDurationSeconds;
const dayNightCycleDurationSeconds = dayNightPhaseDurationSeconds * 2;
const initialDayNightPhase = dayNight.initialPhase;
const defaultWeatherType = weather.defaultType;
const skyAnchor = new THREE.Group();
scene.add(skyAnchor);

const sunMaterial = new THREE.MeshBasicMaterial({
  color: "#fff0ae",
  fog: false,
  toneMapped: false,
});
const sun = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), sunMaterial);
const sunHaloMaterial = new THREE.MeshBasicMaterial({
  color: "#ffd98a",
  transparent: true,
  opacity: 0.2,
  depthWrite: false,
  fog: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
});
const sunHalo = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 16), sunHaloMaterial);
sun.add(sunHalo);
skyAnchor.add(sun);

const moon = new THREE.Mesh(
  new THREE.SphereGeometry(14, 24, 16),
  new THREE.MeshBasicMaterial({
    color: "#dce8f5",
    fog: false,
    toneMapped: false,
  }),
);
skyAnchor.add(moon);

const starPositions = [];
let starSeed = 1847;
function nextStarValue() {
  starSeed = (starSeed * 1664525 + 1013904223) % 4294967296;
  return starSeed / 4294967296;
}
for (let index = 0; index < 520; index += 1) {
  const azimuth = nextStarValue() * Math.PI * 2;
  const elevation = 0.08 + Math.sqrt(nextStarValue()) * 1.42;
  const radius = 680;
  starPositions.push(
    Math.cos(azimuth) * Math.cos(elevation) * radius,
    Math.sin(elevation) * radius,
    Math.sin(azimuth) * Math.cos(elevation) * radius,
  );
}
const starGeometry = new THREE.BufferGeometry();
starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
const starMaterial = new THREE.PointsMaterial({
  color: "#dce9ff",
  size: 2,
  sizeAttenuation: false,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  fog: false,
  toneMapped: false,
});
const stars = new THREE.Points(starGeometry, starMaterial);
skyAnchor.add(stars);

const cloudMaterial = new THREE.MeshBasicMaterial({
  color: "#f2f5ef",
  transparent: true,
  opacity: 0.52,
  depthWrite: false,
  fog: false,
  toneMapped: false,
});
const clouds = [];
const cloudSphereGeometry = new THREE.SphereGeometry(1, 9, 6);
for (let index = 0; index < 22; index += 1) {
  const cloud = new THREE.Group();
  const cloudScale = 11 + nextStarValue() * 12;
  for (let puffIndex = 0; puffIndex < 5; puffIndex += 1) {
    const puff = new THREE.Mesh(cloudSphereGeometry, cloudMaterial);
    puff.position.set((puffIndex - 2) * cloudScale * 0.78, nextStarValue() * 4, (nextStarValue() - 0.5) * 8);
    puff.scale.set(
      cloudScale * (0.85 + nextStarValue() * 0.55),
      cloudScale * (0.28 + nextStarValue() * 0.2),
      cloudScale * (0.48 + nextStarValue() * 0.42),
    );
    cloud.add(puff);
  }
  clouds.push({
    object: cloud,
    angle: nextStarValue() * Math.PI * 2,
    radius: 260 + nextStarValue() * 230,
    height: 80 + nextStarValue() * 95,
    speed: (0.0008 + nextStarValue() * 0.0009) * (nextStarValue() < 0.5 ? -1 : 1),
  });
  skyAnchor.add(cloud);
}

const skyDayColor = new THREE.Color("#86bdd0");
const skyTwilightColor = new THREE.Color("#d98c70");
const skyNightColor = new THREE.Color("#071426");
const rainSkyDayColor = new THREE.Color("#526a70");
const rainSkyNightColor = new THREE.Color("#182632");
const rainFogDayColor = new THREE.Color("#667b7c");
const rainFogNightColor = new THREE.Color("#162432");
const fogDayColor = new THREE.Color("#b5c8bb");
const fogTwilightColor = new THREE.Color("#aa8273");
const fogNightColor = new THREE.Color("#091426");
const hemisphereDayColor = new THREE.Color("#e3f2e7");
const hemisphereNightColor = new THREE.Color("#7190ba");
const groundDayColor = new THREE.Color("#807d64");
const groundNightColor = new THREE.Color("#101a2c");
const cloudDayColor = new THREE.Color("#f2f5ef");
const cloudNightColor = new THREE.Color("#66758b");
const skyColor = new THREE.Color();
const fogColor = new THREE.Color();
const celestialDirection = new THREE.Vector3();
let nightStrength = 0;

function getNPCFaction(npc) {
  const faction =
    npc.faction ??
    (npc.role === "soldier" ? "lord" : npc.role === "bandit" ? "bandit" : "civilian");
  return faction === "bandit" || (npc.role === "bandit" && !npc.faction)
    ? "bandit"
    : faction;
}

function isNPCEnemyOfCastle(npc) {
  const faction = getNPCFaction(npc);
  return faction !== "civilian" && faction !== castleOwner;
}

function isArmedNPC(npc) {
  return Boolean(
    npc?.alive &&
    ["soldier", "bandit"].includes(npc.role) &&
    npc.weaponType >= 0
  );
}

function areArmedEnemies(attacker, target) {
  return (
    isArmedNPC(attacker) &&
    (target?.isPlayer
      ? canTargetPlayer(attacker, getNPCFaction(attacker), target)
      : isArmedNPC(target) || isBanditCitizenTarget(attacker, target)) &&
    areOpposingFactions(attacker, target)
  );
}

function isCastleAttacker(npc) {
  return (
    npc.targetCastleId === "central" &&
    getNPCFaction(npc) !== "civilian" &&
    getNPCFaction(npc) !== castleOwner
  );
}

function isFactionExpeditionAttackingCentral(npc) {
  return Boolean(
    npc?.factionExpedition &&
    npc.factionDeparted &&
    npc.targetCastleId === "central" &&
    getNPCFaction(npc) !== castleOwner
  );
}

function updateCentralFactionExpeditionAssault(npc, delta) {
  if (
    !isFactionExpeditionAttackingCentral(npc) ||
    elapsed < npc.factionAttackReadyAt
  ) return false;
  if (
    npc.enteredCity &&
    !isPhysicallyInsideCity(npc) &&
    Math.abs(npc.z - gateFaceZ) > 7
  ) {
    npc.enteredCity = false;
    npc.aiState = "approach";
    npc.targetIndex = -1;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
  npc.combatMode = "attack-castle";
  npc.occupationGarrison = false;
  npc.defender = false;
  npc.aiState = npc.enteredCity ? "assault" : "approach";
  const centralGateActuallyClosed =
    !gateDestroyed &&
    (
      gateOpenAmount <= 0.5 ||
      gateTargetOpenAmount <= 0.5
    );
  if (
    !npc.enteredCity &&
    centralGateActuallyClosed &&
    isInCentralGateApproachArea(npc) &&
    (
      npc.targetIndex < 0 ||
      !npcCrowd[npc.targetIndex]?.alive
    )
  ) {
    npc.attackingClosedGate = true;
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    attackClosedGate(npc, delta);
    return true;
  }
  if (!npc.enteredCity && npc.targetIndex >= 0) {
    const retainedTarget = npcCrowd[npc.targetIndex];
    if (
      retainedTarget &&
      isInsideCity(retainedTarget) &&
      !isOnWall(retainedTarget)
    ) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.navPath.length = 0;
    }
  }
  const visibleEnemy = findVisibleArmedEnemy(npc);
  const exteriorEnemy =
    visibleEnemy &&
    (
      npc.enteredCity ||
      !isInsideCity(visibleEnemy) ||
      isOnWall(visibleEnemy)
    )
      ? visibleEnemy
      : null;
  if (exteriorEnemy && areOpposingFactions(npc, exteriorEnemy)) {
    if (
      npc.primaryWeaponType >= 2 &&
      npc.weaponType === 0 &&
      Math.hypot(
        visibleEnemy.x - npc.x,
        visibleEnemy.z - npc.z,
      ) >= 4.2
    ) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = npc.primaryWeaponType;
      npc.pendingSidearm = false;
      npc.rangedDrawTimer = 0;
      npc.attackTimer = 0;
      npc.attackResolved = true;
    }
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    npc.targetIndex = exteriorEnemy.index;
    npc.attackingClosedGate = false;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    engageNPC(npc, exteriorEnemy, delta);
    return true;
  }
  if (npc.targetIndex >= 0) {
    const retainedTarget = npcCrowd[npc.targetIndex];
    if (
      !retainedTarget?.alive ||
      !canNPCFightTarget(npc, retainedTarget)
    ) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
    }
  }
  if (npc.enteredCity || isPhysicallyInsideCity(npc)) {
    npc.enteredCity = true;
    if (npc.targetCastleId === "central") {
      const hallTarget = getBanditHallTarget(npc);
      const hallDistance = Math.hypot(
        hallTarget.x - npc.x,
        hallTarget.z - npc.z,
      );
      npc.combatMode = "attack-castle";
      npc.aiState = "assault";
      if (hallDistance <= 1.25) {
        attackCastle(npc, delta);
      } else {
        moveNPCTo(npc, hallTarget.x, hallTarget.z, delta, 0.45);
      }
      return true;
    }
    return false;
  }
  if (gateDestroyed) {
    npc.attackingClosedGate = false;
    npc.combatMode = "attack-castle";
    npc.targetIndex = -1;
    const approachTarget = getCentralGateApproachTarget(
      npc,
      centralGateEntryTarget,
    );
    npc.goalX = approachTarget.x;
    npc.goalZ = approachTarget.z;
    moveNPCTo(
      npc,
      approachTarget.x,
      approachTarget.z,
      delta,
      0.45,
      true,
    );
    return true;
  }
  if (
    !gateDestroyed &&
    (
      gateOpenAmount <= 0.5 ||
      gateTargetOpenAmount <= 0.5
    )
  ) {
    npc.attackingClosedGate = true;
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    if (isCombatantAttackingGate(npc)) {
      attackClosedGate(npc, delta);
      return true;
    }
    const gateApproach = getGateAttackPosition(npc);
    const resumeTarget = getCentralGateResumePosition(npc, gateApproach);
    moveNPCTo(
      npc,
      resumeTarget.x,
      resumeTarget.z,
      delta,
      0.6,
      true,
    );
    return true;
  }
  npc.attackingClosedGate = false;
  const approachTarget = getCentralGateApproachTarget(npc, centralGateEntryTarget);
  moveNPCTo(npc, approachTarget.x, approachTarget.z, delta, 0.45, true);
  if (isPhysicallyInsideCity(npc)) {
    npc.enteredCity = true;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
  return true;
}

function isDepartingCentralExpedition(npc) {
  return Boolean(
    npc?.factionExpedition &&
    npc.sourceCastleId === "central" &&
    !npc.factionDeparted &&
    getNPCFaction(npc) === castleOwner
  );
}

function isCastleDefender(npc) {
  if (npc.playerRecruited || npc.homeCastleId || npc.targetCastleId || Number.isInteger(npc.banditCampId)) return false;
  const faction = getNPCFaction(npc);
  return faction !== "civilian" && faction === castleOwner;
}

function getOpposingCombatants(npc) {
  return opposingCombatantsByFaction.get(getNPCFaction(npc)) ?? [];
}

function usesSoldierBehavior(npc) {
  return (
    Boolean(npc.homeCastleId) ||
    isCastleDefender(npc)
  ) &&
    (npc.role === "soldier" || npc.role === "bandit");
}

function updateDayNight(nowSeconds, rainActive) {
  const phase = initialDayNightPhase + (nowSeconds / dayNightCycleDurationSeconds);
  const normalizedPhase = phase - Math.floor(phase);
  const orbit = normalizedPhase * Math.PI * 2;
  const sunHeight = Math.sin(orbit);
  const moonHeight = -sunHeight;
  const daylight = smoothRange(sunHeight, -0.12, 0.18);
  const moonlightStrength = smoothRange(moonHeight, -0.08, 0.22);
  nightStrength = moonlightStrength;
  const twilight = Math.pow(Math.max(0, 1 - Math.abs(sunHeight) / 0.32), 2) *
    (sunHeight > -0.3 ? 1 : 0.45);

  sun.position.set(
    Math.cos(orbit) * 520,
    sunHeight * 470,
    -Math.sin(orbit * 0.5) * 100 - 150,
  );
  moon.position.copy(sun.position).multiplyScalar(-1);
  sun.visible = !godMapViewActive && sunHeight > -0.08;
  moon.visible = !godMapViewActive && moonHeight > -0.08;
  sunHaloMaterial.opacity = 0.12 + twilight * 0.18;
  starMaterial.opacity = moonlightStrength * 0.82;
  stars.visible = !godMapViewActive;

  skyColor.copy(skyNightColor).lerp(skyDayColor, daylight).lerp(skyTwilightColor, twilight * 0.72);
  fogColor.copy(fogNightColor).lerp(fogDayColor, daylight).lerp(fogTwilightColor, twilight * 0.55);
  if (rainActive) {
    skyColor.lerp(
      rainSkyNightColor.clone().lerp(rainSkyDayColor, daylight),
      0.72,
    );
    fogColor.lerp(
      rainFogNightColor.clone().lerp(rainFogDayColor, daylight),
      0.68,
    );
    worldFog.near = godMapViewActive ? 150 : 88;
    worldFog.far = godMapViewActive ? 820 : 510;
  } else {
    worldFog.near = 150;
    worldFog.far = 820;
  }
  scene.background.copy(skyColor);
  worldFog.color.copy(fogColor);

  hemisphereLight.color.copy(hemisphereNightColor).lerp(hemisphereDayColor, daylight);
  hemisphereLight.groundColor.copy(groundNightColor).lerp(groundDayColor, daylight);
  hemisphereLight.intensity = 0.55 + daylight * 1.86;
  sunlight.intensity = daylight * 3.2 + twilight * 0.25;
  sunlight.color.set(daylight > 0.48 ? "#fff1d2" : "#ffb37a");
  moonlight.intensity = moonlightStrength * 0.95;
  if (rainActive) {
    sun.visible = false;
    sunHalo.visible = false;
    hemisphereLight.intensity *= 0.78;
    hemisphereLight.color.lerp(new THREE.Color("#b9c8c5"), 0.32);
    sunlight.intensity *= 0.3;
    moonlight.intensity *= 0.3;
  } else {
    sunHalo.visible = true;
  }
  if (godMapViewActive) {
    hemisphereLight.color.copy(hemisphereDayColor);
    hemisphereLight.groundColor.set("#6f776a");
    hemisphereLight.intensity = 2.25;
    sunlight.intensity = 1.55;
    sunlight.color.set("#fff5dc");
    moonlight.intensity = 0.65;
    moonlight.color.set("#dce9ff");
  }

  celestialDirection.set(Math.cos(orbit), sunHeight, -0.65).normalize();
  sunlight.position.copy(player.position).addScaledVector(celestialDirection, 95);
  sunlight.target.position.copy(player.position);
  celestialDirection.multiplyScalar(-1);
  moonlight.position.copy(player.position).addScaledVector(celestialDirection, 95);
  moonlight.target.position.copy(player.position);
  const useMoonlightShadow =
    moonlightStrength > 0.65 &&
    moonlight.intensity >= sunlight.intensity;
  moonlight.castShadow = useMoonlightShadow;
  sunlight.castShadow =
    sunlight.intensity > 0.001 &&
    !useMoonlightShadow;

  cloudMaterial.color.copy(cloudNightColor).lerp(cloudDayColor, daylight);
  cloudMaterial.opacity = 0.25 + daylight * 0.27;
  if (rainActive) {
    cloudMaterial.color.lerp(new THREE.Color("#43565d"), 0.58);
    cloudMaterial.opacity = 0.72;
  }
  for (const cloud of clouds) {
    cloud.object.visible = !godMapViewActive;
    const angle = cloud.angle + nowSeconds * cloud.speed;
    cloud.object.position.set(
      Math.cos(angle) * cloud.radius,
      cloud.height,
      Math.sin(angle) * cloud.radius,
    );
  }

  renderer.toneMappingExposure = godMapViewActive
    ? 0.92
    : (0.72 + daylight * 0.36) * (rainActive ? 0.88 : 1);
  const torchIgnition = smoothRange(nightStrength, 0.08, 0.72);
  torchLights.forEach((torch, index) => {
    const flicker =
      0.92 +
      Math.sin(nowSeconds * 15 + index * 1.37) * 0.08 +
      Math.sin(nowSeconds * 23 + index * 0.71) * 0.04;
    torch.intensity = (4.5 + nightStrength * 10) * flicker * torchIgnition;
  });
  centralTowerLadderTorches.lightPool.update(nowSeconds, nightStrength, torchIgnition);
  arrowProjectileShaftMaterial.emissiveIntensity =
    0.42 + nightStrength * 1.25;
  arrowProjectileTipMaterial.emissiveIntensity =
    0.32 + nightStrength * 1.55;
  arrowProjectileGlowMaterial.opacity = 0.38 + nightStrength * 0.4;
  arrowProjectileGlows.visible = nightStrength > 0.08;
  torchFlames.forEach((flame, index) => {
    flame.visible = torchIgnition > 0.01;
    const phase = flame.userData.phase ?? index * 1.37;
    const flickerX = Math.sin(nowSeconds * 11 + phase);
    const flickerY = Math.sin(nowSeconds * 17 + phase * 0.8);
    flame.scale.set(
      torchIgnition * 0.88 * (1 + flickerX * 0.08),
      torchIgnition * 0.88 * (1 + flickerY * 0.13),
      torchIgnition * 0.88 * (1 + flickerX * 0.08),
    );
    flame.position.y =
      flame.userData.baseY +
      Math.sin(nowSeconds * 8 + phase) * 0.025;
    flame.material.color.setHSL(0.075, 0.92, 0.62 + (1 - daylight) * 0.12);
  });
  courtyardFireFlames.forEach((flame) => {
    const flicker = Math.sin(nowSeconds * 13 + flame.userData.phase);
    flame.scale.set(
      flame.userData.baseScaleX * (1 + flicker * 0.08),
      flame.userData.baseScaleY * (1 - flicker * 0.12),
      flame.userData.baseScaleX * (1 + flicker * 0.06),
    );
    flame.position.y =
      flame.userData.baseY + Math.sin(nowSeconds * 8 + flame.userData.phase) * 0.035;
  });
  courtyardFireLight.intensity =
    6.5 +
    daylight * 0.8 +
    nightStrength * 14 +
    Math.sin(nowSeconds * 15) * (0.7 + nightStrength * 0.4);
  for (const castle of outlyingCastles) {
    castle.updateCampfireVisuals(nowSeconds, daylight, nightStrength);
  }
  let activeCampLights = 0;
  for (const camp of banditCamps) {
    const dx = camp.x - player.position.x;
    const dz = camp.z - player.position.z;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared < 80 * 80) updateBanditCampFire(camp.root, nowSeconds);
    if (distanceSquared >= 45 * 45) continue;
    const light = banditCampLights[activeCampLights];
    activeCampLights += 1;
    light.visible = true;
    light.position.set(
      camp.x,
      camp.root.position.y + camp.root.userData.banditFire.y + 1.05,
      camp.z,
    );
    light.intensity =
      6.5 + daylight * 0.8 + nightStrength * 14 +
      Math.sin(nowSeconds * 15) * (0.7 + nightStrength * 0.4);
  }
  for (let index = activeCampLights; index < banditCampLights.length; index += 1) {
    banditCampLights[index].visible = false;
  }
}

const terrainSystem = createTerrainSystem({
  plateauRadius: hillPlateauRadius,
  slopeEndRadius: hillSlopeEndRadius,
  outerDepth: hillOuterDepth,
  maxStepHeight: terrainDefaults.maxStepHeight,
  maxSlopeAngle: terrainDefaults.maxSlopeAngle,
});
const getTerrainHeight = terrainSystem.getTerrainHeight;

const groundGeometry = new THREE.PlaneGeometry(worldSize, worldSize, 320, 320);
await window.updateLoadingProgress(2, "正在生成地形");
const groundPositions = groundGeometry.attributes.position;
const groundColors = [];
const grassDark = new THREE.Color("#526b3f");
const grassLight = new THREE.Color("#78945a");
const earthTint = new THREE.Color("#7f7651");
const vertexColor = new THREE.Color();
let terrainSliceStarted = performance.now();
for (let index = 0; index < groundPositions.count; index += 1) {
  const x = groundPositions.getX(index);
  const z = -groundPositions.getY(index);
  const terrainY = getTerrainHeight(x, z);
  groundPositions.setZ(index, terrainY);
  const patch =
    (
      Math.sin(x * 0.041 + z * 0.017) +
      Math.sin(z * 0.052 - x * 0.023) +
      Math.sin((x - z) * 0.019)
    ) / 6 + 0.5;
  vertexColor.copy(grassDark).lerp(grassLight, THREE.MathUtils.clamp(patch, 0, 1));
  const exposedSoil =
    Math.max(0, Math.sin(x * 0.17 + z * 0.11) - 0.82) * 0.35;
  vertexColor.lerp(earthTint, exposedSoil);
  groundColors.push(vertexColor.r, vertexColor.g, vertexColor.b);
  if ((index & 2047) === 2047 && performance.now() - terrainSliceStarted >= 8) {
    await window.yieldForLoadingWork();
    terrainSliceStarted = performance.now();
  }
}
groundGeometry.setAttribute(
  "color",
  new THREE.Float32BufferAttribute(groundColors, 3),
);
groundGeometry.computeVertexNormals();

const grassTextureCanvas = document.createElement("canvas");
grassTextureCanvas.width = 128;
grassTextureCanvas.height = 128;
const grassTextureContext = grassTextureCanvas.getContext("2d");
const grassTexturePixels = grassTextureContext.createImageData(128, 128);
for (let y = 0; y < 128; y += 1) {
  for (let x = 0; x < 128; x += 1) {
    const offset = (y * 128 + x) * 4;
    const noise =
      Math.sin(x * 0.37 + y * 0.19) * 5 +
      Math.sin(x * 0.11 - y * 0.23) * 7 +
      Math.random() * 18;
    grassTexturePixels.data[offset] = 112 + noise;
    grassTexturePixels.data[offset + 1] = 132 + noise;
    grassTexturePixels.data[offset + 2] = 78 + noise * 0.65;
    grassTexturePixels.data[offset + 3] = 255;
  }
}
grassTextureContext.putImageData(grassTexturePixels, 0, 0);
const grassTexture = new THREE.CanvasTexture(grassTextureCanvas);
grassTexture.wrapS = THREE.RepeatWrapping;
grassTexture.wrapT = THREE.RepeatWrapping;
grassTexture.repeat.set(95, 95);
grassTexture.colorSpace = THREE.SRGBColorSpace;
grassTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const ground = new THREE.Mesh(
  groundGeometry,
  new THREE.MeshStandardMaterial({
    map: grassTexture,
    vertexColors: true,
    color: defaultWeatherType === "rain" ? "#b8c8b0" : "#dce8c5",
    roughness: defaultWeatherType === "rain" ? 0.72 : 0.98,
    metalness: defaultWeatherType === "rain" ? 0.08 : 0,
  }),
);
ground.rotation.x = -Math.PI / 2;
paintRoads(ground.material, worldSize);
ground.receiveShadow = true;
terrainSystem.registerTerrainMesh(ground);
ground.userData.navMeshBounds = { width: 120, height: 120 };
scene.add(ground);
const rainWeather = createRainWeather(scene, {
  dropCount: weather.rainDropCount,
  radius: 36,
  ceiling: 44,
});
rainWeather?.setIntensity(weather.rainIntensity);
await window.updateLoadingProgress(3, "地形完成，正在建造城牆與樓梯");

const random = seededRandom(2026);

const grassTuftPositions = [];
for (const angle of [0, Math.PI / 3, Math.PI * 2 / 3]) {
  const halfWidth = 0.045;
  const directionX = Math.cos(angle);
  const directionZ = Math.sin(angle);
  grassTuftPositions.push(
    -directionX * halfWidth, 0, -directionZ * halfWidth,
    directionX * halfWidth, 0, directionZ * halfWidth,
    directionZ * 0.08, 0.42, -directionX * 0.08,
  );
}
const grassTuftGeometry = new THREE.BufferGeometry();
grassTuftGeometry.setAttribute(
  "position",
  new THREE.Float32BufferAttribute(grassTuftPositions, 3),
);
grassTuftGeometry.computeVertexNormals();
const grassTuftCapacity = 6500;
const grassTufts = new THREE.InstancedMesh(
  grassTuftGeometry,
  new THREE.MeshStandardMaterial({
    color: "#4e713b",
    roughness: 0.92,
    side: THREE.DoubleSide,
  }),
  grassTuftCapacity,
);
const grassViewUniforms = {
  position: { value: new THREE.Vector3() },
  distance: { value: npcViewDistance },
};
grassTufts.material.onBeforeCompile = (shader) => {
  shader.uniforms.grassViewPosition = grassViewUniforms.position;
  shader.uniforms.grassViewDistance = grassViewUniforms.distance;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nvarying float vGrassViewDistance;\nuniform vec3 grassViewPosition;",
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       vGrassViewDistance = distance(
         (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz,
         grassViewPosition
       );`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      "#include <common>\nvarying float vGrassViewDistance;\nuniform float grassViewDistance;",
    )
    .replace(
      "#include <dithering_fragment>",
      "if (vGrassViewDistance > grassViewDistance) discard;\n#include <dithering_fragment>",
    );
};
grassTufts.material.customProgramCacheKey = () => "grass-view-distance";
const grassTuftTransform = new THREE.Object3D();
const isNorthVillageArea = (x, z) =>
  Math.abs(x) < 45 && z < -108 && z > -198;
let grassTuftCount = 0;
let grassSeed = 74123;
const grassRandom = () => {
  grassSeed = (grassSeed * 1664525 + 1013904223) % 4294967296;
  return grassSeed / 4294967296;
};
for (let attempt = 0; attempt < grassTuftCapacity * 3; attempt += 1) {
  const x = (grassRandom() * 2 - 1) * worldHalfExtent;
  const z = (grassRandom() * 2 - 1) * worldHalfExtent;
  const distance = Math.hypot(x, z);
  const grassClearanceEdge = 120 * fortificationFootprintScale;
  const grassGateClearanceWidth = 15 * gateUnit;
  if (
    distance < grassClearanceEdge + 5 ||
    onRoad(x, z, 0.5) ||
    isNorthVillageArea(x, z) ||
    (
      Math.abs(x) < grassGateClearanceWidth &&
      z > -grassClearanceEdge - 18 &&
      z < -grassClearanceEdge + 3
    )
  ) {
    continue;
  }
  const scale = 0.55 + grassRandom() * 1.05;
  const terrainY = getTerrainHeight(x, z);
  const slopeX = getTerrainHeight(x + 0.4, z) - terrainY;
  const slopeZ = getTerrainHeight(x, z + 0.4) - terrainY;
  grassTuftTransform.position.set(x, terrainY + 0.015, z);
  grassTuftTransform.rotation.set(slopeZ, grassRandom() * Math.PI * 2, -slopeX);
  grassTuftTransform.scale.set(scale, scale * (0.8 + grassRandom() * 0.7), scale);
  grassTuftTransform.updateMatrix();
  grassTufts.setMatrixAt(grassTuftCount, grassTuftTransform.matrix);
  grassTufts.setColorAt(
    grassTuftCount,
    new THREE.Color().setHSL(
      0.25 + grassRandom() * 0.055,
      0.3 + grassRandom() * 0.18,
      0.24 + grassRandom() * 0.16,
    ),
  );
  grassTuftCount += 1;
  if (grassTuftCount >= grassTuftCapacity) break;
}
grassTufts.count = grassTuftCount;
grassTufts.instanceMatrix.needsUpdate = true;
if (grassTufts.instanceColor) grassTufts.instanceColor.needsUpdate = true;
grassTufts.receiveShadow = true;
grassTufts.frustumCulled = false;
scene.add(grassTufts);

const rockMaterial = new THREE.MeshStandardMaterial({ color: "#898974", roughness: 1 });
const rockLocations = [];
for (let index = 0; index < 42; index += 1) {
  const x = (random() - 0.5) * (worldHalfExtent * 2 - 80);
  const z = (random() - 0.5) * (worldHalfExtent * 2 - 80);
  if (Math.hypot(x, z) < 7 || isNorthVillageArea(x, z) || onRoad(x, z, 2)) continue;
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.3 + random() * 0.48, 0),
    rockMaterial,
  );
  rock.position.set(x, getTerrainHeight(x, z) + 0.26, z);
  rock.rotation.set(random(), random(), random());
  rock.scale.y = 0.58 + random() * 0.4;
  rock.castShadow = true;
  rock.receiveShadow = true;
  scene.add(rock);
  rockLocations.push({ x, z });
}

const settlementModelChildrenStart = scene.children.length;
const wallEdge = 120 * fortificationFootprintScale;
const centralGateInteractionRange = 7;
const centralGateInteractionGroundTolerance = 1.5;
const wallHeight = 16 * fortificationScale;
const wallThickness = 10 * fortificationScale;
const wallTopY = wallHeight + fortificationScale;
const cityInteriorLimit = wallEdge - wallThickness / 2 - 1;
const gateHalfWidth = 15 * gateUnit;
const wallCoreMaterial = new THREE.MeshStandardMaterial({ color: "#625e55", roughness: 0.95 });
const wallStoneMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.96 });
const stoneColors = ["#88847a", "#77746b", "#959084", "#6f6c64", "#827f75"].map((color) => new THREE.Color(color));
const wallRuns = [
  { axis: "x", fixed: -wallEdge, start: -wallEdge, end: -gateHalfWidth },
  { axis: "x", fixed: -wallEdge, start: gateHalfWidth, end: wallEdge },
  { axis: "x", fixed: wallEdge, start: -wallEdge, end: wallEdge },
  { axis: "z", fixed: -wallEdge, start: -wallEdge, end: wallEdge },
  { axis: "z", fixed: wallEdge, start: -wallEdge, end: wallEdge },
];
const towerPositions = [
  { x: -wallEdge, z: -wallEdge, passageDirections: [[1, 0], [0, 1]] },
  { x: wallEdge, z: -wallEdge, passageDirections: [[-1, 0], [0, 1]] },
  { x: -wallEdge, z: wallEdge, passageDirections: [[1, 0], [0, -1]] },
  { x: wallEdge, z: wallEdge, passageDirections: [[-1, 0], [0, -1]] },
  { x: -20 * fortificationScale, z: -wallEdge, passageDirections: [[-1, 0], [1, 0]] },
  { x: 20 * fortificationScale, z: -wallEdge, passageDirections: [[-1, 0], [1, 0]] },
];

const stairStepCount = 32;
const stairWidth = 8 * fortificationScale;
const stairRun = 32 * fortificationScale;
const stairDepth = stairRun / stairStepCount;
const stairRiser = wallTopY / stairStepCount;
const stairTreadThickness = 0.3 * fortificationScale;
const stairLandingWidth = stairWidth + 4 * fortificationScale;
const stairLandingLength = 8 * fortificationScale;
const stairCenterZ =
  -wallEdge + wallThickness / 2 + 0.26 * fortificationScale + stairWidth / 2;
const stairGap = 2 * fortificationScale;
const stairStartDistance = Math.max(gateHalfWidth + stairGap, 30 * fortificationScale + stairGap + 0.6);
const stairConnectionRanges = [-1, 1].map((side) => {
  const endX = side * (stairStartDistance + stairRun);
  const landingCenterX = endX + side * 3 * fortificationScale;
  const connectionHalfWidth = stairLandingLength / 2 + 0.8;
  return [landingCenterX - connectionHalfWidth, landingCenterX + connectionHalfWidth];
});
const eastStairConnectionRange = [
  stairConnectionRanges[0][0] - 2 * fortificationScale,
  stairConnectionRanges[0][1] - 2 * fortificationScale,
];

const wallBlockWidth = 3.45 * fortificationScale;
const wallBlockHeight = 1.45 * fortificationScale;
const wallBlockStep = 3.6 * fortificationScale;
const wallRowStep = 1.65 * fortificationScale;
const wallRows = Math.ceil((wallHeight - wallBlockHeight) / wallRowStep) + 1;
const wallRowSpacing = (wallHeight - wallBlockHeight) / (wallRows - 1);
const stoneCapacity = Math.ceil((wallEdge * 2 / wallBlockStep + 8) * wallRows * 8);
const wallStones = new THREE.InstancedMesh(
  new THREE.BoxGeometry(wallBlockWidth, wallBlockHeight, 0.5 * fortificationScale),
  wallStoneMaterial,
  stoneCapacity,
);
const wallTransform = new THREE.Object3D();
let wallStoneCount = 0;
const wallCollisionBoxes = [];
const stairRailingCollisionBoxes = [];
const stairSolidCollisionBoxes = [];
const stairWallCollisionBoxes = [];
function addWallCollisionBox(x, z, halfWidth, halfDepth, minY, maxY) {
  wallCollisionBoxes.push({
    minX: x - halfWidth,
    maxX: x + halfWidth,
    minZ: z - halfDepth,
    maxZ: z + halfDepth,
    minY,
    maxY,
  });
}

for (const run of wallRuns) {
  const length = run.end - run.start;
  const horizontal = run.axis === "x";
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(horizontal ? length : wallThickness, wallHeight, horizontal ? wallThickness : length),
    wallCoreMaterial,
  );
  core.position.set(
    horizontal ? (run.start + run.end) / 2 : run.fixed,
    wallHeight / 2,
    horizontal ? run.fixed : (run.start + run.end) / 2,
  );
  core.castShadow = true;
  core.receiveShadow = false;
  scene.add(core);
  addWallCollisionBox(
    core.position.x,
    core.position.z,
    horizontal ? length / 2 : wallThickness / 2,
    horizontal ? wallThickness / 2 : length / 2,
    0,
    wallHeight,
  );

  const walkway = new THREE.Mesh(
    new THREE.BoxGeometry(
      horizontal ? length : wallThickness + 2 * fortificationScale,
      fortificationScale,
      horizontal ? wallThickness + 2 * fortificationScale : length,
    ),
    wallCoreMaterial,
  );
  walkway.position.set(
    horizontal ? (run.start + run.end) / 2 : run.fixed,
    wallHeight + fortificationScale / 2,
    horizontal ? run.fixed : (run.start + run.end) / 2,
  );
  walkway.castShadow = true;
  walkway.receiveShadow = false;
  scene.add(walkway);
  addWallCollisionBox(
    walkway.position.x,
    walkway.position.z,
    horizontal ? length / 2 : (wallThickness + 2 * fortificationScale) / 2,
    horizontal ? (wallThickness + 2 * fortificationScale) / 2 : length / 2,
    wallHeight,
    wallTopY,
  );

  for (const side of [-1, 1]) {
    const faceOffset = side * (wallThickness / 2 + 0.26 * fortificationScale);
    for (let row = 0; row < wallRows; row += 1) {
      const stagger = row % 2 === 0 ? 0 : wallBlockStep / 2;
      for (let along = run.start + wallBlockStep / 2 + stagger; along < run.end; along += wallBlockStep) {
        wallTransform.position.set(
          horizontal ? along : run.fixed + faceOffset,
          wallBlockHeight / 2 + row * wallRowSpacing,
          horizontal ? run.fixed + faceOffset : along,
        );
        wallTransform.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
        wallTransform.scale.set(1, 1, 1);
        wallTransform.updateMatrix();
        wallStones.setMatrixAt(wallStoneCount, wallTransform.matrix);
        wallStones.setColorAt(wallStoneCount, stoneColors[Math.floor(random() * stoneColors.length)]);
        wallStoneCount += 1;
      }
    }
  }
}

wallStones.count = wallStoneCount;
wallStones.instanceMatrix.needsUpdate = true;
if (wallStones.instanceColor) wallStones.instanceColor.needsUpdate = true;
wallStones.receiveShadow = false;
wallStones.frustumCulled = false;
scene.add(wallStones);

const merlonWidth = 1.8 * fortificationScale;
const merlonPitch = 4 * fortificationScale;
const merlonHeight = 0.82;
const parapetBaseHeight = 0.5;
const parapetWidth = 1.4 * fortificationScale;
const walkwayEdge = (wallThickness + 2 * fortificationScale) / 2;
const parapetCenterOffset = walkwayEdge - parapetWidth / 2;
const towerParapetClearance = 10 * fortificationScale + parapetWidth / 2;
function addStairRailingCollisionBox(x, z, halfWidth, halfDepth, minY, maxY) {
  stairRailingCollisionBoxes.push({
    minX: x - halfWidth,
    maxX: x + halfWidth,
    minZ: z - halfDepth,
    maxZ: z + halfDepth,
    minY,
    maxY,
  });
}
function addStairSolidCollisionBox(x, z, halfWidth, halfDepth, minY, maxY) {
  stairSolidCollisionBoxes.push({
    minX: x - halfWidth,
    maxX: x + halfWidth,
    minZ: z - halfDepth,
    maxZ: z + halfDepth,
    minY,
    maxY,
  });
}
function addStairWallCollisionBox(x, z, halfWidth, halfDepth, minY, maxY) {
  stairWallCollisionBoxes.push({
    minX: x - halfWidth,
    maxX: x + halfWidth,
    minZ: z - halfDepth,
    maxZ: z + halfDepth,
    minY,
    maxY,
  });
}
const merlonCount = wallRuns.reduce((count, run) => count + Math.ceil((run.end - run.start) / merlonPitch), 0);
const parapetBaseCapacity = wallRuns.reduce((capacity, run) => {
  const horizontal = run.axis === "x";
  const towerGapCount = towerPositions.filter(
    (tower) =>
      Math.abs((horizontal ? tower.z : tower.x) - run.fixed) <= towerParapetClearance,
  ).length;
  const stairGapCount = run.axis === "x" && run.fixed === -wallEdge
    ? stairConnectionRanges.length
    : run.axis === "x" && run.fixed === wallEdge
      ? stairConnectionRanges.length
      : run.axis === "z" && run.fixed === wallEdge ? 1 : 0;
  return capacity + 2 * (1 + towerGapCount) + stairGapCount;
}, 0);
const parapetBases = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, parapetBaseHeight, 1),
  wallCoreMaterial,
  parapetBaseCapacity,
);
const crenels = new THREE.InstancedMesh(
  new THREE.BoxGeometry(merlonWidth, merlonHeight, parapetWidth),
  wallCoreMaterial,
  merlonCount * 2,
);
let parapetIndex = 0;
let crenelIndex = 0;
for (const run of wallRuns) {
  const horizontal = run.axis === "x";
  const length = run.end - run.start;
  for (const side of [-1, 1]) {
    let parapetSegments = [{ start: run.start, end: run.end }];
    const isStairConnectionSide = run.axis === "x" && run.fixed === -wallEdge && side === 1;
    const isSouthStairConnectionSide =
      run.axis === "x" && run.fixed === wallEdge && side === -1;
    const isEastStairConnectionSide = run.axis === "z" && run.fixed === wallEdge && side === -1;
    const towerGaps = towerPositions
      .filter(
        (tower) =>
          Math.abs((horizontal ? tower.z : tower.x) - run.fixed) <= towerParapetClearance,
      )
      .map((tower) => {
        const center = horizontal ? tower.x : tower.z;
        return [center - towerParapetClearance, center + towerParapetClearance];
      });
    const parapetGaps = [
      ...(isStairConnectionSide ? stairConnectionRanges : []),
      ...(isSouthStairConnectionSide ? stairConnectionRanges : []),
      ...(isEastStairConnectionSide ? [eastStairConnectionRange] : []),
      ...towerGaps,
    ];
    for (const [gapStart, gapEnd] of parapetGaps) {
      parapetSegments = parapetSegments.flatMap((segment) => {
        if (gapEnd <= segment.start || gapStart >= segment.end) return [segment];
        return [
          ...(gapStart > segment.start ? [{ start: segment.start, end: gapStart }] : []),
          ...(gapEnd < segment.end ? [{ start: gapEnd, end: segment.end }] : []),
        ];
      });
    }
    for (const segment of parapetSegments) {
      const segmentLength = segment.end - segment.start;
      if (segmentLength <= 0) continue;
      const baseX = horizontal
        ? (segment.start + segment.end) / 2
        : run.fixed + side * parapetCenterOffset;
      const baseZ = horizontal
        ? run.fixed + side * parapetCenterOffset
        : (segment.start + segment.end) / 2;
      wallTransform.position.set(baseX, wallTopY + parapetBaseHeight / 2, baseZ);
      wallTransform.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
      wallTransform.scale.set(segmentLength, 1, parapetWidth);
      wallTransform.updateMatrix();
      parapetBases.setMatrixAt(parapetIndex, wallTransform.matrix);
      parapetIndex += 1;
      addWallCollisionBox(
        baseX,
        baseZ,
        (horizontal ? segmentLength : parapetWidth) / 2,
        (horizontal ? parapetWidth : segmentLength) / 2,
        wallTopY,
        wallTopY + parapetBaseHeight,
      );
    }

    const runMerlonCount = Math.ceil(length / merlonPitch);
    const runMerlonPitch = length / runMerlonCount;
    for (let index = 0; index < runMerlonCount; index += 1) {
      const along = run.start + (index + 0.5) * runMerlonPitch;
      const insideTower = towerPositions.some((tower) => {
        const towerAlong = horizontal ? tower.x : tower.z;
        const towerAcross = horizontal ? tower.z : tower.x;
        return (
          Math.abs(towerAcross - run.fixed) <= towerParapetClearance &&
          Math.abs(along - towerAlong) <= towerParapetClearance
        );
      });
      if (
        insideTower ||
        (isStairConnectionSide &&
          stairConnectionRanges.some(([gapStart, gapEnd]) => along >= gapStart && along <= gapEnd)) ||
        (isSouthStairConnectionSide &&
          stairConnectionRanges.some(([gapStart, gapEnd]) => along >= gapStart && along <= gapEnd)) ||
        (isEastStairConnectionSide &&
          along >= eastStairConnectionRange[0] && along <= eastStairConnectionRange[1])
      ) {
        continue;
      }
      const crenelX = horizontal
        ? along
        : run.fixed + side * parapetCenterOffset;
      const crenelZ = horizontal
        ? run.fixed + side * parapetCenterOffset
        : along;
      wallTransform.position.set(
        crenelX,
        wallTopY + parapetBaseHeight + merlonHeight / 2,
        crenelZ,
      );
      wallTransform.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
      wallTransform.scale.set(1, 1, 1);
      wallTransform.updateMatrix();
      crenels.setMatrixAt(crenelIndex, wallTransform.matrix);
      crenelIndex += 1;
      addWallCollisionBox(
        crenelX,
        crenelZ,
        (horizontal ? merlonWidth : parapetWidth) / 2,
        (horizontal ? parapetWidth : merlonWidth) / 2,
        wallTopY + parapetBaseHeight,
        wallTopY + parapetBaseHeight + merlonHeight,
      );
    }
  }
}
parapetBases.count = parapetIndex;
parapetBases.instanceMatrix.needsUpdate = true;
parapetBases.frustumCulled = false;
parapetBases.castShadow = true;
parapetBases.receiveShadow = false;
scene.add(parapetBases);
crenels.count = crenelIndex;
crenels.instanceMatrix.needsUpdate = true;
crenels.frustumCulled = false;
crenels.castShadow = true;
crenels.receiveShadow = false;
scene.add(crenels);

const stairGroup = new THREE.Group();
const farStairGroup = new THREE.Group();
const stairFlights = [];
const stairCollisionRanges = [];

for (const side of [-1, 1]) {
  for (let pairIndex = 0; pairIndex < 1; pairIndex += 1) {
    const startDistance =
      stairStartDistance + pairIndex * (stairRun + 7 * fortificationScale + stairGap);
    const directionX = side;
    const startX = side * startDistance;
    const endX = startX + directionX * stairRun;
    const flightCenterZ = side === -1 ? -stairCenterZ : stairCenterZ;
    const targetStairGroup = side === -1 ? farStairGroup : stairGroup;
    stairFlights.push({ axis: "x", startX, endX, directionX, centerZ: flightCenterZ });
    const railingStart = stairRailingCollisionBoxes.length;
    const solidStart = stairSolidCollisionBoxes.length;
    const wallStart = stairWallCollisionBoxes.length;

    for (let index = 0; index < stairStepCount; index += 1) {
      const topY = (index + 1) * stairRiser;
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(stairDepth + 0.04, stairTreadThickness, stairWidth),
        wallCoreMaterial,
      );
      tread.position.set(
        startX + directionX * (index + 0.5) * stairDepth,
        topY - stairTreadThickness / 2,
        flightCenterZ,
      );
      tread.castShadow = true;
      tread.receiveShadow = false;
      tread.userData.navMeshSurface = true;
      tread.userData.navMeshKind = "stair";
      targetStairGroup.add(tread);
      addStairSolidCollisionBox(
        startX + directionX * (index + 0.5) * stairDepth,
        flightCenterZ,
        (stairDepth + 0.04) / 2,
        stairWidth / 2,
        topY - stairTreadThickness,
        topY,
      );

      const support = new THREE.Mesh(
        new THREE.BoxGeometry(stairDepth + 0.12, topY, stairWidth),
        wallCoreMaterial,
      );
      support.position.set(
        startX + directionX * (index + 0.5) * stairDepth,
        topY / 2,
        flightCenterZ,
      );
      support.castShadow = true;
      support.receiveShadow = false;
      targetStairGroup.add(support);
      const wallSideDirection = -1;
      addStairWallCollisionBox(
        startX + directionX * (index + 0.5) * stairDepth,
        flightCenterZ +
          wallSideDirection * (stairWidth / 2 + wallThickness / 2),
        (stairDepth + 0.12) / 2,
        wallThickness / 2,
        0,
        wallTopY,
      );
      const supportStoneRows = Math.max(
        1,
        Math.ceil(topY / wallRowStep),
      );
      for (const sideZ of [-1, 1]) {
        for (let row = 0; row < supportStoneRows; row += 1) {
          const stoneY = (row + 0.5) * wallRowStep;
          if (stoneY + wallBlockHeight / 2 > topY) continue;
          const stone = new THREE.Mesh(
            new THREE.BoxGeometry(stairDepth + 0.03, wallBlockHeight, 0.5 * fortificationScale),
            wallStoneMaterial.clone(),
          );
          stone.material.color.copy(
            stoneColors[(index + row + (sideZ > 0 ? 1 : 0)) % stoneColors.length],
          );
          stone.position.set(
            startX + directionX * (index + 0.5) * stairDepth,
            stoneY,
            flightCenterZ + sideZ * (stairWidth / 2 + 0.01),
          );
          stone.castShadow = true;
          stone.receiveShadow = false;
          targetStairGroup.add(stone);
        }
      }
      addStairSolidCollisionBox(
        startX + directionX * (index + 0.5) * stairDepth,
        flightCenterZ,
        (stairDepth + 0.12) / 2,
        stairWidth / 2,
        0,
        topY,
      );

      const riser = new THREE.Mesh(
        new THREE.BoxGeometry(stairTreadThickness, stairRiser, stairWidth),
        wallCoreMaterial,
      );
      riser.position.set(
        startX + directionX * (index + 1) * stairDepth,
        topY - stairRiser / 2,
        flightCenterZ,
      );
      riser.castShadow = true;
      riser.receiveShadow = false;
      targetStairGroup.add(riser);
      addStairSolidCollisionBox(
        startX + directionX * (index + 1) * stairDepth,
        flightCenterZ,
        stairTreadThickness / 2,
        stairWidth / 2,
        topY - stairRiser,
        topY,
      );
    }

    const topLanding = new THREE.Mesh(
      new THREE.BoxGeometry(stairLandingLength, fortificationScale, stairLandingWidth),
      wallCoreMaterial,
    );
    topLanding.position.set(
      endX + directionX * 3 * fortificationScale,
      wallTopY - fortificationScale / 2,
      flightCenterZ,
    );
    topLanding.castShadow = true;
    topLanding.receiveShadow = false;
    topLanding.userData.navMeshSurface = true;
    topLanding.userData.navMeshKind = "stair";
    targetStairGroup.add(topLanding);
    addStairSolidCollisionBox(
      endX + directionX * 3 * fortificationScale,
      flightCenterZ,
      stairLandingLength / 2,
      stairLandingWidth / 2,
      wallTopY - fortificationScale,
      wallTopY,
    );

    const connectionFill = new THREE.Mesh(
      new THREE.BoxGeometry(
        stairLandingLength,
        wallTopY,
        stairLandingWidth,
      ),
      wallCoreMaterial,
    );
    connectionFill.position.set(
      endX + directionX * 3 * fortificationScale,
      wallTopY / 2,
      flightCenterZ,
    );
    connectionFill.castShadow = true;
    connectionFill.receiveShadow = false;
    targetStairGroup.add(connectionFill);
    addStairSolidCollisionBox(
      connectionFill.position.x,
      flightCenterZ,
      stairLandingLength / 2,
      stairLandingWidth / 2,
      0,
      wallTopY,
    );

    const connectionStoneFaceDepth = 0.5 * fortificationScale;

    for (let row = 0; row < wallRows; row += 1) {
      const stoneY = row * wallRowSpacing + wallBlockHeight / 2;
      if (stoneY - wallBlockHeight / 2 > wallTopY) continue;
      const stagger = row % 2 === 0 ? 0 : wallBlockStep / 2;

      for (
        let stoneX =
          connectionFill.position.x - stairLandingLength / 2 + wallBlockStep / 2 + stagger;
        stoneX < connectionFill.position.x + stairLandingLength / 2;
        stoneX += wallBlockStep
      ) {
        for (const faceDirection of [-1, 1]) {
          const stone = new THREE.Mesh(
            new THREE.BoxGeometry(wallBlockWidth, wallBlockHeight, connectionStoneFaceDepth),
            wallStoneMaterial.clone(),
          );
          const colorIndex =
            ((row + Math.round((stoneX - connectionFill.position.x) / wallBlockStep)) %
              stoneColors.length +
              stoneColors.length) %
            stoneColors.length;
          stone.material.color.copy(
            stoneColors[colorIndex],
          );
          stone.position.set(
            stoneX,
            stoneY,
            flightCenterZ + faceDirection * (stairLandingWidth / 2 + 0.01),
          );
          stone.castShadow = true;
          stone.receiveShadow = false;
          targetStairGroup.add(stone);
        }
      }

      for (
        let stoneZ =
          flightCenterZ - stairLandingWidth / 2 + wallBlockStep / 2 + stagger;
        stoneZ < flightCenterZ + stairLandingWidth / 2;
        stoneZ += wallBlockStep
      ) {
        for (const faceDirection of [-1, 1]) {
          const stone = new THREE.Mesh(
            new THREE.BoxGeometry(connectionStoneFaceDepth, wallBlockHeight, wallBlockWidth),
            wallStoneMaterial.clone(),
          );
          const colorIndex =
            ((row + Math.round((stoneZ - flightCenterZ) / wallBlockStep) + 2) %
              stoneColors.length +
              stoneColors.length) %
            stoneColors.length;
          stone.material.color.copy(
            stoneColors[colorIndex],
          );
          stone.position.set(
            connectionFill.position.x + faceDirection * (stairLandingLength / 2 + 0.01),
            stoneY,
            stoneZ,
          );
          stone.castShadow = true;
          stone.receiveShadow = false;
          targetStairGroup.add(stone);
        }
      }
    }

    const outerSideZ = flightCenterZ + stairWidth / 2;
    const railingPost = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.35 * fortificationScale, 2.8 * fortificationScale, 0.35 * fortificationScale),
      wallCoreMaterial,
      stairStepCount,
    );
    let previousRailX = startX;
    let previousRailY = 0.8;
    for (let index = 0; index < stairStepCount; index += 1) {
      const progress = (index + 1) / stairStepCount;
      const postX = startX + directionX * (index + 0.5) * stairDepth;
      const postY = progress * wallTopY + 0.6 * fortificationScale;
      const railY = postY + 1.4 * fortificationScale;
      wallTransform.position.set(postX, postY, outerSideZ);
      wallTransform.rotation.set(0, 0, 0);
      wallTransform.scale.set(1, 1, 1);
      wallTransform.updateMatrix();
      railingPost.setMatrixAt(index, wallTransform.matrix);
      addStairRailingCollisionBox(
        postX,
        outerSideZ,
        0.175 * fortificationScale,
        0.175 * fortificationScale,
        postY - 1.4 * fortificationScale,
        postY + 1.4 * fortificationScale,
      );
      addStairRailingCollisionBox(
        (previousRailX + postX) / 2,
        outerSideZ,
        Math.abs(postX - previousRailX) / 2 + 0.175 * fortificationScale,
        0.175 * fortificationScale,
        Math.min(previousRailY, railY) - 0.175 * fortificationScale,
        Math.max(previousRailY, railY) + 0.175 * fortificationScale,
      );
      previousRailX = postX;
      previousRailY = railY;
    }
    addStairRailingCollisionBox(
      (previousRailX + endX) / 2,
      outerSideZ,
      Math.abs(endX - previousRailX) / 2 + 0.175 * fortificationScale,
      0.175 * fortificationScale,
      Math.min(previousRailY, wallTopY + 0.8) - 0.175 * fortificationScale,
      Math.max(previousRailY, wallTopY + 0.8) + 0.175 * fortificationScale,
    );
    railingPost.instanceMatrix.needsUpdate = true;
    railingPost.castShadow = true;
    targetStairGroup.add(railingPost);

    const handRail = new THREE.Mesh(
      new THREE.BoxGeometry(
        Math.hypot(stairRun, wallTopY),
        0.35 * fortificationScale,
        0.35 * fortificationScale,
      ),
      wallCoreMaterial,
    );
    handRail.position.set(
      (startX + endX) / 2,
      wallTopY / 2 + 2 * fortificationScale,
      outerSideZ,
    );
    handRail.rotation.z = directionX * Math.atan2(wallTopY, stairRun);
    handRail.castShadow = true;
    targetStairGroup.add(handRail);
    stairCollisionRanges.push({
      railingStart,
      railingEnd: stairRailingCollisionBoxes.length,
      solidStart,
      solidEnd: stairSolidCollisionBoxes.length,
      wallStart,
      wallEnd: stairWallCollisionBoxes.length,
    });
  }
}

// Place the far stair along the inner face of the east wall.
const stairForwardOffset = 2 * fortificationScale;
stairGroup.rotation.y = Math.PI / 2;
stairGroup.position.z = -stairForwardOffset;
farStairGroup.rotation.y = -Math.PI / 2;
farStairGroup.position.x = -2 * stairCenterZ;
farStairGroup.position.z = -stairForwardOffset;

const farStairFlight = stairFlights[0];
farStairFlight.centerX = -farStairFlight.centerZ + farStairGroup.position.x;
farStairFlight.startZ = farStairFlight.startX;
farStairFlight.endZ = farStairFlight.endX;
farStairFlight.directionZ = farStairFlight.directionX;
farStairFlight.axis = "z";
delete farStairFlight.startX;
delete farStairFlight.endX;
delete farStairFlight.directionX;
delete farStairFlight.centerZ;
farStairFlight.startZ -= stairForwardOffset;
farStairFlight.endZ -= stairForwardOffset;

const nearStairFlight = stairFlights[1];
nearStairFlight.centerX = nearStairFlight.centerZ;
nearStairFlight.startZ = -nearStairFlight.startX;
nearStairFlight.endZ = -nearStairFlight.endX;
nearStairFlight.directionZ = -nearStairFlight.directionX;
nearStairFlight.axis = "z";
delete nearStairFlight.startX;
delete nearStairFlight.endX;
delete nearStairFlight.directionX;
delete nearStairFlight.centerZ;
nearStairFlight.startZ -= stairForwardOffset;
nearStairFlight.endZ -= stairForwardOffset;

function rotateStairCollisionBox90(box) {
  const oldCenterX = (box.minX + box.maxX) / 2;
  const oldCenterZ = (box.minZ + box.maxZ) / 2;
  const oldHalfX = (box.maxX - box.minX) / 2;
  const oldHalfZ = (box.maxZ - box.minZ) / 2;
  const newCenterX = oldCenterZ;
  const newCenterZ = -oldCenterX;
  box.minX = newCenterX - oldHalfZ;
  box.maxX = newCenterX + oldHalfZ;
  box.minZ = newCenterZ - oldHalfX;
  box.maxZ = newCenterZ + oldHalfX;
}

function moveFarStairCollisionToEast(box) {
  const oldCenterX = (box.minX + box.maxX) / 2;
  const oldCenterZ = (box.minZ + box.maxZ) / 2;
  const oldHalfX = (box.maxX - box.minX) / 2;
  const oldHalfZ = (box.maxZ - box.minZ) / 2;
  const newCenterX = -oldCenterZ + farStairGroup.position.x;
  const newCenterZ = oldCenterX;
  box.minX = newCenterX - oldHalfZ;
  box.maxX = newCenterX + oldHalfZ;
  box.minZ = newCenterZ - oldHalfX;
  box.maxZ = newCenterZ + oldHalfX;
}

for (let index = 0; index < stairCollisionRanges.length; index += 1) {
  const range = stairCollisionRanges[index];
  const transformBox = index === 0 ? moveFarStairCollisionToEast : rotateStairCollisionBox90;
  for (let boxIndex = range.railingStart; boxIndex < range.railingEnd; boxIndex += 1) {
    transformBox(stairRailingCollisionBoxes[boxIndex]);
    stairRailingCollisionBoxes[boxIndex].minZ -= stairForwardOffset;
    stairRailingCollisionBoxes[boxIndex].maxZ -= stairForwardOffset;
  }
  for (let boxIndex = range.solidStart; boxIndex < range.solidEnd; boxIndex += 1) {
    transformBox(stairSolidCollisionBoxes[boxIndex]);
    stairSolidCollisionBoxes[boxIndex].minZ -= stairForwardOffset;
    stairSolidCollisionBoxes[boxIndex].maxZ -= stairForwardOffset;
  }
  for (let boxIndex = range.wallStart; boxIndex < range.wallEnd; boxIndex += 1) {
    transformBox(stairWallCollisionBoxes[boxIndex]);
    stairWallCollisionBoxes[boxIndex].minZ -= stairForwardOffset;
    stairWallCollisionBoxes[boxIndex].maxZ -= stairForwardOffset;
  }
}

const stairExclusionBoxes = stairCollisionRanges.map((range) => {
  const boxes = [
    ...stairRailingCollisionBoxes.slice(range.railingStart, range.railingEnd),
    ...stairSolidCollisionBoxes.slice(range.solidStart, range.solidEnd),
    ...stairWallCollisionBoxes.slice(range.wallStart, range.wallEnd),
  ];
  return {
    minX: Math.min(...boxes.map((box) => box.minX)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    minZ: Math.min(...boxes.map((box) => box.minZ)),
    maxZ: Math.max(...boxes.map((box) => box.maxZ)),
  };
});
const runtimeStairExclusionBoxes = [];
const southWestStairGroup = stairGroup.clone(true);
southWestStairGroup.rotation.y = -Math.PI / 2;
southWestStairGroup.position.z = stairForwardOffset;
const southEastStairGroup = farStairGroup.clone(true);
southEastStairGroup.rotation.y = Math.PI / 2;
southEastStairGroup.position.x = -farStairGroup.position.x;
southEastStairGroup.position.z = stairForwardOffset;
for (const group of [southWestStairGroup, southEastStairGroup]) {
  group.traverse((object) => {
    if (!object.isMesh || !object.userData.navMeshSurface) return;
    object.userData.sceneCollision = true;
    object.userData.walkableSurface = true;
  });
}

function mirrorStairCollisionBoxes(source, target) {
  const start = target.length;
  for (const box of source) {
    target.push({
      ...box,
      minX: -box.maxX,
      maxX: -box.minX,
      minZ: -box.maxZ,
      maxZ: -box.minZ,
    });
  }
  return { start, end: target.length };
}

for (const range of stairCollisionRanges) {
  const railingRange = mirrorStairCollisionBoxes(
    stairRailingCollisionBoxes.slice(range.railingStart, range.railingEnd),
    stairRailingCollisionBoxes,
  );
  const solidRange = mirrorStairCollisionBoxes(
    stairSolidCollisionBoxes.slice(range.solidStart, range.solidEnd),
    stairSolidCollisionBoxes,
  );
  const wallRange = mirrorStairCollisionBoxes(
    stairWallCollisionBoxes.slice(range.wallStart, range.wallEnd),
    stairWallCollisionBoxes,
  );
  const boxes = [
    ...stairRailingCollisionBoxes.slice(railingRange.start, railingRange.end),
    ...stairSolidCollisionBoxes.slice(solidRange.start, solidRange.end),
    ...stairWallCollisionBoxes.slice(wallRange.start, wallRange.end),
  ];
  runtimeStairExclusionBoxes.push({
    minX: Math.min(...boxes.map((box) => box.minX)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    minZ: Math.min(...boxes.map((box) => box.minZ)),
    maxZ: Math.max(...boxes.map((box) => box.maxZ)),
  });
}

stairFlights.push(
  {
    id: "southwest-wall-stair",
    axis: "z",
    centerX: -nearStairFlight.centerX,
    startZ: -nearStairFlight.startZ,
    endZ: -nearStairFlight.endZ,
    directionZ: -nearStairFlight.directionZ,
  },
  {
    id: "southeast-wall-stair",
    axis: "z",
    centerX: -farStairFlight.centerX,
    startZ: -farStairFlight.startZ,
    endZ: -farStairFlight.endZ,
    directionZ: -farStairFlight.directionZ,
  },
);

scene.add(stairGroup);
scene.add(farStairGroup);
await window.updateLoadingProgress(4, "城牆與樓梯完成，正在建造塔樓與城門");

const towerMaterial = new THREE.MeshStandardMaterial({ color: "#706b61", roughness: 0.94 });
const towerBodyHeight = 30 * fortificationScale;
const towerTopY = towerBodyHeight + 1.4 * fortificationScale;
const towerPassageHeight = 7.5 * fortificationScale;
const towerPassageClearanceHeight = 6 * fortificationScale;
const towerPassageTopY = wallTopY + towerPassageHeight;
const towerOuterRadius = 10 * fortificationScale;
const towerUpperOuterRadius = 8.5 * fortificationScale;
const centralTowerLineOfSight = {
  positions: towerPositions,
  outerRadius: towerOuterRadius,
  upperOuterRadius: towerUpperOuterRadius,
  bodyHeight: towerBodyHeight,
  scale: fortificationScale,
};
const towerInwardWallExtra = 1.2 * fortificationScale;
const towerRadiusAt = (height) =>
  THREE.MathUtils.lerp(towerOuterRadius, towerUpperOuterRadius, height / towerBodyHeight);
const towerUpperMaterial = towerMaterial.clone();
towerUpperMaterial.side = THREE.DoubleSide;
const towerPassageAngleStep = (Math.PI * 2) / 72;
const towerPassageHalfAngle = Math.PI / 14;
const towerLintelCollisionBoxes = [];
const towerBaseBodies = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(towerRadiusAt(wallTopY), towerOuterRadius, wallTopY, 72),
  towerMaterial,
  towerPositions.length,
);
const towerUpperBodies = new THREE.InstancedMesh(
  createTowerPassageBand(
    [],
    towerRadiusAt(towerPassageTopY),
    towerUpperOuterRadius,
    towerBodyHeight - towerPassageTopY,
  ),
  towerUpperMaterial,
  towerPositions.length,
);
const towerCaps = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(towerOuterRadius, towerUpperOuterRadius, 1.4 * fortificationScale, 72),
  wallCoreMaterial,
  towerPositions.length,
);
towerCaps.userData.rainOccluder = true;
const towerCrenels = new THREE.InstancedMesh(
  new THREE.BoxGeometry(
    CENTRAL_TOWER_MERLON_WIDTH * fortificationScale,
    CENTRAL_TOWER_MERLON_HEIGHT,
    CENTRAL_TOWER_MERLON_WIDTH * fortificationScale,
  ),
  wallCoreMaterial,
  towerPositions.length * CENTRAL_TOWER_MERLON_COUNT,
);
let towerCrenelIndex = 0;
const towerPassageMaterial = towerMaterial.clone();
towerPassageMaterial.side = THREE.DoubleSide;
const towerLadders = [];
const towerLadderMaterial = new THREE.MeshStandardMaterial({ color: "#725039", roughness: 0.9 });

function createTowerPassageBand(openingAngles, lowerRadius, upperRadius, height) {
  const positions = [];
  const indices = [];
  const isOpening = (segment) => {
    const angleCenter = ((segment + 72) % 72 + 0.5) * towerPassageAngleStep;
    return openingAngles.some((openingAngle) => {
      const difference = Math.abs(angleCenter - openingAngle);
      return Math.min(difference, Math.PI * 2 - difference) < towerPassageHalfAngle;
    });
  };
  for (let segment = 0; segment < 72; segment += 1) {
    const angleStart = segment * towerPassageAngleStep;
    const angleEnd = angleStart + towerPassageAngleStep;
    if (isOpening(segment)) continue;

    const vertexOffset = positions.length / 3;
    positions.push(
      lowerRadius * Math.sin(angleStart), -height / 2, lowerRadius * Math.cos(angleStart),
      lowerRadius * Math.sin(angleEnd), -height / 2, lowerRadius * Math.cos(angleEnd),
      upperRadius * Math.sin(angleStart), height / 2, upperRadius * Math.cos(angleStart),
      upperRadius * Math.sin(angleEnd), height / 2, upperRadius * Math.cos(angleEnd),
      (lowerRadius - towerInwardWallExtra) * Math.sin(angleStart), -height / 2, (lowerRadius - towerInwardWallExtra) * Math.cos(angleStart),
      (lowerRadius - towerInwardWallExtra) * Math.sin(angleEnd), -height / 2, (lowerRadius - towerInwardWallExtra) * Math.cos(angleEnd),
      (upperRadius - towerInwardWallExtra) * Math.sin(angleStart), height / 2, (upperRadius - towerInwardWallExtra) * Math.cos(angleStart),
      (upperRadius - towerInwardWallExtra) * Math.sin(angleEnd), height / 2, (upperRadius - towerInwardWallExtra) * Math.cos(angleEnd),
    );
    indices.push(
      vertexOffset, vertexOffset + 1, vertexOffset + 2,
      vertexOffset + 1, vertexOffset + 3, vertexOffset + 2,
      vertexOffset + 4, vertexOffset + 6, vertexOffset + 5,
      vertexOffset + 5, vertexOffset + 6, vertexOffset + 7,
    );
    if (isOpening(segment - 1)) {
      indices.push(
        vertexOffset, vertexOffset + 2, vertexOffset + 4,
        vertexOffset + 2, vertexOffset + 6, vertexOffset + 4,
      );
    }
    if (isOpening(segment + 1)) {
      indices.push(
        vertexOffset + 1, vertexOffset + 5, vertexOffset + 3,
        vertexOffset + 3, vertexOffset + 5, vertexOffset + 7,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createTowerCapWithHatch(holeX, holeZ, ladderAngle) {
  const capShape = new THREE.Shape();
  capShape.absarc(0, 0, towerOuterRadius, 0, Math.PI * 2, false);
  const hatchWidth = 1.36;
  const hatchDepth = 1.15;
  const cosine = Math.cos(ladderAngle);
  const sine = Math.sin(ladderAngle);
  const hatchCorners = [
    [-hatchWidth / 2, -hatchDepth / 2],
    [hatchWidth / 2, -hatchDepth / 2],
    [hatchWidth / 2, hatchDepth / 2],
    [-hatchWidth / 2, hatchDepth / 2],
  ].map(([localX, localZ]) => [
    holeX + cosine * localX + sine * localZ,
    -holeZ + sine * localX - cosine * localZ,
  ]);
  const hatchHole = new THREE.Path();
  hatchHole.moveTo(...hatchCorners[0]);
  for (let index = 1; index < hatchCorners.length; index += 1) {
    hatchHole.lineTo(...hatchCorners[index]);
  }
  hatchHole.closePath();
  capShape.holes.push(hatchHole);
  const capGeometry = new THREE.ExtrudeGeometry(capShape, {
    depth: 1.4 * fortificationScale,
    bevelEnabled: false,
    curveSegments: 48,
  });
  capGeometry.rotateX(-Math.PI / 2);
  const capMaterial = wallCoreMaterial.clone();
  capMaterial.side = THREE.DoubleSide;
  return new THREE.Mesh(capGeometry, capMaterial);
}

for (let index = 0; index < towerPositions.length; index += 1) {
  const tower = towerPositions[index];
  const { x, z } = tower;
  const openingAngles = tower.passageDirections.map(([directionX, directionZ]) => {
    const angle = Math.atan2(directionX, directionZ);
    return (angle + Math.PI * 2) % (Math.PI * 2);
  });
  wallTransform.position.set(x, wallTopY / 2, z);
  wallTransform.rotation.set(0, 0, 0);
  wallTransform.scale.set(1, 1, 1);
  wallTransform.updateMatrix();
  towerBaseBodies.setMatrixAt(index, wallTransform.matrix);

  wallTransform.position.y = (towerPassageTopY + towerBodyHeight) / 2;
  wallTransform.updateMatrix();
  towerUpperBodies.setMatrixAt(index, wallTransform.matrix);

  const passageBand = new THREE.Mesh(
    createTowerPassageBand(
      openingAngles,
      towerRadiusAt(wallTopY),
      towerRadiusAt(towerPassageTopY),
      towerPassageHeight,
    ),
    towerPassageMaterial,
  );
  passageBand.position.set(x, wallTopY + towerPassageHeight / 2, z);
  passageBand.castShadow = true;
  passageBand.receiveShadow = true;
  scene.add(passageBand);

  const interiorFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(
      towerUpperOuterRadius - towerInwardWallExtra + 0.18,
      towerUpperOuterRadius - towerInwardWallExtra + 0.18,
      0.06,
      72,
    ),
    new THREE.MeshStandardMaterial({
      color: "#8a8477",
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  interiorFloor.position.set(x, wallTopY - 0.015, z);
  interiorFloor.receiveShadow = true;
  scene.add(interiorFloor);
  const interiorFloorEdge = new THREE.Mesh(
    new THREE.RingGeometry(
      towerUpperOuterRadius - towerInwardWallExtra - 0.06,
      towerUpperOuterRadius - towerInwardWallExtra + 0.24,
      72,
    ),
    interiorFloor.material,
  );
  interiorFloorEdge.rotation.x = -Math.PI / 2;
  interiorFloorEdge.position.set(x, wallTopY + 0.018, z);
  interiorFloorEdge.receiveShadow = true;
  scene.add(interiorFloorEdge);

  wallTransform.position.y = towerBodyHeight + 0.7 * fortificationScale;
  wallTransform.updateMatrix();
  towerCaps.setMatrixAt(index, wallTransform.matrix);

  const [entranceX, entranceZ] = tower.passageDirections[0];
  const entranceLength = Math.hypot(entranceX, entranceZ) || 1;
  const isGateTower =
    tower.z === -wallEdge &&
    Math.abs(tower.x) < gateHalfWidth + towerOuterRadius;
  const directionX = isGateTower ? 0 : -entranceX / entranceLength;
  const directionZ = isGateTower ? 1 : -entranceZ / entranceLength;
  for (const passageDirection of tower.passageDirections) {
    const passageLength = Math.hypot(
      passageDirection[0],
      passageDirection[1],
    ) || 1;
    const passageDirectionX = passageDirection[0] / passageLength;
    const passageDirectionZ = passageDirection[1] / passageLength;
    const doorwayThreshold = new THREE.Mesh(
      new THREE.BoxGeometry(
        1.65,
        0.075,
        towerOuterRadius - towerUpperOuterRadius +
          towerInwardWallExtra + 1.1,
      ),
      interiorFloor.material,
    );
    doorwayThreshold.position.set(
      x + passageDirectionX * (towerUpperOuterRadius - 0.2),
      wallTopY - 0.005,
      z + passageDirectionZ * (towerUpperOuterRadius - 0.2),
    );
    doorwayThreshold.rotation.y = Math.atan2(
      passageDirectionX,
      passageDirectionZ,
    );
    doorwayThreshold.receiveShadow = true;
    scene.add(doorwayThreshold);

    const doorwayLintel = new THREE.Mesh(
      new THREE.BoxGeometry(
        1.65,
        towerPassageHeight - towerPassageClearanceHeight,
        towerInwardWallExtra,
      ),
      towerMaterial,
    );
    doorwayLintel.position.set(
      x + passageDirectionX * (towerRadiusAt(
        wallTopY + towerPassageClearanceHeight,
      ) - towerInwardWallExtra / 2),
      wallTopY +
        towerPassageClearanceHeight +
        (towerPassageHeight - towerPassageClearanceHeight) / 2,
      z + passageDirectionZ * (towerRadiusAt(
        wallTopY + towerPassageClearanceHeight,
      ) - towerInwardWallExtra / 2),
    );
    doorwayLintel.rotation.y = Math.atan2(
      passageDirectionX,
      passageDirectionZ,
    );
    doorwayLintel.castShadow = true;
    doorwayLintel.receiveShadow = true;
    scene.add(doorwayLintel);
    doorwayLintel.updateWorldMatrix(true, false);
    const lintelBounds = new THREE.Box3().setFromObject(doorwayLintel);
    towerLintelCollisionBoxes.push({
      minX: lintelBounds.min.x,
      maxX: lintelBounds.max.x,
      minY: lintelBounds.min.y,
      maxY: lintelBounds.max.y,
      minZ: lintelBounds.min.z,
      maxZ: lintelBounds.max.z,
    });
  }
  const ladderAngle = Math.atan2(directionX, directionZ);
  const ladderRadius = towerUpperOuterRadius - 1.45;
  const ladderHeight = towerTopY - wallTopY;
  const ladder = new THREE.Group();
  ladder.position.set(
    x + directionX * ladderRadius,
    wallTopY,
    z + directionZ * ladderRadius,
  );
  ladder.rotation.y = ladderAngle;
  const hatchCenterX = ladder.position.x - directionX * 0.4;
  const hatchCenterZ = ladder.position.z - directionZ * 0.4;
  const climbOffsetX = -directionX * 0.35;
  const climbOffsetZ = -directionZ * 0.35;
  const perforatedCap = createTowerCapWithHatch(
    hatchCenterX - x,
    hatchCenterZ - z,
    ladderAngle,
  );
  perforatedCap.position.set(x, towerBodyHeight, z);
  perforatedCap.castShadow = true;
  perforatedCap.receiveShadow = true;
  perforatedCap.userData.rainOccluder = true;
  scene.add(perforatedCap);
  const railGeometry = new THREE.BoxGeometry(0.12, ladderHeight, 0.12);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeometry, towerLadderMaterial);
    rail.position.set(side * 0.42, ladderHeight / 2, 0);
    rail.castShadow = true;
    ladder.add(rail);
  }
  const rungGeometry = new THREE.BoxGeometry(0.92, 0.075, 0.16);
  for (let rungY = 0.22; rungY < ladderHeight - 0.1; rungY += 0.36) {
    const rung = new THREE.Mesh(rungGeometry, towerLadderMaterial);
    rung.position.set(0, rungY, 0.06);
    rung.castShadow = true;
    ladder.add(rung);
  }
  scene.add(ladder);

  const hatch = new THREE.Group();
  hatch.position.set(
    hatchCenterX,
    towerTopY + 0.025,
    hatchCenterZ,
  );
  hatch.rotation.y = ladderAngle;
  const hatchWellParts = [
    [0, -0.72, 1.48, 0.9, 0.12],
  ];
  for (const [xOffset, zOffset, width, height, depth] of hatchWellParts) {
    const hatchWall = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      towerMaterial,
    );
    hatchWall.position.set(xOffset, -0.25, zOffset);
    hatchWall.castShadow = true;
    hatchWall.receiveShadow = true;
    hatch.add(hatchWall);
  }
  const hatchBorderGeometryLong = new THREE.BoxGeometry(1.28, 0.09, 0.1);
  const hatchBorderGeometryShort = new THREE.BoxGeometry(0.1, 0.09, 0.9);
  for (const side of [-1, 1]) {
    const longBorder = new THREE.Mesh(hatchBorderGeometryLong, towerLadderMaterial);
    longBorder.position.z = side * 0.52;
    hatch.add(longBorder);
    const shortBorder = new THREE.Mesh(hatchBorderGeometryShort, towerLadderMaterial);
    shortBorder.position.x = side * 0.64;
    hatch.add(shortBorder);
  }
  scene.add(hatch);
  towerLadders.push({
    tower,
    baseX: ladder.position.x + climbOffsetX,
    baseZ: ladder.position.z + climbOffsetZ,
    topX: hatchCenterX + climbOffsetX,
    topZ: hatchCenterZ + climbOffsetZ,
  });

  for (let merlon = 0; merlon < CENTRAL_TOWER_MERLON_COUNT; merlon += 1) {
    const angle = (merlon / CENTRAL_TOWER_MERLON_COUNT) * Math.PI * 2;
    const merlonX = x + Math.cos(angle) * CENTRAL_TOWER_MERLON_RADIUS * fortificationScale;
    const merlonZ = z + Math.sin(angle) * CENTRAL_TOWER_MERLON_RADIUS * fortificationScale;
    const merlonY = towerTopY + CENTRAL_TOWER_MERLON_HEIGHT / 2;
    wallTransform.position.set(
      merlonX,
      merlonY,
      merlonZ,
    );
    wallTransform.rotation.set(0, angle, 0);
    wallTransform.updateMatrix();
    towerCrenels.setMatrixAt(towerCrenelIndex, wallTransform.matrix);
    towerCrenelIndex += 1;
    addWallCollisionBox(
      merlonX,
      merlonZ,
      CENTRAL_TOWER_MERLON_WIDTH * fortificationScale / 2,
      CENTRAL_TOWER_MERLON_WIDTH * fortificationScale / 2,
      merlonY - CENTRAL_TOWER_MERLON_HEIGHT / 2,
      merlonY + CENTRAL_TOWER_MERLON_HEIGHT / 2,
    );
  }
}
towerCrenels.count = towerCrenelIndex;
for (const instances of [towerBaseBodies, towerUpperBodies, towerCaps, towerCrenels]) {
  instances.instanceMatrix.needsUpdate = true;
  instances.frustumCulled = false;
  scene.add(instances);
}
towerCaps.visible = false;

const gateZ = -wallEdge;
const gateControlZ = gateZ + wallThickness / 2 + fortificationScale + 0.6;
const gateFaceZ = gateZ - wallThickness / 2 - 0.55 * gateUnit;
const gateDoors = [];
const gateDoorTopY = 13 * gateUnit;
const gateBridgeHeight = wallTopY - gateDoorTopY;

const gateBridge = new THREE.Mesh(
  new THREE.BoxGeometry(31 * gateUnit, gateBridgeHeight, wallThickness + gateUnit),
  wallCoreMaterial,
);
gateBridge.position.set(0, gateDoorTopY + gateBridgeHeight / 2, gateZ);
gateBridge.castShadow = true;
gateBridge.receiveShadow = true;
scene.add(gateBridge);
addWallCollisionBox(
  gateBridge.position.x,
  gateBridge.position.z,
  31 * gateUnit / 2,
  (wallThickness + gateUnit) / 2,
  gateDoorTopY,
  wallTopY,
);

const gateParapetBases = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, parapetBaseHeight, 1),
  wallCoreMaterial,
  2,
);
const gateBridgeMerlonCount = Math.ceil((31 * gateUnit) / merlonPitch);
const gateBridgeCrenels = new THREE.InstancedMesh(
  new THREE.BoxGeometry(merlonWidth, merlonHeight, parapetWidth),
  wallCoreMaterial,
  gateBridgeMerlonCount * 2,
);
let gateBridgeCrenelIndex = 0;
const gateBridgeMerlonPitch = (31 * gateUnit) / gateBridgeMerlonCount;
for (const side of [-1, 1]) {
  const parapetZ = gateZ + side * parapetCenterOffset;
  addWallCollisionBox(
    0,
    parapetZ,
    (31 * gateUnit) / 2,
    parapetWidth / 2,
    wallTopY,
    wallTopY + parapetBaseHeight,
  );
  wallTransform.position.set(0, wallTopY + parapetBaseHeight / 2, parapetZ);
  wallTransform.rotation.set(0, 0, 0);
  wallTransform.scale.set(31 * gateUnit, 1, parapetWidth);
  wallTransform.updateMatrix();
  gateParapetBases.setMatrixAt(side > 0 ? 1 : 0, wallTransform.matrix);

  for (let index = 0; index < gateBridgeMerlonCount; index += 1) {
    const along = -15.5 * gateUnit + (index + 0.5) * gateBridgeMerlonPitch;
    const merlonY = wallTopY + parapetBaseHeight + merlonHeight / 2;
    addWallCollisionBox(
      along,
      parapetZ,
      merlonWidth / 2,
      parapetWidth / 2,
      merlonY - merlonHeight / 2,
      merlonY + merlonHeight / 2,
    );
    wallTransform.position.set(
      along,
      merlonY,
      parapetZ,
    );
    wallTransform.scale.set(1, 1, 1);
    wallTransform.updateMatrix();
    gateBridgeCrenels.setMatrixAt(gateBridgeCrenelIndex, wallTransform.matrix);
    gateBridgeCrenelIndex += 1;
  }
}
gateParapetBases.instanceMatrix.needsUpdate = true;
gateParapetBases.castShadow = true;
gateParapetBases.receiveShadow = true;
gateBridgeCrenels.count = gateBridgeCrenelIndex;
gateBridgeCrenels.instanceMatrix.needsUpdate = true;
gateBridgeCrenels.castShadow = true;
gateBridgeCrenels.receiveShadow = true;
scene.add(gateParapetBases, gateBridgeCrenels);

const gateJambMaterial = new THREE.MeshStandardMaterial({ color: "#858074", roughness: 0.93 });
for (const side of [-1, 1]) {
  const jamb = new THREE.Mesh(
    new THREE.BoxGeometry(3 * gateUnit, gateDoorTopY, wallThickness + gateUnit),
    gateJambMaterial,
  );
  jamb.position.set(side * 13 * gateUnit, gateDoorTopY / 2, gateZ);
  addWallCollisionBox(
    jamb.position.x,
    jamb.position.z,
    1.5 * gateUnit,
    (wallThickness + gateUnit) / 2,
    0,
    14.5 * gateUnit,
  );
  jamb.castShadow = true;
  jamb.receiveShadow = true;
  scene.add(jamb);
}

const gateOpeningHalfWidth = (13 - 1.5) * gateUnit;
rainWeather?.registerRainOccluderVolume({
  centerX: 0,
  centerZ: gateZ,
  halfWidth: gateOpeningHalfWidth,
  halfDepth: (wallThickness + gateUnit) / 2,
  rotationCosine: 1,
  rotationSine: 0,
  height: gateDoorTopY,
});
const gateLeafWidth = getCentralGateLeafWidth(gateUnit);
const gateDoorDepth = 1.05 * gateUnit;
const gateDoorInset = 0.55 * gateUnit;
const gateWoodMaterial = new THREE.MeshStandardMaterial({ color: "#4b3022", roughness: 0.88 });
for (const side of [-1, 1]) {
  const hingeSeal = new THREE.Mesh(
    new THREE.BoxGeometry(0.34 * gateUnit, 13.15 * gateUnit, gateDoorDepth * 1.12),
    gateWoodMaterial,
  );
  hingeSeal.position.set(
    side * gateOpeningHalfWidth,
    6.575 * gateUnit,
    gateFaceZ + gateDoorInset,
  );
  hingeSeal.castShadow = true;
  hingeSeal.receiveShadow = true;
  scene.add(hingeSeal);
}

const gateWoodColors = ["#69452d", "#765035", "#583924", "#80583a"].map((color) => new THREE.Color(color));
const gateMetalMaterial = new THREE.MeshStandardMaterial({ color: "#434644", metalness: 0.72, roughness: 0.36 });
for (const side of [-1, 1]) {
  const door = new THREE.Group();
  door.position.set(side * gateOpeningHalfWidth, 0, gateFaceZ + gateDoorInset);
  door.userData.side = side;
  door.userData.baseX = door.position.x;
  door.userData.baseZ = door.position.z;
  gateDoors.push(door);
  const leaf = new THREE.Mesh(
    new THREE.BoxGeometry(gateLeafWidth, 13 * gateUnit, gateDoorDepth),
    gateWoodMaterial,
  );
  const leafCenterX = -side * gateLeafWidth / 2;
  leaf.position.set(leafCenterX, 6.5 * gateUnit, 0);
  leaf.castShadow = true;
  leaf.receiveShadow = true;
  door.add(leaf);

  const gatePlanks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(gateLeafWidth / 15, 12.7 * gateUnit, 0.2 * gateUnit),
    new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.88 }),
    30,
  );
  const plankColors = Array.from(
    { length: 15 },
    () => gateWoodColors[Math.floor(random() * gateWoodColors.length)],
  );
  for (let face = 0; face < 2; face += 1) {
    const faceDirection = face === 0 ? 1 : -1;
    for (let index = 0; index < 15; index += 1) {
      const plankX = -side * (index + 0.5) * (gateLeafWidth / 15);
      const plankIndex = face * 15 + index;
      wallTransform.position.set(
        2 * leafCenterX - plankX,
        6.5 * gateUnit,
        faceDirection * (gateDoorDepth / 2 + 0.11 * gateUnit),
      );
      wallTransform.rotation.set(0, 0, 0);
      wallTransform.scale.set(1, 1, 1);
      wallTransform.updateMatrix();
      gatePlanks.setMatrixAt(plankIndex, wallTransform.matrix);
      gatePlanks.setColorAt(plankIndex, plankColors[index]);
    }
  }
  gatePlanks.instanceMatrix.needsUpdate = true;
  if (gatePlanks.instanceColor) gatePlanks.instanceColor.needsUpdate = true;
  door.add(gatePlanks);

  const gateBands = new THREE.InstancedMesh(
    new THREE.BoxGeometry(gateLeafWidth * 0.98, 0.42 * gateUnit, 0.35 * gateUnit),
    gateMetalMaterial,
    6,
  );
  for (let face = 0; face < 2; face += 1) {
    const faceDirection = face === 0 ? 1 : -1;
    for (let index = 0; index < 3; index += 1) {
      const bandIndex = face * 3 + index;
      wallTransform.position.set(
        leafCenterX,
        (2.4 + index * 4.1) * gateUnit,
        faceDirection * (gateDoorDepth / 2 + 0.28 * gateUnit),
      );
      wallTransform.rotation.set(0, 0, 0);
      wallTransform.scale.set(1, 1, 1);
      wallTransform.updateMatrix();
      gateBands.setMatrixAt(bandIndex, wallTransform.matrix);
    }
  }
  gateBands.instanceMatrix.needsUpdate = true;
  door.add(gateBands);

  for (const faceDirection of [1, -1]) {
    for (const angle of [-Math.PI / 4, Math.PI / 4]) {
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(gateLeafWidth, 0.36 * gateUnit, 0.34 * gateUnit),
        gateMetalMaterial,
      );
      brace.position.set(
        leafCenterX,
        6.5 * gateUnit,
        faceDirection * (gateDoorDepth / 2 + 0.29 * gateUnit),
      );
      brace.rotation.z = angle;
      door.add(brace);
    }
  }

  for (const faceDirection of [1, -1]) {
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.42 * gateUnit, 0.08 * gateUnit, 6, 12),
      new THREE.MeshStandardMaterial({ color: "#b28a52", metalness: 0.66, roughness: 0.34 }),
    );
    handle.position.set(
      2 * leafCenterX + side * 0.8 * gateUnit,
      6.2 * gateUnit,
      faceDirection * (gateDoorDepth / 2 + 0.48 * gateUnit),
    );
    door.add(handle);
  }
  scene.add(door);
}

const gateDebris = new THREE.Group();
const gateDebrisWoodMaterials = gateWoodColors.map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.94 }),
);
for (let index = 0; index < 28; index += 1) {
  const length = 0.5 + random() * 1.4;
  const thickness = 0.055 + random() * 0.045;
  const fragment = new THREE.Mesh(
    new THREE.BoxGeometry(length, thickness, thickness),
    gateDebrisWoodMaterials[Math.floor(random() * gateDebrisWoodMaterials.length)],
  );
  fragment.position.set(
    (random() - 0.5) * 8.2,
    thickness / 2 + random() * 0.12,
    gateFaceZ - 0.35 * gateUnit + (random() - 0.5) * 1.8,
  );
  fragment.rotation.set(
    (random() - 0.5) * 0.35,
    random() * Math.PI,
    (random() - 0.5) * 0.45,
  );
  fragment.castShadow = true;
  fragment.receiveShadow = true;
  fragment.userData.velocity = new THREE.Vector3(
    0,
    1.2 + random() * 1.8,
    0,
  );
  fragment.userData.launchVelocity = fragment.userData.velocity.clone();
  fragment.userData.spin = new THREE.Vector3(
    (random() - 0.5) * 5,
    (random() - 0.5) * 5,
    (random() - 0.5) * 5,
  );
  fragment.userData.origin = fragment.position.clone();
  gateDebris.add(fragment);
}
for (let index = 0; index < 8; index += 1) {
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(0.35 + random() * 0.45, 0.035, 0.08),
    gateMetalMaterial,
  );
  strip.position.set(
    (random() - 0.5) * 8,
    0.06 + random() * 0.16,
    gateFaceZ - 0.35 * gateUnit + (random() - 0.5) * 1.6,
  );
  strip.rotation.y = random() * Math.PI;
  strip.userData.velocity = new THREE.Vector3(
    0,
    1 + random() * 1.2,
    0,
  );
  strip.userData.launchVelocity = strip.userData.velocity.clone();
  strip.userData.spin = new THREE.Vector3(
    (random() - 0.5) * 4,
    (random() - 0.5) * 4,
    (random() - 0.5) * 4,
  );
  strip.userData.origin = strip.position.clone();
  gateDebris.add(strip);
}
gateDebris.visible = false;
scene.add(gateDebris);

const torchLights = [];
const torchFlames = [];
const wallTorchMetalMaterial = new THREE.MeshStandardMaterial({
  color: "#4d3828",
  roughness: 0.68,
  metalness: 0.55,
});

const centralTowerLadderTorches = createCentralTowerLadderTorches({
  ladders: towerLadders,
  wallTopY,
  towerRadiusAt,
  wallThickness: towerInwardWallExtra,
  metalMaterial: wallTorchMetalMaterial,
});
scene.add(centralTowerLadderTorches.root);
torchFlames.push(...centralTowerLadderTorches.flames);
await window.updateLoadingProgress(5, "塔樓與城門完成，正在建造中央城堡");

function addWallTorch(
  parent,
  x,
  y,
  z,
  rotationY,
  scale = 1,
) {
  const torch = new THREE.Group();
  torch.position.set(x, y, z);
  torch.rotation.y = rotationY;
  torch.scale.setScalar(scale);

  const backPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.62, 0.12),
    wallTorchMetalMaterial,
  );
  backPlate.position.set(0, -0.1, 0.02);
  backPlate.castShadow = true;
  torch.add(backPlate);
  const mountingArm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.4, 7),
    wallTorchMetalMaterial,
  );
  mountingArm.position.set(0, 0.02, -0.18);
  mountingArm.rotation.x = Math.PI / 2;
  mountingArm.castShadow = true;
  torch.add(mountingArm);
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.07, 0.58, 7),
    wallTorchMetalMaterial,
  );
  handle.position.set(0, 0, -0.22);
  handle.rotation.x = -0.28;
  handle.castShadow = true;
  torch.add(handle);
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.1, 0.12, 10, 1, false),
    wallTorchMetalMaterial,
  );
  bowl.position.set(0, 0.31, -0.3);
  bowl.castShadow = true;
  torch.add(bowl);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.58, 7),
    new THREE.MeshBasicMaterial({
      color: "#ff9b4a",
      toneMapped: false,
    }),
  );
  flame.position.set(0, 0.66, -0.3);
  flame.userData.baseY = flame.position.y;
  flame.userData.phase = torchFlames.length * 1.37 + random() * 0.5;
  torch.add(flame);
  torchFlames.push(flame);

  const torchLight = new THREE.PointLight("#ffb35f", 12, 38 * scale);
  torchLight.position.copy(flame.position);
  torch.add(torchLight);
  torchLights.push(torchLight);
  parent.add(torch);
  return torch;
}

for (const side of [-1, 1]) {
  const jambInnerX = side * (13 - 1.5) * gateUnit;
  addWallTorch(
    scene,
    jambInnerX - side * 0.03,
    2.45,
    gateZ,
    side * Math.PI / 2,
    0.9,
  );
}
for (const side of [-1, 1]) {
  const tower = towerPositions.find(
    (position) =>
      position.z === -wallEdge &&
      Math.abs(position.x - side * 20 * fortificationScale) < 0.01,
  );
  if (!tower) continue;
  const normalX = -side / Math.SQRT2;
  const normalZ = -1 / Math.SQRT2;
  const torchY = 3;
  const mountRadius = towerRadiusAt(torchY) + 0.08;
  addWallTorch(
    scene,
    tower.x + normalX * mountRadius,
    torchY,
    tower.z + normalZ * mountRadius,
    Math.atan2(-normalX, -normalZ),
    1,
  );
}
for (const tower of towerPositions) {
  const inwardDistance = Math.hypot(tower.x, tower.z) || 1;
  const inwardX = -tower.x / inwardDistance;
  const inwardZ = -tower.z / inwardDistance;
  const torchY = wallTopY + 2.2;
  const torchMountRadius = towerRadiusAt(torchY) + 0.02;
  addWallTorch(
    scene,
    tower.x + inwardX * torchMountRadius,
    torchY,
    tower.z + inwardZ * torchMountRadius,
    Math.atan2(-inwardX, -inwardZ),
    1.35,
  );
}
for (const run of wallRuns) {
  if (run.axis === "x" && run.fixed === wallEdge) continue;
  const start = run.start + 24;
  const end = run.end - 24;
  if (end < start) continue;
  const spacing = 36;
  const count = Math.max(1, Math.floor((end - start) / spacing));
  for (let index = 0; index <= count; index += 1) {
    const along = THREE.MathUtils.lerp(start, end, index / count);
    const interiorWallOffset = wallThickness / 2;
    if (run.axis === "x") {
      const facesInterior = run.fixed < 0 ? Math.PI : 0;
      addWallTorch(
        scene,
        along,
        wallTopY - 4.2,
        run.fixed + (run.fixed < 0 ? interiorWallOffset : -interiorWallOffset),
        facesInterior,
      );
    } else {
      const facesInterior = run.fixed < 0 ? -Math.PI / 2 : Math.PI / 2;
      addWallTorch(
        scene,
        run.fixed + (run.fixed < 0 ? interiorWallOffset : -interiorWallOffset),
        wallTopY - 4.2,
        along,
        facesInterior,
      );
    }
  }
}
const soldierTorchLights = Array.from({ length: 6 }, () => {
  const light = new THREE.PointLight("#ffb35f", 0, 20, 1.25);
  light.visible = true;
  light.userData.npcIndex = -1;
  scene.add(light);
  return light;
});

function clearSoldierTorchLight(npc) {
  const light = soldierTorchLights.find(
    (candidate) => candidate.userData.npcIndex === npc.index,
  );
  if (!light) return;
  light.intensity = 0;
  light.userData.npcIndex = -1;
}

const courtyardStructureCollisionBoxes = [];
const kitchenCollisionBoxStart = courtyardStructureCollisionBoxes.length;
const courtyardFireFlames = [];
const courtyardKitchen = new THREE.Group();
const kitchenCenter = { x: -13, z: -12 };
const kitchenWidth = 11;
const kitchenDepth = 8;
const kitchenWallThickness = 0.55;
const kitchenWallHeight = 3.8;
const kitchenDoorWidth = 2.4;
const kitchenDoorHeight = 2.85;
let kitchenMealStock = 0;
const kitchenDoorApproachPoint = { x: -7.6, z: -12 };
const kitchenDoorThresholdPoint = { x: -9.6, z: -12 };
const kitchenCookingPoint = { x: -14.05, z: -10.1, heading: Math.PI / 2 };

function addCourtyardCollisionMesh(
  parent,
  geometry,
  material,
  x,
  y,
  z,
  rotationY = 0,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotationY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  const halfX = geometry.parameters.width / 2;
  const halfZ = geometry.parameters.depth / 2;
  const rotatedHalfX =
    Math.abs(Math.cos(rotationY)) * halfX + Math.abs(Math.sin(rotationY)) * halfZ;
  const rotatedHalfZ =
    Math.abs(Math.sin(rotationY)) * halfX + Math.abs(Math.cos(rotationY)) * halfZ;
  courtyardStructureCollisionBoxes.push({
    minX: x - rotatedHalfX,
    maxX: x + rotatedHalfX,
    minZ: z - rotatedHalfZ,
    maxZ: z + rotatedHalfZ,
    minY: y - geometry.parameters.height / 2,
    maxY: y + geometry.parameters.height / 2,
  });
  return mesh;
}

const kitchenPlasterMaterial = new THREE.MeshStandardMaterial({
  color: "#9b8b70",
  roughness: 1,
});
const kitchenStoneMaterial = new THREE.MeshStandardMaterial({
  color: "#665f52",
  roughness: 0.98,
});
const kitchenTimberMaterial = new THREE.MeshStandardMaterial({
  color: "#4b3020",
  roughness: 0.92,
});
const kitchenRoofMaterial = new THREE.MeshStandardMaterial({
  color: "#66452f",
  roughness: 0.98,
});
const kitchenFloorMaterial = new THREE.MeshStandardMaterial({
  color: "#766b58",
  roughness: 1,
});

const kitchenFloor = new THREE.Mesh(
  new THREE.BoxGeometry(kitchenWidth - 0.35, 0.12, kitchenDepth - 0.35),
  kitchenFloorMaterial,
);
kitchenFloor.position.set(kitchenCenter.x, 0.02, kitchenCenter.z);
kitchenFloor.receiveShadow = true;
courtyardKitchen.add(kitchenFloor);

const kitchenFrontZ = kitchenCenter.z + kitchenDepth / 2;
const frontSegmentWidth = (kitchenWidth - kitchenDoorWidth) / 2;
for (const side of [-1, 1]) {
  addCourtyardCollisionMesh(
    courtyardKitchen,
    new THREE.BoxGeometry(frontSegmentWidth, kitchenWallHeight, kitchenWallThickness),
    kitchenPlasterMaterial,
    kitchenCenter.x + side * (kitchenDoorWidth / 2 + frontSegmentWidth / 2),
    kitchenWallHeight / 2,
    kitchenFrontZ,
  );
}
addCourtyardCollisionMesh(
  courtyardKitchen,
  new THREE.BoxGeometry(kitchenWidth, kitchenWallHeight, kitchenWallThickness),
  kitchenPlasterMaterial,
  kitchenCenter.x,
  kitchenWallHeight / 2,
  kitchenCenter.z - kitchenDepth / 2,
);
for (const side of [-1, 1]) {
  addCourtyardCollisionMesh(
    courtyardKitchen,
    new THREE.BoxGeometry(kitchenWallThickness, kitchenWallHeight, kitchenDepth),
    kitchenPlasterMaterial,
    kitchenCenter.x + side * kitchenWidth / 2,
    kitchenWallHeight / 2,
    kitchenCenter.z,
  );
}
addCourtyardCollisionMesh(
  courtyardKitchen,
  new THREE.BoxGeometry(
    kitchenDoorWidth + kitchenWallThickness,
    kitchenWallHeight - kitchenDoorHeight,
    kitchenWallThickness + 0.12,
  ),
  kitchenTimberMaterial,
  kitchenCenter.x,
  (kitchenWallHeight + kitchenDoorHeight) / 2,
  kitchenFrontZ,
);

for (const side of [-1, 1]) {
  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, kitchenDoorHeight + 0.18, 0.72),
    kitchenTimberMaterial,
  );
  post.position.set(
    kitchenCenter.x + side * (kitchenDoorWidth / 2 + 0.08),
    (kitchenDoorHeight + 0.18) / 2,
    kitchenFrontZ + 0.08,
  );
  post.castShadow = true;
  courtyardKitchen.add(post);
}
for (const side of [-1, 1]) {
  addWallTorch(
    courtyardKitchen,
    kitchenCenter.x + side * (kitchenDoorWidth / 2 + 0.85),
    2.25,
    kitchenFrontZ + 0.34,
    Math.PI,
    0.9,
  );
}
const doorwayLintel = new THREE.Mesh(
  new THREE.BoxGeometry(kitchenDoorWidth + 0.65, 0.3, 0.72),
  kitchenTimberMaterial,
);
doorwayLintel.position.set(kitchenCenter.x, kitchenDoorHeight, kitchenFrontZ + 0.02);
doorwayLintel.castShadow = true;
courtyardKitchen.add(doorwayLintel);

for (const side of [-1, 1]) {
  const verticalBeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, kitchenWallHeight, 0.14),
    kitchenTimberMaterial,
  );
  verticalBeam.position.set(
    kitchenCenter.x + side * (kitchenWidth / 2 - 0.08),
    kitchenWallHeight / 2,
    kitchenFrontZ + kitchenWallThickness / 2,
  );
  verticalBeam.castShadow = true;
  courtyardKitchen.add(verticalBeam);
}
for (const zOffset of [-kitchenDepth / 2, 0, kitchenDepth / 2]) {
  const wallBand = new THREE.Mesh(
    new THREE.BoxGeometry(kitchenWidth + 0.1, 0.18, 0.16),
    kitchenTimberMaterial,
  );
  wallBand.position.set(kitchenCenter.x, 3.2, kitchenCenter.z + zOffset);
  wallBand.castShadow = true;
  courtyardKitchen.add(wallBand);
}

const roofRise = 2.1;
const roofSlopeLength = Math.hypot(kitchenWidth / 2, roofRise);
const roofAngle = Math.atan2(roofRise, kitchenWidth / 2);
for (const side of [-1, 1]) {
  const roofHalf = new THREE.Mesh(
    new THREE.BoxGeometry(roofSlopeLength + 0.7, 0.2, kitchenDepth + 1.2),
    kitchenRoofMaterial,
  );
  roofHalf.position.set(
    kitchenCenter.x + side * kitchenWidth / 4,
    kitchenWallHeight + roofRise / 2,
    kitchenCenter.z,
  );
  roofHalf.rotation.z = -side * roofAngle;
  roofHalf.userData.rainOccluder = true;
  roofHalf.castShadow = true;
  roofHalf.receiveShadow = true;
  courtyardKitchen.add(roofHalf);
}

const gableShape = new THREE.Shape();
gableShape.moveTo(-kitchenWidth / 2, 0);
gableShape.lineTo(0, roofRise);
gableShape.lineTo(kitchenWidth / 2, 0);
gableShape.closePath();
const gableGeometry = new THREE.ExtrudeGeometry(gableShape, {
  depth: kitchenWallThickness,
  bevelEnabled: false,
});
for (const side of [-1, 1]) {
  const gable = new THREE.Mesh(gableGeometry, kitchenPlasterMaterial);
  gable.position.set(
    kitchenCenter.x,
    kitchenWallHeight,
    side > 0
      ? kitchenCenter.z + kitchenDepth / 2 - kitchenWallThickness / 2
      : kitchenCenter.z - kitchenDepth / 2 - kitchenWallThickness / 2,
  );
  gable.castShadow = true;
  gable.receiveShadow = true;
  courtyardKitchen.add(gable);
}
for (let tier = 0; tier < 4; tier += 1) {
  const tierHeight = roofRise / 4;
  const upperProgress = (tier + 1) / 4;
  const lowerProgress = tier / 4;
  const tierWidth =
    kitchenWidth * (1 - (upperProgress + lowerProgress) / 2);
  for (const side of [-1, 1]) {
    courtyardStructureCollisionBoxes.push({
      minX: kitchenCenter.x - tierWidth / 2,
      maxX: kitchenCenter.x + tierWidth / 2,
      minZ:
        side > 0
          ? kitchenCenter.z + kitchenDepth / 2 - kitchenWallThickness / 2
          : kitchenCenter.z - kitchenDepth / 2 - kitchenWallThickness / 2,
      maxZ:
        side > 0
          ? kitchenCenter.z + kitchenDepth / 2 + kitchenWallThickness / 2
          : kitchenCenter.z - kitchenDepth / 2 + kitchenWallThickness / 2,
      minY: kitchenWallHeight + tier * tierHeight,
      maxY: kitchenWallHeight + (tier + 1) * tierHeight,
    });
  }
}

const kitchenCounter = new THREE.Mesh(
  new THREE.BoxGeometry(3.5, 1.05, 0.9),
  kitchenTimberMaterial,
);
kitchenCounter.position.set(kitchenCenter.x - 2.4, 0.52, kitchenCenter.z - 2.1);
kitchenCounter.castShadow = true;
kitchenCounter.receiveShadow = true;
courtyardKitchen.add(kitchenCounter);

const cookingPotMetalMaterial = new THREE.MeshStandardMaterial({
  color: "#242422",
  roughness: 0.72,
  metalness: 0.62,
});
addWallTorch(
  courtyardKitchen,
  kitchenCenter.x - kitchenWidth / 2 + 0.2,
  2.35,
  kitchenCenter.z - 1.15,
  -Math.PI / 2,
  0.95,
);
const cookingPot = new THREE.Mesh(
  new THREE.CylinderGeometry(0.46, 0.35, 0.48, 16, 1, false),
  cookingPotMetalMaterial,
);
cookingPot.position.set(kitchenCounter.position.x, 1.32, kitchenCounter.position.z);
cookingPot.castShadow = true;
cookingPot.receiveShadow = true;
courtyardKitchen.add(cookingPot);
const cookingPotRim = new THREE.Mesh(
  new THREE.TorusGeometry(0.45, 0.045, 6, 20),
  cookingPotMetalMaterial,
);
cookingPotRim.position.set(
  cookingPot.position.x,
  cookingPot.position.y + 0.23,
  cookingPot.position.z,
);
cookingPotRim.rotation.x = Math.PI / 2;
cookingPotRim.castShadow = true;
courtyardKitchen.add(cookingPotRim);
for (const side of [-1, 1]) {
  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.025, 5, 12, Math.PI),
    cookingPotMetalMaterial,
  );
  handle.position.set(
    cookingPot.position.x + side * 0.49,
    cookingPot.position.y + 0.05,
    cookingPot.position.z,
  );
  handle.rotation.z = -side * Math.PI / 2;
  handle.castShadow = true;
  courtyardKitchen.add(handle);
}
const stewSurface = new THREE.Mesh(
  new THREE.CircleGeometry(0.39, 20),
  new THREE.MeshStandardMaterial({
    color: "#6f3f1f",
    roughness: 0.9,
  }),
);
stewSurface.position.set(
  cookingPot.position.x,
  cookingPot.position.y + 0.235,
  cookingPot.position.z,
);
stewSurface.rotation.x = -Math.PI / 2;
courtyardKitchen.add(stewSurface);

const kitchenTable = new THREE.Mesh(
  new THREE.BoxGeometry(3.2, 0.16, 1.45),
  kitchenTimberMaterial,
);
kitchenTable.position.set(kitchenCenter.x + 1.5, 1.05, kitchenCenter.z + 0.15);
kitchenTable.castShadow = true;
kitchenTable.receiveShadow = true;
courtyardKitchen.add(kitchenTable);
for (const xOffset of [-1.25, 1.25]) {
  for (const zOffset of [-0.5, 0.5]) {
    const tableLeg = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.02, 0.16),
      kitchenTimberMaterial,
    );
    tableLeg.position.set(
      kitchenTable.position.x + xOffset,
      0.52,
      kitchenTable.position.z + zOffset,
    );
    tableLeg.castShadow = true;
    courtyardKitchen.add(tableLeg);
  }
}
const chimney = new THREE.Mesh(
  new THREE.BoxGeometry(1.35, 3.2, 1.35),
  kitchenStoneMaterial,
);
chimney.position.set(
  kitchenCenter.x - 2.7,
  kitchenWallHeight + 0.7,
  kitchenCenter.z - kitchenDepth / 2 + 0.85,
);
chimney.castShadow = true;
courtyardKitchen.add(chimney);

const kitchenDetails = createCentralKitchenDetails({
  width: kitchenWidth,
  depth: kitchenDepth,
  wallHeight: kitchenWallHeight,
  wallThickness: kitchenWallThickness,
  doorWidth: kitchenDoorWidth,
  roofRise,
  plasterMaterial: kitchenPlasterMaterial,
  roofMaterial: kitchenRoofMaterial,
  stoneMaterial: kitchenStoneMaterial,
  timberMaterial: kitchenTimberMaterial,
});
kitchenDetails.root.position.set(kitchenCenter.x, 0, kitchenCenter.z);
courtyardKitchen.add(kitchenDetails.root);

const kitchenCollisionBoxEnd = courtyardStructureCollisionBoxes.length;
for (const child of courtyardKitchen.children) {
  child.position.x -= kitchenCenter.x;
  child.position.z -= kitchenCenter.z;
}
courtyardKitchen.position.set(kitchenCenter.x, 0, kitchenCenter.z);
courtyardKitchen.rotation.y = Math.PI / 2;
for (
  let index = kitchenCollisionBoxStart;
  index < kitchenCollisionBoxEnd;
  index += 1
) {
  const box = courtyardStructureCollisionBoxes[index];
  const localMinX = box.minX - kitchenCenter.x;
  const localMaxX = box.maxX - kitchenCenter.x;
  const localMinZ = box.minZ - kitchenCenter.z;
  const localMaxZ = box.maxZ - kitchenCenter.z;
  box.minX = kitchenCenter.x + localMinZ;
  box.maxX = kitchenCenter.x + localMaxZ;
  box.minZ = kitchenCenter.z - localMaxX;
  box.maxZ = kitchenCenter.z - localMinX;
}

const fireGroup = new THREE.Group();
const fireCenter = new THREE.Vector3(-17, 0, -22);
const fireStoneMaterial = new THREE.MeshStandardMaterial({
  color: "#6c6659",
  roughness: 1,
});
const fireLogMaterial = new THREE.MeshStandardMaterial({
  color: "#3d2718",
  roughness: 1,
});
const fireOuterRadius = 1.25;
for (let index = 0; index < 14; index += 1) {
  const angle = (index / 14) * Math.PI * 2;
  const stone = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.32 + (index % 3) * 0.025, 0),
    fireStoneMaterial,
  );
  stone.position.set(
    fireCenter.x + Math.cos(angle) * fireOuterRadius,
    0.28,
    fireCenter.z + Math.sin(angle) * fireOuterRadius,
  );
  stone.scale.y = 0.62;
  stone.rotation.set(random(), angle, random() * 0.4);
  stone.castShadow = true;
  stone.receiveShadow = true;
  fireGroup.add(stone);
}
for (const rotationY of [Math.PI / 4, -Math.PI / 4]) {
  const log = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.16, 1.45, 8),
    fireLogMaterial,
  );
  log.position.set(fireCenter.x, 0.25, fireCenter.z);
  log.rotation.set(0, rotationY, Math.PI / 2);
  log.castShadow = true;
  fireGroup.add(log);
}
courtyardStructureCollisionBoxes.push({
  minX: fireCenter.x - 0.9,
  maxX: fireCenter.x + 0.9,
  minZ: fireCenter.z - 0.9,
  maxZ: fireCenter.z + 0.9,
  minY: 0,
  maxY: 0.95,
});
const flameMaterials = [
  new THREE.MeshBasicMaterial({
    color: "#ffcf55",
    transparent: true,
    opacity: 0.92,
    toneMapped: false,
  }),
  new THREE.MeshBasicMaterial({
    color: "#ff722e",
    transparent: true,
    opacity: 0.82,
    toneMapped: false,
  }),
  new THREE.MeshBasicMaterial({
    color: "#fff2ad",
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  }),
];
for (let index = 0; index < 5; index += 1) {
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.21 - index * 0.022, 0.68 + (index % 2) * 0.14, 7),
    flameMaterials[index % flameMaterials.length],
  );
  flame.position.set(
    fireCenter.x + Math.sin(index * 2.1) * 0.24,
    0.62 + (index % 2) * 0.1,
    fireCenter.z + Math.cos(index * 1.7) * 0.22,
  );
  flame.userData = {
    baseScaleX: 1 - index * 0.06,
    baseScaleY: 0.9 + index * 0.05,
    baseY: flame.position.y,
    phase: index * 1.37,
  };
  fireGroup.add(flame);
  courtyardFireFlames.push(flame);
}
const courtyardFireLight = new THREE.PointLight("#ff8a38", 6.5, 40, 1.7);
courtyardFireLight.position.set(fireCenter.x, 1.05, fireCenter.z);
fireGroup.add(courtyardFireLight);

const fireSeatPoints = [];
const fireBenches = [];
const fireFurnitureMaterial = new THREE.MeshStandardMaterial({
  color: "#5a3c26",
  roughness: 0.94,
});

function addFireSeat(x, z, angle, occupiedWidth = 0.72) {
  const outwardX = x - fireCenter.x;
  const outwardZ = z - fireCenter.z;
  const outwardLength = Math.hypot(outwardX, outwardZ) || 1;
  const outwardDirectionX = outwardX / outwardLength;
  const outwardDirectionZ = outwardZ / outwardLength;
  const heading = Math.atan2(
    -(fireCenter.x - x),
    -(fireCenter.z - z),
  );
  fireSeatPoints.push({
    x,
    z,
    heading,
    sitX: x - outwardDirectionX * 0.32,
    sitZ: z - outwardDirectionZ * 0.32,
    approachX: x - outwardDirectionX * 0.95,
    approachZ: z - outwardDirectionZ * 0.95,
    exitX: x + outwardDirectionX * 1.2,
    exitZ: z + outwardDirectionZ * 1.2,
    occupiedBy: -1,
    width: occupiedWidth,
  });
}

function addFireBench(x, z, angle, length = 2.7) {
  const bench = createCampfireBench(fireFurnitureMaterial, length);
  bench.position.set(x, 0, z);
  bench.rotation.y = angle;
  fireGroup.add(bench);
  fireBenches.push(bench);
  for (const offset of [-0.65, 0.65]) {
    addFireSeat(
      x + Math.cos(angle) * offset,
      z + Math.sin(angle) * offset,
      angle,
    );
  }
}

function addFireChair(x, z, angle) {
  addCourtyardCollisionMesh(
    fireGroup,
    new THREE.BoxGeometry(0.78, 0.18, 0.68),
    fireFurnitureMaterial,
    x,
    0.58,
    z,
    angle,
  );
  courtyardStructureCollisionBoxes[
    courtyardStructureCollisionBoxes.length - 1
  ].walkableSurface = true;
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      const localX = sideX * 0.28;
      const localZ = sideZ * 0.22;
      addCourtyardCollisionMesh(
        fireGroup,
        new THREE.BoxGeometry(0.13, 0.58, 0.13),
        fireFurnitureMaterial,
        x + Math.cos(angle) * localX - Math.sin(angle) * localZ,
        0.29,
        z + Math.sin(angle) * localX + Math.cos(angle) * localZ,
        angle,
      );
    }
  }
  addFireSeat(x, z, angle);
}

addFireBench(fireCenter.x, fireCenter.z + 3.25, Math.PI);
addFireBench(fireCenter.x, fireCenter.z - 3.25, 0);
addFireChair(fireCenter.x + 3.1, fireCenter.z, Math.PI / 2);
addFireChair(fireCenter.x - 3.1, fireCenter.z, -Math.PI / 2);

const lordCastle = new THREE.Group();
const castleCenter = { x: 0, z: 20 };
const castleWidth = 16;
const castleDepth = 10;
const castleWallThickness = 0.9;
const castleSideWallThickness = 1.6;
const castleWallHeight = 7;
const castleDoorWidth = 3.2;
const castleDoorHeight = 3.35;
const castleStoneMaterial = new THREE.MeshStandardMaterial({
  color: "#716d63",
  roughness: 0.98,
  polygonOffset: true,
  polygonOffsetFactor: 1,
  polygonOffsetUnits: 1,
});
const castleGableMaterial = castleStoneMaterial.clone();
castleGableMaterial.side = THREE.DoubleSide;
castleGableMaterial.polygonOffsetFactor = 1;
castleGableMaterial.polygonOffsetUnits = 2;
const castleTrimMaterial = new THREE.MeshStandardMaterial({
  color: "#4f4c45",
  roughness: 0.96,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -2,
});
const castleRoofMaterial = new THREE.MeshStandardMaterial({
  color: "#374c4a",
  roughness: 0.92,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});
const castleDoorMaterial = new THREE.MeshStandardMaterial({
  color: "#4b2d1d",
  roughness: 0.94,
});
const castleEmblemMaterial = new THREE.MeshStandardMaterial({
  color: "#bd9142",
  metalness: 0.72,
  roughness: 0.32,
});

const castleFloor = new THREE.Mesh(
  new THREE.BoxGeometry(castleWidth - 0.8, 0.14, castleDepth - 0.8),
  kitchenFloorMaterial,
);
castleFloor.position.set(castleCenter.x, 0.03, castleCenter.z);
castleFloor.receiveShadow = true;
lordCastle.add(castleFloor);

const castleNorthZ = castleCenter.z - castleDepth / 2;
const castleSouthZ = castleCenter.z + castleDepth / 2;
const castleFrontSegmentWidth = (castleWidth - castleDoorWidth) / 2;
for (const side of [-1, 1]) {
  addCourtyardCollisionMesh(
    lordCastle,
    new THREE.BoxGeometry(frontSegmentWidth, castleWallHeight, castleWallThickness),
    castleStoneMaterial,
    castleCenter.x + side * (castleDoorWidth / 2 + frontSegmentWidth / 2),
    castleWallHeight / 2,
    castleNorthZ,
  );
}
addCourtyardCollisionMesh(
  lordCastle,
  new THREE.BoxGeometry(castleWidth, castleWallHeight, castleWallThickness),
  castleStoneMaterial,
  castleCenter.x,
  castleWallHeight / 2,
  castleSouthZ,
);
for (const side of [-1, 1]) {
  addCourtyardCollisionMesh(
    lordCastle,
    new THREE.BoxGeometry(castleSideWallThickness, castleWallHeight, castleDepth),
    castleStoneMaterial,
    castleCenter.x + side * (
      castleWidth / 2 - castleWallThickness - castleSideWallThickness / 2
    ),
    castleWallHeight / 2,
    castleCenter.z,
  );
}
addCourtyardCollisionMesh(
  lordCastle,
  new THREE.BoxGeometry(
    castleDoorWidth + castleWallThickness,
    castleWallHeight - castleDoorHeight,
    castleWallThickness + 0.16,
  ),
  castleStoneMaterial,
  castleCenter.x,
  (castleWallHeight + castleDoorHeight) / 2,
  castleNorthZ,
);

for (const sideX of [-1, 1]) {
  for (const sideZ of [-1, 1]) {
    addCourtyardCollisionMesh(
      lordCastle,
      new THREE.BoxGeometry(
        castleWallThickness + 0.9,
        castleWallHeight + 0.08,
        castleWallThickness + 0.9,
      ),
      castleTrimMaterial,
      castleCenter.x + sideX * (
        castleWidth / 2 - castleWallThickness - (castleSideWallThickness / 2) + 0.1
      ),
      (castleWallHeight + 0.08) / 2,
      castleCenter.z + sideZ * (castleDepth / 2 - castleWallThickness / 2),
    );
  }
}

for (const side of [-1, 1]) {
  const leafWidth = castleDoorWidth / 2;
  const leafHeight = castleDoorHeight - 0.12;
  const leafCenterX = -side * leafWidth / 2;
  const doorHinge = new THREE.Group();
  doorHinge.position.set(
    castleCenter.x + side * castleDoorWidth / 2,
    0,
    castleNorthZ + castleWallThickness / 2,
  );
  doorHinge.rotation.y = side * Math.PI / 2;
  lordCastle.add(doorHinge);

  const doorLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(leafWidth, leafHeight, 0.18),
    castleDoorMaterial,
  );
  doorLeaf.position.set(
    leafCenterX,
    leafHeight / 2,
    0,
  );
  doorLeaf.castShadow = true;
  doorHinge.add(doorLeaf);

  for (let brace = -1; brace <= 1; brace += 1) {
    const doorBand = new THREE.Mesh(
      new THREE.BoxGeometry(castleDoorWidth / 2 - 0.25, 0.1, 0.22),
      castleTrimMaterial,
    );
    doorBand.position.set(
      leafCenterX,
      0.75 + brace * 0.92 + 0.92,
      -0.01,
    );
    doorBand.castShadow = true;
    doorHinge.add(doorBand);
  }
}

for (const x of [castleCenter.x - castleDoorWidth / 2, castleCenter.x + castleDoorWidth / 2]) {
  addCourtyardCollisionMesh(
    lordCastle,
    new THREE.BoxGeometry(0.42, castleDoorHeight, castleWallThickness + 0.28),
    castleTrimMaterial,
    x,
    castleDoorHeight / 2,
    castleNorthZ - 0.03,
  );
}

const castleLintel = addCourtyardCollisionMesh(
  lordCastle,
  new THREE.BoxGeometry(castleDoorWidth + 0.85, 0.38, castleWallThickness + 0.36),
  castleTrimMaterial,
  castleCenter.x,
  castleDoorHeight,
  castleNorthZ - 0.03,
);
castleLintel.receiveShadow = true;

const castleRoofRise = 2.45;
const castleRoofSlope = Math.hypot(castleWidth / 2, castleRoofRise);
const castleRoofAngle = Math.atan2(castleRoofRise, castleWidth / 2);
for (const side of [-1, 1]) {
  const roofHalf = new THREE.Mesh(
    new THREE.BoxGeometry(castleRoofSlope + 0.8, 0.28, castleDepth + 1.2),
    castleRoofMaterial,
  );
  roofHalf.position.set(
    castleCenter.x + side * castleWidth / 4,
    castleWallHeight + castleRoofRise / 2,
    castleCenter.z,
  );
  roofHalf.rotation.z = -side * castleRoofAngle;
  roofHalf.userData.rainOccluder = true;
  roofHalf.castShadow = true;
  roofHalf.receiveShadow = true;
  lordCastle.add(roofHalf);
}
const castleGableShape = new THREE.Shape();
const castleRoofOverhang = 0.4;
castleGableShape.moveTo(-castleWidth / 2 - castleRoofOverhang, -0.12);
castleGableShape.lineTo(0, castleRoofRise + 0.08);
castleGableShape.lineTo(castleWidth / 2 + castleRoofOverhang, -0.12);
castleGableShape.closePath();
const castleGableGeometry = new THREE.ExtrudeGeometry(castleGableShape, {
  depth: castleWallThickness,
  bevelEnabled: false,
});
for (const side of [-1, 1]) {
  const gable = new THREE.Mesh(castleGableGeometry, castleGableMaterial);
  gable.position.set(
    castleCenter.x,
    castleWallHeight,
    side > 0
      ? castleSouthZ - castleWallThickness / 2 - 0.04
      : castleNorthZ - castleWallThickness / 2 - 0.05,
  );
  gable.castShadow = true;
  gable.receiveShadow = true;
  lordCastle.add(gable);
}
for (const side of [-1, 1]) {
  const roofHalfLength = (castleRoofSlope + 0.8) / 2;
  const roofHalfThickness = 0.14;
  const roofRotation = -side * castleRoofAngle;
  const cosine = Math.cos(roofRotation);
  const sine = Math.sin(roofRotation);
  const horizontalHalfExtent =
    Math.abs(roofHalfLength * cosine) +
    Math.abs(roofHalfThickness * sine);
  const verticalHalfExtent =
    Math.abs(roofHalfLength * sine) +
    Math.abs(roofHalfThickness * cosine);
  const centerX = castleCenter.x + side * castleWidth / 4;
  const centerY = castleWallHeight + castleRoofRise / 2;
  courtyardStructureCollisionBoxes.push({
    minX: centerX - horizontalHalfExtent,
    maxX: centerX + horizontalHalfExtent,
    minZ: castleCenter.z - castleDepth / 2 - 0.6,
    maxZ: castleCenter.z + castleDepth / 2 + 0.6,
    minY: centerY - verticalHalfExtent,
    maxY: centerY + verticalHalfExtent,
    walkableSurface: true,
    roofSurface: true,
    roofCenterX: centerX,
    roofCenterY: centerY,
    roofRotation,
    roofHalfLength,
    roofHalfThickness,
  });
}

const castleBannerStorageKey = storageKeys.castleBanner;
let selectedCastleBannerPattern = 0;
try {
  const storedPattern = Number(window.localStorage.getItem(castleBannerStorageKey));
  if (Number.isInteger(storedPattern) && storedPattern >= 0 && storedPattern < castleBannerPatterns.length) {
    selectedCastleBannerPattern = storedPattern;
  }
} catch (error) {
  console.warn("Unable to read the saved castle banner.", error);
}

const castleBannerMaterial = new THREE.MeshStandardMaterial({
  color: "#ffffff",
  side: THREE.DoubleSide,
  roughness: 0.9,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -3,
});
castleBannerMaterial.map = createCastleBannerTexture(
  getLordCastleBannerPattern(selectedCastleBannerPattern),
  renderer.capabilities.getMaxAnisotropy(),
);
const castleBannerGeometry = new THREE.ShapeGeometry(new THREE.Shape([
  new THREE.Vector2(-0.9, 1.35),
  new THREE.Vector2(0.9, 1.35),
  new THREE.Vector2(0.9, -0.93),
  new THREE.Vector2(0, -1.35),
  new THREE.Vector2(-0.9, -0.93),
]));
const castleBannerPositions = castleBannerGeometry.getAttribute("position");
const castleBannerUvs = castleBannerGeometry.getAttribute("uv");
for (let index = 0; index < castleBannerPositions.count; index += 1) {
  castleBannerUvs.setXY(
    index,
    (castleBannerPositions.getX(index) + 0.9) / 1.8,
    (castleBannerPositions.getY(index) + 1.35) / 2.7,
  );
}
castleBannerUvs.needsUpdate = true;
const castleBanner = new THREE.Mesh(
  castleBannerGeometry,
  castleBannerMaterial,
);
castleBanner.position.set(castleCenter.x, castleWallHeight - 1.25, castleNorthZ - 0.53);
castleBanner.rotation.y = 0;
lordCastle.add(castleBanner);
const castleEmblem = new THREE.Mesh(
  new THREE.CircleGeometry(0.45, 8),
  castleEmblemMaterial,
);
castleEmblem.position.set(
  castleCenter.x,
  castleBanner.position.y + 0.25,
  castleNorthZ - 0.59,
);
castleEmblem.rotation.y = 0;
lordCastle.add(castleEmblem);

const throneSeat = new THREE.Mesh(
  new THREE.BoxGeometry(1.45, 0.35, 1.1),
  castleDoorMaterial,
);
throneSeat.position.set(castleCenter.x, 0.9, castleSouthZ - 1.5);
throneSeat.castShadow = true;
lordCastle.add(throneSeat);
const throneBack = new THREE.Mesh(
  new THREE.BoxGeometry(1.55, 2.3, 0.25),
  castleDoorMaterial,
);
throneBack.position.set(castleCenter.x, 1.85, castleSouthZ - 1.1);
throneBack.rotation.x = 0;
throneBack.castShadow = true;
lordCastle.add(throneBack);
for (const sideX of [-1, 1]) {
  for (const sideZ of [-1, 1]) {
    const throneLeg = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.92, 0.22),
      castleDoorMaterial,
    );
    throneLeg.position.set(
      castleCenter.x + sideX * 0.52,
      0.47,
      throneSeat.position.z + sideZ * 0.35,
    );
    throneLeg.castShadow = true;
    throneLeg.receiveShadow = true;
    lordCastle.add(throneLeg);
  }
  const throneArmSupport = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.9, 0.18),
    castleDoorMaterial,
  );
  throneArmSupport.position.set(
    castleCenter.x + sideX * 0.68,
    0.92,
    throneSeat.position.z + 0.05,
  );
  throneArmSupport.castShadow = true;
  lordCastle.add(throneArmSupport);
  const throneArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.18, 1.08),
    castleDoorMaterial,
  );
  throneArm.position.set(
    castleCenter.x + sideX * 0.68,
    1.38,
    throneSeat.position.z + 0.03,
  );
  throneArm.castShadow = true;
  lordCastle.add(throneArm);
}
for (const zOffset of [-0.35, 0.35]) {
  const throneCrossbar = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.16, 0.16),
    castleDoorMaterial,
  );
  throneCrossbar.position.set(
    castleCenter.x,
    0.3,
    throneSeat.position.z + zOffset,
  );
  throneCrossbar.castShadow = true;
  lordCastle.add(throneCrossbar);
}
const throneBase = new THREE.Mesh(
  new THREE.BoxGeometry(2.05, 0.22, 1.75),
  castleTrimMaterial,
);
throneBase.position.set(castleCenter.x, 0.11, throneSeat.position.z);
throneBase.castShadow = true;
throneBase.receiveShadow = true;
lordCastle.add(throneBase);
addCourtyardCollisionMesh(
  lordCastle,
  new THREE.BoxGeometry(2.05, 2.25, 1.75),
  new THREE.MeshBasicMaterial({ visible: false }),
  castleCenter.x,
  1.125,
  throneSeat.position.z,
);
for (const side of [-1, 1]) {
  addWallTorch(
    lordCastle,
    castleCenter.x + side * (castleDoorWidth / 2 + 0.95),
    2.7,
    castleNorthZ - castleWallThickness / 2 - 0.02,
    0,
    0.9,
  );
  const interiorTorch = addWallTorch(
    lordCastle,
    castleCenter.x + side * 3.8,
    2.8,
    castleSouthZ - 0.48,
    0,
    0.8,
  );
  interiorTorch.visible = true;
}
for (const x of [castleCenter.x - 5.8, castleCenter.x - 2.2, castleCenter.x + 2.2, castleCenter.x + 5.8]) {
  const arrowSlit = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 1.55, 0.04),
    new THREE.MeshBasicMaterial({ color: "#242421" }),
  );
  arrowSlit.position.set(x, 4.1, castleNorthZ - castleWallThickness / 2 - 0.08);
  lordCastle.add(arrowSlit);
}

scene.add(courtyardKitchen);
scene.add(fireGroup);
scene.add(lordCastle);
const settlementModelObjects = scene.children.slice(
  settlementModelChildrenStart,
);

function updateCastleBannerSelection(patternIndex, closePicker = true) {
  selectedCastleBannerPattern = patternIndex;
  updateCastleBannerMaterial();
  try {
    window.localStorage.setItem(castleBannerStorageKey, String(patternIndex));
  } catch (error) {
    console.warn("Unable to save the selected castle banner.", error);
  }

  bannerSelectionLabel.textContent = `目前旗幟：${castleBannerPatterns[patternIndex].name}`;
  updateMapCastleFactionMarker();
  if (closePicker) {
    for (const castle of outlyingCastles) {
      if (castle.faction === "lord") updateOutlyingCastleFactionVisuals(castle);
    }
    for (const npc of npcCrowd) {
      if (getNPCFaction(npc) !== "lord" || npc.weaponType < 0) continue;
      setNPCFactionPennantColor(
        npcFactionPennant.flag,
        npc.index,
        "lord",
        selectedCastleBannerPattern,
      );
    }
  }
  for (const option of bannerPatternGrid.querySelectorAll("button")) {
    const selected = Number(option.dataset.pattern) === patternIndex;
    option.classList.toggle("selected", selected);
    option.setAttribute("aria-pressed", String(selected));
    if (selected) titleLordBanner.src = option.querySelector("img").src;
  }
  if (closePicker) {
    closeCastleBannerPicker();
    showToast(`領主旗幟已更換為「${castleBannerPatterns[patternIndex].name}」。`);
  }
}

function updateCastleBannerMaterial() {
  const pattern = getOutlyingFactionBannerPattern(
    castleOwner,
    selectedCastleBannerPattern,
  );
  const previousMap = castleBannerMaterial.map;
  castleBannerMaterial.map = createCastleBannerTexture(
    pattern,
    renderer.capabilities.getMaxAnisotropy(),
  );
  castleBannerMaterial.needsUpdate = true;
  previousMap?.dispose();
}

let bannerSliceStarted = performance.now();
for (const [index, pattern] of castleBannerPatterns.entries()) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "banner-pattern-option";
  button.dataset.pattern = String(index);
  const preview = document.createElement("img");
  const previewTexture = createCastleBannerTexture(
    getLordCastleBannerPattern(index),
    renderer.capabilities.getMaxAnisotropy(),
  );
  preview.src = previewTexture.userData.preview;
  previewTexture.dispose();
  preview.alt = `${pattern.name}旗幟圖案`;
  const name = document.createElement("span");
  name.textContent = `${index + 1}. ${pattern.name}`;
  button.append(preview, name);
  button.addEventListener("click", () => updateCastleBannerSelection(index));
  bannerPatternGrid.append(button);
  if ((index + 1) % 4 === 0) {
    await window.updateLoadingProgress(5, `正在製作城堡旗幟 ${index + 1} / ${castleBannerPatterns.length}`);
    bannerSliceStarted = performance.now();
  } else if (performance.now() - bannerSliceStarted >= 8) {
    await window.yieldForLoadingWork();
    bannerSliceStarted = performance.now();
  }
}
bannerSelectionLabel.textContent = `目前旗幟：${castleBannerPatterns[selectedCastleBannerPattern].name}`;
updateCastleBannerSelection(selectedCastleBannerPattern, false);

function updateMapCastleFactionMarker() {
  const isLordFaction = castleOwner === "lord";
  const factionName = getNPCFactionName(castleOwner);
  const factionArmyName = getNPCFactionArmyLabel(castleOwner);
  const factionPattern = getOutlyingFactionBannerPattern(
    castleOwner,
    selectedCastleBannerPattern,
  );
  const previewTexture = castleOwner !== "bandit"
    ? createCastleBannerTexture(
        factionPattern,
        renderer.capabilities.getMaxAnisotropy(),
      )
    : null;
  mapCastleBanner.src =
    previewTexture?.userData.preview ?? createBanditBannerPreview();
  previewTexture?.dispose();
  mapCastleBanner.alt = isLordFaction
    ? `${factionPattern.name}領主旗幟`
    : `${factionName}派系旗幟`;
  const factionLabel = isLordFaction
    ? "領主派"
    : factionArmyName;
  mapCastleFaction.textContent = factionLabel;
  mapCastleMarker.setAttribute(
    "aria-label",
    `北境城塞目前派系：${factionLabel}`,
  );
}

let structureCollisionGridReady = false;
const sceneObjectRegistry = createSceneObjectRegistry({
  scene,
  collisionBoxes: courtyardStructureCollisionBoxes,
  onObstaclesChanged() {
    if (structureCollisionGridReady) rebuildStructureCollisionGrid();
  },
});
const centralPatrolBuildingBoxes = [];
const structureCollisionCellSize = 16;
const structureCollisionGrid = new Map();
function rebuildStructureCollisionGrid() {
  structureCollisionGrid.clear();
  for (const box of courtyardStructureCollisionBoxes) {
    const minX = Math.floor(box.minX / structureCollisionCellSize);
    const maxX = Math.floor(box.maxX / structureCollisionCellSize);
    const minZ = Math.floor(box.minZ / structureCollisionCellSize);
    const maxZ = Math.floor(box.maxZ / structureCollisionCellSize);
    for (let x = minX; x <= maxX; x += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const key = `${x}:${z}`;
        if (!structureCollisionGrid.has(key)) {
          structureCollisionGrid.set(key, []);
        }
        structureCollisionGrid.get(key).push(box);
      }
    }
  }
}
function getNearbyStructureCollisionBoxes(x, z, radius = 2) {
  const minX = Math.floor((x - radius) / structureCollisionCellSize);
  const maxX = Math.floor((x + radius) / structureCollisionCellSize);
  const minZ = Math.floor((z - radius) / structureCollisionCellSize);
  const maxZ = Math.floor((z + radius) / structureCollisionCellSize);
  if (minX === maxX && minZ === maxZ) {
    return structureCollisionGrid.get(`${minX}:${minZ}`) ?? [];
  }
  const nearby = new Set();
  for (let cellX = minX; cellX <= maxX; cellX += 1) {
    for (let cellZ = minZ; cellZ <= maxZ; cellZ += 1) {
      for (const box of structureCollisionGrid.get(`${cellX}:${cellZ}`) ?? []) {
        nearby.add(box);
      }
    }
  }
  return [...nearby];
}

for (const [id, object] of [
  ["southwest-wall-stair", southWestStairGroup],
  ["southeast-wall-stair", southEastStairGroup],
]) {
  sceneObjectRegistry.registerSceneObject(object, {
    id,
    blocksNavigation: false,
  });
}
const settlementPackage = createCastleVillagePackage({
  id: "north-settlement",
  scene,
  position: { x: 0, z: 0 },
  rotationY: 0,
  createVillage,
  getTerrainHeight,
  registerSceneObject: sceneObjectRegistry.registerSceneObject,
  registerModel({ root }) {
    for (const object of settlementModelObjects) {
      if (object === centralTowerLadderTorches.root) {
        sceneObjectRegistry.registerSceneObject(object, {
          id: "central-tower-ladder-torches",
          parent: root,
          blocksNavigation: false,
        });
        continue;
      }
      const id = object === courtyardKitchen
        ? "central-kitchen"
        : object === lordCastle ? "central-keep" : null;
      if (!id) {
        root.add(object);
        continue;
      }
      const { bounds } = sceneObjectRegistry.registerSceneObject(object, {
        id,
        parent: root,
        blocksNavigation: false,
      });
      centralPatrolBuildingBoxes.push(getPatrolBuildingFootprint(bounds));
    }
    return Object.freeze({
      objects: [...settlementModelObjects],
      anchors: Object.freeze({
        gate: Object.freeze({ x: 0, z: -wallEdge }),
        keep: Object.freeze({
          x: castleCenter.x,
          z: castleNorthZ,
        }),
      }),
    });
  },
});
await window.updateLoadingProgress(5, "正在建造中央聚落與周邊城塞");
const villageWorkPoints = settlementPackage.workPoints;
const recruitmentFurniture = createRecruitmentStation();
recruitmentFurniture.root.position.set(
  castleCenter.x + 14,
  getTerrainHeight(castleCenter.x + 14, castleNorthZ + 0.5),
  castleNorthZ + 0.5 + recruitmentFurniture.centerZ,
);
sceneObjectRegistry.registerSceneObject(recruitmentFurniture.root, {
  id: "central-recruitment-station",
  groundOriginAligned: true,
  trackObstacleOwner: true,
});
const recruitmentStation = Object.freeze({
  x: recruitmentFurniture.root.position.x,
  z: recruitmentFurniture.root.position.z + recruitmentFurniture.officerZ,
  chairX: recruitmentFurniture.root.position.x,
  chairZ: recruitmentFurniture.root.position.z + recruitmentFurniture.chairZ,
  seatZ: recruitmentFurniture.root.position.z + recruitmentFurniture.seatZ,
  tableFrontZ: recruitmentFurniture.root.position.z + recruitmentFurniture.tableFrontZ,
  tableTopY: recruitmentFurniture.root.position.y + recruitmentFurniture.tableTopY,
  heading: 0,
});
const lordChest = createLordChest();
lordChest.root.position.set(castleCenter.x - 3.4, 0.1, castleSouthZ - 1.8);
sceneObjectRegistry.registerSceneObject(lordChest.root, {
  id: "central-lord-chest",
  parent: lordCastle,
  groundOriginAligned: true,
});
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) {
    lordChest.dispose();
    recruitmentFurniture.dispose();
    centralTowerLadderTorches.dispose();
    kitchenDetails.dispose();
  }
});
const villageWorkPointsForOffscreen = villageWorkPoints.map((point) => ({
  x: point.x,
  z: point.z,
  rotationY: point.rotationY,
  scale: point.scale,
  depth: point.depth,
}));
await window.updateLoadingProgress(6, "中央聚落完成，正在配置周邊領地");
const outlyingCastles = createOutlyingCastleSystem({
  layouts: OUTLYING_CASTLE_LAYOUTS,
  getTerrainHeight,
  registerSceneObject: sceneObjectRegistry.registerSceneObject,
  bannerPatterns: castleBannerPatterns,
  maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
});
for (const castle of outlyingCastles) {
  rainWeather?.registerRainOccluderVolume(castle.gateRainShelter);
}
await window.yieldForLoadingWork();
const outlyingCastlesById = new Map(
  outlyingCastles.map((castle) => [castle.id, castle]),
);
const { groups: treeGroups, locations: treeLocations, obstacles: treeObstacles } = createGroves(
  terrainSystem,
  worldHalfExtent,
  isNorthVillageArea,
  sceneObjectRegistry.registerSceneObject,
  villageWorkPoints,
);
await window.yieldForLoadingWork();
const banditCampCastles = [
  { x: 0, z: 0, clearance: wallEdge + 80 },
  ...outlyingCastles.map((castle) => ({
    x: castle.x,
    z: castle.z,
    clearance: castle.wallHalfExtent + 80,
  })),
];
const banditCampLocations = selectBanditCampLocations({
  random: Math.random,
  halfExtent: playerLimit - 3,
  viewer: camera.position,
  viewDistance: maximumNPCViewDistance,
  castles: banditCampCastles,
  villagePoints: villageWorkPoints,
  obstacles: courtyardStructureCollisionBoxes,
  onRoad,
  getTerrainHeight,
});
let nextBanditCampId = 0;
function registerBanditCamp(location) {
  const id = nextBanditCampId++;
  const root = createBanditCamp(location, getTerrainHeight);
  const registration = sceneObjectRegistry.registerSceneObject(root, {
    id: `bandit-camp-${id}`,
    groundOriginAligned: true,
    trackObstacleOwner: true,
  });
  const schedule = createBanditCampSchedule(Math.random);
  return {
    ...location,
    root,
    bounds: registration.bounds,
    id,
    collisionBoxes: registration.collisionBoxes,
    schedule,
    members: [],
    orderRevision: 0,
    initialRemaining: schedule.desiredMembers,
    hasSpawnedMembers: false,
    spawnRetry: 0,
  };
}
const banditCamps = banditCampLocations.map(registerBanditCamp);
await window.updateLoadingProgress(7, "周邊領地完成，正在建立角色與導航");
const banditCampReplenishment = createBanditCampReplenishment();
const citizenReplenishment = createCitizenReplenishment();
let citizenSpawnRetryRemaining = 0;
let citizenSpawnWarning = false;
let banditCampPlacementAttempts = 0;
let banditCampWorkerMissingReported = false;
let banditCampReplenishmentLastTime = null;
let recruitmentRespawnLastTime = null;
let playerRecruitmentLastTime = null;
document.addEventListener("visibilitychange", () => {
  banditCampReplenishmentLastTime = document.hidden ? null : performance.now();
  recruitmentRespawnLastTime = document.hidden ? null : performance.now();
  playerRecruitmentLastTime = document.hidden ? null : performance.now();
});
const banditCampLights = Array.from({ length: 5 }, () => {
  const light = new THREE.PointLight("#ff8a38", 0, 40, 1.7);
  light.visible = false;
  scene.add(light);
  return light;
});
const outlyingGarrisonPlans = new Map(
  outlyingCastles.map((castle) => [
    castle.id,
    createOutlyingGarrisonPlan(castle),
  ]),
);
for (let index = 0; index < fireBenches.length; index += 1) {
  sceneObjectRegistry.registerSceneObject(fireBenches[index], {
    id: `central-campfire-bench-${index}`,
    parent: fireGroup,
    groundOriginAligned: true,
  });
}
structureCollisionGridReady = true;
rebuildStructureCollisionGrid();
const outlyingCastleMapMarkers = outlyingCastles.map((castle) => {
  const marker = document.createElement("div");
  marker.className = "map-castle-marker";
  marker.hidden = true;
  marker.setAttribute("aria-label", `${castle.name}目前派系：${castle.factionName}`);
  const pole = document.createElement("span");
  pole.className = "map-castle-pole";
  pole.setAttribute("aria-hidden", "true");
  const banner = document.createElement("img");
  const bannerTexture = createCastleBannerTexture(
    castleBannerPatterns[castle.bannerPatternIndex],
    renderer.capabilities.getMaxAnisotropy(),
  );
  banner.src = bannerTexture.userData.preview;
  banner.alt = `${castle.name}${castleBannerPatterns[castle.bannerPatternIndex].name}旗幟`;
  bannerTexture.dispose();
  const faction = document.createElement("strong");
  faction.textContent = castle.factionName;
  marker.append(pole, banner, faction);
  document.body.append(marker);
  return { castle, marker };
});
const npcMapMarkers = createNPCMapMarkers(document);

const navMeshObstacleBoxes = [
  ...wallCollisionBoxes,
  ...stairExclusionBoxes.map((box) => ({
    ...box,
    minY: 0,
    maxY: wallTopY,
  })),
  ...runtimeStairExclusionBoxes.map((box) => ({
    ...box,
    minY: 0,
    maxY: wallTopY,
  })),
  ...courtyardStructureCollisionBoxes.filter((box) => !box.walkableSurface),
  ...towerLintelCollisionBoxes,
  ...createCentralTowerNavigationCollisionBoxes({
    positions: towerPositions,
    outerRadius: towerOuterRadius,
    upperOuterRadius: towerUpperOuterRadius,
    wallTopY,
    passageTopY: towerPassageTopY,
    bodyHeight: towerBodyHeight,
    topY: towerTopY,
    passageHalfAngle: towerPassageHalfAngle,
  }),
];

createNavigationSystem(
  scene,
  [
    ground,
    stairGroup,
    farStairGroup,
    southWestStairGroup,
    southEastStairGroup,
    ...outlyingCastles.map((castle) => castle.root),
  ],
  {
  cellSize: 0.4,
  cellHeight: 0.1,
  obstacles: navMeshObstacleBoxes,
  },
).then((system) => {
  window.navigationSystem = system;
  console.info(
    `NavMesh ready from ${system.surfaces.length} surfaces and ${system.obstacleCount} collision boxes.`,
  );
}).catch((error) => {
  console.error("Unable to generate the navigation mesh.", error);
});

const player = new THREE.Group();
const playerCombatant = {
  index: PLAYER_COMBATANT_INDEX,
  isPlayer: true,
  role: "soldier",
  faction: "lord",
  get testEnemyMode() { return playerEnemyMode; },
  defense: combat.playerDefense,
  maxHealth: combat.playerMaxHealth,
  health: combat.playerMaxHealth,
  get invulnerable() { return thirdPersonTestMode && !playerTestVulnerable; },
  weaponType: -1,
  alive: true,
  renderActive: true,
  scale: 1,
  moving: false,
  motionVelocityX: 0,
  motionVelocityZ: 0,
  get x() { return player.position.x; },
  get z() { return player.position.z; },
  get groundY() { return player.position.y; },
  get heading() { return playerFacingAngle; },
};
playerHealthLabel.textContent = `${playerCombatant.health} / ${playerCombatant.maxHealth}`;
playerHealthBar.max = playerCombatant.maxHealth;
playerHealthBar.value = playerCombatant.health;
const PLAYER_HEALTH_REGEN_INTERVAL = 30;
let playerHealthRegenTimer = 0;

function getNPCCombatTarget(index) {
  return index === PLAYER_COMBATANT_INDEX ? playerCombatant : npcCrowd[index];
}
const lordClothMaterial = new THREE.MeshStandardMaterial({ color: "#294b43", roughness: 0.88 });
const lordCapeMaterial = new THREE.MeshStandardMaterial({
  color: "#71312f",
  roughness: 0.92,
  side: THREE.DoubleSide,
});
const lordLeatherMaterial = new THREE.MeshStandardMaterial({ color: "#3d2920", roughness: 0.9 });
const lordGoldMaterial = new THREE.MeshStandardMaterial({
  color: "#bd9142",
  metalness: 0.72,
  roughness: 0.32,
});
const lordArmorMaterial = new THREE.MeshStandardMaterial({
  color: "#858b87",
  metalness: 0.64,
  roughness: 0.42,
});
const lordTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.62, 6, 12), lordClothMaterial);
lordTorso.position.y = 1.22;
lordTorso.scale.y = lordTorsoHeightScale;
lordTorso.castShadow = true;
player.add(lordTorso);
const lordBreastplate = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 9), lordArmorMaterial);
lordBreastplate.position.set(0, 1.34, -0.07);
lordBreastplate.scale.set(1, 0.92 * lordTorsoHeightScale, 0.46);
lordBreastplate.castShadow = true;
player.add(lordBreastplate);
const lordBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.33, 0.1, 12), lordLeatherMaterial);
lordBelt.position.y = 0.9;
player.add(lordBelt);
const lordBeltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.13, 0.04), lordGoldMaterial);
lordBeltBuckle.position.set(0, 0.9, -0.335);
player.add(lordBeltBuckle);
const lordCapeGeometry = new THREE.ConeGeometry(0.48, 1.18, 18, 1, true, 0, Math.PI);
lordCapeGeometry.rotateY(Math.PI / 2);
lordCapeGeometry.translate(0, -0.59, 0.05);
const lordCape = new THREE.Mesh(lordCapeGeometry, lordCapeMaterial);
lordCape.position.set(0, 1.48, 0.22);
lordCape.rotation.x = 0.08;
lordCape.castShadow = true;
player.add(lordCape);
const lordGreatHelm = new THREE.Group();
const helmShell = new THREE.Mesh(
  new THREE.CylinderGeometry(0.23, 0.28, 0.58, 12, 1, false),
  lordArmorMaterial,
);
helmShell.position.y = 1.77;
helmShell.castShadow = true;
lordGreatHelm.add(helmShell);
const helmCrown = new THREE.Mesh(
  new THREE.SphereGeometry(0.24, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  lordArmorMaterial,
);
helmCrown.position.y = 2.06;
helmCrown.castShadow = true;
lordGreatHelm.add(helmCrown);
const helmFace = new THREE.Mesh(
  new THREE.BoxGeometry(0.46, 0.48, 0.08),
  lordArmorMaterial,
);
helmFace.position.set(0, 1.73, -0.245);
helmFace.castShadow = true;
lordGreatHelm.add(helmFace);
const helmVisorMaterial = new THREE.MeshStandardMaterial({ color: "#1c2528", metalness: 0.25, roughness: 0.55 });
const helmEyeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.025, 0.012), helmVisorMaterial);
helmFace.position.y += 0.16;
helmEyeSlit.position.set(0, 2, -0.291);
lordGreatHelm.add(helmEyeSlit);
const helmBreathSlit = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.27, 0.014), helmVisorMaterial);
helmBreathSlit.position.set(0, 1.81, -0.293);
lordGreatHelm.add(helmBreathSlit);
for (const side of [-1, 1]) {
  for (let row = 0; row < 3; row += 1) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.018, 0.014), helmVisorMaterial);
    vent.position.set(side * (0.075 + row * 0.045), 1.84 + row * 0.035, -0.294);
    vent.rotation.z = side * 0.16;
    lordGreatHelm.add(vent);
  }
}
const helmNeckGuard = new THREE.Mesh(
  new THREE.TorusGeometry(0.27, 0.035, 6, 16),
  lordArmorMaterial,
);
helmNeckGuard.position.y = 1.49;
helmNeckGuard.rotation.x = Math.PI / 2;
lordGreatHelm.add(helmNeckGuard);
player.add(lordGreatHelm);
const playerLegs = [];
const playerArms = [];
const playerHands = [];
const playerArmParts = [];
const playerEquipment = createPlayerEquipment();
const playerBoltHit = { target: null, fraction: Infinity };
const playerBoltDirection = new THREE.Vector3();
const playerBoltAim = new THREE.Vector3();
const playerTorchPosition = new THREE.Vector3();
let playerSwordEquipped = false;
let playerGuardHeld = false;
let playerAttackTimer = 0;
let playerAttackCooldown = 0;
let playerSwordTransitionTimer = 0;
let playerSwordTransitionDirection = 0;
const playerSwordTransitionDuration = 0.68;
for (const side of [-1, 1]) {
  const leg = new THREE.Group();
  leg.position.set(side * 0.18, 0.97, 0);
  leg.scale.y = lordLimbLengthScale;
  const trouser = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.44, 4, 8), lordClothMaterial);
  trouser.position.y = -0.28;
  trouser.castShadow = true;
  leg.add(trouser);
  const greave = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.3, 4, 7), lordArmorMaterial);
  greave.position.set(0, -0.49, -0.015);
  greave.castShadow = true;
  leg.add(greave);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.42), lordLeatherMaterial);
  boot.position.set(0, -0.73, -0.07);
  boot.castShadow = true;
  leg.add(boot);
  player.add(leg);
  playerLegs.push(leg);

  const arm = new THREE.Group();
  arm.position.set(side * 0.43, 1.5, 0);
  arm.rotation.z = side * -0.17;
  arm.scale.y = lordLimbLengthScale;
  const pauldron = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 10, 7),
    lordArmorMaterial,
  );
  pauldron.scale.set(1.18, 0.64, 0.9);
  pauldron.position.set(0, -0.04, -0.015);
  pauldron.castShadow = true;
  arm.add(pauldron);
  playerArmParts.push(pauldron);
  const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.48, 4, 8), lordClothMaterial);
  sleeve.position.y = -0.28;
  sleeve.castShadow = true;
  arm.add(sleeve);
  playerArmParts.push(sleeve);
  const bracer = new THREE.Mesh(new THREE.CapsuleGeometry(0.108, 0.2, 4, 7), lordArmorMaterial);
  bracer.position.y = -0.36;
  bracer.castShadow = true;
  arm.add(bracer);
  playerArmParts.push(bracer);
  const hand = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    new THREE.MeshStandardMaterial({
      color: "#dba77d",
      roughness: 0.82,
    }),
  );
  hand.position.set(0, -0.59, 0);
  hand.castShadow = true;
  arm.add(hand);
  playerArmParts.push(hand);
  player.add(arm);
  playerArms.push(arm);
  playerHands.push(hand);
}
const playerSword = new THREE.Group();
const playerSwordGrip = new THREE.Mesh(
  new THREE.CylinderGeometry(0.045, 0.045, 0.25, 8),
  lordLeatherMaterial,
);
playerSwordGrip.position.y = -0.12;
playerSword.add(playerSwordGrip);
const playerSwordGuard = new THREE.Mesh(
  new THREE.BoxGeometry(0.42, 0.055, 0.08),
  lordGoldMaterial,
);
playerSword.add(playerSwordGuard);
const playerSwordShape = new THREE.Shape();
playerSwordShape.moveTo(-0.045, 0);
playerSwordShape.lineTo(-0.052, 0.82);
playerSwordShape.lineTo(-0.034, 1.0);
playerSwordShape.lineTo(0, 1.18);
playerSwordShape.lineTo(0.034, 1.0);
playerSwordShape.lineTo(0.052, 0.82);
playerSwordShape.lineTo(0.045, 0);
playerSwordShape.closePath();
const playerSwordBladeGeometry = new THREE.ExtrudeGeometry(playerSwordShape, {
  depth: 0.025,
  bevelEnabled: true,
  bevelSegments: 1,
  bevelSize: 0.008,
  bevelThickness: 0.008,
  curveSegments: 1,
});
playerSwordBladeGeometry.translate(0, 0, -0.0125);
const playerSwordBlade = new THREE.Mesh(
  playerSwordBladeGeometry,
  lordArmorMaterial,
);
playerSwordBlade.castShadow = true;
playerSword.add(playerSwordBlade);
playerSword.position.set(0, -0.54, -0.05);
playerSword.rotation.set(-Math.PI / 2, Math.PI / 2, 0);
playerSword.visible = false;
playerArms[1].add(playerSword);
const playerSwordSheath = new THREE.Group();
const playerSwordScabbard = new THREE.Mesh(
  new THREE.BoxGeometry(0.12, 1.1, 0.08),
  lordLeatherMaterial,
);
playerSwordScabbard.position.y = 0.55;
playerSwordScabbard.castShadow = true;
playerSwordSheath.add(playerSwordScabbard);
const playerSheathedSwordGuard = new THREE.Mesh(
  new THREE.BoxGeometry(0.34, 0.055, 0.08),
  lordGoldMaterial,
);
playerSwordSheath.add(playerSheathedSwordGuard);
const playerSheathedSwordGrip = new THREE.Mesh(
  new THREE.CylinderGeometry(0.045, 0.045, 0.25, 8),
  lordLeatherMaterial,
);
playerSheathedSwordGrip.position.y = -0.12;
playerSwordSheath.add(playerSheathedSwordGrip);
playerSwordSheath.position.set(-0.32, 0.91, -0.18);
playerSwordSheath.rotation.set(-0.36, -Math.PI / 2 - 0.08, Math.PI + 0.42);
playerSwordSheath.visible = false;
player.add(playerSwordSheath);
player.scale.y = lordHeightScale;
player.position.set(0, 0, 0);
player.visible = true;
scene.add(player);
const towerPlatformPlayerTest = createTowerPlatformPlayerTest({
  scene,
  player,
  castles: outlyingCastles,
  getSurfaceHeight: getPlayerSurfaceHeight,
  hitsObstacle: hitsPlayerObstacle,
  maxStepHeight: stairRiser + 0.05,
});
window.enableTowerPlatformPlayerTest = (options = {}) => {
  return towerPlatformPlayerTest.enable(options);
};
window.disableTowerPlatformPlayerTest = () => {
  towerPlatformPlayerTest.disable();
};
window.getTowerPlatformPlayerTestReport = () => {
  return towerPlatformPlayerTest.getReport();
};
const outlyingCastleJumpTest = createOutlyingCastleJumpTest({
  player,
  castles: outlyingCastles,
  getSurfaceHeight: getPlayerSurfaceHeight,
  getJumpVelocity: () => jumpVelocity,
  setJumpVelocity: (value) => {
    jumpVelocity = value;
  },
});
window.runOutlyingCastleJumpTest = (options = {}) => {
  if (!thirdPersonTestMode || !gameStarted) {
    throw new Error("Enable third-person test mode and start the game first.");
  }
  return outlyingCastleJumpTest.run(options);
};
function getStairSurfaceHeight(x, z) {
  for (const flight of stairFlights) {
    if (flight.axis === "z") {
      const lateralDistance = Math.abs(x - flight.centerX);
      const landingProgress = (z - flight.endZ) * flight.directionZ;
      if (
        landingProgress >= -fortificationScale &&
        landingProgress <= 7 * fortificationScale &&
        lateralDistance <= stairLandingWidth / 2
      ) {
        return wallTopY;
      }

      const distanceAlongStairs = (z - flight.startZ) * flight.directionZ;
      if (
        distanceAlongStairs >= 0 &&
        distanceAlongStairs <= stairRun &&
        lateralDistance <= stairWidth / 2 + 0.5
      ) {
        const stepsClimbed = Math.min(
          stairStepCount,
          Math.floor(distanceAlongStairs / stairDepth) + 1,
        );
        return stepsClimbed * stairRiser;
      }
      continue;
    }

    const lateralDistance = Math.abs(z - flight.centerZ);
    const landingProgress = (x - flight.endX) * flight.directionX;
    if (
      landingProgress >= -fortificationScale &&
      landingProgress <= 7 * fortificationScale &&
      lateralDistance <= stairLandingWidth / 2
    ) {
      return wallTopY;
    }

    const distanceAlongStairs = (x - flight.startX) * flight.directionX;
    if (
      distanceAlongStairs >= 0 &&
      distanceAlongStairs <= stairRun &&
      lateralDistance <= stairWidth / 2 + 0.5
    ) {
      const stepsClimbed = Math.min(
        stairStepCount,
        Math.floor(distanceAlongStairs / stairDepth) + 1,
      );
      return stepsClimbed * stairRiser;
    }
  }
  return null;
}

function getNPCStairSurfaceHeight(x, z) {
  for (const flight of stairFlights) {
    if (flight.axis === "z") {
      const lateralDistance = Math.abs(x - flight.centerX);
      const landingProgress = (z - flight.endZ) * flight.directionZ;
      if (
        landingProgress >= -fortificationScale &&
        landingProgress <= 7 * fortificationScale &&
        lateralDistance <= stairLandingWidth / 2
      ) {
        return wallTopY;
      }
      const distanceAlongStairs = (z - flight.startZ) * flight.directionZ;
      if (
        distanceAlongStairs >= -npcCollisionRadius &&
        distanceAlongStairs <= stairRun &&
        lateralDistance <= stairWidth / 2
      ) {
        return THREE.MathUtils.clamp(
          distanceAlongStairs / stairRun,
          0,
          1,
        ) * wallTopY;
      }
      continue;
    }

    const lateralDistance = Math.abs(z - flight.centerZ);
    const landingProgress = (x - flight.endX) * flight.directionX;
    if (
      landingProgress >= -fortificationScale &&
      landingProgress <= 7 * fortificationScale &&
      lateralDistance <= stairLandingWidth / 2
    ) {
      return wallTopY;
    }
    const distanceAlongStairs = (x - flight.startX) * flight.directionX;
    if (
      distanceAlongStairs >= -npcCollisionRadius &&
      distanceAlongStairs <= stairRun &&
      lateralDistance <= stairWidth / 2
    ) {
      return THREE.MathUtils.clamp(
        distanceAlongStairs / stairRun,
        0,
        1,
      ) * wallTopY;
    }
  }
  return null;
}

function isAtStairEntrance(x, z, actorRadius) {
  for (const flight of stairFlights) {
    if (flight.axis === "z") {
      const distanceAlongStairs = (z - flight.startZ) * flight.directionZ;
      const lateralDistance = Math.abs(x - flight.centerX);
      if (
        distanceAlongStairs >= -actorRadius - 0.05 &&
        distanceAlongStairs <= stairDepth * 0.5 &&
        lateralDistance <= stairWidth / 2
      ) return true;
      continue;
    }

    const distanceAlongStairs = (x - flight.startX) * flight.directionX;
    const lateralDistance = Math.abs(z - flight.centerZ);
    if (
      distanceAlongStairs >= -actorRadius - 0.05 &&
      distanceAlongStairs <= stairDepth * 0.5 &&
      lateralDistance <= stairWidth / 2
    ) return true;
  }
  return false;
}

function hitsOutlyingCastleGate(x, z, y, height, radius) {
  return outlyingCastles.some((castle) =>
    isOutlyingCastleGateBlocked(
      castle,
      x,
      z,
      y,
      height,
      radius,
    )
  );
}

function getSurfaceHeight(x, z, includeWallSurfaces = false) {
  const stairSurfaceHeight = getStairSurfaceHeight(x, z);

  const onGateWalkway =
    includeWallSurfaces &&
    player.position.y >= wallTopY - 0.5 &&
    Math.abs(x) <= gateHalfWidth &&
    Math.abs(z + wallEdge) <= wallThickness / 2 + gateUnit / 2;
  if (onGateWalkway) return wallTopY;

  if (includeWallSurfaces && player.position.y >= wallTopY - 0.25) {
    const wallSurfaceSupport = (wallThickness + 2 * fortificationScale) / 2;
    const onNorthOrSouthWall =
      Math.abs(x) <= wallEdge + wallSurfaceSupport &&
      (Math.abs(z + wallEdge) <= wallSurfaceSupport || Math.abs(z - wallEdge) <= wallSurfaceSupport);
    const onEastOrWestWall =
      Math.abs(z) <= wallEdge + wallSurfaceSupport &&
      (Math.abs(x + wallEdge) <= wallSurfaceSupport || Math.abs(x - wallEdge) <= wallSurfaceSupport);
    if (onNorthOrSouthWall || onEastOrWestWall) {
      return stairSurfaceHeight === null
        ? wallTopY
        : Math.max(wallTopY, stairSurfaceHeight);
    }
  }
  return stairSurfaceHeight ?? getTerrainHeight(x, z);
}

function hitsGateDoor(x, z, actorY, actorHeight, actorRadius) {
  if (
    gateDestroyed ||
    gateTargetOpenAmount > 0.5 ||
    actorY >= gateDoorTopY ||
    actorY + actorHeight <= 0
  ) {
    return false;
  }

  const halfDepth =
    gateDoorDepth / 2 + 0.48 * gateUnit;
  for (const door of gateDoors) {
    const deltaX = x - door.position.x;
    const deltaZ = z - door.position.z;
    const cosine = Math.cos(door.rotation.y);
    const sine = Math.sin(door.rotation.y);
    const localX = cosine * deltaX - sine * deltaZ;
    const localZ = sine * deltaX + cosine * deltaZ;
    const leafCenterX = -door.userData.side * gateLeafWidth / 2;
    if (
      Math.abs(localX - leafCenterX) < gateLeafWidth / 2 + actorRadius &&
      Math.abs(localZ) < halfDepth + actorRadius
    ) {
      return true;
    }
  }
  return false;
}

function hitsCityWall(
  x,
  z,
  actorY = player.position.y,
  actorHeight = playerCollisionHeight,
  actorRadius = playerCollisionRadius,
) {
  const stairSurface = getStairSurfaceHeight(x, z);
  if (
    stairSurface !== null &&
    actorY >= stairSurface - 0.25 &&
    actorY <= stairSurface + 0.25
  ) {
    return false;
  }

  const actorTop = actorY + actorHeight;
  if (actorY < wallTopY && actorTop > 0) {
    if (hitsGateDoor(x, z, actorY, actorHeight, actorRadius)) return true;
    const collisionDistance = wallThickness / 2 + Math.max(actorRadius, 0.65);
    const alongLimit = wallEdge + collisionDistance;
    const nearNorthWall = Math.abs(z + wallEdge) < collisionDistance && Math.abs(x) < alongLimit;
    if (nearNorthWall) {
      if (Math.abs(x) >= gateHalfWidth - 0.65) return true;
    }
    const nearSouthWall = Math.abs(z - wallEdge) < collisionDistance && Math.abs(x) < alongLimit;
    if (nearSouthWall) return true;
    const nearWestWall = Math.abs(x + wallEdge) < collisionDistance && Math.abs(z) < alongLimit;
    if (nearWestWall) return true;
    const nearEastWall = Math.abs(x - wallEdge) < collisionDistance && Math.abs(z) < alongLimit;
    if (nearEastWall) return true;
  }

  const jambTop = 14.5 * gateUnit;
  if (actorY < jambTop && actorTop > 0) {
    if (
      Math.abs(Math.abs(x) - 13 * gateUnit) < 1.5 * gateUnit + actorRadius &&
      Math.abs(z - gateZ) < (wallThickness + gateUnit) / 2 + actorRadius
    ) {
      return true;
    }
  }
  return false;
}

function overlapsCollisionBoxXZ(box, x, z, actorRadius) {
  const closestX = THREE.MathUtils.clamp(x, box.minX, box.maxX);
  const closestZ = THREE.MathUtils.clamp(z, box.minZ, box.maxZ);
  const distanceX = x - closestX;
  const distanceZ = z - closestZ;
  return distanceX * distanceX + distanceZ * distanceZ < actorRadius * actorRadius;
}

function overlapsStairArea(x, z, radius = 0) {
  for (const box of stairExclusionBoxes) {
    if (overlapsCollisionBoxXZ(box, x, z, radius)) return true;
  }
  for (const box of runtimeStairExclusionBoxes) {
    if (overlapsCollisionBoxXZ(box, x, z, radius)) return true;
  }
  return false;
}

function getCollisionBoxYBounds(box, x) {
  if (!box.roofSurface) {
    return { minY: box.minY, maxY: box.maxY };
  }
  const cosine = Math.cos(box.roofRotation);
  const sine = Math.sin(box.roofRotation);
  const localX = THREE.MathUtils.clamp(x, box.minX, box.maxX) - box.roofCenterX;
  const candidates = [];
  for (const localY of [-box.roofHalfThickness, box.roofHalfThickness]) {
    const positionX = (localX + localY * sine) / cosine;
    if (positionX >= -box.roofHalfLength && positionX <= box.roofHalfLength) {
      candidates.push(box.roofCenterY + positionX * sine + localY * cosine);
    }
  }
  for (const positionX of [-box.roofHalfLength, box.roofHalfLength]) {
    const localY = (positionX * cosine - localX) / sine;
    if (
      Math.abs(localY) <= box.roofHalfThickness + 0.000001
    ) {
      candidates.push(box.roofCenterY + positionX * sine + localY * cosine);
    }
  }
  if (candidates.length === 0) {
    return { minY: box.minY, maxY: box.maxY };
  }
  return {
    minY: Math.min(...candidates),
    maxY: Math.max(...candidates),
  };
}

function hitsCollisionBoxes(boxes, x, z, actorY, actorHeight, actorRadius) {
  const actorTop = actorY + actorHeight;
  for (const box of boxes) {
    if (!overlapsCollisionBoxXZ(box, x, z, actorRadius)) continue;
    const bounds = box.roofSurface ? getCollisionBoxYBounds(box, x) : box;
    const { minY, maxY } = bounds;
    if (
      box.walkableSurface &&
      actorY >= maxY - terrainDefaults.maxStepHeight - 0.0001
    ) continue;
    if (
      actorTop > minY + 0.0001 &&
      actorY < maxY - 0.0001
    ) return true;
  }
  return false;
}

function getLineBoxIntersection(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  box,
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
      if (start < minimum || start > maximum) return null;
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
    if (near > far) return null;
  }
  return near <= 1 && far >= 0 ? near : null;
}

function lineIntersectsXZGateRect(startX, startZ, endX, endZ, box) {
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

function isRangedLineBlocked(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  ignoredSceneObjectId = null,
  includeEnd = false,
) {
  if (lineHitsOutlyingCastleGate(
    startX,
    startY,
    startZ,
    endX,
    endY,
    endZ,
    includeEnd,
  )) {
    return true;
  }
  for (let group = 0; group < 6; group += 1) {
    const boxes = group === 0 ? wallCollisionBoxes
      : group === 1 ? stairRailingCollisionBoxes
      : group === 2 ? stairSolidCollisionBoxes
      : group === 3 ? stairWallCollisionBoxes
      : group === 4 ? towerLintelCollisionBoxes
      : courtyardStructureCollisionBoxes;
    for (const box of boxes) {
      if (group === 0 && box.minY >= wallTopY) continue;
      if (ignoredSceneObjectId && box.sceneObjectId === ignoredSceneObjectId) continue;
      if (!blocksRangedLineOfSight(box)) continue;
      const intersection = getLineBoxIntersection(
        startX,
        startY,
        startZ,
        endX,
        endY,
        endZ,
        box,
      );
      if (intersection !== null && intersection > 0.015 && (includeEnd || intersection < 0.985)) {
        return true;
      }
    }
  }

  if (
    lineHitsTower(startX, startY, startZ, endX, endY, endZ, includeEnd)
  ) {
    return true;
  }

  const distance = Math.hypot(endX - startX, endY - startY, endZ - startZ);
  const samples = Math.ceil(distance / 0.35);
  for (let sample = 1; sample < samples + (includeEnd ? 1 : 0); sample += 1) {
    const progress = sample / samples;
    const x = THREE.MathUtils.lerp(startX, endX, progress);
    const y = THREE.MathUtils.lerp(startY, endY, progress);
    const z = THREE.MathUtils.lerp(startZ, endZ, progress);
    if (
      hitsCityWall(x, z, y - 0.015, 0.03, 0.02)
    ) {
      return true;
    }
  }
  return false;
}

function lineHitsOutlyingCastleGate(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  includeEnd = false,
) {
  for (const castle of outlyingCastles) {
    if (
      castle.gateDestroyed ||
      castle.gateOpenAmount >= 0.95
    ) continue;
    const startDeltaX = startX - castle.x;
    const startDeltaZ = startZ - castle.z;
    const endDeltaX = endX - castle.x;
    const endDeltaZ = endZ - castle.z;
    const localStartX =
      castle.rotationCosine * startDeltaX -
      castle.rotationSine * startDeltaZ;
    const localStartZ =
      castle.rotationSine * startDeltaX +
      castle.rotationCosine * startDeltaZ;
    const localEndX =
      castle.rotationCosine * endDeltaX -
      castle.rotationSine * endDeltaZ;
    const localEndZ =
      castle.rotationSine * endDeltaX +
      castle.rotationCosine * endDeltaZ;
    const floorY =
      castle.groundY + castle.foundationHeight;
    outlyingGateRayBox.minZ = -castle.wallHalfExtent - 2.5;
    outlyingGateRayBox.maxZ = -castle.wallHalfExtent - 1.6;
    const intersection = getLineBoxIntersection(
      localStartX,
      startY - floorY,
      localStartZ,
      localEndX,
      endY - floorY,
      localEndZ,
      outlyingGateRayBox,
    );
    if (
      intersection !== null &&
      intersection > 0.015 &&
      (includeEnd || intersection < 0.985)
    ) return true;
  }
  return false;
}

const outlyingGateRayBox = {
  minX: -4.25,
  maxX: 4.25,
  minY: 0,
  maxY: 5.8,
  minZ: 0,
  maxZ: 0,
};

function isCourtyardStructureBlockingLine(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  includeEnd = false,
) {
  for (const box of courtyardStructureCollisionBoxes) {
    if (!blocksRangedLineOfSight(box)) continue;
    const intersection = getLineBoxIntersection(
      startX,
      startY,
      startZ,
      endX,
      endY,
      endZ,
      box,
    );
    if (intersection !== null && intersection > 0.001 && (includeEnd || intersection < 0.999)) return true;
  }
  return false;
}

function isGroundRangedAttackingCentralWall(shooter, target) {
  return Boolean(
    shooter.weaponType >= 2 &&
    !isOnWall(shooter) &&
    isOnWall(target) &&
    isCastleDefender(target) &&
    !target.homeCastleId
  );
}

function getCentralWallRangedFiringPosition(shooter, target) {
  if (!isGroundRangedAttackingCentralWall(shooter, target)) return null;
  let bestX = shooter.x;
  let bestZ = shooter.z;
  let bestDistance = Infinity;
  for (let side = 0; side < 4; side += 1) {
    let candidateX;
    let candidateZ;
    if (side === 0) {
      candidateX = THREE.MathUtils.clamp(target.x, -wallEdge + 2, wallEdge - 2);
      candidateZ = -wallEdge - 7;
    } else if (side === 1) {
      candidateX = THREE.MathUtils.clamp(target.x, -wallEdge + 2, wallEdge - 2);
      candidateZ = wallEdge + 7;
    } else if (side === 2) {
      candidateX = wallEdge + 7;
      candidateZ = THREE.MathUtils.clamp(target.z, -wallEdge + 2, wallEdge - 2);
    } else {
      candidateX = -wallEdge - 7;
      candidateZ = THREE.MathUtils.clamp(target.z, -wallEdge + 2, wallEdge - 2);
    }
    const probe = {
      x: candidateX,
      groundY: 0,
      z: candidateZ,
      heading: Math.atan2(-(target.x - candidateX), -(target.z - candidateZ)),
      weaponType: shooter.weaponType,
      index: -shooter.index - side - 1,
      rangedLeadTarget: false,
    };
    const distance = Math.hypot(candidateX - shooter.x, candidateZ - shooter.z);
    if (
      distance < bestDistance &&
      hasRangedLineOfSight(probe, target) &&
      hasClearProjectileTrajectory(probe, target)
    ) {
      bestX = candidateX;
      bestZ = candidateZ;
      bestDistance = distance;
    }
  }
  return bestDistance < Infinity
    ? { x: bestX, z: bestZ }
    : null;
}

function hasRangedLineOfSight(shooter, target) {
  if (
    !shooter.renderActive &&
    target?.isPlayer &&
    canOutlyingGateSideWallArcherEngage(shooter, target)
  ) {
    return true;
  }
  for (const castle of outlyingCastles) {
    if (
      castle.gateDestroyed ||
      castle.gateOpenAmount >= 0.95
    ) continue;
    const shooterInside = isPhysicallyInsideOutlyingCastle(castle, shooter);
    const targetInside = isPhysicallyInsideOutlyingCastle(castle, target);
    if (
      shooterInside !== targetInside &&
      !(
        isOutlyingWallGarrison(shooter) &&
        shooter.homeCastleId === castle.id &&
        (
          targetInside ||
          isOutlyingWallExteriorRangedTarget(castle, target)
        )
      ) &&
      !(
        shooter.weaponType >= 2 &&
        !shooterInside &&
        target?.homeCastleId === castle.id &&
        target.garrisonLevel === "wall"
      )
    ) return false;
  }

  if (
    isOutlyingWallGarrison(shooter) &&
    getDynamicGateLineOfSightBoxes().some((box) =>
      !(
        box.castleId === shooter.homeCastleId &&
        isOutlyingWallExteriorRangedTarget(
          outlyingCastlesById.get(shooter.homeCastleId), target,
        )
      ) &&
      lineIntersectsXZGateRect(
        shooter.x,
        shooter.z,
        target.x,
        target.z,
        box,
      )
    )
  ) return false;
  const shooterX = Math.round(shooter.x * 2);
  const shooterY = Math.round(shooter.groundY * 2);
  const shooterZ = Math.round(shooter.z * 2);
  const targetX = Math.round(target.x * 2);
  const targetY = Math.round(target.groundY * 2);
  const targetZ = Math.round(target.z * 2);
  const outlyingGateState = outlyingCastles
    .map((castle) =>
      `${castle.id}:${castle.gateDestroyed ? 1 : 0}:${Math.round(castle.gateOpenAmount * 20)}`
    )
    .join("|");
  const cacheKey = [
    shooter.index,
    target.index,
    shooterX,
    shooterY,
    shooterZ,
    targetX,
    targetY,
    targetZ,
    gateDestroyed ? 1 : 0,
    outlyingGateState,
  ].join(":");
  if (!shooter.rangedLineOfSightCache) {
    shooter.rangedLineOfSightCache = new Map();
  }
  const cached = shooter.rangedLineOfSightCache.get(cacheKey);
  if (cached?.expiresAt > elapsed) {
    return cached.visible;
  }
  const visible = !isGateBlockingAttack(shooter, target) && !isRangedLineBlocked(
    shooter.x,
    shooter.groundY + 1.16,
    shooter.z,
    target.x,
    target.groundY + 0.9,
    target.z,
  );
  shooter.rangedLineOfSightCache.set(cacheKey, {
    visible,
    expiresAt: elapsed + 0.45,
  });
  if (shooter.rangedLineOfSightCache.size > 48) {
    for (const [key, value] of shooter.rangedLineOfSightCache) {
      if (value.expiresAt <= elapsed) {
        shooter.rangedLineOfSightCache.delete(key);
      }
    }
    while (shooter.rangedLineOfSightCache.size > 48) {
      const oldestKey = shooter.rangedLineOfSightCache.keys().next().value;
      shooter.rangedLineOfSightCache.delete(oldestKey);
    }
  }
  return visible;
}

function isGateBlockingAttack(attacker, target) {
  if (
    gateDestroyed
  ) {
    return false;
  }
  const startY = attacker.groundY + 1.16;
  const endY = target.groundY + 0.9;
  if (gateOpenAmount <= 0.01 && gateTargetOpenAmount <= 0.01) {
    const intersection = getLineBoxIntersection(
      attacker.x,
      startY,
      attacker.z,
      target.x,
      endY,
      target.z,
      {
        minX: -gateHalfWidth,
        maxX: gateHalfWidth,
        minY: 0,
        maxY: gateDoorTopY,
        minZ: gateFaceZ - gateDoorDepth,
        maxZ: gateFaceZ + gateDoorDepth,
      },
    );
    return intersection !== null && intersection > 0.001 &&
      intersection < 0.999;
  }
  const distance = Math.hypot(
    target.x - attacker.x,
    target.groundY - attacker.groundY,
    target.z - attacker.z,
  );
  const samples = Math.max(1, Math.ceil(distance / 0.12));
  for (let sample = 1; sample < samples; sample += 1) {
    const progress = sample / samples;
    const x = THREE.MathUtils.lerp(attacker.x, target.x, progress);
    const y = THREE.MathUtils.lerp(startY, endY, progress);
    const z = THREE.MathUtils.lerp(attacker.z, target.z, progress);
    if (hitsGateDoor(x, z, y - 0.015, 0.03, 0.02)) return true;
  }
  return false;
}

function lineHitsTower(
  startX,
  startY,
  startZ,
  endX,
  endY,
  endZ,
  includeEnd = false,
) {
  return lineHitsCentralTowers(
    startX, startY, startZ, endX, endY, endZ, centralTowerLineOfSight,
    false, includeEnd,
  );
}

function hitsWallCrenels(x, z, actorY, actorHeight, actorRadius) {
  return actorY + actorHeight > wallTopY &&
    hitsCollisionBoxes(wallCollisionBoxes, x, z, actorY, actorHeight, actorRadius);
}

function hitsStairRailings(x, z, actorY, actorHeight, actorRadius) {
  if (!overlapsStairArea(x, z, actorRadius)) return false;
  if (
    hitsCollisionBoxes(stairRailingCollisionBoxes, x, z, actorY, actorHeight, actorRadius) ||
    hitsCollisionBoxes(stairWallCollisionBoxes, x, z, actorY, actorHeight, actorRadius)
  ) {
    return true;
  }
  const stairSurface = getStairSurfaceHeight(x, z);
  if (stairSurface !== null && actorY >= stairSurface - 0.25 && actorY <= stairSurface + 0.25) {
    return false;
  }
  if (
    isAtStairEntrance(x, z, actorRadius) &&
    actorY <= stairRiser + 0.05
  ) {
    return false;
  }
  return stairSolidCollisionBoxes.some((box) =>
    box.maxY > actorY + stairRiser + 0.05 &&
    actorY + actorHeight > box.minY &&
    actorY < box.maxY &&
    overlapsCollisionBoxXZ(box, x, z, actorRadius)
  );
}

function hitsTower(x, z, actorY, actorHeight, actorRadius) {
  const actorTop = actorY + actorHeight;
  for (const tower of towerPositions) {
    const dx = x - tower.x;
    const dz = z - tower.z;
    const distance = Math.hypot(dx, dz);

    if (actorY < wallTopY && actorTop > 0 && distance < 10 * fortificationScale + actorRadius) {
      if (distance < 0.001 && tower.passageDirections.length > 0) {
        continue;
      }
      const angle = (Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2);
      const openingHalfAngle =
        towerPassageHalfAngle +
        Math.asin(Math.min(1, actorRadius / Math.max(distance, actorRadius)));
      const isPassageOpening = tower.passageDirections.some(([directionX, directionZ]) => {
        const openingAngle =
          (Math.atan2(directionX, directionZ) + Math.PI * 2) % (Math.PI * 2);
        const difference = Math.abs(angle - openingAngle);
        return Math.min(difference, Math.PI * 2 - difference) < openingHalfAngle;
      });
      if (!isPassageOpening) return true;
    }

    if (actorY < towerPassageTopY && actorTop > wallTopY) {
      const passageInnerRadius =
        Math.min(
          towerRadiusAt(wallTopY),
          towerRadiusAt(towerPassageTopY),
        ) - towerInwardWallExtra;
      const passageOuterRadius = Math.max(towerRadiusAt(wallTopY), towerRadiusAt(towerPassageTopY));
      const touchesPassageBand =
        distance + actorRadius >= passageInnerRadius &&
        distance - actorRadius <= passageOuterRadius;
      if (touchesPassageBand) {
        const angle = (Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2);
        const openingHalfAngle = towerPassageHalfAngle;
        const doorwayClearanceTop =
          wallTopY + towerPassageClearanceHeight;
        const belowDoorLintel =
          actorY < doorwayClearanceTop &&
          actorTop > wallTopY;
        const isPassageOpening =
          belowDoorLintel &&
          tower.passageDirections.some(([directionX, directionZ]) => {
            const openingAngle =
              (Math.atan2(directionX, directionZ) + Math.PI * 2) % (Math.PI * 2);
            const difference = Math.abs(angle - openingAngle);
            return Math.min(difference, Math.PI * 2 - difference) < openingHalfAngle;
          });
        if (!isPassageOpening) return true;
      }
    }

    if (
      actorY < towerBodyHeight &&
      actorTop > towerPassageTopY &&
      distance + actorRadius >=
        towerUpperOuterRadius - towerInwardWallExtra &&
      distance - actorRadius <= towerUpperOuterRadius
    ) {
      return true;
    }

    const capBottom = towerBodyHeight;
    const capTop = towerBodyHeight + 1.4 * fortificationScale;
    if (
      actorY < capTop &&
      actorTop > capBottom &&
      distance < 10 * fortificationScale + actorRadius
    ) {
      return true;
    }
  }
  return false;
}

function hitsNPC(x, z, actorY, actorHeight, actorRadius) {
  const actorTop = actorY + actorHeight;
  for (const npc of npcCrowd) {
    if (!npc.alive || !npc.renderActive) continue;
    const npcHeight = npcCollisionHeight * npc.scale;
    if (actorTop <= npc.groundY || actorY >= npc.groundY + npcHeight) continue;
    const dx = x - npc.x;
    const dz = z - npc.z;
    const minimumDistance = actorRadius + npcCollisionRadius * npc.scale;
    if (dx * dx + dz * dz < minimumDistance * minimumDistance) return true;
  }
  return false;
}

function hitsPlayerObstacle(x, z, actorY = player.position.y) {
  const inOutlyingGate =
    isOutlyingCastleGatePassage(x, z, actorY, playerCollisionHeight);
  return (
    hitsOutlyingCastleGate(x, z, actorY, playerCollisionHeight, playerCollisionRadius) ||
    hitsCityWall(x, z, actorY, playerCollisionHeight, playerCollisionRadius) ||
    hitsTower(x, z, actorY, playerCollisionHeight, playerCollisionRadius) ||
    hitsWallCrenels(x, z, actorY, playerCollisionHeight, playerCollisionRadius) ||
    hitsStairRailings(x, z, actorY, playerCollisionHeight, playerCollisionRadius) ||
    hitsCollisionBoxes(
      towerLintelCollisionBoxes,
      x,
      z,
      actorY,
      playerCollisionHeight,
      playerCollisionRadius,
    ) ||
    (!inOutlyingGate && hitsCollisionBoxes(
      getNearbyStructureCollisionBoxes(x, z),
      x,
      z,
      actorY,
      playerCollisionHeight,
      playerCollisionRadius,
    ))
  );
}

function isNPCSpawnPositionWalkable(
  x,
  z,
  groundY = 0,
  wallPatrol = false,
  ignoreNPCs = false,
) {
  const scale = 1.08;
  const radius = npcCollisionRadius * scale;
  const height = npcCollisionHeight * scale;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (
    Math.abs(x) > playerLimit ||
    Math.abs(z) > playerLimit
  ) return false;
  if (overlapsStairArea(x, z, radius)) return false;
  if (wallPatrol) {
    return !(
      hitsTower(x, z, groundY, height, radius) ||
      hitsWallCrenels(x, z, groundY, height, radius) ||
      hitsStairRailings(x, z, groundY, height, radius)
    );
  }
  const stairSurface = getStairSurfaceHeight(x, z);
  if (stairSurface !== null && Math.abs(stairSurface - groundY) > 0.01) return false;
  if (stairSurface === null && Math.abs(getSurfaceHeight(x, z, true) - groundY) > 0.01) {
    return false;
  }
  return !(
    hitsOutlyingCastleGate(x, z, groundY, height, radius) ||
    hitsCityWall(x, z, groundY, height, radius) ||
    hitsTower(x, z, groundY, height, radius) ||
    hitsWallCrenels(x, z, groundY, height, radius) ||
    hitsStairRailings(x, z, groundY, height, radius) ||
    hitsCollisionBoxes(
      towerLintelCollisionBoxes,
      x,
      z,
      groundY,
      height,
      radius,
    ) ||
    hitsCollisionBoxes(
      getNearbyStructureCollisionBoxes(x, z),
      x,
      z,
      groundY,
      height,
      radius,
    ) ||
    (!ignoreNPCs && hitsNPC(x, z, groundY, height, radius))
  );
}

function getPlayerSurfaceHeight(x, z, actorY) {
  let surface = getSurfaceHeight(x, z, true);
  const outlyingRampHeight = getOutlyingCastleRampHeight(x, z, actorY);
  if (outlyingRampHeight !== null) {
    surface = Math.max(surface, outlyingRampHeight);
  }
  const stairSurface = getStairSurfaceHeight(x, z);
  if (
    stairSurface !== null &&
    stairSurface > actorY + stairRiser + 0.05
  ) {
    surface = getTerrainHeight(x, z);
  }
  if (actorY >= towerBodyHeight - 0.25) {
    for (const tower of towerPositions) {
      const dx = x - tower.x;
      const dz = z - tower.z;
      if (dx * dx + dz * dz < (towerOuterRadius - 0.25) ** 2) {
        surface = Math.max(surface, towerTopY);
      }
    }
  } else if (actorY >= wallTopY - 0.25) {
    for (const tower of towerPositions) {
      const dx = x - tower.x;
      const dz = z - tower.z;
      const interiorFloorRadius =
        towerUpperOuterRadius - towerInwardWallExtra +
        playerCollisionRadius + 0.18;
      if (dx * dx + dz * dz <= interiorFloorRadius * interiorFloorRadius) {
        surface = Math.max(surface, wallTopY);
      }
    }
  }
  const nearbyStructureBoxes = getNearbyStructureCollisionBoxes(x, z);
  for (const boxes of [wallCollisionBoxes, stairRailingCollisionBoxes, stairSolidCollisionBoxes, stairWallCollisionBoxes, towerLintelCollisionBoxes, nearbyStructureBoxes]) {
    for (const box of boxes) {
      const { maxY } = getCollisionBoxYBounds(box, x);
      if (
        maxY > surface &&
        maxY <= actorY + (box.roofSurface ? stairRiser + 0.05 : 0.08) &&
        overlapsCollisionBoxXZ(box, x, z, playerCollisionRadius)
      ) {
        surface = maxY;
      }
    }
  }
  return surface;
}

function resolvePlayerVerticalMotion(x, z, startY, endY) {
  let resolvedY = endY;
  for (const boxes of [wallCollisionBoxes, stairRailingCollisionBoxes, stairSolidCollisionBoxes, stairWallCollisionBoxes, towerLintelCollisionBoxes, getNearbyStructureCollisionBoxes(x, z)]) {
    for (const box of boxes) {
      const { minY, maxY } = getCollisionBoxYBounds(box, x);
      const crossesTop = endY < startY && startY >= maxY && resolvedY < maxY;
      const crossesBottom =
        endY > startY &&
        startY < maxY - 0.0001 &&
        startY + playerCollisionHeight <= minY &&
        resolvedY + playerCollisionHeight > minY;
      if (!crossesTop && !crossesBottom) continue;
      if (!overlapsCollisionBoxXZ(box, x, z, playerCollisionRadius)) continue;
      if (crossesTop) {
        resolvedY = maxY;
      } else {
        resolvedY = minY - playerCollisionHeight;
      }
    }
  }
  if (!towerLadderClimb && endY > startY) {
    for (const tower of towerPositions) {
      const dx = x - tower.x;
      const dz = z - tower.z;
      const roofRadius =
        towerOuterRadius + playerCollisionRadius - 0.12;
      if (dx * dx + dz * dz > roofRadius * roofRadius) continue;
      if (
        startY + playerCollisionHeight <= towerBodyHeight &&
        resolvedY + playerCollisionHeight > towerBodyHeight
      ) {
        resolvedY = towerBodyHeight - playerCollisionHeight;
        jumpVelocity = 0;
      }
    }
  }
  if (!towerLadderClimb && endY < startY) {
    for (const tower of towerPositions) {
      const dx = x - tower.x;
      const dz = z - tower.z;
      const interiorRadius =
        towerUpperOuterRadius - towerInwardWallExtra +
        playerCollisionRadius + 0.18;
      const isInsideTower =
        dx * dx + dz * dz <= interiorRadius * interiorRadius;
      if (!isInsideTower) continue;

      if (startY >= wallTopY - 0.001 && resolvedY < wallTopY) {
        resolvedY = wallTopY;
        jumpVelocity = 0;
      }
      if (startY >= towerTopY - 0.001 && resolvedY < towerTopY) {
        resolvedY = towerTopY;
        jumpVelocity = 0;
      }
    }
  }
  if (!towerLadderClimb && endY < towerPassageTopY) {
    for (const tower of towerPositions) {
      const dx = x - tower.x;
      const dz = z - tower.z;
      const interiorFloorRadius =
        towerUpperOuterRadius - towerInwardWallExtra +
        playerCollisionRadius + 0.18;
      if (
        dx * dx + dz * dz <= interiorFloorRadius * interiorFloorRadius &&
        startY >= wallTopY - 0.08 &&
        resolvedY < wallTopY
      ) {
        resolvedY = wallTopY;
        jumpVelocity = 0;
        break;
      }
    }
  }
  return resolvedY;
}

const pairCount = maxNPCCount * 2;
const npcBodyMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.86 });
const npcHeadMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.78 });
const npcEyeMaterial = new THREE.MeshStandardMaterial({ color: "#f7f0dd", roughness: 0.44 });
const npcPupilMaterial = new THREE.MeshStandardMaterial({ color: "#302820", roughness: 0.42 });
const npcMouthMaterial = new THREE.MeshStandardMaterial({ color: "#633b39", roughness: 0.8 });
const npcHandMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.82 });
const npcLegMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.88 });
const npcBootMaterial = new THREE.MeshStandardMaterial({ color: "#59463a", roughness: 0.9 });
const npcBodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 0.46, 2, 6), npcBodyMaterial, maxNPCCount);
const npcNecks = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.11, 0.14, 2, 6), npcHeadMaterial, maxNPCCount);
const npcHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.23, 10, 8), npcHeadMaterial, maxNPCCount);
const npcEyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.052, 6, 5), npcEyeMaterial, pairCount);
const npcPupils = new THREE.InstancedMesh(new THREE.SphereGeometry(0.027, 6, 5), npcPupilMaterial, pairCount);
const npcNoses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 6, 5), npcHeadMaterial, maxNPCCount);
const npcMouths = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.022, 0.018), npcMouthMaterial, maxNPCCount);
const npcArms = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.075, 0.34, 2, 5), npcBodyMaterial, pairCount);
const npcHands = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 6, 5), npcHandMaterial, pairCount);
const npcLegs = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.09, 0.34, 2, 5), npcLegMaterial, pairCount);
const npcBoots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.12, 0.27), npcBootMaterial, pairCount);
const npcCitizenHairMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.92 });
const npcCitizenHairCaps = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.27, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  npcCitizenHairMaterial,
  maxNPCCount,
);
const npcCitizenLongHair = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.21, 12, 8),
  npcCitizenHairMaterial,
  maxNPCCount,
);
const npcCitizenHairSides = new THREE.InstancedMesh(
  new THREE.CapsuleGeometry(0.075, 0.32, 3, 6),
  npcCitizenHairMaterial,
  pairCount,
);
const npcCitizenBangs = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.18, 10, 7),
  npcCitizenHairMaterial,
  maxNPCCount,
);
const npcCitizenBeards = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.11, 8, 6),
  npcCitizenHairMaterial,
  maxNPCCount,
);
const npcCitizenSkirts = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.15, 0.28, 0.52, 8),
  npcBodyMaterial,
  maxNPCCount,
);
const npcArtisanHammerHandles = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.025, 0.03, 0.55, 6),
  new THREE.MeshStandardMaterial({ color: "#725139", roughness: 0.76 }),
  maxNPCCount,
);
const npcArtisanHammerHeads = new THREE.InstancedMesh(
  new THREE.BoxGeometry(0.28, 0.11, 0.14),
  new THREE.MeshStandardMaterial({ color: "#92978e", metalness: 0.7, roughness: 0.38 }),
  maxNPCCount,
);
const npcTorchHandles = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.045, 0.055, 0.72, 6),
  new THREE.MeshStandardMaterial({ color: "#65452e", roughness: 0.9 }),
  maxNPCCount,
);
const npcTorchFlames = new THREE.InstancedMesh(
  new THREE.ConeGeometry(0.18, 0.46, 7),
  new THREE.MeshBasicMaterial({ color: "#ffd06a", toneMapped: false }),
  maxNPCCount,
);
const chainmailColorTexture = createChainmailTexture();
const chainmailBumpTexture = createChainmailTexture(true);
const plainArmorMaterials = [
  new THREE.MeshStandardMaterial({ color: "#66513a", metalness: 0.12, roughness: 0.82 }),
  new THREE.MeshStandardMaterial({ color: "#919b9b", metalness: 0.7, roughness: 0.4 }),
  new THREE.MeshStandardMaterial({ color: "#aeb7b9", metalness: 0.88, roughness: 0.3 }),
];
const armorMaterials = [
  new THREE.MeshStandardMaterial({ color: "#66513a", metalness: 0.12, roughness: 0.82 }),
  new THREE.MeshStandardMaterial({
    color: "#d8dedb",
    map: chainmailColorTexture,
    bumpMap: chainmailBumpTexture,
    bumpScale: 0.018,
    metalness: 0.72,
    roughness: 0.52,
  }),
  new THREE.MeshStandardMaterial({ color: "#aeb7b9", metalness: 0.88, roughness: 0.3 }),
];
const armorTrimMaterials = [
  new THREE.MeshStandardMaterial({ color: "#a17c49", metalness: 0.48, roughness: 0.5 }),
  new THREE.MeshStandardMaterial({ color: "#c1c7c1", metalness: 0.72, roughness: 0.34 }),
  new THREE.MeshStandardMaterial({ color: "#8c9698", metalness: 0.68, roughness: 0.38 }),
];
const helmetVisorMaterial = new THREE.MeshStandardMaterial({
  color: "#20272a",
  metalness: 0.3,
  roughness: 0.72,
});
const soldierArmor = armorMaterials.map((material, type) => ({
  chest: new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.3, 12, 8),
    material,
    maxNPCCount,
  ),
  backplate: new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 12, 8), material, maxNPCCount),
  helmet: new THREE.InstancedMesh(
    type === 0
      ? new THREE.SphereGeometry(0.21, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)
      : type === 1
        ? new THREE.BoxGeometry(0.48, 0.42, 0.34)
        : new THREE.CylinderGeometry(0.235, 0.275, 0.52, 8),
    plainArmorMaterials[type],
    maxNPCCount,
  ),
  helmetRim: new THREE.InstancedMesh(
    type === 0
      ? new THREE.CylinderGeometry(0.29, 0.29, 0.035, 12)
      : type === 1
        ? new THREE.BoxGeometry(0.5, 0.08, 0.12)
        : new THREE.BoxGeometry(0.5, 0.4, 0.065),
    type === 2 ? material : armorTrimMaterials[type],
    maxNPCCount,
  ),
  helmetSlit: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.2, 0.016, 0.012),
    helmetVisorMaterial,
    maxNPCCount,
  ),
  cheekGuards: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.075, 0.24, 0.12),
    plainArmorMaterials[type],
    pairCount,
  ),
  noseGuard: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.035, 0.17, 0.035),
    plainArmorMaterials[type],
    maxNPCCount,
  ),
  neckGuard: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.34, 0.14, 0.08),
    plainArmorMaterials[type],
    maxNPCCount,
  ),
  shoulders: new THREE.InstancedMesh(
    new THREE.SphereGeometry(type === 0 ? 0.13 : type === 1 ? 0.16 : 0.19, 8, 6),
    material,
    pairCount,
  ),
  faulds: new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 10, 6), material, maxNPCCount),
  backFaulds: new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 10, 6), material, maxNPCCount),
  bracers: new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(type === 2 ? 0.115 : 0.078, 0.2, 2, 5),
    material,
    pairCount,
  ),
  greaves: new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(type === 2 ? 0.12 : 0.085, 0.22, 2, 5),
    material,
    pairCount,
  ),
  thighPlates: new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(type === 2 ? 0.125 : 0.105, 0.18, 2, 6),
    material,
    pairCount,
  ),
  gauntlets: new THREE.InstancedMesh(
    new THREE.SphereGeometry(type === 2 ? 0.13 : 0.095, 8, 6),
    material,
    pairCount,
  ),
  sabatons: new THREE.InstancedMesh(
    type === 2
      ? new THREE.BoxGeometry(0.23, 0.16, 0.34)
      : new THREE.BoxGeometry(0.18, 0.12, 0.27),
    material,
    pairCount,
  ),
  gorget: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.16, 0.11, 8), material, maxNPCCount),
  trim: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.44, 0.035, 0.035),
    armorTrimMaterials[type],
    maxNPCCount,
  ),
  backTrim: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.44, 0.035, 0.035),
    armorTrimMaterials[type],
    maxNPCCount,
  ),
}));
const weaponMaterials = {
  steel: new THREE.MeshStandardMaterial({ color: "#c5c6b8", metalness: 0.8, roughness: 0.28 }),
  bladeEdge: new THREE.MeshStandardMaterial({ color: "#eef0e6", metalness: 0.92, roughness: 0.18 }),
  fuller: new THREE.MeshStandardMaterial({ color: "#737d80", metalness: 0.84, roughness: 0.32 }),
  wood: new THREE.MeshStandardMaterial({ color: "#725139", roughness: 0.76 }),
  leather: new THREE.MeshStandardMaterial({ color: "#493024", roughness: 0.94 }),
  brass: new THREE.MeshStandardMaterial({ color: "#a88642", metalness: 0.72, roughness: 0.34 }),
  string: new THREE.MeshStandardMaterial({ color: "#ded3ae", roughness: 0.86 }),
};
const swordBladeShape = new THREE.Shape();
swordBladeShape.moveTo(-0.052, 0);
swordBladeShape.lineTo(-0.068, 0.5);
swordBladeShape.lineTo(0, 0.72);
swordBladeShape.lineTo(0.068, 0.5);
swordBladeShape.lineTo(0.052, 0);
swordBladeShape.closePath();
const swordBladeGeometry = new THREE.ExtrudeGeometry(swordBladeShape, {
  depth: 0.028,
  bevelEnabled: true,
  bevelSegments: 1,
  bevelSize: 0.008,
  bevelThickness: 0.008,
});
swordBladeGeometry.translate(0, 0, -0.014);
const gripWrapGeometry = new THREE.TorusGeometry(0.037, 0.008, 5, 10);
gripWrapGeometry.rotateX(Math.PI / 2);
const soldierWeapons = [
  {
    blade: new THREE.InstancedMesh(swordBladeGeometry, weaponMaterials.steel, maxArmedNPCCount),
    fuller: new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.014, 0.48, 0.032),
      weaponMaterials.fuller,
      maxArmedNPCCount,
    ),
    edgeLeft: new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.012, 0.5, 0.018),
      weaponMaterials.bladeEdge,
      maxArmedNPCCount,
    ),
    edgeRight: new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.012, 0.5, 0.018),
      weaponMaterials.bladeEdge,
      maxArmedNPCCount,
    ),
    guard: new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.3, 0.055, 0.075),
      weaponMaterials.brass,
      maxArmedNPCCount,
    ),
    guardEndLeft: new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 8, 5),
      weaponMaterials.brass,
      maxArmedNPCCount,
    ),
    guardEndRight: new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 8, 5),
      weaponMaterials.brass,
      maxArmedNPCCount,
    ),
    grip: new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.034, 0.04, 0.23, 8),
      weaponMaterials.leather,
      maxArmedNPCCount,
    ),
    gripWrap: new THREE.InstancedMesh(gripWrapGeometry, weaponMaterials.string, maxArmedNPCCount),
    pommel: new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.075, 10, 6),
      weaponMaterials.brass,
      maxArmedNPCCount,
    ),
  },
  {
    shaft: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.18, 6), weaponMaterials.wood, maxArmedNPCCount),
    tip: new THREE.InstancedMesh(new THREE.ConeGeometry(0.1, 0.24, 6), weaponMaterials.steel, maxArmedNPCCount),
    collar: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 6), weaponMaterials.steel, maxArmedNPCCount),
  },
  {
    stock: new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.14, 0.72), weaponMaterials.wood, maxArmedNPCCount),
    limbs: new THREE.InstancedMesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.38, 0, 0),
          new THREE.Vector3(-0.25, 0, -0.055),
          new THREE.Vector3(0, 0, -0.085),
          new THREE.Vector3(0.25, 0, -0.055),
          new THREE.Vector3(0.38, 0, 0),
        ]),
        20,
        0.035,
        6,
        false,
      ),
      weaponMaterials.steel,
      maxArmedNPCCount,
    ),
    string: new THREE.InstancedMesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.38, 0, 0),
          new THREE.Vector3(0, 0, 0.25),
          new THREE.Vector3(0.38, 0, 0),
        ]),
        12,
        0.008,
        5,
        false,
      ),
      weaponMaterials.string,
      maxArmedNPCCount,
    ),
    rail: new THREE.InstancedMesh(new THREE.BoxGeometry(0.055, 0.045, 0.56), weaponMaterials.wood, maxArmedNPCCount),
    grip: new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.24, 0.13), weaponMaterials.wood, maxArmedNPCCount),
    trigger: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 6), weaponMaterials.steel, maxArmedNPCCount),
    stirrup: new THREE.InstancedMesh(new THREE.TorusGeometry(0.16, 0.025, 5, 12), weaponMaterials.steel, maxArmedNPCCount),
    bolt: new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 0.025, 0.5), weaponMaterials.wood, maxArmedNPCCount),
    boltTip: new THREE.InstancedMesh(new THREE.ConeGeometry(0.04, 0.12, 6), weaponMaterials.steel, maxArmedNPCCount),
  },
  {
    bow: new THREE.InstancedMesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, -0.48, 0),
          new THREE.Vector3(0, -0.34, -0.2),
          new THREE.Vector3(0, 0, -0.32),
          new THREE.Vector3(0, 0.34, -0.2),
          new THREE.Vector3(0, 0.48, 0),
        ]),
        12,
        0.025,
        5,
        false,
      ),
      weaponMaterials.wood,
      maxArmedNPCCount,
    ),
    stringUpper: new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 1, 0.018), weaponMaterials.string, maxArmedNPCCount),
    stringLower: new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 1, 0.018), weaponMaterials.string, maxArmedNPCCount),
    grip: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 6), weaponMaterials.wood, maxArmedNPCCount),
    arrow: new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.022, 0.56), weaponMaterials.wood, maxArmedNPCCount),
    arrowTip: new THREE.InstancedMesh(new THREE.ConeGeometry(0.035, 0.1, 6), weaponMaterials.steel, maxArmedNPCCount),
  },
];
const playerEquipmentVisuals = createPlayerEquipmentVisuals(
  player,
  playerArms,
  camera,
  scene,
  soldierWeapons[2],
  playerSword,
);
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) playerEquipmentVisuals.dispose();
});
const shieldGeometry = new THREE.CylinderGeometry(0.36, 0.36, 0.09, 12);
shieldGeometry.rotateX(Math.PI / 2);
function createSteelShieldShape(inset = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.58 + inset);
  shape.quadraticCurveTo(-0.39 + inset, -0.23, -0.46 + inset, 0.18);
  shape.lineTo(-0.48 + inset, 0.37 - inset);
  shape.quadraticCurveTo(-0.24, 0.48 - inset, 0, 0.43 - inset);
  shape.quadraticCurveTo(0.24, 0.48 - inset, 0.48 - inset, 0.37 - inset);
  shape.lineTo(0.46 - inset, 0.18);
  shape.quadraticCurveTo(0.39 - inset, -0.23, 0, -0.58 + inset);
  shape.closePath();
  return shape;
}
const steelShieldGeometry = new THREE.ExtrudeGeometry(
  createSteelShieldShape(),
  {
    depth: 0.065,
    bevelEnabled: true,
    bevelSegments: 1,
    bevelSize: 0.018,
    bevelThickness: 0.012,
  },
);
steelShieldGeometry.translate(0, 0, -0.0325);
const steelShieldRimShape = createSteelShieldShape();
steelShieldRimShape.holes.push(createSteelShieldShape(0.055));
const steelShieldRimGeometry = new THREE.ShapeGeometry(
  steelShieldRimShape,
  12,
);
steelShieldRimGeometry.translate(0, 0, -0.072);
const shieldEmblemMaterial = new THREE.MeshStandardMaterial({
  color: "#7f2024",
  roughness: 0.48,
  metalness: 0.12,
});
const soldierShields = {
  body: new THREE.InstancedMesh(shieldGeometry, weaponMaterials.wood, maxNPCCount),
  steelBody: new THREE.InstancedMesh(
    steelShieldGeometry,
    weaponMaterials.steel,
    maxNPCCount,
  ),
  rim: new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.33, 0.045, 6, 12),
    weaponMaterials.steel,
    maxNPCCount,
  ),
  steelRim: new THREE.InstancedMesh(
    steelShieldRimGeometry,
    weaponMaterials.steel,
    maxNPCCount,
  ),
  emblemVertical: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.12, 0.72, 0.025),
    shieldEmblemMaterial,
    maxNPCCount,
  ),
  emblemHorizontal: new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.62, 0.13, 0.025),
    shieldEmblemMaterial,
    maxNPCCount,
  ),
  boss: new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.11, 8, 6),
    weaponMaterials.steel,
    maxNPCCount,
  ),
};
const soldierFoodGeometry = new THREE.CapsuleGeometry(0.095, 0.2, 6, 10);
const soldierFoodPositions = soldierFoodGeometry.attributes.position;
for (let vertexIndex = 0; vertexIndex < soldierFoodPositions.count; vertexIndex += 1) {
  const x = soldierFoodPositions.getX(vertexIndex);
  const y = soldierFoodPositions.getY(vertexIndex);
  const z = soldierFoodPositions.getZ(vertexIndex);
  const irregularity =
    1 +
    Math.sin(y * 29 + x * 17) * 0.07 +
    Math.cos(z * 37 - y * 11) * 0.04;
  soldierFoodPositions.setXYZ(
    vertexIndex,
    x * irregularity,
    y,
    z * irregularity * (1.03 + Math.cos(y * 8) * 0.08),
  );
}
soldierFoodGeometry.computeVertexNormals();
const soldierFood = new THREE.InstancedMesh(
  soldierFoodGeometry,
  new THREE.MeshStandardMaterial({
    color: "#7a3424",
    emissive: "#35140d",
    emissiveIntensity: 0.08,
    roughness: 0.66,
  }),
  maxNPCCount,
);
const soldierFoodBone = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.026, 0.022, 0.43, 8),
  new THREE.MeshStandardMaterial({
    color: "#eadfc7",
    roughness: 0.82,
  }),
  maxNPCCount,
);
const npcFactionPennant = createNPCFactionPennantInstances(maxNPCCount);
const soldierShieldParts = Object.values(soldierShields);
const soldierWeaponParts = soldierWeapons.map((weapon) => Object.values(weapon));
const soldierSwordPartOffsets = [
  [soldierWeapons[0].blade, 0, 0.08, 0],
  [soldierWeapons[0].fuller, 0, 0.28, -0.001],
  [soldierWeapons[0].edgeLeft, -0.057, 0.29, 0.006],
  [soldierWeapons[0].edgeRight, 0.057, 0.29, 0.006],
  [soldierWeapons[0].guard, 0, 0.07, 0],
  [soldierWeapons[0].guardEndLeft, -0.16, 0.07, 0],
  [soldierWeapons[0].guardEndRight, 0.16, 0.07, 0],
  [soldierWeapons[0].grip, 0, 0, 0],
  [soldierWeapons[0].gripWrap, 0, -0.03, 0],
  [soldierWeapons[0].pommel, 0, -0.155, 0],
];
const npcInstances = [
  npcFactionPennant.pole,
  npcFactionPennant.flag,
  npcBodies,
  npcNecks,
  npcHeads,
  npcCitizenHairCaps,
  npcCitizenLongHair,
  npcCitizenHairSides,
  npcCitizenBangs,
  npcCitizenBeards,
  npcCitizenSkirts,
  npcArtisanHammerHandles,
  npcArtisanHammerHeads,
  npcEyes,
  npcPupils,
  npcNoses,
  npcMouths,
  npcArms,
  npcHands,
  npcLegs,
  npcBoots,
  npcTorchHandles,
  npcTorchFlames,
  soldierFood,
  soldierFoodBone,
  ...Object.values(soldierShields),
  ...soldierArmor.flatMap((armor) => [
    armor.chest,
    armor.backplate,
    armor.helmet,
    armor.helmetRim,
    armor.helmetSlit,
    armor.cheekGuards,
    armor.noseGuard,
    armor.neckGuard,
    armor.shoulders,
    armor.faulds,
    armor.backFaulds,
    armor.bracers,
    armor.greaves,
    armor.thighPlates,
    armor.gauntlets,
    armor.sabatons,
    armor.gorget,
    armor.trim,
    armor.backTrim,
  ]),
  ...soldierWeapons.flatMap((weapon) => Object.values(weapon)),
];
const soldierInstances = [
  ...soldierArmor.flatMap((armor) => [
    armor.chest,
    armor.backplate,
    armor.helmet,
    armor.helmetRim,
    armor.helmetSlit,
    armor.cheekGuards,
    armor.noseGuard,
    armor.neckGuard,
    armor.shoulders,
    armor.faulds,
    armor.backFaulds,
    armor.bracers,
    armor.greaves,
    armor.thighPlates,
    armor.gauntlets,
    armor.sabatons,
    armor.gorget,
    armor.trim,
    armor.backTrim,
  ]),
  ...soldierWeapons.flatMap((weapon) => Object.values(weapon)),
];
const hiddenInstanceMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
for (const instances of [
  npcFactionPennant.pole,
  npcFactionPennant.flag,
  npcBodies,
  npcNecks,
  npcHeads,
  npcNoses,
  npcMouths,
  npcCitizenHairCaps,
  npcCitizenLongHair,
  npcCitizenBangs,
  npcCitizenBeards,
  npcCitizenSkirts,
  npcArtisanHammerHandles,
  npcArtisanHammerHeads,
]) {
  for (let index = totalNPCs; index < maxNPCCount; index += 1) {
    instances.setMatrixAt(index, hiddenInstanceMatrix);
  }
}
for (const instances of [
  npcEyes,
  npcPupils,
  npcArms,
  npcHands,
  npcLegs,
  npcBoots,
  npcCitizenHairSides,
]) {
  for (let index = totalNPCs * 2; index < pairCount; index += 1) {
    instances.setMatrixAt(index, hiddenInstanceMatrix);
  }
}
for (const instances of soldierInstances) {
  for (let index = 0; index < instances.count; index += 1) {
    instances.setMatrixAt(index, hiddenInstanceMatrix);
  }
}
for (const instances of [
  npcTorchHandles,
  npcTorchFlames,
  soldierFood,
  soldierFoodBone,
  ...Object.values(soldierShields),
]) {
  for (let index = 0; index < instances.count; index += 1) {
    instances.setMatrixAt(index, hiddenInstanceMatrix);
  }
}
let arrowProjectileCapacity = maxArmedNPCCount * 4;
const arrowProjectileShaftMaterial = new THREE.MeshStandardMaterial({
  color: "#b7894f",
  emissive: "#5b3518",
  emissiveIntensity: 0.42,
  roughness: 0.68,
});
const arrowProjectileTipMaterial = new THREE.MeshStandardMaterial({
  color: "#e5e8df",
  emissive: "#81919b",
  emissiveIntensity: 0.32,
  metalness: 0.76,
  roughness: 0.28,
});
const arrowProjectileGlowMaterial = new THREE.MeshBasicMaterial({
  color: "#9ed8ff",
  transparent: true,
  opacity: 0.72,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  toneMapped: false,
});
const arrowProjectileShafts = new THREE.InstancedMesh(
  new THREE.BoxGeometry(0.04, 0.04, 0.68),
  arrowProjectileShaftMaterial,
  arrowProjectileCapacity,
);
const projectileTipGeometry = new THREE.ConeGeometry(0.052, 0.14, 6);
projectileTipGeometry.rotateX(Math.PI / 2);
const arrowProjectileTips = new THREE.InstancedMesh(
  projectileTipGeometry,
  arrowProjectileTipMaterial,
  arrowProjectileCapacity,
);
const projectileGlowGeometry = new THREE.CapsuleGeometry(0.075, 0.72, 3, 6);
projectileGlowGeometry.rotateX(Math.PI / 2);
const arrowProjectileGlows = new THREE.InstancedMesh(
  projectileGlowGeometry,
  arrowProjectileGlowMaterial,
  arrowProjectileCapacity,
);
arrowProjectileGlows.renderOrder = 8;
arrowProjectileGlows.visible = false;
const arrowProjectileSlots = Array.from({ length: arrowProjectileCapacity }, () => ({
  active: false,
  gatePiercing: false,
  x: 0,
  y: 0,
  z: 0,
  direction: new THREE.Vector3(),
  shooterIndex: -1,
  targetIndex: -1,
  damage: 0,
  velocityX: 0,
  velocityY: 0,
  velocityZ: 0,
  gravity: 0,
  age: 0,
  guardTargetIndex: -1,
  guardTargetGeneration: 0,
  guardResult: null,
}));
const mapProjectileTrails = [];
const gateRockMaterial = new THREE.MeshStandardMaterial({
  color: "#77746e",
  roughness: 0.98,
});
const gateRocks = new THREE.InstancedMesh(
  new THREE.DodecahedronGeometry(0.3, 0),
  gateRockMaterial,
  gateRockCapacity,
);
const gateRockSlots = Array.from({ length: gateRockCapacity }, () => ({
  active: false,
  x: 0,
  y: 0,
  z: 0,
  velocityX: 0,
  velocityY: 0,
  velocityZ: 0,
  rotationX: 0,
  rotationY: 0,
  shooterIndex: -1,
  targetIndex: -1,
  damage: 0,
  age: 0,
}));
const projectileTransform = new THREE.Object3D();
const projectileForward = new THREE.Vector3(0, 0, 1);
for (let index = 0; index < arrowProjectileCapacity; index += 1) {
  arrowProjectileShafts.setMatrixAt(index, hiddenInstanceMatrix);
  arrowProjectileTips.setMatrixAt(index, hiddenInstanceMatrix);
  arrowProjectileGlows.setMatrixAt(index, hiddenInstanceMatrix);
}
for (let index = 0; index < gateRockCapacity; index += 1) {
  gateRocks.setMatrixAt(index, hiddenInstanceMatrix);
}
arrowProjectileShafts.instanceMatrix.needsUpdate = true;
arrowProjectileTips.instanceMatrix.needsUpdate = true;
arrowProjectileGlows.instanceMatrix.needsUpdate = true;
gateRocks.instanceMatrix.needsUpdate = true;
arrowProjectileShafts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
arrowProjectileTips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
arrowProjectileGlows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
gateRocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
arrowProjectileShafts.frustumCulled = false;
arrowProjectileTips.frustumCulled = false;
arrowProjectileGlows.frustumCulled = false;
gateRocks.frustumCulled = false;
scene.add(
  arrowProjectileShafts,
  arrowProjectileTips,
  arrowProjectileGlows,
  gateRocks,
);

function resizeInstancedMesh(instances, capacity) {
  denseInstanceControllers.get(instances).resize(capacity);
}

function ensureNPCSpawnCapacity(minimumCapacity = 0, spawnRole = null) {
  const recycledNPC = findReusableNPC(spawnRole);
  if (
    (npcCrowd.length < maxNPCCount || recycledNPC) &&
    (spawnRole === "civilian" ||
      recycledNPC?.weaponIndex >= 0 || findAvailableWeaponIndex(recycledNPC) >= 0) &&
    minimumCapacity <= maxNPCCount
  ) return;
  const oldMaxNPCCount = maxNPCCount;
  const growth = Math.max(
    40,
    minimumCapacity - maxNPCCount,
    Math.ceil(maxNPCCount * 0.5),
  );
  maxNPCCount += growth;
  maxArmedNPCCount += growth;
  npcTypedState.ensureCapacity(maxNPCCount);
  for (const instances of npcInstances) {
    const multiplier = instances === npcArms
      || instances === npcHands
      || instances === npcLegs
      || instances === npcBoots
      || instances === npcEyes
      || instances === npcPupils
      || instances === npcCitizenHairSides
      || soldierArmor.some((armor) => [
        armor.cheekGuards,
        armor.shoulders,
        armor.bracers,
        armor.greaves,
        armor.thighPlates,
        armor.gauntlets,
        armor.sabatons,
      ].includes(instances))
      ? 2
      : 1;
    resizeInstancedMesh(instances, maxNPCCount * multiplier);
  }

  const oldProjectileCapacity = arrowProjectileCapacity;
  arrowProjectileCapacity = maxArmedNPCCount * 4;
  resizeInstancedMesh(arrowProjectileShafts, arrowProjectileCapacity);
  resizeInstancedMesh(arrowProjectileTips, arrowProjectileCapacity);
  resizeInstancedMesh(arrowProjectileGlows, arrowProjectileCapacity);
  for (let index = oldProjectileCapacity; index < arrowProjectileCapacity; index += 1) {
    arrowProjectileSlots.push({
      active: false,
      gatePiercing: false,
      x: 0,
      y: 0,
      z: 0,
      direction: new THREE.Vector3(),
      shooterIndex: -1,
      targetIndex: -1,
      damage: 0,
      velocityX: 0,
      velocityY: 0,
      velocityZ: 0,
      gravity: 0,
      age: 0,
    });
  }
  for (let index = oldMaxNPCCount; index < maxNPCCount; index += 1) {
    for (const instances of npcInstances) {
      const multiplier = instances.instanceMatrix.count / maxNPCCount;
      if (Math.abs(multiplier - 2) < 0.001) {
        instances.setMatrixAt(index * 2, hiddenInstanceMatrix);
        instances.setMatrixAt(index * 2 + 1, hiddenInstanceMatrix);
      } else {
        instances.setMatrixAt(index, hiddenInstanceMatrix);
      }
    }
  }
}

const bloodParticleCapacity = 960;
const bloodParticles = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(0.035, 1),
  new THREE.MeshStandardMaterial({
    color: "#8f1717",
    roughness: 0.48,
    metalness: 0.05,
  }),
  bloodParticleCapacity,
);
bloodParticles.frustumCulled = false;
bloodParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const bloodParticleSlots = Array.from({ length: bloodParticleCapacity }, () => ({
  active: false,
  x: 0,
  y: 0,
  z: 0,
  velocityX: 0,
  velocityY: 0,
  velocityZ: 0,
  life: 0,
  maxLife: 0,
  size: 1,
}));
const bloodParticleTransform = new THREE.Object3D();
for (let index = 0; index < bloodParticleCapacity; index += 1) {
  bloodParticles.setMatrixAt(index, hiddenInstanceMatrix);
}
bloodParticles.instanceMatrix.needsUpdate = true;
scene.add(bloodParticles);

const denseInstanceControllers = new Map();
for (const instances of [
  ...npcInstances,
  arrowProjectileShafts,
  arrowProjectileTips,
  arrowProjectileGlows,
  gateRocks,
  bloodParticles,
]) {
  denseInstanceControllers.set(instances, createDenseInstances(instances));
}

const npcCrowd = [];
const npcTypedState = createNPCTypedState(maxNPCCount);
const npcRootTransform = new THREE.Object3D();
const npcPartTransform = new THREE.Object3D();
const weaponRootTransform = new THREE.Object3D();
const npcInstanceMatrix = new THREE.Matrix4();
const weaponRootMatrix = new THREE.Matrix4();
const npcLimbDirection = new THREE.Vector3();
const npcLimbAxis = new THREE.Vector3(0, 1, 0);
const skinTones = ["#f0c49a", "#dba77d", "#b8795b", "#8d5b48"].map((color) => new THREE.Color(color));
const banditOutfits = ["#5b3731", "#433934", "#6a3d32", "#4c352a"].map((color) => new THREE.Color(color));
const citizenHairColors = ["#30231d", "#573c2b", "#8b623b", "#66574a"].map((color) => new THREE.Color(color));
const citizenFemaleOutfits = ["#80515b", "#697650", "#876848", "#526d79"].map((color) => new THREE.Color(color));
const banditStartIndex = totalNPCs - banditCount;
const getInitialSoldierHungerForType = createInitialSoldierHungerAssigner();

for (let index = 0; index <= crowdNPCCount; index += 1) {
  let x;
  let z;
  let heading;
  let turnTimer = random() * 3;
  const isRecruiter = index === crowdNPCCount;
  const isSoldier = index < soldierCount || isRecruiter;
  const isBandit = !isRecruiter && index >= banditStartIndex;
  const isArtisan =
    !isSoldier &&
    !isBandit &&
    index >= soldierCount &&
    index < soldierCount + artisanCount;
  const isChef =
    !isSoldier &&
    !isBandit &&
    index >= soldierCount + artisanCount &&
    index < soldierCount + artisanCount + chefCount;
  const ordinaryCitizenIndex =
    index - soldierCount - artisanCount - chefCount;
  const isVillageCitizen =
    !isSoldier &&
    !isBandit &&
    !isArtisan &&
    !isChef &&
    !isRecruiter &&
    ordinaryCitizenIndex >= castleCitizenCount;
  const isWallSoldier = isSoldier && index < wallPatrolSoldierCount;
  const gender =
    isSoldier || isBandit
      ? "none"
      : isArtisan || isChef
        ? "male"
        : random() < 0.5 ? "female" : "male";
  const banditIndex = isBandit ? index - banditStartIndex : -1;
  const weaponType = isRecruiter
    ? 0
    : isWallSoldier
    ? random() < 0.5 ? 2 : 3
    : isSoldier
      ? index - wallPatrolSoldierCount < soldierMeleePopulationLimit
        ? (index - wallPatrolSoldierCount) % 2
        : 2 + (index - wallPatrolSoldierCount) % 2
      : isBandit ? banditIndex % 4 : -1;
  const soldierType = isRecruiter
    ? 1
    : isSoldier
    ? weaponType >= 2
      ? Math.floor(index / 4) % 2
      : index % 3
    : isBandit
      ? random() < 0.32 ? -1 : Math.floor(random() * 2)
      : -1;
  const maxHealth = getNPCMaxHealth(
    isSoldier ? "soldier" : isBandit ? "bandit" : "civilian",
    soldierType,
  );
  const gateColumn = isBandit ? banditIndex % 5 : 0;
  const gateTargetX = isBandit ? getGateAttackSlotX(banditIndex) : 0;

  if (isRecruiter) {
    x = recruitmentStation.x;
    z = recruitmentStation.z;
    heading = recruitmentStation.heading;
  } else if (isBandit) {
    x = (gateColumn - 2) * 1.25;
    z =
      -wallEdge -
      banditSpawnMinDistance -
      Math.floor(banditIndex / 5) * 2.2;
    heading = Math.PI;
  } else if (isWallSoldier) {
    const wallSide = index % 4;
    const patrolRanges = getWallPatrolRanges(wallSide);
    const patrolSegmentIndex = Math.floor(index / 4) % patrolRanges.length;
    const [patrolStart, patrolEnd] = patrolRanges[patrolSegmentIndex];
    const patrolAlong = THREE.MathUtils.lerp(patrolStart, patrolEnd, random());
    const wallInset = wallEdge;
    if (wallSide === 0) {
      x = patrolAlong;
      z = -wallInset;
    } else if (wallSide === 1) {
      x = patrolAlong;
      z = wallInset;
    } else if (wallSide === 2) {
      x = wallInset;
      z = patrolAlong;
    } else {
      x = -wallInset;
      z = patrolAlong;
    }
    heading = getWallGuardHeading(wallSide);
    turnTimer += 3;
  } else if (isSoldier) {
    const angle = (index / soldierCount) * Math.PI * 2;
    const radius = 8 + random() * 4;
    x = Math.cos(angle) * radius;
    z = Math.sin(angle) * radius;
    heading = Math.atan2(x, z);
    turnTimer += 3;
  } else if (isVillageCitizen) {
    const villageCitizenIndex = ordinaryCitizenIndex - castleCitizenCount;
    const villagePoint =
      villageWorkPoints[villageCitizenIndex % villageWorkPoints.length];
    const slot = Math.floor(villageCitizenIndex / villageWorkPoints.length);
    const localX = ((slot % 2) - 0.5) * 1.45;
    const localZ = (Math.floor(slot / 2) - 0.5) * 1.1;
    x =
      villagePoint.x +
      Math.cos(villagePoint.rotationY) * localX +
      Math.sin(villagePoint.rotationY) * localZ;
    z =
      villagePoint.z -
      Math.sin(villagePoint.rotationY) * localX +
      Math.cos(villagePoint.rotationY) * localZ;
    heading = random() * Math.PI * 2;
  } else {
    x = (random() * 2 - 1) * cityInteriorLimit;
    z = (random() * 2 - 1) * cityInteriorLimit;
    while (Math.hypot(x, z) < 8) {
      x = (random() * 2 - 1) * cityInteriorLimit;
      z = (random() * 2 - 1) * cityInteriorLimit;
    }
    heading = random() * Math.PI * 2;
  }
  const npcScale = 0.86 + random() * 0.2;
  const patrolRadius = npcCollisionRadius * npcScale + npcObstaclePadding;
  const carriesShield =
    isSoldier && !isRecruiter && weaponType === 0
      ? true
      : isBandit && weaponType === 0
        ? random() < 0.5
        : false;
  if (isWallSoldier) {
    let spawnAttempts = 0;
    while (
      !isNPCSpawnPositionWalkable(x, z, wallTopY, true) &&
      spawnAttempts < 40
    ) {
      const wallSide = index % 4;
      const safeRanges = getWallPatrolRanges(index % 4);
      const safeRange = safeRanges[Math.floor(random() * safeRanges.length)];
      const safeAlong = THREE.MathUtils.lerp(safeRange[0], safeRange[1], random());
      if (wallSide === 0) {
        x = safeAlong;
        z = -wallEdge;
      } else if (wallSide === 1) {
        x = safeAlong;
        z = wallEdge;
      } else if (wallSide === 2) {
        x = wallEdge;
        z = safeAlong;
      } else if (isVillageCitizen) {
        let attempts = 0;
        const originX = x;
        const originZ = z;
        while (
          !isNPCSpawnPositionWalkable(x, z, getSurfaceHeight(x, z)) &&
          attempts < 24
        ) {
          const angle = attempts / 24 * Math.PI * 2;
          const radius = 0.35 + Math.floor(attempts / 6) * 0.45;
          x = originX + Math.cos(angle) * radius;
          z = originZ + Math.sin(angle) * radius;
          attempts += 1;
        }
      } else {
        x = -wallEdge;
        z = safeAlong;
      }
      spawnAttempts += 1;
    }
    if (!isNPCSpawnPositionWalkable(x, z, wallTopY, true)) {
      const safePosition = findSafeWallSpawnPosition(index % 4);
      if (safePosition) {
        x = safePosition.x;
        z = safePosition.z;
      }
    }
  } else if (!isRecruiter) {
    let attempts = 0;
    while (
      (
        !isNPCSpawnPositionWalkable(x, z, getSurfaceHeight(x, z)) ||
        (isSoldier && hitsPatrolBuilding(centralPatrolBuildingBoxes, x, z, patrolRadius))
      ) &&
      attempts < 160
    ) {
      if (isBandit) {
        x = (random() * 2 - 1) * Math.max(0, gateHalfWidth - 1);
        z =
          -wallEdge -
          banditSpawnMinDistance -
          random() * (banditSpawnMaxDistance - banditSpawnMinDistance);
      } else {
        x = (random() * 2 - 1) * cityInteriorLimit;
        z = (random() * 2 - 1) * cityInteriorLimit;
      }
      attempts += 1;
    }
    while (
      !isBandit &&
      (
        Math.hypot(x, z) < 8 ||
        !isNPCSpawnPositionWalkable(x, z, getSurfaceHeight(x, z)) ||
        (isSoldier && hitsPatrolBuilding(centralPatrolBuildingBoxes, x, z, patrolRadius))
      )
    ) {
      x = (random() * 2 - 1) * cityInteriorLimit;
      z = (random() * 2 - 1) * cityInteriorLimit;
    }
  }
  const npc = {
    index,
    x,
    z,
    motionSampleX: x,
    motionSampleZ: z,
    motionVelocityX: 0,
    motionVelocityZ: 0,
    groundY: isWallSoldier ? wallTopY : getSurfaceHeight(x, z),
    heading,
    speed: isBandit ? 0.9 + random() * 0.25 : 0.55 + random() * 0.65,
    movementState: "idle",
    scale: npcScale,
    phase: random() * Math.PI * 2,
    turnTimer,
    role: isSoldier ? "soldier" : isBandit ? "bandit" : "civilian",
    profession: isRecruiter ? "recruiter" : isArtisan ? "artisan" : isChef ? "chef" : "citizen",
    recruitmentStation: isRecruiter ? recruitmentStation : null,
    recyclePinned: isRecruiter || isArtisan || isChef,
    refugeCastleId: isVillageCitizen ? "central" : null,
    refugeState: null,
    refugeSafeTimer: 0,
    fleeTargetIndex: -1,
    gender,
    soldierType,
    helmetType: isSoldier || (isBandit && soldierType >= 0) ? soldierType : -1,
    weaponType,
    primaryWeaponType: weaponType,
    carriesShield,
    weaponIndex: isRecruiter ? armedNPCCount : isSoldier ? index : isBandit ? soldierCount + banditIndex : -1,
    gateAttackSlot: banditIndex,
    enteredCity: false,
    targetIndex: -1,
    nearestCombatScanTimer: 0,
    nearestCombatTargetIndex: -1,
    centralPostCombatPending: false,
    centralPostCombatOrder: false,
    playerCombatResumeAiState: null,
    playerCombatResumeGoalX: 0,
    playerCombatResumeGoalZ: 0,
    playerCombatSightTimer: 0,
    playerCombatHasLineOfSight: false,
    playerCombatOtherCloser: false,
    goalX: isVillageCitizen || isRecruiter ? x : gateTargetX,
    goalZ: isVillageCitizen || isRecruiter
      ? z
      : -wallEdge + 5,
    navPath: [],
    navTargetX: x,
    navTargetZ: z,
    navRetryTimer: 0,
    navBlockedTimer: 0,
    maxHealth,
    health: maxHealth,
    healthBarTimer: 0,
    hunger: isSoldier
      ? isRecruiter
        ? getInitialSoldierHunger()
        : getInitialSoldierHungerForType(soldierType)
      : 100,
    defense: getNPCDefenseBonus(soldierType, carriesShield),
    alive: true,
    fallProgress: 0,
    corpseTimer: 0,
    gateAttackCooldown: 2.5 + random() * 2,
    gateRockCooldown: 0.8 + random() * 1.6,
    aiState: isRecruiter
      ? "recruitment-desk"
      : isSoldier
      ? "guard"
      : isBandit
        ? "approach"
        : !isArtisan && !isChef
          ? isVillageCitizen
            ? "village-wander"
            : "wander"
          : "wander",
    villageCommuteEnabled: Boolean(
      !isSoldier &&
      !isBandit &&
      !isArtisan &&
      !isChef &&
      !isRecruiter,
    ),
    cityWanderRemaining:
      !isSoldier && !isBandit && !isArtisan && !isChef
        ? 12 + random() * 6
        : 0,
    villageWanderRemaining:
      isVillageCitizen ? 12 + random() * 12 : 0,
    aiDecisionTimer: random() * 0.4,
    attackCooldown: 0.5 + random(),
    attackTimer: 0,
    guardTimer: 0,
    crossbowBoltHidden: false,
    pendingSidearm: false,
    swordAttackStyle: "thrust",
    attackTargetIndex: -1,
    attackResolved: false,
    gatePullTimer: 0,
    thinkTimer: random() * 5,
    thoughtTimer: 0,
    thought: "",
    thoughtDisplayed: false,
    thoughtNextDisplayAt: 0,
    personality: random(),
    routine: Math.floor(random() * 4),
    planCount: 0,
    taskPhase: isRecruiter ? "act" : "travel",
    taskTimer: isVillageCitizen ? 6 + random() * 8 : 0,
    taskTargetIndex: -1,
    fireSeatIndex: -1,
    previousDutyState: "guard",
    fireSeatCooldown: random() * 30,
    chefCookingCooldown: isChef ? 3 + random() * 8 : 0,
    villageWorkPointIndex:
      !isArtisan && !isChef && !isSoldier && !isBandit
        ? (
            ordinaryCitizenIndex < castleCitizenCount
              ? ordinaryCitizenIndex
              : ordinaryCitizenIndex - castleCitizenCount
          ) % villageWorkPoints.length
        : -1,
    patrolPointIndex: index % 5 - 1,
    patrolPause: 0,
    patrolThought: "",
    patrolSquadId: -1,
    patrolFormationIndex: -1,
    patrolCooldownTimer: 8 + random() * 18,
    wallSide: isWallSoldier ? index % 4 : -1,
    wallPatrolDirection: isWallSoldier ? (random() < 0.5 ? -1 : 1) : 0,
    wallPatrolSegmentIndex: isWallSoldier ? Math.floor(index / 4) : -1,
    rangedDrawTimer: 0,
    rangedAimStallTimer: 0,
    rangedAimStallTargetIndex: -1,
    rangedAdvanceTimer: 0,
    rangedAdvanceTargetIndex: -1,
    rangedFiringTargetIndex: -1,
    rangedFiringActive: false,
    rangedFiringX: 0,
    rangedFiringZ: 0,
    rangedFiringElapsed: 0,
    rangedLeadTarget: false,
    rangedAimAngle: 0,
    torchDrawTimer: 0,
    renderActive: true,
  };
  npcTypedState.attach(npc, index);
  npcCrowd.push(npc);
  const outfit = isBandit
    ? banditOutfits[banditIndex % banditOutfits.length]
    : isArtisan
      ? new THREE.Color("#9a6538")
      : isChef
        ? new THREE.Color("#d7c9ad")
      : gender === "female"
        ? citizenFemaleOutfits[Math.floor(random() * citizenFemaleOutfits.length)]
        : new THREE.Color().setHSL(0.28 + random() * 0.2, 0.2 + random() * 0.26, 0.3 + random() * 0.18);
  const skin = skinTones[Math.floor(random() * skinTones.length)];
  const hair = citizenHairColors[Math.floor(random() * citizenHairColors.length)];
  tintNPCHelmet(npc);
  if (npc.weaponType >= 0) {
    setNPCFactionPennantColor(
      npcFactionPennant.flag,
      index,
      getNPCFaction(npc),
      selectedCastleBannerPattern,
    );
  }
  npcBodies.setColorAt(index, outfit);
  npcNecks.setColorAt(index, skin);
  npcHeads.setColorAt(index, skin);
  npcNoses.setColorAt(index, skin);
  npcCitizenHairCaps.setColorAt(index, hair);
  npcCitizenLongHair.setColorAt(index, hair);
  npcCitizenBangs.setColorAt(index, hair);
  npcCitizenBeards.setColorAt(index, hair.clone().multiplyScalar(0.72));
  npcCitizenSkirts.setColorAt(index, outfit);
  for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
    const pairIndex = index * 2 + sideIndex;
    npcArms.setColorAt(pairIndex, outfit);
    npcLegs.setColorAt(pairIndex, outfit.clone().multiplyScalar(0.72));
    npcHands.setColorAt(pairIndex, skin);
    npcCitizenHairSides.setColorAt(pairIndex, hair);
  }
}

const recruitmentOfficer = npcCrowd[crowdNPCCount];
const recruitmentOfficerInitialState = { ...recruitmentOfficer, navPath: [] };
const recruitmentRespawnState = { remaining: 300, inBattle: false };
const playerRecruitment = createPlayerRecruitment();
let recruitmentPromptText = `徵兵　(可徵兵數${playerRecruitment.available})`;
const recruitmentMenu = createRecruitmentMenu({
  root: recruitmentPicker,
  available: recruitmentAvailable,
  count: recruitmentCount,
  status: recruitmentStatus,
  onRecruit: recruitPlayerSoldier,
  onClose: closeRecruitmentPicker,
});
const soldierNPCs = npcCrowd.filter((npc) => npc.role === "soldier");
const banditNPCs = npcCrowd.filter((npc) => npc.role === "bandit");
const citizenNPCs = npcCrowd.filter((npc) => npc.role === "civilian");
const artisanNPCs = citizenNPCs.filter((npc) => npc.profession === "artisan");
const chefNPCs = citizenNPCs.filter((npc) => npc.profession === "chef");
const specialistRespawnStates = [...artisanNPCs, ...chefNPCs].map((npc) => ({
  npc,
  initial: { ...npc, navPath: [] },
}));
updateNPCPopulationLabels();

function getNPCVisibleHelmetType(npc) {
  if (
    npc.helmetType >= 0 &&
    npc.helmetType <= 1 &&
    getNPCFaction(npc) === "bandit"
  ) return 0;
  return npc.helmetType;
}

function tintNPCHelmet(npc) {
  const helmetType = getNPCVisibleHelmetType(npc);
  if (helmetType < 0) return;
  const helmet = soldierArmor[helmetType];
  const tint = new THREE.Color(
    getNPCFaction(npc) === "bandit" ? "#76634e" : "#ffffff",
  );
  for (const part of [helmet.helmet, helmet.helmetRim, helmet.noseGuard]) {
    part.setColorAt(npc.index, tint);
    part.instanceColor.needsUpdate = true;
  }
  for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
    helmet.cheekGuards.setColorAt(npc.index * 2 + sideIndex, tint);
  }
  helmet.cheekGuards.instanceColor.needsUpdate = true;
}

function getNPCDefenseBonus(armorType, carriesShield) {
  return (
    npcDefaultDefense +
    (soldierArmorDefense[armorType] ?? 0) +
    (carriesShield ? shieldDefenseBonus : 0)
  );
}

function getNPCAttackDamage(npc, target = null) {
  return 1 + (npcWeaponAttackBonus[npc.weaponType] ?? 0) +
    (npc.weaponType === 1 && target?.soldierType === 2
      ? npcSpearHeavyArmorBonus
      : 0);
}

for (const instances of npcInstances) {
  instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instances.frustumCulled = false;
  instances.castShadow = false;
  instances.receiveShadow = instances !== npcTorchFlames;
  scene.add(instances);
}

function setNPCPart(
  instances,
  index,
  x,
  y,
  z,
  rotationX = 0,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1,
  rotationY = 0,
) {
  npcPartTransform.position.set(x, y, z);
  npcPartTransform.rotation.set(rotationX, rotationY, 0);
  npcPartTransform.scale.set(scaleX, scaleY, scaleZ);
  npcPartTransform.updateMatrix();
  npcInstanceMatrix.multiplyMatrices(npcRootTransform.matrix, npcPartTransform.matrix);
  instances.setMatrixAt(index, npcInstanceMatrix);
}

function setNPCPartBetween(instances, index, startX, startY, startZ, endX, endY, endZ, geometryLength) {
  npcLimbDirection.set(endX - startX, endY - startY, endZ - startZ);
  const length = npcLimbDirection.length();
  npcPartTransform.position.set(
    (startX + endX) * 0.5,
    (startY + endY) * 0.5,
    (startZ + endZ) * 0.5,
  );
  npcPartTransform.quaternion.setFromUnitVectors(npcLimbAxis, npcLimbDirection.normalize());
  npcPartTransform.scale.set(1, length / geometryLength, 1);
  npcPartTransform.updateMatrix();
  npcInstanceMatrix.multiplyMatrices(npcRootTransform.matrix, npcPartTransform.matrix);
  instances.setMatrixAt(index, npcInstanceMatrix);
}

function setSoldierWeaponPart(
  instances,
  index,
  handX,
  handY,
  handZ,
  armAngle,
  x,
  y,
  z,
  rotationX = 0,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1,
  handRotationZ = 0,
  rotationY = 0,
) {
  weaponRootTransform.position.set(handX, handY, handZ);
  weaponRootTransform.rotation.set(armAngle, rotationY, handRotationZ);
  weaponRootTransform.scale.setScalar(1);
  weaponRootTransform.updateMatrix();
  weaponRootMatrix.multiplyMatrices(npcRootTransform.matrix, weaponRootTransform.matrix);

  npcPartTransform.position.set(x, y, z);
  npcPartTransform.rotation.set(rotationX, 0, 0);
  npcPartTransform.scale.set(scaleX, scaleY, scaleZ);
  npcPartTransform.updateMatrix();
  npcInstanceMatrix.multiplyMatrices(weaponRootMatrix, npcPartTransform.matrix);
  instances.setMatrixAt(index, npcInstanceMatrix);
}

function updateNPCInstances(index, npc, bob, walk, delta = 0) {
  if (!npc.renderActive && !npc.debugTestBot) return false;
  const guarding = npc.alive && npc.guardTimer > 0 && npc.weaponType < 2;
  const attackMotion =
    npc.attackTimer > 0 && !(npc.role === "bandit" && npc.weaponType === 2)
      ? Math.sin((npc.attackTimer / npcAttackDuration) * Math.PI)
      : 0;
  const firingCrossbow = npc.weaponType === 2 && npc.attackTimer > 0;
  const bodyAttackMotion = firingCrossbow ? 0 : attackMotion;
  if (firingCrossbow) {
    bob = 0;
    walk = 0;
  }
  const swordSlashActive =
    npc.weaponType === 0 && npc.attackTimer > 0 && npc.swordAttackStyle === "slash";
  const swordSlashProgress = swordSlashActive
    ? 1 - npc.attackTimer / npcAttackDuration
    : 0;
  const swordWindupT = THREE.MathUtils.clamp(swordSlashProgress / 0.34, 0, 1);
  const swordWindup = swordWindupT * swordWindupT * (3 - 2 * swordWindupT);
  const swordSweepT = THREE.MathUtils.clamp((swordSlashProgress - 0.34) / 0.24, 0, 1);
  const swordSweep = 1 - Math.pow(1 - swordSweepT, 3);
  const swordRecoveryT = THREE.MathUtils.clamp((swordSlashProgress - 0.58) / 0.42, 0, 1);
  const swordRecovery = swordRecoveryT * swordRecoveryT * (3 - 2 * swordRecoveryT);
  let swordSlashHandX = 0.3;
  let swordSlashHandY = 0.54;
  let swordSlashHandZ = -0.2;
  if (swordSlashProgress < 0.34) {
    swordSlashHandX = THREE.MathUtils.lerp(0.3, 0.58, swordWindup);
    swordSlashHandY = THREE.MathUtils.lerp(0.54, 1.45, swordWindup);
    swordSlashHandZ = THREE.MathUtils.lerp(-0.2, 0.08, swordWindup);
  } else if (swordSlashProgress < 0.58) {
    const inverseSweep = 1 - swordSweep;
    swordSlashHandX =
      inverseSweep * inverseSweep * 0.58 +
      2 * inverseSweep * swordSweep * 0.34 +
      swordSweep * swordSweep * -0.42;
    swordSlashHandY =
      inverseSweep * inverseSweep * 1.45 +
      2 * inverseSweep * swordSweep * 1.03 +
      swordSweep * swordSweep * 0.83;
    swordSlashHandZ =
      inverseSweep * inverseSweep * 0.08 +
      2 * inverseSweep * swordSweep * -0.78 +
      swordSweep * swordSweep * -0.64;
  } else {
    swordSlashHandX = THREE.MathUtils.lerp(-0.42, 0.3, swordRecovery);
    swordSlashHandY = THREE.MathUtils.lerp(0.83, 0.54, swordRecovery);
    swordSlashHandZ = THREE.MathUtils.lerp(-0.64, -0.2, swordRecovery);
  }
  const swordSlashRotationY =
    swordSlashProgress < 0.34
      ? THREE.MathUtils.lerp(Math.PI / 2, -1.25, swordWindup)
      : swordSlashProgress < 0.58
        ? THREE.MathUtils.lerp(-1.25, 1.35, swordSweep)
        : THREE.MathUtils.lerp(1.35, Math.PI / 2, swordRecovery);
  const swordSlashTilt =
    swordSlashProgress < 0.34
      ? swordWindup * 0.22
      : swordSlashProgress < 0.58
        ? 0.22 + swordSweep * 0.52
        : 0.74 * (1 - swordRecovery);
  const inCombat = npc.alive && npc.aiState === "engage";
  const fleeing = npc.alive && npc.aiState === "flee";
  const guardingGate = npc.alive && npc.aiState === "gate-guard";
  const soldierEating =
    npc.alive && npc.aiState === "soldier-eat" && npc.taskPhase === "act";
  if (!soldierEating && npc.eatingWeaponsHidden) npc.eatingWeaponsHidden = false;
  const assignedGateDuty = !guarding && usesSoldierBehavior(npc) &&
    (npc.aiState === "close-gate" || npc.aiState === "open-gate");
  const pullingGate = assignedGateDuty && npc.gatePullTimer > 0;
  const gatePullCycle = pullingGate ? (Math.sin(elapsed * 8) + 1) * 0.5 : 0;
  const usingRangedWeapon =
    npc.weaponType >= 2 &&
    (
      npc.aiState === "defend-castle" ||
      guardingGate ||
      inCombat ||
      npc.attackTimer > 0 ||
      (npc.rangedDrawTimer || 0) > 0
    );
  const torchDrawProgress = THREE.MathUtils.clamp(
    (npc.torchDrawTimer || 0) / 0.42,
    0,
    1,
  );
  const holdingTorch = !guarding && npc.alive && npc.profession !== "recruiter" && torchDrawProgress > 0.001;
  const holdingShield =
    npc.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    npc.weaponType === 0 &&
    npc.carriesShield &&
    !holdingTorch &&
    !soldierEating &&
    !assignedGateDuty;
  const spearAttackProgress =
    npc.weaponType === 1 && npc.attackTimer > 0
      ? 1 - npc.attackTimer / npcAttackDuration
      : 0;
  const spearAttackRearT = THREE.MathUtils.clamp(1 - spearAttackProgress / 0.35, 0, 1);
  const spearAttackRearOffset =
    npc.weaponType === 1 && npc.attackTimer > 0
      ? spearAttackRearT * spearAttackRearT * (3 - 2 * spearAttackRearT) * 0.55
      : 0;
  const spearRearOffset =
    spearAttackRearOffset +
    (npc.weaponType === 1 && inCombat && npc.moving ? 0.32 : 0);
  const rangedActive =
    inCombat ||
    npc.attackTimer > 0 ||
    npc.aiState === "defend-castle" ||
    guardingGate;
  const drawProgress = THREE.MathUtils.clamp(
    (npc.rangedDrawTimer || 0) / 0.35,
    0,
    1,
  );
  const rangedReady = rangedActive && drawProgress >= 0.999;
  const rangedTransitionActive = npc.weaponType >= 2 && drawProgress > 0.001;
  const rangedReachT = THREE.MathUtils.smoothstep(drawProgress, 0, 0.42);
  const rangedWeaponT = THREE.MathUtils.smoothstep(drawProgress, 0.42, 1);
  const bowRotationY = 0;
  const bowBackRotationY = Math.PI - Math.PI / 2;
  const spearPose =
    npc.weaponType === 1
      ? Math.max(inCombat ? 1 : 0, guardingGate ? 0.82 : 0, attackMotion)
      : 0;
  const spearUsingBothHands = npc.weaponType === 1 && spearPose > 0.05;
  const spearThrustMotion = npc.weaponType === 1 ? attackMotion : 0;
  const combatMotion =
    inCombat && !(npc.weaponType === 2 && npc.attackTimer > 0)
      ? Math.sin(elapsed * 8 + npc.phase) * 0.12
      : 0;
  const rangedMotion = npc.weaponType === 2
    ? 0
    : -attackMotion * 0.18 + (inCombat ? combatMotion * 0.08 : 0);
  const attackLean =
    pullingGate
      ? 0.12 + gatePullCycle * 0.09
      : npc.weaponType === 1 && inCombat && npc.moving
        ? -0.1
      : npc.weaponType === 2
      ? 0
      : swordSlashActive
        ? swordSlashProgress < 0.34
          ? -0.12 * swordWindup
          : swordSlashProgress < 0.58
            ? -0.12 - 0.12 * swordSweep
            : -0.24 * (1 - swordRecovery)
        : -attackMotion * 0.12;
  const slashHipTurn = swordSlashActive
    ? swordSlashProgress < 0.34
      ? -0.22 * swordWindup
      : swordSlashProgress < 0.58
        ? -0.22 + 0.43 * swordSweep
        : 0.21 * (1 - swordRecovery)
    : 0;
  const taskActive = npc.alive && npc.taskPhase === "act";
  const artisanRepairing = npc.profession === "artisan" && npc.aiState === "repair-gate";
  const chefCooking = npc.profession === "chef" && npc.aiState === "cook";
  const campFireside =
    Number.isInteger(npc.banditCampId) && npc.banditCampMode === "camp";
  const sittingByFire =
    taskActive &&
    (npc.aiState === "soldier-eat" || (npc.aiState === "fireside" && !campFireside));
  const sittingAtRecruitmentDesk = isRecruitmentOfficerSeated(npc);
  const recruitmentHandY = sittingAtRecruitmentDesk
    ? (npc.recruitmentStation.tableTopY - npc.groundY - 0.24) / npc.scale + 0.08
    : 0;
  const recruitmentHandZ = sittingAtRecruitmentDesk
    ? (npc.recruitmentStation.tableFrontZ - 0.1 - npc.recruitmentStation.seatZ) / npc.scale
    : 0;
  if (campFireside) {
    const direction = soldierEating ? 1 : -1;
    npc.campSeatBlend = THREE.MathUtils.clamp((npc.campSeatBlend || 0) + direction * delta * 2.5, 0, 1);
  }
  const campSeat = campFireside && npc.campSeatBlend > 0
    ? BANDIT_CAMP_SEATS[npc.campSlot % BANDIT_CAMP_SEATS.length]
    : null;
  const eatingMotionAmount = soldierEating
    ? (Math.sin(elapsed * 4.2 + npc.phase) + 1) * 0.5
    : 0;
  const gatheringMotion = taskActive && npc.aiState === "gather" ? Math.sin(elapsed * 7 + npc.phase) * 0.52 : 0;
  const socialMotion = taskActive && npc.aiState === "socialize" ? Math.sin(elapsed * 4 + npc.phase) * 0.3 : 0;
  const repairMotion = artisanRepairing
    ? Math.sin(elapsed * 9 + npc.phase) * (taskActive ? 0.78 : 0.25)
    : 0;
  const taskArmMotion =
    npc.weaponType < 0 || (campFireside && npc.aiState === "socialize")
      ? gatheringMotion + socialMotion + repairMotion
      : 0;
  const taskLean =
    taskActive && npc.aiState === "gather"
      ? -0.1
      : artisanRepairing && taskActive
        ? -0.08
        : chefCooking && taskActive
          ? -0.12
        : 0;
  const eatingMotion = sittingByFire
    ? (Math.sin(elapsed * 3.4 + npc.phase) + 1) * 0.5
    : 0;
  const idleBreathing =
    npc.alive &&
    !npc.moving &&
    npc.attackTimer <= 0 &&
    !assignedGateDuty &&
    !sittingAtRecruitmentDesk;
  const idleBreathMotion = idleBreathing
    ? Math.sin(elapsed * 2.2 + npc.phase)
    : 0;
  const lungeDistance =
    (npc.weaponType < 2 ? 0.12 * attackMotion : 0) +
    (swordSlashActive
      ? swordSlashProgress < 0.34
        ? 0
        : swordSlashProgress < 0.58
          ? 0.18 * swordSweep
          : 0.18 * (1 - swordRecovery)
      : 0);
  npcRootTransform.position.set(
    npc.x - Math.sin(npc.heading) * lungeDistance +
      (sittingAtRecruitmentDesk ? npc.recruitmentStation.chairX - npc.x : 0) +
      (campSeat ? (npc.campX + campSeat.x - npc.x) * npc.campSeatBlend : 0),
    npc.groundY +
      bob +
      ((sittingByFire && !campFireside) || sittingAtRecruitmentDesk ? 0.24 : 0) +
      (campSeat ? (npc.campSeatGroundY - npc.groundY + 0.04) * npc.campSeatBlend : 0) +
      (taskActive && npc.aiState === "gather" ? -0.035 : 0),
    npc.z - Math.cos(npc.heading) * lungeDistance +
      (sittingAtRecruitmentDesk ? npc.recruitmentStation.seatZ - npc.z : 0) +
      (campSeat ? (npc.campZ + campSeat.z - npc.z) * npc.campSeatBlend : 0),
  );
  npcRootTransform.rotation.set(
    npc.alive
      ? attackLean - combatMotion * 0.05 + taskLean + idleBreathMotion * 0.012
      : 0,
    npc.heading + slashHipTurn,
    npc.alive ? 0 : (Math.PI / 2) * npc.fallProgress,
  );
  npcRootTransform.scale.setScalar(npc.scale);
  npcRootTransform.updateMatrix();

  const showFactionPennant =
    npc.alive && npc.weaponType >= 0 && getNPCFaction(npc) !== "bandit";
  if (showFactionPennant) {
    setNPCPart(npcFactionPennant.pole, index, 0, 1.87, 0);
    const pennantWind = getNPCFactionPennantWind(elapsed, npc.phase);
    setNPCPart(
      npcFactionPennant.flag,
      index,
      0,
      1.95 + pennantWind.vertical * 0.18,
      0,
      pennantWind.vertical,
      pennantWind.stretch,
      1 - Math.abs(pennantWind.horizontal) * 0.08,
      1,
      pennantWind.horizontal,
    );
  } else {
    npcFactionPennant.pole.setMatrixAt(index, hiddenInstanceMatrix);
    npcFactionPennant.flag.setMatrixAt(index, hiddenInstanceMatrix);
  }

  const isCitizen = npc.role === "civilian";
  const isFemaleCitizen = isCitizen && npc.gender === "female";
  const isMaleCitizen = isCitizen && npc.gender === "male";
  const breathingScale = idleBreathing ? 1 + idleBreathMotion * 0.035 : 1;
  setNPCPart(
    npcBodies,
    index,
    0,
    0.88,
    0,
    0,
    (isFemaleCitizen ? 0.9 : 1) * breathingScale,
    isFemaleCitizen ? 0.7 : 0.74,
    (isFemaleCitizen ? 0.92 : 1) * breathingScale,
  );
  setNPCPart(npcNecks, index, 0, 1.24, 0);
  setNPCPart(npcHeads, index, 0, 1.42, 0);
  setNPCPart(npcNoses, index, 0, 1.385, -0.225, 0, 0.72, 1, 0.7);
  const mouthOpening = soldierEating
    ? THREE.MathUtils.smoothstep(eatingMotionAmount, 0.72, 1) 
    : 0;
  setNPCPart(
    npcMouths,
    index,
    0,
    1.305 - mouthOpening * 0.008,
    -0.207 - mouthOpening * 0.002,
    0,
    1,
    1 + mouthOpening * 2.8,
    1 + mouthOpening * 0.35,
  );
  const citizenHairCapScale = isCitizen ? 1 : 0;
  setNPCPart(
    npcCitizenHairCaps,
    index,
    0,
    1.56,
    0.01,
    0,
    citizenHairCapScale * (isFemaleCitizen ? 0.92 : 1),
    citizenHairCapScale * (isFemaleCitizen ? 0.82 : 1),
    citizenHairCapScale * (isFemaleCitizen ? 0.94 : 1),
  );
  setNPCPart(
    npcCitizenLongHair,
    index,
    0,
    1.28,
    0.21,
    0,
    isFemaleCitizen ? 1.65 : 0,
    isFemaleCitizen ? 2.15 : 0,
    isFemaleCitizen ? 1.12 : 0,
  );
  setNPCPart(
    npcCitizenBangs,
    index,
    0,
    1.55,
    -0.12,
    0,
    0,
    0,
    0,
  );
  setNPCPart(
    npcCitizenBeards,
    index,
    0,
    1.19,
    -0.18,
    0,
    isMaleCitizen ? 0.8 : 0,
    isMaleCitizen ? 0.72 : 0,
    isMaleCitizen ? 0.52 : 0,
  );
  setNPCPart(
    npcCitizenSkirts,
    index,
    0,
    0.55,
    0,
    0,
    isFemaleCitizen ? 1 : 0,
    isFemaleCitizen ? 1 : 0,
    isFemaleCitizen ? 1 : 0,
  );

  let soldierEatingHandX = 0.22;
  let soldierEatingHandY = 1.01;
  let soldierEatingHandZ = -0.39;
  for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
    const side = sideIndex === 0 ? -1 : 1;
    const pairIndex = index * 2 + sideIndex;
    setNPCPart(
      npcCitizenHairSides,
      pairIndex,
      side * 0.21,
      1.24,
      0.16,
      0,
      isFemaleCitizen ? 1.05 : 0,
      isFemaleCitizen ? 1.45 : 0,
      isFemaleCitizen ? 1.0 : 0,
    );
    const legSwing = walk * side;
    const armSwing = -legSwing;
    const armAngle =
      npc.weaponType === 1 && side > 0
        ? spearPose * 0.2 + combatMotion * 0.6
        : spearUsingBothHands
          ? 0
        : armSwing * 0.65 +
          (side > 0 ? attackMotion * 1.15 + combatMotion * 0.3 : inCombat ? 0.18 + combatMotion * 0.2 : 0) +
          taskArmMotion * (side > 0 ? 1 : 0.7);
    const legAngle = legSwing * 0.72 + (inCombat ? side * bodyAttackMotion * 0.28 : 0);
    const shoulderX = side * 0.2;
    const shoulderY = 0.96;
    const hipY = 0.58;
    let handX = side * 0.3;
    let handY = shoulderY - 0.46 * Math.cos(armAngle);
    let handZ = -0.46 * Math.sin(armAngle);
    setNPCPart(npcEyes, pairIndex, side * 0.078, 1.46, -0.183, 0, 1, 1, 0.68);
    setNPCPart(npcPupils, pairIndex, side * 0.078, 1.46, -0.221, 0, 1, 1, 0.72);
    if (fleeing && npc.role === "civilian") {
      const panicWave = Math.sin(elapsed * 8 + npc.phase + sideIndex * Math.PI) * 0.07;
      handX = side * 0.34;
      handY = 1.52 + panicWave;
      handZ = -0.02 - side * panicWave;
      setNPCPartBetween(
        npcArms,
        pairIndex,
        shoulderX,
        shoulderY,
        0,
        handX,
        handY,
        handZ,
        0.62,
      );
    } else if (sittingAtRecruitmentDesk) {
      handX = side * 0.22;
      handY = recruitmentHandY;
      handZ = recruitmentHandZ;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (sittingByFire || (campFireside && soldierEating)) {
      const eatingHand = side > 0
        ? soldierEating ? eatingMotionAmount : eatingMotion
        : 0;
      if (soldierEating && side > 0) {
        handX = THREE.MathUtils.lerp(0.2, 0.11, eatingHand);
        handY = THREE.MathUtils.lerp(0.88, 1.31, eatingHand);
        handZ = THREE.MathUtils.lerp(-0.34, -0.235, eatingHand);
      } else {
        handX = side * 0.22;
        handY = 0.88;
        handZ = -0.34;
      }
      setNPCPartBetween(
        npcArms,
        pairIndex,
        shoulderX,
        shoulderY,
        0,
        handX,
        handY,
        handZ,
        0.49,
      );
    } else if (artisanRepairing && taskActive) {
      if (side > 0) {
        const hammerStrike =
          (Math.sin(elapsed * 7.5 + npc.phase - Math.PI / 2) + 1) * 0.5;
        handX = 0.22;
        handY = 0.76 + hammerStrike * 0.46;
        handZ = -0.46 - (1 - hammerStrike) * 0.2;
      } else {
        handX = -0.18;
        handY = 0.82;
        handZ = -0.5;
      }
      setNPCPartBetween(
        npcArms,
        pairIndex,
        shoulderX,
        shoulderY,
        0,
        handX,
        handY,
        handZ,
        0.49,
      );
    } else if (chefCooking && taskActive) {
      const choppingMotion =
        (Math.sin(elapsed * 8 + npc.phase + sideIndex * 1.2) + 1) * 0.5;
      handX = side * 0.16;
      handY = 0.74 + choppingMotion * 0.22;
      handZ = -0.52 - (1 - choppingMotion) * 0.08;
      setNPCPartBetween(
        npcArms,
        pairIndex,
        shoulderX,
        shoulderY,
        0,
        handX,
        handY,
        handZ,
        0.49,
      );
    } else if (assignedGateDuty) {
      handX = side * 0.2;
      handY = 0.98 + gatePullCycle * 0.06;
      handZ = -0.34 - gatePullCycle * 0.22;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (holdingTorch && side < 0) {
      const torchLiftT = THREE.MathUtils.smoothstep(torchDrawProgress, 0.38, 1);
      const torchReachT = THREE.MathUtils.smoothstep(torchDrawProgress, 0, 0.38);
      handX = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(handX, -0.24, torchReachT),
        -0.31,
        torchLiftT,
      );
      handY = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(handY, 0.58, torchReachT),
        0.94,
        torchLiftT,
      );
      handZ = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(handZ, 0.02, torchReachT),
        -0.22,
        torchLiftT,
      );
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (guarding && npc.weaponType === 1) {
      handX = side * SPEAR_GUARD_POSE.handOffset;
      handY = SPEAR_GUARD_POSE.handY;
      handZ = SPEAR_GUARD_POSE.handZ;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (guarding && side > 0) {
      handX = SWORD_GUARD_POSE.handX;
      handY = SWORD_GUARD_POSE.handY;
      handZ = SWORD_GUARD_POSE.handZ;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (holdingShield && side < 0) {
      handX = guarding ? -0.08 : inCombat ? -0.14 : -0.39;
      handY = guarding ? 1.18 : inCombat ? 0.96 : 0.84;
      handZ = guarding ? -0.51 : inCombat ? -0.39 : -0.47;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (npc.weaponType === 1 && side > 0) {
      handY = 1.04 - spearPose * 0.18 - spearThrustMotion * 0.12;
      handZ = -0.35 - spearPose * 0.32 - spearThrustMotion * 0.4 - combatMotion * 0.1 + spearRearOffset;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (npc.weaponType === 1 && side < 0 && spearPose > 0.05) {
      handX = 0.3;
      handY = 1.02 - spearPose * 0.16 - spearThrustMotion * 0.12;
      handZ = -0.35 - spearPose * 0.72 - spearThrustMotion * 0.4 - combatMotion * 0.1 + spearRearOffset;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (swordSlashActive && side > 0) {
      handX = swordSlashHandX;
      handY = swordSlashHandY;
      handZ = swordSlashHandZ;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (rangedTransitionActive && npc.weaponType >= 2 && drawProgress < 0.999) {
      if (side > 0) {
        const readyX = npc.weaponType === 2 ? 0.16 : 0.18;
        const readyY = npc.weaponType === 2 ? 0.98 : 0.98;
        const readyZ = npc.weaponType === 2
          ? -0.2 - rangedMotion
          : -0.38 + attackMotion * 0.46;
        handX = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handX, 0.16, rangedReachT),
          readyX,
          rangedWeaponT,
        );
        handY = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handY, 1.12, rangedReachT),
          readyY,
          rangedWeaponT,
        );
        handZ = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handZ, 0.34, rangedReachT),
          readyZ,
          rangedWeaponT,
        );
      } else {
        const readyX = -0.05;
        const readyY = npc.weaponType === 2 ? 0.9 : 0.98;
        const readyZ = npc.weaponType === 2
          ? -0.28 - rangedMotion
          : -0.38;
        handX = THREE.MathUtils.lerp(handX, readyX, rangedWeaponT);
        handY = THREE.MathUtils.lerp(handY, readyY, rangedWeaponT);
        handZ = THREE.MathUtils.lerp(handZ, readyZ, rangedWeaponT);
      }
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (rangedReady && npc.weaponType === 2) {
      handX = side < 0 ? -0.05 : 0.16;
      handY = side < 0 ? 0.9 : 0.98;
      handZ = (side < 0 ? -0.28 : -0.2) - rangedMotion;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else if (rangedReady && npc.weaponType === 3) {
      handX = side < 0 ? -0.05 : 0.18;
      handY = 0.98;
      handZ = side < 0 ? -0.38 : -0.38 + attackMotion * 0.46;
      setNPCPartBetween(npcArms, pairIndex, shoulderX, shoulderY, 0, handX, handY, handZ, 0.49);
    } else {
      setNPCPartBetween(
        npcArms,
        pairIndex,
        shoulderX,
        shoulderY,
        0,
        handX,
        handY,
        handZ,
        0.49,
      );
    }
    setNPCPart(npcHands, pairIndex, handX, handY, handZ);
    if (soldierEating && side > 0) {
      soldierEatingHandX = handX;
      soldierEatingHandY = handY;
      soldierEatingHandZ = handZ;
    }
    if (npc.profession === "artisan" && side > 0) {
      const hammerRotationX =
        -0.38 -
        (artisanRepairing && taskActive
          ? repairMotion * 0.55
          : 0);
      const hammerAxisY = Math.cos(hammerRotationX);
      const hammerAxisZ = Math.sin(hammerRotationX);
      setNPCPart(
        npcArtisanHammerHandles,
        index,
        handX,
        handY + hammerAxisY * 0.12,
        handZ + hammerAxisZ * 0.12,
        hammerRotationX,
      );
      setNPCPart(
        npcArtisanHammerHeads,
        index,
        handX,
        handY + hammerAxisY * 0.39,
        handZ + hammerAxisZ * 0.39,
        hammerRotationX,
        1,
        1,
        1,
        Math.PI / 2,
      );
    }
    if (sittingByFire || sittingAtRecruitmentDesk) {
      setNPCPartBetween(
        npcLegs,
        pairIndex,
        side * 0.12,
        hipY,
        0,
        side * 0.12,
        -0.06,
        -0.48,
        0.52,
      );
      setNPCPart(
        npcBoots,
        pairIndex,
        side * 0.12,
        -0.12,
        -0.54,
        0,
      );
    } else {
      setNPCPart(
        npcLegs,
        pairIndex,
        side * 0.12,
        hipY - 0.26 * Math.cos(legAngle),
        -0.26 * Math.sin(legAngle),
        legAngle,
      );
      setNPCPart(
        npcBoots,
        pairIndex,
        side * 0.12,
        hipY - 0.475 * Math.cos(legAngle) + 0.07 * Math.sin(legAngle),
        -0.475 * Math.sin(legAngle) - 0.07 * Math.cos(legAngle),
        legAngle,
      );
    }
    if (npc.soldierType === 2) {
      npcArms.setMatrixAt(pairIndex, hiddenInstanceMatrix);
      npcHands.setMatrixAt(pairIndex, hiddenInstanceMatrix);
      if (!sittingByFire) {
        npcLegs.setMatrixAt(pairIndex, hiddenInstanceMatrix);
        npcBoots.setMatrixAt(pairIndex, hiddenInstanceMatrix);
      }
    }
  }

  if (npc.profession !== "artisan") {
    npcArtisanHammerHandles.setMatrixAt(index, hiddenInstanceMatrix);
    npcArtisanHammerHeads.setMatrixAt(index, hiddenInstanceMatrix);
  }

  if (soldierEating) {
    const biteTilt =
      -Math.PI / 2 + eatingMotionAmount * 0.18;
    const foodOffsetY = 0.08;
    const foodOffsetZ = -0.1;
    setNPCPart(
      soldierFood,
      index,
      soldierEatingHandX,
      soldierEatingHandY + foodOffsetY,
      soldierEatingHandZ + foodOffsetZ,
      biteTilt,
      1,
      1,
      1,
    );
    setNPCPart(
      soldierFoodBone,
      index,
      soldierEatingHandX,
      soldierEatingHandY + foodOffsetY,
      soldierEatingHandZ + foodOffsetZ,
      biteTilt,
    );
  } else {
    soldierFood.setMatrixAt(index, hiddenInstanceMatrix);
    soldierFoodBone.setMatrixAt(index, hiddenInstanceMatrix);
  }

  if (holdingTorch) {
    const torchLiftT = THREE.MathUtils.smoothstep(torchDrawProgress, 0.38, 1);
    const torchReachT = THREE.MathUtils.smoothstep(torchDrawProgress, 0, 0.38);
    const torchX = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(-0.3, -0.24, torchReachT),
      -0.31,
      torchLiftT,
    );
    const torchY = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(0.82, 0.88, torchReachT),
      1.27,
      torchLiftT,
    );
    const torchZ = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(-0.12, 0.02, torchReachT),
      -0.22,
      torchLiftT,
    );
    const flameScale =
      (0.88 +
        Math.sin(elapsed * 14 + npc.phase) * 0.07 +
        Math.sin(elapsed * 23 + npc.phase * 0.6) * 0.04) *
      torchDrawProgress;
    setNPCPart(npcTorchHandles, index, torchX, torchY, torchZ);
    setNPCPart(
      npcTorchFlames,
      index,
      torchX,
      torchY + 0.46,
      torchZ,
      0,
      flameScale,
      flameScale,
      flameScale,
    );
  } else {
    npcTorchHandles.setMatrixAt(index, hiddenInstanceMatrix);
    npcTorchFlames.setMatrixAt(index, hiddenInstanceMatrix);
  }

  if (npc.soldierType >= 0) {
    const armor = soldierArmor[npc.soldierType];
    if (npc.soldierType === 2) {
      setSoldierPart(
        armor.chest,
        index,
        0,
        0.86,
        0,
        0,
        1.12 * breathingScale,
        1.22,
        1.04 * breathingScale,
      );
      armor.backplate.setMatrixAt(index, hiddenInstanceMatrix);
      setSoldierPart(armor.faulds, index, 0, 0.56, 0, 0, 1, 0.72, 0.95);
      armor.backFaulds.setMatrixAt(index, hiddenInstanceMatrix);
      for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
        const side = sideIndex === 0 ? -1 : 1;
        const pairIndex = index * 2 + sideIndex;
        const legAngle = sittingByFire
          ? Math.PI / 2
          : walk * side * 0.72 + (inCombat ? side * bodyAttackMotion * 0.28 : 0);
        if (sittingByFire) {
          setNPCPartBetween(
            armor.thighPlates,
            pairIndex,
            side * 0.12, 0.58, 0,
            side * 0.12, 0.26, -0.24,
            0.43,
          );
        } else {
          setSoldierPart(
            armor.thighPlates,
            pairIndex,
            side * 0.12,
            0.58 - 0.13 * Math.cos(legAngle),
            -0.13 * Math.sin(legAngle) - 0.05,
            legAngle,
          );
        }
      }
    } else {
      const chestScales = [
        [1.02, 1.15, 0.72],
        [1.06, 1.2, 0.76],
      ][npc.soldierType];
      setSoldierPart(
        armor.chest,
        index,
        0,
        0.86,
        -0.105,
        0,
        chestScales[0] * breathingScale,
        chestScales[1],
        chestScales[2] * breathingScale,
      );
      const backScales = [
        [1.02, 1.15, 0.72],
        [1.06, 1.2, 0.76],
      ][npc.soldierType];
      setSoldierPart(armor.backplate, index, 0, 0.86, 0.105, 0, backScales[0], backScales[1], backScales[2]);
      setSoldierPart(armor.faulds, index, 0, 0.56, -0.12, 0, 0.9, 0.62, 0.55);
      setSoldierPart(armor.backFaulds, index, 0, 0.56, 0.18, 0, 0.9, 0.62, 0.85);
    }
    setSoldierPart(armor.gorget, index, 0, 1.08, -0.015, 0, 1, 1, 0.82);
    setSoldierPart(armor.trim, index, 0, 0.61, -0.245);
    setSoldierPart(armor.backTrim, index, 0, 0.61, 0.27);
    if (npc.soldierType === 0) {
      armor.neckGuard.setMatrixAt(index, hiddenInstanceMatrix);
    } else {
      setSoldierPart(armor.neckGuard, index, 0, 1.31, 0.17, 0, 1, 1, 0.72);
    }
    for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
      const side = sideIndex === 0 ? -1 : 1;
      const pairIndex = index * 2 + sideIndex;
      const legAngle = sittingByFire
        ? Math.PI / 2
        : walk * side * 0.72 + (inCombat ? side * bodyAttackMotion * 0.28 : 0);
      const armAngle =
        npc.weaponType === 1 && side > 0
          ? spearPose * 0.2 + combatMotion * 0.6
          : spearUsingBothHands
            ? 0
          : -walk * side * 0.65 +
            (side > 0 ? attackMotion * 1.15 + combatMotion * 0.3 : inCombat ? 0.18 + combatMotion * 0.2 : 0);
      setSoldierPart(armor.shoulders, pairIndex, side * 0.31, 1.02, 0, 0, 1.15, 0.68, 1);
      const shoulderX = side * 0.2;
      const shoulderY = 0.96;
      let handX = side * 0.3;
      let handY = 1 - 0.46 * Math.cos(armAngle);
      let handZ = -0.46 * Math.sin(armAngle);
      if (sittingAtRecruitmentDesk) {
        handX = side * 0.22;
        handY = recruitmentHandY;
        handZ = recruitmentHandZ;
      } else if (sittingByFire) {
        handX = side * 0.22;
        handY = 0.88;
        handZ = -0.34;
        if (soldierEating && side > 0) {
          handX = soldierEatingHandX;
          handY = soldierEatingHandY;
          handZ = soldierEatingHandZ;
        }
      } else if (assignedGateDuty) {
        handX = side * 0.2;
        handY = 0.98 + gatePullCycle * 0.06;
        handZ = -0.34 - gatePullCycle * 0.22;
      } else if (holdingTorch && side < 0) {
        const torchLiftT = THREE.MathUtils.smoothstep(torchDrawProgress, 0.38, 1);
        const torchReachT = THREE.MathUtils.smoothstep(torchDrawProgress, 0, 0.38);
        handX = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handX, -0.24, torchReachT),
          -0.31,
          torchLiftT,
        );
        handY = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handY, 0.58, torchReachT),
          0.94,
          torchLiftT,
        );
        handZ = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(handZ, 0.02, torchReachT),
          -0.22,
          torchLiftT,
        );
      } else if (guarding && npc.weaponType === 1) {
        handX = side * SPEAR_GUARD_POSE.handOffset;
        handY = SPEAR_GUARD_POSE.handY;
        handZ = SPEAR_GUARD_POSE.handZ;
      } else if (guarding && side > 0) {
        handX = SWORD_GUARD_POSE.handX;
        handY = SWORD_GUARD_POSE.handY;
        handZ = SWORD_GUARD_POSE.handZ;
      } else if (holdingShield && side < 0) {
        handX = guarding ? -0.08 : inCombat ? -0.14 : -0.39;
        handY = guarding ? 1.18 : inCombat ? 0.96 : 0.84;
        handZ = guarding ? -0.51 : inCombat ? -0.39 : -0.47;
      } else if (npc.weaponType === 1 && side > 0) {
        handY = 1.04 - spearPose * 0.18 - spearThrustMotion * 0.12;
        handZ = -0.35 - spearPose * 0.32 - spearThrustMotion * 0.4 - combatMotion * 0.1 + spearRearOffset;
      } else if (npc.weaponType === 1 && side < 0 && spearPose > 0.05) {
        handX = 0.3;
        handY = 1.02 - spearPose * 0.16 - spearThrustMotion * 0.12;
        handZ = -0.35 - spearPose * 0.72 - spearThrustMotion * 0.4 - combatMotion * 0.1 + spearRearOffset;
      } else if (rangedTransitionActive && npc.weaponType >= 2 && drawProgress < 0.999) {
        if (side > 0) {
          const readyX = npc.weaponType === 2 ? 0.16 : 0.18;
          const readyY = 0.98;
          const readyZ = npc.weaponType === 2
            ? -0.2 - rangedMotion
            : -0.38 + attackMotion * 0.46;
          handX = THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(handX, 0.16, rangedReachT),
            readyX,
            rangedWeaponT,
          );
          handY = THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(handY, 1.12, rangedReachT),
            readyY,
            rangedWeaponT,
          );
          handZ = THREE.MathUtils.lerp(
            THREE.MathUtils.lerp(handZ, 0.34, rangedReachT),
            readyZ,
            rangedWeaponT,
          );
        } else {
          const readyY = npc.weaponType === 2 ? 0.9 : 0.98;
          const readyZ = npc.weaponType === 2
            ? -0.28 - rangedMotion
            : -0.38;
          handX = THREE.MathUtils.lerp(handX, -0.05, rangedWeaponT);
          handY = THREE.MathUtils.lerp(handY, readyY, rangedWeaponT);
          handZ = THREE.MathUtils.lerp(handZ, readyZ, rangedWeaponT);
        }
      } else if (rangedReady && npc.weaponType === 2) {
        handX = side < 0 ? -0.05 : 0.16;
        handY = side < 0 ? 0.9 : 0.98;
        handZ = (side < 0 ? -0.28 : -0.2) - rangedMotion;
      } else if (rangedReady && npc.weaponType === 3) {
        handX = side < 0 ? -0.05 : 0.18;
        handY = 0.98;
        handZ = side < 0 ? -0.38 : -0.38 + attackMotion * 0.46;
      } else if (swordSlashActive && side > 0) {
        handX = swordSlashHandX;
        handY = swordSlashHandY;
        handZ = swordSlashHandZ;
      }
      const braceStart = npc.soldierType === 0 ? 0.34 : 0;
      const braceEnd = 0.98;
      setNPCPartBetween(
        armor.bracers,
        pairIndex,
        shoulderX + (handX - shoulderX) * braceStart,
        shoulderY + (handY - shoulderY) * braceStart,
        (handZ * braceStart) - 0.035,
        shoulderX + (handX - shoulderX) * braceEnd,
        shoulderY + (handY - shoulderY) * braceEnd,
        (handZ * braceEnd) - 0.035,
        0.356,
      );
      if (sittingAtRecruitmentDesk) {
        setNPCPartBetween(
          armor.greaves, pairIndex,
          side * 0.12, 0.356, -0.168,
          side * 0.12, 0.004, -0.432, 0.39,
        );
      } else if (sittingByFire) {
        setNPCPartBetween(
          armor.greaves,
          pairIndex,
          side * 0.12, 0.26, -0.24,
          side * 0.12, -0.06, -0.48,
          npc.soldierType === 2 ? 0.46 : 0.39,
        );
      } else {
        setSoldierPart(
          armor.greaves,
          pairIndex,
          side * 0.12,
          0.58 - 0.26 * Math.cos(legAngle),
          -0.26 * Math.sin(legAngle) - 0.08,
          legAngle,
        );
      }
      if (npc.soldierType === 2) {
        setSoldierPart(armor.gauntlets, pairIndex, handX, handY, handZ);
        if (sittingByFire) {
          setSoldierPart(armor.sabatons, pairIndex, side * 0.12, -0.12, -0.54);
        } else {
          const legAngle = walk * side * 0.72 + (inCombat ? side * bodyAttackMotion * 0.28 : 0);
          setSoldierPart(
            armor.sabatons,
            pairIndex,
            side * 0.12,
            0.58 - 0.475 * Math.cos(legAngle) + 0.07 * Math.sin(legAngle),
            -0.475 * Math.sin(legAngle) - 0.07 * Math.cos(legAngle),
            legAngle,
          );
        }
      }
    }
  }

  const visibleHelmetType = getNPCVisibleHelmetType(npc);
  if (visibleHelmetType >= 0) {
    const helmet = soldierArmor[visibleHelmetType];
    if (visibleHelmetType === 0) {
      setSoldierPart(helmet.helmet, index, 0, 1.55, 0, 0, 1, 0.68, 1);
      setSoldierPart(helmet.helmetRim, index, 0, 1.53, 0);
    } else if (visibleHelmetType === 1) {
      setSoldierPart(helmet.helmet, index, 0, 1.51, 0.085);
      setSoldierPart(helmet.helmetRim, index, 0, 1.61, -0.105);
      helmet.noseGuard.setMatrixAt(index, hiddenInstanceMatrix);
      for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
        const side = sideIndex === 0 ? -1 : 1;
        setSoldierPart(
          helmet.cheekGuards,
          index * 2 + sideIndex,
          side * 0.215,
          1.39,
          -0.02,
          0,
          1,
          1.2,
          1.15,
        );
      }
    } else {
      setSoldierPart(helmet.helmet, index, 0, 1.43, 0, 0, 1.08, 1.06, 1.06);
      setSoldierPart(helmet.helmetRim, index, 0, 1.38, -0.275);
      setSoldierPart(helmet.helmetSlit, index, 0, 1.47, -0.315);
      setSoldierPart(helmet.noseGuard, index, 0, 1.38, -0.322, 0, 1.3, 1.55, 1);
      for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
        const side = sideIndex === 0 ? -1 : 1;
        setSoldierPart(
          helmet.cheekGuards,
          index * 2 + sideIndex,
          side * 0.245,
          1.3,
          -0.1,
          0,
          1,
          1.2,
          1.15,
        );
      }
    }
  }

  if (holdingShield) {
    const shieldX = guarding ? -0.08 : inCombat ? -0.14 : -0.39;
    const shieldY = guarding ? 1.18 : inCombat ? 0.96 : 0.84;
    const baseShieldZ = guarding ? -0.51 : inCombat ? -0.4 : -0.38;
    const shieldRotationY = guarding ? 0 : inCombat ? 0.08 : 0.3;
    const isSteelShield = npc.soldierType === 2;
    const shieldZ = baseShieldZ - (isSteelShield ? 0.14 : 0.08);
    setNPCPart(
      isSteelShield ? soldierShields.steelBody : soldierShields.body,
      index,
      shieldX,
      shieldY,
      shieldZ,
      0,
      isSteelShield ? 0.82 : 1,
      isSteelShield ? 0.82 : 1,
      isSteelShield ? 0.82 : 1,
      shieldRotationY,
    );
    (isSteelShield ? soldierShields.body : soldierShields.steelBody)
      .setMatrixAt(index, hiddenInstanceMatrix);
    if (isSteelShield) {
      soldierShields.rim.setMatrixAt(index, hiddenInstanceMatrix);
      setNPCPart(
        soldierShields.steelRim,
        index,
        shieldX,
        shieldY,
        shieldZ,
        0,
        0.82,
        0.82,
        0.82,
        shieldRotationY,
      );
      setNPCPart(
        soldierShields.emblemVertical,
        index,
        shieldX,
        shieldY + 0.01,
        shieldZ - 0.087,
        0,
        0.82,
        0.82,
        0.82,
        shieldRotationY,
      );
      setNPCPart(
        soldierShields.emblemHorizontal,
        index,
        shieldX,
        shieldY + 0.05,
        shieldZ - 0.087,
        0,
        0.82,
        0.82,
        0.82,
        shieldRotationY,
      );
    } else {
      soldierShields.steelRim.setMatrixAt(index, hiddenInstanceMatrix);
      soldierShields.emblemVertical.setMatrixAt(index, hiddenInstanceMatrix);
      soldierShields.emblemHorizontal.setMatrixAt(index, hiddenInstanceMatrix);
      setNPCPart(
        soldierShields.rim,
        index,
        shieldX,
        shieldY,
        shieldZ - 0.052,
        0,
        1,
        1,
        1,
        shieldRotationY,
      );
    }
    setNPCPart(
      soldierShields.boss,
      index,
      shieldX,
      shieldY,
      shieldZ - 0.105,
      0,
      isSteelShield ? 0.82 : 1,
      isSteelShield ? 0.82 : 1,
      isSteelShield ? 0.82 : 1,
      shieldRotationY,
    );
  } else {
    for (const part of soldierShieldParts) {
      part.setMatrixAt(index, hiddenInstanceMatrix);
    }
  }

  const hasSheathedSidearm =
    npc.alive &&
    (npc.role === "soldier" || npc.role === "bandit") &&
    npc.primaryWeaponType >= 2 &&
    npc.weaponType >= 2 &&
    !soldierEating;
  if (hasSheathedSidearm) {
    const weaponIndex = npc.weaponIndex;
    const isBandit = npc.role === "bandit";
    const rootX = isBandit ? -0.27 : -0.32;
    const rootY = isBandit ? 0.78 : 0.76;
    const rootZ = isBandit ? -0.015 : -0.04;
    const rootTilt = Math.PI + 0.42;
    for (const [part, x, y, z] of soldierSwordPartOffsets) {
      setSoldierWeaponPart(
        part,
        weaponIndex,
        rootX,
        rootY,
        rootZ,
        -0.36,
        x,
        y,
        z,
        0,
        1,
        1,
        1,
        rootTilt,
        -Math.PI / 2 - 0.08,
      );
    }
  }

  if (
    !npc.alive &&
    npc.scale > 0 &&
    (
      npc.role === "soldier" ||
      npc.weaponType === 0 ||
      (
        npc.role === "bandit" &&
        npc.primaryWeaponType >= 2
      )
    )
  ) {
    const weaponIndex = npc.weaponIndex;
    const angle = npc.droppedSwordAngle ?? npc.heading;
    const forwardX = -Math.sin(angle);
    const forwardZ = -Math.cos(angle);
    const dropProgress = THREE.MathUtils.clamp(npc.fallProgress, 0, 1);
    const easedDropProgress = dropProgress * dropProgress;
    const rootX = THREE.MathUtils.lerp(
      npc.x,
      npc.x + (npc.droppedSwordOffsetX ?? 0.25),
      dropProgress,
    );
    const rootZ = THREE.MathUtils.lerp(
      npc.z,
      npc.z + forwardZ * (npc.droppedSwordOffsetZ ?? 0.65),
      dropProgress,
    );
    const rootY = THREE.MathUtils.lerp(
      npc.groundY + 0.95 * npc.scale,
      npc.groundY + 0.035,
      easedDropProgress,
    );
    for (let otherWeaponIndex = 1; otherWeaponIndex < soldierWeapons.length; otherWeaponIndex += 1) {
      for (const part of soldierWeaponParts[otherWeaponIndex]) {
        part.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
      }
    }
    weaponRootTransform.position.set(
      rootX + forwardX * 0.08,
      rootY,
      rootZ,
    );
    weaponRootTransform.rotation.set(Math.PI / 2, -angle, 0);
    weaponRootTransform.scale.setScalar(1);
    weaponRootTransform.updateMatrix();
    for (const [part, x, y, z] of soldierSwordPartOffsets) {
      npcPartTransform.position.set(x, y, z);
      npcPartTransform.rotation.set(0, 0, 0);
      npcPartTransform.scale.set(1, 1, 1);
      npcPartTransform.updateMatrix();
      npcInstanceMatrix.multiplyMatrices(weaponRootTransform.matrix, npcPartTransform.matrix);
      part.setMatrixAt(weaponIndex, npcInstanceMatrix);
    }
  } else if (npc.weaponType === 1 && !npc.alive && npc.scale > 0) {
    const weaponIndex = npc.weaponIndex;
    const weapon = soldierWeapons[1];
    const angle = npc.droppedSwordAngle ?? npc.heading;
    const forwardZ = Math.cos(angle);
    weaponRootTransform.position.set(
      npc.x + (npc.droppedSwordOffsetX ?? 0.25),
      npc.groundY + 0.045,
      npc.z + forwardZ * (npc.droppedSwordOffsetZ ?? 0.65),
    );
    weaponRootTransform.rotation.set(Math.PI / 2, -angle, 0);
    weaponRootTransform.scale.setScalar(1);
    weaponRootTransform.updateMatrix();
    for (const [part, x, y, z] of [
      [weapon.shaft, 0, 0.05, 0],
      [weapon.tip, 0, 1.26, 0],
      [weapon.collar, 0, 1.1, 0],
    ]) {
      npcPartTransform.position.set(x, y, z);
      npcPartTransform.rotation.set(0, 0, 0);
      npcPartTransform.scale.set(1, 1, 1);
      npcPartTransform.updateMatrix();
      npcInstanceMatrix.multiplyMatrices(
        weaponRootTransform.matrix,
        npcPartTransform.matrix,
      );
      part.setMatrixAt(weaponIndex, npcInstanceMatrix);
    }
  } else   if (assignedGateDuty) {
    if (npc.weaponIndex >= 0) {
      for (const parts of soldierWeaponParts) {
        for (const part of parts) {
          part.setMatrixAt(npc.weaponIndex, hiddenInstanceMatrix);
        }
      }
    }
  } else if (sittingAtRecruitmentDesk) {
    clearNPCWeaponInstances(npc);
  } else if (soldierEating) {
    hideNPCWeaponsForEating(npc);
  } else if (npc.weaponType >= 0) {
    const weaponIndex = npc.weaponIndex;
    const weapon = soldierWeapons[npc.weaponType];
    if (npc.weaponType === 0) {
      const armAngle = swordSlashActive
        ? -walk * 0.65 + swordWindup * 0.2 - swordSweep * 0.25 + combatMotion * 0.3
        : -walk * 0.65 + attackMotion * 1.15 + combatMotion * 0.3;
      const swordArmAngle = guarding ? 0 : -Math.PI / 2 + armAngle * 0.15;
      const swordRotationY = guarding ? 0 : swordSlashActive ? swordSlashRotationY : Math.PI / 2;
      const swordHandRotationZ = guarding ? SWORD_GUARD_POSE.rotationZ : swordSlashTilt;
      const swordHandX = guarding ? SWORD_GUARD_POSE.handX : swordSlashActive ? swordSlashHandX : 0.3;
      const handY = guarding ? SWORD_GUARD_POSE.handY : swordSlashActive ? swordSlashHandY : 1 - 0.46 * Math.cos(armAngle);
      const handZ = guarding ? SWORD_GUARD_POSE.handZ : swordSlashActive ? swordSlashHandZ : -0.46 * Math.sin(armAngle);
      setSoldierWeaponPart(
        weapon.blade,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        0.08,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.fuller,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        0.28,
        -0.001,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      for (const [edge, edgeSide] of [[weapon.edgeLeft, -1], [weapon.edgeRight, 1]]) {
        setSoldierWeaponPart(
          edge,
          weaponIndex,
          swordHandX,
          handY,
          handZ,
          swordArmAngle,
          edgeSide * 0.057,
          0.29,
          0.006,
          0,
          1,
          1,
          1,
          swordHandRotationZ,
          swordRotationY,
        );
      }
      setSoldierWeaponPart(
        weapon.guard,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        0.07,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.guardEndLeft,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        -0.16,
        0.07,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.guardEndRight,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0.16,
        0.07,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.grip,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        0,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.gripWrap,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        -0.03,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
      setSoldierWeaponPart(
        weapon.pommel,
        weaponIndex,
        swordHandX,
        handY,
        handZ,
        swordArmAngle,
        0,
        -0.155,
        0,
        0,
        1,
        1,
        1,
        swordHandRotationZ,
        swordRotationY,
      );
    } else if (npc.weaponType === 1) {
      const armAngle = guarding ? 0 : -Math.PI / 2 * spearPose + spearThrustMotion * 0.2;
      const handX = guarding ? -SPEAR_GUARD_POSE.handOffset : 0.3;
      const handY = guarding ? SPEAR_GUARD_POSE.handY : 1.04 - spearPose * 0.18 - spearThrustMotion * 0.12;
      const handZ = guarding ? SPEAR_GUARD_POSE.handZ : -0.35 - spearPose * 0.32 - spearThrustMotion * 0.4 - combatMotion * 0.1 + spearRearOffset;
      const handRotationZ = guarding ? SPEAR_GUARD_POSE.rotationZ : 0;
      setSoldierWeaponPart(weapon.shaft, weaponIndex, handX, handY, handZ, armAngle, 0, 0.05, 0, 0, 1, 1, 1, handRotationZ);
      setSoldierWeaponPart(weapon.tip, weaponIndex, handX, handY, handZ, armAngle, 0, 1.26, 0, 0, 1, 1, 1, handRotationZ);
      setSoldierWeaponPart(weapon.collar, weaponIndex, handX, handY, handZ, armAngle, 0, 1.1, 0, 0, 1, 1, 1, handRotationZ);
    } else if (npc.weaponType === 2) {
      const t = rangedWeaponT;
      const lerp = THREE.MathUtils.lerp;
      setSoldierPart(
        weapon.stock,
        weaponIndex,
        lerp(0, -0.05, t),
        lerp(1.12, 1.04, t),
        lerp(0.41, -0.5 - rangedMotion, t),
        lerp(Math.PI / 2, 0, t),
        1,
        1,
        lerp(1, 1.15, t),
      );
      setSoldierPart(
        weapon.limbs,
        weaponIndex,
        lerp(0, -0.05, t),
        lerp(1.12, 1.05, t),
        lerp(0.41, -0.65 - rangedMotion, t),
        lerp(Math.PI / 2, 0, t),
      );
      setSoldierPart(
        weapon.string,
        weaponIndex,
        lerp(0, -0.05, t),
        lerp(1.12, 1.05, t),
        lerp(0.41, -0.65 - rangedMotion, t),
        lerp(Math.PI / 2, 0, t),
      );
      weapon.rail.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
      setSoldierPart(
        weapon.grip,
        weaponIndex,
        lerp(0, -0.05, t),
        lerp(0.91, 0.9, t),
        lerp(0.41, -0.39 - rangedMotion, t),
      );
      setSoldierPart(
        weapon.trigger,
        weaponIndex,
        0.03,
        lerp(0.98, 0.9, t),
        lerp(0.33, -0.48 - rangedMotion, t),
      );
      setSoldierPart(
        weapon.stirrup,
        weaponIndex,
        lerp(0, -0.05, t),
        lerp(1.12, 1.05, t),
        lerp(0.33, -0.7 - rangedMotion, t),
      );
      if (npc.crossbowBoltHidden) {
        weapon.bolt.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
        weapon.boltTip.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
      } else {
        setSoldierPart(
          weapon.bolt,
          weaponIndex,
          lerp(0.08, -0.05, t),
          lerp(1.12, 1.13, t),
          lerp(0.41, -0.56 - rangedMotion, t),
          lerp(-Math.PI / 2, 0, t),
          1,
          1,
          lerp(1, 0.84, t),
        );
        setSoldierPart(
          weapon.boltTip,
          weaponIndex,
          lerp(0.08, -0.05, t),
          lerp(1.45, 1.13, t),
          lerp(0.41, -0.84 - rangedMotion, t),
          -Math.PI / 2,
          1.08,
          1,
          1.08,
        );
      }
    } else {
      const t = rangedWeaponT;
      const lerp = THREE.MathUtils.lerp;
      const bowRootRotationY = lerp(bowBackRotationY, bowRotationY, t);
      const bowBackZ = npc.helmetType >= 0 ? 0.38 : 0.22;
      if (t <= 0) {
        setSoldierPart(weapon.bow, weaponIndex, 0.16, 1.02, bowBackZ, 0, 1, 1, 1, bowRootRotationY);
        setSoldierPart(weapon.stringUpper, weaponIndex, 0.16, 1.26, bowBackZ, 0, 1, 0.48, 1, bowRootRotationY);
        setSoldierPart(weapon.stringLower, weaponIndex, 0.16, 0.78, bowBackZ, 0, 1, 0.48, 1, bowRootRotationY);
        weapon.grip.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
        setSoldierPart(weapon.arrow, weaponIndex, 0.08, 1.12, bowBackZ, -Math.PI / 2);
        setSoldierPart(weapon.arrowTip, weaponIndex, 0.08, 1.45, bowBackZ);
      } else {
        const arrowReleased = npc.attackTimer > 0 && npc.attackTimer <= npcAttackDuration * 0.5;
        const arrowScale = arrowReleased ? 0 : 1;
        const bowAimAngle = npc.attackTimer > 0 ? (npc.rangedAimAngle || 0) * t : 0;
        const bowStringPull = attackMotion * 0.46;
        const bowStringSegmentLength = Math.hypot(0.48, bowStringPull);
        const bowStringAngle = Math.atan2(bowStringPull, 0.48);
        setSoldierWeaponPart(
          weapon.bow,
          weaponIndex,
          lerp(0, -0.05, t),
          lerp(1.12, 0.98, t),
          lerp(bowBackZ, -0.38, t),
          bowAimAngle,
          0,
          0,
          0,
          0,
          1,
          1,
          1,
          0,
          bowRootRotationY,
        );
        setSoldierWeaponPart(
          weapon.stringUpper,
          weaponIndex,
          lerp(0, -0.05, t),
          lerp(1.12, 0.98, t),
          lerp(bowBackZ, -0.38, t),
          bowAimAngle,
          0,
          lerp(0.24, 0.24, t),
          bowStringPull * 0.5,
          -bowStringAngle,
          1,
          lerp(0.48, bowStringSegmentLength, t),
          1,
          0,
          bowRootRotationY,
        );
        setSoldierWeaponPart(
          weapon.stringLower,
          weaponIndex,
          lerp(0, -0.05, t),
          lerp(1.12, 0.98, t),
          lerp(bowBackZ, -0.38, t),
          bowAimAngle,
          0,
          lerp(-0.24, -0.24, t),
          bowStringPull * 0.5,
          bowStringAngle,
          1,
          lerp(0.48, bowStringSegmentLength, t),
          1,
          0,
          bowRootRotationY,
        );
        weapon.grip.setMatrixAt(weaponIndex, hiddenInstanceMatrix);
        setSoldierWeaponPart(
          weapon.arrow,
          weaponIndex,
          lerp(0, -0.05, t),
          lerp(1.12, 0.98, t),
          lerp(bowBackZ, -0.38, t),
          bowAimAngle,
          0,
          0,
          lerp(0, -0.27 + attackMotion * 0.46, t),
          lerp(-Math.PI / 2, 0, t),
          arrowScale,
          arrowScale,
          arrowScale,
          0,
          bowRootRotationY,
        );
        setSoldierWeaponPart(
          weapon.arrowTip,
          weaponIndex,
          lerp(0, -0.05, t),
          lerp(1.12, 0.98, t),
          lerp(bowBackZ, -0.38, t),
          bowAimAngle,
          0,
          0,
          lerp(0, -0.57 + attackMotion * 0.46, t),
          -Math.PI / 2,
          arrowScale,
          arrowScale,
          arrowScale,
          0,
          bowRootRotationY,
        );
      }
    }
  }
  return true;
}

function getFactionRole(faction) {
  return getRegisteredFactionRole(faction) ?? (
    faction === "lord" ? "soldier" : "bandit"
  );
}

function getNPCFactionArmyLabel(faction) {
  return getFactionArmyName(faction);
}

function getNPCFactionName(faction) {
  return getRegisteredFactionName(faction);
}

function getFactionSpawningPolicy(faction) {
  if (faction === "lord") return factionSpawning.lord;
  if (getRegisteredFactionRole(faction) === "soldier") {
    return factionSpawning.lord;
  }
  return factionSpawning.bandit;
}

function getOpposingFaction(faction) {
  return faction === "lord" ? "bandit" : "lord";
}

function findFactionSpawnPosition(faction, options = {}) {
  const role = getFactionRole(faction);
  const isSoldier = role === "soldier";
  const spawnFaction = faction;
  const castleAttacker = spawnFaction !== castleOwner;
  const allowOverlap = Boolean(options.allowOverlap);
  const wantsWall = castleAttacker ? false : options.location === "wall";
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (wantsWall) {
      const wallSide = Math.floor(random() * 4);
      const patrolRanges = getWallPatrolRanges(wallSide);
      const patrolRange =
        patrolRanges[Math.floor(random() * patrolRanges.length)];
      const patrolAlong = THREE.MathUtils.lerp(
        patrolRange[0],
        patrolRange[1],
        random(),
      );
      const position =
        wallSide === 0 ? { x: patrolAlong, z: -wallEdge } :
        wallSide === 1 ? { x: patrolAlong, z: wallEdge } :
        wallSide === 2 ? { x: wallEdge, z: patrolAlong } :
        { x: -wallEdge, z: patrolAlong };
      if ((allowOverlap || !npcCrowd.some(
        (npc) =>
          npc.alive &&
          getNPCFaction(npc) === spawnFaction &&
          Math.hypot(npc.x - position.x, npc.z - position.z) < 1.5,
      )) && isNPCSpawnPositionWalkable(
        position.x,
        position.z,
        wallTopY,
        true,
        allowOverlap,
      )) {
        return position;
      }
      continue;
    }

    const x = !castleAttacker
      ? (random() * 2 - 1) * (wallEdge - wallThickness - 2)
      : (random() * 2 - 1) * Math.max(0, gateHalfWidth - 1);
    const z = !castleAttacker
      ? (random() * 2 - 1) * (wallEdge - wallThickness - 2)
      : -wallEdge -
        banditSpawnMinDistance -
        random() * (banditSpawnMaxDistance - banditSpawnMinDistance);

    const spawnSurfaceY = getSurfaceHeight(x, z);
    if (
      !castleAttacker &&
      hitsPatrolBuilding(centralPatrolBuildingBoxes, x, z, npcCollisionRadius * 1.08 + npcObstaclePadding)
    ) continue;
    if (!isNPCSpawnPositionWalkable(
      x,
      z,
      spawnSurfaceY,
      false,
      allowOverlap,
    )) continue;
    const minimumSpacing = isSoldier ? 2 : 1.5;
    const hasNearbyFactionNPC = npcCrowd.some(
      (npc) =>
        npc.alive &&
        getNPCFaction(npc) === spawnFaction &&
        Math.hypot(npc.x - x, npc.z - z) < minimumSpacing,
    );
    if (hasNearbyFactionNPC && !allowOverlap) continue;
    return { x, z };
  }
  return null;
}

const npcRetiredIndexScratch = new Set();

function findReusableNPC(role) {
  return (
    npcCrowd.find(
      (npc) => npc.recycleReady && !npc.recyclePinned && !npc.debugTestBot &&
        isExpiredNPCCorpse(npc) &&
        npc.role === role &&
        !hasNPCSlotProjectiles(npc.index, arrowProjectileSlots, gateRockSlots),
    ) ||
    npcCrowd.find(
      (npc) => npc.recycleReady && !npc.recyclePinned && !npc.debugTestBot &&
        isExpiredNPCCorpse(npc) &&
        npc.role !== "civilian" &&
        !hasNPCSlotProjectiles(npc.index, arrowProjectileSlots, gateRockSlots),
    ) ||
    npcCrowd.find((npc) => npc.recycleReady && !npc.recyclePinned &&
      !npc.debugTestBot && isExpiredNPCCorpse(npc) &&
      !hasNPCSlotProjectiles(npc.index, arrowProjectileSlots, gateRockSlots)) ||
    null
  );
}

function findAvailableGateAttackSlot(reusedNPC, targetCastleId) {
  const occupiedSlots = new Set(
    npcCrowd
      .filter(
        (npc) =>
          npc.alive &&
          npc !== reusedNPC &&
          (npc.campPendingOrder?.targetCastleId ?? npc.targetCastleId) === targetCastleId &&
          !npc.occupationGarrison &&
          (npc.campPendingOrder?.gateAttackSlot ?? npc.gateAttackSlot) >= 0,
      )
      .map((npc) => npc.campPendingOrder?.gateAttackSlot ?? npc.gateAttackSlot),
  );
  let slot = 0;
  while (occupiedSlots.has(slot)) slot += 1;
  return slot;
}

function findAvailableWeaponIndex(reusedNPC) {
  for (let weaponIndex = armedNPCCount; weaponIndex < maxArmedNPCCount; weaponIndex += 1) {
    const isUsed = npcCrowd.some(
      (npc) => npc !== reusedNPC && npc.role !== "civilian" && npc.weaponIndex === weaponIndex,
    );
    if (!isUsed) return weaponIndex;
  }
  return -1;
}

function updateNPCPopulationLabels() {
  territoryPopulationLabel.textContent = String(countLivingTerritoryCitizens(citizenNPCs));
  const aliveNPCs = npcCrowd.filter((npc) => npc.alive);
  npcCountLabel.textContent = `${aliveNPCs.length} NPC`;
  const defenders = npcCrowd.filter(
    (npc) => npc.alive && !npc.manualSpawnKind && ["soldier", "bandit"].includes(npc.role) && isCastleDefender(npc),
  ).length;
  const defenderLabel = getNPCFactionArmyLabel(castleOwner);
  npcRosterLabel.textContent = `${defenders} 名${defenderLabel} · ${artisanNPCs.filter((npc) => npc.alive).length} 名工匠 · ${chefNPCs.filter((npc) => npc.alive).length} 名廚師 · ${worldSize}m × ${worldSize}m`;
  outlyingGarrisonLabel.textContent = formatOutlyingGarrisonRoster(outlyingCastles, npcCrowd);
}

function clearNPCHelmetInstances(index) {
  for (const armor of soldierArmor) {
    for (const part of [
      armor.helmet,
      armor.helmetRim,
      armor.helmetSlit,
      armor.noseGuard,
    ]) {
      part.setMatrixAt(index, hiddenInstanceMatrix);
    }
    armor.cheekGuards.setMatrixAt(index * 2, hiddenInstanceMatrix);
    armor.cheekGuards.setMatrixAt(index * 2 + 1, hiddenInstanceMatrix);
  }
}

function clearNPCArmorInstances(index) {
  clearNPCHelmetInstances(index);
  for (const armor of soldierArmor) {
    for (const part of [
      armor.chest,
      armor.backplate,
      armor.neckGuard,
      armor.faulds,
      armor.backFaulds,
      armor.gorget,
      armor.trim,
      armor.backTrim,
    ]) {
      part.setMatrixAt(index, hiddenInstanceMatrix);
    }
    for (const part of [
      armor.shoulders,
      armor.bracers,
      armor.greaves,
      armor.thighPlates,
      armor.gauntlets,
      armor.sabatons,
    ]) {
      part.setMatrixAt(index * 2, hiddenInstanceMatrix);
      part.setMatrixAt(index * 2 + 1, hiddenInstanceMatrix);
    }
  }
}

function clearNPCWeaponInstances(npc) {
  if (npc.weaponIndex < 0) return;
  for (const parts of soldierWeaponParts) {
    for (const part of parts) {
      part.setMatrixAt(npc.weaponIndex, hiddenInstanceMatrix);
    }
  }
}

function hideNPCWeaponsForEating(npc) {
  if (npc.eatingWeaponsHidden) return;
  clearNPCWeaponInstances(npc);
  npc.eatingWeaponsHidden = true;
}

function clearNPCVisualInstances(npc) {
  const index = npc.index;
  for (const instances of [
    npcBodies,
    npcNecks,
    npcHeads,
    npcNoses,
    npcMouths,
    npcCitizenHairCaps,
    npcCitizenLongHair,
    npcCitizenBangs,
    npcCitizenBeards,
    npcCitizenSkirts,
    npcArtisanHammerHandles,
    npcArtisanHammerHeads,
    soldierFood,
    soldierFoodBone,
    npcTorchHandles,
    npcTorchFlames,
    npcFactionPennant.pole,
    npcFactionPennant.flag,
    ...Object.values(soldierShields),
  ]) {
    instances.setMatrixAt(index, hiddenInstanceMatrix);
  }
  for (const instances of [
    npcEyes,
    npcPupils,
    npcArms,
    npcHands,
    npcLegs,
    npcBoots,
    npcCitizenHairSides,
  ]) {
    instances.setMatrixAt(index * 2, hiddenInstanceMatrix);
    instances.setMatrixAt(index * 2 + 1, hiddenInstanceMatrix);
  }
  clearNPCArmorInstances(index);
  clearNPCWeaponInstances(npc);
}

const maximumSceneCorpses = 30;

function removeNPCVisualCorpse(npc) {
  npc.corpseTimer = 0;
  npc.scale = 0;
  npc.moving = false;
  npc.movementState = "idle";
  npc.attackTimer = 0;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  clearNPCVisualInstances(npc);
}

function enforceSceneCorpseLimit() {
  const corpses = npcCrowd
    .filter((npc) =>
      !npc.alive &&
      npc.corpseTimer > 0 &&
      npc.scale > 0
    )
    .sort((left, right) => left.corpseTimer - right.corpseTimer);
  for (
    let index = 0;
    index < Math.max(0, corpses.length - maximumSceneCorpses);
    index += 1
  ) {
    removeNPCVisualCorpse(corpses[index]);
  }
}

const npcLightWorldPosition = new THREE.Vector3();

function isPositionWithinLocalLight(light, x, y, z) {
  if (
    !light.visible ||
    light.intensity <= 0.01 ||
    !Number.isFinite(light.distance) ||
    light.distance <= 0
  ) return false;

  light.getWorldPosition(npcLightWorldPosition);
  const distanceX = x - npcLightWorldPosition.x;
  const distanceY = y - npcLightWorldPosition.y;
  const distanceZ = z - npcLightWorldPosition.z;
  const distanceSquared =
    distanceX * distanceX +
    distanceY * distanceY +
    distanceZ * distanceZ;
  return (
    distanceSquared <= light.distance * light.distance
  );
}

function isPositionIlluminated(x, z, y = 0) {
  for (const light of torchLights) {
    if (isPositionWithinLocalLight(light, x, y, z)) return true;
  }
  if (isPositionWithinLocalLight(courtyardFireLight, x, y, z)) {
    return true;
  }
  for (const light of soldierTorchLights) {
    if (
      light.visible &&
      light.intensity > 0.01 &&
      (x - light.userData.worldX) ** 2 +
        (y - light.userData.worldY) ** 2 +
        (z - light.userData.worldZ) ** 2 <=
        light.distance * light.distance
    ) return true;
  }
  return false;
}

function isPositionWithinNPCViewDistance(x, z, y = 0) {
  if (godMapViewActive && thirdPersonTestMode) return false;
  const viewPosition = thirdPersonTestMode ? camera.position : player.position;
  const distanceX = x - viewPosition.x;
  const distanceZ = z - viewPosition.z;
  const distanceY = y - viewPosition.y;
  const distanceSquared =
    distanceX * distanceX +
    distanceY * distanceY +
    distanceZ * distanceZ;
  if (distanceSquared <= npcViewDistance * npcViewDistance) return true;
  return (
    distanceSquared <= illuminatedVisibilityRange * illuminatedVisibilityRange &&
    isPositionIlluminated(x, z, y)
  );
}

function updateNPCVisibility() {
  let activationBudget = 24;
  for (const npc of npcCrowd) {
    const shouldRender = !isExpiredNPCCorpse(npc) && (Boolean(npc.debugTestBot) ||
      isPositionWithinNPCViewDistance(
        npc.x,
        npc.z,
        npc.groundY + npc.scale,
      ));
    if (
      shouldRender &&
      !npc.renderActive &&
      activationBudget <= 0
    ) {
      continue;
    }
    if (
      shouldRender &&
      npc.offscreenWakePending
    ) {
      continue;
    }
    if (npc.renderActive === shouldRender) continue;
    if (shouldRender) activationBudget -= 1;
    if (!shouldRender) {
      npc.renderActive = false;
      if (npc.playerRecruited) npc.playerRecruitmentMapPath = null;
      clearSoldierTorchLight(npc);
      npc.moving = false;
      npc.movementState = "idle";
      npc.brainDelta = 0;
      if (npc.navPathPending) {
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
      }
      const pathLine = npcPathLines.get(npc.index);
      if (pathLine) pathLine.visible = false;
      clearNPCVisualInstances(npc);
      if (!isExpiredNPCCorpse(npc)) registerOffscreenNPCSimulation(npc);
    } else {
      npc.offscreenWakePending = Boolean(npcOffscreenWorker);
      if (npcOffscreenWorker) {
        npcOffscreenWorker.postMessage({
          type: "wake",
          index: npc.index,
          generation: npc.generation ?? 0,
        });
      } else {
        npc.renderActive = true;
        npc.offscreenWakePending = false;
      }
    }
  }
  updateVegetationVisibility();
}

function updateVegetationVisibility() {
  const distance = npcViewDistance;
  for (const tree of treeGroups) {
    const distanceX = tree.position.x - player.position.x;
    const distanceZ = tree.position.z - player.position.z;
    const visibleDistance = distance + (tree.userData.visibilityRadius ?? 0);
    tree.visible =
      distanceX * distanceX + distanceZ * distanceZ <=
      visibleDistance * visibleDistance;
  }
  grassViewUniforms.position.value.set(
    player.position.x,
    player.position.y,
    player.position.z,
  );
  grassViewUniforms.distance.value = distance;
}

function spawnFactionNPC(role, x, z, options = {}) {
  const unlimitedSpawn = Boolean(options.unlimited || thirdPersonTestMode);
  if (unlimitedSpawn || options.ensureCapacity) {
    ensureNPCSpawnCapacity(0, role);
  }
  const isSoldier = role === "soldier";
  const isBandit = role === "bandit";
  const isCivilian = role === "civilian";
  const faction = options.faction ?? (isSoldier ? "lord" : isBandit ? "bandit" : "civilian");
  const castleAttacker = options.defender === true
    ? false
    : Boolean(options.targetCastleId) || faction !== castleOwner;
  const spawnGroundY = options.groundY ?? getSurfaceHeight(x, z);
  const wallSide =
    Math.abs(x - wallEdge) < 0.01 ? 2 :
    Math.abs(x + wallEdge) < 0.01 ? 3 :
    Math.abs(z - wallEdge) < 0.01 ? 1 :
    Math.abs(z + wallEdge) < 0.01 ? 0 : -1;
  const isWallSoldier = !castleAttacker && wallSide >= 0;
  if (!options.skipSpawnWalkability && !isNPCSpawnPositionWalkable(
    x,
    z,
    isWallSoldier ? wallTopY : spawnGroundY,
    isWallSoldier || spawnGroundY >= wallTopY - 0.1,
    unlimitedSpawn,
  )) {
    return false;
  }
  const wallPatrolRanges = isWallSoldier ? getWallPatrolRanges(wallSide) : [];
  const wallAlong = wallSide < 2 ? x : z;
  const wallPatrolSegmentIndex = wallPatrolRanges.findIndex(
    ([start, end]) => wallAlong >= start - 0.1 && wallAlong <= end + 0.1,
  );
  const gender = role === "civilian" ? (random() < 0.5 ? "female" : "male") : "none";
  const recycledNPC = findReusableNPC(role);
  if (npcCrowd.length >= maxNPCCount && !recycledNPC) {
    return false;
  }

  const index = recycledNPC ? recycledNPC.index : npcCrowd.length;
  const weaponIndex = isCivilian
    ? -1
    : recycledNPC && recycledNPC.weaponIndex >= 0
      ? recycledNPC.weaponIndex
      : findAvailableWeaponIndex(recycledNPC);
  if (!isCivilian && weaponIndex < 0) return false;
  const gateAttackSlot = castleAttacker
    ? findAvailableGateAttackSlot(recycledNPC, options.targetCastleId)
    : -1;
  const weaponType = options.weaponType ?? (
    isCivilian ? -1 : isWallSoldier ? (random() < 0.5 ? 2 : 3) : Math.floor(random() * 4)
  );
  const soldierType = isSoldier
    ? Math.floor(random() * (weaponType >= 2 ? 2 : soldierArmorDefense.length))
    : isBandit
      ? random() < 0.32 ? -1 : Math.floor(random() * 2)
      : -1;
  const maxHealth = getNPCMaxHealth(
    isSoldier ? "soldier" : isBandit ? "bandit" : "civilian",
    soldierType,
  );
  const helmetType = isSoldier || (isBandit && soldierType >= 0) ? soldierType : -1;
  const outfit = isSoldier
    ? new THREE.Color().setHSL(0.28 + random() * 0.2, 0.2 + random() * 0.26, 0.3 + random() * 0.18)
    : role === "bandit"
      ? banditOutfits[Math.floor(random() * banditOutfits.length)]
      : gender === "female"
        ? citizenFemaleOutfits[Math.floor(random() * citizenFemaleOutfits.length)]
        : new THREE.Color().setHSL(0.28 + random() * 0.2, 0.2 + random() * 0.26, 0.3 + random() * 0.18);
  const skin = skinTones[Math.floor(random() * skinTones.length)];
  const hair = citizenHairColors[Math.floor(random() * citizenHairColors.length)];
  const carriesShield =
    isSoldier && weaponType === 0
      ? true
      : isBandit && weaponType === 0
        ? random() < 0.5
        : false;
  const npcValues = {
    index,
    x,
    z,
    testSpawnAnchor:
      options.testSpawnAnchor && isSoldier
        ? { x, z, groundY: spawnGroundY }
        : null,
    testSpawnExterior: Boolean(options.testSpawnExterior),
    manualSpawnKind: options.manualSpawnKind ?? null,
    playerRecruited: Boolean(options.playerRecruited),
    playerRecruitmentMapPath: null,
    pendingRecruitTeleport: null,
    motionSampleX: x,
    motionSampleZ: z,
    motionVelocityX: 0,
    motionVelocityZ: 0,
    groundY: isWallSoldier ? wallTopY : spawnGroundY,
    heading: isWallSoldier
      ? getWallGuardHeading(wallSide)
      : isSoldier ? random() * Math.PI * 2 : Math.PI,
    speed: isSoldier || isCivilian ? 0.55 + random() * 0.65 : 0.9 + random() * 0.25,
    movementState: "idle",
    scale: 0.86 + random() * 0.2,
    phase: random() * Math.PI * 2,
    turnTimer: random() * 3,
    role,
    profession: "citizen",
    ...(isCivilian ? {
      refugeCastleId: options.refugeCastleId ?? null,
      refugeState: null,
      refugeSafeTimer: 0,
      fleeTargetIndex: -1,
      villageCommuteEnabled: true,
      villageWorkPointIndex: options.villageWorkPointIndex ?? index % villageWorkPoints.length,
      cityWanderRemaining: 12 + random() * 6,
      villageWanderRemaining: options.aiState === "village-wander" ? 12 + random() * 12 : 0,
    } : {}),
    gender,
    soldierType,
    helmetType,
    weaponType,
    primaryWeaponType: weaponType,
    carriesShield,
    weaponIndex,
    gateAttackSlot,
    faction,
    armyFactionLabel: options.armyFactionLabel ??
      (
        options.homeCastleId
          ? getOutlyingFactionArmyLabel(faction)
          : getNPCFactionArmyLabel(faction)
      ),
    homeCastleId: options.homeCastleId ?? null,
    targetCastleId:
      options.targetCastleId ??
      (castleAttacker ? "central" : null),
    garrisonLevel: options.garrisonLevel ?? null,
    garrisonSpawnIndex: options.garrisonSpawnIndex ?? -1,
    garrisonRouteIndex: options.garrisonSpawnIndex ?? -1,
    garrisonRouteVersion: 0,
    garrisonTargetPause: 0,
    occupationGarrison: options.occupationGarrison ?? (
      !castleAttacker && faction === "bandit"
    ),
    enteredCity: options.enteredCity ?? !castleAttacker,
    targetIndex: -1,
    nearestCombatScanTimer: 0,
    nearestCombatTargetIndex: -1,
    factionExpedition: false,
    factionDeparted: false,
    sourceCastleId: null,
    factionAttackReadyAt: 0,
    expeditionSourceBypassComplete: false,
    centralPostCombatPending: false,
    centralPostCombatOrder: false,
    playerCombatResumeAiState: null,
    playerCombatResumeGoalX: 0,
    playerCombatResumeGoalZ: 0,
    playerCombatSightTimer: 0,
    playerCombatHasLineOfSight: false,
    playerCombatOtherCloser: false,
    goalX: options.goalX ?? (
      castleAttacker ? getGateAttackSlotX(gateAttackSlot) : x
    ),
    goalZ: options.goalZ ?? (
      castleAttacker ? -wallEdge + 8 + random() * 16 : z
    ),
    navPath: [],
    navTargetX: x,
    navTargetZ: z,
    navRetryTimer: 0,
    navBlockedTimer: 0,
    maxHealth,
    health: maxHealth,
    healthBarTimer: 0,
    hunger: 100,
    defense: getNPCDefenseBonus(soldierType, carriesShield),
    alive: true,
    fallProgress: 0,
    corpseTimer: 0,
    gateAttackCooldown: 2.5 + random() * 2,
    gateRockCooldown: 0.8 + random() * 1.6,
    aiState: options.aiState || (isCivilian ? "wander" : castleAttacker ? "approach" : "guard"),
    aiDecisionTimer: random() * 0.4,
    attackCooldown: 0.5 + random(),
    attackTimer: 0,
    guardTimer: 0,
    crossbowBoltHidden: false,
    pendingSidearm: false,
    swordAttackStyle: "thrust",
    attackTargetIndex: -1,
    attackResolved: false,
    gatePullTimer: 0,
    thinkTimer: random() * 5,
    thoughtTimer: 0,
    thought: "",
    thoughtDisplayed: false,
    thoughtNextDisplayAt: 0,
    personality: random(),
    routine: Math.floor(random() * 4),
    planCount: 0,
    taskPhase: "travel",
    taskTimer: 0,
    taskTargetIndex: -1,
    fireSeatIndex: -1,
    previousDutyState: "guard",
    fireSeatCooldown: random() * 30,
    chefCookingCooldown: 0,
    patrolPointIndex: isSoldier ? -1 : 0,
    patrolPause: 0,
    patrolThought: "",
    patrolSquadId: -1,
    patrolFormationIndex: -1,
    patrolCooldownTimer: 8 + random() * 18,
    wallSide,
    wallPatrolDirection: random() < 0.5 ? -1 : 1,
    wallPatrolSegmentIndex,
    rangedDrawTimer: 0,
    rangedAimStallTimer: 0,
    rangedAimStallTargetIndex: -1,
    rangedAdvanceTimer: 0,
    rangedAdvanceTargetIndex: -1,
    rangedFiringTargetIndex: -1,
    rangedFiringActive: false,
    rangedFiringX: 0,
    rangedFiringZ: 0,
    rangedFiringElapsed: 0,
    rangedLeadTarget: false,
    rangedAimAngle: 0,
    torchDrawTimer: 0,
    renderActive: options.renderActive ?? true,
    offscreenCorpseRemovalSent: false,
  };

  if (recycledNPC) {
    const generation = (recycledNPC.generation ?? 0) + 1;
    npcRetiredIndexScratch.clear();
    npcRetiredIndexScratch.add(index);
    for (const other of npcCrowd) clearRetiredNPCTargets(other, npcRetiredIndexScratch);
    npcRetiredIndexScratch.clear();
    for (const seat of fireSeatPoints) {
      if (seat.occupiedBy === index) seat.occupiedBy = -1;
    }
    if (gateCloserIndex === index) gateCloserIndex = -1;
    if (crosshairNPCIndex === index) crosshairNPCIndex = -1;
    if (artisanRepairIndex === index) {
      artisanRepairIndex = -1;
      gateRepairProgress = 0;
      banditRaidCleared = false;
    }
    npcCollisionGrid.remove(recycledNPC, recycledNPC.x, recycledNPC.z);
    for (const group of [artisanNPCs, chefNPCs]) {
      const oldGroupIndex = group.indexOf(recycledNPC);
      if (oldGroupIndex >= 0) group.splice(oldGroupIndex, 1);
    }
    for (const key of Object.keys(recycledNPC)) {
      if (Object.prototype.hasOwnProperty.call(npcValues, key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(recycledNPC, key);
      if (descriptor?.get) recycledNPC[key] = 0;
      else delete recycledNPC[key];
    }
    npcValues.generation = generation;
  } else {
    npcValues.generation = 0;
  }
  const npc = recycledNPC || npcValues;
  npcTypedState.attach(npc, index);
  clearNPCArmorInstances(index);
  if (recycledNPC && recycledNPC.role !== role) {
    for (const group of [soldierNPCs, banditNPCs, citizenNPCs]) {
      const oldGroupIndex = group.indexOf(recycledNPC);
      if (oldGroupIndex >= 0) group.splice(oldGroupIndex, 1);
    }
  }
  Object.assign(npc, npcValues);
  if (recycledNPC) {
    npcOffscreenWorker?.postMessage({ type: "activate-slot", index, generation: npc.generation });
    addNPCToCollisionGrid(npc);
    refreshCombatantCaches();
  }
  npc.rangedLineOfSightCache?.clear();
  tintNPCHelmet(npc);
  if (npc.weaponType >= 0) {
    setNPCFactionPennantColor(
      npcFactionPennant.flag,
      npc.index,
      getNPCFaction(npc),
      selectedCastleBannerPattern,
    );
  }
  if (!recycledNPC) npcCrowd.push(npc);
  const roleGroup = isSoldier ? soldierNPCs : isBandit ? banditNPCs : citizenNPCs;
  if (!roleGroup.includes(npc)) roleGroup.push(npc);
  if (isCivilian && !recycledNPC) addNPCToCollisionGrid(npc);
  if (isBandit && !options.banditCamp) cancelPendingGateOpening();
  npcBodies.setColorAt(index, outfit);
  npcNecks.setColorAt(index, skin);
  npcHeads.setColorAt(index, skin);
  npcNoses.setColorAt(index, skin);
  npcCitizenHairCaps.setColorAt(index, hair);
  npcCitizenLongHair.setColorAt(index, hair);
  npcCitizenBangs.setColorAt(index, hair);
  npcCitizenBeards.setColorAt(index, hair.clone().multiplyScalar(0.72));
  npcCitizenSkirts.setColorAt(index, outfit);
  for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
    const pairIndex = index * 2 + sideIndex;
    npcArms.setColorAt(pairIndex, outfit);
    npcLegs.setColorAt(pairIndex, outfit.clone().multiplyScalar(0.72));
    npcHands.setColorAt(pairIndex, skin);
    npcCitizenHairSides.setColorAt(pairIndex, hair);
  }
  for (const instances of [
    npcBodies,
    npcNecks,
    npcHeads,
    npcNoses,
    npcArms,
    npcLegs,
    npcHands,
    npcCitizenHairCaps,
    npcCitizenLongHair,
    npcCitizenBangs,
    npcCitizenHairSides,
    npcCitizenBeards,
    npcCitizenSkirts,
  ]) {
    instances.instanceColor.needsUpdate = true;
  }

  if (options.lightweightSpawn) {
    updateNPCPopulationLabels();
    return npc;
  }

  for (let projectileIndex = 0; projectileIndex < arrowProjectileSlots.length; projectileIndex += 1) {
    const projectile = arrowProjectileSlots[projectileIndex];
    if (projectile.active && (projectile.shooterIndex === index || projectile.targetIndex === index)) {
      projectile.active = false;
      arrowProjectileShafts.setMatrixAt(projectileIndex, hiddenInstanceMatrix);
      arrowProjectileTips.setMatrixAt(projectileIndex, hiddenInstanceMatrix);
      arrowProjectileGlows.setMatrixAt(projectileIndex, hiddenInstanceMatrix);
    }
  }
  for (let rockIndex = 0; rockIndex < gateRockSlots.length; rockIndex += 1) {
    const rock = gateRockSlots[rockIndex];
    if (
      rock.active &&
      (rock.shooterIndex === index || rock.targetIndex === index)
    ) {
      rock.active = false;
      gateRocks.setMatrixAt(rockIndex, hiddenInstanceMatrix);
    }
  }

  updateNPCPopulationLabels();
  return npc;
}

function spawnOutlyingGarrisonUnit(castle, plan, spawnIndex) {
  const spawnPoint = plan.spawnPoints[spawnIndex];
  const npc = spawnFactionNPC(
    getFactionRole(castle.faction),
    spawnPoint.x,
    spawnPoint.z,
    {
      faction: castle.faction,
      armyFactionLabel: getOutlyingFactionArmyLabel(castle.faction),
      defender: true,
      homeCastleId: castle.id,
      garrisonLevel: spawnPoint.level,
      garrisonSpawnIndex: spawnIndex,
      occupationGarrison: true,
      weaponType: spawnPoint.weaponType,
      groundY:
        spawnPoint.level === "wall"
          ? castle.wallWalkHeight
          : castle.groundY + castle.foundationHeight,
      aiState:
        spawnPoint.guardGate
          ? "outlying-gate-guard"
          : `outlying-${spawnPoint.level}-patrol`,
      skipSpawnWalkability: true,
      testSpawnExterior: true,
      unlimited: true,
    },
  );
  if (!npc) return null;
  npc.garrisonGuardPoint = false;
  npc.garrisonRouteIndex = spawnPoint.routeIndex ?? (
    spawnIndex % (
      spawnPoint.level === "wall"
        ? plan.wallRoute.length
        : plan.groundPoints.length
    )
  );
  npc.enteredCity = true;
  npc.moving = false;
  npc.movementState = "idle";
  return npc;
}

function spawnInitialOutlyingGarrisons() {
  for (const castle of outlyingCastles) {
    const plan = outlyingGarrisonPlans.get(castle.id);
    for (let spawnIndex = 0; spawnIndex < OUTLYING_GARRISON_TOTAL; spawnIndex += 1) {
      const npc = spawnOutlyingGarrisonUnit(castle, plan, spawnIndex);
      if (!npc) {
        throw new Error(
          `Unable to create ${castle.id} garrison unit ${spawnIndex}.`,
        );
      }
    }
  }
}

function spawnTestNPC(role, options = {}) {
  const spawnPoint = findCrosshairSpawnPoint();
  if (!spawnPoint) {
    showToast("請將準心對準前方可站立的地面。");
    return false;
  }
  const wallSurfaceSupport = (wallThickness + 2 * fortificationScale) / 2;
  const onWall = Math.abs(spawnPoint.y - wallTopY) <= 0.15;
  const x = onWall && Math.abs(Math.abs(spawnPoint.z) - wallEdge) <= wallSurfaceSupport
    ? spawnPoint.x
    : onWall && Math.abs(Math.abs(spawnPoint.x) - wallEdge) <= wallSurfaceSupport
      ? Math.sign(spawnPoint.x || 1) * wallEdge
      : spawnPoint.x;
  const z = onWall && Math.abs(Math.abs(spawnPoint.x) - wallEdge) <= wallSurfaceSupport
    ? spawnPoint.z
    : onWall && Math.abs(Math.abs(spawnPoint.z) - wallEdge) <= wallSurfaceSupport
      ? Math.sign(spawnPoint.z || 1) * wallEdge
      : spawnPoint.z;
  const faction =
    options.faction ?? (role === "soldier" ? "lord" : "bandit");
  const targetCastle = getNearestAttackCastle(
    x,
    z,
    options.faction ?? null,
  );
  const outlyingManualSpawn = getNearestAttackCastle(x, z).id !== "central";
  const targetsCastle =
    Boolean(targetCastle) &&
    targetCastle.faction !== faction;
  const spawned = spawnFactionNPC(role, x, z, {
    unlimited: true,
    validateSpawnCapacity: outlyingManualSpawn,
    manualSpawnKind: outlyingManualSpawn
      ? options.expedition ? "frostwolf" : role
      : null,
    groundY: spawnPoint.y,
    skipSpawnWalkability: true,
    aiState: targetsCastle ? "approach" : "guard",
    goalX: x,
    goalZ: z,
    testSpawnExterior: true,
    faction,
    targetCastleId: targetsCastle ? targetCastle.id : null,
  });
  if (!spawned) {
    showToast(
      outlyingManualSpawn
        ? "無法生成 NPC：容量或武器欄位不足。"
        : "目前位置無法生成 NPC，請對準其他可站立地面。",
    );
    return false;
  }
  if (options.expedition) {
    const sourceCastle = getFactionCastles().find(
      (castle) => castle.faction === faction,
    );
    spawned.factionExpedition = true;
    spawned.sourceCastleId = sourceCastle?.id ?? null;
    spawned.factionDeparted = true;
    spawned.factionAttackReadyAt = elapsed;
    spawned.expeditionSourceBypassComplete = true;
    spawned.combatMode = "attack-castle";
  }

  showToast(
    targetsCastle
      ? `測試模式：已生成${options.armyLabel ?? (
          faction === "lord" ? "領主派" : "強盜派"
        )}${options.expedition ? "遠征軍" : "進攻方"}，目標為「${targetCastle.name}」。`
      : `測試模式：已生成${faction === "lord" ? "領主派" : "強盜派"}守備 NPC。`,
  );
  return true;
}

function getNearestAttackCastle(x, z, excludedFaction = null) {
  const centralCastle = {
    id: "central",
    name: "北境中央城塞",
    faction: castleOwner,
    x: 0,
    z: gateFaceZ - 3.5,
  };
  const candidates = [centralCastle, ...outlyingCastles].filter(
    (castle) =>
      !excludedFaction ||
      castle.faction !== excludedFaction,
  );
  return candidates.sort((left, right) => {
    const leftDistance = Math.hypot(left.x - x, left.z - z);
    const rightDistance = Math.hypot(right.x - x, right.z - z);
    return leftDistance - rightDistance;
  })[0] ?? centralCastle;
}

function findCrosshairSpawnPoint() {
  camera.updateMatrixWorld(true);
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  if (direction.y >= -0.015) return null;

  const origin = camera.getWorldPosition(new THREE.Vector3());
  const candidates = [];
  const terrainRaycaster = new THREE.Raycaster(
    origin,
    direction,
    0.8,
    120,
  );
  const terrainHit = terrainRaycaster.intersectObject(ground, false)[0];
  if (terrainHit) {
    candidates.push({
      x: terrainHit.point.x,
      z: terrainHit.point.z,
      y: getTerrainHeight(terrainHit.point.x, terrainHit.point.z),
    });
  }
  const step = 0.35;
  let previousY = origin.y;
  for (let distance = step; distance <= 120; distance += step) {
    const x = origin.x + direction.x * distance;
    const y = origin.y + direction.y * distance;
    const z = origin.z + direction.z * distance;
    const floorY = getPlayerSurfaceHeight(x, z, previousY);
    const terrainY = getTerrainHeight(x, z);
    const stairY = getStairSurfaceHeight(x, z);
    const structureFloorY =
      stairY !== null
        ? stairY
        : floorY;
    const floorCandidates = [
      terrainY,
      structureFloorY,
    ];
    let surfaceY = -Infinity;
    for (const candidateY of floorCandidates) {
      if (candidateY > surfaceY) surfaceY = candidateY;
    }
    if (
      previousY > floorY &&
      y <= surfaceY
    ) {
      candidates.push({ x, z, y: surfaceY });
    }
    previousY = y;
  }
  if (candidates.length === 0) return null;

  const point = candidates[0];
  const npcRadius = npcCollisionRadius * 1.06;
  if (
    hitsCityWall(point.x, point.z, point.y, npcCollisionHeight, npcRadius) ||
    hitsTower(point.x, point.z, point.y, npcCollisionHeight, npcRadius) ||
    hitsWallCrenels(point.x, point.z, point.y, npcCollisionHeight, npcRadius) ||
    hitsStairRailings(point.x, point.z, point.y, npcCollisionHeight, npcRadius) ||
    hitsCollisionBoxes(
      getNearbyStructureCollisionBoxes(point.x, point.z),
      point.x,
      point.z,
      point.y,
      npcCollisionHeight,
      npcRadius,
    )
  ) {
    return null;
  }
  return point;
}

function isCentralGarrisonInCombat() {
  return isGarrisonInCombat(
    npcCrowd.filter(
      (npc) =>
        !npc.homeCastleId &&
        !npc.targetCastleId &&
        isCastleDefender(npc),
    ),
  );
}

function isOutlyingGarrisonInCombat(castleId) {
  return isGarrisonInCombat(
    npcCrowd.filter(
      (npc) =>
        npc.homeCastleId === castleId &&
        npc.alive,
    ),
  );
}

function updateFactionSpawning(delta) {
  requestGateOpening();
  const defenderFaction = castleOwner;
  const defenderPolicy = getFactionSpawningPolicy(defenderFaction);
  const defenderRole = getFactionRole(defenderFaction);

  soldierSpawnTimer -= delta;
  if (soldierSpawnTimer <= 0) {
    if (isCentralGarrisonInCombat()) {
      soldierSpawnTimer = 0;
      return;
    }
    soldierSpawnTimer = getNextSoldierSpawnDelay();
    const defenders = npcCrowd.filter(
      (npc) =>
        npc.alive &&
        getNPCFaction(npc) === defenderFaction &&
        isCastleDefender(npc),
    );
    const targetDefenderCount =
      defenderPolicy.meleeLimit +
      defenderPolicy.rangedLimit;
    if (defenders.length >= targetDefenderCount) return;
    const wallDefenders = defenders.filter((npc) => isOnWall(npc));
    const groundDefenders = defenders.filter((npc) => !isOnWall(npc));
    const wallRangedCount = wallDefenders.filter(
      (npc) => npc.primaryWeaponType >= 2,
    ).length;
    const groundMeleeCount = groundDefenders.filter(
      (npc) => npc.primaryWeaponType < 2,
    ).length;
    const spawnOnWall =
      wallRangedCount < Math.min(
        defenderPolicy.rangedLimit,
        wallPatrolSoldierCount,
      );
    const spawnOnGround =
      groundMeleeCount < defenderPolicy.meleeLimit;
    if (!spawnOnWall && !spawnOnGround) return;
    const selectedWallSpawn =
      spawnOnWall && (
        !spawnOnGround ||
        random() < 0.5
      );
    const weaponType = selectedWallSpawn
      ? 2 + Math.floor(random() * 2)
      : Math.floor(random() * 2);
    const position = findFactionSpawnPosition(defenderFaction, {
      location: selectedWallSpawn ? "wall" : "ground",
      allowOverlap: thirdPersonTestMode,
    });
    if (position) {
      ensureNPCSpawnCapacity(0, defenderRole);
      if (
        !spawnFactionNPC(
          defenderRole,
          position.x,
          position.z,
          { faction: defenderFaction, weaponType },
        )
      ) {
        const recycledNPC = findReusableNPC(defenderRole);
        const capacityFull =
          (npcCrowd.length >= maxNPCCount && !recycledNPC) ||
          (recycledNPC?.weaponIndex < 0 || !recycledNPC) &&
            findAvailableWeaponIndex(recycledNPC) < 0;
        showToast(
          capacityFull
            ? "生成容量已滿，無法補充城塞守軍。"
            : "守軍生成位置已無法通行，稍後重試。",
        );
      }
    } else {
      showToast("找不到城內安全的守軍生成位置。");
    }
  }
}

const outlyingGarrisonReplenishmentTimers = new Map(
  outlyingCastles.map((castle) => {
    const policy = getFactionSpawningPolicy(castle.faction);
    return [
      castle.id,
      policy.defenderSpawnMinSeconds +
        random() *
          (
            policy.defenderSpawnMaxSeconds -
            policy.defenderSpawnMinSeconds
          ),
    ];
  }),
);
const outlyingGateRockAssignments = new Map();
const castleExpeditionTimers = new Map();
const pendingCastleExpeditionBatches = new Map();
let factionExpeditionInitializationElapsed = 0;
let factionExpeditionUpdateElapsed = 0;
let centralExpeditionOpenElapsed = 0;

function getFactionCastles() {
  return [
    {
      id: "central",
      name: "北境中央城塞",
      faction: castleOwner,
      x: 0,
      z: 0,
    },
    ...outlyingCastles,
  ];
}

function getExpeditionSourceHallPosition(castle, slot) {
  if (castle.id === "central") {
    return { ...getBanditHallTarget({ gateAttackSlot: slot }), groundY: 0 };
  }
  return {
    ...getOutlyingHallAttackPosition(
      castle,
      slot,
      castleAttackColumnCount,
      castleAttackSlotSpacing,
      castleAttackRankSpacing,
    ),
    groundY: castle.groundY + castle.foundationHeight,
  };
}

function getExpeditionSourceExitTarget(sourceCastleId) {
  if (sourceCastleId === "central") {
    return { x: 0, z: gateZ - 10 };
  }
  const castle = outlyingCastlesById.get(sourceCastleId);
  return castle
    ? getOutlyingWorldPosition(
        castle,
        0,
        -castle.wallHalfExtent - 10,
      )
    : null;
}

function isExpeditionSourceGateOpen(sourceCastleId) {
  if (sourceCastleId === "central") {
    return gateDestroyed || gateTargetOpenAmount > 0.5;
  }
  const castle = outlyingCastlesById.get(sourceCastleId);
  return Boolean(
    castle &&
    (
      castle.gateDestroyed ||
      castle.gateTargetOpenAmount > 0.5
    )
  );
}

function isCentralExpeditionGateOpen() {
  return gateDestroyed || (gateTargetOpenAmount > 0.5 && gateOpenAmount >= 0.95);
}

function getExpeditionSourceBypassTarget(npc, target) {
  if (
    !npc.factionDeparted ||
    npc.expeditionSourceBypassComplete ||
    !npc.sourceCastleId ||
    !target
  ) return null;
  const castle = npc.sourceCastleId === "central"
    ? {
        x: 0,
        z: 0,
        wallHalfExtent: wallEdge,
        rotationCosine: 1,
        rotationSine: 0,
      }
    : outlyingCastlesById.get(npc.sourceCastleId);
  if (!castle) return null;
  const localX = (npc.x - castle.x) * castle.rotationCosine -
    (npc.z - castle.z) * castle.rotationSine;
  const localZ = (npc.x - castle.x) * castle.rotationSine +
    (npc.z - castle.z) * castle.rotationCosine;
  const extent = castle.wallHalfExtent + 12;
  if (
    Math.abs(localX) > extent - 0.1 ||
    localZ < -extent + 0.1
  ) {
    return null;
  }
  const targetLocalX = (target.x - castle.x) * castle.rotationCosine -
    (target.z - castle.z) * castle.rotationSine;
  const cornerLocalX = targetLocalX >= 0 ? extent : -extent;
  const cornerLocalZ = -extent;
  return {
    x:
      castle.x +
      cornerLocalX * castle.rotationCosine +
      cornerLocalZ * castle.rotationSine,
    z:
      castle.z +
      -cornerLocalX * castle.rotationSine +
      cornerLocalZ * castle.rotationCosine,
  };
}

const centralGateApproachWaypoint = { x: 0, z: 0 };
const centralGateEntryTarget = { x: 0, z: gateZ + 8 };

function getCentralGateApproachTarget(npc, finalTarget) {
  if (
    npc.targetCastleId !== "central" ||
    npc.enteredCity ||
    !finalTarget
  ) {
    return finalTarget;
  }
  return getCentralGateApproachWaypoint(
    npc.x, npc.z, npc.index, wallEdge, gateLeafWidth + 4,
    finalTarget.x, finalTarget.z, centralGateApproachWaypoint,
  );
}

function findFactionExpeditionSpawnPosition(castle) {
  const floorY = castle.id === "central"
    ? 0
    : castle.groundY + castle.foundationHeight;
  for (let slot = 0; slot < FACTION_EXPEDITION_POLICY.maximumAlive; slot += 1) {
    const position = getExpeditionSourceHallPosition(castle, slot);
    const occupied = npcCrowd.some(
      (npc) =>
        npc.alive &&
        Math.abs(npc.groundY - floorY) <= 0.9 &&
        Math.hypot(npc.x - position.x, npc.z - position.z) < 0.9,
    );
    if (!occupied) return position;
  }
  return null;
}

function spawnFactionExpeditionUnit(faction, selectedRoute = null) {
  const castles = getFactionCastles();
  const factionCount = new Set(
    castles.map((castle) => castle.faction),
  ).size;
  const nonExpeditionAlive =
    npcCrowd.filter(
      (npc) =>
        npc.alive &&
        (
          npc.factionExpedition !== true ||
          npc.occupationGarrison ||
          npc.manualSpawnKind
        ),
    ).length;
  ensureNPCSpawnCapacity(
    nonExpeditionAlive +
      factionCount * FACTION_EXPEDITION_POLICY.maximumAlive,
  );
  if (
    countAliveFactionExpeditions(npcCrowd, faction) >=
    FACTION_EXPEDITION_POLICY.maximumAlive
  ) return false;
  const source = selectedRoute &&
    castles.find((castle) => castle.id === selectedRoute.source.id);
  const target = selectedRoute &&
    castles.find((castle) => castle.id === selectedRoute.target.id);
  if (selectedRoute && (source?.faction !== faction || !isExpeditionSourceGateOpen(source.id))) {
    return false;
  }
  let route =
    source?.faction === faction &&
    target &&
    target.faction !== faction &&
    isExpeditionSourceGateOpen(source.id)
      ? { source, target }
      : chooseFactionExpeditionRoute(
          castles,
          faction,
          random,
          (castle) =>
            (!selectedRoute || castle.id === source.id) &&
            isFactionExpeditionSourceAvailable(castle),
        );
  if (!route) {
    console.warn(`No open source and hostile target for ${faction} expedition; retrying.`);
    return false;
  }
  let position = findFactionExpeditionSpawnPosition(route.source);
  if (!position && !selectedRoute) {
    const blockedSourceId = route.source.id;
    route = chooseFactionExpeditionRoute(
      castles,
      faction,
      random,
      (castle) =>
        castle.id !== blockedSourceId &&
        isFactionExpeditionSourceAvailable(castle) &&
        Boolean(findFactionExpeditionSpawnPosition(castle)),
    );
    if (route) position = findFactionExpeditionSpawnPosition(route.source);
  }
  if (!position) {
    console.warn(`No free expedition spawn position for ${faction}; retrying.`);
    return false;
  }
  const npc = spawnFactionNPC(
    getFactionRole(faction),
    position.x,
    position.z,
    {
      faction,
      armyFactionLabel: getFactionArmyName(faction),
      targetCastleId: route.target.id,
      occupationGarrison: false,
      defender: false,
      groundY: position.groundY,
      aiState: "approach",
      goalX: position.x,
      goalZ: position.z,
      testSpawnExterior: true,
      renderActive: false,
      lightweightSpawn: true,
      skipSpawnWalkability: true,
      unlimited: true,
    },
  );
  if (!npc) {
    console.warn(`Unable to spawn ${faction} expedition NPC; retrying.`);
    return false;
  }
  npc.factionExpedition = true;
  npc.sourceCastleId = route.source.id;
  npc.factionDeparted = false;
  npc.factionAttackReadyAt = Infinity;
  npc.combatMode = "attack-castle";
  const exitTarget = getExpeditionSourceExitTarget(route.source.id);
  npc.goalX = exitTarget.x;
  npc.goalZ = exitTarget.z;
  npc.movementTargetX = exitTarget.x;
  npc.movementTargetZ = exitTarget.z;
  npc.enteredCity = false;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  setNPCThought(
    npc,
    "遠征命令已下，先確認隊形與出口方向。",
    5,
  );
  registerOffscreenNPCSimulation(npc);
  return true;
}

function isFactionExpeditionSourceAvailable(castle) {
  return isExpeditionSourceGateOpen(castle.id);
}

function spawnTestFrostwolfExpedition() {
  return spawnTestNPC("soldier", {
    faction: "frostwolf-clan",
    armyLabel: "霜狼",
    expedition: true,
  });
}

function initializeFactionExpeditions() {
  const castles = getFactionCastles();
  for (const castle of castles) {
    castleExpeditionTimers.set(castle.id, getNextFactionExpeditionDelay(random()));
  }
}

function initializeBanditCampMembers(delta) {
  for (const camp of banditCamps) {
    if (camp.initialRemaining <= 0) continue;
    camp.spawnRetry = Math.max(0, camp.spawnRetry - delta);
    if (camp.spawnRetry > 0) continue;
    if (!npcOffscreenWorker) {
      console.error("Bandit camp NPCs require the offscreen simulation worker.");
      camp.spawnRetry = 10;
      return;
    }
    let npc = null;
    for (let attempt = 0; attempt < 24 && !npc; attempt += 1) {
      const angle = (camp.members.length * 4 + attempt) * Math.PI / 12;
      const radius = attempt < 12 ? 5.2 : 6.4;
      const x = camp.x + Math.cos(angle) * radius;
      const z = camp.z + Math.sin(angle) * radius;
      const groundY = getTerrainHeight(x, z);
      if (!isNPCSpawnPositionWalkable(x, z, groundY, false, false)) continue;
      npc = spawnFactionNPC("bandit", x, z, {
        faction: "bandit",
        defender: true,
        occupationGarrison: false,
        banditCamp: true,
        groundY,
        aiState: "camp-patrol",
        goalX: x,
        goalZ: z,
        renderActive: false,
        lightweightSpawn: true,
        unlimited: true,
      });
    }
    if (!npc) {
      console.error(`Unable to spawn a bandit at camp ${camp.id}; retrying.`);
      camp.spawnRetry = 10;
      return;
    }
    npc.banditCampId = camp.id;
    npc.banditCampMode = "camp";
    npc.campX = camp.x;
    npc.campZ = camp.z;
    let slot = 0;
    while (camp.members.some((member) => member.slot === slot)) slot += 1;
    npc.campSlot = slot;
    npc.campCurrentOrder = null;
    npc.campPendingOrder = null;
    npc.campOrderRevision = camp.orderRevision;
    const campSeat = BANDIT_CAMP_SEATS[npc.campSlot % BANDIT_CAMP_SEATS.length];
    npc.campSeatGroundY = getTerrainHeight(camp.x + campSeat.x, camp.z + campSeat.z);
    npc.campSeatBlend = 0;
    npc.campRandomState = Math.floor(Math.random() * 4294967296);
    npc.campActivity = null;
    npc.campTaskPhase = "travel";
    npc.campTaskTimer = 0;
    npc.campGoalX = npc.x;
    npc.campGoalZ = npc.z;
    npc.enteredCity = false;
    npc.anchorX = camp.x;
    npc.anchorZ = camp.z;
    camp.members.push({ index: npc.index, generation: npc.generation, slot, raiding: false });
    camp.hasSpawnedMembers = true;
    camp.initialRemaining -= 1;
    registerOffscreenNPCSimulation(npc);
    return;
  }
}

function updateBanditCampReplenishment(delta) {
  if (!advanceBanditCampReplenishment(
    banditCampReplenishment, delta, banditCamps.length, Math.random,
  )) return;
  if (!npcOffscreenWorker) {
    if (!banditCampWorkerMissingReported) {
      console.error("Cannot replenish bandit camps without the offscreen NPC worker.");
      banditCampWorkerMissingReported = true;
    }
    return;
  }
  banditCampWorkerMissingReported = false;
  const location = findBanditCampLocation({
    random: Math.random,
    halfExtent: playerLimit - 3,
    viewer: player.position,
    viewDistance: Math.max(npcViewDistance, illuminatedVisibilityRange),
    castles: banditCampCastles,
    villagePoints: villageWorkPoints,
    obstacles: courtyardStructureCollisionBoxes,
    onRoad,
    getTerrainHeight,
    isOccupied: (x, z, radius) => npcCrowd.some((npc) =>
      npc.alive && (npc.x - x) ** 2 + (npc.z - z) ** 2 <= (radius + 2) ** 2
    ),
  }, banditCamps, 4);
  if (!location) {
    banditCampPlacementAttempts += 4;
    if (banditCampPlacementAttempts >= 1000) {
      console.warn("Unable to find a safe bandit camp location after 1000 attempts; continuing the search.");
      banditCampPlacementAttempts = 0;
    }
    return;
  }
  const camp = registerBanditCamp(location);
  banditCamps.push(camp);
  for (const box of camp.collisionBoxes) {
    if (!box.walkableSurface) navMeshObstacleBoxes.push(box);
  }
  cachedLineOfSightBoxes = null;
  npcOffscreenWorker.postMessage({
    type: "add-scene-obstacle",
    boxes: camp.collisionBoxes,
    lineOfSightBoxes: camp.collisionBoxes.filter(blocksRangedLineOfSight),
  });
  rainWeather.invalidateRainOccluders();
  banditCampPlacementAttempts = 0;
  completeBanditCampReplenishment(banditCampReplenishment);
}

function applyBanditCampOrder(npc, order) {
  const changingTarget = npc.targetCastleId !== order.targetCastleId;
  npc.banditCampMode = order.banditCampMode;
  npc.campOrderRevision = order.campOrderRevision;
  npc.targetCastleId = order.targetCastleId;
  npc.factionExpedition = order.factionExpedition;
  npc.factionDeparted = order.factionDeparted;
  npc.sourceCastleId = null;
  npc.factionAttackReadyAt = 0;
  npc.combatMode = order.combatMode;
  npc.gateAttackSlot = order.gateAttackSlot;
  npc.campRaidVillageX = order.campRaidVillageX;
  npc.campRaidVillageZ = order.campRaidVillageZ;
  npc.villageRaidWanderStep = null;
  npc.villageRaidWanderX = null;
  npc.villageRaidWanderZ = null;
  npc.taskPhase = "travel";
  npc.taskTimer = 0;
  npc.campActivity = null;
  npc.campTaskPhase = "travel";
  npc.campTaskTimer = 0;
  npc.stationaryAtGoal = false;
  npc.goalX = order.goalX;
  npc.goalZ = order.goalZ;
  npc.movementTargetX = order.goalX;
  npc.movementTargetZ = order.goalZ;
  if (changingTarget) npc.enteredCity = false;
  if (npc.targetIndex < 0 && npc.attackTargetIndex < 0) npc.aiState = order.aiState;
  npc.centralPostCombatPending = false;
  npc.centralPostCombatOrder = false;
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
}

function issueBanditCampOrder(camp, npc, mode) {
  const target = camp.schedule.target;
  const orderMode = mode === "castle-raid" ? "return" : mode;
  const villageRaid = orderMode === "village-raid";
  if (villageRaid && target?.kind !== "village") {
    throw new Error("Bandit camp village raid requires a village target.");
  }
  const order = {
    campOrderRevision: camp.orderRevision,
    banditCampMode: orderMode,
    targetCastleId: null,
    factionExpedition: false,
    factionDeparted: false,
    sourceCastleId: null,
    factionAttackReadyAt: 0,
    combatMode: null,
    gateAttackSlot: -1,
    goalX: villageRaid ? target.x : camp.x,
    goalZ: villageRaid ? target.z : camp.z,
    campRaidVillageX: villageRaid ? target.x : null,
    campRaidVillageZ: villageRaid ? target.z : null,
    expeditionSourceBypassComplete: false,
    enteredCity: false,
    occupationGarrison: false,
    aiState: villageRaid ? "village-raid" :
      orderMode === "return" ? "camp-return" : "camp-patrol",
  };
  npc.campCurrentOrder = order;
  order.castleTarget = null;
  if (npc.offscreenWakePending) {
    npc.campPendingOrder = order;
    npcOffscreenWorker?.postMessage({
      type: "bandit-camp-order",
      index: npc.index,
      generation: npc.generation ?? 0,
      order,
    });
    return;
  }
  applyBanditCampOrder(npc, order);
  if (!npc.renderActive && npcOffscreenWorker) {
    npcOffscreenWorker.postMessage({
      type: "bandit-camp-order",
      index: npc.index,
      generation: npc.generation ?? 0,
      order,
    });
  }
}

function chooseBanditCampRaidTarget() {
  let z = 0;
  for (const point of villageWorkPoints) z += point.z;
  return { kind: "village", id: "village", x: 0, z: z / villageWorkPoints.length };
}

function updateBanditCampSchedules(delta) {
  for (let campIndex = banditCamps.length - 1; campIndex >= 0; campIndex -= 1) {
    const camp = banditCamps[campIndex];
    let livingRaiders = 0;
    let allRaidersReturned = true;
    for (let index = camp.members.length - 1; index >= 0; index -= 1) {
      const member = camp.members[index];
      const npc = npcCrowd[member.index];
      if (!npc?.alive || npc.generation !== member.generation || npc.banditCampId !== camp.id) {
        camp.members.splice(index, 1);
        continue;
      }
      if (!member.raiding) continue;
      livingRaiders += 1;
      if (Math.hypot(npc.x - camp.x, npc.z - camp.z) > 14) allRaidersReturned = false;
    }
    if (camp.hasSpawnedMembers && camp.members.length === 0) {
      camp.initialRemaining = 0;
      camp.schedule.phase = "camp";
      camp.schedule.target = null;
      if (camp.bounds.distanceToPoint(player.position) > npcViewDistance) {
        const id = `bandit-camp-${camp.id}`;
        const registration = sceneObjectRegistry.unregisterSceneObject(id);
        for (const box of registration.collisionBoxes) {
          const index = navMeshObstacleBoxes.indexOf(box);
          if (index !== -1) navMeshObstacleBoxes.splice(index, 1);
        }
        cachedLineOfSightBoxes = null;
        npcOffscreenWorker?.postMessage({ type: "remove-scene-obstacle", id });
        rainWeather.invalidateRainOccluders();
        disposeBanditCamp(camp.root);
        banditCamps.splice(campIndex, 1);
      }
      continue;
    }
    const events = advanceBanditCampSchedule(camp.schedule, delta, {
      livingMembers: camp.members.length,
      initialMembersSpawned: camp.initialRemaining <= 0,
      livingRaiders,
      allRaidersReturned,
    }, random, chooseBanditCampRaidTarget);
    if ((events & BANDIT_CAMP_EVENT.REINFORCEMENT_DUE) &&
        camp.members.length + camp.initialRemaining < camp.schedule.desiredMembers) {
      camp.initialRemaining += 1;
    }
    if (!(events & (BANDIT_CAMP_EVENT.RAID_STARTED | BANDIT_CAMP_EVENT.RAID_ENDED |
        BANDIT_CAMP_EVENT.RETURN_COMPLETED))) continue;
    camp.orderRevision += 1;
    for (const member of camp.members) {
      if (events & BANDIT_CAMP_EVENT.RAID_STARTED) member.raiding = true;
      if (!member.raiding) continue;
      const npc = npcCrowd[member.index];
      const mode = events & BANDIT_CAMP_EVENT.RAID_STARTED
        ? "village-raid"
        : events & BANDIT_CAMP_EVENT.RAID_ENDED ? "return" : "camp";
      issueBanditCampOrder(camp, npc, mode);
      if (mode === "camp") member.raiding = false;
    }
  }
}

function processFactionExpeditionInitialization(delta) {
  if (!gameStarted || pendingCastleExpeditionBatches.size === 0) return;
  factionExpeditionInitializationElapsed += delta;
  if (factionExpeditionInitializationElapsed < 0.25) return;
  factionExpeditionInitializationElapsed = 0;
  let castleId;
  let batch;
  for (const [candidateId, candidate] of pendingCastleExpeditionBatches) {
    if (candidateId === "central" && !isCentralExpeditionGateOpen()) continue;
    castleId = candidateId;
    batch = candidate;
    break;
  }
  if (!batch) return;
  if (!spawnFactionExpeditionUnit(batch.faction, batch.route)) {
    pendingCastleExpeditionBatches.delete(castleId);
    castleExpeditionTimers.set(
      castleId,
      getNextFactionExpeditionDelay(random()),
    );
    factionExpeditionInitializationElapsed = 0;
    return;
  }
  if (batch.remaining <= 1) {
    pendingCastleExpeditionBatches.delete(castleId);
  } else {
    pendingCastleExpeditionBatches.set(castleId, {
      ...batch,
      remaining: batch.remaining - 1,
    });
  }
}

function updateFactionExpeditions(delta, centralOpenDelta = delta, centralGateOpen = true) {
  const castles = getFactionCastles();
  for (const castle of castles) {
    if (pendingCastleExpeditionBatches.has(castle.id)) continue;
    if (castle.id === "central" && centralOpenDelta <= 0) continue;
    const remaining =
      (castleExpeditionTimers.get(castle.id) ??
        getNextFactionExpeditionDelay(random())) -
      (castle.id === "central" ? centralOpenDelta : delta);
    if (remaining > 0) {
      castleExpeditionTimers.set(castle.id, remaining);
      continue;
    }
    if (castle.id === "central" && !centralGateOpen) {
      castleExpeditionTimers.set(castle.id, 0);
      continue;
    }
    if (
      countAliveFactionExpeditions(npcCrowd, castle.faction) >=
        FACTION_EXPEDITION_POLICY.maximumAlive
    ) {
      castleExpeditionTimers.set(castle.id, 0);
      continue;
    }
    const route = chooseFactionExpeditionRoute(
      castles,
      castle.faction,
      random,
      (source) =>
        source.id === castle.id &&
        isFactionExpeditionSourceAvailable(source),
    );
    if (route) {
      pendingCastleExpeditionBatches.set(castle.id, {
        faction: castle.faction,
        remaining: getInitialFactionExpeditionCount(random()),
        route,
      });
    } else {
      console.warn(`No open source and hostile target for ${castle.id} expedition; retrying.`);
    }
    castleExpeditionTimers.set(
      castle.id,
      route ? getNextFactionExpeditionDelay(random()) : 30,
    );
  }
}

function updateOutlyingGarrisonReinforcements(delta) {
  for (const castle of outlyingCastles) {
    let timer = outlyingGarrisonReplenishmentTimers.get(castle.id) - delta;
    if (timer > 0) {
      outlyingGarrisonReplenishmentTimers.set(castle.id, timer);
      continue;
    }
    if (isOutlyingGarrisonInCombat(castle.id)) {
      outlyingGarrisonReplenishmentTimers.set(castle.id, 0);
      continue;
    }

    const policy = getFactionSpawningPolicy(castle.faction);
    outlyingGarrisonReplenishmentTimers.set(
      castle.id,
      policy.defenderSpawnMinSeconds +
        random() *
          (
            policy.defenderSpawnMaxSeconds -
            policy.defenderSpawnMinSeconds
          ),
    );
    const garrison = npcCrowd.filter(
      (npc) =>
        npc.homeCastleId === castle.id &&
        npc.alive,
    );
    const plan = outlyingGarrisonPlans.get(castle.id);
    if (!plan) continue;
    const missingSpawnIndex = pickMissingOutlyingGarrisonSpawnIndex(
      garrison,
      plan,
      random(),
    );
    if (missingSpawnIndex !== null) {
      spawnOutlyingGarrisonUnit(castle, plan, missingSpawnIndex);
    }
  }
}

function updateOutlyingGateRockAssignments() {
  outlyingGateRockAssignments.clear();
  for (const castle of outlyingCastles) {
    const attackers = getOutlyingGateAttackers(
      castle,
      npcCrowd,
      playerCombatant,
    );
    if (attackers.length === 0) continue;
    const defenders = getOutlyingRockDefenders(
      castle,
      npcCrowd,
      gateRockDefenderLimit,
    );
    defenders.forEach((defender, rank) => {
      outlyingGateRockAssignments.set(
        defender.index,
        {
          castle,
          target: attackers[rank % attackers.length],
          rank,
        },
      );
    });
  }
}

function getOffscreenRecruitRockAssignment(npc) {
  const assignment = outlyingGateRockAssignments.get(npc.index);
  if (
    !assignment ||
    (
      !assignment.target.playerRecruited &&
      !(assignment.target.isPlayer && assignment.target.testEnemyMode)
    )
  ) return null;
  return {
    targetIndex: assignment.target.index,
    targetGeneration: assignment.target.generation ?? 0,
    rank: assignment.rank,
  };
}

function getNextBanditSpawnDelay() {
  return (
    banditSpawnMinSeconds +
    random() * (banditSpawnMaxSeconds - banditSpawnMinSeconds)
  );
}

function getNextSoldierSpawnDelay() {
  const policy = getFactionSpawningPolicy(castleOwner);
  return (
    policy.defenderSpawnMinSeconds +
    random() *
      (policy.defenderSpawnMaxSeconds - policy.defenderSpawnMinSeconds)
  );
}

function setSoldierPart(
  instances,
  index,
  x,
  y,
  z,
  rotationX = 0,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1,
  rotationY = 0,
) {
  npcPartTransform.position.set(x, y, z);
  npcPartTransform.rotation.set(rotationX, rotationY, 0);
  npcPartTransform.scale.set(scaleX, scaleY, scaleZ);
  npcPartTransform.updateMatrix();
  npcInstanceMatrix.multiplyMatrices(npcRootTransform.matrix, npcPartTransform.matrix);
  instances.setMatrixAt(index, npcInstanceMatrix);
}

let elapsed = 0;
let rainActive = defaultWeatherType === "rain";
let rainNextStateElapsed = THREE.MathUtils.randFloat(
  rainActive ? weather.rainDurationMinSeconds : weather.rainIntervalMinSeconds,
  rainActive ? weather.rainDurationMaxSeconds : weather.rainIntervalMaxSeconds,
);

function getRandomRainSeconds(minimum, maximum) {
  return THREE.MathUtils.randFloat(minimum, maximum);
}

function updateRainSchedule(delta) {
  if (!gameStarted) return;
  rainNextStateElapsed -= delta;
  if (rainNextStateElapsed > 0) return;

  rainActive = !rainActive;
  rainNextStateElapsed = rainActive
    ? getRandomRainSeconds(
        weather.rainDurationMinSeconds,
        weather.rainDurationMaxSeconds,
      )
    : getRandomRainSeconds(
        weather.rainIntervalMinSeconds,
        weather.rainIntervalMaxSeconds,
      );
}
spawnInitialOutlyingGarrisons();
const castleExteriorAssaultTest = createCastleExteriorAssaultTest({
  scene,
  player,
  getCastles() {
    return [
      {
        id: "central",
        x: 0,
        z: 0,
        wallHalfExtent: wallEdge,
        rotationY: 0,
        rotationCosine: 1,
        rotationSine: 0,
        faction: castleOwner,
      },
      ...outlyingCastles,
    ];
  },
  spawnAttacker(castle, x, z, groundY, options = {}) {
    const faction = options.faction ?? "bandit";
    const npc = spawnFactionNPC(
      getFactionRole(faction),
      x,
      z,
      {
      unlimited: true,
      skipSpawnWalkability: true,
      groundY,
      faction,
      targetCastleId: castle.id,
      aiState: "approach",
      goalX: x,
      goalZ: z,
      weaponType: options.weaponType,
      testSpawnExterior: true,
      },
    );
    if (npc) {
      npc.factionExpedition = true;
      npc.sourceCastleId = "debug-expedition";
      npc.factionDeparted = true;
      npc.factionAttackReadyAt = 0;
      npc.expeditionSourceBypassComplete = true;
      npc.combatMode = "attack-castle";
    }
    return npc;
  },
  getSurfaceHeight: getTerrainHeight,
  getBlockReason(npc) {
    if (
      !Number.isFinite(npc.movementTargetX) ||
      !Number.isFinite(npc.movementTargetZ)
    ) {
      return "missing-target";
    }
    return getNPCNavigationBlockReason(
      npc,
      npc.x,
      npc.z,
      npc.movementTargetX,
      npc.movementTargetZ,
    );
  },
  clearNPC: clearNPCVisualInstances,
  setOffscreen(npc, offscreen) {
    if (offscreen) {
      npc.debugTestBot = false;
      npc.renderActive = false;
      npc.moving = false;
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      registerOffscreenNPCSimulation(npc);
    } else {
      npc.offscreenWakePending = Boolean(npcOffscreenWorker);
      npc.offscreenDebugWakeRequested = true;
      npcOffscreenWorker?.postMessage({
        type: "wake",
        index: npc.index,
        generation: npc.generation ?? 0,
      });
      npc.offscreenWakePending = Boolean(npcOffscreenWorker);
      if (!npcOffscreenWorker) {
        npc.debugTestBot = true;
        npc.renderActive = true;
        npc.offscreenDebugWakeRequested = false;
      }
    }
  },
});
const outlyingGarrisonMovementTest = createOutlyingGarrisonMovementTest({
  scene,
  player,
  getCastle(castleId) {
    return outlyingCastles.find(
      (castle) => castle.id === (castleId ?? outlyingCastles[0].id),
    );
  },
  getGarrison(castleId, level = "ground") {
    return npcCrowd.find(
      (npc) =>
        npc.homeCastleId === castleId &&
        npc.garrisonLevel === level,
    );
  },
  getPlan: (castleId) => outlyingGarrisonPlans.get(castleId),
  getPlayerSurfaceHeight: getPlayerSurfaceHeight,
  hitsObstacle: hitsPlayerObstacle,
});
window.enableOutlyingGarrisonMovementTest = (options = {}) => {
  if (!thirdPersonTestMode) {
    throw new Error("Enable third-person test mode first.");
  }
  return outlyingGarrisonMovementTest.enable(options);
};
window.disableOutlyingGarrisonMovementTest = () => {
  outlyingGarrisonMovementTest.disable();
};
window.getOutlyingGarrisonMovementTestReport = () => {
  return outlyingGarrisonMovementTest.getReport();
};
window.enableCastleExteriorAssaultTest = (options = {}) => {
  if (!thirdPersonTestMode) {
    throw new Error("Enable third-person test mode first.");
  }
  return castleExteriorAssaultTest.enable(options);
};
window.runCentralExteriorAssaultTest = (options = {}) => {
  setThirdPersonTestMode(true);
  return castleExteriorAssaultTest.enable({
    ...options,
    castleId: "central",
    sides: ["rear", "west", "east"],
    unitsPerSide: options.unitsPerSide ?? 4,
  });
};
window.runCentralGateSpikeTest = (count = 27) => {
  setThirdPersonTestMode(true);
  disableCastleExteriorAssaultTest();
  for (const previous of npcCrowd) {
    if (!previous.centralGateSpikeTest) continue;
    previous.alive = false;
    previous.scale = 0;
    previous.moving = false;
    previous.corpseTimer = 0;
    clearNPCVisualInstances(previous);
  }
  const requestedCount = THREE.MathUtils.clamp(
    Math.floor(Number(count)),
    0,
    60,
  );
  gateDestroyed = false;
  gateOpeningPending = false;
  gateTargetOpenAmount = 0;
  gateOpenAmount = 0;
  gateHealth = gateMaxHealth;
  player.position.set(0, 0, gateZ + 8);
  cameraAngle = 0;
  cameraPitch = 0;
  thirdPersonView = false;
  godMapViewActive = false;
  for (let index = 0; index < requestedCount; index += 1) {
    const column = index % 9;
    const rank = Math.floor(index / 9);
    const spawnX = (column - 4) * 1.25;
    const spawnZ = gateFaceZ - 10 - rank * 2.5;
    const npc = spawnFactionNPC("bandit", spawnX, spawnZ, {
      unlimited: true,
      skipSpawnWalkability: true,
      groundY: 0,
      faction: castleOwner === "bandit" ? "lord" : "bandit",
      targetCastleId: "central",
      aiState: "approach",
      defender: false,
    });
    if (!npc) continue;
    npc.gateAttackSlot = index;
    const position = getGateAttackPosition(npc);
    npc.goalX = position.targetX;
    npc.goalZ = position.targetZ;
    npc.anchorX = spawnX;
    npc.anchorZ = spawnZ;
    npc.groundY = 0;
    npc.enteredCity = false;
    npc.renderActive = true;
    npc.centralGateSpikeTest = true;
    npc.gateAttackCooldown = 2.5 + random() * 2;
    npc.aiDecisionTimer = random() * 0.1;
    npc.debugTestBot = false;
    npc.navPath.length = 0;
  }
  updateNPCVisibility();
  resetFrameSpikeReport();
  return requestedCount;
};
function disableCastleExteriorAssaultTest() {
  castleExteriorAssaultTest.disable();
}
window.disableCastleExteriorAssaultTest = () => {
  disableCastleExteriorAssaultTest();
};
window.getCastleExteriorAssaultTestReport = () => {
  return castleExteriorAssaultTest.getReport();
};
window.setCastleExteriorAssaultLowFrequency = (enabled) =>
  castleExteriorAssaultTest.setLowFrequency(enabled);
window.getOffscreenSiegeReport = () => npcCrowd
  .filter((npc) => npc.targetCastleId)
  .map((npc) => ({
    index: npc.index,
    x: npc.x,
    z: npc.z,
    enteredCity: npc.enteredCity,
    attackingClosedGate: Boolean(npc.attackingClosedGate),
    phase: npc.offscreenSiegePhase ?? null,
    targetDistance: npc.offscreenSiegeTargetDistance ?? null,
    goalX: npc.goalX,
    goalZ: npc.goalZ,
    pathLength: npc.navPath.length,
    renderActive: npc.renderActive,
  }));
window.getKnownCastleAttackFactions = (defenderFaction) =>
  getOtherCastleAttackFactions(defenderFaction);
window.getFactionExpeditionReport = () => getFactionCastles().map((castle) => ({
  castleId: castle.id,
  faction: castle.faction,
  alive: countAliveFactionExpeditions(npcCrowd, castle.faction),
  pending:
    pendingCastleExpeditionBatches.get(castle.id)?.remaining ?? 0,
  targetCastleId:
    pendingCastleExpeditionBatches.get(castle.id)
      ?.route?.target?.id ?? null,
  nextSpawnSeconds:
    Math.max(0, castleExpeditionTimers.get(castle.id) ?? 0),
  units: npcCrowd
    .filter(
      (npc) =>
        npc.alive &&
        npc.factionExpedition &&
        getNPCFaction(npc) === castle.faction
    )
    .map((npc) => ({
      index: npc.index,
      x: npc.x,
      z: npc.z,
      aiState: npc.aiState,
      moving: npc.moving,
      goalX: npc.goalX,
      goalZ: npc.goalZ,
      targetIndex: npc.targetIndex,
      combatActive: npc.combatActive,
      attackTimer: npc.attackTimer,
      attackTargetIndex: npc.attackTargetIndex,
      rangedDrawTimer: npc.rangedDrawTimer,
      rangedAimStallTimer: npc.rangedAimStallTimer,
      rangedAimStallTargetIndex: npc.rangedAimStallTargetIndex,
      rangedAdvanceTimer: npc.rangedAdvanceTimer,
      rangedAdvanceTargetIndex: npc.rangedAdvanceTargetIndex,
      attackCooldown: npc.attackCooldown,
      gateGuardX: getGateGuardPosition(npc).x,
      gateGuardZ: getGateGuardPosition(npc).z,
      sourceCastleId: npc.sourceCastleId,
      targetCastleId: npc.targetCastleId,
      combatMode: npc.combatMode,
      departed: Boolean(npc.factionDeparted),
    })),
}));
window.getCentralGateAlertReport = () => ({
  gateAttackAlertTimer,
  gateOpenAmount,
  gateTargetOpenAmount,
  attackers: npcCrowd
    .filter((npc) =>
      npc.alive &&
      isCastleAttacker(npc) &&
      !isDepartingCentralExpedition(npc) &&
      isInCentralGateApproachArea(npc)
    )
    .map((npc) => ({
      index: npc.index,
      faction: getNPCFaction(npc),
      x: npc.x,
      z: npc.z,
    })),
});
window.getOutlyingReinforcementReport = () => outlyingCastles.map((castle) => ({
  castleId: castle.id,
  faction: castle.faction,
  gateHealth: castle.gateHealth,
  gateDestroyed: castle.gateDestroyed,
  gateOpenAmount: castle.gateOpenAmount,
  remainingSeconds:
    outlyingGarrisonReplenishmentTimers.get(castle.id) ?? null,
  aliveGarrison: npcCrowd.filter(
    (npc) => npc.homeCastleId === castle.id && npc.alive
  ).length,
  wallGarrison: npcCrowd.filter(
    (npc) =>
      npc.homeCastleId === castle.id &&
      npc.alive &&
      npc.garrisonLevel === "wall"
  ).length,
  missingSpawnIndices: getMissingOutlyingGarrisonSpawnIndices(
    npcCrowd.filter(
      (npc) => npc.homeCastleId === castle.id && npc.alive
    ),
    outlyingGarrisonPlans.get(castle.id),
  ),
  capacity: OUTLYING_GARRISON_TOTAL,
  groundUnits: npcCrowd
    .filter(
      (npc) =>
        npc.homeCastleId === castle.id &&
        npc.alive &&
        npc.garrisonLevel === "ground"
    )
    .map((npc) => ({
      index: npc.index,
      x: npc.x,
      z: npc.z,
      goalX: npc.goalX,
      goalZ: npc.goalZ,
      routeIndex: npc.garrisonRouteIndex,
      moving: npc.moving,
      pathLength: npc.navPath.length,
    })),
}));
window.getCentralDefenderReport = () => npcCrowd
  .filter(
    (npc) =>
      npc.alive &&
      isCastleDefender(npc) &&
      !npc.homeCastleId &&
      !npc.targetCastleId
  )
  .map((npc) => ({
    index: npc.index,
    x: npc.x,
    z: npc.z,
    goalX: npc.goalX,
    goalZ: npc.goalZ,
    routeIndex: npc.wallSide >= 0
      ? npc.wallPatrolRouteIndex
      : npc.garrisonRouteIndex,
    level: npc.groundY >= wallTopY - 0.1 ? "wall" : "ground",
    moving: npc.moving,
    pathLength: npc.navPath.length,
    aiState: npc.aiState,
  }));
for (let index = 0; index < npcCrowd.length; index += 1) {
  const npc = npcCrowd[index];
  if (!npc.renderActive && !npc.debugTestBot) continue;
  updateNPCInstances(index, npc, 0, 0);
}
for (const instances of npcInstances) {
  instances.instanceMatrix.needsUpdate = true;
  if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
}

const keys = new Set();
const clock = new THREE.Clock();
let gameStarted = false;
let gamePaused = false;
let gameOver = false;
let jumpVelocity = 0;
let playerGrounded = true;
let soldierSpawnTimer = getNextSoldierSpawnDelay();
let banditSpawnTimer = Infinity;
let enemySightingNotificationCooldown = 0;
let cameraAngle = 0;
let cameraPitch = 0;
let thirdPersonView = false;
let playerEnemyMode = false;
let playerTestVulnerable = false;
let thirdPersonTestMode =
  new URLSearchParams(window.location.search).get("testmode") === "1";
document.body.classList.toggle("test-mode", thirdPersonTestMode);
function advancePlayerEnemyTestMode() {
  if (!playerEnemyMode) {
    playerEnemyMode = true;
    return "enemy-invulnerable";
  }
  if (!playerTestVulnerable) {
    playerTestVulnerable = true;
    return "enemy-vulnerable";
  }
  playerEnemyMode = false;
  playerTestVulnerable = false;
  return "neutral";
}
function setThirdPersonTestMode(enabled) {
  thirdPersonTestMode = enabled;
  if (!enabled && (playerEnemyMode || playerTestVulnerable)) {
    playerEnemyMode = false;
    playerTestVulnerable = false;
    if (gameStarted) syncOffscreenNPCWorld();
  }
  document.body.classList.toggle("test-mode", enabled);
  syncNPCMapVisualVisibility();
  syncRecruitMapPathSubscription();
}
let thirdPersonOrbitAngle = 0;
let thirdPersonOrbitPitch = -0.16;
let godMapViewActive = false;
let godMapViewDistance = 5;
let godMapCenterX = 0;
let godMapCenterZ = 0;
let godMapDragging = false;
let godMapProjectionDirty = false;
let playerFacingAngle = 0;
let orbitingThirdPerson = false;
let pointerLockPending = false;
let hasPointerLock = false;
let mouseLookFallback = false;
let suppressPointerUnlockPause = false;
let suppressPointerUnlockPauseTimer = 0;
let fpsElapsed = 0;
let fpsFrames = 0;
let npcTorchLightElapsed = 0;
const frameSpikeReport = {
  updateMs: 0,
  npcLoopMs: 0,
  thoughtsMs: 0,
  audioMs: 0,
  visibilityMs: 0,
  offscreenSyncMs: 0,
  collisionGridMs: 0,
  combatantCacheMs: 0,
  renderSubmitMs: 0,
  samples: 0,
  spikes: [],
};
const currentFrameSpikeMetrics = {
  audioMs: 0,
  visibilityMs: 0,
  offscreenSyncMs: 0,
  collisionGridMs: 0,
  combatantCacheMs: 0,
  npcLoopMs: 0,
  thoughtsMs: 0,
};
let previousFrameStartedAt = performance.now();
let towerLadderClimb = null;
let towerLadderAutoCooldown = 0;

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const moveDirection = new THREE.Vector3();
const thoughtWorldPosition = new THREE.Vector3();


function setNPCThought(npc, thought, duration = 2.2) {
  if (!canQueueNPCThought(npc, elapsed)) return false;
  return queueNPCThought(npc, thought?.trim() || chooseNPCThought(npc), duration, elapsed);
}

function setSoldierDutyThought(npc, thought, duration = 2.2) {
  return queueNPCThought(npc, thought, duration, elapsed);
}

function chooseNPCThought(npc) {
  if (Number.isInteger(npc.banditCampId) && npc.banditCampMode === "camp") {
    return chooseBanditCampThought(npc);
  }
  if (npc.factionExpedition) {
    const destination = npc.targetCastleId === "central"
      ? "北境中央城塞"
      : outlyingCastlesById.get(npc.targetCastleId)?.name ?? "目標城塞";
    if (!npc.factionDeparted) {
      return `遠征命令已下，準備離開來源城塞。`;
    }
    if (npc.aiState === "engage") {
      return npc.weaponType >= 2
        ? "保持距離，先壓制路上的敵軍。"
        : "守住隊形，先清除前方敵軍。";
    }
    if (npc.enteredCity) {
      return `已進入${destination}，留意守軍並準備攻擊大廳。`;
    }
    return `遠征前往${destination}，沿途確認道路與敵情。`;
  }
  if (npc.role === "bandit" && !npc.occupationGarrison) {
    if (npc.aiState === "approach") return ["瞄準門洞，跟隊伍一起突入。", "突破北門後向城內推進。"][Math.floor(random() * 2)];
    if (npc.aiState === "engage") {
      return npc.weaponType >= 2 ? "拉開距離，瞄準守軍射擊。" : "逼近守軍，尋找近戰時機。";
    }
    if (npc.aiState === "assault") return "朝領主大廳推進，沿途戒備守軍。";
    return "觀察守軍位置，等待下一次機會。";
  }
  if (usesSoldierBehavior(npc)) {
    if (npc.aiState === "soldier-eat") {
      return npc.taskPhase === "act"
        ? "坐在營火邊吃烤肉，補充體力。"
        : "肚子很餓，前往烤火區取肉。";
    }
    if (npc.aiState === "engage") {
      return npc.weaponType >= 2 ? "確認射線，瞄準入侵者。" : "守住間距，阻止強盜接近。";
    }
    if (npc.aiState === "close-gate") return "盡快關上城門，保護城內居民。";
    if (npc.aiState === "open-gate") return "確認城外安全，重新開啟城門。";
    if (npc.aiState === "move-to-gate-guard") return "前往城門待命警戒。";
    if (npc.aiState === "gate-guard") return "守住城門，注意北側動靜。";
    if (npc.aiState === "wall-patrol") return "沿城牆巡視，留意遠方敵情。";
    if (npc.aiState === "city-patrol") return "依隊形巡邏城內，沿途注意可疑動靜。";
    if (npc.aiState === "solo-patrol") return "吃飽後開始城內單人巡邏。";
    if (npc.aiState === "approach" || npc.aiState === "assault") {
      return "保持警戒，準備支援其他守軍。";
    }
    return isOnWall(npc) ? "從高處觀察城外動靜。" : "巡視營地，確保領地安全。";
  }
  if (npc.profession === "artisan") {
    if (npc.aiState === "repair-gate") {
      return npc.taskPhase === "act"
        ? "一釘一板固定起來，城門很快就能恢復。"
        : "強盜已清除，現在帶著工具前往修門。";
    }
    return "準備好木料和工具，城塞有需要就立刻動工。";
  }
  if (npc.profession === "chef") {
    if (npc.aiState === "cook") {
      return npc.taskPhase === "act"
        ? "備料、加熱、調味，趕在開飯前把料理做好。"
        : "廚房需要人手，我現在前往備餐。";
    }
    return kitchenMealStock <= 2
      ? "食物快不夠了，得找個時間去廚房備餐。"
      : "廚房還有存糧，先處理其他事情。";
  }
  if (npc.aiState === "flee") return "強盜靠近了，先拉開距離再找掩護。";
  if (npc.aiState === "gather") return "收集附近可用的材料，補充城內物資。";
  if (npc.aiState === "socialize") return "和其他旅人交換城塞外的消息。";
  if (npc.aiState === "fireside") return "坐在營火旁取暖，慢慢吃完手中的熱食。";
  if (npc.aiState === "travel-village") return "前往村莊閒逛，沿北門道路出發。";
  if (npc.aiState === "village-wander") return "在村莊道路與屋旁四處走走。";
  if (npc.aiState === "travel-castle") return "村莊的事情做完了，現在返回城塞。";
  if (npc.aiState === "gate-closed-return") return "城門關著，先回村莊等候。";
  if (npc.taskPhase === "act") return "完成手邊的工作後再回到住處。";
  return "留意周遭情況，希望城塞今晚平安。";
}

const npcCollisionCellSize = 1.5;
const npcCollisionGrid = createNPCSpatialGrid(npcCollisionCellSize);
const combatantsByFaction = new Map();
const opposingCombatantsByFaction = new Map();
let castleAttackerCache = [];
let castleDefenderCache = [];
let gateAttackerCache = [];
let combatantCacheElapsed = 0;
let gateRockDefenderRefreshTime = -Infinity;

function getNPCCollisionCellKey(x, z) {
  return `${Math.floor(x / npcCollisionCellSize)}:${Math.floor(z / npcCollisionCellSize)}`;
}

function getGateAttackSlotX(slot) {
  return (slot % gateAttackColumnCount - (gateAttackColumnCount - 1) / 2) * gateAttackSlotSpacing;
}

function addNPCToCollisionGrid(npc) {
  npcCollisionGrid.add(npc);
}

function rebuildNPCCollisionGrid() {
  npcCollisionGrid.clear();
  for (const npc of npcCrowd) {
    if (npc.alive) addNPCToCollisionGrid(npc);
  }
}

function refreshCombatantCaches() {
  combatantsByFaction.clear();
  opposingCombatantsByFaction.clear();
  castleAttackerCache.length = 0;
  castleDefenderCache.length = 0;
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      !npc.renderActive ||
      !["soldier", "bandit"].includes(npc.role)
    ) continue;
    const faction = getNPCFaction(npc);
    if (!combatantsByFaction.has(faction)) combatantsByFaction.set(faction, []);
    combatantsByFaction.get(faction).push(npc);
    if (isCastleAttacker(npc)) castleAttackerCache.push(npc);
    else if (isCastleDefender(npc)) castleDefenderCache.push(npc);
  }
  for (const [faction] of combatantsByFaction) {
    opposingCombatantsByFaction.set(
      faction,
      [...combatantsByFaction.entries()]
        .filter(([candidateFaction]) => candidateFaction !== faction)
        .flatMap(([, candidates]) => candidates),
    );
  }
  gateAttackerCache = castleAttackerCache
    .filter((npc) => isCombatantAttackingGate(npc))
    .sort((left, right) => left.x - right.x);
}

function forEachNearbyNPC(x, z, radius, callback) {
  npcCollisionGrid.forEachNearby(x, z, radius, callback);
}

function updateNPCCollisionGridPosition(npc, previousX, previousZ) {
  const previousKey = getNPCCollisionCellKey(previousX, previousZ);
  const nextKey = getNPCCollisionCellKey(npc.x, npc.z);
  if (previousKey === nextKey) return;

  npcCollisionGrid.remove(npc, previousX, previousZ);
  addNPCToCollisionGrid(npc);
}

const npcNavigationCellSize = 1;
const npcNavigationMaxNodes = 12000;
const npcNavigationSearchMargin = Math.max(
  48,
  wallEdge + npcCollisionRadius * 4 + npcObstaclePadding * 2,
);
const npcNavigationWorkerLimit = 8;
let npcNavigationRequestId = 0;
let npcNavigationPendingCount = 0;
let npcPathWorker = null;
let npcOffscreenWorker = null;
const pendingGuardHits = new Map();
let nextGuardHitId = 0;
let npcBrainFrame = 0;
let npcVisibilityElapsed = 0;
let npcTargetScanElapsed = 0;
let npcCollisionGridElapsed = 0;
let npcOffscreenSyncElapsed = 0;
let npcOffscreenWorkerDebugReport = null;
const npcPathLines = new Map();

function createNPCOffscreenWorkerPool() {
  const availableCores = Math.max(
    2,
    navigator.hardwareConcurrency ?? 4,
  );
  const workerCount = Math.min(4, availableCores);
  const listeners = new Map();
  const retirements = new Map();
  let nextRetirementId = 0;
  const workers = Array.from({ length: workerCount }, () =>
    new Worker(
      new URL("../workers/npc-offscreen-worker.js", import.meta.url),
      { type: "module" },
    )
  );
  for (const worker of workers) {
    sendStaticObstacles(worker, [
      ...navMeshObstacleBoxes,
      ...treeObstacles,
    ]);
    worker.addEventListener("message", (event) => {
      if (event.data?.type === "retire-npc-error") {
        console.error("NPC slot retirement failed; the slot will not be reused.", event.data);
        retirements.delete(event.data.retirementId);
        return;
      }
      if (event.data?.type === "retire-npc-ack") {
        const retirement = retirements.get(event.data.retirementId);
        if (!retirement || !retirement.workers.delete(worker)) return;
        if (retirement.workers.size !== 0) return;
        retirements.delete(event.data.retirementId);
        for (const listener of listeners.get("message") ?? []) {
          listener({ data: {
            type: "npc-slot-retired",
            index: retirement.index,
            generation: retirement.generation,
          } });
        }
        return;
      }
      for (const listener of listeners.get("message") ?? []) listener(event);
    });
    worker.addEventListener("error", (event) => {
      for (const listener of listeners.get("error") ?? []) listener(event);
    });
  }
  return {
    addEventListener(type, listener) {
      const typeListeners = listeners.get(type) ?? [];
      typeListeners.push(listener);
      listeners.set(type, typeListeners);
    },
    postMessage(message, transfer = []) {
      if (message.type === "sleep" || message.type === "ranged-shot-accepted" ||
          message.type === "guard-attempt" ||
          message.type === "citizen-refuge") {
        workers[Math.abs(message.index) % workers.length].postMessage(
          message,
          transfer,
        );
        return;
      }
      if (message.type === "wake") {
        workers[Math.abs(message.index) % workers.length].postMessage(message, transfer);
        return;
      }
      if (message.type === "retire-npc") {
        const retirementId = ++nextRetirementId;
        retirements.set(retirementId, {
          index: message.index,
          generation: message.generation,
          workers: new Set(workers),
        });
        for (const worker of workers) worker.postMessage({ ...message, retirementId });
        return;
      }
      if (message.type === "sync-states") {
        const statesByWorker = Array.from(
          { length: workers.length },
          () => [],
        );
        for (const state of message.states ?? []) {
          statesByWorker[Math.abs(state.index) % workers.length].push(state);
        }
        statesByWorker.forEach((states, index) => {
          workers[index].postMessage({ ...message, states }, transfer);
        });
        return;
      }
      if (
        message.type === "sync-combatants-typed" &&
        message.values instanceof ArrayBuffer
      ) {
        for (const worker of workers) {
          const values = message.values.slice(0);
          worker.postMessage(
            { ...message, values },
            [values],
          );
        }
        return;
      }
      for (const worker of workers) worker.postMessage(message, transfer);
    },
    terminate() {
      for (const worker of workers) worker.terminate();
    },
  };
}

function confirmOffscreenRangedShot(action) {
  if (!Number.isSafeInteger(action.rangedShotId)) return;
  npcOffscreenWorker.postMessage({
    type: "ranged-shot-accepted",
    index: action.actorIndex,
    generation: action.actorGeneration ?? 0,
    shotId: action.rangedShotId,
  });
}

const npcPathLineMaterials = {
  soldier: new THREE.LineBasicMaterial({
    color: "#39a9ff",
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  }),
  bandit: new THREE.LineBasicMaterial({
    color: "#ff4d3d",
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  }),
  civilian: new THREE.LineBasicMaterial({
    color: "#58e08b",
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  }),
};
function getNPCBaseVisionRange(npc) {
  return npc.weaponType >= 2 ||
    (npc.playerRecruited && npc.aiState === "recruit-siege" && npc.primaryWeaponType >= 2)
    ? getNPCRangedVisionRange(npc)
    : 28 * getNPCVisionRangeMultiplier();
}

function getInsideOutlyingCastleIds(npc) {
  return outlyingCastles
    .filter((castle) => isPhysicallyInsideOutlyingCastle(castle, npc))
    .map((castle) => castle.id);
}

function getClosedOutlyingCastleIds() {
  return outlyingCastles
    .filter((castle) =>
      !castle.gateDestroyed &&
      castle.gateOpenAmount < 0.95
    )
    .map((castle) => castle.id);
}

function updateNPCPathLine(npc) {
  if (!thirdPersonTestMode && (!npc.playerRecruited || !npc.alive)) {
    if (npc.playerRecruited) npc.playerRecruitmentMapPath = null;
    const existingLine = npcPathLines.get(npc.index);
    if (existingLine) {
      scene.remove(existingLine);
      existingLine.geometry.dispose();
      npcPathLines.delete(npc.index);
    }
    return;
  }
  if (
    godMapViewActive ||
    (!thirdPersonTestMode && (
      thirdPersonView ||
      !npc.renderActive ||
      npc.offscreenWakePending ||
      !isPositionWithinNPCViewDistance(npc.x, npc.z, npc.groundY + npc.scale)
    ))
  ) {
    const existingLine = npcPathLines.get(npc.index);
    if (existingLine) existingLine.visible = false;
    return;
  }
  const hasMovementTarget =
    Number.isFinite(npc.movementTargetX) &&
    Number.isFinite(npc.movementTargetZ);
  const shouldShowPath =
    npc.alive &&
    (
      npc.navPath.length > 0 ||
      (npc.moving && hasMovementTarget)
    );
  if (!shouldShowPath) {
    const existingLine = npcPathLines.get(npc.index);
    if (existingLine) existingLine.visible = false;
    return;
  }
  let line = npcPathLines.get(npc.index);
  if (!line) {
    const geometry = new THREE.BufferGeometry();
    const capacity = 64;
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(capacity * 3), 3),
    );
    geometry.setDrawRange(0, 0);
    line = new THREE.Line(
      geometry,
      npcPathLineMaterials[npc.role] || npcPathLineMaterials.civilian,
    );
    line.frustumCulled = false;
    line.renderOrder = 7;
    npcPathLines.set(npc.index, line);
    scene.add(line);
  }

  line.material = npcPathLineMaterials[npc.role] || npcPathLineMaterials.civilian;
  if ((npcBrainFrame + npc.index) % 6 !== 0 && line.visible) return;

  const positions = reserveNPCPathPositions(line.geometry, npc.navPath.length + 2);
  let pointCount = 0;
  writeNPCPathPoint(positions, pointCount++, npc.x, npc.groundY + 0.08, npc.z);
  for (const waypoint of npc.navPath) {
    const y = getNPCGroundHeightAt(npc, waypoint.x, waypoint.z);
    writeNPCPathPoint(positions, pointCount++, waypoint.x, y + 0.08, waypoint.z);
  }
  if (hasMovementTarget && (thirdPersonTestMode || npc.navPath.length === 0)) {
    const lastX =
      pointCount > 0 ? positions[(pointCount - 1) * 3] : npc.x;
    const lastZ =
      pointCount > 0 ? positions[(pointCount - 1) * 3 + 2] : npc.z;
    if (
      Math.hypot(
        npc.movementTargetX - lastX,
        npc.movementTargetZ - lastZ,
      ) > 0.2
    ) {
      writeNPCPathPoint(
        positions,
        pointCount++,
        npc.movementTargetX,
        getNPCGroundHeightAt(
          npc,
          npc.movementTargetX,
          npc.movementTargetZ,
        ) + 0.08,
        npc.movementTargetZ,
      );
    }
  }
  line.geometry.getAttribute("position").needsUpdate = true;
  line.geometry.setDrawRange(0, pointCount);
  line.visible = pointCount > 1;
}

if (typeof Worker !== "undefined") {
  npcPathWorker = new Worker(new URL("../workers/npc-path-worker.js", import.meta.url), {
    type: "module",
  });
  sendStaticObstacles(npcPathWorker, [
    ...navMeshObstacleBoxes,
    ...treeObstacles,
  ]);
  npcPathWorker.addEventListener("message", (event) => {
    const { requestId, path, error } = event.data;
    const npc = npcCrowd.find(
      (candidate) => candidate.navPathRequestId === requestId,
    );
    npcNavigationPendingCount = Math.max(0, npcNavigationPendingCount - 1);
    if (error) console.error("NPC path request failed.", { requestId, error });
    if (!npc) return;
    if (npc.debugTestBot && Number.isFinite(npc.navPathRequestedAt)) {
      castleExteriorAssaultTest.recordPathResult(
        npc,
        performance.now() - npc.navPathRequestedAt,
      );
    }
    npc.navPathRequestedAt = null;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    if (
      npc.navTargetX !== npc.pendingNavTargetX ||
      npc.navTargetZ !== npc.pendingNavTargetZ
    ) return;
    npc.navPath = Array.isArray(path) ? path : [];
  });
  npcPathWorker.addEventListener("error", (error) => {
    console.error("NPC path worker failed.", error);
    npcPathWorker = null;
    for (const npc of npcCrowd) {
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
    }
    npcNavigationPendingCount = 0;
  });
  npcOffscreenWorker = createNPCOffscreenWorkerPool();
  npcOffscreenWorker.addEventListener("message", (event) => {
    if (event.data?.type === "debug-report") {
      npcOffscreenWorkerDebugReport = event.data.report ?? null;
      return;
    }
    if (event.data?.type === "guard-result") {
      handleGuardResult(event.data);
      return;
    }
    if (event.data?.type === "npc-slot-retired") {
      const npc = npcCrowd[event.data.index];
      if (npc && (npc.generation ?? 0) === event.data.generation &&
          npc.recyclePending && isExpiredNPCCorpse(npc)) {
        npc.recyclePending = false;
        npc.recycleReady = true;
      }
      return;
    }
    if (event.data?.type === "wake-snapshot") {
      const update = event.data;
      const npc = npcCrowd[update.index];
      if (!npc || (npc.generation ?? 0) !== (update.generation ?? 0)) return;
      if (isExpiredNPCCorpse(npc)) {
        npc.pendingRecruitTeleport = null;
        npc.renderActive = false;
        npc.offscreenWakePending = false;
        return;
      }
      if (!update.state || (!npc.alive && update.state.alive !== false)) {
        npc.renderActive = true;
        if (npc.offscreenDebugWakeRequested) {
          npc.debugTestBot = true;
          npc.offscreenDebugWakeRequested = false;
        }
        npc.offscreenWakePending = false;
        completePendingRecruitTeleport(npc);
        if (npc.refugeAfterHitPending && npc.alive) {
          npc.refugeAfterHitPending = false;
          startCitizenRefugeAfterHit(npc, false);
        }
        if (npc.campPendingOrder && npc.alive) {
          applyBanditCampOrder(npc, npc.campPendingOrder);
          npc.campPendingOrder = null;
        }
        return;
      }
      const previousRepairPhase = npc.taskPhase;
      const previousEnteredCity = npc.enteredCity;
      const previousTargetCastleId = npc.targetCastleId;
      const previousX = npc.x;
      const previousZ = npc.z;
      applyNPCOffscreenState(npc, update.state);
      if (gameOver) return;
      if (npc.campPendingOrder && npc.alive) {
        applyBanditCampOrder(npc, npc.campPendingOrder);
      } else if (npc.campCurrentOrder && npc.alive &&
          (update.state.campOrderRevision ?? 0) < npc.campCurrentOrder.campOrderRevision) {
        applyBanditCampOrder(npc, npc.campCurrentOrder);
      }
      if (Number.isInteger(npc.banditCampId) && npc.banditCampMode === "camp") {
        npc.campSeatBlend = 0;
      }
      if (
        Number.isInteger(npc.banditCampId) &&
        npc.banditCampMode === "camp" &&
        npc.thoughtTimer > 0
      ) {
        npc.thought = chooseBanditCampThought(npc);
      }
      if (
        previousEnteredCity &&
        previousTargetCastleId &&
        previousTargetCastleId !== "central" &&
        npc.targetCastleId === previousTargetCastleId
      ) npc.enteredCity = true;
      const handoffCombatTargetIndex =
        update.state.combatTarget?.index ??
        update.state.actionTargetIndex ??
        update.state.targetIndex;
      const handoffCombatTarget =
        handoffCombatTargetIndex >= 0
          ? getNPCCombatTarget(handoffCombatTargetIndex)
          : null;
      const hasHandoffCombatTarget =
        handoffCombatTarget?.alive &&
        areArmedEnemies(npc, handoffCombatTarget) &&
        canNPCFightTarget(npc, handoffCombatTarget);
      if (
        npc.factionExpedition &&
        npc.factionDeparted &&
        !hasHandoffCombatTarget &&
        getNPCFaction(npc) !== castleOwner
      ) {
        retargetExpeditionCrossingCentral(npc);
        const centralSiegeTarget = getOffscreenCastleTarget(npc);
        if (centralSiegeTarget) {
          const centralApproachTarget = getCentralGateApproachTarget(
            npc,
            centralSiegeTarget,
          );
          npc.goalX = centralApproachTarget.x;
          npc.goalZ = centralApproachTarget.z;
          npc.movementTargetX = centralApproachTarget.x;
          npc.movementTargetZ = centralApproachTarget.z;
          npc.navPath.length = 0;
          npc.navPathPending = false;
          npc.navPathRequestId = -1;
          npc.navRetryTimer = 0;
        }
      }
      if (hasHandoffCombatTarget) {
        npc.targetIndex = handoffCombatTarget.index;
        npc.actionTargetIndex = handoffCombatTarget.index;
        npc.aiState = "engage";
        npc.combatMode = npc.targetCastleId
          ? "attack-castle"
          : npc.occupationGarrison
            ? "defend-castle"
            : npc.combatMode;
        npc.combatActive = true;
        npc.rangedDrawTimer = npc.weaponType >= 2
          ? 0.35
          : 0;
        npc.attackCooldown = Math.min(
          Number.isFinite(npc.attackCooldown)
            ? npc.attackCooldown
            : 0.25,
          0.25,
        );
        npc.attackResolved =
          update.state.attackTargetIndex >= 0
            ? Boolean(update.state.attackResolved)
            : true;
        npc.attackTimer =
          update.state.attackTimer > 0
            ? update.state.attackTimer
            : 0;
      } else if (
        npc.factionExpedition &&
        ["approach", "assault", "depart-castle"].includes(npc.aiState)
      ) {
        npc.rangedDrawTimer = 0;
      }
      if (
        handoffCombatTargetIndex >= 0 &&
        !handoffCombatTarget?.alive
      ) {
        npc.targetIndex = -1;
        npc.actionTargetIndex = -1;
        npc.attackTargetIndex = -1;
        npc.attackResolved = true;
        npc.attackTimer = 0;
        npc.combatActive = false;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
      }
      npc.x = update.x;
      npc.z = update.z;
      npc.groundY = update.groundY;
      npc.heading = update.heading;
      npc.moving = update.moving;
      npc.goalX = update.goalX;
      npc.goalZ = update.goalZ;
      npc.navPath = Array.isArray(update.path)
        ? update.path.map((point) => ({ x: point.x, z: point.z }))
        : [];
      if (isGroundPatrol(npc) && isOutdoorPatrolPosition(npc, npc.goalX, npc.goalZ)) {
        npc.navTargetX = npc.goalX;
        npc.navTargetZ = npc.goalZ;
        if (!npc.homeCastleId) {
          npc.patrolCooldownTimer = Math.max(npc.patrolCooldownTimer, 2);
        }
      }
      if (
        isCastleAttacker(npc) &&
        handoffCombatTargetIndex < 0
      ) {
        npc.targetIndex = -1;
        npc.attackTargetIndex = -1;
        npc.retaliationTargetIndex = -1;
        npc.retaliationTimer = 0;
        npc.combatActive = false;
        npc.attackingClosedGate =
          !gateDestroyed &&
          (
            gateOpenAmount <= 0.5 ||
            gateTargetOpenAmount <= 0.5
          );
      }
      if (
        npc.factionExpedition &&
        npc.factionDeparted &&
        npc.targetCastleId === "central" &&
        !hasHandoffCombatTarget
      ) {
        retargetExpeditionCrossingCentral(npc);
        const centralSiegeTarget = getOffscreenCastleTarget(npc);
        if (centralSiegeTarget) {
          const centralApproachTarget = getCentralGateApproachTarget(
            npc,
            centralSiegeTarget,
          );
          npc.goalX = centralApproachTarget.x;
          npc.goalZ = centralApproachTarget.z;
          npc.movementTargetX = centralApproachTarget.x;
          npc.movementTargetZ = centralApproachTarget.z;
        }
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navRetryTimer = 0;
      }
      if (
        npc.factionExpedition &&
        npc.factionDeparted &&
        npc.targetCastleId === "central" &&
        !hasHandoffCombatTarget
      ) {
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navRetryTimer = 0;
      }
      npc.movementTargetX = update.movementTargetX;
      npc.movementTargetZ = update.movementTargetZ;
      updateCentralExpeditionGuardPose(npc);
      if (
        !(npc.guardTimer > 0) &&
        update.pendingAction?.targetIndex >= 0 &&
        getNPCCombatTarget(update.pendingAction.targetIndex)?.alive
      ) {
        npc.targetIndex = update.pendingAction.targetIndex;
        npc.attackTargetIndex = update.pendingAction.targetIndex;
        npc.attackResolved = false;
        npc.attackTimer = Math.max(
          npc.attackTimer,
          npcAttackDuration,
        );
      }
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
      if (npc.profession === "artisan") {
        if (npc.index === artisanRepairIndex) {
          npc.aiState = "repair-gate";
          if (
            update.state.aiState !== "repair-gate" ||
            update.state.gateRepairTaskId !== gateRepairTaskId
          ) {
            npc.taskPhase = previousRepairPhase;
            npc.navPath.length = 0;
          }
        } else if (npc.aiState === "repair-gate") {
          npc.aiState = "wander";
          npc.taskPhase = "travel";
        }
      }
      npc.renderActive = true;
      if (npc.offscreenDebugWakeRequested) {
        npc.debugTestBot = true;
        npc.offscreenDebugWakeRequested = false;
      }
      npc.brainDelta = 0;
      npc.offscreenWakePending = false;
      completePendingRecruitTeleport(npc);
      if (npc.refugeAfterHitPending && npc.alive) {
        npc.refugeAfterHitPending = false;
        startCitizenRefugeAfterHit(npc, false);
      }
      if (npc.campPendingOrder && npc.alive) {
        applyBanditCampOrder(npc, npc.campPendingOrder);
        npc.campPendingOrder = null;
      } else if (npc.campCurrentOrder && npc.alive &&
          (update.state.campOrderRevision ?? 0) < npc.campCurrentOrder.campOrderRevision) {
        applyBanditCampOrder(npc, npc.campCurrentOrder);
      }
      npc.handoffRecoveryActive = true;
      npc.handoffRecoveryTimer = 0;
      npc.handoffRecoveryX = npc.x;
      npc.handoffRecoveryZ = npc.z;
      syncNPCGroundHeight(npc);
      return;
    }
    if (event.data?.type !== "updates") return;
    if (gamePaused || !gameStarted) return;
    let worldStateChanged = false;
    let actionGateLineOfSightBoxes = null;
    let actionClosedOutlyingCastleIds = null;
    const structureHits = new Map();
    for (const update of event.data.updates) {
      const npc = npcCrowd[update.index];
      if (
        !npc ||
        (npc.generation ?? 0) !== (update.generation ?? 0) ||
        npc.renderActive ||
        npc.debugTestBot ||
        !canApplyOffscreenNPCUpdate(npc, update.state)
      ) continue;
      if (godMapViewActive && !thirdPersonTestMode &&
          npc.playerRecruited && update.recruitMapPath instanceof ArrayBuffer) {
        npc.playerRecruitmentMapPath = new Float32Array(update.recruitMapPath);
      }
      const activeGateDuty =
        npc.index === gateCloserIndex
          ? gateOpeningPending ? "open-gate" : "close-gate"
          : npc.profession === "artisan" && npc.index === artisanRepairIndex
            ? "repair-gate"
            : null;
      const previousRepairPhase = npc.taskPhase;
      const previousEnteredCity = npc.enteredCity;
      const previousTargetCastleId = npc.targetCastleId;
      const staleCampOrder = npc.campCurrentOrder && npc.alive &&
        (update.state?.campOrderRevision ?? 0) < npc.campCurrentOrder.campOrderRevision
        ? npc.campCurrentOrder : null;
      applyNPCOffscreenState(npc, update.state);
      if (gameOver) return;
      if (staleCampOrder) applyBanditCampOrder(npc, staleCampOrder);
      const previousX = npc.x;
      const previousZ = npc.z;
      npc.x = update.x;
      npc.z = update.z;
      updateCentralExpeditionGuardPose(npc);
      if (
        npc.factionExpedition &&
        npc.factionDeparted &&
        npc.targetCastleId !== "central" &&
        getNPCFaction(npc) !== castleOwner &&
        Math.abs(npc.x) <= wallEdge + 48 &&
        Math.abs(npc.z) <= wallEdge + 48
      ) {
        retargetExpeditionCrossingCentral(npc);
        npc.factionAttackReadyAt = elapsed;
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
        worldStateChanged = true;
      }
      npc.navPath = Array.isArray(update.path)
        ? update.path.map((point) => ({ x: point.x, z: point.z }))
        : [];
      npc.movementTargetX =
        npc.navPath[0]?.x ?? update.movementTargetX ?? update.goalX;
      npc.movementTargetZ =
        npc.navPath[0]?.z ?? update.movementTargetZ ?? update.goalZ;
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
      npc.groundY = Number.isFinite(update.groundY)
        ? update.groundY
        : npc.groundY;
      npc.heading = update.heading;
      npc.moving = update.moving;
      if (
        npc.factionExpedition &&
        !npc.factionDeparted
      ) {
        const exitTarget = getExpeditionSourceExitTarget(npc.sourceCastleId);
        if (
          exitTarget &&
          Math.hypot(
            exitTarget.x - npc.x,
            exitTarget.z - npc.z,
          ) <= 1.2
        ) {
          npc.factionDeparted = true;
          setNPCThought(
            npc,
            "已離開城塞，開始按遠征路線前進。",
            5,
          );
          npc.factionAttackReadyAt =
            elapsed + 0.5 + (Math.abs(npc.index) % 12) * 0.35;
          worldStateChanged = true;
        }
      }
      if (
        npc.factionExpedition &&
        npc.sourceCastleId &&
        !npc.factionDeparted
      ) {
        const exitTarget = getExpeditionSourceExitTarget(npc.sourceCastleId);
        if (
          exitTarget &&
          Math.hypot(
            exitTarget.x - npc.x,
            exitTarget.z - npc.z,
          ) <= 1.2
        ) {
          npc.factionDeparted = true;
          setNPCThought(
            npc,
            "已離開城塞，開始按遠征路線前進。",
            5,
          );
          npc.factionAttackReadyAt =
            elapsed + 0.5 + (Math.abs(npc.index) % 12) * 0.35;
        }
      }
      if (npc.targetCastleId) {
        const wasInsideCity = npc.enteredCity;
        const targetCastle =
          npc.targetCastleId === "central"
            ? null
            : outlyingCastlesById.get(npc.targetCastleId);
        const gatePassable =
          npc.targetCastleId === "central"
            ? gateDestroyed || gateOpenAmount >= 0.95
            : Boolean(
                targetCastle &&
                (
                  targetCastle.gateDestroyed ||
                  targetCastle.gateOpenAmount >= 0.95
                )
              );
        const physicallyInsideTarget =
          npc.targetCastleId === "central"
            ? isPhysicallyInsideCity(npc)
            : Boolean(
                targetCastle &&
                isPhysicallyInsideOutlyingCastle(targetCastle, npc)
              );
        npc.enteredCity =
          Boolean(npc.enteredCity) ||
          (
            previousEnteredCity &&
            previousTargetCastleId === npc.targetCastleId &&
            npc.targetCastleId !== "central"
          ) ||
          (
            (gatePassable || npc.targetCastleId !== "central") &&
            physicallyInsideTarget
          );
        if (npc.enteredCity) npc.aiState = "assault";
        if (!wasInsideCity && npc.enteredCity) worldStateChanged = true;
      }
      npc.garrisonRouteIndex = update.routeIndex;
      if (npc.groundY >= wallTopY - 0.1 && npc.wallSide >= 0) {
        npc.wallPatrolRouteIndex = update.routeIndex;
      }
      npc.garrisonTargetPause = update.pauseRemaining;
      npc.taskTimer = update.taskTimer;
      npc.thinkTimer = update.thinkTimer;
      npc.hunger = update.hunger;
      npc.corpseTimer = update.corpseTimer;
      if (!npc.alive && npc.corpseTimer <= 0) npc.scale = 0;
      npc.fallProgress = update.fallProgress;
      npc.taskPhase = update.taskPhase;
      npc.gatePullTimer = update.gatePullTimer;
      npc.goalX = update.goalX;
      npc.goalZ = update.goalZ;
      npc.aiState = activeGateDuty ?? update.aiState;
      if (npc.profession === "artisan") {
        if (
          activeGateDuty === "repair-gate" &&
          (
            update.aiState !== "repair-gate" ||
            update.state?.gateRepairTaskId !== gateRepairTaskId
          )
        ) {
          npc.taskPhase = previousRepairPhase;
        } else if (!activeGateDuty && npc.aiState === "repair-gate") {
          npc.aiState = "wander";
          npc.taskPhase = "travel";
        }
      }
      npc.offscreenSiegePhase = update.siegePhase;
      npc.offscreenSiegeTargetDistance = update.siegeTargetDistance;
      npc.attackCooldown = update.actionCooldown;
      npc.navPath = Array.isArray(update.path) ? update.path : [];
      npc.movementTargetX = update.goalX;
      npc.movementTargetZ = update.goalZ;
      npc.movementState = update.moving
        ? getNPCMovementState(npc)
        : "idle";
      if (staleCampOrder && npc.alive) applyBanditCampOrder(npc, staleCampOrder);
    }
    for (const action of event.data.actions ?? []) {
      const attacker = npcCrowd[action.actorIndex];
      if (!attacker || (attacker.generation ?? 0) !== (action.actorGeneration ?? 0)) continue;
      const target = getNPCCombatTarget(action.targetIndex);
      if (target && (target.generation ?? 0) !== (action.targetGeneration ?? 0)) continue;
      if (action.guardAlert) {
        if (attacker && !attacker.renderActive && attacker.alive && isCastleDefender(attacker)) {
          if (guardAlertAudio?.play(attacker, camera.position, effectsVolume)) {
            updateWeaponAudioListener();
          }
        }
        continue;
      }
      if (action.worldAction) {
        if (
          !attacker ||
          (attacker.renderActive && !attacker.factionExpedition) ||
          attacker.debugTestBot
        ) continue;
        if (
          action.worldAction.type === "gate-rock"
        ) {
          const rockTarget = getNPCCombatTarget(action.worldAction.targetIndex);
          if (!rockTarget?.alive ||
              (rockTarget.generation ?? 0) !== (action.worldAction.targetGeneration ?? 0)) continue;
          const recruitDefense = action.worldAction.outlyingRecruitDefense === true;
          if (recruitDefense) {
            const assignment = outlyingGateRockAssignments.get(attacker.index);
            if (
              (
                !rockTarget.playerRecruited &&
                !(rockTarget.isPlayer && rockTarget.testEnemyMode)
              ) ||
              !assignment || assignment.target !== rockTarget ||
              !areOpposingFactions(attacker, rockTarget) ||
              assignment.castle.gateDestroyed ||
              assignment.castle.gateOpenAmount >= 0.95
            ) continue;
          }
          const closedGateInPath =
            getDynamicGateLineOfSightBoxes().some((box) => {
              if (recruitDefense && box.castleId === attacker.homeCastleId) return false;
              if (
                isOutlyingWallGarrison(attacker) &&
                lineIntersectsXZGateRect(
                  attacker.x,
                  attacker.z,
                  rockTarget.x,
                  rockTarget.z,
                  box,
                )
              ) return true;
              const intersection = getLineBoxIntersection(
                attacker.x,
                attacker.groundY + 1.25,
                attacker.z,
                rockTarget.x,
                rockTarget.groundY + 0.9,
                rockTarget.z,
                box,
              );
              return (
                intersection !== null &&
                intersection > 0.015 &&
                intersection < 0.985
              );
            });
          if (closedGateInPath) continue;
          const origin = {
            x: attacker.x,
            y: attacker.groundY + 1.25,
            z: attacker.z,
          };
          const velocity = getOutlyingRockThrowVelocity(
            origin,
            rockTarget,
            projectileGravity,
          );
          const rock = gateRockSlots.find((slot) => !slot.active);
          if (rock) {
            rock.x = origin.x;
            rock.y = origin.y;
            rock.z = origin.z;
            rock.velocityX = velocity.x;
            rock.velocityY = velocity.y;
            rock.velocityZ = velocity.z;
            rock.rotationX = 0;
            rock.rotationY = 0;
            rock.shooterIndex = attacker.index;
            rock.targetIndex = rockTarget.index;
            rock.damage = gateRockDamage;
            rock.age = 0;
            rock.active = true;
            renderGateRock(gateRockSlots.indexOf(rock), rock);
          }
        } else if (
          action.worldAction.type === "meal-ready"
        ) {
          kitchenMealStock = Math.min(12, kitchenMealStock + 4);
        } else if (
          action.worldAction.type === "release-fire-seat"
        ) {
          const seatIndex = action.worldAction.seatIndex;
          if (Number.isInteger(seatIndex) && seatIndex >= 0) {
            attacker.fireSeatIndex = seatIndex;
            if (action.worldAction.leaveInPlace) {
              vacateFireSeat(attacker);
            } else {
              releaseFireSeat(attacker);
            }
          }
        } else if (
          action.worldAction.type === "central-refuge-sighting"
        ) {
          const refugee = npcCrowd[action.worldAction.targetIndex];
          if (
            attacker.alive &&
            !attacker.renderActive &&
            isCastleDefender(attacker) &&
            attacker.profession !== "recruiter" &&
            (attacker.role === "soldier" || attacker.role === "bandit") &&
            (isOnWall(attacker) || isPhysicallyInsideCity(attacker)) &&
            isCentralRefugeeOutside(refugee) &&
            (refugee.generation ?? 0) === (action.worldAction.targetGeneration ?? 0)
          ) {
            villageRefugeSightedIndex = refugee.index;
            villageRefugeWaitingAtGate = true;
          }
        } else if (
          action.worldAction.type === "central-gate-threat" &&
          !gateDestroyed &&
          gateTargetOpenAmount > 0.5 &&
          refugeGateProtectionRemaining <= 0 &&
          hasCentralCastleEnemy()
        ) {
          const enemy = npcCrowd[action.worldAction.targetIndex];
          if (enemy && (enemy.generation ?? 0) === (action.worldAction.targetGeneration ?? 0) &&
              requestGateClosure(enemy)) {
            gateAttackAlertTimer = 8;
            worldStateChanged = true;
          }
        } else if (
          action.worldAction.type === "close-gate" &&
          action.worldAction.targetCastleId === "central"
        ) {
          if (refugeGateProtectionRemaining <= 0 &&
              gateCloserIndex === attacker.index && attacker.aiState === "close-gate") {
            if (hasCentralCastleEnemy()) {
              gateTargetOpenAmount = 0;
              attacker.aiState = "move-to-gate-guard";
            } else {
              centralCastleHostileNearby = false;
              attacker.aiState = "guard";
              gateOpeningPending = gateTargetOpenAmount <= 0.5;
            }
            gateCloserIndex = -1;
            attacker.gatePullTimer = 0;
            worldStateChanged = true;
          }
        } else if (
          action.worldAction.type === "open-gate" &&
          action.worldAction.targetCastleId === "central"
        ) {
          if (!centralGateBanditAttacking &&
              (villageRefugeWaitingAtGate || !hasCentralCastleEnemy()) &&
              gateOpeningPending &&
              gateCloserIndex === attacker.index) {
            startRefugeGateProtection();
            gateTargetOpenAmount = 1;
            gateOpeningPending = false;
            refugeGateOpeningRequested = false;
            gateCloserIndex = -1;
            attacker.aiState = "guard";
            attacker.gatePullTimer = 0;
            worldStateChanged = true;
          }
        } else if (
          action.worldAction.type === "repair-gate" &&
          action.worldAction.targetCastleId === "central" &&
          attacker.index === artisanRepairIndex &&
          attacker.alive &&
          attacker.profession === "artisan" &&
          action.worldAction.repairTaskId === gateRepairTaskId &&
          Number.isFinite(action.worldAction.repairSeconds) &&
          action.worldAction.repairSeconds > 0 &&
          !hasCentralCastleEnemy()
        ) {
          attacker.aiState = "repair-gate";
          attacker.taskPhase = "act";
          attacker.moving = false;
          attacker.navPath.length = 0;
          advanceArtisanGateRepair(attacker, action.worldAction.repairSeconds);
        }
        continue;
      }
      if (action.structure) {
        if (
          !attacker ||
          (attacker.renderActive && !attacker.factionExpedition) ||
          attacker.debugTestBot
        ) continue;
        const structure = action.structure;
        if (attacker.playerRecruited) {
          const order = getActivePlayerRecruitSiegeOrder();
          if (
            !attacker.alive || !order ||
            structure.recruitOrderRevision !== order.revision ||
            structure.targetCastleId !== order.targetCastleId ||
            structure.targetType !== order.targetType
          ) continue;
        }
        const key = `${structure.targetCastleId}:${structure.targetType}${attacker.playerRecruited ? ":recruit" : ""}`;
        const hit = structureHits.get(key) ?? {
          targetCastleId: structure.targetCastleId,
          targetType: structure.targetType,
          damage: 0,
          attacker,
          impactX: attacker.x,
        };
        const damage = getNPCAttackDamage(attacker);
        hit.damage += structure.targetType === "gate"
          ? getGateHitDamage(damage)
          : damage;
        hit.attacker = attacker;
        hit.impactX = attacker.x;
        structureHits.set(key, hit);
        worldStateChanged = true;
        attacker.attackCooldown = 3.5;
        continue;
      }
      if (
        !attacker ||
        !target ||
        (attacker.renderActive && !attacker.factionExpedition) ||
        attacker.debugTestBot ||
        !attacker.alive ||
        !areArmedEnemies(attacker, target)
      ) continue;
      if (
        action.projectile &&
        !(
          action.lowFrequencyRangedDefenderShot &&
          !attacker.renderActive
        ) &&
        (
          !hasRangedLineOfSight(attacker, target) ||
          !hasClearProjectileTrajectory(attacker, target)
        )
      ) continue;
      if (
        action.projectile &&
        !(
          action.lowFrequencyRangedDefenderShot &&
          !attacker.renderActive
        ) &&
        (
          actionGateLineOfSightBoxes ??=
          getDynamicGateLineOfSightBoxes()
        ).some((box) => {
          if (
            isOutlyingWallGarrison(attacker) &&
            lineIntersectsXZGateRect(
              attacker.x,
              attacker.z,
              target.x,
              target.z,
              box,
            )
          ) return true;
          const intersection = getLineBoxIntersection(
            attacker.x,
            attacker.groundY + 1.16,
            attacker.z,
            target.x,
            target.groundY + 0.9,
            target.z,
            box,
          );
          return (
            intersection !== null &&
            (
              !isOutlyingWallGarrison(target) ||
              box.castleId !== target.homeCastleId ||
              (intersection > 0.015 && intersection < 0.985)
            )
          );
        })
      ) continue;
      if (
        action.projectile &&
        (
          Math.hypot(
            target.x - attacker.x,
            target.z - attacker.z,
          ) > getNPCAttackRange(attacker, target) ||
          !getNPCProjectileAim(attacker, target)
        )
      ) continue;
      if (
        !action.projectile &&
        (
          actionClosedOutlyingCastleIds ??=
          getClosedOutlyingCastleIds()
        ).some((castleId) => {
          const attackerInside =
            getInsideOutlyingCastleIds(attacker).includes(castleId);
          const targetInside =
            getInsideOutlyingCastleIds(target).includes(castleId);
          return attackerInside !== targetInside;
        })
      ) continue;
      if (target.isPlayer && action.projectile) {
        const launchResult = launchNPCProjectile(attacker, target);
        if (launchResult === "launched") confirmOffscreenRangedShot(action);
        if (launchResult === "exhausted") {
          console.error("Arrow projectile pool exhausted; shot was not launched.");
        }
        attacker.attackCooldown = 1.8;
        continue;
      }
      if ((thirdPersonTestMode || godMapViewActive) && action.projectile) {
        const directionX = action.projectile.endX - action.projectile.startX;
        const directionZ = action.projectile.endZ - action.projectile.startZ;
        const directionLength = Math.hypot(directionX, directionZ) || 1;
        mapProjectileTrails.push({
          active: true,
          age: 0,
          ...action.projectile,
          shooterIndex: attacker.index,
          kind: action.projectile.kind,
          direction: {
            x: directionX / directionLength,
            z: directionZ / directionLength,
          },
        });
      }
      resolveCombatHit(
        attacker, target,
        getNPCAttackDamage(attacker, action.projectile ? null : target), true,
        Boolean(action.projectile),
      );
      if (gameOver) return;
      if (action.projectile) confirmOffscreenRangedShot(action);
      attacker.attackCooldown = action.weaponType >= 2 ? 1.8 : 0.9;
    }
    for (const hit of structureHits.values()) {
      if (hit.attacker.playerRecruited) {
        const order = getActivePlayerRecruitSiegeOrder();
        if (
          !order || order.targetCastleId !== hit.targetCastleId ||
          order.targetType !== hit.targetType
        ) continue;
      }
      if (hit.targetCastleId === "central") {
        if (hit.targetType === "gate") {
          damageGate(hit.damage, hit.impactX);
        } else {
          damageCastle(hit.damage, hit.attacker);
          if (gameOver) return;
        }
      } else {
        const castle = outlyingCastlesById.get(hit.targetCastleId);
        if (!castle) continue;
        if (hit.targetType === "gate") {
          castle.gateHealth = Math.max(
            0,
            castle.gateHealth - hit.damage,
          );
          castle.gateHitAnimationTimer =
            castle.gateHitAnimationDuration;
          castle.gateHitSide =
            hit.impactX < castle.x ? -1 : 1;
        } else {
          damageOutlyingCastle(
            castle,
            hit.attacker,
            hit.damage,
          );
        }
      }
    }
    if (worldStateChanged) npcOffscreenSyncElapsed = 0.5;
  });
  npcOffscreenWorker.addEventListener("error", (error) => {
    console.error("Offscreen NPC simulation worker failed.", {
      message: error.message,
      filename: error.filename,
      lineNumber: error.lineno,
      columnNumber: error.colno,
    });
    npcOffscreenWorker?.terminate();
    npcOffscreenWorker = null;
    if (pendingGuardHits.size > 0) {
      console.error("Pending NPC guard decisions were lost when the worker failed.");
      showToast("背景戰鬥已中斷，未完成的防禦判定無法套用。");
      for (const hit of pendingGuardHits.values()) {
        const target = npcCrowd[hit.targetIndex];
        if (target?.alive && (target.generation ?? 0) === hit.targetGeneration) {
          finishGuardHit(hit, target, false);
        }
      }
      pendingGuardHits.clear();
    }
    let failedRecruitTeleport = false;
    for (const npc of npcCrowd) {
      npc.offscreenWakePending = false;
      if (npc.pendingRecruitTeleport) {
        npc.pendingRecruitTeleport = null;
        failedRecruitTeleport = true;
      }
    }
    if (failedRecruitTeleport) showToast("隨行士兵傳送失敗：背景模擬已中斷。");
  });
}

initializeFactionExpeditions();

function applyNPCOffscreenState(npc, state) {
  if (!state) return;
  const wasAlive = npc.alive;
  npc.nearestCombatScanTimer = 0;
  npc.nearestCombatTargetIndex = -1;
  const activeVillageCampOrder =
    Number.isInteger(npc.banditCampId) &&
    ["village-raid", "return"].includes(npc.banditCampMode);
  if (activeVillageCampOrder) {
    npc.centralPostCombatPending = false;
    npc.centralPostCombatOrder = false;
  }
  if (
    state.centralPostCombatSiege &&
    !activeVillageCampOrder &&
    npc.alive &&
    npc.targetCastleId !== "central" &&
    getNPCFaction(npc) !== "lord" &&
    getNPCFaction(npc) !== castleOwner
  ) {
    assignPostCombatCentralSiege(npc);
  }
  const remainsDead = !npc.alive;
  // Health is owned by the main thread; a delayed Worker snapshot may be stale.
  const keys = [
    "heading",
    "alive",
    "moving",
    "movementState",
    "banditCampId",
    "banditCampMode",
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
    "aiState",
    "refugeCastleId",
    "refugeState",
    "refugeSafeTimer",
    "fleeTargetIndex",
    "fleeSpeedMultiplier",
    "combatMode",
    "combatActive",
    "centralPostCombatPending",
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
    "attackResolved",
    "attackTargetIndex",
    "targetIndex",
    "guardAlertSightingIndex",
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
    "rangedResumeGoalX",
    "rangedResumeGoalZ",
    "rangedResumeAiState",
    "actionTargetIndex",
    "weaponType",
    "retaliationTargetIndex",
    "retaliationTimer",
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
    "attackingClosedGate",
    "occupationGarrison",
    "garrisonRouteIndex",
    "garrisonTargetPause",
    "gateAttackCooldown",
    "gateRockCooldown",
    "gatePullTimer",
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
    "torchDrawTimer",
    "rangedAimStallTimer",
    "rangedAimStallTargetIndex",
    "rangedAdvanceTimer",
    "rangedAdvanceTargetIndex",
    "expeditionSourceBypassComplete",
  ];
  for (const key of keys) {
    if (
      activeVillageCampOrder &&
      (key === "centralPostCombatPending" || key === "centralPostCombatOrder")
    ) continue;
    if (
      remainsDead &&
      (
        key === "alive" ||
        key === "aiState" ||
        key === "moving" ||
        key === "movementState"
      )
    ) continue;
    if (state[key] !== undefined) npc[key] = state[key];
  }
  if (state.stuckFailsafeSeconds > 0) {
    npc.stuckFailsafeAttemptFrames = 2;
    npc.stuckFailsafeGoalX = state.goalX;
    npc.stuckFailsafeGoalZ = state.goalZ;
  }
  if (!npc.alive) npc.healthBarTimer = 0;
  if (wasAlive && !npc.alive && npc.role === "civilian") {
    scheduleSpecialistRespawn(npc, performance.now() / 1000);
    updateNPCPopulationLabels();
    checkTerritoryDefeat();
  }
}

function findNearbyWalkableMealExitPosition(npc) {
  const position = findNearbyWalkableTeleportPoint(
    npc,
    npc.x,
    npc.z,
    true,
    3.4,
    NPC_STUCK_FAILSAFE_RADII,
  );
  if (position) {
    position.groundY = getNPCGroundHeightAt(npc, position.x, position.z);
  }
  return position;
}

function completeSoldierMealAtCampfire(npc) {
  if (npc.aiState !== "soldier-eat" || Number.isInteger(npc.banditCampId)) return false;
  const seat = fireSeatPoints[npc.fireSeatIndex];
  const previousX = npc.x;
  const previousZ = npc.z;
  const position = findNearbyWalkableMealExitPosition(npc);
  if (!position) return false;
  if (seat && seat.occupiedBy === npc.index) seat.occupiedBy = -1;
  npc.fireSeatIndex = -1;
  npc.fireApproachTimer = 0;
  npc.hunger = 100;
  npc.x = position.x;
  npc.z = position.z;
  npc.groundY = position.groundY;
  updateNPCCollisionGridPosition(npc, previousX, previousZ);
  if (seat) npc.heading = seat.heading;
  let patrolTarget = null;
  for (let attempt = 0; attempt < 4 && !patrolTarget; attempt += 1) {
    const candidate =
      chooseSoldierPatrolWaypoint(
        npc,
        npc.x,
        npc.z,
        4,
        6,
        18,
      ) ??
      chooseSoldierPatrolWaypoint(
        npc,
        npc.x,
        npc.z,
        0,
        2,
        cityInteriorLimit - 6,
      );
    if (
      candidate &&
      !hasDynamicNPCObstacle(
        npc,
        candidate.x,
        candidate.z,
        getNPCGroundHeightAt(npc, candidate.x, candidate.z),
        0.15,
      )
    ) {
      patrolTarget = candidate;
    }
  }
  npc.aiState = "solo-patrol";
  npc.taskPhase = "travel";
  npc.taskTimer = 0;
  npc.patrolCooldownTimer = 0;
  npc.patrolSquadId = -1;
  npc.patrolFormationIndex = -1;
  npc.goalX = patrolTarget?.x ?? npc.x;
  npc.goalZ = patrolTarget?.z ?? npc.z;
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
  npc.moving = false;
  npc.movementState = "idle";
  return true;
}

function registerOffscreenNPCSimulation(npc) {
  if (!npcOffscreenWorker || npc.debugTestBot) return;
  npc.offscreenCorpseRemovalSent = false;
  completeSoldierMealAtCampfire(npc);
  const groundPatrol = isGroundPatrol(npc);
  const activeCombatTargetIndex =
    npc.targetIndex >= 0
      ? npc.targetIndex
      : npc.attackTargetIndex;
  const activeCombatTarget =
    activeCombatTargetIndex >= 0
      ? getNPCCombatTarget(activeCombatTargetIndex)
      : null;
  let route = [];
  let routeIndex = 0;
  let loopRoute = false;
  let routeDirection = 1;
  const centralWallPatrol =
    npc.groundY >= wallTopY - 0.1 &&
    npc.wallSide >= 0 &&
    !npc.homeCastleId;
  const outlyingWallPatrol = Boolean(
    npc.homeCastleId &&
    npc.garrisonLevel === "wall"
  );
  const wallPatrol = centralWallPatrol || outlyingWallPatrol;
  const gateDuty =
    npc.index === gateCloserIndex ||
    (
      npc.profession === "artisan" &&
      npc.aiState === "repair-gate"
    );
  if (gateDuty) {
    route = [];
    routeIndex = 0;
    loopRoute = false;
  } else if (centralWallPatrol) {
    route = wallPatrolRoute;
    if (
      !Number.isInteger(npc.wallPatrolRouteIndex) ||
      npc.wallPatrolRouteIndex < 0 ||
      npc.wallPatrolRouteIndex >= wallPatrolRoute.length
    ) {
      chooseWallPatrolRouteTarget(npc);
    }
    routeIndex = THREE.MathUtils.clamp(
      npc.wallPatrolRouteIndex,
      0,
      wallPatrolRoute.length - 1,
    );
    loopRoute = true;
    routeDirection = npc.wallPatrolDirection < 0 ? -1 : 1;
  } else if (npc.homeCastleId) {
    const plan = outlyingGarrisonPlans.get(npc.homeCastleId);
    route = plan ? getOutlyingGarrisonRoute(npc, plan) : [];
    routeIndex = npc.garrisonRouteIndex ?? 0;
    loopRoute = true;
  } else if (
    npc.factionExpedition &&
    npc.targetCastleId === "central"
  ) {
    route = [];
    routeIndex = 0;
    loopRoute = false;
  } else if (
    isCastleDefender(npc) &&
    !isOnWall(npc)
  ) {
    const squad = npc.aiState === "city-patrol"
      ? soldierPatrolSquads.find((candidate) => candidate.id === npc.patrolSquadId)
      : null;
    if (squad) {
      const target = getSoldierPatrolFormationTarget(squad, npc);
      route = squad.route.slice(squad.routeIndex);
      if (target) route.unshift({ x: target.x, z: target.z });
    } else {
      route = createSoldierPatrolRoute(npc);
      if (
        npc.aiState === "solo-patrol" &&
        isOutdoorPatrolPosition(npc, npc.goalX, npc.goalZ)
      ) {
        route.unshift({ x: npc.goalX, z: npc.goalZ });
      }
    }
    loopRoute = route.length > 0;
  } else if (npc.navPath?.length > 0) {
    route = [...npc.navPath, { x: npc.goalX, z: npc.goalZ }];
  } else if (Number.isFinite(npc.goalX) && Number.isFinite(npc.goalZ)) {
    route = [{ x: npc.goalX, z: npc.goalZ }];
  }
  const siegeTarget = getOffscreenCastleTarget(npc);
  const centralExpeditionGuardDuty =
    npc.factionExpedition &&
    npc.sourceCastleId === "central" &&
    !npc.factionDeparted &&
    !hasCrossedCentralGate(npc.z, gateFaceZ + gateDoorInset) &&
    !isExpeditionSourceGateOpen("central");
  const expeditionGuardPosition = centralExpeditionGuardDuty
    ? getGateGuardPosition(npc)
    : null;
  const patrolTarget = groundPatrol ? route[routeIndex] : null;
  const handoffGoalX =
    expeditionGuardPosition
      ? expeditionGuardPosition.x
      : activeCombatTarget?.alive
      ? activeCombatTarget.x
      : siegeTarget && npc.targetCastleId
        ? siegeTarget.x
        : patrolTarget?.x ?? npc.goalX;
  const handoffGoalZ =
    expeditionGuardPosition
      ? expeditionGuardPosition.z
      : activeCombatTarget?.alive
      ? activeCombatTarget.z
      : siegeTarget && npc.targetCastleId
        ? siegeTarget.z
        : patrolTarget?.z ?? npc.goalZ;
  npcOffscreenWorker.postMessage({
    type: "sleep",
    state: getNPCOffscreenState(npc),
    villageRaidActive,
    centralCastleBattleActive: isCentralCastleBattleActive(),
    villageWorkPoints: villageWorkPointsForOffscreen,
    index: npc.index,
    generation: npc.generation ?? 0,
    gateRepairTaskId: npc.index === artisanRepairIndex ? gateRepairTaskId : null,
    x: npc.x,
    z: npc.z,
    groundY: npc.groundY,
    heading: npc.heading,
    speed: getNPCOffscreenMovementSpeed(npc),
    alive: npc.alive,
    moving: npc.moving,
    route,
    routeIndex,
    loopRoute,
    routeDirection,
    wallPatrolMode: wallPatrol,
    handoffPath: centralExpeditionGuardDuty ||
      (patrolTarget && (handoffGoalX !== npc.goalX || handoffGoalZ !== npc.goalZ)) ||
      (
        npc.factionExpedition &&
        npc.targetCastleId === "central"
      )
      ? []
      : npc.navPath
      .filter((point) =>
        Number.isFinite(point?.x) &&
        Number.isFinite(point?.z)
      )
      .map((point) => ({ x: point.x, z: point.z })),
    handoffGoalX,
    handoffGoalZ,
    pauseAtTarget: 0,
    pauseRemaining: gateDuty ? 0 : npc.garrisonTargetPause ?? 0,
    taskTimer: npc.taskTimer ?? 0,
    thinkTimer: npc.thinkTimer ?? 0,
    actionCooldown: npc.playerRecruited && getActivePlayerRecruitSiegeOrder()
      ? Math.max(npc.attackCooldown ?? 0, npc.gateAttackCooldown ?? 0)
      : npc.attackCooldown ?? 0,
    combatTarget:
      activeCombatTarget?.alive &&
      areArmedEnemies(npc, activeCombatTarget)
        ? {
            index: activeCombatTarget.index,
            generation: activeCombatTarget.generation ?? 0,
            isPlayer: activeCombatTarget.isPlayer === true,
            invulnerable: activeCombatTarget.isPlayer ? activeCombatTarget.invulnerable : undefined,
            x: activeCombatTarget.x,
            z: activeCombatTarget.z,
            groundY: activeCombatTarget.groundY,
            faction: getNPCFaction(activeCombatTarget),
            playerRecruited: activeCombatTarget.playerRecruited === true,
            alive: activeCombatTarget.alive,
            weaponType: activeCombatTarget.weaponType,
            visibilityRange: getNPCVisibilityRange(activeCombatTarget),
            enteredCity: activeCombatTarget.enteredCity,
            insideCentralCastle: isPhysicallyInsideCity(activeCombatTarget),
            onCentralWall:
              isOnWall(activeCombatTarget) && !activeCombatTarget.homeCastleId,
            insideOutlyingCastleIds:
              getInsideOutlyingCastleIds(activeCombatTarget),
            closedOutlyingCastleIds: getClosedOutlyingCastleIds(),
            homeCastleId: activeCombatTarget.homeCastleId,
            garrisonLevel: activeCombatTarget.garrisonLevel,
            targetCastleId: activeCombatTarget.targetCastleId,
          }
        : null,
    role: npc.role,
    profession: npc.profession,
    playerRecruited: npc.playerRecruited === true,
    recruitmentStation: npc.recruitmentStation,
    faction: getNPCFaction(npc),
    sourceCastleId: npc.sourceCastleId,
    centralExpeditionGuardDuty,
    departingSource: Boolean(
      npc.factionExpedition &&
      npc.sourceCastleId &&
      !npc.factionDeparted
    ),
    factionAttackReadyAt: npc.factionAttackReadyAt,
    combatMode: npc.combatMode,
    centralPostCombatPending: npc.centralPostCombatPending,
    centralPostCombatOrder: npc.centralPostCombatOrder,
    playerCombatResumeAiState: npc.playerCombatResumeAiState,
    playerCombatResumeGoalX: npc.playerCombatResumeGoalX,
    playerCombatResumeGoalZ: npc.playerCombatResumeGoalZ,
    armyFactionLabel: npc.armyFactionLabel ??
      (
        npc.homeCastleId
          ? getNPCFactionArmyLabel(getNPCFaction(npc))
          : null
      ),
    weaponType: npc.weaponType,
    carriesShield: npc.carriesShield,
    visionRange: getNPCBaseVisionRange(npc),
    rangedVisionRange:
      npc.weaponType >= 2 || npc.primaryWeaponType >= 2
        ? getNPCRangedVisionRange(npc)
        : 0,
    aiState:
      npc.index === gateCloserIndex
        ? gateOpeningPending ? "open-gate" : "close-gate"
        : npc.aiState,
    homeCastleId: npc.homeCastleId,
    garrisonLevel: npc.garrisonLevel,
    targetCastleId: npc.targetCastleId,
    isCentralDefender: isCastleDefender(npc),
    centralInteriorLimit:
      wallEdge - wallThickness / 2 - 5,
    gateUnderAttack:
      npc.homeCastleId
        ? isOutlyingGateUnderAttack(
            outlyingCastlesById.get(npc.homeCastleId),
          )
        : !gateDestroyed && centralCastleHostileNearby,
    centralGateDestroyed: npc.homeCastleId ? false : gateDestroyed,
    centralGatePassable: !npc.homeCastleId && isCentralExpeditionGateOpen(),
    attackingClosedGate: Boolean(npc.attackingClosedGate),
    gateGuardX: getGateGuardPosition(npc).x,
    gateGuardZ: getGateGuardPosition(npc).z,
    enteredCity: npc.enteredCity,
    occupationGarrison: npc.occupationGarrison,
    gateAttackSlot: npc.gateAttackSlot,
    primaryWeaponType: npc.primaryWeaponType,
    playerRecruitSiegeTarget: getPlayerRecruitSiegeTarget(npc),
    gateAttackCooldown: npc.gateAttackCooldown,
    taskPhase: npc.taskPhase,
    hunger: npc.hunger,
    corpseTimer: npc.corpseTimer,
    fallProgress: npc.fallProgress,
    gatePullTimer: npc.gatePullTimer,
    groundLockedY:
      wallPatrol
        ? npc.groundY
        : null,
    castleTarget: centralExpeditionGuardDuty ? null : siegeTarget,
    navigation: createNPCNavigationJob(
      npc,
      handoffGoalX,
      handoffGoalZ,
      true,
    ),
    dynamicLineOfSightBoxes: getDynamicGateLineOfSightBoxes(),
    anchorX: npc.x,
    anchorZ: npc.z,
    goalX: handoffGoalX,
    goalZ: handoffGoalZ,
    stationaryAtGoal: false,
  });
}

function getNPCVillageReturn(npc) {
  if (
    npc.role !== "civilian" ||
    npc.profession !== "citizen" ||
    !Number.isInteger(npc.villageWorkPointIndex)
  ) return null;
  const villageHome =
    villageWorkPoints[Math.max(0, npc.villageWorkPointIndex) % villageWorkPoints.length];
  return {
    entry: getCitizenVillageEntryPoint(npc),
    home: getCitizenVillagePoint(npc),
    road: { x: 0, z: Math.max(villageHome.z, -hillSlopeEndRadius) },
    gateAlignmentZ: gateZ - 1.25,
    gateFaceZ,
    gateHalfWidth,
  };
}

function getNPCRefugeCastleId(npc) {
  if (npc.refugeCastleId) return npc.refugeCastleId;
  if (
    npc.role === "civilian" &&
    npc.profession === "citizen" &&
    !npc.homeCastleId &&
    Number.isInteger(npc.villageWorkPointIndex) &&
    (npcCommutesOutsideCity(npc) || !isPhysicallyInsideCity(npc))
  ) return "central";
  return null;
}

function getNPCRefugeGate(npc, forceRefuge = false) {
  if (
    npc.role !== "civilian" ||
    (getNPCRefugeCastleId(npc) !== "central" && !forceRefuge)
  ) return null;
  const laneCount = 5;
  const laneSpacing = 1.45;
  const laneIndex =
    (npc.index + Math.max(0, npc.villageWorkPointIndex ?? 0)) % laneCount;
  const laneX = (laneIndex - (laneCount - 1) / 2) * laneSpacing;
  return {
    outsideX: laneX,
    outsideZ: gateFaceZ - 3.8,
    insideX: laneX,
    insideZ: gateZ + 5,
    insideHalfExtent: wallEdge - wallThickness / 2 - 0.1,
    threatRange: getNPCBaseVisionRange(npc),
  };
}

function getNPCOffscreenState(npc) {
  const homeCastle = npc.homeCastleId
    ? outlyingCastlesById.get(npc.homeCastleId)
    : null;
  const fireSeat = fireSeatPoints[npc.fireSeatIndex];
  const sourceCastle = npc.sourceCastleId === "central"
    ? {
        x: 0,
        z: 0,
        wallHalfExtent: wallEdge,
        rotationCosine: 1,
        rotationSine: 0,
      }
    : outlyingCastlesById.get(npc.sourceCastleId);
  const gateGuardPosition =
    npc.factionExpedition &&
    npc.sourceCastleId &&
    !npc.factionDeparted
      ? getGateGuardPosition(npc)
      : null;
  const villageReturn = getNPCVillageReturn(npc);
  return {
    index: npc.index,
    x: npc.x,
    z: npc.z,
    groundY: npc.groundY,
    heading: npc.heading,
    speed: getNPCOffscreenMovementSpeed(npc),
    alive: npc.alive,
    moving: npc.moving,
    movementState: npc.movementState,
    banditCampId: npc.banditCampId,
    banditCampMode: npc.banditCampMode,
    campOrderRevision: npc.campOrderRevision ?? 0,
    campX: npc.campX,
    campZ: npc.campZ,
    campSlot: npc.campSlot,
    campRandomState: npc.campRandomState,
    campActivity: npc.campActivity,
    campTaskPhase: npc.campTaskPhase,
    campTaskTimer: npc.campTaskTimer,
    campGoalX: npc.campGoalX,
    campGoalZ: npc.campGoalZ,
    campRaidVillageX: npc.campRaidVillageX,
    campRaidVillageZ: npc.campRaidVillageZ,
    villageRaidWanderStep: npc.villageRaidWanderStep,
    villageRaidWanderX: npc.villageRaidWanderX,
    villageRaidWanderZ: npc.villageRaidWanderZ,
    scale: npc.scale,
    role: npc.role,
    profession: npc.profession,
    playerRecruited: npc.playerRecruited === true,
    recruitmentStation: npc.recruitmentStation,
    villageReturn,
    villageGateClosed: !gateDestroyed &&
      (gateTargetOpenAmount <= 0.5 || gateOpenAmount < 0.95),
    refugeGate: getNPCRefugeGate(npc),
    refugeCastleId: getNPCRefugeCastleId(npc),
    refugeState: npc.refugeState ?? null,
    refugeSafeTimer: npc.refugeSafeTimer ?? 0,
    fleeTargetIndex: npc.fleeTargetIndex ?? -1,
    fleeSpeedMultiplier: npc.fleeSpeedMultiplier,
    faction: getNPCFaction(npc),
    departingSource: Boolean(
      npc.factionExpedition &&
      npc.sourceCastleId &&
      !npc.factionDeparted
    ),
    factionAttackReadyAt: npc.factionAttackReadyAt,
    combatMode: npc.combatMode,
    centralPostCombatPending: npc.centralPostCombatPending,
    centralPostCombatOrder: npc.centralPostCombatOrder,
    playerCombatResumeAiState: npc.playerCombatResumeAiState,
    playerCombatResumeGoalX: npc.playerCombatResumeGoalX,
    playerCombatResumeGoalZ: npc.playerCombatResumeGoalZ,
    rangedLeadTarget: npc.rangedLeadTarget,
    expeditionSourceGateOpen:
      isExpeditionSourceGateOpen(npc.sourceCastleId),
    weaponType: npc.weaponType,
    carriesShield: npc.carriesShield,
    primaryWeaponType: npc.primaryWeaponType,
    aiState: npc.aiState,
    taskPhase: npc.taskPhase,
    taskTimer: npc.taskTimer,
    thinkTimer: npc.thinkTimer,
    thoughtTimer: npc.thoughtTimer,
    interactionThoughtTimer: npc.interactionThoughtTimer || 0,
    thought: npc.thought,
    thoughtDisplayed: npc.thoughtDisplayed,
    thoughtNextDisplayAt: npc.thoughtNextDisplayAt,
    attackCooldown: npc.attackCooldown,
    attackTimer: npc.attackTimer,
    guardTimer: npc.guardTimer,
    torchDrawTimer: npc.torchDrawTimer,
    nightStrength,
    factionExpedition: npc.factionExpedition,
    attackResolved: npc.attackResolved,
    attackTargetIndex: npc.attackTargetIndex,
    targetIndex: npc.targetIndex,
    guardAlertSightingIndex: npc.guardAlertSightingIndex,
    rangedDrawTimer: npc.rangedDrawTimer,
    rangedAimStallTimer: npc.rangedAimStallTimer,
    rangedAimStallTargetIndex: npc.rangedAimStallTargetIndex,
    rangedAdvanceTimer: npc.rangedAdvanceTimer,
    rangedAdvanceTargetIndex: npc.rangedAdvanceTargetIndex,
    rangedAdvanceUntilClear: npc.rangedAdvanceUntilClear,
    rangedBlockedTimer: npc.rangedBlockedTimer,
    rangedBlockedTargetIndex: npc.rangedBlockedTargetIndex,
    rangedFiringTargetIndex: npc.rangedFiringTargetIndex,
    rangedFiringActive: npc.rangedFiringActive,
    rangedFiringX: npc.rangedFiringX,
    rangedFiringZ: npc.rangedFiringZ,
    rangedFiringElapsed: npc.rangedFiringElapsed,
    rangedResumeGoalX: npc.rangedResumeGoalX,
    rangedResumeGoalZ: npc.rangedResumeGoalZ,
    rangedResumeAiState: npc.rangedResumeAiState,
    retaliationTargetIndex: npc.retaliationTargetIndex,
    retaliationTimer: npc.retaliationTimer,
    health: npc.health,
    maxHealth: npc.maxHealth,
    fallProgress: npc.fallProgress,
    corpseTimer: npc.corpseTimer,
    hunger: npc.hunger,
    goalX: npc.goalX,
    goalZ: npc.goalZ,
    navTargetX: npc.navTargetX,
    navTargetZ: npc.navTargetZ,
    navRetryTimer: npc.navRetryTimer,
    navBlockedTimer: npc.navBlockedTimer,
    navStuckTimer: npc.navStuckTimer,
    navStuckAnchorX: npc.navStuckAnchorX,
    navStuckAnchorZ: npc.navStuckAnchorZ,
    stuckFailsafeX: npc.stuckFailsafeX,
    stuckFailsafeZ: npc.stuckFailsafeZ,
    stuckFailsafeSeconds: npc.stuckFailsafeSeconds,
    stuckDetour: npc.stuckDetour,
    stuckDetourAttempt: npc.stuckDetourAttempt,
    manualSpawnKind: npc.manualSpawnKind,
    homeCastleId: npc.homeCastleId,
    targetCastleId: npc.targetCastleId,
    occupationGarrison: npc.occupationGarrison,
    enteredCity: npc.enteredCity,
    garrisonLevel: npc.garrisonLevel,
    garrisonSpawnIndex: npc.garrisonSpawnIndex,
    garrisonRouteIndex: npc.garrisonRouteIndex,
    garrisonRouteVersion: npc.garrisonRouteVersion ?? 0,
    garrisonTargetPause: npc.garrisonTargetPause,
    garrisonGuardPoint: false,
    gateAttackSlot: npc.gateAttackSlot,
    gateAttackCooldown: npc.gateAttackCooldown,
    gateRockCooldown: npc.gateRockCooldown,
    outlyingRecruitRockAssignment: getOffscreenRecruitRockAssignment(npc),
    gatePullTimer: npc.gatePullTimer,
    wallSide: npc.wallSide,
    wallPatrolMode:
      Boolean(
        npc.homeCastleId
          ? npc.garrisonLevel === "wall"
          : npc.groundY >= wallTopY - 0.1 &&
            npc.wallSide >= 0
      ),
    wallPatrolDirection: npc.wallPatrolDirection,
    wallPatrolRouteIndex: npc.wallPatrolRouteIndex,
    combatPatrolRouteIndex: npc.combatPatrolRouteIndex ?? null,
    wallPatrolSegmentIndex: npc.wallPatrolSegmentIndex,
    wallTowerEntryIndex: npc.wallTowerEntryIndex,
    wallTowerExitIndex: npc.wallTowerExitIndex,
    patrolPause: npc.patrolPause,
    patrolCooldownTimer: npc.patrolCooldownTimer,
    fireSeatIndex: npc.fireSeatIndex,
    fireSeatX: fireSeat?.sitX,
    fireSeatZ: fireSeat?.sitZ,
    fireSeatHeading: fireSeat?.heading,
    fireSeatCooldown: npc.fireSeatCooldown,
    chefCookingCooldown: npc.chefCookingCooldown,
    routine: npc.routine,
    planCount: npc.planCount,
    taskTargetIndex: npc.taskTargetIndex,
    villageCommuteEnabled: npc.villageCommuteEnabled,
    villageWorkPointIndex: npc.villageWorkPointIndex,
    villageWanderRemaining: npc.villageWanderRemaining,
    cityWanderRemaining: npc.cityWanderRemaining,
    commutePhase: npc.commutePhase,
    commuteReleaseTimer: npc.commuteReleaseTimer,
    wanderGoalX: npc.wanderGoalX,
    wanderGoalZ: npc.wanderGoalZ,
    wanderGoalTimer: npc.wanderGoalTimer,
    wanderBlockedTimer: npc.wanderBlockedTimer,
    centralCastleX: homeCastle?.x ?? 0,
    centralCastleZ: homeCastle?.z ?? 0,
    centralWallExtent:
      homeCastle?.wallHalfExtent ?? wallEdge,
    castleRotationCosine: homeCastle?.rotationCosine ?? 1,
    castleRotationSine: homeCastle?.rotationSine ?? 0,
    insideOutlyingCastleIds: getInsideOutlyingCastleIds(npc),
    insideCentralCastle: isPhysicallyInsideCity(npc),
    centralGateDoorZ: gateFaceZ + gateDoorInset,
    expeditionSourceX: sourceCastle?.x,
    expeditionSourceZ: sourceCastle?.z,
    expeditionSourceExtent: sourceCastle?.wallHalfExtent,
    expeditionSourceRotationCosine: sourceCastle?.rotationCosine,
    expeditionSourceRotationSine: sourceCastle?.rotationSine,
    centralCastleFaction: castleOwner,
    centralSiegeWallExtent: wallEdge,
    centralGateApproachHalfWidth: gateLeafWidth + 4,
    centralSiegeTarget: getCentralPostCombatSiegeTarget(npc),
    expeditionSourceBypassComplete:
      npc.expeditionSourceBypassComplete === true,
    gateGuardX: gateGuardPosition?.x,
    gateGuardZ: gateGuardPosition?.z,
    centralCastleFaction: castleOwner,
    centralInteriorLimit: homeCastle
      ? homeCastle.wallHalfExtent - 5
      : wallEdge - wallThickness / 2 - 5,
  };
}

function isOutlyingGateUnderAttack(castle) {
  if (!castle || castle.gateDestroyed) return false;
  const gateFront = getOutlyingWorldPosition(
    castle,
    0,
    -castle.wallHalfExtent - 1.25,
  );
  if (
    isPlayerHostileNearOutlyingCastle(
      castle,
      gateFront.x,
      gateFront.z,
      14,
    )
  ) return true;
  return npcCrowd.some((attacker) =>
    attacker.alive &&
    attacker.targetCastleId === castle.id &&
    !attacker.enteredCity &&
    getNPCFaction(attacker) !== castle.faction &&
    Math.hypot(
      attacker.x - gateFront.x,
      attacker.z - gateFront.z,
    ) <= 14
  );
}

function isPlayerHostileNearOutlyingCastle(castle, x, z, radius) {
  return Boolean(
    gameStarted &&
    playerEnemyMode &&
    playerCombatant.alive &&
    playerCombatant.isPlayer &&
    getNPCFaction(playerCombatant) !== castle.faction &&
    Math.hypot(playerCombatant.x - x, playerCombatant.z - z) <= radius
  );
}

function hasCentralCastleEnemy() {
  return hasNearbyCastleEnemy(npcCrowd, 0, 0, wallEdge + 45, castleOwner, getNPCFaction);
}

function updateCastleThreatStates() {
  centralCastleHostileNearby = hasCentralCastleEnemy();
  if (centralCastleHostileNearby) {
    centralCastleThreatSeen = true;
  } else if (centralCastleThreatSeen) {
    centralCastleThreatSeen = false;
    gateAttackAlertTimer = 0;
    if (
      !gateDestroyed &&
      (gateTargetOpenAmount <= 0.5 || npcCrowd[gateCloserIndex]?.aiState === "close-gate")
    ) {
      gateOpeningPending = true;
    }
  }
  for (const castle of outlyingCastles) {
    castle.hostileNearby = hasNearbyCastleEnemy(
      npcCrowd, castle.x, castle.z, castle.wallHalfExtent + 45,
      castle.faction, getNPCFaction,
    ) || isPlayerHostileNearOutlyingCastle(
      castle,
      castle.x,
      castle.z,
      castle.wallHalfExtent + 45,
    );
  }
}

function isCentralRefugeeOutside(npc) {
  return Boolean(
    npc?.alive &&
    npc.role === "civilian" &&
    npc.refugeCastleId === "central" &&
    npc.refugeState === "flee" &&
    !isPhysicallyInsideCity(npc)
  );
}

function findVisibleCentralRefugee() {
  for (const refugee of npcCrowd) {
    if (!isCentralRefugeeOutside(refugee)) continue;
    for (const defender of castleDefenderCache) {
      if (
        !defender.alive ||
        !defender.renderActive ||
        defender.offscreenWakePending ||
        defender.profession === "recruiter" ||
        !isCastleDefender(defender) ||
        (defender.role !== "soldier" && defender.role !== "bandit") ||
        (!isOnWall(defender) && !isPhysicallyInsideCity(defender))
      ) continue;
      const vision = getNPCTargetVisionRange(defender, refugee, getNPCBaseVisionRange(defender));
      if (
        Math.hypot(
          defender.x - refugee.x,
          defender.groundY - refugee.groundY,
          defender.z - refugee.z,
        ) <= vision &&
        hasRangedLineOfSight(defender, refugee)
      ) return refugee;
    }
  }
  return null;
}

function updateVillageRefugeWorldState(delta) {
  villageRefugeThreatScanElapsed += delta;
  if (villageRefugeThreatScanElapsed < 0.25) return;
  villageRefugeThreatScanElapsed %= 0.25;
  updateCastleThreatStates();
  villageRaidActive = banditCamps.some((camp) =>
    camp.schedule.phase === "raid" && camp.schedule.target?.kind === "village"
  );
  const banditNearVillage = gameStarted && hasBanditNearVillage(npcCrowd, villageWorkPoints);
  if (banditNearVillage && !villageBanditAlertActive) {
    showToast("村莊遭到襲擊！請領主保護人民");
  }
  villageBanditAlertActive = banditNearVillage;
  if (!isCentralRefugeeOutside(npcCrowd[villageRefugeSightedIndex])) {
    villageRefugeSightedIndex = -1;
  }
  const visibleRefugee = findVisibleCentralRefugee();
  if (visibleRefugee) villageRefugeSightedIndex = visibleRefugee.index;
  villageRefugeWaitingAtGate = villageRefugeSightedIndex >= 0 || npcCrowd.some((npc) =>
    npc.alive && npc.refugeState === "flee" &&
    npc.refugeCastleId === "central" &&
    Math.abs(npc.x) <= gateHalfWidth + 3 &&
    Math.abs(npc.z - gateFaceZ) <= 8
  );
  if (!villageRefugeWaitingAtGate) {
    refugeGateOpeningServed = false;
    refugeGateManualClosure = false;
  }
  centralGateBanditAttacking = elapsed < centralGateAttackUntil;
  if (gateDestroyed) {
    return;
  }
  if (centralGateBanditAttacking) {
    if (gateOpeningPending) cancelPendingGateOpening();
    return;
  }
  const gateExteriorZ = gateFaceZ - 0.35 * gateUnit - gateDoorDepth / 2;
  for (const bandit of npcCrowd) {
    if (
      !isArmedNPC(bandit) ||
      getNPCFaction(bandit) === "civilian" ||
      getNPCFaction(bandit) === castleOwner ||
      isPhysicallyInsideCity(bandit)
    ) continue;
    const gateAttackSlot = Number.isInteger(bandit.gateAttackSlot)
      ? Math.max(0, bandit.gateAttackSlot)
      : 0;
    const rank = Math.floor(gateAttackSlot / gateAttackColumnCount);
    const doorAttackRange = 1.6 + Math.max(0, rank - 1) * gateAttackRankSpacing;
    const doorTargetX = THREE.MathUtils.clamp(bandit.x, -gateLeafWidth, gateLeafWidth);
    if (
      Math.abs(bandit.x) <= gateLeafWidth + 2.5 &&
      Math.hypot(
        doorTargetX - bandit.x,
        gateExteriorZ - bandit.z,
      ) <= doorAttackRange
    ) {
      centralGateBanditAttacking = true;
      if (gateOpeningPending) cancelPendingGateOpening();
      return;
    }
  }
  if (villageRefugeWaitingAtGate && !isRefugeGateOpeningBlocked() && gateTargetOpenAmount <= 0.5) {
    gateOpeningPending = true;
  }
  if (gateOpeningPending && gateCloserIndex < 0 && !centralGateBanditAttacking) {
    requestGateOpening();
  }
}

function syncOffscreenNPCWorld() {
  enforceSceneCorpseLimit();
  npcRetiredIndexScratch.clear();
  for (const npc of npcCrowd) {
    if (!isExpiredNPCCorpse(npc) || npc.recyclePending || npc.recycleReady) continue;
    npcRetiredIndexScratch.add(npc.index);
    npc.recyclePending = Boolean(npcOffscreenWorker);
    npc.recycleReady = !npcOffscreenWorker;
    if (npcOffscreenWorker) {
      npcOffscreenWorker.postMessage({
        type: "retire-npc",
        index: npc.index,
        generation: npc.generation ?? 0,
      });
    }
  }
  if (npcRetiredIndexScratch.size > 0) {
    for (const npc of npcCrowd) clearRetiredNPCTargets(npc, npcRetiredIndexScratch);
    npcRetiredIndexScratch.clear();
  }
  if (!npcOffscreenWorker) return;
  const combatants = npcCrowd
    .filter((npc) =>
      npc.alive &&
      (
        ["soldier", "bandit", "civilian"].includes(npc.role)
      )
    );
  if (gameStarted) combatants.push(playerCombatant);
  let expiredOffscreenStates;
  const offscreenStates = npcCrowd.filter((npc) => {
    if (npc.renderActive) return false;
    if (!isExpiredNPCCorpse(npc)) return true;
    if (!npc.offscreenCorpseRemovalSent) {
      if (!expiredOffscreenStates) expiredOffscreenStates = [];
      expiredOffscreenStates.push({ index: npc.index, generation: npc.generation ?? 0, remove: true });
      npc.offscreenCorpseRemovalSent = true;
    }
    return false;
  });
  if (expiredOffscreenStates) {
    npcOffscreenWorker.postMessage({
      type: "sync-states",
      states: expiredOffscreenStates,
    });
  }
  const dynamicLineOfSightBoxes = getDynamicGateLineOfSightBoxes();
  const closedOutlyingCastleIds = getClosedOutlyingCastleIds();
  const centralGateUnderAttack = !gateDestroyed && hasCentralCastleEnemy();
  const outlyingGateUnderAttack = new Map(
    outlyingCastles.map((castle) => [
      castle.id,
      isOutlyingGateUnderAttack(castle),
    ]),
  );
  const insideOutlyingCastleIds = new Map(
    combatants.map((npc) => [npc.index, getInsideOutlyingCastleIds(npc)]),
  );
  const insideCentralCastle = new Map(
    combatants.map((npc) => [npc.index, isPhysicallyInsideCity(npc)]),
  );
  const stateBatchSize = 30;
  const combatantStride = NPC_COMBATANT_SYNC_FIELDS.length;
  const combatantValues = new Float64Array(
    combatants.length * combatantStride,
  );
  const combatantMetadata = [];
  for (let row = 0; row < combatants.length; row += 1) {
    const npc = combatants[row];
    const offset = row * combatantStride;
    combatantValues[offset] = npc.index;
    combatantValues[offset + 1] = npc.x;
    combatantValues[offset + 2] = npc.z;
    combatantValues[offset + 3] = npc.groundY;
    combatantValues[offset + 4] = npc.weaponType;
    combatantValues[offset + 5] = getNPCVisibilityRange(npc);
    combatantValues[offset + 6] =
      npc.weaponType >= 2 ? getNPCRangedVisionRange(npc) : 0;
    combatantValues[offset + 7] = npc.alive ? 1 : 0;
    combatantValues[offset + 8] = npc.enteredCity ? 1 : 0;
    combatantValues[offset + 9] = insideCentralCastle.get(npc.index) ? 1 : 0;
    combatantValues[offset + 10] =
      isCastleAttacker(npc) && !isDepartingCentralExpedition(npc) ? 1 : 0;
    combatantValues[offset + 11] =
      isDepartingCentralExpedition(npc) ? 1 : 0;
    combatantValues[offset + 12] =
      isOnWall(npc) && !npc.homeCastleId ? 1 : 0;
    combatantMetadata.push({
      generation: npc.generation ?? 0,
      role: npc.role,
      refugeState: npc.refugeState,
      refugeCastleId: npc.refugeCastleId,
      faction: getNPCFaction(npc),
      playerRecruited: npc.playerRecruited === true,
      occupationGarrison: npc.occupationGarrison === true,
      homeCastleId: npc.homeCastleId,
      garrisonLevel: npc.garrisonLevel,
      targetCastleId: npc.targetCastleId,
      insideOutlyingCastleIds: insideOutlyingCastleIds.get(npc.index) ?? [],
      isPlayer: npc.isPlayer === true,
      invulnerable: npc.isPlayer ? npc.invulnerable : undefined,
      testEnemyMode: npc.isPlayer ? npc.testEnemyMode : undefined,
      motionVelocityX: npc.motionVelocityX,
      motionVelocityZ: npc.motionVelocityZ,
    });
  }
  npcOffscreenWorker.postMessage(
    {
      type: "sync-combatants-typed",
      fields: NPC_COMBATANT_SYNC_FIELDS,
      values: combatantValues.buffer,
      metadata: combatantMetadata,
      closedOutlyingCastleIds,
    },
    [combatantValues.buffer],
  );
  for (let offset = 0; offset < offscreenStates.length; offset += stateBatchSize) {
    npcOffscreenWorker.postMessage({
      type: "sync-states",
      villageRaidActive,
      centralCastleBattleActive: isCentralCastleBattleActive(),
      villageWorkPoints: villageWorkPointsForOffscreen,
      states: offscreenStates.slice(offset, offset + stateBatchSize)
        .map((npc) => ({
          index: npc.index,
          generation: npc.generation ?? 0,
          x: npc.x,
          z: npc.z,
          alive: npc.alive,
          health: npc.health,
          corpseTimer: npc.corpseTimer,
          fallProgress: npc.fallProgress,
          manualSpawnKind: npc.manualSpawnKind,
          playerRecruited: npc.playerRecruited === true,
          playerRecruitSiegeTarget: getPlayerRecruitSiegeTarget(npc),
          outlyingRecruitRockAssignment: getOffscreenRecruitRockAssignment(npc),
          enteredCity: npc.enteredCity,
          homeCastleId: npc.homeCastleId,
          targetCastleId: npc.targetCastleId,
          occupationGarrison: npc.occupationGarrison,
          garrisonLevel: npc.garrisonLevel,
          garrisonSpawnIndex: npc.garrisonSpawnIndex,
          garrisonRouteIndex: npc.garrisonRouteIndex,
          garrisonRouteVersion: npc.garrisonRouteVersion ?? 0,
          garrisonGuardPoint: false,
          navigationPatrolBuildingBoxes: npc.occupationGarrison
            ? getPatrolBuildingBoxes(npc)
            : undefined,
          navigationGarrisonInterior: npc.occupationGarrison
            ? getOutlyingGarrisonInterior(npc)
            : undefined,
          garrisonRoute: npc.homeCastleId
            ? (
                outlyingGarrisonPlans.has(npc.homeCastleId)
                  ? getOutlyingGarrisonRoute(
                      npc,
                      outlyingGarrisonPlans.get(npc.homeCastleId),
                    )
                  : []
              )
            : [],
          goalX: npc.goalX,
          goalZ: npc.goalZ,
          anchorX: npc.homeCastleId
            ? outlyingCastlesById.get(npc.homeCastleId)?.x
            : npc.anchorX,
          anchorZ: npc.homeCastleId
            ? outlyingCastlesById.get(npc.homeCastleId)?.z
            : npc.anchorZ,
          centralCastleX:
            outlyingCastlesById.get(npc.homeCastleId)?.x ?? 0,
          centralCastleZ:
            outlyingCastlesById.get(npc.homeCastleId)?.z ?? 0,
          centralWallExtent:
            outlyingCastlesById.get(npc.homeCastleId)?.wallHalfExtent,
          centralInteriorLimit:
            outlyingCastlesById.get(npc.homeCastleId)
              ? outlyingCastlesById.get(npc.homeCastleId).wallHalfExtent - 5
              : undefined,
          castleRotationCosine:
            outlyingCastlesById.get(npc.homeCastleId)?.rotationCosine ?? 1,
          castleRotationSine:
            outlyingCastlesById.get(npc.homeCastleId)?.rotationSine ?? 0,
          profession: npc.profession,
          villageGateClosed: !gateDestroyed &&
            (gateTargetOpenAmount <= 0.5 || gateOpenAmount < 0.95),
          villageReturn: getNPCVillageReturn(npc),
          refugeGate: getNPCRefugeGate(npc),
          refugeCastleId: getNPCRefugeCastleId(npc),
          refugeState: npc.refugeState ?? null,
          refugeSafeTimer: npc.refugeSafeTimer ?? 0,
          fleeTargetIndex: npc.fleeTargetIndex ?? -1,
          isCentralDefender: isCastleDefender(npc),
          gateUnderAttack: npc.homeCastleId
            ? outlyingGateUnderAttack.get(npc.homeCastleId) === true
            : centralGateUnderAttack,
          centralGateDestroyed: npc.homeCastleId ? false : gateDestroyed,
          centralGatePassable: !npc.homeCastleId && isCentralExpeditionGateOpen(),
          gateGuardX: getGateGuardPosition(npc).x,
          gateGuardZ: getGateGuardPosition(npc).z,
          role: npc.role,
          factionExpedition: npc.factionExpedition,
          nightStrength,
          faction: getNPCFaction(npc),
          retaliationTimer: npc.retaliationTimer,
          retaliationTargetIndex: npc.retaliationTargetIndex,
          sourceCastleId: npc.sourceCastleId,
          departingSource: Boolean(
            npc.factionExpedition &&
            npc.sourceCastleId &&
            !npc.factionDeparted
          ),
          expeditionSourceGateOpen:
            isExpeditionSourceGateOpen(npc.sourceCastleId),
          centralGateDoorZ: gateFaceZ + gateDoorInset,
          expeditionSourceX:
            npc.sourceCastleId === "central"
              ? 0
              : outlyingCastlesById.get(npc.sourceCastleId)?.x,
          expeditionSourceZ:
            npc.sourceCastleId === "central"
              ? 0
              : outlyingCastlesById.get(npc.sourceCastleId)?.z,
          expeditionSourceExtent:
            npc.sourceCastleId === "central"
              ? wallEdge
              : outlyingCastlesById.get(npc.sourceCastleId)?.wallHalfExtent,
          expeditionSourceRotationCosine:
            npc.sourceCastleId === "central"
              ? 1
              : outlyingCastlesById.get(npc.sourceCastleId)?.rotationCosine,
          expeditionSourceRotationSine:
            npc.sourceCastleId === "central"
              ? 0
              : outlyingCastlesById.get(npc.sourceCastleId)?.rotationSine,
          expeditionSourceBypassComplete:
            npc.expeditionSourceBypassComplete === true,
          centralCastleFaction: castleOwner,
          centralSiegeWallExtent: wallEdge,
          centralGateApproachHalfWidth: gateLeafWidth + 4,
          centralSiegeTarget: getCentralPostCombatSiegeTarget(npc),
          centralPostCombatOrder: npc.centralPostCombatOrder,
          weaponType: npc.weaponType,
          insideOutlyingCastleIds:
            insideOutlyingCastleIds.get(npc.index) ??
            getInsideOutlyingCastleIds(npc),
          navigationDoorRectangles:
            getCentralGateNavigationDoorRectangles(),
          visionRange: getNPCBaseVisionRange(npc),
          rangedVisionRange:
            npc.weaponType >= 2 || npc.primaryWeaponType >= 2
              ? getNPCRangedVisionRange(npc)
              : 0,
          dynamicLineOfSightBoxes,
          fireSeatIndex: npc.fireSeatIndex,
          fireSeatX: fireSeatPoints[npc.fireSeatIndex]?.sitX,
          fireSeatZ: fireSeatPoints[npc.fireSeatIndex]?.sitZ,
          fireSeatHeading: fireSeatPoints[npc.fireSeatIndex]?.heading,
          gateDutyState:
            npc.index === gateCloserIndex
              ? gateOpeningPending ? "open-gate" : "close-gate"
              : npc.profession === "artisan" && npc.index === artisanRepairIndex
                ? "repair-gate"
                : null,
          gateRepairTaskId:
            npc.index === artisanRepairIndex ? gateRepairTaskId : null,
          wallPatrolMode:
            Boolean(
              npc.homeCastleId
                ? npc.garrisonLevel === "wall"
                : npc.groundY >= wallTopY - 0.1 &&
                  npc.wallSide >= 0
            ),
          wallPatrolRouteIndex: npc.wallPatrolRouteIndex,
          wallPatrolDirection: npc.wallPatrolDirection,
          groundLockedY:
            (npc.homeCastleId
              ? npc.garrisonLevel === "wall"
              : npc.groundY >= wallTopY - 0.1)
              ? npc.groundY
              : null,
          centralWallRoute:
            npc.groundY >= wallTopY - 0.1 &&
            npc.wallSide >= 0
              ? wallPatrolRoute
              : undefined,
          castleTarget: getOffscreenCastleTarget(npc),
        })),
    });
  }
}

function getOffscreenCastleTarget(npc) {
  if (npc.index === gateCloserIndex) {
    return { x: 0, z: gateControlZ, attackRadius: 0 };
  }
  if (
    npc.aiState === "close-gate" ||
    npc.aiState === "open-gate"
  ) {
    return { x: 0, z: gateControlZ, attackRadius: 0 };
  }
  if (npc.profession === "artisan" && npc.index === artisanRepairIndex) {
    return { x: 0, z: gateControlZ, attackRadius: 0 };
  }
  if (!npc.targetCastleId || npc.occupationGarrison) return null;
  if (
    npc.factionExpedition &&
    npc.sourceCastleId &&
    (
      !npc.factionDeparted ||
      elapsed < npc.factionAttackReadyAt
    )
  ) {
    return {
      ...getExpeditionSourceExitTarget(npc.sourceCastleId),
      attackRadius: 0,
      entryTarget: true,
    };
  }
  if (npc.targetCastleId === "central") {
    return getCentralSiegeTarget(npc, npc.enteredCity);
  }
  const castle = outlyingCastlesById.get(npc.targetCastleId);
  if (!castle) return null;
  if (npc.enteredCity) {
    return {
      ...getOutlyingHallAttackPosition(
        castle,
        npc.gateAttackSlot,
        castleAttackColumnCount,
        castleAttackSlotSpacing,
        castleAttackRankSpacing,
      ),
      attackRadius: 1.25,
    };
  }
  if (castle.gateHealth > 0 && castle.gateOpenAmount < 0.95) {
    if (shouldApproachOutlyingGateFromRamp(castle, npc)) {
      return {
        ...getOutlyingRampApproachPosition(castle, npc),
        attackRadius: 0,
        stagingTarget: true,
      };
    }
    return {
      ...getOutlyingGateAttackPosition(
        castle,
        npc.gateAttackSlot,
        gateAttackColumnCount,
        gateAttackSlotSpacing,
        gateAttackRankSpacing,
      ),
      attackRadius: 1.4,
    };
  }
  if (shouldApproachOutlyingGateFromRamp(castle, npc)) {
    return {
      ...getOutlyingRampApproachPosition(castle, npc),
      attackRadius: 0,
      stagingTarget: true,
    };
  }
  return {
    ...getOutlyingWorldPosition(
      castle,
      0,
      -castle.wallHalfExtent + 8,
    ),
    attackRadius: 0,
    entryTarget: true,
  };
}

function getCentralSiegeTarget(npc, enteredCity) {
  if (enteredCity) {
    const target = getBanditHallTarget(npc);
    return { ...target, attackRadius: 1.25 };
  }
  if (!gateDestroyed && gateOpenAmount < 0.95) {
    const position = getGateAttackPosition(npc);
    return { x: position.targetX, z: position.targetZ, attackRadius: 1.4 };
  }
  return { x: 0, z: gateZ + 8, attackRadius: 0, entryTarget: true };
}

function getCentralPostCombatSiegeTarget(npc) {
  if (
    !npc.alive ||
    (npc.role !== "soldier" && npc.role !== "bandit") ||
    getNPCFaction(npc) === "lord" ||
    getNPCFaction(npc) === castleOwner ||
    Math.abs(npc.x) > wallEdge + 48 ||
    Math.abs(npc.z) > wallEdge + 48
  ) return null;
  return getCentralSiegeTarget(npc, isPhysicallyInsideCity(npc));
}

function getNPCRangedVisionRange(npc) {
  let height = 0;
  if (isOnWall(npc)) {
    height = Math.max(
      0,
      npc.groundY - getTerrainHeight(npc.x, npc.z),
    );
  } else if (isOutlyingWallGarrison(npc)) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    if (castle) {
      height = Math.max(
        0,
        npc.groundY -
          (castle.groundY + castle.foundationHeight),
      );
    }
  }
  const heightBonus = height * npcRangedHeightBonusPerMeter;
  return Math.max(
    0,
    wallRangedDayVisionRange +
      heightBonus -
      nightStrength * npcNightVisionReduction,
  );
}

function isOutlyingWallGarrison(npc) {
  return Boolean(
    npc?.homeCastleId &&
    npc.garrisonLevel === "wall"
  );
}

function getNPCVisionRangeMultiplier() {
  return Math.max(
    0,
    (
      wallRangedDayVisionRange -
      nightStrength * npcNightVisionReduction
    ) / wallRangedDayVisionRange,
  );
}

function getNPCVisibilityRange(target) {
  if (
    nightStrength <= 0.12 ||
    !target?.alive ||
    !isPositionIlluminated(
      target.x,
      target.z,
      target.groundY + target.scale,
    )
  ) return 0;
  return illuminatedVisibilityRange;
}

function getNPCTargetVisionRange(npc, target, baseRange) {
  return baseRange + getNPCVisibilityRange(target);
}

function getNPCAttackRange(npc, target) {
  return npc.weaponType >= 2
    ? getNPCBaseVisionRange(npc)
    : getNPCTargetVisionRange(
        npc,
        target,
        getNPCBaseVisionRange(npc),
      );
}

function isOnWall(npc) {
  return (
    (npc.role === "soldier" || npc.occupationGarrison) &&
    npc.groundY >= wallTopY - 0.1
  );
}

function isFortificationSoldierClass(npc) {
  return (
    npc.role === "soldier" ||
    npc.role === "bandit" ||
    npc.occupationGarrison
  );
}

function isSoldierOnFortificationTower(npc) {
  if (!isFortificationSoldierClass(npc)) return false;
  if (isOnWall(npc)) {
    for (const tower of towerPositions) {
      if (
        Math.hypot(npc.x - tower.x, npc.z - tower.z) <=
          towerOuterRadius + npcCollisionRadius
      ) return true;
    }
  }
  if (npc.homeCastleId) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    if (
      castle &&
      Math.abs(npc.groundY - castle.wallWalkHeight) <= 0.12
    ) {
      const dx = npc.x - castle.x;
      const dz = npc.z - castle.z;
      const localX =
        castle.rotationCosine * dx -
        castle.rotationSine * dz;
      const localZ =
        castle.rotationSine * dx +
        castle.rotationCosine * dz;
      const towerHalfWidth =
        castle.towerHalfWidth + npcCollisionRadius;
      for (const towerX of [-castle.wallHalfExtent, castle.wallHalfExtent]) {
        for (const towerZ of [-castle.wallHalfExtent, castle.wallHalfExtent]) {
          if (
            Math.abs(localX - towerX) <= towerHalfWidth &&
            Math.abs(localZ - towerZ) <= towerHalfWidth
          ) return true;
        }
      }
    }
  }
  return false;
}

function isRangedSoldierOnWall(npc) {
  if (!isFortificationSoldierClass(npc)) return false;
  if (
    npc.primaryWeaponType < 2 &&
    npc.weaponType < 2
  ) return false;
  if (
    isWallWalkwayPosition(npc.x, npc.z) &&
    npc.groundY >= wallTopY - 0.1
  ) return true;
  for (const castle of outlyingCastles) {
    if (Math.abs(npc.groundY - castle.wallWalkHeight) > 0.12) continue;
    const dx = npc.x - castle.x;
    const dz = npc.z - castle.z;
    const localX =
      castle.rotationCosine * dx -
      castle.rotationSine * dz;
    const localZ =
      castle.rotationSine * dx +
      castle.rotationCosine * dz;
    const extent = castle.wallHalfExtent;
    const halfWidth = castle.wallWalkwayHalfWidth + 0.2;
    if (
      (
        Math.abs(localX) <= extent + halfWidth &&
        Math.abs(localZ) >= extent - halfWidth &&
        Math.abs(localZ) <= extent + halfWidth
      ) ||
      (
        Math.abs(localZ) <= extent + halfWidth &&
        Math.abs(localX) >= extent - halfWidth &&
        Math.abs(localX) <= extent + halfWidth
      )
    ) return true;
  }
  return false;
}

function getNPCDefense(npc) {
  return (npc.defense ?? 0) + (
    isSoldierOnFortificationTower(npc) ||
    isRangedSoldierOnWall(npc)
      ? 2
      : 0
  );
}

function isNPCOnWallLevel(npc) {
  return npc.groundY >= wallTopY - 0.06;
}

function isWallWalkwayPosition(x, z) {
  const stairHeight = getNPCStairSurfaceHeight(x, z);
  if (stairHeight !== null && stairHeight >= wallTopY - 0.1) {
    return true;
  }
  const wallSurfaceSupport = (wallThickness + 2 * fortificationScale) / 2;
  return (
    (
      Math.abs(x) <= wallEdge + wallSurfaceSupport &&
      (
        Math.abs(z + wallEdge) <= wallSurfaceSupport ||
        Math.abs(z - wallEdge) <= wallSurfaceSupport
      )
    ) ||
    (
      Math.abs(z) <= wallEdge + wallSurfaceSupport &&
      (
        Math.abs(x + wallEdge) <= wallSurfaceSupport ||
        Math.abs(x - wallEdge) <= wallSurfaceSupport
      )
    ) ||
    (
      Math.abs(x) <= gateHalfWidth &&
      Math.abs(z + wallEdge) <= wallThickness / 2 + gateUnit / 2
    )
  );
}

function getNPCGroundHeightAt(npc, x, z) {
  if (npc.homeCastleId) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    if (castle) {
      if (npc.garrisonLevel === "wall") {
        return getOutlyingCastleGarrisonSurface(
          castle,
          x,
          z,
          npc.garrisonLevel,
        );
      }
      const rampHeight = getOutlyingCastleRampHeight(
        x,
        z,
        npc.groundY,
      );
      if (rampHeight !== null) return rampHeight;
      const local = getOutlyingCastleLocalPosition(castle, x, z);
      if (
        Math.abs(local.x) <= 34 &&
        Math.abs(local.z) <= 34
      ) {
        return castle.groundY + castle.foundationHeight;
      }
    }
  }
  const stairHeight = getNPCStairSurfaceHeight(x, z);
  if (stairHeight !== null) {
    return stairHeight;
  }

  if (npc.groundY >= wallTopY - 0.25) {
    const wallSurfaceSupport = (wallThickness + 2 * fortificationScale) / 2;
    const onNorthOrSouthWall =
      Math.abs(x) <= wallEdge + wallSurfaceSupport &&
      (Math.abs(z + wallEdge) <= wallSurfaceSupport ||
        Math.abs(z - wallEdge) <= wallSurfaceSupport);
    const onEastOrWestWall =
      Math.abs(z) <= wallEdge + wallSurfaceSupport &&
      (Math.abs(x + wallEdge) <= wallSurfaceSupport ||
        Math.abs(x - wallEdge) <= wallSurfaceSupport);
    if (onNorthOrSouthWall || onEastOrWestWall) return wallTopY;
  }
  const outlyingRampHeight = getOutlyingCastleRampHeight(
    x,
    z,
    npc.groundY,
  );
  let groundHeight = Math.max(
    getTerrainHeight(x, z),
    outlyingRampHeight ?? -Infinity,
  );
  const radius = npcCollisionRadius * npc.scale;
  for (const box of getNearbyStructureCollisionBoxes(x, z, radius)) {
    if (!box.walkableSurface) continue;
    const maxY = box.roofSurface ? getCollisionBoxYBounds(box, x).maxY : box.maxY;
    if (
      maxY > groundHeight &&
      maxY <= npc.groundY + 0.08 &&
      overlapsCollisionBoxXZ(box, x, z, radius)
    ) {
      groundHeight = maxY;
    }
  }
  return groundHeight;
}

function isOnOutlyingCastleRamp(x, z) {
  for (const castle of outlyingCastles) {
    const deltaX = x - castle.x;
    const deltaZ = z - castle.z;
    const localX =
      castle.rotationCosine * deltaX -
      castle.rotationSine * deltaZ;
    const localZ =
      castle.rotationSine * deltaX +
      castle.rotationCosine * deltaZ;
    const startZ = castle.ramp.centerZ - castle.ramp.length / 2;
    const endZ = castle.ramp.centerZ + castle.ramp.length / 2;
    if (
      Math.abs(localX) <= castle.ramp.width / 2 &&
      localZ >= startZ - 0.3 &&
      localZ <= endZ + 0.6
    ) {
      return true;
    }
  }
  return false;
}

function getOutlyingCastleRampHeight(x, z, actorY = null) {
  let height = null;
  for (const castle of outlyingCastles) {
    const deltaX = x - castle.x;
    const deltaZ = z - castle.z;
    if (Math.abs(deltaX) > 70 || Math.abs(deltaZ) > 70) continue;
    const cosine = castle.rotationCosine;
    const sine = castle.rotationSine;
    const localX = cosine * deltaX - sine * deltaZ;
    const localZ = sine * deltaX + cosine * deltaZ;
    const inGatePassage =
      Math.abs(localX) < 3.6 &&
      Math.abs(localZ + 30) <= 4.2;
    const gateWalkwayHeight = getOutlyingCastleGateWalkwayHeight(
      castle,
      localX,
      localZ,
      actorY,
    );
    if (gateWalkwayHeight !== null) {
      height = height === null
        ? gateWalkwayHeight
        : Math.max(height, gateWalkwayHeight);
      continue;
    }
    const rampTopZ = castle.ramp.centerZ + castle.ramp.length / 2;
    const onRampGateBridge =
      Math.abs(localX) <= castle.ramp.width / 2 &&
      localZ > rampTopZ + 0.001 &&
      localZ <= -25.8;
    const actorOnWallLevel =
      Number.isFinite(actorY) &&
      actorY >= castle.wallWalkHeight -
        (castle.wallWalkHeight - castle.groundY - castle.foundationHeight) / 2;
    if (!actorOnWallLevel && onRampGateBridge) {
      const candidate = castle.groundY + castle.foundationHeight;
      height = height === null ? candidate : Math.max(height, candidate);
      continue;
    }
    const onStairLandingBridge =
      isOutlyingStairLandingBridgeInCastle(castle, localX, localZ);
    for (const stair of castle.stairs) {
      const fixedPosition = stair.axis === "x" ? localZ : localX;
      const alongPosition = stair.axis === "x" ? localX : localZ;
      if (
        Math.abs(fixedPosition - stair.landing.fixed) <=
          stair.landing.span / 2 + playerCollisionRadius &&
        (
          (stair.direction > 0 &&
            alongPosition >= stair.end - stair.run * 0.5 &&
            alongPosition <= stair.landing.along + stair.width / 2) ||
          (stair.direction < 0 &&
            alongPosition <= stair.end + stair.run * 0.5 &&
            alongPosition >= stair.landing.along - stair.width / 2)
        )
      ) {
        height = height === null
          ? castle.wallWalkHeight
          : Math.max(height, castle.wallWalkHeight);
        continue;
      }
      const stairDistance = (alongPosition - stair.start) * stair.direction;
      if (
        Math.abs(fixedPosition - stair.fixed) > stair.width / 2 ||
        stairDistance < 0 ||
        stairDistance > stair.run * stair.count
      ) {
        continue;
      }

      const stairIndex = THREE.MathUtils.clamp(
        Math.floor(stairDistance / stair.run),
        0,
        stair.count - 1,
      );
      const candidate =
        castle.groundY +
        castle.foundationHeight +
        (stairIndex + 1) * stair.rise;
      height = height === null ? candidate : Math.max(height, candidate);
    }
    if (height !== null) continue;
    const onNorthOrSouthWalkway =
      Math.abs(localX) <= castle.wallHalfExtent + 3 &&
      Math.min(
        Math.abs(localZ + castle.wallHalfExtent),
        Math.abs(localZ - castle.wallHalfExtent),
      ) <= castle.wallWalkwayHalfWidth;
    const onEastOrWestWalkway =
      Math.abs(localZ) <= castle.wallHalfExtent + 3 &&
      Math.min(
        Math.abs(localX + castle.wallHalfExtent),
        Math.abs(localX - castle.wallHalfExtent),
      ) <= castle.wallWalkwayHalfWidth;
    if (!inGatePassage && (onNorthOrSouthWalkway || onEastOrWestWalkway)) {
      height = height === null
        ? castle.wallWalkHeight
        : Math.max(height, castle.wallWalkHeight);
      continue;
    }
    const platformExtent = 34;
    if (
      Math.abs(localX) <= platformExtent &&
      Math.abs(localZ) <= platformExtent
    ) {
      const candidate = castle.groundY + castle.foundationHeight;
      height = height === null ? candidate : Math.max(height, candidate);
      continue;
    }
    const startZ = castle.ramp.centerZ - castle.ramp.length / 2;
    const endZ = castle.ramp.centerZ + castle.ramp.length / 2;
    if (
      Math.abs(localX) > castle.ramp.width / 2 ||
      localZ < startZ ||
      localZ > endZ
    ) {
      continue;
    }
    const progress = THREE.MathUtils.clamp(
      (localZ - startZ) / castle.ramp.length,
      0,
      1,
    );
    const candidate =
      castle.ramp.bottomGroundY + castle.ramp.rise * progress;
    height = height === null ? candidate : Math.max(height, candidate);
  }
  return height;
}

function syncNPCGroundHeight(npc) {
  if (isOutlyingWallGarrison(npc)) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    if (castle) {
      const previousX = npc.x;
      const previousZ = npc.z;
      const constrained = constrainOutlyingCastleWallPoint(
        castle,
        npc.x,
        npc.z,
      );
      npc.x = constrained.x;
      npc.z = constrained.z;
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
    }
  }
  const stairHeight = getNPCStairSurfaceHeight(npc.x, npc.z);
  if (stairHeight !== null || isWallWalkwayPosition(npc.x, npc.z)) {
    npc.groundY = getNPCGroundHeightAt(npc, npc.x, npc.z);
    return;
  }
  npc.groundY = getNPCGroundHeightAt(npc, npc.x, npc.z);
}

function isNPCGroundTransitionWalkable(
  npc,
  startX,
  startZ,
  endX,
  endZ,
) {
  const startHeight = getNPCGroundHeightAt(npc, startX, startZ);
  const endHeight = getNPCGroundHeightAt(npc, endX, endZ);
  if (
    npc.homeCastleId ||
    isOnOutlyingCastleRamp(startX, startZ) ||
    isOnOutlyingCastleRamp(endX, endZ)
  ) {
    const distance = Math.hypot(endX - startX, endZ - startZ);
    const samples = Math.max(1, Math.ceil(distance / 0.2));
    let previousHeight = startHeight;
    for (let sample = 1; sample <= samples; sample += 1) {
      const progress = sample / samples;
      const nextHeight = getNPCGroundHeightAt(
        npc,
        THREE.MathUtils.lerp(startX, endX, progress),
        THREE.MathUtils.lerp(startZ, endZ, progress),
      );
      if (
        Math.abs(nextHeight - previousHeight) >
          terrainDefaults.maxStepHeight
      ) {
        return false;
      }
      previousHeight = nextHeight;
    }
    return true;
  }
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const wallTransition =
    Math.abs(startHeight - endHeight) > 0.25 &&
    (
      startHeight >= wallTopY - 0.1 ||
      endHeight >= wallTopY - 0.1
    );
  const stairTransition =
    getNPCStairSurfaceHeight(startX, startZ) !== null ||
    getNPCStairSurfaceHeight(endX, endZ) !== null;
  if (wallTransition && !stairTransition) return false;
  if (stairTransition) {
    const heightChange = endHeight - startHeight;
    const maximumRise = 0.72 * Math.max(distance, 0.08) + 0.06;
    const maximumDrop = 1.65 * Math.max(distance, 0.08) + 0.18;
    return heightChange >= -maximumDrop && heightChange <= maximumRise;
  }
  if (
    startHeight >= wallTopY - 0.25 &&
    endHeight >= wallTopY - 0.25 &&
    isWallWalkwayPosition(startX, startZ) &&
    isWallWalkwayPosition(endX, endZ)
  ) {
    return Math.abs(endHeight - startHeight) <= terrainDefaults.maxStepHeight;
  }
  if (
    startHeight >= wallTopY - 0.25 ||
    endHeight >= wallTopY - 0.25
  ) {
    return false;
  }
  return terrainSystem.isTransitionWalkable(startX, startZ, endX, endZ);
}

function hasDynamicNPCObstacle(npc, x, z, groundY, clearance = 0.18) {
  const radius = npcCollisionRadius * npc.scale + clearance;
  const height = npcCollisionHeight * npc.scale;
  const npcTop = groundY + height;
  const searchRadius = radius + npcCollisionRadius * 1.1;
  const minCellX = Math.floor((x - searchRadius) / npcCollisionCellSize);
  const maxCellX = Math.floor((x + searchRadius) / npcCollisionCellSize);
  const minCellZ = Math.floor((z - searchRadius) / npcCollisionCellSize);
  const maxCellZ = Math.floor((z + searchRadius) / npcCollisionCellSize);
  for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
      const cell = npcCollisionGrid.get(`${cellX}:${cellZ}`);
      if (!cell) continue;
      for (const other of cell) {
        if (other === npc || !other.alive) continue;
        if (
          npc.factionExpedition &&
          other.factionExpedition &&
          getNPCFaction(other) === getNPCFaction(npc) &&
          (
            npc.sourceCastleId === other.sourceCastleId ||
            (
              npc.factionDeparted &&
              other.factionDeparted
            )
          )
        ) continue;
        const otherHeight = npcCollisionHeight * other.scale;
        if (
          npcTop <= other.groundY ||
          groundY >= other.groundY + otherHeight
        ) continue;
        const minimumDistance = radius + npcCollisionRadius * other.scale;
        if (
          (x - other.x) * (x - other.x) +
            (z - other.z) * (z - other.z) <
          minimumDistance * minimumDistance
        ) return true;
      }
    }
  }
  return false;
}

function isCentralGroundPatrol(npc) {
  return (npc.aiState === "solo-patrol" || npc.aiState === "city-patrol") &&
    npc.groundY < wallTopY - 0.1 &&
    isCastleDefender(npc) &&
    (npc.role === "soldier" || npc.role === "bandit");
}

function isGroundPatrol(npc) {
  return npc.homeCastleId
    ? !npc.targetCastleId &&
      npc.garrisonLevel === "ground" && npc.aiState === "outlying-ground-patrol"
    : isCentralGroundPatrol(npc);
}

function getPatrolBuildingBoxes(npc) {
  return outlyingCastlesById.get(npc.homeCastleId)
    ?.patrolBuildingBoxes ?? centralPatrolBuildingBoxes;
}

function getOutlyingGarrisonInterior(npc) {
  return npc.garrisonLevel === "ground"
    ? outlyingCastlesById.get(npc.homeCastleId)?.garrisonInterior ?? null
    : null;
}

function isNPCNavigationPositionWalkable(
  npc, x, z, avoidPatrolBuildings = isGroundPatrol(npc),
  originX = npc.x, originZ = npc.z,
) {
  const radius = npcCollisionRadius * npc.scale + npcObstaclePadding;
  const height = npcCollisionHeight * npc.scale;
  const onWallLevel = npc.groundY >= wallTopY - 0.1;
  if (
    avoidPatrolBuildings &&
    hitsPatrolBuilding(getPatrolBuildingBoxes(npc), x, z, radius, originX, originZ)
  ) return false;
  if (!onWallLevel && overlapsStairArea(x, z, radius)) return false;
  const groundY = getNPCGroundHeightAt(npc, x, z);
  const inOutlyingGate =
    isOutlyingCastleGatePassage(x, z, groundY, height);
  const stairHeight = getNPCStairSurfaceHeight(x, z);
  if (
    stairHeight !== null &&
    !(onWallLevel && stairHeight >= wallTopY - 0.1)
  ) {
    return !(
      hitsTower(x, z, groundY, height, radius) ||
      hitsCollisionBoxes(
        stairRailingCollisionBoxes,
        x,
        z,
        groundY,
        height,
        radius,
      ) ||
      hitsCollisionBoxes(
        stairWallCollisionBoxes,
        x,
        z,
        groundY,
        height,
        radius,
      )
    );
  }
  return !(
    hitsOutlyingCastleGate(x, z, groundY, height, radius) ||
    hitsCityWall(x, z, groundY, height, radius) ||
    hitsTower(x, z, groundY, height, radius) ||
    hitsWallCrenels(x, z, groundY, height, radius) ||
    (!onWallLevel && hitsStairRailings(x, z, groundY, height, radius)) ||
    (!inOutlyingGate && hitsCollisionBoxes(
      getNearbyStructureCollisionBoxes(x, z),
      x,
      z,
      groundY,
      height,
      radius,
    ))
  );
}

function isOutlyingCastleGatePassage(x, z, y, height) {
  for (const castle of outlyingCastles) {
    const deltaX = x - castle.x;
    const deltaZ = z - castle.z;
    if (Math.abs(deltaX) > 55 || Math.abs(deltaZ) > 55) continue;
    const cosine = castle.rotationCosine;
    const sine = castle.rotationSine;
    const localX = cosine * deltaX - sine * deltaZ;
    const localZ = sine * deltaX + cosine * deltaZ;
    if (
      Math.abs(localX) < 3.6 &&
      localZ >= castle.ramp.centerZ + castle.ramp.length / 2 - 0.6 &&
      localZ <= -25.8 &&
      y + height <= castle.groundY + castle.foundationHeight + 6.0 &&
      y + height > Math.min(
        castle.groundY,
        castle.ramp.bottomGroundY,
      ) &&
      (
        castle.gateDestroyed ||
        castle.gateOpenAmount >= 0.95
      )
    ) {
      return true;
    }

  }
  return false;
}

function isOutlyingStairLandingBridgeInCastle(castle, localX, localZ) {
  for (const stair of castle.stairs) {
    const fixedPosition = stair.axis === "z" ? localX : localZ;
    const alongPosition = stair.axis === "z" ? localZ : localX;
    const wallFixed = Math.sign(stair.fixed) * castle.wallHalfExtent;
    if (
      Math.abs(alongPosition - stair.landing.along) <=
        stair.width / 2 + playerCollisionRadius + 0.2 &&
      fixedPosition >=
        Math.min(stair.fixed, wallFixed) - stair.width / 2 &&
      fixedPosition <=
        Math.max(stair.fixed, wallFixed) + stair.width / 2
    ) {
      return true;
    }
  }
  return false;
}

function isOutlyingStairLandingBridge(x, z) {
  for (const castle of outlyingCastles) {
    const deltaX = x - castle.x;
    const deltaZ = z - castle.z;
    if (Math.abs(deltaX) > 35 || Math.abs(deltaZ) > 35) continue;
    const localX =
      castle.rotationCosine * deltaX -
      castle.rotationSine * deltaZ;
    const localZ =
      castle.rotationSine * deltaX +
      castle.rotationCosine * deltaZ;
    if (isOutlyingStairLandingBridgeInCastle(castle, localX, localZ)) {
      return true;
    }
  }
  return false;
}

function isNPCNavigationStepWalkable(
  npc, startX, startZ, endX, endZ, avoidPatrolBuildings = isGroundPatrol(npc),
) {
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const samples = Math.ceil(distance / (npcNavigationCellSize * 0.5));
  let previousX = startX;
  let previousZ = startZ;
  for (let sample = 1; sample <= samples; sample += 1) {
    const progress = sample / samples;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    if (
      !isNPCNavigationPositionWalkable(npc, x, z, avoidPatrolBuildings, previousX, previousZ) ||
      !isNPCGroundTransitionWalkable(npc, previousX, previousZ, x, z)
    ) {
      return false;
    }
    previousX = x;
    previousZ = z;
  }
  return true;
}

function getNPCNavigationBlockReason(npc, startX, startZ, endX, endZ) {
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const samples = Math.max(1, Math.ceil(distance / (npcNavigationCellSize * 0.5)));
  let previousX = startX;
  let previousZ = startZ;
  for (let sample = 1; sample <= samples; sample += 1) {
    const progress = sample / samples;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    const groundY = getNPCGroundHeightAt(npc, x, z);
    const radius = npcCollisionRadius * npc.scale + npcObstaclePadding;
    const height = npcCollisionHeight * npc.scale;
    const reason =
      !isNPCNavigationPositionWalkable(npc, x, z) ? "position" :
      !isNPCGroundTransitionWalkable(npc, previousX, previousZ, x, z) ? "height" :
      null;
    if (reason) {
      return {
        x,
        z,
        groundY,
        reason,
        wall: hitsCityWall(x, z, groundY, height, radius),
        tower: hitsTower(x, z, groundY, height, radius),
        crenels: hitsWallCrenels(x, z, groundY, height, radius),
        stairs: hitsStairRailings(x, z, groundY, height, radius),
        courtyard: hitsCollisionBoxes(
          getNearbyStructureCollisionBoxes(x, z),
          x,
          z,
          groundY,
          height,
          radius,
        ),
      };
    }
    previousX = x;
    previousZ = z;
  }
  return null;
}

function isNPCNavigationStepClear(npc, startX, startZ, endX, endZ) {
  const distance = Math.hypot(endX - startX, endZ - startZ);
  const samples = Math.max(1, Math.ceil(distance / (npcNavigationCellSize * 0.5)));
  let previousX = startX;
  let previousZ = startZ;
  const avoidPatrolBuildings = isGroundPatrol(npc);
  for (let sample = 1; sample <= samples; sample += 1) {
    const progress = sample / samples;
    const x = startX + (endX - startX) * progress;
    const z = startZ + (endZ - startZ) * progress;
    const groundY = getNPCGroundHeightAt(npc, x, z);
    if (
      !isNPCNavigationPositionWalkable(npc, x, z, avoidPatrolBuildings, previousX, previousZ) ||
      !isNPCGroundTransitionWalkable(npc, previousX, previousZ, x, z) ||
      hasDynamicNPCObstacle(npc, x, z, groundY, 0.08)
    ) {
      return false;
    }
    previousX = x;
    previousZ = z;
  }
  return true;
}

function findNPCPathOnMain(npc, targetX, targetZ) {
  const startCellX = Math.round(npc.x / npcNavigationCellSize);
  const startCellZ = Math.round(npc.z / npcNavigationCellSize);
  const goalCellX = Math.round(targetX / npcNavigationCellSize);
  const goalCellZ = Math.round(targetZ / npcNavigationCellSize);
  const margin = npcNavigationSearchMargin;
  const minCellX = Math.min(startCellX, goalCellX) - margin;
  const maxCellX = Math.max(startCellX, goalCellX) + margin;
  const minCellZ = Math.min(startCellZ, goalCellZ) - margin;
  const maxCellZ = Math.max(startCellZ, goalCellZ) + margin;
  const walkability = new Map();
  const getKey = (cellX, cellZ) => `${cellX}:${cellZ}`;
  const isCellWalkable = (cellX, cellZ) => {
    if (
      cellX < minCellX ||
      cellX > maxCellX ||
      cellZ < minCellZ ||
      cellZ > maxCellZ
    ) {
      return false;
    }
    const key = getKey(cellX, cellZ);
    if (!walkability.has(key)) {
      const x = cellX * npcNavigationCellSize;
      const z = cellZ * npcNavigationCellSize;
      walkability.set(
        key,
        isNPCNavigationPositionWalkable(npc, x, z),
      );
    }
    return walkability.get(key);
  };
  const findNearbyWalkableCell = (worldX, worldZ, centerX, centerZ, radius, fromX, fromZ) => {
    let nearest = null;
    let nearestDistance = Infinity;
    for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
      for (let offsetZ = -radius; offsetZ <= radius; offsetZ += 1) {
        const cellX = centerX + offsetX;
        const cellZ = centerZ + offsetZ;
        if (!isCellWalkable(cellX, cellZ)) continue;
        const cellWorldX = cellX * npcNavigationCellSize;
        const cellWorldZ = cellZ * npcNavigationCellSize;
        if (
          fromX !== null &&
          !isNPCNavigationStepWalkable(npc, fromX, fromZ, cellWorldX, cellWorldZ)
        ) {
          continue;
        }
        const distance = Math.hypot(cellWorldX - worldX, cellWorldZ - worldZ);
        if (distance < nearestDistance) {
          nearest = { x: cellX, z: cellZ };
          nearestDistance = distance;
        }
      }
    }
    return nearest;
  };
  const start = findNearbyWalkableCell(
    npc.x,
    npc.z,
    startCellX,
    startCellZ,
    4,
    npc.x,
    npc.z,
  );
  const goal = findNearbyWalkableCell(
    targetX,
    targetZ,
    goalCellX,
    goalCellZ,
    3,
    null,
    null,
  );
  if (!start || !goal) return [];

  const startKey = getKey(start.x, start.z);
  const goalKey = getKey(goal.x, goal.z);
  if (startKey === goalKey) return [];
  const open = [];
  const cameFrom = new Map();
  const bestCost = new Map([[startKey, 0]]);
  const heuristic = (cellX, cellZ) => {
    const distanceX = Math.abs(cellX - goal.x);
    const distanceZ = Math.abs(cellZ - goal.z);
    const diagonal = Math.min(distanceX, distanceZ);
    return distanceX + distanceZ + (Math.SQRT2 - 2) * diagonal;
  };
  const pushOpen = (node) => {
    let index = open.length;
    open.push(node);
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      if (open[parentIndex].priority <= node.priority) break;
      open[index] = open[parentIndex];
      index = parentIndex;
    }
    open[index] = node;
  };
  const popOpen = () => {
    const first = open[0];
    const last = open.pop();
    if (open.length > 0) {
      let index = 0;
      while (true) {
        const leftIndex = index * 2 + 1;
        const rightIndex = leftIndex + 1;
        if (leftIndex >= open.length) break;
        const smallerIndex =
          rightIndex < open.length && open[rightIndex].priority < open[leftIndex].priority
            ? rightIndex
            : leftIndex;
        if (open[smallerIndex].priority >= last.priority) break;
        open[index] = open[smallerIndex];
        index = smallerIndex;
      }
      open[index] = last;
    }
    return first;
  };
  const neighbors = [
    [-1, 0, 1],
    [1, 0, 1],
    [0, -1, 1],
    [0, 1, 1],
    [-1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [1, 1, Math.SQRT2],
  ];
  pushOpen({ x: start.x, z: start.z, cost: 0, priority: heuristic(start.x, start.z) });
  let expandedNodes = 0;
  let foundGoal = false;

  while (open.length > 0 && expandedNodes < npcNavigationMaxNodes) {
    const current = popOpen();
    const currentKey = getKey(current.x, current.z);
    if (current.cost !== bestCost.get(currentKey)) continue;
    if (currentKey === goalKey) {
      foundGoal = true;
      break;
    }
    expandedNodes += 1;
    for (const [offsetX, offsetZ, moveCost] of neighbors) {
      const nextX = current.x + offsetX;
      const nextZ = current.z + offsetZ;
      if (!isCellWalkable(nextX, nextZ)) continue;
      if (
        offsetX !== 0 &&
        offsetZ !== 0 &&
        (!isCellWalkable(current.x + offsetX, current.z) ||
          !isCellWalkable(current.x, current.z + offsetZ))
      ) {
        continue;
      }
      if (
        !isNPCNavigationStepWalkable(
          npc,
          current.x * npcNavigationCellSize,
          current.z * npcNavigationCellSize,
          nextX * npcNavigationCellSize,
          nextZ * npcNavigationCellSize,
        )
      ) {
        continue;
      }
      const nextKey = getKey(nextX, nextZ);
      const nextCost = current.cost + moveCost *
        roadCost(nextX * npcNavigationCellSize, nextZ * npcNavigationCellSize);
      if (nextCost >= (bestCost.get(nextKey) ?? Infinity)) continue;
      bestCost.set(nextKey, nextCost);
      cameFrom.set(nextKey, currentKey);
      pushOpen({
        x: nextX,
        z: nextZ,
        cost: nextCost,
        priority: nextCost + heuristic(nextX, nextZ),
      });
    }
  }

  if (!foundGoal) return [];
  const path = [];
  let currentKey = goalKey;
  while (currentKey !== startKey) {
    const [cellX, cellZ] = currentKey.split(":").map(Number);
    path.push({
      x: cellX * npcNavigationCellSize,
      z: cellZ * npcNavigationCellSize,
    });
    currentKey = cameFrom.get(currentKey);
    if (currentKey === undefined) return [];
  }
  path.reverse();
  return path;
}

function createNPCNavigationJob(npc, targetX, targetZ, offscreen = false) {
  const height = npcCollisionHeight * npc.scale;
  const radius = npcCollisionRadius * npc.scale + npcObstaclePadding;
  const onWallLevel = npc.groundY >= wallTopY - 0.1;
  const stairBoxes = onWallLevel
    ? []
    : [...stairExclusionBoxes, ...runtimeStairExclusionBoxes];
  const boxes = stairBoxes.concat([
    ...wallCollisionBoxes,
    ...stairRailingCollisionBoxes,
    ...stairSolidCollisionBoxes,
    ...stairWallCollisionBoxes,
    ...towerLintelCollisionBoxes,
    ...courtyardStructureCollisionBoxes,
  ].filter(
    (box) =>
      !treeObstacles.has(box) &&
      (
        !onWallLevel ||
        (
          box.maxY > npc.groundY + 0.02 &&
          box.minY < npc.groundY + height
        )
      ),
  ).map((box) => ({
    minX: box.minX,
    maxX: box.maxX,
    minZ: box.minZ,
    maxZ: box.maxZ,
    minY: box.minY,
    maxY: box.maxY,
    walkableSurface: box.walkableSurface === true,
    navigationFoundation: box.navigationFoundation === true,
    sceneObjectId: box.sceneObjectId,
  })));
  const patrolBuildingBoxes = getPatrolBuildingBoxes(npc);
  if (!offscreen && isGroundPatrol(npc)) {
    for (const box of patrolBuildingBoxes) {
      if (!blocksPatrolPosition(box, npc.x, npc.z, radius)) boxes.push(box);
    }
  }
  if (!gateDestroyed && gateOpenAmount < 0.95) {
    for (const door of gateDoors) {
      door.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(door);
      boxes.push({
        castleId: "central",
        minX: bounds.min.x,
        maxX: bounds.max.x,
        minZ: bounds.min.z,
        maxZ: bounds.max.z,
      });
    }
  }
  for (const castle of outlyingCastles) {
    if (
      castle.gateDestroyed ||
      castle.gateOpenAmount >= 0.95
    ) continue;
    for (const door of castle.gateDoors) {
      door.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(door);
      boxes.push({
        castleId: castle.id,
        minX: bounds.min.x,
        maxX: bounds.max.x,
        minZ: bounds.min.z,
        maxZ: bounds.max.z,
      });
    }
  }
  const obstacles = [];
  for (const tower of towerPositions) {
    obstacles.push({
      x: tower.x,
      z: tower.z,
      radius: onWallLevel
        ? towerRadiusAt(npc.groundY)
        : towerOuterRadius,
      innerRadius: onWallLevel
        ? Math.max(0, towerRadiusAt(npc.groundY) - towerInwardWallExtra)
        : 0,
      passageDirections: tower.passageDirections,
      passageHalfAngle: towerPassageHalfAngle,
    });
  }
  const doorRectangles = getCentralGateNavigationDoorRectangles();

  return {
    startX: npc.x,
    startZ: npc.z,
    goalX: targetX,
    goalZ: targetZ,
    radius,
    height,
    cellSize: npcNavigationCellSize,
    maxNodes: npcNavigationMaxNodes,
    maxMargin: npcNavigationSearchMargin,
    boxes,
    patrolBuildingBoxes: offscreen ? patrolBuildingBoxes : undefined,
    obstacles,
    doorRectangles,
    walkableSurfaces: outlyingCastles.flatMap(
      getOutlyingCastleNavigationSurfaces,
    ),
    garrisonInterior: getOutlyingGarrisonInterior(npc),
    lineOfSightBoxes: npc.homeCastleId && npc.garrisonLevel === "ground"
      ? getLineOfSightBoxes().filter((box) =>
          !box.syntheticOutlyingGateWall ||
          box.fortificationCastleId !== npc.homeCastleId
        )
      : getLineOfSightBoxes(),
    centralTowerLineOfSight: offscreen ? centralTowerLineOfSight : undefined,
    terrain: terrainSystem.navigationProfile,
  };
}

function getCentralGateNavigationDoorRectangles() {
  return gateDestroyed || gateTargetOpenAmount > 0.5
    ? []
    : gateDoors.map((door) => {
        const localCenterX = -door.userData.side * gateLeafWidth / 2;
        const cosine = Math.cos(door.rotation.y);
        const sine = Math.sin(door.rotation.y);
        return {
          x: door.position.x + cosine * localCenterX,
          z: door.position.z - sine * localCenterX,
          halfWidth: gateLeafWidth / 2,
          halfDepth: gateDoorDepth / 2 + 0.48 * gateUnit,
          rotation: door.rotation.y,
        };
      });
}

let cachedLineOfSightBoxes = null;
let cachedDynamicGateLineOfSightBoxes = [];
let cachedDynamicGateLineOfSightKey = "";
function getLineOfSightBoxes() {
  if (cachedLineOfSightBoxes) return cachedLineOfSightBoxes;
  const centralWalls = new Set(wallCollisionBoxes);
  const courtyardStructures = new Set(courtyardStructureCollisionBoxes);
  cachedLineOfSightBoxes = [
      ...wallCollisionBoxes.filter((box) => box.minY < wallTopY),
      ...stairRailingCollisionBoxes,
      ...stairSolidCollisionBoxes,
      ...stairWallCollisionBoxes,
      ...towerLintelCollisionBoxes,
      ...courtyardStructureCollisionBoxes,
    ].filter((box) => !treeObstacles.has(box) && blocksRangedLineOfSight(box))
      .map((box) => ({
        minX: box.minX,
        maxX: box.maxX,
        minY: box.minY,
        maxY: box.maxY,
        minZ: box.minZ,
        maxZ: box.maxZ,
        fortificationCastleId: centralWalls.has(box)
          ? "central"
          : box.fortificationCastleId,
        courtyardStructure: courtyardStructures.has(box),
        sceneObjectId: box.sceneObjectId,
      }));
  for (const castle of outlyingCastles) {
    const extent = castle.wallHalfExtent;
    const thickness = 2;
    const baseY = castle.groundY + castle.foundationHeight;
    const wallY = baseY + 6.4;
    const segments = [
      { x: 0, z: -extent, width: extent * 2, depth: thickness * 2, gateWall: true },
      { x: 0, z: extent, width: extent * 2, depth: thickness * 2 },
      { x: -extent, z: 0, width: thickness * 2, depth: extent * 2 },
      { x: extent, z: 0, width: thickness * 2, depth: extent * 2 },
    ];
    for (const segment of segments) {
      const center = getOutlyingWorldPosition(castle, segment.x, segment.z);
      const halfWidth =
        Math.abs(castle.rotationCosine) * segment.width / 2 +
        Math.abs(castle.rotationSine) * segment.depth / 2;
      const halfDepth =
        Math.abs(castle.rotationSine) * segment.width / 2 +
        Math.abs(castle.rotationCosine) * segment.depth / 2;
      cachedLineOfSightBoxes.push({
        minX: center.x - halfWidth,
        maxX: center.x + halfWidth,
        minY: baseY,
        maxY: wallY,
        minZ: center.z - halfDepth,
        maxZ: center.z + halfDepth,
        fortificationCastleId: castle.id,
        syntheticOutlyingGateWall: segment.gateWall === true,
      });
    }
  }
  return cachedLineOfSightBoxes;
}

function getDynamicGateLineOfSightBoxes() {
  const cacheKey = [
    gateDestroyed ? 1 : 0,
    Math.round(gateOpenAmount * 20),
    ...outlyingCastles.map(
      (castle) =>
        `${castle.id}:${castle.gateDestroyed ? 1 : 0}:${Math.round(castle.gateOpenAmount * 20)}`,
    ),
  ].join("|");
  if (cacheKey === cachedDynamicGateLineOfSightKey) {
    return cachedDynamicGateLineOfSightBoxes;
  }
  cachedDynamicGateLineOfSightKey = cacheKey;
  const boxes = [];
  if (!gateDestroyed && gateOpenAmount < 0.95) {
    if (gateOpenAmount <= 0.1) {
      boxes.push({
        castleId: "central",
        minX: -gateHalfWidth,
        maxX: gateHalfWidth,
        minY: 0,
        maxY: gateDoorTopY,
        minZ: gateFaceZ - gateDoorDepth - 0.35,
        maxZ: gateFaceZ + gateDoorDepth + 0.35,
      });
    }
    for (const door of gateDoors) {
      door.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(door);
      boxes.push({
        castleId: "central",
        minX: bounds.min.x,
        maxX: bounds.max.x,
        minY: bounds.min.y,
        maxY: bounds.max.y,
        minZ: bounds.min.z,
        maxZ: bounds.max.z,
      });
    }
  }
  for (const castle of outlyingCastles) {
    if (castle.gateDestroyed || castle.gateOpenAmount >= 0.95) continue;
    const center = getOutlyingWorldPosition(
      castle,
      0,
      -castle.wallHalfExtent - 2.05,
    );
    const extentX =
      Math.abs(castle.rotationCosine) * 4.25 +
      Math.abs(castle.rotationSine) * 0.65;
    const extentZ =
      Math.abs(castle.rotationSine) * 4.25 +
      Math.abs(castle.rotationCosine) * 0.65;
    const groundY = castle.groundY + castle.foundationHeight;
    boxes.push({
      castleId: castle.id,
      minX: center.x - extentX,
      maxX: center.x + extentX,
      minY: groundY,
      maxY: groundY + 5.8,
      minZ: center.z - extentZ,
      maxZ: center.z + extentZ,
    });
    for (const door of castle.gateDoors) {
      door.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3().setFromObject(door);
      boxes.push({
        castleId: castle.id,
        minX: bounds.min.x,
        maxX: bounds.max.x,
        minY: bounds.min.y,
        maxY: bounds.max.y,
        minZ: bounds.min.z,
        maxZ: bounds.max.z,
      });
    }
  }
  cachedDynamicGateLineOfSightBoxes = boxes;
  return cachedDynamicGateLineOfSightBoxes;
}

function isBanditCampTravel(npc) {
  return Number.isInteger(npc.banditCampId) &&
    (npc.aiState === "village-raid" || npc.aiState === "camp-return");
}

function findNPCPath(npc, targetX, targetZ) {
  if (!npcPathWorker) {
    return [];
  }
  if (
    npc.navPathPending ||
    npcNavigationPendingCount >= npcNavigationWorkerLimit
  ) {
    return [];
  }

  const requestId = ++npcNavigationRequestId;
  npc.navPathPending = true;
  npc.navPathRequestId = requestId;
  npc.navPathRequestedAt = npc.debugTestBot ? performance.now() : null;
  npc.pendingNavTargetX = targetX;
  npc.pendingNavTargetZ = targetZ;
  npcNavigationPendingCount += 1;
  const distance = Math.hypot(targetX - npc.x, targetZ - npc.z);
  const segmentRatio = isBanditCampTravel(npc) && distance > 80
    ? 36 / distance
    : 1;
  npcPathWorker.postMessage({
    requestId,
    job: createNPCNavigationJob(
      npc,
      segmentRatio < 1 ? npc.x + (targetX - npc.x) * segmentRatio : targetX,
      segmentRatio < 1 ? npc.z + (targetZ - npc.z) * segmentRatio : targetZ,
    ),
  });
  return [];
}

function canNPCMoveTo(npc, x, z, ignorePlayer = false) {
  const bodyRadius = npcCollisionRadius * npc.scale;
  const radius = bodyRadius + npcObstaclePadding;
  const height = npcCollisionHeight * npc.scale;
  const onWallLevel = npc.groundY >= wallTopY - 0.1;
  const outlyingWallPatrol = Boolean(npc.homeCastleId && npc.garrisonLevel === "wall");
  if (
    isGroundPatrol(npc) &&
    hitsPatrolBuilding(getPatrolBuildingBoxes(npc), x, z, radius, npc.x, npc.z)
  ) return false;
  if (!onWallLevel && !outlyingWallPatrol && overlapsStairArea(x, z, radius)) return false;
  if (!isNPCGroundTransitionWalkable(npc, npc.x, npc.z, x, z)) return false;
  const groundY = getNPCGroundHeightAt(npc, x, z);
  const candidateGateBlocked = hitsGateDoor(x, z, groundY, height, radius);
  const currentGateBlocked = hitsGateDoor(npc.x, npc.z, npc.groundY, height, radius);
  const escapingGateOverlap =
    candidateGateBlocked &&
    currentGateBlocked &&
    Math.abs(x) < gateOpeningHalfWidth - radius &&
    Math.abs(z - gateFaceZ) > Math.abs(npc.z - gateFaceZ) + 0.001;
  if (
    (
      hitsCityWall(x, z, groundY, height, radius) &&
      !escapingGateOverlap
    ) ||
    hitsOutlyingCastleGate(x, z, groundY, height, radius) ||
    hitsTower(x, z, groundY, height, radius) ||
    hitsWallCrenels(x, z, groundY, height, radius) ||
    (!onWallLevel && !outlyingWallPatrol && hitsStairRailings(x, z, groundY, height, radius)) ||
    (!outlyingWallPatrol && hitsCollisionBoxes(
      getNearbyStructureCollisionBoxes(x, z),
      x,
      z,
      groundY,
      height,
      radius,
    ))
  ) {
    return false;
  }

  const npcTop = groundY + height;
  if (
    npc.profession === "citizen" &&
    npc.role === "civilian" &&
    npcCommutesOutsideCity(npc)
  ) {
    return true;
  }
  if (
    !ignorePlayer &&
    groundY < player.position.y + playerCollisionHeight &&
    npcTop > player.position.y
  ) {
    const playerDx = x - player.position.x;
    const playerDz = z - player.position.z;
    const minimumDistance = bodyRadius + playerCollisionRadius;
    if (playerDx * playerDx + playerDz * playerDz < minimumDistance * minimumDistance) return false;
  }

  const searchRadius = bodyRadius + npcCollisionRadius * 1.1;
  const minCellX = Math.floor((x - searchRadius) / npcCollisionCellSize);
  const maxCellX = Math.floor((x + searchRadius) / npcCollisionCellSize);
  const minCellZ = Math.floor((z - searchRadius) / npcCollisionCellSize);
  const maxCellZ = Math.floor((z + searchRadius) / npcCollisionCellSize);
  for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
      const cell = npcCollisionGrid.get(`${cellX}:${cellZ}`);
      if (!cell) continue;
      for (const other of cell) {
        if (other === npc || !other.alive) continue;
        const otherHeight = npcCollisionHeight * other.scale;
        if (npcTop <= other.groundY || groundY >= other.groundY + otherHeight) continue;
        const dx = x - other.x;
        const dz = z - other.z;
        const minimumDistance = bodyRadius + npcCollisionRadius * other.scale;
        const distanceSquared = dx * dx + dz * dz;
        if (distanceSquared >= minimumDistance * minimumDistance) continue;

        const previousX = npc.x - other.x;
        const previousZ = npc.z - other.z;
        const previousDistanceSquared = previousX * previousX + previousZ * previousZ;
        if (
          previousDistanceSquared < minimumDistance * minimumDistance &&
          distanceSquared > previousDistanceSquared
        ) {
          continue;
        }
        const toOtherX = other.x - npc.x;
        const toOtherZ = other.z - npc.z;
        const lateralEscape =
          (x - npc.x) * -toOtherZ +
          (z - npc.z) * toOtherX;
        if (
          previousDistanceSquared < minimumDistance * minimumDistance &&
          Math.abs(lateralEscape) > 0.02
        ) {
          continue;
        }
        return false;
      }
    }
  }
  return true;
}

function getNPCSlopeAdjustedDestination(npc, destination, speedStep) {
  return destination;
}

function getSmoothedNavigationDestination(npc, fallback) {
  if (npc.aiState === "wall-patrol" && npc.groundY >= wallTopY - 0.1) {
    return fallback;
  }
  if (npc.navPath.length <= 1) return fallback;
  const lookAheadCount = Math.min(npc.navPath.length, 4);
  for (let index = lookAheadCount - 1; index >= 1; index -= 1) {
    const candidate = npc.navPath[index];
    if (
      Math.hypot(candidate.x - npc.x, candidate.z - npc.z) < 0.55
    ) {
      continue;
    }
    if (
      isNPCNavigationStepClear(
        npc,
        npc.x,
        npc.z,
        candidate.x,
        candidate.z,
      )
    ) {
      return { ...candidate, consumeIndex: index };
    }
  }
  return fallback;
}

function getNPCProximityAvoidance(npc, directionX, directionZ) {
  const radius = npcCollisionRadius * npc.scale;
  const height = npcCollisionHeight * npc.scale;
  const lookAhead = 1.25;
  const probeX = npc.x + directionX * (radius + lookAhead);
  const probeZ = npc.z + directionZ * (radius + lookAhead);
  let nearest = null;
  let nearestScore = Infinity;

  const visitOther = (other) => {
    if (other === npc || !other.alive) return;
    if (
      npc.groundY >= other.groundY + npcCollisionHeight * other.scale ||
      other.groundY >= npc.groundY + height
    ) return;
    const dx = probeX - other.x;
    const dz = probeZ - other.z;
    const distanceSquared = dx * dx + dz * dz;
    const safetyDistance =
      radius + npcCollisionRadius * other.scale + 0.65;
    if (distanceSquared >= safetyDistance * safetyDistance) return;

    const relativeX = other.x - npc.x;
    const relativeZ = other.z - npc.z;
    const forwardDistance = relativeX * directionX + relativeZ * directionZ;
    if (forwardDistance <= 0) return;
    const headOn =
      Math.max(
        -1,
        Math.min(
          1,
          Math.cos(other.heading) * directionZ +
            Math.sin(other.heading) * directionX,
        ),
      );
    const score = distanceSquared - headOn * 0.08;
    if (score < nearestScore) {
      nearestScore = score;
      nearest = {
        other,
        relativeX,
        relativeZ,
        forwardDistance,
        distance: Math.sqrt(distanceSquared),
      };
    }
  };
  const centralAttacker =
    !npc.homeCastleId &&
    (!npc.targetCastleId || npc.targetCastleId === "central") &&
    isCastleAttacker(npc);
  if (centralAttacker) {
    const searchRadius = radius + npcCollisionRadius * 1.25 + lookAhead;
    forEachNearbyNPC(probeX, probeZ, searchRadius, visitOther);
  } else {
    for (const other of npcCrowd) visitOther(other);
  }
  return nearest;
}

function applyNPCSeparation(npc, delta) {
  if (!npc.alive || isRecruitmentOfficerSeated(npc)) return;
  if (
    terrainSystem.getSlopeAngle(npc.x, npc.z) > 1.5 ||
    isOnOutlyingCastleRamp(npc.x, npc.z)
  ) return;

  const bodyRadius = npcCollisionRadius * npc.scale;
  const height = npcCollisionHeight * npc.scale;
  const searchRadius = bodyRadius + npcCollisionRadius * 1.1 + npcSeparationDistance;
  const minCellX = Math.floor((npc.x - searchRadius) / npcCollisionCellSize);
  const maxCellX = Math.floor((npc.x + searchRadius) / npcCollisionCellSize);
  const minCellZ = Math.floor((npc.z - searchRadius) / npcCollisionCellSize);
  const maxCellZ = Math.floor((npc.z + searchRadius) / npcCollisionCellSize);
  let separationX = 0;
  let separationZ = 0;

  for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
      const cell = npcCollisionGrid.get(`${cellX}:${cellZ}`);
      if (!cell) continue;
      for (const other of cell) {
        if (other === npc || !other.alive) continue;
        const otherHeight = npcCollisionHeight * other.scale;
        if (
          npc.groundY + height <= other.groundY ||
          npc.groundY >= other.groundY + otherHeight
        ) continue;

        const dx = npc.x - other.x;
        const dz = npc.z - other.z;
        const distance = Math.hypot(dx, dz);
        const desiredDistance =
          bodyRadius + npcCollisionRadius * other.scale + npcSeparationDistance;
        if (distance >= desiredDistance) continue;
        if (distance > 0.001) {
          const strength = (desiredDistance - distance) / desiredDistance;
          separationX += (dx / distance) * strength;
          separationZ += (dz / distance) * strength;
        } else {
          const angle = ((npc.index + 1) * 2.3999632297) % (Math.PI * 2);
          separationX += Math.cos(angle);
          separationZ += Math.sin(angle);
        }
      }
    }
  }

  const force = Math.hypot(separationX, separationZ);
  if (force < 0.001) return;
  let pushDistance = Math.min(force * 0.34, 0.8 * delta);
  let directionX = separationX / force;
  let directionZ = separationZ / force;
  let forwardX = null;
  let forwardZ = null;
  if (
    npc.moving &&
    Number.isFinite(npc.movementTargetX) &&
    Number.isFinite(npc.movementTargetZ)
  ) {
    const targetDeltaX = npc.movementTargetX - npc.x;
    const targetDeltaZ = npc.movementTargetZ - npc.z;
    const targetDistance = Math.hypot(targetDeltaX, targetDeltaZ);
    if (targetDistance > 0.05) {
      forwardX = targetDeltaX / targetDistance;
      forwardZ = targetDeltaZ / targetDistance;
      const forwardAmount = directionX * forwardX + directionZ * forwardZ;
      if (forwardAmount < 0.08) {
        const side = (
          directionX * -forwardZ +
          directionZ * forwardX
        ) >= 0
          ? 1
          : npc.index % 2 === 0 ? 1 : -1;
        directionX = -forwardZ * side;
        directionZ = forwardX * side;
        pushDistance = Math.min(pushDistance, 0.38 * delta);
      }
    }
  }
  const candidateAngles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];

  for (const angle of candidateAngles) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const pushX = directionX * cosine - directionZ * sine;
    const pushZ = directionX * sine + directionZ * cosine;
    if (
      forwardX !== null &&
      pushX * forwardX + pushZ * forwardZ < -0.01
    ) continue;
    const nextX = npc.x + pushX * pushDistance;
    const nextZ = npc.z + pushZ * pushDistance;
    if (!canNPCMoveTo(npc, nextX, nextZ)) continue;

    const previousX = npc.x;
    const previousZ = npc.z;
    npc.x = nextX;
    npc.z = nextZ;
    clampCitizenInteriorMovement(npc, previousX, previousZ);
    updateNPCCollisionGridPosition(npc, previousX, previousZ);
    npc.moving = true;
    npc.movementState = "walk";
    return;
  }
}

function resetNPCStuckTracking(npc) {
  npc.navStuckTimer = 0;
  npc.navStuckAnchorX = npc.x;
  npc.navStuckAnchorZ = npc.z;
}

function findNearbyWalkableTeleportPoint(
  npc,
  targetX,
  targetZ,
  allowDetachedRecovery = false,
  maximumRecoveryRadius = Infinity,
  recoveryRadii = NPC_STUCK_RECOVERY_RADII,
) {
  const radius = npcCollisionRadius * npc.scale + npcObstaclePadding;
  const radii = recoveryRadii
    .filter((distance) => distance <= maximumRecoveryRadius);
  const angles = [
    0,
    Math.PI / 2,
    Math.PI,
    -Math.PI / 2,
    Math.PI / 4,
    3 * Math.PI / 4,
    -3 * Math.PI / 4,
    -Math.PI / 4,
  ];
  let bestCandidate = null;
  let bestScore = Infinity;
  const currentTargetDistance = Math.hypot(targetX - npc.x, targetZ - npc.z);
  for (const distance of radii) {
    for (let angleIndex = 0; angleIndex < angles.length; angleIndex += 1) {
      const angle = angles[angleIndex];
      const candidateX = npc.x + Math.cos(angle) * distance;
      const candidateZ = npc.z + Math.sin(angle) * distance;
      if (
        !Number.isFinite(candidateX) ||
        !Number.isFinite(candidateZ)
      ) continue;
      if (
        !canNPCMoveTo(npc, candidateX, candidateZ, true) ||
        !isNPCNavigationPositionWalkable(npc, candidateX, candidateZ) ||
        (
          !allowDetachedRecovery &&
          !isNPCNavigationStepWalkable(
            npc,
            npc.x,
            npc.z,
            candidateX,
            candidateZ,
          )
        )
      ) continue;
      if (
        isNPCOnWallLevel(npc) &&
        getNPCGroundHeightAt(npc, candidateX, candidateZ) < wallTopY - 0.1
      ) continue;
      if (
        hasDynamicNPCObstacle(
          npc,
          candidateX,
          candidateZ,
          getNPCGroundHeightAt(npc, candidateX, candidateZ),
          0.08,
        )
      ) continue;
      const targetDistance = Math.hypot(
        targetX - candidateX,
        targetZ - candidateZ,
      );
      if (
        targetDistance >
        currentTargetDistance +
        (allowDetachedRecovery ? 8 : 0.15)
      ) continue;
      const score = targetDistance + distance * 0.04;
      if (score >= bestScore) continue;
      bestScore = score;
      bestCandidate = { x: candidateX, z: candidateZ };
    }
  }
  return bestCandidate;
}

function recoverStuckNPC(npc, targetX, targetZ) {
  if (
    npc.role === "civilian" ||
    (
      Number.isInteger(npc.banditCampId) &&
      (npc.banditCampMode === "camp" ||
        npc.banditCampMode === "village-raid" ||
        npc.banditCampMode === "return")
    ) ||
    (
      npc.weaponType >= 2 &&
      !npc.homeCastleId &&
      npc.wallSide >= 0 &&
      npc.groundY >= wallTopY - 0.1 &&
      isCastleDefender(npc)
    )
  ) {
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navTargetX = targetX;
    npc.navTargetZ = targetZ;
    npc.navBlockedTimer = 0;
    const detourStarted = startNPCStuckDetour(npc, targetX, targetZ, (x, z) =>
      canNPCMoveTo(npc, x, z, true) &&
      isNPCNavigationStepClear(npc, npc.x, npc.z, x, z)
    );
    npc.navRetryTimer = detourStarted ? 0 : 0.45;
    npc.moving = false;
    npc.movementState = "idle";
    resetNPCStuckTracking(npc);
    return;
  }
  const nearCentralCastle =
    npc.targetCastleId === "central" &&
    Math.abs(npc.x) <= wallEdge + 48 &&
    Math.abs(npc.z) <= wallEdge + 48;
  const teleportPoint = findNearbyWalkableTeleportPoint(
    npc,
    targetX,
    targetZ,
    Boolean(
      npc.factionExpedition &&
      !nearCentralCastle &&
      !shouldCombatantAttackGate(npc)
    ),
    nearCentralCastle ? 1.4 : Infinity,
  );
  if (teleportPoint) {
    const previousX = npc.x;
    const previousZ = npc.z;
    npc.x = teleportPoint.x;
    npc.z = teleportPoint.z;
    syncNPCGroundHeight(npc);
    updateNPCCollisionGridPosition(npc, previousX, previousZ);
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navTargetX = targetX;
    npc.navTargetZ = targetZ;
    npc.navBlockedTimer = 0;
    npc.navRetryTimer = 0;
    startNPCStuckDetour(npc, targetX, targetZ, (x, z) =>
      canNPCMoveTo(npc, x, z, true) &&
      isNPCNavigationStepClear(npc, npc.x, npc.z, x, z)
    );
    npc.moving = true;
    npc.movementState = getNPCMovementState(npc);
    resetNPCStuckTracking(npc);
    return;
  }

  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navTargetX = targetX;
  npc.navTargetZ = targetZ;
  npc.navRetryTimer = 0;
  if (!npc.navPathPending) {
    npc.navPath = findNPCPath(npc, targetX, targetZ);
  }
  npc.navRetryTimer = 0.45;
  resetNPCStuckTracking(npc);
}

function updateNPCStuckDetection(npc, targetX, targetZ, delta) {
  if (
    !Number.isFinite(npc.navStuckAnchorX) ||
    !Number.isFinite(npc.navStuckAnchorZ)
  ) {
    resetNPCStuckTracking(npc);
    return;
  }

  const displacement = Math.hypot(
    npc.x - npc.navStuckAnchorX,
    npc.z - npc.navStuckAnchorZ,
  );
  if (displacement >= npcStuckDisplacement) {
    resetNPCStuckTracking(npc);
    return;
  }

  npc.navStuckTimer = (npc.navStuckTimer || 0) + delta;
  if (npc.navStuckTimer < npcStuckDuration) return;
  recoverStuckNPC(npc, targetX, targetZ);
}

function updateVisibleStuckFailsafe(npc, delta) {
  const attemptingMovement =
    gameStarted && npc.alive && npc.stuckFailsafeAttemptFrames > 0;
  if (npc.stuckFailsafeAttemptFrames > 0) npc.stuckFailsafeAttemptFrames -= 1;
  if (!updateNPCStuckFailsafe(npc, delta, attemptingMovement)) return;
  const targetX = npc.stuckFailsafeGoalX;
  const targetZ = npc.stuckFailsafeGoalZ;
  const isCentralCitadelNPC =
    isPhysicallyInsideCity(npc) ||
    (!npc.homeCastleId && isCastleDefender(npc)) ||
    npc.targetCastleId === "central" ||
    npc.refugeCastleId === "central";
  const point = findNearbyWalkableTeleportPoint(
    npc,
    targetX,
    targetZ,
    false,
    Infinity,
    isCentralCitadelNPC
      ? NPC_STUCK_FAILSAFE_RADII
      : NPC_STUCK_RECOVERY_RADII,
  );
  if (!point || !canNPCMoveTo(npc, point.x, point.z)) {
    if (!npc.stuckFailsafeWarning) {
      console.warn("NPC stuck recovery could not find a nearby walkable position.", npc.index);
      npc.stuckFailsafeWarning = true;
    }
    npc.stuckFailsafeSeconds = 29;
    return;
  }
  const previousX = npc.x;
  const previousZ = npc.z;
  npc.x = point.x;
  npc.z = point.z;
  syncNPCGroundHeight(npc);
  updateNPCCollisionGridPosition(npc, previousX, previousZ);
  invalidateNPCPathRequest(npc, targetX, targetZ);
  npc.navPath.length = 0;
  npc.navBlockedTimer = 0;
  npc.stuckDetour = null;
  npc.stuckFailsafeWarning = false;
  resetNPCStuckTracking(npc);
  updateNPCStuckFailsafe(npc, 0, false);
}

function updateHandoffRecovery(npc, delta) {
  if (!npc.handoffRecoveryActive || !npc.alive || !npc.renderActive) return;
  if (isRecruitmentOfficerSeated(npc)) {
    npc.handoffRecoveryActive = false;
    npc.handoffRecoveryTimer = 0;
    return;
  }
  if (
    Number.isInteger(npc.banditCampId) &&
    npc.banditCampMode === "camp" &&
    npc.campTaskPhase === "act" &&
    !npc.combatActive &&
    npc.targetIndex < 0
  ) {
    npc.handoffRecoveryActive = false;
    npc.handoffRecoveryTimer = 0;
    return;
  }
  const displaced = Math.hypot(
    npc.x - (npc.handoffRecoveryX ?? npc.x),
    npc.z - (npc.handoffRecoveryZ ?? npc.z),
  );
  const hasActiveAttack =
    npc.combatActive ||
    npc.targetIndex >= 0 ||
    npc.attackTimer > 0 ||
    npc.attackTargetIndex >= 0 ||
    arrowProjectileSlots.some(
      (projectile) =>
        projectile.active &&
        projectile.shooterIndex === npc.index
    );
  if (displaced >= 0.35 || npc.moving || hasActiveAttack) {
    npc.handoffRecoveryActive = false;
    npc.handoffRecoveryTimer = 0;
    return;
  }
  npc.handoffRecoveryTimer =
    (npc.handoffRecoveryTimer ?? 0) + delta;
  if (npc.handoffRecoveryTimer < 3) return;

  if (npc.targetCastleId && !npc.occupationGarrison) {
    npc.handoffRecoveryActive = false;
    npc.handoffRecoveryTimer = 0;
    return;
  }

  npc.targetIndex = -1;
  npc.actionTargetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  npc.attackTimer = 0;
  npc.combatActive = false;
  npc.retaliationTargetIndex = -1;
  npc.retaliationTimer = 0;
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
  npc.pauseRemaining = 0;

  const recoveryTarget = getOffscreenCastleTarget(npc);
  if (
    Number.isInteger(npc.banditCampId) &&
    (npc.banditCampMode === "village-raid" ||
      npc.banditCampMode === "return")
  ) {
    const returning = npc.banditCampMode === "return";
    const wandering = !returning && Number.isSafeInteger(npc.villageRaidWanderStep);
    npc.aiState = returning ? "camp-return" : "village-raid";
    npc.goalX = returning ? npc.campX :
      wandering ? npc.villageRaidWanderX : npc.campRaidVillageX;
    npc.goalZ = returning ? npc.campZ :
      wandering ? npc.villageRaidWanderZ : npc.campRaidVillageZ;
    npc.movementTargetX = npc.goalX;
    npc.movementTargetZ = npc.goalZ;
  } else if (npc.factionExpedition && recoveryTarget) {
    npc.aiState = npc.enteredCity ? "assault" : "approach";
    npc.goalX = recoveryTarget.x;
    npc.goalZ = recoveryTarget.z;
    npc.movementTargetX = recoveryTarget.x;
    npc.movementTargetZ = recoveryTarget.z;
  } else if (isOnWall(npc)) {
    npc.aiState = "wall-patrol";
    npc.wallPatrolRouteIndex = -1;
    const routeTarget = chooseWallPatrolRouteTarget(npc);
    npc.goalX = routeTarget.x;
    npc.goalZ = routeTarget.z;
    npc.movementTargetX = routeTarget.x;
    npc.movementTargetZ = routeTarget.z;
  } else {
    npc.aiState = npc.occupationGarrison
      ? "solo-patrol"
      : npc.aiState;
    if (
      Number.isInteger(npc.banditCampId) &&
      npc.banditCampMode === "camp" &&
      npc.campTaskPhase === "travel"
    ) {
      npc.goalX = npc.campGoalX;
      npc.goalZ = npc.campGoalZ;
    } else {
      npc.goalX = recoveryTarget?.x ?? npc.x;
      npc.goalZ = recoveryTarget?.z ?? npc.z;
    }
    npc.movementTargetX = npc.goalX;
    npc.movementTargetZ = npc.goalZ;
  }
  recoverStuckNPC(npc, npc.goalX, npc.goalZ);
  npc.handoffRecoveryActive = false;
  npc.handoffRecoveryTimer = 0;
}

function clampCitizenInteriorMovement(npc, previousX, previousZ) {
  if (npc.role !== "civilian" || npcCommutesOutsideCity(npc)) return;
  npc.x = THREE.MathUtils.clamp(
    npc.x, Math.min(-cityInteriorLimit, previousX), Math.max(cityInteriorLimit, previousX),
  );
  npc.z = THREE.MathUtils.clamp(
    npc.z, Math.min(-cityInteriorLimit, previousZ), Math.max(cityInteriorLimit, previousZ),
  );
}

function pushNPCsFromPlayer(directionX, directionZ) {
  for (const npc of npcCrowd) {
    if (!npc.alive || !npc.renderActive || isRecruitmentOfficerSeated(npc)) continue;
    const height = npcCollisionHeight * npc.scale;
    if (
      npc.groundY >= player.position.y + playerCollisionHeight ||
      npc.groundY + height <= player.position.y
    ) {
      continue;
    }

    const dx = npc.x - player.position.x;
    const dz = npc.z - player.position.z;
    const distance = Math.hypot(dx, dz);
    const minimumDistance = playerCollisionRadius + npcCollisionRadius * npc.scale;
    if (distance >= minimumDistance) continue;

    const baseAngle = distance > 0.001
      ? Math.atan2(dz, dx)
      : Math.atan2(directionZ, directionX);
    const pushDistance = minimumDistance - distance + 0.04;
    const angleOffsets = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI];
    for (const angleOffset of angleOffsets) {
      const angle = baseAngle + angleOffset;
      const nextX = npc.x + Math.cos(angle) * pushDistance;
      const nextZ = npc.z + Math.sin(angle) * pushDistance;
      if (!canNPCMoveTo(npc, nextX, nextZ, true)) continue;

      const previousX = npc.x;
      const previousZ = npc.z;
      npc.x = nextX;
      npc.z = nextZ;
      clampCitizenInteriorMovement(npc, previousX, previousZ);
      npc.heading = Math.atan2(-Math.cos(angle), -Math.sin(angle));
      npc.moving = true;
      npc.movementState = "walk";
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
      break;
    }
  }
}

function pushNPCsBlockingMove(npc, nextX, nextZ, directionX, directionZ) {
  const moverRadius = npcCollisionRadius * npc.scale;
  const height = npcCollisionHeight * npc.scale;
  const groundY = getNPCGroundHeightAt(npc, nextX, nextZ);
  const blockers = [];

  forEachNearbyNPC(nextX, nextZ, moverRadius + npcCollisionRadius * 1.25, (other) => {
    if (other === npc || !other.alive) return;
    const otherHeight = npcCollisionHeight * other.scale;
    if (
      groundY + height <= other.groundY ||
      groundY >= other.groundY + otherHeight
    ) return;
    const distance = Math.hypot(nextX - other.x, nextZ - other.z);
    const minimumDistance = moverRadius + npcCollisionRadius * other.scale;
    if (distance < minimumDistance) blockers.push({ other, distance, minimumDistance });
  });
  if (
    npc.role === "civilian" &&
    blockers.every(({ other }) => other.role === "civilian")
  ) {
    return false;
  }
  if (
    blockers.length === 0 ||
    blockers.length > 2 ||
    blockers.some(({ other }) => isRecruitmentOfficerSeated(other))
  ) return false;

  blockers.sort((left, right) => left.distance - right.distance);
  for (const { other, distance, minimumDistance } of blockers) {
    const pushDistance = Math.min(0.48, minimumDistance - distance + 0.06);
    const awayX = distance > 0.001
      ? (other.x - npc.x) / Math.hypot(other.x - npc.x, other.z - npc.z)
      : directionX;
    const awayZ = distance > 0.001
      ? (other.z - npc.z) / Math.hypot(other.x - npc.x, other.z - npc.z)
      : directionZ;
    const pushAngles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];
    let pushed = false;
    for (const angle of pushAngles) {
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const pushX = awayX * cosine - awayZ * sine;
      const pushZ = awayX * sine + awayZ * cosine;
      const pushedX = other.x + pushX * pushDistance;
      const pushedZ = other.z + pushZ * pushDistance;
      if (!canNPCMoveTo(other, pushedX, pushedZ)) continue;

      const previousX = other.x;
      const previousZ = other.z;
      if (
        Number.isFinite(other.movementTargetX) &&
        Number.isFinite(other.movementTargetZ)
      ) {
        const previousTargetDistance = Math.hypot(
          other.movementTargetX - other.x,
          other.movementTargetZ - other.z,
        );
        const pushedTargetDistance = Math.hypot(
          other.movementTargetX - pushedX,
          other.movementTargetZ - pushedZ,
        );
        if (pushedTargetDistance > previousTargetDistance + 0.08) continue;
      }
      other.x = pushedX;
      other.z = pushedZ;
      other.heading = Math.atan2(-pushX, -pushZ);
      other.moving = true;
      other.movementState = "walk";
      other.navPath.length = 0;
      other.navRetryTimer = Math.max(other.navRetryTimer, 0.18);
      updateNPCCollisionGridPosition(other, previousX, previousZ);
      pushed = true;
      break;
    }
    if (!pushed) return false;
  }
  return true;
}

function getNPCMovementSpeed(npc) {
  return npc.speed * npcMovementSpeedMultiplier * getNPCSpeedMultiplier(npc);
}

function getNPCOffscreenMovementSpeed(npc) {
  return npc.speed * npcMovementSpeedMultiplier;
}

function engageVisibleGuardDutyEnemy(npc, delta, advanceTimer = false) {
  if (advanceTimer) npc.aiDecisionTimer = (npc.aiDecisionTimer || 0) - delta;
  let target = npc.aiState === "engage" && npc.targetIndex >= 0
    ? npcCrowd[npc.targetIndex]
    : null;
  if (!(npc.aiDecisionTimer > 0)) {
    target = findVisibleArmedEnemy(npc);
    npc.aiDecisionTimer = 0.25;
  }
  if (!target?.alive || !canNPCFightTarget(npc, target)) {
    if (npc.aiState === "engage") {
      npc.targetIndex = -1;
      npc.combatActive = false;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
    }
    return false;
  }
  if (npc.targetIndex !== target.index || npc.aiState !== "engage") {
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  if (
    npc.playerRecruited && npc.aiState === "recruit-siege" &&
    npc.primaryWeaponType >= 2 && npc.weaponType === 0
  ) {
    clearNPCWeaponInstances(npc);
    npc.weaponType = npc.primaryWeaponType;
    npc.rangedDrawTimer = 0;
    npc.pendingSidearm = false;
  }
  npc.targetIndex = target.index;
  npc.aiState = "engage";
  npc.combatMode = "defend-castle";
  npc.combatActive = true;
  engageNPC(npc, target, delta);
  return true;
}

function updateVisibleFactionExpedition(npc, delta) {
  if (!npc.alive || !npc.factionExpedition || !npc.renderActive) return false;
  tryAssignPostCombatCentralSiege(npc);
  retargetExpeditionCrossingCentral(npc);
  const outsideCentralGate =
    npc.sourceCastleId === "central" &&
    hasCrossedCentralGate(npc.z, gateFaceZ + gateDoorInset);
  if (
    !npc.factionDeparted &&
    npc.sourceCastleId &&
    !outsideCentralGate &&
    (
      npc.aiState === "move-to-gate-guard" ||
      !isExpeditionSourceGateOpen(npc.sourceCastleId)
    ) &&
    engageVisibleGuardDutyEnemy(npc, delta, true)
  ) return true;
  if (
    !npc.factionDeparted &&
    npc.sourceCastleId === "central" &&
    !outsideCentralGate
  ) {
    const interiorEnemy = findNearestInteriorCentralAttacker(npc);
    if (interiorEnemy) {
      npc.targetIndex = interiorEnemy.index;
      npc.aiState = "engage";
      npc.combatMode = "defend-castle";
      npc.combatActive = true;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navRetryTimer = 0;
      engageNPC(npc, interiorEnemy, delta);
      return true;
    }
  }
  if (
    !npc.factionDeparted &&
    npc.sourceCastleId === "central" &&
    !outsideCentralGate &&
    !isExpeditionSourceGateOpen("central")
  ) {
    const retainedTarget = npc.targetIndex >= 0
      ? npcCrowd[npc.targetIndex]
      : null;
    if (
      retainedTarget?.alive &&
      !isPhysicallyInsideCity(retainedTarget)
    ) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.combatActive = false;
      npc.navPath.length = 0;
    }
    const guardPosition = getGateGuardPosition(npc);
    npc.goalX = guardPosition.x;
    npc.goalZ = guardPosition.z;
    npc.aiState = "move-to-gate-guard";
    npc.combatMode = "defend-castle";
    const distance = moveNPCTo(
      npc,
      guardPosition.x,
      guardPosition.z,
      delta,
      0.35,
    );
    if (distance <= 0.45) {
      npc.aiState = "gate-guard";
      npc.moving = false;
      npc.movementState = "idle";
    }
    return true;
  }
  const outlyingSourceCastle =
    npc.sourceCastleId && npc.sourceCastleId !== "central"
      ? outlyingCastlesById.get(npc.sourceCastleId)
      : null;
  if (
    !npc.factionDeparted &&
    outlyingSourceCastle &&
    !isExpeditionSourceGateOpen(npc.sourceCastleId) &&
    isPhysicallyInsideOutlyingCastle(outlyingSourceCastle, npc)
  ) {
    const interiorEnemy = findNearestInteriorOutlyingAttacker(
      npc,
      outlyingSourceCastle,
    );
    if (interiorEnemy) {
      npc.targetIndex = interiorEnemy.index;
      npc.aiState = "engage";
      npc.combatMode = "defend-castle";
      npc.combatActive = true;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navRetryTimer = 0;
      engageNPC(npc, interiorEnemy, delta);
      return true;
    }
    const retainedTarget = npc.targetIndex >= 0
      ? npcCrowd[npc.targetIndex]
      : null;
    if (
      retainedTarget?.alive &&
      !isPhysicallyInsideOutlyingCastle(outlyingSourceCastle, retainedTarget)
    ) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.combatActive = false;
      npc.navPath.length = 0;
    }
    const guardIndex = Math.abs(npc.index) % 15;
    const localX = (guardIndex % 5 - 2) * 3;
    const localZ = 6.5 - Math.floor(guardIndex / 5) * 3.3;
    const guardX =
      outlyingSourceCastle.x +
      outlyingSourceCastle.rotationCosine * localX +
      outlyingSourceCastle.rotationSine * localZ;
    const guardZ =
      outlyingSourceCastle.z -
      outlyingSourceCastle.rotationSine * localX +
      outlyingSourceCastle.rotationCosine * localZ;
    npc.goalX = guardX;
    npc.goalZ = guardZ;
    npc.aiState = "move-to-gate-guard";
    npc.combatMode = "defend-castle";
    const distance = moveNPCTo(npc, guardX, guardZ, delta, 0.35);
    if (distance <= 0.45) {
      npc.aiState = "gate-guard";
      npc.moving = false;
      npc.movementState = "idle";
    }
    return true;
  }
  const retainedCombatTarget =
    npc.targetIndex >= 0 ? npcCrowd[npc.targetIndex] : null;
  if (
    npc.factionExpedition &&
    !npc.enteredCity &&
    retainedCombatTarget?.alive &&
    isPhysicallyInsideCity(retainedCombatTarget) &&
    !isOnWall(retainedCombatTarget)
  ) {
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
  if (
    npc.targetIndex >= 0 &&
    retainedCombatTarget?.alive &&
    areOpposingFactions(npc, retainedCombatTarget) &&
    canNPCFightTarget(npc, retainedCombatTarget)
  ) {
    const retainSiegePath =
      npc.targetCastleId &&
      !npc.occupationGarrison &&
      npc.aiState === "engage" &&
      (
        (npc.navTargetX === retainedCombatTarget.x &&
          npc.navTargetZ === retainedCombatTarget.z) ||
        (npc.rangedFiringActive &&
          npc.rangedFiringTargetIndex === retainedCombatTarget.index)
      );
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    if (!retainSiegePath) {
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
    }
    engageNPC(npc, retainedCombatTarget, delta);
    return true;
  }
  if (npc.targetIndex >= 0) {
    const retainedTarget = npcCrowd[npc.targetIndex];
    if (
      !retainedTarget?.alive ||
      !canNPCFightTarget(npc, retainedTarget)
    ) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.navPath.length = 0;
    }
  }
  if (
    npc.targetCastleId === "central" &&
    npc.combatMode === "attack-castle" &&
    npc.factionDeparted &&
    elapsed >= npc.factionAttackReadyAt
  ) {
    return false;
  }
  const departureEnemy =
    !npc.factionDeparted ? findVisibleArmedEnemy(npc) : null;
  if (
    departureEnemy &&
    areOpposingFactions(npc, departureEnemy) &&
    (
      npc.sourceCastleId !== "central" ||
      outsideCentralGate ||
      isPhysicallyInsideCity(departureEnemy) ||
      isExpeditionSourceGateOpen(npc.sourceCastleId)
    ) &&
    (
      npc.enteredCity ||
      !isPhysicallyInsideCity(departureEnemy)
    )
  ) {
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    npc.targetIndex = departureEnemy.index;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
    engageNPC(npc, departureEnemy, delta);
    return true;
  }
  if (
    !npc.factionDeparted &&
    npc.sourceCastleId &&
    !outsideCentralGate &&
    !isExpeditionSourceGateOpen(npc.sourceCastleId)
  ) {
    npc.aiState = "move-to-gate-guard";
    npc.combatMode = "defend-castle";
    const guardPosition = getGateGuardPosition(npc);
    const distance = moveNPCTo(
      npc,
      guardPosition.x,
      guardPosition.z,
      delta,
      0.35,
    );
    if (distance <= 0.45) {
      npc.aiState = "gate-guard";
      npc.moving = false;
      npc.movementState = "idle";
    }
    return true;
  }
  if (
    !npc.factionDeparted &&
    npc.combatMode === "gate-guard"
  ) {
    npc.combatMode = "attack-castle";
  }
  const roadsideEnemy = npc.factionDeparted
    ? findVisibleArmedEnemy(npc)
    : null;
  if (
    roadsideEnemy &&
    areOpposingFactions(npc, roadsideEnemy) &&
    (
      npc.enteredCity ||
      !isPhysicallyInsideCity(roadsideEnemy) ||
      isOnWall(roadsideEnemy)
    )
  ) {
    if (
      npc.primaryWeaponType >= 2 &&
      npc.weaponType === 0 &&
      Math.hypot(
        roadsideEnemy.x - npc.x,
        roadsideEnemy.z - npc.z,
      ) >= 4.2
    ) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = npc.primaryWeaponType;
      npc.pendingSidearm = false;
      npc.rangedDrawTimer = 0;
      npc.attackTimer = 0;
      npc.attackResolved = true;
    }
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    npc.targetIndex = roadsideEnemy.index;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    engageNPC(npc, roadsideEnemy, delta);
    return true;
  }
  if (!npc.factionDeparted && npc.sourceCastleId) {
    const exitTarget = getExpeditionSourceExitTarget(npc.sourceCastleId);
    if (exitTarget) {
      npc.aiState = "depart-castle";
      npc.rangedDrawTimer = 0;
      const distance = moveNPCTo(
        npc,
        exitTarget.x,
        exitTarget.z,
        delta,
        0.45,
      );
      if (distance <= 0.8) {
        npc.factionDeparted = true;
        setNPCThought(
          npc,
          "已離開城塞，開始按遠征路線前進。",
          5,
        );
        npc.factionAttackReadyAt =
          elapsed + 0.5 + (Math.abs(npc.index) % 12) * 0.35;
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
      }
      return true;
    }
  }
  if (
    npc.factionDeparted &&
    elapsed >= npc.factionAttackReadyAt
  ) {
    const siegeTarget = getOffscreenCastleTarget(npc);
    if (
      siegeTarget &&
      Math.hypot(
        siegeTarget.x - npc.x,
        siegeTarget.z - npc.z,
      ) <= 72
    ) {
      npc.combatMode = "attack-castle";
      npc.occupationGarrison = false;
      npc.defender = false;
      npc.aiState = npc.enteredCity ? "assault" : "approach";
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0;
      npc.attackingClosedGate =
        npc.targetCastleId === "central" &&
        !gateDestroyed &&
        (
          gateOpenAmount <= 0.5 ||
          gateTargetOpenAmount <= 0.5
        );
      return false;
    }
  }
  const target = getOffscreenCastleTarget(npc);
  if (!target) return false;
  npc.goalX = target.x;
  npc.goalZ = target.z;
  npc.aiState = npc.enteredCity ? "assault" : "approach";
  const sourceBypass = getExpeditionSourceBypassTarget(npc, target);
  if (
    sourceBypass &&
    Math.hypot(sourceBypass.x - npc.x, sourceBypass.z - npc.z) <= 1.25
  ) {
    npc.expeditionSourceBypassComplete = true;
  }
  const finalTarget =
    npc.expeditionSourceBypassComplete ? target : sourceBypass ?? target;
  const centralApproachTarget =
    getCentralGateApproachTarget(npc, finalTarget);
  const targetDistance = Math.hypot(
    centralApproachTarget.x - npc.x,
    centralApproachTarget.z - npc.z,
  );
  const navigationRatio = targetDistance > 80 ? 36 / targetDistance : 1;
  const navigationTargetX = npc.x + (centralApproachTarget.x - npc.x) * navigationRatio;
  const navigationTargetZ = npc.z + (centralApproachTarget.z - npc.z) * navigationRatio;
  moveNPCTo(
    npc,
    navigationTargetX,
    navigationTargetZ,
    delta,
    targetDistance > 80 ? 0.45 : sourceBypass ? 0.45 : target.attackRadius || 0.45,
    npc.targetCastleId === "central" && !npc.enteredCity,
  );
  return true;
}

const roadStep = { x: 0, z: 0 };

function moveNPCTo(npc, targetX, targetZ, delta, stoppingDistance = 0, preferDirectApproach = false) {
  if (
    Math.hypot(targetX - npc.x, targetZ - npc.z) >
    Math.max(0.35, stoppingDistance)
  ) {
    npc.stuckFailsafeAttemptFrames = 4;
    npc.stuckFailsafeGoalX = targetX;
    npc.stuckFailsafeGoalZ = targetZ;
  }
  if (
    npc.weaponType >= 2 &&
    npc.targetIndex < 0 &&
    npc.aiState !== "engage" &&
    !npc.rangedAdvanceUntilClear
  ) {
    npc.rangedResumeGoalX = targetX;
    npc.rangedResumeGoalZ = targetZ;
    npc.rangedResumeAiState = npc.aiState;
  }
  const citizenCommuting =
    npc.profession === "citizen" &&
    npc.role === "civilian" &&
    npcCommutesOutsideCity(npc);
  if (citizenCommuting) {
    const targetKey = `${targetX.toFixed(1)}:${targetZ.toFixed(1)}`;
    if (npc.commutePathKey !== targetKey) {
      npc.commutePathKey = targetKey;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
    }
  }
  const centralWallPatrolMovement =
    npc.aiState === "wall-patrol" &&
    npc.groundY >= wallTopY - 0.1;
  const outlyingWallPatrolMovement =
    npc.aiState === "outlying-wall-patrol" &&
    isOutlyingWallGarrison(npc);
  const wallPatrolMovement =
    centralWallPatrolMovement || outlyingWallPatrolMovement;
  const wallPatrolNearTower =
    centralWallPatrolMovement &&
    (
      npc.wallTowerExitIndex >= 0 ||
      towerPositions.some(
        (tower) =>
          Math.hypot(npc.x - tower.x, npc.z - tower.z) <=
          towerUpperOuterRadius - towerInwardWallExtra + 0.35,
      )
    );
  if (npc.role === "civilian" && !npcCommutesOutsideCity(npc)) {
    targetX = THREE.MathUtils.clamp(targetX, -cityInteriorLimit, cityInteriorLimit);
    targetZ = THREE.MathUtils.clamp(targetZ, -cityInteriorLimit, cityInteriorLimit);
  }
  npc.movementTargetX = targetX;
  npc.movementTargetZ = targetZ;
  const targetUsesStair = overlapsStairArea(
    targetX,
    targetZ,
    npcCollisionRadius * npc.scale + npcObstaclePadding,
  );
  if (targetUsesStair && !wallPatrolMovement) {
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navRetryTimer = 0;
    npc.navBlockedTimer = 0;
    npc.moving = false;
    npc.movementState = "idle";
    resetNPCStuckTracking(npc);
    return Math.hypot(targetX - npc.x, targetZ - npc.z);
  }
  const deltaX = targetX - npc.x;
  const deltaZ = targetZ - npc.z;
  const distance = Math.hypot(deltaX, deltaZ);
  const centralGateQueue =
    shouldCombatantAttackGate(npc) &&
    Math.abs(targetX) <= gateLeafWidth + 4 &&
    targetZ <= gateFaceZ + 2 &&
    Math.abs(npc.x) <= gateLeafWidth + 10 &&
    Math.abs(npc.z - gateFaceZ) <= 18;
  if (distance <= stoppingDistance || distance < 0.001) {
    npc.navPath.length = 0;
    npc.navBlockedTimer = 0;
    npc.moving = false;
    npc.movementState = "idle";
    resetNPCStuckTracking(npc);
    return distance;
  }

  npc.navRetryTimer = Math.max(0, npc.navRetryTimer - delta);
  if (wallPatrolMovement) {
    npc.navPath.length = 0;
    npc.navPathPending = false;
  }
  if (Math.hypot(targetX - npc.navTargetX, targetZ - npc.navTargetZ) > 3) {
    npc.navPath.length = 0;
    npc.navTargetX = targetX;
    npc.navTargetZ = targetZ;
    npc.navRetryTimer = 0;
    npc.navBlockedTimer = 0;
  }
  const hadStuckDetour = Boolean(npc.stuckDetour);
  const hasStuckDetour = updateNPCStuckDetour(npc, targetX, targetZ, delta);
  if (hadStuckDetour && !hasStuckDetour) {
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
  const directProbeDistance = 6;
  const directProbeRatio =
    distance > directProbeDistance ? directProbeDistance / distance : 1;
  const centralAttacker =
    !npc.homeCastleId &&
    (!npc.targetCastleId || npc.targetCastleId === "central") &&
    isCastleAttacker(npc);
  const shortDirectProbe = centralAttacker || isBanditCampTravel(npc);
  const directProbeX = shortDirectProbe
    ? npc.x + deltaX * directProbeRatio
    : targetX;
  const directProbeZ = shortDirectProbe
    ? npc.z + deltaZ * directProbeRatio
    : targetZ;
  let followRoad = !preferDirectApproach && !wallPatrolMovement && !centralGateQueue &&
    !isGroundPatrol(npc) &&
    npc.navPath.length === 0 && distance > Math.max(8, stoppingDistance + 2) &&
    roadWaypoint(npc.x, npc.z, targetX, targetZ, roadStep);
  if (followRoad) {
    const probe = Math.min(1, directProbeDistance / Math.hypot(roadStep.x - npc.x, roadStep.z - npc.z));
    followRoad = isNPCNavigationStepWalkable(npc, npc.x, npc.z,
      npc.x + (roadStep.x - npc.x) * probe, npc.z + (roadStep.z - npc.z) * probe);
  }
  const directStepWalkable = hasStuckDetour || followRoad || (
    npc.navPath.length === 0
      ? isNPCNavigationStepWalkable(
          npc,
          npc.x,
          npc.z,
          directProbeX,
          directProbeZ,
        )
      : false);
  const needsPath = !directStepWalkable;
  if (
    npc.navPath.length === 0 &&
    npc.navRetryTimer === 0 &&
    distance > 1 &&
    !wallPatrolMovement &&
    !centralGateQueue &&
    needsPath
  ) {
    npc.navPath = findNPCPath(npc, targetX, targetZ);
    npc.navTargetX = targetX;
    npc.navTargetZ = targetZ;
    npc.navRetryTimer = citizenCommuting ? 999 : 0.45;
  }
  if (
    npc.navPath.length === 0 &&
    needsPath &&
    (npc.navPathPending || npc.navRetryTimer > 0)
  ) {
    npc.moving = false;
    npc.movementState = "idle";
    updateNPCStuckDetection(npc, targetX, targetZ, delta);
    if (centralGateQueue) {
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0.6 + (npc.index % 4) * 0.08;
    }
    return distance;
  }
  while (
    npc.navPath.length > 0 &&
    (
      Math.hypot(npc.navPath[0].x - npc.x, npc.navPath[0].z - npc.z) <
        0.55 ||
      (
        npc.navPath.length > 1 &&
        Math.hypot(
          npc.navPath[1].x - npc.navPath[0].x,
          npc.navPath[1].z - npc.navPath[0].z,
        ) < 0.1
      )
    )
  ) {
    npc.navPath.shift();
  }
  if (citizenCommuting) {
    const targetDeltaX = targetX - npc.x;
    const targetDeltaZ = targetZ - npc.z;
    while (npc.navPath.length > 0) {
      const first = npc.navPath[0];
      const forwardProgress =
        (first.x - npc.x) * targetDeltaX +
        (first.z - npc.z) * targetDeltaZ;
      if (
        forwardProgress >= -0.05 &&
        Math.hypot(first.x - npc.x, first.z - npc.z) >= 0.15
      ) {
        break;
      }
      npc.navPath.shift();
    }
    if (
      npc.navPath.length === 0 &&
      Math.hypot(targetDeltaX, targetDeltaZ) > stoppingDistance
    ) {
      npc.navRetryTimer = 999;
    }
  }

  const destination = getNPCSlopeAdjustedDestination(
    npc,
    hasStuckDetour ? npc.stuckDetour : getSmoothedNavigationDestination(
      npc,
      npc.navPath[0] || (followRoad ? roadStep : { x: targetX, z: targetZ }),
    ),
    getNPCMovementSpeed(npc) * delta,
  );
  const consumedWaypointIndex = destination.consumeIndex;
  const moveX = destination.x - npc.x;
  const moveZ = destination.z - npc.z;
  const moveDistance = Math.hypot(moveX, moveZ);
  if (moveDistance < 0.001) {
    npc.moving = false;
    npc.movementState = "idle";
    updateNPCStuckDetection(npc, targetX, targetZ, delta);
    return distance;
  }

  const desiredHeading = Math.atan2(-moveX, -moveZ);
  const headingDelta = Math.atan2(
    Math.sin(desiredHeading - npc.heading),
    Math.cos(desiredHeading - npc.heading),
  );
  npc.heading += headingDelta * Math.min(1, delta * 9);
  const step = Math.min(moveDistance, getNPCMovementSpeed(npc) * delta);
  const previousX = npc.x;
  const previousZ = npc.z;
  let directionX = moveX / moveDistance;
  let directionZ = moveZ / moveDistance;
  if (
    centralWallPatrolMovement &&
    !wallPatrolNearTower
  ) {
    const rightX = -directionZ;
    const rightZ = directionX;
    const wallOffset =
      npc.wallSide < 2
        ? (npc.x - (npc.wallSide === 0 ? -wallEdge : wallEdge)) * rightX +
          (npc.z - (npc.wallSide === 0 ? -wallEdge : wallEdge)) * rightZ
        : (npc.x - (npc.wallSide === 2 ? wallEdge : -wallEdge)) * rightX +
          (npc.z - (npc.wallSide === 2 ? wallEdge : -wallEdge)) * rightZ;
    const laneCorrection = THREE.MathUtils.clamp(0.72 - wallOffset, -0.72, 0.72);
    const laneDirectionX = directionX + rightX * laneCorrection;
    const laneDirectionZ = directionZ + rightZ * laneCorrection;
    const laneLength = Math.hypot(laneDirectionX, laneDirectionZ) || 1;
    directionX = laneDirectionX / laneLength;
    directionZ = laneDirectionZ / laneLength;
  }
  const terrainAheadHeight = getNPCGroundHeightAt(
    npc,
    npc.x + directionX * 0.8,
    npc.z + directionZ * 0.8,
  );
  const terrainBehindHeight = getNPCGroundHeightAt(
    npc,
    npc.x - directionX * 0.8,
    npc.z - directionZ * 0.8,
  );
  const movingOnSlope =
    Math.abs(terrainAheadHeight - terrainBehindHeight) > 0.12 ||
    isOnOutlyingCastleRamp(npc.x, npc.z);
  const avoidance =
    wallPatrolNearTower ||
    outlyingWallPatrolMovement ||
    movingOnSlope
    ? null
    : getNPCProximityAvoidance(npc, directionX, directionZ);
  if (avoidance) {
    const side = wallPatrolMovement
      ? 1
      : npc.role === "civilian" && avoidance.other.role === "civilian"
        ? 1
        : npc.index % 2 === 0 ? 1 : -1;
    const sideX = -directionZ * side;
    const sideZ = directionX * side;
    const citizenEncounter =
      npc.role === "civilian" && avoidance.other.role === "civilian";
    const strength = citizenEncounter
      ? THREE.MathUtils.clamp(1.18 - avoidance.distance / 2.1, 0.58, 1.05)
      : THREE.MathUtils.clamp(1 - avoidance.distance / 2.1, 0.38, 0.82);
    const candidateDirectionX = directionX + sideX * strength;
    const candidateDirectionZ = directionZ + sideZ * strength;
    const candidateLength = Math.hypot(candidateDirectionX, candidateDirectionZ) || 1;
    directionX = candidateDirectionX / candidateLength;
    directionZ = candidateDirectionZ / candidateLength;
  }
  const movementLimit =
    npc.testSpawnExterior ||
    npc.playerRecruited ||
    Number.isInteger(npc.banditCampId) ||
    npcCommutesOutsideCity(npc) ||
    isCastleAttacker(npc)
      ? worldHalfExtent
      : npcLimit;
  const nextX = THREE.MathUtils.clamp(
    npc.x + directionX * step,
    -movementLimit,
    movementLimit,
  );
  const nextZ = THREE.MathUtils.clamp(
    npc.z + directionZ * step,
    -movementLimit,
    movementLimit,
  );
  if (
    canNPCMoveTo(npc, nextX, nextZ) ||
    (
      !wallPatrolMovement &&
      !movingOnSlope &&
      pushNPCsBlockingMove(npc, nextX, nextZ, directionX, directionZ) &&
      canNPCMoveTo(npc, nextX, nextZ)
    )
  ) {
    npc.x = nextX;
    npc.z = nextZ;
  } else if (canNPCMoveTo(npc, nextX, npc.z)) {
    npc.x = nextX;
  } else if (canNPCMoveTo(npc, npc.x, nextZ)) {
    npc.z = nextZ;
  } else {
    let bestScore = -Infinity;
    let bestPosition = null;
    const preferredSide = npc.index % 2 === 0 ? 1 : -1;
    const steeringAngles = [
      preferredSide * Math.PI / 6,
      -preferredSide * Math.PI / 6,
      preferredSide * Math.PI / 3,
      -preferredSide * Math.PI / 3,
      preferredSide * Math.PI / 2,
      -preferredSide * Math.PI / 2,
    ];
    for (
      const angle of
        wallPatrolNearTower || outlyingWallPatrolMovement
          ? []
          : movingOnSlope
            ? []
          : wallPatrolMovement
            ? steeringAngles.slice(0, 6)
            : steeringAngles
    ) {
      const candidateX = THREE.MathUtils.clamp(
        npc.x + (directionX * Math.cos(angle) - directionZ * Math.sin(angle)) * step,
        -movementLimit,
        movementLimit,
      );
      const candidateZ = THREE.MathUtils.clamp(
        npc.z + (directionX * Math.sin(angle) + directionZ * Math.cos(angle)) * step,
        -movementLimit,
        movementLimit,
      );
      if (!canNPCMoveTo(npc, candidateX, candidateZ)) continue;
      const progress =
        moveDistance - Math.hypot(destination.x - candidateX, destination.z - candidateZ);
      const sideClearance = Math.abs(angle) < Math.PI ? 0.04 * Math.abs(angle) : -0.3;
      const score = progress + sideClearance;
      if (score > bestScore) {
        bestScore = score;
        bestPosition = { x: candidateX, z: candidateZ };
      }
    }
    if (bestPosition) {
      npc.x = bestPosition.x;
      npc.z = bestPosition.z;
    } else {
      let giveWay = false;
      forEachNearbyNPC(npc.x, npc.z, npcCollisionRadius * 2.5 + 0.8, (other) => {
        if (
          giveWay ||
          other === npc ||
          !other.alive ||
          other.index < npc.index
        ) return;
        const currentDistance = Math.hypot(other.x - npc.x, other.z - npc.z);
        giveWay =
          currentDistance < npcCollisionRadius * (npc.scale + other.scale) + 0.8;
      });
      if (giveWay) {
        npc.heading += npc.index % 2 === 0 ? Math.PI / 2 : -Math.PI / 2;
        npc.navRetryTimer = 0.35;
        npc.navBlockedTimer = 0;
      } else {
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
        npc.navBlockedTimer = 0.1;
      }
    }
  }
  clampCitizenInteriorMovement(npc, previousX, previousZ);
  updateNPCCollisionGridPosition(npc, previousX, previousZ);
  npc.moving = Math.hypot(npc.x - previousX, npc.z - previousZ) > 0.001;
  if (
    npc.moving &&
    Number.isInteger(consumedWaypointIndex) &&
    consumedWaypointIndex > 0 &&
    Math.hypot(destination.x - npc.x, destination.z - npc.z) < 0.55
  ) {
    npc.navPath.splice(0, consumedWaypointIndex + 1);
  }
  npc.movementState = npc.moving
    ? getNPCMovementState(npc)
    : "idle";
  const remainingMoveDistance = Math.hypot(destination.x - npc.x, destination.z - npc.z);
  const movedTowardDestination = moveDistance - remainingMoveDistance;
  const navigationBlocked =
    !npc.moving ||
    !isNPCNavigationStepWalkable(npc, previousX, previousZ, nextX, nextZ);
  if (
    !outlyingWallPatrolMovement &&
    !citizenCommuting &&
    !centralGateQueue &&
    navigationBlocked &&
    movedTowardDestination < step * 0.35
  ) {
    npc.navBlockedTimer += delta;
    if (npc.navBlockedTimer >= 0.08 && npc.navRetryTimer === 0) {
      npc.navPath = findNPCPath(npc, targetX, targetZ);
      npc.navTargetX = targetX;
      npc.navTargetZ = targetZ;
      npc.navRetryTimer = 0.45;
      npc.navBlockedTimer = 0;
    }
  } else {
    npc.navBlockedTimer = 0;
  }
  if (!centralGateQueue) {
    updateNPCStuckDetection(npc, targetX, targetZ, delta);
  }
  return distance;
}

function moveNPCAwayFrom(npc, threat, delta) {
  let deltaX = npc.x - threat.x;
  let deltaZ = npc.z - threat.z;
  const distance = Math.hypot(deltaX, deltaZ) || 1;
  deltaX /= distance;
  deltaZ /= distance;
  moveNPCTo(npc, npc.x + deltaX * 8, npc.z + deltaZ * 8, delta);
}

function wanderNPC(npc, delta) {
  npc.wanderGoalTimer = (npc.wanderGoalTimer || 0) - delta;
  npc.wanderBlockedTimer = (npc.wanderBlockedTimer || 0) + (npc.moving ? -delta : delta);
  npc.wanderBlockedTimer = Math.max(0, npc.wanderBlockedTimer);
  const hasGoal =
    Number.isFinite(npc.wanderGoalX) &&
    Number.isFinite(npc.wanderGoalZ);
  const distanceToGoal = hasGoal
    ? Math.hypot(npc.wanderGoalX - npc.x, npc.wanderGoalZ - npc.z)
    : Infinity;
  if (
    !hasGoal ||
    npc.wanderGoalTimer <= 0 ||
    distanceToGoal < 0.6 ||
    npc.wanderBlockedTimer > 0.9
  ) {
    const limit =
      npc.role === "civilian" && !npcCommutesOutsideCity(npc)
        ? cityInteriorLimit
        : npcLimit;
    let selectedGoal = null;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 7 + random() * 11;
      const goalX = THREE.MathUtils.clamp(
        npc.x + Math.cos(angle) * distance,
        -limit,
        limit,
      );
      const goalZ = THREE.MathUtils.clamp(
        npc.z + Math.sin(angle) * distance,
        -limit,
        limit,
      );
      if (
        Math.hypot(goalX - npc.x, goalZ - npc.z) >= 4 &&
        isNPCNavigationPositionWalkable(npc, goalX, goalZ)
      ) {
        selectedGoal = { x: goalX, z: goalZ };
        break;
      }
    }
    if (selectedGoal) {
      npc.wanderGoalX = selectedGoal.x;
      npc.wanderGoalZ = selectedGoal.z;
      npc.wanderGoalTimer = 8 + random() * 8;
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      npc.wanderBlockedTimer = 0;
    }
  }
  if (Number.isFinite(npc.wanderGoalX) && Number.isFinite(npc.wanderGoalZ)) {
    moveNPCTo(npc, npc.wanderGoalX, npc.wanderGoalZ, delta, 0.45);
  }
}

function findNearestNPC(npc, candidates, range) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const candidate of candidates) {
    if (
      candidate === npc ||
      !candidate.alive ||
      (
        !usesSoldierBehavior(npc) &&
        !canSoldierEngageTarget(npc, candidate)
      ) ||
      isGateBlockingAttack(npc, candidate) ||
      (
        npc.weaponType < 2 &&
        Math.abs(candidate.groundY - npc.groundY) > 0.9
      ) ||
      (
        isOnWall(npc) &&
        !isOutsideAssignedWall(npc, candidate) &&
        !isInsideCity(candidate)
      ) ||
      (
        npc.weaponType >= 2 &&
        !hasRangedLineOfSight(npc, candidate)
      )
    ) {
      continue;
    }
    const deltaX = candidate.x - npc.x;
    const deltaZ = candidate.z - npc.z;
    const distance = Math.hypot(deltaX, deltaZ);
    if (distance > 0.001) {
      const forwardX = -Math.sin(npc.heading);
      const forwardZ = -Math.cos(npc.heading);
      const forwardDot = (deltaX * forwardX + deltaZ * forwardZ) / distance;
      const canTurnToInsideEnemy =
        isCastleDefender(npc) &&
        isInsideCity(candidate);
      const canTurnToOutsideEnemy =
        isCastleAttacker(candidate) &&
        (
          (
            isOnWall(npc) &&
            isOutsideAssignedWall(npc, candidate)
          ) ||
          (
            isCastleDefender(npc) &&
            !isOnWall(npc) &&
            canSoldierEngageTarget(npc, candidate)
          )
        );
      if (
        forwardDot < -0.001 &&
        !canTurnToInsideEnemy &&
        !canTurnToOutsideEnemy
      ) continue;
    }
    const targetRange = getNPCTargetVisionRange(npc, candidate, range);
    if (distance > targetRange) continue;
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function findVisibleEnemyForAttacker(attacker) {
  return findVisibleArmedEnemy(attacker);
}

function findNearestSoldierForBanditPursuit(bandit) {
  return findVisibleEnemyForAttacker(bandit);
}

function findVisibleSoldierForBandit(bandit) {
  let nearest = null;
  const baseRange = bandit.weaponType >= 2
    ? getNPCRangedVisionRange(bandit)
    : 28 * getNPCVisionRangeMultiplier();
  let nearestDistance = Infinity;
  forEachNearbyNPC(
    bandit.x,
    bandit.z,
    baseRange + illuminatedVisibilityRange,
    (soldier) => {
    if (
      !soldier.alive ||
      getNPCFaction(soldier) === getNPCFaction(bandit) ||
      (bandit.weaponType < 2 && isOnWall(soldier)) ||
      Math.abs(soldier.groundY - bandit.groundY) > 0.9
    ) return;
    const distance = Math.hypot(
      soldier.x - bandit.x,
      soldier.z - bandit.z,
    );
    if (
      distance > getNPCTargetVisionRange(bandit, soldier, baseRange) ||
      distance >= nearestDistance ||
      !hasRangedLineOfSight(bandit, soldier)
    ) return;
    nearest = soldier;
    nearestDistance = distance;
    },
  );
  return nearest;
}

function getBanditHallTarget(bandit) {
  const slot = Math.max(0, bandit.gateAttackSlot);
  const column = slot % castleAttackColumnCount;
  const rank = Math.floor(slot / castleAttackColumnCount);
  const x = castleCenter.x +
    (column - (castleAttackColumnCount - 1) / 2) * castleAttackSlotSpacing;
  const z = castleNorthZ -
    castleWallThickness -
    0.9 -
    rank * castleAttackRankSpacing;
  return {
    x,
    z,
  };
}

function updateOccupyingGarrison(npc, delta) {
  npc.targetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  npc.attackTimer = 0;
  if (npc.groundY >= wallTopY - 0.1 && npc.wallSide >= 0) {
    updateWallPatrolDuty(npc, delta);
  } else if (npc.aiState === "city-patrol") {
    updateCityPatrolDuty(npc, delta);
  } else {
    guardInPlace(npc);
  }
  return true;
}

function updateCastleDefense(npc, delta) {
  const exteriorGroundDefender =
    !isPhysicallyInsideCity(npc) &&
    !isOnWall(npc) &&
    npc.groundY < wallTopY - 0.1;
  let target = null;
  let nearestDistance = Infinity;
  const defenseRange = npc.weaponType >= 2
    ? getNPCRangedVisionRange(npc)
    : 28 * getNPCVisionRangeMultiplier();
  npc.defenderTargetScanTimer = Math.max(
    0,
    (npc.defenderTargetScanTimer ?? 0) - delta,
  );
  const retainedTarget = npcCrowd[npc.targetIndex];
  if (
    npc.defenderTargetScanTimer > 0 &&
    retainedTarget?.alive &&
    getNPCFaction(retainedTarget) !== getNPCFaction(npc) &&
    (
      exteriorGroundDefender ||
      isInsideCity(retainedTarget) ||
      (isOnWall(npc) && npc.weaponType >= 2) ||
      (
        isCentralExpeditionGateOpen() &&
        canNPCFightTarget(npc, retainedTarget) &&
        hasRangedLineOfSight(npc, retainedTarget)
      )
    ) &&
    Math.hypot(
      retainedTarget.x - npc.x,
      retainedTarget.z - npc.z,
    ) <= defenseRange + illuminatedVisibilityRange
  ) {
    target = retainedTarget;
    nearestDistance = Math.hypot(
      retainedTarget.x - npc.x,
      retainedTarget.z - npc.z,
    );
  } else {
    npc.defenderTargetScanTimer = 0.28;
    forEachNearbyNPC(
      npc.x,
      npc.z,
      defenseRange + illuminatedVisibilityRange,
      (bandit) => {
      if (
        !bandit.alive ||
        getNPCFaction(bandit) === getNPCFaction(npc) ||
        (
          isOnWall(npc) &&
          npc.weaponType >= 2 &&
          bandit.factionExpedition &&
          bandit.targetCastleId !== "central"
        ) ||
        (
          !exteriorGroundDefender &&
          !isInsideCity(bandit) &&
          !(
            isOnWall(npc) &&
            npc.weaponType >= 2
          ) &&
          !(
            isCentralExpeditionGateOpen() &&
            canNPCFightTarget(npc, bandit) &&
            hasRangedLineOfSight(npc, bandit)
          )
        )
      ) return;
      const distance = Math.hypot(bandit.x - npc.x, bandit.z - npc.z);
      if (
        isOnWall(npc) &&
        npc.weaponType >= 2 &&
        (
          distance > getNPCAttackRange(npc, bandit) ||
          !hasRangedLineOfSight(npc, bandit)
        )
      ) return;
      if (distance < nearestDistance) {
        if (exteriorGroundDefender && !canSoldierEngageTarget(npc, bandit)) {
          return;
        }
        if (
          (exteriorGroundDefender || !isInsideCity(bandit)) &&
          (
            distance > getNPCTargetVisionRange(
              npc,
              bandit,
              npc.weaponType >= 2
                ? getNPCRangedVisionRange(npc)
                : 28 * getNPCVisionRangeMultiplier(),
            ) ||
            !hasRangedLineOfSight(npc, bandit)
          )
        ) {
          return;
        }
        nearestDistance = distance;
        target = bandit;
      }
      },
    );
  }
  if (target && npc.targetIndex !== target.index) {
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  if (!target) {
    if (exteriorGroundDefender && !gateDestroyed && gateTargetOpenAmount <= 0.5) {
      const rallyX = Math.sin(npc.index * 1.7) * 3.5;
      const rallyZ = gateFaceZ - gateDoorDepth - 2.5;
      npc.targetIndex = -1;
      if (
        npc.aiState !== "defend-rally-patrol" ||
        Math.hypot(npc.goalX - npc.x, npc.goalZ - npc.z) <= 0.6
      ) {
        npc.defendPatrolDirection =
          npc.defendPatrolDirection >= 0 ? -1 : 1;
        npc.goalX = rallyX + npc.defendPatrolDirection * 3.5;
        npc.goalZ = rallyZ;
        npc.aiState = "defend-rally-patrol";
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
      }
      moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.5);
      return true;
    }
    if (npc.aiState === "solo-patrol") {
      updateSoloSoldierPatrol(npc, delta);
      return true;
    }
    const hallTarget = {
      x: castleCenter.x,
      z: castleNorthZ - castleWallThickness - 1.2,
    };
    const distance = moveNPCTo(
      npc,
      hallTarget.x,
      hallTarget.z,
      delta,
      0.6,
    );
    if (distance <= 0.6) {
      guardInPlace(npc);
      updateSoloSoldierPatrol(npc, delta);
    }
    return true;
  }

  npc.aiState = "defend-castle";
  npc.targetIndex = target.index;
  if (
    isOnWall(npc) &&
    npc.weaponType >= 2 &&
    hasRangedLineOfSight(npc, target)
  ) {
    engageNPC(npc, target, delta);
    return true;
  }
  const heightDifference = Math.abs(target.groundY - npc.groundY);
  if (
    heightDifference > 0.25 ||
    npc.stairTransit
  ) {
    moveNPCTo(npc, target.x, target.z, delta, 0.5);
    return true;
  }
  engageNPC(npc, target, delta);
  return true;
}

function shouldDefendFromOutsideGate(npc) {
  return (
    npc.occupationGarrison &&
    isCastleDefender(npc) &&
    !isPhysicallyInsideCity(npc) &&
    !isOnWall(npc) &&
    npc.groundY < wallTopY - 0.1 &&
    !gateDestroyed &&
    gateTargetOpenAmount <= 0.5
  );
}

function updateBanditWallPursuit(bandit, target, delta) {
  if (bandit.groundY >= wallTopY - 0.06) {
    moveNPCTo(bandit, target.x, target.z, delta, 1.25);
    return;
  }
  bandit.moving = false;
  bandit.movementState = "idle";
  if (bandit.thoughtTimer <= 0) {
    setNPCThought(bandit, "目標在城牆上，暫時守住地面位置。", 2);
  }
}

function findVisibleBanditForCitizen(citizen, range) {
  let nearest = null;
  let nearestDistance = Infinity;
  const isVillageResident =
    citizen.role === "civilian" &&
    citizen.profession === "citizen" &&
    citizen.refugeCastleId === "central" &&
    Number.isInteger(citizen.villageWorkPointIndex);
  const villagePoint = isVillageResident
    ? villageWorkPoints[
        Math.max(0, citizen.villageWorkPointIndex) % villageWorkPoints.length
      ]
    : null;
  const villageSlot = isVillageResident ? citizen.index % 4 : 0;
  const localX = (villageSlot % 2 - 0.5) * 1.45;
  const localZ = (Math.floor(villageSlot / 2) - 0.5) * 1.1;
  const villageHomeX = villagePoint
    ? villagePoint.x +
      Math.cos(villagePoint.rotationY) * localX +
      Math.sin(villagePoint.rotationY) * localZ
    : 0;
  const villageHomeZ = villagePoint
    ? villagePoint.z -
      Math.sin(villagePoint.rotationY) * localX +
      Math.cos(villagePoint.rotationY) * localZ
    : 0;
  citizen.refugeBanditNearby = false;
  for (const bandit of banditNPCs) {
    if (
      !bandit.alive ||
      getNPCFaction(bandit) !== "bandit" ||
      bandit.occupationGarrison
    ) continue;
    const distance = Math.hypot(
      bandit.x - citizen.x,
      bandit.z - citizen.z,
      bandit.groundY - citizen.groundY,
    );
    if (
      isVillageResident &&
      !bandit.occupationGarrison &&
      (
        Math.hypot(bandit.x - villageHomeX, bandit.z - villageHomeZ) <= 60 ||
        Math.hypot(bandit.x, bandit.z) <= wallEdge + 45
      )
    ) citizen.refugeBanditNearby = true;
    if (
      Math.abs(bandit.groundY - citizen.groundY) > 0.9 ||
      distance > getNPCTargetVisionRange(citizen, bandit, range) ||
      distance >= nearestDistance ||
      !hasRangedLineOfSight(citizen, bandit)
    ) continue;
    nearest = bandit;
    nearestDistance = distance;
  }
  return nearest;
}

function updateCitizenRefuge(npc, threat, threatIsHostile, delta) {
  if (
    npc.role !== "civilian" ||
    getNPCRefugeCastleId(npc) !== "central" ||
    (!npc.refugeState &&
      (npc.profession !== "citizen" || !Number.isInteger(npc.villageWorkPointIndex)))
  ) return false;

  const inside = isPhysicallyInsideCity(npc);
  const beganRefuge = !npc.refugeState && threatIsHostile;
  if (!npc.refugeState && !threatIsHostile) return false;
  if (beganRefuge && npc.aiState !== "flee") {
    npc.fleeSpeedMultiplier = chooseCivilianFleeMultiplier(random());
  }

  npc.refugeCastleId = "central";
  if (threatIsHostile) {
    npc.fleeTargetIndex = threat.index;
    npc.targetIndex = threat.index;
  } else {
    npc.targetIndex = -1;
  }
  const nextRefugeState = inside ? "shelter" : "flee";
  const changedRefugeState = npc.refugeState !== nextRefugeState;
  npc.refugeState = nextRefugeState;
  if (beganRefuge || changedRefugeState) {
    npc.navPath.length = 0;
    invalidateNPCPathRequest(npc, npc.x, npc.z);
    npc.moving = false;
    npc.movementState = "idle";
    npc.refugeSafeTimer = 0;
  }

  if (inside) {
    npc.targetIndex = -1;
    npc.fleeTargetIndex = -1;
    const unsafe =
      threatIsHostile ||
      isCentralCastleBattleActive() ||
      villageRaidActive ||
      npc.refugeBanditNearby;
    npc.refugeSafeTimer = unsafe
      ? 0
      : (npc.refugeSafeTimer || 0) + delta;
    const gateClosed =
      !gateDestroyed &&
      (gateTargetOpenAmount <= 0.5 || gateOpenAmount < 0.95);
    if (npc.refugeSafeTimer >= 15 && !gateClosed) {
      npc.refugeState = null;
      npc.refugeSafeTimer = 0;
      if (
        npc.profession === "citizen" &&
        Number.isInteger(npc.villageWorkPointIndex)
      ) {
        beginVillageCommute(npc);
      } else {
        npc.aiState = "flee";
        npc.thinkTimer = 0;
      }
      return false;
    }

    if (
      npc.aiState !== "castle-wander" ||
      npc.taskPhase !== "travel" ||
      !Number.isFinite(npc.goalX) ||
      !Number.isFinite(npc.goalZ) ||
      Math.hypot(npc.goalX - npc.x, npc.goalZ - npc.z) <= 0.8
    ) {
      chooseInteriorCitizenWander(npc);
    }
    moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.75);
    return true;
  }

  npc.aiState = "flee";
  npc.refugeSafeTimer = 0;
  const laneIndex =
    (npc.index + Math.max(0, npc.villageWorkPointIndex ?? 0)) % 5;
  const laneX = (laneIndex - 2) * 1.45;
  const outsideX = laneX;
  const outsideZ = gateFaceZ - 3.8;
  const distanceToOutside =
    Math.hypot(npc.x - outsideX, npc.z - outsideZ);
  const crossingGate =
    Math.abs(npc.x - laneX) < 1.5 &&
    npc.z > outsideZ + 0.5 &&
    npc.z < gateZ + 5;
  if (!crossingGate && distanceToOutside > 0.75) {
    npc.goalX = outsideX;
    npc.goalZ = outsideZ;
    moveNPCTo(npc, outsideX, outsideZ, delta, 0.35);
    return true;
  }

  if (
    centralGateBanditAttacking ||
    (
      !gateDestroyed &&
      (gateTargetOpenAmount <= 0.5 || gateOpenAmount < 0.95)
    )
  ) {
    npc.moving = false;
    npc.movementState = "idle";
    if (
      !centralGateBanditAttacking &&
      !gateDestroyed &&
      gateTargetOpenAmount <= 0.5 &&
      !isRefugeGateOpeningBlocked() &&
      !gateOpeningPending
    ) {
      gateOpeningPending = true;
      requestGateOpening(true);
    }
    return true;
  }

  const insideX = laneX;
  const insideZ = gateZ + 5;
  npc.goalX = insideX;
  npc.goalZ = insideZ;
  moveNPCTo(npc, insideX, insideZ, delta, 0.35);
  return true;
}

function isOutsideAssignedWall(npc, target) {
  if (npc.wallSide === 0) return target.z < -wallEdge;
  if (npc.wallSide === 1) return target.z > wallEdge;
  if (npc.wallSide === 2) return target.x > wallEdge;
  if (npc.wallSide === 3) return target.x < -wallEdge;
  return true;
}

function isPhysicallyInsideCity(target) {
  const interiorEdge = wallEdge - wallThickness / 2 - 0.1;
  return (
    Math.abs(target.x) < interiorEdge &&
    Math.abs(target.z) < interiorEdge
  );
}

function isInsideCity(target) {
  return (
    Boolean(target.enteredCity) ||
    isPhysicallyInsideCity(target)
  );
}

function updateCombatantCityEntry(npc) {
  if (isCastleAttacker(npc) && !npc.enteredCity && isPhysicallyInsideCity(npc)) {
    npc.enteredCity = true;
    npc.aiState = "assault";
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
    return;
  }
  const gateEntryCommitZ =
    gateFaceZ +
    gateDoorInset +
    gateDoorDepth / 2 +
    npcCollisionRadius * npc.scale;
  if (
    !isCastleAttacker(npc) ||
    npc.enteredCity ||
    Math.abs(npc.x) > gateHalfWidth - npcCollisionRadius * npc.scale
  ) return;

  if (
    npc.z >= gateEntryCommitZ &&
    npc.z <= gateEntryCommitZ + 3.5
  ) {
    npc.enteredCity = true;
    npc.aiState = "assault";
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
}

function shouldCombatantAttackGate(npc) {
  updateCombatantCityEntry(npc);
  return (
    isCastleAttacker(npc) &&
    !isInsideCity(npc) &&
    !gateDestroyed &&
    (
      gateOpenAmount <= 0.5 ||
      gateTargetOpenAmount <= 0.5
    )
  );
}

function canSoldierEngageTarget(soldier, target) {
  if (!areArmedEnemies(soldier, target)) return false;
  if (soldier.homeCastleId) {
    const castle = outlyingCastlesById.get(soldier.homeCastleId);
    if (castle) {
      const soldierInside =
        isPhysicallyInsideOutlyingCastle(castle, soldier);
      const targetInside =
        isPhysicallyInsideOutlyingCastle(castle, target);
      if (
        soldier.primaryWeaponType < 2 &&
        soldier.garrisonLevel !== "wall" &&
        soldierInside &&
        !targetInside &&
        !castle.gateDestroyed &&
        castle.gateOpenAmount < 0.95
      ) return false;
      return true;
    }
  }
  return !(
    isCastleDefender(soldier) &&
    !isOnWall(soldier) &&
    soldier.weaponType < 2 &&
    isPhysicallyInsideCity(soldier) &&
    !isInsideCity(target) &&
    !isCentralExpeditionGateOpen()
  );
}

function canNPCFightTarget(npc, target) {
  if (npc.profession === "recruiter" && !isPhysicallyInsideCity(target)) return false;
  if (!canSoldierEngageTarget(npc, target)) return false;
  if (
    npc.weaponType >= 2 ||
    (npc.playerRecruited && npc.aiState === "recruit-siege" && npc.primaryWeaponType >= 2)
  ) return true;
  if (isMeleeWallTarget(npc, target)) return false;
  if (npc.homeCastleId && npc.garrisonLevel === "ground") return true;
  return Math.abs(target.groundY - npc.groundY) <= 0.9;
}

function isMeleeWallTarget(npc, target) {
  return (
    npc.weaponType < 2 &&
    !isOnWall(npc) &&
    (
      isOnWall(target) ||
      target.garrisonLevel === "wall"
    )
  );
}

function findVisibleArmedEnemy(
  npc,
  baseRange = getNPCBaseVisionRange(npc),
  outlyingCastleId = null,
  exteriorGroundOnly = false,
  excludedIndex = -1,
) {
  if (!isArmedNPC(npc)) return null;
  const outlyingCastle = outlyingCastleId
    ? outlyingCastlesById.get(outlyingCastleId)
    : null;
  let nearest = null;
  let nearestDistance = Infinity;
  let nearestInside = false;
  const considerCandidate = (candidate) => {
    if (
      candidate.index === excludedIndex ||
      !canNPCFightTarget(npc, candidate) ||
      (
        exteriorGroundOnly &&
        !isExteriorGroundCombatant(candidate)
      ) ||
      (
        outlyingCastleId &&
        !(candidate.isPlayer && playerEnemyMode) &&
        !isValidOutlyingWallTarget(outlyingCastle, candidate)
      )
    ) return;
    const distance = Math.hypot(
      candidate.x - npc.x,
      candidate.z - npc.z,
      candidate.groundY - npc.groundY,
    );
    const candidateInside = Boolean(
      outlyingCastle &&
      isPhysicallyInsideOutlyingCastle(outlyingCastle, candidate)
    );
    if (
      (nearestInside && !candidateInside) ||
      (nearestInside === candidateInside && distance >= nearestDistance)
    ) return;
    const visionRange = getNPCTargetVisionRange(npc, candidate, baseRange);
    if (
      distance > visionRange ||
      !hasRangedLineOfSight(npc, candidate)
    ) return;
    nearest = candidate;
    nearestDistance = distance;
    nearestInside = candidateInside;
  };
  forEachNearbyNPC(
    npc.x,
    npc.z,
    baseRange + illuminatedVisibilityRange,
    considerCandidate,
  );
  if (gameStarted) considerCandidate(playerCombatant);
  return nearest;
}

function isExteriorGroundCombatant(npc) {
  return Boolean(
    !isPhysicallyInsideCity(npc) &&
    !isOnWall(npc) &&
    !isOutlyingWallGarrison(npc) &&
    Math.abs(npc.groundY - getTerrainHeight(npc.x, npc.z)) <= 0.9
  );
}

function findNearestInteriorCentralAttacker(npc) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const candidate of npcCrowd) {
    if (
      !candidate.alive ||
      (!isCastleAttacker(candidate) && !candidate.playerRecruited) ||
      !isPhysicallyInsideCity(candidate) ||
      !canSoldierEngageTarget(npc, candidate)
    ) continue;
    const distance = Math.hypot(
      candidate.x - npc.x,
      candidate.z - npc.z,
    );
    if (distance >= nearestDistance) continue;
    nearest = candidate;
    nearestDistance = distance;
  }
  return nearest;
}

function findNearestInteriorOutlyingAttacker(npc, castle) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const candidate of npcCrowd) {
    if (
      !candidate.alive ||
      !isOutlyingGarrisonTarget(castle.id, candidate) ||
      !areOpposingFactions(npc, candidate) ||
      !canNPCFightTarget(npc, candidate) ||
      !isPhysicallyInsideOutlyingCastle(castle, candidate)
    ) continue;
    const distance = Math.hypot(
      candidate.x - npc.x,
      candidate.z - npc.z,
    );
    if (distance >= nearestDistance) continue;
    nearest = candidate;
    nearestDistance = distance;
  }
  return nearest;
}

function findInteriorGroundDefenderForAttacker(npc) {
  if (
    npc.targetCastleId !== "central" ||
    !npc.enteredCity ||
    npc.occupationGarrison
  ) return null;
  let nearest = null;
  let nearestDistance = Infinity;
  const range = getNPCBaseVisionRange(npc);
  forEachNearbyNPC(
    npc.x,
    npc.z,
    range + illuminatedVisibilityRange,
    (candidate) => {
      if (
        !isCastleDefender(candidate) ||
        isOnWall(candidate) ||
        !isPhysicallyInsideCity(candidate) ||
        Math.abs(candidate.groundY - npc.groundY) > 0.9 ||
        !canNPCFightTarget(npc, candidate)
      ) return;
      const distance = Math.hypot(
        candidate.x - npc.x,
        candidate.z - npc.z,
      );
      if (
        distance >= nearestDistance ||
        distance > getNPCTargetVisionRange(npc, candidate, range) ||
        !hasRangedLineOfSight(npc, candidate)
      ) return;
      nearest = candidate;
      nearestDistance = distance;
    },
  );
  return nearest;
}

function isTargetInForwardVision(npc, target) {
  const deltaX = target.x - npc.x;
  const deltaZ = target.z - npc.z;
  const distance = Math.hypot(deltaX, deltaZ);
  if (distance <= 0.001) return true;
  const forwardX = -Math.sin(npc.heading);
  const forwardZ = -Math.cos(npc.heading);
  return (deltaX * forwardX + deltaZ * forwardZ) / distance >= -0.001;
}

function findNearestLocation(npc, locations, range) {
  let nearest = null;
  let nearestDistance = range;
  for (const location of locations) {
    const distance = Math.hypot(location.x - npc.x, location.z - npc.z);
    if (distance < nearestDistance) {
      nearest = location;
      nearestDistance = distance;
    }
  }
  return nearest;
}

const citizenTaskOrders = [
  ["gather", "socialize", "explore", "observe"],
  ["socialize", "explore", "gather", "observe"],
  ["explore", "gather", "observe", "socialize"],
  ["observe", "socialize", "explore", "gather"],
];

function vacateFireSeat(npc) {
  const seat = fireSeatPoints[npc.fireSeatIndex];
  if (seat && seat.occupiedBy === npc.index) seat.occupiedBy = -1;
  npc.fireSeatIndex = -1;
  npc.fireApproachTimer = 0;
}

function releaseFireSeat(npc) {
  npc.fireApproachTimer = 0;
  const wasEating = npc.aiState === "soldier-eat";
  const hasSeat = npc.fireSeatIndex >= 0;
  if (!hasSeat && !wasEating) return false;
  const previousX = npc.x;
  const previousZ = npc.z;
  const seat = hasSeat ? fireSeatPoints[npc.fireSeatIndex] : null;
  const isExitClearOfNPCs = (x, z) =>
    !hasDynamicNPCObstacle(
      npc,
      x,
      z,
      getNPCGroundHeightAt(npc, x, z),
      0.15,
    );
  let exitX = seat?.exitX ?? npc.x;
  let exitZ = seat?.exitZ ?? npc.z;
  let exitIsWalkable =
    Boolean(seat) &&
    isNPCNavigationPositionWalkable(npc, exitX, exitZ) &&
    isExitClearOfNPCs(exitX, exitZ);
  if (seat && !exitIsWalkable) {
    for (let radius = 1.2; !exitIsWalkable && radius <= 3; radius += 0.3) {
      for (let direction = 0; direction < 16; direction += 1) {
        const angle = (direction / 16) * Math.PI * 2;
        const candidateX = seat.x + Math.cos(angle) * radius;
        const candidateZ = seat.z + Math.sin(angle) * radius;
        if (
          !isNPCNavigationPositionWalkable(npc, candidateX, candidateZ) ||
          !isExitClearOfNPCs(candidateX, candidateZ)
        ) continue;
        exitX = candidateX;
        exitZ = candidateZ;
        exitIsWalkable = true;
        break;
      }
    }
  }
  const needsMealExit =
    wasEating &&
    (hasSeat || npc.taskPhase === "act");
  if (!exitIsWalkable && (needsMealExit || hasSeat)) {
    const position = findNearbyWalkableMealExitPosition(npc);
    if (position && isExitClearOfNPCs(position.x, position.z)) {
      exitX = position.x;
      exitZ = position.z;
      exitIsWalkable = true;
    }
  }
  if (needsMealExit && !exitIsWalkable) return false;
  if (exitIsWalkable) {
    npc.x = exitX;
    npc.z = exitZ;
    if (seat) npc.heading = seat.heading;
    syncNPCGroundHeight(npc);
    updateNPCCollisionGridPosition(npc, previousX, previousZ);
  } else if (hasSeat) {
    return false;
  }
  if (seat?.occupiedBy === npc.index) seat.occupiedBy = -1;
  npc.fireSeatIndex = -1;
  if (wasEating || hasSeat) {
    if (wasEating) npc.aiState = npc.previousDutyState ?? "solo-patrol";
    npc.taskPhase = "travel";
    npc.taskTimer = 0;
    npc.taskTargetIndex = -1;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
    npc.moving = false;
    npc.movementState = "idle";
  }
  return true;
}

function prepareSoldierForGateAlert(npc) {
  if (npc.aiState !== "soldier-eat") return true;
  let leftFireSeat = false;
  if (npc.fireSeatIndex >= 0) {
    if (!releaseFireSeat(npc)) return false;
    leftFireSeat = true;
  }
  if (!leftFireSeat && npc.taskPhase === "act") {
    const position = findNearbyWalkableTeleportPoint(
      npc,
      npc.x,
      npc.z,
      true,
      3.4,
      NPC_STUCK_FAILSAFE_RADII,
    );
    if (!position || !canNPCMoveTo(npc, position.x, position.z)) return false;
    const previousX = npc.x;
    const previousZ = npc.z;
    npc.x = position.x;
    npc.z = position.z;
    syncNPCGroundHeight(npc);
    updateNPCCollisionGridPosition(npc, previousX, previousZ);
  }
  npc.taskPhase = "travel";
  npc.taskTimer = 0;
  return true;
}

function placeNPCInFireSeat(npc, seat) {
  const previousX = npc.x;
  const previousZ = npc.z;
  npc.x = seat.sitX;
  npc.z = seat.sitZ;
  npc.heading = seat.heading;
  npc.moving = false;
  npc.movementState = "idle";
  npc.taskPhase = "act";
  npc.fireApproachTimer = 0;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  npc.navBlockedTimer = 0;
  updateNPCCollisionGridPosition(npc, previousX, previousZ);
}

function updateSoldierEating(npc, delta) {
  const seat = fireSeatPoints[npc.fireSeatIndex];
  if (!seat || seat.occupiedBy !== npc.index) {
    releaseFireSeat(npc);
    npc.aiState = "guard";
    npc.patrolCooldownTimer = 0;
    npc.taskPhase = "travel";
    return false;
  }

  if (npc.taskPhase === "travel") {
    npc.fireApproachTimer = (npc.fireApproachTimer || 0) + delta;
    const distance = moveNPCTo(
      npc,
      seat.approachX,
      seat.approachZ,
      delta,
      0.85,
    );
    const seatDistance = Math.hypot(seat.sitX - npc.x, seat.sitZ - npc.z);
    const canFinishBlockedApproach =
      npc.fireApproachTimer >= 0.8 &&
      seatDistance <= 3.2;
    if (distance > 0.95 && !canFinishBlockedApproach) return true;
    placeNPCInFireSeat(npc, seat);
    npc.taskTimer = 0;
    const preparedMeal = kitchenMealStock > 0;
    if (preparedMeal) kitchenMealStock -= 1;
    setSoldierDutyThought(
      npc,
      preparedMeal
        ? "廚師備好的熱餐送到了，先吃飽再回去守衛。"
        : "廚房還沒送餐，先烤點肉補充體力。",
      4,
    );
    return true;
  }

  npc.moving = false;
  npc.movementState = "idle";
  npc.heading = seat.heading;
  npc.hunger = Math.min(100, npc.hunger + delta * 6);
  npc.taskTimer += delta;
  if (npc.taskTimer > 3 && npc.hunger < 100) {
    npc.taskTimer = 0;
    setSoldierDutyThought(npc, "一口熱肉、一口暖湯，力氣正在恢復。", 3);
  }
  if (npc.hunger >= 100) {
    if (npc.taskTimer < 0.5) return true;
    if (!completeSoldierMealAtCampfire(npc)) {
      npc.taskTimer = 0;
      return true;
    }
    setSoldierDutyThought(npc, "吃飽了，前往城內巡邏。", 3.2);
    return false;
  }
  return true;
}

function chooseAvailableFireSeat(requester) {
  const freeSeats = fireSeatPoints
    .map((seat, index) => ({ seat, index }))
    .filter(({ seat }) => seat.occupiedBy < 0);
  const candidates =
    requester?.role === "civilian" && freeSeats.length > 2
      ? freeSeats.slice(0, Math.max(0, freeSeats.length - 2))
      : freeSeats;
  if (candidates.length === 0) return null;
  return candidates[Math.floor(random() * candidates.length)];
}

function shouldChefCook(npc) {
  if (
    npc.profession !== "chef" ||
    npc.chefCookingCooldown > 0 ||
    kitchenMealStock >= 9
  ) {
    return false;
  }
  const hungrySoldiers = npcCrowd.filter(
    (npc) =>
      npc.alive &&
      usesSoldierBehavior(npc) &&
      npc.hunger <= 35,
  ).length;
  const needScore =
    (9 - kitchenMealStock) / 9 * 0.34 +
    Math.min(1, hungrySoldiers / 5) * 0.46 +
    (kitchenMealStock === 0 ? 0.2 : 0);
  const decision = random() < Math.min(0.92, 0.18 + needScore);
  npc.chefCookingCooldown = 18 + random() * 28;
  return decision;
}

function chooseCitizenTask(npc) {
  if (npc.profession === "citizen" && npc.role === "civilian") {
    if (isPhysicallyInsideCity(npc)) {
      if (!npc.villageCommuteEnabled) {
        chooseInteriorCitizenWander(npc);
        return;
      }
      if (
        !Number.isFinite(npc.cityWanderRemaining) ||
        npc.cityWanderRemaining <= 0
      ) {
        beginVillageCommute(npc);
      } else {
        chooseInteriorCitizenWander(npc);
      }
    } else if (npc.villageWorkPointIndex >= 0) {
      beginCastleCommute(npc);
    }
    return;
  }
  if (shouldChefCook(npc)) {
    npc.taskTargetIndex = -1;
    npc.taskPhase = "travel";
    npc.thinkTimer = 60;
    npc.taskTimer = 18 + random() * 10;
    npc.aiState = "cook";
    npc.goalX = kitchenDoorApproachPoint.x;
    npc.goalZ = kitchenDoorApproachPoint.z;
    setNPCThought(
      npc,
      kitchenMealStock === 0
        ? "廚房沒有存糧了，我先去準備熱食。"
        : "守軍的食量增加，我去廚房多做幾份。",
      4,
    );
    return;
  }

  npc.fireSeatCooldown = Math.max(0, (npc.fireSeatCooldown || 0) - 1);
  const fireSeatChoice = chooseAvailableFireSeat(npc);
  if (
    fireSeatChoice &&
    npc.fireSeatCooldown <= 0 &&
    random() < 0.28
  ) {
    releaseFireSeat(npc);
    npc.fireSeatIndex = fireSeatChoice.index;
    npc.fireApproachTimer = 0;
    fireSeatChoice.seat.occupiedBy = npc.index;
    npc.taskTargetIndex = -1;
    npc.taskPhase = "travel";
    npc.thinkTimer = 20 + random() * 15;
    npc.taskTimer = 0;
    npc.aiState = "fireside";
    npc.goalX = fireSeatChoice.seat.approachX;
    npc.goalZ = fireSeatChoice.seat.approachZ;
    setNPCThought(npc, "到營火旁坐著歇腳，吃點熱食。", 3.2);
    return;
  }

  const tree = findNearestLocation(npc, treeLocations, 26);
  const rock = findNearestLocation(npc, rockLocations, 26);
  const companion = findNearestNPC(
    npc,
    citizenNPCs,
    (9 + npc.personality * 4) * getNPCVisionRangeMultiplier(),
  );
  const taskOrder = citizenTaskOrders[npc.routine];
  const startAt = npc.planCount % taskOrder.length;
  let task = "explore";

  for (let offset = 0; offset < taskOrder.length; offset += 1) {
    const candidate = taskOrder[(startAt + offset) % taskOrder.length];
    if (candidate === "gather" && (tree || rock)) {
      task = candidate;
      npc.planCount += offset + 1;
      break;
    }
    if (candidate === "socialize" && companion) {
      task = candidate;
      npc.planCount += offset + 1;
      break;
    }
    if (candidate === "observe" || candidate === "explore") {
      task = candidate;
      npc.planCount += offset + 1;
      break;
    }
  }

  npc.taskTargetIndex = -1;
  npc.taskPhase = task === "observe" ? "act" : "travel";
  npc.thinkTimer = 5 + random() * 55;
  npc.taskTimer = task === "observe" ? npc.thinkTimer : 0;
  npc.aiState = task;

  if (task === "gather") {
    const useTree = tree && (!rock || random() < 0.65);
    const resource = useTree ? tree : rock;
    const deltaX = npc.x - resource.x;
    const deltaZ = npc.z - resource.z;
    const distance = Math.hypot(deltaX, deltaZ) || 1;
    npc.goalX = resource.x + (deltaX / distance) * 1.25;
    npc.goalZ = resource.z + (deltaZ / distance) * 1.25;
    setNPCThought(npc, useTree ? "去樹旁採集枝條。" : "到石堆搜尋可用材料。", 3.2);
    return;
  }

  if (task === "socialize") {
    npc.taskTargetIndex = companion.index;
    setNPCThought(npc, "找位旅人交換消息。", 3.2);
    return;
  }

  if (task === "observe") {
    npc.goalX = npc.x;
    npc.goalZ = npc.z;
    setNPCThought(npc, "停下觀察周遭動靜。", 3.2);
    return;
  }

  const angle = random() * Math.PI * 2;
  const distance = 8 + random() * 10;
  npc.goalX = THREE.MathUtils.clamp(npc.x + Math.cos(angle) * distance, -npcLimit, npcLimit);
  npc.goalZ = THREE.MathUtils.clamp(npc.z + Math.sin(angle) * distance, -npcLimit, npcLimit);
  setNPCThought(npc, "沿附近地勢走一圈，確認周遭。", 3.2);
}

function chooseInteriorCitizenWander(npc) {
  let selectedGoal = null;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const goalX =
      (random() * 2 - 1) * Math.max(6, cityInteriorLimit - 4);
    const goalZ =
      (random() * 2 - 1) * Math.max(6, cityInteriorLimit - 4);
    const separated = npcCrowd.every(
      (other) =>
        other === npc ||
        !other.alive ||
        other.role !== "civilian" ||
        Math.hypot(
          goalX - other.x,
          goalZ - other.z,
        ) >= 2.5,
    );
    if (
      separated &&
      isNPCNavigationPositionWalkable(npc, goalX, goalZ)
    ) {
      selectedGoal = { x: goalX, z: goalZ };
      break;
    }
  }
  if (!selectedGoal) {
    selectedGoal = {
      x: THREE.MathUtils.clamp(npc.x, -cityInteriorLimit, cityInteriorLimit),
      z: THREE.MathUtils.clamp(npc.z, -cityInteriorLimit, cityInteriorLimit),
    };
  }
  npc.goalX = selectedGoal.x;
  npc.goalZ = selectedGoal.z;
  npc.aiState = "castle-wander";
  npc.taskPhase = "travel";
  npc.taskTargetIndex = -1;
  npc.thinkTimer = 999;
  npc.taskTimer = 0;
  npc.fireSeatIndex = -1;
  invalidateNPCPathRequest(npc, npc.goalX, npc.goalZ);
  npc.navPath.length = 0;
  setNPCThought(npc, "在城塞內四處走走，保持道路暢通。", 2.8);
}

function npcCommutesOutsideCity(npc) {
  return npc.refugeState === "flee" ||
    (npc.profession === "citizen" && npc.role === "civilian" &&
    (npc.aiState === "travel-village" ||
      npc.aiState === "village-wander" ||
      npc.aiState === "travel-castle" ||
      npc.aiState === "gate-closed-return" ||
      (npc.aiState === "flee" && !isPhysicallyInsideCity(npc))));
}

function getCitizenVillagePoint(npc) {
  const point = villageWorkPoints[
    Math.max(0, npc.villageWorkPointIndex) % villageWorkPoints.length
  ];
  const slot = npc.index % 4;
  const localX = (slot % 2 - 0.5) * 1.45;
  const localZ = (Math.floor(slot / 2) - 0.5) * 1.1;
  return {
    x:
      point.x +
      Math.cos(point.rotationY) * localX +
      Math.sin(point.rotationY) * localZ,
    z:
      point.z -
      Math.sin(point.rotationY) * localX +
      Math.cos(point.rotationY) * localZ,
  };
}

function getCitizenVillageEntryPoint(npc) {
  const point = villageWorkPoints[
    Math.max(0, npc.villageWorkPointIndex) % villageWorkPoints.length
  ];
  const distanceFromCenter = point.depth * point.scale / 2 + 0.9;
  return {
    x: point.x + Math.sin(point.rotationY) * distanceFromCenter,
    z: point.z + Math.cos(point.rotationY) * distanceFromCenter,
  };
}

function beginVillageCommute(npc) {
  npc.commutePhase = "approach-gate";
  npc.commuteReleaseTimer = getCitizenGateLane(npc).phaseDelay;
  const target = getCitizenVillagePoint(npc);
  npc.aiState = "travel-village";
  npc.taskPhase = "travel";
  npc.goalX = target.x;
  npc.goalZ = target.z;
  npc.cityWanderRemaining = 0;
  invalidateNPCPathRequest(npc, target.x, target.z);
  npc.navPath.length = 0;
  setNPCThought(npc, "輪到我前往村莊閒逛，沿北門道路出發。", 3.2);
}

function getCitizenVillageDoorPoint(npc, forwardOffset = 0) {
  const point = villageWorkPoints[
    Math.max(0, npc.villageWorkPointIndex) % villageWorkPoints.length
  ];
  const distanceFromCenter =
    point.depth * point.scale / 2 + forwardOffset;
  return {
    x: point.x + Math.sin(point.rotationY) * distanceFromCenter,
    z: point.z + Math.cos(point.rotationY) * distanceFromCenter,
  };
}

function beginCastleCommute(npc) {
  npc.commutePhase = "exit-house";
  const lane = getCitizenGateLane(npc);
  npc.aiState = "travel-castle";
  npc.taskPhase = "travel";
  npc.goalX = lane.x;
  npc.goalZ = -wallEdge + 13;
  npc.villageWanderRemaining = 0;
  invalidateNPCPathRequest(npc, npc.goalX, npc.goalZ);
  npc.navPath.length = 0;
  setNPCThought(npc, "村莊的事情做完了，現在返回城塞。", 3.2);
}

function getCitizenGateLane(npc) {
  const laneCount = 5;
  const laneSpacing = 1.45;
  const laneIndex = (npc.index + npc.villageWorkPointIndex) % laneCount;
  return {
    x: (laneIndex - (laneCount - 1) / 2) * laneSpacing,
    phaseDelay: laneIndex * 0.42,
  };
}

function chooseVillageCitizenWander(npc) {
  let selectedGoal = null;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const point =
      villageWorkPoints[Math.floor(random() * villageWorkPoints.length)];
    const angle = random() * Math.PI * 2;
    const distance = 4.5 + random() * 8;
    const goalX = point.x + Math.cos(angle) * distance;
    const goalZ = point.z + Math.sin(angle) * distance;
    const separated = npcCrowd.every(
      (other) =>
        other === npc ||
        !other.alive ||
        other.role !== "civilian" ||
        Math.hypot(goalX - other.x, goalZ - other.z) >= 2.5,
    );
    if (
      separated &&
      isNPCNavigationPositionWalkable(npc, goalX, goalZ)
    ) {
      selectedGoal = { x: goalX, z: goalZ };
      break;
    }
  }
  if (!selectedGoal) {
    const home = getCitizenVillageEntryPoint(npc);
    selectedGoal = home;
  }
  npc.aiState = "village-wander";
  npc.taskPhase = "travel";
  npc.goalX = selectedGoal.x;
  npc.goalZ = selectedGoal.z;
  npc.taskTimer = 0;
  if (
    !Number.isFinite(npc.villageWanderRemaining) ||
    npc.villageWanderRemaining <= 0
  ) {
    npc.villageWanderRemaining = 12 + random() * 12;
  }
  invalidateNPCPathRequest(npc, npc.goalX, npc.goalZ);
  npc.navPath.length = 0;
  setNPCThought(npc, "沿村莊道路走走，看看其他住戶在忙些什麼。", 2.8);
}

function invalidateNPCPathRequest(npc, targetX = npc.goalX, targetZ = npc.goalZ) {
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.pendingNavTargetX = targetX;
  npc.pendingNavTargetZ = targetZ;
  npc.navTargetX = targetX;
  npc.navTargetZ = targetZ;
  npc.navRetryTimer = 0;
}

function getCitizenCommuteWaypoint(npc) {
  const finalVillageTarget = getCitizenVillagePoint(npc);
  const villageEntry = getCitizenVillageEntryPoint(npc);
  const villageHome =
    villageWorkPoints[
      Math.max(0, npc.villageWorkPointIndex) % villageWorkPoints.length
    ];
  const insideCastle = isPhysicallyInsideCity(npc);
  const gateLane = getCitizenGateLane(npc);
  const northGateInterior = { x: gateLane.x, z: gateZ + 5 };
  const gateAlignment = { x: gateLane.x, z: gateZ - 1.25 };
  const northGateExterior = { x: gateLane.x, z: gateFaceZ - 3.8 };
  const villageRoadStart = {
    x: 0,
    z: Math.max(villageHome.z, -hillSlopeEndRadius),
  };

  if (npc.aiState === "travel-castle") {
    if (npc.commutePhase === "exit-house") {
      const doorway = getCitizenVillageDoorPoint(npc, -0.55);
      if (
        Math.hypot(npc.x - doorway.x, npc.z - doorway.z) <= 0.75
      ) {
        npc.commutePhase = "cross-house-door";
      }
      return doorway;
    }
    if (npc.commutePhase === "cross-house-door") {
      if (
        Math.hypot(npc.x - villageEntry.x, npc.z - villageEntry.z) <= 0.9
      ) {
        npc.commutePhase = "leave-village";
      }
      return villageEntry;
    }
    if (npc.commutePhase === "leave-village") {
      if (
        Math.hypot(
          npc.x - villageRoadStart.x,
          npc.z - villageRoadStart.z,
        ) <= 1
      ) {
        npc.commutePhase = "approach-gate";
      }
      return villageRoadStart;
    }
  }

  if (npc.aiState === "travel-village" || npc.aiState === "gate-closed-return") {
    if (npc.commutePhase === "return-village-road") {
      if (
        Math.hypot(
          npc.x - villageRoadStart.x,
          npc.z - villageRoadStart.z,
        ) <= 1
      ) {
        npc.commutePhase = "village";
      }
      return villageRoadStart;
    }
    if (npc.commutePhase === "approach-gate") {
      if (
        Math.hypot(
          npc.x - northGateInterior.x,
          npc.z - northGateInterior.z,
        ) <= 1.8
      ) {
        npc.commutePhase = "align-gate";
      }
      return northGateInterior;
    }
    if (npc.commutePhase === "align-gate") {
      if (npc.z <= gateAlignment.z + 0.9) {
        npc.commutePhase = "cross-gate";
      }
      return gateAlignment;
    }
    if (npc.commutePhase === "cross-gate") {
      if (npc.z <= northGateExterior.z + 0.9) {
        npc.commutePhase = "leave-gate";
      }
      return northGateExterior;
    }
    if (npc.commutePhase === "leave-gate") {
      if (npc.z <= villageRoadStart.z + 1) {
        npc.commutePhase = "village";
      }
      return villageRoadStart;
    }
    if (npc.commutePhase === "village" || npc.commutePhase === "enter-house") {
      return isCitizenEnteringVillageHouse(npc, villageEntry.x, villageEntry.z)
        ? finalVillageTarget
        : villageEntry;
    }
    npc.commutePhase = "approach-gate";
    return northGateInterior;
  }

  if (
    Math.hypot(npc.x - finalVillageTarget.x, npc.z - finalVillageTarget.z) <
      4.5
  ) {
    if (
      Math.hypot(npc.x - villageEntry.x, npc.z - villageEntry.z) > 0.8
    ) {
      return villageEntry;
    }
  }
  if (npc.z < villageRoadStart.z - 2) return villageRoadStart;
  if (!insideCastle) return northGateInterior;
  return { x: npc.goalX, z: npc.goalZ };
}

function updateCitizenCommute(npc, delta) {
  if (!npcCommutesOutsideCity(npc)) return false;

  if (
    npc.aiState === "travel-village" &&
    isPhysicallyInsideCity(npc) &&
    !gateDestroyed &&
    (
      gateTargetOpenAmount <= 0.5 ||
      gateOpenAmount < 0.95
    )
  ) {
    npc.aiState = "castle-wander";
    npc.taskPhase = "travel";
    npc.thinkTimer = 0;
    npc.taskTimer = 0;
    npc.commuteReleaseTimer = 0;
    npc.cityWanderRemaining = Math.max(
      8,
      npc.cityWanderRemaining || 0,
    );
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navRetryTimer = 0;
    npc.moving = false;
    npc.movementState = "idle";
    chooseInteriorCitizenWander(npc);
    setNPCThought(npc, "城門已關閉，今天先留在城塞內活動。", 3.6);
    return true;
  }

  if (npc.aiState === "village-wander") {
    if (npc.taskPhase === "travel") {
      const distance = moveNPCTo(
        npc,
        npc.goalX,
        npc.goalZ,
        delta,
        0.75,
      );
      if (distance <= 0.8) {
        npc.taskPhase = "rest";
        npc.taskTimer = 7 + random() * 10;
        npc.moving = false;
        npc.movementState = "idle";
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
      }
      return true;
    }
    npc.moving = false;
    npc.movementState = "idle";
    npc.villageWanderRemaining = Math.max(
      0,
      (npc.villageWanderRemaining || 0) - delta,
    );
    npc.taskTimer = Math.max(0, npc.taskTimer - delta);
    if (npc.taskTimer === 0) {
      if (npc.villageWanderRemaining <= 0) {
        beginCastleCommute(npc);
      } else {
        chooseVillageCitizenWander(npc);
        npc.taskTimer = 0;
      }
    }
    return true;
  }

  if (npc.aiState === "travel-village" || npc.aiState === "gate-closed-return") {
    npc.commuteReleaseTimer = Math.max(
      0,
      (npc.commuteReleaseTimer || 0) - delta,
    );
    if (npc.commuteReleaseTimer > 0) {
      npc.moving = false;
      npc.movementState = "idle";
      return true;
    }
    const target = getCitizenCommuteWaypoint(npc);
    npc.goalX = target.x;
    npc.goalZ = target.z;
      const distance = moveNPCTo(npc, target.x, target.z, delta, 0.65);
    const arrivedAtVillage =
      distance <= 0.7 &&
      Math.hypot(
        npc.x - getCitizenVillagePoint(npc).x,
        npc.z - getCitizenVillagePoint(npc).z,
      ) <= 1.2;
    if (arrivedAtVillage) {
      chooseVillageCitizenWander(npc);
    }
    return true;
  }

  const outsideCity =
    !isPhysicallyInsideCity(npc) &&
    npc.z < gateFaceZ + 2;
  const closeToGate =
    Math.abs(npc.x) <= gateHalfWidth + 2.5 &&
    Math.abs(npc.z - gateFaceZ) <= 18;
  if (
    npc.aiState === "travel-castle" &&
    outsideCity &&
    closeToGate &&
    !gateDestroyed &&
    gateTargetOpenAmount <= 0.5
  ) {
    npc.aiState = "gate-closed-return";
    npc.commutePhase = "return-village-road";
    npc.taskPhase = "travel";
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navRetryTimer = 0;
    const target = getCitizenVillagePoint(npc);
    npc.goalX = target.x;
    npc.goalZ = target.z;
    invalidateNPCPathRequest(npc, target.x, target.z);
    setNPCThought(
      npc,
      "城門已經關上，先返回村莊等待守軍開門。",
      4.2,
    );
    return true;
  }

  const gateLane = getCitizenGateLane(npc);
  const castleX = gateLane.x;
  const castleZ = -wallEdge + 13;
  npc.goalX = castleX;
  npc.goalZ = castleZ;
  const returnTarget = getCitizenCommuteWaypoint(npc);
  npc.goalX = returnTarget.x;
  npc.goalZ = returnTarget.z;
  const distance = moveNPCTo(
    npc,
    returnTarget.x,
    returnTarget.z,
    delta,
    0.7,
  );
  if (
    distance <= 0.75 &&
    Math.hypot(npc.x - castleX, npc.z - castleZ) <= 1.2
  ) {
    npc.cityWanderRemaining = 12 + random() * 6;
    npc.aiState = "castle-wander";
    npc.taskPhase = "travel";
    npc.thinkTimer = 10 + random() * 14;
    npc.taskTimer = 0;
    npc.goalX = npc.x;
    npc.goalZ = npc.z;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    chooseInteriorCitizenWander(npc);
    setNPCThought(npc, "已回到城塞內，先在各處閒逛走走。", 3.4);
  }
  return true;
}

function updateCitizenTask(npc, delta) {
  if (npc.aiState === "castle-wander") {
    npc.cityWanderRemaining = Math.max(
      0,
      (npc.cityWanderRemaining || 0) - delta,
    );
    if (npc.cityWanderRemaining === 0) {
      beginVillageCommute(npc);
      return;
    }
    if (npc.taskPhase === "travel") {
      const distance = moveNPCTo(
        npc,
        npc.goalX,
        npc.goalZ,
        delta,
        0.75,
      );
      if (distance <= 0.8) {
        npc.taskPhase = "rest";
        npc.taskTimer = 6 + random() * 9;
        npc.moving = false;
        npc.movementState = "idle";
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
      }
      return;
    }

    npc.moving = false;
    npc.movementState = "idle";
    npc.taskTimer = Math.max(0, npc.taskTimer - delta);
    if (npc.taskTimer === 0) {
      if (npc.villageCommuteEnabled) {
        if (npc.cityWanderRemaining === 0) {
          beginVillageCommute(npc);
          return;
        }
      }
      chooseInteriorCitizenWander(npc);
    }
    return;
  }

  if (npc.thinkTimer <= 0) {
    if (npc.fireSeatIndex >= 0 && !releaseFireSeat(npc)) {
      npc.thinkTimer = 1;
      return;
    }
    npc.fireSeatCooldown = 45 + random() * 75;
    npc.taskTargetIndex = -1;
    npc.thought = "";
    npc.thoughtTimer = 0;
    if (npc.profession === "citizen" && npc.role === "civilian") {
      chooseCitizenTask(npc);
    } else {
      npc.aiState = "wander";
    }
    return;
  }

  const companion = npc.taskTargetIndex >= 0 ? npcCrowd[npc.taskTargetIndex] : null;
  if (npc.aiState === "socialize" && (!companion || !companion.alive)) {
    if (npc.profession === "citizen" && npc.role === "civilian") {
      chooseCitizenTask(npc);
    } else {
      npc.aiState = "wander";
      npc.thinkTimer = 0;
    }
    return;
  }

  if (npc.taskPhase === "travel") {
    if (npc.aiState === "socialize") {
      const deltaX = npc.x - companion.x;
      const deltaZ = npc.z - companion.z;
      const distance = Math.hypot(deltaX, deltaZ) || 1;
      npc.goalX = companion.x + (deltaX / distance) * 1.4;
      npc.goalZ = companion.z + (deltaZ / distance) * 1.4;
    }
    const stoppingDistance = npc.aiState === "gather" ? 0.9 : 1.2;
    const distance = moveNPCTo(npc, npc.goalX, npc.goalZ, delta, stoppingDistance);
    const fireSeat = npc.aiState === "fireside"
      ? fireSeatPoints[npc.fireSeatIndex]
      : null;
    if (fireSeat) {
      npc.fireApproachTimer = (npc.fireApproachTimer || 0) + delta;
      const seatDistance = Math.hypot(fireSeat.sitX - npc.x, fireSeat.sitZ - npc.z);
      const blockedApproachFinished =
        npc.fireApproachTimer >= 0.8 &&
        seatDistance <= 3.2;
      if (blockedApproachFinished) {
        placeNPCInFireSeat(npc, fireSeat);
        npc.taskTimer = npc.thinkTimer;
        return;
      }
    }
    if (distance <= stoppingDistance + 0.05) {
      npc.taskPhase = "act";
      npc.taskTimer = npc.thinkTimer;
      if (fireSeat) placeNPCInFireSeat(npc, fireSeat);
    }
    return;
  }

  npc.moving = false;
  npc.taskTimer = Math.max(0, npc.taskTimer - delta);
  if (npc.aiState === "socialize") {
    npc.heading = Math.atan2(companion.x - npc.x, companion.z - npc.z);
  } else if (npc.aiState === "fireside") {
    const seat = fireSeatPoints[npc.fireSeatIndex];
    if (seat) npc.heading = seat.heading;
  } else if (npc.aiState === "observe" || npc.aiState === "explore") {
    npc.heading += Math.sin(elapsed * 0.8 + npc.phase) * delta * 0.35;
  }
  if (npc.taskTimer === 0) {
    if (!releaseFireSeat(npc)) {
      npc.taskTimer = 0.6;
      setNPCThought(npc, "先讓一讓，出口有人擋著。", 1.2);
      return;
    }
    npc.fireSeatCooldown = 45 + random() * 75;
    if (npc.profession === "citizen" && npc.role === "civilian") {
      chooseCitizenTask(npc);
    } else {
      npc.aiState = "wander";
      npc.thinkTimer = 0;
    }
  }
}

function updateChefCooking(npc, delta) {
  if (npc.taskPhase === "travel") {
    const distance = moveNPCTo(
      npc,
      kitchenDoorApproachPoint.x,
      kitchenDoorApproachPoint.z,
      delta,
      0.45,
    );
    if (distance <= 0.5) {
      npc.taskPhase = "enter-kitchen";
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
    }
    return;
  }

  if (npc.taskPhase === "enter-kitchen") {
    const distance = moveNPCTo(
      npc,
      kitchenDoorThresholdPoint.x,
      kitchenDoorThresholdPoint.z,
      delta,
      0.25,
    );
    if (distance <= 0.3) {
      npc.taskPhase = "travel-kitchen";
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
    }
    return;
  }

  if (npc.taskPhase === "travel-kitchen") {
    const distance = moveNPCTo(
      npc,
      kitchenCookingPoint.x,
      kitchenCookingPoint.z,
      delta,
      0.45,
    );
    if (distance <= 0.5) {
      npc.x = kitchenCookingPoint.x;
      npc.z = kitchenCookingPoint.z;
      npc.heading = kitchenCookingPoint.heading;
      npc.taskPhase = "act";
      npc.moving = false;
      npc.taskTimer = 18 + random() * 10;
      npc.thinkTimer = npc.taskTimer + 5;
      setNPCThought(npc, "先切食材，再慢火烹煮，香味很快就會傳出去。", 4);
    }
    return;
  }

  const cookingDistance = Math.hypot(
    kitchenCookingPoint.x - npc.x,
    kitchenCookingPoint.z - npc.z,
  );
  if (cookingDistance > 0.35) {
    npc.taskPhase = "travel-kitchen";
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    return;
  }
  npc.x = kitchenCookingPoint.x;
  npc.z = kitchenCookingPoint.z;
  npc.moving = false;
  npc.movementState = "idle";
  npc.heading = kitchenCookingPoint.heading;
  npc.taskTimer = Math.max(0, npc.taskTimer - delta);
  if (npc.taskTimer === 0) {
    kitchenMealStock = Math.min(12, kitchenMealStock + 4);
    npc.aiState = "wander";
    npc.taskPhase = "travel";
    npc.thinkTimer = 0;
    npc.chefCookingCooldown = 35 + random() * 30;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    setNPCThought(
      npc,
      `食物做好了，廚房現在存放 ${kitchenMealStock} 份熱餐。`,
      4.5,
    );
    return;
  }

  if (Math.ceil(npc.taskTimer) % 6 === 0 && npc.thoughtTimer <= 0) {
    const progressThoughts = [
      "食材準備好了，現在開始入鍋。",
      "火候剛好，再調整一下鹽和香草。",
      "最後收汁，這一鍋快完成了。",
    ];
    setNPCThought(
      npc,
      progressThoughts[Math.floor(random() * progressThoughts.length)],
      3,
    );
  }
}

function getWallPatrolRanges(side) {
  const limit = wallEdge - 8;
  const clearRadius = towerOuterRadius + npcCollisionRadius * 1.2 + 0.65;
  const blockedRanges = towerPositions
    .filter((tower) =>
      side === 0
        ? Math.abs(tower.z + wallEdge) < 0.01
        : side === 1
          ? Math.abs(tower.z - wallEdge) < 0.01
          : side === 2
            ? Math.abs(tower.x - wallEdge) < 0.01
            : Math.abs(tower.x + wallEdge) < 0.01,
    )
    .map((tower) => side < 2 ? tower.x : tower.z)
    .map((center) => [
      Math.max(-limit, center - clearRadius),
      Math.min(limit, center + clearRadius),
    ])
    .concat(
      [...stairRailingCollisionBoxes, ...stairSolidCollisionBoxes, ...stairWallCollisionBoxes]
        .filter((box) => {
          const wallSupport = (wallThickness + 2 * fortificationScale) / 2;
          const fixed = side === 0
            ? -wallEdge
            : side === 1
              ? wallEdge
              : side === 2
                ? wallEdge
                : -wallEdge;
          const boxMinimum = side < 2 ? box.minZ : box.minX;
          const boxMaximum = side < 2 ? box.maxZ : box.maxX;
          return boxMinimum <= fixed + wallSupport && boxMaximum >= fixed - wallSupport;
        })
        .map((box) => [
          Math.max(-limit, (side < 2 ? box.minX : box.minZ) - clearRadius),
          Math.min(limit, (side < 2 ? box.maxX : box.maxZ) + clearRadius),
        ]),
    )
    .sort((left, right) => left[0] - right[0]);

  const ranges = [];
  let cursor = -limit;
  for (const [blockedStart, blockedEnd] of blockedRanges) {
    if (blockedStart - cursor >= 1.8) ranges.push([cursor, blockedStart]);
    cursor = Math.max(cursor, blockedEnd);
  }
  if (limit - cursor >= 1.8) ranges.push([cursor, limit]);
  return ranges.length > 0 ? ranges : [[-limit, limit]];
}

function findSafeWallSpawnPosition(side) {
  const candidates = [];
  for (const [start, end] of getWallPatrolRanges(side)) {
    for (let along = start + 0.5; along <= end - 0.5; along += 1) {
      candidates.push(
        side === 0 ? { x: along, z: -wallEdge } :
        side === 1 ? { x: along, z: wallEdge } :
        side === 2 ? { x: wallEdge, z: along } :
        { x: -wallEdge, z: along },
      );
    }
  }
  for (let attempt = 0; attempt < candidates.length; attempt += 1) {
    const position = candidates[Math.floor(random() * candidates.length)];
    if (isNPCSpawnPositionWalkable(position.x, position.z, wallTopY, true)) {
      return position;
    }
  }
  return candidates.find((position) =>
    isNPCSpawnPositionWalkable(position.x, position.z, wallTopY, true),
  ) ?? null;
}

function getWallGuardHeading(side) {
  if (side === 0) return 0;
  if (side === 1) return Math.PI;
  if (side === 2) return -Math.PI / 2;
  return Math.PI / 2;
}

const wallPatrolRoute = [
  { x: -wallEdge, z: -wallEdge },
  ...towerPositions
    .filter((tower) => tower.z === -wallEdge && Math.abs(tower.x) < wallEdge)
    .sort((left, right) => left.x - right.x)
    .map((tower) => ({ x: tower.x, z: tower.z })),
  { x: wallEdge, z: -wallEdge },
  { x: wallEdge, z: wallEdge },
  { x: -wallEdge, z: wallEdge },
];

function getWallSideForSegment(start, end) {
  if (Math.abs(start.z - end.z) < 0.01) {
    return start.z < 0 ? 0 : 1;
  }
  return end.x > 0 ? 2 : 3;
}

function chooseWallPatrolRouteTarget(npc) {
  const isPointOnCurrentWall = (point) => {
    const tolerance = 0.75;
    if (npc.wallSide === 0) return Math.abs(point.z + wallEdge) <= tolerance;
    if (npc.wallSide === 1) return Math.abs(point.z - wallEdge) <= tolerance;
    if (npc.wallSide === 2) return Math.abs(point.x - wallEdge) <= tolerance;
    return Math.abs(point.x + wallEdge) <= tolerance;
  };
  if (
    npc.wallPatrolRouteIndex >= 0 &&
    npc.wallPatrolRouteIndex < wallPatrolRoute.length &&
    isPointOnCurrentWall(
      wallPatrolRoute[npc.wallPatrolRouteIndex],
    )
  ) {
    return wallPatrolRoute[npc.wallPatrolRouteIndex];
  }

  let routeIndex = 0;
  let bestScore = -Infinity;
  for (let index = 0; index < wallPatrolRoute.length; index += 1) {
    const point = wallPatrolRoute[index];
    if (!isPointOnCurrentWall(point)) continue;
    let ahead = 0;
    if (npc.wallSide === 0) ahead = (point.x - npc.x) * npc.wallPatrolDirection;
    else if (npc.wallSide === 1) ahead = (npc.x - point.x) * npc.wallPatrolDirection;
    else if (npc.wallSide === 2) ahead = (point.z - npc.z) * npc.wallPatrolDirection;
    else ahead = (npc.z - point.z) * npc.wallPatrolDirection;
    if (ahead <= 0.1) continue;
    const sideDistance =
      npc.wallSide < 2
        ? Math.abs(point.z - npc.z)
        : Math.abs(point.x - npc.x);
    const score = -ahead - sideDistance * 10;
    if (score > bestScore) {
      bestScore = score;
      routeIndex = index;
    }
  }
  if (bestScore === -Infinity) {
    routeIndex = npc.wallPatrolDirection > 0 ? 0 : wallPatrolRoute.length - 1;
  }
  npc.wallPatrolRouteIndex = routeIndex;
  return wallPatrolRoute[routeIndex];
}

function getTowerExitWaypoint(npc, target) {
  const interiorRadius =
    towerUpperOuterRadius - towerInwardWallExtra + 0.2;
  let insideTower = false;
  for (const [towerIndex, tower] of towerPositions.entries()) {
    const centerX = npc.x - tower.x;
    const centerZ = npc.z - tower.z;
    const centerDistance = Math.hypot(centerX, centerZ);
    const lockedToTower =
      npc.wallTowerExitIndex === towerIndex ||
      npc.wallTowerEntryIndex === towerIndex;
    if (centerDistance > interiorRadius && !lockedToTower) {
      if (centerDistance > towerOuterRadius + 2.2) continue;
      const targetRouteIndex = wallPatrolRoute.indexOf(target);
      if (
        Math.hypot(target.x - tower.x, target.z - tower.z) >= 0.1 ||
        targetRouteIndex < 0
      ) continue;
      let approachDirection = tower.passageDirections[0];
      let bestAlignment = -Infinity;
      for (const direction of tower.passageDirections) {
        const alignment =
          direction[0] * centerX +
          direction[1] * centerZ;
        if (alignment <= bestAlignment) continue;
        approachDirection = direction;
        bestAlignment = alignment;
      }
      const approachRadius =
        towerOuterRadius + npcCollisionRadius * npc.scale;
      return {
        x: tower.x + approachDirection[0] * approachRadius,
        z: tower.z + approachDirection[1] * approachRadius,
        towerApproachWaypoint: true,
        towerIndex,
      };
    }
    insideTower = insideTower || centerDistance <= interiorRadius;

    let exitTarget = target;
    const targetRouteIndex = wallPatrolRoute.indexOf(target);
    const targetIsThisTower =
      Math.hypot(target.x - tower.x, target.z - tower.z) < 0.1 &&
      targetRouteIndex >= 0;
    if (lockedToTower && !targetIsThisTower) {
      npc.wallTowerExitIndex = -1;
      continue;
    }
    if (targetIsThisTower) {
      if (
        npc.wallTowerEntryIndex === towerIndex &&
        centerDistance <= 1.35
      ) {
        npc.wallTowerEntryIndex = -1;
      }
      if (
        npc.wallTowerExitIndex !== towerIndex &&
        centerDistance > 1.35
      ) {
        return {
          x: tower.x,
          z: tower.z,
          towerCenterWaypoint: true,
        };
      }
      npc.wallTowerExitIndex = towerIndex;
      const nextRouteIndex =
        (targetRouteIndex + npc.wallPatrolDirection + wallPatrolRoute.length) %
        wallPatrolRoute.length;
      exitTarget = wallPatrolRoute[nextRouteIndex];
      npc.wallSide = getWallSideForSegment(
        wallPatrolRoute[targetRouteIndex],
        exitTarget,
      );
    }
    const targetX = exitTarget.x - tower.x;
    const targetZ = exitTarget.z - tower.z;
    let selected = null;
    let bestAlignment = -Infinity;
    for (const [directionX, directionZ] of tower.passageDirections) {
      const alignment = (
        directionX * targetX +
        directionZ * targetZ
      ) / Math.max(1, Math.hypot(targetX, targetZ));
      if (alignment <= bestAlignment) continue;
      selected = { directionX, directionZ };
      bestAlignment = alignment;
    }
    if (!selected) return null;
    const exitRadius = towerOuterRadius + npcCollisionRadius * npc.scale;
    return {
      x: tower.x + selected.directionX * exitRadius,
      z: tower.z + selected.directionZ * exitRadius,
    };
  }
  if (!insideTower) npc.wallTowerExitIndex = -1;
  if (!insideTower && npc.wallTowerExitIndex < 0) return null;
  return null;
}

function getWallPatrolTarget(npc, target = null) {
  if (!target) {
    const routeTarget = chooseWallPatrolRouteTarget(npc);
    return routeTarget;
  }
  const ranges = getWallPatrolRanges(npc.wallSide);
  const rangeIndex =
    npc.wallPatrolSegmentIndex >= 0
      ? npc.wallPatrolSegmentIndex % ranges.length
      : 0;
  const [minimumAlong, maximumAlong] = ranges[rangeIndex];
  const along = target
    ? npc.wallSide < 2 ? target.x : target.z
    : npc.wallPatrolDirection > 0 ? maximumAlong : minimumAlong;
  const clampedAlong = THREE.MathUtils.clamp(
    along,
    minimumAlong,
    maximumAlong,
  );
  if (npc.wallSide === 0) return { x: clampedAlong, z: -wallEdge };
  if (npc.wallSide === 1) return { x: clampedAlong, z: wallEdge };
  if (npc.wallSide === 2) return { x: wallEdge, z: clampedAlong };
  return { x: -wallEdge, z: clampedAlong };
}

function updateWallPatrolDuty(npc, delta) {
  npc.patrolPause = 0;
  npc.aiState = "wall-patrol";
  const routeTarget = chooseWallPatrolRouteTarget(npc);
  const distance = moveNPCTo(
    npc,
    routeTarget.x,
    routeTarget.z,
    delta,
    0.45,
  );
  if (distance > 0.55) return;

  const arrivedIndex = npc.wallPatrolRouteIndex;
  const nextIndex =
    (arrivedIndex + npc.wallPatrolDirection + wallPatrolRoute.length) %
    wallPatrolRoute.length;
  npc.wallSide = getWallSideForSegment(
    wallPatrolRoute[arrivedIndex],
    wallPatrolRoute[nextIndex],
  );
  npc.wallPatrolRouteIndex = nextIndex;
  npc.patrolPause = 0;
  npc.heading = getWallGuardHeading(npc.wallSide);
  if (npc.thoughtTimer <= 0 && canQueueNPCThought(npc, elapsed)) {
    setSoldierDutyThought(npc, "沿城牆持續巡查，留意城外動靜。", 2.2);
  }
}

function guardInPlace(npc) {
  npc.aiState = "solo-patrol";
  npc.patrolCooldownTimer = 0;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  npc.navBlockedTimer = 0;
}

function isOutdoorPatrolPosition(npc, x, z) {
  return Number.isFinite(x) && Number.isFinite(z) &&
    isNPCNavigationPositionWalkable(npc, x, z, true, NaN, NaN);
}

function updateSoloSoldierPatrol(npc, delta) {
  npc.patrolCooldownTimer = Math.max(
    0,
    (npc.patrolCooldownTimer || 0) - delta,
  );
  const distance = Math.hypot(npc.goalX - npc.x, npc.goalZ - npc.z);
  if (
    npc.patrolCooldownTimer <= 0 ||
    !Number.isFinite(distance) ||
    (distance > 0 && (
      distance < 0.8 ||
      hitsPatrolBuilding(
        centralPatrolBuildingBoxes, npc.goalX, npc.goalZ,
        npcCollisionRadius * npc.scale + npcObstaclePadding,
      )
    ))
  ) {
    const nextGoal =
      chooseSoldierPatrolWaypoint(npc, npc.x, npc.z, 8, 10, 26) ??
      chooseSoldierPatrolWaypoint(npc, npc.x, npc.z, 1, 2, 8);
    npc.goalX = nextGoal?.x ?? npc.x;
    npc.goalZ = nextGoal?.z ?? npc.z;
    npc.patrolCooldownTimer = nextGoal ? 8 + random() * 6 : 1;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.5);
}

const soldierPatrolFormationInterval = [14, 24];
const soldierPatrolRouteDuration = 75;
const soldierPatrolSquadLimit = 3;
const soldierPatrolSizeRange = [3, 5];
let soldierPatrolPlanTimer = 4 + random() * 6;
let soldierPatrolSquadSequence = 0;
const soldierPatrolSquads = [];

function getSoldierPatrolMembers(squad) {
  return squad.members.filter(
    (npc) =>
      npc &&
      npc.alive &&
      npc.renderActive &&
      isCastleDefender(npc) &&
      npc.patrolSquadId === squad.id &&
      npc.aiState === "city-patrol",
  );
}

function clearNPCPatrolAssignment(npc, cooldown = 20 + random() * 35) {
  npc.patrolSquadId = -1;
  npc.patrolFormationIndex = -1;
  npc.patrolCooldownTimer = cooldown;
  npc.navPath.length = 0;
  npc.navTargetX = npc.x;
  npc.navTargetZ = npc.z;
  npc.navRetryTimer = 0;
  npc.navBlockedTimer = 0;
}

function releaseSoldierPatrol(squad, cooldown = 20 + random() * 35) {
  for (const npc of squad.members) {
    if (npc.patrolSquadId !== squad.id) continue;
    clearNPCPatrolAssignment(npc, cooldown);
    if (npc.alive && npc.aiState === "city-patrol") {
      npc.aiState = "solo-patrol";
      npc.patrolCooldownTimer = 0;
    }
  }
  squad.members.length = 0;
}

function interruptSoldierPatrol(npc, target) {
  const squad = soldierPatrolSquads.find(
    (candidate) => candidate.id === npc.patrolSquadId,
  );
  if (!squad) {
    clearNPCPatrolAssignment(npc, 8);
    npc.aiState = "engage";
    npc.targetIndex = target.index;
    return;
  }

  for (const member of squad.members) {
    if (
      !member.alive ||
      member.patrolSquadId !== squad.id ||
      !canSoldierEngageTarget(member, target)
    ) {
      continue;
    }
    clearNPCPatrolAssignment(member, 12 + random() * 18);
    member.aiState = "engage";
    member.targetIndex = target.index;
    member.aiDecisionTimer = 0.2;
  }
  squad.members.length = 0;
}

function chooseSoldierPatrolWaypoint(npc, startX, startZ, minDistance, minOffset, maxOffset) {
  const interior = cityInteriorLimit - 4;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const angle = random() * Math.PI * 2;
    const offset = minOffset + random() * (maxOffset - minOffset);
    const x = THREE.MathUtils.clamp(startX + Math.cos(angle) * offset, -interior, interior);
    const z = THREE.MathUtils.clamp(startZ + Math.sin(angle) * offset, -interior, interior);
    if (
      Math.hypot(x - startX, z - startZ) >= minDistance &&
      isOutdoorPatrolPosition(npc, x, z) &&
      isNPCNavigationStepWalkable(npc, startX, startZ, x, z, true)
    ) return { x, z };
  }
  return null;
}

function createSoldierPatrolRoute(leader) {
  const route = [];
  let x = leader.x;
  let z = leader.z;
  for (let waypointIndex = 0; waypointIndex < 4; waypointIndex += 1) {
    const selected = chooseSoldierPatrolWaypoint(leader, x, z, 8, 10, 26);
    if (!selected) break;
    route.push(selected);
    x = selected.x;
    z = selected.z;
  }
  return route.length >= 2 ? route : [];
}

function formIdleSoldierPatrol() {
  const eligible = npcCrowd.filter(
    (npc) =>
      npc.alive &&
      npc.renderActive &&
      !npc.testSpawnAnchor &&
      npc.profession !== "recruiter" &&
      isCastleDefender(npc) &&
      (npc.aiState === "guard" || npc.aiState === "solo-patrol") &&
      npc.patrolSquadId < 0 &&
      npc.patrolCooldownTimer <= 0 &&
      npc.groundY < wallTopY - 0.1 &&
      npc.targetIndex < 0 &&
      gateAttackAlertTimer <= 0 &&
      isOutdoorPatrolPosition(npc, npc.x, npc.z),
  );
  if (eligible.length < soldierPatrolSizeRange[0]) return false;

  const leader = eligible[Math.floor(random() * eligible.length)];
  const members = eligible
    .filter((npc) => npc !== leader)
    .sort(
      (left, right) =>
        Math.hypot(left.x - leader.x, left.z - leader.z) -
        Math.hypot(right.x - leader.x, right.z - leader.z),
    )
    .filter((npc) => Math.hypot(npc.x - leader.x, npc.z - leader.z) <= 20);
  if (members.length < soldierPatrolSizeRange[0] - 1) return false;

  const squadSize = Math.min(
    soldierPatrolSizeRange[1],
    soldierPatrolSizeRange[0] +
      Math.floor(random() * (soldierPatrolSizeRange[1] - soldierPatrolSizeRange[0] + 1)),
  );
  const squadMembers = [leader, ...members.slice(0, squadSize - 1)];
  const route = createSoldierPatrolRoute(leader);
  if (route.length === 0) return false;

  const squad = {
    id: ++soldierPatrolSquadSequence,
    members: squadMembers,
    route,
    routeIndex: 0,
    phase: "assemble",
    phaseTimer: 0,
    elapsed: 0,
    anchorX: leader.x,
    anchorZ: leader.z,
    heading: random() * Math.PI * 2,
  };
  squadMembers.forEach((npc, index) => {
    npc.patrolSquadId = squad.id;
    npc.patrolFormationIndex = index;
    npc.aiState = "city-patrol";
    npc.targetIndex = -1;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  });
  setSoldierDutyThought(leader, "閒置人員列隊，開始城內巡邏。", 2.8);
  soldierPatrolSquads.push(squad);
  return true;
}

const soldierPatrolFormationTarget = { x: 0, z: 0 };

function getSoldierPatrolFormationTarget(squad, npc) {
  const index = Math.max(0, npc.patrolFormationIndex);
  const formationSlot = Math.max(0, index - 1);
  const lateral = index === 0
    ? 0
    : formationSlot % 2 === 0
      ? -1.35
      : 1.35;
  const rear = index === 0
    ? 0
    : (Math.floor(formationSlot / 2) + 1) * 1.5;
  const forwardX = -Math.sin(squad.heading);
  const forwardZ = -Math.cos(squad.heading);
  const rightX = Math.cos(squad.heading);
  const rightZ = -Math.sin(squad.heading);
  const waypoint =
    squad.phase === "assemble"
      ? null
      : squad.route[squad.routeIndex];
  const waypointX = waypoint?.x ?? squad.anchorX;
  const waypointZ = waypoint?.z ?? squad.anchorZ;
  const desiredX = waypointX - forwardX * rear + rightX * lateral;
  const desiredZ = waypointZ - forwardZ * rear + rightZ * lateral;
  if (
    isOutdoorPatrolPosition(npc, desiredX, desiredZ) &&
    isNPCNavigationStepWalkable(npc, waypointX, waypointZ, desiredX, desiredZ, true)
  ) {
    soldierPatrolFormationTarget.x = desiredX;
    soldierPatrolFormationTarget.z = desiredZ;
    return soldierPatrolFormationTarget;
  }
  for (let radius = 0.5; radius <= 3; radius += 0.5) {
    for (let direction = 0; direction < 12; direction += 1) {
      const angle =
        (direction / 12) * Math.PI * 2 +
        npc.patrolFormationIndex * Math.PI / 6;
      const x = desiredX + Math.cos(angle) * radius;
      const z = desiredZ + Math.sin(angle) * radius;
      if (
        isOutdoorPatrolPosition(npc, x, z) &&
        isNPCNavigationStepWalkable(npc, waypointX, waypointZ, x, z, true)
      ) {
        soldierPatrolFormationTarget.x = x;
        soldierPatrolFormationTarget.z = z;
        return soldierPatrolFormationTarget;
      }
    }
  }
  return null;
}

function updateSoldierPatrolPlanner(delta) {
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      !npc.renderActive ||
      !isCastleDefender(npc)
    ) continue;
    npc.patrolCooldownTimer = Math.max(0, (npc.patrolCooldownTimer || 0) - delta);
  }

  if (gateAttackAlertTimer > 0) {
    for (const squad of soldierPatrolSquads) releaseSoldierPatrol(squad);
    soldierPatrolSquads.length = 0;
    soldierPatrolPlanTimer = soldierPatrolFormationInterval[1];
    return;
  }

  for (let index = soldierPatrolSquads.length - 1; index >= 0; index -= 1) {
    const squad = soldierPatrolSquads[index];
    const previousMembers = squad.members;
    const members = getSoldierPatrolMembers(squad);
    for (const npc of previousMembers) {
      if (!members.includes(npc) && npc.patrolSquadId === squad.id) {
        clearNPCPatrolAssignment(npc, 12 + random() * 18);
      }
    }
    squad.elapsed += delta;
    squad.members = members;
    if (members.length < soldierPatrolSizeRange[0] || squad.elapsed >= soldierPatrolRouteDuration) {
      releaseSoldierPatrol(squad);
      soldierPatrolSquads.splice(index, 1);
      continue;
    }

    const allArrived = members.every((npc) => {
      const target = getSoldierPatrolFormationTarget(squad, npc);
      return target && Math.hypot(target.x - npc.x, target.z - npc.z) <= 0.75;
    });
    if (squad.phase === "assemble" && allArrived) {
      squad.phase = "route";
      setSoldierDutyThought(members[0], "隊形已成，依路線開始巡查。", 2.4);
      continue;
    }
    if (squad.phase === "route" && allArrived) {
      const waypoint = squad.route[squad.routeIndex];
      const nextWaypoint = squad.route[squad.routeIndex + 1];
      if (nextWaypoint) {
        squad.heading = Math.atan2(
          -(nextWaypoint.x - waypoint.x),
          -(nextWaypoint.z - waypoint.z),
        );
      }
      squad.routeIndex += 1;
      if (squad.routeIndex >= squad.route.length) {
        releaseSoldierPatrol(squad);
        soldierPatrolSquads.splice(index, 1);
        continue;
      }
      squad.members[0].patrolThought = "換組繼續沿下一段路線巡查。";
    }
  }

  soldierPatrolPlanTimer -= delta;
  if (soldierPatrolPlanTimer > 0) return;
  soldierPatrolPlanTimer =
    soldierPatrolFormationInterval[0] +
    random() *
      (soldierPatrolFormationInterval[1] - soldierPatrolFormationInterval[0]);
  if (
    soldierPatrolSquads.length >= soldierPatrolSquadLimit ||
    random() > 0.68
  ) {
    return;
  }
  formIdleSoldierPatrol();
}

function startInitialSoldierPatrols() {
  for (const soldier of soldierNPCs) {
    if (soldier.alive && !isOnWall(soldier)) {
      soldier.patrolCooldownTimer = 0;
      soldier.patrolSquadId = -1;
      soldier.patrolFormationIndex = -1;
    }
  }
  for (let attempt = 0; attempt < soldierPatrolSquadLimit; attempt += 1) {
    if (random() <= 0.72) formIdleSoldierPatrol();
  }
  soldierPatrolPlanTimer =
    soldierPatrolFormationInterval[0] +
    random() *
      (soldierPatrolFormationInterval[1] - soldierPatrolFormationInterval[0]);
}

function restartOccupationGarrisonPatrols() {
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      !npc.occupationGarrison ||
      !isCastleDefender(npc) ||
      !["soldier", "bandit"].includes(npc.role) ||
      isOnWall(npc) ||
      !isPhysicallyInsideCity(npc)
    ) continue;
    if (
      (npc.fireSeatIndex >= 0 || npc.aiState === "soldier-eat") &&
      !releaseFireSeat(npc)
    ) continue;
    if (npc.patrolSquadId >= 0) clearNPCPatrolAssignment(npc, 0);
    npc.aiState = "solo-patrol";
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.patrolCooldownTimer = 0;
    npc.aiDecisionTimer = 0;
  }

  soldierPatrolSquads.length = 0;
  soldierPatrolPlanTimer = 0.5;
}

function updateCityPatrolDuty(npc, delta) {
  const squad = soldierPatrolSquads.find(
    (candidate) => candidate.id === npc.patrolSquadId,
  );
  if (!squad) {
    clearNPCPatrolAssignment(npc);
    guardInPlace(npc);
    return;
  }
  const target = getSoldierPatrolFormationTarget(squad, npc);
  if (!target) {
    clearNPCPatrolAssignment(npc);
    guardInPlace(npc);
    return;
  }
  npc.goalX = target.x;
  npc.goalZ = target.z;
  const distance = moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.5);
  if (distance <= 0.6) {
    npc.moving = false;
    npc.movementState = "idle";
  }
}

startInitialSoldierPatrols();

function areOpposingFactions(attacker, target) {
  if (isBanditCitizenTarget(attacker, target)) return true;
  const attackerFaction = getNPCFaction(attacker);
  const targetFaction = getNPCFaction(target);
  return (
    attackerFaction !== "civilian" &&
    targetFaction !== "civilian" &&
    attackerFaction !== targetFaction
  );
}

function renderNPCProjectile(projectileIndex, projectile) {
  projectileTransform.quaternion.setFromUnitVectors(
    projectileForward,
    projectile.direction,
  );
  projectileTransform.position.set(
    projectile.x - projectile.direction.x * 0.34,
    projectile.y - projectile.direction.y * 0.34,
    projectile.z - projectile.direction.z * 0.34,
  );
  projectileTransform.scale.set(1, 1, 1);
  projectileTransform.updateMatrix();
  arrowProjectileShafts.setMatrixAt(
    projectileIndex,
    projectileTransform.matrix,
  );
  projectileTransform.position.set(
    projectile.x - projectile.direction.x * 0.06,
    projectile.y - projectile.direction.y * 0.06,
    projectile.z - projectile.direction.z * 0.06,
  );
  projectileTransform.updateMatrix();
  arrowProjectileTips.setMatrixAt(
    projectileIndex,
    projectileTransform.matrix,
  );
  projectileTransform.scale.set(
    0.9,
    0.9 + Math.min(projectile.age, 0.3) * 0.4,
    1.3 + nightStrength * 0.45,
  );
  projectileTransform.position.set(
    projectile.x - projectile.direction.x * 0.38,
    projectile.y - projectile.direction.y * 0.38,
    projectile.z - projectile.direction.z * 0.38,
  );
  projectileTransform.updateMatrix();
  arrowProjectileGlows.setMatrixAt(
    projectileIndex,
    projectile.shooterIndex === PLAYER_COMBATANT_INDEX
      ? hiddenInstanceMatrix
      : projectileTransform.matrix,
  );
}

function getNPCProjectileAim(shooter, target) {
  const cacheKey = [
    shooter.weaponType,
    target.index,
    Math.round(shooter.x * 2),
    Math.round(shooter.groundY * 2),
    Math.round(shooter.z * 2),
    Math.round(shooter.heading * 20),
    Math.round(target.x * 2),
    Math.round(target.groundY * 2),
    Math.round(target.z * 2),
    shooter.rangedLeadTarget && target.moving ? 1 : 0,
    shooter.rangedLeadTarget && target.moving ? Math.round(target.motionVelocityX * 4) : 0,
    shooter.rangedLeadTarget && target.moving ? Math.round(target.motionVelocityZ * 4) : 0,
  ].join(":");
  const cache = shooter.projectileTrajectoryCache ??= new Map();
  const cached = cache.get(cacheKey);
  if (cached?.expiresAt > elapsed) return cached.aim;
  const forwardX = -Math.sin(shooter.heading);
  const forwardZ = -Math.cos(shooter.heading);
  const origin = {
    x: shooter.x + forwardX * 0.55,
    y: shooter.groundY + 1.16,
    z: shooter.z + forwardZ * 0.55,
  };
  const velocity = calculateProjectileVelocity(
    origin,
    { x: target.x, y: target.groundY + 0.82, z: target.z },
    {
      x: shooter.rangedLeadTarget && target.moving ? target.motionVelocityX : 0,
      z: shooter.rangedLeadTarget && target.moving ? target.motionVelocityZ : 0,
    },
    shooter.weaponType === 2 ? crossbowBoltSpeed : bowArrowSpeed,
    shooter.weaponType === 2 ? 0 : projectileGravity,
  );
  const entry = {
    aim: velocity ? { origin, velocity } : null,
    clear: null,
    expiresAt: elapsed + 0.2,
  };
  cache.set(cacheKey, entry);
  if (cache.size > 32) {
    for (const [key, value] of cache) {
      if (value.expiresAt <= elapsed) cache.delete(key);
    }
    while (cache.size > 32) cache.delete(cache.keys().next().value);
  }
  return entry.aim;
}

function hasClearProjectileTrajectory(shooter, target) {
  const cacheKey = [
    shooter.weaponType,
    target.index,
    Math.round(shooter.x * 2),
    Math.round(shooter.groundY * 2),
    Math.round(shooter.z * 2),
    Math.round(shooter.heading * 20),
    Math.round(target.x * 2),
    Math.round(target.groundY * 2),
    Math.round(target.z * 2),
    shooter.rangedLeadTarget && target.moving ? 1 : 0,
    shooter.rangedLeadTarget && target.moving ? Math.round(target.motionVelocityX * 4) : 0,
    shooter.rangedLeadTarget && target.moving ? Math.round(target.motionVelocityZ * 4) : 0,
  ].join(":");
  const cached = shooter.projectileTrajectoryCache?.get(cacheKey);
  if (
    cached?.expiresAt > elapsed &&
    typeof cached.clear === "boolean"
  ) return cached.clear;
  const aim = getNPCProjectileAim(shooter, target);
  if (!aim) {
    const entry = shooter.projectileTrajectoryCache?.get(cacheKey);
    if (entry) entry.clear = false;
    return false;
  }
  if (
    target.homeCastleId &&
    target.garrisonLevel === "wall" &&
    isCourtyardStructureBlockingLine(
      shooter.x, shooter.groundY + 1.16, shooter.z,
      target.x, target.groundY + 0.82, target.z,
    )
  ) {
    const entry = shooter.projectileTrajectoryCache?.get(cacheKey);
    if (entry) entry.clear = false;
    return false;
  }
  const gravity = shooter.weaponType === 2 ? 0 : projectileGravity;
  const { origin, velocity, } = aim;
  const flightTime = Math.min(
    projectileMaxAge,
    Math.hypot(
      target.x - origin.x,
      target.z - origin.z,
    ) / Math.max(0.001, Math.hypot(velocity.x, velocity.z)),
  );
  const samples = Math.max(4, Math.ceil(flightTime / 0.035));
  for (let sample = 1; sample < samples; sample += 1) {
    const time = flightTime * sample / samples;
    const x = origin.x + velocity.x * time;
    const y = origin.y + velocity.y * time - gravity * time * time / 2;
    const z = origin.z + velocity.z * time;
    if (y <= getSurfaceHeight(x, z, true) + 0.045) {
      const entry = shooter.projectileTrajectoryCache?.get(cacheKey);
      if (entry) entry.clear = false;
      return false;
    }
  }
  const entry = shooter.projectileTrajectoryCache?.get(cacheKey);
  if (entry) entry.clear = true;
  return true;
}

function prepareProjectileGuard(projectile, shooter, target) {
  projectile.guardTargetIndex = -1;
  projectile.guardResult = null;
  if (!target || target.isPlayer || !target.renderActive || target.offscreenWakePending ||
      target.weaponType !== 0 || !target.carriesShield) return;
  projectile.guardTargetIndex = target.index;
  projectile.guardTargetGeneration = target.generation ?? 0;
  projectile.guardResult = false;
  if (!canNPCGuard(target, shooter.x, shooter.z, true) ||
      !canSeeGuardAttacker(target, shooter)) return;
  projectile.guardResult = tryNPCGuard(target, shooter.x, shooter.z, true, random());
  if (projectile.guardResult) {
    const speed = Math.hypot(projectile.velocityX, projectile.velocityZ);
    const travelTime = Math.hypot(target.x - projectile.x, target.z - projectile.z) / Math.max(speed, 0.001);
    beginNPCGuard(target, Math.max(target.guardTimer, Math.min(2, travelTime + 0.3)));
  }
}

const playerGuardPrediction = { x: 0, y: 0, z: 0 };
const playerGuardPredictionHit = { target: null, fraction: Infinity };

function findPlayerProjectileGuardTarget(projectile) {
  let startX = projectile.x;
  let startY = projectile.y;
  let startZ = projectile.z;
  for (let step = 1; step <= 8; step += 1) {
    const time = step * 0.2;
    playerGuardPrediction.x = projectile.x + projectile.velocityX * time;
    playerGuardPrediction.y = projectile.y + projectile.velocityY * time - projectile.gravity * time * time / 2;
    playerGuardPrediction.z = projectile.z + projectile.velocityZ * time;
    const target = findPlayerBoltHit(
      npcCollisionGrid, playerGuardPrediction, startX, startY, startZ, playerGuardPredictionHit,
    );
    const fraction = target ? playerGuardPredictionHit.fraction : 1;
    const endX = startX + (playerGuardPrediction.x - startX) * fraction;
    const endY = startY + (playerGuardPrediction.y - startY) * fraction;
    const endZ = startZ + (playerGuardPrediction.z - startZ) * fraction;
    if (isProjectileSegmentBlocked(
      startX, startY, startZ, endX, endY, endZ, false,
      Math.hypot(endX - startX, endY - startY, endZ - startZ),
    )) return null;
    if (target) {
      return canPlayerAttackNPC(target, getNPCFaction(target)) ? target : null;
    }
    startX = endX;
    startY = endY;
    startZ = endZ;
  }
  return null;
}

function launchNPCProjectile(shooter, target) {
  const gatePiercing =
    !shooter.renderActive &&
    target?.isPlayer &&
    canOutlyingGateSideWallArcherEngage(shooter, target);
  if (!hasRangedLineOfSight(shooter, target)) return "blocked";
  if (!hasClearProjectileTrajectory(shooter, target)) return "blocked";
  if (
    !gatePiercing &&
    isCourtyardStructureBlockingLine(
      shooter.x,
      shooter.groundY + 1.16,
      shooter.z,
      target.x,
      target.groundY + 0.82,
      target.z,
    )
  ) {
    return "blocked";
  }
  const projectile = arrowProjectileSlots.find((slot) => !slot.active);
  if (!projectile) return "exhausted";

  const aim = getNPCProjectileAim(shooter, target);
  if (!aim) return "out-of-range";
  const { origin, velocity } = aim;
  projectile.x = origin.x;
  projectile.y = origin.y;
  projectile.z = origin.z;
  projectile.velocityX = velocity.x;
  projectile.velocityY = velocity.y;
  projectile.velocityZ = velocity.z;
  projectile.gravity = shooter.weaponType === 2 ? 0 : projectileGravity;
  prepareProjectileGuard(projectile, shooter, target);
  projectile.direction.set(velocity.x, velocity.y, velocity.z).normalize();
  projectile.shooterIndex = shooter.index;
  projectile.targetIndex = target.index;
  projectile.damage = getNPCAttackDamage(shooter);
  projectile.gatePiercing = gatePiercing;
  projectile.age = 0;
  projectile.active = true;
  shooter.rangedAimStallTimer = 0;
  shooter.rangedAimStallTargetIndex = target.index;
  renderNPCProjectile(
    arrowProjectileSlots.indexOf(projectile),
    projectile,
  );
  if (shooter.weaponType === 2) {
    shooter.crossbowBoltHidden = true;
  }
  if (shooter.renderActive || target.renderActive) {
    playWeaponSound(shooter.weaponType, "fire", shooter);
  }
  return "launched";
}

function spawnBloodEffect(attacker, target) {
  if (!isPositionWithinNPCViewDistance(target.x, target.z, target.groundY + 1)) {
    return;
  }
  const impactX = target.x;
  const impactY = target.groundY + 1.05;
  const impactZ = target.z;
  const awayX = target.x - attacker.x;
  const awayZ = target.z - attacker.z;
  const awayLength = Math.hypot(awayX, awayZ) || 1;
  const sprayDirectionX = awayX / awayLength;
  const sprayDirectionZ = awayZ / awayLength;
  let spawned = 0;

  for (const particle of bloodParticleSlots) {
    if (particle.active) continue;

    const angle = random() * Math.PI * 2;
    const spread = 0.7 + random() * 1.7;
    particle.active = true;
    particle.x = impactX + (random() - 0.5) * 0.12;
    particle.y = impactY + (random() - 0.5) * 0.18;
    particle.z = impactZ + (random() - 0.5) * 0.12;
    particle.velocityX = sprayDirectionX * spread + Math.cos(angle) * (0.35 + random() * 0.65);
    particle.velocityY = 1.1 + random() * 2.2;
    particle.velocityZ = sprayDirectionZ * spread + Math.sin(angle) * (0.35 + random() * 0.65);
    particle.maxLife = 0.38 + random() * 0.52;
    particle.life = particle.maxLife;
    particle.size = 0.65 + random() * 0.9;
    spawned += 1;
    if (spawned >= 16) break;
  }
}

function updateBloodParticles(delta) {
  for (let index = 0; index < bloodParticleSlots.length; index += 1) {
    const particle = bloodParticleSlots[index];
    if (!particle.active) continue;

    particle.life -= delta;
    particle.velocityY -= 7.4 * delta;
    particle.x += particle.velocityX * delta;
    particle.y += particle.velocityY * delta;
    particle.z += particle.velocityZ * delta;
    const groundY = getSurfaceHeight(particle.x, particle.z, true);
    if (particle.y <= groundY + 0.025) {
      particle.y = groundY + 0.025;
      particle.velocityY *= -0.18;
      particle.velocityX *= 0.72;
      particle.velocityZ *= 0.72;
    }

    if (particle.life <= 0) {
      particle.active = false;
      bloodParticles.setMatrixAt(index, hiddenInstanceMatrix);
    } else if (!isPositionWithinNPCViewDistance(particle.x, particle.z, particle.y)) {
      particle.active = false;
      particle.life = 0;
      bloodParticles.setMatrixAt(index, hiddenInstanceMatrix);
    } else {
      bloodParticleTransform.position.set(particle.x, particle.y, particle.z);
      bloodParticleTransform.quaternion.identity();
      const fadeScale = particle.size * Math.min(1, particle.life / 0.12);
      bloodParticleTransform.scale.set(fadeScale, fadeScale, fadeScale);
      bloodParticleTransform.updateMatrix();
      bloodParticles.setMatrixAt(index, bloodParticleTransform.matrix);
    }
  }
}

function startCitizenRefugeAfterHit(npc, includeVillageResidents = true) {
  const villageResident =
    npc.role === "civilian" &&
    npc.profession === "citizen" &&
    Number.isInteger(npc.villageWorkPointIndex);
  if (!villageResident || !includeVillageResidents) {
    startCitizenRefuge(npc);
    return;
  }
  for (const resident of npcCrowd) {
    if (
      !resident.alive ||
      (Number.isFinite(resident.health) && resident.health <= 0) ||
      resident.role !== "civilian" ||
      resident.profession !== "citizen" ||
      !Number.isInteger(resident.villageWorkPointIndex)
    ) continue;
    startCitizenRefuge(resident);
  }
}

function startCitizenRefuge(npc) {
  if (npc.offscreenWakePending) {
    npc.refugeAfterHitPending = true;
    return;
  }
  if (!npc.renderActive && npcOffscreenWorker) {
    npcOffscreenWorker.postMessage({
      type: "citizen-refuge",
      index: npc.index,
      generation: npc.generation ?? 0,
      refugeGate: getNPCRefugeGate(npc, true),
      villageReturn: getNPCVillageReturn(npc),
    });
    return;
  }
  const beganRefuge = !npc.refugeState || npc.refugeState === "shelter";
  if (beganRefuge && npc.aiState !== "flee") {
    npc.fleeSpeedMultiplier = chooseCivilianFleeMultiplier(random());
  }
  npc.refugeCastleId = "central";
  npc.refugeState = "flee";
  npc.refugeSafeTimer = 0;
  npc.aiState = "flee";
  if (npc.fireSeatIndex >= 0) vacateFireSeat(npc);
  if (beganRefuge) {
    npc.navPath.length = 0;
    invalidateNPCPathRequest(npc, npc.x, npc.z);
    npc.moving = false;
    npc.movementState = "idle";
  }
}

function canSeeGuardAttacker(target, attacker) {
  return Math.hypot(
    attacker.x - target.x,
    attacker.groundY - target.groundY,
    attacker.z - target.z,
  ) <= getNPCTargetVisionRange(target, attacker, getNPCBaseVisionRange(target)) &&
    hasRangedLineOfSight(target, attacker);
}

function isPlayerGuarding() {
  return playerGuardHeld && gameStarted && !gamePaused && !godMapViewActive &&
    overlay.classList.contains("hidden") && playerSwordEquipped &&
    playerSwordTransitionTimer <= 0 && playerAttackTimer <= 0;
}

function finishGuardHit(hit, target, blocked) {
  const attacker = getNPCCombatTarget(hit.attackerIndex);
  if (!attacker || (attacker.generation ?? 0) !== hit.attackerGeneration) {
    console.warn("An attacker was recycled before its guard decision completed.", hit.attackerIndex);
    return;
  }
  applyNPCDamage(attacker, target, hit.damage, hit.spawnEffects, hit.projectileHit, blocked);
  if (!target.renderActive && npcOffscreenWorker) {
    npcOffscreenWorker.postMessage({
      type: "sync-states",
      states: [{
        index: target.index,
        generation: target.generation ?? 0,
        alive: target.alive,
        health: target.health,
      }],
    });
  }
}

function handleGuardResult(result) {
  const hit = pendingGuardHits.get(result.requestId);
  if (!hit) return;
  pendingGuardHits.delete(result.requestId);
  const target = npcCrowd[hit.targetIndex];
  if (!target || !target.alive || (target.generation ?? 0) !== hit.targetGeneration) return;
  let blocked = result.blocked;
  if (result.index !== hit.targetIndex || (result.generation ?? 0) !== hit.targetGeneration) {
    console.error("Offscreen guard result did not match its target.", result);
    showToast("背景防禦判定失敗，該次攻擊未套用格擋。");
    blocked = false;
  } else if (!result.matched) {
    if (target.renderActive && !target.offscreenWakePending) {
      blocked = hit.preparedGuard === null
        ? tryNPCGuard(target, hit.sourceX, hit.sourceZ, hit.projectileHit, random())
        : hit.preparedGuard && canNPCGuard(target, hit.sourceX, hit.sourceZ, hit.projectileHit);
    } else {
      console.error("Offscreen NPC guard state was unavailable.", { index: hit.targetIndex });
      showToast("背景防禦判定失敗，該次攻擊未套用格擋。");
      blocked = false;
    }
  }
  if (blocked) beginNPCGuard(target);
  finishGuardHit(hit, target, blocked);
}

function resolveCombatHit(
  attacker, target, damage, spawnEffects = true, projectileHit = false,
  preparedGuard = null, sourceX = attacker.x, sourceZ = attacker.z,
) {
  if (!target?.alive) return;
  if (target.isPlayer) {
    const blocked = !projectileHit && isPlayerGuarding() &&
      isGuardThreatInFront(target, sourceX, sourceZ);
    applyNPCDamage(attacker, target, damage, spawnEffects, projectileHit, blocked);
    return;
  }
  const eligibleWeapon = (target.role === "soldier" || target.role === "bandit") &&
    (target.weaponType === 0 || target.weaponType === 1) &&
    (!projectileHit || (target.weaponType === 0 && target.carriesShield));
  if (!eligibleWeapon) {
    applyNPCDamage(attacker, target, damage, spawnEffects, projectileHit);
    return;
  }
  if (target.renderActive && !target.offscreenWakePending) {
    const blocked = projectileHit && preparedGuard === null && !canSeeGuardAttacker(target, attacker)
      ? false
      : preparedGuard === null
      ? tryNPCGuard(target, sourceX, sourceZ, projectileHit, random())
      : preparedGuard && canNPCGuard(target, sourceX, sourceZ, projectileHit);
    if (blocked) beginNPCGuard(target);
    applyNPCDamage(attacker, target, damage, spawnEffects, projectileHit, blocked);
    return;
  }
  if (!npcOffscreenWorker) {
    console.error("Offscreen NPC guard requires the simulation worker.", target.index);
    showToast("背景防禦判定失敗，該次攻擊未套用格擋。");
    applyNPCDamage(attacker, target, damage, spawnEffects, projectileHit);
    return;
  }
  const requestId = ++nextGuardHitId;
  pendingGuardHits.set(requestId, {
    attackerIndex: attacker.index,
    attackerGeneration: attacker.generation ?? 0,
    targetIndex: target.index,
    targetGeneration: target.generation ?? 0,
    damage, spawnEffects, projectileHit, preparedGuard, sourceX, sourceZ,
  });
  npcOffscreenWorker.postMessage({
    type: "guard-attempt",
    requestId,
    index: target.index,
    generation: target.generation ?? 0,
    sourceX,
    sourceZ,
    ranged: projectileHit,
    preparedGuard,
    attacker: projectileHit && preparedGuard === null ? {
      x: attacker.x,
      z: attacker.z,
      groundY: attacker.groundY,
      visibilityRange: getNPCVisibilityRange(attacker),
      insideOutlyingCastleIds: getInsideOutlyingCastleIds(attacker),
      closedOutlyingCastleIds: getClosedOutlyingCastleIds(),
      isPlayer: attacker.isPlayer === true,
    } : null,
  });
}

function updatePlayerHealthRegeneration(delta) {
  if (
    !gameStarted ||
    gameOver ||
    !playerCombatant.alive ||
    playerCombatant.health >= playerCombatant.maxHealth
  ) {
    playerHealthRegenTimer = 0;
    return;
  }
  playerHealthRegenTimer += delta;
  const intervals = Math.floor(
    playerHealthRegenTimer / PLAYER_HEALTH_REGEN_INTERVAL,
  );
  if (intervals <= 0) return;
  const restored = Math.min(
    intervals,
    playerCombatant.maxHealth - playerCombatant.health,
  );
  if (restored <= 0) {
    playerHealthRegenTimer = 0;
    return;
  }
  playerCombatant.health += restored;
  playerHealthRegenTimer -= restored * PLAYER_HEALTH_REGEN_INTERVAL;
  if (playerCombatant.health >= playerCombatant.maxHealth) {
    playerHealthRegenTimer = 0;
  }
  playerHealthLabel.textContent =
    `${playerCombatant.health} / ${playerCombatant.maxHealth}`;
  playerHealthBar.value = playerCombatant.health;
}

function applyNPCDamage(attacker, target, damage, spawnEffects = true, projectileHit = false, blocked = false) {
  if (target.isPlayer) {
    if (!canAttackPlayer(attacker, getNPCFaction(attacker), target)) {
      if (
        target.testEnemyMode === true &&
        canTargetPlayer(attacker, getNPCFaction(attacker), target)
      ) playerHitAudio?.play(effectsVolume);
      return;
    }
    playerHealthRegenTimer = 0;
    target.health = Math.max(0, target.health - (blocked ? 1 : Math.max(1, damage - target.defense)));
    playerHealthLabel.textContent = `${target.health} / ${target.maxHealth}`;
    playerHealthBar.value = target.health;
    if (spawnEffects && !blocked) spawnBloodEffect(attacker, target);
    playerHitAudio?.play(effectsVolume);
    if (target.health === 0) {
      target.alive = false;
      scheduleSpecialistRespawn(target, performance.now() / 1000);
      finishTerritoryGame("lord");
    }
    return;
  }
  const currentRangedTarget =
    projectileHit &&
    isRangedSoldier(
      target,
      target.role === "bandit" && isCastleDefender(target),
    ) &&
    target.targetIndex >= 0
      ? getNPCCombatTarget(target.targetIndex)
      : null;
  const retainRangedTarget = Boolean(
    currentRangedTarget?.alive &&
    areArmedEnemies(target, currentRangedTarget) &&
    canNPCFightTarget(target, currentRangedTarget)
  );
  if (retainRangedTarget) {
    target.retaliationTargetIndex = -1;
    target.retaliationTimer = 0;
  }
  if (
    !retainRangedTarget &&
    attacker?.alive &&
    target?.alive &&
    isArmedNPC(attacker) &&
    ["soldier", "bandit"].includes(target.role) &&
    target.weaponType >= 0 &&
    (!attacker.isPlayer || canTargetPlayer(target, getNPCFaction(target), attacker)) &&
    (target.profession !== "recruiter" || canNPCFightTarget(target, attacker)) &&
    areArmedEnemies(attacker, target) &&
    (
      (target.aiState !== "soldier-eat" && !(target.fireSeatIndex >= 0)) ||
      releaseFireSeat(target)
    )
  ) {
    target.retaliationTargetIndex = attacker.index;
    target.retaliationTimer = 3;
    target.targetIndex = attacker.index;
    target.aiState = "engage";
    target.combatMode =
      target.targetCastleId ? "attack-castle" : "defend-castle";
    target.navPath.length = 0;
    target.navPathPending = false;
    target.navPathRequestId = -1;
    target.navRetryTimer = 0;
    target.pauseRemaining = 0;
    target.taskTimer = 0;
    target.taskPhase = "travel";
    if (target.patrolSquadId >= 0) {
      clearNPCPatrolAssignment(target, 8);
    }
  }
  const damageAfterDefense = blocked ? 1 : Math.max(1, damage - getNPCDefense(target));
  target.health = Math.max(0, target.health - damageAfterDefense);
  target.healthBarTimer = 4;
  if (spawnEffects && !blocked) spawnBloodEffect(attacker, target);
  if (target.role === "civilian") startCitizenRefugeAfterHit(target);
  if (target.health > 0) return;

  target.alive = false;
  if (target.profession === "recruiter") {
    recruitmentRespawnState.remaining = 300;
    recruitmentRespawnState.inBattle = false;
    recruitmentRespawnLastTime = document.hidden ? null : performance.now();
  }
  target.refugeAfterHitPending = false;
  target.aiState = "dead";
  target.fallProgress = 0;
  target.corpseTimer = corpseLifetime;
  target.targetIndex = -1;
  target.attackTargetIndex = -1;
  target.attackResolved = true;
  target.droppedSwordAngle = random() * Math.PI * 2;
  target.droppedSwordOffsetX = (random() - 0.5) * 0.8;
  target.droppedSwordOffsetZ = 0.45 + random() * 0.55;
  target.thoughtTimer = 0;
  target.thought = "";
  target.moving = false;
  target.healthBarTimer = 0;
  target.attackTimer = 0;
  if (attacker?.alive && attacker.targetIndex === target.index) {
    attacker.targetIndex = -1;
    attacker.actionTargetIndex = -1;
    attacker.attackTargetIndex = -1;
    attacker.attackResolved = true;
    attacker.attackTimer = 0;
    attacker.combatActive = false;
    attacker.aiState = attacker.targetCastleId
      ? attacker.enteredCity ? "assault" : "approach"
      : "guard";
    attacker.navPath.length = 0;
    attacker.navPathPending = false;
    attacker.navPathRequestId = -1;
    attacker.navRetryTimer = 0;
    const nextCastleTarget = getOffscreenCastleTarget(attacker);
    if (nextCastleTarget) {
      attacker.goalX = nextCastleTarget.x;
      attacker.goalZ = nextCastleTarget.z;
      attacker.navTargetX = nextCastleTarget.x;
      attacker.navTargetZ = nextCastleTarget.z;
      attacker.movementTargetX = nextCastleTarget.x;
      attacker.movementTargetZ = nextCastleTarget.z;
    }
  }
  if (target.index === gateCloserIndex) {
    gateCloserIndex = -1;
    target.gatePullTimer = 0;
  }
  if (
    isCastleAttacker(target) &&
    !hasCentralCastleEnemy()
  ) {
    for (const soldier of npcCrowd) {
      if (
        !soldier.alive ||
        soldier.profession === "recruiter" ||
        !isCastleDefender(soldier) ||
        isOnWall(soldier) ||
        soldier.primaryWeaponType >= 2 ||
        soldier.index === gateCloserIndex
      ) continue;
      clearNPCPatrolAssignment(soldier, 0);
      soldier.aiState = "solo-patrol";
      soldier.targetIndex = -1;
      soldier.retaliationTargetIndex = -1;
      soldier.retaliationTimer = 0;
      soldier.attackTargetIndex = -1;
      soldier.attackResolved = true;
      soldier.attackTimer = 0;
      soldier.taskPhase = "travel";
      soldier.goalX = soldier.x;
      soldier.goalZ = soldier.z;
    }
  }
  if (
    isCastleAttacker(target) &&
    !hasCentralCastleEnemy() &&
    !gateDestroyed &&
    (
      gateTargetOpenAmount <= 0.5 ||
      npcCrowd[gateCloserIndex]?.aiState === "close-gate"
    )
  ) {
    gateOpeningPending = true;
    requestGateOpening();
  }
  updateNPCPopulationLabels();
  if (target.role === "civilian") checkTerritoryDefeat();
  setNPCThought(attacker, "對手倒下，觀察下一個威脅。", 1.5);
  enforceSceneCorpseLimit();
  syncOffscreenNPCWorld();
}

function isProjectileSegmentBlocked(startX, startY, startZ, endX, endY, endZ, gatePiercing, segmentLength, includeEnd = false) {
  const previousGround = getSurfaceHeight(startX, startZ);
  const currentGround = getSurfaceHeight(endX, endZ);
  const hitGround = startY > previousGround && endY <= currentGround;
  const gateSamples = Math.max(1, Math.ceil(segmentLength / 0.12));
  let hitGate = false;
  for (let sample = 1; !gatePiercing && sample <= gateSamples && !hitGate; sample += 1) {
    const progress = sample / gateSamples;
    hitGate = hitsGateDoor(
      THREE.MathUtils.lerp(startX, endX, progress),
      THREE.MathUtils.lerp(startZ, endZ, progress),
      THREE.MathUtils.lerp(startY, endY, progress) - 0.015,
      0.03,
      0.02,
    );
  }
  return hitGround || (!gatePiercing && (
    hitGate ||
    isRangedLineBlocked(startX, startY, startZ, endX, endY, endZ, null, includeEnd) ||
    isCourtyardStructureBlockingLine(startX, startY, startZ, endX, endY, endZ, includeEnd)
  ));
}

function updateNPCProjectiles(delta) {
  for (let index = 0; index < arrowProjectileSlots.length; index += 1) {
    const projectile = arrowProjectileSlots[index];
    if (!projectile.active) continue;

    const previousX = projectile.x;
    const previousY = projectile.y;
    const previousZ = projectile.z;
    const previousAge = projectile.age;
    projectile.x += projectile.velocityX * delta;
    projectile.y += projectile.velocityY * delta - projectile.gravity * delta * delta / 2;
    projectile.z += projectile.velocityZ * delta;
    projectile.velocityY -= projectile.gravity * delta;
    projectile.direction
      .set(projectile.velocityX, projectile.velocityY, projectile.velocityZ)
      .normalize();
    projectile.age += delta;
    const playerBolt = projectile.shooterIndex === PLAYER_COMBATANT_INDEX;
    const shooter = playerBolt ? playerCombatant : npcCrowd[projectile.shooterIndex];
    let target = playerBolt
      ? findPlayerBoltHit(npcCollisionGrid, projectile, previousX, previousY, previousZ, playerBoltHit)
      : getNPCCombatTarget(projectile.targetIndex);
    if (playerBolt && target) {
      projectile.x = previousX + (projectile.x - previousX) * playerBoltHit.fraction;
      projectile.y = previousY + (projectile.y - previousY) * playerBoltHit.fraction;
      projectile.z = previousZ + (projectile.z - previousZ) * playerBoltHit.fraction;
    }
    const gatePiercing =
      projectile.gatePiercing &&
      shooter &&
      !shooter.renderActive;
    const validTarget = playerBolt
      ? target && canPlayerAttackNPC(target, getNPCFaction(target))
      : shooter && target && target.alive && areOpposingFactions(shooter, target);
    const hit = playerBolt ? Boolean(target) : validTarget && segmentHitsSphere(
      { x: previousX, y: previousY, z: previousZ },
      projectile,
      { x: target.x, y: target.groundY + 0.82, z: target.z },
      0.62,
    );
    const segmentLength = Math.hypot(
      projectile.x - previousX,
      projectile.y - previousY,
      projectile.z - previousZ,
    );
    const blocked = isProjectileSegmentBlocked(
      previousX, previousY, previousZ, projectile.x, projectile.y, projectile.z, gatePiercing, segmentLength,
    );
    if (playerBolt && blocked && previousAge < PLAYER_BOLT_BLOCKED_NOTICE_SECONDS) {
      const remaining = PLAYER_BOLT_BLOCKED_NOTICE_SECONDS - previousAge;
      const segmentDuration = delta * (target ? playerBoltHit.fraction : 1);
      const fraction = Math.min(1, remaining / Math.max(segmentDuration, 0.000001));
      if (
        fraction === 1 ||
        isProjectileSegmentBlocked(
          previousX, previousY, previousZ,
          previousX + (projectile.x - previousX) * fraction,
          previousY + (projectile.y - previousY) * fraction,
          previousZ + (projectile.z - previousZ) * fraction,
          gatePiercing,
          segmentLength * fraction,
          true,
        )
      ) {
        showToast("射線有障礙物，弩矢無法射出。");
      }
    }
    if (projectile.age > projectileMaxAge || blocked || hit) {
      if (hit && !blocked && validTarget) {
        resolveCombatHit(
          shooter, target, projectile.damage, true, true,
          projectile.guardTargetIndex === target.index &&
            projectile.guardTargetGeneration === (target.generation ?? 0)
            ? projectile.guardResult
            : null,
          previousX, previousZ,
        );
        if (playerBolt && target.alive && !target.renderActive && npcOffscreenWorker) {
          npcOffscreenWorker.postMessage({
            type: "sync-states",
            states: [{
              index: target.index,
              generation: target.generation ?? 0,
              alive: target.alive,
              health: target.health,
            }],
          });
        }
      }
      projectile.active = false;
      arrowProjectileShafts.setMatrixAt(index, hiddenInstanceMatrix);
      arrowProjectileTips.setMatrixAt(index, hiddenInstanceMatrix);
      arrowProjectileGlows.setMatrixAt(index, hiddenInstanceMatrix);
      continue;
    }

    if (!isPositionWithinNPCViewDistance(projectile.x, projectile.z, projectile.y)) {
      arrowProjectileShafts.setMatrixAt(index, hiddenInstanceMatrix);
      arrowProjectileTips.setMatrixAt(index, hiddenInstanceMatrix);
      arrowProjectileGlows.setMatrixAt(index, hiddenInstanceMatrix);
      continue;
    }

    renderNPCProjectile(index, projectile);
  }
}

function updateMapProjectileTrails(delta) {
  for (let index = mapProjectileTrails.length - 1; index >= 0; index -= 1) {
    const trail = mapProjectileTrails[index];
    trail.age += delta;
    const progress = Math.min(1, trail.age / trail.duration);
    trail.x = THREE.MathUtils.lerp(trail.startX, trail.endX, progress);
    trail.z = THREE.MathUtils.lerp(trail.startZ, trail.endZ, progress);
    trail.y =
      THREE.MathUtils.lerp(trail.startY, trail.endY, progress) +
      Math.sin(progress * Math.PI) *
        (trail.kind === "arrow" ? 0.8 : 0.05);
    if (progress >= 1) {
      mapProjectileTrails.splice(index, 1);
    }
  }
}

function renderGateRock(index, rock) {
  projectileTransform.position.set(rock.x, rock.y, rock.z);
  projectileTransform.rotation.set(
    rock.rotationX,
    rock.rotationY,
    rock.rotationX * 0.72,
  );
  projectileTransform.scale.setScalar(1);
  projectileTransform.updateMatrix();
  gateRocks.setMatrixAt(index, projectileTransform.matrix);
}

function getGateAttackPosition(npc) {
  const gateExteriorZ = gateFaceZ - 0.35 * gateUnit - gateDoorDepth / 2;
  const slot = Math.max(0, npc.gateAttackSlot);
  const rank = Math.floor(slot / gateAttackColumnCount);
  return {
    gateExteriorZ,
    rank,
    targetX: getGateAttackSlotX(slot),
    targetZ: gateExteriorZ - 0.45 - rank * gateAttackRankSpacing,
  };
}

const centralGateResumeTarget = { x: 0, z: 0 };

function getCentralGateResumePosition(npc, gatePosition) {
  const position = gatePosition ?? getGateAttackPosition(npc);
  if (
    Math.abs(npc.x) <= gateLeafWidth + 2.5 &&
    npc.z <= position.gateExteriorZ + 1
  ) {
    centralGateResumeTarget.x = THREE.MathUtils.clamp(
      npc.x,
      -gateLeafWidth,
      gateLeafWidth,
    );
    centralGateResumeTarget.z = position.targetZ;
    return centralGateResumeTarget;
  }
  centralGateResumeTarget.x = position.targetX;
  centralGateResumeTarget.z = position.targetZ;
  return getCentralGateApproachTarget(npc, centralGateResumeTarget);
}

function isInCentralGateApproachArea(npc) {
  if (!isCastleAttacker(npc) || isInsideCity(npc) || gateDestroyed) {
    return false;
  }
  const { gateExteriorZ } = getGateAttackPosition(npc);
  return (
    Math.abs(npc.x) <= gateLeafWidth + 2.5 &&
    Math.abs(npc.z - gateExteriorZ) <= 18
  );
}

function isCombatantAttackingGate(npc) {
  if (
    !isCastleAttacker(npc) ||
    !npc.alive ||
    isInsideCity(npc) ||
    gateDestroyed ||
    (
      gateOpenAmount > 0.5 &&
      gateTargetOpenAmount > 0.5
    )
  ) {
    return false;
  }
  const { gateExteriorZ, rank } = getGateAttackPosition(npc);
  const doorTargetX = THREE.MathUtils.clamp(npc.x, -gateLeafWidth, gateLeafWidth);
  const distanceToDoor = Math.hypot(doorTargetX - npc.x, gateExteriorZ - npc.z);
  const doorAttackRange = 1.6 + Math.max(0, rank - 1) * gateAttackRankSpacing;
  return (
    Math.abs(npc.x) <= gateLeafWidth + 2.5 &&
    distanceToDoor <= doorAttackRange
  );
}

function isSoldierOnGateBridge(npc) {
  return (
    usesSoldierBehavior(npc) &&
    isOnWall(npc) &&
    npc.wallSide === 0 &&
    Math.abs(npc.x) <= 15.5 * gateUnit + 28 &&
    Math.abs(npc.z - gateZ) <=
      (wallThickness + 2 * fortificationScale) / 2 +
      npcCollisionRadius * npc.scale
  );
}

function getGateRockDefenders() {
  if (elapsed - gateRockDefenderRefreshTime < 0.25) {
    return gateRockDefenderIndices
      .map((index) => npcCrowd[index])
      .filter((soldier) => soldier?.alive && isCastleDefender(soldier));
  }
  gateRockDefenderRefreshTime = elapsed;
  const candidates = npcCrowd
    .filter((soldier) =>
      soldier.alive &&
      isCastleDefender(soldier) &&
      ["soldier", "bandit"].includes(soldier.role) &&
      soldier.primaryWeaponType >= 2 &&
      (
        isOnWall(soldier) ||
        (
          soldier.aiState === "gate-rock-defense" &&
          gateRockDefenderIndices.includes(soldier.index)
        )
      )
    )
    .sort((left, right) => {
      const leftDistance = Math.hypot(left.x, left.z - gateFaceZ);
      const rightDistance = Math.hypot(right.x, right.z - gateFaceZ);
      if (left.wallSide === 0 && right.wallSide !== 0) return -1;
      if (right.wallSide === 0 && left.wallSide !== 0) return 1;
      return leftDistance - rightDistance;
    });
  gateRockDefenderIndices = gateRockDefenderIndices.filter((index) =>
    candidates.some((soldier) => soldier.index === index)
  );
  for (const soldier of candidates) {
    if (gateRockDefenderIndices.length >= gateRockDefenderLimit) break;
    if (!gateRockDefenderIndices.includes(soldier.index)) {
      gateRockDefenderIndices.push(soldier.index);
      const defenderRank = gateRockDefenderIndices.length - 1;
      soldier.gateRockCooldown =
        defenderRank * 0.18 + random() * 0.16;
      soldier.navPath.length = 0;
      soldier.navRetryTimer = 0;
      setSoldierDutyThought(soldier, "收到支援命令，立即前往城門投石！", 2.4);
    }
  }
  return gateRockDefenderIndices
    .map((index) => npcCrowd[index])
    .filter((soldier) => soldier?.alive);
}

function isGateRockDefender(npc) {
  return gateRockDefenderIndices.includes(npc.index);
}

function releaseGateRockDefender(npc) {
  if (!gateRockDefenderIndices.includes(npc.index)) return;
  clearGateRockDefenseCache(npc);
  npc.aiState = "wall-patrol";
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  npc.attackTimer = 0;
  npc.attackResolved = true;
  npc.attackTargetIndex = -1;
}

function getGateRockTarget(soldier) {
  const targets = gateAttackerCache;
  if (targets.length === 0) return null;
  const defenderRank = Math.max(
    0,
    gateRockDefenderIndices.indexOf(soldier.index),
  );
  return targets[
    defenderRank % targets.length
  ];
}

function launchGateRock(soldier, target) {
  if (soldier.guardTimer > 0) return false;
  const rock = gateRockSlots.find((slot) => !slot.active);
  if (!rock) {
    console.error("Gate rock projectile pool exhausted; rock was not thrown.");
    return false;
  }
  const originX = soldier.x;
  const originY = soldier.groundY + 1.32;
  const originZ = soldier.z - 0.72;
  const flightTime = 1.55 + Math.abs(target.z - originZ) * 0.08;
  rock.x = originX;
  rock.y = originY;
  rock.z = originZ;
  rock.velocityX = (target.x - originX) / flightTime;
  rock.velocityZ = (target.z - originZ) / flightTime;
  rock.velocityY =
    (target.groundY + 0.82 - originY + projectileGravity * flightTime * flightTime / 2) /
    flightTime;
  rock.rotationX = random() * Math.PI * 2;
  rock.rotationY = random() * Math.PI * 2;
  rock.shooterIndex = soldier.index;
  rock.targetIndex = target.index;
  rock.damage = gateRockDamage;
  rock.age = 0;
  rock.active = true;
  renderGateRock(gateRockSlots.indexOf(rock), rock);
  soldier.attackTimer = npcAttackDuration;
  soldier.attackResolved = true;
  soldier.attackTargetIndex = -1;
  soldier.heading = 0;
  setSoldierDutyThought(soldier, "搬起巨石，往城門正下方砸落！", 1.5);
  return true;
}

function getGateCrenelThrowPosition(targetX, defenderRank = 0) {
  const firstMerlonX =
    -15.5 * gateUnit + gateBridgeMerlonPitch * 0.5;
  const gapCount = gateBridgeMerlonCount - 1;
  const gaps = [];
  for (let index = 0; index < gapCount; index += 1) {
    const x = firstMerlonX + gateBridgeMerlonPitch * (index + 0.5);
    gaps.push({ x, distance: Math.abs(x - targetX) });
  }
  gaps.sort((left, right) => left.distance - right.distance);
  const gapX = gaps[
    THREE.MathUtils.clamp(defenderRank, 0, gaps.length - 1)
  ]?.x ?? firstMerlonX + gateBridgeMerlonPitch * 0.5;
  const northParapetZ = gateZ - parapetCenterOffset;
  return {
    x: THREE.MathUtils.clamp(
      gapX,
      -gateHalfWidth + 0.35,
      gateHalfWidth - 0.35,
    ),
    z: northParapetZ + parapetWidth / 2 + npcCollisionRadius + 0.15,
  };
}

function getReachableGateRockPosition(soldier, targetX, defenderRank) {
  const targetKey = `${Math.round(targetX * 0.5)}:${defenderRank}`;
  const sourceX = Math.round(soldier.x);
  const sourceZ = Math.round(soldier.z);
  const cache = soldier.gateRockPositionCache;
  if (
    cache?.targetKey === targetKey &&
    cache.sourceX === sourceX &&
    cache.sourceZ === sourceZ &&
    cache.expiresAt > elapsed
  ) {
    return cache.position;
  }
  const preferred = getGateCrenelThrowPosition(targetX, defenderRank);
  const canUsePreferred =
    isNPCNavigationStepWalkable(
      soldier,
      soldier.x,
      soldier.z,
      preferred.x,
      preferred.z,
    );
  let position = canUsePreferred ? preferred : null;
  if (!position) {
    const gateSide = Math.sign(soldier.x || (defenderRank === 0 ? -1 : 1));
    const fallbackX = THREE.MathUtils.clamp(
      gateSide * gateHalfWidth,
      -gateHalfWidth,
      gateHalfWidth,
    );
    const fallback = { x: fallbackX, groundY: wallTopY, z: gateZ };
    if (isNPCNavigationStepWalkable(
      soldier,
      soldier.x,
      soldier.z,
      fallback.x,
      fallback.z,
    )) {
      position = fallback;
    }
  }
  soldier.gateRockPositionCache = {
    targetKey,
    sourceX,
    sourceZ,
    position,
    expiresAt: elapsed + 0.3 + defenderRank * 0.035,
  };
  return position;
}

function clearGateRockDefenseCache(soldier) {
  soldier.gateRockPositionCache = null;
}

function updateGateRockDefense(soldier, delta) {
  soldier.gateRockCooldown = Math.max(
    0,
    (soldier.gateRockCooldown ?? 0) - delta,
  );
  const target = getGateRockTarget(soldier);
  if (!target) {
    clearGateRockDefenseCache(soldier);
    gateAttackAlertTimer = 0;
    return false;
  }
  soldier.aiState = "gate-rock-defense";
  soldier.heading = 0;
  const defenderRank = Math.max(0, gateRockDefenderIndices.indexOf(soldier.index));
  const position = getReachableGateRockPosition(
    soldier,
    target.x,
    defenderRank,
  );
  if (!position) {
    soldier.moving = false;
    soldier.movementState = "idle";
    if (Math.abs(soldier.x) <= gateHalfWidth + towerOuterRadius) {
      if (soldier.gateRockCooldown <= 0) {
        launchGateRock(soldier, target);
        soldier.gateRockCooldown =
          gateRockCooldown[0] +
          random() * (gateRockCooldown[1] - gateRockCooldown[0]);
      }
    }
    return true;
  }
  const distance = Math.hypot(position.x - soldier.x, position.z - soldier.z);
  if (distance > 0.7) {
    if (soldier.thoughtTimer <= 0) {
      setSoldierDutyThought(soldier, "城門警戒，前往城牆投石定位。", 1.8);
    }
    moveNPCTo(soldier, position.x, position.z, delta, 0.35);
    return true;
  }
  soldier.moving = false;
  soldier.movementState = "idle";
  if (soldier.gateRockCooldown > 0) return true;
  if (!launchGateRock(soldier, target)) return true;
  soldier.gateRockCooldown =
    gateRockCooldown[0] + random() * (gateRockCooldown[1] - gateRockCooldown[0]);
  return true;
}

function updateGateRocks(delta) {
  let impactsWithEffects = 0;
  for (let index = 0; index < gateRockSlots.length; index += 1) {
    const rock = gateRockSlots[index];
    if (!rock.active) continue;
    const previousX = rock.x;
    const previousY = rock.y;
    const previousZ = rock.z;
    rock.x += rock.velocityX * delta;
    rock.y += rock.velocityY * delta - projectileGravity * delta * delta / 2;
    rock.z += rock.velocityZ * delta;
    rock.velocityY -= projectileGravity * delta;
    rock.rotationX += delta * 5.5;
    rock.rotationY += delta * 3.2;
    rock.age += delta;

    const shooter = npcCrowd[rock.shooterIndex];
    const target = getNPCCombatTarget(rock.targetIndex);
    const hit = Boolean(
      shooter &&
      target &&
      target.alive &&
      segmentHitsSphere(
        { x: previousX, y: previousY, z: previousZ },
        rock,
        { x: target.x, y: target.groundY + 0.82, z: target.z },
        0.68,
      ),
    );
    const groundY = getSurfaceHeight(rock.x, rock.z);
    const hitGround = previousY > groundY && rock.y <= groundY;
    if (hit || hitGround || rock.age > projectileMaxAge) {
      if (hit && shooter && target) {
        if (
          impactsWithEffects === 0 &&
          (shooter.renderActive || target.renderActive)
        ) {
          playStoneImpactSound({ x: rock.x, groundY: target.groundY, z: rock.z });
        }
        applyNPCDamage(
          shooter,
          target,
          rock.damage,
          impactsWithEffects === 0,
        );
        impactsWithEffects += 1;
        setSoldierDutyThought(shooter, target.alive ? "巨石命中目標！" : "巨石砸倒敵人！", 1.3);
      }
      rock.active = false;
      gateRocks.setMatrixAt(index, hiddenInstanceMatrix);
      continue;
    }
    renderGateRock(index, rock);
  }
}

const rangedResumeTarget = { x: 0, z: 0 };

function findMainRangedFiringPosition(npc, target, wallDefender) {
  const castle = npc.homeCastleId
    ? outlyingCastlesById.get(npc.homeCastleId)
    : null;
  const wall = wallDefender
    ? {
        x: castle?.x ?? 0,
        z: castle?.z ?? 0,
        cosine: castle?.rotationCosine ?? 1,
        sine: castle?.rotationSine ?? 0,
        extent: castle?.wallHalfExtent ?? wallEdge,
      }
    : null;
  const probe = Object.create(npc);
  Object.defineProperties(probe, {
    x: { value: npc.x, writable: true },
    z: { value: npc.z, writable: true },
    groundY: { value: npc.groundY, writable: true },
    heading: { value: npc.heading, writable: true },
  });
  return findRangedFiringPosition(npc, target, wall, (_npc, _target, x, z) => {
    if (
      Math.hypot(target.x - x, target.z - z) > getNPCAttackRange(npc, target) ||
      !isNPCNavigationStepWalkable(npc, npc.x, npc.z, x, z)
    ) return false;
    probe.x = x;
    probe.z = z;
    probe.groundY = getNPCGroundHeightAt(npc, x, z);
    probe.heading = Math.atan2(-(target.x - x), -(target.z - z));
    return !isGateBlockingAttack(probe, target) &&
      hasRangedLineOfSight(probe, target) &&
      hasClearProjectileTrajectory(probe, target);
  });
}

function getNearestVisibleCombatTarget(npc, target, delta) {
  if (
    (
      npc.rangedFiringTargetIndex === target.index ||
      (
        npc.attackTargetIndex === target.index &&
        npc.attackTimer > 0 &&
        !npc.attackResolved
      )
    ) &&
    target.alive &&
    isRangedSoldier(npc, npc.role === "bandit" && isCastleDefender(npc)) &&
    canNPCFightTarget(npc, target) &&
    Math.hypot(target.x - npc.x, target.z - npc.z) <= getNPCAttackRange(npc, target)
  ) return target;
  npc.nearestCombatScanTimer = (npc.nearestCombatScanTimer || 0) - delta;
  if (npc.nearestCombatScanTimer <= 0) {
    let suppressedIndex =
      npc.rangedAdvanceTimer > 0 ? npc.rangedAdvanceTargetIndex : -1;
    if (suppressedIndex >= 0 && npc.rangedAdvanceUntilClear) {
      const suppressedTarget = getNPCCombatTarget(suppressedIndex);
      if (
        suppressedTarget?.alive &&
        !isRangedTargetSuppressed(
          npc,
          suppressedIndex,
          !isGateBlockingAttack(npc, suppressedTarget) &&
            hasRangedLineOfSight(npc, suppressedTarget) &&
            hasClearProjectileTrajectory(npc, suppressedTarget),
        )
      ) suppressedIndex = -1;
    }
    let nearest = findVisibleArmedEnemy(
      npc,
      getNPCBaseVisionRange(npc),
      isOutlyingWallGarrison(npc) ? npc.homeCastleId : null,
      false,
      suppressedIndex,
    );
    if (
      gameStarted &&
      suppressedIndex !== PLAYER_COMBATANT_INDEX &&
      canTargetPlayer(npc, getNPCFaction(npc), playerCombatant) &&
      canNPCFightTarget(npc, playerCombatant) &&
      Math.hypot(
        playerCombatant.x - npc.x,
        playerCombatant.groundY - npc.groundY,
        playerCombatant.z - npc.z,
      ) <= getNPCTargetVisionRange(npc, playerCombatant, getNPCBaseVisionRange(npc)) &&
      hasRangedLineOfSight(npc, playerCombatant)
    ) {
      nearest = closerCombatTarget(npc, nearest, playerCombatant);
    }
    npc.nearestCombatTargetIndex = nearest?.index ?? -1;
    npc.nearestCombatScanTimer = 0.25;
  }
  const nearest = npc.nearestCombatTargetIndex >= 0
    ? getNPCCombatTarget(npc.nearestCombatTargetIndex)
    : null;
  if (
    !nearest?.alive ||
    !canNPCFightTarget(npc, nearest) ||
    (
      npc.rangedAdvanceTimer > 0 &&
      npc.rangedAdvanceTargetIndex === nearest.index
    )
  ) return target;
  if (isOutlyingWallGarrison(npc)) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    if (castle) {
      const nearestInside = isPhysicallyInsideOutlyingCastle(castle, nearest);
      const targetInside = isPhysicallyInsideOutlyingCastle(castle, target);
      if (nearestInside !== targetInside) return nearestInside ? nearest : target;
    }
  }
  return closerCombatTarget(npc, target, nearest);
}

function engageNPC(npc, target, delta) {
  const nearest = getNearestVisibleCombatTarget(npc, target, delta);
  if (nearest.index !== target.index) {
    target = nearest;
    npc.targetIndex = target.index;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  if (isMeleeWallTarget(npc, target)) {
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackTimer = 0;
    npc.attackResolved = true;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.combatActive = false;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navRetryTimer = 0;
    npc.moving = false;
    npc.movementState = "idle";
    return;
  }
  if (!canSoldierEngageTarget(npc, target)) {
    npc.moving = false;
    npc.movementState = "idle";
    return;
  }
  if (npc.rangedAimStallTargetIndex !== target.index) {
    npc.rangedAimStallTargetIndex = target.index;
  }
  if (isRangedTargetSuppressed(
    npc,
    target.index,
    npc.rangedAdvanceUntilClear &&
      !isGateBlockingAttack(npc, target) &&
      hasRangedLineOfSight(npc, target) &&
      hasClearProjectileTrajectory(npc, target),
  )) {
    npc.rangedDrawTimer = 0;
    npc.attackTimer = 0;
    npc.attackResolved = true;
    npc.attackTargetIndex = -1;
    npc.crossbowBoltHidden = true;
    npc.aiState = npc.targetCastleId
      ? npc.enteredCity ? "assault" : "approach"
      : "engage";
    const siegeTarget =
      npc.targetCastleId && !npc.occupationGarrison
        ? getOffscreenCastleTarget(npc)
        : null;
    let advanceTarget = siegeTarget ?? target;
    if (
      !siegeTarget &&
      npc.rangedAdvanceUntilClear &&
      Number.isFinite(npc.rangedResumeGoalX) &&
      Number.isFinite(npc.rangedResumeGoalZ)
    ) {
      rangedResumeTarget.x = npc.rangedResumeGoalX;
      rangedResumeTarget.z = npc.rangedResumeGoalZ;
      advanceTarget = rangedResumeTarget;
    }
    const distanceToAdvanceTarget = Math.hypot(
      advanceTarget.x - npc.x,
      advanceTarget.z - npc.z,
    );
    if (distanceToAdvanceTarget > 1) {
      moveNPCTo(
        npc,
        advanceTarget.x,
        advanceTarget.z,
        delta,
        siegeTarget ? 0.55 : 0.8,
      );
    }
    if (npc.rangedAdvanceTimer > 0) return;
    npc.rangedAdvanceTargetIndex = -1;
    npc.rangedAimStallTimer = 0;
    npc.aiState = "engage";
  }
  if (npc.weaponType < 2) {
    npc.rangedAimStallTimer = 0;
    npc.rangedAimStallTargetIndex = -1;
  }
  const deltaX = target.x - npc.x;
  const deltaZ = target.z - npc.z;
  const distance = Math.hypot(deltaX, deltaZ);
  const heightDifference = Math.abs(target.groundY - npc.groundY);
  const assaultHallTarget =
    npc.enteredCity &&
    !npc.occupationGarrison &&
    npc.targetCastleId
      ? npc.targetCastleId === "central"
        ? getBanditHallTarget(npc)
        : (() => {
            const castle = outlyingCastlesById.get(npc.targetCastleId);
            return castle
              ? getOutlyingHallAttackPosition(
                  castle,
                  npc.gateAttackSlot,
                  castleAttackColumnCount,
                  castleAttackSlotSpacing,
                  castleAttackRankSpacing,
                )
              : null;
          })()
      : null;
  if (npc.role !== "civilian" && npc.primaryWeaponType >= 2) {
    const canUseSidearm = heightDifference <= 0.9;
    if (npc.weaponType >= 2 && canUseSidearm && distance <= 2.4) {
      if (!npc.pendingSidearm) {
        npc.pendingSidearm = true;
        npc.attackTimer = 0;
        npc.attackResolved = true;
        npc.attackCooldown = Math.max(npc.attackCooldown, 0.15);
        setNPCThought(
          npc,
          usesSoldierBehavior(npc)
            ? "敵人太近，先收好遠程武器再拔劍！"
            : "守軍逼近，先收起遠程武器再拔劍！",
          1.1,
        );
      }
      if (npc.rangedDrawTimer <= 0) {
        clearNPCWeaponInstances(npc);
        npc.weaponType = 0;
        npc.pendingSidearm = false;
      }
    } else {
      npc.pendingSidearm = false;
    }
    if (npc.weaponType === 0 && (!canUseSidearm || distance >= 4.2)) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = npc.primaryWeaponType;
      npc.rangedDrawTimer = 0;
      npc.pendingSidearm = false;
      setNPCThought(
        npc,
        usesSoldierBehavior(npc)
          ? "拉開距離，改回遠程攻擊。"
          : "距離拉開，重新使用遠程武器。",
        1.1,
      );
    }
  }
  const ranged = npc.weaponType >= 2;
  const visionRange = ranged ? getNPCAttackRange(npc, target) : 0;
  const outlyingWallDefender = ranged && isOutlyingWallGarrison(npc);
  const centralWallDefender = ranged && !outlyingWallDefender && isOnWall(npc);
  const groundRangedTargetingCentralWall =
    isGroundRangedAttackingCentralWall(npc, target);
  const elevatedRangedTarget =
    ranged &&
    !groundRangedTargetingCentralWall &&
    !(npc.homeCastleId && npc.garrisonLevel === "ground" && !isOnWall(target) && target.garrisonLevel !== "wall") &&
    Math.abs(target.groundY - npc.groundY) > 0.9;
  const preferredRange = ranged
    ? Math.min(14, visionRange * 0.35)
    : getNPCMeleePreferredRange(npc.weaponType);
  const expeditionRangedEncounter =
    npc.factionExpedition &&
    ranged &&
    npc.factionDeparted;
  const rangedSoldier = isRangedSoldier(
    npc,
    npc.role === "bandit" && isCastleDefender(npc),
  );
  const shotBlocked = ranged && distance <= visionRange && (
    isGateBlockingAttack(npc, target) ||
    !hasRangedLineOfSight(npc, target) ||
    !hasClearProjectileTrajectory(npc, target)
  );
  if (!rangedSoldier || !shotBlocked || npc.rangedFiringTargetIndex !== target.index) {
    npc.rangedFiringActive = false;
    npc.rangedFiringTargetIndex = rangedSoldier && shotBlocked ? target.index : -1;
    npc.rangedFiringElapsed = 0;
  }
  if (shotBlocked && npc.rangedFiringActive) {
    npc.rangedFiringElapsed = (npc.rangedFiringElapsed ?? 0) + delta;
    if (
      npc.rangedFiringElapsed < 8 &&
      Math.hypot(npc.rangedFiringX - npc.x, npc.rangedFiringZ - npc.z) > 0.4
    ) {
      npc.attackTimer = 0;
      npc.attackResolved = true;
      npc.attackTargetIndex = -1;
      const previousState = npc.aiState;
      if (centralWallDefender) npc.aiState = "wall-patrol";
      else if (outlyingWallDefender) npc.aiState = "outlying-wall-patrol";
      moveNPCTo(npc, npc.rangedFiringX, npc.rangedFiringZ, delta, 0.35);
      npc.aiState = previousState;
      return;
    }
    npc.rangedFiringActive = false;
  }
  if (
    !ranged ||
    (!rangedSoldier && (centralWallDefender || outlyingWallDefender)) ||
    distance > visionRange
  ) {
    npc.rangedBlockedTimer = 0;
    npc.rangedBlockedTargetIndex = -1;
  }
  if (
    ranged &&
    (rangedSoldier || (!centralWallDefender && !outlyingWallDefender)) &&
    distance <= visionRange &&
    updateRangedBlockedTimer(
      npc,
      target.index,
      shotBlocked,
      delta,
    )
  ) {
    if (rangedSoldier && findMainRangedFiringPosition(
      npc, target, centralWallDefender || outlyingWallDefender,
    )) {
      npc.rangedAdvanceTimer = 0;
      npc.rangedAdvanceTargetIndex = -1;
      npc.rangedAdvanceUntilClear = false;
      npc.rangedFiringActive = true;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navRetryTimer = 0;
      npc.attackTimer = 0;
      npc.attackResolved = true;
      npc.attackTargetIndex = -1;
      return;
    }
    npc.rangedFiringTargetIndex = -1;
    if (centralWallDefender || outlyingWallDefender) {
      npc.rangedAdvanceTimer = 0;
      npc.rangedAdvanceTargetIndex = -1;
      npc.rangedAdvanceUntilClear = false;
      npc.moving = false;
      npc.movementState = "idle";
      return;
    }
    npc.rangedDrawTimer = 0;
    npc.attackTimer = 0;
    npc.attackResolved = true;
    npc.attackTargetIndex = -1;
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.combatActive = false;
    npc.crossbowBoltHidden = true;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
    if (
      Number.isFinite(npc.rangedResumeGoalX) &&
      Number.isFinite(npc.rangedResumeGoalZ)
    ) {
      npc.goalX = npc.rangedResumeGoalX;
      npc.goalZ = npc.rangedResumeGoalZ;
    }
    npc.aiState = npc.targetCastleId && !npc.occupationGarrison
      ? npc.enteredCity ? "assault" : "approach"
      : npc.rangedResumeAiState ?? "solo-patrol";
    return;
  }
  npc.heading = Math.atan2(-deltaX, -deltaZ);
  if (npc.attackTimer > 0) {
    npc.moving = false;
    npc.movementState = "idle";
  } else if (
    expeditionRangedEncounter &&
    npc.targetCastleId &&
    distance <= visionRange
  ) {
    npc.moving = false;
    npc.movementState = "idle";
  } else if (centralWallDefender) {
    const canHoldFiringPosition =
      distance <= visionRange &&
      hasRangedLineOfSight(npc, target) &&
      hasClearProjectileTrajectory(npc, target);
    const targetInsideCity = isInsideCity(target);
    if (targetInsideCity) {
      npc.goalX = npc.x;
      npc.goalZ = npc.z;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navRetryTimer = 0;
      npc.moving = false;
      npc.movementState = "idle";
      npc.heading = Math.atan2(-deltaX, -deltaZ);
    } else {
      let wallDistance = 0;
      if (canHoldFiringPosition) {
        npc.goalX = npc.x;
        npc.goalZ = npc.z;
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navRetryTimer = 0;
        npc.moving = false;
        npc.movementState = "idle";
      } else {
        const wallPosition = getWallPatrolTarget(npc, target);
        wallDistance = moveNPCTo(
          npc,
          wallPosition.x,
          wallPosition.z,
          delta,
          0.6,
        );
      }
      npc.heading = Math.atan2(-deltaX, -deltaZ);
      if (canHoldFiringPosition || wallDistance <= 0.7) {
        npc.moving = false;
      }
    }
  } else if (outlyingWallDefender) {
    npc.moving = false;
    npc.movementState = "idle";
  } else if (groundRangedTargetingCentralWall) {
    if (
      distance <= visionRange &&
      hasRangedLineOfSight(npc, target) &&
      hasClearProjectileTrajectory(npc, target)
    ) {
      npc.goalX = npc.x;
      npc.goalZ = npc.z;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navRetryTimer = 0;
      npc.moving = false;
      npc.movementState = "idle";
    } else {
      const firingPosition = getCentralWallRangedFiringPosition(npc, target);
      if (firingPosition) {
        moveNPCTo(npc, firingPosition.x, firingPosition.z, delta, 0.8);
      } else {
        npc.moving = false;
        npc.movementState = "idle";
      }
    }
  } else if (elevatedRangedTarget) {
    if (distance > visionRange) {
      const advance = Math.min(distance, distance - visionRange + 1);
      moveNPCTo(
        npc,
        npc.x + deltaX / distance * advance,
        npc.z + deltaZ / distance * advance,
        delta,
        0.35,
      );
    } else if (assaultHallTarget) {
      moveNPCTo(
        npc,
        assaultHallTarget.x,
        assaultHallTarget.z,
        delta,
        1.1,
      );
    } else {
      npc.moving = false;
      npc.movementState = "idle";
    }
  } else if (
    !ranged &&
    heightDifference > 0.9 &&
    !(npc.homeCastleId && npc.garrisonLevel === "ground")
  ) {
    npc.moving = false;
    npc.movementState = "idle";
  } else if (
    distance > preferredRange + 0.15 ||
    (!ranged && heightDifference > 0.9 && npc.homeCastleId && npc.garrisonLevel === "ground") ||
    (
      ranged &&
      npc.attackCooldown <= 0 &&
      !hasClearProjectileTrajectory(npc, target)
    )
  ) {
    moveNPCTo(
      npc, target.x, target.z, delta,
      !ranged && heightDifference > 0.9 ? 0.15 : preferredRange,
    );
  } else {
    npc.moving = false;
  }

  if (centralWallDefender) {
    const canHoldFiringPosition =
      distance <= visionRange &&
      hasRangedLineOfSight(npc, target) &&
      hasClearProjectileTrajectory(npc, target);
    if (isInsideCity(target) || canHoldFiringPosition) {
      npc.goalX = npc.x;
      npc.goalZ = npc.z;
      npc.movementTargetX = npc.x;
      npc.movementTargetZ = npc.z;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.moving = false;
      npc.movementState = "idle";
    } else {
      const wallPosition = getWallPatrolTarget(npc, target);
      npc.goalX = wallPosition.x;
      npc.goalZ = wallPosition.z;
      npc.movementTargetX = wallPosition.x;
      npc.movementTargetZ = wallPosition.z;
    }
    if (npc.wallSide === 0 || npc.wallSide === 1) {
      npc.goalX = THREE.MathUtils.clamp(npc.goalX, -wallEdge, wallEdge);
      npc.goalZ = npc.wallSide === 0 ? -wallEdge : wallEdge;
    } else {
      npc.goalX = npc.wallSide === 2 ? wallEdge : -wallEdge;
      npc.goalZ = THREE.MathUtils.clamp(npc.goalZ, -wallEdge, wallEdge);
    }
  }

  if (
    ranged &&
    !centralWallDefender &&
    !outlyingWallDefender &&
    !npc.moving &&
    npc.rangedDrawTimer >= 0.3499
  ) {
    npc.rangedAimStallTimer += delta;
    if (npc.rangedAimStallTimer >= 3) {
      npc.rangedAdvanceTargetIndex = target.index;
      npc.rangedAdvanceTimer = 3;
      npc.rangedAimStallTimer = 0;
      npc.rangedDrawTimer = 0;
      npc.attackTimer = 0;
      npc.attackResolved = true;
      npc.attackTargetIndex = -1;
      npc.crossbowBoltHidden = true;
      npc.aiState = npc.targetCastleId
        ? npc.enteredCity ? "assault" : "approach"
        : "engage";
      const siegeTarget =
        npc.targetCastleId && !npc.occupationGarrison
          ? getOffscreenCastleTarget(npc)
          : null;
      const advanceTarget = siegeTarget ?? target;
      if (
        Math.hypot(
          advanceTarget.x - npc.x,
          advanceTarget.z - npc.z,
        ) > 1
      ) {
        moveNPCTo(
          npc,
          advanceTarget.x,
          advanceTarget.z,
          delta,
          siegeTarget ? 0.55 : 0.8,
        );
      }
      return;
    }
  } else {
    npc.rangedAimStallTimer = 0;
  }
  if (
    distance > (ranged ? visionRange : getNPCMeleeAttackRange(npc.weaponType)) ||
    (!ranged && heightDifference > 0.9) ||
    isGateBlockingAttack(npc, target) ||
    (ranged && !hasRangedLineOfSight(npc, target)) ||
    (ranged && !hasClearProjectileTrajectory(npc, target)) ||
    !isTargetInForwardVision(npc, target) ||
    (ranged && npc.rangedDrawTimer < 0.3499) ||
    npc.attackCooldown > 0 ||
    npc.guardTimer > 0
  ) return;
  npc.rangedLeadTarget = ranged && target.moving && random() < 0.42;
  if (npc.weaponType === 3) {
    const aim = getNPCProjectileAim(npc, target);
    npc.rangedAimAngle = aim
      ? Math.atan2(aim.velocity.y, Math.hypot(aim.velocity.x, aim.velocity.z))
      : 0;
  }
  npc.attackCooldown = ranged ? 1.65 + random() * 0.5 : 0.9 + random() * 0.4;
  npc.attackTimer = npcAttackDuration;
  if (npc.weaponType === 2) {
    npc.crossbowBoltHidden = false;
  }
  npc.swordAttackStyle = npc.weaponType === 0 && random() < 0.5 ? "slash" : "thrust";
  npc.attackTargetIndex = target.index;
  npc.attackResolved = false;
  if (npc.weaponType === 0 && (npc.renderActive || target.renderActive)) {
    playWeaponSound(npc.weaponType, "swing", npc);
  }
  const attackThought = ranged
    ? npc.weaponType === 2
      ? "瞄準後扣動弩機，射出弩箭！"
      : "拉滿弓弦後鬆手放箭！"
    : npc.weaponType === 1
      ? "雙手握槍，向前突刺！"
      : npc.swordAttackStyle === "slash"
        ? "揮劍橫斬！"
        : "持劍向前刺擊！";
  setNPCThought(npc, attackThought, 0.9);
}

function constrainCentralWallRangedEngagement(npc) {
  if (
    !npc.alive ||
    npc.homeCastleId ||
    npc.weaponType < 2 ||
    npc.aiState !== "engage" ||
    !isOnWall(npc)
  ) return;
  npc.x = THREE.MathUtils.clamp(npc.x, -wallEdge, wallEdge);
  npc.z = THREE.MathUtils.clamp(npc.z, -wallEdge, wallEdge);
  if (npc.wallSide === 0 || npc.wallSide === 1) {
    npc.z = npc.wallSide === 0 ? -wallEdge : wallEdge;
    npc.goalX = THREE.MathUtils.clamp(npc.goalX, -wallEdge, wallEdge);
    npc.goalZ = npc.z;
  } else if (npc.wallSide === 2 || npc.wallSide === 3) {
    npc.x = npc.wallSide === 2 ? wallEdge : -wallEdge;
    npc.goalX = npc.x;
    npc.goalZ = THREE.MathUtils.clamp(npc.goalZ, -wallEdge, wallEdge);
  }
  npc.movementTargetX = npc.goalX;
  npc.movementTargetZ = npc.goalZ;
}

function findClosestGroundSoldierToGate() {
  let closestSoldier = null;
  let closestDistance = Infinity;
  for (const soldier of npcCrowd) {
    if (
      !soldier.alive ||
      soldier.profession === "recruiter" ||
      !isCastleDefender(soldier) ||
      !["soldier", "bandit"].includes(soldier.role) ||
      Math.abs(soldier.groundY - getTerrainHeight(soldier.x, soldier.z)) > 0.1 ||
      !isPhysicallyInsideCity(soldier)
    ) continue;
    const distance = Math.hypot(soldier.x, soldier.z - gateControlZ);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestSoldier = soldier;
    }
  }
  return closestSoldier;
}

function findOutsideEnemySighting() {
  for (const defender of castleDefenderCache) {
    if (
      !defender.alive ||
      defender.profession === "recruiter" ||
      !defender.renderActive ||
      !isCastleDefender(defender)
    ) continue;
    const wallDefender = isOnWall(defender);
    if (!wallDefender && !isInsideCity(defender)) continue;
    const detectionRange = wallDefender
    ? Math.max(
        0,
        wallRangedDayVisionRange -
        nightStrength * npcNightVisionReduction,
      )
      : (
          defender.weaponType >= 2
            ? getNPCRangedVisionRange(defender)
            : 28 * getNPCVisionRangeMultiplier()
        );
    let sighted = null;
    forEachNearbyNPC(
      defender.x,
      defender.z,
      detectionRange + illuminatedVisibilityRange,
      (bandit) => {
      if (
        !bandit.alive ||
        isDepartingCentralExpedition(bandit) ||
        !isCastleAttacker(bandit) ||
        isInsideCity(bandit) ||
        (
          wallDefender &&
          !isOutsideAssignedWall(defender, bandit)
        )
      ) return;
      const distance = Math.hypot(
        bandit.x - defender.x,
        bandit.z - defender.z,
      );
      if (
        distance > getNPCTargetVisionRange(
          defender,
          bandit,
          detectionRange,
        ) ||
        !hasRangedLineOfSight(defender, bandit)
      ) return;
      sighted = bandit;
      },
    );
    if (sighted) return sighted;
  }
  return null;
}

function requestGateClosure(sightedEnemy) {
  const currentOperator = npcCrowd[gateCloserIndex];
  if (
    currentOperator &&
    (
      !currentOperator.alive ||
      !["close-gate", "open-gate"].includes(currentOperator.aiState)
    )
  ) {
    gateCloserIndex = -1;
  }
  if (
    !sightedEnemy ||
    !sightedEnemy.alive ||
    isDepartingCentralExpedition(sightedEnemy) ||
    isInsideCity(sightedEnemy) ||
    gateDestroyed ||
    refugeGateProtectionRemaining > 0 ||
    gateTargetOpenAmount <= 0.5 ||
    gateCloserIndex >= 0
  ) return;

  const closestSoldier = findClosestGroundSoldierToGate();
  if (!closestSoldier) return;

  gateCloserIndex = closestSoldier.index;
  if (
    (
      closestSoldier.aiState === "soldier-eat" ||
      closestSoldier.fireSeatIndex >= 0
    ) &&
    !releaseFireSeat(closestSoldier)
  ) {
    gateCloserIndex = -1;
    return;
  }
  const patrolSquad = soldierPatrolSquads.find(
    (squad) => squad.id === closestSoldier.patrolSquadId,
  );
  if (patrolSquad) releaseSoldierPatrol(patrolSquad);
  closestSoldier.aiState = "close-gate";
  closestSoldier.gatePullTimer = 0;
  closestSoldier.targetIndex = -1;
  closestSoldier.navPath.length = 0;
  closestSoldier.navPathPending = false;
  closestSoldier.navPathRequestId = -1;
  closestSoldier.navTargetX = closestSoldier.x;
  closestSoldier.navTargetZ = closestSoldier.z;
  closestSoldier.navRetryTimer = 0;
  setNPCThought(closestSoldier, "發現敵人，立刻前往關閉城門！", 2.2);
  syncOffscreenNPCWorld();
  return true;
}

function updateGateThreatResponse(delta) {
  if (
    gameStarted &&
    refugeGateProtectionRemaining <= 0 &&
    gateTargetOpenAmount > 0.5 &&
    gateCloserIndex < 0 &&
    castleAttackerCache.some((combatant) => !isInsideCity(combatant))
  ) {
    npcTargetScanElapsed += delta;
    if (npcTargetScanElapsed >= 0.2) {
      npcTargetScanElapsed = 0;
      const sightedEnemy = findOutsideEnemySighting();
      if (sightedEnemy) requestGateClosure(sightedEnemy);
    }
  } else {
    npcTargetScanElapsed = 0;
  }
}

function cancelPendingGateOpening() {
  gateOpeningPending = false;
  refugeGateOpeningRequested = false;
  const operator = npcCrowd[gateCloserIndex];
  if (!operator || operator.aiState !== "open-gate") return;

  gateCloserIndex = -1;
  operator.aiState = "guard";
  operator.gatePullTimer = 0;
  operator.targetIndex = -1;
  operator.navPath.length = 0;
  if (gateTargetOpenAmount > 0.5 && refugeGateProtectionRemaining <= 0) gateTargetOpenAmount = 0;
}

function isRefugeGateOpeningBlocked() {
  return refugeGateOpeningServed && (centralCastleHostileNearby || refugeGateManualClosure);
}

function requestGateOpening(refugeRequest = false) {
  if (villageRefugeWaitingAtGate && isRefugeGateOpeningBlocked()) {
    gateOpeningPending = false;
    return;
  }
  if (
    !gateOpeningPending ||
    centralGateBanditAttacking ||
    gateDestroyed ||
    gateTargetOpenAmount > 0.5 ||
    gateCloserIndex >= 0 ||
    (!villageRefugeWaitingAtGate && centralCastleHostileNearby)
  ) return;

  const closestSoldier = findClosestGroundSoldierToGate();
  if (!closestSoldier) return;

  if (
    (
      closestSoldier.aiState === "soldier-eat" ||
      closestSoldier.fireSeatIndex >= 0
    ) &&
    !releaseFireSeat(closestSoldier)
  ) return;
  refugeGateOpeningRequested = refugeRequest || villageRefugeWaitingAtGate;
  gateCloserIndex = closestSoldier.index;
  const patrolSquad = soldierPatrolSquads.find(
    (squad) => squad.id === closestSoldier.patrolSquadId,
  );
  if (patrolSquad) releaseSoldierPatrol(patrolSquad);
  closestSoldier.aiState = "open-gate";
  closestSoldier.gatePullTimer = 0;
  closestSoldier.targetIndex = -1;
  closestSoldier.navPath.length = 0;
  closestSoldier.navRetryTimer = 0;
  setNPCThought(closestSoldier, "確認威脅解除，前往重新開啟城門！", 2.2);
  syncOffscreenNPCWorld();
}

function updateGateCloseDuty(npc, delta) {
  if (refugeGateProtectionRemaining > 0) return true;
  moveNPCTo(npc, 0, gateControlZ, delta, 0.35);
  if (Math.hypot(npc.x, npc.z - gateControlZ) > 0.55) return true;

  npc.moving = false;
  npc.heading = 0;
  if (npc.gatePullTimer === 0) {
    npc.gatePullTimer = gateCloseDuration;
    gateTargetOpenAmount = 0;
    setNPCThought(npc, "合力拉緊門閂，將城門關上！", 2);
  }
  npc.gatePullTimer = Math.max(0, npc.gatePullTimer - delta);
  if (npc.gatePullTimer > 0) return true;

  npc.aiState = "move-to-gate-guard";
  npc.targetIndex = -1;
  npc.aiDecisionTimer = 0;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  gateCloserIndex = -1;
  setNPCThought(npc, "城門已封閉，返回城門內待命警戒！", 2);
  requestGateOpening();
  return true;
}

function startRefugeGateProtection() {
  if (gateTargetOpenAmount > 0.5 ||
      (!refugeGateOpeningRequested && !villageRefugeWaitingAtGate)) return;
  refugeGateProtectionRemaining = 10;
  refugeGateOpeningServed = true;
}

function advanceRefugeGateProtection(delta) {
  if (gameStarted && refugeGateProtectionRemaining > 0) {
    refugeGateProtectionRemaining = Math.max(0, refugeGateProtectionRemaining - delta);
  }
}

function updateGateOpenDuty(npc, delta) {
  if (
    centralGateBanditAttacking ||
    (!villageRefugeWaitingAtGate && centralCastleHostileNearby)
  ) {
    cancelPendingGateOpening();
    return true;
  }

  moveNPCTo(npc, 0, gateControlZ, delta, 0.35);
  if (Math.hypot(npc.x, npc.z - gateControlZ) > 0.55) return true;

  npc.moving = false;
  npc.heading = 0;
  if (npc.gatePullTimer === 0) {
    npc.gatePullTimer = gateCloseDuration;
    startRefugeGateProtection();
    gateTargetOpenAmount = 1;
    setNPCThought(npc, "解除門閂，重新開放城門！", 2);
  }
  npc.gatePullTimer = Math.max(0, npc.gatePullTimer - delta);
  if (npc.gatePullTimer > 0) return true;

  npc.aiState = "guard";
  npc.targetIndex = -1;
  npc.aiDecisionTimer = 0;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  gateCloserIndex = -1;
  gateOpeningPending = false;
  refugeGateOpeningRequested = false;
  setNPCThought(npc, "城門已重新開放，恢復巡守。", 2);
  return true;
}

function cancelArtisanGateRepair() {
  const artisan = npcCrowd[artisanRepairIndex];
  if (artisan?.alive && artisan.profession === "artisan") {
    artisan.aiState = "wander";
    artisan.taskPhase = "travel";
    artisan.taskTimer = 0;
    artisan.fireSeatIndex = -1;
    artisan.navPath.length = 0;
    artisan.navRetryTimer = 0;
    setNPCThought(artisan, "又有強盜出現，先撤回城內避開威脅。", 2.8);
  }
  artisanRepairIndex = -1;
  syncOffscreenNPCWorld();
}

function updateBanditRaidState() {
  const attackingCombatantsAlive = centralCastleHostileNearby;
  if (attackingCombatantsAlive) {
    banditRaidEncountered = true;
    banditRaidCleared = false;
    if (artisanRepairIndex >= 0) cancelArtisanGateRepair();
    return;
  }
  if (gateDestroyed || gateHealth < gateMaxHealth) {
    banditRaidCleared = false;
  }
  if (artisanRepairIndex >= 0) {
    const assignedArtisan = npcCrowd[artisanRepairIndex];
    if (!assignedArtisan?.alive) {
      artisanRepairIndex = -1;
      gateRepairProgress = 0;
      banditRaidCleared = false;
    } else if (
      assignedArtisan.profession === "artisan" &&
      assignedArtisan.aiState !== "repair-gate"
    ) {
      assignedArtisan.aiState = "repair-gate";
      assignedArtisan.taskPhase =
        Math.hypot(
          assignedArtisan.x,
          assignedArtisan.z - gateControlZ,
        ) <= 0.65
          ? "act"
          : "travel";
      assignedArtisan.targetIndex = -1;
      assignedArtisan.navPath.length = 0;
      assignedArtisan.navRetryTimer = 0;
      if (!assignedArtisan.renderActive) {
        registerOffscreenNPCSimulation(assignedArtisan);
      }
      npcOffscreenSyncElapsed = 0.5;
    }
    if (artisanRepairIndex >= 0) return;
  }
  const occupiedCastleNeedsRepair =
    (gateDestroyed || gateHealth < gateMaxHealth);
  if (
    (!banditRaidEncountered && !occupiedCastleNeedsRepair) ||
    artisanRepairIndex >= 0
  ) return;

  banditRaidCleared = true;
  if (gateHealth >= gateMaxHealth && !gateDestroyed) {
    banditRaidEncountered = false;
    banditRaidCleared = false;
    showToast("敵人已肅清！城門完好，工匠繼續日常工作。");
    return;
  }

  let artisan = null;
  let closestDistance = Infinity;
  for (const candidate of artisanNPCs) {
    if (!candidate.alive) continue;
    const distance = Math.hypot(candidate.x, candidate.z - gateZ);
    if (distance >= closestDistance) continue;
    artisan = candidate;
    closestDistance = distance;
  }
  if (!artisan) return;

  releaseFireSeat(artisan);
  artisanRepairIndex = artisan.index;
  gateRepairTaskId += 1;
  gateRepairProgress = Math.max(
    0,
    Math.min(1, gateHealth / gateMaxHealth),
  );
  artisan.aiState = "repair-gate";
  artisan.taskPhase = "travel";
  artisan.taskTimer = 0;
  artisan.thinkTimer = 30;
  artisan.targetIndex = -1;
  artisan.navPath.length = 0;
  artisan.navRetryTimer = 0;
  if (!artisan.renderActive) {
    registerOffscreenNPCSimulation(artisan);
  }
  syncOffscreenNPCWorld();
  const occupiedRepair = castleOwner === "bandit";
  setNPCThought(
    artisan,
    occupiedRepair
      ? "城塞已經占領，先把損壞的城門恢復，維持城內通行。"
      : "敵人已肅清！我先把受損的城門修好。",
    4,
  );
  showToast(
    occupiedRepair
      ? "城塞已被占領，工匠仍在自動前往修復城門。"
      : "敵人已肅清！工匠正在前往修復城門。",
  );
}

function updateArtisanGateRepair(npc, delta) {
  const repairX = 0;
  const repairZ = gateControlZ;
  if (npc.taskPhase === "travel") {
    const distance = moveNPCTo(npc, repairX, repairZ, delta, 0.45);
    if (distance > 0.58) return true;
    npc.taskPhase = "act";
    npc.taskTimer = 0;
    npc.moving = false;
    npc.heading = 0;
    setNPCThought(npc, "到門邊了，開始加固木板和門軸。", 3);
    return true;
  }

  npc.moving = false;
  npc.movementState = "idle";
  npc.heading = 0;
  npc.taskTimer += delta;
  advanceArtisanGateRepair(npc, delta);
  if (artisanRepairIndex !== npc.index) return true;
  if (npc.taskTimer >= 2.5) {
    npc.taskTimer = 0;
    setNPCThought(
      npc,
      `城門修復進度 ${Math.round(gateRepairProgress * 100)}%。`,
      2.2,
    );
  }
  return true;
}

function advanceArtisanGateRepair(npc, delta) {
  gateRepairProgress = Math.min(1, gateRepairProgress + delta / gateRepairDuration);
  gateHealth = Math.round(gateMaxHealth * gateRepairProgress);
  if (gateRepairProgress < 1) return;
  finishCentralGateRepair();
  artisanRepairIndex = -1;
  npc.aiState = "wander";
  npc.taskPhase = "travel";
  npc.thinkTimer = 0;
  npc.navPath.length = 0;
  npc.navRetryTimer = 0;
  banditRaidEncountered = false;
  banditRaidCleared = false;
  restoreExteriorGarrisonPatrols();
  setNPCThought(npc, "城門已修復完成，重新恢復開放！", 4);
  showToast("城門修復完成！");
  if (!npc.renderActive) syncOffscreenNPCWorld();
}

function restoreExteriorGarrisonPatrols() {
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      !isCastleDefender(npc) ||
      !npc.occupationGarrison ||
      !["soldier", "bandit"].includes(npc.role) ||
      isPhysicallyInsideCity(npc) ||
      isOnWall(npc)
    ) continue;
    if (
      (npc.fireSeatIndex >= 0 || npc.aiState === "soldier-eat") &&
      !releaseFireSeat(npc)
    ) continue;
    if (npc.patrolSquadId >= 0) clearNPCPatrolAssignment(npc, 0);
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.pendingSidearm = false;
    npc.aiState = "return-to-garrison";
    npc.aiDecisionTimer = 0;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    npc.patrolCooldownTimer = 0;
    npc.goalX = 0;
    npc.goalZ = gateZ + 8;
    setSoldierDutyThought(npc, "城門已修復，返回城內恢復巡邏。", 3);
  }
  soldierPatrolPlanTimer = 0;
}

function updateExteriorGarrisonReturn(npc, delta) {
  npc.targetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  npc.attackTimer = 0;
  npc.aiState = "return-to-garrison";
  const distance = moveNPCTo(npc, 0, gateZ + 8, delta, 0.45);
  if (distance > 0.55) return true;

  npc.enteredCity = true;
  npc.aiState = "solo-patrol";
  npc.patrolSquadId = -1;
  npc.patrolFormationIndex = -1;
  npc.patrolCooldownTimer = 0;
  npc.goalX = npc.x;
  npc.goalZ = npc.z;
  npc.aiDecisionTimer = 0;
  npc.moving = false;
  npc.movementState = "idle";
  setSoldierDutyThought(npc, "已返回城內，恢復單兵巡邏。", 2.6);
  soldierPatrolPlanTimer = 0;
  return true;
}

function getGateGuardPosition(npc) {
  if (
    npc.factionExpedition &&
    npc.sourceCastleId &&
    npc.sourceCastleId !== "central" &&
    !npc.factionDeparted
  ) {
    const castle = outlyingCastlesById.get(npc.sourceCastleId);
    if (castle) {
      const guardIndex = Math.abs(npc.index) % 15;
      const localX = (guardIndex % 5 - 2) * 3;
      const localZ = 6.5 - Math.floor(guardIndex / 5) * 3.3;
      return getOutlyingWorldPosition(castle, localX, localZ);
    }
  }
  if (
    npc.factionExpedition &&
    npc.sourceCastleId === "central" &&
    !npc.factionDeparted
  ) {
    const expeditionIndex = Math.abs(npc.index) % 15;
    const column = (expeditionIndex % 5 - 2) * 3;
    const row = Math.floor(expeditionIndex / 5);
    return {
      x: column,
      z: castleNorthZ - 8 - row * 3.5,
    };
  }
  const guardSoldiers = npcCrowd.filter(
    isInteriorGroundGateGuard
  );
  const guardIndex = Math.max(0, guardSoldiers.indexOf(npc));
  const columnCount = Math.min(5, guardSoldiers.length);
  const columnIndex = guardIndex % columnCount;
  const column = (columnIndex - (columnCount - 1) / 2) * 3;
  const row = Math.floor(guardIndex / columnCount);
  return {
    x: column,
    z: gateZ + 8 + row * 3.5,
  };
}

function updateCentralExpeditionGuardPose(npc) {
  if (
    !npc.factionExpedition ||
    npc.sourceCastleId !== "central" ||
    npc.factionDeparted ||
    hasCrossedCentralGate(npc.z, gateFaceZ + gateDoorInset) ||
    (npc.combatActive && getNPCCombatTarget(npc.targetIndex)?.alive) ||
    isExpeditionSourceGateOpen("central")
  ) return false;
  const position = getGateGuardPosition(npc);
  const distance = Math.hypot(position.x - npc.x, position.z - npc.z);
  if (distance <= 0.45) {
    npc.x = position.x;
    npc.z = position.z;
    npc.goalX = position.x;
    npc.goalZ = position.z;
    npc.movementTargetX = position.x;
    npc.movementTargetZ = position.z;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.moving = false;
    npc.movementState = "idle";
    npc.aiState = "gate-guard";
  }
  npc.heading = Math.atan2(
    -(-npc.x),
    -(gateFaceZ - npc.z),
  );
  return true;
}

function isInteriorGroundGateGuard(npc) {
  return (
    npc.alive &&
    npc.profession !== "recruiter" &&
    isCastleDefender(npc) &&
    ["soldier", "bandit"].includes(npc.role) &&
    npc.primaryWeaponType < 2 &&
    npc.groundY < wallTopY - 0.1 &&
    isPhysicallyInsideCity(npc) &&
    !isOnWall(npc)
  );
}

function updateGateGuardDuty(npc, delta) {
  if (!isInteriorGroundGateGuard(npc)) {
    npc.aiState = npc.occupationGarrison ? "solo-patrol" : "guard";
    npc.targetIndex = -1;
    npc.moving = false;
    npc.movementState = "idle";
    return true;
  }
  const position = getGateGuardPosition(npc);
  const distance = moveNPCTo(npc, position.x, position.z, delta, 0.25);
  if (distance <= 0.35) {
    if (npc.aiState !== "gate-guard") {
      npc.aiState = "gate-guard";
      setSoldierDutyThought(npc, "已抵達定位，待命警戒中。", 2.4);
    }
    npc.moving = false;
    npc.movementState = "idle";
    npc.heading = 0;
  }
}

const outlyingGarrisonTarget = { x: 0, z: 0 };

function updateOutlyingCastleGarrison(npc, delta) {
  const castle = outlyingCastlesById.get(npc.homeCastleId);
  const plan = outlyingGarrisonPlans.get(npc.homeCastleId);
  if (!castle || !plan) {
    npc.moving = false;
    npc.movementState = "idle";
    return;
  }
  if (updateOutlyingGateRockDefense(npc, delta)) return;

  const retainedTarget = npc.targetIndex >= 0
    ? getNPCCombatTarget(npc.targetIndex)
    : null;
  const retainGroundTarget = Boolean(
    npc.garrisonLevel === "ground" &&
    retainedTarget?.alive &&
    areArmedEnemies(npc, retainedTarget) &&
    !isMeleeWallTarget(npc, retainedTarget) &&
    Math.hypot(
      retainedTarget.x - npc.x,
      retainedTarget.groundY - npc.groundY,
      retainedTarget.z - npc.z,
    ) <= getNPCTargetVisionRange(npc, retainedTarget, getNPCBaseVisionRange(npc))
  );
  if (
    npc.garrisonLevel === "ground" &&
    retainedTarget &&
    !castle.gateDestroyed &&
    castle.gateOpenAmount < 0.95 &&
    isPhysicallyInsideOutlyingCastle(castle, npc) &&
    !isPhysicallyInsideOutlyingCastle(castle, retainedTarget)
  ) {
    if (retainGroundTarget) {
      npc.aiState = "engage";
      npc.combatActive = true;
      npc.moving = false;
      npc.movementState = "idle";
      return;
    }
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
  }

  npc.aiDecisionTimer = Math.max(0, (npc.aiDecisionTimer || 0) - delta);
  if (npc.aiDecisionTimer === 0) {
    npc.aiDecisionTimer = 0.25 + random() * 0.2;
    const detectionRange = npc.weaponType >= 2
      ? getNPCRangedVisionRange(npc)
      : 28 * getNPCVisionRangeMultiplier();
    const target = isOutlyingWallGarrison(npc)
      ? findVisibleOutlyingWallTarget(npc, detectionRange)
      : findVisibleArmedEnemy(npc, detectionRange);
    if (target && (!retainGroundTarget || target.index !== npc.targetIndex)) {
      npc.combatMode = "defend-castle";
      npc.targetIndex = target.index;
      npc.aiState = "engage";
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
    } else if (!target && !retainGroundTarget && npc.targetIndex >= 0) {
      npc.targetIndex = -1;
    }

  }

  const target = npc.targetIndex >= 0 ? getNPCCombatTarget(npc.targetIndex) : null;
  if (
    target?.alive &&
    areOpposingFactions(npc, target) &&
    (
      !isOutlyingWallGarrison(npc) ||
      isValidOutlyingWallTarget(castle, target)
    )
  ) {
    npc.combatMode = "defend-castle";
    npc.garrisonGuardPoint = false;
    engageNPC(npc, target, delta);
    return;
  }

  npc.targetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  npc.attackTimer = 0;
  npc.pendingSidearm = false;
  npc.garrisonGuardPoint = false;
  npc.aiState =
    npc.garrisonLevel === "wall"
      ? "outlying-wall-patrol"
      : "outlying-ground-patrol";
  const routeTarget = getOutlyingGarrisonTarget(npc, plan, outlyingGarrisonTarget);
  if (!routeTarget) return;
  if (npc.garrisonLevel === "ground") {
    if (!isOutdoorPatrolPosition(npc, routeTarget.x, routeTarget.z)) {
      npc.garrisonRouteIndex = (npc.garrisonRouteIndex + 1) % plan.groundPoints.length;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0;
      npc.goalX = npc.x;
      npc.goalZ = npc.z;
      moveNPCTo(npc, npc.x, npc.z, delta);
      return;
    }
    npc.goalX = routeTarget.x;
    npc.goalZ = routeTarget.z;
  }
  const routeArrivalDistance =
    npc.garrisonLevel === "wall" ? 0.1 : 0.45;
  const distance = moveNPCTo(
    npc,
    routeTarget.x,
    routeTarget.z,
    delta,
    Math.min(0.35, routeArrivalDistance),
  );
  if (distance <= routeArrivalDistance) {
    const routeLength =
      npc.garrisonLevel === "wall"
        ? plan.wallRoute.length
        : plan.groundPoints.length;
    npc.garrisonRouteIndex =
      (npc.garrisonRouteIndex + 1) % routeLength;
    npc.garrisonTargetPause = 0;
  }
}

function updateOutlyingGateRockDefense(npc, delta) {
  const assignment = outlyingGateRockAssignments.get(npc.index);
  if (!assignment) return false;
  const { castle, target, rank } = assignment;
  if (
    !target?.alive ||
    castle.gateDestroyed ||
    castle.gateOpenAmount >= 0.95
  ) {
    return false;
  }
  npc.gateRockCooldown = Math.max(
    0,
    (npc.gateRockCooldown ?? 0) - delta,
  );
  npc.aiState = "outlying-gate-rock-defense";
  npc.heading = Math.atan2(
    -(target.x - npc.x),
    -(target.z - npc.z),
  );
  const position = getOutlyingRockThrowPosition(
    castle,
    target,
    rank,
  );
  const distance = Math.hypot(
    position.x - npc.x,
    position.z - npc.z,
  );
  if (distance > 0.7) {
    moveNPCTo(npc, position.x, position.z, delta, 0.35);
    return true;
  }
  npc.moving = false;
  npc.movementState = "idle";
  if (npc.gateRockCooldown > 0) return true;
  if (!launchOutlyingGateRock(castle, npc, target)) return true;
  npc.gateRockCooldown =
    gateRockCooldown[0] +
    random() * (gateRockCooldown[1] - gateRockCooldown[0]);
  return true;
}

function launchOutlyingGateRock(castle, soldier, target) {
  if (soldier.guardTimer > 0) return false;
  const rock = gateRockSlots.find((slot) => !slot.active);
  if (!rock) return false;
  const origin = getOutlyingRockOrigin(castle, soldier);
  const velocity = getOutlyingRockThrowVelocity(
    origin,
    target,
    projectileGravity,
  );
  rock.x = origin.x;
  rock.y = origin.y;
  rock.z = origin.z;
  rock.velocityX = velocity.x;
  rock.velocityY = velocity.y;
  rock.velocityZ = velocity.z;
  rock.rotationX = random() * Math.PI * 2;
  rock.rotationY = random() * Math.PI * 2;
  rock.shooterIndex = soldier.index;
  rock.targetIndex = target.index;
  rock.damage = gateRockDamage;
  rock.age = 0;
  rock.active = true;
  renderGateRock(gateRockSlots.indexOf(rock), rock);
  soldier.attackTimer = npcAttackDuration;
  soldier.attackResolved = true;
  soldier.attackTargetIndex = -1;
  setSoldierDutyThought(
    soldier,
    "將落石砸向城門下方的入侵者！",
    1.4,
  );
  return true;
}

function updateNPCAttackProgress(npc, delta) {
  if (npc.guardTimer > 0) beginNPCGuard(npc, npc.guardTimer);
  npc.guardTimer = Math.max(0, (npc.guardTimer || 0) - delta);
  if (npc.targetIndex < 0 && npc.attackTargetIndex < 0) {
    npc.rangedBlockedTimer = 0;
    npc.rangedBlockedTargetIndex = -1;
    npc.rangedAimStallTimer = 0;
    npc.rangedAimStallTargetIndex = -1;
  }
  npc.attackCooldown = Math.max(0, (npc.attackCooldown || 0) - delta);
  npc.attackTimer = Math.max(0, (npc.attackTimer || 0) - delta);
  npc.rangedAdvanceTimer = Math.max(
    0,
    (npc.rangedAdvanceTimer || 0) - delta,
  );
  if (npc.rangedAdvanceTimer <= 0) {
    npc.rangedAdvanceTargetIndex = -1;
    npc.rangedAdvanceUntilClear = false;
  }
  const wantsRangedWeapon =
    npc.weaponType >= 2 &&
    !npc.pendingSidearm &&
    (
      ["engage", "gate-guard"].includes(npc.aiState) ||
      npc.aiState === "defend-castle"
    );
  npc.rangedDrawTimer = THREE.MathUtils.clamp(
    (npc.rangedDrawTimer || 0) +
      (wantsRangedWeapon ? delta : -delta),
    0,
    0.35,
  );
  if (
    npc.attackTargetIndex < 0 ||
    npc.attackResolved ||
    npc.attackTimer <= 0 ||
    npc.attackTimer > npcAttackDuration * 0.5
  ) return;
  const target = getNPCCombatTarget(npc.attackTargetIndex);
  if (
    target &&
    target.alive &&
    areArmedEnemies(npc, target) &&
    canNPCFightTarget(npc, target) &&
    !isGateBlockingAttack(npc, target) &&
    isTargetInForwardVision(npc, target)
  ) {
    if (npc.weaponType >= 2) {
      const launchResult = launchNPCProjectile(npc, target);
      if (launchResult === "launched") {
        setNPCThought(
          npc,
          npc.weaponType === 2 ? "弩箭離弦！" : "箭矢離弦！",
          1.1,
        );
      } else if (launchResult === "exhausted") {
        console.error("Arrow projectile pool exhausted; shot was not launched.");
      } else if (launchResult === "out-of-range") {
        npc.attackTimer = 0;
        npc.crossbowBoltHidden = false;
        setNPCThought(npc, "目標超出射程，無法射擊。", 1.2);
      } else {
        npc.attackTimer = 0;
        npc.crossbowBoltHidden = false;
        setNPCThought(npc, "射線被遮擋，換個位置再攻擊。", 1.2);
      }
    } else if (
      Math.hypot(target.x - npc.x, target.z - npc.z) <=
        getNPCMeleeAttackRange(npc.weaponType) + 0.1 &&
      (
        npc.weaponType !== 1 ||
        Math.hypot(target.x - npc.x, target.z - npc.z) <= 1.9 ||
        hasRangedLineOfSight(npc, target)
      ) &&
      Math.abs(target.groundY - npc.groundY) <= 0.9
    ) {
      if (npc.renderActive || target.renderActive) {
        playWeaponSound(npc.weaponType, "hit", npc);
      }
      resolveCombatHit(npc, target, getNPCAttackDamage(npc, target));
      if (target.alive) {
        const hitThought = npc.weaponType === 1
          ? "槍尖刺中目標！"
          : npc.swordAttackStyle === "slash"
            ? "揮砍命中目標！"
            : "刺擊命中目標！";
        setNPCThought(npc, hitThought, 1.1);
      }
    }
  }
  npc.attackResolved = true;
  npc.attackTargetIndex = -1;
}

function updateVisiblePlayerCombat(npc, delta) {
  const wasTargetingPlayer = npc.targetIndex === PLAYER_COMBATANT_INDEX;
  const currentTarget = !wasTargetingPlayer && npc.targetIndex >= 0
    ? getNPCCombatTarget(npc.targetIndex)
    : null;
  if (
    currentTarget?.alive &&
    areArmedEnemies(npc, currentTarget) &&
    canNPCFightTarget(npc, currentTarget)
  ) return false;
  const playerDistance = Math.hypot(
    playerCombatant.x - npc.x,
    playerCombatant.groundY - npc.groundY,
    playerCombatant.z - npc.z,
  );
  let canTarget =
    gameStarted &&
    canTargetPlayer(npc, getNPCFaction(npc), playerCombatant) &&
    canNPCFightTarget(npc, playerCombatant) &&
    playerDistance <= getNPCTargetVisionRange(
      npc,
      playerCombatant,
      getNPCBaseVisionRange(npc),
    );
  if (canTarget) {
    npc.playerCombatSightTimer -= delta;
    if (!(npc.playerCombatSightTimer > 0)) {
      npc.playerCombatHasLineOfSight = hasRangedLineOfSight(npc, playerCombatant);
      npc.playerCombatOtherCloser = false;
      if (npc.playerCombatHasLineOfSight && !wasTargetingPlayer) {
        const otherTarget = findVisibleArmedEnemy(npc, getNPCBaseVisionRange(npc));
        if (otherTarget) {
          npc.playerCombatOtherCloser = Math.hypot(
            otherTarget.x - npc.x,
            otherTarget.groundY - npc.groundY,
            otherTarget.z - npc.z,
          ) <= playerDistance;
        }
      }
      npc.playerCombatSightTimer = 0.25;
    }
    canTarget = npc.playerCombatHasLineOfSight &&
      (wasTargetingPlayer || !npc.playerCombatOtherCloser);
  } else {
    npc.playerCombatSightTimer = 0;
  }
  if (!canTarget) {
    if (wasTargetingPlayer) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.combatActive = false;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0;
      if (npc.playerCombatResumeAiState) {
        npc.aiState = npc.playerCombatResumeAiState;
        npc.goalX = npc.playerCombatResumeGoalX;
        npc.goalZ = npc.playerCombatResumeGoalZ;
      }
      npc.playerCombatResumeAiState = null;
    }
    return false;
  }
  if (!wasTargetingPlayer) {
    if (!npc.playerCombatResumeAiState) {
      npc.playerCombatResumeAiState = npc.aiState;
      npc.playerCombatResumeGoalX = npc.goalX;
      npc.playerCombatResumeGoalZ = npc.goalZ;
    }
    npc.targetIndex = PLAYER_COMBATANT_INDEX;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  npc.aiState = "engage";
  npc.combatActive = true;
  engageNPC(npc, playerCombatant, delta);
  return true;
}

function findRecruitmentOfficerInteriorTarget(npc) {
  let closest = null;
  let closestDistance = Infinity;
  for (const candidate of npcCrowd) {
    if (!candidate.alive || !canNPCFightTarget(npc, candidate)) continue;
    const dx = candidate.x - npc.x;
    const dz = candidate.z - npc.z;
    const distance = dx * dx + dz * dz;
    if (distance < closestDistance) {
      closest = candidate;
      closestDistance = distance;
    }
  }
  if (
    gameStarted &&
    canTargetPlayer(npc, getNPCFaction(npc), playerCombatant) &&
    canNPCFightTarget(npc, playerCombatant)
  ) {
    const dx = playerCombatant.x - npc.x;
    const dz = playerCombatant.z - npc.z;
    if (dx * dx + dz * dz < closestDistance) closest = playerCombatant;
  }
  return closest;
}

function updateRecruitmentOfficerBrain(npc, delta) {
  npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
  npc.healthBarTimer = Math.max(0, npc.healthBarTimer - delta);
  npc.retaliationTimer = Math.max(0, (npc.retaliationTimer || 0) - delta);
  npc.aiDecisionTimer -= delta;
  let target = npc.targetIndex !== -1 ? getNPCCombatTarget(npc.targetIndex) : null;
  if (!target?.alive || !canNPCFightTarget(npc, target)) target = null;
  if (npc.aiDecisionTimer <= 0) {
    target = findRecruitmentOfficerInteriorTarget(npc);
    npc.aiDecisionTimer = 0.5;
  }
  if (npc.targetIndex !== (target?.index ?? -1)) {
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  npc.targetIndex = target?.index ?? -1;
  if (target) {
    npc.aiState = "engage";
    npc.combatActive = true;
    engageNPC(npc, target, delta);
    return;
  }
  npc.retaliationTargetIndex = -1;
  npc.retaliationTimer = 0;
  npc.combatActive = false;
  const duty = getRecruitmentOfficerDuty(npc);
  const station = npc.recruitmentStation;
  if (duty === "seated") {
    const previousX = npc.x;
    const previousZ = npc.z;
    npc.x = station.x;
    npc.z = station.seatZ;
    npc.goalX = npc.x;
    npc.goalZ = npc.z;
    if (previousX !== npc.x || previousZ !== npc.z) {
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
      syncNPCGroundHeight(npc);
    }
    npc.aiState = "recruitment-desk";
    npc.taskPhase = "act";
    npc.heading = station.heading;
    npc.moving = false;
    npc.movementState = "idle";
    return;
  }
  if (npc.aiState !== "recruitment-return") {
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }
  npc.aiState = "recruitment-return";
  npc.taskPhase = "travel";
  npc.goalX = station.x;
  npc.goalZ = station.z;
  moveNPCTo(npc, station.x, station.z, delta, 0.25);
}

let playerRecruitSiegeOrder = null;
let playerRecruitSiegeRevision = 0;
const playerSiegeSwordHit = {};

function getActivePlayerRecruitSiegeOrder() {
  const order = playerRecruitSiegeOrder;
  if (!order) return null;
  const castle = order.targetCastleId === "central"
    ? null
    : outlyingCastlesById.get(order.targetCastleId);
  if (
    !gameStarted ||
    !isPlayerRecruitSiegeActive(order, player.position.x, player.position.z) ||
    (order.targetCastleId === "central"
      ? castleOwner === "lord" ||
        (order.targetType === "gate" && (gateDestroyed || gateHealth <= 0 || gateOpenAmount >= 0.95))
      : !castle || castle.faction === "lord" ||
        (order.targetType === "gate" &&
          (castle.gateDestroyed || castle.gateHealth <= 0 || castle.gateOpenAmount >= 0.95)))
  ) {
    playerRecruitSiegeOrder = null;
    return null;
  }
  return order;
}

function getPlayerRecruitSiegeTarget(npc) {
  if (!npc.playerRecruited || !npc.alive) return null;
  const order = getActivePlayerRecruitSiegeOrder();
  if (!order) {
    npc.playerRecruitSiegeTarget = null;
    return null;
  }
  if (npc.playerRecruitSiegeTarget?.revision === order.revision) {
    return npc.playerRecruitSiegeTarget;
  }
  const slot = Math.abs(npc.index) % MAX_PLAYER_RECRUITS;
  const slotNPC = { gateAttackSlot: slot };
  let position;
  if (order.targetCastleId === "central") {
    if (order.targetType === "gate") {
      const gatePosition = getGateAttackPosition(slotNPC);
      position = { x: gatePosition.targetX, z: gatePosition.targetZ };
    } else {
      position = getBanditHallTarget(slotNPC);
    }
  } else {
    const castle = outlyingCastlesById.get(order.targetCastleId);
    position = order.targetType === "gate"
      ? getOutlyingGateAttackPosition(
          castle, slot, gateAttackColumnCount, gateAttackSlotSpacing, gateAttackRankSpacing,
        )
      : getOutlyingHallAttackPosition(
          castle, slot, castleAttackColumnCount, castleAttackSlotSpacing, castleAttackRankSpacing,
        );
  }
  npc.playerRecruitSiegeTarget = {
    ...order,
    goalX: position.x,
    goalZ: position.z,
    attackRadius: order.targetType === "gate" ? 1.4 : 1.25,
  };
  return npc.playerRecruitSiegeTarget;
}

function updatePlayerRecruitSiege(npc, delta, target) {
  if (npc.aiState !== "recruit-siege" || npc.goalX !== target.goalX || npc.goalZ !== target.goalZ) {
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  npc.aiState = "recruit-siege";
  npc.combatActive = false;
  npc.targetIndex = -1;
  npc.goalX = target.goalX;
  npc.goalZ = target.goalZ;
  const distance = moveNPCTo(npc, target.goalX, target.goalZ, delta, target.attackRadius);
  if (distance > target.attackRadius) return;
  npc.moving = false;
  npc.movementState = "idle";
  npc.heading = Math.atan2(-(target.x - npc.x), -(target.z - npc.z));
  if (npc.primaryWeaponType >= 2 && npc.weaponType >= 2) {
    clearNPCWeaponInstances(npc);
    npc.weaponType = 0;
    npc.rangedDrawTimer = 0;
    npc.pendingSidearm = false;
  }
  npc.gateAttackCooldown = Math.max(0, npc.gateAttackCooldown - delta);
  if (npc.gateAttackCooldown > 0 || npc.guardTimer > 0) return;
  const damage = getNPCAttackDamage(npc);
  if (target.targetCastleId === "central") {
    if (target.targetType === "gate") queueCentralGateDamage(damage, npc.x);
    else damageCastle(damage, npc);
  } else {
    const castle = outlyingCastlesById.get(target.targetCastleId);
    if (target.targetType === "gate") queueOutlyingGateDamage(castle, damage, npc.x);
    else damageOutlyingCastle(castle, npc, damage);
  }
  npc.gateAttackCooldown = 3.5 + random() * 1.5;
  npc.attackTimer = npcAttackDuration;
  npc.attackResolved = true;
  npc.attackTargetIndex = -1;
  npc.swordAttackStyle = random() < 0.5 ? "slash" : "thrust";
  playWeaponSound(npc.weaponType, "swing", npc);
  scheduleWeaponSound(npc.weaponType, "hit", npc, false, 145);
}

function updateNPCBrain(npc, delta) {
  if (!gameStarted || !npc.renderActive) {
    npc.moving = false;
    npc.movementState = "idle";
    return;
  }
  if (npc.alive && npc.profession === "recruiter") {
    updateRecruitmentOfficerBrain(npc, delta);
    return;
  }
  if (npc.alive && npc.playerRecruited) {
    npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
    npc.healthBarTimer = Math.max(0, npc.healthBarTimer - delta);
    npc.retaliationTimer = Math.max(0, (npc.retaliationTimer || 0) - delta);
    if (engageVisibleGuardDutyEnemy(npc, delta, true)) return;
    const siegeTarget = getPlayerRecruitSiegeTarget(npc);
    if (siegeTarget) {
      updatePlayerRecruitSiege(npc, delta, siegeTarget);
      return;
    }
    if (npc.aiState === "recruit-siege" && npc.primaryWeaponType >= 2 && npc.weaponType === 0) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = npc.primaryWeaponType;
      npc.rangedDrawTimer = 0;
      npc.pendingSidearm = false;
    }
    npc.aiState = "follow-player";
    npc.goalX = player.position.x;
    npc.goalZ = player.position.z;
    if (Math.hypot(npc.x - npc.goalX, npc.z - npc.goalZ) <= PLAYER_RECRUIT_FOLLOW_RANGE) {
      npc.moving = false;
      npc.movementState = "idle";
    } else {
      moveNPCTo(npc, npc.goalX, npc.goalZ, delta, PLAYER_RECRUIT_FOLLOW_RANGE);
    }
    return;
  }
  if (npc.alive && Number.isInteger(npc.banditCampId) &&
      (npc.banditCampMode === "village-raid" || npc.banditCampMode === "return")) {
    npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
    npc.interactionThoughtTimer = Math.max(0, (npc.interactionThoughtTimer || 0) - delta);
    npc.healthBarTimer = Math.max(0, npc.healthBarTimer - delta);
    npc.retaliationTimer = Math.max(0, (npc.retaliationTimer || 0) - delta);
    npc.hunger = Math.max(0, npc.hunger - delta * 0.1);
    npc.campCombatScanTimer = Math.max(0, (npc.campCombatScanTimer || 0) - delta);
    let target = npc.targetIndex >= 0 ? getNPCCombatTarget(npc.targetIndex) : null;
    if (!target?.alive || !canNPCFightTarget(npc, target)) target = null;
    if (npc.campCombatScanTimer <= 0) {
      target = findVisibleArmedEnemy(npc);
      npc.campCombatScanTimer = 0.5;
    }
    if (target) {
      npc.targetIndex = target.index;
      npc.aiState = "engage";
      npc.combatActive = true;
      engageNPC(npc, target, delta);
      return;
    }
    if (npc.targetIndex >= 0 || npc.attackTargetIndex >= 0) {
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0;
    }
    npc.combatActive = false;
    npc.aiState = npc.banditCampMode === "return" ? "camp-return" : "village-raid";
    if (npc.banditCampMode === "village-raid") {
      updateBanditVillageRaidGoal(npc, villageWorkPoints);
    }
    const wandering = Number.isSafeInteger(npc.villageRaidWanderStep);
    const goalX = npc.banditCampMode === "return" ? npc.campX :
      wandering ? npc.villageRaidWanderX : npc.campRaidVillageX;
    const goalZ = npc.banditCampMode === "return" ? npc.campZ :
      wandering ? npc.villageRaidWanderZ : npc.campRaidVillageZ;
    npc.goalX = goalX;
    npc.goalZ = goalZ;
    if (Math.hypot(npc.x - goalX, npc.z - goalZ) > (npc.banditCampMode === "return" ? 13 : 2)) {
      moveNPCTo(npc, goalX, goalZ, delta, npc.banditCampMode === "return" ? 12 : 1);
    } else {
      npc.moving = false;
      npc.movementState = "idle";
    }
    return;
  }
  if (npc.alive && Number.isInteger(npc.banditCampId) && npc.banditCampMode === "camp") {
    npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
    npc.interactionThoughtTimer = Math.max(0, (npc.interactionThoughtTimer || 0) - delta);
    npc.healthBarTimer = Math.max(0, npc.healthBarTimer - delta);
    npc.retaliationTimer = Math.max(0, (npc.retaliationTimer || 0) - delta);
    npc.hunger = Math.max(0, npc.hunger - delta * 0.1);
    npc.campCombatScanTimer = Math.max(0, (npc.campCombatScanTimer || 0) - delta);
    const previousTargetIndex = npc.targetIndex;
    let target = previousTargetIndex >= 0 ? getNPCCombatTarget(previousTargetIndex) : null;
    if (!target?.alive || !canNPCFightTarget(npc, target)) target = null;
    if (npc.campCombatScanTimer <= 0) {
      target = findVisibleArmedEnemy(npc);
      npc.campCombatScanTimer = 0.5;
    }
    if (previousTargetIndex >= 0 && target?.index !== previousTargetIndex) {
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navRetryTimer = 0;
    }
    if (target) {
      npc.targetIndex = target.index;
      npc.aiState = "engage";
      npc.combatActive = true;
      if (npc.thoughtTimer <= 0 && canQueueNPCThought(npc, elapsed)) {
        setNPCThought(npc, chooseBanditCampThought(npc), 2.6);
      }
      engageNPC(npc, target, delta);
      return;
    }
    npc.targetIndex = -1;
    npc.combatActive = false;
    const previousX = npc.x;
    const previousZ = npc.z;
    const goalChanged = updateBanditCampRoutine(
      npc,
      delta,
      findNearbyWalkableMealExitPosition,
    );
    if (npc.x !== previousX || npc.z !== previousZ) {
      updateNPCCollisionGridPosition(npc, previousX, previousZ);
    }
    if (goalChanged) {
      npc.navPath.length = 0;
      npc.navPathPending = false;
      npc.navPathRequestId = -1;
      npc.navTargetX = npc.goalX;
      npc.navTargetZ = npc.goalZ;
      npc.navRetryTimer = 0;
    }
    if (npc.thoughtTimer <= 0) {
      setNPCThought(npc, chooseBanditCampThought(npc), 2.6);
    }
    if (npc.campTaskPhase === "travel") {
      moveNPCTo(npc, npc.goalX, npc.goalZ, delta, npc.campActivity === "eat" ? 0.2 : 0.65);
    }
    return;
  }
  tryAssignPostCombatCentralSiege(npc);
  const soldierBehavior = usesSoldierBehavior(npc);
  const sharedAttackerIntent = isCastleAttacker(npc)
    ? selectNPCIntent({
        isAttacker: true,
        enteredCity: isInsideCity(npc),
        gateBlocked: shouldCombatantAttackGate(npc),
        hasCombatTarget:
          npc.targetIndex >= 0 &&
          Boolean(npcCrowd[npc.targetIndex]?.alive),
        targetAlive: Boolean(npcCrowd[npc.targetIndex]?.alive),
      })
    : null;
  if (
    sharedAttackerIntent &&
    sharedAttackerIntent.mode !== "combat"
  ) {
    npc.aiState = sharedAttackerIntent.aiState;
  }
  if (npc.testSpawnAnchor && npc.alive) {
    const anchor = npc.testSpawnAnchor;
    npc.goalX = anchor.x;
    npc.goalZ = anchor.z;
    const distance = Math.hypot(anchor.x - npc.x, anchor.z - npc.z);
    if (distance > 0.65) {
      moveNPCTo(npc, anchor.x, anchor.z, delta, 0.55);
    } else {
      npc.goalX = anchor.x;
      npc.goalZ = anchor.z;
      npc.moving = false;
      npc.movementState = "idle";
      npc.turnTimer = Math.max(0, (npc.turnTimer || 0) - delta);
      if (npc.turnTimer <= 0) {
        npc.heading = random() * Math.PI * 2;
        npc.turnTimer = 3 + random() * 5;
      }
    }
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.navRetryTimer = Math.max(npc.navRetryTimer, 0.25);
    return;
  }
  if (soldierBehavior) {
    npc.hunger = Math.max(0, Math.min(100, (npc.hunger ?? 100) - delta * 0.1));
  }
  npc.thinkTimer -= delta;
  npc.chefCookingCooldown = Math.max(
    0,
    (npc.chefCookingCooldown || 0) - delta,
  );
  if (!npc.factionExpedition) {
    npc.thoughtTimer = Math.max(0, npc.thoughtTimer - delta);
    npc.interactionThoughtTimer = Math.max(
      0,
      (npc.interactionThoughtTimer || 0) - delta,
    );
  }
  npc.healthBarTimer = Math.max(0, npc.healthBarTimer - delta);
  const attackingClosedGate = shouldCombatantAttackGate(npc);
  npc.gateExteriorDefenderTimer = Math.max(
    0,
    (npc.gateExteriorDefenderTimer || 0) - delta,
  );
  if (attackingClosedGate && !npc.attackingClosedGate) {
    npc.gateExteriorDefenderTimer = Math.max(
      npc.gateExteriorDefenderTimer,
      (npc.index % 16) * 0.025,
    );
  }
  npc.attackingClosedGate = attackingClosedGate;
  if (attackingClosedGate && npc.gateExteriorDefenderTimer <= 0) {
    const defender = npc.centralPostCombatOrder
      ? findVisibleArmedEnemy(npc, getNPCBaseVisionRange(npc), null, true) ??
        findVisibleEnemyForAttacker(npc)
      : findVisibleEnemyForAttacker(npc);
    npc.gateExteriorDefenderIndex =
      defender &&
      (
        !isPhysicallyInsideCity(defender) ||
        isOnWall(defender)
      )
        ? defender.index
        : -1;
    npc.gateExteriorDefenderTimer = 0.3 + (npc.index % 4) * 0.035;
  }
  const retainedExteriorDefender =
    npc.targetIndex >= 0 ? npcCrowd[npc.targetIndex] : null;
  const validRetainedExteriorDefender =
    retainedExteriorDefender?.alive &&
    canNPCFightTarget(npc, retainedExteriorDefender) &&
    !isGateBlockingAttack(npc, retainedExteriorDefender) &&
    (
      !isPhysicallyInsideCity(retainedExteriorDefender) ||
      isOnWall(retainedExteriorDefender)
    )
      ? retainedExteriorDefender
      : null;
  const exteriorDefender = attackingClosedGate
    ? validRetainedExteriorDefender ??
      npcCrowd[npc.gateExteriorDefenderIndex]
    : null;
  const hasExteriorDefender =
    exteriorDefender?.alive &&
    areOpposingFactions(npc, exteriorDefender) &&
    (
      !isPhysicallyInsideCity(exteriorDefender) ||
      isOnWall(exteriorDefender)
    ) &&
    Math.hypot(
      exteriorDefender.x - npc.x,
      exteriorDefender.z - npc.z,
    ) <= (
      npc.centralPostCombatOrder && isExteriorGroundCombatant(exteriorDefender)
        ? getNPCTargetVisionRange(
            npc,
            exteriorDefender,
            getNPCBaseVisionRange(npc),
          )
        : npc.weaponType >= 2
        ? getNPCAttackRange(npc, exteriorDefender)
        : 9
    );
  const attackingGateInMeleeRange =
    attackingClosedGate &&
    isCombatantAttackingGate(npc);
  if (attackingClosedGate && !hasExteriorDefender) {
    const interruptingSoldierCombat =
      npc.targetIndex >= 0 ||
      npc.retaliationTargetIndex >= 0 ||
      npc.attackTargetIndex >= 0 ||
      npc.aiState === "engage" ||
      npc.pendingSidearm;
    if (interruptingSoldierCombat) {
      npc.targetIndex = -1;
      npc.retaliationTargetIndex = -1;
      npc.retaliationTimer = 0;
      npc.attackTargetIndex = -1;
      npc.attackResolved = true;
      npc.attackTimer = 0;
      npc.pendingSidearm = false;
    }
    if (
      attackingGateInMeleeRange &&
      npc.primaryWeaponType >= 2 &&
      npc.weaponType >= 2
    ) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = 0;
      npc.rangedDrawTimer = 0;
      npc.attackCooldown = Math.min(npc.attackCooldown, 0.15);
    }
  }
  npc.aiDecisionTimer -= delta;
  npc.retaliationTimer = Math.max(0, (npc.retaliationTimer || 0) - delta);
  if (!npc.alive) {
    npc.moving = false;
    npc.movementState = "idle";
    npc.fallProgress = Math.min(1, npc.fallProgress + delta / 0.45);
    npc.corpseTimer = Math.max(0, npc.corpseTimer - delta);
    if (npc.corpseTimer === 0 && npc.scale > 0) {
      npc.scale = 0;
      clearNPCVisualInstances(npc);
    }
    return;
  }
  if (
    npc.aiDecisionTimer <= 0 &&
    npc.weaponType >= 2 &&
    isOutlyingWallGarrison(npc)
  ) {
    const castle = outlyingCastlesById.get(npc.homeCastleId);
    const currentTarget = getNPCCombatTarget(
      npc.rangedFiringTargetIndex >= 0
        ? npc.rangedFiringTargetIndex
        : npc.retaliationTimer > 0 && npc.retaliationTargetIndex >= 0
          ? npc.retaliationTargetIndex
          : npc.targetIndex,
    );
    if (
      castle &&
      currentTarget?.alive &&
      !isPhysicallyInsideOutlyingCastle(castle, currentTarget)
    ) {
      npc.aiDecisionTimer = 0.25 + random() * 0.2;
      const interiorTarget = findVisibleOutlyingWallTarget(
        npc,
        getNPCRangedVisionRange(npc),
      );
      if (interiorTarget && isPhysicallyInsideOutlyingCastle(castle, interiorTarget)) {
        npc.targetIndex = interiorTarget.index;
        npc.retaliationTargetIndex = -1;
        npc.retaliationTimer = 0;
        npc.rangedFiringTargetIndex = -1;
        npc.rangedFiringActive = false;
        npc.attackTargetIndex = -1;
        npc.attackTimer = 0;
        npc.attackResolved = true;
        npc.nearestCombatScanTimer = 0;
      }
    }
  }
  if (npc.rangedFiringTargetIndex >= 0 && npc.weaponType >= 2) {
    const firingTarget = getNPCCombatTarget(npc.rangedFiringTargetIndex);
    if (
      firingTarget?.alive &&
      canNPCFightTarget(npc, firingTarget) &&
      Math.hypot(firingTarget.x - npc.x, firingTarget.z - npc.z) <=
        getNPCAttackRange(npc, firingTarget)
    ) {
      npc.targetIndex = firingTarget.index;
      npc.aiState = "engage";
      engageNPC(npc, firingTarget, delta);
      return;
    }
    npc.rangedFiringTargetIndex = -1;
    npc.rangedFiringActive = false;
  }
  if (npc.retaliationTimer > 0 && npc.retaliationTargetIndex >= 0) {
    const retaliationTarget = npcCrowd[npc.retaliationTargetIndex];
    const elevatedMeleeRetaliation =
      retaliationTarget?.alive &&
      npc.weaponType < 2 &&
      (
        isOnWall(npc) ||
        isOutlyingWallGarrison(npc)
      ) &&
      Math.abs(
        retaliationTarget.groundY - npc.groundY
      ) > 0.9;
    if (
      elevatedMeleeRetaliation &&
      areOpposingFactions(npc, retaliationTarget)
    ) {
      npc.gateRockCooldown = Math.max(
        0,
        (npc.gateRockCooldown ?? 0) - delta,
      );
      if (npc.gateRockCooldown <= 0) {
        const castle = npc.homeCastleId
          ? outlyingCastlesById.get(npc.homeCastleId)
          : null;
        const threwRock = castle
          ? launchOutlyingGateRock(castle, npc, retaliationTarget)
          : launchGateRock(npc, retaliationTarget);
        if (threwRock) {
          npc.gateRockCooldown =
            gateRockCooldown[0] +
            random() *
              (gateRockCooldown[1] - gateRockCooldown[0]);
        }
      }
      npc.aiState = "engage";
      npc.targetIndex = retaliationTarget.index;
      npc.moving = false;
      npc.movementState = "idle";
      return;
    }
    if (
      retaliationTarget?.alive &&
      areArmedEnemies(npc, retaliationTarget) &&
      canNPCFightTarget(npc, retaliationTarget)
    ) {
      const retainGroundPath =
        npc.homeCastleId &&
        npc.garrisonLevel === "ground" &&
        npc.targetIndex === retaliationTarget.index;
      npc.targetIndex = retaliationTarget.index;
      npc.combatMode =
        npc.targetCastleId ? "attack-castle" : "defend-castle";
      npc.aiState = "engage";
      if (!retainGroundPath) {
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navRetryTimer = 0;
      }
      engageNPC(npc, retaliationTarget, delta);
      return;
    }
    const homeCastle = npc.homeCastleId && npc.garrisonLevel === "ground"
      ? outlyingCastlesById.get(npc.homeCastleId)
      : null;
    if (
      homeCastle &&
      retaliationTarget?.alive &&
      areArmedEnemies(npc, retaliationTarget) &&
      !isMeleeWallTarget(npc, retaliationTarget) &&
      !homeCastle.gateDestroyed &&
      homeCastle.gateOpenAmount < 0.95 &&
      isPhysicallyInsideOutlyingCastle(homeCastle, npc) &&
      !isPhysicallyInsideOutlyingCastle(homeCastle, retaliationTarget)
    ) {
      npc.targetIndex = retaliationTarget.index;
    } else {
      npc.retaliationTargetIndex = -1;
      npc.retaliationTimer = 0;
    }
  }
  if (
    soldierBehavior &&
    npc.aiState === "move-to-gate-guard" &&
    engageVisibleGuardDutyEnemy(npc, delta)
  ) return;
  if (
    npc.factionExpedition &&
    npc.sourceCastleId &&
    !npc.factionDeparted
  ) {
    if (
      npc.sourceCastleId === "central" &&
      !hasCrossedCentralGate(npc.z, gateFaceZ + gateDoorInset) &&
      (
        gateAttackAlertTimer > 0 ||
        (
          gateOpenAmount < 0.95 &&
          ["move-to-gate-guard", "gate-guard"].includes(npc.aiState)
        )
      )
    ) {
      npc.aiState = "move-to-gate-guard";
      npc.targetIndex = -1;
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      const position = getGateGuardPosition(npc);
      const distance = moveNPCTo(
        npc,
        position.x,
        position.z,
        delta,
        0.35,
      );
      npc.heading = Math.atan2(
        -(-npc.x),
        -(gateFaceZ - npc.z),
      );
      if (distance <= 0.45) {
        npc.aiState = "gate-guard";
        npc.moving = false;
        npc.movementState = "idle";
      }
      return;
    }
    const exitTarget = getExpeditionSourceExitTarget(npc.sourceCastleId);
    if (exitTarget) {
      npc.aiState = "depart-castle";
      npc.goalX = exitTarget.x;
      npc.goalZ = exitTarget.z;
      const distance = moveNPCTo(
        npc,
        exitTarget.x,
        exitTarget.z,
        delta,
        0.45,
      );
      if (distance <= 0.8) {
        npc.factionDeparted = true;
        setNPCThought(
          npc,
          "已離開城塞，開始按遠征路線前進。",
          5,
        );
      }
      return;
    }
  }
  if (
    npc.targetCastleId === "central" &&
    getNPCFaction(npc) === castleOwner &&
    !Number.isInteger(npc.banditCampId)
  ) {
    npc.targetCastleId = null;
    npc.occupationGarrison = true;
    npc.enteredCity = true;
    npc.aiState = "solo-patrol";
    npc.targetIndex = -1;
    npc.navPath.length = 0;
    npc.navPathPending = false;
    npc.navPathRequestId = -1;
    npc.navRetryTimer = 0;
  }
  if (
    isCastleAttacker(npc) &&
    !npc.enteredCity &&
    !isPhysicallyInsideCity(npc)
  ) {
    npc.combatMode = "attack-castle";
    if (
      !npc.enteredCity &&
      !gateDestroyed &&
      !hasExteriorDefender &&
      (
        gateOpenAmount <= 0.5 ||
        gateTargetOpenAmount <= 0.5
      ) &&
      isInCentralGateApproachArea(npc)
    ) {
      npc.attackingClosedGate = true;
      npc.targetIndex = -1;
      npc.attackTargetIndex = -1;
      npc.retaliationTargetIndex = -1;
      npc.retaliationTimer = 0;
      attackClosedGate(npc, delta);
      return;
    }
    const visibleExteriorDefender =
      validRetainedExteriorDefender ??
      (
        npc.centralPostCombatOrder
          ? findVisibleArmedEnemy(npc, getNPCBaseVisionRange(npc), null, true) ??
            findVisibleArmedEnemy(npc)
          : findVisibleArmedEnemy(npc)
      );
    if (
      visibleExteriorDefender?.alive &&
      areOpposingFactions(npc, visibleExteriorDefender) &&
      canNPCFightTarget(npc, visibleExteriorDefender) &&
      !isGateBlockingAttack(npc, visibleExteriorDefender) &&
      Math.hypot(
        visibleExteriorDefender.x - npc.x,
        visibleExteriorDefender.z - npc.z,
      ) <= (
        npc.centralPostCombatOrder &&
        isExteriorGroundCombatant(visibleExteriorDefender)
          ? getNPCTargetVisionRange(
              npc,
              visibleExteriorDefender,
              getNPCBaseVisionRange(npc),
            )
          : npc.weaponType >= 2
          ? getNPCAttackRange(npc, visibleExteriorDefender)
          : 9
      ) &&
      (
        npc.enteredCity ||
        !isPhysicallyInsideCity(visibleExteriorDefender) ||
        isOnWall(visibleExteriorDefender)
      )
    ) {
      npc.aiState = "engage";
      npc.targetIndex = visibleExteriorDefender.index;
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      engageNPC(npc, visibleExteriorDefender, delta);
      return;
    }
    if (gateDestroyed) {
      npc.attackingClosedGate = false;
      npc.targetIndex = -1;
      npc.aiState = "approach";
      const approachTarget = getCentralGateApproachTarget(
        npc,
        centralGateEntryTarget,
      );
      npc.goalX = approachTarget.x;
      npc.goalZ = approachTarget.z;
      moveNPCTo(
        npc,
        approachTarget.x,
        approachTarget.z,
        delta,
        0.45,
        true,
      );
      return;
    }
    npc.attackingClosedGate =
      !gateDestroyed &&
      (
        gateOpenAmount <= 0.5 ||
        gateTargetOpenAmount <= 0.5
      );
    if (npc.attackingClosedGate) {
      if (isInCentralGateApproachArea(npc)) {
        attackClosedGate(npc, delta);
      } else {
        const approachWaypoint = getGateAttackPosition(npc);
        const resumeTarget =
          getCentralGateResumePosition(npc, approachWaypoint);
        moveNPCTo(
          npc,
          resumeTarget.x,
          resumeTarget.z,
          delta,
          0.6,
          true,
        );
      }
    } else {
      npc.aiState = "approach";
      const approachTarget = getCentralGateApproachTarget(
        npc,
        centralGateEntryTarget,
      );
      moveNPCTo(
        npc,
        approachTarget.x,
        approachTarget.z,
        delta,
        0.45,
        true,
      );
    }
    return;
  }
  if (updateCentralFactionExpeditionAssault(npc, delta)) return;
  if (npc.homeCastleId) {
    updateOutlyingCastleGarrison(npc, delta);
    return;
  }
  if (npc.targetCastleId && npc.targetCastleId !== "central") {
    updateOutlyingCastleAttack(npc, delta);
    return;
  }
  if (!gameStarted) {
    if (soldierBehavior) {
      if (npc.aiState === "city-patrol") updateCityPatrolDuty(npc, delta);
      else if (isOnWall(npc)) updateWallPatrolDuty(npc, delta);
      else {
        npc.aiState = "solo-patrol";
        updateSoloSoldierPatrol(npc, delta);
      }
    }
    else if (npc.role === "bandit") {
      npc.moving = false;
      npc.movementState = "idle";
    }
    else wanderNPC(npc, delta);
    return;
  }

  if (npc.wallPatrolProbe) {
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    updateWallPatrolDuty(npc, delta);
    return;
  }

  if (soldierBehavior && isArmedNPC(npc) && !isOnWall(npc)) {
    const interiorAttacker = findNearestInteriorCentralAttacker(npc);
    if (
      interiorAttacker &&
      isPhysicallyInsideCity(npc)
    ) {
      if (npc.patrolSquadId >= 0) {
        clearNPCPatrolAssignment(npc, 8 + random() * 8);
      }
      if (
        (npc.fireSeatIndex >= 0 || npc.aiState === "soldier-eat") &&
        !releaseFireSeat(npc)
      ) return;
      npc.targetIndex = interiorAttacker.index;
      npc.aiState = "engage";
      npc.aiDecisionTimer = 0.2 + (npc.index % 3) * 0.025;
      npc.navRetryTimer = 0;
      engageNPC(npc, interiorAttacker, delta);
      return;
    }
  }

  if (
    isCastleAttacker(npc) &&
    !npc.occupationGarrison &&
    !isPhysicallyInsideCity(npc) &&
    !attackingClosedGate
  ) {
    const visibleEnemy = findVisibleArmedEnemy(npc);
    if (visibleEnemy) {
      if (npc.targetIndex !== visibleEnemy.index) {
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navTargetX = npc.x;
        npc.navTargetZ = npc.z;
      }
      npc.aiState = "engage";
      npc.targetIndex = visibleEnemy.index;
      npc.retaliationTargetIndex = -1;
      npc.retaliationTimer = 0;
      npc.aiDecisionTimer = 0.2;
      npc.navRetryTimer = 0;
      engageNPC(npc, visibleEnemy, delta);
      return;
    }
  }

  if (
    soldierBehavior &&
    npc.occupationGarrison &&
    npc.aiState === "return-to-garrison"
  ) {
    if (shouldDefendFromOutsideGate(npc)) {
      updateCastleDefense(npc, delta);
      return;
    }
    updateExteriorGarrisonReturn(npc, delta);
    return;
  }

  if (soldierBehavior && shouldDefendFromOutsideGate(npc)) {
    updateCastleDefense(npc, delta);
    return;
  }

  if (
    soldierBehavior &&
    castleDefenseAlert
  ) {
    updateCastleDefense(npc, delta);
    return;
  }

  if (npc.index === gateCloserIndex) {
    if (
      npc.aiState === "open-gate"
        ? updateGateOpenDuty(npc, delta)
        : updateGateCloseDuty(npc, delta)
    ) return;
  }

  if (
    npc.profession === "artisan" &&
    npc.aiState === "repair-gate" &&
    npc.index === artisanRepairIndex
  ) {
    updateArtisanGateRepair(npc, delta);
    return;
  }

  if (
    soldierBehavior &&
    isGateRockDefender(npc) &&
    (gateAttackAlertTimer > 0 || npc.gateGuardAlertPending) &&
    updateGateRockDefense(npc, delta)
  ) {
    return;
  }

  if (
    soldierBehavior &&
    isInteriorGroundGateGuard(npc) &&
    npc.aiState === "move-to-gate-guard"
  ) {
    updateGateGuardDuty(npc, delta);
    return;
  }

  if (attackingClosedGate) {
    if (hasExteriorDefender) {
      npc.aiState = "engage";
      npc.targetIndex = exteriorDefender.index;
      npc.aiDecisionTimer = 0.25 + random() * 0.25;
      engageNPC(npc, exteriorDefender, delta);
      return;
    }

    if (npc.aiState !== "approach") {
      npc.aiState = "approach";
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      setNPCThought(npc, "城門重新封閉，改為集中攻擊城門！", 2.4);
    }
    npc.targetIndex = -1;
    npc.retaliationTargetIndex = -1;
    npc.retaliationTimer = 0;
    npc.aiDecisionTimer = 0.25;
    attackClosedGate(npc, delta);
    return;
  }

  if (npc.role !== "civilian" && npc.thinkTimer <= 0) {
    const thought = chooseNPCThought(npc);
    if (soldierBehavior && thought) {
      setSoldierDutyThought(npc, thought, 2.6);
    } else {
      setNPCThought(npc, thought, 2.6);
    }
    npc.thinkTimer = 7 + random() * 7 + npc.personality * 4;
  }

  if (
    isCastleAttacker(npc) &&
    !npc.occupationGarrison &&
    npc.aiState === "approach"
  ) {
    if (isInsideCity(npc)) {
      npc.aiState = "assault";
      npc.targetIndex = -1;
      const hallTarget = getBanditHallTarget(npc);
      npc.goalX = hallTarget.x;
      npc.goalZ = hallTarget.z;
      setNPCThought(npc, "已突破城門，前往攻擊領主城堡！", 2.5);
      return;
    }
    const target = findNearestSoldierForBanditPursuit(npc) ??
      (npc.role === "bandit" ? findVisibleArmedEnemy(npc) : null);
    if (target) {
      npc.aiState = "engage";
      npc.targetIndex = target.index;
      npc.aiDecisionTimer = 0.25 + random() * 0.25;
      engageNPC(npc, target, delta);
      return;
    }
    const distance = moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.4);
    if (distance <= 0.5) {
      npc.aiState = "assault";
      npc.targetIndex = -1;
      npc.goalX = (random() - 0.5) * 10;
      npc.goalZ = -wallEdge + 10 + random() * 12;
      setNPCThought(npc, "衝進城裡了！", 2.6);
    }
    return;
  }

  if (npc.role === "soldier" || npc.role === "bandit") {
    const priorityInteriorDefender =
      findInteriorGroundDefenderForAttacker(npc);
    if (priorityInteriorDefender) {
      npc.targetIndex = priorityInteriorDefender.index;
      npc.aiState = "engage";
      npc.navPath.length = 0;
      npc.navRetryTimer = 0;
      npc.aiDecisionTimer = 0.2;
      engageNPC(npc, priorityInteriorDefender, delta);
      return;
    }
    if (npc.aiDecisionTimer <= 0) {
      const detectionRange = npc.weaponType >= 2
        ? getNPCRangedVisionRange(npc)
        : 28 * getNPCVisionRangeMultiplier();
      const nearest = findVisibleArmedEnemy(npc, detectionRange);
      npc.aiDecisionTimer = 0.25 + random() * 0.25;
      const nextTargetIndex = nearest ? nearest.index : -1;
      if (nextTargetIndex !== npc.targetIndex && nearest) {
        if (soldierBehavior && isCastleDefender(npc)) {
          if (guardAlertAudio?.play(npc, camera.position, effectsVolume)) {
            updateWeaponAudioListener();
          }
        }
        npc.navPath.length = 0;
        npc.navPathPending = false;
        npc.navPathRequestId = -1;
        npc.navRetryTimer = 0;
        npc.navBlockedTimer = 0;
        if (soldierBehavior && npc.primaryWeaponType < 2) {
          setSoldierDutyThought(npc, "發現敵人！", 2.4);
        } else if (npc.role === "bandit") {
          setNPCThought(npc, "鎖定守軍，靠近後發動攻擊。", 2.4);
        }
        if (
          soldierBehavior &&
          !isInsideCity(nearest) &&
          !thirdPersonView &&
          enemySightingNotificationCooldown <= 0
        ) {
          showToast("守軍通報：城外發現敵人！");
          enemySightingNotificationCooldown = 5;
        }
      }
      npc.targetIndex = nextTargetIndex;
      if (soldierBehavior && nearest) {
        if (npc.patrolSquadId >= 0) interruptSoldierPatrol(npc, nearest);
        if (
          !isInsideCity(nearest) &&
          requestGateClosure(nearest) &&
          npc.index === gateCloserIndex
        ) {
          updateGateCloseDuty(npc, delta);
          return;
        }
      }
    }

    const target = npc.targetIndex >= 0 ? npcCrowd[npc.targetIndex] : null;
    if (
      target &&
      canNPCFightTarget(npc, target)
    ) {
      if (
        (npc.aiState === "soldier-eat" || npc.fireSeatIndex >= 0) &&
        !releaseFireSeat(npc)
      ) return;
      npc.aiState = "engage";
      engageNPC(npc, target, delta);
      return;
    }
    if (
      npc.weaponType === 0 &&
      npc.primaryWeaponType >= 2 &&
      !(isCastleAttacker(npc) && !npc.occupationGarrison && npc.enteredCity)
    ) {
      clearNPCWeaponInstances(npc);
      npc.weaponType = npc.primaryWeaponType;
    }
    npc.targetIndex = -1;

    if (
      soldierBehavior &&
      npc.occupationGarrison &&
      isCastleDefender(npc) &&
      gateDestroyed &&
      isPhysicallyInsideCity(npc) &&
      !isOnWall(npc)
    ) {
      npc.aiState = "solo-patrol";
      npc.goalX = 0;
      npc.goalZ = gateZ - 10;
      moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.45);
      return;
    }

    if (isCastleAttacker(npc) && !npc.occupationGarrison) {
      if (npc.aiState === "engage") {
        setNPCThought(npc, "防軍已脫離，繼續前往攻擊城塞大廳。", 2.4);
      }
      npc.aiState = "assault";
      const hallTarget = getBanditHallTarget(npc);
      npc.goalX = hallTarget.x;
      npc.goalZ = hallTarget.z;
      if (Math.hypot(npc.x - hallTarget.x, npc.z - hallTarget.z) <= 0.9) {
        attackCastle(npc, delta);
      } else {
        moveNPCTo(npc, npc.goalX, npc.goalZ, delta, 0.4);
      }
      return;
    }

    if (
      soldierBehavior &&
      npc.occupationGarrison &&
      !isPhysicallyInsideCity(npc) &&
      !isOnWall(npc)
    ) {
      if (shouldDefendFromOutsideGate(npc)) {
        updateCastleDefense(npc, delta);
        return;
      }
      const distance = moveNPCTo(npc, 0, gateZ + 8, delta, 0.45);
      if (distance <= 0.5) {
        npc.enteredCity = true;
        npc.aiState = "solo-patrol";
        npc.patrolCooldownTimer = 0;
      }
      return;
    }

    if (
      soldierBehavior &&
      isInteriorGroundGateGuard(npc) &&
      gateAttackAlertTimer > 0 &&
      !npcCrowd.some(
        (candidate) =>
          candidate.alive &&
          isCastleAttacker(candidate) &&
          isPhysicallyInsideCity(candidate)
      ) &&
      !gateDestroyed &&
      gateOpenAmount < 0.95
    ) {
      if (
        npc.aiState !== "move-to-gate-guard" &&
        npc.aiState !== "gate-guard"
      ) {
        if (!prepareSoldierForGateAlert(npc)) {
          npc.gateGuardAlertPending = true;
          return;
        }
        npc.aiState = "move-to-gate-guard";
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
        setSoldierDutyThought(npc, "前往城門待命警戒。", 2.4);
      }
      npc.gateGuardAlertPending = false;
      updateGateGuardDuty(npc, delta);
      return;
    }

    if (soldierBehavior && isOnWall(npc)) {
      updateWallPatrolDuty(npc, delta);
      return;
    }

    if (soldierBehavior && npc.aiState === "soldier-eat") {
      updateSoldierEating(npc, delta);
      return;
    }

    if (
      soldierBehavior &&
      npc.hunger <= 20 &&
      npc.aiState !== "soldier-eat" &&
      npc.groundY < wallTopY - 0.1
    ) {
      const seatChoice = chooseAvailableFireSeat(npc);
      if (seatChoice) {
        releaseFireSeat(npc);
        npc.previousDutyState = npc.aiState === "engage"
          ? "guard"
          : npc.aiState;
        npc.fireSeatIndex = seatChoice.index;
        npc.fireApproachTimer = 0;
        seatChoice.seat.occupiedBy = npc.index;
        npc.aiState = "soldier-eat";
        npc.taskPhase = "travel";
        npc.taskTimer = 0;
        npc.targetIndex = -1;
        npc.navPath.length = 0;
        npc.navRetryTimer = 0;
        npc.aiDecisionTimer = 0;
        setSoldierDutyThought(npc, "肚子餓了，先前往烤火區取肉。", 3.8);
        updateSoldierEating(npc, delta);
        return;
      }
    }

    if (soldierBehavior && npc.aiState === "solo-patrol") {
      updateSoloSoldierPatrol(npc, delta);
      return;
    }

    if (soldierBehavior && npc.aiState === "city-patrol") {
      updateCityPatrolDuty(npc, delta);
      return;
    }

    if (
      soldierBehavior &&
      npc.occupationGarrison &&
      !isOnWall(npc)
    ) {
      npc.aiState = "solo-patrol";
      npc.patrolCooldownTimer = 0;
      npc.goalX = npc.x;
      npc.goalZ = npc.z;
      npc.targetIndex = -1;
      npc.navPath.length = 0;
      return;
    }

    guardInPlace(npc);
    return;
  }

  if (npc.aiDecisionTimer <= 0) {
    const nearestBandit = findVisibleBanditForCitizen(
      npc,
      getNPCBaseVisionRange(npc),
    );
    npc.targetIndex = nearestBandit ? nearestBandit.index : -1;
    npc.aiDecisionTimer = 0.45 + random() * 0.35;
  }
  const threat = npc.targetIndex >= 0 ? npcCrowd[npc.targetIndex] : null;
  const threatIsHostile =
    threat?.alive &&
    getNPCFaction(threat) === "bandit" &&
    !threat.occupationGarrison;
  if (threatIsHostile && npc.fireSeatIndex >= 0) vacateFireSeat(npc);
  if (updateCitizenRefuge(npc, threat, threatIsHostile, delta)) return;
  if (!threatIsHostile && npc.aiState === "flee") {
    npc.targetIndex = -1;
    npc.fleeTargetIndex = -1;
  }
  if (threatIsHostile) {
    if (npc.aiState !== "flee") {
      npc.fleeSpeedMultiplier = chooseCivilianFleeMultiplier(random());
    }
    if (npc.aiState !== "flee" || npc.fleeTargetIndex !== threat.index) {
      const fleeThoughts = [
        "強盜靠近了，快跑去找安全的地方！",
        "守軍快來！我先往反方向逃！",
        "不能被敵人抓到，先躲到城內！",
      ];
      setNPCThought(
        npc,
        fleeThoughts[Math.floor(random() * fleeThoughts.length)],
        2.8,
      );
    }
    npc.aiState = "flee";
    npc.fleeTargetIndex = threat.index;
    moveNPCAwayFrom(npc, threat, delta);
    return;
  }

  if (npc.aiState === "flee") {
    setNPCThought(npc, "暫時看不到敵人了，先休息一下。", 2);
    npc.targetIndex = -1;
    npc.fleeTargetIndex = -1;
    if (npc.profession === "citizen" && npc.role === "civilian") {
      chooseCitizenTask(npc);
    } else {
      npc.aiState = "wander";
      npc.thinkTimer = 0;
    }
  }

  if (npc.profession === "chef" && npc.aiState === "cook") {
    updateChefCooking(npc, delta);
    return;
  }

  if (updateCitizenCommute(npc, delta)) return;

  if (npc.aiState === "wander") chooseCitizenTask(npc);
  updateCitizenTask(npc, delta);
}

const visibleHealthBars = [];
const visibleHealthBarPool = [];

function drawThoughtBubbles() {
  thoughtContext.clearRect(0, 0, window.innerWidth, window.innerHeight);
  if (!gameStarted) return;

  const visibleThoughts = [];
  visibleHealthBars.length = 0;
  const mapCastleMarkerAnchor = godMapViewActive
    ? {
        x: Number.parseFloat(mapCastleMarker.style.left) || window.innerWidth / 2,
        y: Number.parseFloat(mapCastleMarker.style.top) || window.innerHeight / 2,
      }
    : null;
  const gateDistance = Math.hypot(camera.position.x, camera.position.z - gateZ);
  thoughtWorldPosition.set(0, gateDoorTopY + 1.7, gateFaceZ).project(camera);
  const gateHealthOnScreen =
    godMapViewActive ||
    (
      gateDistance <= 140 &&
      thoughtWorldPosition.z >= -1 &&
      thoughtWorldPosition.z <= 1 &&
      Math.abs(thoughtWorldPosition.x) <= 1.08 &&
      Math.abs(thoughtWorldPosition.y) <= 1.08
    );
  const gateHealthPosition = mapCastleMarkerAnchor
    ? mapCastleMarkerAnchor
    : gateHealthOnScreen
    ? {
        x: (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth,
        y: (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight,
      }
    : null;
  const castleDistance = Math.hypot(
    camera.position.x - castleCenter.x,
    camera.position.z - castleCenter.z,
  );
  thoughtWorldPosition
    .set(castleCenter.x, castleWallHeight + 1.7, castleNorthZ)
    .project(camera);
  const castleHealthOnScreen =
    godMapViewActive ||
    (
      castleDistance <= 140 &&
      thoughtWorldPosition.z >= -1 &&
      thoughtWorldPosition.z <= 1 &&
      Math.abs(thoughtWorldPosition.x) <= 1.08 &&
      Math.abs(thoughtWorldPosition.y) <= 1.08
    );
  const castleHealthPosition = mapCastleMarkerAnchor
    ? mapCastleMarkerAnchor
    : castleHealthOnScreen
    ? {
        x: (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth,
        y: (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight,
      }
    : null;
  const visibleOutlyingCastleBars = [];
  for (const { castle: outlyingCastle, marker } of outlyingCastleMapMarkers) {
    const distanceX = outlyingCastle.x - camera.position.x;
    const distanceZ = outlyingCastle.z - camera.position.z;
    const distance = Math.hypot(distanceX, distanceZ);
    if (!godMapViewActive && distance > 140) continue;
    const mapAnchor = godMapViewActive && !marker.hidden
      ? {
          x: Number.parseFloat(marker.style.left),
          y: Number.parseFloat(marker.style.top),
        }
      : null;
    const markers = [
      {
        type: "gate",
        marker: outlyingCastle.gateMarker,
        health: outlyingCastle.gateHealth,
        maxHealth: outlyingCastle.maxGateHealth,
      },
      {
        type: "hall",
        marker: outlyingCastle.hallMarker,
        health: outlyingCastle.health,
        maxHealth: outlyingCastle.maxHealth,
      },
    ];
    for (const markerData of markers) {
      if (mapAnchor) {
        visibleOutlyingCastleBars.push({
          ...markerData,
          castle: outlyingCastle,
          distance,
          x: mapAnchor.x,
          y: mapAnchor.y,
        });
        continue;
      }
      thoughtWorldPosition
        .set(
          markerData.marker.x,
          markerData.marker.y,
          markerData.marker.z,
        )
        .project(camera);
      if (
        thoughtWorldPosition.z < -1 ||
        thoughtWorldPosition.z > 1 ||
        Math.abs(thoughtWorldPosition.x) > 1.08 ||
        Math.abs(thoughtWorldPosition.y) > 1.08
      ) continue;
      visibleOutlyingCastleBars.push({
        ...markerData,
        castle: outlyingCastle,
        distance,
        x: (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth,
        y: (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight,
      });
    }
  }
  for (const npc of npcCrowd) {
    if (!npc.renderActive) continue;
    const distanceX = npc.x - camera.position.x;
    const distanceZ = npc.z - camera.position.z;
    const distanceSquared = distanceX * distanceX + distanceZ * distanceZ;

    if (
      !godMapViewActive &&
      npc.alive &&
      Number.isFinite(npc.health) &&
      Number.isFinite(npc.maxHealth) &&
      npc.health < npc.maxHealth &&
      npc.healthBarTimer > 0 &&
      npc.maxHealth > 0
    ) {
      thoughtWorldPosition.set(npc.x, npc.groundY + 1.82 * npc.scale, npc.z).project(camera);
      if (
        thoughtWorldPosition.z >= -1 &&
        thoughtWorldPosition.z <= 1 &&
        Math.abs(thoughtWorldPosition.x) <= 1.08 &&
        Math.abs(thoughtWorldPosition.y) <= 1.08
      ) {
        const index = visibleHealthBars.length;
        let item = visibleHealthBarPool[index];
        if (!item) {
          item = {};
          visibleHealthBarPool[index] = item;
        }
        item.healthRatio = THREE.MathUtils.clamp(
          npc.health / npc.maxHealth,
          0,
          1,
        );
        item.x = (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth;
        item.y = (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight;
        visibleHealthBars.push(item);
      }
    }

    if (
      distanceSquared > 48 * 48 ||
      distanceSquared > npcViewDistance * npcViewDistance
    ) continue;
    if (
      godMapViewActive ||
      !npc.alive ||
      npc.thoughtTimer <= 0 ||
      !npc.thought ||
      !canDisplayNPCThought(npc, elapsed)
    ) continue;
    thoughtWorldPosition.set(npc.x, npc.groundY + 2.12 * npc.scale, npc.z).project(camera);
    if (
      !(thoughtWorldPosition.z >= -1 && thoughtWorldPosition.z <= 1) ||
      !(thoughtWorldPosition.x >= -1 && thoughtWorldPosition.x <= 1) ||
      !(thoughtWorldPosition.y >= -1 && thoughtWorldPosition.y <= 1)
    ) {
      continue;
    }
    visibleThoughts.push({
      npc,
      thought: npc.thought,
      distanceSquared:
        distanceSquared +
        (npc.groundY + 2.12 * npc.scale - camera.position.y) ** 2,
      x: (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth,
      y: (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight,
    });
  }
  visibleThoughts.sort((left, right) =>
    left.distanceSquared - right.distanceSquared
  );
  if (thirdPersonTestMode && !thirdPersonView && !godMapViewActive) {
    drawArtisanLocator();
  }

  thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
  thoughtContext.textAlign = "center";
  thoughtContext.textBaseline = "middle";
  const placedBubbles = [];
  if (gateHealthPosition) {
    const scale = godMapViewActive
      ? 1
      : THREE.MathUtils.clamp(24 / Math.max(gateDistance, 24), 0.72, 1);
    const width = 128 * scale;
    const height = 32 * scale;
    const left = THREE.MathUtils.clamp(
      gateHealthPosition.x - width / 2,
      4,
      window.innerWidth - width - 4,
    );
    const top = THREE.MathUtils.clamp(
      godMapViewActive
        ? gateHealthPosition.y - 58 - height * 2 - 10
        : gateHealthPosition.y - height - 5,
      4,
      window.innerHeight - height - 4,
    );
    const healthRatio = gateHealth / gateMaxHealth;
    const healthColor =
      healthRatio > 0.5 ? "#d78a56" : healthRatio > 0.2 ? "#e1a34f" : "#e05c52";
    thoughtContext.fillStyle = "rgba(12, 24, 24, 0.9)";
    thoughtContext.fillRect(left, top, width, height);
    thoughtContext.strokeStyle = "rgba(245, 244, 237, 0.9)";
    thoughtContext.lineWidth = 1;
    thoughtContext.strokeRect(left, top, width, height);
    thoughtContext.font = `600 ${Math.round(10 * scale)}px "Noto Sans TC", sans-serif`;
    thoughtContext.textAlign = "left";
    thoughtContext.fillStyle = "#f5f4ed";
    thoughtContext.fillText("城門", left + 7 * scale, top + 8 * scale);
    thoughtContext.textAlign = "right";
    thoughtContext.fillText(
      `${gateHealth} / ${gateMaxHealth}`,
      left + width - 7 * scale,
      top + 8 * scale,
    );
    thoughtContext.fillStyle = "rgba(255, 255, 255, 0.2)";
    thoughtContext.fillRect(left + 7 * scale, top + 17 * scale, width - 14 * scale, 7 * scale);
    thoughtContext.fillStyle = healthColor;
    thoughtContext.fillRect(
      left + 7 * scale,
      top + 17 * scale,
      (width - 14 * scale) * healthRatio,
      7 * scale,
    );
    placedBubbles.push({ left, top, right: left + width, bottom: top + height });
    thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
    thoughtContext.textAlign = "center";
  }
  if (castleHealthPosition) {
    const scale = godMapViewActive
      ? 1
      : THREE.MathUtils.clamp(24 / Math.max(castleDistance, 24), 0.72, 1);
    const width = 148 * scale;
    const height = 32 * scale;
    const left = THREE.MathUtils.clamp(
      castleHealthPosition.x - width / 2,
      4,
      window.innerWidth - width - 4,
    );
    const top = THREE.MathUtils.clamp(
      godMapViewActive
        ? castleHealthPosition.y - 58 - height - 5
        : castleHealthPosition.y - height - 5,
      4,
      window.innerHeight - height - 4,
    );
    const healthRatio = castleHealth / castleMaxHealth;
    const healthColor =
      healthRatio > 0.5 ? "#5fbf8f" : healthRatio > 0.2 ? "#e1a34f" : "#e05c52";
    thoughtContext.fillStyle = castleHitAnimationTimer > 0
      ? "rgba(76, 24, 24, 0.94)"
      : "rgba(12, 24, 24, 0.9)";
    thoughtContext.fillRect(left, top, width, height);
    thoughtContext.strokeStyle = "rgba(245, 244, 237, 0.9)";
    thoughtContext.lineWidth = 1;
    thoughtContext.strokeRect(left, top, width, height);
    thoughtContext.font = `600 ${Math.round(10 * scale)}px "Noto Sans TC", sans-serif`;
    thoughtContext.textAlign = "left";
    thoughtContext.fillStyle = "#f5f4ed";
    thoughtContext.fillText(
      `${getOutlyingFactionArmyLabel(castleOwner)} · 領主大廳`,
      left + 7 * scale,
      top + 8 * scale,
    );
    thoughtContext.textAlign = "right";
    thoughtContext.fillText(
      `${castleHealth} / ${castleMaxHealth}`,
      left + width - 7 * scale,
      top + 8 * scale,
    );
    thoughtContext.fillStyle = "rgba(255, 255, 255, 0.2)";
    thoughtContext.fillRect(left + 7 * scale, top + 17 * scale, width - 14 * scale, 7 * scale);
    thoughtContext.fillStyle = healthColor;
    thoughtContext.fillRect(
      left + 7 * scale,
      top + 17 * scale,
      (width - 14 * scale) * healthRatio,
      7 * scale,
    );
    placedBubbles.push({ left, top, right: left + width, bottom: top + height });
    thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
    thoughtContext.textAlign = "center";
  }
  for (const item of visibleOutlyingCastleBars) {
    const scale = godMapViewActive
      ? 1
      : THREE.MathUtils.clamp(24 / Math.max(item.distance, 24), 0.72, 1);
    const isGate = item.type === "gate";
    const width = (isGate ? 128 : 148) * scale;
    const height = 32 * scale;
    const left = THREE.MathUtils.clamp(
      item.x - width / 2,
      4,
      window.innerWidth - width - 4,
    );
    const top = THREE.MathUtils.clamp(
      godMapViewActive
        ? item.y - 58 - (isGate ? height * 2 + 10 : height + 5)
        : item.y - height - (isGate ? 5 : 42),
      4,
      window.innerHeight - height - 4,
    );
    const healthRatio = item.health / item.maxHealth;
    const healthColor = isGate
      ? healthRatio > 0.5
        ? "#d78a56"
        : healthRatio > 0.2
          ? "#e1a34f"
          : "#e05c52"
      : healthRatio > 0.5
        ? "#5fbf8f"
        : healthRatio > 0.2
          ? "#e1a34f"
          : "#e05c52";
    thoughtContext.fillStyle = "rgba(12, 24, 24, 0.9)";
    thoughtContext.fillRect(left, top, width, height);
    thoughtContext.strokeStyle = "rgba(245, 244, 237, 0.9)";
    thoughtContext.lineWidth = 1;
    thoughtContext.strokeRect(left, top, width, height);
    thoughtContext.font = `600 ${Math.round(10 * scale)}px "Noto Sans TC", sans-serif`;
    thoughtContext.textAlign = "left";
    thoughtContext.fillStyle = "#f5f4ed";
    thoughtContext.fillText(
      isGate
        ? `${item.castle.name} · 城門`
        : `${item.castle.factionName} · 領主大廳`,
      left + 7 * scale,
      top + 8 * scale,
    );
    thoughtContext.textAlign = "right";
    thoughtContext.fillText(
      `${item.health} / ${item.maxHealth}`,
      left + width - 7 * scale,
      top + 8 * scale,
    );
    thoughtContext.fillStyle = "rgba(255, 255, 255, 0.2)";
    thoughtContext.fillRect(
      left + 7 * scale,
      top + 17 * scale,
      width - 14 * scale,
      7 * scale,
    );
    thoughtContext.fillStyle = healthColor;
    thoughtContext.fillRect(
      left + 7 * scale,
      top + 17 * scale,
      (width - 14 * scale) * healthRatio,
      7 * scale,
    );
    placedBubbles.push({ left, top, right: left + width, bottom: top + height });
    thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
    thoughtContext.textAlign = "center";
  }
  if (!thirdPersonView && !godMapViewActive && crosshairNPCIndex >= 0) {
    const focusedNPC = npcCrowd[crosshairNPCIndex];
    if (focusedNPC?.alive && focusedNPC.renderActive) {
      const unitText = `${getNPCFactionLabel(focusedNPC)} · ${getNPCDisplayUnit(focusedNPC)}`;
      const professionText = getNPCDisplayProfession(focusedNPC);
      thoughtContext.font = '600 13px "Noto Sans TC", sans-serif';
      const width = Math.min(
        220,
        Math.max(
          thoughtContext.measureText(unitText).width,
          thoughtContext.measureText(professionText).width,
        ) + 24,
      );
      const height = 46;
      const left = window.innerWidth / 2 - width / 2;
      const top = window.innerHeight - 92;
      thoughtContext.fillStyle = "rgba(12, 24, 24, 0.9)";
      thoughtContext.fillRect(left, top, width, height);
      thoughtContext.strokeStyle = "rgba(245, 244, 237, 0.82)";
      thoughtContext.lineWidth = 1;
      thoughtContext.strokeRect(left, top, width, height);
      thoughtContext.fillStyle = "#f5f4ed";
      thoughtContext.textAlign = "center";
      thoughtContext.fillText(unitText, window.innerWidth / 2, top + 15, width - 16);
      thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
      thoughtContext.fillStyle = "rgba(222, 228, 218, 0.88)";
      thoughtContext.fillText(professionText, window.innerWidth / 2, top + 33, width - 16);
      placedBubbles.push({ left, top, right: left + width, bottom: top + height });
      thoughtContext.font = '500 12px "Noto Sans TC", sans-serif';
    }
  }
  for (let index = 0; index < visibleHealthBars.length; index += 1) {
    const item = visibleHealthBars[index];
    const width = 44;
    const height = 7;
    const left = THREE.MathUtils.clamp(item.x - width / 2, 4, window.innerWidth - width - 4);
    let top = null;
    for (let candidateIndex = 0; candidateIndex < 3; candidateIndex += 1) {
      const candidateTop =
        candidateIndex === 0
          ? item.y - height / 2
          : candidateIndex === 1
            ? item.y - height - 4
            : item.y - height - 12;
      const boundedTop = THREE.MathUtils.clamp(
        candidateTop,
        4,
        window.innerHeight - height - 4,
      );
      let overlaps = false;
      for (let placedIndex = 0; placedIndex < placedBubbles.length; placedIndex += 1) {
        const placed = placedBubbles[placedIndex];
        if (
          left < placed.right + 3 &&
          left + width > placed.left - 3 &&
          boundedTop < placed.bottom + 3 &&
          boundedTop + height > placed.top - 3
        ) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        top = boundedTop;
        break;
      }
    }
    if (top === null) {
      top = THREE.MathUtils.clamp(
        item.y - height / 2,
        4,
        window.innerHeight - height - 4,
      );
    }

    thoughtContext.fillStyle = "rgba(12, 24, 24, 0.9)";
    thoughtContext.fillRect(left, top, width, height);
    thoughtContext.fillStyle =
      item.healthRatio > 0.6 ? "#69cf83" : item.healthRatio > 0.3 ? "#f0c45a" : "#f06b62";
    thoughtContext.fillRect(left + 1, top + 1, (width - 2) * item.healthRatio, height - 2);
    thoughtContext.strokeStyle = "rgba(245, 244, 237, 0.9)";
    thoughtContext.lineWidth = 1;
    thoughtContext.strokeRect(left, top, width, height);
    item.left = left;
    item.top = top;
    item.right = left + width;
    item.bottom = top + height;
    placedBubbles.push(item);
  }

  for (let index = 0; index < visibleThoughts.length && index < 5; index += 1) {
    const item = visibleThoughts[index];
    const width = Math.min(150, thoughtContext.measureText(item.thought).width + 20);
    const height = 28;
    const baseTop = item.y - 42;
    const candidates = [
      [item.x - width / 2, baseTop],
      [item.x - width / 2, baseTop - height - 8],
      [item.x - width - 14, baseTop],
      [item.x + 14, baseTop],
      [item.x - width / 2, baseTop + height + 8],
    ];
    let position = null;
    for (const [candidateLeft, candidateTop] of candidates) {
      const left = THREE.MathUtils.clamp(candidateLeft, 6, window.innerWidth - width - 6);
      const top = THREE.MathUtils.clamp(candidateTop, 6, window.innerHeight - height - 12);
      const overlaps = placedBubbles.some((bubble) =>
        left < bubble.right + 6 &&
        left + width > bubble.left - 6 &&
        top < bubble.bottom + 6 &&
        top + height > bubble.top - 6,
      );
      if (!overlaps) {
        position = { left, top, width, height };
        break;
      }
    }
    if (!position) continue;

    const { left, top } = position;
    const radius = 6;

    thoughtContext.beginPath();
    thoughtContext.moveTo(left + radius, top);
    thoughtContext.lineTo(left + width - radius, top);
    thoughtContext.quadraticCurveTo(left + width, top, left + width, top + radius);
    thoughtContext.lineTo(left + width, top + height - radius);
    thoughtContext.quadraticCurveTo(left + width, top + height, left + width - radius, top + height);
    thoughtContext.lineTo(left + radius, top + height);
    thoughtContext.quadraticCurveTo(left, top + height, left, top + height - radius);
    thoughtContext.lineTo(left, top + radius);
    thoughtContext.quadraticCurveTo(left, top, left + radius, top);
    thoughtContext.closePath();
    thoughtContext.fillStyle = "rgba(12, 24, 24, 0.88)";
    thoughtContext.fill();
    thoughtContext.strokeStyle = "rgba(167, 232, 202, 0.86)";
    thoughtContext.lineWidth = 1;
    thoughtContext.stroke();
    thoughtContext.fillStyle = "#f5f4ed";
    thoughtContext.fillText(item.thought, left + width / 2, top + height / 2, width - 12);
    markNPCThoughtDisplayed(item.npc, elapsed);
    placedBubbles.push({ left, top, right: left + width, bottom: top + height });
  }
}

function drawArtisanLocator() {
  if (!thirdPersonTestMode) return;
  for (const artisan of artisanNPCs) {
    if (!artisan?.alive) continue;
    const distance = Math.hypot(
      artisan.x - camera.position.x,
      artisan.z - camera.position.z,
    );
    thoughtWorldPosition
      .set(artisan.x, artisan.groundY + 2.55 * artisan.scale, artisan.z)
      .project(camera);
    const inFront = thoughtWorldPosition.z >= -1 && thoughtWorldPosition.z <= 1;
    const rawX = (thoughtWorldPosition.x * 0.5 + 0.5) * window.innerWidth;
    const rawY = (-thoughtWorldPosition.y * 0.5 + 0.5) * window.innerHeight;
    const onScreen =
      inFront &&
      rawX >= 46 &&
      rawX <= window.innerWidth - 46 &&
      rawY >= 58 &&
      rawY <= window.innerHeight - 92;
    if (
      !onScreen ||
      isRangedLineBlocked(
        camera.position.x,
        camera.position.y,
        camera.position.z,
        artisan.x,
        artisan.groundY + 1.25 * artisan.scale,
        artisan.z,
      )
    ) {
      continue;
    }

    thoughtContext.save();
    thoughtContext.translate(rawX, rawY);

    thoughtContext.fillStyle = "rgba(17, 27, 27, 0.92)";
    thoughtContext.strokeStyle = "#f0c765";
    thoughtContext.lineWidth = 2;
    thoughtContext.beginPath();
    thoughtContext.arc(0, 0, 17, 0, Math.PI * 2);
    thoughtContext.fill();
    thoughtContext.stroke();
    thoughtContext.strokeStyle = "#f0c765";
    thoughtContext.lineWidth = 4;
    thoughtContext.beginPath();
    thoughtContext.moveTo(-6, 7);
    thoughtContext.lineTo(6, -7);
    thoughtContext.stroke();
    thoughtContext.fillStyle = "#f0c765";
    thoughtContext.fillRect(0, -11, 12, 6);
    thoughtContext.font = '700 11px "Noto Sans TC", sans-serif';
    thoughtContext.textAlign = "center";
    thoughtContext.textBaseline = "middle";
    thoughtContext.fillStyle = "#fff4cf";
    thoughtContext.shadowColor = "rgba(0, 0, 0, 0.8)";
    thoughtContext.shadowBlur = 5;
    thoughtContext.fillText(`工匠 · ${Math.round(distance)}m`, 0, 28);
    thoughtContext.restore();
  }
}

function showToast(message) {
  toastController.show(message);
}

function updateGate(delta) {
  gateHitAnimationTimer = Math.max(0, gateHitAnimationTimer - delta);
  castleHitAnimationTimer = Math.max(0, castleHitAnimationTimer - delta);
  if (
    castleDefenseAlert &&
    !npcCrowd.some(
      (combatant) =>
        combatant.alive &&
        isCastleAttacker(combatant) &&
        combatant.enteredCity,
    )
  ) {
    castleDefenseAlert = false;
    for (const defender of npcCrowd) {
      if (
        !defender.alive ||
        !isCastleDefender(defender) ||
        defender.aiState !== "defend-castle"
      ) continue;
      defender.aiState = defender.groundY >= wallTopY - 0.1
        ? "wall-patrol"
        : "solo-patrol";
      defender.targetIndex = -1;
      defender.aiDecisionTimer = 0;
    }
  }
  gateAttackAlertTimer = Math.max(0, gateAttackAlertTimer - delta);
  const gateRockDefenseActive =
    !gateDestroyed &&
    gateTargetOpenAmount <= 0.5 &&
    gateAttackerCache.length > 0;
  if (gateAttackAlertTimer > 0 && gateRockDefenseActive) {
    getGateRockDefenders();
  } else if (gateRockDefenderIndices.length > 0) {
    for (const index of gateRockDefenderIndices) {
      releaseGateRockDefender(npcCrowd[index]);
    }
    gateRockDefenderIndices.length = 0;
  }
  gateOpenAmount = THREE.MathUtils.damp(
    gateOpenAmount,
    gateTargetOpenAmount,
    gateAnimationDamping,
    delta,
  );
  if (gateDestroyed && gateCollapseProgress < 1) {
    gateCollapseProgress = Math.min(1, gateCollapseProgress + delta / 1.35);
  }
  const hitProgress = gateHitAnimationTimer / gateHitAnimationDuration;
  const hitPulse =
    hitProgress > 0
      ? Math.sin((1 - hitProgress) * Math.PI * 5) * hitProgress
      : 0;
  for (const door of gateDoors) {
    if (!gateDestroyed) {
      const isHitLeaf = gateHitSide === door.userData.side;
      door.visible = true;
      door.rotation.y =
        -door.userData.side * gateOpenAmount * Math.PI / 2 +
        (isHitLeaf ? door.userData.side * hitPulse * 0.055 : -hitPulse * 0.012);
      door.rotation.z = isHitLeaf ? hitPulse * 0.018 : hitPulse * 0.004;
      door.position.x =
        door.userData.baseX + (isHitLeaf ? hitPulse * 0.035 : 0);
      door.position.y = Math.abs(hitPulse) * 0.025;
      door.position.z =
        door.userData.baseZ + hitPulse * 0.08;
    } else if (gateCollapseProgress < 0.82) {
      door.visible = true;
      const collapse = THREE.MathUtils.smoothstep(gateCollapseProgress / 0.82, 0, 1);
      door.rotation.z = door.userData.side * collapse * Math.PI * 0.78;
      door.position.y = -collapse * 5.2 * gateUnit;
      door.position.x =
        door.userData.baseX + door.userData.side * collapse * 1.4 * gateUnit;
      door.position.z = door.userData.baseZ;
    } else {
      door.visible = false;
    }
  }
  gateDebris.visible = gateDestroyed && gateCollapseProgress >= 0.42;
  if (gateDebris.visible) {
    for (const fragment of gateDebris.children) {
      const data = fragment.userData;
      if (!data.collapseAge) data.collapseAge = 0;
      data.collapseAge += delta;
      data.velocity.y -= 12.5 * delta;
      fragment.position.x = data.origin.x;
      fragment.position.z = data.origin.z;
      fragment.position.y += data.velocity.y * delta;
      fragment.rotation.x += data.spin.x * delta;
      fragment.rotation.y += data.spin.y * delta;
      fragment.rotation.z += data.spin.z * delta;
      if (fragment.position.y < 0.08) {
        fragment.position.y = 0.08;
        if (data.velocity.y < 0) data.velocity.y *= -0.22;
        const groundDrag = Math.exp(-0.48 * delta);
        data.velocity.x *= groundDrag;
        data.velocity.z *= groundDrag;
        data.spin.x *= groundDrag;
        data.spin.y *= groundDrag;
        data.spin.z *= groundDrag;
      }
    }
  }

  const distanceToGate = Math.hypot(player.position.x, player.position.z + wallEdge);
  updateOutlyingCastleGates(delta);
  updateInteractionPrompt(distanceToGate);
}

function updateOutlyingCastleGates(delta) {
  updateOutlyingGateRockAssignments();
  for (const castle of outlyingCastles) {
    if (!castle.gateDestroyed) {
      const attackerNearby = castle.hostileNearby;
      if (attackerNearby) {
        castle.gateThreatClosed = true;
        if (castle.gateTargetOpenAmount > 0.5) {
          castle.gateTargetOpenAmount = 0;
          for (const npc of npcCrowd) npc.rangedLineOfSightCache?.clear();
        }
      } else if (!attackerNearby && castle.gateThreatClosed) {
        castle.gateTargetOpenAmount = 1;
        castle.gateThreatClosed = false;
        for (const npc of npcCrowd) npc.rangedLineOfSightCache?.clear();
      }
    }
    updateOutlyingCastleGate(castle, delta, gateAnimationDamping);
  }
}

function updateInteractionPrompt(distanceToGate = Math.hypot(
  player.position.x,
  player.position.z + wallEdge,
)) {
  const canUseGate = gameStarted &&
    isPlayerWithinCentralGateInteractionRange(distanceToGate) &&
    !gateDestroyed;
  const nearbyOutlyingGate = gameStarted
    ? getNearbyOutlyingCastleGate()
    : null;
  const ladderAccess = gameStarted && !towerLadderClimb
    ? findNearbyTowerLadder()
    : null;
  const nearbyLordChest = gameStarted && isPlayerNearLordChest();
  const focusedNPC = npcCrowd[crosshairNPCIndex];
  const canInteractWithNPC = focusedNPC && (
    focusedNPC.profession === "recruiter"
      ? canRecruitFromOfficer(focusedNPC)
      : thirdPersonTestMode || !isNPCEnemyOfCastle(focusedNPC)
  );
  gatePrompt.hidden =
    !gameStarted ||
    (!towerLadderClimb &&
      !canUseGate &&
      !nearbyOutlyingGate &&
      !ladderAccess &&
      !nearbyLordChest &&
      !castleBannerFocused &&
      !canInteractWithNPC);
  gatePromptLabel.textContent = towerLadderClimb
    ? "W／↑ 上梯　S／↓ 下梯"
    : ladderAccess
      ? ladderAccess.direction === "up" ? "攀爬梯子" : "沿梯子下降"
      : nearbyLordChest
        ? playerEquipment.weaponsAcquired ? "領主寶箱（已領取）" : "領取劍與弩"
      : canUseGate
        ? gateTargetOpenAmount > 0.5 ? "關閉城門" : "開啟城門"
        : nearbyOutlyingGate
          ? nearbyOutlyingGate.gateTargetOpenAmount > 0.5
            ? `關閉${nearbyOutlyingGate.name}城門`
            : `開啟${nearbyOutlyingGate.name}城門`
        : castleBannerFocused
          ? "更換領主旗幟"
          : focusedNPC?.profession === "recruiter"
            ? recruitmentPromptText
            : "了解他的想法";
}

function isPlayerWithinCentralGateInteractionRange(distance = Math.hypot(
  player.position.x,
  player.position.z + wallEdge,
)) {
  return distance <= centralGateInteractionRange &&
    Math.abs(
      player.position.y - getTerrainHeight(player.position.x, player.position.z),
    ) <= centralGateInteractionGroundTolerance;
}

function isPlayerNearLordChest() {
  const x = player.position.x;
  const z = player.position.z;
  return (
    Math.abs(x - lordChest.root.position.x) <= 2.1 &&
    Math.abs(z - lordChest.root.position.z) <= 2.1 &&
    Math.abs(player.position.y - lordChest.root.position.y) <= 1.5 &&
    Math.abs(x - castleCenter.x) < castleWidth / 2 - castleSideWallThickness &&
    z > castleNorthZ + castleWallThickness / 2 &&
    z < castleSouthZ - castleWallThickness / 2
  );
}

function interactWithLordChest() {
  if (!isPlayerNearLordChest()) return false;
  if (takePlayerWeapons(playerEquipment)) {
    lordChest.open();
    showToast("已從領主寶箱取得劍與弩；按 1 或 2 裝備。");
  } else {
    showToast("已領取寶箱內的劍與弩。");
  }
  return true;
}

function toggleGate() {
  if (gateDestroyed) {
    showToast("城門已被摧毀，無法操作。");
    return;
  }
  if (!isPlayerWithinCentralGateInteractionRange()) {
    showToast("靠近城門後按 E 才能操作。");
    return;
  }

  if (gateTargetOpenAmount > 0.5) {
    gateTargetOpenAmount = 0;
    if (refugeGateOpeningServed) refugeGateManualClosure = true;
    if (gateOpeningPending) cancelPendingGateOpening();
  } else {
    gateTargetOpenAmount = 1;
    refugeGateManualClosure = false;
  }
  showToast(gateTargetOpenAmount > 0.5 ? "正在開啟城門。" : "正在關閉城門。");
}

function getNearbyOutlyingCastleGate(maximumDistance = 7) {
  return outlyingCastles.find((castle) =>
    !castle.gateDestroyed &&
    getOutlyingCastleGateDistance(
      castle,
      player.position.x,
      player.position.z,
    ) <= maximumDistance
  ) ?? null;
}

function toggleOutlyingCastleGate(castle) {
  if (!castle || castle.gateDestroyed) return false;
  castle.gateTargetOpenAmount =
    castle.gateTargetOpenAmount > 0.5 ? 0 : 1;
  castle.gateThreatClosed = false;
  for (const npc of npcCrowd) npc.rangedLineOfSightCache?.clear();
  showToast(
    castle.gateTargetOpenAmount > 0.5
      ? `${castle.name}城門正在開啟。`
      : `${castle.name}城門正在關閉。`,
  );
  return true;
}

function findNearbyTowerLadder() {
  const maximumDistance = 1.8;
  for (const ladder of towerLadders) {
    const distanceToBase = Math.hypot(
      player.position.x - ladder.baseX,
      player.position.z - ladder.baseZ,
    );
    if (
      distanceToBase <= maximumDistance &&
      Math.abs(player.position.y - wallTopY) <= 0.8
    ) {
      return { ladder, direction: "up" };
    }

    const distanceToTop = Math.hypot(
      player.position.x - ladder.topX,
      player.position.z - ladder.topZ,
    );
    if (
      distanceToTop <= maximumDistance &&
      Math.abs(player.position.y - towerTopY) <= 0.8
    ) {
      return { ladder, direction: "down" };
    }
  }
  return null;
}

function startTowerLadderClimb(expectedDirection = null) {
  if (towerLadderClimb || towerLadderAutoCooldown > 0) return false;
  const access = findNearbyTowerLadder();
  if (!access) return false;
  if (expectedDirection && access.direction !== expectedDirection) return false;
  const baseX = access.ladder.baseX;
  const baseZ = access.ladder.baseZ;
  const topX = access.ladder.topX;
  const topZ = access.ladder.topZ;
  towerLadderClimb = {
    baseX,
    baseZ,
    topX,
    topZ,
  };
  jumpVelocity = 0;
  towerLadderAutoCooldown = 0.65;
  showToast("W／↑ 向上攀爬，S／↓ 向下攀爬。");
  return true;
}

function updateTowerLadderClimb(delta) {
  towerLadderAutoCooldown = Math.max(0, towerLadderAutoCooldown - delta);
  if (!towerLadderClimb) return;

  const climbUp = keys.has("KeyW") || keys.has("ArrowUp");
  const climbDown = keys.has("KeyS") || keys.has("ArrowDown");
  const climbDirection = Number(climbUp) - Number(climbDown);
  const climbSpeed = 2.6;
  const nextY = THREE.MathUtils.clamp(
    player.position.y + climbDirection * climbSpeed * delta,
    wallTopY,
    towerTopY,
  );
  const progress = THREE.MathUtils.clamp(
    (nextY - wallTopY) / (towerTopY - wallTopY),
    0,
    1,
  );
  player.position.set(
    THREE.MathUtils.lerp(towerLadderClimb.baseX, towerLadderClimb.topX, progress),
    nextY,
    THREE.MathUtils.lerp(towerLadderClimb.baseZ, towerLadderClimb.topZ, progress),
  );

  const reachedTop = progress >= 1 && climbDirection > 0;
  const reachedBase = progress <= 0 && climbDirection < 0;
  if (reachedTop || reachedBase) {
    player.position.y = reachedTop ? towerTopY : wallTopY;
    towerLadderClimb = null;
    towerLadderAutoCooldown = 0.65;
  }
}

const npcCrosshairDirection = new THREE.Vector3();

function findNPCAtCrosshair() {
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(npcCrosshairDirection);
  const viewDirection = npcCrosshairDirection;
  const maximumDistance = 5;
  let bestNPC = null;
  let bestScore = Infinity;

  for (const npc of npcCrowd) {
    if (!npc.alive || !npc.renderActive) continue;
    const seatedRecruiter = isRecruitmentOfficerSeated(npc);
    const aimX = seatedRecruiter ? npc.recruitmentStation.chairX : npc.x;
    const aimY = npc.groundY + (seatedRecruiter ? 0.24 : 0) + 1.15 * npc.scale;
    const aimZ = seatedRecruiter ? npc.recruitmentStation.seatZ : npc.z;
    const targetX = aimX - camera.position.x;
    const targetY = aimY - camera.position.y;
    const targetZ = aimZ - camera.position.z;
    const forwardDistance =
      targetX * viewDirection.x +
      targetY * viewDirection.y +
      targetZ * viewDirection.z;
    if (forwardDistance <= 0 || forwardDistance > maximumDistance) continue;
    const lateralDistance = Math.hypot(
      targetX - viewDirection.x * forwardDistance,
      targetY - viewDirection.y * forwardDistance,
      targetZ - viewDirection.z * forwardDistance,
    );
    if (lateralDistance > Math.max(1.1, forwardDistance * 0.11)) continue;
    if (
      isRangedLineBlocked(
        camera.position.x,
        camera.position.y,
        camera.position.z,
        aimX,
        aimY,
        aimZ,
        npc.profession === "recruiter" ? "central-recruitment-station" : null,
      )
    ) continue;
    const score = lateralDistance + forwardDistance * 0.02;
    if (score < bestScore) {
      bestScore = score;
      bestNPC = npc;
    }
  }
  return bestNPC;
}

function getNPCDisplayProfession(npc) {
  if (npc.profession === "recruiter") return "徵兵處";
  if (npc.profession === "artisan") return "工匠";
  if (npc.profession === "chef") return "廚師";
  if (npc.role === "civilian") return npc.gender === "female" ? "女平民" : "男平民";
  if (npc.homeCastleId) return npc.armyFactionLabel ??
    getNPCFactionArmyLabel(getNPCFaction(npc));
  if (npc.occupationGarrison) {
    return getNPCFaction(npc) === "lord" ? "收復守軍" : "強盜佔領軍";
  }
  if (npc.faction || npc.role === "soldier" || npc.role === "bandit") {
    return npc.armyFactionLabel ??
      getNPCFactionArmyLabel(getNPCFaction(npc));
  }
  return "強盜";
}

function getNPCDisplayUnit(npc) {
  if (npc.profession === "recruiter") return "招募官";
  const armorNames = ["皮甲", "鎖甲", "板甲"];
  const armorName = armorNames[npc.soldierType] ?? "無甲";
  if (npc.weaponType === 0) return `${armorName}劍兵`;
  if (npc.weaponType === 1) return `${armorName}槍兵`;
  if (npc.weaponType === 2) return `${armorName}弩兵`;
  if (npc.weaponType === 3) return `${armorName}弓兵`;
  return npc.profession === "artisan" ? "工匠" :
    npc.profession === "chef" ? "廚師" : "市民";
}

function getNPCFactionLabel(npc) {
  if (npc.homeCastleId) return npc.armyFactionLabel ??
    getNPCFactionArmyLabel(getNPCFaction(npc));
  if (npc.occupationGarrison) {
    return getNPCFaction(npc) === "lord" ? "收復駐軍" : "強盜佔領軍";
  }
  if (npc.faction || npc.role === "soldier" || npc.role === "bandit") {
    return npc.armyFactionLabel ??
      getNPCFactionName(getNPCFaction(npc));
  }
  return "城民";
}

function isCastleBannerAtCrosshair() {
  if (!gameStarted || thirdPersonView || godMapViewActive || bannerPickerOpen || recruitmentPickerOpen) return false;
  camera.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  raycaster.far = 18;
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  return raycaster.intersectObject(castleBanner, false).length > 0;
}

function openCastleBannerPicker() {
  bannerPickerOpen = true;
  keys.clear();
  castleBannerFocused = false;
  bannerPicker.hidden = false;
  document.body.classList.add("banner-picker-open");
  suppressPointerUnlockPause = true;
  if (document.pointerLockElement === renderer.domElement) {
    document.exitPointerLock();
  }
  window.clearTimeout(suppressPointerUnlockPauseTimer);
  suppressPointerUnlockPauseTimer = window.setTimeout(() => {
    suppressPointerUnlockPause = false;
  }, 350);
  bannerPatternGrid.querySelector(".selected")?.focus();
}

function closeCastleBannerPicker() {
  const wasOpen = bannerPickerOpen;
  bannerPickerOpen = false;
  bannerPicker.hidden = true;
  document.body.classList.remove("banner-picker-open");
  keys.clear();
  if (!wasOpen) return;
  suppressPointerUnlockPause = true;
  if (
    gameStarted &&
    document.pointerLockElement !== renderer.domElement &&
    typeof renderer.domElement.requestPointerLock === "function"
  ) {
    renderer.domElement.requestPointerLock()?.catch?.(handlePointerLockFailure);
  }
  window.clearTimeout(suppressPointerUnlockPauseTimer);
  suppressPointerUnlockPauseTimer = window.setTimeout(() => {
    suppressPointerUnlockPause = false;
  }, 350);
}

function openRecruitmentPicker() {
  if (!gameStarted) return;
  if (!canRecruitFromOfficer(recruitmentOfficer)) {
    showToast("招募官不在招募椅上，暫時無法徵兵。");
    return;
  }
  updatePlayerRecruitment(performance.now());
  recruitmentPickerOpen = true;
  keys.clear();
  recruitmentMenu.open(
    playerRecruitment.available,
    countLivingPlayerRecruits(npcCrowd),
  );
  document.body.classList.add("recruitment-picker-open");
  suppressPointerUnlockPause = true;
  if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
}

function closeRecruitmentPicker() {
  if (!recruitmentPickerOpen) return;
  recruitmentPickerOpen = false;
  recruitmentMenu.close();
  document.body.classList.remove("recruitment-picker-open");
  keys.clear();
  suppressPointerUnlockPause = true;
  if (
    gameStarted &&
    document.pointerLockElement !== renderer.domElement &&
    typeof renderer.domElement.requestPointerLock === "function"
  ) {
    renderer.domElement.requestPointerLock()?.catch?.(handlePointerLockFailure);
  }
  window.clearTimeout(suppressPointerUnlockPauseTimer);
  suppressPointerUnlockPauseTimer = window.setTimeout(() => {
    suppressPointerUnlockPause = false;
  }, 350);
}

function recruitPlayerSoldier(weaponType) {
  if (!recruitmentPickerOpen || !gameStarted) return;
  if (!Number.isInteger(weaponType) || weaponType < 0 || weaponType > 3) {
    recruitmentMenu.showError("無法辨識選擇的兵種。");
    return;
  }
  if (!canRecruitFromOfficer(recruitmentOfficer)) {
    recruitmentMenu.showError("招募官不在招募椅上，暫時無法徵兵。");
    return;
  }
  updatePlayerRecruitment(performance.now());
  const living = countLivingPlayerRecruits(npcCrowd);
  if (playerRecruitment.available <= 0 || living >= MAX_PLAYER_RECRUITS) {
    recruitmentMenu.render(playerRecruitment.available, living);
    recruitmentMenu.showError(
      living >= MAX_PLAYER_RECRUITS ? "隨行士兵已達上限。" : "目前沒有可徵召的人員。",
    );
    return;
  }
  let spawn = null;
  for (let radius = 3; radius <= 7 && !spawn; radius += 2) {
    for (let index = 0; index < 12; index += 1) {
      const angle = index * Math.PI / 6;
      const x = player.position.x + Math.cos(angle) * radius;
      const z = player.position.z + Math.sin(angle) * radius;
      const groundY = getSurfaceHeight(x, z);
      if (
        Math.abs(groundY - player.position.y) <= terrainDefaults.maxStepHeight &&
        isNPCSpawnPositionWalkable(x, z, groundY)
      ) {
        spawn = { x, z };
        break;
      }
    }
  }
  if (!spawn) {
    recruitmentMenu.showError("附近沒有安全的集結位置，請移至空曠處再試。");
    return;
  }
  const npc = spawnFactionNPC("soldier", spawn.x, spawn.z, {
    faction: "lord",
    defender: true,
    playerRecruited: true,
    weaponType,
    aiState: "follow-player",
  });
  if (!npc) {
    recruitmentMenu.showError("無法生成士兵，請稍後再試。");
    return;
  }
  playerRecruitment.available -= 1;
  recruitmentPromptText = `徵兵　(可徵兵數${playerRecruitment.available})`;
  rebuildNPCCollisionGrid();
  refreshCombatantCaches();
  recruitmentMenu.render(playerRecruitment.available, living + 1);
}

function interactWithCrosshairNPC() {
  const focusedNPC = findNPCAtCrosshair();
  crosshairNPCIndex = focusedNPC?.index ?? -1;
  const npc = focusedNPC;
  if (!npc || !npc.alive) return;
  if (npc.profession === "recruiter") {
    openRecruitmentPicker();
    return;
  }
  if (!thirdPersonTestMode && isNPCEnemyOfCastle(npc)) {
    showToast("測試模式中才能了解敵人的想法。");
    return;
  }
  if (!canQueueNPCThought(npc, elapsed)) {
    if (npc.thoughtDisplayed && npc.thoughtTimer > 0) {
      npc.interactionThoughtTimer = npc.thoughtTimer;
    } else {
      showToast("請稍候再了解這位 NPC 的想法。");
    }
    npc.healthBarTimer = Math.max(npc.healthBarTimer, 0.75);
    return;
  }
  const thought =
    Number.isInteger(npc.banditCampId) && npc.banditCampMode === "camp"
      ? chooseBanditCampThought(npc)
      : npc.thoughtTimer > 0 && npc.thought.trim()
      ? npc.thought
      : chooseNPCThought(npc);
  queueNPCThought(npc, thought, 5, elapsed);
  npc.interactionThoughtTimer = 5;
  npc.healthBarTimer = Math.max(npc.healthBarTimer, 0.75);
}

function findPlayerAttackTarget() {
  camera.updateMatrixWorld(true);
  const direction = new THREE.Vector3();
  camera.getWorldDirection(direction);
  let target = null;
  let bestScore = Infinity;
  for (const npc of npcCrowd) {
    if (
      !canPlayerAttackNPC(npc, getNPCFaction(npc)) ||
      Math.abs(npc.groundY - player.position.y) > 1.2
    ) continue;
    const dx = npc.x - player.position.x;
    const dy = npc.groundY + 1.05 - (player.position.y + 1.2);
    const dz = npc.z - player.position.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > 2.25 || distance < 0.01) continue;
    const forward =
      dx * direction.x + dy * direction.y + dz * direction.z;
    if (forward <= 0) continue;
    const score =
      Math.hypot(
        dx - direction.x * forward,
        dy - direction.y * forward,
        dz - direction.z * forward,
      ) + distance * 0.08;
    if (score < bestScore && score <= 1.15) {
      bestScore = score;
      target = npc;
    }
  }
  return target;
}

function attackWithPlayerSword() {
  if (
    !playerSwordEquipped ||
    isPlayerGuarding() ||
    playerSwordTransitionTimer > 0 ||
    playerAttackCooldown > 0 ||
    !gameStarted
  ) return;
  playerAttackTimer = 0.42;
  playerAttackCooldown = 0.65;
  playWeaponSound(0, "swing", player.position);
  const target = findPlayerAttackTarget();
  if (!target) {
    camera.updateMatrixWorld(true);
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const central = {
      faction: castleOwner,
      gateDestroyed,
      gateHealth,
      gateOpenAmount,
      gateGroundY: getTerrainHeight(0, gateFaceZ),
      gateTopY: gateDoorTopY,
      gateHalfWidth: gateLeafWidth,
      gateZ: gateFaceZ + gateDoorInset,
      gateHalfDepth: gateDoorDepth / 2,
      hallGroundY: getTerrainHeight(castleCenter.x, castleCenter.z),
      hallTopY: castleWallHeight,
      hallX: castleCenter.x,
      hallZ: castleCenter.z,
      hallHalfWidth: castleWidth / 2,
      hallHalfDepth: castleDepth / 2,
    };
    if (!findPlayerSiegeSwordHit(
      player.position, direction.x, direction.z, central, outlyingCastles, playerSiegeSwordHit,
    )) return;
    const hit = playerSiegeSwordHit;
    const castle = hit.targetCastleId === "central"
      ? null
      : outlyingCastlesById.get(hit.targetCastleId);
    if (hit.targetCastleId === "central") {
      if (hit.targetType === "gate") queueCentralGateDamage(18, player.position.x);
      else damageCastle(18, playerCombatant);
    } else if (hit.targetType === "gate") {
      queueOutlyingGateDamage(castle, 18, player.position.x);
    } else {
      damageOutlyingCastle(castle, playerCombatant, 18);
    }
    playerRecruitSiegeOrder = {
      revision: ++playerRecruitSiegeRevision,
      targetCastleId: hit.targetCastleId,
      targetType: hit.targetType,
      x: hit.x,
      z: hit.z,
      bounds: hit.bounds,
    };
    npcOffscreenSyncElapsed = 0.49;
    const hitPosition = { x: hit.x, y: player.position.y, z: hit.z };
    window.setTimeout(
      () => playWeaponSound(0, "hit", hitPosition),
      145,
    );
    if (getActivePlayerRecruitSiegeOrder()) {
      const durability = hit.targetType === "gate" && castle
        ? `剩餘耐久 ${Math.max(0, castle.gateHealth - getGateHitDamage(18))}。`
        : "";
      showToast(`${durability}隨行士兵將協助攻擊${hit.targetType === "gate" ? "城門" : "領主大廳"}。`);
    }
    return;
  }
  const playerHitPosition = {
    x: player.position.x,
    y: player.position.y,
    z: player.position.z,
  };
  window.setTimeout(() => playWeaponSound(0, "hit", playerHitPosition), 145);
  if (
    canAttackPlayer(target, getNPCFaction(target), playerCombatant) &&
    !target.playerCombatResumeAiState
  ) {
    target.playerCombatResumeAiState = target.aiState;
    target.playerCombatResumeGoalX = target.goalX;
    target.playerCombatResumeGoalZ = target.goalZ;
  }
  resolveCombatHit(
    playerCombatant,
    target,
    18,
  );
  showToast(target.alive ? "劍刃擊中敵人。" : "已擊倒敵人。");
}

function firePlayerCrossbow() {
  if (
    !playerEquipment.crossbow ||
    isPlayerGuarding() ||
    playerSwordTransitionTimer > 0 ||
    playerAttackCooldown > 0 ||
    !gameStarted ||
    !overlay.classList.contains("hidden")
  ) return;
  const projectile = arrowProjectileSlots.find((slot) => !slot.active);
  if (!projectile) {
    showToast("目前箭矢過多，請稍後再射擊。");
    return;
  }
  camera.updateMatrixWorld(true);
  camera.getWorldDirection(playerBoltDirection);
  playerBoltAim.copy(camera.position).addScaledVector(playerBoltDirection, 50);
  projectile.x = player.position.x + playerBoltDirection.x * 0.48;
  projectile.y = player.position.y + 1.35;
  projectile.z = player.position.z + playerBoltDirection.z * 0.48;
  const aimX = playerBoltAim.x - projectile.x;
  const aimZ = playerBoltAim.z - projectile.z;
  projectile.direction.set(
    aimX,
    playerBoltAim.y - projectile.y + Math.hypot(aimX, aimZ) * Math.tan(Math.PI / 120),
    aimZ,
  ).normalize();
  projectile.velocityX = projectile.direction.x * crossbowBoltSpeed;
  projectile.velocityY = projectile.direction.y * crossbowBoltSpeed;
  projectile.velocityZ = projectile.direction.z * crossbowBoltSpeed;
  projectile.gravity = projectileGravity;
  prepareProjectileGuard(projectile, playerCombatant, findPlayerProjectileGuardTarget(projectile));
  projectile.shooterIndex = PLAYER_COMBATANT_INDEX;
  projectile.targetIndex = -1;
  projectile.damage = 18;
  projectile.gatePiercing = false;
  projectile.age = 0;
  projectile.active = true;
  playerAttackTimer = 0.2;
  playerAttackCooldown = 1.8;
  playWeaponSound(2, "fire", playerCombatant);
  renderNPCProjectile(arrowProjectileSlots.indexOf(projectile), projectile);
}

function damageGate(damage, impactX = 0) {
  if (gateDestroyed) return;
  centralGateAttackUntil = elapsed + 0.75;
  centralGateBanditAttacking = true;
  if (gateOpeningPending) cancelPendingGateOpening();
  gateAttackAlertTimer = gateAlertDuration;
  gateHealth = Math.max(0, gateHealth - damage);
  gateHitSide = impactX < 0 ? -1 : 1;
  gateHitAnimationTimer = gateHitAnimationDuration;
  if (gateHealth === 0) {
    gateDestroyed = true;
    gateAttackAlertTimer = 0;
    for (const index of gateRockDefenderIndices) {
      releaseGateRockDefender(npcCrowd[index]);
    }
    gateRockDefenderIndices.length = 0;
    gateOpeningPending = false;
    gateCollapseProgress = 0;
    gateTargetOpenAmount = 0;
    for (const fragment of gateDebris.children) {
      fragment.userData.collapseAge = 0;
      if (fragment.userData.launchVelocity) {
        fragment.userData.velocity.copy(fragment.userData.launchVelocity);
      }
      if (fragment.userData.origin) {
        fragment.position.copy(fragment.userData.origin);
      }
    }
    showToast("城門已被攻方攻破！");
  }
}

function queueCentralGateDamage(damage, impactX) {
  pendingGateDamage += getGateHitDamage(damage);
  pendingGateImpactX = impactX;
}

function queueOutlyingGateDamage(castle, damage, attackerX) {
  const pending = pendingOutlyingGateHits.get(castle.id) ?? {
    castle,
    damage: 0,
    attackerX,
  };
  pending.damage += getGateHitDamage(damage);
  pending.attackerX = attackerX;
  pendingOutlyingGateHits.set(castle.id, pending);
}

function applyPendingGateDamage() {
  if (pendingGateDamage > 0) {
    damageGate(pendingGateDamage, pendingGateImpactX);
    pendingGateDamage = 0;
  }
  for (const pending of pendingOutlyingGateHits.values()) {
    const castle = pending.castle;
    if (castle.gateDestroyed) continue;
    castle.gateHealth = Math.max(
      0,
      castle.gateHealth - pending.damage,
    );
    castle.gateHitAnimationTimer = castle.gateHitAnimationDuration;
    castle.gateHitSide =
      pending.attackerX < castle.x ? -1 : 1;
  }
  pendingOutlyingGateHits.clear();
}

function finishCentralGateRepair() {
  gateHealth = gateMaxHealth;
  gateDestroyed = false;
  gateCollapseProgress = 0;
  gateDebris.visible = false;
  gateOpenAmount = 1;
  gateTargetOpenAmount = 1;
  gateOpeningPending = false;
  gateCloserIndex = -1;
  for (const npc of npcCrowd) {
    npc.rangedLineOfSightCache?.clear();
  }
  refreshCombatantCaches();
  npcOffscreenSyncElapsed = 0.5;
}

function updateNPCFactionAppearance(npc) {
  const faction = getNPCFaction(npc);
  clearNPCHelmetInstances(npc.index);
  const outfit = faction === "bandit"
    ? banditOutfits[Math.abs(npc.index) % banditOutfits.length]
    : new THREE.Color().setHSL(
      0.28 + ((Math.abs(npc.index) % 5) / 5) * 0.2,
      0.2 + ((Math.abs(npc.index) % 7) / 7) * 0.26,
      0.3 + ((Math.abs(npc.index) % 9) / 9) * 0.18,
    );
  npcBodies.setColorAt(npc.index, outfit);
  npcBodies.instanceColor.needsUpdate = true;
  npcCitizenSkirts.setColorAt(npc.index, outfit);
  npcCitizenSkirts.instanceColor.needsUpdate = true;
  if (npc.weaponType >= 0) {
    setNPCFactionPennantColor(
      npcFactionPennant.flag,
      npc.index,
      faction,
      selectedCastleBannerPattern,
    );
  }
  for (let sideIndex = 0; sideIndex < 2; sideIndex += 1) {
    const pairIndex = npc.index * 2 + sideIndex;
    npcArms.setColorAt(pairIndex, outfit);
    npcLegs.setColorAt(pairIndex, outfit.clone().multiplyScalar(0.72));
  }
  npcArms.instanceColor.needsUpdate = true;
  npcLegs.instanceColor.needsUpdate = true;
  tintNPCHelmet(npc);
}

function assignCastleGarrison(ownerFaction) {
  gateRockDefenderIndices.length = 0;
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      !["soldier", "bandit"].includes(npc.role) ||
      npc.playerRecruited ||
      Number.isInteger(npc.banditCampId)
    ) continue;
    const physicallyInside = isPhysicallyInsideCity(npc);
    const insideTerritory = physicallyInside || isOnWall(npc);
    const joinsNewGarrison =
      getNPCFaction(npc) === ownerFaction ||
      insideTerritory;
    if (!joinsNewGarrison) continue;
    if (
      (npc.fireSeatIndex >= 0 || npc.aiState === "soldier-eat") &&
      !releaseFireSeat(npc)
    ) continue;
    if (npc.patrolSquadId >= 0) clearNPCPatrolAssignment(npc);
    npc.faction = ownerFaction;
    npc.armyFactionLabel = getNPCFactionArmyLabel(ownerFaction);
    npc.targetCastleId = null;
    npc.occupationGarrison = true;
    updateNPCFactionAppearance(npc);
    npc.enteredCity = physicallyInside;
    npc.anchorX = 0;
    npc.anchorZ = 0;
    npc.goalX = insideTerritory ? npc.x : 0;
    npc.goalZ = insideTerritory
      ? npc.z
      : -wallEdge + 8;
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    npc.stairTransit = null;
    npc.aiState = npc.groundY >= wallTopY - 0.1
      ? "wall-patrol"
      : insideTerritory ? "solo-patrol" : "move-to-gate-guard";
    npc.patrolSquadId = -1;
    npc.patrolFormationIndex = -1;
    npc.patrolCooldownTimer = 0;
    npc.gateAttackSlot = -1;
  }
  gateCloserIndex = -1;
  gateOpeningPending = false;
  gateAttackAlertTimer = 0;
  refreshCombatantCaches();
  updateNPCPopulationLabels();
  restartOccupationGarrisonPatrols();
}

function damageCastle(damage, attacker) {
  const attackingFaction = getNPCFaction(attacker);
  if (attackingFaction === "civilian" || attackingFaction === castleOwner) return;
  castleHealth = Math.max(0, castleHealth - damage);
  castleHitAnimationTimer = gateHitAnimationDuration;
  if (!castleDefenseAlert) {
    castleDefenseAlert = true;
    gateRockDefenderIndices.length = 0;
    gateCloserIndex = -1;
    gateOpeningPending = false;
    for (const soldier of npcCrowd) {
      if (!soldier.alive || soldier.profession === "recruiter" || !isCastleDefender(soldier)) continue;
      if (
        (soldier.fireSeatIndex >= 0 || soldier.aiState === "soldier-eat") &&
        !releaseFireSeat(soldier)
      ) continue;
      if (soldier.patrolSquadId >= 0) clearNPCPatrolAssignment(soldier);
      soldier.aiState = "defend-castle";
      soldier.targetIndex = -1;
      soldier.attackTargetIndex = -1;
      soldier.attackResolved = true;
      soldier.attackTimer = 0;
      soldier.navPath.length = 0;
      soldier.navRetryTimer = 0;
      soldier.aiDecisionTimer = 0;
      setSoldierDutyThought(soldier, "領主大廳遭襲，全軍前往迎敵！", 3);
    }
  }
  if (castleHealth > 0) return;

  castleHealth = castleMaxHealth;
  castleOwner = attackingFaction;
  updateCastleBannerMaterial();
  updateMapCastleFactionMarker();
  castleDefenseAlert = false;
  assignCastleGarrison(attackingFaction);
  rebuildNPCCollisionGrid();
  npcOffscreenSyncElapsed = 0.49;
  soldierSpawnTimer = getNextSoldierSpawnDelay();
  banditSpawnTimer = Infinity;
  setNPCThought(attacker, "大廳已被攻下，城塞所有權已經改變！", 4);
  showToast(
    attackingFaction === "bandit"
      ? "城塞已被強盜佔領！城內駐軍與新權力歸屬已互換。"
      : "城塞已被士兵收復！城內駐軍與攻守方已互換。",
  );
  checkTerritoryDefeat();
  checkTerritoryVictory();
}
function attackCastle(npc, delta) {
  npc.moving = false;
  npc.movementState = "idle";
  if (npc.primaryWeaponType >= 2 && npc.weaponType >= 2) {
    clearNPCWeaponInstances(npc);
    npc.weaponType = 0;
    npc.rangedDrawTimer = 0;
    npc.pendingSidearm = false;
    npc.attackTimer = 0;
    npc.attackResolved = true;
    setNPCThought(npc, "改用近戰武器攻擊城塞大廳。", 1.2);
  }
  npc.heading = Math.atan2(
    -(castleCenter.x - npc.x),
    -(castleNorthZ - npc.z),
  );
  npc.gateAttackCooldown = Math.max(0, npc.gateAttackCooldown - delta);
  if (npc.gateAttackCooldown > 0 || npc.guardTimer > 0 || !isCastleAttacker(npc)) return;

  damageCastle(getNPCAttackDamage(npc), npc);
  npc.gateAttackCooldown = 3.5 + random() * 1.5;
  npc.swordAttackStyle = random() < 0.5 ? "slash" : "thrust";
  npc.attackTimer = npcAttackDuration;
  npc.attackResolved = true;
  npc.attackTargetIndex = -1;
  setNPCThought(npc, "攻擊城塞大廳，奪取這座城的所有權！", 1.4);
  if (npc.renderActive) {
    const hitPosition = {
      x: npc.x,
      groundY: npc.groundY,
      z: npc.z,
    };
    if (npc.weaponType === 0) {
      playWeaponSound(npc.weaponType, "swing", npc);
    }
    scheduleWeaponSound(
      npc.weaponType,
      "hit",
      hitPosition,
      true,
      npc.weaponType === 0 ? 145 : 0,
    );
  }
}

function attackClosedGate(npc, delta) {
  const gatePosition = getGateAttackPosition(npc);
  const { gateExteriorZ, rank, targetX, targetZ } = gatePosition;
  const distanceToSlot = Math.hypot(targetX - npc.x, targetZ - npc.z);
  const doorTargetX = THREE.MathUtils.clamp(npc.x, -gateLeafWidth, gateLeafWidth);
  const distanceToDoor = Math.hypot(doorTargetX - npc.x, gateExteriorZ - npc.z);
  const doorAttackRange = 1.6 + Math.max(0, rank - 1) * gateAttackRankSpacing;
  const canAttackFromQueue =
    distanceToDoor <= doorAttackRange + npcCollisionRadius * npc.scale;
  if (distanceToSlot > 0.7 && !canAttackFromQueue) {
    const resumeTarget = getCentralGateResumePosition(npc, gatePosition);
    moveNPCTo(npc, resumeTarget.x, resumeTarget.z, delta);
    return;
  }

  if (distanceToDoor > doorAttackRange) {
    const resumeTarget = getCentralGateResumePosition(npc, gatePosition);
    moveNPCTo(npc, resumeTarget.x, resumeTarget.z, delta, 0);
    return;
  }
  npc.moving = false;
  npc.heading = Math.atan2(-(doorTargetX - npc.x), -(gateExteriorZ - npc.z));
  if (gateOpenAmount >= 0.95) return;
  if (npc.primaryWeaponType >= 2 && npc.weaponType >= 2) {
    clearNPCWeaponInstances(npc);
    npc.weaponType = 0;
    npc.rangedDrawTimer = 0;
    npc.pendingSidearm = false;
    npc.attackTimer = 0;
    npc.attackResolved = true;
  }
  npc.gateAttackCooldown = Math.max(0, npc.gateAttackCooldown - delta);
  if (npc.gateAttackCooldown > 0 || npc.guardTimer > 0) return;

  queueCentralGateDamage(getNPCAttackDamage(npc), npc.x);
  npc.gateAttackCooldown = 3.5 + random() * 1.5;
  npc.attackTimer = npcAttackDuration;
  npc.swordAttackStyle = npc.weaponType === 0 && random() < 0.5 ? "slash" : "thrust";
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  setNPCThought(
    npc,
    npc.weaponType === 0
      ? npc.swordAttackStyle === "slash"
        ? "揮劍斬擊城門！"
        : "持劍刺向城門！"
      : "攻擊關閉的城門！",
    1.4,
  );
  if (npc.renderActive) {
    if (npc.weaponType === 0) {
      playWeaponSound(npc.weaponType, "swing", npc, true);
    }
    const gateHitPosition = { x: npc.x, groundY: npc.groundY, z: npc.z };
    scheduleWeaponSound(
      npc.weaponType,
      "hit",
      gateHitPosition,
      true,
      npc.weaponType === 0 ? 145 : 0,
    );
  }
}

function updateOutlyingCastleAttack(npc, delta) {
  const targetCastle =
    outlyingCastlesById.get(npc.targetCastleId);
  const retainedCastleThreat =
    npc.targetIndex >= 0 ? npcCrowd[npc.targetIndex] : null;
  if (
    retainedCastleThreat?.alive &&
    areOpposingFactions(npc, retainedCastleThreat) &&
    canNPCFightTarget(npc, retainedCastleThreat)
  ) {
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    engageNPC(npc, retainedCastleThreat, delta);
    return true;
  }
  const gatePassable =
    Boolean(targetCastle) &&
    (
      targetCastle.gateDestroyed ||
      targetCastle.gateOpenAmount >= 0.95
    );
  const castleThreat = npc.enteredCity || !gatePassable
    ? findVisibleArmedEnemy(npc)
    : null;
  if (castleThreat && (!gatePassable || npc.enteredCity)) {
    npc.combatMode = "attack-castle";
    npc.aiState = "engage";
    npc.targetIndex = castleThreat.index;
    engageNPC(npc, castleThreat, delta);
    return true;
  }
  const castle = outlyingCastlesById.get(npc.targetCastleId);
  if (!castle) {
    npc.targetCastleId = "central";
    npc.aiState = "approach";
    npc.targetIndex = -1;
    return false;
  }

  const physicallyInside =
    isPhysicallyInsideOutlyingCastle(castle, npc);
  if (physicallyInside && !npc.enteredCity) {
    npc.enteredCity = true;
    npc.aiState = "assault";
    npc.targetIndex = -1;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
  }

  let exteriorDefender = null;
  let exteriorDefenderDistance = Infinity;
  forEachNearbyNPC(
    npc.x,
    npc.z,
    Math.max(18, getNPCBaseVisionRange(npc)) + illuminatedVisibilityRange,
    (candidate) => {
      if (!(
        canNPCFightTarget(npc, candidate) &&
      candidate.homeCastleId === castle.id &&
      !isPhysicallyInsideOutlyingCastle(castle, candidate) &&
      (
        npc.weaponType >= 2 ||
        candidate.garrisonLevel !== "wall"
      ) &&
      Math.hypot(candidate.x - npc.x, candidate.z - npc.z) <=
        (npc.weaponType >= 2
          ? getNPCAttackRange(npc, candidate)
          : 18) &&
      hasRangedLineOfSight(npc, candidate)
      )) return;
      const distance = Math.hypot(candidate.x - npc.x, candidate.z - npc.z);
      if (distance >= exteriorDefenderDistance) return;
      exteriorDefender = candidate;
      exteriorDefenderDistance = distance;
    },
  );
  if (exteriorDefender && !npc.enteredCity && !gatePassable) {
    npc.aiState = "engage";
    npc.targetIndex = exteriorDefender.index;
    engageNPC(npc, exteriorDefender, delta);
    return true;
  }

  if (!npc.enteredCity && (
    castle.gateDestroyed ||
    castle.gateOpenAmount >= 0.95
  )) {
    npc.aiState = "approach";
    const rampApproach = shouldApproachOutlyingGateFromRamp(castle, npc)
      ? getOutlyingRampApproachPosition(castle, npc)
      : null;
    const gateEntry = getOutlyingWorldPosition(
      castle,
      0,
      -castle.wallHalfExtent + 8,
    );
    moveNPCTo(
      npc,
      rampApproach?.x ?? gateEntry.x,
      rampApproach?.z ?? gateEntry.z,
      delta,
      0.45,
    );
    return true;
  }

  const gateApproach = getOutlyingGateAttackPosition(
    castle,
    npc.gateAttackSlot,
    gateAttackColumnCount,
    gateAttackSlotSpacing,
    gateAttackRankSpacing,
  );
  if (!npc.enteredCity && castle.gateHealth > 0 && castle.gateOpenAmount < 0.95) {
    const rampApproach = shouldApproachOutlyingGateFromRamp(castle, npc)
      ? getOutlyingRampApproachPosition(castle, npc)
      : null;
    const distance = moveNPCTo(
      npc,
      rampApproach?.x ?? gateApproach.x,
      rampApproach?.z ?? gateApproach.z,
      delta,
      rampApproach ? 0.35 : 1.25,
    );
    npc.aiState = "approach";
    if (
      !rampApproach &&
      distance <= 1.4 &&
      isAtOutlyingGateFront(castle, npc)
    ) {
      if (npc.primaryWeaponType >= 2 && npc.weaponType >= 2) {
        clearNPCWeaponInstances(npc);
        npc.weaponType = 0;
        npc.rangedDrawTimer = 0;
        npc.pendingSidearm = false;
        npc.attackTimer = 0;
        npc.attackResolved = true;
        setNPCThought(npc, "抵達城門，收起遠程武器改為近戰攻門。", 1.2);
      }
      npc.heading = Math.atan2(
        -(castle.x - npc.x),
        -(
          (
            castle.z +
            castle.rotationCosine * -castle.wallHalfExtent
          ) -
          npc.z
        ),
      );
      npc.gateAttackCooldown = Math.max(0, npc.gateAttackCooldown - delta);
      if (npc.gateAttackCooldown <= 0 && !(npc.guardTimer > 0)) {
        queueOutlyingGateDamage(
          castle,
          getNPCAttackDamage(npc),
          npc.x,
        );
        npc.gateAttackCooldown = 3.5 + random() * 1.5;
        npc.swordAttackStyle = random() < 0.5 ? "slash" : "thrust";
        npc.attackTimer = npcAttackDuration;
        npc.attackResolved = true;
        npc.attackTargetIndex = -1;
        setNPCThought(
          npc,
          castle.gateHealth > 0
            ? `攻擊${castle.name}的城門！`
            : `${castle.name}城門已被攻破！`,
          1.5,
        );
        if (npc.renderActive) {
          const hitPosition = {
            x: npc.x,
            groundY: npc.groundY,
            z: npc.z,
          };
          playWeaponSound(0, "swing", npc);
          scheduleWeaponSound(
            0,
            "hit",
            hitPosition,
            false,
            145,
          );
        }
      }
    }
    return true;
  }

  npc.aiState = "assault";
  if (
    npc.primaryWeaponType >= 2 &&
    npc.weaponType === 0 &&
    castle.gateOpenAmount >= 0.95
  ) {
    clearNPCWeaponInstances(npc);
    npc.weaponType = npc.primaryWeaponType;
    npc.rangedDrawTimer = 0;
    npc.pendingSidearm = false;
  }
  if (npc.enteredCity) {
    let defender = null;
    let defenderDistance = Infinity;
    forEachNearbyNPC(
      npc.x,
      npc.z,
      Math.max(18, getNPCBaseVisionRange(npc)) + illuminatedVisibilityRange,
      (candidate) => {
        if (!(
          canNPCFightTarget(npc, candidate) &&
        isPhysicallyInsideOutlyingCastle(castle, candidate) &&
        Math.hypot(candidate.x - npc.x, candidate.z - npc.z) <=
          getNPCAttackRange(npc, candidate) &&
        hasRangedLineOfSight(npc, candidate)
        )) return;
        const distance = Math.hypot(
          candidate.x - npc.x,
          candidate.z - npc.z,
        );
        if (distance >= defenderDistance) return;
        defender = candidate;
        defenderDistance = distance;
      },
    );
    if (defender) {
      npc.targetIndex = defender.index;
      engageNPC(npc, defender, delta);
      return true;
    }
  }
  const hallAttackPosition = getOutlyingHallAttackPosition(
    castle,
    npc.gateAttackSlot,
    castleAttackColumnCount,
    castleAttackSlotSpacing,
    castleAttackRankSpacing,
  );
  const distance = moveNPCTo(
    npc,
    hallAttackPosition.x,
    hallAttackPosition.z,
    delta,
    1.1,
  );
  if (distance <= 1.25) {
    npc.moving = false;
    npc.movementState = "idle";
    npc.gateAttackCooldown = Math.max(0, npc.gateAttackCooldown - delta);
    if (npc.gateAttackCooldown <= 0 && !(npc.guardTimer > 0)) {
      if (npc.primaryWeaponType >= 2 && npc.weaponType >= 2) {
        clearNPCWeaponInstances(npc);
        npc.weaponType = 0;
        npc.rangedDrawTimer = 0;
        npc.pendingSidearm = false;
      }
      damageOutlyingCastle(castle, npc, getNPCAttackDamage(npc));
      npc.gateAttackCooldown = 3.5 + random() * 1.5;
      npc.attackTimer = npcAttackDuration;
      npc.swordAttackStyle = random() < 0.5 ? "slash" : "thrust";
      npc.attackResolved = true;
      npc.attackTargetIndex = -1;
      setNPCThought(npc, `進攻${castle.name}領主大廳！`, 1.5);
    }
  }
  return true;
}

function damageOutlyingCastle(castle, attacker, damage) {
  if (castle.health <= 0) return;
  castle.health = Math.max(0, castle.health - damage);
  if (castle.health > 0) return;

  const attackingFaction = getNPCFaction(attacker);
  if (attackingFaction === "civilian") return;
  castle.faction = attackingFaction;
  castle.factionName = getOutlyingFactionArmyLabel(attackingFaction);
  castle.health = castle.maxHealth;
  castle.gateHealth = castle.maxGateHealth;
  castle.gateDestroyed = false;
  castle.gateCollapseProgress = 0;
  castle.gateOpenAmount = 1;
  castle.gateTargetOpenAmount = 1;
  castle.gateThreatClosed = false;
  const factionPolicy = getFactionSpawningPolicy(castle.faction);
  outlyingGarrisonReplenishmentTimers.set(
    castle.id,
    factionPolicy.defenderSpawnMinSeconds +
      random() *
        (
          factionPolicy.defenderSpawnMaxSeconds -
          factionPolicy.defenderSpawnMinSeconds
        ),
  );

  const existingSpawnIndices = new Set();
  for (const npc of npcCrowd) {
    if (!npc.alive || npc.homeCastleId !== castle.id) continue;
    if (!npc.manualSpawnKind) existingSpawnIndices.add(npc.garrisonSpawnIndex);
    npc.faction = attackingFaction;
    npc.armyFactionLabel = getNPCFactionArmyLabel(attackingFaction);
    npc.occupationGarrison = true;
    npc.targetIndex = -1;
    npc.attackTargetIndex = -1;
    npc.attackResolved = true;
    npc.attackTimer = 0;
    npc.aiDecisionTimer = 0;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    npc.garrisonRouteVersion = (npc.garrisonRouteVersion ?? 0) + 1;
    const route = getOutlyingGarrisonRoute(
      npc,
      outlyingGarrisonPlans.get(castle.id),
    );
    if (route.length > 0) {
      let nearestIndex = 0;
      let nearestDistance = Infinity;
      for (const [index, point] of route.entries()) {
        const distance = Math.hypot(point.x - npc.x, point.z - npc.z);
        if (distance >= nearestDistance) continue;
        nearestDistance = distance;
        nearestIndex = index;
      }
      npc.garrisonRouteIndex = nearestIndex;
      npc.garrisonTargetPause = 0;
      npc.goalX = route[nearestIndex].x;
      npc.goalZ = route[nearestIndex].z;
    }
    updateNPCFactionAppearance(npc);
  }
  let nextSpawnIndex = 0;
  for (const npc of npcCrowd) {
    if (
      !npc.alive ||
      npc.targetCastleId !== castle.id ||
      getNPCFaction(npc) !== attackingFaction ||
      Number.isInteger(npc.banditCampId)
    ) continue;
    while (existingSpawnIndices.has(nextSpawnIndex)) nextSpawnIndex += 1;
    npc.homeCastleId = castle.id;
    npc.armyFactionLabel = getNPCFactionArmyLabel(attackingFaction);
    npc.targetCastleId = null;
    npc.occupationGarrison = true;
    npc.garrisonLevel = "ground";
    npc.garrisonSpawnIndex = nextSpawnIndex;
    npc.garrisonRouteIndex = nextSpawnIndex;
    npc.garrisonRouteVersion = (npc.garrisonRouteVersion ?? 0) + 1;
    if (!npc.manualSpawnKind) existingSpawnIndices.add(nextSpawnIndex);
    npc.enteredCity = true;
    npc.aiState = "outlying-ground-patrol";
    npc.targetIndex = -1;
    npc.navPath.length = 0;
    npc.navRetryTimer = 0;
    updateNPCFactionAppearance(npc);
  }
  refreshCombatantCaches();
  updateNPCPopulationLabels();
  syncOffscreenNPCWorld();
  const marker = outlyingCastleMapMarkers.find(
    (entry) => entry.castle === castle,
  )?.marker;
  marker?.querySelector("strong")?.replaceChildren(castle.factionName);
  updateOutlyingCastleFactionVisuals(castle);
  setNPCThought(attacker, `已攻下${castle.name}，城塞所有權已經改變！`, 4);
  showToast(
    `${castle.name}已被${castle.factionName}佔領，城門已恢復並重新駐防！`,
  );
  checkTerritoryVictory();
}

function updateOutlyingCastleFactionVisuals(castle) {
  const marker = outlyingCastleMapMarkers.find(
    (entry) => entry.castle === castle,
  )?.marker;
  const mapBanner = marker?.querySelector("img");
  marker?.setAttribute(
    "aria-label",
    `${castle.name}目前派系：${castle.factionName}`,
  );
  const previousTexture = castle.bannerMaterial.map;
  if (castle.faction === "bandit") {
    const preview = createBanditBannerPreview();
    if (mapBanner) {
      mapBanner.src = preview;
      mapBanner.alt = `${castle.name}強盜旗幟`;
    }
    new THREE.TextureLoader().load(preview, (texture) => {
      if (
        castle.faction !== "bandit" ||
        castle.bannerMaterial.map !== previousTexture
      ) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      castle.bannerMaterial.map = texture;
      castle.bannerMaterial.needsUpdate = true;
      previousTexture?.dispose();
    });
    return;
  }

  const pattern = getOutlyingFactionBannerPattern(
    castle.faction,
    selectedCastleBannerPattern,
  );
  const texture = createCastleBannerTexture(
    pattern,
    renderer.capabilities.getMaxAnisotropy(),
  );
  castle.bannerMaterial.map = texture;
  castle.bannerMaterial.needsUpdate = true;
  previousTexture?.dispose();
  if (mapBanner) {
    mapBanner.src = texture.userData.preview;
    mapBanner.alt = `${castle.name}${pattern.name}${castle.factionName}旗幟`;
  }
}

function findNearbySafePosition() {
  const directionCount = 32;
  const maximumRadius = 12;

  for (let surfacePass = 0; surfacePass < 2; surfacePass += 1) {
    for (let radius = 0.5; radius <= maximumRadius; radius += 0.5) {
      for (let direction = 0; direction < directionCount; direction += 1) {
        const angle = (direction / directionCount) * Math.PI * 2;
        const x = player.position.x + Math.cos(angle) * radius;
        const z = player.position.z + Math.sin(angle) * radius;
        if (Math.abs(x) > playerLimit || Math.abs(z) > playerLimit) continue;

        const y = getSurfaceHeight(x, z);
        if (surfacePass === 0 ? y !== 0 : y === 0) continue;
        if (
          hitsCityWall(x, z, y) ||
          hitsTower(x, z, y, playerCollisionHeight, playerCollisionRadius) ||
          hitsWallCrenels(x, z, y, playerCollisionHeight, playerCollisionRadius) ||
          hitsStairRailings(x, z, y, playerCollisionHeight, playerCollisionRadius) ||
          hitsCollisionBoxes(
            courtyardStructureCollisionBoxes,
            x,
            z,
            y,
            playerCollisionHeight,
            playerCollisionRadius,
          ) ||
          hitsNPC(x, z, y, playerCollisionHeight, playerCollisionRadius)
        ) continue;
        return { x, y, z };
      }
    }
  }
  return null;
}

function escapeStuckPosition() {
  const safePosition = findNearbySafePosition();
  if (!safePosition) {
    showToast("附近找不到安全位置，請稍後再試。");
    return false;
  }

  player.position.set(safePosition.x, safePosition.y, safePosition.z);
  jumpVelocity = 0;
  playerGrounded = true;
  showToast("已脫離卡住位置。");
  return true;
}

function isCentralCastleBattleActive() {
  return centralCastleHostileNearby ||
    gateAttackAlertTimer > 0 ||
    castleDefenseAlert ||
    isCentralGarrisonInCombat();
}

function updatePlayerRecruitment(now) {
  const delta = playerRecruitmentLastTime === null
    ? 0
    : Math.max(0, (now - playerRecruitmentLastTime) / 1000);
  playerRecruitmentLastTime = now;
  if (advancePlayerRecruitment(playerRecruitment, delta, isCentralCastleBattleActive())) {
    recruitmentPromptText = `徵兵　(可徵兵數${playerRecruitment.available})`;
  }
  if (recruitmentPickerOpen) {
    recruitmentMenu.render(playerRecruitment.available, countLivingPlayerRecruits(npcCrowd));
  }
}

function updateRecruitmentOfficerRespawn(now) {
  const npc = recruitmentOfficer;
  const delta = recruitmentRespawnLastTime === null
    ? 0
    : Math.max(0, (now - recruitmentRespawnLastTime) / 1000);
  recruitmentRespawnLastTime = now;
  if (npc.alive) return;
  const battleActive = isCentralCastleBattleActive();
  if (!advanceRecruitmentOfficerRespawn(recruitmentRespawnState, battleActive, delta)) return;
  if (!isExpiredNPCCorpse(npc)) {
    removeNPCVisualCorpse(npc);
    return;
  }
  if (
    !npc.recycleReady ||
    hasNPCSlotProjectiles(npc.index, arrowProjectileSlots, gateRockSlots)
  ) return;

  const generation = (npc.generation ?? 0) + 1;
  npcCollisionGrid.remove(npc, npc.x, npc.z);
  for (const key of Object.keys(npc)) {
    if (Object.prototype.hasOwnProperty.call(recruitmentOfficerInitialState, key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(npc, key);
    if (descriptor?.get) npc[key] = 0;
    else delete npc[key];
  }
  Object.assign(npc, recruitmentOfficerInitialState);
  npc.navPath = [];
  npc.generation = generation;
  npc.recyclePending = false;
  npc.recycleReady = false;
  npc.offscreenCorpseRemovalSent = false;
  npc.offscreenWakePending = false;
  npc.renderActive = isPositionWithinNPCViewDistance(npc.x, npc.z, npc.groundY + npc.scale);
  npcOffscreenWorker?.postMessage({ type: "activate-slot", index: npc.index, generation });
  addNPCToCollisionGrid(npc);
  refreshCombatantCaches();
  if (!npc.renderActive) registerOffscreenNPCSimulation(npc);
}

function updateSpecialistRespawns(now) {
  for (const entry of specialistRespawnStates) {
    const npc = entry.npc;
    if (npc.alive) continue;
    if (!Number.isFinite(npc.specialistRespawnAt)) {
      scheduleSpecialistRespawn(npc, now);
    }
    if (now < npc.specialistRespawnAt ||
        !isExpiredNPCCorpse(npc) ||
        !npc.recycleReady ||
        hasNPCSlotProjectiles(npc.index, arrowProjectileSlots, gateRockSlots)) continue;
    const point = findSpecialistRespawnPosition(castleCenter.x, castleNorthZ, (x, z) => {
      const groundY = getSurfaceHeight(x, z, true);
      return isNPCSpawnPositionWalkable(x, z, groundY) &&
        Math.hypot(player.position.x - x, player.position.z - z) >
          playerCollisionRadius + npcCollisionRadius * entry.initial.scale;
    });
    if (!point) {
      if (!npc.specialistRespawnWarning) {
        console.warn("No walkable specialist respawn position near the central hall.", npc.index);
        npc.specialistRespawnWarning = true;
      }
      continue;
    }
    const generation = (npc.generation ?? 0) + 1;
    npcCollisionGrid.remove(npc, npc.x, npc.z);
    for (const key of Object.keys(npc)) {
      if (Object.prototype.hasOwnProperty.call(entry.initial, key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(npc, key);
      if (descriptor?.get) npc[key] = 0;
      else delete npc[key];
    }
    Object.assign(npc, entry.initial);
    npc.x = point.x;
    npc.z = point.z;
    npc.groundY = getSurfaceHeight(point.x, point.z, true);
    npc.goalX = point.x;
    npc.goalZ = point.z;
    npc.motionSampleX = point.x;
    npc.motionSampleZ = point.z;
    npc.motionVelocityX = 0;
    npc.motionVelocityZ = 0;
    npc.aiState = "wander";
    npc.taskPhase = "travel";
    npc.taskTimer = 0;
    npc.thinkTimer = 0;
    npc.fireSeatIndex = -1;
    npc.navPath = [];
    invalidateNPCPathRequest(npc, point.x, point.z);
    resetNPCStuckTracking(npc);
    npc.generation = generation;
    npc.recyclePending = false;
    npc.recycleReady = false;
    npc.offscreenCorpseRemovalSent = false;
    npc.offscreenWakePending = false;
    npc.renderActive = isPositionWithinNPCViewDistance(npc.x, npc.z, npc.groundY + npc.scale);
    npcOffscreenWorker?.postMessage({ type: "activate-slot", index: npc.index, generation });
    addNPCToCollisionGrid(npc);
    refreshCombatantCaches();
    updateNPCPopulationLabels();
    if (!npc.renderActive) registerOffscreenNPCSimulation(npc);
  }
}

function updateCitizenReplenishment(delta) {
  let living = 0;
  for (const npc of citizenNPCs) {
    if (npc.alive && npc.role === "civilian" && npc.profession === "citizen") living += 1;
  }
  if (!advanceCitizenReplenishment(citizenReplenishment, delta, living, random)) {
    citizenSpawnRetryRemaining = 0;
    citizenSpawnWarning = false;
    return;
  }
  citizenSpawnRetryRemaining = Math.max(0, citizenSpawnRetryRemaining - delta);
  if (citizenSpawnRetryRemaining > 0) return;
  const probe = { x: 0, z: 0, groundY: 0, scale: 1.08, role: "civilian" };
  const point = findVillageCitizenSpawnPosition(villageWorkPoints, random, (candidate) => {
    probe.x = candidate.x;
    probe.z = candidate.z;
    probe.groundY = getSurfaceHeight(probe.x, probe.z, true);
    return !isPhysicallyInsideCity(probe) &&
      isNPCSpawnPositionWalkable(probe.x, probe.z, probe.groundY) &&
      isNPCNavigationPositionWalkable(probe, probe.x, probe.z, false) &&
      Math.hypot(player.position.x - probe.x, player.position.z - probe.z) >
        playerCollisionRadius + npcCollisionRadius * probe.scale;
  });
  const npc = point && spawnFactionNPC("civilian", point.x, point.z, {
    defender: true,
    ensureCapacity: true,
    aiState: "village-wander",
    enteredCity: false,
    refugeCastleId: "central",
    villageWorkPointIndex: point.workPointIndex,
  });
  if (!npc) {
    if (!citizenSpawnWarning) {
      console.warn("Unable to replenish a citizen at a walkable central village position; retrying.");
      citizenSpawnWarning = true;
    }
    citizenSpawnRetryRemaining = 5;
    return;
  }
  npc.renderActive = isPositionWithinNPCViewDistance(npc.x, npc.z, npc.groundY + npc.scale);
  if (!npc.renderActive) registerOffscreenNPCSimulation(npc);
  completeCitizenReplenishment(citizenReplenishment);
  citizenSpawnWarning = false;
}

function pauseGame() {
  if (gamePaused) return;
  playerGuardHeld = false;
  gamePaused = true;
  recruitmentRespawnLastTime = null;
  playerRecruitmentLastTime = null;
  gameStarted = false;
  window.removeEventListener("beforeunload", preventActiveGamePageClose);
  npcOffscreenWorker?.postMessage({ type: "pause", paused: true });
  keys.clear();
  toastController.hide();
  document.body.classList.remove("game-active");
  if (navigator.keyboard?.unlock) navigator.keyboard.unlock();
  overlay.classList.add("has-started");
  overlay.classList.remove("hidden");
  startTitleMusic();
  document.querySelector("#overlay-title").innerHTML = "暫歇片刻<br /><span>領主還在原地</span>";
  document.querySelector("#overlay-copy").innerHTML = "滑鼠已解除鎖定，領地仍在原處。<br />繼續執掌你的城塞，或使用「卡住脫離」移至附近安全位置。";
  document.querySelector("#button-label").textContent = "繼續遊戲";
  unstickButton.hidden = false;
  titleScreenButton.hidden = false;
}

function finishTerritoryGame(reason) {
  if (gameOver) return;
  gameOver = true;
  pauseGame();
  if (bannerPickerOpen) closeCastleBannerPicker();
  if (recruitmentPickerOpen) closeRecruitmentPicker();
  if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
  const screenElements = {
    title: document.querySelector("#overlay-title"),
    copy: document.querySelector("#overlay-copy"),
    startButton,
    unstickButton,
    titleScreenButton,
  };
  if (reason === "victory") showVictoryScreen(screenElements);
  else showDefeatScreen(screenElements, reason);
}

function checkTerritoryDefeat() {
  if (!gameStarted || gameOver) return false;
  const reason = getTerritoryDefeatReason(
    countLivingTerritoryCitizens(citizenNPCs),
    castleOwner,
  );
  if (!reason) return false;
  finishTerritoryGame(reason);
  return true;
}

function checkTerritoryVictory() {
  if (
    !gameStarted ||
    gameOver ||
    !hasLordCapturedAllCastles(castleOwner, outlyingCastles)
  ) return false;
  finishTerritoryGame("victory");
  return true;
}

function handlePointerLockFailure() {
  pointerLockPending = false;
  mouseLookFallback = true;
  showToast("無法鎖定滑鼠；直接移動滑鼠環顧，按 ESC 釋放控制。");
}

function startGame() {
  if (gameOver) return;
  const defeatReason = getTerritoryDefeatReason(
    countLivingTerritoryCitizens(citizenNPCs),
    castleOwner,
  );
  if (defeatReason) {
    finishTerritoryGame(defeatReason);
    return;
  }
  initializeWeaponAudio();
  npcOffscreenWorker?.postMessage({ type: "pause", paused: false });
  rainWeather?.startAudio(weaponAudioContext, effectsVolume);
  backgroundMusic?.pause();
  gamePaused = false;
  gameStarted = true;
  window.addEventListener("beforeunload", preventActiveGamePageClose);
  banditCampReplenishmentLastTime = performance.now();
  recruitmentRespawnLastTime = document.hidden ? null : performance.now();
  playerRecruitmentLastTime = document.hidden ? null : performance.now();
  document.body.classList.add("game-active");
  overlay.classList.add("hidden");
  keys.clear();
  clock.getDelta();
  mouseLookFallback = false;
  pointerLockPending = true;
  if (typeof renderer.domElement.requestPointerLock !== "function") {
    handlePointerLockFailure();
    return;
  }
  try {
    const lockRequest = renderer.domElement.requestPointerLock();
    if (lockRequest && typeof lockRequest.catch === "function") {
      lockRequest.catch(handlePointerLockFailure);
    }
  } catch {
    handlePointerLockFailure();
  }
}

createStartConfirmationDialog({
  startButton,
  dialog: startConfirmationDialog,
  confirmButton: startConfirmationButton,
  overlay,
  isGamePaused: () => gamePaused,
  startGame,
});
bannerPickerClose.addEventListener("click", closeCastleBannerPicker);
bannerPickerCancel.addEventListener("click", closeCastleBannerPicker);
unstickButton.addEventListener("click", () => {
  if (escapeStuckPosition()) startGame();
});
titleScreenButton.addEventListener("click", () => {
  window.location.reload();
});

document.addEventListener("pointerlockchange", () => {
  if (gameOver) {
    if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    return;
  }
  if (document.pointerLockElement === renderer.domElement) {
    pointerLockPending = false;
    hasPointerLock = true;
    mouseLookFallback = false;
    overlay.classList.add("hidden");
    if (navigator.keyboard?.lock) {
      navigator.keyboard.lock(["AltLeft", "Digit1"]).catch((error) => {
        console.warn("Unable to lock the Alt+1 shortcut.", error);
      });
    }
  } else if (hasPointerLock) {
    hasPointerLock = false;
    if (gameStarted) {
      mouseLookFallback = true;
      if (!suppressPointerUnlockPause) pauseGame();
    }
  } else if (!pointerLockPending && !mouseLookFallback && gameStarted) {
    mouseLookFallback = true;
  }
});
document.addEventListener("pointerlockerror", handlePointerLockFailure);
document.addEventListener("mousemove", (event) => {
  if (!gameStarted || bannerPickerOpen || recruitmentPickerOpen || (document.pointerLockElement !== renderer.domElement && !mouseLookFallback)) return;
  if (godMapViewActive) return;
  if (thirdPersonView && (orbitingThirdPerson || event.altKey)) {
    thirdPersonOrbitAngle -= event.movementX * 0.003;
    thirdPersonOrbitPitch = THREE.MathUtils.clamp(
      thirdPersonOrbitPitch - event.movementY * 0.0025,
      -0.75,
      1.05,
    );
    return;
  }
  cameraAngle -= event.movementX * 0.0025;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch - event.movementY * 0.0025, -1.3, 1.3);
  if (thirdPersonView) {
    playerFacingAngle = cameraAngle;
    thirdPersonOrbitAngle = cameraAngle;
    thirdPersonOrbitPitch = THREE.MathUtils.clamp(cameraPitch, -0.75, 1.05);
  }
});

function setGodMapViewActive(active) {
  if (active) playerGuardHeld = false;
  godMapViewActive = active;
  godMapProjectionDirty = active;
  syncNPCMapVisualVisibility();
  syncRecruitMapPathSubscription();
  godMapDragging = false;
  keys.clear();
  if (active) {
    for (const pathLine of npcPathLines.values()) {
      pathLine.visible = false;
    }
  }
  document.body.classList.toggle("god-map-active", active);
  document.body.classList.remove("map-dragging");
  mapReturnButton.hidden = !active;
  mapDragHint.hidden = !active;

  if (active) {
    godMapViewDistance = 5;
    godMapCenterX = player.position.x;
    godMapCenterZ = player.position.z;
    scene.fog = null;
    suppressPointerUnlockPause = true;
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    }
  } else {
    scene.fog = worldFog;
    camera.up.set(0, 1, 0);
    if (
      gameStarted &&
      overlay.classList.contains("hidden") &&
      typeof renderer.domElement.requestPointerLock === "function"
    ) {
      renderer.domElement.requestPointerLock()?.catch?.(handlePointerLockFailure);
    }
    window.clearTimeout(suppressPointerUnlockPauseTimer);
    suppressPointerUnlockPauseTimer = window.setTimeout(() => {
      suppressPointerUnlockPause = false;
    }, 350);
  }

  updateNPCVisibility();
}

function syncNPCMapVisualVisibility() {
  const visible = !godMapViewActive || thirdPersonTestMode;
  for (const instances of npcInstances) instances.visible = visible;
}

function syncRecruitMapPathSubscription() {
  for (const npc of npcCrowd) {
    if (npc.playerRecruited) npc.playerRecruitmentMapPath = null;
  }
  npcOffscreenWorker?.postMessage({
    type: "recruit-map-paths",
    enabled: godMapViewActive && !thirdPersonTestMode,
  });
}

mapReturnButton.addEventListener("click", () => {
  if (godMapViewActive) setGodMapViewActive(false);
});

function isRecruitTeleportOccupied(x, z, groundY, recruit, ignoreRecruits, checkPlayer) {
  const radius = npcCollisionRadius * recruit.scale;
  const top = groundY + npcCollisionHeight * recruit.scale;
  if (
    checkPlayer &&
    top > player.position.y &&
    groundY < player.position.y + playerCollisionHeight &&
    Math.hypot(x - player.position.x, z - player.position.z) <
      radius + playerCollisionRadius + 0.25
  ) return true;
  for (const other of npcCrowd) {
    if (
      !other.alive ||
      other === recruit ||
      (other.playerRecruited && (ignoreRecruits || other.pendingRecruitTeleport))
    ) continue;
    if (top <= other.groundY || groundY >= other.groundY + npcCollisionHeight * other.scale) continue;
    if (Math.hypot(x - other.x, z - other.z) <
        radius + npcCollisionRadius * other.scale + 0.25) return true;
  }
  return false;
}

function findRecruitTeleportPositions(recruits, x, z, ignoreRecruits, reserved = []) {
  return planRecruitTeleport({
    recruits, x, z, reserved,
    collisionRadius: npcCollisionRadius,
    playerCollisionRadius,
    getTerrainHeight,
    isWalkable: (candidateX, candidateZ, candidateY) =>
      isNPCSpawnPositionWalkable(candidateX, candidateZ, candidateY, false, true),
    isTerrainWalkable: isNPCGroundTransitionWalkable,
    isOccupied: (candidateX, candidateZ, candidateY, npc) =>
      isRecruitTeleportOccupied(candidateX, candidateZ, candidateY, npc, ignoreRecruits, !ignoreRecruits),
  });
}

function completePendingRecruitTeleport(npc) {
  let position = npc.pendingRecruitTeleport;
  if (!position) return true;
  npc.pendingRecruitTeleport = null;
  if (!npc.alive) return true;
  const reserved = npcCrowd
    .filter((other) => other !== npc && other.alive && other.pendingRecruitTeleport)
    .map((other) => other.pendingRecruitTeleport);
  const currentY = getTerrainHeight(position.x, position.z);
  const blocked =
    Math.hypot(position.x - player.position.x, position.z - player.position.z) > 14 ||
    !isNPCSpawnPositionWalkable(position.x, position.z, currentY, false, true) ||
    !isNPCGroundTransitionWalkable(
      npc, player.position.x, player.position.z, position.x, position.z,
    ) ||
    isRecruitTeleportOccupied(position.x, position.z, currentY, npc, false, true) ||
    reserved.some((other) =>
      Math.hypot(position.x - other.x, position.z - other.z) <
        npcCollisionRadius * (npc.scale + other.npc.scale) + 0.25);
  if (blocked) {
    position = findRecruitTeleportPositions(
      [npc], player.position.x, player.position.z, false, reserved,
    )?.[0];
    if (!position) {
      showToast("有隨行士兵找不到安全落點，請選擇更空曠的位置。");
      return false;
    }
  } else {
    position.groundY = currentY;
  }
  const previousX = npc.x;
  const previousZ = npc.z;
  npc.x = position.x;
  npc.z = position.z;
  npc.groundY = position.groundY;
  updateNPCCollisionGridPosition(npc, previousX, previousZ);
  npc.navPath.length = 0;
  npc.navPathPending = false;
  npc.navPathRequestId = -1;
  npc.navRetryTimer = 0;
  npc.navBlockedTimer = 0;
  npc.stuckDetour = null;
  npc.stuckDetourAttempt = 0;
  resetNPCStuckTracking(npc);
  npc.goalX = player.position.x;
  npc.goalZ = player.position.z;
  npc.navTargetX = npc.goalX;
  npc.navTargetZ = npc.goalZ;
  npc.movementTargetX = npc.goalX;
  npc.movementTargetZ = npc.goalZ;
  npc.aiState = "follow-player";
  npc.aiDecisionTimer = 0;
  npc.targetIndex = -1;
  npc.attackTargetIndex = -1;
  npc.attackResolved = true;
  npc.attackTimer = 0;
  npc.combatActive = false;
  npc.retaliationTargetIndex = -1;
  npc.retaliationTimer = 0;
  npc.moving = false;
  npc.movementState = "idle";
  npc.motionSampleX = npc.x;
  npc.motionSampleZ = npc.z;
  npc.motionVelocityX = 0;
  npc.motionVelocityZ = 0;
  npc.playerRecruitmentMapPath = null;
  npc.handoffRecoveryActive = false;
  npc.handoffRecoveryTimer = 0;
  refreshCombatantCaches();
  return true;
}

function teleportPlayerFromMap(event) {
  if (
    !thirdPersonTestMode ||
    !gameStarted ||
    !godMapViewActive ||
    event.button !== 0
  ) return;

  camera.updateMatrixWorld(true);
  const bounds = renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
    -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  const terrainHit = raycaster.intersectObject(ground, false)[0];
  if (!terrainHit) {
    showToast("請雙擊地圖內的可行走地面。");
    return;
  }

  const x = THREE.MathUtils.clamp(terrainHit.point.x, -playerLimit, playerLimit);
  const z = THREE.MathUtils.clamp(terrainHit.point.z, -playerLimit, playerLimit);
  const y = getTerrainHeight(x, z);
  if (
    hitsPlayerObstacle(x, z, y) ||
    overlapsStairArea(x, z, playerCollisionRadius) ||
    hitsNPC(x, z, y, playerCollisionHeight, playerCollisionRadius)
  ) {
    showToast("該位置被建築或 NPC 阻擋，請選擇附近空地。");
    return;
  }

  const recruits = npcCrowd.filter((npc) => npc.alive && npc.playerRecruited);
  const positions = findRecruitTeleportPositions(recruits, x, z, true);
  if (!positions) {
    showToast("附近沒有足夠的安全空間安置隨行士兵，請選擇其他位置。");
    return;
  }
  for (const position of positions) position.npc.pendingRecruitTeleport = position;
  player.position.set(x, y, z);
  jumpVelocity = 0;
  playerGrounded = true;
  towerLadderClimb = null;
  towerLadderAutoCooldown = 0.35;
  keys.clear();
  setGodMapViewActive(false);
  let teleportFailed = false;
  for (const { npc } of positions) {
    if (npc.renderActive && !npc.offscreenWakePending) {
      if (!completePendingRecruitTeleport(npc)) teleportFailed = true;
    } else if (npcOffscreenWorker) {
      if (!npc.offscreenWakePending) {
        npc.offscreenWakePending = true;
        npcOffscreenWorker.postMessage({
          type: "wake",
          index: npc.index,
          generation: npc.generation ?? 0,
        });
      }
    } else {
      npc.renderActive = true;
      npc.offscreenWakePending = false;
      if (!completePendingRecruitTeleport(npc)) teleportFailed = true;
    }
  }
  if (!teleportFailed) {
    showToast(`已傳送至座標 ${Math.round(x + worldHalfExtent)} · ${Math.round(z + worldHalfExtent)}。`);
  }
}

renderer.domElement.addEventListener("pointerdown", (event) => {
  if (!gameStarted || !godMapViewActive || event.button !== 0) return;
  godMapDragging = true;
  renderer.domElement.setPointerCapture(event.pointerId);
  document.body.classList.add("map-dragging");
});

renderer.domElement.addEventListener("pointermove", (event) => {
  if (!godMapDragging || !godMapViewActive) return;
  const mapHeight = Math.max(42, godMapViewDistance * 70);
  const worldUnitsPerPixel =
    (2 * mapHeight * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
    Math.max(window.innerHeight, 1);
  godMapCenterX = THREE.MathUtils.clamp(
    godMapCenterX - event.movementX * worldUnitsPerPixel,
    -worldHalfExtent,
    worldHalfExtent,
  );
  godMapCenterZ = THREE.MathUtils.clamp(
    godMapCenterZ - event.movementY * worldUnitsPerPixel,
    -worldHalfExtent,
    worldHalfExtent,
  );
  godMapProjectionDirty = true;
});

function stopGodMapDrag(event) {
  if (!godMapDragging) return;
  godMapDragging = false;
  document.body.classList.remove("map-dragging");
  if (event?.pointerId !== undefined && renderer.domElement.hasPointerCapture(event.pointerId)) {
    renderer.domElement.releasePointerCapture(event.pointerId);
  }
}

renderer.domElement.addEventListener("pointerup", stopGodMapDrag);
renderer.domElement.addEventListener("pointercancel", stopGodMapDrag);
renderer.domElement.addEventListener("dblclick", (event) => {
  event.preventDefault();
  teleportPlayerFromMap(event);
});

renderer.domElement.addEventListener("mousedown", (event) => {
  if (event.button === 2 && gameStarted && !godMapViewActive &&
      overlay.classList.contains("hidden") && !bannerPickerOpen && !recruitmentPickerOpen) {
    event.preventDefault();
    playerGuardHeld = true;
    return;
  }
  if (event.button === 0 && gameStarted && !godMapViewActive) {
    if (
      !mouseLookFallback &&
      document.pointerLockElement !== renderer.domElement &&
      typeof renderer.domElement.requestPointerLock === "function"
    ) {
      renderer.domElement.requestPointerLock()?.catch?.(handlePointerLockFailure);
    }
    if (playerEquipment.crossbow) firePlayerCrossbow();
    else attackWithPlayerSword();
  }
});
renderer.domElement.addEventListener("contextmenu", (event) => {
  if (gameStarted && !godMapViewActive) event.preventDefault();
});
window.addEventListener("mouseup", (event) => {
  if (event.button === 2) playerGuardHeld = false;
});

const preventActiveGamePageClose = (event) => {
  if (!gameStarted) return;
  event.preventDefault();
  event.returnValue = "";
};

window.addEventListener("keydown", (event) => {
  if (event.ctrlKey && !event.altKey && event.code === "KeyW") {
    event.preventDefault();
    event.stopImmediatePropagation();
    keys.delete("KeyW");
    return;
  }
  if (event.code === "F4" && thirdPersonTestMode) {
    event.preventDefault();
    if (event.repeat) return;
    const playerTestState = advancePlayerEnemyTestMode();
    if (gameStarted) syncOffscreenNPCWorld();
    showToast(
      playerTestState === "enemy-invulnerable"
        ? "敵對測試已啟用（玩家無敵）：所有敵人都會將玩家視為敵方。"
        : playerTestState === "enemy-vulnerable"
        ? "敵對測試：玩家現在可受傷。"
        : "敵對測試已停用：玩家恢復無敵且不再被視為敵方。",
    );
    return;
  }
  if (controlsDialog.open) return;
  if (event.code === "F6" && thirdPersonTestMode && !gameOver && !event.repeat) {
    event.preventDefault();
    if (settingsDialog.open) settingsDialog.close();
    finishTerritoryGame("victory");
    return;
  }
  if (event.code === "F7" && thirdPersonTestMode && !gameOver && !event.repeat) {
    event.preventDefault();
    if (settingsDialog.open) settingsDialog.close();
    finishTerritoryGame("test");
    return;
  }
  if (settingsDialog.open) return;
  if (recruitmentPickerOpen) {
    if (event.code === "Escape" || event.code === "KeyE") {
      event.preventDefault();
      closeRecruitmentPicker();
    }
    return;
  }
  if (bannerPickerOpen) {
    if (event.code === "Escape" || event.code === "KeyE") {
      event.preventDefault();
      closeCastleBannerPicker();
    }
    return;
  }
  if (event.code === "AltLeft" || event.code === "AltRight") {
    if (gameStarted) event.preventDefault();
    suppressPointerUnlockPause = true;
    window.clearTimeout(suppressPointerUnlockPauseTimer);
    if (thirdPersonView) orbitingThirdPerson = true;
  }
  if (event.code === "Escape" && gameStarted) {
    event.preventDefault();
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    }
    pauseGame();
    return;
  }
  if (event.code === "F3" && gameStarted && !event.repeat) {
    event.preventDefault();
    thirdPersonView = !thirdPersonView;
    if (thirdPersonView) {
      thirdPersonOrbitAngle = cameraAngle;
      thirdPersonOrbitPitch = THREE.MathUtils.clamp(cameraPitch, -0.75, 0.55);
    }
    showToast(thirdPersonView ? "已切換至第三人稱視角。" : "已切換至第一人稱視角。");
    return;
  }
  if (event.code === "KeyM" && gameStarted && !event.repeat) {
    event.preventDefault();
    setGodMapViewActive(!godMapViewActive);
    return;
  }
  if (event.code === "KeyE" && gameStarted && overlay.classList.contains("hidden") && !event.repeat) {
    event.preventDefault();
    if (startTowerLadderClimb()) return;
    if (interactWithLordChest()) return;
    const distanceToGate = Math.hypot(player.position.x, player.position.z + wallEdge);
    if (isPlayerWithinCentralGateInteractionRange(distanceToGate) && !gateDestroyed) {
      toggleGate();
    } else if (toggleOutlyingCastleGate(getNearbyOutlyingCastleGate())) {
      return;
    } else if (isCastleBannerAtCrosshair()) {
      openCastleBannerPicker();
    } else {
      interactWithCrosshairNPC();
    }
    return;
  }
  if (event.altKey && ["Digit1", "Numpad1"].includes(event.code)) {
    event.preventDefault();
    event.stopPropagation();
  }
  if (gameStarted && overlay.classList.contains("hidden") && !event.repeat) {
    if (event.code === "Digit1" || event.code === "Numpad1") {
      event.preventDefault();
      if (!playerEquipment.weaponsAcquired) {
        showToast("請先到領主大廳的寶箱領取劍與弩。");
        return;
      }
      if (playerSwordTransitionTimer > 0) return;
      playerEquipment.crossbow = false;
      playerSwordEquipped = !playerSwordEquipped;
      playerCombatant.weaponType = playerSwordEquipped ? 0 : -1;
      playerSwordTransitionDirection = playerSwordEquipped ? 1 : -1;
      playerSwordTransitionTimer = playerSwordTransitionDuration;
      showToast(playerSwordEquipped ? "正在拔劍。" : "正在將長劍收回左腰。");
      return;
    }
    if (event.code === "Digit2" || event.code === "Numpad2") {
      event.preventDefault();
      if (!playerEquipment.weaponsAcquired) {
        showToast("請先到領主大廳的寶箱領取劍與弩。");
        return;
      }
      if (playerSwordTransitionTimer > 0) return;
      const equipped = togglePlayerCrossbow(playerEquipment);
      playerCombatant.weaponType = equipped ? 2 : -1;
      if (equipped && playerSwordEquipped) {
        playerSwordEquipped = false;
        playerSwordTransitionDirection = -1;
        playerSwordTransitionTimer = playerSwordTransitionDuration;
      }
      playerAttackTimer = 0;
      updateSoldierTorchLights();
      showToast(equipped ? "已拿出弩，按滑鼠左鍵射擊。" : "已收起弩。");
      return;
    }
    if (event.code === "Digit0" || event.code === "Numpad0") {
      event.preventDefault();
      const equipped = togglePlayerTorch(playerEquipment);
      if (equipped && !playerSwordEquipped) playerCombatant.weaponType = -1;
      updateSoldierTorchLights();
      showToast(equipped ? "已拿出火把。" : "已收起火把。");
      return;
    }
    if (event.code === "Digit6" || event.code === "Numpad6") {
      event.preventDefault();
      if (!thirdPersonTestMode) {
        showToast("生成守軍僅限測試模式使用。");
        return;
      }
      spawnTestNPC("soldier");
      return;
    }
    if (event.code === "Digit7" || event.code === "Numpad7") {
      event.preventDefault();
      if (!thirdPersonTestMode) {
        showToast("生成強盜僅限測試模式使用。");
        return;
      }
      spawnTestNPC("bandit");
      return;
    }
    if (event.code === "Digit8" || event.code === "Numpad8") {
      event.preventDefault();
      if (!thirdPersonTestMode) {
        showToast("生成霜狼遠征軍僅限測試模式使用。");
        return;
      }
      spawnTestFrostwolfExpedition();
      return;
    }
  }
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
  }
  keys.add(event.code);
  if (
    event.code === "Space" &&
    gameStarted &&
    !godMapViewActive &&
    !towerLadderClimb &&
    canJumpFromGround(playerGrounded)
  ) {
    jumpVelocity = 8.8;
    playerGrounded = false;
  }
});

window.addEventListener("wheel", (event) => {
  if (!gameStarted || !godMapViewActive) return;
  event.preventDefault();
  const direction = Math.sign(event.deltaY);
  godMapViewDistance = THREE.MathUtils.clamp(
    godMapViewDistance + direction * 0.5,
    1.5,
    12,
  );
  godMapProjectionDirty = true;
}, { passive: false });

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
  if (event.code === "AltLeft" || event.code === "AltRight") {
    orbitingThirdPerson = false;
    if (
      gameStarted &&
      document.pointerLockElement !== renderer.domElement &&
      typeof renderer.domElement.requestPointerLock === "function"
    ) {
      renderer.domElement.requestPointerLock()?.catch?.(handlePointerLockFailure);
    }
    window.clearTimeout(suppressPointerUnlockPauseTimer);
    suppressPointerUnlockPauseTimer = window.setTimeout(() => {
      suppressPointerUnlockPause = false;
    }, 350);
  }
});
window.addEventListener("blur", () => {
  keys.clear();
  playerGuardHeld = false;
  orbitingThirdPerson = false;
  if (!gameStarted) document.body.classList.remove("game-active");
  window.clearTimeout(suppressPointerUnlockPauseTimer);
  suppressPointerUnlockPause = false;
});

window.enableThirdPersonTestMode = () => {
  setThirdPersonTestMode(true);
  showToast("測試模式已啟用；所有生成皆無數量限制，可重複按 6、7、8。");
};

window.disableThirdPersonTestMode = () => {
  castleExteriorAssaultTest.disable();
  setThirdPersonTestMode(false);
  thirdPersonView = false;
  showToast("測試模式已停用，已返回第一人稱視角。");
};

window.spawnWallPatrolProbe = (side = 0, direction = 1, startAlong = null) => {
  if (!thirdPersonTestMode || !gameStarted) return null;
  const normalizedSide = THREE.MathUtils.clamp(Math.round(side), 0, 3);
  const position =
    normalizedSide === 0 ? { x: startAlong ?? -wallEdge + 14, z: -wallEdge } :
    normalizedSide === 1 ? { x: startAlong ?? wallEdge - 14, z: wallEdge } :
    normalizedSide === 2 ? { x: wallEdge, z: startAlong ?? -wallEdge + 14 } :
    { x: -wallEdge, z: startAlong ?? wallEdge - 14 };
  const spawned = spawnFactionNPC(
    getFactionRole(castleOwner),
    position.x,
    position.z,
    {
      unlimited: true,
      groundY: wallTopY,
      aiState: "wall-patrol",
    },
  );
  if (!spawned) return null;
  const npc = [...npcCrowd]
    .reverse()
    .find((candidate) =>
      candidate.alive &&
      Math.abs(candidate.x - position.x) < 0.01 &&
      Math.abs(candidate.z - position.z) < 0.01 &&
      candidate.groundY >= wallTopY - 0.1
    );
  if (!npc) return null;
  npc.wallSide = normalizedSide;
  npc.wallPatrolDirection = direction >= 0 ? 1 : -1;
  npc.wallPatrolRouteIndex = -1;
  npc.patrolPause = 0;
  npc.wallPatrolProbe = true;
  return {
    index: npc.index,
    x: npc.x,
    z: npc.z,
    groundY: npc.groundY,
    wallSide: npc.wallSide,
  };
};

window.getWallPatrolProbeState = (index) => {
  const npc = npcCrowd[index];
  if (!npc || !thirdPersonTestMode) return null;
  const nearestNPC = npcCrowd
    .filter((other) => other !== npc && other.alive)
    .sort((left, right) =>
      Math.hypot(left.x - npc.x, left.z - npc.z) -
      Math.hypot(right.x - npc.x, right.z - npc.z)
    )[0];
  return {
    index: npc.index,
    alive: npc.alive,
    x: npc.x,
    y: npc.groundY,
    z: npc.z,
    moving: npc.moving,
    aiState: npc.aiState,
    wallSide: npc.wallSide,
    routeIndex: npc.wallPatrolRouteIndex,
    pathLength: npc.navPath.length,
    pending: npc.navPathPending,
    blocked: npc.navBlockedTimer,
    stuck: npc.navStuckTimer,
    targetX: npc.movementTargetX,
    targetZ: npc.movementTargetZ,
    stepWalkable:
      Number.isFinite(npc.movementTargetX) &&
      Number.isFinite(npc.movementTargetZ) &&
      isNPCNavigationStepWalkable(
        npc,
        npc.x,
        npc.z,
        npc.movementTargetX,
        npc.movementTargetZ,
      ),
    canReachTarget:
      Number.isFinite(npc.movementTargetX) &&
      Number.isFinite(npc.movementTargetZ) &&
      canNPCMoveTo(npc, npc.movementTargetX, npc.movementTargetZ),
    blockReason:
      Number.isFinite(npc.movementTargetX) &&
      Number.isFinite(npc.movementTargetZ)
        ? getNPCNavigationBlockReason(
            npc,
            npc.x,
            npc.z,
            npc.movementTargetX,
            npc.movementTargetZ,
          )
        : null,
    nearestNPC: nearestNPC ? {
      index: nearestNPC.index,
      x: nearestNPC.x,
      z: nearestNPC.z,
      groundY: nearestNPC.groundY,
      moving: nearestNPC.moving,
      aiState: nearestNPC.aiState,
      heading: nearestNPC.heading,
      distance: Math.hypot(nearestNPC.x - npc.x, nearestNPC.z - npc.z),
    } : null,
  };

};

window.simulateWallPatrolProbe = (index, seconds = 30) => {
  if (!thirdPersonTestMode) return [];
  const npc = npcCrowd[index];
  if (!npc?.wallPatrolProbe) return [];
  const samples = [];
  const step = 1 / 60;
  const frames = Math.ceil(seconds / step);
  for (let frame = 0; frame < frames; frame += 1) {
    npc.patrolPause = 0;
    updateWallPatrolDuty(npc, step);
    applyNPCSeparation(npc, step);
    syncNPCGroundHeight(npc);
    if (frame % 30 === 0) {
      samples.push({
        time: frame * step,
        x: npc.x,
        z: npc.z,
        moving: npc.moving,
        wallSide: npc.wallSide,
        routeIndex: npc.wallPatrolRouteIndex,
        blocked: npc.navBlockedTimer,
      });
    }
  }
  return samples;
};

window.addEventListener("pointerdown", () => {
  if (!gameStarted && overlay && !overlay.classList.contains("hidden")) {
    initializeWeaponAudio();
    rainWeather?.startAudio(weaponAudioContext, effectsVolume);
    startTitleMusic();
  }
}, { passive: true });
window.addEventListener("keydown", () => {
  if (!gameStarted && overlay && !overlay.classList.contains("hidden")) {
    initializeWeaponAudio();
    rainWeather?.startAudio(weaponAudioContext, effectsVolume);
    startTitleMusic();
  }
});

updateNPCViewDistanceControl(loadNPCViewDistance());
updateMusicVolumeControl(
  loadClampedNumber(localStorage, musicVolumeStorageKey, 0, 1, 0.5),
);
updateEffectsVolumeControl(
  loadClampedNumber(localStorage, effectsVolumeStorageKey, 0, 1, 0.5),
);
createControlsDialog({
  button: controlsButton,
  dialog: controlsDialog,
  close: controlsClose,
});
createSettingsDialog({
  button: settingsButton,
  dialog: settingsDialog,
  form: settingsForm,
  cancel: settingsCancel,
  error: settingsError,
  musicInput: musicVolumeInput,
  effectsInput: effectsVolumeInput,
  distanceInput: viewDistanceInput,
  musicValue: musicVolumeValue,
  effectsValue: effectsVolumeValue,
  distanceValue: viewDistanceValue,
  getSettings: () => ({ musicVolume, effectsVolume, viewDistance: npcViewDistance }),
  saveSettings(settings) {
    const musicSaved = saveNumber(localStorage, musicVolumeStorageKey, settings.musicVolume);
    const effectsSaved = saveNumber(localStorage, effectsVolumeStorageKey, settings.effectsVolume);
    const distanceSaved = saveNPCViewDistance(settings.viewDistance);
    if (!musicSaved || !effectsSaved || !distanceSaved) return false;
    const distanceChanged = npcViewDistance !== settings.viewDistance;
    updateMusicVolumeControl(settings.musicVolume);
    updateEffectsVolumeControl(settings.effectsVolume);
    updateNPCViewDistanceControl(settings.viewDistance);
    if (distanceChanged) updateNPCVisibility();
    startTitleMusic();
    return true;
  },
});
function updateSoldierTorchLights() {
  const cameraLightingDistance = 45;
  const nearbyTorchSoldiers = npcCrowd
    .filter((soldier) =>
      soldier.alive &&
      soldier.renderActive &&
      isNPCTorchCarrier(soldier, isCastleDefender(soldier)) &&
      nightStrength > 0.12 &&
      (soldier.torchDrawTimer || 0) > 0.01 &&
      Math.hypot(
        soldier.x - camera.position.x,
        soldier.groundY - camera.position.y,
        soldier.z - camera.position.z,
      ) <= cameraLightingDistance
    )
    .sort((left, right) =>
      (
        (left.x - camera.position.x) ** 2 +
        (left.groundY - camera.position.y) ** 2 +
        (left.z - camera.position.z) ** 2
      ) - (
        (right.x - camera.position.x) ** 2 +
        (right.groundY - camera.position.y) ** 2 +
        (right.z - camera.position.z) ** 2
      )
    )
    .slice(0, playerEquipment.torch ? 5 : 6);
  for (let index = 0; index < soldierTorchLights.length; index += 1) {
    const light = soldierTorchLights[index];
    if (index === 0 && playerEquipment.torch) {
      updatePlayerTorchLight();
      continue;
    }
    const soldier = nearbyTorchSoldiers[index - (playerEquipment.torch ? 1 : 0)];
    if (!soldier) {
      light.intensity = 0;
      light.userData.npcIndex = -1;
      continue;
    }
    light.userData.npcIndex = soldier.index;
    updateSoldierTorchLight(light, soldier);
  }
}

function updateSoldierTorchLight(light, soldier) {
  const progress = THREE.MathUtils.clamp(soldier.torchDrawTimer / 0.42, 0, 1);
  const reachT = THREE.MathUtils.smoothstep(progress, 0, 0.38);
  const liftT = THREE.MathUtils.smoothstep(progress, 0.38, 1);
  const localX = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(-0.3, -0.24, reachT),
    -0.31,
    liftT,
  );
  const localZ = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(-0.12, 0.02, reachT),
    -0.22,
    liftT,
  );
  const localY = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(0.82, 0.88, reachT),
    1.27,
    liftT,
  ) + 0.46;
  const cosine = Math.cos(soldier.heading);
  const sine = Math.sin(soldier.heading);
  light.userData.worldX = soldier.x + cosine * localX + sine * localZ;
  light.userData.worldY = soldier.groundY + localY;
  light.userData.worldZ = soldier.z - sine * localX + cosine * localZ;
  light.position.set(light.userData.worldX, light.userData.worldY, light.userData.worldZ);
  light.intensity = progress * nightStrength * 4.6;
}

function updateActiveSoldierTorchLights() {
  for (const light of soldierTorchLights) {
    const index = light.userData.npcIndex;
    if (index < 0 || index === PLAYER_COMBATANT_INDEX) continue;
    const npc = npcCrowd[index];
    if (!npc?.alive || !npc.renderActive ||
        !isNPCTorchCarrier(npc, isCastleDefender(npc))) {
      light.intensity = 0;
      light.userData.npcIndex = -1;
      continue;
    }
    updateSoldierTorchLight(light, npc);
  }
}

function updatePlayerTorchLight() {
  const light = soldierTorchLights[0];
  playerEquipmentVisuals.flame.getWorldPosition(playerTorchPosition);
  light.userData.npcIndex = PLAYER_COMBATANT_INDEX;
  light.userData.worldX = playerTorchPosition.x;
  light.userData.worldY = playerTorchPosition.y;
  light.userData.worldZ = playerTorchPosition.z;
  light.position.copy(playerTorchPosition);
  light.intensity = 12;
}

const npcMapMarkerPosition = new THREE.Vector3();
const visibleMapProjectileInfo = { shooter: null, kind: "" };
const visibleNPCMapMarkerOptions = {
  npcs: npcCrowd,
  projectiles: arrowProjectileSlots,
  projectileTrails: mapProjectileTrails,
  isVisible(npc) {
    return npc.renderActive && !npc.offscreenWakePending &&
      isPositionWithinNPCViewDistance(npc.x, npc.z, npc.groundY + npc.scale);
  },
  isProjectileVisible(projectile) {
    return isPositionWithinNPCViewDistance(projectile.x, projectile.z, projectile.y);
  },
  getProjectileInfo(projectile) {
    const shooter = getNPCCombatTarget(projectile.shooterIndex);
    if (!shooter) return null;
    visibleMapProjectileInfo.shooter = shooter;
    visibleMapProjectileInfo.kind = projectile.kind ??
      (shooter.isPlayer || projectile.gravity === 0 ? "bolt" : "arrow");
    return visibleMapProjectileInfo;
  },
  project(x, y, z) {
    return npcMapMarkerPosition.set(x, y, z).project(camera);
  },
  getColor(npc) {
    return getNPCFactionPennantColor(getNPCFaction(npc), selectedCastleBannerPattern);
  },
  getFactionLabel: getNPCFactionLabel,
};
let visibleNPCMapMarkerElapsed = 0.1;

function update(delta, failsafeDelta = delta) {
  getActivePlayerRecruitSiegeOrder();
  processFactionExpeditionInitialization(delta);
  advanceRefugeGateProtection(failsafeDelta);
  elapsed += delta;
  updatePlayerHealthRegeneration(delta);
  const audioStartedAt = performance.now();
  updateScheduledWeaponSounds();
  if (guardAlertAudio?.update(effectsVolume)) updateWeaponAudioListener();
  currentFrameSpikeMetrics.audioMs = performance.now() - audioStartedAt;
  frameSpikeReport.audioMs = Math.max(
    frameSpikeReport.audioMs,
    currentFrameSpikeMetrics.audioMs,
  );
  updateRainSchedule(delta);
  castleExteriorAssaultTest.update(delta);
  towerPlatformPlayerTest.update(delta);
  outlyingGarrisonMovementTest.update(delta);
  enemySightingNotificationCooldown = Math.max(
    0,
    enemySightingNotificationCooldown - delta,
  );
  playerSwordTransitionTimer = Math.max(0, playerSwordTransitionTimer - delta);
  playerAttackTimer = Math.max(0, playerAttackTimer - delta);
  playerAttackCooldown = Math.max(0, playerAttackCooldown - delta);
  fpsElapsed += delta;
  fpsFrames += 1;
  if (fpsElapsed >= 0.5) {
    const fps = Math.round(fpsFrames / fpsElapsed);
    const previousPixelRatio = renderPixelRatio;
    if (fps < 48 && renderPixelRatio > 1) {
      renderPixelRatio = Math.max(1, renderPixelRatio - 0.2);
    } else if (fps > 57 && renderPixelRatio < Math.min(window.devicePixelRatio || 1, 2)) {
      renderPixelRatio = Math.min(
        Math.min(window.devicePixelRatio || 1, 2),
        renderPixelRatio + 0.08,
      );
    }
    if (Math.abs(renderPixelRatio - previousPixelRatio) > 0.01) {
      renderer.setPixelRatio(renderPixelRatio);
    }
    fpsLabel.textContent = String(fps);
    fpsState.textContent = fps >= 55 ? "流暢" : fps >= 30 ? "正常" : "偏慢";
    fpsState.classList.toggle("warning", fps >= 30 && fps < 55);
    fpsState.classList.toggle("slow", fps < 30);
    fpsMeter.style.width = `${Math.min((fps / 60) * 100, 100)}%`;
    fpsMeter.classList.toggle("warning", fps >= 30 && fps < 55);
    fpsMeter.classList.toggle("slow", fps < 30);
    fpsElapsed = 0;
    fpsFrames = 0;
  }

  npcTorchLightElapsed += delta;
  if (npcTorchLightElapsed >= 0.1) {
    npcTorchLightElapsed = 0;
    updateSoldierTorchLights();
    centralTowerLadderTorches.lightPool.selectNearest(camera.position);
  }
  npcVisibilityElapsed += delta;
  if (npcVisibilityElapsed >= 0.2) {
    npcVisibilityElapsed = 0;
    const visibilityStartedAt = performance.now();
    updateNPCVisibility();
    currentFrameSpikeMetrics.visibilityMs =
      performance.now() - visibilityStartedAt;
    frameSpikeReport.visibilityMs = Math.max(
      frameSpikeReport.visibilityMs,
      currentFrameSpikeMetrics.visibilityMs,
    );
  }
  npcOffscreenSyncElapsed += delta;
  if (npcOffscreenSyncElapsed >= 0.5) {
    npcOffscreenSyncElapsed = 0;
    const offscreenSyncStartedAt = performance.now();
    syncOffscreenNPCWorld();
    currentFrameSpikeMetrics.offscreenSyncMs =
      performance.now() - offscreenSyncStartedAt;
    frameSpikeReport.offscreenSyncMs = Math.max(
      frameSpikeReport.offscreenSyncMs,
      currentFrameSpikeMetrics.offscreenSyncMs,
    );
  }
  npcCollisionGridElapsed += delta;
  if (npcCollisionGridElapsed >= 0.15) {
    npcCollisionGridElapsed = 0;
    const collisionGridStartedAt = performance.now();
    rebuildNPCCollisionGrid();
    currentFrameSpikeMetrics.collisionGridMs =
      performance.now() - collisionGridStartedAt;
    frameSpikeReport.collisionGridMs = Math.max(
      frameSpikeReport.collisionGridMs,
      currentFrameSpikeMetrics.collisionGridMs,
    );
  }
  combatantCacheElapsed += delta;
  if (combatantCacheElapsed >= 0.2) {
    combatantCacheElapsed = 0;
    const combatantCacheStartedAt = performance.now();
    refreshCombatantCaches();
    currentFrameSpikeMetrics.combatantCacheMs =
      performance.now() - combatantCacheStartedAt;
    frameSpikeReport.combatantCacheMs = Math.max(
      frameSpikeReport.combatantCacheMs,
      currentFrameSpikeMetrics.combatantCacheMs,
    );
  }
  updateVillageRefugeWorldState(delta);
  if (gameStarted) updateBanditRaidState();
  if (gameStarted) {
    factionExpeditionUpdateElapsed += delta;
    if (isCentralExpeditionGateOpen()) centralExpeditionOpenElapsed += delta;
    if (factionExpeditionUpdateElapsed >= 0.5) {
      updateBanditCampSchedules(factionExpeditionUpdateElapsed);
      if (!document.hidden) {
        const now = performance.now();
        const campDelta = banditCampReplenishmentLastTime === null
          ? 0
          : (now - banditCampReplenishmentLastTime) / 1000;
        banditCampReplenishmentLastTime = now;
        updateBanditCampReplenishment(campDelta);
        updateRecruitmentOfficerRespawn(now);
        updateSpecialistRespawns(now / 1000);
        updateCitizenReplenishment(campDelta);
        updatePlayerRecruitment(now);
      }
      initializeBanditCampMembers(factionExpeditionUpdateElapsed);
      updateFactionExpeditions(
        factionExpeditionUpdateElapsed,
        centralExpeditionOpenElapsed,
        isCentralExpeditionGateOpen(),
      );
      factionExpeditionUpdateElapsed = 0;
      centralExpeditionOpenElapsed = 0;
    }
  }
  updateGateThreatResponse(delta);
  updateSoldierPatrolPlanner(delta);
  if (gameStarted) {
    updateFactionSpawning(delta);
    updateOutlyingGarrisonReinforcements(delta);
  }
  for (const npc of npcCrowd) {
    if (!npc.renderActive && !npc.debugTestBot) continue;
    updateHandoffRecovery(npc, delta);
    if (delta > 0) {
      const smoothing = 1 - Math.exp(-delta / 0.15);
      npc.motionVelocityX += ((npc.x - npc.motionSampleX) / delta - npc.motionVelocityX) * smoothing;
      npc.motionVelocityZ += ((npc.z - npc.motionSampleZ) / delta - npc.motionVelocityZ) * smoothing;
    }
    npc.motionSampleX = npc.x;
    npc.motionSampleZ = npc.z;
  }
  npcBrainFrame += 1;
  const npcLoopStartedAt = performance.now();
  for (let index = 0; index < npcCrowd.length; index += 1) {
    const npc = npcCrowd[index];
    if (
      (
        !npc.renderActive &&
        !npc.debugTestBot
      ) ||
      npc.offscreenWakePending
    ) {
      updateNPCPathLine(npc);
      continue;
    }
    if (gameStarted && npc.factionExpedition) {
      updateExpeditionThoughtTimers(npc, delta);
    }
    const positionBeforeFrameX = npc.x;
    const positionBeforeFrameZ = npc.z;
    npc.brainDelta = (npc.brainDelta || 0) + delta;
    updateNPCAttackProgress(npc, delta);
    const runBrain = (npcBrainFrame + index) % 2 === 0;
    const playerCombat = npc.profession !== "recruiter" && (runBrain
      ? updateVisiblePlayerCombat(npc, npc.brainDelta)
      : npc.targetIndex === PLAYER_COMBATANT_INDEX);
    if (playerCombat) {
      if (runBrain) npc.brainDelta = 0;
      applyNPCSeparation(npc, delta);
    } else if (updateVisibleFactionExpedition(npc, delta)) {
      if (npc.targetCastleId && npc.targetCastleId !== "central") {
        npc.brainDelta = 0;
      }
      applyNPCSeparation(npc, delta);
    } else {
      if (runBrain) {
        const brainUpdateStartedAt = performance.now();
        updateNPCBrain(npc, npc.brainDelta);
        const brainDuration =
          performance.now() - brainUpdateStartedAt;
        if (npc.debugTestBot) {
          castleExteriorAssaultTest.recordBrainUpdate(
            npc,
            brainDuration,
          );
        }
        npc.brainDelta = 0;
      }
      applyNPCSeparation(npc, delta);
    }
    if (
      npc.factionExpedition &&
      npc.targetCastleId === "central"
    ) {
      const frameDisplacement = Math.hypot(
        npc.x - positionBeforeFrameX,
        npc.z - positionBeforeFrameZ,
      );
      const maximumFrameDisplacement =
        Math.max(
          0.12,
          (getNPCMovementSpeed(npc) + 0.8) * delta,
        );
      if (frameDisplacement > maximumFrameDisplacement) {
        const previousX = npc.x;
        const previousZ = npc.z;
        const ratio = maximumFrameDisplacement / frameDisplacement;
        npc.x =
          positionBeforeFrameX +
          (npc.x - positionBeforeFrameX) * ratio;
        npc.z =
          positionBeforeFrameZ +
          (npc.z - positionBeforeFrameZ) * ratio;
        updateNPCCollisionGridPosition(npc, previousX, previousZ);
      }
    }
    updateVisibleStuckFailsafe(npc, failsafeDelta);
    constrainCentralWallRangedEngagement(npc);
    syncNPCGroundHeight(npc);
    updateNPCPathLine(npc);
    if (gameStarted) {
      updateNPCTorch(npc, delta, nightStrength, isCastleDefender(npc));
    }
    if (!npc.moving) npc.movementState = "idle";
    if (godMapViewActive && !thirdPersonTestMode) continue;
    const running = npc.movementState === "run";
    const fastWalking = npc.movementState === "fast-walk";
    const animationSpeed = running
      ? npcRunAnimationSpeedMultiplier * 1.15
      : fastWalking ? npcRunAnimationSpeedMultiplier : 1;
    const bob = npc.alive && npc.moving
      ? Math.sin(elapsed * (running || fastWalking ? 5 : 3) + npc.phase) *
        (running || fastWalking ? 0.04 : 0.025)
      : 0;
    const walk = npc.moving
      ? Math.sin(elapsed * 6 * animationSpeed + npc.phase) *
        (running || fastWalking ? 1.1 : 1)
      : 0;
    updateNPCInstances(index, npc, bob, walk, delta);
  }
  updateActiveSoldierTorchLights();
  updateNPCProjectiles(delta);
  updateMapProjectileTrails(delta);
  updateGateRocks(delta);
  updateBloodParticles(delta);
  applyPendingGateDamage();
  currentFrameSpikeMetrics.npcLoopMs =
    performance.now() - npcLoopStartedAt;
  frameSpikeReport.npcLoopMs = Math.max(
    frameSpikeReport.npcLoopMs,
    currentFrameSpikeMetrics.npcLoopMs,
  );

  const previousPlayerX = player.position.x;
  const previousPlayerY = player.position.y;
  const previousPlayerZ = player.position.z;
  if (gameStarted && !godMapViewActive && !bannerPickerOpen && !recruitmentPickerOpen) {
    const currentSurface = getPlayerSurfaceHeight(player.position.x, player.position.z, player.position.y);
    const grounded = playerGrounded;
    forward.set(-Math.sin(cameraAngle), 0, -Math.cos(cameraAngle));
    right.set(Math.cos(cameraAngle), 0, -Math.sin(cameraAngle));
    moveDirection.set(0, 0, 0);
    if (keys.has("KeyW") || keys.has("ArrowUp")) moveDirection.add(forward);
    if (keys.has("KeyS") || keys.has("ArrowDown")) moveDirection.sub(forward);
    if (keys.has("KeyD") || keys.has("ArrowRight")) moveDirection.add(right);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) moveDirection.sub(right);
    if (!towerLadderClimb && moveDirection.lengthSq() > 0) {
      moveDirection.normalize();
      const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 8.2 : 5.4;
      const step = speed * delta;
      const nextX = THREE.MathUtils.clamp(player.position.x + moveDirection.x * step, -playerLimit, playerLimit);
      const nextZ = THREE.MathUtils.clamp(player.position.z + moveDirection.z * step, -playerLimit, playerLimit);
      const canMoveTo = (x, z) => {
        let previousSampleY = player.position.y;
        for (let sample = 1; sample <= 8; sample += 1) {
          const progress = sample / 8;
          const sampleX = THREE.MathUtils.lerp(player.position.x, x, progress);
          const sampleZ = THREE.MathUtils.lerp(player.position.z, z, progress);
          const sampleSurface = getPlayerSurfaceHeight(sampleX, sampleZ, previousSampleY);
          if (
            grounded &&
            sampleSurface > previousSampleY + stairRiser + 0.05
          ) {
            return false;
          }
          const sampleY = grounded
            ? Math.max(previousSampleY, sampleSurface)
            : player.position.y;
          if (hitsPlayerObstacle(sampleX, sampleZ, sampleY)) return false;
          previousSampleY = sampleY;
        }
        return true;
      };
      if (canMoveTo(nextX, nextZ)) {
        player.position.set(nextX, player.position.y, nextZ);
      } else if (canMoveTo(nextX, player.position.z)) {
        player.position.x = nextX;
      } else if (canMoveTo(player.position.x, nextZ)) {
        player.position.z = nextZ;
      }
      if (grounded) {
        const nextSurface = getPlayerSurfaceHeight(player.position.x, player.position.z, player.position.y);
        if (
          nextSurface >= player.position.y - stairRiser - 0.05 &&
          nextSurface <= player.position.y + stairRiser + 0.05
        ) {
          player.position.y = nextSurface;
        }
      }
    }
    player.position.x = THREE.MathUtils.clamp(player.position.x, -playerLimit, playerLimit);
    player.position.z = THREE.MathUtils.clamp(player.position.z, -playerLimit, playerLimit);
  }
  if (gameStarted && !bannerPickerOpen && !recruitmentPickerOpen) {
    const groundHeight = getPlayerSurfaceHeight(player.position.x, player.position.z, player.position.y);
    if (
      !towerLadderClimb &&
      (jumpVelocity > 0 || player.position.y > groundHeight + 0.02)
    ) {
      const startY = player.position.y;
      const proposedY = player.position.y + jumpVelocity * delta;
      const nextY = jumpVelocity <= 0 ? Math.max(groundHeight, proposedY) : proposedY;
      const resolvedY = resolvePlayerVerticalMotion(player.position.x, player.position.z, startY, nextY);
      player.position.y = resolvedY;
      const landed = jumpVelocity <= 0 && Math.abs(resolvedY - groundHeight) <= 0.001;
      if (landed) {
        playerGrounded = true;
        jumpVelocity = 0;
      } else if (resolvedY !== nextY) {
        playerGrounded = nextY < startY;
        jumpVelocity = 0;
      } else {
        playerGrounded = false;
        jumpVelocity -= 20 * delta;
      }
    } else if (!towerLadderClimb) {
      player.position.y = groundHeight;
      playerGrounded = true;
    }
  }
  if (gameStarted && !godMapViewActive && !bannerPickerOpen && !recruitmentPickerOpen) {
    if (!towerLadderClimb && moveDirection.lengthSq() > 0) {
      pushNPCsFromPlayer(moveDirection.x, moveDirection.z);
      const onStairRoute =
        getStairSurfaceHeight(player.position.x, player.position.z) !== null ||
        getStairSurfaceHeight(previousPlayerX, previousPlayerZ) !== null;
      if (
        !onStairRoute &&
        hitsNPC(
          player.position.x,
          player.position.z,
          player.position.y,
          playerCollisionHeight,
          playerCollisionRadius,
        )
      ) {
        player.position.set(previousPlayerX, previousPlayerY, previousPlayerZ);
        pushNPCsFromPlayer(-moveDirection.x, -moveDirection.z);
      }
    }
  }
  updateTowerLadderClimb(delta);
  updatePlayerCombatMotion(playerCombatant, previousPlayerX, previousPlayerZ, delta);

  updateGate(delta);
  if (!thirdPersonView && !godMapViewActive) {
    playerFacingAngle = cameraAngle;
  }
  player.rotation.y = playerFacingAngle;
  const playerWalk = moveDirection.lengthSq() > 0
    ? Math.sin(elapsed * 8) * 0.42
    : 0;
  const swordTransitionProgress = playerSwordTransitionTimer > 0
    ? 1 - playerSwordTransitionTimer / playerSwordTransitionDuration
    : 1;
  const swordReach = playerSwordTransitionTimer > 0
    ? Math.sin(swordTransitionProgress * Math.PI)
    : 0;
  const drawHandLength = 1 + swordReach * 0.72;
  const swordInHand = playerSwordTransitionTimer > 0
    ? playerSwordTransitionDirection > 0
      ? swordTransitionProgress >= 0.4
      : swordTransitionProgress < 0.6
    : playerSwordEquipped;
  playerSwordSheath.visible = playerEquipment.weaponsAcquired;
  playerSheathedSwordGuard.visible = !swordInHand;
  playerSheathedSwordGrip.visible = !swordInHand;
  const sheathingAim =
    playerSwordTransitionDirection < 0
      ? THREE.MathUtils.smoothstep(
          swordTransitionProgress,
          0.22,
          0.68,
        )
      : THREE.MathUtils.smoothstep(
          swordTransitionProgress,
          0.38,
          0.9,
        );
  const swordSheathAngle = playerSwordTransitionDirection < 0
    ? sheathingAim
    : 1 - sheathingAim;
  playerSword.rotation.set(
    THREE.MathUtils.lerp(-Math.PI / 2, -0.36, swordSheathAngle),
    THREE.MathUtils.lerp(Math.PI / 2, -Math.PI / 2 - 0.08, swordSheathAngle),
    THREE.MathUtils.lerp(0, Math.PI + 0.42, swordSheathAngle),
  );
  playerLegs[0].rotation.x = playerWalk;
  playerLegs[1].rotation.x = -playerWalk;
  playerArms[0].rotation.set(-playerWalk * 0.72, 0, -0.14);
  const attackProgress = playerAttackTimer > 0
    ? 1 - playerAttackTimer / 0.42
    : 1;
  const windup = playerAttackTimer > 0
    ? THREE.MathUtils.smoothstep(attackProgress, 0, 0.28)
    : 0;
  const cut = playerAttackTimer > 0
    ? THREE.MathUtils.smoothstep(attackProgress, 0.28, 0.68)
    : 0;
  const recover = playerAttackTimer > 0
    ? THREE.MathUtils.smoothstep(attackProgress, 0.68, 1)
    : 0;
  const strikeX =
    windup * 1.35 +
    cut * 1.05 -
    recover * 2.4;
  const strikeZ =
    windup * 1.15 -
    cut * 2.7 +
    recover * 1.55;
  playerArms[1].rotation.x = playerWalk * 0.72 + strikeX - swordReach * 0.72;
  playerArms[1].rotation.z = 0.07 + strikeZ - swordReach * 1.18;
  playerArms[1].rotation.y =
    windup * 0.12 - cut * 0.3 + recover * 0.18 - swordReach * 0.82;
  const playerGuarding = isPlayerGuarding();
  if (playerGuarding) {
    playerArms[1].rotation.set(-1.05, 0.18, -0.75);
    playerSword.rotation.set(-0.4, 0, 0.65);
  }
  const crossbowInHand = playerEquipment.crossbow && playerSwordTransitionTimer <= 0;
  const firstPersonEquipment = !thirdPersonView && !godMapViewActive;
  playerSword.visible = swordInHand && !(firstPersonEquipment && playerGuarding);
  setPlayerArmPartsVisible(playerArmParts, thirdPersonView);
  playerEquipmentVisuals.viewGuardSword.visible = firstPersonEquipment && playerGuarding;
  playerEquipmentVisuals.crossbow.visible = crossbowInHand && !firstPersonEquipment;
  playerEquipmentVisuals.viewCrossbow.visible = crossbowInHand && firstPersonEquipment;
  playerEquipmentVisuals.torch.visible = playerEquipment.torch && !firstPersonEquipment;
  playerEquipmentVisuals.viewTorch.visible = playerEquipment.torch && firstPersonEquipment;
  if (crossbowInHand) {
    playerArms[0].rotation.set(1.2, 0, -0.3);
    playerArms[1].rotation.set(1.2, 0, 0.3);
  } else if (playerEquipment.torch) {
    playerArms[0].rotation.x = 0.32;
  }
  if (playerEquipment.torch) playerEquipmentVisuals.updateFlame(elapsed);
  playerArms[0].scale.y = lordLimbLengthScale;
  playerArms[1].scale.y = lordLimbLengthScale * drawHandLength;
  if (crossbowInHand && thirdPersonView && !godMapViewActive) {
    playerEquipmentVisuals.poseCrossbowArms();
    playerEquipmentVisuals.restoreTorchParent();
  } else if (playerEquipment.torch && thirdPersonView && !godMapViewActive) {
    playerEquipmentVisuals.poseTorchArm(lordLimbLengthScale);
  } else {
    playerEquipmentVisuals.restoreTorchParent();
  }
  playerSword.scale.x = 1;
  playerSword.scale.y = 1 / (lordLimbLengthScale * drawHandLength);
  if (playerSwordTransitionTimer <= 0) {
    playerSword.position.set(0, -0.54, -0.14);
  }
  if (playerGuarding && thirdPersonView && !godMapViewActive) {
    playerEquipmentVisuals.poseSwordGuard(playerHands[1], playerSwordGrip, lordLimbLengthScale);
  }
  player.rotation.y = playerFacingAngle;
  if (playerEquipment.torch) updatePlayerTorchLight();
  lordTorso.rotation.y = cut * 0.06 * (1 - recover) -
    swordReach * playerSwordTransitionDirection * 0.05;
  lordCape.rotation.z = cut * 0.04 * (1 - recover);
  lordCape.rotation.x = 0.08 + (moveDirection.lengthSq() > 0 ? 0.12 : 0);
  coordinatesLabel.textContent = `${String(Math.round(player.position.x + worldHalfExtent)).padStart(4, "0")} · ${String(Math.round(player.position.z + worldHalfExtent)).padStart(4, "0")}`;
  const heading =
    ((THREE.MathUtils.radToDeg(-cameraAngle) % 360) + 360) % 360;
  const directionIndex = Math.round(heading / 90) % 4;
  const direction = ["北", "東", "南", "西"][directionIndex];
  headingLabel.textContent = direction;
  headingIndicator.setAttribute("aria-label", direction);
  mapPlayerMarker.hidden = !godMapViewActive;
  mapCastleMarker.hidden = !godMapViewActive;
  for (const { marker } of outlyingCastleMapMarkers) {
    marker.hidden = !godMapViewActive;
  }
  if (godMapViewActive) {
    const mapHeight = godMapViewDistance * 70;
    player.visible = false;
    camera.up.set(0, 0, -1);
    camera.position.set(
      godMapCenterX,
      Math.max(42, mapHeight),
      godMapCenterZ,
    );
    camera.lookAt(godMapCenterX, 0, godMapCenterZ + 0.01);
  } else if (thirdPersonView) {
    player.visible = true;
    camera.position.set(
      player.position.x + Math.sin(thirdPersonOrbitAngle) * 4,
      player.position.y + 4.05 - thirdPersonOrbitPitch * 2.4,
      player.position.z + Math.cos(thirdPersonOrbitAngle) * 4,
    );
    camera.lookAt(
      player.position.x,
      player.position.y + 2.05 * lordHeightScale + thirdPersonOrbitPitch * 2.4,
      player.position.z,
    );
  } else {
    player.visible = true;
    camera.position.set(
      player.position.x - Math.sin(cameraAngle) * 0.28,
      player.position.y + 1.95 * lordHeightScale,
      player.position.z - Math.cos(cameraAngle) * 0.28,
    );
    camera.rotation.set(cameraPitch, cameraAngle, 0, "YXZ");
  }
  camera.updateMatrixWorld(true);
  if (godMapViewActive) {
    const markerPosition = new THREE.Vector3(player.position.x, 0, player.position.z);
    markerPosition.project(camera);
    const screenX = (markerPosition.x * 0.5 + 0.5) * window.innerWidth;
    const screenY = (-markerPosition.y * 0.5 + 0.5) * window.innerHeight;
    mapPlayerMarker.style.left = `${screenX}px`;
    mapPlayerMarker.style.top = `${screenY}px`;
    mapPlayerMarker.style.transform = `translate(-50%, -50%) rotate(${THREE.MathUtils.radToDeg(-playerFacingAngle)}deg)`;
    const castleMarkerPosition = new THREE.Vector3(
      castleCenter.x,
      castleWallHeight + 1,
      castleCenter.z,
    ).project(camera);
    mapCastleMarker.style.left =
      `${(castleMarkerPosition.x * 0.5 + 0.5) * window.innerWidth}px`;
    mapCastleMarker.style.top =
      `${(-castleMarkerPosition.y * 0.5 + 0.5) * window.innerHeight}px`;
    for (const { castle, marker } of outlyingCastleMapMarkers) {
      const outlyingMarkerPosition = new THREE.Vector3(
        castle.hallMarker.x,
        castle.hallMarker.y,
        castle.hallMarker.z,
      ).project(camera);
      const onMap =
        outlyingMarkerPosition.z >= -1 &&
        outlyingMarkerPosition.z <= 1 &&
        Math.abs(outlyingMarkerPosition.x) <= 1.08 &&
        Math.abs(outlyingMarkerPosition.y) <= 1.08;
      marker.hidden = !onMap;
      if (!onMap) continue;
      marker.style.left =
        `${(outlyingMarkerPosition.x * 0.5 + 0.5) * window.innerWidth}px`;
      marker.style.top =
        `${(-outlyingMarkerPosition.y * 0.5 + 0.5) * window.innerHeight}px`;
    }
  }
  if (godMapViewActive && thirdPersonTestMode) {
    visibleNPCMapMarkerElapsed = 0.1;
    npcMapMarkers.update({
      active: true,
      npcs: npcCrowd,
      projectiles: arrowProjectileSlots,
      projectileTrails: mapProjectileTrails,
      project(x, y, z) {
        return new THREE.Vector3(x, y, z).project(camera);
      },
      getColor(npc) {
        return getNPCFactionPennantColor(
          getNPCFaction(npc),
          selectedCastleBannerPattern,
        );
      },
      getFactionLabel: getNPCFactionLabel,
      getProjectileInfo(projectile) {
        const shooter = npcCrowd[projectile.shooterIndex];
        if (!shooter) return null;
        return {
          shooter,
          kind: shooter.weaponType === 2 ? "bolt" : "arrow",
        };
      },
    });
  } else if (godMapViewActive) {
    if (godMapProjectionDirty) {
      npcMapMarkers.updatePositions(visibleNPCMapMarkerOptions.project);
      godMapProjectionDirty = false;
    }
    visibleNPCMapMarkerElapsed += delta;
    if (visibleNPCMapMarkerElapsed >= 0.1) {
      visibleNPCMapMarkerElapsed = 0;
      npcMapMarkers.updateVisible(visibleNPCMapMarkerOptions);
    }
  } else {
    visibleNPCMapMarkerElapsed = 0.1;
    npcMapMarkers.hide();
  }
  crosshairNPCIndex = gameStarted && !bannerPickerOpen && !recruitmentPickerOpen ? findNPCAtCrosshair()?.index ?? -1 : -1;
  castleBannerFocused = isCastleBannerAtCrosshair();
  updateInteractionPrompt();
  skyAnchor.position.copy(player.position);
  skyAnchor.position.y = 0;
  updateDayNight(elapsed, rainActive);
  rainWeather?.update(
    delta,
    camera.position,
    rainActive && !godMapViewActive,
  );
  const thoughtsStartedAt = performance.now();
  drawThoughtBubbles();
  currentFrameSpikeMetrics.thoughtsMs =
    performance.now() - thoughtsStartedAt;
  frameSpikeReport.thoughtsMs = Math.max(
    frameSpikeReport.thoughtsMs,
    currentFrameSpikeMetrics.thoughtsMs,
  );
}

function animate() {
  requestAnimationFrame(animate);
  const frameStartedAt = performance.now();
  const frameGapMs = frameStartedAt - previousFrameStartedAt;
  previousFrameStartedAt = frameStartedAt;
  const delta = Math.min(clock.getDelta(), 0.04);
  if (gamePaused) return;
  for (const key of Object.keys(currentFrameSpikeMetrics)) {
    currentFrameSpikeMetrics[key] = 0;
  }
  const updateStartedAt = performance.now();
  update(delta, Math.min(2, Math.max(0, frameGapMs / 1000)));
  const updateDuration = performance.now() - updateStartedAt;
  const renderStartedAt = performance.now();
  renderer.render(scene, camera);
  const renderDuration = performance.now() - renderStartedAt;
  frameSpikeReport.samples += 1;
  frameSpikeReport.updateMs = Math.max(frameSpikeReport.updateMs, updateDuration);
  frameSpikeReport.renderSubmitMs = Math.max(
    frameSpikeReport.renderSubmitMs,
    renderDuration,
  );
  if (updateDuration + renderDuration > 20 || frameGapMs > 30) {
    frameSpikeReport.spikes.push({
      elapsed,
      frameGapMs: Number(frameGapMs.toFixed(2)),
      updateMs: Number(updateDuration.toFixed(2)),
      renderSubmitMs: Number(renderDuration.toFixed(2)),
      npcLoopMs: Number(currentFrameSpikeMetrics.npcLoopMs.toFixed(2)),
      thoughtsMs: Number(currentFrameSpikeMetrics.thoughtsMs.toFixed(2)),
      audioMs: Number(currentFrameSpikeMetrics.audioMs.toFixed(2)),
      visibilityMs: Number(currentFrameSpikeMetrics.visibilityMs.toFixed(2)),
      offscreenSyncMs: Number(currentFrameSpikeMetrics.offscreenSyncMs.toFixed(2)),
      collisionGridMs: Number(currentFrameSpikeMetrics.collisionGridMs.toFixed(2)),
      combatantCacheMs: Number(currentFrameSpikeMetrics.combatantCacheMs.toFixed(2)),
      renderCalls: renderer.info.render.calls,
      renderTriangles: renderer.info.render.triangles,
      renderLines: renderer.info.render.lines,
      renderPoints: renderer.info.render.points,
      geometries: renderer.info.memory.geometries,
      godMapViewActive,
      thirdPersonView,
      pixelRatio: renderPixelRatio,
      cameraX: Number(camera.position.x.toFixed(2)),
      cameraY: Number(camera.position.y.toFixed(2)),
      cameraZ: Number(camera.position.z.toFixed(2)),
      sunlightShadow: sunlight.castShadow,
      moonlightShadow: moonlight.castShadow,
      aliveNPCs: npcCrowd.reduce(
        (count, npc) => count + (npc.alive ? 1 : 0),
        0,
      ),
    });
    if (frameSpikeReport.spikes.length > 30) {
      frameSpikeReport.spikes.shift();
    }
  }
}

window.getFrameSpikeReport = () => ({
  updateMs: Number(frameSpikeReport.updateMs.toFixed(2)),
  npcLoopMs: Number(frameSpikeReport.npcLoopMs.toFixed(2)),
  thoughtsMs: Number(frameSpikeReport.thoughtsMs.toFixed(2)),
  audioMs: Number(frameSpikeReport.audioMs.toFixed(2)),
  visibilityMs: Number(frameSpikeReport.visibilityMs.toFixed(2)),
  offscreenSyncMs: Number(frameSpikeReport.offscreenSyncMs.toFixed(2)),
  collisionGridMs: Number(frameSpikeReport.collisionGridMs.toFixed(2)),
  combatantCacheMs: Number(frameSpikeReport.combatantCacheMs.toFixed(2)),
  renderSubmitMs: Number(frameSpikeReport.renderSubmitMs.toFixed(2)),
  samples: frameSpikeReport.samples,
  spikes: [...frameSpikeReport.spikes],
});
window.getOffscreenWorkerDebugReport = () =>
  npcOffscreenWorkerDebugReport
    ? { ...npcOffscreenWorkerDebugReport }
    : null;
window.getBanditCampDebugReport = () =>
  banditCamps.map((camp) => ({
    id: camp.id,
    x: camp.x,
    z: camp.z,
    phase: camp.schedule.phase,
    raidElapsed: camp.schedule.raidElapsed,
    target: camp.schedule.target
      ? { ...camp.schedule.target }
      : null,
    orderRevision: camp.orderRevision,
    members: camp.members.map((member) => {
      const npc = npcCrowd[member.index];
      return {
        index: member.index,
        generation: member.generation,
        raiding: member.raiding,
        alive: npc?.alive ?? false,
        renderActive: npc?.renderActive ?? false,
        wakePending: npc?.offscreenWakePending ?? false,
        mode: npc?.banditCampMode ?? null,
        orderRevision: npc?.campOrderRevision ?? null,
        campX: npc?.campX ?? null,
        campZ: npc?.campZ ?? null,
        raidTargetX: npc?.campRaidVillageX ?? null,
        raidTargetZ: npc?.campRaidVillageZ ?? null,
        currentOrderMode: npc?.campCurrentOrder?.banditCampMode ?? null,
        pendingOrderMode: npc?.campPendingOrder?.banditCampMode ?? null,
        aiState: npc?.aiState ?? null,
        x: npc?.x ?? null,
        z: npc?.z ?? null,
        goalX: npc?.goalX ?? null,
        goalZ: npc?.goalZ ?? null,
        movementTargetX: npc?.movementTargetX ?? null,
        movementTargetZ: npc?.movementTargetZ ?? null,
        navTargetX: npc?.navTargetX ?? null,
        navTargetZ: npc?.navTargetZ ?? null,
        navRetryTimer: npc?.navRetryTimer ?? null,
        navPathPending: npc?.navPathPending ?? false,
        navPathLength: npc?.navPath?.length ?? 0,
        moving: npc?.moving ?? false,
        taskPhase: npc?.taskPhase ?? null,
        campTaskPhase: npc?.campTaskPhase ?? null,
      };
    }),
  }));
window.resetFrameSpikeReport = () => {
  frameSpikeReport.updateMs = 0;
  frameSpikeReport.npcLoopMs = 0;
  frameSpikeReport.thoughtsMs = 0;
  frameSpikeReport.audioMs = 0;
  frameSpikeReport.visibilityMs = 0;
  frameSpikeReport.offscreenSyncMs = 0;
  frameSpikeReport.collisionGridMs = 0;
  frameSpikeReport.combatantCacheMs = 0;
  frameSpikeReport.renderSubmitMs = 0;
  frameSpikeReport.samples = 0;
  frameSpikeReport.spikes.length = 0;
};

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(renderPixelRatio);
  resizeThoughtCanvas();
});

await window.updateLoadingProgress(7, "正在編譯場景");
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
await window.updateLoadingProgress(8, "領地載入完成");
loading.classList.add("done");
startTitleMusic();
animate();
