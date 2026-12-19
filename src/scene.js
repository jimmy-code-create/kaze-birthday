import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { createCup } from "./cup.js";
import { createLanternField } from "./lanterns.js";
import { createSkyFireworks } from "./skyfireworks.js";

// ---------------------------------------------------------------------------
// The 3D birthday scene: cozy room set, night sky, cake, characters, cup.
//
// Public API for later steps:
//   scene, camera        - live Three.js objects (already usable on import)
//   getCandles()         - the 5 candle records (flame, glow, lit, group, ...)
//   getModels()          - { kaze, jimmy }, each with root, model, mixer, ...
//   extinguishCandle(c)  - blows out one candle: flame fades, tiny smoke rises
//   showScene({onReady,onSmash}) - starts the renderer and loads all models
//   startLanterns()      - releases the Chinese lanterns into the black sky
//   enableCupSmash()     - lets taps on the 3D cup smash it
//   smashCup()           - breaks the cup; calls onSmash from showScene
//   startFireworks()     - starts the 3D fireworks show above the room
//
// Camera control: drag to look around, pinch or scroll to zoom, WASD/arrows.
// Tap a character to make them hop. Tap the cup (when it glows) to smash it.
// ---------------------------------------------------------------------------

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120);

const TAU = Math.PI * 2;
const TARGET_HEIGHT = 1.6;
const DAIS_TOP = 0.045;
const TABLE_TOP = 0.78;
const CAKE_TOP = 1.405;
const CANDLE_COUNT = 5;
const CANDLE_FADE_SECONDS = 0.45;
const CAMERA_FOV = 36;
const CAMERA_BASE_Y = 1.42;
const CAMERA_TARGET = new THREE.Vector3(0, 0.93, 0);
const CAMERA_MIN_DISTANCE = 3.4;

// Room set: the uploaded "Cozy living room" model is placed so that its empty
// right-front floor sits under the table. Values are in the room model's units.
const ROOM_URL = "/models/room.glb";
const ROOM_BYTES = 16597972;
const ROOM_FLOOR_Y = 0.06; // Top of the wooden floor in the room model.
const ROOM_SCALE = 0.62; // The room set is scaled down so the black sky shows above it.
const ROOM_STAGE_X = 0.3; // Room point (unscaled) that lines up with the table at x = 0.
const ROOM_STAGE_Z = 1.35; // Room point (unscaled) that lines up with the table at z = 0.
const LANTERN_URL = "/models/lantern.glb";
const LANTERN_BYTES = 656256;

// Orbit limits for the touch and mouse camera.
const VIEW_ZOOM_MIN = 0.6;
const VIEW_ZOOM_MAX = 1.35;
const VIEW_YAW_LIMIT = 0.85;
const VIEW_PITCH_MIN = -0.42;
const VIEW_PITCH_MAX = 0.62;

const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------
// Model mapping
//
// Kaze is the girl. Her model is stored at /models/prince.glb.
// Jimmy is the boy. His model is stored at /models/jimmy.glb.
// The Drive files had different names, so they were copied to these exact paths.
// To swap which file is shown for a person, swap the two url values below.
// ---------------------------------------------------------------------------
const MODEL_SOURCES = {
  kaze: {
    id: "kaze",
    name: "Kaze",
    url: "/models/prince.glb",
    side: "right",
    rotationY: -0.14,
    fallbackColor: 0xffa3bd,
    expectedBytes: 8897472,
    armUpperPattern: /^J_Bip_[LR]_UpperArm/,
    armLowerPattern: /^J_Bip_[LR]_LowerArm/,
    armAngle: 1.35,
    forearmBend: -0.18,
    bobPhase: 1.9,
    bobSpeed: 1.05,
  },
  jimmy: {
    id: "jimmy",
    name: "Jimmy",
    url: "/models/jimmy.glb",
    side: "left",
    rotationY: 0.14,
    fallbackColor: 0xffc66e,
    expectedBytes: 16894592,
    armUpperPattern: /^upper_arm/,
    armLowerPattern: /^forearm/,
    armAngle: 0.95,
    forearmBend: 0.0,
    bobPhase: 0.4,
    bobSpeed: 1.25,
  },
};

const state = {
  started: false,
  ready: false,
  onReady: null,
  onSmash: null,
  renderer: null,
  reduceMotion: false,
  elapsed: 0,
  lastTime: 0,
  resizeFrame: 0,
  orientationTimers: [],
  cameras: { base: new THREE.Vector3(0, CAMERA_BASE_Y, 4), distance: 4 },
  layout: { spread: 1.2, charZ: 0 },
  candles: [],
  smoke: [],
  models: { kaze: null, jimmy: null },
  characters: [],
  candleLight: null,
  embers: null,
  textures: {},
  // Room, lantern, cup, fireworks and camera control state.
  stage: [],
  stageFloor: null,
  skyMaterial: null,
  room: null,
  roomLoaded: false,
  roomGlow: null,
  cup: null,
  allowSmash: false,
  lanternField: null,
  fireworks: null,
  showBlend: 0,
  showMode: false,
  view: { yaw: 0, pitch: 0, zoom: 1, targetYaw: 0, targetPitch: 0, targetZoom: 1 },
  controlsBound: false,
  pointers: new Map(),
  drag: null,
  pinch: null,
  loading: {
    startedAt: 0,
    shown: 0,
    settled: 0,
    expected: 0,
    completed: false,
    items: {},
    el: null,
    fill: null,
    track: null,
    percent: null,
  },
};

export function getCandles() {
  return state.candles;
}

export function getModels() {
  return state.models;
}

// ---------------------------------------------------------------------------
// Small texture helpers
// ---------------------------------------------------------------------------

function makeCanvasTexture(width, height, draw, colorSpace = THREE.SRGBColorSpace) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  return texture;
}

function createGlowTexture() {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    const cx = w / 2;
    const gradient = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(0.22, "rgba(255, 255, 255, 0.72)");
    gradient.addColorStop(0.5, "rgba(255, 255, 255, 0.26)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}

function createSoftShadowTexture() {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const cx = w / 2;
      const gradient = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
      gradient.addColorStop(0, "rgba(0, 0, 0, 0.72)");
      gradient.addColorStop(0.38, "rgba(0, 0, 0, 0.46)");
      gradient.addColorStop(0.72, "rgba(0, 0, 0, 0.14)");
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    },
    THREE.NoColorSpace,
  );
}

function createFloorTexture() {
  return makeCanvasTexture(512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const gradient = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    gradient.addColorStop(0, "#4c0c12");
    gradient.addColorStop(0.3, "#36080c");
    gradient.addColorStop(0.62, "#210407");
    gradient.addColorStop(1, "#0f0102");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}

function createClothTexture() {
  return makeCanvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = "#5a090f";
    ctx.fillRect(0, 0, w, h);

    // Soft vertical folds around the tablecloth.
    const folds = 16;
    const foldWidth = w / folds;
    for (let i = 0; i < folds; i += 1) {
      const fold = ctx.createLinearGradient(i * foldWidth, 0, (i + 1) * foldWidth, 0);
      fold.addColorStop(0, "rgba(18, 0, 2, 0.42)");
      fold.addColorStop(0.27, "rgba(255, 158, 128, 0.16)");
      fold.addColorStop(0.5, "rgba(255, 132, 104, 0.06)");
      fold.addColorStop(0.76, "rgba(22, 0, 2, 0.3)");
      fold.addColorStop(1, "rgba(18, 0, 2, 0.42)");
      ctx.fillStyle = fold;
      ctx.fillRect(i * foldWidth, 0, foldWidth + 1, h);
    }
  });
}

