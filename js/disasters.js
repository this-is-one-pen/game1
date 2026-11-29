'use strict';
/* ====== 災害ツールの実装 ====== */
function toolById(id) { return TOOLS.find(t => t.id === id); }
function toolCost(t) { if (t.id === 'plague' && G.vir.seeded) return 15; return t.cost; }
function toolCooldownLeft(t) { return Math.max(0, (G.cd[t.id] || 0) - G.tick); }
function toolAvailable(t) { return t.min <= G.wi; }
const shake = (a) => { G.shake = Math.min(1, Math.max(G.shake, a)); };
const fxAdd = (o) => { o.age = 0; G.fx.push(o); return o; };

function useTool(id, tx, ty) {
  const t = toolById(id), g = G, N = g.N;
  if (!t || !toolAvailable(t)) return { ok: false, msg: '未解放' };
  if (toolCooldownLeft(t) > 0) return { ok: false, msg: 'クールダウン中' };
  const cost = toolCost(t);
  if (g.dp < cost) return { ok: false, msg: 'DPが足りない' };
  const i = ty * N + tx, inb = tx >= 0 && ty >= 0 && tx < N && ty < N;
  if (t.mode === 'point' && !inb) return { ok: false, msg: 'マップ外' };
  const land = inb && g.terrain[i] !== T.WATER;
  const P = g.power; let r = null;
  switch (id) {
    case 'fire': r = doFire(tx, ty); break;
    case 'quake': r = doQuake(tx, ty); break;
    case 'flood': r = doFlood(tx, ty); break;
    case 'volcano': r = doVolcano(tx, ty); break;
    case 'meteor': r = doMeteor(tx, ty, false); break;
    case 'bigmeteor': r = doMeteor(tx, ty, true); break;
    case 'plague': r = doPlague(tx, ty); break;
    case 'smite': r = doSmite(tx, ty); break;
    case 'famine': r = doFamine(); break;
    case 'riot': r = doRiot(tx, ty); break;
    case 'zombie': r = doZombie(tx, ty); break;
    case 'climate': r = doClimate(); break;
    case 'nuke': r = doNuke(tx, ty); break;
    case 'nukewar': r = doNukeWar(); break;
    case 'ufo': r = doUfo(tx, ty); break;
    case 'ai': r = doAI(); break;
  }
  if (!r || !r.ok) return r || { ok: false, msg: '失敗' };
  sfx('tool', id); g.dp -= cost; g.cd[id] = g.tick + t.cd * g.cdMult; g.usedTools[id] = (g.usedTools[id] || 0) + 1;
  return { ok: true };
}

function doFire(tx, ty) {
  let any = 0;
  inRadius(tx, ty, 1.3 * G.power ** 0.5, (i, d) => { if (G.terrain[i] !== T.WATER && G.fuel[i] > 0.04 && G.flood[i] < 0.2) { G.fire[i] = Math.max(G.fire[i], 0.7); any++; } });
  if (!any) return { ok: false, msg: 'ここには燃えるものがない' };
  fxAdd({ type: 'flash', x: tx, y: ty, dur: 0.4 });
  raiseAlert(0.03); addNews(G.wi === 0 ? '谷で火の手が上がった' : G.wi === 1 ? '火の手が上がった!民は水桶を運んでいる' : '大規模火災が発生', 'bad');
  return { ok: true };
}

