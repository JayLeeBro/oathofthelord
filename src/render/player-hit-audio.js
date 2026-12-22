export function createPlayerHitAudio(context, fetchAudio = fetch) {
  const recordings = [
    new URL("../../assets/audio/player-hit-1.wav", import.meta.url).href,
    new URL("../../assets/audio/player-hit-2.wav", import.meta.url).href,
    new URL("../../assets/audio/player-hit-3.wav", import.meta.url).href,
  ];
  let buffers = null;
  let pendingVolume = 0;
  let lastPlayedAt = -Infinity;

  function play(volume) {
    if (volume <= 0 || context.state !== "running") return;
    if (!buffers) {
      pendingVolume = volume;
      return;
    }
    if (context.currentTime - lastPlayedAt < 0.5) return;
    lastPlayedAt = context.currentTime;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)];
    gain.gain.value = Math.min(1, volume);
    source.connect(gain);
    gain.connect(context.destination);
    source.addEventListener("ended", () => {
      source.disconnect();
      gain.disconnect();
    }, { once: true });
    source.start();
  }

  Promise.all(recordings.map(async (url) => {
    const response = await fetchAudio(url);
    if (!response.ok) throw new Error(`Unable to load ${url}: ${response.status}`);
    return context.decodeAudioData(await response.arrayBuffer());
  })).then((loaded) => {
    buffers = loaded;
    if (pendingVolume > 0) play(pendingVolume);
    pendingVolume = 0;
  }).catch((error) => {
    console.error("Unable to load player injury sounds.", error);
  });

  return { play };
}
