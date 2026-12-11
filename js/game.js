/* 暇つぶしRPG  本体 */
(() => {
'use strict';

// ====== 設定 ======
const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbw-SgGE4MqegSJK9OXTtfiLPzvQbEzWQ0MpmLmGmnWJDMzbkdhj3KZ2qQipOUYO_f0uEQ/exec',
  TOP_FLOOR: 2000,
  GACHA_COST_1: 5, GACHA_COST_11: 50,
  RATES: [[1, 52], [2, 30], [3, 10], [4, 6], [5, 2]],   // ★と%
  CHAR_RATE: 0.5,                 // ガチャでキャラが出る割合（残りは武器）
  MAX_TOTSU: 5,
  MAX_LV: 200,
  REGEN_FULL_MS: 30 * 60 * 1000,  // HP/MPが空から満タンまで30分
  EVENT_RATES: { monster: 60, treasure: 20, fountain: 20 },
  COIN_DROP: 0.25, COIN_TREASURE: 3,
  STAR_MUL: { 1: 1, 2: 1.15, 3: 1.3, 4: 1.5, 5: 1.8 },
  WEAPON_POW: { 1: 5, 2: 12, 3: 25, 4: 45, 5: 80 },
  ENEMY_STEP: 50,                 // 敵の強さ：(1 + (階-1)/ENEMY_STEP) ^ ENEMY_POW 倍
  ENEMY_POW: 1,
  EXP_BASE: 10, EXP_POW: 1.9,     // 次のLvまでの経験値：EXP_BASE × Lv ^ EXP_POW
  EXP_GAIN: 1,                    // もらえる経験値の倍率
  TURN_LIMIT: 30,
};
// ローカル試験用：URLに ?local=1 を付けるとGoogleではなくブラウザ内に保存
const LOCAL_MODE = new URLSearchParams(location.search).has('local');

const D = window.GAME_DATA;
const CHAR = Object.fromEntries(D.chars.map(c => [c.id, c]));
const WEAP = Object.fromEntries(D.weapons.map(w => [w.id, w]));
const ATTRS = ['火', '水', '風', '土', '光', '闇'];
const PHYS_JOBS = ['戦士', '僧侶', '弓使い', '騎士'];

// 職業ごとの基礎ステータス（Lv1・★1）
const JOB = {
  '戦士':     { hp: 120, mp: 20, atk: 14, mag: 3,  def: 8,  spd: 9 },
  '魔法使い': { hp: 70,  mp: 45, atk: 4,  mag: 16, def: 4,  spd: 9 },
  '僧侶':     { hp: 100, mp: 25, atk: 12, mag: 5,  def: 7,  spd: 9 },
  '弓使い':   { hp: 85,  mp: 25, atk: 12, mag: 4,  def: 5,  spd: 14 },
  '騎士':     { hp: 150, mp: 25, atk: 9,  mag: 3,  def: 14, spd: 5 },
  '白魔道士': { hp: 80,  mp: 50, atk: 4,  mag: 12, def: 5,  spd: 10 },
  '黒魔道士': { hp: 75,  mp: 45, atk: 4,  mag: 13, def: 4,  spd: 10 },
  '歌姫':     { hp: 80,  mp: 45, atk: 5,  mag: 10, def: 5,  spd: 12 },
};
const ATTR_COLOR = { 火: '#e8553a', 水: '#3a8de8', 風: '#4cbf5a', 土: '#b08442', 光: '#e8c53a', 闇: '#8a4ad6' };
// 状態異常をかけてくるテーマ（0始まりのテーマ番号）
const POISON_THEMES = [1, 7, 11];   // 苔むした回廊・毒沼の温室・砂の神殿
const PARA_THEMES = [12, 15];       // 嵐の吹き抜け・雷の祭壇

// ====== 画像（届いた分だけ使い、無いものは仮の図形） ======
let MANIFEST = {};
fetch('assets/manifest.json').then(r => r.ok ? r.json() : {}).then(m => { MANIFEST = m || {}; refreshAll(); Sound.refresh(); }).catch(() => {});
const pad = (n, l) => String(n).padStart(l, '0');
function imgPath(kind, id) {
  const name = { chara: `chara_${pad(id, 3)}.webp`, enemy: `enemy_${pad(id, 3)}.webp`, weapon: `weapon_${pad(id, 3)}.webp`, bg: `bg_${pad(id, 2)}.webp`, event: `event_${id}.webp` }[kind];
  return (MANIFEST[kind] || []).includes(name) ? `assets/${kind}/${name}` : null;
}
function faceHTML(c) {
  const p = imgPath('chara', c.id);
  return p ? `<img src="${p}" alt="">` : `<div class="ph" style="width:100%;height:100%;font-size:20px">${c.job[0]}</div>`;
}
function weaponHTML(w) {
  const p = imgPath('weapon', w.id);
  return p ? `<img src="${p}" alt="">` : `<div class="ph" style="width:100%;height:100%;font-size:12px">${w.type}</div>`;
}
function enemyHTML(e) {
  const p = imgPath('enemy', e.id);
  if (p) return `<img src="${p}" alt="">`;
  return `<div class="ph" style="background:#fff;border:${e.boss ? 3 : 1.5}px solid #111;border-radius:${e.boss ? '12%' : '50%'};font-size:${e.boss ? 20 : 12}px;padding:6px;text-align:center">${e.name}</div>`;
}
// ====== 音（届いた分だけ鳴らす） ======
const Sound = (() => {
  // Web Audioで鳴らす：BGMのループに継ぎ目が出ず、スマホでも効果音が重ねて鳴る
  const vol = { bgm: 0.6, se: 0.8 };
  try { Object.assign(vol, JSON.parse(localStorage.getItem('himatsubushi_volume') || '{}')); } catch (e) {}
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, bgmGain = null, seGain = null, jingleGain = null;
  let cur = null, curId = null, want = null, unlocked = false, token = 0;
  const has = id => (MANIFEST.sound || []).includes(id + '.mp3');
  const buffers = {}, loading = {};
  function load(id) {
    if (buffers[id]) return Promise.resolve(buffers[id]);
    if (!loading[id]) loading[id] = fetch(`assets/sound/${id}.mp3`).then(r => r.arrayBuffer())
      .then(ab => new Promise((ok, ng) => ctx.decodeAudioData(ab, ok, ng))).then(buf => (buffers[id] = buf)).catch(() => null);
    return loading[id];
  }
  function ramp(g, to, sec) { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(to, t + sec); }
  function bgm(id, fallback) {
    if (!has(id) && fallback && has(fallback)) id = fallback;
    want = id;
    if (!ctx || id === curId) return;
    curId = id;
    const my = ++token;
    if (cur) { const old = cur; ramp(old.g, 0, 0.4); setTimeout(() => { try { old.src.stop(); } catch (e) {} }, 450); cur = null; }
    if (!has(id)) return;
    load(id).then(buf => {
      if (!buf || my !== token) return;
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(bgmGain); src.start(); ramp(g, 1, 0.6);
      cur = { src, g };
    });
  }
  function se(id, isJingle = false) {
    if (!ctx || !has(id)) return;
    load(id).then(buf => {
      if (!buf) return;
      const src = ctx.createBufferSource(); src.buffer = buf;
      src.connect(isJingle ? jingleGain : seGain); src.start();
      if (isJingle && cur) { ramp(cur.g, 0.25, 0.15); src.onended = () => cur && ramp(cur.g, 1, 0.5); }
    });
  }
  function applyVol() { if (!ctx) return; bgmGain.gain.value = vol.bgm; jingleGain.gain.value = vol.bgm; seGain.gain.value = vol.se; }
  function setVol(k, v) { vol[k] = v; try { localStorage.setItem('himatsubushi_volume', JSON.stringify(vol)); } catch (e) {} applyVol(); }
  function unlock() {
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      bgmGain = ctx.createGain(); seGain = ctx.createGain(); jingleGain = ctx.createGain();
      [bgmGain, seGain, jingleGain].forEach(g => g.connect(ctx.destination));
      applyVol();
    }
    if (ctx.state === 'suspended') ctx.resume();
    if (!unlocked) { unlocked = true; if (want) { const w = want; curId = null; bgm(w); } }
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { capture: true }));
  // アプリを切り替えたら止め、戻ったら再開
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });
  return { bgm, se, jingle: id => se(id, true), setVol, vol, refresh: () => { if (want && ctx) { const w = want; curId = null; bgm(w); } } };
})();
function floorBgm() { const t = Math.floor((S.floor - 1) / 100) + 1; Sound.bgm(`bgm_floor_${pad(t, 2)}`, 'bgm_floor_01'); }