function createSmokeTexture() {
  return makeCanvasTexture(64, 64, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, "rgba(255, 255, 255, 0.85)");
    gradient.addColorStop(0.45, "rgba(240, 236, 232, 0.42)");
    gradient.addColorStop(1, "rgba(220, 214, 210, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
  });
}

function createCandleTexture() {
  return makeCanvasTexture(64, 128, (ctx, w, h) => {
    ctx.fillStyle = "#fff2dd";
    ctx.fillRect(0, 0, w, h);

    // Diagonal rose stripes wrap around each candle.
    ctx.fillStyle = "#f486a6";
    for (let y = -h; y < h * 2; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y - 34);
      ctx.lineTo(w, y - 17);
      ctx.lineTo(0, y + 17);
      ctx.closePath();
      ctx.fill();
    }

    // Tiny gold dots add a festive detail.
    ctx.fillStyle = "#edbd5f";
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 2; col += 1) {
        ctx.beginPath();
        ctx.arc(16 + col * 32 + (row % 2) * 10, 16 + row * 32, 2.4, 0, TAU);
        ctx.fill();
      }
    }
  });
}

function createEnvironmentTexture() {
  const texture = makeCanvasTexture(512, 256, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#160204");
    sky.addColorStop(0.38, "#4a0b10");
    sky.addColorStop(0.52, "#a23a2f");
    sky.addColorStop(0.61, "#6e1c18");
    sky.addColorStop(0.78, "#390b0b");
    sky.addColorStop(1, "#150203");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const warm = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.36);
    warm.addColorStop(0, "rgba(255, 222, 164, 0.92)");
    warm.addColorStop(0.35, "rgba(255, 158, 94, 0.42)");
    warm.addColorStop(1, "rgba(255, 140, 80, 0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);

    const side = ctx.createRadialGradient(w * 0.12, h * 0.48, 2, w * 0.12, h * 0.48, w * 0.2);
    side.addColorStop(0, "rgba(255, 236, 196, 0.7)");
    side.addColorStop(1, "rgba(255, 190, 130, 0)");
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, w, h);
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

// ---------------------------------------------------------------------------
// Scene building
// ---------------------------------------------------------------------------

function addSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uDark: { value: new THREE.Color("#010002") },
      uHorizon: { value: new THREE.Color("#0e0307") },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;

      void main() {
        vDir = normalize(position);
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uDark;
      uniform vec3 uHorizon;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float band = exp(-pow((d.y - 0.10) / 0.23, 2.0));
        vec3 color = mix(uDark, uHorizon, band * 0.9);

        // Deep red halo behind the table, plus a softer warm core.
        vec3 glowDir = normalize(vec3(0.0, 0.16, -1.0));
        float halo = pow(max(dot(d, glowDir), 0.0), 5.0);
        float core = pow(max(dot(d, normalize(vec3(0.0, 0.04, -1.0))), 0.0), 26.0);
        color += vec3(0.012, 0.0015, 0.003) * halo;
        color += vec3(0.024, 0.006, 0.004) * core;

        // Darken the lower half so the stage floor reads against the sky.
        color = mix(color, uDark * 0.8, smoothstep(0.02, -0.34, d.y));

        // A little dithering hides banding in the dark gradient.
        float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        color += (noise - 0.5) * 0.004;

        gl_FragColor = vec4(max(color, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  state.skyMaterial = material;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(46, 40, 24), material);
  dome.position.y = 1.2;
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
}

function addLights() {
  const hemisphere = new THREE.HemisphereLight(0xffe2ba, 0x200305, 0.52);
  scene.add(hemisphere);

  const key = new THREE.DirectionalLight(0xffe0b2, 1.85);
  key.position.set(2.5, 4.2, 5.2);
  scene.add(key);

  // A softer rose fill from the left keeps the dark side readable.
  const fill = new THREE.DirectionalLight(0xffb39b, 0.48);
  fill.position.set(-3.6, 2.2, 3.4);
  scene.add(fill);

  // Edge light from behind for warm rims on hair, shoulders and the table.
  const rim = new THREE.DirectionalLight(0xff9a6c, 1.1);
  rim.position.set(-1.6, 3.3, -3.6);
  scene.add(rim);

  // A single shared point light makes the 5 flames affect the cake and faces.
  const candleLight = new THREE.PointLight(0xff9a42, 1.9, 4.6, 2);
  candleLight.position.set(0, 1.78, 0.28);
  scene.add(candleLight);
  state.candleLight = candleLight;
}

function addFloor() {
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(18, 72),
    new THREE.MeshStandardMaterial({
      map: createFloorTexture(),
      roughness: 0.6,
      metalness: 0.12,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  scene.add(floor);
  state.stage.push(floor);
  state.stageFloor = floor;

  // Low round stage under the table and both characters.
  const dais = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 1.96, DAIS_TOP, 96),
    new THREE.MeshStandardMaterial({
      color: 0x2e0408,
      roughness: 0.44,
      metalness: 0.22,
    }),
  );
  dais.position.y = DAIS_TOP / 2;
  scene.add(dais);
  state.stage.push(dais);

  const goldMat = createGoldMaterial();
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.014, 8, 128), goldMat);
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = DAIS_TOP + 0.004;
  scene.add(outerRing);
  state.stage.push(outerRing);

  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.006, 6, 128), goldMat);
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = DAIS_TOP + 0.002;
  scene.add(innerRing);
  state.stage.push(innerRing);
}

// A soft haze wall behind the table melts the far floor into the night sky.
// Alpha is zero where the wall meets the floor (no seam) and where it meets
// the open sky, so only the horizon band is tinted.
function addHorizonHaze() {
  const texture = makeCanvasTexture(16, 256, (ctx, w, h) => {
    const haze = ctx.createLinearGradient(0, 0, 0, h);
    haze.addColorStop(0, "rgba(21, 3, 6, 0)");
    haze.addColorStop(0.3, "rgba(21, 3, 6, 0.25)");
    haze.addColorStop(0.52, "rgba(21, 3, 6, 0.8)");
    haze.addColorStop(0.62, "rgba(21, 3, 6, 1)");
    haze.addColorStop(0.88, "rgba(21, 3, 6, 1)");
    haze.addColorStop(1, "rgba(21, 3, 6, 0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, w, h);
  });

  const haze = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 2.4),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  );
  haze.position.set(0, 1.2, -2.1);
  haze.renderOrder = 1;
  scene.add(haze);
  state.stage.push(haze);
}

function createGoldMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xf2c15c,
    roughness: 0.28,
    metalness: 0.72,
    emissive: 0x5c3408,
    emissiveIntensity: 0.28,
  });
}

function addContactShadow(x, z, width, depth) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: state.textures.shadow,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(x, DAIS_TOP + 0.0015, z);
  shadow.scale.set(width, depth, 1);
  shadow.renderOrder = 2;
  scene.add(shadow);
  return shadow;
}

