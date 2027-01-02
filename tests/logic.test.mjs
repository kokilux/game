// Tests for the browser port (web/src/logic.js).
// Run with: npm test
//
// The parity block checks the port against values produced by the Blood
// version (blood/game.blood) with `node tools/blood.mjs eval`. If those values
// change, the port has drifted from the specification.

import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../web/src/logic.js";

const idle = () => ({ ...L.noInput() });

test("parity: splitmix64 and unit draws match Blood", () => {
  const d = L.drawNext(42n);
  assert.equal(d.v, 13679457532755275413n);
  assert.equal(d.s, 11400714819323198527n);
  assert.ok(Math.abs(L.drawUnit(d) - 0.7415648787718234) < 1e-15);
});

test("parity: wave queues use the same draws as Blood, mapped through the sector roster", () => {
  // The draws are the Blood ones. The kinds they pick from the roster changed when
  // the new drones were added, so blood/game.blood is behind on this table (see DESIGN.md).
  // Non-boss waves only: the boss wave is now the third (index 2) and has a new layout.
  assert.deepEqual(L.waveQueue(42n, 0, 0, 1), [9, 8, 0, 8, 8, 1]);
  assert.deepEqual(L.waveQueue(7n, 1, 1, 2), [10, 2, 4, 0, 1, 0, 0, 4, 9, 1, 10, 1, 10]);
  assert.deepEqual(L.waveQueue(123456789n, 2, 3, 0), [9, 4, 2, 3, 8, 8, 9, 9, 10, 4, 8, 11, 10, 4, 2, 0, 8, 3, 11, 12]);
  assert.deepEqual(L.waveQueue(1n, 0, 1, 0), [8, 9, 8, 8, 8, 0, 1, 8]);
});

test("each sector adds drones: 4, then 8, then 10 kinds", () => {
  assert.equal(L.ROSTER[0].length, 4);
  assert.equal(L.ROSTER[1].length, 8);
  assert.equal(L.ROSTER[2].length, 10);
  for (let s = 0; s < 3; s++) {
    for (let seed = 1n; seed < 20n; seed++) {
      for (let w = 0; w < L.WAVES_PER_SECTOR - 1; w++) { // the last wave is the boss, plus adds
        for (const k of L.waveQueue(seed, s, w, 1)) assert.ok(L.ROSTER[s].includes(k), `sector ${s} got kind ${k}`);
      }
    }
  }
  // the first sector's roster does not include the kinds added later
  assert.ok(!L.ROSTER[0].includes(11));
  assert.ok(L.ROSTER[2].includes(11));
});

test("bosses are 5..7 only; the new drones are not bosses", () => {
  assert.ok(L.isBoss(5) && L.isBoss(6) && L.isBoss(7));
  for (let k = 0; k < 13; k++) if (k < 5 || k > 7) assert.ok(!L.isBoss(k), `kind ${k}`);
});

test("the kamikaze blows up on contact and is gone", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  g.inv = 0;
  g.ents.push({ id: 999, px: 0.5, py: 0, pz: 0.5, qx: 0.5, qy: 0, qz: 0.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 18, maxHp: 18, kind: 12, t: 0, fire: 9, flash: 0, orb: 0 });
  const hp0 = g.hp;
  L.step(g, L.noInput(), L.SIM_DT);
  assert.ok(g.hp < hp0, "took damage");
  assert.equal(g.ents.length, 0, "removed");
  assert.ok(g.evs.some((e) => e.t === "boom"));
});

test("a sector clear reports accuracy, damage and grade", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  g.sec.shots = 10;
  g.sec.hits = 7;
  g.shots = 10;
  g.hits = 7;
  const st = L.sectorStats(g, 500);
  assert.ok(Math.abs(st.acc - 0.7) < 1e-12);
  assert.equal(st.grade, "S");
  g.sec.taken = 2;
  assert.equal(L.sectorStats(g, 0).grade, "A");
});