function doQuake(tx, ty) {
  const R = 5.5 * G.power ** 0.5;
  inRadius(tx, ty, R, (i, d) => {
    const s = 1 - d / R;
    if (G.terrain[i] === T.WATER) return;
    if (G.bld[i] !== B.NONE && G.bld[i] !== B.ROAD) damage(i, (60 + 170 * s) * G.power * (0.6 + Math.random() * 0.8));
    kill(i, G.pop[i] * s * 0.22 * G.power * (0.5 + Math.random()), 'quake');
    if (G.pop[i] > 0 && G.bld[i] === B.NONE) kill(i, G.pop[i] * s * 0.2, 'quake');
    if (G.fuel[i] > 0.1 && Math.random() < s * 0.22) G.fire[i] = Math.max(G.fire[i], 0.35);
  });
  fxAdd({ type: 'quake', x: tx, y: ty, dur: 1.4, r: R }); shake(0.9);
  // 沿岸なら津波
  let nearWater = false; inRadius(tx, ty, 4, (i) => { if (G.terrain[i] === T.WATER) nearWater = true; });
  if (nearWater && Math.random() < 0.6) floodEvent(tx, ty, 6 * G.power ** 0.5, 0.1 * G.power, 1.0);
  raiseAlert(0.08); addNews(G.wi >= 3 ? '【速報】大地震発生!広範囲で建物が倒壊' : '大地が揺れ、家々が崩れた', 'bad');
  return { ok: true };
}

function floodEvent(tx, ty, R, rise, depth0) {
  const N = G.N; let o = ty * N + tx, thr;
  if (G.terrain[o] === T.WATER) {  // 海なら最も近い陸から
    let best = -1, bd = 99; inRadius(tx, ty, 7, (i, d) => { if (G.terrain[i] !== T.WATER && d < bd) { bd = d; best = i; } });
    if (best < 0) return false; o = best;
    thr = WATERLINE + rise * 1.3; R = Math.max(R, 9 * G.power ** 0.5);
  } else thr = G.elev[o] + rise;
  const q = [o], dd = new Map([[o, 0]]);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % N, y = (i / N) | 0, d = dd.get(i);
    for (const j of [i - 1, i + 1, i - N, i + N]) {
      if (j < 0 || j >= G.n || dd.has(j)) continue; if (Math.abs((j % N) - x) > 1) continue;
      const nd = d + 1; if (nd > R || G.terrain[j] === T.WATER || G.elev[j] > thr) continue; dd.set(j, nd); q.push(j);
    }
  }
  const tiles = q.map(i => ({ i, d: dd.get(i), depth: Math.max(0.5, depth0 * 1.3 - dd.get(i) / R * 0.7) * Math.min(1.4, G.power) }));
  const ev = { front: 0, tiles, run(e) { e.front += 1.5; let left = 0; for (const t of e.tiles) { if (t.d <= e.front) { if (!t.done) { G.flood[t.i] = Math.max(G.flood[t.i], t.depth); G.fire[t.i] = 0; t.done = true; } } else left++; } return left === 0; } };
  G.events.push(ev); shake(0.5);
  return true;
}
function doFlood(tx, ty) {
  const ok = floodEvent(tx, ty, 7 * G.power ** 0.5, 0.1 * G.power, 1.1);
  if (!ok) return { ok: false, msg: 'ここでは起こせない' };
  fxAdd({ type: 'wave', x: tx, y: ty, dur: 1.2 }); raiseAlert(0.06);
  addNews(G.wi === 0 ? '川が氾濫し、谷が水に沈んでいく' : G.wi >= 3 ? '【警報】大津波が沿岸部に到達' : '洪水が村を飲み込んだ', 'bad');
  return { ok: true };
}

function doVolcano(tx, ty) {
  const i = ty * G.N + tx; const t = G.terrain[i];
  if (t !== T.HILL && t !== T.MOUNT) return { ok: false, msg: '丘・山を選んでください' };
  const P = G.power;
  inRadius(tx, ty, 2.4, (j, d) => { kill(j, G.pop[j] * 0.6 * (1 - d / 3), 'lava'); if (G.bld[j] !== B.NONE) damage(j, 150); });
  const ev = { t: 0, run(e) { e.t++; G.lava[i] = 1; for (const j of [i - 1, i + 1, i - G.N, i + G.N]) if (G.terrain[j] !== T.WATER && G.elev[j] <= G.elev[i]) G.lava[j] = Math.max(G.lava[j], 0.85); G.dust += 0.004 * P; return e.t > 50 * P; } };
  G.events.push(ev); G.dust += 0.15 * P;
  fxAdd({ type: 'erupt', x: tx, y: ty, dur: 3 }); shake(0.8); raiseAlert(0.1);
  addNews(G.wi === 0 ? '山が火を噴いた!神の怒りだ' : G.wi >= 3 ? '【緊急】火山が大噴火。避難命令' : '山が火を噴き、灰が空を覆った', 'bad');
  return { ok: true };
}

