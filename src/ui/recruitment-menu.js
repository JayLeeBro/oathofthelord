import { MAX_PLAYER_RECRUITS } from "../entities/player-recruitment.js";

export function createRecruitmentMenu({ root, available, count, status, onRecruit, onClose }) {
  const buttons = root.querySelectorAll("[data-recruit-weapon]");

  function render(stock, living) {
    available.textContent = String(stock);
    count.textContent = `${living} / ${MAX_PLAYER_RECRUITS}`;
    for (const button of buttons) button.disabled = stock <= 0 || living >= MAX_PLAYER_RECRUITS;
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      status.textContent = "";
      onRecruit(Number(button.dataset.recruitWeapon));
    });
  }
  root.querySelector("[data-recruit-close]").addEventListener("click", onClose);

  return {
    open(stock, living) {
      render(stock, living);
      status.textContent = "";
      root.hidden = false;
      (Array.from(buttons).find((button) => !button.disabled) ??
        root.querySelector("[data-recruit-close]")).focus();
    },
    render,
    showError(message) { status.textContent = message; },
    close() { root.hidden = true; },
  };
}