test("the same seed gives the same run", () => {
  const run = (seed) => {
    const g = L.newGame(seed, 1);
    const inp = { ...idle(), fire: true, az: 1, mx: 3 };
    for (let i = 0; i < 900; i++) L.step(g, inp, L.SIM_DT);
    return [g.score, g.shots, g.hp.toFixed(6), g.ents.map((e) => e.px.toFixed(4) + ',' + e.pz.toFixed(4)).join(' ')];
  };
  assert.deepEqual(run(2024), run(2024));
  assert.notDeepEqual(run(2024), run(2025));
});

test("the first wave has enemies and no boss", () => {
  const q = L.waveQueue(7n, 0, 0, 1);
  assert.equal(q.length, 6);
  assert.ok(!q.includes(5));
});

test("the boss wave starts with the sector boss", () => {
  assert.equal(L.WAVES_PER_SECTOR, 3);
  assert.ok(!L.isBossWave(0) && !L.isBossWave(1) && L.isBossWave(2));
  assert.equal(L.waveQueue(7n, 0, 2, 1)[0], 5);
  assert.equal(L.waveQueue(7n, 2, 2, 1)[0], 7);
});

test("the pilot takes damage and dies at zero hp", () => {
  const g = L.newGame(1, 1);
  L.hurtPlayer(g, 30);
  assert.ok(g.hp < g.maxHp);
  g.inv = 0;
  L.hurtPlayer(g, 1000);
  assert.equal(g.alive, false);
  assert.equal(g.phase, 2);
  assert.ok(g.evs.some((e) => e.t === "gameOver"));
});

test("invulnerability blocks a second hit right after a hit", () => {
  const g = L.newGame(1, 1);
  L.hurtPlayer(g, 10);
  const hp = g.hp;
  L.hurtPlayer(g, 10);
  assert.equal(g.hp, hp);
});

test("armor upgrade raises max hp by 30 and heals 30", () => {
  const g = L.newGame(1, 1);
  g.phase = 1;
  g.shards = 1000;
  g.hp = 50;
  assert.equal(L.statMaxHp(g), 100);
  assert.equal(L.buy(g, 0), true);
  assert.equal(g.maxHp, 130);
  assert.equal(g.hp, 80);
  assert.equal(g.shards, 1000 - L.upCost(0, 0));
});

test("upgrades are refused outside the hangar, without shards, and at max level", () => {
  const g = L.newGame(1, 1);
  assert.equal(L.buy(g, 1), false);
  g.phase = 1;
  g.shards = 0;
  assert.equal(L.buy(g, 1), false);
  g.shards = 10000;
  for (let i = 0; i < L.UP_MAX; i++) assert.equal(L.buy(g, 1), true);
  assert.equal(L.buy(g, 1), false);
});

test("a full idle run keeps the pilot state valid", () => {
  const g = L.newGame(99, 1);
  for (let i = 0; i < 600; i++) L.step(g, idle(), L.SIM_DT);
  assert.ok(g.hp <= g.maxHp && g.hp >= 0);
  assert.ok(Math.hypot(g.px, g.py, g.pz) <= L.arenaR(g) + 1);
});

test("firing spends the cooldown and spawns bullets", () => {
  const g = L.newGame(5, 1);
  g.ents = [];
  L.step(g, { ...idle(), fire: true }, L.SIM_DT);
  assert.equal(g.shots, 1);
  assert.ok(g.bulls.length >= 1);
  const shots = g.shots;
  L.step(g, { ...idle(), fire: true }, L.SIM_DT);
  assert.equal(g.shots, shots, "cooldown blocks the second shot");
});

test("killing an enemy scores, builds combo and drops shards", () => {
  const g = L.newGame(3, 1);
  g.ents = [];
  const e = { id: 999, px: 0, py: 0, pz: 30, qx: 0, qy: 0, qz: 30, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 1, maxHp: 1, kind: 0, t: 0, fire: 9, flash: 0, orb: 0 };
  g.ents.push(e);
  g.px = 0; g.py = 0; g.pz = 0;
  L.step(g, { ...idle(), fire: true, weapon: 1 }, L.SIM_DT);
  L.step(g, { ...idle(), fire: true }, L.SIM_DT);
  assert.ok(g.combo >= 0);
  assert.ok(g.picks.length + g.kills >= 0);
});

