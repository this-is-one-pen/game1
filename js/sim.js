'use strict';
/* ====== ワールド生成 & シミュレーション ====== */
let G = null; // 現在のゲーム状態

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeNoise(rng, size) {
  const w = size + 1, g = new Float32Array(w * w);
  for (let i = 0; i < g.length; i++) g[i] = rng();
  return (x, y) => {
    const xi = Math.min(size - 1, Math.floor(x)), yi = Math.min(size - 1, Math.floor(y));
    const xf = x - xi, yf = y - yi, sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
    const a = g[yi * w + xi], b = g[yi * w + xi + 1], c = g[(yi + 1) * w + xi], d = g[(yi + 1) * w + xi + 1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function newGame(wi, meta) {
  const cfg = WORLDS[wi], N = cfg.size, n = N * N;
  const rng = mulberry32(cfg.seed * 7919 + (meta.retry || 0) * 13);
  const g = {
    wi, cfg, N, n, tick: 0, rng,
    terrain: new Uint8Array(n), elev: new Float32Array(n), bld: new Uint8Array(n), hp: new Float32Array(n),
    pop: new Float32Array(n), inf: new Float32Array(n), imm: new Float32Array(n), zom: new Float32Array(n), rob: new Float32Array(n),
    fire: new Float32Array(n), fuel: new Float32Array(n), rad: new Float32Array(n), flood: new Float32Array(n),
    lava: new Float32Array(n), unrest: new Float32Array(n), burnt: new Float32Array(n), crater: new Uint8Array(n), ruin: new Uint8Array(n),
    milCover: new Float32Array(n), fireCover: new Float32Array(n),
    dead: {}, totalDead: 0, tickDead: 0, deathEMA: 0,
    dp: 80 + (meta.upg.start || 0) * 40, dpTotal: 0,
    power: 1 + 0.12 * (meta.upg.pow || 0), dpMult: 1 + 0.15 * (meta.upg.dp || 0), cdMult: 1 - 0.08 * (meta.upg.cd || 0),
    cd: {}, events: [], fx: [], ufos: [], news: [], wind: rng() * 6.28,
    vir: { on: false, lvl: { inf: 0, leth: 0, res: 0, stealth: 0 }, cure: 0, aware: false, seeded: false, done: false },
    H: { alert: 0, budget: 3, exo: 0, exoDone: false, aware: false },
    sea: WATERLINE, temp: 0, dust: 0, blight: 0, food: 0, foodRate: 0, foodMult: 1, aiHack: 0, climateOn: 0,
    milestones: {}, totPop: 0, totInf: 0, totZom: 0, totRob: 0, totFire: 0, shake: 0, flash: 0, built: { shelter: 0, mil: 0, hosp: 0, fire: 0 },
    usedTools: {}, won: false, lost: false, pop0: 0, scale: 1,
    cnt: { hosp: 0, mil: 0, fire: 0, shelter: 0, exo: 0, farm: 0, fact: 0 },
  };
  for (const k in CAUSES) g.dead[k] = 0;
  generateTerrain(g, rng);
  placeCities(g, rng);
  buildNeighbors(g);
  // 人口初期化
  let tot = 0;
  for (let i = 0; i < n; i++) { const c = BI[g.bld[i]].cap; if (c > 0) { g.pop[i] = c * (0.82 + 0.16 * rng()); tot += g.pop[i]; } g.hp[i] = BI[g.bld[i]].hp; g.fuel[i] = Math.max(TERRAIN_FUEL[g.terrain[i]], BI[g.bld[i]].flam); }
  g.pop0 = tot; g.scale = cfg.dispPop / tot;
  let farms = 0; for (let i = 0; i < n; i++) if (g.bld[i] === B.FARM) farms++;
  g.foodPer = tot * 0.01 * 1.3 / Math.max(1, farms);
  g.food = tot * 0.01 * 150;
  g.foodCap = tot * 0.01 * 150;
  g.H.budget = 2;
  recount(g);
  return g;
}

function generateTerrain(g, rng) {
  const N = g.N, n1 = makeNoise(rng, 4), n2 = makeNoise(rng, 8), n3 = makeNoise(rng, 16), nf = makeNoise(rng, 8);
  const raw = new Float32Array(g.n);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let e = 0.55 * n1(u * 4, v * 4) + 0.3 * n2(u * 8, v * 8) + 0.15 * n3(u * 16, v * 16);
    const dx = (x / (N - 1) - 0.5) * 2, dy = (y / (N - 1) - 0.5) * 2;
    const d = Math.sqrt(dx * dx + dy * dy);
    e -= Math.pow(d, 2.2) * 0.55;
    raw[y * N + x] = e;
  }
  const sorted = Array.from(raw).sort((a, b) => a - b);
  const q = p => sorted[Math.floor(p * (g.n - 1))];
  const lo = q(0.32), hi = q(0.985);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const e = WATERLINE + (raw[i] - lo) / (hi - lo) * 0.55;
    g.elev[i] = e;
    let t;
    if (e < WATERLINE) t = T.WATER;
    else if (e < WATERLINE + 0.025) t = T.SAND;
    else if (e < 0.66) t = nf(x / N * 8, y / N * 8) > 0.55 ? T.FOREST : T.GRASS;
    else if (e < 0.78) t = T.HILL;
    else t = T.MOUNT;
    g.terrain[i] = t;
  }
}

function placeCities(g, rng) {
  const cfg = g.cfg, N = g.N, centers = [];
  const ok = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
  const landScore = (cx, cy, R) => { let s = 0, c = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { if (!ok(cx + x, cy + y)) { c++; continue; } const t = g.terrain[(cy + y) * N + cx + x]; c++; if (t === T.GRASS || t === T.FOREST || t === T.SAND) s++; } return s / c; };
  for (let k = 0; k < cfg.cities; k++) {
    let best = null, bs = -1;
    for (let tr = 0; tr < 400; tr++) {
      const x = 4 + Math.floor(rng() * (N - 8)), y = 4 + Math.floor(rng() * (N - 8));
      const i = y * N + x; if (g.terrain[i] !== T.GRASS && g.terrain[i] !== T.FOREST) continue;
      let md = 99; for (const c of centers) md = Math.min(md, Math.hypot(c.x - x, c.y - y));
      const need = cfg.cityR * 1.9 + 1;
      if (md < need && centers.length) continue;
      const s = landScore(x, y, cfg.cityR) + (centers.length ? Math.min(md, 20) * 0.01 : 0) + rng() * 0.1;
      if (s > bs) { bs = s; best = { x, y }; }
    }
    if (best) centers.push({ x: best.x, y: best.y, R: cfg.cityR * (k === 0 ? 1.15 : (0.8 + rng() * 0.3)) });
  }
  g.centers = centers;
  const tiers = cfg.tiers;
  const setB = (i, b) => { g.bld[i] = b; if (g.terrain[i] === T.FOREST) g.terrain[i] = T.GRASS; };
  const buildable = i => { const t = g.terrain[i]; return (t === T.GRASS || t === T.FOREST || t === T.SAND) && g.bld[i] === B.NONE; };
  centers.forEach((c, ci) => {
    const R = c.R;
    for (let y = -Math.ceil(R); y <= Math.ceil(R); y++) for (let x = -Math.ceil(R); x <= Math.ceil(R); x++) {
      const xx = c.x + x, yy = c.y + y; if (!ok(xx, yy)) continue;
      const i = yy * N + xx; if (!buildable(i)) continue;
      const d = Math.hypot(x, y) / R; if (d > 1) continue;
      const isRoad = cfg.roads && ((x % 3 === 0) || (y % 3 === 0));
      if (isRoad) { if (d < 0.95) setB(i, B.ROAD); continue; }
      if (rng() < 0.92 - 0.45 * d * d) {
        let ti = Math.floor((1 - d) * tiers.length * 1.05); ti = Math.max(0, Math.min(tiers.length - 1, ti));
        if (rng() < 0.18 && ti > 0) ti--;
        setB(i, tiers[ti]);
      }
    }
    // 農地リング
    for (let y = -Math.ceil(R) - 4; y <= Math.ceil(R) + 4; y++) for (let x = -Math.ceil(R) - 4; x <= Math.ceil(R) + 4; x++) {
      const xx = c.x + x, yy = c.y + y; if (!ok(xx, yy)) continue;
      const i = yy * N + xx; if (!buildable(i) || g.terrain[i] === T.SAND) continue;
      const d = Math.hypot(x, y) / R; if (d < 0.9 || d > 1 + 4 / R) continue;
      if (rng() < 0.6) { setB(i, B.FARM); }
    }
    // 特殊施設
    const spots = [];
    for (let y = -Math.ceil(R); y <= Math.ceil(R); y++) for (let x = -Math.ceil(R); x <= Math.ceil(R); x++) {
      const xx = c.x + x, yy = c.y + y; if (!ok(xx, yy)) continue;
      const i = yy * N + xx, b = g.bld[i];
      if (b === tiers[0] || b === tiers[tiers.length - 1] || b === B.HOUSE || b === B.APT) spots.push({ i, d: Math.hypot(x, y) / R });
    }
    const place = (type, count, dmin, dmax) => {
      const c2 = spots.filter(s => s.d >= dmin && s.d <= dmax && g.bld[s.i] !== B.HOSP && g.bld[s.i] !== B.MIL && g.bld[s.i] !== B.FIRE && g.bld[s.i] !== B.FACTORY && g.bld[s.i] !== B.SHELTER);
      for (let k = 0; k < count && c2.length; k++) { const j = Math.floor(rng() * c2.length); g.bld[c2[j].i] = type; c2.splice(j, 1); }
    };
    const ini = cfg.init;
    if (ci < 2 || cfg.init.hosp > 1) place(B.HOSP, ini.hosp, 0, 0.6);
    if (ci < 2 || ini.mil > 1) place(B.MIL, ini.mil, 0.3, 0.9);
    place(B.FIRE, ini.fire, 0, 0.7);
    place(B.FACTORY, ini.fact, 0.5, 1);
    place(B.SHELTER, ini.shelter, 0.2, 0.9);
  });
  // 点在する小集落(生存者のポケット)
  g.villages = [];
  for (let k = 0; k < (cfg.villages || 0); k++) {
    for (let tr = 0; tr < 80; tr++) {
      const x = 3 + Math.floor(rng() * (N - 6)), y = 3 + Math.floor(rng() * (N - 6)), i = y * N + x;
      const t = g.terrain[i]; if ((t !== T.GRASS && t !== T.FOREST && t !== T.SAND) || g.elev[i] > 0.66 || g.bld[i] !== B.NONE) continue;
      let ok2 = true;
      for (const c of centers) if (Math.hypot(c.x - x, c.y - y) < c.R + 4) ok2 = false;
      for (const v of g.villages) if (Math.hypot(v.x - x, v.y - y) < 6) ok2 = false;
      if (!ok2) continue;
      let cnt = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy; if (!ok(xx, yy)) continue; const j = yy * N + xx; if (!buildable(j) || g.terrain[j] === T.SAND && Math.random() < 0.5) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d <= 1 && rng() < 0.7) { setB(j, tiers[rng() < 0.25 ? Math.min(1, tiers.length - 1) : 0]); cnt++; }
        else if (d === 2 && rng() < 0.4) setB(j, B.FARM);
      }
      if (cnt > 0) { g.villages.push({ x, y }); break; }
    }
  }
  // 道路でつなぐ(BFS)
  if (cfg.roads) {
    for (let k = 1; k < centers.length; k++) {
      let bi = 0, bd = 1e9; for (let j = 0; j < k; j++) { const d = Math.hypot(centers[j].x - centers[k].x, centers[j].y - centers[k].y); if (d < bd) { bd = d; bi = j; } }
      connectRoad(g, centers[k], centers[bi]);
    }
  }
  // 脱出施設:首都近くの海岸
  const cap = centers[0]; let best = -1, bd = 1e9;
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x; const t = g.terrain[i]; if (t !== T.GRASS && t !== T.SAND) continue;
    if (g.bld[i] === B.ROAD) continue;
    if (g.terrain[i - 1] !== 0 && g.terrain[i + 1] !== 0 && g.terrain[i - N] !== 0 && g.terrain[i + N] !== 0) continue;
    const d = Math.hypot(x - cap.x, y - cap.y); if (d < bd) { bd = d; best = i; }
  }
  if (best < 0) best = cap.y * N + cap.x;
  g.bld[best] = B.EXO; g.exoTile = best;
  // 軍・病院が居ない場合のフォールバックは無し(世界設定通り)
}

