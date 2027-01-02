// SHATTERBELT game logic: a port of blood/game.blood (the specification).
//
// Same rules, same tables, same log text, same random generator (splitmix64),
// so a seed gives the same waves as the Blood version. Differences are listed
// in docs/DESIGN.md ("Blood との差分"). No DOM or WebGL here: this module runs
// in the browser and under `node --test`.
//
// Seeds are BigInt (u64). Everything else is a plain number.

export const PI = Math.PI;
export const TAU = Math.PI * 2;
/**
 * The combat area is a wedge in front of the pilot's starting heading (world +Z),
 * not a disc. Half-angles per sector (宙域):
 *   第1宙域: 90°  (一面 — one face only)
 *   第2宙域: 180° (half circle)
 *   第3宙域: 360° (all around)
 * The radius is the same everywhere.
 */
export const SECTOR_HALF_ARC = [Math.PI / 4, Math.PI / 2, Math.PI];
export const ARENA_R = 280;
export const arenaR = () => ARENA_R;
export const arcHalf = (g) => SECTOR_HALF_ARC[g.sector];
/** Distance of the drift cloud outside the arena: drones may drift this far past the edge. */
const DRIFT = 40;
export const SIM_DT = 1 / 60;

const M64 = (1n << 64n) - 1n;
const U64 = 18446744073709551616;

const clampf = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const clampu = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const lerp = (a, b, t) => a + (b - a) * t;
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
export const angNorm = (a) => {
  while (a > PI) a -= TAU;
  while (a < -PI) a += TAU;
  return a;
};

// ---------- random (splitmix64) ----------

export function drawNext(s) {
  const s1 = (s + 11400714819323198485n) & M64;
  const z1 = ((s1 ^ (s1 >> 30n)) * 13787848793156543929n) & M64;
  const z2 = ((z1 ^ (z1 >> 27n)) * 10723151780598845931n) & M64;
  return { v: z2 ^ (z2 >> 31n), s: s1 };
}
export const drawUnit = (d) => Number(d.v) / U64;
export const drawBelow = (d, n) => Number(d.v % BigInt(n));

/** Next uniform number in [0, 1); advances the game's generator. */
function rnd(g) {
  const d = drawNext(g.rs);
  g.rs = d.s;
  return drawUnit(d);
}
function rndBelow(g, n) {
  const d = drawNext(g.rs);
  g.rs = d.s;
  return drawBelow(d, n);
}

// ---------- tables ----------

export const WEAPONS = [
  { name: "パルス・スピア", dmg: 14, rate: 6.5, speed: 130, pellets: 1, spread: 0.006, homing: 0, aoe: 0 },
  { name: "スラッグ・スピッター", dmg: 9, rate: 1.5, speed: 78, pellets: 6, spread: 0.11, homing: 0, aoe: 0 },
  { name: "ホーミング・バースト", dmg: 34, rate: 1.05, speed: 58, pellets: 1, spread: 0.012, homing: 7, aoe: 6 },
];

// hp, spd, acc, r, score, want (preferred distance), rof (s between shots, 0 = none),
// bspd / bdmg (bullet speed and damage)
export const ENEMIES = [
  { name: "哭声（コクセイ）", col: [1.0, 0.35, 0.3], hp: 26, spd: 9, acc: 15, r: 1.7, score: 100, want: 22, rof: 1.7, bspd: 30, bdmg: 8 },
  { name: "這い手（クロウラー）", col: [1.0, 0.62, 0.2], hp: 12, once: true, spd: 16, acc: 34, r: 1.4, score: 120, want: 0, rof: 0, bspd: 30, bdmg: 12 },
  { name: "狙撃手（スナイパー）", col: [0.45, 0.85, 1.0], hp: 24, spd: 7, acc: 9, r: 1.5, score: 160, want: 55, rof: 2.4, bspd: 50, bdmg: 13 },
  { name: "重衝（ブルド）", col: [0.85, 0.45, 1.0], hp: 100, spd: 4.6, acc: 6, r: 2.6, score: 260, want: 28, rof: 3.0, bspd: 32, bdmg: 9 },
  { name: "幻影（ミラージュ）", col: [0.7, 1.0, 0.6], hp: 18, spd: 12.5, acc: 24, r: 1.4, score: 190, want: 26, rof: 1.3, bspd: 38, bdmg: 6 },
  { name: "続啼（マター）", col: [1.0, 0.25, 0.55], hp: 950, spd: 7, acc: 11, r: 5.5, score: 3000, want: 30, rof: 1.1, bspd: 28, bdmg: 10 },
  { name: "双哭声（ツイン）", col: [1.0, 0.55, 0.9], hp: 1500, spd: 14, acc: 26, r: 4.5, score: 5000, want: 24, rof: 0.9, bspd: 36, bdmg: 9 },
  { name: "心核の残滓（コア）", col: [0.75, 0.3, 1.0], hp: 2400, spd: 8.5, acc: 12, r: 6.5, score: 9000, want: 28, rof: 0.85, bspd: 32, bdmg: 12 },
  { name: "哨戒機（セントリー）", col: [1.0, 0.9, 0.35], hp: 30, spd: 2.5, acc: 4, r: 1.6, score: 140, want: 70, rof: 0.95, bspd: 48, bdmg: 7 },
  { name: "群蜂（スウォーム）", col: [0.35, 1.0, 0.85], hp: 7, once: true, spd: 18, acc: 40, r: 1.0, score: 60, want: 4, rof: 0, bspd: 0, bdmg: 0 },
  { name: "機雷撒き（ミネ）", col: [0.35, 0.5, 1.0], hp: 70, spd: 6, acc: 8, r: 2.0, score: 230, want: 36, rof: 2.0, bspd: 24, bdmg: 7 },
  { name: "閃光（ライトニング）", col: [1.0, 0.98, 0.7], hp: 12, once: true, spd: 14, acc: 26, r: 1.3, score: 210, want: 42, rof: 1.9, bspd: 72, bdmg: 9 },
  { name: "自爆殻（ボム）", col: [1.0, 0.12, 0.02], hp: 18, spd: 15, acc: 30, r: 1.6, score: 150, want: 0, rof: 0, bspd: 0, bdmg: 22 },
];

/** Bosses are the kinds 5..7. Every other kind is a regular drone. */
export const isBoss = (k) => k >= 5 && k <= 7;