const stars = n => '★'.repeat(n);
const attrBadge = a => `<span class="attr a-${a}">${a}</span>`;

// ====== 乱数・小物 ======
const rnd = () => Math.random();
const pick = a => a[Math.floor(rnd() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ====== セーブ通信 ======
async function api(action, payload) {
  if (LOCAL_MODE) return localApi(action, payload);
  const res = await fetch(CONFIG.API_URL, { method: 'POST', body: JSON.stringify({ action, ...payload }) });
  return res.json();
}
function localApi(action, { name, password, data }) {
  const db = JSON.parse(localStorage.getItem('himatsubushi_local_db') || '{}');
  if (action === 'ranking') {
    const list = Object.values(db).map(r => ({ name: r.name, floor: (JSON.parse(r.data || '{}').maxFloor) || 1, at: r.at || 0 })).sort((a, b) => b.floor - a.floor || a.at - b.at);
    const rankOf = f => 1 + list.filter(x => x.floor > f).length;
    const k = String(name).normalize('NFKC').toLowerCase().trim();
    const mine = list.find(x => x.name.normalize('NFKC').toLowerCase().trim() === k);
    return Promise.resolve({ ok: true, top: list.slice(0, 5).map(x => ({ ...x, rank: rankOf(x.floor) })), me: mine ? { ...mine, rank: rankOf(mine.floor) } : null, total: list.length });
  }
  const key = String(name).normalize('NFKC').toLowerCase().trim();
  const rec = db[key];
  let out;
  if (action === 'register') {
    if (rec) out = { ok: false, error: 'name_taken' };
    else { db[key] = { name: name.trim(), password, data, at: Date.now() }; out = { ok: true }; }
  } else if (!rec || rec.password !== password) out = { ok: false, error: 'wrong_name_or_password' };
  else if (action === 'login') out = { ok: true, data: rec.data };
  else if (action === 'save') { rec.data = data; rec.at = Date.now(); out = { ok: true }; }
  localStorage.setItem('himatsubushi_local_db', JSON.stringify(db));
  return Promise.resolve(out);
}
const ERR = { name_taken: 'その名前はもう使われています', wrong_name_or_password: '名前かパスワードが違います', bad_name: '名前を1〜20文字で入れてください', bad_password: 'パスワードは4文字以上にしてください', bad_data: 'セーブデータが大きすぎます' };

// ====== 状態 ======
let S = null;            // セーブされる中身
let session = null;      // { name, password }
let dirty = false;

function newState() {
  return { v: 1, floor: 1, maxFloor: 1, coins: 0, chars: {}, weapons: {}, party: [], hpmp: {}, status: {}, dex: { e: [] }, savedAt: Date.now(), lastTick: Date.now() };
}

// ====== ステータス計算 ======
function charStats(id) {
  const c = CHAR[id], o = S.chars[id], b = JOB[c.job];
  const m = (1 + 0.05 * (o.lv - 1)) * CONFIG.STAR_MUL[c.star] * (1 + 0.05 * o.totsu);
  const st = {}; for (const k in b) st[k] = Math.round(b[k] * m);
  if (o.weapon && S.weapons[o.weapon] !== undefined) {
    const w = WEAP[o.weapon];
    const pow = Math.round(CONFIG.WEAPON_POW[w.star] * (1 + 0.1 * S.weapons[o.weapon]));
    if (PHYS_JOBS.includes(c.job)) st.atk += pow; else st.mag += pow;
  }
  return st;
}
const expNeed = lv => Math.floor(CONFIG.EXP_BASE * Math.pow(lv, CONFIG.EXP_POW));
function hpmp(id) {
  const st = charStats(id);
  if (!S.hpmp[id]) S.hpmp[id] = [st.hp, st.mp];
  const v = S.hpmp[id];
  v[0] = clamp(v[0], 0, st.hp); v[1] = clamp(v[1], 0, st.mp);
  return { hp: v[0], mp: v[1], maxhp: st.hp, maxmp: st.mp };
}

// ====== 時間回復 ======
function regen() {
  const now = Date.now();
  const dt = now - (S.lastTick || now);
  S.lastTick = now;
  if (dt <= 0) return;
  const r = dt / CONFIG.REGEN_FULL_MS;
  for (const id of Object.keys(S.chars)) {
    const h = hpmp(id);
    S.hpmp[id][0] = Math.min(h.maxhp, h.hp + h.maxhp * r);
    S.hpmp[id][1] = Math.min(h.maxmp, h.mp + h.maxmp * r);
  }
}

// ====== ガチャ ======
function rollStar(min = 1) {
  const pool = CONFIG.RATES.filter(([s]) => s >= min);
  const total = pool.reduce((a, [, p]) => a + p, 0);
  let x = rnd() * total;
  for (const [s, p] of pool) { if ((x -= p) < 0) return s; }
  return pool[pool.length - 1][0];
}
function rollOne(forceKind = null, minStar = 1) {
  const kind = forceKind || (rnd() < CONFIG.CHAR_RATE ? 'char' : 'weapon');
  const star = rollStar(minStar);
  const list = (kind === 'char' ? D.chars : D.weapons).filter(x => x.star === star);
  return { kind, id: pick(list).id };
}
function rollFirst11() {
  const res = [rollOne('char', 3), rollOne('weapon', 3)];
  for (let i = 0; i < 9; i++) res.push(rollOne());
  return res.sort(() => rnd() - 0.5);
}
function grant(item) {   // 入手処理。結果の表示用ラベルを返す
  if (item.kind === 'char') {
    const o = S.chars[item.id];
    if (!o) { S.chars[item.id] = { lv: CHAR[item.id].lv, exp: 0, totsu: 0, weapon: null }; return 'NEW'; }
    if (o.totsu < CONFIG.MAX_TOTSU) { o.totsu++; return `${o.totsu}凸`; }
    S.coins += 1; return '凸MAX→コイン1';
  }
  const t = S.weapons[item.id];
  if (t === undefined) { S.weapons[item.id] = 0; return 'NEW'; }
  if (t < CONFIG.MAX_TOTSU) { S.weapons[item.id] = t + 1; return `${t + 1}凸`; }
  S.coins += 1; return '凸MAX→コイン1';
}
function gachaCardHTML(item, label) {
  const x = item.kind === 'char' ? CHAR[item.id] : WEAP[item.id];
  const art = item.kind === 'char' ? `<div class="face a-${x.attr}">${faceHTML(x)}</div>` : `<div class="icon">${weaponHTML(x)}</div>`;
  const sub = item.kind === 'char' ? `${x.job}` : `${x.job}用`;
  return `<div class="gcard r${x.star}"><div class="stars">${stars(x.star)}</div>${art}<div class="nm">${esc(x.name)}</div><div class="sub">${label || sub}</div></div>`;
}

// ====== 戦闘 ======
function attrMul(a, d) {
  const win = { 火: '風', 風: '土', 土: '水', 水: '火' };
  if ((a === '光' && d === '闇') || (a === '闇' && d === '光')) return 1.5;
  if (win[a] === d) return 1.5;
  if (win[d] === a) return 0.75;
  return 1;
}
function makeEnemy(e, floor) {
  const m = Math.pow(1 + (floor - 1) / CONFIG.ENEMY_STEP, CONFIG.ENEMY_POW);
  const boss = e.boss;
  const hp = Math.round(45 * m * (boss ? 3 : 1));
  return { side: 'e', ref: e, name: e.name, attr: e.attr, hp, maxhp: hp, mp: 0,
    atk: Math.round(10 * m * (boss ? 1.3 : 1)), mag: Math.round(10 * m), def: Math.round(4 * m), spd: Math.round(8 + Math.sqrt(floor)),
    buff: {}, status: {} };
}
function battle(floor, enemies) {
  const log = [];
  const theme = Math.floor((floor - 1) / 100);
  const allies = S.party.filter(id => S.chars[id]).map(id => {
    const st = charStats(id), h = hpmp(id), c = CHAR[id];
    return { side: 'a', id, name: c.name, job: c.job, attr: c.attr, ...st, maxhp: st.hp, maxmp: st.mp, hp: h.hp, mp: h.mp, buff: {}, status: { ...(S.status[id] || {}) } };
  });
  const alive = list => list.filter(x => x.hp > 0);
  const dmg = (atk, power, def, am) => Math.max(1, Math.round((atk * power - def / 2) * am * (0.9 + rnd() * 0.2)));
  let turn = 0;
  while (alive(allies).length && alive(enemies).length && turn < CONFIG.TURN_LIMIT) {
    turn++;
    const order = [...alive(allies), ...alive(enemies)].sort((a, b) => b.spd - a.spd + (rnd() - 0.5));
    for (const u of order) {
      if (u.hp <= 0) continue;
      if (!alive(allies).length || !alive(enemies).length) break;
      // 状態異常
      if (u.status.poison) {
        const p = Math.max(1, Math.round(u.maxhp * 0.05)); u.hp = Math.max(0, u.hp - p);
        log.push([`${u.name}は毒で${p}のダメージ`, 'bad']);
        if (--u.status.poison <= 0) delete u.status.poison;
        if (u.hp <= 0) { log.push([`${u.name}は倒れた`, 'bad']); continue; }
      }
      if (u.status.para) {
        const stop = rnd() < 0.25;
        if (--u.status.para <= 0) delete u.status.para;
        if (stop) { log.push([`${u.name}はしびれて動けない`, 'dim']); continue; }
      }
      for (const k in u.buff) if (--u.buff[k].t <= 0) delete u.buff[k];
      if (u.side === 'a') allyAct(u); else enemyAct(u);
    }
  }
  function allyAct(u) {
    const foes = alive(enemies), mates = alive(allies);
    const target = foes.reduce((a, b) => (a.hp < b.hp ? a : b));
    const atk = u.atk * (u.buff.song ? 1.2 : 1);
    const hit = (power, useMag = false, crit = 0.1) => {
      let d = dmg(useMag ? u.mag : atk, power, target.def, attrMul(u.attr, target.attr));
      const c = rnd() < crit; if (c) d = Math.round(d * 1.5);
      target.hp = Math.max(0, target.hp - d);
      return { d, c };
    };
    const say = (s, cls = '') => log.push([s, cls]);
    const kill = () => { if (target.hp <= 0) say(`${target.name}をたおした`, 'good'); };
    const use = cost => { if (u.mp >= cost) { u.mp -= cost; return true; } return false; };
    switch (u.job) {
      case '戦士': if (use(5)) { const r = hit(1.8); say(`${u.name}の強打！ ${target.name}に${r.d}${r.c ? '（会心）' : ''}`); kill(); return; } break;
      case '魔法使い': if (use(6)) { const r = hit(1.6, true); say(`${u.name}の${u.attr}の魔法！ ${target.name}に${r.d}`); kill(); return; } break;
      case '僧侶': if (use(5)) { const a = hit(0.8), b = target.hp > 0 ? hit(0.8) : { d: 0 }; say(`${u.name}の連撃！ ${target.name}に${a.d}+${b.d}`); kill(); return; } break;
      case '弓使い': if (use(4)) { const r = hit(1.3, false, 0.4); say(`${u.name}の狙い撃ち！ ${target.name}に${r.d}${r.c ? '（会心）' : ''}`); kill(); return; } break;
      case '騎士': if (!u.buff.cover && use(8)) { u.buff.cover = { t: 3 }; say(`${u.name}は仲間をかばっている`); return; } break;
      case '白魔道士': {
        const sick = mates.find(m => m.status.poison || m.status.para);
        if (sick && use(5)) { sick.status = {}; say(`${u.name}の状態回復！ ${sick.name}が元気になった`, 'good'); return; }
        const low = mates.reduce((a, b) => (a.hp / a.maxhp < b.hp / b.maxhp ? a : b));
        if (low.hp / low.maxhp < 0.6 && use(8)) { const h = Math.round(u.mag * 2); low.hp = Math.min(low.maxhp, low.hp + h); say(`${u.name}のヒール！ ${low.name}のHPが${h}回復`, 'good'); return; }
        break;
      }
      case '黒魔道士': if (!target.buff.weak && use(6)) { target.buff.weak = { t: 3 }; say(`${u.name}の弱体化！ ${target.name}の攻撃が下がった`); return; } break;
      case '歌姫': if (!mates.every(m => m.buff.song) && use(8)) { mates.forEach(m => (m.buff.song = { t: 3 })); say(`${u.name}の応援歌！ 味方の攻撃が上がった`); return; } break;
    }
    const usesMag = !PHYS_JOBS.includes(u.job);
    const r = hit(1, usesMag);
    say(`${u.name}の攻撃 ${target.name}に${r.d}${r.c ? '（会心）' : ''}`); kill();
  }
  function enemyAct(u) {
    const mates = alive(allies);
    const tank = mates.find(m => m.buff.cover);
    const t = tank || pick(mates);
    let d = dmg(u.atk * (u.buff.weak ? 0.8 : 1), 1, t.def, attrMul(u.attr, t.attr));
    if (tank) d = Math.round(d * 0.7);
    t.hp = Math.max(0, t.hp - d);
    log.push([`${u.name}の攻撃 ${t.name}に${d}`, 'bad']);
    if (t.hp > 0) {
      if (POISON_THEMES.includes(theme) && rnd() < 0.2 && !t.status.poison) { t.status.poison = 3; log.push([`${t.name}は毒になった`, 'bad']); }
      if (PARA_THEMES.includes(theme) && rnd() < 0.2 && !t.status.para) { t.status.para = 3; log.push([`${t.name}はまひした`, 'bad']); }
    } else log.push([`${t.name}は倒れた`, 'bad']);
  }
  // 結果を保存側へ戻す
  for (const a of allies) { S.hpmp[a.id] = [a.hp, a.mp]; if (Object.keys(a.status).length) S.status[a.id] = a.status; else delete S.status[a.id]; }
  const win = !alive(enemies).length;
  const wiped = !alive(allies).length;
  return { win, wiped, log, enemies };
}
function gainExp(amount) {
  const ups = [];
  for (const id of S.party) {
    const o = S.chars[id]; if (!o || S.hpmp[id][0] <= 0 || o.lv >= CONFIG.MAX_LV) continue;
    o.exp += amount;
    while (o.lv < CONFIG.MAX_LV && o.exp >= expNeed(o.lv)) { o.exp -= expNeed(o.lv); o.lv++; ups.push(id); }
  }
  return [...new Set(ups)];
}

// ====== 階を進める ======
let busy = false;
async function nextFloor() {
  if (busy) return;
  regen();
  if (!S.party.some(id => hpmp(id).hp >= 1)) { toast('全員動けない…回復を待とう'); return; }
  busy = true; $('#btn-next').disabled = true;
  const f = S.floor;
  const theme = Math.floor((f - 1) / 100);
  logClear();
  let kind;
  if (f % 100 === 0) kind = 'boss';
  else { const r = rnd() * 100; const R = CONFIG.EVENT_RATES; kind = r < R.monster ? 'monster' : r < R.monster + R.treasure ? 'treasure' : 'fountain'; }
  addLog(`— ${f}階 —`, 'dim');
  Sound.se('se_step');

  if (kind === 'treasure') {
    showEvent(`<div class="actor">${eventHTML(1)}<div class="nm">宝箱</div></div>`);
    Sound.se('se_chest'); setTimeout(() => Sound.se('se_coin'), 400);
    S.coins += CONFIG.COIN_TREASURE; addLog(`宝箱を開けた！ コイン${CONFIG.COIN_TREASURE}`, 'gold');
    advance();
  } else if (kind === 'fountain') {
    showEvent(`<div class="actor">${eventHTML(2)}<div class="nm">魔法の泉</div></div>`);
    for (const id of Object.keys(S.chars)) { const h = hpmp(id); S.hpmp[id] = [h.maxhp, h.maxmp]; delete S.status[id]; }
    Sound.se('se_fountain');
    addLog('魔法の泉で全員のHP・MPと状態が回復した', 'good');
    advance();
  } else {
    const pool = D.enemies.filter(e => e.theme === theme && e.boss === (kind === 'boss'));
    const n = kind === 'boss' ? 1 : 1 + Math.floor(rnd() * 3);
    const foes = Array.from({ length: n }, () => makeEnemy(pick(pool), f));
    showEvent(foes.map((e, i) => `<div class="actor ${e.ref.boss ? 'boss' : ''}" id="foe${i}">${enemyHTML(e.ref)}<div class="nm">${attrBadge(e.attr)} ${esc(e.name)}</div></div>`).join(''));
    if (kind === 'boss') { addLog(`ボス ${foes[0].name} があらわれた！`, 'bad'); Sound.se('se_boss_appear'); Sound.bgm(f >= CONFIG.TOP_FLOOR ? 'bgm_lastboss' : 'bgm_boss'); }
    else Sound.se('se_encounter');
    const r = battle(f, foes);
    foes.forEach(e => { if (e.hp <= 0 && !S.dex.e.includes(e.ref.id)) S.dex.e.push(e.ref.id); });   // 倒した敵を図鑑へ
    await playLog(r.log, foes);
    if (r.win) {
      let coins = 0; foes.forEach(() => { if (rnd() < CONFIG.COIN_DROP) coins++; });
      S.coins += coins;
      Sound.jingle(kind === 'boss' ? 'jingle_boss_victory' : 'jingle_victory');
      if (coins) setTimeout(() => Sound.se('se_coin'), 300);
      const exp = Math.round((3 + f) * n * (kind === 'boss' ? 5 : 1) * CONFIG.EXP_GAIN);
      const ups = gainExp(exp);
      addLog(`勝利！ 経験値${exp}${coins ? `  コイン${coins}` : ''}`, 'gold');
      if (ups.length) setTimeout(() => Sound.jingle('jingle_levelup'), kind === 'boss' ? 1500 : 900);
      ups.forEach(id => addLog(`${CHAR[id].name}はLv${S.chars[id].lv}になった`, 'good'));
      advance();
    } else if (r.wiped) {
      Sound.jingle('jingle_wipe');
      addLog('全滅してしまった… 1階に戻される', 'bad');
      S.floor = 1;
    } else {
      addLog('決着がつかず、ひとまず引き返した', 'dim');
    }
  }
  dirty = true;
  renderTower();
  if (kind === 'boss') floorBgm();
  busy = false; $('#btn-next').disabled = false;
}
function advance() {
  advanceCore();
  if (S.floor % 10 === 0) autoSave();   // 10階ごとに自動セーブ
}
function advanceCore() {
  if (S.floor >= CONFIG.TOP_FLOOR) { addLog('最上階を制覇した！ おめでとう！', 'gold'); Sound.jingle('jingle_clear'); S.maxFloor = CONFIG.TOP_FLOOR; return; }
  S.floor++; S.maxFloor = Math.max(S.maxFloor, S.floor);
}
function eventHTML(n) {
  const p = imgPath('event', n);
  return p ? `<img src="${p}" alt="">` : `<div class="ph" style="background:#fff;border:1.5px solid #111;border-radius:12%;font-size:22px">${n === 1 ? '宝箱' : '泉'}</div>`;
}

// ====== 表示 ======
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-' + id));
  if (id !== 'main') Sound.bgm(id === 'first' ? 'bgm_gacha' : 'bgm_title', 'bgm_title');
}
function showTab(t) {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.id === 'tab-' + t));
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === (t === 'dex' ? 'settings' : t)));
  if (t === 'tower') floorBgm(); else if (t === 'gacha') Sound.bgm('bgm_gacha'); else Sound.bgm('bgm_party');
  if (t === 'party') renderParty();
  if (t === 'menu') renderMenu();
  if (t === 'tower') renderTower();
  if (t === 'gacha') updateGachaButtons();
  if (t === 'settings') renderSettings();
}
function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 1800); }
function logClear() { $('#log').innerHTML = ''; }
function addLog(s, cls = '') { const p = document.createElement('p'); p.className = cls; p.textContent = s; $('#log').appendChild(p); $('#log').scrollTop = 1e9; }
function showEvent(html) { $('#stage-event').innerHTML = html; }
function logSound(s, cls) {
  if (/まひ|しびれ/.test(s)) return 'se_paralyze';
  if (/毒/.test(s)) return 'se_poison';
  if (/たおした/.test(s)) return 'se_enemy_down';
  if (/倒れた/.test(s)) return 'se_ally_down';
  if (/ヒール|状態回復/.test(s)) return 'se_heal';
  if (/応援歌|かばって/.test(s)) return 'se_buff';
  if (/弱体化/.test(s)) return 'se_debuff';
  if (/会心/.test(s)) return 'se_critical';
  if (/魔法/.test(s)) return 'se_magic';
  if (cls === 'bad') return 'se_damage';
  return 'se_attack';
}
async function playLog(lines, foes) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const step = Math.max(40, Math.min(160, 2400 / Math.max(1, lines.length)));
  for (const [s, cls] of lines) {
    addLog(s, cls);
    Sound.se(logSound(s, cls));
    if (cls === 'bad') $('#stage-party').classList.add('hit'); else document.querySelectorAll('#stage-event .actor').forEach(a => a.classList.add('hit'));
    await wait(step);
    document.querySelectorAll('.hit').forEach(a => a.classList.remove('hit'));
  }
  foes.forEach((e, i) => { if (e.hp <= 0) $('#foe' + i)?.classList.add('dead'); });
}
function renderHud() {
  $('#hud-floor').textContent = S.floor;
  $('#hud-coin').textContent = S.coins;
  const t = D.themes[Math.floor((S.floor - 1) / 100)];
  $('#hud-theme').textContent = t ? t.name : '';
}
function renderStage() {
  const ti = Math.floor((S.floor - 1) / 100);
  const v = Math.floor(((S.floor - 1) % 100) / 5);   // 5階ごとの差分 0〜19
  const bg = $('#stage-bg');
  const p = imgPath('bg', ti + 1);
  const hue = Math.round(ti * 37) % 360;
  bg.style.backgroundImage = p ? `url(${p})` : `repeating-linear-gradient(0deg,#fff 0 38px,#eee 38px 39px),linear-gradient(#fff,#fff)`;
  // 差分：時間帯（明るさ）と色味を5階ごとに少しずつ変える
  const bright = 1 - 0.35 * Math.abs(Math.sin(v / 19 * Math.PI));
  bg.style.filter = p ? `brightness(${bright.toFixed(2)})` : `brightness(${(0.88 + bright * 0.12).toFixed(2)})`;
}
function renderPartyBar() {
  $('#stage-party').innerHTML = S.party.map(id => {
    const c = CHAR[id], h = hpmp(id), st = S.status[id] || {};
    const sts = (st.poison ? '毒 ' : '') + (st.para ? 'まひ' : '');
    return `<div class="pmem ${h.hp < 1 ? 'dead' : ''}"><div class="face a-${c.attr}">${faceHTML(c)}</div><div class="info">
      <div class="nm">${esc(c.name)} <small>Lv${S.chars[id].lv}</small></div>
      <div class="bar"><i style="width:${(h.hp / h.maxhp * 100).toFixed(1)}%"></i></div>
      <div class="bar mp"><i style="width:${(h.mp / h.maxmp * 100).toFixed(1)}%"></i></div>
      <div class="st">${sts}</div></div></div>`;
  }).join('');
}
function renderTower() { if (!S) return; renderHud(); renderStage(); renderPartyBar(); }