function addTable() {
  addContactShadow(0, 0, 2.1, 1.16);

  const table = new THREE.Group();
  table.name = "center-table";

  // Soft velvet cloth that flares toward the floor.
  const clothMat = new THREE.MeshPhysicalMaterial({
    map: createClothTexture(),
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.0,
    sheen: 0.8,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xff9b7a),
  });
  const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.73, 0.685, 64, 1, true), clothMat);
  drape.position.y = 0.0455 + 0.685 / 2;
  table.add(drape);

  const topMat = new THREE.MeshStandardMaterial({
    color: 0x6a0c12,
    roughness: 0.62,
    metalness: 0.04,
  });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.655, 0.05, 64), topMat);
  top.position.y = TABLE_TOP - 0.025;
  table.add(top);

  const goldMat = createGoldMaterial();

  // Gold piping around the table edge and hem.
  const topTrim = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.016, 10, 96), goldMat);
  topTrim.rotation.x = Math.PI / 2;
  topTrim.position.y = TABLE_TOP - 0.002;
  table.add(topTrim);

  const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(0.728, 0.011, 8, 96), goldMat);
  hemTrim.rotation.x = Math.PI / 2;
  hemTrim.position.y = 0.066;
  table.add(hemTrim);

  scene.add(table);
}

function addPearlRing(parent, { radius, count, y, size, material, phase = 0 }) {
  const geometry = new THREE.SphereGeometry(size, 8, 6);
  const pearls = new THREE.InstancedMesh(geometry, material, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < count; i += 1) {
    const angle = phase + (i / count) * TAU;
    dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    dummy.updateMatrix();
    pearls.setMatrixAt(i, dummy.matrix);
  }

  pearls.instanceMatrix.needsUpdate = true;
  pearls.frustumCulled = false;
  parent.add(pearls);
  return pearls;
}

function createFlameGeometry() {
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.013, 0.004),
    new THREE.Vector2(0.023, 0.016),
    new THREE.Vector2(0.027, 0.033),
    new THREE.Vector2(0.025, 0.052),
    new THREE.Vector2(0.017, 0.074),
    new THREE.Vector2(0.008, 0.096),
    new THREE.Vector2(0.0, 0.112),
  ];
  return new THREE.LatheGeometry(profile, 14);
}

