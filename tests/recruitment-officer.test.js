import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {
  advanceRecruitmentOfficerRespawn,
  getRecruitmentOfficerDuty,
  isRecruitmentOfficerSeated,
} from "../src/entities/recruitment-officer.js";

const main = readFileSync(new URL("../src/core/main-loop.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const world = readFileSync(new URL("../src/world/recruitment-station.js", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/m, "")
  .replace("export function", "function");

function getFunction(name) {
  const start = main.indexOf(`function ${name}(`);
  const end = main.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start);
  return main.slice(start, end + 2);
}

function createStation() {
  class Position {
    constructor() { this.x = 0; this.y = 0; this.z = 0; }
    set(x, y, z) { Object.assign(this, { x, y, z }); }
  }
  class Group {
    constructor() { this.children = []; this.position = new Position(); }
    add(...children) { this.children.push(...children); }
  }
  class Mesh {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.position = new Position();
      this.userData = {};
    }
  }
  class InstancedMesh extends Mesh {
    setMatrixAt() {}
  }
  class BoxGeometry {
    constructor(width, height, depth) { Object.assign(this, { width, height, depth }); }
  }
  class Matrix4 {
    makeTranslation() { return this; }
  }
  class MeshStandardMaterial {}
  const context = { THREE: { Group, Mesh, InstancedMesh, BoxGeometry, Matrix4, MeshStandardMaterial } };
  runInNewContext(`${world}\nthis.create = createRecruitmentStation;`, context);
  return context.create();
}

test("the chair is close to the desk, with legs clear and both hands on the tabletop", () => {
  const station = createStation();
  const table = station.root.children.find((child) => child.geometry.width === 2.2);
  const chair = station.root.children.find((child) => child.geometry.width === 0.66 && child.geometry.depth === 0.66);
  const chairFront = chair.position.z - chair.geometry.depth / 2;
  const tableFront = table.position.z + table.geometry.depth / 2;
  assert.ok(chairFront - tableFront > 0.15 && chairFront - tableFront < 0.3);
  assert.ok(station.seatZ - 0.405 * 0.86 < chairFront);
  assert.ok(Math.abs(station.seatZ + station.centerZ - 0.82) < 1e-9);
  assert.ok(Math.abs(station.officerZ + station.centerZ - 2.35) < 1e-9);

  const branch = main.indexOf("} else if (sittingAtRecruitmentDesk) {");
  const start = main.indexOf("      handX = side * 0.22;", branch);
  const end = main.indexOf("      setNPCPartBetween", start);
  const poseStart = main.indexOf("  const recruitmentHandY =");
  const poseEnd = main.indexOf("  if (campFireside)", poseStart);
  const armorBranch = main.indexOf("if (sittingAtRecruitmentDesk) {", main.indexOf("if (npc.soldierType >= 0)"));
  const armorStart = main.indexOf("        handX = side * 0.22;", armorBranch);
  const armorEnd = main.indexOf("      } else if (assignedGateDuty)", armorStart);
  assert.ok(branch >= 0 && start > branch && end > start);
  assert.ok(poseStart >= 0 && poseEnd > poseStart && armorEnd > armorStart);
  for (const scale of [0.86, 1.06]) {
    for (const side of [-1, 1]) {
      const context = {
        side,
        npc: {
          scale, groundY: 0,
          recruitmentStation: {
            tableTopY: station.tableTopY,
            tableFrontZ: station.tableFrontZ,
            seatZ: station.seatZ,
          },
        },
        sittingAtRecruitmentDesk: true, handX: 0, handY: 0, handZ: 0,
      };
      runInNewContext(`{${main.slice(poseStart, poseEnd)}${main.slice(start, end)}}`, context);
      const handBottom = 0.24 + (context.handY - 0.08) * scale;
      const handZ = station.seatZ + context.handZ * scale;
      assert.ok(Math.abs(handBottom - station.tableTopY) < 1e-9);
      assert.ok(handZ < tableFront && handZ > table.position.z - table.geometry.depth / 2);
      assert.equal(Math.sign(context.handX), side);
      const skinHand = [context.handX, context.handY, context.handZ];
      runInNewContext(`{${main.slice(poseStart, poseEnd)}${main.slice(armorStart, armorEnd)}}`, context);
      assert.deepEqual([context.handX, context.handY, context.handZ], skinHand);
    }
  }
});

