// ---------------------------------------------------------------------------
// Step 3: blow detection with the microphone.
//
// The microphone feeds a Web Audio AnalyserNode. A blow is loud, low-frequency
// noise that stays above the room noise for BLOW_HOLD_MS milliseconds.
// ---------------------------------------------------------------------------

// Sensitivity knob: how many times louder than the room noise the low-frequency
// sound must be. Lower = more sensitive, higher = needs a stronger blow.
const BLOW_SENSITIVITY = 3.2;

const BLOW_HOLD_MS = 400; // Must stay loud this long to count as one blow.
const BLOW_COOLDOWN_MS = 650; // Pause after a blow before a new blow can start.
const LOW_BAND_MIN_HZ = 40; // A blow is mostly low-frequency noise.
const LOW_BAND_MAX_HZ = 600;
const MIN_BLOW_LEVEL = 0.0025; // Absolute minimum amplitude, for very quiet rooms.
const MIN_NOISE_FLOOR = 0.0002;
const SAMPLE_INTERVAL_MS = 50;

/**
 * Ask for the microphone and start listening for blows.
 *
 * Returns a promise that resolves with { stop, stream } once the microphone is
 * running. It rejects when the browser has no microphone API or access is
 * denied, so the caller can show a fallback button.
 *
 * `stream` is optional and lets tests pass a synthetic audio stream.
 */
export async function startBlowDetection({ onBlow, onLevel, stream: givenStream } = {}) {
  let stream = givenStream;
  if (!stream) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      throw new Error("getUserMedia is not available.");
    }
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    stopStream(stream);
    throw new Error("Web Audio is not available.");
  }

  const context = new AudioContextClass();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.3;
  analyser.minDecibels = -100;
  analyser.maxDecibels = -10;
  source.connect(analyser);

  const binCount = analyser.frequencyBinCount;
  const binHz = context.sampleRate / analyser.fftSize;
  const firstBin = Math.max(1, Math.floor(LOW_BAND_MIN_HZ / binHz));
  const lastBin = Math.min(binCount - 1, Math.ceil(LOW_BAND_MAX_HZ / binHz));
  const bins = lastBin - firstBin + 1;
  const spectrum = new Float32Array(binCount);

  // A blow may start before a user gesture unlocks audio. Resume on any input.
  const resume = () => {
    if (context.state === "suspended") context.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", resume, { passive: true });
  window.addEventListener("keydown", resume);
  resume();

  let noiseFloor = null;
  let holdStart = 0;
  let cooldownUntil = 0;
  let armed = true;
  let stopped = false;

  function sample() {
    if (stopped) return;
    resume();
    analyser.getFloatFrequencyData(spectrum);

    // Mean linear amplitude of the low band. getFloatFrequencyData returns dB.
    let sum = 0;
    for (let i = firstBin; i <= lastBin; i += 1) {
      const db = spectrum[i];
      if (db > analyser.minDecibels) sum += Math.pow(10, db / 20);
    }
    const energy = sum / bins;
    if (typeof onLevel === "function") onLevel({ energy, floor: noiseFloor ?? energy });

    if (noiseFloor === null) noiseFloor = Math.max(energy, MIN_NOISE_FLOOR);
    const threshold = Math.max(noiseFloor * BLOW_SENSITIVITY, MIN_BLOW_LEVEL);
    const now = performance.now();
    const loud = energy > threshold;

    if (loud) {
      if (holdStart === 0) holdStart = now;
      if (armed && now >= cooldownUntil && now - holdStart >= BLOW_HOLD_MS) {
        armed = false;
        holdStart = now;
        cooldownUntil = now + BLOW_COOLDOWN_MS;
        if (typeof onBlow === "function") onBlow({ energy, threshold });
      }
    } else {
      holdStart = 0;
      // Only quiet samples teach the noise floor, so a blow cannot raise it.
      noiseFloor = Math.max(MIN_NOISE_FLOOR, noiseFloor + (energy - noiseFloor) * 0.06);
      if (!armed && now >= cooldownUntil) armed = true;
    }
  }

  const timerId = window.setInterval(sample, SAMPLE_INTERVAL_MS);

  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timerId);
    window.removeEventListener("pointerdown", resume);
    window.removeEventListener("keydown", resume);
    try {
      source.disconnect();
      analyser.disconnect();
    } catch {
      // Already disconnected.
    }
    stopStream(stream);
    context.close().catch(() => {});
  }

  return { stop, stream, context, sample };
}

function stopStream(stream) {
  if (!stream || typeof stream.getTracks !== "function") return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // The track may already be closed.
    }
  }
}