// --- 編成 ---
let selSlot = null;
function charCardHTML(id) {
  const c = CHAR[id], o = S.chars[id];
  return `<div class="card ${S.party.includes(+id) ? 'inparty' : ''}" data-cid="${id}">${attrBadge(c.attr)}${o.totsu ? `<span class="badge">${o.totsu}凸</span>` : ''}
    <div class="face">${faceHTML(c)}</div><div class="stars">${stars(c.star)}</div><div class="nm">${esc(c.name)}</div><div class="sub">${c.job} Lv${o.lv}</div></div>`;
}
function renderParty() {
  const slots = [0, 1, 2].map(i => {
    const id = S.party[i];
    if (!id) return `<div class="slot ${selSlot === i ? 'sel' : ''}" data-slot="${i}"><div class="sub" style="margin-top:40px">空き</div></div>`;
    const c = CHAR[id], o = S.chars[id], w = o.weapon ? WEAP[o.weapon] : null;
    return `<div class="slot ${selSlot === i ? 'sel' : ''}" data-slot="${i}"><div class="face">${faceHTML(c)}</div><div class="nm">${attrBadge(c.attr)} ${esc(c.name)}</div><div class="sub">${c.job} Lv${o.lv}</div><div class="sub">${w ? '🗡' + esc(w.name) : '武器なし'}</div></div>`;
  }).join('');
  $('#party-slots').innerHTML = slots;
  const ids = Object.keys(S.chars).map(Number);
  const key = $('#sort-chars').value;
  ids.sort((a, b) => key === 'star' ? CHAR[b].star - CHAR[a].star || a - b : key === 'lv' ? S.chars[b].lv - S.chars[a].lv : key === 'job' ? CHAR[a].job.localeCompare(CHAR[b].job) || a - b : a - b);
  $('#char-list').innerHTML = ids.map(charCardHTML).join('');
  $('#owned-count').textContent = `${ids.length}/${D.chars.length}`;
  renderDetail();
}
function renderDetail() {
  const box = $('#party-detail');
  const id = selSlot !== null ? S.party[selSlot] : null;
  if (!id) { box.classList.toggle('show', selSlot !== null); box.innerHTML = selSlot !== null ? '下の一覧から入れるキャラを選んでください' : ''; return; }
  const c = CHAR[id], o = S.chars[id], st = charStats(id), h = hpmp(id);
  const w = o.weapon ? WEAP[o.weapon] : null;
  box.classList.add('show');
  box.innerHTML = `<b>${stars(c.star)} ${esc(c.name)}</b>（${c.job}・${c.attr}属性）Lv${o.lv} ${o.totsu}凸<br>
    <span class="note">次のLvまで ${o.lv >= CONFIG.MAX_LV ? '—' : expNeed(o.lv) - o.exp}</span>
    <div class="stats"><span>HP ${Math.floor(h.hp)}/${st.hp}</span><span>MP ${Math.floor(h.mp)}/${st.mp}</span><span>素早さ ${st.spd}</span><span>攻撃 ${st.atk}</span><span>魔力 ${st.mag}</span><span>防御 ${st.def}</span></div>
    武器：${w ? `${stars(w.star)} ${esc(w.name)}（${S.weapons[w.id]}凸）` : 'なし'}<br>
    <div class="row"><button class="btn ghost" id="btn-equip">武器を変える</button><button class="btn ghost" id="btn-remove">外す</button></div>`;
  $('#btn-equip').onclick = () => openWeaponPicker(id);
  $('#btn-remove').onclick = () => { if (S.party.length <= 1) { toast('1人は必要です'); return; } S.party.splice(selSlot, 1); selSlot = null; dirty = true; renderParty(); };
}
function openWeaponPicker(cid) {
  const c = CHAR[cid];
  const owned = Object.keys(S.weapons).map(Number).filter(w => WEAP[w].job === c.job).sort((a, b) => WEAP[b].star - WEAP[a].star || S.weapons[b] - S.weapons[a]);
  const holder = w => Object.keys(S.chars).find(k => S.chars[k].weapon === w);
  const items = owned.map(w => {
    const x = WEAP[w], h = holder(w);
    return `<button class="witem ${S.chars[cid].weapon === w ? 'on' : ''}" data-wid="${w}"><div class="icon">${weaponHTML(x)}</div><div><div class="stars">${stars(x.star)}</div>${esc(x.name)}（${S.weapons[w]}凸）${h && +h !== cid ? `<div class="note" style="margin:0">${esc(CHAR[h].name)}が装備中</div>` : ''}</div></button>`;
  }).join('');
  openModal(`<h3>${esc(c.name)}の武器（${c.job}用）</h3>${owned.length ? `<div class="wlist">${items}</div>` : '<p class="note">この職業の武器をまだ持っていません</p>'}<button class="btn ghost" id="wclose" style="width:100%">とじる</button>`);
  document.querySelectorAll('.witem').forEach(b => b.onclick = () => {
    const w = +b.dataset.wid, h = holder(w);
    if (h) S.chars[h].weapon = null;
    S.chars[cid].weapon = w; dirty = true; Sound.se('se_equip'); closeModal(); renderParty();
  });
  $('#wclose').onclick = closeModal;
}
function openModal(html) { $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }

