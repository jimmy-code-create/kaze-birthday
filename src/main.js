import "./style.css";
import * as THREE from "three";
import { i18n, loadLanguage, saveLanguage } from "./i18n.js";
import { Countdown } from "./countdown.js";
import { runFireworks } from "./fireworks.js";
import lottie from "lottie-web/build/player/lottie_light";
import {
  showScene,
  getCandles,
  extinguishCandle,
  startLanterns,
  enableCupSmash,
  smashCup,
  startFireworks,
} from "./scene.js";
import { startBlowDetection } from "./blow.js";
import { runConfetti } from "./confetti.js";

// ---------------------------------------------------------------------------
// Birthday date: Kaze turns 16 on 21 December.
// Change this YYYY-MM-DD value if the date ever changes.
// The "+08:00" suffix is fixed, so the countdown ends at 12:00 AM China time
// on every device, no matter what time zone that device is set to.
// ---------------------------------------------------------------------------
const BIRTHDAY_DATE = "2026-12-21";
const BIRTHDAY_TIMESTAMP = Date.parse(`${BIRTHDAY_DATE}T00:00:00+08:00`);

const TEST_MODE = new URLSearchParams(window.location.search).get("test") === "1";
const TAU = Math.PI * 2;
const random = (min, max) => min + Math.random() * (max - min);

const langToggle = document.getElementById("lang-toggle");
const skipButton = document.getElementById("skip-countdown");
const countdownScreen = document.getElementById("countdown-screen");
const countdownEl = document.getElementById("countdown");
const timeEls = {
  days: document.getElementById("days"),
  hours: document.getElementById("hours"),
  minutes: document.getElementById("minutes"),
  seconds: document.getElementById("seconds"),
};
const fireworksScreen = document.getElementById("fireworks-screen");
const fireworksCanvas = document.getElementById("fireworks-canvas");
const fireworksTitle = document.getElementById("fireworks-title");
const sceneLoadingTrack = document.getElementById("scene-loading-track");
const blowUi = document.getElementById("blow-ui");
const blowIcon = document.getElementById("blow-icon");
const blowStatus = document.getElementById("blow-status");
const blowButton = document.getElementById("blow-button");
const candleDots = Array.from(document.querySelectorAll(".candle-dot"));
const confettiCanvas = document.getElementById("confetti-canvas");
const celebration = document.getElementById("celebration");
const cupUi = document.getElementById("cup-ui");
const cupButton = document.getElementById("cup-button");

let language = loadLanguage();
let phase = "countdown"; // "countdown" | "fireworks" | "scene"
let countdown = null;
let fireworksController = null;
let ambientBackground = null;
let confettiController = null;
const wish = {
  started: false,
  finished: false,
  out: 0,
  fallback: false,
  statusKey: "",
  detector: null,
  lottie: null,
};
const cupStep = {
  shown: false,
  done: false,
};

// ---------------------------------------------------------------------------
// Text and language
// ---------------------------------------------------------------------------

function applyLanguage() {
  const text = i18n[language];

  document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  document.title = text.pageTitle;

  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = text[node.dataset.i18n] ?? "";
  });

  langToggle.textContent = text.langToggle;
  langToggle.setAttribute("aria-label", text.langToggleLabel);
  countdownEl.setAttribute("aria-label", text.countdownLabel);
  skipButton.setAttribute("aria-label", text.skipCountdownLabel);
  if (sceneLoadingTrack) sceneLoadingTrack.setAttribute("aria-label", text.sceneLoadingLabel);
  refreshWishText();

  if (phase === "fireworks") {
    fireworksTitle.textContent = text.birthdayHeadline;
  }
}

function toggleLanguage() {
  language = language === "zh" ? "en" : "zh";
  saveLanguage(language);
  applyLanguage();
}

// ---------------------------------------------------------------------------
// Countdown rendering
// ---------------------------------------------------------------------------

function setTimeValue(element, value) {
  const text = String(value).padStart(2, "0");
  if (element.textContent !== text) element.textContent = text;

  const digits = String(Math.max(2, text.length));
  if (element.dataset.digits !== digits) element.dataset.digits = digits;
}

function renderCountdown(parts) {
  setTimeValue(timeEls.days, parts.days);
  setTimeValue(timeEls.hours, parts.hours);
  setTimeValue(timeEls.minutes, parts.minutes);
  setTimeValue(timeEls.seconds, parts.seconds);
}

// ---------------------------------------------------------------------------
// Flow: countdown -> fireworks (5 s) -> showScene()
// ---------------------------------------------------------------------------