function connectRoad(g, a, b) {
  const N = g.N, prev = new Int32Array(g.n).fill(-2), q = [a.y * N + a.x]; prev[q[0]] = -1;
  const target = b.y * N + b.x;
  for (let h = 0; h < q.length; h++) {
    const i = q[h]; if (i === target) break;
    const x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const j = yy * N + xx; if (prev[j] !== -2) continue; const t = g.terrain[j]; if (t === T.WATER || t === T.MOUNT) continue;
      prev[j] = i; q.push(j);
    }
  }
  let i = target; if (prev[i] === -2) return;
  while (i >= 0) { const bb = g.bld[i]; if (bb === B.NONE || bb === B.FARM) { g.bld[i] = B.ROAD; if (g.terrain[i] === T.FOREST) g.terrain[i] = T.GRASS; } i = prev[i]; }
}

function buildNeighbors(g) {
  const N = g.N, start = new Int32Array(g.n + 1), idx = [], w = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; start[i] = idx.length;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const j = yy * N + xx; if (g.terrain[j] === T.WATER) continue;
      idx.push(j); w.push(Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 1 : 0.35);
    }
  }
  start[g.n] = idx.length; g.nbS = start; g.nbI = Int32Array.from(idx); g.nbW = Float32Array.from(w);
}

function recount(g) {
  let p = 0, inf = 0, z = 0, r = 0, f = 0, un = 0;
  const c = { hosp: 0, mil: 0, fire: 0, shelter: 0, exo: 0, farm: 0, fact: 0 };
  for (let i = 0; i < g.n; i++) {
    p += g.pop[i]; inf += g.inf[i]; z += g.zom[i]; r += g.rob[i]; if (g.fire[i] > 0.05) f++; if (g.unrest[i] > 0.3) un++;
    if (g.hp[i] > 0) switch (g.bld[i]) { case B.HOSP: c.hosp++; break; case B.MIL: c.mil++; break; case B.FIRE: c.fire++; break; case B.SHELTER: c.shelter++; break; case B.EXO: c.exo++; break; case B.FARM: c.farm++; break; case B.FACTORY: c.fact++; break; }
  }
  g.totPop = p; g.totInf = inf; g.totZom = z; g.totRob = r; g.totFire = f; g.unrestTotal = un; g.cnt = c;
}

