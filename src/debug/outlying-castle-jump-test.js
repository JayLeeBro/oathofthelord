export function createOutlyingCastleJumpTest({
  player,
  castles,
  getSurfaceHeight,
  getJumpVelocity,
  setJumpVelocity,
}) {
  let running = false;

  function toWorld(castle, localX, localZ) {
    return {
      x:
        castle.x +
        castle.rotationCosine * localX +
        castle.rotationSine * localZ,
      z:
        castle.z -
        castle.rotationSine * localX +
        castle.rotationCosine * localZ,
    };
  }

  async function nextFrame() {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }

  async function run(options = {}) {
    if (running) throw new Error("Outlying castle jump test is already running.");
    running = true;
    const original = {
      x: player.position.x,
      y: player.position.y,
      z: player.position.z,
      velocity: getJumpVelocity(),
    };
    const reports = [];
    try {
      const selected = castles.filter(
        (castle) => !options.castleId || castle.id === options.castleId,
      );
      for (const castle of selected) {
        const landing = castle.stairs[0].landing;
        const locations = [
          { id: "foundation", localX: 0, localZ: -12, y: castle.groundY + castle.foundationHeight },
          { id: "wall", localX: 0, localZ: 30, y: castle.wallWalkHeight },
          { id: "stair-landing", localX: landing.fixed, localZ: landing.along, y: castle.wallWalkHeight },
          {
            id: "crenel-top",
            localX: -1.2,
            localZ: 28.28,
            y: castle.wallWalkHeight + castle.parapetHeight + castle.merlonHeight,
          },
        ];
        for (const location of locations) {
          const world = toWorld(castle, location.localX, location.localZ);
          player.position.set(world.x, location.y, world.z);
          setJumpVelocity(0);
          await nextFrame();
          const settledY = player.position.y;
          const surfaceY = getSurfaceHeight(world.x, world.z, settledY);
          window.dispatchEvent(
            new KeyboardEvent("keydown", {
              code: "Space",
              key: " ",
              bubbles: true,
              cancelable: true,
            }),
          );
          const keyAccepted = getJumpVelocity() > 0;
          let maximumY = settledY;
          let cleared = false;
          for (let frame = 0; frame < 24; frame += 1) {
            await nextFrame();
            maximumY = Math.max(maximumY, player.position.y);
            cleared ||= player.position.y > settledY + 0.35;
          }
          reports.push({
            castleId: castle.id,
            location: location.id,
            x: world.x,
            z: world.z,
            settledY,
            surfaceY,
            maximumY,
            rise: maximumY - settledY,
            jumpVelocity: getJumpVelocity(),
            keyAccepted,
            cleared: keyAccepted && cleared,
          });
          setJumpVelocity(0);
        }
      }
      return reports;
    } finally {
      player.position.set(original.x, original.y, original.z);
      setJumpVelocity(original.velocity);
      running = false;
    }
  }

  return { run, isRunning: () => running };
}