/**
 * Which drones appear in each sector (宙域). Each sector adds new kinds, so the
 * enemy mix changes as the pilot goes deeper.
 */
export const ROSTER = [
  [0, 1, 8, 9],
  [0, 1, 2, 4, 8, 9, 10, 12],
  [0, 1, 2, 3, 4, 8, 9, 10, 11, 12],
];

export const UPGRADES = [
  { name: "装甲プレート", desc: "最大HP +30（購入時に +30 回復）", base: 30 },
  { name: "冷却ユニット", desc: "連射速度 +15%", base: 40 },
  { name: "増幅コア", desc: "与ダメージ +15%", base: 50 },
  { name: "磁石コア", desc: "回収半径 +40%", base: 25 },
  { name: "推進スラスタ", desc: "速度 +12% / エネルギー +20", base: 35 },
  { name: "連結コンボ", desc: "コンボ持続 +35%", base: 30 },
  { name: "採掘機", desc: "破片取得 +25%", base: 45 },
  { name: "修復ドローン", desc: "ウェーブ攻略時にHP 20% 修復", base: 60 },
  { name: "偏向盾", desc: "被ダメージ -10%", base: 45 },
  { name: "探知機", desc: "スコア +20%", base: 40 },
];
export const UP_MAX = 3;

export const DIFFICULTIES = [
  { name: "観測（イージー）", hp: 0.8, dmg: 0.7, aggro: 0.85, extra: 0 },
  { name: "回収（ノーマル）", hp: 1.0, dmg: 1.0, aggro: 1.0, extra: 0 },
  { name: "真相（ハード）", hp: 1.35, dmg: 1.45, aggro: 1.2, extra: 1 },
];

export const LOGS = [
  "【回収記録 00】西暦2319年。グランド・リングの崩落から二十年。残骸回収船カスアリの航海士として、私は砕帯に入った。",
  "【回収記録 01】リングの住民は百二十万人だった。崩落の後、生きている者を見た者はいない。",
  "【回収記録 02】崩落の原因は不明のままだ。動力炉の暴走とも、構造疲労とも言われるが、どの記録も途中で途切れている。",
  "【回収記録 03】残骸から漏れる信号を、私たちは「血音」と呼ぶ。深夜の砕帯で、それが聞こえるという者がいる。",
  "【回収記録 04】リングの保安ドローンの群れは「哭声」と呼ばれる。血音に導かれるように、近づく者を狙う。",
  "【回収記録 05】心核はリングの中央にあった。今も沈黙したまま、かすかな灯りをともしている。",
  "【回収記録 06】砕けた破片は心核の欠片だ。触れると、遠い歌のような音が鼓膜に響く。",
  "【回収記録 07】老大尉の日記にはこうある。「砕帯は、沈んだ者たちの記憶を抱いている」",
  "【回収記録 08】砕帯の深層で働いた作業員に、原因不明の衰弱が増えている。血音との関係が疑われている。",
  "【回収記録 09】崩落の三十分前、リングの全照明が七秒間だけ赤に変わった。観測記録にはそう残っている。",
  "【回収記録 10】海野カナタは心核の調査チームにいた。生きているなら、まだ砕帯のどこかにいるはずだ。",
  "【回収記録 11】深層の残骸は、まるで誰かが輪の形に並べたように整然としている。誰が、何のために。",
  "【回収記録 12】血音は聞こえるだけではない。計器を狂わせ、航法を狂わせ、やがて人の判断を狂わせる。",
  "【回収記録 13】私が撃つのは、もうドローンではないのかもしれない。かつてリングを守った警備機だ。そう言い聞かせて引き金を引く。",
  "【回収記録 14】続啼（マター）は母とも呼ばれる。その周囲には、いつも子である哭声が群れている。",
  "【回収記録 15】双哭声（ツイン）は二つの声を重ねて啼く。聞いた者は、誰かが二人で泣いているようだと言う。",
  "【回収記録 16】心核の残滓（コア）は、意思を持っているように見える。そしてそれは、私たちを拒んでいる。",
  "【回収記録 17】もしこの記録が誰かの手に渡るなら。砕帯の底で、照明が再び赤に変わらないことを願いたい。",
  "【回収記録 18】崩落の原因が、ようやく分かった。心核は眠ってなどいなかった。リングの全員の声を聞いていた。",
  "【回収記録 19】ありがとう。砕帯は、あなたの帰還を待っている。",
];

export const WAVES_PER_SECTOR = 3;
export const SECTORS = 3;

// ---------- stats ----------

export const statMaxHp = (g) => 100 + 30 * g.ups[0];
export const statDmg = (g) => 1 + 0.15 * g.ups[2];
export const statRate = (g) => 1 + 0.15 * g.ups[1];
export const statMagnet = (g) => 8 * (1 + 0.4 * g.ups[3]);
export const statSpeed = (g) => 34 * (1 + 0.12 * g.ups[4]);
export const statEnergy = (g) => 100 + 20 * g.ups[4];
export const statCombo = (g) => 3 * (1 + 0.35 * g.ups[5]);
export const statShard = (g) => 1 + 0.25 * g.ups[6];
export const statRepair = (g) => 0.2 * g.ups[7];
export const statArmor = (g) => clampf(1 - 0.1 * g.ups[8], 0.6, 1.0);
export const statScore = (g) => 1 + 0.2 * g.ups[9];
export const upCost = (id, lv) => UPGRADES[id].base * (lv + 1);

const diff = (g) => DIFFICULTIES[g.diff];

/** Pace of the game: eases off when the pilot is nearly dead, pushes when idle. */
export function relief(g) {
  if (g.calm > 20) return 1.12;
  if (g.hp < g.maxHp * 0.3 && g.calm > 4) return 0.78;
  return 1.0;
}

// ---------- vectors ----------

