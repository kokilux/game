// WebGL rendering for SHATTERBELT, built on three.js.
//
// Reads the game state (web/src/logic.js) and draws it. It never changes the
// state. The look: a black void, a red-lit ring of wreckage, a violet core at
// the centre, glowing drones, streaked bullets and sparks.

import * as THREE from "three";
import { ENEMIES, SECTOR_RADIUS, WEAPONS, aimOf, upOf } from "./logic.js";

const RING_BASE = 260; // the ring geometry is built at this radius and scaled per sector

const WEAPON_COLOR = [0x66f0ff, 0xffd166, 0x7dff9a];
const TAU = Math.PI * 2;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function coneZ(r, h) {
  const g = new THREE.ConeGeometry(r, h, 5);
  g.rotateX(Math.PI / 2); // apex along +Z, the way a drone faces
  return g;
}

const ENEMY_GEOMETRY = [
  () => new THREE.IcosahedronGeometry(1.7, 1),
  () => new THREE.BoxGeometry(2.2, 1.0, 2.6),
  () => coneZ(1.3, 3.4),
  () => new THREE.DodecahedronGeometry(2.6, 0),
  () => new THREE.TetrahedronGeometry(1.6, 0),
  () => new THREE.IcosahedronGeometry(5.5, 1),
  () => new THREE.OctahedronGeometry(4.5, 0),
  () => new THREE.IcosahedronGeometry(6.5, 2),
];