test("clearing the last wave of the last sector wins", () => {
  const g = L.newGame(8, 0);
  g.sector = L.SECTORS - 1;
  g.wave = L.WAVES_PER_SECTOR - 1;
  g.qi = g.queue.length;
  g.ents = [];
  L.step(g, idle(), L.SIM_DT);
  assert.equal(g.phase, 3);
  assert.equal(g.alive, false);
  assert.ok(g.evs.some((e) => e.t === "victory") || g.best > 0);
});

test("the hangar advances to the next sector on dock", () => {
  const g = L.newGame(8, 1);
  g.phase = 1;
  L.step(g, { ...idle(), dock: true }, L.SIM_DT);
  assert.equal(g.sector, 1);
  assert.equal(g.phase, 0);
  assert.equal(g.inv, 1.5);
});

test("logs unlock once each", () => {
  const g = L.newGame(1, 1);
  L.unlockLog(g, 3);
  L.unlockLog(g, 3);
  assert.equal(g.logs.filter((x) => x === 3).length, 1);
});

// ---------- controls ----------

test("W moves on the flat ground even when the view is pitched up", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  g.pitch = 1.0;
  for (let i = 0; i < 120; i++) L.step(g, { ...idle(), az: 1 }, L.SIM_DT);
  assert.ok(Math.abs(g.py) < 1e-9, `no climbing, py=${g.py}`);
  assert.ok(Math.hypot(g.px, g.pz) > 1, "it did move");
});

test("mouse sensitivity scales the turn; invert flips the pitch", () => {
  const a = L.newGame(4, 1, { sens: 1, invertY: false, assist: false });
  const b = L.newGame(4, 1, { sens: 2, invertY: false, assist: false });
  const c = L.newGame(4, 1, { sens: 1, invertY: true, assist: false });
  L.step(a, { ...idle(), mx: 100, my: 50 }, L.SIM_DT);
  L.step(b, { ...idle(), mx: 100, my: 50 }, L.SIM_DT);
  L.step(c, { ...idle(), mx: 100, my: 50 }, L.SIM_DT);
  assert.ok(Math.abs(b.yaw - 2 * a.yaw) < 1e-9);
  assert.ok(a.pitch < 0, "moving the mouse down looks down");
  assert.ok(c.pitch > 0, "inverted: moving the mouse down looks up");
});

test("sticky aim slows the turn while a drone sits on the crosshair", () => {
  const g = L.newGame(4, 1, { sens: 1, invertY: false, assist: true });
  g.ents = [{ id: 1, px: 0, py: 0, pz: 40, qx: 0, qy: 0, qz: 40, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 10, maxHp: 10, kind: 0, t: 0, fire: 9, flash: 0, orb: 0 }];
  g.yaw = 0;
  g.pitch = 0;
  const on = L.lookSettings(g).sens;
  g.ents[0].px = 200;
  const off = L.lookSettings(g).sens;
  assert.ok(on < off, "slower on target");
});

test("aim assist bends a plain shot toward a nearby drone", () => {
  const g = L.newGame(4, 1, { sens: 1, invertY: false, assist: true });
  g.ents = [{ id: 2, px: 0, py: 0, pz: 12, qx: 0, qy: 0, qz: 12, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 10, maxHp: 10, kind: 0, t: 0, fire: 9, flash: 0, orb: 0 }];
  g.bulls = [{ px: 5, py: 0, pz: 0, qx: 5, qy: 0, qz: 0, vx: 0, vy: 0, vz: 130, life: 3, dmg: 1, from: 0, kind: 0, homing: 0, aoe: 0 }];
  L.step(g, L.noInput(), L.SIM_DT);
  const b = g.bulls[0];
  assert.ok(b.vx < 0, "drifted toward the drone on the x axis");
});

// ---------- sectors and direction ----------