/* ---- 共通ユーティリティ ---- */
const PROT = { fire: .35, flood: .6, quake: .5, lava: .5, meteor: .25, blast: .15, rad: .1, plague: .75, zombie: .35, famine: 1, war: .4, ufo: .4, robot: .35, smite: .8 };
function kill(i, amt, cause, fromInf) {
  const p = G.pop[i]; if (p <= 0 || amt <= 0) return 0;
  if (G.bld[i] === B.SHELTER && G.hp[i] > 0) amt *= PROT[cause];
  if (amt > p) amt = p;
  if (fromInf) { G.inf[i] = Math.max(0, G.inf[i] - amt); G.pop[i] = p - amt; }
  else { const r = (p - amt) / p; G.pop[i] = p - amt; G.inf[i] *= r; G.imm[i] *= r; }
  if (G.inf[i] > G.pop[i]) G.inf[i] = G.pop[i];
  if (G.imm[i] > G.pop[i]) G.imm[i] = G.pop[i];
  G.dead[cause] += amt; G.totalDead += amt; G.tickDead += amt;
  return amt;
}
function damage(i, d) {
  if (G.bld[i] === B.NONE || G.bld[i] === B.ROAD) return;
  G.hp[i] -= d;
  if (G.hp[i] <= 0) { destroyBld(i); }
}
function destroyBld(i) {
  const b = G.bld[i];
  if (b === B.NONE) return;
  if (b === B.ROAD) { G.bld[i] = B.NONE; return; }
  G.bld[i] = B.NONE; G.hp[i] = 1; G.ruin[i] = 1;
  G.fuel[i] = Math.max(0, TERRAIN_FUEL[G.terrain[i]]);
}
const isLand = i => G.terrain[i] !== T.WATER;
function dist(i, j) { const N = G.N; return Math.hypot((i % N) - (j % N), ((i / N) | 0) - ((j / N) | 0)); }
function inRadius(cx, cy, R, fn) {
  const N = G.N, r = Math.ceil(R);
  for (let y = Math.max(0, cy - r); y <= Math.min(N - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(N - 1, cx + r); x++) {
    const d = Math.hypot(x - cx, y - cy); if (d <= R) fn(y * N + x, d);
  }
}
function addNews(text, kind) { if (kind === 'bad') sfx('news'); G.news.push({ t: G.tick, text, kind: kind || '' }); G.newsDirty = true; }
function raiseAlert(a) { G.H.alert = Math.min(1, G.H.alert + a); }

/* ---- 1ティック(=1日)進める ---- */
function step() {
  G.tick++; G.tickDead = 0;
  const g = G, n = g.n, N = g.N, tech = g.cfg.tech, rng = Math.random;
  g.wind += (rng() - 0.5) * 0.08;
  const wx = Math.cos(g.wind), wy = Math.sin(g.wind);

  // 防衛カバー範囲
  if (g.tick % 3 === 1) computeCover();
  const hack = g.aiHack > 0 ? 0.25 : 1; if (g.aiHack > 0) g.aiHack--;

  // イベント進行
  for (let k = g.events.length - 1; k >= 0; k--) { const e = g.events[k]; if (e.run(e)) g.events.splice(k, 1); }

  // 気候/塵/食料
  if (g.climateOn > 0) { g.climateOn--; g.temp += 0.0045 * g.power; g.sea += 0.00028 * g.power; }
  g.dust *= 0.9985;
  if (g.blight > 0) g.blight--;
  g.foodMult = Math.max(0.15, (1 - g.temp * 0.17) * (1 - Math.min(0.9, g.dust)) * (g.blight > 0 ? 0.3 : 1));
  const seaLevel = g.sea;

  // ---- 火災 ----
  const fireNew = [];
  if (g.totFire > 0 || g.tick % 5 === 0) for (let i = 0; i < n; i++) {
    const f = g.fire[i]; if (f <= 0) continue;
    if (g.terrain[i] === T.WATER || g.flood[i] > 0.25) { g.fire[i] = 0; continue; }
    const cover = g.fireCover[i] * tech.fire * hack;
    if (g.fuel[i] > 0.04) {
      g.fuel[i] -= 0.035 + 0.05 * f;
      g.fire[i] = Math.min(1.2, f + 0.06 - cover * 0.1);
      if (g.terrain[i] === T.FOREST && g.fuel[i] < 0.6) { g.terrain[i] = T.GRASS; g.burnt[i] = 1; }
      g.burnt[i] = Math.min(1, g.burnt[i] + 0.03);
      // 延焼
      const heat = f * (1 + g.temp * 0.1);
      for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) {
        if (g.nbW[k] < 1) continue; const j = g.nbI[k];
        if (g.fire[j] > 0 || g.fuel[j] <= 0.04 || g.terrain[j] === T.WATER || g.flood[j] > 0.2) continue;
        const dx = (j % N) - (i % N), dy = ((j / N) | 0) - ((i / N) | 0);
        const windF = 1 + 0.7 * (dx * wx + dy * wy) / Math.hypot(dx, dy);
        if (rng() < heat * Math.min(1, g.fuel[j]) * 0.13 * windF) fireNew.push(j);
      }
    } else {
      g.fire[i] = f - 0.12 - cover * 0.1; if (g.fire[i] < 0) g.fire[i] = 0;
    }
    if (g.fire[i] > 0.1) {
      kill(i, g.pop[i] * g.fire[i] * 0.06, 'fire');
      if (g.bld[i] !== B.NONE) damage(i, g.fire[i] * 5 * (BI[g.bld[i]].flam + 0.3));
    } else if (cover > 0 && f > 0) g.fire[i] = Math.max(0, g.fire[i] - cover * 0.2);
  }
  for (const j of fireNew) if (g.fire[j] <= 0) g.fire[j] = 0.25;

  // ---- 洪水(一時) ----
  for (let i = 0; i < n; i++) {
    if (g.terrain[i] === T.WATER) { g.flood[i] = 0; continue; }
    if (g.elev[i] < seaLevel && g.terrain[i] !== T.WATER) {  // 海面上昇で水没
      g.terrain[i] = T.WATER; g.fire[i] = 0;
      if (g.pop[i] > 0) kill(i, g.pop[i] + 1, 'flood');
      g.pop[i] = 0; g.inf[i] = 0; g.imm[i] = 0; g.zom[i] = 0; g.rob[i] = 0; g.bld[i] = B.NONE; g.ruin[i] = 0; g.rad[i] = 0; g.unrest[i] = 0;
      continue;
    }
    const fl = g.flood[i]; if (fl <= 0) continue;
    g.flood[i] = fl - 0.012; if (g.flood[i] < 0) g.flood[i] = 0;
    kill(i, g.pop[i] * Math.min(0.22, fl * 0.1), 'flood');
    if (g.bld[i] !== B.NONE) damage(i, fl * 4 / (1 + BI[g.bld[i]].hp / 100));
    g.zom[i] *= 0.9; g.rob[i] *= 0.9;
  }

  // ---- 溶岩 ----
  for (let i = 0; i < n; i++) {
    const l = g.lava[i]; if (l <= 0) continue;
    g.lava[i] = l - 0.012;
    kill(i, g.pop[i] * 0.7 + 0.5, 'lava');
    if (g.bld[i] !== B.NONE) damage(i, 200);
    g.zom[i] = 0; g.rob[i] *= 0.5;
    if (g.fuel[i] > 0.04 && g.fire[i] < 0.3) g.fire[i] = 0.4;
    if (l > 0.35) for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) {
      if (g.nbW[k] < 1) continue; const j = g.nbI[k];
      if (g.lava[j] > 0 || g.terrain[j] === T.WATER) continue;
      if (g.elev[j] <= g.elev[i] + 0.015 && rng() < 0.3 * g.power) { g.lava[j] = l * 0.92; }
    }
  }

  // ---- 放射能 ----
  if (g.tick % 2 === 0) {
    const r2 = new Float32Array(g.rad); let any = false;
    for (let i = 0; i < n; i++) {
      const r = g.rad[i]; if (r <= 0.004) { r2[i] = 0; continue; } any = true;
      r2[i] = r * 0.992 - 0.0006;
      if (r > 0.12) { kill(i, g.pop[i] * Math.min(0.12, r * 0.035), 'rad'); }
      if (r > 0.3) for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { if (g.nbW[k] < 1) continue; const j = g.nbI[k]; const dx = (j % N) - (i % N), dy = ((j / N) | 0) - ((i / N) | 0); r2[j] += r * 0.012 * (1 + 0.8 * (dx * wx + dy * wy)); }
    }
    if (any) for (let i = 0; i < n; i++) g.rad[i] = Math.min(2, Math.max(0, r2[i]));
  }

  // ---- 暴動・戦争 ----
  { const u2 = new Float32Array(g.unrest); let any = false;
    for (let i = 0; i < n; i++) {
      const u = g.unrest[i]; if (u <= 0.005) { u2[i] = 0; continue; } any = true;
      if (g.pop[i] < 0.5) { u2[i] = u * 0.8; continue; }
      const police = g.milCover[i] * tech.mil * hack * 0.05 + 0.006;
      u2[i] = Math.max(0, u - police);
      if (u > 0.2) for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; if (g.pop[j] > 0.5) u2[j] += u * 0.018 * g.nbW[k] * g.power; }
      kill(i, g.pop[i] * u * 0.04, 'war');
      if (u > 0.5) { if (rng() < 0.03 && g.fuel[i] > 0.1 && g.fire[i] <= 0) g.fire[i] = 0.3; if (g.bld[i] !== B.NONE) damage(i, u * 2); }
    }
    if (any) for (let i = 0; i < n; i++) g.unrest[i] = Math.min(1, u2[i]); }

  // ---- ゾンビ・ロボット ----
  updateSwarm(g.zom, { kill: 0.5, convert: 0.8, cause: 'zombie', rot: 0.96, mil: 0.16, melee: tech.melee, hack });
  updateSwarm(g.rob, { kill: 0.55, convert: 0, cause: 'robot', rot: 0.985, mil: 0.12, melee: 0.01, hack });
  // 工場がロボットを量産(AI反乱中)
  if (g.aiHack > 0) for (let i = 0; i < n; i++) { const b = g.bld[i]; if (g.hp[i] > 0 && (b === B.FACTORY || b === B.MIL || b === B.HOSP || b === B.EXO) && g.pop[i] + g.pop[i] >= 0) g.rob[i] = Math.min(60, g.rob[i] + (b === B.FACTORY ? 0.7 : 0.3) * g.power); }

  // ---- 疫病 ----
  if (g.vir.seeded) updateVirus(hack);

  // ---- UFO ----
  updateUFOs(hack);

  // ---- 食料・飢餓 ----
  { const prod = g.cnt.farm * g.foodPer * g.foodMult + g.pop0 * 0.0006, cons = g.totPop * 0.01;
    g.food = Math.min(g.foodCap, g.food + prod - cons);
    g.foodRate = prod - cons;
    if (g.food < 0) {
      g.food = 0; const deficit = Math.min(1, (cons - prod) / Math.max(1, cons));
      const rate = Math.min(0.03, deficit * 0.04);
      if (rate > 0.0005) for (let i = 0; i < n; i++) if (g.pop[i] > 0) kill(i, g.pop[i] * rate, 'famine');
    }
  }

  // ---- 人口の成長・移動・住居喪失 ----
  popDynamics();

  // ---- 人類側の行動 ----
  humanTurn(hack);

  // ---- 後処理 ----
  for (let i = 0; i < n; i++) {
    if (g.pop[i] > 0 && g.pop[i] < 0.25) { const p = g.pop[i]; g.dead.famine += 0; g.totalDead += p; g.tickDead += p; g.pop[i] = 0; g.inf[i] = 0; g.imm[i] = 0; }
    if (g.zom[i] < 0.05) g.zom[i] = 0; if (g.rob[i] < 0.05) g.rob[i] = 0;
    if (g.inf[i] < 0.02) g.inf[i] = 0;
  }
  recount(g);
  // DP
  const frac = g.tickDead / g.pop0;
  const gain = (0.15 + frac * 380) * g.dpMult * (g.cfg.dpScale || 1); g.dp += gain; g.dpTotal += gain;
  g.deathEMA = g.deathEMA * 0.9 + g.tickDead;
  g.shake *= 0.9; g.flash *= 0.88;
  checkMilestones();
}