test("a seated recruitment officer breathes without tilting the desk pose", () => {
  const breathStart = main.indexOf("  const idleBreathing =");
  const breathEnd = main.indexOf("  const lungeDistance =", breathStart);
  const scaleStart = main.indexOf("  const breathingScale =");
  const scaleEnd = main.indexOf("  setNPCPart(", scaleStart);
  const rotationStart = main.indexOf("  npcRootTransform.rotation.set(");
  const rotationEnd = main.indexOf("  npcRootTransform.scale.setScalar(", rotationStart);
  const samples = [];
  for (const elapsed of [0, Math.PI / 4.4]) {
    const context = {
      npc: { alive: true, moving: false, attackTimer: 0, phase: 0, heading: 0 },
      elapsed, assignedGateDuty: false, sittingAtRecruitmentDesk: true,
      attackLean: 0, combatMotion: 0, taskLean: 0, slashHipTurn: 0,
      mountedArcherTarget: null,
      npcRootTransform: { rotation: { set(x) { samples.push({ rotation: x }); } } },
    };
    runInNewContext(
      `${main.slice(breathStart, breathEnd)}${main.slice(scaleStart, scaleEnd)}${main.slice(rotationStart, rotationEnd)}\nthis.breathingScale = breathingScale;`,
      context,
    );
    samples[samples.length - 1].scale = context.breathingScale;
  }
  assert.ok(samples[1].scale > samples[0].scale);
  assert.equal(samples[0].rotation, 0);
  assert.equal(samples[1].rotation, 0);
});

test("the chair seat and backrest retain their collision boxes", () => {
  const station = createStation();
  const chairSeat = station.root.children.find(
    (child) =>
      child.geometry.width === 0.66 &&
      child.geometry.height === 0.12 &&
      child.geometry.depth === 0.66,
  );
  const chairBack = station.root.children.find(
    (child) =>
      child.geometry.width === 0.66 &&
      child.geometry.height === 0.85 &&
      child.geometry.depth === 0.1,
  );
  assert.ok(chairSeat);
  assert.ok(chairBack);
  assert.equal(chairSeat.userData.sceneCollision, true);
  assert.equal(chairBack.userData.sceneCollision, true);
});

test("recruitment duty recognizes the real seat while retaining its return target", () => {
  const officer = {
    alive: true,
    role: "soldier",
    profession: "recruiter",
    x: 0,
    z: -1.25,
    recruitmentStation: { x: 0, z: 0, seatZ: -1.25, heading: 0 },
    aiState: "recruitment-desk",
    taskPhase: "act",
  };
  assert.equal(getRecruitmentOfficerDuty(officer), "seated");
  officer.aiState = "recruitment-return";
  officer.taskPhase = "travel";
  assert.equal(getRecruitmentOfficerDuty(officer), "return");
});

test("a seated officer remains a collision obstacle but cannot be pushed", () => {
  const officer = {
    alive: true, renderActive: true, role: "soldier", profession: "recruiter",
    aiState: "recruitment-desk", taskPhase: "act",
    x: 0, z: 0, groundY: 0, scale: 1, navPath: [],
  };
  const context = {
    isRecruitmentOfficerSeated, npcCrowd: [officer],
    npcCollisionRadius: 0.4, npcCollisionHeight: 1.8,
    player: { position: { x: 0.2, y: 0, z: 0 } },
    playerCollisionRadius: 0.4, playerCollisionHeight: 1.7,
    forEachNearbyNPC(_x, _z, _radius, callback) { callback(officer); },
    getNPCGroundHeightAt() { return 0; },
  };
  runInNewContext(
    `${getFunction("applyNPCSeparation")}\n${getFunction("pushNPCsFromPlayer")}\n` +
    `${getFunction("pushNPCsBlockingMove")}\n${getFunction("hitsNPC")}\n` +
    "this.separate = applyNPCSeparation; this.pushPlayer = pushNPCsFromPlayer; " +
    "this.pushNPC = pushNPCsBlockingMove; this.hits = hitsNPC;",
    context,
  );
  context.separate(officer, 0.1);
  context.pushPlayer(1, 0);
  const mover = { x: 0.2, z: 0, scale: 1, role: "soldier" };
  assert.equal(context.pushNPC(mover, 0.2, 0, 1, 0), false);
  assert.equal(context.hits(0.2, 0, 0, 1.7, 0.4), true);
  assert.equal(officer.x, 0);
  assert.equal(officer.z, 0);
});

