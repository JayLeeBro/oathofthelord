import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

class Vector {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { Object.assign(this, { x, y, z }); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  multiplyScalar(value) {
    this.x *= value;
    this.y *= value;
    this.z *= value;
    return this;
  }
}

class Object3D {
  constructor() {
    this.children = [];
    this.position = new Vector();
    this.rotation = new Vector();
    this.scale = new Vector();
    this.visible = true;
    this.quaternion = {
      setFromUnitVectors(_from, to) { this.direction = { x: to.x, y: to.y, z: to.z }; },
    };
    this.userData = {};
  }
  add(...children) {
    for (const child of children) {
      child.removeFromParent();
      child.parent = this;
      this.children.push(child);
    }
  }
  removeFromParent() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  traverse(callback) {
    callback(this);
    for (const child of this.children) child.traverse(callback);
  }
  clone(recursive) {
    const copy = this.geometry ? new Mesh(this.geometry, this.material) : new Group();
    copy.position.set(this.position.x, this.position.y, this.position.z);
    copy.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z);
    copy.scale.set(this.scale.x, this.scale.y, this.scale.z);
    copy.name = this.name;
    copy.visible = this.visible;
    if (recursive) for (const child of this.children) copy.add(child.clone(true));
    return copy;
  }
}

class Group extends Object3D {
  constructor() {
    super();
    this.isGroup = true;
  }
}
class Geometry {
  constructor(...dimensions) { this.dimensions = dimensions; }
  dispose() { this.disposed = true; }
}
class Material {
  constructor(options) { Object.assign(this, options); }
  clone() { return new Material({ ...this }); }
  dispose() { this.disposed = true; }
}
class Mesh extends Object3D {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

const THREE = {
  Vector3: Vector,
  Group,
  Mesh,
  BoxGeometry: Geometry,
  CylinderGeometry: Geometry,
  ConeGeometry: Geometry,
  MeshStandardMaterial: Material,
  MeshBasicMaterial: Material,
};

function makeVisuals() {
  const player = new Group();
  const arms = [new Group(), new Group()];
  const camera = new Group();
  arms[0].position.set(-0.43, 1.5, 0);
  arms[1].position.set(0.43, 1.5, 0);
  const armPart = new Mesh(new Geometry(), new Material({}));
  arms[0].add(armPart, new Group());
  const soldierCrossbow = {};
  for (const name of ["stock", "limbs", "string", "grip", "trigger", "stirrup", "bolt", "boltTip"]) {
    soldierCrossbow[name] = new Mesh(new Geometry(), new Material({}));
  }
  const create = loadFactory("../src/render/player-equipment.js", "createPlayerEquipmentVisuals");
  return {
    player,
    arms,
    camera,
    armPart,
    soldierCrossbow,
    visuals: create(player, arms, camera, new Group(), soldierCrossbow),
  };
}

function loadFactory(path, name) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "")
    .replace(/^export /gm, "");
  return runInNewContext(`${source}\n${name};`, { THREE });
}

test("first-person torch avoids depth clipping without changing the world torch", () => {
  const { visuals } = makeVisuals();
  for (const part of visuals.viewTorch.children) {
    assert.equal(part.material.depthTest, false);
    assert.equal(part.renderOrder, 1000);
  }
  assert.notEqual(visuals.torch.children[0].material.depthTest, false);
  visuals.updateFlame(0);
  const firstHeight = visuals.flame.scale.y;
  visuals.updateFlame(0.1);
  assert.notEqual(visuals.flame.scale.y, firstHeight);
  assert.equal(visuals.viewTorch.children[2].scale.y, visuals.flame.scale.y);
  const firstPersonMaterial = visuals.viewTorch.children[0].material;
  visuals.dispose();
  assert.equal(firstPersonMaterial.disposed, true);
});

