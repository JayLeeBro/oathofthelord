export const NPC_TYPED_FIELDS = Object.freeze({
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
    "patrolSquadId",
    "patrolFormationIndex",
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
  ],
  float32: [
    "speed",
    "scale",
    "health",
    "maxHealth",
    "motionVelocityX",
    "motionVelocityZ",
    "hunger",
    "defense",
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
    "renderActive",
    "moving",
    "enteredCity",
    "occupationGarrison",
    "attackResolved",
    "pendingSidearm",
    "rangedLeadTarget",
    "crossbowBoltHidden",
    "factionExpedition",
    "factionDeparted",
    "villageHuntActive",
    "debugTestBot",
  ],
});

export const NPC_COMBATANT_SYNC_FIELDS = Object.freeze([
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
]);

export function createNPCTypedState(initialCapacity) {
  let capacity = Math.max(1, initialCapacity);
  const attached = new WeakSet();
  let arrays = createArrays(capacity);

  function createArrays(nextCapacity) {
    return {
      index32: new Int32Array(nextCapacity * NPC_TYPED_FIELDS.index32.length),
      float64: new Float64Array(nextCapacity * NPC_TYPED_FIELDS.float64.length),
      float32: new Float32Array(nextCapacity * NPC_TYPED_FIELDS.float32.length),
      uint8: new Uint8Array(nextCapacity * NPC_TYPED_FIELDS.uint8.length),
    };
  }

  function ensureCapacity(nextCapacity) {
    const requiredCapacity = Math.max(1, nextCapacity);
    if (requiredCapacity <= capacity) return;
    const nextArrays = createArrays(requiredCapacity);
    for (const kind of Object.keys(arrays)) {
      const fieldCount = NPC_TYPED_FIELDS[kind].length;
      for (let index = 0; index < capacity; index += 1) {
        const sourceOffset = index * fieldCount;
        nextArrays[kind].set(
          arrays[kind].subarray(sourceOffset, sourceOffset + fieldCount),
          sourceOffset,
        );
      }
    }
    capacity = requiredCapacity;
    arrays = nextArrays;
  }

  function attach(npc, index = npc.index) {
    ensureCapacity(index + 1);
    if (attached.has(npc)) return npc;
    const initialValues = {};
    for (const kind of Object.keys(NPC_TYPED_FIELDS)) {
      const fieldCount = NPC_TYPED_FIELDS[kind].length;
      for (let fieldIndex = 0; fieldIndex < fieldCount; fieldIndex += 1) {
        const field = NPC_TYPED_FIELDS[kind][fieldIndex];
        initialValues[field] = npc[field];
        const offset = index * fieldCount + fieldIndex;
        Object.defineProperty(npc, field, {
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
      npc[field] = value;
    }
    attached.add(npc);
    return npc;
  }

  return {
    attach,
    ensureCapacity,
    get capacity() {
      return capacity;
    },
    get buffers() {
      return arrays;
    },
  };
}