// --- ガチャ ---
function doGacha(n) {
  const cost = n === 1 ? CONFIG.GACHA_COST_1 : CONFIG.GACHA_COST_11;
  if (S.coins < cost) { toast('コインが足りません'); return; }
  S.coins -= cost;
  const items = Array.from({ length: n }, () => rollOne());
  gachaSound(items);
  $('#gacha-result').innerHTML = items.map((it, i) => gachaCardHTML(it, grant(it)).replace('class="gcard', `style="animation-delay:${i * 60}ms" class="gcard`)).join('');
  autoFillParty();
  dirty = true; renderHud(); updateGachaButtons();
}
function gachaSound(items) {
  Sound.se('se_gacha_roll');
  const top = Math.max(...items.map(it => (it.kind === 'char' ? CHAR[it.id] : WEAP[it.id]).star));
  if (top >= 5) setTimeout(() => Sound.jingle('jingle_star5'), 700); else if (top >= 4) setTimeout(() => Sound.se('se_gacha_rare'), 700);
}
function updateGachaButtons() { $('#gacha-1').disabled = S.coins < CONFIG.GACHA_COST_1; $('#gacha-11').disabled = S.coins < CONFIG.GACHA_COST_11; }
function autoFillParty() {
  if (S.party.length >= 3) return;
  const rest = Object.keys(S.chars).map(Number).filter(id => !S.party.includes(id)).sort((a, b) => CHAR[b].star - CHAR[a].star || S.chars[b].lv - S.chars[a].lv);
  while (S.party.length < 3 && rest.length) S.party.push(rest.shift());
}
function autoEquip() {
  for (const id of S.party) {
    if (S.chars[id].weapon) continue;
    const used = new Set(Object.values(S.chars).map(o => o.weapon));
    const best = Object.keys(S.weapons).map(Number).filter(w => WEAP[w].job === CHAR[id].job && !used.has(w)).sort((a, b) => WEAP[b].star - WEAP[a].star)[0];
    if (best) S.chars[id].weapon = best;
  }
}

