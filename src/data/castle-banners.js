import { OUTLYING_CASTLE_LAYOUTS } from "./outlying-castles.js";

export const castleBannerPatterns = [
  { name: "赤地王冠", selectionName: "王冠", primary: "#7b2c2b", secondary: "#d8b66b", motif: "crown" },
  { name: "白獅金紋", selectionName: "雄獅紋", primary: "#efe4ca", secondary: "#8f302b", motif: "lion" },
  { name: "青地銀十字", selectionName: "十字", primary: "#233f55", secondary: "#e7e0cf", motif: "cross" },
  { name: "金地黑鷹", selectionName: "飛鷹", primary: "#b58a3f", secondary: "#242018", motif: "eagle" },
  { name: "雙斜騎紋", selectionName: "雙斜騎紋", primary: "#2d5146", secondary: "#e0d4b4", motif: "chevron" },
  { name: "四分王盾", selectionName: "四分王盾", primary: "#6e292b", secondary: "#d6b15f", motif: "quartered" },
  { name: "雙斧北衛", selectionName: "雙斧北衛", primary: "#333b43", secondary: "#d5d0bd", motif: "axes" },
  { name: "日輪長劍", selectionName: "日輪長劍", primary: "#8a552b", secondary: "#f0cf73", motif: "sun" },
  { name: "蒼穹百合", selectionName: "百合", primary: "#29466b", secondary: "#f0e7ce", motif: "fleur" },
  { name: "黑地白塔", selectionName: "城塔", primary: "#282a27", secondary: "#ddd4bd", motif: "tower" },
  { name: "赤白狼牙", selectionName: "狼牙", primary: "#782e31", secondary: "#ece0c4", motif: "teeth" },
  { name: "金星綠地", selectionName: "星芒", primary: "#315442", secondary: "#e0b956", motif: "star" },
  { name: "紅獅之誓", selectionName: "獅之誓", primary: "#7b2528", secondary: "#f0d59a", motif: "redLion" },
  { name: "青龍黑潮", selectionName: "飛龍", primary: "#1f3945", secondary: "#9cc8bb", motif: "dragon" },
  { name: "白鹿雪原", selectionName: "鹿角", primary: "#e8dfc9", secondary: "#744b36", motif: "stag" },
  { name: "王家金船", selectionName: "王家之船", primary: "#29485b", secondary: "#d8b25d", motif: "ship" },
  { name: "劍盾守望", selectionName: "劍盾守望", primary: "#5b342b", secondary: "#ddd1b5", motif: "swordShield" },
  { name: "白玫瑰庭", selectionName: "玫瑰", primary: "#31553c", secondary: "#efe4cf", motif: "rose" },
  { name: "雙月夜衛", selectionName: "雙月夜衛", primary: "#252d49", secondary: "#d6d8e0", motif: "moons" },
  { name: "鐵門堡徽", selectionName: "鐵門堡徽", primary: "#51463a", secondary: "#c7a35b", motif: "gateCrest" },
];

export const LORD_FACTION_COLOR = "#245a9f";
export const BANDIT_FACTION_BANNER = Object.freeze({
  name: "強盜骷顱旗",
  primary: "#4a1719",
  secondary: "#d7b26a",
  motif: "bandit",
});

export function getLordCastleBannerPattern(index) {
  const pattern = castleBannerPatterns[index] ?? castleBannerPatterns[0];
  return { ...pattern, primary: LORD_FACTION_COLOR };
}

export function getOutlyingFactionBannerPattern(faction, lordPatternIndex) {
  if (faction === "lord") return getLordCastleBannerPattern(lordPatternIndex);
  if (faction === "bandit" || faction === "nomad-bandit") return BANDIT_FACTION_BANNER;
  const layout = OUTLYING_CASTLE_LAYOUTS.find((entry) => entry.faction === faction);
  const pattern = layout && castleBannerPatterns[layout.bannerPatternIndex];
  if (!pattern) throw new Error(`Missing banner pattern for faction: ${faction}`);
  return pattern;
}

export function createBanditBannerPreview() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  context.fillStyle = "#4a1719";
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(256, 0);
  context.lineTo(256, 270);
  context.lineTo(128, 320);
  context.lineTo(0, 270);
  context.closePath();
  context.fill();
  context.strokeStyle = "#d7b26a";
  context.lineWidth = 13;
  context.stroke();
  context.fillStyle = "#d7b26a";
  context.beginPath();
  context.arc(128, 143, 55, 0, Math.PI * 2);
  context.fill();
  context.fillRect(88, 145, 80, 48);
  context.fillStyle = "#4a1719";
  context.beginPath();
  context.arc(105, 142, 14, 0, Math.PI * 2);
  context.arc(151, 142, 14, 0, Math.PI * 2);
  context.fill();
  context.beginPath();
  context.moveTo(128, 151);
  context.lineTo(110, 180);
  context.lineTo(146, 180);
  context.closePath();
  context.fill();
  context.strokeStyle = "#d7b26a";
  context.lineWidth = 14;
  context.beginPath();
  context.moveTo(71, 91);
  context.lineTo(185, 207);
  context.moveTo(185, 91);
  context.lineTo(71, 207);
  context.stroke();
  return canvas.toDataURL("image/png");
}