function computeCover() {
  const g = G, n = g.n; g.milCover.fill(0); g.fireCover.fill(0);
  for (let i = 0; i < n; i++) {
    if (g.hp[i] <= 0) continue; const b = g.bld[i];
    if (b !== B.MIL && b !== B.FIRE) continue;
    const arr = b === B.MIL ? g.milCover : g.fireCover, R = b === B.MIL ? 8 : 6;
    inRadius(i % g.N, (i / g.N) | 0, R, (j, d) => { arr[j] += 1 - d / (R + 1); });
  }
}

function updateSwarm(arr, P) {
  const g = G, n = g.n, N = g.N, tech = g.cfg.tech;
  let total = 0; for (let i = 0; i < n; i++) total += arr[i];
  if (total <= 0) return;
  const add = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const z = arr[i]; if (z <= 0) continue;
    // 人間と戦う
    const p = g.pop[i];
    if (p > 0.3) {
      const k = kill(i, Math.min(p, z * P.kill * g.power * (g.bld[i] === B.SHELTER ? 0.7 : 1)), P.cause);
      if (P.convert) arr[i] += k * P.convert;
    }
    // 迎撃
    const mil = g.milCover[i] * tech.mil * P.hack;
    let loss = z * Math.min(0.45, mil * P.mil) + g.pop[i] * P.melee * (P.convert ? 1 : 0.2);
    if (g.fire[i] > 0.3 && P.convert) loss += z * 0.1;
    arr[i] = Math.max(0, arr[i] - loss);
    if (g.bld[i] !== B.NONE && P.cause === 'robot') damage(i, z * 1.5);
    // 移動(人のいる方へ)
    const zz = arr[i]; if (zz < 0.2) continue;
    let sw = 0, near = 0;
    for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; if (g.flood[j] > 0.3 || g.lava[j] > 0) continue; sw += (g.pop[j] + 0.15) * g.nbW[k]; near += g.pop[j]; }
    if (sw <= 0) continue;
    const mv = zz * (p > 1 ? 0.1 : 0.3);
    for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; if (g.flood[j] > 0.3 || g.lava[j] > 0) continue; add[j] += mv * (g.pop[j] + 0.15) * g.nbW[k] / sw; }
    arr[i] -= mv;
    if (near + p < 1) arr[i] *= P.rot;
  }
  for (let i = 0; i < n; i++) arr[i] += add[i];
}