function doMeteor(tx, ty, big) {
  const g = G;
  const f = fxAdd({ type: 'meteor', x: tx, y: ty, dur: big ? 1.4 : 1.0, big });
  f.onDone = () => {
    const def = g.cfg.tech.meteorDef * (g.aiHack > 0 ? 0 : 1) * (big ? 0.75 : 1);
    if (Math.random() < def) {
      sfx('ping'); fxAdd({ type: 'intercept', x: tx, y: ty, dur: 0.8 }); addNews('軌道防衛レーザーが隕石を撃墜した', 'good'); raiseAlert(0.05); return;
    }
    impact(tx, ty, big ? 5.8 * g.power ** 0.5 : 2.5 * g.power ** 0.5, big);
  };
  return { ok: true };
}
function impact(tx, ty, R, big) {
  const g = G, N = g.N; sfx('boom', big);
  inRadius(tx, ty, R, (i, d) => {
    const s = 1 - d / R;
    if (g.terrain[i] === T.WATER) return;
    kill(i, g.pop[i] * Math.min(1, (s * 1.1 + 0.08) * g.power ** 0.5), 'meteor');
    if (g.bld[i] !== B.NONE) damage(i, 500 * s * g.power + 20);
    if (g.fuel[i] > 0.04 && Math.random() < 0.3 + s) g.fire[i] = Math.max(g.fire[i], s * 0.9 + 0.1);
    g.zom[i] *= 1 - s; g.rob[i] *= 1 - s;
    if (d < R * 0.3) { g.crater[i] = 1; if (g.bld[i] !== B.NONE) { g.bld[i] = B.NONE; } g.ruin[i] = 0; g.fuel[i] = 0; g.fire[i] = 0; if (g.terrain[i] === T.FOREST) g.terrain[i] = T.GRASS; }
  });
  g.dust += big ? 0.45 : 0.04;
  fxAdd({ type: 'boom', x: tx, y: ty, dur: big ? 1.6 : 1.0, r: R }); shake(big ? 1 : 0.6); g.flash = big ? 1 : 0.4;
  if (g.terrain[ty * N + tx] === T.WATER || (big && Math.random() < 0.5)) floodEvent(tx, ty, 6 * g.power ** 0.5, 0.1 * g.power, 1.0);
  raiseAlert(big ? 0.25 : 0.1);
  addNews(big ? (g.wi >= 3 ? '【速報】巨大隕石が衝突!衝撃波が地表を薙ぎ払う' : '空から巨大な火の玉が落ちた。世界の終わりだ') : '隕石が落下し、周囲が炎に包まれた', 'bad');
}

function doPlague(tx, ty) {
  const g = G, i = ty * g.N + tx;
  if (g.terrain[i] === T.WATER || g.pop[i] < 0.5) return { ok: false, msg: '人のいる場所を選んでください' };
  g.vir.seeded = true; g.vir.on = true;
  g.inf[i] = Math.min(g.pop[i], g.inf[i] + Math.max(1.2, g.pop[i] * 0.12));
  fxAdd({ type: 'ring', x: tx, y: ty, dur: 1.2, color: '#b84dff' });
  return { ok: true };
}