export const aimOf = (yaw, pitch) => {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
};
/** The pilot's right, for a heading. Screen right = forward × up (the same as three.js's camera). */
export const rightOf = (yaw) => ({ x: -Math.cos(yaw), y: 0, z: Math.sin(yaw) });
/** The pilot's up: right × forward. */
export function upOf(yaw, pitch) {
  const f = aimOf(yaw, pitch);
  const r = rightOf(yaw);
  return { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
}

// ---------- construction ----------

/** Player settings. `sens` scales mouse look, `invertY` flips the vertical axis,
 *  `assist` turns on the aim assist (sticky aim near drones, bullets drift toward drones). */
export const DEFAULT_SETTINGS = { sens: 1.0, invertY: false, assist: true };

/** Counters for one sector (宙域). Reset when a sector starts. */
export function newSectorStats(score0) {
  // killsBy: kind -> count; dmgBy: kind -> { n, dmg } for the hits this sector took from that kind
  return { kills: 0, shots: 0, hits: 0, taken: 0, dmg: 0, time: 0, maxCombo: 0, score0, killsBy: {}, dmgBy: {} };
}

/** The summary shown when a sector is cleared. */
export function sectorStats(g, bonus) {
  const s = g.sec;
  const acc = s.shots > 0 ? s.hits / s.shots : 0;
  let grade = "C";
  if (acc >= 0.7 && s.taken === 0) grade = "S";
  else if (acc >= 0.55) grade = "A";
  else if (acc >= 0.35) grade = "B";
  return {
    sector: g.sector,
    kills: s.kills,
    shots: s.shots,
    hits: s.hits,
    acc,
    taken: s.taken,
    dmg: s.dmg,
    time: s.time,
    maxCombo: s.maxCombo,
    score: g.score - s.score0,
    killsBy: { ...s.killsBy },
    dmgBy: Object.fromEntries(Object.entries(s.dmgBy).map(([k, v]) => [k, { ...v }])),
    bonus,
    shards: g.shards,
    grade,
  };
}

export function newGame(seed, difficulty, settings = DEFAULT_SETTINGS) {
  const g = {
    settings: { ...DEFAULT_SETTINGS, ...settings },
    rs: BigInt.asUintN(64, BigInt(seed)),
    seed: BigInt.asUintN(64, BigInt(seed)),
    px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0, roll: 0,
    hp: 100, maxHp: 100, en: 100, maxEn: 100,
    weapon: 0, cool: 0, alive: true, inv: 0, boost: false,
    ents: [], bulls: [], picks: [],
    sector: 0, wave: 0,
    phase: 0, // 0 fight, 1 hangar, 2 dead, 3 victory
    queue: [], qi: 0, spawnT: 0, boss: 0,
    shards: 0, score: 0, combo: 0, comboT: 0, best: 0,
    ups: new Array(10).fill(0),
    logs: [],
    diff: difficulty,
    kills: 0, shots: 0, hits: 0, time: 0,
    taken: 0, dmgTaken: 0, maxCombo: 0,
    runKillsBy: {}, runDmgBy: {}, // the whole run, by enemy type; shown on the end screen
    sec: newSectorStats(0),
    calm: 0, nodmg: true,
    shake: 0, hitstop: 0,
    msg: "砕帯への侵入を開始", msgT: 4,
    evs: [],
    nextId: 1,
  };
  g.maxHp = statMaxHp(g);
  g.hp = g.maxHp;
  g.maxEn = statEnergy(g);
  g.en = g.maxEn;
  unlockLog(g, 0);
  startWave(g);
  return g;
}

export function unlockLog(g, id) {
  if (g.logs.includes(id)) return;
  g.logs.push(id);
  g.evs.push({ t: "log", id });
}

function say(g, s, t) {
  g.msg = s;
  g.msgT = t;
}

// ---------- waves ----------

export const isBossWave = (wave) => wave === WAVES_PER_SECTOR - 1;
/** Boss phase from its hp: 1 (full), 2 (under 66%: charges), 3 (under 33%: faster, denser). */
export const bossPhase = (e) => {
  const f = e.hp / e.maxHp;
  return f > 0.66 ? 1 : f > 0.33 ? 2 : 3;
};
export const bossOf = (sector) => 5 + sector;

/** The spawn queue for one wave. Same output as Blood's wave_queue. */
export function waveQueue(seed, sector, wave, difficulty) {
  const d0 = drawNext(BigInt.asUintN(64, BigInt(seed) + BigInt(sector * 7919 + wave * 104729)));
  let rs = d0.s;
  const out = [];
  const roster = ROSTER[clampu(sector, 0, ROSTER.length - 1)];
  if (isBossWave(wave)) {
    out.push(bossOf(sector));
    const adds = 3 + sector;
    for (let i = 0; i < adds; i++) {
      const dd = drawNext(rs);
      rs = dd.s;
      out.push(roster[drawBelow(dd, roster.length)]);
    }
    return out;
  }
  const n = 6 + wave * 2 + sector * 4 + DIFFICULTIES[difficulty].extra;
  for (let i = 0; i < n; i++) {
    const dd = drawNext(rs);
    rs = dd.s;
    out.push(roster[drawBelow(dd, roster.length)]);
  }
  return out;
}

export function startWave(g) {
  g.queue = waveQueue(g.seed, g.sector, g.wave, g.diff);
  g.qi = 0;
  g.spawnT = 1.2;
  g.phase = 0;
  g.nodmg = true;
  g.boss = 0;
  if (isBossWave(g.wave)) {
    say(g, `警告：大型反応 ${g.sector + 1}-${g.wave + 1}`, 4);
    g.evs.push({ t: "bossSpawn", boss: bossOf(g.sector) });
  } else {
    say(g, `Wave ${g.wave + 1} / ${WAVES_PER_SECTOR}`, 3);
    g.evs.push({ t: "waveStart", sector: g.sector, wave: g.wave });
  }
}

// ---------- bullets ----------

function pushBullet(g, x, y, z, dx, dy, dz, spd, dmg, from, kind, homing, aoe) {
  const l = len3(dx, dy, dz);
  if (l < 1e-6) return;
  const s = spd / l;
  g.bulls.push({
    px: x, py: y, pz: z, qx: x, qy: y, qz: z,
    vx: dx * s, vy: dy * s, vz: dz * s,
    ox: x, oy: y, oz: z,
    life: 3, dmg, from, kind, homing, aoe,
  });
}

function fireWeapon(g, w) {
  const wep = WEAPONS[w];
  const a = aimOf(g.yaw, g.pitch);
  const r = rightOf(g.yaw);
  const u = upOf(g.yaw, g.pitch);
  const dmg = wep.dmg * statDmg(g);
  for (let i = 0; i < wep.pellets; i++) {
    const a1 = (rnd(g) - 0.5) * 2 * wep.spread;
    const a2 = (rnd(g) - 0.5) * 2 * wep.spread;
    const dx = a.x + r.x * a1 + u.x * a2;
    const dy = a.y + r.y * a1 + u.y * a2;
    const dz = a.z + r.z * a1 + u.z * a2;
    pushBullet(g, g.px + a.x * 2, g.py + a.y * 2, g.pz + a.z * 2, dx, dy, dz, wep.speed, dmg, 0, w, wep.homing, wep.aoe);
  }
  g.shots += 1;
  g.sec.shots += 1;
  g.evs.push({ t: "shot", w, x: g.px, y: g.py, z: g.pz });
}

/** Boss attacks. Each shot takes the next pattern in a cycle; the cycle grows with the phase. */
function bossFire(g, e, dx, dy, dz, dmg) {
  const k = e.kind;
  const E = ENEMIES[k];
  const ph = bossPhase(e);
  e.shot = (e.shot ?? 0) + 1;
  const cycle = ph === 1 ? ["ring", "aim"] : ph === 2 ? ["ring", "aim", "burst"] : ["sweep", "burst", "aim", "ring", "sweep"];
  const p = cycle[e.shot % cycle.length];
  const L0 = len3(dx, dy, dz) || 1;
  const ux = dx / L0;
  const uy = dy / L0;
  const uz = dz / L0;
  const homing = k === 7 ? 3 : 0;
  if (p === "ring") {
    if (k === 5) {
      // mother: a ring of hulls
      const n = ph === 3 ? 10 : 12;
      for (let i = 0; i < n; i++) {
        const t = (i * TAU) / n + e.t;
        pushBullet(g, e.px, e.py, e.pz, Math.cos(t), -0.15, Math.sin(t), E.bspd, dmg, 1, 5, 0, 0);
      }
    } else if (k === 6) {
      // twin: four shots drifting around the pilot
      for (let i = 0; i < 4; i++) {
        const t = (i * TAU) / 4 + e.t * 0.7;
        pushBullet(g, e.px, e.py, e.pz, dx + Math.cos(t) * 12, dy, dz + Math.sin(t) * 12, E.bspd, dmg, 1, 6, 0, 0);
      }
    } else {
      // core: a ring of homing shards, bobbing
      for (let i = 0; i < 8; i++) {
        const t = (i * TAU) / 8 + e.t * 0.4;
        pushBullet(g, e.px, e.py, e.pz, Math.cos(t), (rnd(g) - 0.5) * 0.6, Math.sin(t), E.bspd, dmg, 1, 7, 3, 0);
      }
    }
  } else if (p === "aim") {
    // an aimed fan, wider in phase 3
    const wide = ph === 3;
    const angs = k === 5 ? (wide ? [-0.24, -0.12, 0, 0.12, 0.24] : [-0.12, 0, 0.12])
      : k === 6 ? (wide ? [-0.3, -0.15, 0, 0.15, 0.3] : [-0.18, 0, 0.18])
      : [-0.1, 0.1];
    fan(g, e, dx, dy, dz, angs, E.bspd * (k === 5 ? 1.15 : 1), dmg, k, homing || 0);
  } else if (p === "burst") {
    // three aimed shots leaving one after another: staggered along the aim line
    for (let i = 0; i < 3; i++) {
      const o = i * 2.2;
      pushBullet(g, e.px + ux * o, e.py + uy * o, e.pz + uz * o, dx, dy, dz, E.bspd * 1.3, dmg, 1, k, homing, 0);
    }
  } else {
    // sweep: two arms turning and bobbing
    const n = ph === 3 ? 8 : 6;
    for (let a = 0; a < 2; a++) {
      for (let i = 0; i < n; i++) {
        const t = (i * TAU) / n + e.t * 2.2 + a * Math.PI;
        pushBullet(g, e.px, e.py, e.pz, Math.cos(t), Math.sin(e.t * 2 + a) * 0.4, Math.sin(t), E.bspd * 0.9, dmg, 1, k, 0, 0);
      }
    }
  }
}

/** A fan of shots around the aim direction (dx, dy, dz), spread by the angles in `angles` (radians, yaw only). */
function fan(g, e, dx, dy, dz, angles, spd, dmg, kind, homing) {
  for (const a of angles) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pushBullet(g, e.px, e.py, e.pz, dx * ca - dz * sa, dy, dx * sa + dz * ca, spd, dmg, 1, kind, homing, 0);
  }
}