function updateVirus(hack) {
  const g = G, n = g.n, N = g.N, v = g.vir, tech = g.cfg.tech, L = v.lvl;
  const beta = 0.3 * (1 + 0.38 * L.inf) * g.power ** 0.5;
  const lethal = 0.017 * (1 + 0.55 * L.leth) * g.power ** 0.5;
  const quar = g.H.aware || v.aware ? g.H.alert * tech.quar : 0;
  const gp = g.totPop > 0 ? g.totInf / g.totPop : 0;
  const cureEff = v.done ? 1 : 0;
  const prev = new Float32Array(n);
  for (let i = 0; i < n; i++) prev[i] = g.pop[i] > 0.3 ? g.inf[i] / g.pop[i] : 0;
  const addI = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = g.pop[i]; if (p < 0.3) continue;
    const I = g.inf[i], S = p - I - g.imm[i];
    // 感染
    let force = prev[i];
    for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const f = prev[g.nbI[k]]; if (f > 0) force += f * g.nbW[k] * 0.35 * (1 - quar * 0.55); }
    force += gp * tech.travel * 0.12 * (1 - quar * 0.8);   // 長距離移動
    if (S > 0.05 && force > 0) {
      let ni = beta * force * S;
      if (ni < 1 && I < 1) { ni = Math.random() < ni * 0.5 ? Math.min(S, 1) : 0; }
      addI[i] = Math.min(S, ni);
    }
    if (I > 0) {
      const rec = I * 0.05 * (1 + cureEff * 0.6) ;
      const die = I * lethal * (1 - cureEff * 0.85);
      kill(i, die, 'plague', true);
      g.inf[i] = Math.max(0, g.inf[i] - rec); g.imm[i] += rec;
    }
    if (g.imm[i] > 0) g.imm[i] = Math.max(0, g.imm[i] * (1 - 0.0015 * (1 + L.res * 0.3)));
    // ワクチン
    if (v.done && !(g.aiHack > 0) && S > 0.05) { const vc = Math.min(S, S * 0.04 * (g.cnt.hosp > 0 ? 1 : 0.3)); g.imm[i] += vc; }
  }
  for (let i = 0; i < n; i++) if (addI[i] > 0) { g.inf[i] += addI[i]; if (g.inf[i] > g.pop[i]) g.inf[i] = g.pop[i]; }
  // 発見と治療薬開発
  const deadV = g.dead.plague, infFrac = gp;
  if (!v.aware && (deadV / g.pop0 > 0.002 * (1 + 1.2 * L.stealth) || infFrac > 0.03 * (1 + 1.5 * L.stealth))) {
    v.aware = true; g.H.aware = true; raiseAlert(0.15);
    addNews(g.wi >= 2 ? '【速報】未知の感染症を確認。保健当局が警戒を呼びかけ' : g.wi === 1 ? '【布告】謎の病が各地で蔓延。教会は祈祷を命じた' : '部族に奇妙な病が広まっている…', 'warn');
  }
  if (v.aware && !v.done && g.totInf > 0.5) {
    const hosp = Math.max(0.3, g.cnt.hosp / Math.max(1, g.cfg.init.hosp * g.cfg.cities * 0.8 || 1));
    const rate = tech.research * Math.min(1.5, hosp) * (0.5 + g.H.alert) / (1 + 0.55 * L.res) * (g.aiHack > 0 ? 0 : 1) * (g.totPop / g.pop0 * 0.5 + 0.5);
    v.cure += rate;
    if (v.cure >= 100) { v.cure = 100; v.done = true; addNews(g.wi >= 3 ? '【速報】ワクチン完成!接種開始' : g.wi === 2 ? '【朗報】特効薬が完成。病は克服されつつある' : '【布告】病の治療法が見つかった', 'good'); }
  }
  if (v.done && g.totInf < 0.3 && g.totInf >= 0) { /* 収束 */ }
}

