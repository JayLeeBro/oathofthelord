export function createQuestBoard({
  documentRoot,
  dialog,
  list,
  closeButton,
  targetMarkerLayer,
  playPageTurnSound,
  onTrackChange,
  onClose,
}) {
  let quests = [];
  let trackedQuestId = null;
  const trackButtons = new Map();
  const markerContext = targetMarkerLayer.getContext("2d");
  if (!markerContext) {
    throw new Error("The quest target marker canvas requires a 2D context.");
  }
  const markerPositions = [];
  let markerCanvasWidth = 0;
  let markerCanvasHeight = 0;
  let markerPixelRatio = 0;

  function hideMarkers() {
    if (!targetMarkerLayer.hidden) targetMarkerLayer.hidden = true;
  }

  function syncCanvasSize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const canvasWidth = Math.max(1, Math.round(width * pixelRatio));
    const canvasHeight = Math.max(1, Math.round(height * pixelRatio));
    if (
      canvasWidth !== markerCanvasWidth ||
      canvasHeight !== markerCanvasHeight ||
      pixelRatio !== markerPixelRatio
    ) {
      targetMarkerLayer.width = canvasWidth;
      targetMarkerLayer.height = canvasHeight;
      markerContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      markerCanvasWidth = canvasWidth;
      markerCanvasHeight = canvasHeight;
      markerPixelRatio = pixelRatio;
      return true;
    }
    return false;
  }

  function ensureMarkerPositionCount(count) {
    while (markerPositions.length < count) {
      markerPositions.push({ x: 0, y: 0, visible: false });
    }
  }

  function render() {
    list.replaceChildren();
    trackButtons.clear();
    for (const quest of quests) {
      const card = documentRoot.createElement("article");
      card.className = "quest-card";

      const category = documentRoot.createElement("span");
      category.className = "quest-category";
      category.textContent = quest.category;

      const heading = documentRoot.createElement("div");
      heading.className = "quest-card-heading";
      heading.append(category);

      const titleRow = documentRoot.createElement("div");
      titleRow.className = "quest-card-title-row";
      const title = documentRoot.createElement("h3");
      title.textContent = quest.title;
      titleRow.append(title);

      const description = documentRoot.createElement("p");
      description.className = "quest-description";
      description.textContent = quest.description;

      if (quest.trackable !== false) {
        const trackButton = documentRoot.createElement("button");
        trackButton.type = "button";
        trackButton.className = "quest-track-button";
        trackButton.textContent = trackedQuestId === quest.id
          ? "取消追蹤"
          : "追蹤目標";
        trackButton.disabled = quest.complete;
        trackButton.setAttribute(
          "aria-pressed",
          String(trackedQuestId === quest.id),
        );
        trackButtons.set(quest.id, trackButton);
        trackButton.addEventListener("click", () => {
          trackedQuestId = trackedQuestId === quest.id ? null : quest.id;
          render();
          trackButtons.get(quest.id)?.focus();
          onTrackChange?.(trackedQuestId);
        });
        titleRow.append(trackButton);
      }
      heading.append(titleRow);
      card.append(heading, description);
      list.append(card);
    }
  }

  function close() {
    if (!dialog.open) return;
    dialog.close();
    playPageTurnSound?.();
  }

  closeButton.addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => onClose?.());

  return {
    open(nextQuests) {
      quests = nextQuests;
      render();
      dialog.showModal();
      playPageTurnSound?.();
    },
    close,
    isOpen() {
      return dialog.open;
    },
    getTrackedQuestId() {
      return trackedQuestId;
    },
    updateTargetMarkers(targets, project) {
      if (
        !trackedQuestId ||
        !Array.isArray(targets) ||
        targets.length === 0 ||
        !project
      ) {
        hideMarkers();
        return;
      }
      ensureMarkerPositionCount(targets.length);
      const resized = syncCanvasSize();
      for (const position of markerPositions) {
        if (!resized && position.visible) {
          markerContext.clearRect(position.x - 26, position.y - 32, 52, 64);
        }
        position.visible = false;
      }
      if (targetMarkerLayer.hidden) targetMarkerLayer.hidden = false;
      markerContext.font = '900 38px "Noto Serif TC", serif';
      markerContext.textAlign = "center";
      markerContext.textBaseline = "middle";
      markerContext.fillStyle = "#ffd42a";
      markerContext.shadowColor = "rgba(0,0,0,.9)";
      markerContext.shadowBlur = 4;
      markerContext.shadowOffsetY = 2;
      let visibleCount = 0;
      for (let index = 0; index < targets.length; index += 1) {
        const target = targets[index];
        const projected = project(target.x, target.y, target.z);
        if (
          !projected ||
          !Number.isFinite(projected.x) ||
          !Number.isFinite(projected.y) ||
          !Number.isFinite(projected.z)
        ) {
          continue;
        }
        // 以攝影機座標系判斷背後；超過遠裁切面的前方目標 NDC z 也會 > 1，不可當成背後。
        const behind = projected.behind === true;
        let normalizedX = behind ? -projected.x : projected.x;
        let normalizedY = behind ? -projected.y : projected.y;
        const horizontalOffscreen = Math.abs(normalizedX) > 0.92;
        const verticalOffscreen = Math.abs(normalizedY) > 0.92;
        if (behind || projected.z < -1 || horizontalOffscreen) {
          normalizedX = normalizedX < 0 ? -0.92 : 0.92;
          normalizedY = Math.max(-0.72, Math.min(0.72, normalizedY));
        } else if (verticalOffscreen) {
          normalizedX = Math.max(-0.72, Math.min(0.72, normalizedX));
          normalizedY = normalizedY < 0 ? -0.92 : 0.92;
        }
        const clampedX = Math.max(-0.92, Math.min(0.92, normalizedX));
        const clampedY = Math.max(-0.92, Math.min(0.92, normalizedY));
        const left = (clampedX * 0.5 + 0.5) * window.innerWidth;
        const top = (-clampedY * 0.5 + 0.5) * window.innerHeight;
        markerContext.fillText("!", left, top);
        markerPositions[index].x = left;
        markerPositions[index].y = top;
        markerPositions[index].visible = true;
        visibleCount += 1;
      }
      const shouldHideLayer = visibleCount === 0;
      if (targetMarkerLayer.hidden !== shouldHideLayer) {
        targetMarkerLayer.hidden = shouldHideLayer;
      }
    },
  };
}
