export const CITIZEN_VILLAGE_WORK_DURATION = Object.freeze({
  farm: 7,
  water: 6,
  sackPickup: 2.4,
  sackDelivery: 2.8,
});

export const CITIZEN_SACK_PICKUP_ARRIVAL_DISTANCE = 0.35;

const VILLAGE_WORK_TYPES = Object.freeze(["farm", "water", "sack"]);

function getWorkHeading(site) {
  const faceX = site.faceX ?? site.x;
  const faceZ = site.faceZ ?? site.z;
  return Math.atan2(-(faceX - site.x), -(faceZ - site.z));
}

export function turnTowardCitizenVillageWork(currentHeading, targetHeading, delta) {
  const headingDelta = Math.atan2(
    Math.sin(targetHeading - currentHeading),
    Math.cos(targetHeading - currentHeading),
  );
  return currentHeading + headingDelta * Math.min(1, delta * 9);
}

export function createCitizenVillageWorkPlan(index, cycle, sites) {
  if (
    !Number.isInteger(index) ||
    !Array.isArray(sites?.farm) ||
    sites.farm.length === 0 ||
    !sites.well ||
    !sites.sackPickup ||
    !sites.sackDelivery
  ) {
    throw new TypeError("Citizen village work requires a valid index and work sites.");
  }

  const workCycle = Number.isInteger(cycle) && cycle >= 0 ? cycle : 0;
  const type = VILLAGE_WORK_TYPES[(index + workCycle) % VILLAGE_WORK_TYPES.length];
  if (type === "farm") {
    const site = sites.farm[(index + workCycle) % sites.farm.length];
    return {
      type,
      cycle: workCycle + 1,
      phase: "work",
      targetX: site.x,
      targetZ: site.z,
      heading: getWorkHeading(site),
    };
  }
  if (type === "water") {
    return {
      type,
      cycle: workCycle + 1,
      phase: "work",
      targetX: sites.well.x,
      targetZ: sites.well.z,
      heading: getWorkHeading(sites.well),
    };
  }
  return {
    type,
    cycle: workCycle + 1,
    phase: "pickup",
    targetX: sites.sackPickup.x,
    targetZ: sites.sackPickup.z,
    heading: getWorkHeading(sites.sackPickup),
    destinationX: sites.sackDelivery.x,
    destinationZ: sites.sackDelivery.z,
    destinationHeading: getWorkHeading(sites.sackDelivery),
  };
}

export function getCitizenVillageWorkThought(type, phase = "work") {
  if (type === "farm") {
    return phase === "act"
      ? "翻鬆田土、照料作物，盼著今年能有好收成。"
      : "帶上鋤頭去田邊，趁天色尚早整理田地。";
  }
  if (type === "water") {
    return phase === "act"
      ? "把井水提上來，再送去給家人和牲口使用。"
      : "拿著水桶到井邊打水，家裡需要新鮮井水。";
  }
  if (type === "sack") {
    return phase === "deliver"
      ? "扛起麻袋送往手推車旁，別讓糧袋受潮。"
      : "把糧食麻袋搬到手推車旁，準備送去存放。";
  }
  return "完成村裡的工作後，再回到住處休息。";
}