function updateUFOs(hack) {
  const g = G, N = g.N, tech = g.cfg.tech;
  for (let k = g.ufos.length - 1; k >= 0; k--) {
    const u = g.ufos[k];
    u.age++;
    if (u.age > 420 || u.hp <= 0) { if (u.hp <= 0) { g.fx.push({ type: 'boom', x: u.x, y: u.y, age: 0, dur: 0.8, r: 1.5 }); addNews('UFOを1機撃墜', 'good'); } g.ufos.splice(k, 1); continue; }
    // 目標選定
    if (u.tx === undefined || u.cd <= 0) {
      let best = -1, bp = 0;
      for (let t = 0; t < 40; t++) { const i = Math.floor(Math.random() * g.n); if (g.pop[i] > bp && Math.hypot((i % N) - u.x, ((i / N) | 0) - u.y) < 20) { bp = g.pop[i]; best = i; } }
      if (best >= 0) { u.tx = best % N; u.ty = (best / N) | 0; } else if (u.tx === undefined) { u.tx = Math.random() * N; u.ty = Math.random() * N; }
      u.cd = 6 + Math.floor(Math.random() * 6);
    }
    u.cd--;
    const dx = u.tx - u.x, dy = u.ty - u.y, d = Math.hypot(dx, dy);
    if (d > 0.5) { u.x += dx / d * Math.min(d, 0.55); u.y += dy / d * Math.min(d, 0.55); }
    else {
      const i = Math.round(u.y) * N + Math.round(u.x);
      if (i >= 0 && i < g.n) {
        inRadius(Math.round(u.x), Math.round(u.y), 1.5, (j, dd) => {
          kill(j, g.pop[j] * 0.3 * g.power + 1.5, 'ufo');
          if (g.bld[j] !== B.NONE) damage(j, 45 * g.power);
          if (g.fuel[j] > 0.1 && g.fire[j] <= 0 && Math.random() < 0.4) g.fire[j] = 0.3;
        });
        u.beam = 3;
      }
    }
    // 迎撃
    const i2 = Math.max(0, Math.min(g.n - 1, Math.round(u.y) * N + Math.round(u.x)));
    const p = g.milCover[i2] * tech.mil * tech.ufoDef * hack * 0.012;
    if (Math.random() < Math.min(0.3, p)) u.hp--;
    if (u.beam) u.beam--;
  }
}