export class Scene3D {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x03040a, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05060d, 0.0028);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 2000);
    this.scene.add(this.camera); // the viewmodel hangs off the camera

    this.rng = mulberry32(20319);
    this.t = 0;
    this.kick = 0;
    this.flash = 0;
    this.fovBoost = 0;
    this.shake = 0;

    this.entMeshes = new Map();
    this.geoCache = ENEMY_GEOMETRY.map((f) => f());
    this.shocks = [];
    this.dummy = new THREE.Object3D();

    this.buildLights();
    this.buildStars();
    this.buildRing();
    this.buildCore();
    this.buildBullets();
    this.buildPicks();
    this.buildParticles();
    this.buildGun();

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  // ---------- setup ----------

  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x4a6a8a, 0x120810, 0.55));
    const sun = new THREE.DirectionalLight(0xdfe8ff, 0.7);
    sun.position.set(0.4, 1, 0.3);
    this.scene.add(sun);
    this.coreLight = new THREE.PointLight(0xa050ff, 3, 220, 1.4);
    this.scene.add(this.coreLight);
  }

  buildStars() {
    const n = 2600;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = this.rng() * 2 - 1;
      const a = this.rng() * TAU;
      const r = Math.sqrt(1 - u * u) * 900;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = u * 900;
      pos[i * 3 + 2] = Math.sin(a) * r;
      const c = 0.5 + this.rng() * 0.5;
      const tint = this.rng();
      col[i * 3] = c * (tint < 0.2 ? 1 : 0.85);
      col[i * 3 + 1] = c * 0.9;
      col[i * 3 + 2] = c * (tint > 0.8 ? 0.7 : 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 1.6, vertexColors: true, sizeAttenuation: false, fog: false });
    this.scene.add(new THREE.Points(geo, mat));
  }

  buildRing() {
    // the ring (and its wreckage) is scaled to the sector's combat area
    this.ringGroup = new THREE.Group();
    this.scene.add(this.ringGroup);
    this.ringScale = -1;
    // the ring itself: a dim red warning loop
    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(RING_BASE, 0.9, 8, 240),
      new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.35 })
    );
    torus.rotation.x = Math.PI / 2;
    this.ringGroup.add(torus);

    // wreckage along the ring (decoration; not solid)
    const n = 760;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.15 });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = this.rng() * TAU;
      const r = RING_BASE + (this.rng() - 0.5) * 110;
      d.position.set(Math.cos(a) * r, (this.rng() - 0.5) * 70, Math.sin(a) * r);
      d.rotation.set(this.rng() * 6, this.rng() * 6, this.rng() * 6);
      const s = 0.6 + Math.pow(this.rng(), 3) * 7;
      d.scale.set(s * (0.6 + this.rng()), s * (0.4 + this.rng() * 0.6), s);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      const g = 0.18 + this.rng() * 0.22;
      c.setRGB(g, g * 0.95, g * 0.9);
      mesh.setColorAt(i, c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.ringGroup.add(mesh);
  }

  buildCore() {
    // the core at the centre of the ring
    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(7, 2),
      new THREE.MeshStandardMaterial({ color: 0x2a1040, emissive: 0x8a3cff, emissiveIntensity: 1.3, roughness: 0.4, flatShading: true })
    );
    this.scene.add(this.core);
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(11, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x9a5cff, transparent: true, opacity: 0.08, depthWrite: false })
    );
    this.coreHalo = halo;
    this.scene.add(halo);
  }

  buildBullets() {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 2.6);
    this.pb = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), 400);
    this.eb = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), 700);
    for (const m of [this.pb, this.eb]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
  }

  buildPicks() {
    this.picks = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.9, 0),
      new THREE.MeshStandardMaterial({ color: 0xffc24a, emissive: 0xff9a1a, emissiveIntensity: 1.2, roughness: 0.3 }),
      400
    );
    this.picks.count = 0;
    this.picks.frustumCulled = false;
    this.scene.add(this.picks);
  }

  buildParticles() {
    this.N = 900;
    this.pv = {
      p: new Float32Array(this.N * 3),
      v: new Float32Array(this.N * 3),
      life: new Float32Array(this.N),
      max: new Float32Array(this.N),
      size: new Float32Array(this.N),
      col: new Float32Array(this.N * 3),
    };
    this.pcursor = 0;
    this.parts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.4, 0.4, 0.4),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      this.N
    );
    this.parts.frustumCulled = false;
    this.parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.parts);
    this.partColor = new THREE.Color();
  }

  buildGun() {
    this.gun = new THREE.Group();
    this.gun.position.set(0.3, -0.28, -0.55);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.16, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x2b3140, roughness: 0.5, metalness: 0.6 })
    );
    this.gun.add(body);
    this.barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.04, 0.38, 10),
      new THREE.MeshStandardMaterial({ color: 0x1a1e28, roughness: 0.4, metalness: 0.8 })
    );
    this.barrel.rotation.x = Math.PI / 2;
    this.barrel.position.z = -0.46;
    this.gun.add(this.barrel);
    this.tipMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: WEAPON_COLOR[0], emissiveIntensity: 2 });
    this.tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), this.tipMat);
    this.tip.position.z = -0.66;
    this.gun.add(this.tip);
    this.muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.9, depthWrite: false })
    );
    this.muzzle.position.z = -0.7;
    this.muzzle.visible = false;
    this.gun.add(this.muzzle);
    this.camera.add(this.gun);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------- per-event effects ----------

  spark(x, y, z, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const j = this.pcursor;
      this.pcursor = (this.pcursor + 1) % this.N;
      const u = this.rng() * 2 - 1;
      const a = this.rng() * TAU;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + this.rng() * 0.8);
      const pv = this.pv;
      pv.p[j * 3] = x;
      pv.p[j * 3 + 1] = y;
      pv.p[j * 3 + 2] = z;
      pv.v[j * 3] = Math.cos(a) * s * sp;
      pv.v[j * 3 + 1] = u * sp;
      pv.v[j * 3 + 2] = Math.sin(a) * s * sp;
      pv.max[j] = pv.life[j] = 0.35 + this.rng() * 0.35;
      pv.size[j] = 0.5 + this.rng() * 0.6;
      this.partColor.setHex(color);
      pv.col[j * 3] = this.partColor.r;
      pv.col[j * 3 + 1] = this.partColor.g;
      pv.col[j * 3 + 2] = this.partColor.b;
    }
  }

  boom(size, x, y, z) {
    this.spark(x, y, z, 0xffb347, 26, 38 + size * 2);
    this.spark(x, y, z, 0xffffff, 10, 18);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffcc88, wireframe: true, transparent: true, opacity: 0.9, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.shocks.push({ mesh, age: 0, life: 0.45, size: Math.max(2, size * 1.6) });
  }

  shot(w) {
    this.kick = 1;
    this.flash = 1;
    this.tipMat.emissive.setHex(WEAPON_COLOR[w]);
    this.muzzle.material.color.setHex(WEAPON_COLOR[w]);
  }

  // ---------- frame ----------

  sync(g, dt, boostOn) {
    this.t += dt;
    const scale = SECTOR_RADIUS[g.sector] / RING_BASE;
    if (scale !== this.ringScale) {
      this.ringScale = scale;
      this.ringGroup.scale.setScalar(scale);
      this.scene.fog.density = 0.0028 * (RING_BASE / SECTOR_RADIUS[g.sector]) ** 0.5;
    }
    this.shake = Math.max(0, this.shake - dt * 2);
    this.shake = Math.max(this.shake, g.shake);

    this.updateCamera(g, boostOn, dt);
    this.updateEnts(g);
    this.updateBullets(g);
    this.updatePicks(g);
    this.updateParticles(dt);
    this.updateShocks(dt);
    this.updateGun(g, dt);

    this.core.rotation.y += dt * 0.15;
    this.core.rotation.x += dt * 0.07;
    const pulse = 1 + 0.04 * Math.sin(this.t * 2.2);
    this.core.scale.setScalar(pulse);
    this.coreHalo.scale.setScalar(pulse * 1.05);
    this.coreLight.intensity = 2.6 + 0.6 * Math.sin(this.t * 2.2);
    this.coreLight.position.set(0, 0, 0);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(g, boostOn, dt) {
    const a = aimOf(g.yaw, g.pitch);
    const u = upOf(g.yaw, g.pitch);
    // roll the camera's up around the view axis
    const c = Math.cos(g.roll);
    const s = Math.sin(g.roll);
    const cx = a.y * u.z - a.z * u.y;
    const cy = a.z * u.x - a.x * u.z;
    const cz = a.x * u.y - a.y * u.x;
    this.camera.up.set(u.x * c + cx * s, u.y * c + cy * s, u.z * c + cz * s);

    const k = this.shake * 0.55;
    const sx = (Math.random() * 2 - 1) * k;
    const sy = (Math.random() * 2 - 1) * k;
    const sz = (Math.random() * 2 - 1) * k;
    this.camera.position.set(g.px + sx, g.py + sy, g.pz + sz);
    this.camera.lookAt(g.px + sx + a.x * 50, g.py + sy + a.y * 50, g.pz + sz + a.z * 50);

    const target = boostOn ? 10 : 0;
    this.fovBoost += (target - this.fovBoost) * Math.min(1, dt * 8);
    this.camera.fov = 72 + this.fovBoost;
    this.camera.updateProjectionMatrix();
  }

  updateEnts(g) {
    const seen = new Set();
    for (const e of g.ents) {
      if (e.hp <= 0) continue;
      seen.add(e.id);
      let rec = this.entMeshes.get(e.id);
      if (!rec) {
        rec = this.makeEnt(e.kind);
        rec.born = this.t;
        this.entMeshes.set(e.id, rec);
        this.scene.add(rec.group);
      }
      const grp = rec.group;
      grp.position.set(e.px, e.py, e.pz);
      const a = aimOf(e.yaw, e.pitch);
      grp.lookAt(e.px + a.x, e.py + a.y, e.pz + a.z);
      const born = Math.min(1, (this.t - rec.born) / 0.35);
      const grow = 1 - Math.pow(1 - born, 3);
      grp.scale.setScalar(Math.max(0.01, grow));
      rec.mat.emissiveIntensity = 0.7 + 2.6 * e.flash;
      rec.mat.color.copy(rec.base).lerp(rec.flashCol, e.flash * 0.6);
      if (rec.ring) rec.ring.rotation.z += 0.02;
    }
    for (const [id, rec] of this.entMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(rec.group);
        rec.mat.dispose();
        this.entMeshes.delete(id);
      }
    }
  }

  makeEnt(kind) {
    const E = ENEMIES[kind];
    const col = new THREE.Color(E.col[0], E.col[1], E.col[2]);
    const base = col.clone().multiplyScalar(0.12);
    const mat = new THREE.MeshStandardMaterial({
      color: base.getHex(),
      emissive: col,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.25,
      flatShading: true,
    });
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this.geoCache[kind], mat);
    group.add(mesh);
    const wire = new THREE.LineSegments(
      new THREE.WireframeGeometry(this.geoCache[kind]),
      new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55 })
    );
    group.add(wire);
    let ring = null;
    if (kind >= 5) {
      ring = new THREE.Mesh(
        new THREE.TorusGeometry(E.r * 1.35, 0.18, 6, 48),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7 })
      );
      ring.rotation.x = Math.PI / 2.4;
      group.add(ring);
    }
    return { group, mat, base, flashCol: new THREE.Color(0xffffff), ring };
  }

  updateBullets(g) {
    const d = this.dummy;
    let np = 0;
    let ne = 0;
    for (const b of g.bulls) {
      const pool = b.from === 0 ? this.pb : this.eb;
      const idx = b.from === 0 ? np++ : ne++;
      if (idx >= pool.instanceMatrix.count) continue;
      d.position.set(b.px, b.py, b.pz);
      d.lookAt(b.px + b.vx, b.py + b.vy, b.pz + b.vz);
      const sc = b.aoe > 0 ? 2.2 : 1;
      d.scale.set(sc, sc, sc);
      d.updateMatrix();
      pool.setMatrixAt(idx, d.matrix);
      if (b.from === 0) {
        pool.setColorAt(idx, this.partColor.setHex(WEAPON_COLOR[b.kind] ?? 0xffffff));
      } else {
        const c = ENEMIES[b.kind]?.col ?? [1, 0.4, 0.3];
        pool.setColorAt(idx, this.partColor.setRGB(c[0], c[1], c[2]));
      }
    }
    this.pb.count = np;
    this.eb.count = ne;
    this.pb.instanceMatrix.needsUpdate = true;
    this.eb.instanceMatrix.needsUpdate = true;
    if (this.pb.instanceColor) this.pb.instanceColor.needsUpdate = true;
    if (this.eb.instanceColor) this.eb.instanceColor.needsUpdate = true;
  }

  updatePicks(g) {
    const d = this.dummy;
    const n = Math.min(g.picks.length, this.picks.instanceMatrix.count);
    for (let i = 0; i < n; i++) {
      const p = g.picks[i];
      d.position.set(p.px, p.py + Math.sin(this.t * 3 + i) * 0.6, p.pz);
      d.rotation.set(this.t * 1.7 + i, this.t * 2.3, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.picks.setMatrixAt(i, d.matrix);
    }
    this.picks.count = n;
    this.picks.instanceMatrix.needsUpdate = true;
  }

  updateParticles(dt) {
    const d = this.dummy;
    const pv = this.pv;
    const drag = Math.exp(-3 * dt);
    for (let j = 0; j < this.N; j++) {
      if (pv.life[j] > 0) {
        pv.life[j] -= dt;
        pv.p[j * 3] += pv.v[j * 3] * dt;
        pv.p[j * 3 + 1] += pv.v[j * 3 + 1] * dt;
        pv.p[j * 3 + 2] += pv.v[j * 3 + 2] * dt;
        pv.v[j * 3] *= drag;
        pv.v[j * 3 + 1] *= drag;
        pv.v[j * 3 + 2] *= drag;
        const k = Math.max(0, pv.life[j] / pv.max[j]) * pv.size[j];
        d.position.set(pv.p[j * 3], pv.p[j * 3 + 1], pv.p[j * 3 + 2]);
        d.scale.setScalar(Math.max(0.001, k));
      } else {
        d.position.set(0, -9999, 0);
        d.scale.setScalar(0.0001);
      }
      d.updateMatrix();
      this.parts.setMatrixAt(j, d.matrix);
      if (pv.col) this.parts.setColorAt(j, this.partColor.setRGB(pv.col[j * 3], pv.col[j * 3 + 1], pv.col[j * 3 + 2]));
    }
    this.parts.instanceMatrix.needsUpdate = true;
    if (this.parts.instanceColor) this.parts.instanceColor.needsUpdate = true;
  }

  updateShocks(dt) {
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i];
      s.age += dt;
      const k = Math.min(1, s.age / s.life);
      const r = s.size * (0.2 + 0.8 * (1 - Math.pow(1 - k, 2)));
      s.mesh.scale.setScalar(r);
      s.mesh.material.opacity = 0.9 * (1 - k);
      if (k >= 1) {
        this.scene.remove(s.mesh);
        s.mesh.material.dispose();
        this.shocks.splice(i, 1);
      }
    }
  }

  updateGun(g, dt) {
    this.kick *= Math.exp(-dt * 14);
    this.flash = Math.max(0, this.flash - dt * 20);
    this.gun.position.set(0.3, -0.28 - this.kick * 0.03, -0.55 + this.kick * 0.08);
    this.gun.rotation.x = -this.kick * 0.08;
    this.muzzle.visible = this.flash > 0;
    this.muzzle.scale.setScalar(0.6 + this.flash);
    const slug = g.weapon === 1;
    this.barrel.scale.set(slug ? 1.7 : 1, slug ? 1.7 : 1, 1);
    this.tipMat.emissiveIntensity = 1.5 + Math.sin(this.t * 10) * 0.3;
  }

  /** Projects a world point to CSS pixels. Null if it is behind the camera. */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }
}
