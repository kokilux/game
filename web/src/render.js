// WebGL rendering for SHATTERBELT, built on three.js.
//
// Reads the game state (web/src/logic.js) and draws it. It never changes the state.
//
// The look: a black void over a drowned ring of wreckage; the combat area is a
// lit wedge (one face, a half-circle, or the whole ring, depending on the sector)
// bounded by red warning walls; drones are fallen security machines and things
// that grew out of the core signal, with a bone-and-rust hull and glowing warning
// accents; bullets are streaks, and sparks and shock waves mark the hits.

import * as THREE from "three";
import { ARENA_R, ENEMIES, aimOf, arcHalf, upOf } from "./logic.js";

const WEAPON_COLOR = [0x66f0ff, 0xffd166, 0x7dff9a];

// The outline (rim glow) of every drone is a warm colour, so all enemies share one
// readable signal against the cold void. Index = enemy kind.
const WARM_OUTLINE = [
  [1.0, 0.45, 0.25], // 哭声
  [1.0, 0.62, 0.2], // 這い手
  [1.0, 0.75, 0.35], // 狙撃手
  [1.0, 0.4, 0.2], // 重衝
  [1.0, 0.6, 0.4], // 幻影
  [1.0, 0.3, 0.2], // 続啼
  [1.0, 0.5, 0.3], // 双哭声
  [1.0, 0.35, 0.1], // 心核の残滓
  [1.0, 0.8, 0.3], // 哨戒機
  [1.0, 0.7, 0.35], // 群蜂
  [1.0, 0.5, 0.15], // 機雷撒き
  [1.0, 0.85, 0.45], // 閃光
  [1.0, 0.25, 0.05], // 自爆殻
];
const TAU = Math.PI * 2;
const PI = Math.PI;
const WALL_H = 130;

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

// ---------- shared materials ----------

// The hulls are light enough to read against the black void. Each drone also gets
// a rim glow in its own colour (see makeEnt), so its silhouette stays visible.
const HULL = new THREE.MeshStandardMaterial({ color: 0x7c766d, roughness: 0.6, metalness: 0.3, flatShading: true, emissive: 0x1c1a18, emissiveIntensity: 1 });
const BONE = new THREE.MeshStandardMaterial({ color: 0xe2d9c2, roughness: 0.5, metalness: 0.1, flatShading: true, emissive: 0x2a2620, emissiveIntensity: 1 });
const RUST = new THREE.MeshStandardMaterial({ color: 0x8a5234, roughness: 0.7, metalness: 0.25, flatShading: true, emissive: 0x201008, emissiveIntensity: 1 });

/** Outline thickness in world units, at least. It grows with distance, see `outlineWidth`. */
const OUTLINE_W = 0.14;
/** Minimum on-screen outline thickness in CSS pixels, and the largest world width allowed. */
const OUTLINE_MIN_PX = 3;
const OUTLINE_MAX_W = 1.0;
const bsRadius = new Map();

/**
 * Gives every part of a drone a warm outline that follows its shape: a back-facing copy,
 * slightly larger, drawn in a flat warm colour behind the part (the inverted-hull method).
 * The copy is a child of the part, so it moves and animates with it.
 * Returns the outline material so the caller can dispose of it.
 */
export function addOutlines(root, color) {
  const lines = [];
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    side: THREE.BackSide,
  });
  root.traverse((o) => {
    if (!o.isMesh || o.userData.outline || !o.geometry || !o.material) return;
    if (o.material.wireframe) return;
    if (o.material.transparent && o.material.opacity < 0.5) return;
    let r = bsRadius.get(o.geometry);
    if (r === undefined) {
      o.geometry.computeBoundingSphere();
      r = o.geometry.boundingSphere ? o.geometry.boundingSphere.radius : 1;
      bsRadius.set(o.geometry, r);
    }
    const line = new THREE.Mesh(o.geometry, mat);
    line.userData.outline = true;
    line.userData.r = Math.max(r, 0.05);
    // the scale makes the rim a fixed width whatever the part's size
    line.scale.setScalar(1 + OUTLINE_W / line.userData.r);
    o.add(line);
    lines.push(line);
  });
  root.userData.outlines = lines;
  return mat;
}

// ---------- drone designs ----------
// Each design is built in its own local space with forward = +Z (the way a drone faces).
// `M` places a mesh; `acc` makes a glowing accent material (tracked for the hit flash).

