export function createToastController(element, duration = 1900) {
  let timeoutId;

  function hide() {
    window.clearTimeout(timeoutId);
    element.classList.remove("visible");
  }

  function show(message) {
    element.textContent = message;
    element.classList.add("visible");
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(hide, duration);
  }

  return { show, hide };
}
