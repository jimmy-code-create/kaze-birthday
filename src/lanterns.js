import * as THREE from "three";

const random = (min, max) => min + Math.random() * (max - min);

const AMBIENT_COUNT = 9;
const MAX_LANTERNS = 38;

/**
 * A flock of Chinese lanterns drifting up through the black sky around the
 * room. The GLB is drawn with InstancedMesh, so all lanterns cost only one
 * draw call per original mesh.
 */
export function createLanternField(gltfScene, glowTexture = null) {
  const group = new THREE.Group();
  group.name = "sky-lanterns";

  gltfScene.updateMatrixWorld(true);

  // One entry per mesh of the lantern model, with its local matrix.
  const parts = [];
  const tinted = new Set();
  gltfScene.traverse((node) => {
    if (!node.isMesh) return;
    const material = node.material;
    if (material && !tinted.has(material)) {
      tinted.add(material);
      if (material.map) {
        material.emissive = new THREE.Color(0xff6a22);
        material.emissiveMap = material.map;
        material.emissiveIntensity = 1.25;
      }
      material.color.multiply(new THREE.Color(1.0, 0.6, 0.42));
      material.side = THREE.FrontSide;
    }
    parts.push({
      geometry: node.geometry,
      material,
      matrix: node.matrixWorld.clone(),
    });
  });

  // The source model is huge (about 110 units tall), so normalize it to about
  // one unit tall and center it on its own origin before instancing.
  const bounds = new THREE.Box3();
  const corner = new THREE.Vector3();
  for (const part of parts) {
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    const box = part.geometry.boundingBox;
    for (const cx of [box.min.x, box.max.x]) {
      for (const cy of [box.min.y, box.max.y]) {
        for (const cz of [box.min.z, box.max.z]) {
          corner.set(cx, cy, cz).applyMatrix4(part.matrix);
          bounds.expandByPoint(corner);
        }
      }
    }
  }
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const fit = 1.05 / Math.max(size.x, size.y, size.z, 0.0001);
  const normalize = new THREE.Matrix4()
    .makeScale(fit, fit, fit)
    .setPosition(-center.x * fit, -center.y * fit, -center.z * fit);
  for (const part of parts) part.matrix.premultiply(normalize);

  const instanced = parts.map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX_LANTERNS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = MAX_LANTERNS;
    group.add(mesh);
    return mesh;
  });

  const lanterns = [];
  const dummy = new THREE.Object3D();
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const baseMatrix = new THREE.Matrix4();
  const Y_AXIS = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < MAX_LANTERNS; i += 1) {
    let glow = null;
    if (glowTexture) {
      glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          color: 0xff8a3a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.visible = false;
      glow.renderOrder = 3;
      group.add(glow);
    }
    lanterns.push({
      index: i,
      active: false,
      x: 0,
      y: 0,
      z: 0,
      baseX: 0,
      baseZ: 0,
      scale: 0,
      targetScale: 0.4,
      spawn: 0,
      speed: 0,
      sway: 0,
      swaySpeed: 0,
      phase: 0,
      rotY: 0,
      rotSpeed: 0,
      glow,
    });
    for (const mesh of instanced) mesh.setMatrixAt(i, zeroMatrix);
  }

  for (const mesh of instanced) mesh.instanceMatrix.needsUpdate = true;

  // Sky zones around the room. Each zone starts low and lets its lanterns
  // rise. The "above" zone stays above the roof so no lantern floats inside
  // the room.
  function skyPoint(zone) {
    if (zone === "behind") {
      return { x: random(-5.2, 4.2), y: random(2.0, 3.4), z: random(-12.5, -6.8) };
    }
    if (zone === "above") {
      return { x: random(-2.6, 1.6), y: random(3.4, 4.6), z: random(-6.2, -2.6) };
    }
    if (zone === "right") {
      return { x: random(1.7, 4.6), y: random(2.0, 3.0), z: random(-8.0, -3.0) };
    }
    return { x: random(-6.4, -3.6), y: random(2.0, 3.0), z: random(-8.0, -3.0) };
  }

  function randomSkyPoint() {
    const roll = Math.random();
    const zone = roll < 0.38 ? "behind" : roll < 0.7 ? "above" : roll < 0.85 ? "right" : "left";
    return { zone, ...skyPoint(zone) };
  }

  function activate(lantern, initial) {
    const p = randomSkyPoint();
    lantern.active = true;
    lantern.zone = p.zone;
    lantern.baseX = p.x;
    lantern.baseZ = p.z;
    lantern.x = p.x;
    lantern.y = p.y;
    lantern.z = p.z;
    lantern.targetScale = random(0.34, 0.62);
    lantern.scale = initial ? lantern.targetScale : 0;
    lantern.spawn = initial ? 1 : 0;
    lantern.speed = random(0.1, 0.26);
    lantern.sway = random(0.35, 0.85);
    lantern.swaySpeed = random(0.25, 0.65);
    lantern.phase = random(0, Math.PI * 2);
    lantern.rotSpeed = random(-0.18, 0.18);
  }

  for (let i = 0; i < AMBIENT_COUNT; i += 1) activate(lanterns[i], true);

  let started = false;

  function start() {
    if (started) return;
    started = true;
    for (let i = AMBIENT_COUNT; i < MAX_LANTERNS; i += 1) activate(lanterns[i], false);
  }

  function update(dt, time) {
    for (const lantern of lanterns) {
      const glow = lantern.glow;
      if (!lantern.active) {
        if (glow) glow.visible = false;
        continue;
      }

      if (lantern.spawn < 1) lantern.spawn = Math.min(1, lantern.spawn + dt * 0.8);
      const grow = lantern.spawn * lantern.spawn * (3 - 2 * lantern.spawn);
      lantern.scale = lantern.targetScale * grow;

      lantern.y += lantern.speed * dt;
      if (lantern.y > 8.6) {
        // Recycle high in the sky, back at the start of the same zone.
        const p = skyPoint(lantern.zone);
        lantern.baseX = p.x;
        lantern.baseZ = p.z;
        lantern.y = p.y;
        lantern.spawn = 0;
        lantern.speed = random(0.1, 0.26);
        lantern.phase = random(0, Math.PI * 2);
      }
      lantern.rotY += lantern.rotSpeed * dt;

      const swayX = Math.sin(time * lantern.swaySpeed + lantern.phase) * lantern.sway;
      const swayZ = Math.cos(time * lantern.swaySpeed * 0.8 + lantern.phase) * lantern.sway * 0.5;
      lantern.x = lantern.baseX + swayX;
      lantern.z = lantern.baseZ + swayZ;
    }

    // Write all lantern matrices into the instanced meshes.
    for (let i = 0; i < MAX_LANTERNS; i += 1) {
      const lantern = lanterns[i];
      if (!lantern.active) {
        continue;
      }
      position.set(lantern.x, lantern.y, lantern.z);
      quaternion.setFromAxisAngle(Y_AXIS, lantern.rotY);
      scale.setScalar(lantern.scale);
      baseMatrix.compose(position, quaternion, scale);

      for (let p = 0; p < instanced.length; p += 1) {
        dummy.matrix.multiplyMatrices(baseMatrix, parts[p].matrix);
        instanced[p].setMatrixAt(i, dummy.matrix);
      }

      const glow = lantern.glow;
      if (glow) {
        glow.visible = true;
        glow.position.set(lantern.x, lantern.y, lantern.z);
        const glowSize = lantern.scale * 2.6;
        glow.scale.set(glowSize, glowSize, 1);
        glow.material.opacity = 0.58 * Math.min(1, lantern.scale * 2.4);
      }
    }

    for (const mesh of instanced) mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    start,
    update,
    maxLanterns: MAX_LANTERNS,
    activeCount: () => lanterns.filter((l) => l.active).length,
  };
}
