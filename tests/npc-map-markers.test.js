import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createNPCMapMarkers } from "../src/ui/npc-map-markers.js";

class Element {
  constructor() {
    this.hidden = false;
    this.children = [];
    this.attributes = {};
    this.style = { setProperty() {} };
    this.label = {};
  }
  append(child) { this.children.push(child); }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  querySelector(selector) {
    if (selector === ".map-npc-marker-label") return this.label;
    if (selector === "svg") {
      if (!this.svg) this.svg = new Element();
      return this.svg;
    }
    if (selector === "polyline") {
      if (!this.polyline) this.polyline = new Element();
      return this.polyline;
    }
    return null;
  }
  remove() { this.removed = true; }
}

test("map projectiles use both pools and hide cleanly across map transitions", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    const one = { active: true, x: 0, y: 0, z: 0, direction: { x: 1, z: 0 } };
    const two = { ...one, x: 0.1 };
    const options = {
      active: true,
      npcs: [],
      projectiles: [one, { active: false }],
      projectileTrails: [two],
      project: (x, y, z) => ({ x, y, z }),
      getProjectileInfo: () => ({ shooter: {}, kind: "arrow" }),
      getFactionLabel: () => "unit",
      getColor: () => "#fff",
    };
    controller.update(options);
    assert.equal(layer.hidden, false);
    assert.equal(layer.children.length, 2);
    assert.equal(layer.children[0].hidden, false);
    assert.equal(layer.children[1].hidden, false);
    controller.hide();
    controller.hide();
    assert.equal(layer.hidden, true);
    options.projectileTrails = [];
    controller.update(options);
    assert.equal(layer.hidden, false);
    assert.equal(layer.children[0].hidden, false);
    assert.equal(layer.children[1].hidden, true);
    controller.update({ active: false });
    assert.equal(layer.hidden, true);
    controller.dispose();
    assert.equal(layer.removed, true);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("normal map shows only recruited paths inside and outside the player sphere", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    const near = {
      index: 1, role: "soldier", alive: true, weaponType: 0,
      playerRecruited: true, visible: true, moving: true, x: -0.5, z: 0, groundY: 0,
      navPath: [{ x: -0.2, z: 0 }, { x: 0, z: 0 }], goalX: 0, goalZ: 0,
    };
    const far = {
      ...near, index: 2, visible: false, renderActive: false, x: 0.3,
      navPath: [{ x: 0.6, z: 0 }, { x: 0.9, z: 0 }], goalX: 1, goalZ: 0,
      playerRecruitmentMapPath: new Float32Array([0.5, 0, 1, 0, 1.5, 0]),
    };
    const guard = { ...near, index: 3, playerRecruited: false };
    const projected = {};
    const options = {
      npcs: [near, far, guard],
      isVisible: (npc) => npc.visible,
      project(x, y, z) {
        projected.x = x; projected.y = y; projected.z = z;
        return projected;
      },
      getFactionLabel: () => "領主派",
      getColor: () => "#fff",
    };
    controller.updateVisible(options);
    const paths = layer.children.filter((element) => element.className === "map-npc-path");
    const markers = layer.children.filter((element) => element.className === "map-npc-marker");
    assert.equal(paths.length, 2);
    assert.equal(markers.length, 2);
    assert.ok(paths.every((path) => !path.hidden));
    assert.equal(paths[0].polyline.attributes.points, "200,300 320,300 400,300");
    assert.equal(paths[1].polyline.attributes.points, "520,300 600,300 800,300 1000,300");

    near.visible = false;
    near.alive = false;
    far.visible = true;
    far.renderActive = true;
    controller.updateVisible(options);
    assert.equal(paths[0].hidden, true);
    assert.equal(paths[1].hidden, false);
    assert.equal(paths[1].polyline.attributes.points, "520,300 640,300 760,300");
    assert.equal(markers[0].hidden, true);
    assert.equal(markers[1].hidden, false);
    controller.dispose();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("normal map shows only eligible nearby soldiers and hides debug projectiles", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    controller.update({
      active: true,
      npcs: [],
      projectiles: [{ active: true, x: 0, y: 0, z: 0, direction: { x: 1, z: 0 } }],
      projectileTrails: [],
      project: (x, y, z) => ({ x, y, z }),
      getProjectileInfo: () => ({ shooter: {}, kind: "arrow" }),
      getFactionLabel: () => "unit",
      getColor: () => "#fff",
    });
    const near = { index: 1, role: "soldier", alive: true, weaponType: 0, x: 0, z: 0, groundY: 0, visible: true };
    const far = { ...near, index: 2, visible: false };
    const citizen = { ...near, index: 3, role: "civilian" };
    const options = {
      npcs: [near, far, citizen],
      isVisible: (npc) => npc.visible,
      project: (x, y, z) => ({ x, y, z }),
      getFactionLabel: () => "領主派",
      getColor: () => "#fff",
    };
    controller.updateVisible(options);
    assert.equal(layer.children[0].hidden, true);
    assert.equal(layer.children.length, 2);
    assert.equal(layer.children[1].hidden, false);
    assert.equal(layer.children[1].attributes["aria-label"], "領主派劍兵");
    near.visible = false;
    far.visible = true;
    controller.updateVisible(options);
    assert.equal(layer.children[1].hidden, true);
    assert.equal(layer.children[2].hidden, false);
    controller.dispose();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("map markers identify each soldier's equipped weapon", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    const npcs = [0, 1, 2, 3].map((weaponType, index) => ({
      index, role: "soldier", alive: true, weaponType,
      x: index * 0.1, z: 0, groundY: 0,
    }));
    npcs.push({
      index: 4, role: "soldier", profession: "recruiter",
      alive: true, weaponType: 0, x: 0.4, z: 0, groundY: 0,
    });
    const options = {
      npcs,
      isVisible: () => true,
      project: (x, y, z) => ({ x, y, z }),
      getFactionLabel: () => "領主派",
      getColor: () => "#fff",
      projectiles: [],
      projectileTrails: [],
    };
    const markers = () =>
      layer.children.filter((element) => element.className === "map-npc-marker");
    const assertWeaponLabels = () => {
      assert.deepEqual(markers().map((marker) => marker.label.textContent), [
        "劍", "槍", "弩", "弓", "招募官",
      ]);
      assert.deepEqual(markers().map((marker) => marker.attributes["aria-label"]), [
        "領主派劍兵", "領主派槍兵", "領主派弩兵", "領主派弓兵",
        "領主派招募官",
      ]);
    };

    controller.updateVisible({ ...options, isVisible: () => true });
    assertWeaponLabels();
    controller.update({ ...options, active: true });
    assertWeaponLabels();
    controller.dispose();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("normal map displays active arrows from both pools only within the sphere", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    const physical = { active: true, x: 99, y: 0, z: 0, direction: { x: 1, z: 0 } };
    const trail = { active: true, x: 0, y: 101, z: 0, direction: { x: 0, z: 1 } };
    const options = {
      npcs: [],
      projectiles: [physical],
      projectileTrails: [trail],
      isVisible: () => true,
      isProjectileVisible: (shot) => Math.hypot(shot.x, shot.y, shot.z) <= 100,
      project: (x, y, z) => ({ x: x / 200, y: y / 200, z: z / 200 }),
      getProjectileInfo: () => ({ shooter: {}, kind: "arrow" }),
      getFactionLabel: () => "領主派",
      getColor: () => "#fff",
    };
    controller.updateVisible(options);
    assert.equal(layer.children.length, 1);
    assert.equal(layer.children[0].hidden, false);
    assert.equal(layer.children[0].attributes["aria-label"], "領主派箭矢");
    physical.x = 101;
    trail.y = 99;
    controller.updateVisible(options);
    assert.equal(layer.children.length, 1);
    assert.equal(layer.children[0].hidden, false);
    trail.active = false;
    controller.updateVisible(options);
    assert.equal(layer.children[0].hidden, true);
    controller.dispose();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("map markers reproject immediately as the map camera moves", () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    const document = { body: new Element(), createElement: () => new Element() };
    const controller = createNPCMapMarkers(document);
    const layer = document.body.children[0];
    const npc = {
      index: 1, role: "soldier", alive: true, weaponType: 0,
      x: 0, z: 0, groundY: 0,
    };
    let mapOffsetX = 0;
    const options = {
      npcs: [npc],
      isVisible: () => true,
      project: (x, y, z) => ({ x: x - mapOffsetX, y, z }),
      getFactionLabel: () => "領主派",
      getColor: () => "#fff",
    };

    controller.updateVisible(options);
    const marker = layer.children[0];
    assert.equal(marker.style.left, "400px");
    mapOffsetX = 0.25;
    controller.updatePositions(options.project);
    assert.equal(marker.style.left, "300px");

    npc.x = 0.1;
    controller.updatePositions(options.project);
    assert.equal(marker.style.left, "340px");
    mapOffsetX = 2;
    controller.updatePositions(options.project);
    assert.equal(marker.hidden, true);
    mapOffsetX = 0;
    controller.updatePositions(options.project);
    assert.equal(marker.hidden, false);
    controller.dispose();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("normal map visibility uses the player sphere and retains worker handoff", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("function isPositionWithinNPCViewDistance(");
  const end = source.indexOf("function updateVegetationVisibility()", start);
  assert.ok(start >= 0 && end > start);
  const messages = [];
  const near = { index: 1, x: 99, z: 0, groundY: 0, scale: 1, renderActive: false };
  const far = { index: 2, x: 101, z: 0, groundY: 0, scale: 1, renderActive: true };
  const context = {
    godMapViewActive: true,
    thirdPersonTestMode: false,
    player: { position: { x: 0, y: 0, z: 0 } },
    camera: { position: { x: 0, y: 500, z: 0 } },
    npcViewDistance: 100,
    illuminatedVisibilityRange: 20,
    isPositionIlluminated: () => false,
    isExpiredNPCCorpse: () => false,
    npcCrowd: [near, far],
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    clearSoldierTorchLight() {},
    clearNPCVisualInstances() {},
    registerOffscreenNPCSimulation: (npc) => messages.push({ type: "sleep", index: npc.index }),
    updateVegetationVisibility() {},
    npcPathLines: new Map(),
  };
  runInNewContext(`${source.slice(start, end)}\nthis.inside = isPositionWithinNPCViewDistance; this.update = updateNPCVisibility;`, context);
  assert.equal(context.inside(99, 0, 0), true);
  assert.equal(context.inside(100, 0, 1), false);
  assert.equal(context.inside(0, 0, 101), false);
  context.update();
  assert.equal(near.offscreenWakePending, true);
  assert.equal(near.renderActive, false);
  assert.equal(far.renderActive, false);
  assert.deepEqual(messages.map((message) => [message.type, message.index]), [["wake", 1], ["sleep", 2]]);
  const optionsStart = source.indexOf("const visibleNPCMapMarkerOptions = {");
  const optionsEnd = source.indexOf("\n};", optionsStart);
  assert.ok(optionsStart >= 0 && optionsEnd > optionsStart);
  context.npcMapMarkerPosition = {};
  context.arrowProjectileSlots = [];
  context.mapProjectileTrails = [];
  context.visibleMapProjectileInfo = {};
  context.getNPCCombatTarget = (index) => index === 7 ? { isPlayer: true } : null;
  context.getNPCFactionLabel = () => "領主派";
  runInNewContext(`${source.slice(optionsStart, optionsEnd + 3)}\nthis.markerOptions = visibleNPCMapMarkerOptions;`, context);
  assert.equal(context.markerOptions.isVisible(near), false);
  near.renderActive = true;
  assert.equal(context.markerOptions.isVisible(near), false);
  near.offscreenWakePending = false;
  assert.equal(context.markerOptions.isVisible(near), true);
  far.renderActive = true;
  assert.equal(context.markerOptions.isVisible(far), false);
  assert.equal(context.markerOptions.isProjectileVisible({ x: 0, y: 100, z: 0 }), true);
  assert.equal(context.markerOptions.isProjectileVisible({ x: 0, y: 101, z: 0 }), false);
  assert.equal(context.markerOptions.getProjectileInfo({ shooterIndex: 7 }).kind, "bolt");
  assert.equal(context.markerOptions.getProjectileInfo({ shooterIndex: -1 }), null);
  context.godMapViewActive = false;
  assert.equal(context.inside(99, 0, 0), true);
  context.godMapViewActive = true;
  context.thirdPersonTestMode = true;
  assert.equal(context.inside(0, 0, 0), false);
});

test("normal map hides NPC meshes and skips animation without changing simulation ownership", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  function getFunction(name) {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf("\n}\n", start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end + 2);
  }
  const animationStart = source.indexOf('    if (!npc.moving) npc.movementState = "idle";', source.indexOf("const npcLoopStartedAt"));
  const animationEnd = source.indexOf("    updateNPCInstances(index, npc, bob, walk, delta);", animationStart);
  assert.ok(animationStart >= 0 && animationEnd > animationStart);
  const npc = { alive: true, renderActive: true, moving: true, movementState: "run", phase: 0 };
  const meshes = [{ visible: true }, { visible: true }];
  let animationUpdates = 0;
  const context = {
    npc, npcInstances: meshes, godMapViewActive: false, thirdPersonTestMode: false,
    godMapProjectionDirty: false,
    elapsed: 1, delta: 0.1, npcRunAnimationSpeedMultiplier: 1,
    updateNPCInstances() { animationUpdates += 1; },
    document: { body: { classList: { toggle() {}, remove() {} } } },
    keys: { clear() {} }, npcPathLines: new Map(),
    syncRecruitMapPathSubscription() {}, updateNPCVisibility() {},
    cancelPlayerBowDraw() {},
    mapReturnButton: {}, mapDragHint: {}, scene: {}, worldFog: {},
    player: { position: { x: 0, z: 0 } }, camera: { up: { set() {} } },
    renderer: { domElement: {} }, gameStarted: false,
    window: { clearTimeout() {}, setTimeout() {} }, suppressPointerUnlockPauseTimer: 0,
  };
  runInNewContext(
    `${getFunction("syncNPCMapVisualVisibility")}\n${getFunction("setGodMapViewActive")}\n${getFunction("setThirdPersonTestMode")}
    this.setMap = setGodMapViewActive; this.setMode = setThirdPersonTestMode;
    this.animate = () => { for (let index = 0; index < 1; index += 1) {
      ${source.slice(animationStart, animationEnd)} updateNPCInstances(index, npc, bob, walk, delta);
    } };`,
    context,
  );
  context.animate();
  assert.equal(animationUpdates, 1);
  context.setMap(true);
  assert.ok(meshes.every((mesh) => !mesh.visible));
  assert.equal(npc.renderActive, true);
  context.animate();
  assert.equal(animationUpdates, 1);
  context.setMode(true);
  assert.ok(meshes.every((mesh) => mesh.visible));
  context.animate();
  assert.equal(animationUpdates, 2);
  context.setMode(false);
  assert.ok(meshes.every((mesh) => !mesh.visible));
  context.setMap(false);
  assert.ok(meshes.every((mesh) => mesh.visible));
  context.animate();
  assert.equal(animationUpdates, 3);
  assert.equal(npc.renderActive, true);
});

test("offscreen shots create normal-map trails without allocating directions each frame", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("      if ((thirdPersonTestMode || godMapViewActive) && action.projectile) {");
  const end = source.indexOf("      resolveCombatHit(", start);
  const updateStart = source.indexOf("function updateMapProjectileTrails(");
  const updateEnd = source.indexOf("function renderGateRock(", updateStart);
  assert.ok(start >= 0 && end > start && updateStart >= 0 && updateEnd > updateStart);
  const context = {
    thirdPersonTestMode: false,
    godMapViewActive: true,
    mapProjectileTrails: [],
    attacker: { index: 4 },
    action: { projectile: { startX: 0, startY: 0, startZ: 0, endX: 10, endY: 0, endZ: 0, duration: 1, kind: "arrow" } },
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
  };
  runInNewContext(`this.record = () => {\n${source.slice(start, end)}\n};\n${source.slice(updateStart, updateEnd)}\nthis.advance = updateMapProjectileTrails;`, context);
  context.record();
  assert.equal(context.mapProjectileTrails.length, 1);
  const direction = context.mapProjectileTrails[0].direction;
  context.advance(0.1);
  assert.equal(context.mapProjectileTrails[0].direction, direction);
  assert.equal(direction.x, 1);
  context.godMapViewActive = false;
  context.record();
  assert.equal(context.mapProjectileTrails.length, 1);
});
