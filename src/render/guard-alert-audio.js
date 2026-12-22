const recordings = [
  new URL("../../assets/audio/guard-alert-1.wav", import.meta.url).href,
  new URL("../../assets/audio/guard-alert-2.wav", import.meta.url).href,
];

export function createGuardAlertAudio(context, fetchAudio = fetch) {
  let buffers = null;
  let active = null;
  let lastPlayedAt = -Infinity;

  Promise.all(recordings.map(async (url) => {
    const response = await fetchAudio(url);
    if (!response.ok) throw new Error(`Unable to load ${url}: ${response.status}`);
    return context.decodeAudioData(await response.arrayBuffer());
  })).then((loaded) => {
    buffers = loaded;
  }).catch((error) => {
    console.error("Unable to load guard alert voices.", error);
  });

  function update(volume) {
    if (!active) return false;
    const { panner, gain, npc } = active;
    const now = context.currentTime;
    gain.gain.setValueAtTime(Math.max(0, volume), now);
    if (panner.positionX) {
      panner.positionX.setValueAtTime(npc.x, now);
      panner.positionY.setValueAtTime(npc.groundY + 1.5, now);
      panner.positionZ.setValueAtTime(npc.z, now);
    } else {
      panner.setPosition(npc.x, npc.groundY + 1.5, npc.z);
    }
    return true;
  }

  function play(npc, listenerPosition, volume) {
    if (
      !buffers || active || volume <= 0 || context.state !== "running" ||
      context.currentTime - lastPlayedAt < 8 ||
      Math.hypot(
        npc.x - listenerPosition.x,
        npc.groundY + 1.5 - listenerPosition.y,
        npc.z - listenerPosition.z,
      ) >= 100
    ) return false;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const panner = context.createPanner();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)];
    panner.panningModel = "HRTF";
    panner.distanceModel = "linear";
    panner.refDistance = 4;
    panner.maxDistance = 100;
    panner.rolloffFactor = 1;
    source.connect(gain);
    gain.connect(panner);
    panner.connect(context.destination);
    active = { source, gain, panner, npc };
    update(volume);
    source.addEventListener("ended", () => {
      source.disconnect();
      gain.disconnect();
      panner.disconnect();
      active = null;
    }, { once: true });
    lastPlayedAt = context.currentTime;
    source.start();
    return true;
  }

  return { play, update };
}