function addCake() {
  const cake = new THREE.Group();
  cake.name = "birthday-cake";

  const goldMat = createGoldMaterial();
  const goldCakeMat = new THREE.MeshStandardMaterial({
    color: 0xe3aa45,
    roughness: 0.31,
    metalness: 0.46,
    emissive: 0x5a3107,
    emissiveIntensity: 0.32,
  });
  const pinkMat = new THREE.MeshStandardMaterial({
    color: 0xf59fb8,
    roughness: 0.5,
    metalness: 0.02,
    emissive: 0x3a0c14,
    emissiveIntensity: 0.14,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xfff2e0,
    roughness: 0.46,
    metalness: 0.02,
  });
  const pearlMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e6,
    roughness: 0.3,
    metalness: 0.08,
    emissive: 0x3a2a18,
    emissiveIntensity: 0.12,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0xf4e5ca,
    roughness: 0.3,
    metalness: 0.12,
  });

  const plateTop = TABLE_TOP + 0.035;
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.422, 0.035, 64), plateMat);
  plate.position.y = TABLE_TOP + 0.0175;
  cake.add(plate);

  const plateRim = new THREE.Mesh(new THREE.TorusGeometry(0.439, 0.013, 10, 96), goldMat);
  plateRim.rotation.x = Math.PI / 2;
  plateRim.position.y = plateTop + 0.005;
  cake.add(plateRim);

  // Layer 1: pink.
  const pinkHeight = 0.25;
  const pinkRadius = 0.35;
  const pinkTop = plateTop + pinkHeight;
  const pink = new THREE.Mesh(new THREE.CylinderGeometry(pinkRadius, pinkRadius, pinkHeight, 64), pinkMat);
  pink.position.y = plateTop + pinkHeight / 2;
  cake.add(pink);

  addPearlRing(cake, {
    radius: pinkRadius + 0.004,
    count: 26,
    y: plateTop + 0.013,
    size: 0.015,
    material: pearlMat,
  });

  const pinkPiping = new THREE.Mesh(new THREE.TorusGeometry(pinkRadius - 0.006, 0.011, 8, 96), whiteMat);
  pinkPiping.rotation.x = Math.PI / 2;
  pinkPiping.position.y = pinkTop - 0.004;
  cake.add(pinkPiping);

  // Layer 2: white.
  const whiteHeight = 0.195;
  const whiteRadius = 0.262;
  const whiteTop = pinkTop + whiteHeight;
  const white = new THREE.Mesh(new THREE.CylinderGeometry(whiteRadius, whiteRadius, whiteHeight, 64), whiteMat);
  white.position.y = pinkTop + whiteHeight / 2;
  cake.add(white);

  const whiteBand = new THREE.Mesh(new THREE.TorusGeometry(whiteRadius + 0.002, 0.0105, 8, 96), goldMat);
  whiteBand.rotation.x = Math.PI / 2;
  whiteBand.position.y = pinkTop + 0.013;
  cake.add(whiteBand);

  // Layer 3: gold.
  const goldHeight = 0.145;
  const goldRadius = 0.165;
  const goldTop = whiteTop + goldHeight;
  const gold = new THREE.Mesh(new THREE.CylinderGeometry(goldRadius, goldRadius, goldHeight, 64), goldCakeMat);
  gold.position.y = whiteTop + goldHeight / 2;
  cake.add(gold);

  addPearlRing(cake, {
    radius: goldRadius + 0.003,
    count: 18,
    y: whiteTop + 0.011,
    size: 0.010,
    material: pearlMat,
  });

  const goldTopPiping = new THREE.Mesh(new THREE.TorusGeometry(goldRadius - 0.006, 0.008, 8, 72), whiteMat);
  goldTopPiping.rotation.x = Math.PI / 2;
  goldTopPiping.position.y = goldTop - 0.003;
  cake.add(goldTopPiping);

  // Five candles on top.
  const candleTexture = createCandleTexture();
  const candleBodyMat = new THREE.MeshStandardMaterial({
    map: candleTexture,
    roughness: 0.5,
    metalness: 0.02,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xffeacc,
    roughness: 0.45,
    emissive: 0x3b2412,
    emissiveIntensity: 0.25,
  });
  const wickMat = new THREE.MeshStandardMaterial({ color: 0x2c1b10, roughness: 0.9 });
  const bodyGeo = new THREE.CylinderGeometry(0.0145, 0.016, 0.16, 16, 1);
  const capGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.008, 16, 1);
  const wickGeo = new THREE.CylinderGeometry(0.003, 0.0028, 0.022, 8, 1);
  const flameGeo = createFlameGeometry();
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffdf8f,
    emissive: 0xff7d1f,
    emissiveIntensity: 2.8,
    roughness: 0.4,
    metalness: 0.0,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const flameCoreMat = new THREE.MeshStandardMaterial({
    color: 0xfff6d6,
    emissive: 0xffcf6e,
    emissiveIntensity: 3.4,
    roughness: 0.35,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  const flameBaseY = 0.186;
  const ringRadius = 0.09;

  for (let i = 0; i < CANDLE_COUNT; i += 1) {
    // Spread the 5 candles in a shallow arc across the front of the top tier
    // so every flame is visible from the camera.
    const angle = Math.PI / 2 + (i - (CANDLE_COUNT - 1) / 2) * 0.6;
    const candle = new THREE.Group();
    candle.name = `candle-${i + 1}`;
    candle.position.set(Math.cos(angle) * ringRadius, goldTop, Math.sin(angle) * ringRadius);

    const body = new THREE.Mesh(bodyGeo, candleBodyMat);
    body.position.y = 0.08;
    candle.add(body);

    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 0.162;
    candle.add(cap);

    const wick = new THREE.Mesh(wickGeo, wickMat);
    wick.position.y = 0.171;
    candle.add(wick);

    const flameGroup = new THREE.Group();
    flameGroup.position.y = flameBaseY;

    // Each candle gets its own material copies so it can fade on its own.
    const flameMaterial = flameMat.clone();
    const flameCoreMaterial = flameCoreMat.clone();
    const flame = new THREE.Mesh(flameGeo, flameMaterial);
    flame.renderOrder = 5;
    const flameCore = new THREE.Mesh(flameGeo, flameCoreMaterial);
    flameCore.scale.set(0.52, 0.58, 0.52);
    flameCore.position.y = 0.005;
    flameCore.renderOrder = 6;
    flameGroup.add(flame, flameCore);
    candle.add(flameGroup);

    const glowMat = new THREE.SpriteMaterial({
      map: state.textures.glow,
      color: 0xff9238,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = flameBaseY + 0.044;
    glow.scale.set(0.255, 0.255, 1);
    glow.renderOrder = 7;
    candle.add(glow);

    cake.add(candle);

    state.candles.push({
      id: `candle-${i + 1}`,
      group: candle,
      body,
      wick,
      flame: flameGroup,
      flameMesh: flame,
      flameCore,
      flameMaterial,
      flameCoreMaterial,
      glow,
      lit: true,
      fade: 1,
      fadeTime: 0,
      level: 1,
      flameBaseY,
      glowBaseY: flameBaseY + 0.044,
      phase: i * 1.31 + random(-0.25, 0.25),
      speed: random(8.6, 13.2),
      swaySpeed: random(3.1, 4.8),
    });
  }

  scene.add(cake);
}

function addStars() {
  const count = 90;
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = random(-5.2, 5.2);
    positions[i * 3 + 1] = random(0.55, 5.1);
    positions[i * 3 + 2] = random(-7.5, -5.2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    map: state.textures.glow,
    color: 0xffe1b0,
    size: 0.115,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const stars = new THREE.Points(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = 1;
  scene.add(stars);
}

function addEmbers() {
  const count = window.innerWidth < 600 ? 42 : 64;
  const positions = new Float32Array(count * 3);
  const data = [];
  const yMin = 0.12;
  const yMax = 2.9;

  for (let i = 0; i < count; i += 1) {
    const x = random(-3.3, 3.3);
    const y = random(yMin, yMax);
    const z = random(-2.7, -0.55);
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    data.push({
      x,
      z,
      y,
      speed: random(0.035, 0.095),
      sway: random(0.05, 0.2),
      swaySpeed: random(0.24, 0.62),
      phase: random(0, TAU),
    });
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positions, 3);
  positionAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positionAttribute);

  const material = new THREE.PointsMaterial({
    map: state.textures.glow,
    color: 0xffc27a,
    size: 0.065,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  scene.add(points);

  state.embers = {
    points,
    positionAttribute,
    data,
    yMin,
    yMax,
  };
}

function buildScene() {
  state.textures.glow = createGlowTexture();
  state.textures.shadow = createSoftShadowTexture();
  state.textures.smoke = createSmokeTexture();

  scene.background = new THREE.Color("#010002");
  scene.fog = new THREE.FogExp2(0x0a0204, 0.03);
  scene.environment = createEnvironmentTexture();
  scene.environmentIntensity = 0.3;

  addSky();
  addLights();
  addFloor();
  addHorizonHaze();
  addTable();
  addCake();
  // The glass cup that can be smashed on the table, right beside the cake.
  state.cup = createCup({ x: 0.465, y: TABLE_TOP, z: 0.2, glowTexture: state.textures.glow });
  scene.add(state.cup.group);
  scene.add(state.cup.debris);
  addStars();
  addEmbers();
}

// ---------------------------------------------------------------------------
// Models: auto-center, auto-scale, relaxed arms, animation or idle bobbing,
// and a capsule fallback when a GLB cannot be loaded.
// ---------------------------------------------------------------------------

function rotateBoneInWorld(bone, axis, angle) {
  if (!bone.parent) return;
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  const worldQ = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const localQ = parentQ.clone().invert().multiply(worldQ).multiply(parentQ);
  bone.quaternion.premultiply(localQ);
}

// The two supplied models are stored in a T-pose. Lower the arms into a relaxed
// A-pose so they can stand naturally beside the table. Arm bones are found by
// name (Three.js removes dots from sanitized glTF node names).
function poseRelaxedArms(root, def) {
  root.updateMatrixWorld(true);
  const upperBones = [];
  const lowerBones = [];

  root.traverse((node) => {
    if (def.armUpperPattern.test(node.name)) upperBones.push(node);
    if (def.armLowerPattern.test(node.name)) lowerBones.push(node);
  });

  const zAxis = new THREE.Vector3(0, 0, 1);
  const xAxis = new THREE.Vector3(1, 0, 0);

  for (const bone of upperBones) {
    const pos = bone.getWorldPosition(new THREE.Vector3());
    const sideSign = pos.x >= 0 ? 1 : -1;
    rotateBoneInWorld(bone, zAxis, -sideSign * def.armAngle);
    root.updateMatrixWorld(true);
    // Bring the elbows slightly forward of the body.
    rotateBoneInWorld(bone, xAxis, -0.06);
    root.updateMatrixWorld(true);
  }

  for (const bone of lowerBones) {
    rotateBoneInWorld(bone, xAxis, def.forearmBend);
    root.updateMatrixWorld(true);
  }
}

function prepareModelMaterials(root) {
  const maxAnisotropy = Math.min(4, state.renderer.capabilities.getMaxAnisotropy());

  root.traverse((node) => {
    if (!node.isMesh) return;
    node.frustumCulled = false;

    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material) continue;

      if ("envMapIntensity" in material) material.envMapIntensity = 0.8;

      for (const key of ["map", "emissiveMap", "normalMap", "roughnessMap", "metalnessMap"]) {
        const texture = material[key];
        if (texture && texture.anisotropy !== maxAnisotropy) {
          texture.anisotropy = maxAnisotropy;
          texture.needsUpdate = true;
        }
      }
    }
  });
}

function buildLoadedCharacter(def, gltf) {
  if (!gltf || !gltf.scene) throw new Error("GLB has no scene.");

  const modelRoot = gltf.scene;
  modelRoot.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  if (!Number.isFinite(rawSize.y) || rawSize.y < 0.001) {
    throw new Error("GLB has an invalid height.");
  }

  // Scale to about 1.6 units tall.
  const scale = TARGET_HEIGHT / rawSize.y;
  modelRoot.scale.multiplyScalar(scale);
  modelRoot.updateMatrixWorld(true);

  // Center left/right and front/back, then put the feet at y = 0.
  const box = new THREE.Box3().setFromObject(modelRoot);
  const center = box.getCenter(new THREE.Vector3());
  modelRoot.position.x -= center.x;
  modelRoot.position.z -= center.z;
  modelRoot.position.y -= box.min.y;
  modelRoot.updateMatrixWorld(true);

  poseRelaxedArms(modelRoot, def);
  modelRoot.rotation.y = def.rotationY;
  modelRoot.updateMatrixWorld(true);

  prepareModelMaterials(modelRoot);

  const animations = gltf.animations || [];
  let mixer = null;
  if (animations.length > 0) {
    mixer = new THREE.AnimationMixer(modelRoot);
    const clip = animations[0];
    mixer.clipAction(clip).play();
    console.info(`[Kaze] Playing GLB animation "${clip.name}" for ${def.name}.`);
  }

  const pivot = new THREE.Group();
  pivot.name = `character-${def.id}`;
  pivot.add(modelRoot);

  const meshCount = { value: 0 };
  modelRoot.traverse((node) => {
    if (node.isMesh) meshCount.value += 1;
  });
  console.info(
    `[Kaze] Loaded ${def.name} from ${def.url} (${meshCount.value} meshes, ${animations.length} animation(s)).`,
  );

  return {
    pivot,
    modelRoot,
    mixer,
    hasAnimation: animations.length > 0,
    placeholder: false,
    animations: animations.map((clip) => clip.name),
  };
}

function buildPlaceholderCharacter(def) {
  const geometry = new THREE.CapsuleGeometry(0.26, 1.08, 10, 28);
  const material = new THREE.MeshStandardMaterial({
    color: def.fallbackColor,
    roughness: 0.46,
    metalness: 0.1,
    emissive: def.fallbackColor,
    emissiveIntensity: 0.12,
  });
  const capsule = new THREE.Mesh(geometry, material);
  capsule.name = `placeholder-${def.id}`;
  capsule.position.y = 0.8;

  const pivot = new THREE.Group();
  pivot.name = `character-${def.id}-placeholder`;
  pivot.add(capsule);

  return {
    pivot,
    modelRoot: capsule,
    mixer: null,
    hasAnimation: false,
    placeholder: true,
    animations: [],
  };
}

function registerCharacter(def, built) {
  const character = {
    id: def.id,
    name: def.name,
    side: def.side,
    root: built.pivot,
    model: built.modelRoot,
    mixer: built.mixer,
    hasAnimation: built.hasAnimation,
    placeholder: built.placeholder,
    baseY: DAIS_TOP,
    phase: def.bobPhase,
    bobSpeed: def.bobSpeed,
    shadow: addContactShadow(0, 0, 0.88, 0.58),
  };

  built.pivot.position.set(0, DAIS_TOP, 0);
  scene.add(built.pivot);
  state.characters.push(character);

  state.models[def.id] = {
    id: def.id,
    name: def.name,
    root: built.pivot,
    model: built.modelRoot,
    mixer: built.mixer,
    hasAnimation: built.hasAnimation,
    placeholder: built.placeholder,
    animations: built.animations,
    height: TARGET_HEIGHT,
  };

  applyCharacterLayout();
}

function usePlaceholder(def, error) {
  console.warn(
    `[Kaze] ${def.name} model failed to load from ${def.url}. Using a placeholder capsule.`,
    error,
  );
  try {
    registerCharacter(def, buildPlaceholderCharacter(def));
  } catch (fallbackError) {
    console.error(`[Kaze] Placeholder for ${def.name} could not be created.`, fallbackError);
  }
}

// ---------------------------------------------------------------------------
// Loading screen and model progress
// ---------------------------------------------------------------------------

function updateLoadingProgress(forceComplete = false) {
  const loading = state.loading;
  if (!loading.fill) return;

  const items = Object.values(loading.items);
  let loaded = 0;
  let total = 0;
  for (const item of items) {
    loaded += item.loaded;
    total += item.total;
  }

  let ratio = total > 0 ? loaded / total : 0;
  if (forceComplete) ratio = 1;
  else if (loading.settled < loading.expected) ratio = Math.min(ratio, 0.99);

  ratio = clamp(ratio, 0, 1);
  loading.shown = Math.max(loading.shown, ratio);

  const percent = Math.round(loading.shown * 100);
  loading.fill.style.transform = `scaleX(${loading.shown.toFixed(4)})`;

  if (loading.percent.dataset.value !== String(percent)) {
    loading.percent.dataset.value = String(percent);
    loading.percent.textContent = `${percent}%`;
    loading.track.setAttribute("aria-valuenow", String(percent));
  }
}

function revealLoadingScreen() {
  const loading = state.loading;
  const el = document.getElementById("scene-loading");
  if (!el) return;

  loading.el = el;
  loading.fill = document.getElementById("scene-loading-fill");
  loading.track = document.getElementById("scene-loading-track");
  loading.percent = document.getElementById("scene-loading-percent");
  loading.startedAt = performance.now();
  loading.shown = 0;

  el.hidden = false;
  el.setAttribute("aria-hidden", "false");
  el.classList.remove("is-ready");

  // Force a style flush so the fade-in transition always runs.
  void el.offsetWidth;
  el.classList.add("is-active");

  if (loading.percent) loading.percent.dataset.value = "";
  updateLoadingProgress();
}

function dismissLoadingScreen() {
  const loading = state.loading;
  const el = loading.el;
  if (!el) return;

  el.classList.add("is-ready");
  window.setTimeout(() => {
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    el.classList.remove("is-active", "is-ready");
  }, 560);
}

function completeLoading() {
  const loading = state.loading;
  if (loading.completed) return;
  loading.completed = true;
  state.ready = true;

  for (const item of Object.values(loading.items)) {
    item.loaded = item.total;
  }
  updateLoadingProgress(true);

  // Keep the loader visible briefly, even when the models come from cache.
  const visibleFor = performance.now() - loading.startedAt;
  const delay = Math.max(0, 520 - visibleFor);

  window.setTimeout(() => {
    dismissLoadingScreen();
    console.info("[Kaze] Scene ready.", {
      models: state.characters.map((character) => ({
        id: character.id,
        placeholder: character.placeholder,
        hasAnimation: character.hasAnimation,
      })),
      candles: state.candles.length,
      room: state.roomLoaded,
      lanterns: state.lanternField ? state.lanternField.activeCount() : 0,
    });
    if (state.onReady) {
      const callback = state.onReady;
      state.onReady = null;
      callback();
    }
  }, delay);
}

function settleModel(id) {
  const loading = state.loading;
  const item = loading.items[id];
  if (!item || item.settled) return;

  item.settled = true;
  item.loaded = item.total;
  loading.settled += 1;
  updateLoadingProgress();

  if (loading.settled >= loading.expected) completeLoading();
}

// Put the cozy room model in the scene: its open side faces the camera, the
// floor lines up with the stage floor, and its baked daylight textures are
// darkened and warmed so the party reads as a night scene.
function setupRoom(root) {
  root.scale.setScalar(ROOM_SCALE);
  root.position.set(
    -ROOM_STAGE_X * ROOM_SCALE,
    DAIS_TOP - ROOM_FLOOR_Y * ROOM_SCALE,
    -ROOM_STAGE_Z * ROOM_SCALE,
  );
  root.updateMatrixWorld(true);

  const tint = new THREE.Color(0.43, 0.31, 0.33);
  const maxAnisotropy = Math.min(4, state.renderer.capabilities.getMaxAnisotropy());

  root.traverse((node) => {
    if (!node.isMesh) return;
    // The pendant lamp shade hangs right behind the cake in our layout.
    if ((node.name || "").replace(/[^A-Za-z0-9]/g, "").startsWith("Sphere001Leather")) {
      node.visible = false;
      return;
    }
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material || material.userData.kazeTinted) continue;
      material.userData.kazeTinted = true;
      if (material.map) material.map.anisotropy = maxAnisotropy;
      if (material.color) material.color.multiply(tint);
      if (typeof material.roughness === "number") material.roughness = Math.max(0.55, material.roughness);
      if (typeof material.metalness === "number") material.metalness = Math.min(0.35, material.metalness);
    }
  });

  scene.add(root);
  state.room = root;
  state.roomLoaded = true;

  // The real room replaces the abstract red dais and horizon haze.
  for (const object of state.stage) object.visible = false;
  if (state.embers) state.embers.visible = false;

  // Keep the old ground plane as a dark outer floor around the room set, so
  // the room does not look like it floats on the black sky.
  if (state.stageFloor) {
    state.stageFloor.visible = true;
    state.stageFloor.position.y = DAIS_TOP - 0.02;
    state.stageFloor.material.color.setRGB(0.3, 0.24, 0.26);
    state.stageFloor.material.roughness = 0.78;
  }

  // Warm pool of light so the room interior shows behind the cake.
  const roomGlow = new THREE.PointLight(0xffa45e, 5.5, 8, 2);
  roomGlow.position.set(0.9, 2.15, -1.2);
  scene.add(roomGlow);
  state.roomGlow = roomGlow;

  scene.fog = new THREE.FogExp2(0x070102, 0.024);
  if (state.skyMaterial) {
    state.skyMaterial.uniforms.uDark.value.set("#000000");
    state.skyMaterial.uniforms.uHorizon.value.set("#0a0205");
  }
  console.info("[Kaze] Cozy room loaded.");
}

function loadModels() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const loading = state.loading;
  loading.expected = Object.keys(MODEL_SOURCES).length + 2;

  for (const def of Object.values(MODEL_SOURCES)) {
    const item = { loaded: 0, total: def.expectedBytes, settled: false };
    loading.items[def.id] = item;
    let finished = false;

    loader.load(
      def.url,
      (gltf) => {
        if (finished) return;
        finished = true;
        try {
          registerCharacter(def, buildLoadedCharacter(def, gltf));
        } catch (error) {
          usePlaceholder(def, error);
        }
        settleModel(def.id);
      },
      (event) => {
        if (event && event.total > 0) item.total = event.total;
        if (event && event.loaded > 0) item.loaded = Math.min(item.total, event.loaded);
        updateLoadingProgress();
      },
      (error) => {
        if (finished) return;
        finished = true;
        usePlaceholder(def, error);
        settleModel(def.id);
      },
    );
  }

  // Room and lantern GLBs. If either fails, the scene still works without it.
  const startLoad = (id, url, expectedBytes, onLoad) => {
    const item = { loaded: 0, total: expectedBytes, settled: false };
    loading.items[id] = item;
    let finished = false;

    loader.load(
      url,
      (gltf) => {
        if (finished) return;
        finished = true;
        try {
          onLoad(gltf);
        } catch (error) {
          console.warn(`[Kaze] "${id}" loaded but could not be used.`, error);
        }
        settleModel(id);
      },
      (event) => {
        if (event && event.total > 0) item.total = event.total;
        if (event && event.loaded > 0) item.loaded = Math.min(item.total, event.loaded);
        updateLoadingProgress();
      },
      (error) => {
        if (finished) return;
        finished = true;
        console.warn(`[Kaze] "${id}" could not be loaded from ${url}.`, error);
        settleModel(id);
      },
    );
  };

  startLoad("room", ROOM_URL, ROOM_BYTES, (gltf) => setupRoom(gltf.scene));
  startLoad("lantern", LANTERN_URL, LANTERN_BYTES, (gltf) => {
    if (!state.textures.glow) return;
    state.lanternField = createLanternField(gltf.scene, state.textures.glow);
    scene.add(state.lanternField.group);
  });
}

// ---------------------------------------------------------------------------
// Layout: responsive character spacing and camera framing
// ---------------------------------------------------------------------------

function applyCharacterLayout() {
  const { spread, charZ } = state.layout;
  for (const character of state.characters) {
    const x = character.side === "left" ? -spread : spread;
    character.root.position.x = x;
    character.root.position.z = charZ;
    character.shadow.position.x = x;
    character.shadow.position.z = charZ;
  }
}

function updateCamera(time, swayScale) {
  const view = state.view;
  const blend = state.showBlend;

  // In fireworks mode the camera pulls back and lifts its aim to show the sky.
  const targetY = lerp(CAMERA_TARGET.y, 1.52, blend);
  const baseDistance = state.cameras.distance * (1 + 0.3 * blend);
  const baseY = CAMERA_BASE_Y + 0.26 * blend;
  const baseElevation = Math.atan2(baseY - targetY, baseDistance);
  const radius = Math.hypot(baseY - targetY, baseDistance) * view.zoom;
  const elevation = clamp(baseElevation + view.pitch, 0.02, 1.08);
  const horizontal = Math.cos(elevation) * radius;

  const sx = (Math.sin(time * 0.24) * 0.11 + Math.sin(time * 0.11 + 1.3) * 0.035) * swayScale;
  const sy = Math.sin(time * 0.31 + 0.7) * 0.035 * swayScale;
  const sz = Math.sin(time * 0.17 + 0.4) * 0.045 * swayScale;

  camera.position.set(
    Math.sin(view.yaw) * horizontal + sx,
    targetY + Math.sin(elevation) * radius + sy,
    Math.cos(view.yaw) * horizontal + sz,
  );
  camera.lookAt(sx * 0.08, targetY + sy * 0.12, 0);
}

// ---------------------------------------------------------------------------
// Touch and mouse camera control: drag to orbit, pinch or scroll to zoom.
// A short tap goes to handleSceneTap (cup smash, character hop).
// ---------------------------------------------------------------------------

function resetView() {
  const view = state.view;
  view.targetYaw = 0;
  view.targetPitch = 0;
  view.targetZoom = 1;
}

function handleSceneTap(clientX, clientY, raycaster, ndc) {
  if (!state.ready || !state.renderer) return;
  const rect = state.renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);

  if (state.cup && !state.cup.smashed() && state.allowSmash) {
    const cupHits = raycaster.intersectObjects(state.cup.hitMeshes, false);
    if (cupHits.length > 0) {
      smashCup();
      return;
    }
  }

  // Tap a character to make them hop with joy.
  if (state.characters.length > 0) {
    const hits = raycaster.intersectObjects(
      state.characters.map((character) => character.root),
      true,
    );
    if (hits.length > 0) {
      let node = hits[0].object;
      while (node.parent && node.parent !== scene) node = node.parent;
      const owner = state.characters.find((character) => character.root === node);
      if (owner) owner.hop = 0.0001;
    }
  }
}

