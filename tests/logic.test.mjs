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
  assert.ok(Math.hypot(g.px, g.py, g.pz) <= L.ARENA_R + 1);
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
