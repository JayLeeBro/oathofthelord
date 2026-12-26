import { CENTRAL_QUESTS } from "../data/central-quests.js";
import { hasLordCapturedAllCastles } from "../core/territory-status.js";

const questById = new Map(CENTRAL_QUESTS.map((quest) => [quest.id, quest]));

function getQuest(questId) {
  const quest = questById.get(questId);
  if (!quest) throw new Error(`Unknown central quest: ${questId}`);
  return quest;
}

export function getCentralQuestStatus(questId, context) {
  const quest = getQuest(questId);
  switch (quest.targetKind) {
    case "outlying-castles": {
      const complete = hasLordCapturedAllCastles(
        context.centralCastleOwner,
        context.castles,
      );
      return {
        complete,
        state: complete ? "complete" : "active",
        status: complete ? "已完成" : "進行中",
      };
    }
    case "citizens":
      return context.livingPopulation > 0
        ? {
            complete: false,
            state: "active",
            status: `尚有 ${context.livingPopulation} 名平民`,
          }
        : { complete: false, state: "failed", status: "平民已全數失去" };
    case "central-castle":
      return context.centralCastleOwner === "lord"
        ? { complete: false, state: "active", status: "城塞安全" }
        : { complete: false, state: "failed", status: "城塞已失守" };
    case "lord":
      return context.lordHealth > 0
        ? { complete: false, state: "active", status: "領主存活" }
        : { complete: false, state: "failed", status: "領主已戰死" };
    default:
      throw new Error(`Unsupported central quest target: ${quest.targetKind}`);
  }
}

export function getCentralQuestTargets(questId, context, results = []) {
  const { targetKind } = getQuest(questId);
  let count = 0;
  switch (targetKind) {
    case "outlying-castles":
      for (const castle of context.castles) {
        if (castle.faction === "lord") continue;
        count = addTarget(
          results,
          count,
          castle.hallMarker?.x ?? castle.x,
          castle.hallMarker?.y ?? castle.y ?? 0,
          castle.hallMarker?.z ?? castle.z,
        );
      }
      break;
    case "citizens":
      count = addTarget(
        results,
        count,
        context.villageTarget.x,
        context.villageTarget.y,
        context.villageTarget.z,
      );
      break;
    case "central-castle":
      count = addTarget(
        results,
        count,
        context.centralCastleTarget.x,
        context.centralCastleTarget.y,
        context.centralCastleTarget.z,
      );
      break;
    case "lord":
      count = addTarget(
        results,
        count,
        context.player.x,
        context.player.y + 1.8,
        context.player.z,
      );
      break;
    default:
      throw new Error(`Unsupported central quest target: ${targetKind}`);
  }
  results.length = count;
  return results;
}

function addTarget(results, index, x, y, z) {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) return index;
  const target = results[index] ?? (results[index] = { x: 0, y: 0, z: 0 });
  target.x = x;
  target.y = y;
  target.z = z;
  return index + 1;
}