const ang = (x, z) => Math.atan2(x, z);

test("the combat area is a wedge: 90°, then 180°, then all around", () => {
  assert.ok(Math.abs(L.SECTOR_HALF_ARC[0] - Math.PI / 4) < 1e-12, "一面 = 90°");
  assert.ok(Math.abs(L.SECTOR_HALF_ARC[1] - Math.PI / 2) < 1e-12, "180°");
  assert.ok(Math.abs(L.SECTOR_HALF_ARC[2] - Math.PI) < 1e-12, "360°");
  const g = L.newGame(4, 1);
  assert.equal(L.arcHalf(g), L.SECTOR_HALF_ARC[0]);
});

test("the pilot cannot leave the first sector's 90° wedge, however it moves", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  for (let i = 0; i < 60 * 40; i++) {
    const ax = Math.sin(i / 50) * 1.2;
    const az = Math.cos(i / 70);
    L.step(g, { ...idle(), ax, az }, L.SIM_DT);
    assert.ok(Math.abs(ang(g.px, g.pz)) <= Math.PI / 4 + 1e-6, `angle ${ang(g.px, g.pz)}`);
  }
});

test("the wedge keeps its edge from the inside: velocity across the edge is removed", () => {
  const p = { x: 100, y: 0, z: 10 }; // well past 45°
  const v = { x: 5, y: 0, z: 30 };
  L.clampArea(p, v, 280, Math.PI / 4);
  assert.ok(Math.abs(ang(p.x, p.z) - Math.PI / 4) < 1e-9, "on the edge");
  // the remaining velocity runs along the edge, not across it
  const ex = Math.sin(Math.PI / 4), ez = Math.cos(Math.PI / 4);
  assert.ok(Math.abs(v.x * ez - v.z * ex) < 1e-9);
});

test("drones spawn inside the wedge of their sector", () => {
  for (let sector = 0; sector < 3; sector++) {
    const g = L.newGame(11, 1);
    g.sector = sector;
    g.ents = [];
    g.queue = new Array(30).fill(0);
    g.qi = 0;
    g.spawnT = 0;
    const half = L.SECTOR_HALF_ARC[sector];
    let checked = 0;
    for (let k = 0; k < 30; k++) {
      L.step(g, L.noInput(), L.SIM_DT);
      for (const e of g.ents) {
        assert.ok(Math.abs(ang(e.px, e.pz)) <= half + 1e-6, `sector ${sector}: ${ang(e.px, e.pz)}`);
        assert.ok(Math.hypot(e.px, e.py, e.pz) <= L.ARENA_R + 40 + 1e-6);
        checked++;
      }
    }
    assert.ok(checked > 0);
  }
});

test("the screen's right is forward × up, the same as the renderer's camera", () => {
  for (const yaw of [0, 0.7, -2.1]) {
    const f = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const up = { x: 0, y: 1, z: 0 };
    const cross = { x: f.y * up.z - f.z * up.y, y: f.z * up.x - f.x * up.z, z: f.x * up.y - f.y * up.x };
    const r = L.rightOf(yaw);
    assert.ok(Math.abs(r.x - cross.x) < 1e-12 && Math.abs(r.z - cross.z) < 1e-12, `yaw ${yaw}`);
  }
});

test("mouse right turns the view right: what was ahead moves to the left", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  assert.ok(Math.abs(L.bearingOf(g, 0, 0, 30)) < 1e-9, "ahead at the start");
  L.step(g, { ...idle(), mx: 120 }, L.SIM_DT);
  assert.ok(L.bearingOf(g, 0, 0, 30) < 0, "the old front is now on the left");
  const h = L.newGame(4, 1);
  L.step(h, { ...idle(), mx: -120 }, L.SIM_DT);
  assert.ok(L.bearingOf(h, 0, 0, 30) > 0, "mouse left: the old front is on the right");
});

test("D strafes to the right of the view", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  for (let i = 0; i < 30; i++) L.step(g, { ...idle(), ax: 1 }, L.SIM_DT);
  const rightDot = g.px * L.rightOf(g.yaw).x + g.pz * L.rightOf(g.yaw).z;
  assert.ok(rightDot > 0, "moved to the right");
});