function enemyFire(g, e) {
  const k = e.kind;
  const E = ENEMIES[k];
  const dx = g.px - e.px;
  const dy = g.py - e.py;
  const dz = g.pz - e.pz;
  const aggro = diff(g).aggro * relief(g);
  const dmg = E.bdmg * diff(g).dmg;
  if (isBoss(k)) {
    bossFire(g, e, dx, dy, dz, dmg);
    return;
  }
  if (k === 3) {
    for (let i = 0; i < 5; i++) {
      const t = i / 4 - 0.5;
      const ca = Math.cos(t * 0.5);
      const sa = Math.sin(t * 0.5);
      pushBullet(g, e.px, e.py, e.pz, dx * ca - dz * sa, dy, dx * sa + dz * ca, E.bspd, dmg, 1, 3, 0, 0);
    }
  } else if (k === 10) {
    // mine layer: a slow ring of six, spun a little each time
    for (let i = 0; i < 6; i++) {
      const t = (i * TAU) / 6 + e.t * 0.5;
      pushBullet(g, e.px, e.py, e.pz, Math.cos(t), 0, Math.sin(t), E.bspd, dmg, 1, 10, 0, 0);
    }
  } else if (k === 11) {
    // lightning: three fast rounds in a tight fan
    for (let i = -1; i <= 1; i++) {
      const sa = Math.sin(i * 0.05);
      const ca = Math.cos(i * 0.05);
      pushBullet(g, e.px, e.py, e.pz, dx * ca - dz * sa, dy, dx * sa + dz * ca, E.bspd, dmg, 1, 11, 0, 0);
    }
  } else {
    const err = (1 - 0.85 * aggro) * 0.9;
    const j = (rnd(g) - 0.5) * err;
    const L = len3(dx, dy, dz);
    pushBullet(g, e.px, e.py, e.pz, dx + j * L, dy + j * L * 0.5, dz + j * L, E.bspd, dmg, 1, k, 0, 0);
  }
  g.evs.push({ t: "eshot", x: e.px, y: e.py, z: e.pz, bearing: bearingOf(g, e.px, e.py, e.pz) });
}

