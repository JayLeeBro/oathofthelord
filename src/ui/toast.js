const TOAST_DURATION = 3000;

export function createToastController(element) {
  let timeoutId;
  let importantVisible = false;
  let pendingMessage = null;
  const importantQueue = [];

  function hide() {
    window.clearTimeout(timeoutId);
    importantVisible = false;
    pendingMessage = null;
    importantQueue.length = 0;
    element.classList.remove("visible");
    element.textContent = "";
  }

  function display(message) {
    element.textContent = message;
    element.classList.add("visible");
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => {
      if (importantQueue.length) {
        display(importantQueue.shift());
      } else if (pendingMessage !== null) {
        importantVisible = false;
        const nextMessage = pendingMessage;
        pendingMessage = null;
        display(nextMessage);
      } else {
        hide();
      }
    }, TOAST_DURATION);
  }

  function show(message) {
    if (importantVisible) {
      pendingMessage = message;
      return;
    }
    display(message);
  }

  function enqueue(message) {
    if (importantVisible) {
      importantQueue.push(message);
      return;
    }
    importantVisible = true;
    display(message);
  }

  return { show, enqueue, hide };
}