test("player arm parts can be hidden in first person and restored in third person", () => {
  const parts = Array.from({ length: 8 }, () => new Mesh(new Geometry(), new Material({})));
  const setVisible = loadFactory("../src/render/player-equipment.js", "setPlayerArmPartsVisible");
  setVisible(parts, false);
  assert.ok(parts.every((part) => part.visible === false));
  setVisible(parts, true);
  assert.ok(parts.every((part) => part.visible === true));
});

test("equipment visuals do not add arm copies to the camera", () => {
  const { camera, visuals } = makeVisuals();
  assert.deepEqual(camera.children, [visuals.viewCrossbow, visuals.viewTorch]);
  visuals.dispose();
});

test("player uses soldier crossbow parts and holds it with both hands", () => {
  const { player, arms, soldierCrossbow, visuals } = makeVisuals();
  assert.equal(visuals.crossbow.parent, player);
  const names = ["stock", "limbs", "string", "grip", "trigger", "stirrup", "bolt", "boltTip"];
  for (let index = 0; index < names.length; index += 1) {
    const soldierPart = soldierCrossbow[names[index]];
    assert.equal(visuals.crossbow.children[index].geometry, soldierPart.geometry);
    assert.equal(visuals.crossbow.children[index].material, soldierPart.material);
    assert.equal(visuals.viewCrossbow.children[index].geometry, soldierPart.geometry);
  }
  visuals.poseCrossbowArms();
  for (const [index, target] of [[0, [-0.06, 1.3, -0.56]], [1, [0.03, 1.3, -0.39]]]) {
    const arm = arms[index];
    const direction = arm.quaternion.direction;
    assert.ok(Math.abs(arm.position.x + direction.x * arm.scale.y * 0.59 - target[0]) < 1e-10);
    assert.ok(Math.abs(arm.position.y + direction.y * arm.scale.y * 0.59 - target[1]) < 1e-10);
    assert.ok(Math.abs(arm.position.z + direction.z * arm.scale.y * 0.59 - target[2]) < 1e-10);
  }
  visuals.dispose();
  assert.notEqual(soldierCrossbow.stock.geometry.disposed, true);
  assert.notEqual(soldierCrossbow.stock.material.disposed, true);
});

test("player bow reuses the NPC bow parts and releases only its own scene objects", () => {
  const { player, arms, camera, soldierCrossbow, visuals: initial } = makeVisuals();
  initial.dispose();
  const soldierBow = {};
  for (const name of ["bow", "stringUpper", "stringLower", "arrow", "arrowTip"]) {
    soldierBow[name] = new Mesh(new Geometry(), new Material({}));
  }
  const create = loadFactory("../src/render/player-equipment.js", "createPlayerEquipmentVisuals");
  const visuals = create(player, arms, camera, new Group(), soldierCrossbow, null, soldierBow);
  const names = ["bow", "stringUpper", "stringLower", "arrow", "arrowTip"];
  for (let index = 0; index < names.length; index += 1) {
    assert.equal(visuals.bow.children[index].geometry, soldierBow[names[index]].geometry);
    assert.equal(visuals.bow.children[index].material, soldierBow[names[index]].material);
    assert.equal(visuals.viewBow.children[index].geometry, soldierBow[names[index]].geometry);
  }
  visuals.updateBowDraw(1, true);
  for (const bow of [visuals.bow, visuals.viewBow]) {
    assert.ok(Math.abs(bow.children[1].position.z - 0.23) < 1e-10);
    assert.ok(Math.abs(bow.children[1].rotation.x + Math.atan2(0.46, 0.48)) < 1e-10);
    assert.equal(bow.children[2].rotation.x, -bow.children[1].rotation.x);
    assert.ok(Math.abs(bow.children[3].position.z - 0.19) < 1e-10);
  }
  visuals.poseBowArms(1);
  assert.ok(arms.every((arm) => Number.isFinite(arm.scale.y)));
  const drawingArm = arms[1];
  assert.ok(Math.abs(drawingArm.position.z + drawingArm.quaternion.direction.z * drawingArm.scale.y * 0.59 + 0.1) < 1e-10);
  visuals.updateBowDraw(0, false);
  for (const bow of [visuals.bow, visuals.viewBow]) {
    assert.equal(bow.children[1].position.z, 0);
    assert.equal(bow.children[1].scale.y, 0.48);
    assert.equal(bow.children[3].visible, false);
    assert.equal(bow.children[4].visible, false);
  }
  visuals.dispose();
  assert.equal(visuals.bow.parent, null);
  assert.equal(visuals.viewBow.parent, null);
  assert.notEqual(soldierBow.bow.geometry.disposed, true);
  assert.notEqual(soldierBow.bow.material.disposed, true);
});

