import { createLoadingController } from "./loading-progress.js";

const loading = createLoadingController(document, window);
window.updateLoadingProgress = loading.update;
window.yieldForLoadingWork = loading.yieldWork;

import("../../game.js").catch(loading.fail);