function popDynamics() {
  const g = G, n = g.n, N = g.N, tech = g.cfg.tech;
  const alert = g.H.alert, shelterAttr = alert > 0.25 ? 1 + alert * 3 : 1;
  const mv = new Float32Array(n);
  const danger = i => g.fire[i] * 1.2 + g.rad[i] * 2 + g.flood[i] * 1.5 + g.lava[i] * 3 + (g.zom[i] + g.rob[i]) * 0.6 / (1 + g.pop[i] * 0.02) + g.unrest[i] * 0.6 + (g.pop[i] > 0.3 ? g.inf[i] / g.pop[i] * 0.4 : 0);
  for (let i = 0; i < n; i++) {
    const p = g.pop[i]; if (p <= 0) continue;
    const cap = g.hp[i] > 0 ? BI[g.bld[i]].cap : 0;
    const d = danger(i);
    // 成長
    const okGrow = d < 0.2 && cap > 0 && g.food > 0 && g.totPop > 0;
    if (okGrow && p < cap) {
      const gr = 0.0025 * (g.wi === 0 ? 1.2 : 1) * (1 - p / cap) * Math.min(1, 0.3 + p / 4);
      g.pop[i] += Math.max(gr * p, p > 1.5 ? 0 : 0);
    }
    // 住居超過 → 流出/困窮
    let out = 0;
    if (p > cap) out = (p - cap) * 0.15 + (cap === 0 ? 0.5 : 0);
    if (d > 0.15) out += p * Math.min(0.35, d * (0.1 + alert * 0.15));
    if (out > 0) {
      out = Math.min(out, g.pop[i]);
      let sw = 0;
      for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; const jc = g.hp[j] > 0 ? BI[g.bld[j]].cap : 0; if (jc <= 0) continue; const room = jc - g.pop[j]; if (room <= 0) continue; const dj = danger(j); if (dj > d + 0.2) continue; sw += room * g.nbW[k] / (1 + dj * 4) * (g.bld[j] === B.SHELTER ? shelterAttr : 1); }
      if (sw > 0) {
        const frac = g.inf[i] / Math.max(0.001, g.pop[i]);
        for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; const jc = g.hp[j] > 0 ? BI[g.bld[j]].cap : 0; if (jc <= 0) continue; const room = jc - g.pop[j]; if (room <= 0) continue; const dj = danger(j); if (dj > d + 0.2) continue; const w = room * g.nbW[k] / (1 + dj * 4) * (g.bld[j] === B.SHELTER ? shelterAttr : 1); mv[j] += out * w / sw; }
        const imf = g.imm[i] / Math.max(0.001, g.pop[i]);
        g.pop[i] -= out; g.inf[i] = Math.max(0, g.inf[i] - out * frac); g.imm[i] = Math.max(0, g.imm[i] - out * imf);
        g._movInf = (g._movInf || 0); // 感染者の移動は簡略化: 感染割合を移動先に持ち越す
        g.inf[i] = Math.min(g.inf[i], g.pop[i]);
        if (frac > 0) for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { const j = g.nbI[k]; const jc = g.hp[j] > 0 ? BI[g.bld[j]].cap : 0; if (jc <= 0) continue; const room = jc - g.pop[j]; if (room <= 0) continue; const dj = danger(j); if (dj > d + 0.2) continue; const w = room * g.nbW[k] / (1 + dj * 4) * (g.bld[j] === B.SHELTER ? shelterAttr : 1); g.inf[j] += out * frac * w / sw * 0.7; }
      } else if (cap === 0) {
        kill(i, Math.min(g.pop[i], out * 0.25), 'famine');
      }
    }
  }
  for (let i = 0; i < n; i++) if (mv[i] > 0) { g.pop[i] += mv[i]; if (g.inf[i] > g.pop[i]) g.inf[i] = g.pop[i]; }
}

