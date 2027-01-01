// Direction cues for the pilot, so a 360° fight can be read at a glance:
//  - a radar (top view, heading up) with drones, incoming shots and the combat wedge
//  - a compass ring on the radar: ticks where drones are closing in, lit by how near they are
//  - arrows at the screen edge pointing at drones that are off screen
//  - a red wedge on the edge showing where the last hit came from
//  - a warning when the pilot nears the edge of the combat area

import { ENEMIES, arcHalf, arenaR, bearingOf, bearingOfDir, isBoss, rightOf } from "./logic.js";

const RANGE = 150; // world units from the pilot to the radar rim
const MAX_ARROWS = 10;
const EDGE_INSET = 46; // px between an arrow and the screen border

export class Nav {
  constructor(doc, view) {
    this.view = view;
    this.canvas = doc.getElementById("radar");
    this.ctx = this.canvas.getContext("2d");
    this.ctx.setTransform(this.canvas.width / 190, 0, 0, this.canvas.width / 190, 0, 0);

    this.arrowLayer = doc.getElementById("arrows");
    this.arrows = [];
    for (let i = 0; i < MAX_ARROWS; i++) {
      const el = doc.createElement("div");
      el.className = "arrow";
      el.innerHTML = '<i></i><span></span>';
      el.style.display = "none";
      this.arrowLayer.appendChild(el);
      this.arrows.push(el);
    }

    this.hitEl = doc.getElementById("dirHit");
    this.hitWedge = this.hitEl.firstChild;
    this.hitLife = 0;
    this.edgeEl = doc.getElementById("edgeWarn");
    this.edgeArrow = doc.getElementById("edgeArrow");
  }

  /** Shows the red wedge on the screen edge where the hit came from. */
  damageFrom(bearing) {
    this.hitWedge.style.transform = `rotate(${bearing}rad)`;
    this.hitLife = 1;
  }

  update(g, dt) {
    this.drawRadar(g);
    this.updateArrows(g);
    this.updateEdge(g);
    if (this.hitLife > 0) this.hitLife = Math.max(0, this.hitLife - dt * 1.6);
    this.hitEl.style.opacity = String(this.hitLife);
  }

  // ---------- radar ----------

  /** Local coordinates of a world point: right and forward of the pilot's heading. */
  local(g, x, z) {
    const dx = x - g.px;
    const dz = z - g.pz;
    const r = rightOf(g.yaw);
    return {
      right: dx * r.x + dz * r.z,
      fwd: dx * Math.sin(g.yaw) + dz * Math.cos(g.yaw),
    };
  }