// ---------- aim ----------

/** Mouse-look scale for this frame: the setting, slowed while the crosshair sits on a drone. */
export function lookSettings(g) {
  const base = 0.0022 * clampf(g.settings.sens, 0.2, 3);
  let k = 1;
  if (g.settings.assist && nearestToCrosshair(g) < 0.06) k = 0.5;
  return { sens: base * k, invertY: !!g.settings.invertY };
}

/** Angle (radians) between the crosshair and the closest living drone. */
export function nearestToCrosshair(g) {
  let best = Infinity;
  for (const e of g.ents) {
    if (e.hp <= 0) continue;
    const dx = e.px - g.px, dy = e.py - g.py, dz = e.pz - g.pz;
    const ang = Math.hypot(angNorm(Math.atan2(dx, dz) - g.yaw), Math.atan2(dy, Math.hypot(dx, dz)) - g.pitch);
    if (ang < best) best = ang;
  }
  return best;
}

// ---------- player ----------

function stepPlayer(g, inp, dt) {
  const { sens, invertY } = lookSettings(g);
  g.yaw = angNorm(g.yaw - inp.mx * sens);
  g.pitch = clampf(g.pitch + (invertY ? 1 : -1) * inp.my * sens, -1.45, 1.45);

  // Movement is on the flat ground plane: W/S follow the heading, not the pitch,
  // so looking up or down never sends the pilot into a dive by accident.
  const f = { x: Math.sin(g.yaw), y: 0, z: Math.cos(g.yaw) };
  const r = rightOf(g.yaw);
  const wx = r.x * inp.ax + f.x * inp.az;
  const wy = inp.ay;
  const wz = r.z * inp.ax + f.z * inp.az;
  const wl = len3(wx, wy, wz);
  const nx = wl > 0.001 ? wx / wl : 0;
  const ny = wl > 0.001 ? wy / wl : 0;
  const nz = wl > 0.001 ? wz / wl : 0;

  if (inp.boost && g.en > 1) {
    g.boost = true;
    g.en = clampf(g.en - 34 * dt, 0, g.maxEn);
  } else {
    g.boost = false;
    g.en = clampf(g.en + 16 * dt, 0, g.maxEn);
  }
  const spd = statSpeed(g) * (g.boost ? 2.1 : 1);
  const acc = 120;
  g.vx += nx * acc * dt;
  g.vy += ny * acc * dt;
  g.vz += nz * acc * dt;
  const vl = len3(g.vx, g.vy, g.vz);
  if (vl > spd) {
    const k = spd / vl;
    g.vx *= k; g.vy *= k; g.vz *= k;
  }
  const damp = 0.9;
  g.vx *= damp; g.vy *= damp; g.vz *= damp;
  g.px += g.vx * dt;
  g.py += g.vy * dt;
  g.pz += g.vz * dt;

  const R = arenaR(g);
  const P = { x: g.px, y: g.py, z: g.pz };
  const V = { x: g.vx, y: g.vy, z: g.vz };
  clampArea(P, V, R, arcHalf(g));
  g.px = P.x; g.py = P.y; g.pz = P.z;
  g.vx = V.x; g.vy = V.y; g.vz = V.z;

  if (inp.weapon >= 1 && inp.weapon <= 3 && inp.weapon - 1 !== g.weapon) {
    g.weapon = inp.weapon - 1;
    g.cool = 0.15;
    say(g, `兵装変更：${WEAPONS[g.weapon].name}`, 1.6);
  }
  g.cool -= dt;
  if (inp.fire && g.cool <= 0) {
    fireWeapon(g, g.weapon);
    g.cool = 1 / (WEAPONS[g.weapon].rate * statRate(g));
  }
}

/** Bearing (radians) of a world point from the pilot: 0 = dead ahead, +π/2 = right. */
export function bearingOf(g, x, y, z) {
  const dx = x - g.px;
  const dz = z - g.pz;
  const fwd = dx * Math.sin(g.yaw) + dz * Math.cos(g.yaw);
  const r = rightOf(g.yaw);
  const right = dx * r.x + dz * r.z;
  return Math.atan2(right, fwd);
}

/** Bearing of a world direction (angle φ in the xz plane, 0 = +Z) from the pilot's heading. */
export const bearingOfDir = (g, phi) => angNorm(g.yaw - phi);

/**
 * Keeps a point inside the radius and inside the wedge. A point that crosses the
 * wedge edge is put back on the edge; velocity that pushes it outward is removed.
 * `p` and `v` are {x, y, z} objects and are changed in place.
 */
export function clampArea(p, v, R, half) {
  const d = Math.hypot(p.x, p.y, p.z);
  if (d > R) {
    const k = R / d;
    p.x *= k; p.y *= k; p.z *= k;
    const dot = (v.x * p.x + v.y * p.y + v.z * p.z) / (R * R);
    if (dot > 0) {
      v.x -= p.x * dot; v.y -= p.y * dot; v.z -= p.z * dot;
    }
  }
  if (half < PI) {
    const rel = angNorm(Math.atan2(p.x, p.z));
    if (Math.abs(rel) > half) {
      const edge = Math.sign(rel) * half;
      const rh = Math.hypot(p.x, p.z);
      p.x = rh * Math.sin(edge);
      p.z = rh * Math.cos(edge);
      const ex = Math.sin(edge);
      const ez = Math.cos(edge);
      const dot = v.x * ex + v.z * ez;
      v.x = dot * ex;
      v.z = dot * ez;
    }
  }
}

export function hurtPlayer(g, dmg, ox = g.px, oy = g.py, oz = g.pz, src = -1) {
  if (g.inv > 0 || !g.alive) return;
  const d = dmg * statArmor(g);
  g.hp -= d;
  g.taken += 1;
  g.dmgTaken += d;
  g.sec.taken += 1;
  g.sec.dmg += d;
  if (src >= 0) {
    const r = g.sec.dmgBy[src] ?? (g.sec.dmgBy[src] = { n: 0, dmg: 0 });
    r.n += 1;
    r.dmg += d;
    const R = g.runDmgBy[src] ?? (g.runDmgBy[src] = { n: 0, dmg: 0 });
    R.n += 1;
    R.dmg += d;
  }
  g.inv = 0.35;
  g.calm = 0;
  g.nodmg = false;
  g.shake = clampf(g.shake + 0.45, 0, 1.4);
  g.combo = 0;
  g.evs.push({ t: "playerHit", dmg: d, bearing: bearingOf(g, ox, oy, oz) });
  if (g.hp <= 0) {
    g.hp = 0;
    g.alive = false;
    g.phase = 2;
    g.best = Math.max(g.score, g.best);
    g.evs.push({ t: "gameOver", score: g.score, rank: rankOf(g) });
    unlockLog(g, 16);
    say(g, "撃墜", 6);
  }
}