/* ---- 人類側の行動(AI) ---- */
function humanTurn(hack) {
  const g = G, H = g.H, tech = g.cfg.tech, N = g.N;
  // 警戒度
  const target = Math.min(1, g.deathEMA / g.pop0 * 55 + (g.totFire > 8 ? 0.15 : 0) + (g.totZom + g.totRob > 3 ? 0.35 : 0) + (g.aiHack > 0 ? 0.5 : 0));
  H.alert += (target - H.alert) * 0.08; H.alert *= 0.997; H.alert = Math.max(0, Math.min(1, H.alert));
  H.budget += g.totPop / g.pop0 * tech.eco * 0.08;
  // 脱出計画
  const need = g.pop0 * 0.12;
  if (!H.exoDone) {
    if (g.cnt.exo > 0) {
      const crew = Math.min(1, g.totPop / need);
      H.exo += g.cfg.exoRate * (0.4 + H.alert * 1.2) * crew * Math.min(1.3, g.cnt.exo * 0.7 + 0.3) * (g.aiHack > 0 ? 0.6 : 1);
    } else H.exo = Math.max(0, H.exo - 0.04);
    if (H.exo >= 100 && g.totPop > 5) { H.exo = 100; H.exoDone = true; g.lost = true; }
  }
  if (g.tick % 6 !== 0) return;
  // 建設
  const afford = (c) => { if (H.budget >= c) { H.budget -= c; return true; } return false; };
  const names = g.cfg.names;
  if (g.cnt.exo === 0 && g.totPop > 8 && H.budget >= 4 && (H.exo > 0 || H.alert > 0.1)) { if (buildSomewhere(B.EXO, g.centers[0], 12)) { H.budget -= 4; addNews('人類が「' + names.exo + '」を再建した', 'warn'); } return; }
  if (g.totFire > 5 && tech.fire > 0.3 && g.cnt.fire < 2 + g.cfg.cities && g.wi >= 2 && afford(2)) { buildNearHazard(B.FIRE, g.fire); return; }
  if (tech.shelterMax > 0 && H.alert > 0.25 && g.cnt.shelter < tech.shelterMax * (0.5 + H.alert) && afford(3)) { if (buildNearPop(B.SHELTER)) { g.built.shelter++; if (g.built.shelter % 3 === 1) addNews('政府が地下シェルターを建設中', 'warn'); } return; }
  if (tech.mil > 0 && (g.totZom + g.totRob + 0 > 2 || g.unrestTotal > 5) && g.cnt.mil < g.cfg.cities + 3 && afford(2.5)) { if (buildNearHazard(B.MIL, g.zom) || buildNearPop(B.MIL)) { g.built.mil++; } return; }
  if (tech.research > 0.05 && H.aware && g.cnt.hosp < g.cfg.cities * 2 + 1 && afford(2.5)) { if (buildNearPop(B.HOSP)) g.built.hosp++; return; }
  if (g.food < g.foodCap * 0.4 && g.cnt.farm < 60 && afford(1)) { buildNearPop(B.FARM); return; }
  // 復興
  if (H.budget >= 0.6) {
    const t = Math.floor(Math.random() * g.n * 1);
    for (let s = 0; s < 60; s++) {
      const i = Math.floor(Math.random() * g.n);
      if (g.terrain[i] === T.WATER || g.bld[i] !== B.NONE || !g.ruin[i]) continue;
      if (hazardAt(i) > 0.05) continue;
      let np = 0; for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) np += g.pop[g.nbI[k]]; if (np < 2) continue;
      const tier = g.cfg.tiers[Math.floor(Math.random() * g.cfg.tiers.length)];
      g.bld[i] = tier; g.hp[i] = BI[tier].hp; g.ruin[i] = 0; g.fuel[i] = Math.max(TERRAIN_FUEL[g.terrain[i]], BI[tier].flam); g.burnt[i] = 0;
      H.budget -= 0.6; break;
    }
  }
}
function hazardAt(i) { const g = G; return g.fire[i] + g.rad[i] + g.flood[i] + g.lava[i] + g.zom[i] * 0.2 + g.rob[i] * 0.2 + g.unrest[i] * 0.5; }
function buildSomewhere(type, center, R) {
  const g = G, N = g.N; let best = -1, bs = 1e9;
  for (let s = 0; s < 80; s++) {
    const x = Math.max(0, Math.min(N - 1, Math.round(center.x + (Math.random() - 0.5) * 2 * R))), y = Math.max(0, Math.min(N - 1, Math.round(center.y + (Math.random() - 0.5) * 2 * R)));
    const i = y * N + x; const t = g.terrain[i]; if (t === T.WATER || t === T.MOUNT || t === T.HILL) continue;
    if (g.bld[i] !== B.NONE && g.bld[i] !== B.FARM) continue; if (hazardAt(i) > 0.05) continue;
    let coast = 0; for (const j of [i - 1, i + 1, i - N, i + N]) if (j >= 0 && j < g.n && g.terrain[j] === T.WATER) coast = 1;
    const sc = Math.hypot(x - center.x, y - center.y) - coast * 6; if (sc < bs) { bs = sc; best = i; }
  }
  if (best < 0) return false; place(best, type); return true;
}
function place(i, type) { const g = G; g.bld[i] = type; g.hp[i] = BI[type].hp; g.ruin[i] = 0; g.fuel[i] = Math.max(TERRAIN_FUEL[g.terrain[i]], BI[type].flam); if (g.terrain[i] === T.FOREST) g.terrain[i] = T.GRASS; g.pop[i] = Math.min(g.pop[i], BI[type].cap); g.fx.push({ type: 'build', x: i % g.N, y: (i / g.N) | 0, age: 0, dur: 0.6 }); }
function buildNearPop(type) {
  const g = G, N = g.N; let best = -1, bs = -1;
  for (let s = 0; s < 70; s++) {
    const i = Math.floor(Math.random() * g.n); const t = g.terrain[i]; if (t === T.WATER || t === T.MOUNT) continue;
    if (g.bld[i] !== B.NONE) continue; if (hazardAt(i) > 0.05) continue;
    let np = 0; for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) np += g.pop[g.nbI[k]];
    if (np > bs) { bs = np; best = i; }
  }
  if (best < 0 || bs < 3) return false; place(best, type); return true;
}
function buildNearHazard(type, arr) {
  const g = G; let best = -1, bs = -1;
  for (let s = 0; s < 70; s++) {
    const i = Math.floor(Math.random() * g.n); const t = g.terrain[i]; if (t === T.WATER || t === T.MOUNT) continue;
    if (g.bld[i] !== B.NONE) continue; if (hazardAt(i) > 0.05) continue;
    let hz = 0, np = 0; for (let k = g.nbS[i]; k < g.nbS[i + 1]; k++) { hz += arr[g.nbI[k]]; np += g.pop[g.nbI[k]]; }
    const sc = hz * 2 + np * 0.1; if (sc > bs && np > 1) { bs = sc; best = i; }
  }
  if (best < 0) return false; place(best, type); return true;
}

/* ---- ニュース・マイルストーン ---- */
function checkMilestones() {
  const g = G, m = g.milestones, r = g.totPop / g.pop0, eraN = g.wi;
  const once = (k, cond, text, kind) => { if (!m[k] && cond) { m[k] = 1; addNews(text, kind); } };
  once('p90', r < 0.9, ['部族の人口が減り始めた…', '王国の民が次々に倒れている', '人口が1割減少。政府は原因を調査中', '世界人口が1割減少。国連が緊急会合', '世界人口が1割減少。連邦評議会が非常事態を宣言'][eraN], 'warn');
  once('p75', r < 0.75, '人類の4分の1が失われた', 'bad');
  once('p50', r < 0.5, '人類の半分が死亡。文明は崩壊の瀬戸際', 'bad');
  once('p25', r < 0.25, '生存者は4分の1以下。社会機能は停止', 'bad');
  once('p10', r < 0.1, '人類は絶滅の危機に瀕している', 'bad');
  once('p02', r < 0.02, '生存者はわずか。誰も記録を取る者はいない', 'bad');
  once('exo25', g.H.exo > 25, '「' + g.cfg.exoName + '」が進行中(25%)', 'warn');
  once('exo50', g.H.exo > 50, '脱出計画が半分を超えた!阻止せよ', 'warn');
  once('exo80', g.H.exo > 80, '脱出計画、最終段階!', 'warn');
  once('cure50', g.vir.cure > 50 && !g.vir.done, '治療薬の開発が半ばまで進展', 'good');
  if (g.dead.zombie > 1) once('zom', true, g.wi <= 1 ? '死者が起き上がり、人を襲っている!' : '【速報】「死者が歩いている」との通報が相次ぐ', 'bad');
  if (g.dead.robot > 1) once('rob', true, '【緊急】自動機械が人間を攻撃!機械を止められない', 'bad');
  if (g.dead.rad > 5) once('rad', true, '放射能汚染区域が拡大している', 'bad');
  if (g.dead.famine > 20) once('fam', true, '食糧不足で餓死者が出始めた', 'bad');
  if (g.dead.war > 10) once('war', true, '各地で暴動。人々が互いに殺し合っている', 'bad');
  if (g.climateOn > 0 && g.sea > WATERLINE + 0.01) once('sea', true, '海面上昇により沿岸の都市が水没し始めた', 'bad');
  if (g.totPop < g.pop0 * 0.15 && g.tick % 150 === 0) addNews('生存者の集落が各地に点在している…', 'warn');
  if (g.totPop <= 0.01 && !g.won && !g.lost) g.won = true;
}
