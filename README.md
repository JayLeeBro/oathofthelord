# 開發與 GitHub Pages 部署

使用 Node.js 22（或符合 Vite 需求的 Node.js 版本）：

```text
npm ci
npm run dev
npm test
npm run build
npm run preview
```

`npm run build` 會將網站輸出到 `dist`。正式版會打包 Three.js、導航依賴及 NPC Worker，並為程式和音效產生帶內容雜湊的檔名；音樂與導航模組仍依需要載入。相對資源路徑適用於 GitHub Pages 的專案子目錄。Google 字型仍需網路，但不會阻擋初始顯示；字型不可用時會使用系統字型。

GitHub Pages 請在儲存庫的 **Settings → Pages → Build and deployment** 選擇 **GitHub Actions**。推送到 `main` 或 `master` 時，[部署流程](.github/workflows/pages.yml)會安裝鎖定版本的依賴、建置並部署 `dist`；也可手動執行流程。其他分支請按需要調整流程的觸發條件。僅將原始檔推到 Pages 分支不會自動產生打包版本。

原始碼仍可用既有靜態預覽開啟，但這種方式不經 Vite 打包，仍使用 `index.html` 的 CDN import map；要驗證 GitHub Pages 的正式產物，請使用 `npm run build` 後的 `npm run preview`。實際快取時間由部署伺服器的 HTTP 回應標頭決定。
