export function createStartConfirmationDialog({
  startButton,
  dialog,
  confirmButton,
  overlay,
  isGamePaused,
  startGame,
}) {
  let confirmationPending = false;

  startButton.addEventListener("click", () => {
    if (isGamePaused()) {
      startGame();
      return;
    }
    dialog.showModal();
    confirmationPending = true;
    overlay.classList.add("hidden");
  });

  confirmButton.addEventListener("click", () => {
    confirmationPending = false;
    dialog.close();
    startGame();
  });

  dialog.addEventListener("close", () => {
    if (!confirmationPending) return;
    confirmationPending = false;
    overlay.classList.remove("hidden");
  });
}
