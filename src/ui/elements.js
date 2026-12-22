export function createGameElements(documentRoot) {
  const selectors = {
    mount: "#game",
    overlay: "#overlay",
    titleLordBanner: "#title-lord-banner",
    startButton: "#start-button",
    startConfirmationDialog: "#start-confirmation-dialog",
    startConfirmationButton: "#start-confirmation-button",
    unstickButton: "#unstick-button",
    titleScreenButton: "#title-screen-button",
    settingsButton: "#settings-button",
    settingsDialog: "#settings-dialog",
    controlsButton: "#controls-button",
    controlsDialog: "#controls-dialog",
    controlsClose: "#controls-close",
    settingsForm: "#settings-form",
    settingsCancel: "#settings-cancel",
    settingsError: "#settings-error",
    coordinatesLabel: "#coordinates",
    headingIndicator: "#heading-indicator",
    headingLabel: "#heading-label",
    fpsLabel: "#fps-value",
    fpsState: "#fps-state",
    fpsMeter: "#fps-meter",
    npcCountLabel: "#npc-count",
    territoryPopulationLabel: "#territory-population",
    playerHealthLabel: "#player-health",
    playerHealthBar: "#player-health-bar",
    npcRosterLabel: "#npc-roster",
    outlyingGarrisonLabel: "#outlying-garrison-roster",
    gatePrompt: "#gate-prompt",
    gatePromptLabel: "#gate-prompt-label",
    recruitmentPicker: "#recruitment-picker",
    recruitmentAvailable: "#recruitment-available",
    recruitmentCount: "#recruitment-count",
    recruitmentStatus: "#recruitment-status",
    mapReturnButton: "#map-return-button",
    mapDragHint: "#map-drag-hint",
    mapPlayerMarker: "#map-player-marker",
    mapCastleMarker: "#map-castle-marker",
    mapCastleBanner: "#map-castle-banner",
    mapCastleFaction: "#map-castle-faction",
    bannerPicker: "#banner-picker",
    bannerPatternGrid: "#banner-pattern-grid",
    bannerPickerClose: "#banner-picker-close",
    bannerPickerCancel: "#banner-picker-cancel",
    bannerSelectionLabel: "#banner-selection-label",
    toastElement: "#toast",
    loading: "#loading",
    thoughtCanvas: "#thought-bubbles",
    musicVolumeInput: "#music-volume",
    effectsVolumeInput: "#effects-volume",
    viewDistanceInput: "#view-distance",
    musicVolumeValue: "#music-volume-value",
    effectsVolumeValue: "#effects-volume-value",
    viewDistanceValue: "#view-distance-value",
  };

  return Object.fromEntries(
    Object.entries(selectors).map(([name, selector]) => {
      const element = documentRoot.querySelector(selector);
      if (!element) {
        throw new Error(`Missing required game UI element: ${selector}`);
      }
      return [name, element];
    }),
  );
}
