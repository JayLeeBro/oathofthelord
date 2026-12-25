import { runtimeTuning } from "../config/runtime-tuning.js";
import { HORSE_RIDER_HEIGHT } from "./horse-riding.js";

export function getNomadRiderHeightOffset(npc) {
  if (typeof npc.nomadRiderHeightOffset === "number") {
    return npc.nomadRiderHeightOffset;
  }
  if (!npc.nomadBandit || !npc.alive || npc.mount?.phase !== "mounted") return 0;
  return HORSE_RIDER_HEIGHT + 0.97 * runtimeTuning.lordHeightScale - 0.58 * npc.scale;
}

export function shouldAttackNomadMount(attacker, target) {
  return Number.isInteger(attacker?.index) &&
    attacker.index % 2 === 0 &&
    target?.alive &&
    (target.nomadMounted === true ||
      (target.nomadBandit && target.mount?.phase === "mounted"));
}

export function getNomadAttackAimHeight(attacker, target, riderHeight = 0.82) {
  return target.groundY + (shouldAttackNomadMount(attacker, target)
    ? 1.22
    : getNomadRiderHeightOffset(target) + riderHeight);
}

export function isNomadProjectileSnapshotCurrent(action, attacker, target) {
  return (
    (!attacker.nomadBandit || action.actorMountRevision === attacker.mount?.revision) &&
    (!target.nomadBandit || action.targetMountRevision === target.mount?.revision)
  );
}
