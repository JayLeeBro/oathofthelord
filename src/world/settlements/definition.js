import {
  combat,
  population,
  siege,
} from "../../config/game-config.js";

export const castleVillageDefinition = Object.freeze({
  category: "settlements/castle-village",
  version: 1,
  models: Object.freeze({
    castle: "castle",
    village: "village",
    gate: "gate",
    walls: "walls",
  }),
  systems: Object.freeze({
    population,
    combat,
    siege,
  }),
  capabilities: Object.freeze([
    "scene-object-registration",
    "collision-bounds",
    "navigation-obstacles",
    "terrain-sampling",
    "npc-work-points",
    "siege-spawn-anchors",
    "gate-defense",
    "castle-capture",
  ]),
});
