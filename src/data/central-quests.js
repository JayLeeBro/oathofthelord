export const CENTRAL_QUESTS = Object.freeze([
  Object.freeze({
    id: "unify-territory",
    category: "勝利目標",
    title: "統一領地",
    description: "佔領所有城塞，讓領主派統一領地。",
    targetKind: "outlying-castles",
  }),
  Object.freeze({
    id: "protect-citizens",
    category: "失敗條件",
    title: "守護領地平民",
    description: "避免領地平民全數失去。",
    targetKind: "citizens",
  }),
  Object.freeze({
    id: "defend-central-castle",
    category: "失敗條件",
    title: "守住中央城塞",
    description: "避免中央城塞遭敵方佔領。",
    targetKind: "central-castle",
  }),
  Object.freeze({
    id: "keep-lord-alive",
    category: "失敗條件",
    title: "領主存活",
    description: "領主戰死將導致遊戲失敗。",
    targetKind: "lord",
    trackable: false,
  }),
]);
