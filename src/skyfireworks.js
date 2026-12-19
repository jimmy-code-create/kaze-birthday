import * as THREE from "three";

const random = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_PARTICLES = 1500;

const PALETTES = [
  [0xffe6a8, 0xffc24f, 0xff8a3c, 0xfff6dc],
  [0xff9db8, 0xffd6e0, 0xfff4d6, 0xff6f95],
  [0xff7a4a, 0xffd166, 0xfff0c0, 0xfff6dc],
  [0xff4dc, 0xffe6ff, 0xffd97a, 0xfffffff],
  [0xffe08a, 0xff5d7a, 0xffffff, 0xffb3c4],
];

/**
 * A 3D fireworks show made of glowing points. It bursts in the black sky
 * above the room, then keeps going with slower bursts until stop().
 * `position()` returns a fresh burst point in world space.
 */
export function createSkyFireworks({ position }) {
  const group = new THREE.Group();
  group.name = "sky-fireworks";

  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const alphas = new Float32Array(MAX_PARTICLES);

  const geometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positions, 3);
  positionAttribute.setUsage(THREE.DynamicDrawUsage);
  const colorAttribute = new THREE.BufferAttribute(colors, 3);
  colorAttribute.setUsage(THREE.DynamicDrawUsage);
  const sizeAttribute = new THREE.BufferAttribute(sizes, 1);
  sizeAttribute.setUsage(THREE.DynamicDrawUsage);
  const alphaAttribute = new THREE.BufferAttribute(alphas, 1);
  alphaAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positionAttribute);
  geometry.setAttribute("aColor", colorAttribute);
  geometry.setAttribute("aSize", sizeAttribute);
  geometry.setAttribute("aAlpha", alphaAttribute);
  geometry.setDrawRange(0, 0);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uPixelRatio;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vColor = aColor;
        vAlpha = aAlpha;
        gl_PointSize = aSize * uPixelRatio * (9.0 / max(1.0, -mvPosition.z));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;

        float halo = smoothstep(0.5, 0.0, d);
        float core = smoothstep(0.18, 0.0, d);
        float alpha = (halo * halo * 0.95 + core * 1.0) * vAlpha;

        gl_FragColor = vec4(vColor * (1.0 + core * 0.8), alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 9;
  group.add(points);

  const particles = [];
  const tmpColor = new THREE.Color();
  let running = false;
  let elapsed = 0;
  let nextBurst = 0;
  let burstIndex = 0;

  function addParticle(p) {
    if (particles.length >= MAX_PARTICLES) return;
    particles.push(p);
  }

  function burst(x, y, z, paletteIndex = Math.floor(Math.random() * PALETTES.length)) {
    const palette = PALETTES[paletteIndex % PALETTES.length];
    const main = new THREE.Color(pick(palette));
    const second = new THREE.Color(pick(palette));
    const count = 112;
    const rotation = random(0, Math.PI * 2);
    const style = Math.random();
    const baseSpeed = random(1.9, 2.9);

    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + rotation + random(-0.06, 0.06);
      const phi = Math.acos(random(-1, 1));
      let speed;
      if (style < 0.34) {
        // Thin ring in a tilted plane.
        speed = baseSpeed * random(0.94, 1.04);
      } else if (style < 0.68) {
        // Filled sphere (peony).
        speed = baseSpeed * (0.35 + 0.65 * Math.sqrt(random(0, 1)));
      } else {
        speed = baseSpeed * (i % 2 === 0 ? 1 : 0.55) * random(0.94, 1.04);
      }

      const sinPhi = Math.sin(phi);
      const dirX = Math.cos(angle) * sinPhi;
      const dirY = Math.cos(phi) * 0.85 + 0.12;
      const dirZ = Math.sin(angle) * sinPhi * 0.7;

      tmpColor.copy(i % 2 === 0 && style >= 0.68 ? main : second);
      addParticle({
        x,
        y,
        z,
        vx: dirX * speed,
        vy: dirY * speed,
        vz: dirZ * speed,
        age: 0,
        life: random(1.45, 2.45),
        size: random(13, 25),
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
        gravity: random(0.9, 1.35),
        drag: random(0.85, 1.25),
        twinkle: ra
        size: random(6, 11),
        r: tmpColor.r,
        g: tmpColor.g,
        b: tmpColor.b,
        gravity: random(0.35, 0.6),
        drag: random(1.1, 1.5),
        twinkle: random(20, 38),
        seed: random(0, Math.PI * 2),
        bright: 1,
      });
    }
  }

  function spawnBurst() {
    if (typeof position === "function") {
      const p = position();
      burst(p.x, p.y, p.z);
    } else {
      burst(random(-1.6, 1.6), random(3.4, 4.3), random(-6.2, -3.6));
    }
    burstIndex += 1;
  }

  function start() {
    if (running) return;
    running = true;
    elapsed = 0;
    nextBurst = 0;
    burstIndex = 0;
  }

  function stop() {
    running = false;
  }

  function setPixelRatio(value) {
    material.uniforms.uPixelRatio.value = value;
  }

  function update(dt, time) {
    if (running) {
      elapsed += dt;
      nextBurst -= dt;
      if (nextBurst <= 0) {
        spawnBurst();
        if (elapsed < 4.2) nextBurst = burstIndex < 3 ? 0.2 : random(0.42, 0.68);
        else nextBurst = random(0.8, 1.35);
      }
    }

    let alive = 0;
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles[i] = particles[particles.length - 1];
        particles.pop();
        continue;
      }

      const dragFactor = Math.exp(-p.drag * dt);
      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor - p.gravity * dt;
      p.vz *= dragFactor;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const t = p.age / p.life;
      const fade = Math.pow(1 - t, 1.45);
      const twinkle = 0.72 + 0.28 * Math.sin(p.age * p.twinkle + p.seed);
      const alpha = clamp(fade * twinkle * 1.35, 0, 1);
      const size = p.size * (0.55 + 0.45 * (1 - t)) * p.bright;

      const i3 = i * 3;
      positions[i3] = p.x;
      positions[i3 + 1] = p.y;
      positions[i3 + 2] = p.z;
      colors[i3] = p.r;
      colors[i3 + 1] = p.g;
      colors[i3 + 2] = p.b;
      sizes[i] = size;
      alphas[i] = alpha;
      alive += 1;
    }

    geometry.setDrawRange(0, alive);
    positionAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
    sizeAttribute.needsUpdate = true;
    alphaAttribute.needsUpdate = true;
  }

  return { group, burst, start, stop, update, setPixelRatio };
}
