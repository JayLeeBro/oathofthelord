import { combat, siege } from "../config/game-config.js";

export function getNPCMaxHealth(role, armorType) {
  return role === "soldier" || role === "bandit"
    ? combat.npcArmorMaxHealth[armorType] ?? combat.npcMaxHealth
    : combat.npcMaxHealth;
}

export function getGateHitDamage(damage) {
  return Math.max(1, damage - siege.gateDefense);
}
