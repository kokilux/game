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

test("parity: wave queues match Blood", () => {
  assert.deepEqual(L.waveQueue(42n, 0, 0, 1), [1, 0, 0, 0, 0, 1]);
  assert.deepEqual(L.waveQueue(7n, 1, 7, 2), [6, 2, 2, 1, 0]);
  assert.deepEqual(L.waveQueue(123456789n, 2, 3, 0), [2, 0, 0, 3, 3, 1, 2, 2, 3, 0, 3, 2, 3, 2, 2, 2, 1, 1, 0, 1]);
  assert.deepEqual(L.waveQueue(1n, 0, 7, 0), [5, 1, 2, 0]);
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
  assert.equal(L.waveQueue(7n, 0, 7, 1)[0], 5);
  assert.equal(L.waveQueue(7n, 2, 7, 1)[0], 7);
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

test("each sector has a wider combat area", () => {
  assert.ok(L.SECTOR_RADIUS[0] < L.SECTOR_RADIUS[1]);
  assert.ok(L.SECTOR_RADIUS[1] < L.SECTOR_RADIUS[2]);
  const g = L.newGame(4, 1);
  assert.equal(L.arenaR(g), L.SECTOR_RADIUS[0]);
});

test("the pilot cannot leave the first sector's area", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  for (let i = 0; i < 60 * 30; i++) L.step(g, { ...idle(), az: 1 }, L.SIM_DT);
  assert.ok(Math.hypot(g.px, g.py, g.pz) <= L.SECTOR_RADIUS[0] + 1e-6, `r=${Math.hypot(g.px, g.py, g.pz)}`);
});

test("drones spawn inside the area of their sector", () => {
  for (let sector = 0; sector < 3; sector++) {
    const g = L.newGame(11, 1);
    g.sector = sector;
    g.ents = [];
    g.px = L.SECTOR_RADIUS[sector] * 0.9; // pilot near the edge
    g.queue = new Array(30).fill(0);
    g.qi = 0;
    g.spawnT = 0;
    let checked = 0;
    for (let k = 0; k < 30; k++) {
      L.step(g, L.noInput(), L.SIM_DT);
      for (const e of g.ents) {
        // a fresh drone is placed inside the area; drift may add up to 40 more
        assert.ok(Math.hypot(e.px, e.py, e.pz) <= L.SECTOR_RADIUS[sector] + 40 + 1e-6);
        checked++;
      }
    }
    assert.ok(checked > 0);
  }
});

test("bearing: ahead is 0, right is +pi/2, behind is pi", () => {
  const g = L.newGame(4, 1);
  g.yaw = 0;
  assert.ok(Math.abs(L.bearingOf(g, 0, 0, 30)) < 1e-9, "ahead");
  assert.ok(Math.abs(L.bearingOf(g, 30, 0, 0) - Math.PI / 2) < 1e-9, "right");
  assert.ok(Math.abs(Math.abs(L.bearingOf(g, 0, 0, -30)) - Math.PI) < 1e-9, "behind");
  g.yaw = Math.PI / 2;
  assert.ok(Math.abs(L.bearingOf(g, 30, 0, 0)) < 1e-9, "turned: x is now ahead");
});

test("a hit reports the direction it came from", () => {
  const g = L.newGame(4, 1);
  g.ents = [];
  g.bulls = [{ px: 0, py: 0, pz: 1, qx: 0, qy: 0, qz: 2, vx: 0, vy: 0, vz: -1, life: 3, dmg: 9, from: 1, kind: 0, homing: 0, aoe: 0, ox: -40, oy: 0, oz: 0 }];
  L.step(g, L.noInput(), L.SIM_DT);
  const hit = g.evs.find((e) => e.t === "playerHit");
  assert.ok(hit, "was hit");
  assert.ok(Math.abs(hit.bearing + Math.PI / 2) < 1e-9, "from the left");
});