test("aiming and E reach the seated officer through the desk but not through walls", () => {
  const officer = {
    index: 1, alive: true, renderActive: true, role: "soldier", profession: "recruiter",
    aiState: "recruitment-desk", taskPhase: "act", x: 0, z: 2,
    groundY: 0, scale: 1, thoughtTimer: 0, healthBarTimer: 0,
    recruitmentStation: { chairX: 0, seatZ: 0 },
  };
  const table = {
    minX: -1, maxX: 1, minY: 0, maxY: 1.01, minZ: -1.5, maxZ: -1,
    sceneObjectId: "central-recruitment-station",
  };
  const boxes = [table];
  const origin = { x: 0, y: 0.5, z: -3 };
  const length = Math.hypot(0.89, 3);
  let interacted = null;
  const context = {
    camera: {
      position: origin,
      updateMatrixWorld() {},
      getWorldDirection(out) { out.x = 0; out.y = 0.89 / length; out.z = 3 / length; },
    },
    npcCrosshairDirection: {}, npcCrowd: [officer], isRecruitmentOfficerSeated,
    wallCollisionBoxes: [], wallTopY: 7, stairRailingCollisionBoxes: [],
    stairSolidCollisionBoxes: [], stairWallCollisionBoxes: [],
    towerLintelCollisionBoxes: [], courtyardStructureCollisionBoxes: boxes,
    blocksRangedLineOfSight: (box) => box.blocksRangedLineOfSight !== false,
    lineHitsOutlyingCastleGate: () => false, lineHitsTower: () => false,
    hitsCityWall: () => false,
    THREE: { MathUtils: { lerp: (a, b, t) => a + (b - a) * t } },
    crosshairNPCIndex: -1, elapsed: 0,
    canQueueNPCThought: () => true,
    chooseNPCThought: () => "ready",
    queueNPCThought: (npc) => { interacted = npc; },
    openRecruitmentPicker: () => { interacted = officer; },
    showToast: () => assert.fail("interaction should succeed"),
  };
  runInNewContext(
    `${getFunction("getLineBoxIntersection")}\n${getFunction("isRangedLineBlocked")}\n` +
    `${getFunction("findNPCAtCrosshair")}\n${getFunction("interactWithCrosshairNPC")}\n` +
    "this.find = findNPCAtCrosshair; this.interact = interactWithCrosshairNPC; this.blocked = isRangedLineBlocked;",
    context,
  );
  assert.equal(context.blocked(0, 0.5, -3, 0, 1.39, 0), true);
  assert.equal(context.find(), officer);
  context.interact();
  assert.equal(interacted, officer);
  boxes.push({ minX: -1, maxX: 1, minY: 0, maxY: 3, minZ: -2.5, maxZ: -2 });
  assert.equal(context.find(), null);
});

