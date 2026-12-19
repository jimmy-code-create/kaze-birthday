import * as THREE from "three";

const random = (min, max) => min + Math.random() * (max - min);
const SHARD_COUNT = 26;
const SMASH_SECONDS = 1.5;

/**
 * A glass goblet that stands on the table. Call smash() to break it into
 * shards that fly out, fall, and fade away. update(dt) keeps the shards and
 * the highlight glow moving.
 */
export function createCup({ x, y, z, glowTexture = null }) {
  const group = new THREE.Group();
  group.name = "smash-cup";
  group.position.set(x, y, z);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe9d4,
    roughness: 0.06,
    metalness: 0.0,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf2c15c,
    roughness: 0.26,
    metalness: 0.75,
    emissive: 0x5c3408,
    emissiveIntensity: 0.3,
  });

  // Goblet profile: base, stem, then the open cup. y goes from 0 to 0.22.
  const profile = [
    [0.001, 0.0],
    [0.05, 0.0],
    [0.056, 0.008],
    [0.05, 0.015],
    [0.016, 0.02],
    [0.012, 0.055],
    [0.014, 0.09],
    [0.032, 0.1],
    [0.056, 0.13],
    [0.068, 0.175],
    [0.072, 0.22],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  const glass = new THREE.Mesh(new THREE.LatheGeometry(profile, 36), glassMat);
  glass.renderOrder = 4;
  group.add(glass);

  const liquidMat = new THREE.MeshStandardMaterial({
    color: 0xf2a63a,
    roughness: 0.18,
    metalness: 0.05,
    transparent: true,
    opacity: 0.72,
    emissive: 0x7a3a06,
    emissiveIntensity: 0.45,
  });
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.046, 0.065, 28), liquidMat);
  liquid.position.y = 0.155;
  liquid.renderOrder = 3;
  group.add(liquid);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.0045, 8, 40), goldMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.22;
  group.add(rim);

  const foot = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.006, 8, 32), goldMat);
  foot.rotation.x = Math.PI / 2;
  foot.position.y = 0.01;
  group.add(foot);

  // Soft golden attention glow, hidden until the cup can be smashed.
  let glow = null;
  if (glowTexture) {
    const glowMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffc46a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    glow = new THREE.Sprite(glowMat);
    glow.position.y = 0.15;
    glow.scale.set(0.5, 0.5, 1);
    glow.renderOrder = 7;
    glow.visible = false;
    group.add(glow);
  }

  // Flash and shards live beside the cup, in the same parent space.
  const debris = new THREE.Group();
  debris.name = "cup-debris";
  debris.position.copy(group.position);
  debris.visible = false;

  let flash = null;
  if (glowTexture) {
    flash = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xffe3a8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    flash.position.set(0, 0.15, 0.02);
    flash.visible = false;
    flash.renderOrder = 9;
    debris.add(flash);
  }

  const shardMat = glassMat.clone();
  shardMat.opacity = 0.62;
  const shardGeos = [
    new THREE.TetrahedronGeometry(0.022),
    new THREE.TetrahedronGeometry(0.03),
    new THREE.BoxGeometry(0.05, 0.006, 0.024),
    new THREE.BoxGeometry(0.028, 0.005, 0.038),
  ];
  const shards = [];
  let smashed = false;
  let elapsed = 0;
  let highlight = false;

  function buildShards() {
    for (let i = 0; i < SHARD_COUNT; i += 1) {
      const mesh = new THREE.Mesh(shardGeos[i % shardGeos.length], shardMat);
      const angle = (i / SHARD_COUNT) * Math.PI * 2 + random(-0.3, 0.3);
      const radius = random(0.015, 0.06);
      mesh.position.set(Math.cos(angle) * radius, random(0.06, 0.22), Math.sin(angle) * radius);
      mesh.rotation.set(random(0, 6), random(0, 6), random(0, 6));
      mesh.scale.setScalar(random(0.7, 1.25));
      debris.add(mesh);

      const speed = random(0.45, 1.35);
      shards.push({
        mesh,
        vx: Math.cos(angle) * speed,
        vY: random(0.7, 2.1),
        vz: Math.sin(angle) * speed + 0.55,
        wx: random(-9, 9),
        wy: random(-9, 9),
        wz: random(-9, 9),
        floorY: random(0.045, 0.085),
      });
    }
  }

  function smash() {
    if (smashed) return false;
    smashed = true;
    elapsed = 0;
    group.visible = false;
    buildShards();
    debris.visible = true;
    if (flash) {
      flash.visible = true;
      flash.material.opacity = 0.95;
      flash.scale.set(0.25, 0.25, 1);
    }
    return true;
  }

  function update(dt, time = 0) {
    // Pulse the attention glow while the cup waits to be smashed.
    if (glow) {
      const show = highlight && !smashed;
      glow.visible = show;
      if (show) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);
        glow.material.opacity = 0.28 + pulse * 0.3;
        const size = 0.42 + pulse * 0.16;
        glow.scale.set(size, size, 1);
      }
    }

    if (!smashed || !debris.visible) return;
    elapsed += dt;

    if (flash) {
      const t = Math.min(1, elapsed / 0.28);
      flash.material.opacity = 0.95 * (1 - t) * (1 - t);
      const size = 0.25 + t * 1.15;
      flash.scale.set(size, size, 1);
      if (t >= 1) flash.visible = false;
    }

    const fade = Math.max(0, Math.min(1, (SMASH_SECONDS - elapsed) / 0.55));
    shardMat.opacity = 0.62 * fade;

    for (const shard of shards) {
      const mesh = shard.mesh;
      if (mesh.visible && mesh.position.y > shard.floorY) {
        shard.vY -= 7.2 * dt;
        mesh.position.x += shard.vx * dt;
        mesh.position.y += shard.vY * dt;
        mesh.position.z += shard.vz * dt;
        mesh.rotation.x += shard.wx * dt;
        mesh.rotation.y += shard.wy * dt;
        mesh.rotation.z += shard.wz * dt;
        if (mesh.position.y <= shard.floorY) {
          mesh.position.y = shard.floorY;
          mesh.rotation.x = Math.PI / 2 + random(-0.2, 0.2);
          mesh.rotation.z = random(0, 6);
        }
      }
    }

    if (elapsed >= SMASH_SECONDS) {
      debris.visible = false;
      for (const shard of shards) shard.mesh.visible = false;
    }
  }

  function setHighlight(value) {
    highlight = Boolean(value);
  }

  return {
    group,
    debris,
    smash,
    update,
    setHighlight,
    smashed: () => smashed,
    hitMeshes: [glass, liquid, rim, foot],
  };
}
