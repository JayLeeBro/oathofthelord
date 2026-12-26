export const storageKeys = Object.freeze({
  castleBanner: "oath-of-the-lord:castle-banner",
  musicVolume: "oath-of-the-lord:music-volume",
  effectsVolume: "oath-of-the-lord:effects-volume",
  npcViewDistance: "oath-of-the-lord:npc-view-distance",
});

export const viewDistance = Object.freeze({
  minimum: 50,
  maximum: 300,
  default: 100,
  storageKey: storageKeys.npcViewDistance,
});

export const population = Object.freeze({
  soldiers: 27,
  wallPatrolSoldiers: 12,
  citizens: 20,
  castleCitizens: 5,
  villageCitizens: 15,
  artisans: 1,
  chefs: 1,
  bandits: 50,
  soldierMeleeLimit: 15,
  soldierRangedLimit: 12,
  testSpawnCapacity: 280,
});

export const banditCamp = Object.freeze({
  initialMinimum: 5,
  maximum: 8,
});

export const siege = Object.freeze({
  soldierSpawnMinSeconds: 15,
  soldierSpawnMaxSeconds: 60,
  banditSpawnMinSeconds: 15,
  banditSpawnMaxSeconds: 180,
  banditSpawnChance: 0.65,
  gateAttackColumns: 10,
  gateAttackSlotSpacing: 0.85,
  gateAttackRankSpacing: 0.9,
  castleAttackColumns: 6,
  castleAttackSlotSpacing: 1.05,
  castleAttackRankSpacing: 1.15,
  gateRockCapacity: 24,
  gateRockDamage: 40,
  gateRockCooldown: Object.freeze([2.4, 3.8]),
  gateRockDefenderLimit: 2,
  gateMaxHealth: 500,
  gateDefense: 6,
  gateAnimationDamping: 1.1,
  gateHitAnimationDuration: 0.42,
  gateAlertDuration: 18,
  gateRepairDuration: 12,
  gateCloseDuration: 3.2,
  castleMaxHealth: 500,
  factionSpawning: Object.freeze({
    lord: Object.freeze({
      meleeLimit: 15,
      rangedLimit: 12,
      defenderSpawnMinSeconds: 15,
      defenderSpawnMaxSeconds: 60,
      attackWaveMinSize: 3,
      attackWaveMaxSize: 8,
    }),
    bandit: Object.freeze({
      meleeLimit: 18,
      rangedLimit: 9,
      defenderSpawnMinSeconds: 20,
      defenderSpawnMaxSeconds: 75,
      attackWaveMinSize: 3,
      attackWaveMaxSize: 12,
    }),
  }),
});

export const world = Object.freeze({
  halfExtent: 1000,
  playerLimit: 980,
  fortificationScale: 0.4,
  gateScale: 0.75,
  fortificationFootprintScale: 0.25,
  npcAreaScale: 0.65,
  banditSpawnMinDistance: 38,
  banditSpawnMaxDistance: 48,
  hillPlateauRadius: 49,
  hillSlopeEndRadius: 144,
  hillOuterDepth: 16,
});

export const combat = Object.freeze({
  playerDefense: 5,
  playerMaxHealth: 160,
  npcMaxHealth: 100,
  npcArmorMaxHealth: Object.freeze([100, 120, 150]),
  npcDefaultDefense: 0,
  wallRangedDayVisionRange: 50,
  illuminatedVisibilityRange: 20,
  nightVisionReduction: 20,
  rangedHeightBonusPerMeter: 2.5,
  soldierArmorDefense: Object.freeze([1, 2, 3]),
  shieldDefenseBonus: 1,
  npcWeaponAttackBonus: Object.freeze([12, 12, 15, 12]), // sword, spear, crossbow, bow
  npcSpearHeavyArmorBonus: 2,
  npcSpearMountedBonus: 3,
  attackDuration: 0.5,
  corpseLifetime: 300,
  movementSpeedMultiplier: 1.3,
  runSpeedMultiplier: 1.75,
  sprintSpeedMultiplier: 1.75 * 1.5,
  runAnimationSpeedMultiplier: 1.65,
  collisionRadius: 0.4,
  collisionHeight: 1.8,
  obstaclePadding: 0.18,
  separationDistance: 0.36,
  stuckDuration: 3,
  stuckDisplacement: 0.2,
});

export const characterScale = Object.freeze({
  lordHeight: 0.92,
  lordTorsoHeight: 0.82,
  lordLimbLength: 1.12,
  playerCollisionRadius: 0.4,
  playerCollisionHeight: 1.7,
});

export const npcRunStates = Object.freeze([
  "approach",
  "assault",
  "engage",
  "follow-player",
  "flee",
  "close-gate",
  "open-gate",
  "move-to-gate-guard",
  "return-to-garrison",
  "gate-rock-defense",
]);

export const dayNight = Object.freeze({
  phaseDurationSeconds: 180,
  initialPhase: 0.75,
});

export const weather = Object.freeze({
  defaultType: "clear",
  rainDropCount: 1100,
  rainIntensity: 0.9,
  rainIntervalMinSeconds: 180,
  rainIntervalMaxSeconds: 600,
  rainDurationMinSeconds: 60,
  rainDurationMaxSeconds: 180,
});

