export function createCastleHealthBarLayout() {
  return {
    name: null,
    type: null,
    health: null,
    maxHealth: null,
    fontSize: 0,
    font: "",
    label: "",
    healthText: "",
    labelWidth: 0,
    healthWidth: 0,
  };
}

export function updateCastleHealthBarLayout(
  context, layout, name, type, health, maxHealth, scale, minimumWidth,
) {
  const fontSize = Math.round(10 * scale);
  const fontChanged = layout.fontSize !== fontSize;
  const labelChanged = layout.name !== name || layout.type !== type;
  const healthChanged = layout.health !== health || layout.maxHealth !== maxHealth;
  if (fontChanged) {
    layout.fontSize = fontSize;
    layout.font = `600 ${fontSize}px "Noto Sans TC", sans-serif`;
  }
  if (labelChanged) {
    layout.name = name;
    layout.type = type;
    layout.label = name ? `${name} · ${type}` : type;
  }
  if (healthChanged) {
    layout.health = health;
    layout.maxHealth = maxHealth;
    layout.healthText = `${health} / ${maxHealth}`;
  }
  context.font = layout.font;
  if (fontChanged || labelChanged) {
    layout.labelWidth = context.measureText(layout.label).width;
  }
  if (fontChanged || healthChanged) {
    layout.healthWidth = context.measureText(layout.healthText).width;
  }
  return Math.max(
    minimumWidth * scale,
    Math.ceil(layout.labelWidth + layout.healthWidth + 24 * scale),
  );
}
