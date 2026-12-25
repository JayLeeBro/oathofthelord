const pageTurnDuration = 0.22;
const pageNoiseBuffers = new WeakMap();

export function playQuestBookPageTurn(context, volume) {
  if (
    !context ||
    context.state !== "running" ||
    !Number.isFinite(volume) ||
    volume <= 0
  ) return;

  let noiseBuffer = pageNoiseBuffers.get(context);
  if (!noiseBuffer) {
    noiseBuffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * pageTurnDuration),
      context.sampleRate,
    );
    const samples = noiseBuffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = Math.random() * 2 - 1;
    }
    pageNoiseBuffers.set(context, noiseBuffer);
  }

  const now = context.currentTime;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = noiseBuffer;
  filter.type = "bandpass";
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(2800, now + 0.07);
  filter.frequency.exponentialRampToValueAtTime(1200, now + pageTurnDuration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(
    Math.min(1, volume) * 0.24,
    now + 0.012,
  );
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    now + pageTurnDuration,
  );
  source.connect(filter);
  filter.connect(gain);
  gain.connect(context.destination);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
    gain.disconnect();
  };
  source.start(now);
  source.stop(now + pageTurnDuration);
}