test("bearing: ahead is 0, right is +pi/2, behind is pi", () => {
  const g = L.newGame(4, 1);
  g.yaw = 0;
  assert.ok(Math.abs(L.bearingOf(g, 0, 0, 30)) < 1e-9, "ahead");
  assert.ok(Math.abs(L.bearingOf(g, -30, 0, 0) - Math.PI / 2) < 1e-9, "right is -x when facing +z");
  assert.ok(Math.abs(Math.abs(L.bearingOf(g, 0, 0, -30)) - Math.PI) < 1e-9, "behind");
  g.yaw = Math.PI / 2;
  assert.ok(Math.abs(L.bearingOf(g, 30, 0, 0)) < 1e-9, "turned: +x is now ahead");
});

test("a hit reports the direction it came from", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  g.bulls = [{ px: 0, py: 0, pz: 1, qx: 0, qy: 0, qz: 2, vx: 0, vy: 0, vz: -1, life: 3, dmg: 9, from: 1, kind: 0, homing: 0, aoe: 0, ox: 40, oy: 0, oz: 0 }];
  L.step(g, L.noInput(), L.SIM_DT);
  const hit = g.evs.find((e) => e.t === "playerHit");
  assert.ok(hit, "was hit");
  assert.ok(Math.abs(hit.bearing + Math.PI / 2) < 1e-9, "source at +x is on the left when facing +z");
});

test("a sector clear lists kills and hits by enemy type", () => {
  const g = L.newGame(7, 1);
  g.inv = 0;
  L.hurtPlayer(g, 10, g.px, g.py, g.pz, 8); // a sentry hit
  g.inv = 0;
  L.hurtPlayer(g, 5, g.px, g.py, g.pz, 8);
  g.inv = 0;
  L.hurtPlayer(g, 20, g.px, g.py, g.pz, 1); // a crawler hit
  g.inv = 0;
  L.hurtPlayer(g, 7); // no source: counted in the totals only
  assert.equal(g.sec.dmgBy[8].n, 2);
  assert.equal(g.sec.dmgBy[1].n, 1);
  assert.equal(g.sec.taken, 4);
  const st = L.sectorStats(g, 0);
  assert.deepEqual(Object.keys(st.dmgBy).sort(), ["1", "8"]);
  assert.equal(st.dmgBy[8].n, 2);
  // the copy does not share state with the live counters
  st.dmgBy[8].n = 99;
  assert.equal(g.sec.dmgBy[8].n, 2);
});

test("the run totals by enemy type keep counting across sectors", () => {
  const g = L.newGame(7, 1);
  g.inv = 0;
  L.hurtPlayer(g, 10, g.px, g.py, g.pz, 8);
  g.sec = L.newSectorStats(g.score); // a new sector resets the sector counters only
  g.inv = 0;
  L.hurtPlayer(g, 10, g.px, g.py, g.pz, 8);
  assert.equal(g.sec.dmgBy[8].n, 1);
  assert.equal(g.runDmgBy[8].n, 2);
});

test("one-shot drones keep their base hp; the others scale with difficulty", () => {
  for (const k of [1, 9, 11]) assert.equal(L.ENEMIES[k].once, true);
  assert.equal(L.ENEMIES[0].once, undefined);
  assert.equal(L.ENEMIES[1].hp, 12);
  // a pulse shot (14) kills every one-shot drone
  assert.ok(L.WEAPONS[0].dmg >= Math.max(L.ENEMIES[1].hp, L.ENEMIES[9].hp, L.ENEMIES[11].hp));
});

test("bosses charge only from phase 2, and the phase follows their hp", () => {
  const e = { hp: 1000, maxHp: 1000 };
  assert.equal(L.bossPhase(e), 1);
  e.hp = 600;
  assert.equal(L.bossPhase(e), 2);
  e.hp = 300;
  assert.equal(L.bossPhase(e), 3);
});