export function rankOf(g) {
  const acc = g.shots > 0 ? g.hits / g.shots : 0;
  const v = g.score * (0.5 + acc) * (g.alive ? 1 : 0.7);
  if (v > 260000) return "S";
  if (v > 150000) return "A";
  if (v > 70000) return "B";
  return "C";
}

// ---------- drones ----------

function spawnEnt(g, kind) {
  const E = ENEMIES[kind];
  // newcomers enter from the rim of the combat wedge, inside its angle
  const half = arcHalf(g);
  const a = (rnd(g) * 2 - 1) * half;
  const fire0 = 1 + rnd(g) * 1.5;
  const orb0 = rnd(g) * TAU;
  const rr = arenaR(g) * (0.72 + rnd(g) * 0.22);
  const x = Math.sin(a) * rr;
  const y = (rnd(g) - 0.5) * 90;
  const z = Math.cos(a) * rr;
  const k = 1;
  // one-shot drones keep their base hp, so a single pulse always kills them
  const hp = E.once ? E.hp : E.hp * diff(g).hp * (1 + 0.12 * g.sector + 0.05 * g.wave);
  g.ents.push({
    id: g.nextId++,
    px: x * k, py: y * k, pz: z * k, qx: x * k, qy: y * k, qz: z * k,
    vx: 0, vy: 0, vz: 0,
    yaw: a, pitch: 0,
    hp, maxHp: hp, kind,
    t: 0, fire: fire0, flash: 0, orb: orb0,
    // boss charge state: 0 idle, 1 telegraph, 2 charging
    dashS: 0, dashT: isBoss(kind) ? 3 : 0, dv: null, hitDash: false,
  });
  if (isBoss(kind)) {
    g.boss = kind;
    unlockLog(g, kind + 9);
  }
}

/** Bosses from phase 2 on wind up (flash, slow down) and then charge at the pilot. */
function bossCharge(g, e, dt, dist, nx, ny, nz) {
  const ph = bossPhase(e);
  const E = ENEMIES[e.kind];
  if (ph < 2) return;
  e.dashT -= dt;
  if (e.dashS === 0) {
    if (e.dashT <= 0) {
      e.dashS = 1;
      e.dashT = 1.0;
    }
  } else if (e.dashS === 1) {
    // the wind-up: brake and flash, so the charge can be read and dodged
    const k = Math.exp(-dt * 4);
    e.vx *= k; e.vy *= k; e.vz *= k;
    e.flash = Math.max(e.flash, 0.7);
    if (e.dashT <= 0) {
      const sp = ph === 3 ? 70 : 52;
      e.dv = { x: nx * sp, y: ny * sp, z: nz * sp };
      e.dashS = 2;
      e.dashT = 0.8;
      e.hitDash = false;
    }
  } else if (e.dashS === 2) {
    e.vx = e.dv.x; e.vy = e.dv.y; e.vz = e.dv.z;
    if (!e.hitDash && dist < E.r + 2.2) {
      hurtPlayer(g, E.bdmg * 1.6 * diff(g).dmg, e.px, e.py, e.pz, e.kind);
      e.hitDash = true;
      e.dashT = 0; // the charge ends on the hit
    }
    if (e.dashT <= 0) {
      e.dashS = 0;
      e.dashT = ph === 3 ? 1.4 : 2.4;
    }
  }
}

/** Damage dealt on contact, by kind. */
const CONTACT_DMG = { 1: 14, 9: 5, 12: 22 };

function stepEnt(g, e, dt, snapshot) {
  const E = ENEMIES[e.kind];
  e.t += dt;
  e.flash = clampf(e.flash - dt * 4, 0, 1);
  const dx = g.px - e.px;
  const dy = g.py - e.py;
  const dz = g.pz - e.pz;
  const dist = len3(dx, dy, dz);
  const nx = dist > 0.001 ? dx / dist : 0;
  const ny = dist > 0.001 ? dy / dist : 0;
  const nz = dist > 0.001 ? dz / dist : 0;
  const acc = E.acc;
  const spdUp = isBoss(e.kind) ? [1, 1.25, 1.5][bossPhase(e) - 1] : 1;
  const spd = E.spd * diff(g).aggro * relief(g) * spdUp;

  // seek or hold the preferred distance
  const radial = dist > E.want ? 1 : -1;
  e.vx += nx * radial * acc * dt;
  e.vy += ny * radial * acc * dt;
  e.vz += nz * radial * acc * dt;

  // orbit the pilot
  const orb = e.orb + dt * (e.kind === 4 ? 1.6 : 0.5);
  e.orb = orb;
  const tx = -nz * Math.cos(orb) * 0.8 + nx * Math.sin(orb) * 0.4;
  const ty = Math.sin(orb) * 0.5;
  const tz = nx * Math.cos(orb) * 0.8 + nz * Math.sin(orb) * 0.4;
  e.vx += tx * acc * 0.5 * dt;
  e.vy += ty * acc * 0.5 * dt;
  e.vz += tz * acc * 0.5 * dt;

  // keep apart from the flock (positions from the start of this step)
  for (const o of snapshot) {
    if (o.id === e.id) continue;
    const sx = e.px - o.px;
    const sy = e.py - o.py;
    const sz = e.pz - o.pz;
    const sd = len3(sx, sy, sz);
    if (sd > 0.001 && sd < 6) {
      const push = (6 - sd) * 8 * dt;
      e.vx += (sx / sd) * push;
      e.vy += (sy / sd) * push;
      e.vz += (sz / sd) * push;
    }
  }

  const vl = len3(e.vx, e.vy, e.vz);
  if (vl > spd) {
    const k = spd / vl;
    e.vx *= k; e.vy *= k; e.vz *= k;
  }
  if (isBoss(e.kind)) bossCharge(g, e, dt, dist, nx, ny, nz);
  e.qx = e.px; e.qy = e.py; e.qz = e.pz;
  e.px += e.vx * dt;
  e.py += e.vy * dt;
  e.pz += e.vz * dt;
  // drones stay in the combat wedge (the drift margin is only radial)
  const EP = { x: e.px, y: e.py, z: e.pz };
  const EV = { x: e.vx, y: e.vy, z: e.vz };
  clampArea(EP, EV, arenaR(g) + DRIFT, arcHalf(g));
  e.px = EP.x; e.py = EP.y; e.pz = EP.z;
  e.vx = EV.x; e.vy = EV.y; e.vz = EV.z;
  e.yaw = Math.atan2(nx, nz);
  e.pitch = Math.atan2(ny, Math.sqrt(nx * nx + nz * nz));

  e.fire -= dt;
  if (e.fire <= 0 && dist < 140 && E.rof > 0) {
    enemyFire(g, e);
    const rush = isBoss(e.kind) && bossPhase(e) === 3 ? 0.7 : 1;
    e.fire = (E.rof * rush) / (diff(g).aggro * relief(g));
  }

  // contact: the crawler and the swarm hit and bounce; the kamikaze blows up
  const contact = CONTACT_DMG[e.kind];
  if (contact !== undefined && dist < E.r + 1.8) {
    hurtPlayer(g, contact, e.px, e.py, e.pz, e.kind);
    if (e.kind === 12) {
      e.hp = 0;
      g.evs.push({ t: "boom", size: E.r * 2.4, x: e.px, y: e.py, z: e.pz });
    } else {
      e.vx -= nx * 30;
      e.vy -= ny * 30;
      e.vz -= nz * 30;
    }
  }
}