export function design(kind, G, acc, wire) {
  const col = ENEMIES[kind].col;
  const anims = [];
  const root = new THREE.Group();
  switch (kind) {
    case 0: {
      // 哭声 (keener): a sensor bulb with a flared, glowing mouth that sings; cables trail behind
      const body = M(root, G("ke-body", () => {
        const pts = [
          new THREE.Vector2(0.35, -1.5), new THREE.Vector2(0.8, -0.9), new THREE.Vector2(1.0, 0.0),
          new THREE.Vector2(1.05, 0.8), new THREE.Vector2(1.6, 1.4),
        ];
        const g = new THREE.LatheGeometry(pts, 22);
        g.rotateX(PI / 2);
        return g;
      }), HULL, 0, 0, 0);
      M(root, G("ke-mouth-ring", () => new THREE.TorusGeometry(1.62, 0.13, 8, 28)), BONE, 0, 0, 1.4);
      const throat = M(root, G("ke-throat", () => new THREE.CircleGeometry(1.2, 24)), acc(col, 2.4), 0, 0, 1.42);
      // a broken plate on the flank and a crack across the bulb
      M(root, G("ke-plate", () => new THREE.BoxGeometry(0.1, 0.9, 0.8)), RUST, 1.02, 0.3, 0.1, 0, 0, 0.35);
      M(root, G("ke-crack", () => new THREE.BoxGeometry(0.06, 1.1, 0.06)), acc(col, 1.2), -0.7, 0.2, 0.9, 0.2, 0, 0.6);
      // two weighted cables hang from the back
      const cables = [];
      for (const x of [-0.45, 0.45]) {
        const c = new THREE.Group();
        c.position.set(x, -0.6, -1.3);
        root.add(c);
        M(c, G("ke-cable", () => new THREE.CylinderGeometry(0.035, 0.03, 2.4, 5)), HULL, 0, -1.2, 0);
        M(c, G("ke-weight", () => new THREE.SphereGeometry(0.16, 8, 6)), BONE, 0, -2.45, 0);
        cables.push(c);
      }
      anims.push((t, ph) => {
        const breath = 1 + 0.12 * Math.sin(t * 3.2 + ph);
        throat.scale.setScalar(breath);
        body.scale.set(1, 1, 1 + 0.02 * Math.sin(t * 3.2 + ph));
        cables.forEach((c, i) => (c.rotation.x = Math.sin(t * 2.4 + ph + i * 1.3) * 0.18));
      });
      break;
    }
    case 1: {
      // 這い手 (crawler): a hunched armoured body on six jointed legs, spines along the back, mandibles
      M(root, G("cr-body", () => new THREE.BoxGeometry(1.9, 0.6, 2.6)), HULL, 0, 0, 0);
      M(root, G("cr-hump", () => new THREE.SphereGeometry(1, 12, 8)), BONE, 0, 0.55, -0.2, 0, 0, 0, 0.9, 0.5, 1.3);
      for (let i = 0; i < 4; i++) {
        M(root, G("cr-spine", () => new THREE.ConeGeometry(0.14, 0.7, 5)), RUST, 0, 1.1, -0.9 + i * 0.6, 0, 0, 0);
      }
      M(root, G("cr-head", () => new THREE.BoxGeometry(1.0, 0.5, 0.8)), HULL, 0, 0.05, 1.6);
      for (const x of [-0.3, -0.1, 0.1, 0.3]) {
        M(root, G("cr-eye", () => new THREE.SphereGeometry(0.1, 8, 6)), acc(col, 2.4), x, 0.18, 2.0);
      }
      for (const x of [-0.42, 0.42]) {
        M(root, G("cr-mandible", () => new THREE.ConeGeometry(0.16, 0.9, 5)), BONE, x, -0.15, 2.05, PI / 2, 0, x > 0 ? -0.35 : 0.35);
      }
      const legs = [];
      for (let i = 0; i < 6; i++) {
        const side = i < 3 ? 1 : -1;
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.95, -0.1, (i % 3 - 1) * 0.95);
        root.add(pivot);
        M(pivot, G("cr-leg", () => new THREE.CylinderGeometry(0.09, 0.06, 1.6, 5)), RUST, side * 0.55, -0.4, 0, 0, 0, -side * 0.8);
        M(pivot, G("cr-shin", () => new THREE.CylinderGeometry(0.06, 0.04, 1.4, 5)), HULL, side * 1.2, -1.2, 0, 0, 0, side * 0.5);
        M(pivot, G("cr-foot", () => new THREE.SphereGeometry(0.1, 6, 5)), BONE, side * 1.6, -1.9, 0);
        legs.push({ pivot, side, i });
      }
      anims.push((t, ph) => {
        for (const l of legs) l.pivot.rotation.z = l.side * (0.18 + 0.16 * Math.sin(t * 9 + ph + l.i * 1.05));
      });
      break;
    }
    case 2: {
      // 狙撃手 (sniper): a slim capsule body with a hood, a scope, a long barrel and stabiliser fins
      M(root, G("sn-body", () => new THREE.CapsuleGeometry(0.5, 2.0, 6, 10)), HULL, 0, 0, 0.2, PI / 2, 0, 0);
      M(root, G("sn-hood", () => new THREE.BoxGeometry(0.9, 0.5, 1.2)), BONE, 0, 0.5, -0.6);
      M(root, G("sn-scope", () => new THREE.CylinderGeometry(0.26, 0.26, 1.3, 10)), RUST, 0, 0.7, 0.5, PI / 2, 0, 0);
      const lens = M(root, G("sn-lens", () => new THREE.CircleGeometry(0.24, 12)), acc(col, 2.2), 0, 0.7, 1.16);
      M(root, G("sn-barrel", () => new THREE.CylinderGeometry(0.08, 0.11, 4.4, 8)), RUST, 0, 0.1, 3.6, PI / 2, 0, 0);
      const tip = M(root, G("sn-tip", () => new THREE.SphereGeometry(0.2, 10, 8)), acc(col, 2.6), 0, 0.1, 5.85);
      M(root, G("sn-fin", () => new THREE.BoxGeometry(0.08, 0.9, 1.0)), BONE, 0, 1.0, -1.0);
      for (const x of [-0.95, 0.95]) {
        M(root, G("sn-arm", () => new THREE.BoxGeometry(0.12, 0.12, 1.9)), HULL, x, -0.35, -0.2, 0, 0, x > 0 ? 0.5 : -0.5);
      }
      anims.push((t, ph) => {
        tip.scale.setScalar(0.8 + 0.4 * Math.max(0, Math.sin(t * 2.5 + ph)));
        lens.scale.setScalar(0.9 + 0.15 * Math.sin(t * 4 + ph));
      });
      break;
    }
    case 3: {
      // 重衝 (heavy): an armoured slab on treads, bolted shield, a visor slit and two shoulder cannons
      M(root, G("hv-body", () => new THREE.BoxGeometry(3.0, 2.2, 2.8)), HULL, 0, 0, 0);
      M(root, G("hv-top", () => new THREE.BoxGeometry(3.3, 0.6, 3.1)), BONE, 0, 1.3, 0);
      M(root, G("hv-shield", () => new THREE.BoxGeometry(2.6, 1.3, 0.35)), BONE, 0, 0.15, 1.55);
      M(root, G("hv-rust", () => new THREE.BoxGeometry(1.0, 0.8, 0.05)), RUST, 0.9, -0.3, 1.75);
      M(root, G("hv-visor", () => new THREE.BoxGeometry(2.0, 0.2, 0.08)), acc(col, 2.2), 0, 0.55, 1.75);
      for (const [x, y] of [[-1.1, 0.6], [1.1, 0.6], [-1.1, -0.4], [1.1, -0.4]]) {
        M(root, G("hv-bolt", () => new THREE.SphereGeometry(0.1, 6, 5)), RUST, x, y, 1.78);
      }
      for (const x of [-1.6, 1.6]) M(root, G("hv-cannon", () => new THREE.CylinderGeometry(0.42, 0.5, 2.6, 8)), RUST, x, 0.3, 1.7, PI / 2, 0, 0);
      const vents = [];
      for (const x of [-1.52, 1.52]) vents.push(M(root, G("hv-vent", () => new THREE.BoxGeometry(0.12, 1.2, 1.2)), acc(col, 1.6), x, 0, 0));
      M(root, G("hv-tread", () => new THREE.BoxGeometry(3.4, 0.5, 3.4)), RUST, 0, -1.2, 0);
      for (const z of [-1.2, 0, 1.2]) M(root, G("hv-roller", () => new THREE.CylinderGeometry(0.3, 0.3, 3.5, 8)), HULL, 0, -1.2, z, 0, 0, PI / 2);
      anims.push((t, ph) => {
        vents.forEach((v, i) => (v.scale.y = 0.7 + 0.5 * Math.max(0, Math.sin(t * 3 + ph + i * PI))));
        root.position.y = Math.sin(t * 1.6 + ph) * 0.12;
      });
      break;
    }
    case 4: {
      // 幻影 (mirage): a flickering shard of light inside two rotating shells
      const core = M(root, G("mi-core", () => new THREE.OctahedronGeometry(1.1, 0)), acc(col, 1.8, true), 0, 0, 0);
      const shell = M(root, G("mi-shell", () => new THREE.IcosahedronGeometry(2.0, 1)), wire(col), 0, 0, 0);
      const ring = M(root, G("mi-ring", () => new THREE.TorusGeometry(1.7, 0.05, 6, 32)), acc(col, 1.5, true), 0, 0, 0, PI / 2.4, 0, 0);
      const wisps = [];
      for (let i = 0; i < 3; i++) {
        const p = new THREE.Group();
        root.add(p);
        M(p, G("mi-wisp", () => new THREE.TetrahedronGeometry(0.3, 0)), acc(col, 2.0), 2.6, 0, 0);
        wisps.push(p);
      }
      anims.push((t, ph) => {
        core.material.opacity = 0.45 + 0.35 * Math.sin(t * 13 + ph);
        shell.rotation.y = t * 0.6 + ph;
        shell.rotation.x = t * 0.3;
        ring.rotation.z = -t * 1.1;
        wisps.forEach((p, i) => (p.rotation.y = t * 1.4 + ph + i * TAU / 3));
      });
      break;
    }
    case 5: {
      // 続啼 (mother, boss): a bell-shaped hulk with a lit mouth and children orbiting it
      const bell = M(root, G("ma-bell", () => {
        const pts = [
          new THREE.Vector2(0.4, -4), new THREE.Vector2(1.6, -3), new THREE.Vector2(2.6, -1),
          new THREE.Vector2(3.2, 1.5), new THREE.Vector2(3.6, 3), new THREE.Vector2(3.0, 4.5),
        ];
        const g = new THREE.LatheGeometry(pts, 20);
        g.rotateX(PI / 2);
        return g;
      }), HULL, 0, 0, 0);
      M(root, G("ma-mouth", () => new THREE.CircleGeometry(3.0, 24)), acc(col, 1.4), 0, 0, 4.55);
      M(root, G("ma-ring1", () => new THREE.TorusGeometry(2.2, 0.12, 6, 24)), BONE, 0, 0, 1.5);
      M(root, G("ma-ring2", () => new THREE.TorusGeometry(2.6, 0.1, 6, 24)), BONE, 0, 0, -1.0);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.4;
        M(root, G("ma-cable", () => new THREE.CylinderGeometry(0.08, 0.05, 4, 5)), RUST, Math.cos(a) * 2.2, -5.2, Math.sin(a) * 1.2);
      }
      const orbit = new THREE.Group();
      root.add(orbit);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        M(orbit, G("ma-child", () => new THREE.SphereGeometry(0.28, 8, 6)), acc(col, 2.0), Math.cos(a) * 4.6, Math.sin(a) * 4.6, 0.5);
      }
      const halo = M(root, G("ma-halo", () => new THREE.TorusGeometry(5.2, 0.1, 6, 48)), acc(col, 1.0), 0, 0, 0, PI / 2, 0, 0);
      const mouth = root.children.find((c) => c.geometry && c.geometry.type === "CircleGeometry");
      anims.push((t, ph) => {
        orbit.rotation.z = t * 0.6 + ph;
        halo.rotation.z = -t * 0.3;
        if (mouth) mouth.scale.setScalar(0.92 + 0.08 * Math.sin(t * 2.2 + ph));
        bell.rotation.y = Math.sin(t * 0.4 + ph) * 0.05;
      });
      break;
    }
    case 6: {
      // 双哭声 (twin, boss): two linked hulls with glowing eye-rings, swaying together
      const pairs = [];
      for (const x of [-2.6, 2.6]) {
        const g = new THREE.Group();
        g.position.x = x;
        root.add(g);
        M(g, G("tw-body", () => new THREE.IcosahedronGeometry(2.2, 1)), HULL, 0, 0, 0);
        M(g, G("tw-ring", () => new THREE.TorusGeometry(1.35, 0.14, 8, 24)), BONE, 0, 0, 1.3);
        const eye = M(g, G("tw-eye", () => new THREE.SphereGeometry(0.6, 12, 10)), acc(col, 2.0), 0, 0, 1.4);
        pairs.push({ g, eye });
      }
      M(root, G("tw-bridge", () => new THREE.BoxGeometry(3.4, 0.5, 0.6)), RUST, 0, 0.6, 0);
      M(root, G("tw-bridge2", () => new THREE.BoxGeometry(2.6, 0.3, 0.4)), BONE, 0, -0.9, 0.3);
      const halo = M(root, G("tw-halo", () => new THREE.TorusGeometry(5.0, 0.14, 6, 48)), acc(col, 1.0), 0, 0, 0);
      anims.push((t, ph) => {
        pairs.forEach((p, i) => {
          p.eye.material.emissiveIntensity = 1.2 + 1.6 * (0.5 + 0.5 * Math.sin(t * 3 + ph + i * PI));
          p.g.rotation.y = Math.sin(t * 0.7 + ph + i * PI) * 0.35;
        });
        halo.rotation.z = t * 0.25;
        halo.rotation.x = Math.PI / 2 + Math.sin(t * 0.5) * 0.2;
      });
      break;
    }
    case 8: {
      // 哨戒機 (sentry): a flat turret on a stand, with a tracking eye and a scanner ring
      M(root, G("se-base", () => new THREE.CylinderGeometry(1.2, 1.5, 0.5, 10)), HULL, 0, -0.9, 0);
      M(root, G("se-disc", () => new THREE.CylinderGeometry(1.7, 1.7, 0.6, 12)), BONE, 0, 0.1, 0, PI / 2, 0, 0);
      const eye = M(root, G("se-eye", () => new THREE.SphereGeometry(0.55, 12, 10)), acc(col, 2.2), 0, 0, 0.75);
      for (const x of [-0.9, 0.9]) M(root, G("se-gun", () => new THREE.CylinderGeometry(0.14, 0.18, 1.8, 6)), RUST, x, 0, 1.0, PI / 2, 0, 0);
      const ring = M(root, G("se-ring", () => new THREE.TorusGeometry(2.3, 0.07, 6, 32)), acc(col, 1.3), 0, 0, 0, PI / 2, 0, 0);
      M(root, G("se-ant", () => new THREE.CylinderGeometry(0.04, 0.04, 1.6, 4)), HULL, 0.8, 1.0, -0.6);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + PI / 2;
        M(root, G("se-leg", () => new THREE.CylinderGeometry(0.07, 0.09, 1.5, 5)), RUST, Math.cos(a) * 0.9, -1.7, Math.sin(a) * 0.9, 0, 0, Math.cos(a) * 0.35);
      }
      M(root, G("se-stripe", () => new THREE.BoxGeometry(2.2, 0.12, 0.05)), acc(col, 1.4), 0, 0.45, 1.42);
      anims.push((t, ph) => {
        ring.rotation.z = t * 1.4 + ph;
        eye.scale.setScalar(0.85 + 0.3 * Math.max(0, Math.sin(t * 3 + ph)));
        root.rotation.y = Math.sin(t * 0.7 + ph) * 0.25;
      });
      break;
    }
    case 9: {
      // 群蜂 (swarm): a small fast body with flapping shard wings and a glowing tail
      M(root, G("sw-body", () => new THREE.ConeGeometry(0.55, 2.2, 6)), HULL, 0, 0, 0.2, PI / 2, 0, 0);
      const wings = [];
      for (const side of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(side * 0.35, 0.1, 0);
        root.add(w);
        M(w, G("sw-wing", () => new THREE.BoxGeometry(1.9, 0.06, 0.9)), BONE, side * 0.95, 0, 0);
        wings.push({ w, side });
      }
      const tail = M(root, G("sw-tail", () => new THREE.SphereGeometry(0.34, 8, 6)), acc(col, 2.6), 0, 0, -1.3);
      anims.push((t, ph) => {
        for (const { w, side } of wings) w.rotation.z = side * (0.25 + 0.7 * Math.abs(Math.sin(t * 16 + ph)));
        tail.scale.setScalar(0.8 + 0.4 * Math.sin(t * 20 + ph));
      });
      break;
    }
    case 10: {
      // 機雷撒き (mine layer): a round hull with six hanging mine pods and blue lamps
      M(root, G("mi-hull", () => new THREE.SphereGeometry(1.25, 14, 10)), HULL, 0, 0, 0);
      M(root, G("mi-belt", () => new THREE.TorusGeometry(1.3, 0.12, 6, 24)), RUST, 0, 0, 0, PI / 2, 0, 0);
      const pods = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        const pod = new THREE.Group();
        pod.position.set(Math.cos(a) * 1.55, 0, Math.sin(a) * 1.55);
        root.add(pod);
        M(pod, G("mi-pod", () => new THREE.SphereGeometry(0.38, 10, 8)), BONE, 0, -0.3, 0);
        M(pod, G("mi-spike", () => new THREE.ConeGeometry(0.1, 0.5, 4)), RUST, 0, -0.9, 0, PI, 0, 0);
        pods.push(pod);
      }
      const lamp = M(root, G("mi-lamp", () => new THREE.SphereGeometry(0.4, 10, 8)), acc(col, 2.0), 0, 0.9, 0);
      anims.push((t, ph) => {
        pods.forEach((p, i) => (p.position.y = Math.sin(t * 2 + ph + i) * 0.18));
        lamp.scale.setScalar(0.8 + 0.3 * Math.sin(t * 4 + ph));
        root.rotation.y = t * 0.3;
      });
      break;
    }
    case 11: {
      // 閃光 (lightning): a slim arrow body with bright fins and a charging core at the nose
      M(root, G("lt-body", () => new THREE.ConeGeometry(0.7, 3.4, 6)), HULL, 0, 0, 0, PI / 2, 0, 0);
      for (const side of [-1, 1]) {
        M(root, G("lt-fin", () => new THREE.BoxGeometry(1.6, 0.08, 1.2)), BONE, side * 0.9, 0, -0.6, 0, 0, side * 0.35);
      }
      const core = M(root, G("lt-core", () => new THREE.SphereGeometry(0.5, 12, 10)), acc(col, 2.8), 0, 0, 2.0);
      const rings = [
        M(root, G("lt-ring", () => new THREE.TorusGeometry(1.0, 0.05, 6, 24)), acc(col, 1.6), 0, 0, 1.6, PI / 2, 0, 0),
      ];
      const arcs = [];
      for (const side of [-1, 1]) {
        arcs.push(M(root, G("lt-arc", () => new THREE.BoxGeometry(0.05, 0.05, 1.4)), acc(col, 2.0), side * 1.6, 0.2, -0.3, 0, side * 0.6, side * 0.3));
      }
      anims.push((t, ph) => {
        core.scale.setScalar(0.7 + 0.5 * Math.abs(Math.sin(t * 9 + ph)));
        rings[0].scale.setScalar(1 + 0.4 * Math.sin(t * 6 + ph));
        arcs.forEach((a, i) => (a.visible = Math.sin(t * 23 + ph + i * 2) > -0.2));
      });
      break;
    }
    case 12: {
      // 自爆殻 (kamikaze): a dented shell with a cracked, overheating core and nose spikes
      M(root, G("bo-shell", () => new THREE.DodecahedronGeometry(1.2, 0)), HULL, 0, 0, 0);
      const core = M(root, G("bo-core", () => new THREE.IcosahedronGeometry(0.8, 0)), acc(col, 2.4), 0, 0, 0);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU;
        M(root, G("bo-spike", () => new THREE.ConeGeometry(0.22, 1.1, 5)), RUST, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0.3, PI / 2, 0, a);
      }
      M(root, G("bo-nose", () => new THREE.ConeGeometry(0.45, 1.6, 6)), BONE, 0, 0, 1.6, PI / 2, 0, 0);
      for (let i = 0; i < 3; i++) {
        M(root, G("bo-stripe", () => new THREE.BoxGeometry(0.9, 0.12, 0.05)), acc(col, 1.6), 0, 0.6 - i * 0.6, 1.08, 0, 0, 0.5);
      }
      anims.push((t, ph) => {
        const h = 0.5 + 0.5 * Math.sin(t * 7 + ph);
        core.material.emissiveIntensity = 1.2 + 2.2 * h;
        core.scale.setScalar(0.9 + 0.2 * h);
        root.rotation.z = Math.sin(t * 2 + ph) * 0.15;
      });
      break;
    }
    case 7:
    default: {
      // 心核の残滓 (core, boss): a dark crystal, a wire shell, shards circling it
      const crystal = M(root, G("co-crystal", () => new THREE.OctahedronGeometry(3.0, 0)), acc(col, 0.9, false, 0x1d0a2a), 0, 0, 0);
      const shell = M(root, G("co-shell", () => new THREE.IcosahedronGeometry(4.3, 1)), wire(col), 0, 0, 0);
      const shards = new THREE.Group();
      root.add(shards);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        M(shards, G("co-shard", () => new THREE.TetrahedronGeometry(0.9, 0)), acc(col, 1.6), Math.cos(a) * 6.2, Math.sin(a * 2) * 1.6, Math.sin(a) * 6.2);
      }
      const halos = [
        M(root, G("co-halo", () => new THREE.TorusGeometry(6.0, 0.12, 6, 48)), acc(col, 1.2), 0, 0, 0, PI / 2.2, 0, 0),
        M(root, G("co-halo2", () => new THREE.TorusGeometry(5.2, 0.1, 6, 48)), acc(col, 1.2), 0, 0, 0, 0, PI / 3, 0),
      ];
      anims.push((t, ph) => {
        crystal.rotation.y = t * 0.4 + ph;
        crystal.rotation.x = Math.sin(t * 0.3) * 0.2;
        shell.rotation.y = -t * 0.25;
        shards.rotation.y = t * 0.7 + ph;
        shards.rotation.x = Math.sin(t * 0.5) * 0.3;
        halos[0].rotation.z = t * 0.5;
        halos[1].rotation.y = -t * 0.35;
      });
      break;
    }
  }
  return { root, anim: (t, ph) => anims.forEach((f) => f(t, ph)) };

  function M(parent, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  }
}