test("third-person sword guard points forward and keeps the grip in the hand", () => {
  const player = new Group();
  const arms = [new Group(), new Group()];
  arms[1].position.set(0.43, 1.5, 0);
  const hand = new Group();
  hand.position.set(0, -0.59, 0);
  const sword = new Group();
  const grip = new Mesh(new Geometry(), new Material({}));
  grip.position.set(0, -0.12, 0);
  sword.add(grip);
  arms[1].add(hand, sword);
  player.add(...arms);
  const crossbow = {};
  for (const name of ["stock", "limbs", "string", "grip", "trigger", "stirrup", "bolt", "boltTip"]) {
    crossbow[name] = new Mesh(new Geometry(), new Material({}));
  }
  const create = loadFactory("../src/render/player-equipment.js", "createPlayerEquipmentVisuals");
  const visuals = create(player, arms, new Group(), new Group(), crossbow, sword);

  for (const limbScale of [0.8, 1.2]) {
    arms[1].scale.y = limbScale;
    visuals.poseSwordGuard(hand, grip, limbScale);
    for (const heading of [0, Math.PI / 2, -1.7]) {
      const worldPoint = (point) => {
        const armX = point[0] * arms[1].scale.x;
        const armY = point[1] * arms[1].scale.y;
        const armZ = point[2] * arms[1].scale.z;
        const x = arms[1].position.x + armX;
        const y = arms[1].position.y +
          Math.cos(arms[1].rotation.x) * armY - Math.sin(arms[1].rotation.x) * armZ;
        const z = arms[1].position.z +
          Math.sin(arms[1].rotation.x) * armY + Math.cos(arms[1].rotation.x) * armZ;
        return [
          Math.cos(heading) * x + Math.sin(heading) * z,
          y * 1.1,
          -Math.sin(heading) * x + Math.cos(heading) * z,
        ];
      };
      const swordPoint = (x, y, z) => {
        x *= sword.scale.x;
        y *= sword.scale.y;
        z *= sword.scale.z;
        return worldPoint([
          sword.position.x + Math.cos(sword.rotation.z) * x - Math.sin(sword.rotation.z) * y,
          sword.position.y + Math.sin(sword.rotation.z) * x + Math.cos(sword.rotation.z) * y,
          sword.position.z + z,
        ]);
      };
      const shoulder = worldPoint([0, 0, 0]);
      const handPoint = worldPoint([hand.position.x, hand.position.y, hand.position.z]);
      const gripPoint = swordPoint(grip.position.x, grip.position.y, grip.position.z);
      const tip = swordPoint(0, 1.18, 0);
      for (let axis = 0; axis < 3; axis += 1) {
        assert.ok(Math.abs(handPoint[axis] - gripPoint[axis]) < 1e-10);
      }
      const armX = handPoint[0] - shoulder[0];
      const armZ = handPoint[2] - shoulder[2];
      assert.ok(Math.abs(handPoint[1] - shoulder[1]) < 1e-10);
      assert.ok(armX * -Math.sin(heading) + armZ * -Math.cos(heading) > 0.58 * limbScale);
      assert.ok(Math.abs(tip[1] - gripPoint[1]) < 1e-10);
      assert.ok(Math.abs((tip[0] - gripPoint[0]) * -Math.sin(heading) +
        (tip[2] - gripPoint[2]) * -Math.cos(heading)) < 1e-10);
    }
  }
  visuals.dispose();
});