// --- 2000階到達の星 ---
const CLEAR_MARK = '★';
const withStar = (name, floor) => esc(name) + (floor >= CONFIG.TOP_FLOOR ? ` <span class="clear-star" title="2000階到達">${CLEAR_MARK}</span>` : '');

// --- ランキング ---
async function openRanking() {
  openModal('<h3>ランキング</h3><p class="note">読み込み中…</p>');
  let r;
  try { r = await api('ranking', { name: session.name }); } catch (e) { r = null; }
  if (!r || !r.ok) { openModal('<h3>ランキング</h3><p class="note">読み込めませんでした。電波の良い所でもう一度試してください。</p><button class="btn ghost" id="rk-close" style="width:100%">とじる</button>'); $('#rk-close').onclick = closeModal; return; }
  const row = x => `<div class="rk-row ${r.me && x.name === r.me.name ? 'me' : ''}"><b class="rk-no">${x.rank}位</b><span class="rk-nm">${withStar(x.name, x.floor)}</span><span class="rk-fl">${x.floor}階</span></div>`;
  const me = r.me ? `<div class="rk-me"><div class="note" style="margin:0">あなたの順位</div>${row(r.me)}<div class="note" style="margin:0;text-align:right">全${r.total}人中</div></div>`
                  : '<p class="note">まだランキングに記録がありません。セーブすると載ります。</p>';
  openModal(`<h3>ランキング（最高到達階）</h3><div class="rk-list">${r.top.map(row).join('') || '<p class="note">まだ誰もいません</p>'}</div>${me}
    <p class="note">セーブした時点の記録で集計しています。</p><button class="btn ghost" id="rk-close" style="width:100%">とじる</button>`);
  $('#rk-close').onclick = closeModal;
}

