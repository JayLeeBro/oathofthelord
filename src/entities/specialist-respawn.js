import { RECRUITMENT_OFFICER_RESPAWN_SECONDS } from "./recruitment-officer.js";

const SPECIALIST_RESPAWN_SECONDS = 300;

export function getSpecialistDeathMessage(npc) {
  if (npc.role === "civilian" && npc.profession === "artisan") {
    return `工匠已陣亡，預計 ${SPECIALIST_RESPAWN_SECONDS / 60} 分鐘後復活。`;
  }
  if (npc.role === "civilian" && npc.profession === "chef") {
    return `廚師已陣亡，預計 ${SPECIALIST_RESPAWN_SECONDS / 60} 分鐘後復活。`;
  }
  if (npc.role === "soldier" && npc.profession === "recruiter") {
    return `招募官已陣亡，城塞無戰鬥持續 ${RECRUITMENT_OFFICER_RESPAWN_SECONDS / 60} 分鐘後可復活。`;
  }
  return null;
}

export function scheduleSpecialistRespawn(npc, now) {
  if (npc.role !== "civilian" ||
      (npc.profession !== "artisan" && npc.profession !== "chef")) return;
  npc.specialistRespawnAt = now + SPECIALIST_RESPAWN_SECONDS;
}

export function findSpecialistRespawnPosition(centerX, frontZ, isWalkable) {
  for (let distance = 2; distance <= 10; distance += 1) {
    for (let offset = 0; offset <= 5; offset += 1) {
      for (let side = -1; side <= 1; side += 2) {
        if (offset === 0 && side === 1) continue;
        const x = centerX + offset * side;
        const z = frontZ - distance;
        if (isWalkable(x, z)) return { x, z };
      }
    }
  }
  return null;
}