function doSmite(tx, ty) {
  const g = G, i = ty * g.N + tx;
  const b = g.bld[i];
  if (g.terrain[i] === T.WATER || (b === B.NONE && g.pop[i] < 0.5) || b === B.ROAD) return { ok: false, msg: '建物か人のいる場所を選んでください' };
  fxAdd({ type: 'smite', x: tx, y: ty, dur: 0.6 });
  if (b !== B.NONE) {
    damage(i, 320 * g.power);
    if (b === B.EXO) { g.H.exo = Math.max(0, g.H.exo - 6); addNews('脱出施設が破壊され、計画が後退した', 'good'); }
    if (b === B.HOSP && g.vir.seeded) g.vir.cure = Math.max(0, g.vir.cure - 4);
  }
  kill(i, g.pop[i] * 0.45 * Math.min(1.5, g.power), 'smite');
  if (g.fuel[i] > 0.2 && Math.random() < 0.5) g.fire[i] = Math.max(g.fire[i], 0.4);
  shake(0.25); raiseAlert(0.01);
  return { ok: true };
}

function doFamine() {
  const g = G;
  g.blight = Math.round(700 * g.power);
  for (let i = 0; i < g.n; i++) if (g.bld[i] === B.FARM && Math.random() < 0.45 * g.power) { destroyBld(i); g.ruin[i] = 0; g.burnt[i] = 0.6; }
  fxAdd({ type: 'text', text: '作物疫病', dur: 1.5 }); raiseAlert(0.1);
  addNews(g.wi === 1 ? '麦が枯れ、民は飢えに怯えている' : '作物が原因不明の病で全滅。食料危機が迫る', 'bad');
  return { ok: true };
}

function doRiot(tx, ty) {
  const g = G; let any = 0;
  inRadius(tx, ty, 3 * g.power ** 0.5, (i, d) => { if (g.pop[i] > 0.5) { g.unrest[i] = Math.max(g.unrest[i], 0.95 - d * 0.1); any++; } });
  if (!any) return { ok: false, msg: '人のいる場所を選んでください' };
  fxAdd({ type: 'ring', x: tx, y: ty, dur: 1.0, color: '#ff4d6d' }); raiseAlert(0.05);
  addNews(g.wi === 1 ? '農民が蜂起!領主の館が襲われた' : '暴動が発生。治安当局が出動', 'bad');
  return { ok: true };
}

function doZombie(tx, ty) {
  const g = G, i = ty * g.N + tx;
  if (g.terrain[i] === T.WATER) return { ok: false, msg: '陸地を選んでください' };
  g.zom[i] += 14 * g.power;
  fxAdd({ type: 'ring', x: tx, y: ty, dur: 1.2, color: '#7bd13d' });
  return { ok: true };
}

function doClimate() {
  const g = G;
  if (g.climateOn > 0) return { ok: false, msg: '既に進行中' };
  g.climateOn = 1000; fxAdd({ type: 'text', text: '気候崩壊', dur: 1.5 }); raiseAlert(0.05);
  addNews('世界平均気温が急上昇。専門家が警鐘を鳴らす', 'warn');
  return { ok: true };
}