// --- 図鑑 ---
const ENEMY = Object.fromEntries(D.enemies.map(e => [e.id, e]));
let dexKind = 'char', dexStar = 0;
function enemyFloors(e) { const lo = e.theme * 100 + 1, hi = e.theme * 100 + 100; return e.boss ? `${hi}階（ボス）` : `${lo}〜${hi - 1}階`; }
function renderDex() {
  const own = { char: id => !!S.chars[id], weapon: id => S.weapons[id] !== undefined, enemy: id => S.dex.e.includes(id) }[dexKind];
  let list = dexKind === 'char' ? D.chars : dexKind === 'weapon' ? D.weapons : D.enemies;
  const total = list.length, got = list.filter(x => own(x.id)).length;
  if (dexKind !== 'enemy' && dexStar) list = list.filter(x => x.star === dexStar);
  document.querySelectorAll('#dex-kind button').forEach(b => b.classList.toggle('on', b.dataset.kind === dexKind));
  document.querySelectorAll('#dex-star button').forEach(b => b.classList.toggle('on', +b.dataset.star === dexStar));
  $('#dex-star').style.display = dexKind === 'enemy' ? 'none' : '';
  $('#dex-count').textContent = `${got} / ${total}`;
  let html = '', lastTheme = -1;
  for (const x of list) {
    if (dexKind === 'enemy' && x.theme !== lastTheme) { lastTheme = x.theme; html += `<div class="dex-head">${x.theme * 100 + 1}〜${x.theme * 100 + 100}階　${esc(D.themes[x.theme].name)}</div>`; }
    const ok = own(x.id);
    const art = dexKind === 'char' ? faceHTML(x) : dexKind === 'weapon' ? weaponHTML(x) : enemyHTML(x);
    html += `<button class="dex-item ${ok ? '' : 'unknown'}" data-id="${x.id}"><div class="dex-art">${art}</div><div class="dex-no">No.${pad(x.id, 3)}</div><div class="nm">${ok ? esc(x.name) : '？？？'}</div></button>`;
  }
  $('#dex-grid').innerHTML = html;
  $('#dex-grid').querySelectorAll('img').forEach(i => i.loading = 'lazy');
}
function openDexDetail(id) {
  const ok = { char: () => !!S.chars[id], weapon: () => S.weapons[id] !== undefined, enemy: () => S.dex.e.includes(id) }[dexKind]();
  if (!ok) { openModal(`<h3>No.${pad(id, 3)} ？？？</h3><p class="note">${dexKind === 'enemy' ? 'まだ倒していません。' : 'まだ持っていません。'}</p><button class="btn ghost" id="dx-close" style="width:100%">とじる</button>`); $('#dx-close').onclick = closeModal; return; }
  let art, info;
  if (dexKind === 'char') {
    const c = CHAR[id], o = S.chars[id];
    art = faceHTML(c);
    info = `<div class="stars">${stars(c.star)}</div><h3>${esc(c.name)}</h3><div class="kv"><span>職業</span><b>${c.job}</b></div><div class="kv"><span>属性</span><b>${attrBadge(c.attr)} ${c.attr}</b></div><div class="kv"><span>初期Lv</span><b>${c.lv}</b></div><div class="kv"><span>今のLv・凸</span><b>Lv${o.lv}・${o.totsu}凸</b></div>`;
  } else if (dexKind === 'weapon') {
    const w = WEAP[id];
    art = weaponHTML(w);
    info = `<div class="stars">${stars(w.star)}</div><h3>${esc(w.name)}</h3><div class="kv"><span>種類</span><b>${w.type}</b></div><div class="kv"><span>装備できる職業</span><b>${w.job}</b></div><div class="kv"><span>凸</span><b>${S.weapons[id]}凸</b></div>`;
  } else {
    const e = ENEMY[id];
    art = enemyHTML(e);
    info = `<h3>${esc(e.name)}${e.boss ? '（ボス）' : ''}</h3><div class="kv"><span>属性</span><b>${attrBadge(e.attr)} ${e.attr}</b></div><div class="kv"><span>出る場所</span><b>${esc(D.themes[e.theme].name)}</b></div><div class="kv"><span>出る階</span><b>${enemyFloors(e)}</b></div>`;
  }
  openModal(`<div class="dex-big">${art}</div><div class="dex-no" style="text-align:center">No.${pad(id, 3)}</div>${info}<button class="btn ghost" id="dx-close" style="width:100%;margin-top:12px">とじる</button>`);
  $('#dx-close').onclick = closeModal;
}