test("NPC crosshair interaction is limited to five units", () => {
  const npc = {
    index: 1, alive: true, renderActive: true, profession: "citizen",
    x: 0, z: 5, groundY: 0, scale: 1,
  };
  const context = {
    camera: {
      position: { x: 0, y: 1.15, z: 0 },
      updateMatrixWorld() {},
      getWorldDirection(out) { out.x = 0; out.y = 0; out.z = 1; },
    },
    npcCrosshairDirection: {}, npcCrowd: [npc], isRecruitmentOfficerSeated,
    isRangedLineBlocked: () => false,
  };
  runInNewContext(`${getFunction("findNPCAtCrosshair")}\nthis.find = findNPCAtCrosshair;`, context);
  assert.equal(context.find(), npc);
  npc.z = 5.01;
  assert.equal(context.find(), null);
});

test("the visible officer ignores enemies outside and returns when they leave", () => {
  const collisionGridUpdates = [];
  const officer = {
    index: 1, alive: true, role: "soldier", profession: "recruiter",
    x: 0, z: 0,
    recruitmentStation: { x: 0, z: 0, seatZ: -1.25, heading: 0 },
    aiState: "recruitment-desk", taskPhase: "act", aiDecisionTimer: 0,
    thoughtTimer: 0, healthBarTimer: 0, targetIndex: -1, attackTargetIndex: -1,
    navPath: [], navRetryTimer: 0,
  };
  const enemy = { index: 2, alive: true, hostile: true, inside: false, x: 4, z: 0 };
  const npcCrowd = [];
  npcCrowd[0] = { alive: false };
  npcCrowd[1] = officer;
  npcCrowd[2] = enemy;
  const context = {
    npcCrowd, gameStarted: true, playerCombatant: { x: 0, z: 0 },
    getRecruitmentOfficerDuty, isRecruitmentOfficerSeated,
    getNPCCombatTarget: (index) => npcCrowd[index],
    canNPCFightTarget: (_npc, target) => Boolean(target?.hostile && target.inside),
    canTargetPlayer: () => false,
    getNPCFaction: () => "lord",
    engageNPC: (npc) => { npc.moving = true; },
    findNearbyWalkableMealExitPosition: () => ({ x: 1.8, z: -1.25, groundY: 0 }),
    moveNPCTo: (npc, x, z) => { npc.x = x; npc.z = z; npc.moving = false; },
    updateNPCCollisionGridPosition: (_npc, previousX, previousZ) => {
      collisionGridUpdates.push([previousX, previousZ]);
    },
    syncNPCGroundHeight() {},
  };
  runInNewContext(
    `${getFunction("findRecruitmentOfficerInteriorTarget")}\n` +
    `${getFunction("updateRecruitmentOfficerBrain")}\n` +
    "this.update = updateRecruitmentOfficerBrain;",
    context,
  );
  context.update(officer, 0.5);
  assert.equal(officer.aiState, "recruitment-desk");
  assert.equal(officer.z, officer.recruitmentStation.seatZ);
  assert.deepEqual(collisionGridUpdates, [[0, 0]]);
  enemy.inside = true;
  context.update(officer, 0.5);
  assert.equal(officer.aiState, "engage");
  assert.equal(officer.targetIndex, enemy.index);
  assert.equal(officer.x, 1.8);
  assert.deepEqual(collisionGridUpdates.at(-1), [0, -1.25]);
  officer.x = 2;
  enemy.inside = false;
  context.update(officer, 0.5);
  assert.equal(officer.aiState, "recruitment-return");
  assert.equal(officer.targetIndex, -1);
  officer.x = 0;
  context.update(officer, 0.5);
  assert.equal(officer.aiState, "recruitment-desk");
});

test("the visible officer waits in the chair until a safe combat exit exists", () => {
  const officer = {
    index: 1, alive: true, role: "soldier", profession: "recruiter",
    x: 0, z: -1.25, recruitmentStation: { x: 0, z: 0, seatZ: -1.25 },
    aiState: "recruitment-desk", taskPhase: "act", aiDecisionTimer: 1,
    thoughtTimer: 0, healthBarTimer: 0, targetIndex: 2, navPath: [],
  };
  const enemy = { index: 2, alive: true };
  let exit = null;
  const context = {
    isRecruitmentOfficerSeated, getRecruitmentOfficerDuty,
    getNPCCombatTarget: () => enemy, canNPCFightTarget: () => true,
    findNearbyWalkableMealExitPosition: () => exit,
    updateNPCCollisionGridPosition() {}, engageNPC() {},
  };
  runInNewContext(`${getFunction("updateRecruitmentOfficerBrain")}\nthis.update = updateRecruitmentOfficerBrain;`, context);
  context.update(officer, 0.1);
  assert.equal(officer.aiState, "recruitment-desk");
  assert.equal(officer.z, -1.25);
  exit = { x: 1.8, z: -1.25, groundY: 0 };
  context.update(officer, 0.1);
  assert.equal(officer.aiState, "engage");
  assert.equal(officer.x, 1.8);
});