  drawRadar(g) {
    const ctx = this.ctx;
    const c = 95;
    const R = 86; // rim radius in CSS px
    const k = R / RANGE;
    ctx.clearRect(0, 0, 190, 190);

    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(5,7,16,0.72)";
    ctx.fill();
    ctx.clip();

    // range rings
    ctx.strokeStyle = "rgba(102,240,255,0.14)";
    ctx.lineWidth = 1;
    for (const r of [50, 100]) {
      ctx.beginPath();
      ctx.arc(c, c, r * k, 0, Math.PI * 2);
      ctx.stroke();
    }

    // the combat area: a wedge from the core, seen from the pilot
    const half = arcHalf(g);
    const full = half >= Math.PI - 1e-9;
    const R3 = arenaR(g);
    const wedge = [];
    if (!full) wedge.push(this.local(g, 0, 0));
    const steps = full ? 72 : 48;
    for (let i = 0; i <= steps; i++) {
      const phi = -half + (2 * half * i) / steps;
      wedge.push(this.local(g, R3 * Math.sin(phi), R3 * Math.cos(phi)));
    }
    const toC = (l) => [c + l.right * k, c - l.fwd * k];
    ctx.beginPath();
    wedge.forEach((l, i) => {
      const [x, y] = toC(l);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,51,68,0.85)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,51,68,0.07)";
    ctx.fill();

    // pickups
    ctx.fillStyle = "#ffc24a";
    for (const p of g.picks.slice(0, 40)) {
      const l = this.local(g, p.px, p.pz);
      const x = c + l.right * k;
      const y = c - l.fwd * k;
      if (Math.hypot(x - c, y - c) < R) ctx.fillRect(x - 1, y - 1, 2, 2);
    }

    // incoming shots
    for (const b of g.bulls.slice(0, 120)) {
      if (b.from === 0) continue;
      const l = this.local(g, b.px, b.pz);
      const x = c + l.right * k;
      const y = c - l.fwd * k;
      if (Math.hypot(x - c, y - c) < R) {
        ctx.fillStyle = "rgba(255,90,90,0.9)";
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
    }

    // drones (clamped to the rim when beyond the range)
    for (const e of g.ents) {
      if (e.hp <= 0) continue;
      const l = this.local(g, e.px, e.pz);
      let x = c + l.right * k;
      let y = c - l.fwd * k;
      let dist = Math.hypot(x - c, y - c);
      const far = dist > R - 4;
      if (far) {
        x = c + ((x - c) / dist) * (R - 4);
        y = c + ((y - c) / dist) * (R - 4);
      }
      const col = ENEMIES[e.kind].col;
      ctx.globalAlpha = far ? 0.5 : 1;
      ctx.fillStyle = `rgb(${col[0] * 255 | 0},${col[1] * 255 | 0},${col[2] * 255 | 0})`;
      const r = isBoss(e.kind) ? 5 : 3;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // approach ticks: a drone that is closing in gets a tick on the rim at its bearing
    for (const e of g.ents) {
      if (e.hp <= 0) continue;
      const rx = e.px - g.px;
      const rz = e.pz - g.pz;
      const ry = e.py - g.py;
      const vx = e.vx - g.vx;
      const vy = e.vy - g.vy;
      const vz = e.vz - g.vz;
      const d = Math.hypot(rx, ry, rz);
      if (d > 320 || d < 1e-6) continue;
      if (rx * vx + ry * vy + rz * vz >= 0) continue; // moving away
      const b = Math.atan2(this.local(g, e.px, e.pz).right, this.local(g, e.px, e.pz).fwd);
      const near = Math.max(0.25, 1 - d / 320);
      const col = ENEMIES[e.kind].col;
      ctx.strokeStyle = `rgba(${col[0] * 255 | 0},${col[1] * 255 | 0},${col[2] * 255 | 0},${near})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c, c, R + 3, -Math.PI / 2 + b - 0.09, -Math.PI / 2 + b + 0.09);
      ctx.stroke();
    }

    // rim and the pilot (heading up)
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(102,240,255,0.5)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(c, c - 7);
    ctx.lineTo(c - 5, c + 5);
    ctx.lineTo(c + 5, c + 5);
    ctx.closePath();
    ctx.fillStyle = "#66f0ff";
    ctx.fill();
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.fillStyle = "rgba(232,238,252,0.85)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("前", c, 8);
    ctx.fillText("後", c, 182);
    ctx.fillText("右", 180, c);
    ctx.fillText("左", 10, c);
  }

  // ---------- off-screen arrows ----------

  updateArrows(g) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const cx = W / 2;
    const cy = H / 2;
    const list = [];
    for (const e of g.ents) {
      if (e.hp <= 0) continue;
      const dist = Math.hypot(e.px - g.px, e.py - g.py, e.pz - g.pz);
      const p = this.view.project(e.px, e.py, e.pz);
      const onScreen = p && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
      if (onScreen) continue;
      list.push({ e, dist, p });
    }
    list.sort((a, b) => a.dist - b.dist);

    for (let i = 0; i < this.arrows.length; i++) {
      const el = this.arrows[i];
      const item = list[i];
      if (!item) {
        el.style.display = "none";
        continue;
      }
      const { e, dist, p } = item;
      // direction on screen: toward the projected point when in front, else by bearing
      let dx;
      let dy;
      if (p && p.x !== undefined && isFinite(p.x)) {
        dx = p.x - cx;
        dy = p.y - cy;
      } else {
        const b = bearingOf(g, e.px, e.py, e.pz);
        dx = Math.sin(b);
        dy = -Math.cos(b);
      }
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const tx = dx !== 0 ? (cx - EDGE_INSET) / Math.abs(dx) : Infinity;
      const ty = dy !== 0 ? (cy - EDGE_INSET) / Math.abs(dy) : Infinity;
      const t = Math.min(tx, ty);
      const x = cx + dx * t;
      const y = cy + dy * t;
      const col = ENEMIES[e.kind].col;
      el.style.display = "block";
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.color = `rgb(${col[0] * 255 | 0},${col[1] * 255 | 0},${col[2] * 255 | 0})`;
      el.firstChild.style.transform = `rotate(${Math.atan2(dx, -dy)}rad)`;
      const elev = e.py - g.py;
      const tag = Math.abs(elev) > 12 ? (elev > 0 ? "↑" : "↓") : "";
      el.lastChild.textContent = `${Math.round(dist)}${tag}`;
    }
  }

  // ---------- edge warning ----------

  updateEdge(g) {
    const R = arenaR(g);
    const half = arcHalf(g);
    const d = Math.hypot(g.px, g.py, g.pz);
    // how far the pilot is from the radius, and from the wedge's side edges
    const rel = Math.atan2(g.px, g.pz);
    const rad = Math.hypot(g.px, g.pz);
    const sideDist = half >= Math.PI - 1e-9 ? Infinity : (half - Math.abs(rel)) * Math.max(rad, 1);
    const nearRim = d > R - 28;
    const nearSide = sideDist < 28;
    if (nearRim || nearSide) {
      this.edgeEl.style.display = "block";
      // point at the nearest edge: back to the core at the rim, the side edge otherwise
      const b = nearRim ? bearingOf(g, 0, 0, 0) : bearingOfDir(g, (rel >= 0 ? 1 : -1) * half);
      this.edgeArrow.style.transform = `rotate(${b}rad)`;
      this.edgeEl.style.opacity = d > R || sideDist < 0 ? "1" : "0.75";
    } else {
      this.edgeEl.style.display = "none";
    }
  }
}
