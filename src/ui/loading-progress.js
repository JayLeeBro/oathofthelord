const loadingProgressSteps = 8;

export function createLoadingController(document, window) {
  const loading = document.querySelector("#loading");
  const progress = document.querySelector("#loading-progress");
  const progressFill = document.querySelector("#loading-progress-fill");
  const progressLabel = document.querySelector("#loading-label");
  const progressCount = document.querySelector("#loading-count");
  if (!loading || !progress || !progressFill || !progressLabel || !progressCount) {
    throw new Error("Loading progress elements are missing.");
  }

  function yieldFrame() {
    if (document.hidden) {
      return new Promise((resolve) => window.setTimeout(resolve, 0));
    }
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        window.cancelAnimationFrame(frame);
        resolve();
      }, 16);
      const frame = window.requestAnimationFrame(() => {
        window.clearTimeout(timer);
        window.setTimeout(resolve, 0);
      });
    });
  }

  function yieldWork() {
    if (window.scheduler?.yield) return window.scheduler.yield();
    return new Promise((resolve) => window.setTimeout(resolve, 0));
  }

  function update(step, message) {
    const completedSteps = Math.max(0, Math.min(loadingProgressSteps, Math.floor(step)));
    progressLabel.textContent = message;
    progressCount.textContent = `${completedSteps} / ${loadingProgressSteps}`;
    progress.setAttribute("aria-valuenow", String(completedSteps));
    progress.removeAttribute("aria-valuetext");
    progressFill.style.width = `${(completedSteps / loadingProgressSteps) * 100}%`;
    return yieldFrame();
  }

  function fail(error) {
    console.error("Unable to start the game.", error);
    loading.textContent = "領地載入失敗，請重新整理頁面。";
  }

  return { update, yieldFrame, yieldWork, fail };
}