test("the visible officer cannot strike an enemy outside the central castle", () => {
  const context = {
    isPhysicallyInsideCity: (target) => target.inside,
    canSoldierEngageTarget: () => true,
    isMeleeWallTarget: () => false,
  };
  runInNewContext(`${getFunction("canNPCFightTarget")}\nthis.canFight = canNPCFightTarget;`, context);
  const officer = { profession: "recruiter", weaponType: 0, groundY: 0 };
  assert.equal(context.canFight(officer, { inside: false, groundY: 0 }), false);
  assert.equal(context.canFight(officer, { inside: true, groundY: 0 }), true);
});

test("respawn waits five safe minutes and restarts after renewed fighting", () => {
  const state = { remaining: 300, inBattle: false };
  assert.equal(advanceRecruitmentOfficerRespawn(state, true, 600), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, false, 0.5), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, false, 299.9), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, true, 1), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, false, 0.5), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, false, 299.9), false);
  assert.equal(advanceRecruitmentOfficerRespawn(state, false, 0.1), true);
});

test("respawn waits for worker retirement and reactivates the new generation offscreen", () => {
  const initial = {
    index: 1, generation: 0, alive: true, x: 0, z: 0, groundY: 0, scale: 1,
    profession: "recruiter", recyclePinned: true, navPath: [],
    aiState: "recruitment-desk", taskPhase: "act",
  };
  const officer = {
    ...initial, generation: 4, alive: false, scale: 0, recycleReady: false,
    aiState: "dead", staleCombatTarget: 2,
  };
  const messages = [];
  let registered = 0;
  const context = {
    recruitmentOfficer: officer, recruitmentOfficerInitialState: initial,
    recruitmentRespawnState: { remaining: 300, inBattle: false },
    recruitmentRespawnLastTime: 0,
    centralCastleHostileNearby: false, gateAttackAlertTimer: 0, castleDefenseAlert: false,
    isCentralGarrisonInCombat: () => false,
    advanceRecruitmentOfficerRespawn,
    isExpiredNPCCorpse: (npc) => !npc.alive && npc.scale === 0,
    removeNPCVisualCorpse: (npc) => { npc.scale = 0; },
    hasNPCSlotProjectiles: () => false, arrowProjectileSlots: [], gateRockSlots: [],
    npcCollisionGrid: { remove() {} },
    isPositionWithinNPCViewDistance: () => false,
    npcOffscreenWorker: { postMessage: (message) => messages.push(message) },
    addNPCToCollisionGrid() {}, refreshCombatantCaches() {},
    registerOffscreenNPCSimulation() { registered += 1; },
  };
  runInNewContext(`${getFunction("isCentralCastleBattleActive")}\n${getFunction("updateRecruitmentOfficerRespawn")}\nthis.update = updateRecruitmentOfficerRespawn;`, context);
  context.update(299900);
  assert.equal(officer.alive, false);
  context.update(300000);
  assert.equal(officer.alive, false);
  officer.recycleReady = true;
  context.update(300500);
  assert.equal(officer.alive, true);
  assert.equal(officer.generation, 5);
  assert.equal(officer.aiState, "recruitment-desk");
  assert.equal(officer.staleCombatTarget, undefined);
  assert.equal(officer.recyclePinned, true);
  assert.equal(registered, 1);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "activate-slot");
  assert.equal(messages[0].generation, 5);
});
