export const NOMAD_INVASION_POLICY = Object.freeze({
  minimumMembers: 6,
  maximumMembers: 12,
  minimumDelaySeconds: 300,
  maximumDelaySeconds: 600,
  maximumBatches: 2,
  minimumStopSeconds: 15,
  maximumStopSeconds: 60,
  initialVillageRaid: false,
  villageRaidChance: 0.3,
});

function randomUnit(random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("Nomad invasion random values must be in [0, 1).");
  }
  return value;
}

function randomBetween(minimum, maximum, random) {
  return minimum + randomUnit(random) * (maximum - minimum);
}

export function getNomadInvasionMemberCount(random = Math.random) {
  return NOMAD_INVASION_POLICY.minimumMembers +
    Math.floor(randomUnit(random) * (
      NOMAD_INVASION_POLICY.maximumMembers -
      NOMAD_INVASION_POLICY.minimumMembers + 1
    ));
}

export function getNomadInvasionDelay(random = Math.random) {
  return randomBetween(
    NOMAD_INVASION_POLICY.minimumDelaySeconds,
    NOMAD_INVASION_POLICY.maximumDelaySeconds,
    random,
  );
}

export function getNomadInvasionStopDuration(random = Math.random) {
  return randomBetween(
    NOMAD_INVASION_POLICY.minimumStopSeconds,
    NOMAD_INVASION_POLICY.maximumStopSeconds,
    random,
  );
}

export function createNomadInvasionSchedule() {
  return {
    batches: [],
    initialPending: true,
    nextBatchId: 1,
    nextSpawnIn: 0,
  };
}

export function advanceNomadInvasionSchedule(
  schedule,
  delta,
  { isBatchWiped, spawnBatch, random = Math.random },
) {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Nomad invasion delta must be non-negative and finite.");
  }
  if (typeof isBatchWiped !== "function" || typeof spawnBatch !== "function") {
    throw new TypeError("Nomad invasion batch callbacks are required.");
  }

  const survivingBatches = [];
  let wipedBatches = 0;
  for (const batch of schedule.batches) {
    if (isBatchWiped(batch)) wipedBatches += 1;
    else survivingBatches.push(batch);
  }
  schedule.batches = survivingBatches;

  if (wipedBatches > 0) {
    schedule.nextSpawnIn = getNomadInvasionDelay(random);
  }

  const startBatch = () => {
    const id = schedule.nextBatchId++;
    const batch = spawnBatch(id, getNomadInvasionMemberCount(random));
    if (!batch) {
      schedule.nextSpawnIn = 30;
      return null;
    }
    if (!Array.isArray(batch.members) || (batch.members.length === 0 && !batch.pending)) {
      throw new Error("Nomad invasion spawn must return a batch with members.");
    }
    schedule.batches.push(batch);
    schedule.nextSpawnIn = getNomadInvasionDelay(random);
    return batch;
  };

  if (schedule.initialPending) {
    schedule.initialPending = false;
    schedule.nextSpawnIn = getNomadInvasionDelay(random);
    return { startedBatch: null, wipedBatches };
  }
  if (wipedBatches > 0 || schedule.batches.length >= NOMAD_INVASION_POLICY.maximumBatches) {
    return { startedBatch: null, wipedBatches };
  }

  schedule.nextSpawnIn = Math.max(0, schedule.nextSpawnIn - delta);
  return {
    startedBatch: schedule.nextSpawnIn === 0 ? startBatch() : null,
    wipedBatches,
  };
}

export function advanceNomadInvasionBatch(
  batch,
  delta,
  random = Math.random,
  allMembersAtDestination = false,
  enteredVillageRaidArea = false,
) {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("Nomad invasion delta must be non-negative and finite.");
  }
  if (batch.phase !== "raid" && enteredVillageRaidArea) {
    batch.phase = "raid";
    batch.remaining = 0;
    return "raid";
  }
  if (batch.phase === "travel" && allMembersAtDestination) {
    batch.phase = "wait";
    batch.remaining = getNomadInvasionStopDuration(random);
    return "wait";
  }
  if (batch.phase !== "wait") return null;

  batch.remaining = Math.max(0, batch.remaining - delta);
  if (batch.remaining > 0) return null;
  if (randomUnit(random) < NOMAD_INVASION_POLICY.villageRaidChance) {
    batch.phase = "raid";
    return "raid";
  }
  batch.phase = "travel";
  return "travel";
}
