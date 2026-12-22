export function createSettingsDialog({
  button,
  dialog,
  form,
  cancel,
  error,
  musicInput,
  effectsInput,
  distanceInput,
  musicValue,
  effectsValue,
  distanceValue,
  getSettings,
  saveSettings,
}) {
  function updateLabels() {
    musicValue.value = `${musicInput.value}%`;
    effectsValue.value = `${effectsInput.value}%`;
    distanceValue.value = `${distanceInput.value} m`;
  }

  button.addEventListener("click", () => {
    const settings = getSettings();
    musicInput.value = String(Math.round(settings.musicVolume * 100));
    effectsInput.value = String(Math.round(settings.effectsVolume * 100));
    distanceInput.value = String(settings.viewDistance);
    updateLabels();
    error.hidden = true;
    dialog.showModal();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  musicInput.addEventListener("input", updateLabels);
  effectsInput.addEventListener("input", updateLabels);
  distanceInput.addEventListener("input", updateLabels);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const settings = {
      musicVolume: Number(musicInput.value) / 100,
      effectsVolume: Number(effectsInput.value) / 100,
      viewDistance: Number(distanceInput.value),
    };
    if (!saveSettings(settings)) {
      error.hidden = false;
      return;
    }
    dialog.close();
  });
}