function enterFireworks() {
  if (phase !== "countdown") return;
  phase = "fireworks";
  document.body.dataset.phase = phase;

  if (countdown) countdown.stop();
  countdownScreen.classList.add("is-leaving");
  countdownScreen.setAttribute("aria-hidden", "true");

  // Test mode enters the fireworks at once. A real zero gets a short fade.
  const fadeDelay = TEST_MODE ? 0 : 280;

  window.setTimeout(() => {
    countdownScreen.hidden = true;
    fireworksScreen.hidden = false;
    fireworksScreen.setAttribute("aria-hidden", "false");
    fireworksTitle.textContent = i18n[language].birthdayHeadline;

    // Force a style flush so the fade-in transition always runs.
    void fireworksScreen.offsetWidth;
    fireworksScreen.classList.add("is-active");

    fireworksController = runFireworks(fireworksCanvas, {
      duration: 5000,
      onComplete: handleFireworksComplete,
    });
  }, fadeDelay);
}

function handleFireworksComplete() {
  if (phase !== "fireworks") return;
  phase = "scene";
  document.body.dataset.phase = phase;

  fireworksController = null;
  fireworksScreen.classList.remove("is-active");
  fireworksScreen.setAttribute("aria-hidden", "true");

  window.setTimeout(() => {
    fireworksScreen.hidden = true;
  }, 340);

  // The 3D scene replaces the 2D star and lantern backdrop, so stop its loop.
  if (ambientBackground) {
    ambientBackground.stop();
    ambientBackground = null;
  }

  showScene({ onReady: startWishStep, onSmash: handleCupSmash });
}

// ---------------------------------------------------------------------------
// Step 3: make a wish, blow out the candles, then celebrate
// ---------------------------------------------------------------------------

function countBlownCandles() {
  return getCandles().filter((candle) => candle.lit === false).length;
}

function updateCandleDots() {
  const out = countBlownCandles();
  wish.out = out;
  candleDots.forEach((dot, index) => dot.classList.toggle("is-out", index < out));
}

function refreshWishText() {
  if (!wish.started || !blowStatus) return;
  const text = i18n[language];
  const left = Math.max(0, getCandles().length - wish.out);
  blowStatus.textContent =
    wish.statusKey === "candlesLeft"
      ? text.candlesLeft.replace("{n}", String(left))
      : (text[wish.statusKey] ?? "");
  blowButton.setAttribute("aria-label", text.blowButtonLabel);
}

function setWishStatus(key) {
  wish.statusKey = key;
  refreshWishText();
}

function startWishIcon() {
  if (wish.lottie || !blowIcon) return;
  try {
    wish.lottie = lottie.loadAnimation({
      container: blowIcon,
      renderer: "svg",
      loop: true,
      autoplay: true,
      path: "./lottie/wind.json",
    });
  } catch (error) {
    console.warn("[Kaze] The wind icon could not start.", error);
  }
}

function showBlowFallback(error) {
  wish.fallback = true;
  wish.detector = null;
  if (blowButton) blowButton.hidden = false;
  setWishStatus("blowFallback");
  console.warn("[Kaze] Microphone not available. The tap button is active.", error);
}

async function startWishStep() {
  if (wish.started) return;
  wish.started = true;

  if (blowUi) {
    blowUi.hidden = false;
    blowUi.setAttribute("aria-hidden", "false");
    void blowUi.offsetWidth;
    blowUi.classList.add("is-active");
  }
  startWishIcon();
  updateCandleDots();
  setWishStatus("blowPermission");

  try {
    const detector = await startBlowDetection({
      onBlow: () => blowOutNextCandle(),
    });
    if (wish.finished) {
      detector.stop();
      return;
    }
    if (!wish.fallback) {
      wish.detector = detector;
      setWishStatus("candlesLeft");
    } else {
      detector.stop();
    }
  } catch (error) {
    if (!wish.finished) showBlowFallback(error);
  }
}

function blowOutNextCandle() {
  if (!wish.started || wish.finished) return;
  const candles = getCandles();
  const next = candles.find((candle) => candle.lit !== false);
  if (!next) return;

  extinguishCandle(next);
  updateCandleDots();
  if (!wish.fallback) setWishStatus("candlesLeft");

  if (wish.out >= candles.length) finishWish();
}

function finishWish() {
  if (wish.finished) return;
  wish.finished = true;

  if (wish.detector) {
    wish.detector.stop();
    wish.detector = null;
  }

  // Let the last flame fade and its smoke rise before the party starts.
  window.setTimeout(startCelebration, 600);
}