// --- メニュー ---
function renderMenu() {
  $('#menu-name').innerHTML = withStar(session.name, S.maxFloor);
  $('#menu-max').textContent = S.maxFloor + '階';
  $('#menu-saved').textContent = S.savedAt ? new Date(S.savedAt).toLocaleString('ja-JP') : 'まだ';
}
// --- 自動セーブ（10階ごと） ---
let autoSaving = false;
async function autoSave() {
  if (autoSaving || !session) return;
  autoSaving = true;
  const el = $('#autosave');
  el.textContent = 'AutoSave'; el.classList.remove('ng'); el.classList.add('show');
  const prev = S.savedAt;
  try {
    regen();
    S.savedAt = Date.now();
    const r = await api('save', { name: session.name, password: session.password, data: JSON.stringify(S) });
    if (r.ok) dirty = false; else { S.savedAt = prev; el.textContent = 'AutoSave 失敗'; el.classList.add('ng'); }
  } catch (e) { S.savedAt = prev; el.textContent = 'AutoSave 失敗'; el.classList.add('ng'); }
  setTimeout(() => el.classList.remove('show'), 1500);
  autoSaving = false;
}
async function save() {
  regen();
  const btn = $('#btn-save'); btn.disabled = true; $('#save-msg').textContent = 'セーブ中…';
  try {
    const prev = S.savedAt;
    S.savedAt = Date.now();
    const r = await api('save', { name: session.name, password: session.password, data: JSON.stringify(S) });
    if (r.ok) { dirty = false; Sound.se('se_save'); $('#save-msg').textContent = 'セーブしました'; renderMenu(); }
    else { S.savedAt = prev; $('#save-msg').textContent = ERR[r.error] || 'セーブに失敗しました'; }
  } catch (e) { $('#save-msg').textContent = '通信に失敗しました。電波の良い所でもう一度試してください'; }
  btn.disabled = false;
}