test("sword guard pose is third-person only and its scale resets on release", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const visibilityStart = source.indexOf("  const crossbowInHand =");
  const visibilityEnd = source.indexOf("  if (crossbowInHand || bowInHand) {", visibilityStart);
  assert.ok(visibilityStart >= 0 && visibilityEnd > visibilityStart);
  const worldSword = new Group();
  const equipmentVisuals = {
    viewGuardSword: {},
    crossbow: {},
    viewCrossbow: {},
    bow: {},
    viewBow: {},
    torch: {},
    viewTorch: {},
  };
  const visibilityContext = {
    playerEquipment: { crossbow: false, torch: false },
    playerSwordTransitionTimer: 0,
    playerSword: worldSword,
    swordInHand: true,
    playerGuarding: true,
    thirdPersonView: false,
    godMapViewActive: false,
    playerBowShotPending: false,
    playerBowDrawProgress: 0,
    playerBowReleasePull: 0,
    playerBowReleaseRemaining: 0,
    npcAttackDuration: 0.5,
    playerArmParts: [],
    setPlayerArmPartsVisible() {},
    playerEquipmentVisuals: equipmentVisuals,
  };
  const updateVisibility = () =>
    runInNewContext(`(() => { ${source.slice(visibilityStart, visibilityEnd)} })()`, visibilityContext);
  updateVisibility();
  assert.equal(worldSword.visible, false);
  assert.equal(equipmentVisuals.viewGuardSword.visible, true);
  visibilityContext.thirdPersonView = true;
  updateVisibility();
  assert.equal(worldSword.visible, true);
  assert.equal(equipmentVisuals.viewGuardSword.visible, false);

  const start = source.indexOf("  playerSword.scale.x = 1;");
  const end = source.indexOf("  player.rotation.y = playerFacingAngle;", start);
  assert.ok(start >= 0 && end > start);
  const sword = new Group();
  let poseCalls = 0;
  const context = {
    playerSword: sword,
    playerSwordGrip: new Group(),
    playerHands: [new Group(), new Group()],
    lordLimbLengthScale: 1.2,
    drawHandLength: 1,
    playerSwordTransitionTimer: 0,
    playerGuarding: true,
    thirdPersonView: true,
    godMapViewActive: false,
    playerEquipmentVisuals: {
      poseSwordGuard() {
        poseCalls += 1;
        sword.scale.set(1 / context.lordLimbLengthScale, 1, 1);
        sword.position.set(-0.12, -0.59, 0);
      },
    },
  };
  const update = () => runInNewContext(`(() => { ${source.slice(start, end)} })()`, context);
  update();
  assert.equal(poseCalls, 1);
  assert.equal(sword.scale.x, 1 / 1.2);
  context.playerGuarding = false;
  update();
  assert.equal(sword.scale.x, 1);
  assert.equal(sword.scale.y, 1 / 1.2);
  assert.equal(sword.position.x, 0);
  assert.equal(sword.position.y, -0.54);
  assert.equal(sword.position.z, -0.14);
  context.playerGuarding = true;
  context.thirdPersonView = false;
  update();
  context.thirdPersonView = true;
  context.godMapViewActive = true;
  update();
  assert.equal(poseCalls, 1);
});