function startCelebration() {
  if (wish.lottie) {
    wish.lottie.destroy();
    wish.lottie = null;
  }
  if (blowUi) {
    blowUi.classList.remove("is-active");
    blowUi.setAttribute("aria-hidden", "true");
    window.setTimeout(() => {
      blowUi.hidden = true;
    }, 500);
  }

  if (celebration) {
    celebration.hidden = false;
    celebration.setAttribute("aria-hidden", "false");
    void celebration.offsetWidth;
    celebration.classList.add("is-active");
  }
  if (confettiCanvas) {
    try {
      confettiController = runConfetti(confettiCanvas);
    } catch (error) {
      console.warn("[Kaze] Confetti could not start.", error);
    }
  }

  // Step 4: release the Chinese lanterns, then invite the cup smash.
  window.setTimeout(() => {
    startLanterns();
  }, 1200);
  window.setTimeout(showCupStep, 2600);
}

// Step 4: the glowing cup waits on the table. Tap it, or use the button.
function showCupStep() {
  if (cupStep.shown || cupStep.done) return;
  cupStep.shown = true;

  enableCupSmash();
  if (cupUi) {
    cupUi.hidden = false;
    cupUi.setAttribute("aria-hidden", "false");
    void cupUi.offsetWidth;
    cupUi.classList.add("is-active");
  }
}

// The cup broke: hide the prompt, then start the birthday fireworks mode.
function handleCupSmash() {
  if (cupStep.done) return;
  cupStep.done = true;

  if (cupUi) {
    cupUi.classList.remove("is-active");
    cupUi.setAttribute("aria-hidden", "true");
    window.setTimeout(() => {
      cupUi.hidden = true;
    }, 500);
  }

  window.setTimeout(() => {
    startFireworks();
  }, 700);
}

// ---------------------------------------------------------------------------
// Three.js ambient background: twinkling stars and floating sky lanterns
// ---------------------------------------------------------------------------

