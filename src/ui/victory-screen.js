export function showVictoryScreen(elements) {
  elements.title.textContent = "遊戲勝利";
  elements.copy.textContent = "領主派已佔領所有城塞，成功統一領地！";
  elements.startButton.hidden = true;
  elements.unstickButton.hidden = true;
  elements.titleScreenButton.hidden = false;
}