// ---------- scene ----------

export class Scene3D {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x03040a, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05060d, 0.0024);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 2000);
    this.scene.add(this.camera); // the viewmodel hangs off the camera

    this.rng = mulberry32(20319);
    this.t = 0;
    this.kick = 0;
    this.flash = 0;
    this.fovBoost = 0;
    this.shake = 0;
    this.areaSector = -1;

    this.entRecs = new Map();
    this.geos = new Map();
    this.shocks = [];
    this.dummy = new THREE.Object3D();

    this.buildLights();
    this.buildStars();
    this.areaGroup = new THREE.Group();
    this.scene.add(this.areaGroup);
    this.buildDebris();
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

  /** The combat wedge for a sector: a lit floor, the red rim, and warning walls on the edges. */
  buildArea(g) {
    const half = arcHalf(g);
    const R = ARENA_R;
    const full = half >= PI - 1e-9;
    for (const c of [...this.areaGroup.children]) {
      this.areaGroup.remove(c);
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }

    // the rim
    const N = full ? 200 : Math.max(40, Math.round(half * 90));
    const rim = [];
    for (let i = 0; i <= N; i++) {
      const phi = -half + (2 * half * i) / N;
      rim.push(new THREE.Vector3(R * Math.sin(phi), 0, R * Math.cos(phi)));
    }
    if (full) rim.pop();
    const rimGeo = new THREE.BufferGeometry().setFromPoints(rim);
    const rimLine = full
      ? new THREE.LineLoop(rimGeo, new THREE.LineBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.75 }))
      : new THREE.Line(rimGeo, new THREE.LineBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.75 }));
    this.areaGroup.add(rimLine);

    // the floor of the wedge: a fan from the centre to the rim
    const fan = [new THREE.Vector3(0, -0.5, 0), ...rim.map((p) => new THREE.Vector3(p.x, -0.5, p.z))];
    const idx = [];
    for (let i = 1; i < fan.length - 1; i++) idx.push(0, i, i + 1);
    const floorGeo = new THREE.BufferGeometry().setFromPoints(fan);
    floorGeo.setIndex(idx);
    this.areaGroup.add(
      new THREE.Mesh(
        floorGeo,
        new THREE.MeshBasicMaterial({ color: 0x8a1a28, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
      )
    );

    // the edge walls of a partial area
    if (!full) {
      for (const sgn of [-1, 1]) {
        const phi = sgn * half;
        const wall = new THREE.Mesh(
          new THREE.PlaneGeometry(R, WALL_H),
          new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
        );
        wall.position.set((R / 2) * Math.sin(phi), 0, (R / 2) * Math.cos(phi));
        wall.rotation.y = phi - PI / 2;
        this.areaGroup.add(wall);
        const edge = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(R * Math.sin(phi), 0, R * Math.cos(phi))]),
          new THREE.LineBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.6 })
        );
        this.areaGroup.add(edge);
      }
    }
    this.areaSector = g.sector;
    this.rebuildDebris(g);
  }

  buildDebris() {
    this.debris = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.15 }),
      760
    );
    this.scene.add(this.debris);
  }

  /** Wreckage lies along the rim of the combat area, and inside the wedge only. */
  rebuildDebris(g) {
    const half = arcHalf(g);
    const full = half >= PI - 1e-9;
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    const rng = mulberry32(900 + g.sector);
    for (let i = 0; i < 760; i++) {
      const a = full ? rng() * TAU : (rng() * 2 - 1) * (half + 0.12);
      const r = ARENA_R * (0.92 + rng() * 0.28);
      d.position.set(Math.sin(a) * r, (rng() - 0.5) * 90, Math.cos(a) * r);
      d.rotation.set(rng() * 6, rng() * 6, rng() * 6);
      const s = 0.6 + Math.pow(rng(), 3) * 7;
      d.scale.set(s * (0.6 + rng()), s * (0.4 + rng() * 0.6), s);
      d.updateMatrix();
      this.debris.setMatrixAt(i, d.matrix);
      const gray = 0.18 + rng() * 0.22;
      c.setRGB(gray, gray * 0.95, gray * 0.9);
      this.debris.setColorAt(i, c);
    }
    this.debris.count = 760;
    this.debris.instanceMatrix.needsUpdate = true;
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  buildCore() {
    // the core at the centre of the ring
    this.core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(7, 2),
      new THREE.MeshStandardMaterial({ color: 0x2a1040, emissive: 0x8a3cff, emissiveIntensity: 1.3, roughness: 0.4, flatShading: true })
    );
    this.scene.add(this.core);
    this.coreHalo = new THREE.Mesh(
      new THREE.SphereGeometry(11, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x9a5cff, transparent: true, opacity: 0.08, depthWrite: false })
    );
    this.scene.add(this.coreHalo);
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

  // ---------- geometry and materials for drones (cached, shared) ----------

  geo(key, make) {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  /** A glowing accent material; `dark` overrides the body colour. */
  accent(col, intensity, transparent = false, dark = 0x120c0c) {
    const m = new THREE.MeshStandardMaterial({
      color: dark,
      emissive: new THREE.Color(col[0], col[1], col[2]),
      emissiveIntensity: intensity,
      roughness: 0.35,
      transparent,
      opacity: transparent ? 0.75 : 1,
      flatShading: true,
    });
    return m;
  }

  wire(col) {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(col[0], col[1], col[2]),
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
  }

  // ---------- per-event effects ----------

  spark(x, y, z, color, count, speed) {
    const pv = this.pv;
    for (let i = 0; i < count; i++) {
      const j = this.pcursor;
      this.pcursor = (this.pcursor + 1) % this.N;
      const u = this.rng() * 2 - 1;
      const a = this.rng() * TAU;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + this.rng() * 0.8);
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
    if (g.sector !== this.areaSector) this.buildArea(g);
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
    this.camera.up.set(u.x, u.y, u.z);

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
      let rec = this.entRecs.get(e.id);
      if (!rec) {
        rec = this.makeEnt(e);
        this.entRecs.set(e.id, rec);
        this.scene.add(rec.group);
      }
      const grp = rec.group;
      grp.position.set(e.px, e.py, e.pz);
      const a = aimOf(e.yaw, e.pitch);
      grp.lookAt(e.px + a.x, e.py + a.y, e.pz + a.z);
      const born = Math.min(1, (this.t - rec.born) / 0.35);
      grp.scale.setScalar(Math.max(0.01, 1 - Math.pow(1 - born, 3)));
      for (const m of rec.accents) m.emissiveIntensity = m.userData.base * (1 + 2.2 * e.flash);
      // keep the rim at least a few pixels thick, however far away the drone is
      const dist = this.camera.position.distanceTo(grp.position);
      const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / window.innerHeight;
      const W = Math.min(OUTLINE_MAX_W, Math.max(OUTLINE_W, OUTLINE_MIN_PX * worldPerPx));
      for (const line of rec.lines) line.scale.setScalar(1 + W / line.userData.r);
      rec.anim(this.t, rec.phase);
    }
    for (const [id, rec] of this.entRecs) {
      if (!seen.has(id)) {
        this.scene.remove(rec.group);
        for (const m of rec.mats) m.dispose();
        this.entRecs.delete(id);
      }
    }
  }

  makeEnt(e) {
    const kind = e.kind;
    const acc = (col, intensity, transparent, dark) => {
      const m = this.accent(col, intensity, transparent, dark);
      m.userData.base = intensity;
      rec.accents.push(m);
      rec.mats.push(m);
      return m;
    };
    const wire = (col) => {
      const m = this.wire(col);
      rec.mats.push(m);
      return m;
    };
    const G = (name, make) => this.geo(`${kind}:${name}`, make);
    const rec = { group: null, accents: [], mats: [], born: this.t, phase: e.id * 1.7, anim: () => {} };
    const built = design(kind, G, acc, wire);
    rec.group = built.root;
    // warm outline following each part's shape
    rec.mats.push(addOutlines(rec.group, WARM_OUTLINE[kind] ?? [1.0, 0.5, 0.2]));
    rec.anim = built.anim;
    rec.lines = rec.group.userData.outlines ?? [];
    return rec;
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
      this.parts.setColorAt(j, this.partColor.setRGB(pv.col[j * 3], pv.col[j * 3 + 1], pv.col[j * 3 + 2]));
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