function createLanternTexture(palette) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const cx = 96;

  // Soft glow around the paper lantern.
  const glow = ctx.createRadialGradient(cx, 124, 10, cx, 124, 94);
  glow.addColorStop(0, "rgba(255, 176, 84, 0.46)");
  glow.addColorStop(0.42, "rgba(255, 112, 40, 0.16)");
  glow.addColorStop(1, "rgba(255, 92, 24, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 192, 256);

  const body = new Path2D();
  body.moveTo(72, 76);
  body.bezierCurveTo(74, 48, 118, 48, 120, 76);
  body.bezierCurveTo(142, 88, 146, 128, 136, 152);
  body.bezierCurveTo(132, 166, 126, 170, 121, 176);
  body.lineTo(71, 176);
  body.bezierCurveTo(66, 170, 60, 166, 56, 152);
  body.bezierCurveTo(46, 128, 50, 88, 72, 76);
  body.closePath();

  const fill = ctx.createRadialGradient(cx, 126, 8, cx, 120, 92);
  fill.addColorStop(0, "#fffbe2");
  fill.addColorStop(0.22, palette.core);
  fill.addColorStop(0.58, palette.mid);
  fill.addColorStop(0.86, palette.edge);
  fill.addColorStop(1, palette.shade);
  ctx.fillStyle = fill;
  ctx.fill(body);

  // Shade the curving sides and draw bamboo ribs inside the paper body.
  ctx.save();
  ctx.clip(body);

  const sideShade = ctx.createLinearGradient(46, 0, 146, 0);
  sideShade.addColorStop(0, "rgba(92, 18, 2, 0.55)");
  sideShade.addColorStop(0.28, "rgba(92, 18, 2, 0)");
  sideShade.addColorStop(0.72, "rgba(92, 18, 2, 0)");
  sideShade.addColorStop(1, "rgba(92, 18, 2, 0.55)");
  ctx.fillStyle = sideShade;
  ctx.fillRect(40, 36, 112, 150);

  ctx.strokeStyle = "rgba(118, 38, 8, 0.3)";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 5; i += 1) {
    const t = (i - 2) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + t * 17, 72);
    ctx.quadraticCurveTo(cx + t * 52, 122, cx + t * 22, 178);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(118, 38, 8, 0.2)";
  ctx.beginPath();
  ctx.moveTo(55, 98);
  ctx.quadraticCurveTo(cx, 114, 137, 98);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(52, 150);
  ctx.quadraticCurveTo(cx, 168, 140, 150);
  ctx.stroke();

  // Warm hot spot from the flame inside.
  ctx.globalCompositeOperation = "lighter";
  const hot = ctx.createRadialGradient(cx, 126, 0, cx, 126, 40);
  hot.addColorStop(0, "rgba(255, 248, 210, 0.6)");
  hot.addColorStop(1, "rgba(255, 200, 90, 0)");
  ctx.fillStyle = hot;
  ctx.fillRect(50, 80, 92, 92);
  ctx.restore();

  ctx.strokeStyle = "rgba(102, 32, 7, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke(body);

  // Top rim.
  ctx.fillStyle = "#ffd77a";
  ctx.beginPath();
  ctx.ellipse(cx, 72, 24, 6.4, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(110, 36, 8, 0.85)";
  ctx.beginPath();
  ctx.ellipse(cx, 72, 15, 3.6, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 244, 200, 0.6)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(cx, 71, 22, 5.2, 0, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  // Glowing bottom opening.
  ctx.fillStyle = "#ffcf6a";
  ctx.beginPath();
  ctx.ellipse(cx, 177, 25, 7, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#5e1606";
  ctx.beginPath();
  ctx.ellipse(cx, 178, 19, 4.6, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 190, 80, 0.9)";
  ctx.beginPath();
  ctx.ellipse(cx, 179, 12, 2.4, 0, 0, TAU);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBackground(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  camera.position.set(0, 0, 100);

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const metrics = { halfW: 50, halfH: 52 };

  // Visible half-size of the view at z = 0. It drives star and lantern placement.
  function measureView() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const viewHeight = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.position.z;
    metrics.halfH = viewHeight / 2;
    metrics.halfW = (viewHeight * camera.aspect) / 2;
  }

  measureView();

  // ----- Twinkling stars -----
  const starCount = window.innerWidth < 600 ? 150 : 230;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const starSpeeds = new Float32Array(starCount);
  const starNormX = new Float32Array(starCount);
  const starNormY = new Float32Array(starCount);
  const starDepth = new Float32Array(starCount);
  const starPalette = [
    new THREE.Color("#fff4d6"),
    new THREE.Color("#ffd27d"),
    new THREE.Color("#ffe6b0"),
    new THREE.Color("#fffaf0"),
  ];

  for (let i = 0; i < starCount; i += 1) {
    starNormX[i] = random(-1, 1);
    starNormY[i] = random(-1, 1);
    starDepth[i] = random(-95, 8);
    starSizes[i] = random(1.1, 3.2);
    starPhases[i] = random(0, TAU);
    starSpeeds[i] = random(0.5, 2);

    const color = starPalette[Math.floor(Math.random() * starPalette.length)];
    starColors[i * 3] = color.r;
    starColors[i * 3 + 1] = color.g;
    starColors[i * 3 + 2] = color.b;
  }

  const starGeometry = new THREE.BufferGeometry();
  const starPositionAttribute = new THREE.BufferAttribute(starPositions, 3);
  starPositionAttribute.setUsage(THREE.DynamicDrawUsage);
  starGeometry.setAttribute("position", starPositionAttribute);
  starGeometry.setAttribute("aColor", new THREE.BufferAttribute(starColors, 3));
  starGeometry.setAttribute("aSize", new THREE.BufferAttribute(starSizes, 1));
  starGeometry.setAttribute("aPhase", new THREE.BufferAttribute(starPhases, 1));
  starGeometry.setAttribute("aSpeed", new THREE.BufferAttribute(starSpeeds, 1));

  const starMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float wave = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
        vTwinkle = 0.35 + 0.65 * wave * wave;
        vColor = aColor;

        float distanceScale = 100.0 / max(1.0, -mvPosition.z);
        gl_PointSize = aSize * uPixelRatio * (0.7 + 0.5 * vTwinkle) * distanceScale;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;

        float halo = smoothstep(0.5, 0.0, d);
        float core = smoothstep(0.18, 0.0, d);
        float alpha = (halo * halo * 0.85 + core * 0.55) * vTwinkle;

        gl_FragColor = vec4(vColor * (0.9 + core * 0.4), alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });

  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = 0;
  scene.add(stars);

  // ----- Floating sky lanterns -----
  const lanternPalettes = [
    { core: "#fff3b8", mid: "#ffc24f", edge: "#f36a24", shade: "#8f1b0a" },
    { core: "#ffe9a8", mid: "#ffb23e", edge: "#e9501b", shade: "#7d1408" },
    { core: "#fff6c9", mid: "#ffd067", edge: "#ff8f2e", shade: "#a3320c" },
  ];
  const lanternTextures = lanternPalettes.map(createLanternTexture);
  const lanternCount = window.innerWidth < 520 ? 9 : window.innerWidth < 1000 ? 13 : 18;
  const lanternSprites = [];

  const randomLanternX = () => {
    const side = Math.random() < 0.5 ? -1 : 1;
    return side * random(0.38, 0.92);
  };

  for (let i = 0; i < lanternCount; i += 1) {
    const texture = lanternTextures[i % lanternTextures.length];
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: random(0.52, 0.92),
    });
    const sprite = new THREE.Sprite(material);
    const width = random(5.4, 8.8);
    const xFrac = randomLanternX();

    sprite.scale.set(width, width * (256 / 192), 1);
    sprite.position.set(
      xFrac * metrics.halfW,
      random(-metrics.halfH * 1.05, metrics.halfH * 1.05),
      random(-45, 15),
    );
    material.rotation = random(-0.08, 0.08);
    sprite.renderOrder = 1;

    sprite.userData = {
      xFrac,
      speed: random(1.05, 2.25),
      sway: random(1.2, 3.2),
      swaySpeed: random(0.32, 0.78),
      phase: random(0, TAU),
      baseRotation: material.rotation,
    };

    lanternSprites.push(sprite);
    scene.add(sprite);
  }

  function layoutStars() {
    for (let i = 0; i < starCount; i += 1) {
      const depth = 100 - starDepth[i];
      starPositions[i * 3] = starNormX[i] * metrics.halfW * (depth / 100) * 1.04;
      starPositions[i * 3 + 1] = starNormY[i] * metrics.halfH * (depth / 100) * 1.04;
      starPositions[i * 3 + 2] = starDepth[i];
    }
    starPositionAttribute.needsUpdate = true;
  }

  function resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    measureView();

    starMaterial.uniforms.uPixelRatio.value = pixelRatio;
    layoutStars();

    if (reduceMotion) {
      for (const sprite of lanternSprites) {
        sprite.position.x = sprite.userData.xFrac * metrics.halfW;
      }
      renderer.render(scene, camera);
    }
  }

  layoutStars();
  resize();

  let resizeFrame = 0;
  const onResize = () => {
    window.cancelAnimationFrame(resizeFrame);
    resizeFrame = window.requestAnimationFrame(resize);
  };
  window.addEventListener("resize", onResize, { passive: true });

  const teardown = () => {
    window.removeEventListener("resize", onResize);
    window.cancelAnimationFrame(resizeFrame);
    renderer.setAnimationLoop(null);
    renderer.dispose();
  };

  if (reduceMotion) {
    starMaterial.uniforms.uTime.value = 1.2;
    renderer.render(scene, camera);
    return { stop: teardown };
  }

  let lastTime = performance.now();
  let elapsed = 0;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsed += dt;

    starMaterial.uniforms.uTime.value = elapsed;

    for (const sprite of lanternSprites) {
      const data = sprite.userData;
      const top = metrics.halfH + 16;
      const bottom = -metrics.halfH - 16;

      sprite.position.y += data.speed * dt;
      if (sprite.position.y > top) {
        sprite.position.y = bottom + random(0, 4);
        data.xFrac = randomLanternX();
        data.phase = random(0, TAU);
      }

      sprite.position.x = data.xFrac * metrics.halfW + Math.sin(elapsed * data.swaySpeed + data.phase) * data.sway;
      sprite.material.rotation =
        data.baseRotation + Math.sin(elapsed * data.swaySpeed * 0.8 + data.phase) * 0.075;
    }

    renderer.render(scene, camera);
  });

  return { stop: teardown };
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

applyLanguage();
langToggle.addEventListener("click", toggleLanguage);
skipButton.addEventListener("click", () => enterFireworks());
blowButton.addEventListener("click", blowOutNextCandle);
if (cupButton) cupButton.addEventListener("click", () => smashCup());

try {
  ambientBackground = createBackground(document.getElementById("bg-canvas"));
} catch (error) {
  // The page still works with the CSS red backdrop if WebGL is unavailable.
  console.warn("[Kaze] Ambient background could not start.", error);
}

if (TEST_MODE) {
  enterFireworks();
} else if (Number.isNaN(BIRTHDAY_TIMESTAMP)) {
  console.error(`[Kaze] Invalid BIRTHDAY_DATE: "${BIRTHDAY_DATE}". Use YYYY-MM-DD.`);
  renderCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0 });
} else {
  countdown = new Countdown({
    targetTime: BIRTHDAY_TIMESTAMP,
    onTick: renderCountdown,
    onComplete: enterFireworks,
  });
  countdown.start();
}
