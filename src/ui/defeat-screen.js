const defeatMessages = {
  population: "領地平民已全數失去，你的領地無法繼續維繫。",
  castle: "中央城塞已被佔領，你失去了領地的防守核心。",
  lord: "領主已戰死，你的領地失去了統領。",
  test: "測試模式：手動觸發遊戲失敗。",
};

export function showDefeatScreen(elements, reason) {
  const message = defeatMessages[reason];
  if (!message) throw new Error(`Unknown defeat reason: ${reason}`);
  elements.title.textContent = "遊戲失敗";
  elements.copy.textContent = message;
  elements.startButton.hidden = true;
  elements.unstickButton.hidden = true;
  elements.titleScreenButton.hidden = false;
}
