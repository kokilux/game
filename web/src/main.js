// SHATTERBELT browser entry point: input, the fixed-step loop, HUD and menus.
// The rules live in logic.js (a port of blood/game.blood); drawing in render.js.

import * as L from "./logic.js";
import { Scene3D } from "./render.js";
import { sfx, unlockAudio } from "./audio.js";
import { Nav } from "./nav.js";

const $ = (id) => document.getElementById(id);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const SECTOR_NAMES = ["外縁の帯", "中層の環", "心核の淵"];

window.addEventListener("error", (e) => {
  const el = $("err");
  el.style.display = "block";
  el.textContent += `${e.message}\n`;
});

const canvas = $("view");
const view = new Scene3D(canvas);
const nav = new Nav(document, view);
const backdrop = L.newGame(1, 1); // the title screen draws an empty arena

// ---------- settings (kept between visits) ----------

const SETTINGS_KEY = "shatterbelt.settings.v1";
function loadSettings() {
  try {
    return { ...L.DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { ...L.DEFAULT_SETTINGS };
  }
}
const settings = loadSettings();

const S = {
  screen: "title", // title | play | pause | end
  g: null,
  diff: 1,
  seed: newSeed(),
  acc: 0,
  last: performance.now(),
  locked: false,
  hangarShown: false,
  hangarKey: "",
  endAt: 0,
  endShown: false,
  fireHeld: false,
  mdx: 0,
  mdy: 0,
  pendWeapon: 0,
  pendDock: false,
  held: new Set(),
  hitMark: 0,
  dmgFlash: 0,
  pickSfxAt: 0,
  bannerT: 0,
  bossSeen: false,
  returnTo: "title",
};

function newSeed() {
  return Math.floor(Math.random() * 1e9) + 1;
}

// ---------- screens ----------

function showOnly(id) {
  for (const el of document.querySelectorAll(".ov")) el.classList.toggle("on", el.id === id);
}

function setHud(on) {
  $("hud").classList.toggle("on", on);
  $("xhair").style.display = on ? "block" : "none";
}

function startGame() {
  unlockAudio();
  S.g = L.newGame(S.seed, S.diff, settings);
  S.screen = "play";
  S.acc = 0;
  S.hangarShown = false;
  S.endShown = false;
  S.bossSeen = false;
  S.hangarKey = "";
  S.clearStats = null;
  S.clearOpen = false;
  setHud(true);
  showOnly("");
  requestLock();
}

function toTitle() {
  S.screen = "title";
  S.g = null;
  setHud(false);
  showOnly("title");
  exitLock();
  renderDiffs();
}

function togglePause() {
  if (S.screen !== "play" || !S.g || S.g.phase !== 0) return;
  S.screen = "pause";
  showOnly("pause");
  exitLock();
  renderLogs();
}

function resume() {
  if (S.screen !== "pause") return;
  S.screen = "play";
  S.acc = 0;
  showOnly("");
  requestLock();
}

function requestLock() {
  if (S.screen === "play" && S.g && S.g.phase === 0 && !document.pointerLockElement) {
    canvas.requestPointerLock?.()?.catch?.(() => {});
  }
}

function exitLock() {
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------- input ----------

function takeInput(first) {
  const h = (c) => S.held.has(c);
  const inp = {
    mx: first ? S.mdx : 0,
    my: first ? S.mdy : 0,
    ax: (h("KeyD") ? 1 : 0) - (h("KeyA") ? 1 : 0),
    ay: (h("KeyR") ? 1 : 0) - (h("KeyF") ? 1 : 0),
    az: (h("KeyW") ? 1 : 0) - (h("KeyS") ? 1 : 0),
    roll: 0,
    fire: S.fireHeld || h("Space"),
    boost: h("ShiftLeft") || h("ShiftRight"),
    weapon: first ? S.pendWeapon : 0,
    dock: first ? S.pendDock : false,
  };
  if (first) {
    S.mdx = 0;
    S.mdy = 0;
    S.pendWeapon = 0;
    S.pendDock = false;
  }
  return inp;
}

document.addEventListener("pointerlockchange", () => {
  S.locked = document.pointerLockElement === canvas;
  // losing the mouse mid-fight (for example Esc) pauses the game
  if (!S.locked && S.screen === "play" && S.g && S.g.phase === 0) togglePause();
});

document.addEventListener("mousemove", (e) => {
  if (S.screen === "play") {
    S.mdx += e.movementX;
    S.mdy += e.movementY;
  }
});

// mouse wheel cycles the weapon
canvas.addEventListener("wheel", (e) => {
  if (S.screen !== "play" || !S.g || S.g.phase !== 0) return;
  e.preventDefault();
  const dir = e.deltaY > 0 ? 1 : -1;
  const next = (S.g.weapon + dir + 3) % 3;
  S.pendWeapon = next + 1;
}, { passive: false });

canvas.addEventListener("mousedown", (e) => {
  unlockAudio();
  if (e.button !== 0) return;
  if (S.screen === "play" && S.g && S.g.phase === 0) {
    S.fireHeld = true;
    requestLock();
  }
});
document.addEventListener("mouseup", () => {
  S.fireHeld = false;
});

document.addEventListener("keydown", (e) => {
  unlockAudio();
  if (["Space", "Tab", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  if (e.code === "Escape") {
    if (S.screen === "play") togglePause();
    else if (S.screen === "pause") resume();
    else if (S.screen === "settings") closeSettings();
    return;
  }
  if (S.screen === "settings") return;
  if (!e.repeat) S.held.add(e.code);

  if (S.screen === "title") {
    if (e.code === "Enter") {
      startGame();
    } else if (/^Digit[1-3]$/.test(e.code)) {
      S.diff = Number(e.code.slice(5)) - 1;
      renderDiffs();
    }
    return;
  }
  if (S.screen === "end") {
    if (e.code === "Enter" && !e.repeat) {
      S.seed = newSeed();
      startGame();
    } else if (e.code === "KeyT") {
      toTitle();
    }
    return;
  }
  if (S.screen === "pause") {
    if (e.code === "KeyT") toTitle();
    return;
  }
  // playing
  if (!S.g || e.repeat) return;
  if (S.clearOpen) {
    if (e.code === "Enter" || e.code === "Space") dismissClear();
    return;
  }
  if (S.g.phase === 1) {
    if (e.code === "Enter" || e.code === "Space") S.pendDock = true;
    const idx = digitToIndex(e.code);
    if (idx >= 0) buyNow(idx);
  } else if (S.g.phase === 0) {
    if (/^Digit[1-3]$/.test(e.code)) S.pendWeapon = Number(e.code.slice(5));
  }
});

document.addEventListener("keyup", (e) => {
  S.held.delete(e.code);
});

window.addEventListener("blur", () => {
  S.held.clear();
  S.fireHeld = false;
});

function digitToIndex(code) {
  // 1..9 then 0 for the tenth upgrade
  if (/^Digit[1-9]$/.test(code)) return Number(code.slice(5)) - 1;
  if (code === "Digit0") return 9;
  return -1;
}

// ---------- buttons ----------

$("startBtn").addEventListener("click", startGame);
$("newSeed").addEventListener("click", () => {
  S.seed = newSeed();
  renderDiffs();
});
$("dockBtn").addEventListener("click", () => {
  if (S.g && S.g.phase === 1) S.pendDock = true;
});
$("resumeBtn").addEventListener("click", resume);
$("quitBtn").addEventListener("click", toTitle);
$("retryBtn").addEventListener("click", () => {
  S.seed = newSeed();
  startGame();
});
$("titleBtn").addEventListener("click", toTitle);
$("clrBtn").addEventListener("click", dismissClear);
$("settingsBtnTitle").addEventListener("click", () => openSettings("title"));
$("settingsBtnPause").addEventListener("click", () => openSettings("pause"));
$("settingsBack").addEventListener("click", closeSettings);

function openSettings(from) {
  S.returnTo = from;
  syncSettingsUI();
  showOnly("settings");
}

function closeSettings() {
  showOnly(S.returnTo);
  if (S.returnTo === "pause") renderLogs();
}

function syncSettingsUI() {
  $("sensRange").value = String(settings.sens);
  $("sensVal").textContent = `${settings.sens.toFixed(2)}×`;
  $("invertChk").checked = !!settings.invertY;
  $("assistChk").checked = !!settings.assist;
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // private mode: keep the settings for this visit only
  }
  if (S.g) S.g.settings = { ...settings };
}

$("sensRange").addEventListener("input", (e) => {
  settings.sens = Number(e.target.value);
  $("sensVal").textContent = `${settings.sens.toFixed(2)}×`;
  saveSettings();
});
$("invertChk").addEventListener("change", (e) => {
  settings.invertY = e.target.checked;
  saveSettings();
});
$("assistChk").addEventListener("change", (e) => {
  settings.assist = e.target.checked;
  saveSettings();
});

function renderDiffs() {
  const row = $("diffRow");
  row.innerHTML = "";
  L.DIFFICULTIES.forEach((d, i) => {
    const b = document.createElement("button");
    b.textContent = `${i + 1}  ${d.name}`;
    b.classList.toggle("on", i === S.diff);
    b.addEventListener("click", () => {
      S.diff = i;
      renderDiffs();
    });
    row.appendChild(b);
  });
  $("seedTxt").textContent = `シード ${S.seed}`;
}

// ---------- events from the simulation ----------

function handleEvents(evs) {
  const g = S.g;
  for (const e of evs) {
    switch (e.t) {
      case "shot":
        sfx.shot(e.w);
        view.shot(e.w);
        break;
      case "eshot":
        sfx.eshot(0, e.bearing ?? 0);
        view.spark(e.x, e.y, e.z, 0xff5a5a, 5, 14);
        break;
      case "hit":
        sfx.hit();
        S.hitMark = 1;
        view.spark(e.x, e.y, e.z, 0xffffff, 6, 16);
        break;
      case "kill":
        sfx.kill(e.kind);
        popup(e.x, e.y, e.z, `+${e.score.toLocaleString()}`, "#ffc24a", 26);
        break;
      case "boom":
        sfx.boom(e.size);
        view.boom(e.size, e.x, e.y, e.z);
        break;
      case "bossDead":
        banner("撃破", "#ffc24a", 1800);
        break;
      case "playerHit":
        sfx.hurt();
        S.dmgFlash = 1;
        nav.damageFrom(e.bearing);
        break;
      case "gameOver":
      case "victory":
        if (e.t === "victory") sfx.victory();
        else sfx.over();
        S.endAt = performance.now() + 1400;
        break;
      case "bossSpawn":
        sfx.warn();
        banner("警告：大型反応", "#ff5a8a", 2200);
        break;
      case "waveStart":
        break;
      case "waveClear":
        sfx.wave();
        banner(`WAVE CLEAR  +${e.bonus.toLocaleString()}`, "#66f0ff", 1600);
        if (e.nodmg) popup(0, 0, 0, "", "", 0, "NO DAMAGE ×2");
        break;
      case "sectorClear":
        sfx.sector();
        S.clearStats = e.stats; // the summary screen opens in phaseUI
        break;
      case "dock":
        banner("格納庫へ帰還", "#66f0ff", 1800);
        break;
      case "shard": {
        const now = performance.now();
        if (now - S.pickSfxAt > 70) {
          S.pickSfxAt = now;
          sfx.shard();
        }
        break;
      }
      case "log":
        toast(e.id);
        break;
      case "upgrade":
        sfx.upgrade();
        break;
      case "deny":
        sfx.deny();
        $("hmsg").textContent = e.why;
        break;
      default:
        break;
    }
  }
}

function banner(text, color, ms) {
  const b = $("banner");
  b.textContent = text;
  b.style.color = color;
  b.style.opacity = "1";
  clearTimeout(S.bannerT);
  S.bannerT = setTimeout(() => (b.style.opacity = "0"), ms);
}

function popup(x, y, z, text, color, size, extra) {
  const layer = $("pop");
  let px = window.innerWidth / 2;
  let py = window.innerHeight * 0.42;
  if (text) {
    const p = view.project(x, y, z);
    if (!p) return;
    px = p.x;
    py = p.y;
  }
  const d = document.createElement("div");
  d.className = "pop";
  d.style.left = `${px}px`;
  d.style.top = `${py}px`;
  d.style.fontSize = `${size || 16}px`;
  d.style.color = color || "#fff";
  d.textContent = text || extra || "";
  if (!text) d.style.fontSize = "18px";
  layer.appendChild(d);
  setTimeout(() => d.remove(), 950);
}

function toast(id) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<b>回収記録 ${String(id).padStart(2, "0")} を入手</b><br>${L.LOGS[id]}`;
  $("toasts").appendChild(el);
  setTimeout(() => el.remove(), 6500);
}

// ---------- hangar, pause, end ----------

function buyNow(idx) {
  const g = S.g;
  if (!g || g.phase !== 1) return;
  L.buy(g, idx);
  handleEvents(g.evs);
  renderHangar(true);
}

function hangarKey(g) {
  return `${g.shards}|${g.ups.join(",")}|${g.hp.toFixed(0)}`;
}

function renderHangar(force) {
  const g = S.g;
  const key = hangarKey(g);
  if (!force && key === S.hangarKey) return;
  S.hangarKey = key;
  $("hShards").textContent = g.shards.toLocaleString();
  const next = g.sector + 1 < L.SECTORS ? `次：${SECTOR_NAMES[g.sector + 1]}` : "";
  $("hWave").textContent = `${SECTOR_NAMES[g.sector]} 制圧済み　${next}`;
  const list = $("hList");
  list.innerHTML = "";
  L.UPGRADES.forEach((u, i) => {
    const lv = g.ups[i];
    const row = document.createElement("div");
    row.className = "up";
    const key = i === 9 ? "0" : String(i + 1);
    const maxed = lv >= L.UP_MAX;
    const cost = maxed ? "MAX" : `${L.upCost(i, lv)} 破片`;
    const dots = "●".repeat(lv) + "○".repeat(L.UP_MAX - lv);
    row.innerHTML = `<div class="k">${key}</div><div class="t"><b>${u.name}</b><span>${u.desc}</span></div>
      <div class="lv">${dots}</div><div class="cost">${cost}</div>`;
    const b = document.createElement("button");
    b.textContent = "購入";
    b.disabled = maxed || g.shards < L.upCost(i, lv);
    b.addEventListener("click", () => buyNow(i));
    row.appendChild(b);
    list.appendChild(row);
  });
}

function renderLogs() {
  const g = S.g;
  const list = $("logList");
  list.innerHTML = "";
  let n = 0;
  for (let i = 0; i < L.LOGS.length; i++) {
    const d = document.createElement("div");
    if (g && g.logs.includes(i)) {
      n++;
      d.textContent = L.LOGS[i];
    } else {
      d.className = "lock";
      d.textContent = `回収記録 ${String(i).padStart(2, "0")}：未回収`;
    }
    list.appendChild(d);
  }
  $("logCount").textContent = `${n} / ${L.LOGS.length}`;
}

function showEnd(g) {
  S.screen = "end";
  const won = g.phase === 3;
  $("endTitle").textContent = won ? "回収完了" : "撃墜";
  $("endRank").textContent = L.rankOf(g);
  const acc = g.shots > 0 ? Math.round((100 * g.hits) / g.shots) : 0;
  $("endStats").innerHTML =
    `スコア ${g.score.toLocaleString()}　／　最高 ${g.best.toLocaleString()}<br>` +
    `撃墜 ${g.kills}　／　命中率 ${acc}%<br>` +
    `難易度 ${L.DIFFICULTIES[g.diff].name}　／　シード ${S.seed}<br>` +
    `回収記録 ${g.logs.length} / ${L.LOGS.length}`;
  $("endBreak").innerHTML =
    `<b>撃墜内訳</b>　${breakdownKills(g.runKillsBy)}<br>` +
    `<b>被弾内訳</b>　${breakdownDamage(g.runDmgBy)}`;
  showOnly("end");
  exitLock();
}

const fmtTime = (sec) => {
  const m = Math.floor(sec / 60);
  const r = Math.floor(sec % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
};

const GRADE_COLOR = { S: "#ffc24a", A: "#66f0ff", B: "#7dff9a", C: "#e8eefc" };

/** Kills per enemy type, most first: "哭声 ×3、這い手 ×2". */
function breakdownKills(killsBy) {
  const rows = Object.entries(killsBy).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return "なし";
  return rows.map(([k, n]) => `${L.ENEMIES[k].name} ×${n}`).join("、");
}

/** Hits taken per enemy type, most damage first: "哨戒機 2回 <small>18 ダメージ</small>". */
function breakdownDamage(dmgBy) {
  const rows = Object.entries(dmgBy).filter(([, v]) => v.n > 0).sort((a, b) => b[1].dmg - a[1].dmg);
  if (rows.length === 0) return "なし";
  return rows.map(([k, v]) => `${L.ENEMIES[k].name} ${v.n}回　<small>${Math.round(v.dmg)} ダメージ</small>`).join("<br>");
}

/** The summary after a sector is cleared: accuracy and the other counts. */
function showClear(st, last) {
  $("clrSub").textContent = `第${st.sector + 1}宙域　${SECTOR_NAMES[st.sector]}`;
  $("clrTitle").textContent = last ? "最終宙域　制圧" : "宙域制圧";
  const grade = $("clrGrade");
  grade.textContent = st.grade;
  grade.style.color = GRADE_COLOR[st.grade] ?? "#e8eefc";
  const rows = [
    ["命中率", `${Math.round(st.acc * 100)}%　<small>${st.hits} / ${st.shots} 発</small>`],
    ["撃墜", `${st.kills} 体`],
    ["被弾", st.taken === 0 ? "なし（無傷）" : `${st.taken} 回　<small>${Math.round(st.dmg)} ダメージ</small>`],
    ["最大コンボ", `${st.maxCombo}`],
    ["所要時間", fmtTime(st.time)],
    ["獲得スコア", `${st.score.toLocaleString()}　<small>（ボーナス ${st.bonus.toLocaleString()}）</small>`],
    ["回収破片", `${st.shards.toLocaleString()}`],
    ["撃墜内訳", breakdownKills(st.killsBy)],
    ["被弾内訳", breakdownDamage(st.dmgBy)],
  ];
  $("clrStats").innerHTML = rows.map(([k, v]) => `<div class="crow"><span>${k}</span><b>${v}</b></div>`).join("");
  $("clrBtn").textContent = last ? "結果へ（Enter）" : "格納庫へ（Enter）";
  showOnly("clear");
  exitLock();
}

/** Leaves the clear summary: to the hangar, or to the final result after the last sector. */
function dismissClear() {
  const g = S.g;
  S.clearStats = null;
  S.clearOpen = false;
  if (!g) return;
  if (g.phase === 3) {
    S.endAt = 0;
  } else if (g.phase === 1) {
    S.hangarShown = true;
    showOnly("hangar");
    renderHangar(true);
  }
}

/** Shows the hangar or the end screen when the simulation asks for it. */
function phaseUI(now) {
  const g = S.g;
  if (S.clearStats) {
    // a sector was cleared: its summary comes first, and the game waits for it
    if (!S.clearOpen) {
      S.clearOpen = true;
      exitLock();
      showClear(S.clearStats, g.phase === 3);
    }
    return;
  }
  if (g.phase === 1) {
    if (!S.hangarShown) {
      S.hangarShown = true;
      exitLock();
      showOnly("hangar");
      renderHangar(true);
    }
    renderHangar(false);
  } else if (S.hangarShown && g.phase === 0) {
    S.hangarShown = false;
    showOnly("");
    requestLock();
  }
  if ((g.phase === 2 || g.phase === 3) && !S.endShown && now >= S.endAt) {
    S.endShown = true;
    showEnd(g);
  }
}

// ---------- HUD ----------

// one pip per pulse still needed, drawn above each drone that takes more than one pulse
const ehpPool = [];
function updateEnemyBars(g) {
  const layer = $("ehps");
  const pulse = L.WEAPONS[0].dmg;
  let used = 0;
  for (const e of g.ents) {
    const E = L.ENEMIES[e.kind];
    if (e.hp <= 0 || E.once || L.isBoss(e.kind)) continue;
    const p = view.project(e.px, e.py + E.r + 1.2, e.pz);
    if (!p || p.x < 0 || p.x > window.innerWidth || p.y < 0 || p.y > window.innerHeight) continue;
    let el = ehpPool[used];
    if (!el) {
      el = document.createElement("div");
      el.className = "ehp";
      layer.appendChild(el);
      ehpPool.push(el);
    }
    const total = Math.ceil(e.maxHp / pulse);
    const left = Math.ceil(e.hp / pulse);
    if (el.dataset.n !== String(total)) {
      el.innerHTML = "<i></i>".repeat(total);
      el.dataset.n = String(total);
    }
    [...el.children].forEach((c, i) => c.classList.toggle("on", i < left));
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.display = "flex";
    used++;
  }
  for (let i = used; i < ehpPool.length; i++) ehpPool[i].style.display = "none";
}

function updateHud(dt, g) {
  const W = L.WEAPONS[g.weapon];
  const secName = SECTOR_NAMES[g.sector];
  $("secName").textContent = `第${g.sector + 1}宙域　${secName}`;
  $("waveTxt").textContent = L.isBossWave(g.wave) ? "BOSS" : `WAVE ${g.wave + 1} / ${L.WAVES_PER_SECTOR}`;
  const alive = g.ents.filter((e) => e.hp > 0).length;
  $("leftTxt").textContent = `残存 ${alive + Math.max(0, g.queue.length - g.qi)}`;
  $("scoreTxt").textContent = g.score.toLocaleString();

  const mult = 1 + 0.1 * Math.min(g.combo, 50);
  $("comboTxt").innerHTML = g.combo >= 2 ? `${g.combo} <small>COMBO ×${mult.toFixed(1)}</small>` : "";
  $("comboBar").style.width = `${clamp01(g.comboT / L.statCombo(g)) * 100}%`;
  $("shardTxt").textContent = g.shards.toLocaleString();

  $("hpTxt").textContent = `${Math.ceil(g.hp)} / ${g.maxHp}`;
  $("hpBar").style.width = `${clamp01(g.hp / g.maxHp) * 100}%`;
  $("enBar").style.width = `${clamp01(g.en / g.maxEn) * 100}%`;

  $("wName").textContent = W.name;
  const period = 1 / (W.rate * L.statRate(g));
  $("cdBar").style.width = `${(1 - clamp01(g.cool / period)) * 100}%`;

  const msg = $("msg");
  msg.textContent = g.msgT > 0 ? g.msg : "";

  if (S.hitMark > 0) S.hitMark = Math.max(0, S.hitMark - dt * 5);
  $("xhair").classList.toggle("hit", S.hitMark > 0.01);

  if (S.dmgFlash > 0) S.dmgFlash = Math.max(0, S.dmgFlash - dt * 2.5);
  const low = g.hp < g.maxHp * 0.3 ? 0.18 + 0.08 * Math.sin(performance.now() / 180) : 0;
  $("dmg").style.opacity = String(Math.max(S.dmgFlash * 0.9, low));

  updateEnemyBars(g);
  const boss = g.ents.find((e) => L.isBoss(e.kind) && e.hp > 0);
  if (boss) {
    $("boss").style.display = "block";
    $("bossName").textContent = L.ENEMIES[boss.kind].name;
    const pct = clamp01(boss.hp / boss.maxHp) * 100;
    if (S.bossId !== boss.id) {
      S.bossId = boss.id;
      S.bossGhost = 100;
    }
    // the trailing band shows the hp just lost, and drains after a moment
    S.bossGhost = Math.max(pct, S.bossGhost - dt * 40);
    $("bossBar").style.width = `${pct}%`;
    $("bossGhost").style.width = `${S.bossGhost}%`;
  } else {
    $("boss").style.display = "none";
  }
}

// ---------- loop ----------

const idle = () => ({ mx: 0, my: 0, ax: 0, ay: 0, az: 0, roll: 0, fire: false, boost: false, weapon: 0, dock: false });

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - S.last) / 1000);
  S.last = now;

  if (S.screen === "play" && S.g) {
    S.acc += dt;
    let n = 0;
    while (S.acc >= L.SIM_DT && n < 8) {
      const inp = takeInput(n === 0);
      L.step(S.g, inp, L.SIM_DT);
      handleEvents(S.g.evs);
      S.acc -= L.SIM_DT;
      n++;
    }
    if (n === 8) S.acc = 0;
    phaseUI(now);
  }

  const g = S.g ?? backdrop;
  const boosting = S.screen === "play" && S.held.has("ShiftLeft") && g.en > 1 && g.phase === 0;
  view.sync(g, dt, boosting);
  view.render();
  if (S.screen === "play" && S.g) {
    updateHud(dt, S.g);
    nav.update(S.g, dt);
  }
  $("radar").style.display = S.screen === "play" && S.g ? "block" : "none";
  $("lockHint").style.display = S.screen === "play" && S.g && S.g.phase === 0 && !S.locked ? "block" : "none";
}

renderDiffs();
showOnly("title");
requestAnimationFrame((t) => {
  S.last = t;
  frame(t);
});