function stepEnts(g, dt) {
  const snapshot = g.ents.map((e) => ({ id: e.id, px: e.px, py: e.py, pz: e.pz }));
  for (const e of g.ents) {
    if (e.hp > 0) stepEnt(g, e, dt, snapshot);
  }
  g.ents = g.ents.filter((e) => e.hp > 0);
}

function nearestEnt(g, x, y, z) {
  let best = -1;
  let bd = 1e9;
  for (let i = 0; i < g.ents.length; i++) {
    const e = g.ents[i];
    const d = len3(e.px - x, e.py - y, e.pz - z);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

function stepBullets(g, dt) {
  const out = [];
  for (const b of g.bulls) {
    if (b.homing === 0 && b.from === 0 && g.settings.assist) {
      // aim assist: a plain shot drifts gently toward a drone it passes close to
      const t = nearestEnt(g, b.px, b.py, b.pz);
      if (t >= 0) {
        const e = g.ents[t];
        const dx = e.px - b.px, dy = e.py - b.py, dz = e.pz - b.pz;
        const dl = len3(dx, dy, dz);
        if (dl > 0.001 && dl < 14) {
          const turn = clampf(1.6 * dt, 0, 1);
          const sp = len3(b.vx, b.vy, b.vz);
          b.vx = lerp(b.vx, (dx / dl) * sp, turn);
          b.vy = lerp(b.vy, (dy / dl) * sp, turn);
          b.vz = lerp(b.vz, (dz / dl) * sp, turn);
        }
      }
    }
    if (b.homing > 0 && b.from === 0) {
      const t = nearestEnt(g, b.px, b.py, b.pz);
      if (t >= 0) {
        const e = g.ents[t];
        const dx = e.px - b.px;
        const dy = e.py - b.py;
        const dz = e.pz - b.pz;
        const dl = len3(dx, dy, dz);
        if (dl > 0.001) {
          const turn = clampf(b.homing * dt, 0, 1);
          const sp = len3(b.vx, b.vy, b.vz);
          b.vx = lerp(b.vx, (dx / dl) * sp, turn);
          b.vy = lerp(b.vy, (dy / dl) * sp, turn);
          b.vz = lerp(b.vz, (dz / dl) * sp, turn);
        }
      }
    }
    b.qx = b.px; b.qy = b.py; b.qz = b.pz;
    b.px += b.vx * dt;
    b.py += b.vy * dt;
    b.pz += b.vz * dt;
    b.life -= dt;
    if (b.life > 0) out.push(b);
  }
  g.bulls = out;
}

// ---------- hits ----------

function segHit(ax, ay, az, bx, by, bz, cx, cy, cz, r) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 > 1e-6 ? clampf(((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / l2, 0, 1) : 0;
  const px = ax + dx * t - cx;
  const py = ay + dy * t - cy;
  const pz = az + dz * t - cz;
  return px * px + py * py + pz * pz <= r * r;
}

function killEnt(g, e) {
  g.kills += 1;
  g.sec.kills += 1;
  g.sec.killsBy[e.kind] = (g.sec.killsBy[e.kind] ?? 0) + 1;
  g.runKillsBy[e.kind] = (g.runKillsBy[e.kind] ?? 0) + 1;
  g.maxCombo = Math.max(g.maxCombo, g.combo + 1);
  g.sec.maxCombo = Math.max(g.sec.maxCombo, g.combo + 1);
  g.combo += 1;
  g.comboT = statCombo(g);
  const mult = 1 + 0.1 * clampu(g.combo, 0, 50);
  const pts = Math.floor(ENEMIES[e.kind].score * mult * statScore(g));
  g.score += pts;
  const n = 2 + e.kind;
  g.picks.push({ px: e.px, py: e.py, pz: e.pz, n, t: 0 });
  g.evs.push({ t: "kill", kind: e.kind, x: e.px, y: e.py, z: e.pz, score: pts, shards: n });
  g.evs.push({ t: "boom", size: ENEMIES[e.kind].r, x: e.px, y: e.py, z: e.pz });
  if (isBoss(e.kind)) {
    g.evs.push({ t: "bossDead", boss: e.kind, score: pts });
    g.hitstop = 0.3;
  } else {
    g.hitstop = 0.03;
  }
}

function hitEnt(g, e, dmg) {
  if (e.hp <= 0) return;
  e.hp -= dmg;
  e.flash = 1;
  g.hits += 1;
  g.sec.hits += 1;
  g.evs.push({ t: "hit", kind: e.kind, x: e.px, y: e.py, z: e.pz, dmg });
  if (e.hp <= 0) killEnt(g, e);
}

function splash(g, x, y, z, r, dmg) {
  for (const e of g.ents.slice()) {
    if (e.hp > 0 && len3(e.px - x, e.py - y, e.pz - z) < r + ENEMIES[e.kind].r) hitEnt(g, e, dmg);
  }
}

function collide(g) {
  for (const b of g.bulls) {
    if (b.from !== 0 || b.life <= 0) continue;
    for (const e of g.ents) {
      if (e.hp <= 0) continue;
      if (segHit(b.qx, b.qy, b.qz, b.px, b.py, b.pz, e.px, e.py, e.pz, ENEMIES[e.kind].r)) {
        hitEnt(g, e, b.dmg);
        b.life = 0;
        if (b.aoe > 0) {
          g.evs.push({ t: "boom", size: b.aoe, x: b.px, y: b.py, z: b.pz });
          splash(g, b.px, b.py, b.pz, b.aoe, b.dmg * 0.5);
        }
        break;
      }
    }
  }
}

function collidePlayer(g) {
  for (const b of g.bulls) {
    if (b.from !== 0 && b.life > 0 && segHit(b.qx, b.qy, b.qz, b.px, b.py, b.pz, g.px, g.py, g.pz, 1.2)) {
      hurtPlayer(g, b.dmg, b.ox, b.oy, b.oz, b.kind);
      b.life = 0;
    }
  }
}

function pickups(g, dt) {
  const mag = statMagnet(g);
  const out = [];
  for (const p of g.picks) {
    const dx = g.px - p.px;
    const dy = g.py - p.py;
    const dz = g.pz - p.pz;
    const dist = len3(dx, dy, dz);
    if (dist < 3) {
      const got = Math.floor(p.n * statShard(g));
      g.shards += got;
      g.evs.push({ t: "shard", n: got });
      continue;
    }
    if (dist < mag && dist > 0.001) {
      const pull = 60 * dt;
      p.px += (dx / dist) * pull;
      p.py += (dy / dist) * pull;
      p.pz += (dz / dist) * pull;
    }
    p.t += dt;
    if (p.t < 30) out.push(p);
  }
  g.picks = out;
}

// ---------- spawning and progress ----------

function spawnTick(g, dt) {
  if (g.phase !== 0) return;
  if (g.qi < g.queue.length) {
    g.spawnT -= dt;
    if (g.spawnT <= 0) {
      const k = g.queue[g.qi];
      g.qi += 1;
      spawnEnt(g, k);
      g.spawnT = 0.9 / diff(g).aggro;
    }
  }
}

function waveTick(g) {
  if (g.phase !== 0) return;
  if (g.qi < g.queue.length) return;
  if (g.ents.some((e) => e.hp > 0)) return;
  const mult = g.nodmg ? 2 : 1;
  const bonus = (500 + 150 * g.wave) * mult;
  const pts = Math.floor(bonus * statScore(g));
  g.score += pts;
  g.shards += 10 + 3 * g.wave;
  g.hp = clampf(g.hp + g.maxHp * statRepair(g), 0, g.maxHp);
  g.evs.push({ t: "waveClear", sector: g.sector, wave: g.wave, bonus: pts, nodmg: g.nodmg });
  g.wave += 1;
  if (g.wave < WAVES_PER_SECTOR) {
    startWave(g);
    return;
  }
  const sb = (2000 + 1000 * g.sector) * mult;
  const spts = Math.floor(sb * statScore(g));
  g.score += spts;
  g.shards += 30;
  g.evs.push({ t: "sectorClear", sector: g.sector, bonus: spts, stats: sectorStats(g, spts) });
  unlockLog(g, 7 + g.sector);
  if (g.sector === SECTORS - 1) {
    g.phase = 3;
    g.alive = false;
    g.best = Math.max(g.score, g.best);
    g.evs.push({ t: "victory", score: g.score, rank: rankOf(g) });
    unlockLog(g, 19);
  } else {
    g.phase = 1;
    g.evs.push({ t: "dock" });
  }
}

/** Leaves the hangar and starts the next sector. */
export function nextSector(g) {
  g.sector += 1;
  g.sec = newSectorStats(g.score);
  g.wave = 0;
  g.phase = 0;
  g.nodmg = true;
  g.inv = 1.5;
  startWave(g);
}

/** Buys one level of an upgrade in the hangar. Returns a reason on refusal. */
export function buy(g, id) {
  if (g.phase !== 1) return deny(g, "格納庫でのみ購入できます");
  const lv = g.ups[id];
  if (lv >= UP_MAX) return deny(g, "最大レベルです");
  const cost = upCost(id, lv);
  if (g.shards < cost) return deny(g, "破片が足りません");
  g.shards -= cost;
  g.ups[id] = lv + 1;
  g.maxHp = statMaxHp(g);
  if (id === 0) g.hp = clampf(g.hp + 30, 0, g.maxHp);
  g.maxEn = statEnergy(g);
  g.evs.push({ t: "upgrade", id, level: lv + 1, cost });
  return true;
}

function deny(g, why) {
  g.evs.push({ t: "deny", why });
  return false;
}

// ---------- frame ----------

/** Input for one simulation step. */
export const noInput = () => ({ mx: 0, my: 0, ax: 0, ay: 0, az: 0, roll: 0, fire: false, boost: false, weapon: 0, dock: false });

/** Advances the game by `dt` seconds. The only entry point a host needs. */
export function step(g, inp, dt) {
  g.evs = [];
  if (!g.alive) return g;
  if (g.phase === 1) {
    if (inp.dock) nextSector(g);
    return g;
  }
  if (g.hitstop > 0) {
    g.hitstop -= dt;
    return g;
  }
  g.time += dt;
  g.sec.time += dt;
  g.inv = clampf(g.inv - dt, 0, 10);
  g.msgT -= dt;
  g.shake = clampf(g.shake - dt * 1.5, 0, 1.4);
  g.calm += dt;
  g.comboT -= dt;
  if (g.comboT <= 0) g.combo = 0;
  stepPlayer(g, inp, dt);
  spawnTick(g, dt);
  stepEnts(g, dt);
  stepBullets(g, dt);
  collide(g);
  collidePlayer(g);
  pickups(g, dt);
  waveTick(g);
  return g;
}