test("original arm parts are hidden when holding a ranged weapon in first person", () => {
  const source = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8");
  const start = source.indexOf("  const crossbowInHand =");
  const end = source.indexOf("  if (crossbowInHand || bowInHand) {", start);
  assert.ok(start >= 0 && end > start);
  const parts = Array.from({ length: 8 }, () => new Mesh(new Geometry(), new Material({})));
  const context = {
    playerEquipment: { crossbow: false, bow: false, torch: false },
    playerSwordTransitionTimer: 0,
    playerSword: {},
    swordInHand: false,
    playerGuarding: false,
    thirdPersonView: false,
    godMapViewActive: false,
    playerBowShotPending: false,
    playerBowDrawProgress: 0,
    playerBowReleasePull: 0,
    playerBowReleaseRemaining: 0,
    npcAttackDuration: 0.5,
    playerArmParts: parts,
    setPlayerArmPartsVisible: loadFactory("../src/render/player-equipment.js", "setPlayerArmPartsVisible"),
    playerEquipmentVisuals: {
      viewGuardSword: {}, crossbow: {}, viewCrossbow: {}, bow: {}, viewBow: {}, torch: {}, viewTorch: {},
      updateBowDraw() {},
    },
  };
  const update = () => runInNewContext(`(() => { ${source.slice(start, end)} })()`, context);
  update();
  assert.ok(parts.every((part) => part.visible));
  context.playerEquipment.crossbow = true;
  update();
  assert.ok(parts.every((part) => !part.visible));
  context.playerEquipment.crossbow = false;
  context.playerEquipment.bow = true;
  update();
  assert.ok(parts.every((part) => !part.visible));
  context.thirdPersonView = true;
  update();
  assert.ok(parts.every((part) => part.visible));
  context.thirdPersonView = false;
  context.playerSwordTransitionTimer = 0.1;
  update();
  assert.ok(parts.every((part) => part.visible));
});

test("third-person torch matches soldier arm direction, stays upright and restores first-person attachment", () => {
  const { player, arms, visuals } = makeVisuals();
  const firstPersonTorch = visuals.viewTorch;
  const firstPersonPosition = { ...firstPersonTorch.position };
  visuals.poseTorchArm(1.12);
  const arm = arms[0];
  const direction = arm.quaternion.direction;
  const handX = arm.position.x + direction.x * arm.scale.y * 0.59;
  const handY = arm.position.y + direction.y * arm.scale.y * 0.59;
  const handZ = arm.position.z + direction.z * arm.scale.y * 0.59;
  assert.ok(Math.abs(arm.scale.y - 1.12) < 1e-10);
  assert.ok(Math.abs(Math.hypot(handX - arm.position.x, handY - arm.position.y, handZ - arm.position.z) - 0.59 * 1.12) < 1e-10);
  assert.ok(Math.abs((handX - arm.position.x) / handZ - 0.5) < 1e-10);
  assert.ok(Math.abs((handY - arm.position.y) / handZ - 0.02 / 0.22) < 1e-10);
  assert.equal(visuals.torch.parent, player);
  assert.ok(Math.abs(visuals.torch.position.x - handX) < 1e-10);
  assert.ok(Math.abs(visuals.torch.position.y - handY - 0.33) < 1e-10);
  assert.ok(Math.abs(visuals.torch.position.z - handZ) < 1e-10);
  assert.deepEqual({ ...firstPersonTorch.position }, firstPersonPosition);
  visuals.restoreTorchParent();
  assert.equal(visuals.torch.parent, arm);
  assert.deepEqual({ ...visuals.torch.position }, { x: 0, y: -0.55, z: -0.04 });
  visuals.dispose();
});

test("lord chest has a bottom-aligned collision body and opens once collected", () => {
  const create = loadFactory("../src/world/lord-chest.js", "createLordChest");
  const chest = create();
  const body = chest.root.children[0];
  assert.equal(body.position.y - body.geometry.dimensions[1] / 2, 0);
  assert.equal(body.userData.sceneCollision, true);
  const lid = chest.root.children[1];
  assert.equal(lid.rotation.x, 0);
  chest.open();
  assert.ok(lid.rotation.x > 0);
  chest.dispose();
  assert.equal(body.geometry.disposed, true);
});
