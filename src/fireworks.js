const TAU = Math.PI * 2;
const COLORS = ["#ffe8a6", "#ffd166", "#ffb347", "#ff7a45", "#ff5442", "#fff4da", "#ff9d7a", "#f6c453"];

const random = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * Canvas fireworks on a transparent layer. Runs for `duration` ms, then
 * clears the canvas, removes its listeners, and calls `onComplete` once.
 */
export function runFireworks(canvas, { duration = 5000, onComplete } = {}) {
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    window.setTimeout(() => onComplete?.(), duration);
    return { stop() {} };
  }

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const particles = [];
  const flashes = [];

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let timeoutId = 0;
  let finished = false;
  let startTime = 0;
  let lastFrame = 0;
  let nextBurstAt = 70;

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function addBurst() {
    const smallScreen = width < 600;
    const count = reduceMotion ? 18 : smallScreen ? 46 : 68;
    const cx = random(width * 0.16, width * 0.84);
    const cy = random(height * 0.14, height * 0.46);
    const scale = Math.min(1.25, Math.max(0.8, Math.min(width, height) / 560));
    const baseSpeed = random(170, 290) * scale;
    const rotation = random(0, TAU);
    const style = Math.random();
    const mainColor = pick(COLORS);
    const secondColor = pick(COLORS);

    flashes.push({
      x: cx,
      y: cy,
      age: 0,
      duration: 0.32,
      radius: random(30, 48) * scale,
    });

    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * TAU + rotation + random(-0.05, 0.05);
      let speed;

      if (style < 0.34) {
        // Clean ring.
        speed = baseSpeed * random(0.92, 1.04);
      } else if (style < 0.68) {
        // Filled peony.
        speed = baseSpeed * (0.4 + 0.6 * Math.sqrt(Math.random()));
      } else {
        // Two nested rings.
        speed = baseSpeed * (i % 2 === 0 ? 1 : 0.56) * random(0.92, 1.04);
      }

      const color = style >= 0.68 && i % 2 === 0 ? mainColor : secondColor;

      particles.push({
        x: cx,
        y: cy,
        px: cx,
        py: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + random(-14, 14),
        age: 0,
        life: random(1.05, 1.85),
        size: random(1.1, 2.5) * Math.min(1.15, Math.max(0.82, scale)),
        color,
        gravity: random(66, 104),
        drag: random(1.5, 2.3),
        twinkle: random(18, 36),
        seed: random(0, TAU),
        sparkle: Math.random() < 0.28,
      });
    }

    // A small, slow glitter cloud around the burst.
    const glitterCount = reduceMotion ? 0 : smallScreen ? 10 : 16;
    for (let i = 0; i < glitterCount; i += 1) {
      const angle = random(0, TAU);
      const speed = baseSpeed * random(0.18, 0.62);
      particles.push({
        x: cx,
        y: cy,
        px: cx,
        py: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: random(1.5, 2.3),
        size: random(0.9, 1.6),
        color: "#ffe8a6",
        gravity: random(24, 46),
        drag: random(1.8, 2.6),
        twinkle: random(24, 44),
        seed: random(0, TAU),
        sparkle: true,
      });
    }

    // Keep mobile GPUs comfortable even if the tab was paused and resumed.
    if (particles.length > 520) particles.splice(0, particles.length - 520);
  }

  function drawFlashes(dt) {
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const flash = flashes[i];
      flash.age += dt;
      if (flash.age >= flash.duration) {
        flashes.splice(i, 1);
        continue;
      }

      const t = flash.age / flash.duration;
      const alpha = (1 - t) * (1 - t) * 0.9;
      const radius = flash.radius * (0.45 + t * 1.6);
      const gradient = ctx.createRadialGradient(flash.x, flash.y, 0, flash.x, flash.y, radius);
      gradient.addColorStop(0, `rgba(255, 247, 219, ${alpha})`);
      gradient.addColorStop(0.3, `rgba(255, 199, 105, ${alpha * 0.55})`);
      gradient.addColorStop(1, "rgba(255, 160, 60, 0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(flash.x, flash.y, radius, 0, TAU);
      ctx.fill();
    }
  }

  function drawParticles(dt) {
    ctx.lineCap = "round";

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.age += dt;

      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }

      const dragFactor = Math.exp(-p.drag * dt);
      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor + p.gravity * dt;
      p.px = p.x;
      p.py = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const progress = p.age / p.life;
      let alpha = Math.pow(1 - progress, 1.35);
      if (p.sparkle) {
        alpha *= 0.62 + 0.38 * Math.sin(p.age * p.twinkle + p.seed);
      }

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(0.5, p.size * (0.45 + 0.55 * (1 - progress)));
      ctx.beginPath();
      ctx.moveTo(p.px, p.py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      // A hot core makes each spark read clearly on small screens.
      if (progress < 0.35) {
        ctx.globalAlpha = (1 - progress / 0.35) * 0.9;
        ctx.fillStyle = "#fff9e8";
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.size * 0.55), 0, TAU);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
  }

  function frame(now) {
    if (finished) return;

    if (startTime === 0) {
      startTime = now;
      lastFrame = now;
    }

    const elapsed = now - startTime;
    const dt = Math.min(0.045, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;

    // Fade old trails while keeping the canvas transparent over the backdrop.
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.pow(0.76, dt * 60)})`;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = "lighter";
    drawFlashes(dt);
    drawParticles(dt);

    if (elapsed >= nextBurstAt && elapsed < duration - 760) {
      addBurst();
      nextBurstAt = elapsed + random(230, 400);
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function finish() {
    if (finished) return;
    finished = true;
    window.clearTimeout(timeoutId);
    window.cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (typeof onComplete === "function") onComplete();
  }

  resize();
  window.addEventListener("resize", resize, { passive: true });

  // Real-time guard: the show still ends on time if rAF is paused by the browser.
  timeoutId = window.setTimeout(finish, duration);
  rafId = window.requestAnimationFrame(frame);

  return { stop: finish };
}