// ====== 登録・ログイン・最初の11連 ======
let authMode = 'register';
let first = null;
function openAuth(mode) {
  authMode = mode;
  $('#auth-title').textContent = mode === 'register' ? 'はじめから' : 'つづきから';
  $('#auth-note').textContent = mode === 'register' ? 'パスワードを忘れると続きから遊べません。忘れないようにメモしてください。' : '';
  $('#auth-err').textContent = '';
  showScreen('auth');
}
async function submitAuth() {
  const name = $('#auth-name').value.trim(), password = $('#auth-pass').value;
  if (!name || name.length > 20) { $('#auth-err').textContent = ERR.bad_name; return; }
  if (password.length < 4) { $('#auth-err').textContent = ERR.bad_password; return; }
  const btn = $('#auth-ok'); btn.disabled = true; $('#auth-err').textContent = '通信中…';
  try {
    if (authMode === 'register') {
      S = newState();
      const r = await api('register', { name, password, data: JSON.stringify(S) });
      if (!r.ok) { $('#auth-err').textContent = ERR[r.error] || '登録できませんでした'; return; }
      session = { name, password };
      startFirstGacha();
    } else {
      const r = await api('login', { name, password });
      if (!r.ok) { $('#auth-err').textContent = ERR[r.error] || 'ログインできませんでした'; return; }
      session = { name, password };
      S = Object.assign(newState(), JSON.parse(r.data || '{}'));
      if (!S.dex || !Array.isArray(S.dex.e)) S.dex = { e: [] };
      if (!Object.keys(S.chars).length) { startFirstGacha(); return; }   // 11連の前に閉じた人
      enterGame();
    }
  } catch (e) { $('#auth-err').textContent = '通信に失敗しました'; }
  finally { btn.disabled = false; }
}
function startFirstGacha() { first = rollFirst11(); renderFirst(); showScreen('first'); gachaSound(first); }
function renderFirst() { $('#first-result').innerHTML = first.map((it, i) => gachaCardHTML(it).replace('class="gcard', `style="animation-delay:${i * 50}ms" class="gcard`)).join(''); }
async function acceptFirst() {
  first.forEach(grant);
  autoFillParty(); autoEquip();
  for (const id of Object.keys(S.chars)) hpmp(id);
  S.lastTick = Date.now();
  first = null;
  enterGame();
  await save();   // 最初の11連の結果はすぐセーブ
}
function enterGame() {
  regen();
  showScreen('main'); showTab('tower');
  logClear(); addLog(`${session.name}さん、ようこそ。${S.floor}階から再開します`, 'dim');
  showEvent('');
  updateGachaButtons();
}
function refreshAll() { if (S && $('#scr-main').classList.contains('active')) { renderTower(); } }

// ====== 設定（画面の色） ======
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('himatsubushi_theme', t); } catch (e) {}
  document.querySelector('meta[name=theme-color]').content = t === 'night' ? '#15131c' : '#f5efe3';
  renderSettings();
}
function renderSettings() {
  const cur = document.documentElement.dataset.theme || 'light';
  document.querySelectorAll('#theme-opt button').forEach(b => b.classList.toggle('on', b.dataset.theme === cur));
}
document.querySelectorAll('#theme-opt button').forEach(b => b.onclick = () => setTheme(b.dataset.theme));
setTheme(document.documentElement.dataset.theme || 'light');

// ====== 音量（設定画面） ======
['bgm', 'se'].forEach(k => {
  const el = document.getElementById('vol-' + k); if (!el) return;
  el.value = Math.round(Sound.vol[k] * 100);
  const lab = document.getElementById('vol-' + k + '-v'); lab.textContent = el.value;
  el.oninput = () => { lab.textContent = el.value; Sound.setVol(k, el.value / 100); };
  el.onchange = () => { if (k === 'se') Sound.se('se_tap'); };
});
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.id === 'btn-next' || b.disabled) return;
  Sound.se(b.classList.contains('ghost') || b.id === 'wclose' ? 'se_cancel' : 'se_tap');
}, true);

$('#btn-ranking').onclick = () => { if (S) openRanking(); };
$('#btn-dex').onclick = () => { if (!S) return; showTab('dex'); renderDex(); };
$('#dex-back').onclick = () => showTab('settings');
document.querySelectorAll('#dex-kind button').forEach(b => b.onclick = () => { dexKind = b.dataset.kind; dexStar = 0; renderDex(); $('#tab-dex').scrollTop = 0; });
document.querySelectorAll('#dex-star button').forEach(b => b.onclick = () => { dexStar = +b.dataset.star; renderDex(); });
$('#dex-grid').onclick = e => { const it = e.target.closest('.dex-item'); if (it) openDexDetail(+it.dataset.id); };

// ====== スマホのダブルタップ拡大・ピンチ拡大を止める ======
(() => {
  let last = 0;
  document.addEventListener('touchend', e => {
    const now = Date.now();
    if (now - last < 350 && !e.target.closest('input,select,textarea')) {
      e.preventDefault();                       // 2回目のタップで拡大させない
      const b = e.target.closest('button,[data-slot],.card,.witem');
      if (b && !b.disabled) b.click();          // ボタンの連打はそのまま効かせる
    }
    last = now;
  }, { passive: false });
  document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  ['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
})();

// ====== イベント登録 ======
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
  const g = b.dataset.go; if (g === 'title') showScreen('title'); else openAuth(g);
});
$('#auth-ok').onclick = submitAuth;
$('#auth-pass').addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); });
$('#first-reroll').onclick = () => { first = rollFirst11(); renderFirst(); gachaSound(first); };
$('#first-ok').onclick = acceptFirst;
$('#btn-next').onclick = nextFloor;
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
$('#gacha-1').onclick = () => doGacha(1);
$('#gacha-11').onclick = () => doGacha(11);
$('#btn-save').onclick = save;
$('#btn-logout').onclick = () => { if (dirty && !confirm('セーブしていない進行があります。タイトルに戻りますか？')) return; S = null; session = null; showScreen('title'); };
$('#sort-chars').onchange = renderParty;
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
$('#party-slots').onclick = e => { const s = e.target.closest('.slot'); if (!s) return; const i = +s.dataset.slot; selSlot = selSlot === i ? null : i; renderParty(); };
$('#char-list').onclick = e => {
  const card = e.target.closest('.card'); if (!card) return;
  const id = +card.dataset.cid;
  if (selSlot === null) { const i = S.party.indexOf(id); if (i >= 0) { selSlot = i; renderParty(); } else toast('上の枠を選んでからキャラを選んでください'); return; }
  const cur = S.party.indexOf(id);
  if (cur >= 0) { [S.party[cur], S.party[selSlot]] = [S.party[selSlot], S.party[cur]]; }
  else if (selSlot < S.party.length) S.party[selSlot] = id; else S.party.push(id);
  S.party = S.party.filter(Boolean);
  dirty = true; renderParty();
};
window.addEventListener('beforeunload', e => { if (S && dirty) { e.preventDefault(); e.returnValue = ''; } });
setInterval(() => { if (S && $('#scr-main').classList.contains('active')) { regen(); renderPartyBar(); } }, 2000);

// テスト用フック（?local=1 のときだけ）
if (LOCAL_MODE) window.__game = { get S() { return S; }, set S(v) { S = v; }, CONFIG, D, CHAR, WEAP, battle, makeEnemy, grant, rollOne, rollFirst11, gainExp, charStats, hpmp, newState, expNeed, attrMul };
})();