function doNuke(tx, ty) {
  const g = G;
  if (g.terrain[ty * g.N + tx] === T.WATER) return { ok: false, msg: '陸地を選んでください' };
  launchNuke(tx, ty);
  return { ok: true };
}
function launchNuke(tx, ty) {
  const g = G;
  const f = fxAdd({ type: 'missile', x: tx, y: ty, dur: 1.2 });
  f.onDone = () => {
    if (Math.random() < g.cfg.tech.missileDef * (g.aiHack > 0 ? 0 : 1)) { sfx('ping'); fxAdd({ type: 'intercept', x: tx, y: ty, dur: 0.8 }); addNews('ミサイル迎撃システムが核弾頭を撃墜', 'good'); return; }
    blast(tx, ty, 3.6 * g.power ** 0.5);
  };
}
function blast(tx, ty, R) {
  const g = G; sfx('nuke');
  inRadius(tx, ty, R * 1.4, (i, d) => {
    const s = Math.max(0, 1 - d / R);
    if (g.terrain[i] === T.WATER) return;
    if (s > 0) {
      kill(i, g.pop[i] * Math.min(1, 0.6 + s * 0.5), 'blast');
      if (g.bld[i] !== B.NONE) damage(i, 600 * s);
      if (g.fuel[i] > 0.04 && s > 0.25) g.fire[i] = Math.max(g.fire[i], s);
      g.zom[i] *= 1 - s; g.rob[i] *= 1 - s * 0.9;
    }
    g.rad[i] = Math.min(2, g.rad[i] + (0.3 + 1.5 * s));
    if (d < R * 0.25) { g.crater[i] = 1; g.bld[i] = B.NONE; g.ruin[i] = 0; }
  });
  g.dust += 0.07; fxAdd({ type: 'nuke', x: tx, y: ty, dur: 2.6, r: R }); shake(0.9); g.flash = 1;
  raiseAlert(0.2); addNews('【緊急速報】核爆発を確認。都市が消滅', 'bad');
}
function doNukeWar() {
  const g = G;
  const cs = g.centers.map(c => ({ c, p: popNear(c.x, c.y, 6) })).filter(o => o.p > 1).sort((a, b) => b.p - a.p);
  if (!cs.length) return { ok: false, msg: '標的がない' };
  const targets = [];
  cs.forEach(o => { targets.push({ x: o.c.x, y: o.c.y }); if (o.p > g.pop0 * 0.08) targets.push({ x: Math.round(o.c.x + (Math.random() - 0.5) * 7), y: Math.round(o.c.y + (Math.random() - 0.5) * 7) }); });
  let k = 0;
  g.events.push({ t: 0, run(e) { e.t++; if (e.t % 2 === 0 && k < targets.length) { const t = targets[k++]; const x = Math.max(0, Math.min(g.N - 1, t.x)), y = Math.max(0, Math.min(g.N - 1, t.y)); launchNuke(x, y); } return k >= targets.length; } });
  fxAdd({ type: 'text', text: '核戦争', dur: 1.8 }); raiseAlert(0.4); addNews('【最終警告】全面核戦争が勃発。各国が一斉にミサイルを発射', 'bad');
  return { ok: true };
}
function popNear(cx, cy, R) { let s = 0; inRadius(cx, cy, R, (i) => { s += G.pop[i]; }); return s; }

function doUfo(tx, ty) {
  const g = G, N = g.N;
  const edges = [[0, ty], [N - 1, ty], [tx, 0], [tx, N - 1]]; edges.sort((a, b) => Math.hypot(a[0] - tx, a[1] - ty) - Math.hypot(b[0] - tx, b[1] - ty));
  const [ex, ey] = edges[0];
  const hp = g.wi >= 4 ? 10 : 7;
  for (let k = 0; k < 4; k++) g.ufos.push({ x: ex + (Math.random() - 0.5) * 3, y: ey + (Math.random() - 0.5) * 3, hp, tx: tx + (Math.random() - 0.5) * 4, ty: ty + (Math.random() - 0.5) * 4, cd: 8, age: 0, beam: 0 });
  fxAdd({ type: 'text', text: 'UFO襲来', dur: 1.5 }); raiseAlert(0.2);
  addNews('【速報】未確認飛行物体の大群が接近中。地球人類に対し攻撃を開始', 'bad');
  return { ok: true };
}

function doAI() {
  const g = G;
  if (g.aiHack > 0) return { ok: false, msg: '既に反乱中' };
  g.aiHack = Math.round(800 * g.power);
  fxAdd({ type: 'text', text: 'AI反乱', dur: 1.8 }); raiseAlert(0.3);
  addNews('【緊急】防衛AIが人類への敵対を宣言。工場が殺人ロボを量産中', 'bad');
  return { ok: true };
}

function buyTrait(id) {
  const g = G, tr = TRAITS.find(t => t.id === id), v = g.vir, lv = v.lvl[id];
  if (lv >= 5) return { ok: false, msg: '最大レベル' };
  const cost = tr.base * (lv + 1);
  if (g.dp < cost) return { ok: false, msg: 'DPが足りない' };
  g.dp -= cost; v.lvl[id]++;
  if (id === 'res') { v.cure *= 0.55; if (v.cure < 100) v.done = false; addNews('ウイルスが変異。治療薬の効果が失われた', 'bad'); }
  return { ok: true };
}