function setupControls(canvas) {
  if (state.controlsBound) return;
  state.controlsBound = true;

  const view = state.view;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      // Pointer capture is optional.
    }

    if (state.pointers.size === 1) {
      state.drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: 0,
        at: performance.now(),
      };
      state.pinch = null;
      canvas.classList.add("is-dragging");
    } else if (state.pointers.size === 2) {
      const [a, b] = [...state.pointers.values()];
      state.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.targetZoom };
      state.drag = null;
      canvas.classList.remove("is-dragging");
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    const pointer = state.pointers.get(event.pointerId);
    if (!pointer) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    if (state.pointers.size >= 2 && state.pinch) {
      const [a, b] = [...state.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      view.targetZoom = clamp(
        state.pinch.zoom * (state.pinch.distance / distance),
        VIEW_ZOOM_MIN,
        VIEW_ZOOM_MAX,
      );
      return;
    }

    const drag = state.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    view.targetYaw = clamp(view.targetYaw - dx * 0.0052, -VIEW_YAW_LIMIT, VIEW_YAW_LIMIT);
    view.targetPitch = clamp(view.targetPitch + dy * 0.0036, VIEW_PITCH_MIN, VIEW_PITCH_MAX);
  });

  const releasePointer = (event, allowTap) => {
    const drag = state.drag;
    const wasTap =
      allowTap &&
      drag &&
      drag.id === event.pointerId &&
      drag.moved < 9 &&
      performance.now() - drag.at < 450 &&
      state.pointers.size === 1;

    state.pointers.delete(event.pointerId);
    if (state.pointers.size < 2) state.pinch = null;
    if (drag && drag.id === event.pointerId) {
      state.drag = null;
      canvas.classList.remove("is-dragging");
    }
    if (wasTap) handleSceneTap(event.clientX, event.clientY, raycaster, ndc);
  };

  canvas.addEventListener("pointerup", (event) => releasePointer(event, true));
  canvas.addEventListener("pointercancel", (event) => releasePointer(event, false));

  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      view.targetZoom = clamp(
        view.targetZoom * Math.exp(event.deltaY * 0.0012),
        VIEW_ZOOM_MIN,
        VIEW_ZOOM_MAX,
      );
    },
    { passive: false },
  );

  window.addEventListener("keydown", (event) => {
    if (!state.ready || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    let used = true;
    if (key === "arrowleft" || key === "a") {
      view.targetYaw = clamp(view.targetYaw + 0.14, -VIEW_YAW_LIMIT, VIEW_YAW_LIMIT);
    } else if (key === "arrowright" || key === "d") {
      view.targetYaw = clamp(view.targetYaw - 0.14, -VIEW_YAW_LIMIT, VIEW_YAW_LIMIT);
    } else if (key === "arrowup" || key === "w") {
      view.targetPitch = clamp(view.targetPitch + 0.09, VIEW_PITCH_MIN, VIEW_PITCH_MAX);
    } else if (key === "arrowdown" || key === "s") {
      view.targetPitch = clamp(view.targetPitch - 0.09, VIEW_PITCH_MIN, VIEW_PITCH_MAX);
    } else if (key === "+" || key === "=") {
      view.targetZoom = clamp(view.targetZoom * 0.92, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    } else if (key === "-" || key === "_") {
      view.targetZoom = clamp(view.targetZoom / 0.92, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    } else if (key === "r" || key === "0") {
      resetView();
    } else {
      used = false;
    }
    if (used) event.preventDefault();
  });
}

function layoutForAspect(aspect) {
  // Wide screens spread the characters out. Tall phones bring them closer and
  // slightly behind the table so all three subjects still fit the frame.
  const wide = smoothstep(0.68, 1.15, aspect);
  const spread = lerp(0.88, 1.2, wide);
  const charZ = lerp(-0.16, 0.0, wide);

  state.layout.spread = spread;
  state.layout.charZ = charZ;

  const halfWidth = spread + 0.26 + 0.05;
  const halfFov = THREE.MathUtils.degToRad(CAMERA_FOV / 2);
  const tanHalfFov = Math.tan(halfFov);
  const fitWidthDistance = halfWidth / (tanHalfFov * Math.max(aspect, 0.25));
  const distance = Math.max(fitWidthDistance, CAMERA_MIN_DISTANCE) * 1.03;

  state.cameras.distance = distance;
  state.cameras.base.set(0, CAMERA_BASE_Y, distance);

  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  updateCamera(state.elapsed, state.reduceMotion ? 0.2 : 1);
}

function applyResize() {
  if (!state.renderer) return;

  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  state.renderer.setPixelRatio(pixelRatio);
  state.renderer.setSize(width, height, false);
  if (state.fireworks) state.fireworks.setPixelRatio(pixelRatio);
  layoutForAspect(width / height);
  state.renderer.render(scene, camera);
}

function scheduleResize() {
  window.cancelAnimationFrame(state.resizeFrame);
  state.resizeFrame = window.requestAnimationFrame(applyResize);
}

function handleOrientationChange() {
  scheduleResize();
  // Some mobile browsers update innerWidth/innerHeight a little late.
  for (const timerId of state.orientationTimers) window.clearTimeout(timerId);
  state.orientationTimers = [
    window.setTimeout(scheduleResize, 180),
    window.setTimeout(scheduleResize, 420),
  ];
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------

function spawnCandleSmoke(candle) {
  if (!state.textures.smoke) return;
  const puffs = state.reduceMotion ? 2 : 4;

  for (let i = 0; i < puffs; i += 1) {
    const material = new THREE.SpriteMaterial({
      map: state.textures.smoke,
      color: 0xd9cec7,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    const startX = random(-0.004, 0.004);
    const baseScale = random(0.02, 0.032);
    sprite.position.set(startX, candle.flameBaseY - 0.008, random(-0.003, 0.005));
    sprite.scale.set(baseScale * 0.5, baseScale * 0.5, 1);
    sprite.renderOrder = 8;
    candle.group.add(sprite);

    state.smoke.push({
      sprite,
      material,
      age: -i * 0.11,
      life: random(1.2, 1.8),
      baseScale,
      startX,
      driftX: random(-0.01, 0.022),
      driftZ: random(-0.008, 0.01),
      rise: random(0.13, 0.22),
      sway: random(0.006, 0.014),
      swaySpeed: random(2.8, 4.6),
      phase: random(0, TAU),
    });
  }
}

function updateSmoke(dt, time) {
  const list = state.smoke;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const puff = list[i];
    puff.age += dt;
    if (puff.age < 0) continue;

    if (puff.age >= puff.life) {
      puff.sprite.removeFromParent();
      puff.material.dispose();
      list.splice(i, 1);
      continue;
    }

    const t = puff.age / puff.life;
    const sprite = puff.sprite;
    sprite.position.y += puff.rise * dt;
    sprite.position.x =
      puff.startX +
      puff.driftX * t +
      Math.sin(time * puff.swaySpeed + puff.phase) * puff.sway * t;
    sprite.position.z = puff.driftZ * t;
    const size = puff.baseScale * (0.5 + 1.9 * t);
    sprite.scale.set(size, size, 1);
    puff.material.opacity = 0.5 * (1 - t) * smoothstep(0, 0.14, t);
  }
}

/** Blow out one candle: its flame and glow fade, and a little smoke rises. */
export function extinguishCandle(candle) {
  if (!candle || candle.lit === false) return false;
  candle.lit = false;
  candle.fade = 1;
  candle.fadeTime = 0;
  spawnCandleSmoke(candle);
  return true;
}

function updateCandles(time, dt) {
  const motion = state.reduceMotion ? 0.4 : 1;
  const flameTime = time * (state.reduceMotion ? 0.55 : 1);
  let litSum = 0;

  for (const candle of state.candles) {
    if (candle.lit === false) {
      // Blown out: the flame and glow fade away, then hide.
      if (candle.fade > 0) {
        candle.fadeTime += dt;
        const t = clamp(candle.fadeTime / CANDLE_FADE_SECONDS, 0, 1);
        candle.fade = 1 - t * t * (3 - 2 * t);

        if (candle.fade <= 0) {
          candle.fade = 0;
          candle.level = 0;
          candle.flame.visible = false;
          candle.glow.visible = false;
          candle.flameMaterial.opacity = 0;
          candle.flameCoreMaterial.opacity = 0;
          candle.glow.material.opacity = 0;
        } else {
          const fade = candle.fade;
          candle.level = fade;
          litSum += fade;

          candle.flame.visible = true;
          candle.glow.visible = true;
          candle.flame.position.x = 0;
          candle.flame.position.y = candle.flameBaseY + (1 - fade) * 0.012;
          const width = 0.25 + 0.75 * fade;
          candle.flame.scale.set(width, 0.35 + 0.71 * fade, width);
          candle.flameMaterial.opacity = 0.96 * fade;
          candle.flameCoreMaterial.opacity = 0.92 * fade;

          candle.glow.position.y = candle.glowBaseY;
          candle.glow.material.opacity = 0.64 * fade;
          const glowSize = 0.15 + 0.11 * fade;
          candle.glow.scale.set(glowSize, glowSize, 1);
        }
      }
      continue;
    }

    candle.flame.visible = true;
    candle.glow.visible = true;
    candle.flameMaterial.opacity = 0.96;
    candle.flameCoreMaterial.opacity = 0.92;

    const w1 = Math.sin(flameTime * candle.speed + candle.phase);
    const w2 = Math.sin(flameTime * candle.speed * 1.73 + candle.phase * 2.3 + 0.8);
    const w3 = Math.sin(flameTime * candle.speed * 2.61 + candle.phase * 0.7 + 2.1);
    const flap = w1 * 0.56 + w2 * 0.29 + w3 * 0.15;
    const level = 1 + flap * 0.24 * motion;
    candle.level = level;
    litSum += level;

    // Stretch and lean the flame from its wick while keeping it emissive.
    candle.flame.scale.set(0.9 + 0.1 * level, 0.78 + 0.28 * level, 0.9 + 0.1 * level);
    candle.flame.rotation.z = (w1 * 0.55 + w3 * 0.2) * 0.095 * motion;
    candle.flame.rotation.x = w2 * 0.04 * motion;
    candle.flame.position.x = w2 * 0.0032 * motion;
    candle.flame.position.y = candle.flameBaseY + (flap * 0.005 * motion);

    candle.glow.position.y = candle.glowBaseY + (flap * 0.008 * motion);
    candle.glow.material.opacity = clamp((0.34 + 0.3 * level) * (state.reduceMotion ? 0.85 : 1), 0, 1);
    const glowSize = 0.2 + 0.058 * level;
    candle.glow.scale.set(glowSize, glowSize, 1);
  }

  if (state.candleLight) {
    // Falls to zero when every candle is out.
    const average = state.candles.length > 0 ? litSum / state.candles.length : 0;
    state.candleLight.intensity = 1.9 * average;
  }
}

function updateEmbers(dt, time) {
  const embers = state.embers;
  if (!embers) return;

  const positions = embers.positionAttribute.array;
  const { data, yMin, yMax } = embers;

  for (let i = 0; i < data.length; i += 1) {
    const ember = data[i];
    ember.y += ember.speed * dt;
    if (ember.y > yMax) {
      ember.y = yMin + random(0, 0.2);
      ember.x = random(-3.3, 3.3);
      ember.z = random(-2.7, -0.55);
    }

    positions[i * 3] = ember.x + Math.sin(time * ember.swaySpeed + ember.phase) * ember.sway;
    positions[i * 3 + 1] = ember.y;
    positions[i * 3 + 2] = ember.z;
  }

  embers.positionAttribute.needsUpdate = true;
}

function renderFrame(now) {
  if (!state.renderer) return;

  const dt = state.lastTime > 0 ? Math.min((now - state.lastTime) / 1000, 0.05) : 0;
  state.lastTime = now;
  state.elapsed += dt;

  const time = state.elapsed;
  const motion = state.reduceMotion ? 0.3 : 1;

  // Smooth the camera toward the drag, pinch and zoom targets.
  const view = state.view;
  const follow = 1 - Math.exp(-dt * 10);
  view.yaw += (view.targetYaw - view.yaw) * follow;
  view.pitch += (view.targetPitch - view.pitch) * follow;
  view.zoom += (view.targetZoom - view.zoom) * follow;

  // Ease into the wider fireworks framing when the show starts.
  const showGoal = state.showMode ? 1 : 0;
  if (showGoal !== 1 || state.showBlend < 0.999) {
    state.showBlend += (showGoal - state.showBlend) * (1 - Math.exp(-dt * 1.9));
  }

  for (const character of state.characters) {
    let hopY = 0;
    if (typeof character.hop === "number" && character.hop < 1) {
      character.hop = Math.min(1, character.hop + dt * 2.1);
      hopY = Math.sin(character.hop * Math.PI) * 0.16 * motion;
    }

    if (character.mixer) {
      character.mixer.update(dt);
      character.root.position.y = character.baseY + hopY;
    } else {
      // Gentle idle bobbing when the GLB has no animation of its own.
      const bob = Math.sin(time * character.bobSpeed + character.phase) * 0.022 * motion;
      character.root.position.y = character.baseY + bob + hopY;
      character.root.rotation.z =
        Math.sin(time * character.bobSpeed * 0.5 + character.phase) * 0.008 * motion;
    }
  }

  updateCandles(time, dt);
  updateSmoke(dt, time);
  updateEmbers(dt, time);
  if (state.cup) state.cup.update(dt, time);
  if (state.lanternField) state.lanternField.update(dt, time);
  if (state.fireworks) state.fireworks.update(dt, time);
  updateCamera(time, state.reduceMotion ? 0.2 : 1);

  state.renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Step 4 actions: lanterns, cup smash and sky fireworks
// ---------------------------------------------------------------------------

// Release the Chinese lanterns into the black sky (after the candles are out).
export function startLanterns() {
  if (!state.lanternField) return false;
  state.lanternField.start();
  console.info("[Kaze] Lanterns released into the night sky.");
  return true;
}

// Let taps on the 3D cup smash it. The cup then glows to invite the tap.
export function enableCupSmash() {
  state.allowSmash = true;
  if (state.cup) state.cup.setHighlight(true);
}

export function smashCup() {
  if (!state.cup || !state.allowSmash || state.cup.smashed()) return false;
  if (!state.cup.smash()) return false;
  state.allowSmash = false;
  console.info("[Kaze] The cup is smashed.");
  if (state.onSmash) state.onSmash();
  return true;
}

function fireworksPosition() {
  if (camera.aspect < 0.75) {
    // Tall phone screens see a higher slice of the sky.
    return { x: random(-1.7, 1.7), y: random(3.9, 5.7), z: random(-6.8, -4.2) };
  }
  return { x: random(-2.4, 2.2), y: random(3.4, 4.3), z: random(-6.8, -4.6) };
}

export function startFireworks() {
  if (!state.fireworks) {
    state.fireworks = createSkyFireworks({ position: fireworksPosition });
    state.fireworks.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    scene.add(state.fireworks.group);
  }
  state.showMode = true;
  state.fireworks.start();
  console.info("[Kaze] Sky fireworks started.");
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function showScene({ onReady, onSmash } = {}) {
  if (state.started) return;
  state.started = true;
  state.onReady = typeof onReady === "function" ? onReady : null;
  state.onSmash = typeof onSmash === "function" ? onSmash : null;
  state.reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  revealLoadingScreen();

  const canvas = document.getElementById("scene-canvas");
  if (!canvas) {
    console.warn("[Kaze] The 3D scene canvas is missing.");
    dismissLoadingScreen();
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
    });
  } catch (error) {
    console.warn("[Kaze] The 3D scene could not start. WebGL is not available.", error);
    dismissLoadingScreen();
    return;
  }

  state.renderer = renderer;
  renderer.setClearColor(0x010002, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.97;

  try {
    buildScene();
  } catch (error) {
    console.warn("[Kaze] The 3D scene could not be built.", error);
    dismissLoadingScreen();
    return;
  }

  canvas.classList.add("is-active");
  setupControls(canvas);

  window.addEventListener("resize", scheduleResize, { passive: true });
  window.addEventListener("orientationchange", handleOrientationChange, { passive: true });
  if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener) {
    window.screen.orientation.addEventListener("change", handleOrientationChange);
  }

  applyResize();
  state.lastTime = performance.now();
  renderer.setAnimationLoop(renderFrame);

  loadModels();
}
