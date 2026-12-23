import * as THREE from "three";
import {
  createRainOccluderIndex,
  isRainOccludedByVolume,
} from "./rain-occluder-index.js";

export function createRainWeather(scene, options = {}) {
  const dropCount = options.dropCount ?? 1100;
  const radius = options.radius ?? 34;
  const ceiling = options.ceiling ?? 42;
  const positions = new Float32Array(dropCount * 6);
  const drops = [];
  const rainOccluders = [];
  const rainOccluderVolumes = [];
  const rainRaycaster = new THREE.Raycaster();
  const rainRayOrigin = new THREE.Vector3();
  const rainRayDirection = new THREE.Vector3(0, -1, 0);
  const rainIntersections = [];
  let rainOccluderIndex = null;
  let occludersCollected = false;
  let seed = options.seed ?? 48271;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let index = 0; index < dropCount; index += 1) {
    const distance = Math.sqrt(random()) * radius;
    const angle = random() * Math.PI * 2;
    drops.push({
      x: Math.cos(angle) * distance,
      y: random() * ceiling - 3,
      z: Math.sin(angle) * distance,
      speed: 25 + random() * 16,
      length: 0.65 + random() * 0.75,
      drift: 0.12 + random() * 0.16,
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const material = new THREE.LineBasicMaterial({
    color: "#bcd5dc",
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    depthTest: true,
    fog: true,
  });
  const rain = new THREE.LineSegments(geometry, material);
  rain.name = "rain-weather";
  rain.frustumCulled = false;
  rain.renderOrder = 7;
  scene.add(rain);

  let audioContext = null;
  let rainOutput = null;
  let rainNoiseSources = [];
  let rainAudioNodes = [];
  let audioVolume = 0;
  let audioIntensity = options.intensity ?? 0.9;
  let audioEnabled = true;
  let dropAudioTimer = 0;
  let nextDropAudioDelay = 0.22;

  function refreshRainOccluders() {
    rainOccluders.length = 0;
    scene.traverse((object) => {
      if (object.isMesh && object.userData.rainOccluder === true) {
        rainOccluders.push(object);
      }
    });
    rainOccluderIndex = createRainOccluderIndex(rainOccluders);
    occludersCollected = true;
  }

  function invalidateRainOccluders() {
    rainOccluders.length = 0;
    rainOccluderIndex = null;
    occludersCollected = false;
  }

  function registerRainOccluderVolume(volume) {
    if (
      !volume ||
      !Number.isFinite(volume.centerX) ||
      !Number.isFinite(volume.centerZ) ||
      !Number.isFinite(volume.halfWidth) ||
      !Number.isFinite(volume.halfDepth) ||
      !Number.isFinite(volume.rotationCosine) ||
      !Number.isFinite(volume.rotationSine) ||
      !Number.isFinite(volume.height) ||
      volume.halfWidth <= 0 ||
      volume.halfDepth <= 0
    ) {
      throw new TypeError("Rain occluder volumes require finite centers, positive dimensions, rotation, and height.");
    }
    const boundsHalfWidthX =
      Math.abs(volume.rotationCosine) * volume.halfWidth +
      Math.abs(volume.rotationSine) * volume.halfDepth;
    const boundsHalfWidthZ =
      Math.abs(volume.rotationSine) * volume.halfWidth +
      Math.abs(volume.rotationCosine) * volume.halfDepth;
    rainOccluderVolumes.push({
      ...volume,
      boundsHalfWidthX,
      boundsHalfWidthZ,
    });
  }

  function respawnDrop(drop) {
    const distance = Math.sqrt(random()) * radius;
    const angle = random() * Math.PI * 2;
    drop.x = Math.cos(angle) * distance;
    drop.z = Math.sin(angle) * distance;
    drop.y = ceiling - random() * 8;
  }

  function updateRainOutput() {
    if (!rainOutput || !audioContext) return;
    const targetVolume = audioEnabled
      ? Math.max(0.0001, audioVolume * audioIntensity * 0.065)
      : 0.0001;
    rainOutput.gain.cancelScheduledValues(audioContext.currentTime);
    rainOutput.gain.setTargetAtTime(
      targetVolume,
      audioContext.currentTime,
      0.08,
    );
  }

  function startAudio(context, volume = 0.7) {
    if (!context) return;
    audioContext = context;
    audioVolume = volume;
    if (rainNoiseSources.length > 0) {
      if (context.state === "suspended") {
        context.resume().catch((error) => {
          console.error("Unable to resume rain audio.", error);
        });
      }
      updateRainOutput();
      return;
    }

    const frameCount = Math.ceil(context.sampleRate * 12);
    const noiseBuffer = context.createBuffer(2, frameCount, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = noiseBuffer.getChannelData(channel);
      let brown = 0;
      let pink = 0;
      let slowVariation = 0;
      for (let index = 0; index < frameCount; index += 1) {
        const white = Math.random() * 2 - 1;
        brown = (brown + 0.015 * white) / 1.015;
        pink = pink * 0.985 + white * 0.015;
        slowVariation = slowVariation * 0.9997 + white * 0.0003;
        const gust = 0.74 + slowVariation * 0.6;
        samples[index] = (white * 0.32 + pink * 0.9 + brown * 1.7) * gust;
      }
    }

    rainOutput = context.createGain();
    rainOutput.gain.value = 0.0001;

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.35;
    compressor.connect(rainOutput);
    rainOutput.connect(context.destination);

    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    rainNoiseSources.push(source);

    const layers = [
      { type: "lowpass", frequency: 780, gain: 0.48, q: 0.45 },
      { type: "bandpass", frequency: 1850, gain: 0.42, q: 0.28 },
      { type: "highpass", frequency: 4700, gain: 0.18, q: 0.2 },
    ];
    for (const layer of layers) {
      const filter = context.createBiquadFilter();
      filter.type = layer.type;
      filter.frequency.value = layer.frequency;
      filter.Q.value = layer.q;
      const gain = context.createGain();
      gain.gain.value = layer.gain;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(compressor);
      rainAudioNodes.push(filter, gain);
    }

    const movement = context.createGain();
    movement.gain.value = 0.92;
    rainAudioNodes.push(movement);
    rainOutput.disconnect();
    rainOutput.connect(movement);
    movement.connect(context.destination);

    const modulation = context.createOscillator();
    modulation.type = "sine";
    modulation.frequency.value = 0.11;
    const modulationDepth = context.createGain();
    modulationDepth.gain.value = 0.08;
    modulation.connect(modulationDepth);
    modulationDepth.connect(movement.gain);
    modulation.start();
    rainAudioNodes.push(modulation, modulationDepth);
    source.start();

    if (context.state === "suspended") {
      context.resume().catch((error) => {
        console.error("Unable to resume rain audio.", error);
      });
    }
    updateRainOutput();
  }

  function playRainDrop() {
    if (
      !audioContext ||
      !rainOutput ||
      !audioEnabled ||
      audioContext.state !== "running"
    ) {
      return;
    }

    const duration = 0.045 + Math.random() * 0.055;
    const frameCount = Math.ceil(audioContext.sampleRate * duration);
    const buffer = audioContext.createBuffer(1, frameCount, audioContext.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < frameCount; index += 1) {
      const progress = index / frameCount;
      samples[index] =
        (Math.random() * 2 - 1) *
        Math.pow(1 - progress, 5) *
        (0.55 + Math.random() * 0.45);
    }

    const now = audioContext.currentTime;
    const source = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const gain = audioContext.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = 2800 + Math.random() * 4200;
    filter.Q.value = 2.5 + Math.random() * 3;
    gain.gain.setValueAtTime(0.018 + Math.random() * 0.028, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(rainOutput);
    source.start(now);
    source.addEventListener(
      "ended",
      () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
      },
      { once: true },
    );
  }

  function setVolume(volume) {
    audioVolume = Math.max(0, Number(volume) || 0);
    updateRainOutput();
  }

  function setAudioEnabled(enabled) {
    audioEnabled = Boolean(enabled);
    updateRainOutput();
  }

  function update(delta, anchor, visible = true) {
    if (!occludersCollected) refreshRainOccluders();
    rain.visible = visible;
    setAudioEnabled(visible);
    if (!visible) return;
    rainOccluderIndex.refresh();
    dropAudioTimer += delta;
    if (dropAudioTimer >= nextDropAudioDelay) {
      playRainDrop();
      dropAudioTimer = 0;
      nextDropAudioDelay = 0.08 + Math.random() * (0.38 / Math.max(audioIntensity, 0.2));
    }
    for (let index = 0; index < drops.length; index += 1) {
      const drop = drops[index];
      drop.y -= drop.speed * delta;
      const worldX = anchor.x + drop.x;
      const worldZ = anchor.z + drop.z;
      const worldBottomY = anchor.y + drop.y;
      let hitRoof = false;
      for (let volumeIndex = 0; volumeIndex < rainOccluderVolumes.length; volumeIndex += 1) {
        if (isRainOccludedByVolume(
          rainOccluderVolumes[volumeIndex],
          worldX,
          worldZ,
          worldBottomY,
        )) {
          hitRoof = true;
          break;
        }
      }
      const nearbyOccluders = hitRoof ? null : rainOccluderIndex.getCell(worldX, worldZ);
      if (!hitRoof && (nearbyOccluders || rainOccluderIndex.alwaysCheck.length > 0)) {
        rainRayOrigin.set(worldX, anchor.y + ceiling + 4, worldZ);
        rainRaycaster.set(rainRayOrigin, rainRayDirection);
        rainIntersections.length = 0;
        if (nearbyOccluders) {
          rainRaycaster.intersectObjects(nearbyOccluders, false, rainIntersections);
        }
        if (rainOccluderIndex.alwaysCheck.length > 0) {
          rainRaycaster.intersectObjects(rainOccluderIndex.alwaysCheck, false, rainIntersections);
        }
        const intersection = rainIntersections[0];
        hitRoof =
          intersection !== undefined &&
          worldBottomY <= intersection.point.y + 0.06;
      }
      if (
        hitRoof ||
        drop.y < -4 ||
        Math.abs(drop.x) > radius + 8 ||
        Math.abs(drop.z) > radius + 8
      ) {
        respawnDrop(drop);
      }

      const offset = index * 6;
      positions[offset] = anchor.x + drop.x;
      positions[offset + 1] = anchor.y + drop.y + drop.length;
      positions[offset + 2] = anchor.z + drop.z;
      positions[offset + 3] = anchor.x + drop.x;
      positions[offset + 4] = anchor.y + drop.y;
      positions[offset + 5] = anchor.z + drop.z;
    }
    geometry.attributes.position.needsUpdate = true;
  }

  function setIntensity(intensity) {
    material.opacity = 0.18 + intensity * 0.3;
    audioIntensity = Math.max(0, Number(intensity) || 0);
    updateRainOutput();
  }

  function dispose() {
    for (const source of rainNoiseSources) {
      source.stop();
      source.disconnect();
    }
    rainNoiseSources = [];
    for (const node of rainAudioNodes) {
      node.stop?.();
      node.disconnect();
    }
    rainAudioNodes = [];
    if (rainOutput) rainOutput.disconnect();
    rainOccluderVolumes.length = 0;
    scene.remove(rain);
    geometry.dispose();
    material.dispose();
  }

  return {
    update,
    setIntensity,
    startAudio,
    setVolume,
    setAudioEnabled,
    invalidateRainOccluders,
    registerRainOccluderVolume,
    dispose,
    enabled: true,
    rain,
  };
}
