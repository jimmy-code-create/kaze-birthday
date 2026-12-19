const TAT = Math.PI * 2;
const COLORS = [
  "#ffe8a6",
  "#f7cf7f",
  "#f2a65a",
  "#ff8fa8",
  "#ffd166",
  "#fff6dc",
  "#eeb54f",
  "#ff7a90",
];

const random = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Full-screen confetti on a transparent canvas. Two side cannons fire at the
 * start, then a light rain falls from the top. It stops by itself after
 * `duration` ms and clears the canvas.
 */
export function runConfetti(canvas, { duration = 9000 } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { stop() {} };

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pieces = [];

  let width = 1;
  let height = 1;
  let scale = 1;
  let dpr = 1;
  let rafId = 0;
  let lastTime = 0;
  let elapsed = 0;
  let nextRainAt = 0;
  let nextBurstAt = 0;
  let finished = false;
  const burstEnd = 0.85; // seconds of side cannon fire
  const maxPieces = reduceMotion ? 90 : 320;

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = Math.min(1.12, Math.max(0.72, Math.min(width, height) / 620));
  }

  function addPiece({ x, y, vx, vy, gravity, drag, life, alpha = 1 }) {
    pieces.push({
      x,
      y,
      vx,
      vy,
      gravity,
      drag,
      life,
      alpha,
      age: 0,
      w: random(5, 9.5) * scale,
      h: random(8, 15) * scale,
      color: pick(COLORS),
      angle: random(0, TAU),
      spin: random(-7, 7),
      flip: random(0, TAU),
      flipSpeed: random(4, 9),
      shape: Math.random() < 0.22 ? "circle" : "rect",
      sway: random(12, 34) * scale,
      swaySpeed: random(1.4, 3.2),
      phase: random(0, TAU),
    });
  }

  function addBursts() {
    for (const side of [-1, 1]) {
      const count = reduceMotion ? 2 : 4;
      for (let i = 0; i < count; i += 1) {
        addPiece({
          x: side < 0 ? -10 : width + 10,
          y: height * random(0.78, 1.02),
          vx: -side * random(260, 620) * scale,
          vy: -random(520, 940) * scale,
          gravity: 900 * scale,
          drag: 1.35,
          life: random(3.2, 4.8),
        });
      }
    }
  }

  function addRain() {
    if (pieces.length > maxPieces) return;
    const count = reduceMotion ? 1 : 2;
    for (let i = 0; i < count; i += 1) {
      addPiece({
        x: random(0, width),
        y: -20,
        vx: random(-40, 40) * scale,
        vy: random(40, 130) * scale,
        gravity: 95 * scale,
        drag: 1.5,
        life: random(6.5, 8.5),
        alpha: 0.96,
      });
    }
  }

  function frame(now) {
    if (finished) return;
    if (lastTime === 0) lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    ctx.clearRect(0, 0, width, height);

    if (elapsed < burstEnd && elapsed >= nextBurstAt) {
      nextBurstAt = elapsed + (reduceMotion ? 0.18 : 0.05);
      addBursts();
    }
    if (elapsed < duration - 2.2 && elapsed >= nextRainAt) {
      nextRainAt = elapsed + (reduceMotion ? 0.42 : 0.07);
      addRain();
    }

    for (let i = pieces.length - 1; i >= 0; i -= 1) {
      const p = pieces[i];
      p.age += dt;
      if (p.age >= p.life || p.y > height + 40) {
        pieces.splice(i, 1);
        continue;
      }

      const dragFactor = Math.exp(-p.drag * dt);
      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor + p.gravity * dt;
      p.x += p.vx * dt + Math.cos(p.age * p.swaySpeed + p.phase) * p.sway * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      p.flip += p.flipSpeed * dt;

      const fade = clamp((p.life - p.age) / 0.9, 0, 1);
      const flipScale = 0.25 + 0.75 * Math.abs(Math.cos(p.flip));

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(1, flipScale);
      ctx.globalAlpha = p.alpha * fade;
      ctx.fillStyle = p.color;
      if (p.shape === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.5, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }

    if (elapsed >= duration && pieces.length === 0) {
      finished = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      window.removeEventListener("resize", resize);
      return;
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (finished) return;
    finished = true;
    window.cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.length = 0;
  }

  resize();
  window.addEventListener("resize", resize, { passive: true });
  rafId = window.requestAnimationFrame(frame);

  return { stop };
}
