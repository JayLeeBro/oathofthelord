import test from "node:test";
import assert from "node:assert/strict";
import { CENTRAL_QUESTS } from "../src/data/central-quests.js";
import {
  getCentralQuestStatus,
  getCentralQuestTargets,
} from "../src/entities/central-quest-objectives.js";

test("central quest board includes the existing victory and defeat objectives", () => {
  assert.deepEqual(
    CENTRAL_QUESTS.map(({ id }) => id),
    [
      "unify-territory",
      "protect-citizens",
      "defend-central-castle",
      "keep-lord-alive",
    ],
  );
  assert.notEqual(CENTRAL_QUESTS[1].trackable, false);
  assert.equal(CENTRAL_QUESTS[3].trackable, false);
  assert.equal(CENTRAL_QUESTS[3].title, "領主存活");
  const context = {
    centralCastleOwner: "lord",
    castles: [{ faction: "lord" }, { faction: "enemy" }],
    livingPopulation: 3,
    lordHealth: 10,
  };
  assert.equal(getCentralQuestStatus("unify-territory", context).complete, false);
  assert.equal(getCentralQuestStatus("protect-citizens", context).state, "active");
  assert.equal(getCentralQuestStatus("defend-central-castle", context).state, "active");
  assert.equal(getCentralQuestStatus("keep-lord-alive", context).state, "active");

  context.centralCastleOwner = "enemy";
  context.livingPopulation = 0;
  context.lordHealth = 0;
  assert.equal(getCentralQuestStatus("unify-territory", context).complete, false);
  assert.equal(getCentralQuestStatus("protect-citizens", context).state, "failed");
  assert.equal(getCentralQuestStatus("defend-central-castle", context).state, "failed");
  assert.equal(getCentralQuestStatus("keep-lord-alive", context).state, "failed");
});

test("territory unification targets every outlying castle", () => {
  const context = {
    castles: [
      { faction: "enemy", x: 8, z: 0, hallMarker: { x: 7, y: 4, z: 1 } },
      { faction: "enemy", x: 30, y: 2, z: 0 },
      { faction: "lord", x: 1, y: 3, z: 0 },
      { faction: "enemy", x: -40, z: 20 },
    ],
  };
  const targets = [];
  assert.equal(
    getCentralQuestTargets("unify-territory", context, targets),
    targets,
  );
  assert.deepEqual(targets, [
    { x: 7, y: 4, z: 1 },
    { x: 30, y: 2, z: 0 },
    { x: 1, y: 3, z: 0 },
    { x: -40, y: 0, z: 20 },
  ]);
  context.castles.pop();
  getCentralQuestTargets("unify-territory", context, targets);
  assert.equal(targets.length, 3);
});

test("citizen protection targets the village and lord targets the player", () => {
  const context = {
    citizens: [
      { alive: true, role: "civilian", profession: "citizen", x: 2, groundY: 3, z: 4 },
      { alive: true, role: "civilian", profession: "artisan", x: 100, groundY: 3, z: 100 },
      { alive: false, role: "civilian", profession: "citizen", x: 100, groundY: 3, z: 100 },
      { alive: true, role: "civilian", profession: "citizen", x: 4, groundY: 5, z: 6 },
    ],
    player: { x: 9, y: 10, z: 11 },
    villageTarget: { x: -3, y: 2, z: -150 },
    centralCastleTarget: { x: 0, y: 4, z: 20 },
  };
  assert.deepEqual(
    getCentralQuestTargets("protect-citizens", context),
    [{ x: -3, y: 2, z: -150 }],
  );
  assert.deepEqual(
    getCentralQuestTargets("keep-lord-alive", context),
    [{ x: 9, y: 11.8, z: 11 }],
  );
});
