'use strict';
/* ====== 描画(アイソメトリック) ====== */
const TW = 64, TH = 32;
const R = { canvas: null, ctx: null, mini: null, mctx: null, cam: { x: 0, y: 0, zoom: 1 }, hover: null, tool: null, time: 0, W: 0, H: 0, dpr: 1, banner: null };

function initRender() {
  R.canvas = document.getElementById('view'); R.ctx = R.canvas.getContext('2d');
  R.mini = document.getElementById('minimap'); R.mctx = R.mini.getContext('2d');
  resizeCanvas(); window.addEventListener('resize', resizeCanvas);
}
function resizeCanvas() {
  const wrap = document.getElementById('viewwrap'); const dpr = Math.min(2, window.devicePixelRatio || 1);
  R.W = wrap.clientWidth; R.H = wrap.clientHeight; R.dpr = dpr;
  R.canvas.width = Math.max(1, Math.floor(R.W * dpr)); R.canvas.height = Math.max(1, Math.floor(R.H * dpr));
}
function resetCamera() {
  const N = G.N; R.cam.x = 0; R.cam.y = N * TH / 2;
  R.cam.zoom = Math.min(R.W / (N * TW * 0.85), R.H / (N * TH * 0.95));
  R.cam.zoom = Math.max(0.35, Math.min(1.6, R.cam.zoom));
}
const tileToWorld = (x, y) => [(x - y) * TW / 2, (x + y) * TH / 2];
function screenToTile(px, py) {
  const c = R.cam, wx = (px - R.W / 2) / c.zoom + c.x, wy = (py - R.H / 2) / c.zoom + c.y;
  const a = wx / (TW / 2), b = wy / (TH / 2);
  return [Math.round((a + b) / 2), Math.round((b - a) / 2)];
}

/* ---- 色ユーティリティ ---- */
const colCache = new Map();
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function shade(h, f) { const k = h + f; let v = colCache.get(k); if (v) return v; const [r, g, b] = hexToRgb(h); v = `rgb(${Math.min(255, r * f) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f) | 0})`; colCache.set(k, v); return v; }
const GROUND = ['#2a5d9e', '#d9c38a', '#62a043', '#4a8a35', '#8a9150', '#8d8f93'];
function groundColor(i) {
  const g = G, t = g.terrain[i], x = i % g.N, y = (i / g.N) | 0;
  const v = 0.93 + hash2(x, y) * 0.1, e = g.elev[i];
  let f = v * (t === T.WATER ? Math.max(0.72, 0.6 + (e / WATERLINE) * 0.5) : 0.85 + (e - WATERLINE) * 0.35);
  f = Math.round(f * 40) / 40;
  return shade(GROUND[t], f);
}

function diamond(ctx, cx, cy, w, h) { ctx.beginPath(); ctx.moveTo(cx, cy - h); ctx.lineTo(cx + w, cy); ctx.lineTo(cx, cy + h); ctx.lineTo(cx - w, cy); ctx.closePath(); }
function box(ctx, cx, cy, s, ht, top, left, right) {
  const w = TW / 2 * s, h = TH / 2 * s;
  ctx.fillStyle = left; ctx.beginPath(); ctx.moveTo(cx - w, cy - ht); ctx.lineTo(cx, cy + h - ht); ctx.lineTo(cx, cy + h); ctx.lineTo(cx - w, cy); ctx.closePath(); ctx.fill();
  ctx.fillStyle = right; ctx.beginPath(); ctx.moveTo(cx + w, cy - ht); ctx.lineTo(cx, cy + h - ht); ctx.lineTo(cx, cy + h); ctx.lineTo(cx + w, cy); ctx.closePath(); ctx.fill();
  ctx.fillStyle = top; diamond(ctx, cx, cy - ht, w, h); ctx.fill();
}
function pyramid(ctx, cx, cy, s, ht, roof, left, right) { // 屋根(四角錐)
  const w = TW / 2 * s, h = TH / 2 * s;
  ctx.fillStyle = left; ctx.beginPath(); ctx.moveTo(cx - w, cy); ctx.lineTo(cx, cy + h); ctx.lineTo(cx, cy - ht); ctx.closePath(); ctx.fill();
  ctx.fillStyle = right; ctx.beginPath(); ctx.moveTo(cx + w, cy); ctx.lineTo(cx, cy + h); ctx.lineTo(cx, cy - ht); ctx.closePath(); ctx.fill();
  ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(cx - w, cy); ctx.lineTo(cx, cy - h); ctx.lineTo(cx, cy - ht); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + w, cy); ctx.lineTo(cx, cy - h); ctx.lineTo(cx, cy - ht); ctx.closePath(); ctx.fill();
}

// 世代ごとの建物パレット
const PAL = [
  { wall: '#a98462', roof: '#c9a45c', apt: '#b99a78', glass: '#8aa' },
  { wall: '#ddd0aa', roof: '#9a4b33', apt: '#c9bb94', glass: '#9ab' },
  { wall: '#b86a4e', roof: '#4a4a52', apt: '#a35a42', glass: '#8fa0b0' },
  { wall: '#e8e8e8', roof: '#6f7f95', apt: '#d5dbe4', glass: '#79b3dd' },
  { wall: '#e9fbff', roof: '#4cc9f0', apt: '#c2ecff', glass: '#6ee7ff' },
];

function drawBuilding(ctx, i, cx, cy, t) {
  const g = G, b = g.bld[i], bi = BI[b], pal = PAL[g.wi], ratio = Math.max(0, g.hp[i] / bi.hp);
  const dmg = ratio < 0.5 ? 0.6 + ratio * 0.8 : 1;
  const hs = 0.45 + 0.55 * Math.min(1, ratio * 1.3);
  const x = i % g.N, y = (i / g.N) | 0, hv = hash2(x * 3, y * 7);
  const burnt = g.burnt[i];
  const f = dmg * (1 - burnt * 0.25);
  const S = (c, k) => shade(c, k * f);
  switch (b) {
    case B.HUT: {
      box(ctx, cx, cy, 0.5, 4 * hs, S(pal.wall, 1.05), S(pal.wall, 0.8), S(pal.wall, 0.65));
      pyramid(ctx, cx, cy - 4 * hs, 0.62, 7 * hs, S(pal.roof, 1.0), S(pal.roof, 0.78), S(pal.roof, 0.62)); break;
    }
    case B.HOUSE: {
      const hh = (7 + hv * 4) * hs;
      box(ctx, cx, cy, 0.66, hh, S(pal.wall, 1.05), S(pal.wall, 0.82), S(pal.wall, 0.68));
      pyramid(ctx, cx, cy - hh, 0.74, 8 * hs, S(pal.roof, 1.05), S(pal.roof, 0.8), S(pal.roof, 0.65)); break;
    }
    case B.APT: {
      const hh = (24 + hv * 8) * hs;
      box(ctx, cx, cy, 0.74, hh, S(pal.apt, 1.1), S(pal.apt, 0.85), S(pal.apt, 0.68)); windows(ctx, cx, cy, 0.74, hh, g.wi >= 3 ? '#cfe9ff' : '#3b3f4a', 5); break;
    }
    case B.TOWER: {
      const hh = (46 + hv * 22) * hs;
      box(ctx, cx, cy, 0.7, hh, S(pal.glass, 1.15), S(pal.glass, 0.9), S(pal.glass, 0.7)); windows(ctx, cx, cy, 0.7, hh, '#e8f6ff', 4);
      if (g.wi === 4 && ratio > 0.5) { ctx.fillStyle = '#6ee7ff'; ctx.fillRect(cx - 1, cy - hh - 10, 2, 10); }
      else if (hv > 0.5) { ctx.fillStyle = '#ccc'; ctx.fillRect(cx - 0.5, cy - hh - 8, 1, 8); } break;
    }
    case B.FARM: {
      ctx.fillStyle = S('#9cc44a', 1 + hv * 0.1); diamond(ctx, cx, cy, TW / 2 * 0.86, TH / 2 * 0.86); ctx.fill();
      ctx.strokeStyle = S('#6f9a30', 1); ctx.lineWidth = 1;
      for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(cx + k * 8 - 14, cy + k * 4 - 7 + 0); ctx.lineTo(cx + k * 8 + 14, cy + k * 4 + 7); ctx.stroke(); }
      break;
    }
    case B.FACTORY: {
      box(ctx, cx, cy, 0.82, 12 * hs, S('#9aa0aa', 1.1), S('#9aa0aa', 0.82), S('#9aa0aa', 0.62));
      box(ctx, cx + 8, cy - 2, 0.2, 26 * hs, S('#7a6b60', 1.1), S('#7a6b60', 0.8), S('#7a6b60', 0.6));
      if (ratio > 0.4) for (let k = 0; k < 3; k++) { const ph = (t * 0.6 + k * 0.33) % 1; ctx.fillStyle = `rgba(90,90,90,${0.5 * (1 - ph)})`; ctx.beginPath(); ctx.arc(cx + 8 + ph * 8, cy - 28 - ph * 22, 3 + ph * 5, 0, 6.3); ctx.fill(); }
      break;
    }
    case B.HOSP: {
      box(ctx, cx, cy, 0.78, 20 * hs, '#fff', S('#e9eef2', 0.85), S('#e9eef2', 0.68));
      ctx.fillStyle = '#e63946'; ctx.fillRect(cx + 3, cy - 14 * hs, 6, 2); ctx.fillRect(cx + 5, cy - 16 * hs, 2, 6);
      if (g.wi <= 1) { ctx.fillStyle = '#fff'; ctx.fillRect(cx - 1, cy - 28 * hs, 2, 8); ctx.fillRect(cx - 3, cy - 26 * hs, 6, 2); }
      break;
    }
    case B.SHELTER: {
      box(ctx, cx, cy, 0.84, 4, S('#7d848c', 1.1), S('#7d848c', 0.8), S('#7d848c', 0.6));
      ctx.fillStyle = '#e9c46a'; diamond(ctx, cx, cy - 4, 8, 4); ctx.fill(); ctx.fillStyle = '#222'; diamond(ctx, cx, cy - 4, 4.5, 2.2); ctx.fill(); break;
    }
    case B.MIL: {
      if (g.wi <= 1) { // 城
        box(ctx, cx, cy, 0.8, 14 * hs, S('#aaa59a', 1.1), S('#aaa59a', 0.82), S('#aaa59a', 0.64));
        for (const dx of [-10, 0, 10]) { ctx.fillStyle = S('#8d887e', 1); ctx.fillRect(cx + dx - 2, cy - 14 * hs - 4 + Math.abs(dx) / 10 * 0, 4, 4); }
        ctx.fillStyle = '#c1121f'; ctx.fillRect(cx, cy - 14 * hs - 14, 1, 10); ctx.fillRect(cx + 1, cy - 14 * hs - 14, 5, 3);
      } else {
        box(ctx, cx, cy, 0.84, 9 * hs, S('#5d7050', 1.05), S('#5d7050', 0.82), S('#5d7050', 0.62));
        box(ctx, cx - 6, cy + 3, 0.22, 16 * hs, S('#445', 1.1), S('#445', 0.8), S('#445', 0.6));
        ctx.fillStyle = '#e63946'; ctx.fillRect(cx - 6, cy - 22 * hs, 1, 6);
        if (g.wi >= 3) { ctx.fillStyle = '#ccc'; ctx.beginPath(); ctx.arc(cx + 6, cy - 12 * hs, 3, 0, 6.3); ctx.fill(); }
      }
      break;
    }
    case B.EXO: drawExo(ctx, cx, cy, hs, f, t); break;
    case B.FIRE: {
      box(ctx, cx, cy, 0.7, 10 * hs, S('#d44', 1.05), S('#d44', 0.8), S('#d44', 0.62)); ctx.fillStyle = '#fff'; ctx.fillRect(cx + 2, cy - 6 * hs, 7, 2); break;
    }
  }
}
function windows(ctx, cx, cy, s, ht, col, rows) {
  const w = TW / 2 * s, h = TH / 2 * s; ctx.fillStyle = col; ctx.globalAlpha = 0.75;
  const n = Math.max(2, Math.floor(ht / 7));
  for (let r = 1; r < n; r++) { const yy = cy - r * ht / n; for (let k = 1; k <= 2; k++) { ctx.fillRect(cx - w * k / 3 - 1, yy + h * k / 3 - 2, 2, 2); ctx.fillRect(cx + w * k / 3 - 1, yy + h * k / 3 - 2, 2, 2); } }
  ctx.globalAlpha = 1;
}
function drawExo(ctx, cx, cy, hs, f, t) {
  const g = G, wi = g.wi;
  if (wi <= 1) { // 船と帆
    ctx.fillStyle = shade('#7a5230', f); ctx.beginPath(); ctx.moveTo(cx - 14, cy - 4); ctx.lineTo(cx + 14, cy - 4); ctx.lineTo(cx + 8, cy + 3); ctx.lineTo(cx - 8, cy + 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5b3d22'; ctx.fillRect(cx - 1, cy - 26 * hs, 2, 22 * hs);
    ctx.fillStyle = '#f1ebd8'; ctx.beginPath(); ctx.moveTo(cx + 1, cy - 25 * hs); ctx.lineTo(cx + 14, cy - 8); ctx.lineTo(cx + 1, cy - 8); ctx.closePath(); ctx.fill();
  } else if (wi === 2) { // 飛行船
    box(ctx, cx, cy, 0.5, 6, '#777', '#666', '#555');
    ctx.fillStyle = shade('#d8d0b8', f); ctx.beginPath(); ctx.ellipse(cx, cy - 22 * hs, 20, 8, -0.2, 0, 6.3); ctx.fill();
    ctx.fillStyle = shade('#b0a890', f); ctx.beginPath(); ctx.ellipse(cx, cy - 20 * hs, 20, 5, -0.2, 0, 3.2); ctx.fill();
  } else { // ロケット
    box(ctx, cx, cy, 0.6, 3, '#555', '#444', '#333');
    ctx.fillStyle = shade(wi === 4 ? '#e8fbff' : '#f4f4f4', f); ctx.beginPath(); ctx.moveTo(cx - 5, cy - 3); ctx.lineTo(cx - 5, cy - 30 * hs); ctx.lineTo(cx, cy - 42 * hs); ctx.lineTo(cx + 5, cy - 30 * hs); ctx.lineTo(cx + 5, cy - 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade('#d62828', f); ctx.beginPath(); ctx.moveTo(cx - 5, cy - 30 * hs); ctx.lineTo(cx, cy - 42 * hs); ctx.lineTo(cx + 5, cy - 30 * hs); ctx.closePath(); ctx.fill();
    ctx.fillRect(cx - 9, cy - 8, 4, 8); ctx.fillRect(cx + 5, cy - 8, 4, 8);
  }
  // 進捗リング
  const p = g.H.exo / 100; if (p > 0.02) { ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy - 52 * hs, 6, -Math.PI / 2, -Math.PI / 2 + p * 6.283); ctx.stroke(); ctx.fillStyle = '#ffd166'; ctx.font = 'bold 8px sans-serif'; }
}

function render(dt) {
  const ctx = R.ctx, g = G; if (!g) return;
  R.time += dt; const t = R.time, c = R.cam, dpr = R.dpr, N = g.N;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 空の色(崩壊度に応じて)
  const doom = 1 - Math.max(0, g.totPop / g.pop0);
  ctx.fillStyle = `rgb(${14 + doom * 22 | 0},${20 + doom * 4 | 0},${36 - doom * 8 | 0})`; ctx.fillRect(0, 0, R.canvas.width, R.canvas.height);
  const sh = g.shake * 7, shx = (Math.random() - 0.5) * sh, shy = (Math.random() - 0.5) * sh;
  ctx.setTransform(dpr * c.zoom, 0, 0, dpr * c.zoom, dpr * (R.W / 2 - c.x * c.zoom + shx), dpr * (R.H / 2 - c.y * c.zoom + shy));
  // 描画範囲
  const x0 = c.x - R.W / 2 / c.zoom - TW, x1 = c.x + R.W / 2 / c.zoom + TW, y0 = c.y - R.H / 2 / c.zoom - 100, y1 = c.y + R.H / 2 / c.zoom + TH;
  const vis = (cx, cy) => cx > x0 && cx < x1 && cy > y0 && cy < y1 + 60;
  const hw = TW / 2, hh = TH / 2;
  const lod = c.zoom < 0.6;
  const roadCol = g.wi <= 1 ? '#a38f66' : '#50545c';
  // --- パス1: 地面 ---
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = (x - y) * hw, cy = (x + y) * hh; if (!vis(cx, cy)) continue;
    const i = y * N + x, tr = g.terrain[i];
    let col = groundColor(i);
    if (tr === T.WATER) { // 波の揺らぎ
      const w = Math.sin(t * 1.4 + x * 0.7 + y * 0.5) * 0.04; ctx.fillStyle = col; diamond(ctx, cx, cy, hw + 0.5, hh + 0.5); ctx.fill();
      if (w > 0.03) { ctx.fillStyle = 'rgba(255,255,255,0.07)'; diamond(ctx, cx, cy, hw * 0.6, hh * 0.6); ctx.fill(); }
      if (g.flood[i] > 0) { } continue;
    }
    ctx.fillStyle = col; diamond(ctx, cx, cy, hw + 0.6, hh + 0.6); ctx.fill();
    if (g.bld[i] === B.ROAD) { ctx.fillStyle = roadCol; diamond(ctx, cx, cy, hw * 0.98, hh * 0.98); ctx.fill(); if (g.wi >= 2) { ctx.fillStyle = 'rgba(255,230,120,0.45)'; ctx.fillRect(cx - 1, cy - 1, 2, 2); } }
    if (g.burnt[i] > 0.05) { ctx.fillStyle = `rgba(20,14,10,${Math.min(0.7, g.burnt[i] * 0.6)})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); }
    if (g.crater[i]) { ctx.fillStyle = 'rgba(45,30,20,0.85)'; ctx.beginPath(); ctx.ellipse(cx, cy, hw * 0.75, hh * 0.75, 0, 0, 6.3); ctx.fill(); ctx.fillStyle = 'rgba(15,10,8,0.8)'; ctx.beginPath(); ctx.ellipse(cx, cy + 1, hw * 0.45, hh * 0.45, 0, 0, 6.3); ctx.fill(); }
    if (g.ruin[i] && g.bld[i] === B.NONE) { ctx.fillStyle = 'rgba(70,65,60,0.85)'; const r = hash2(x, y); ctx.fillRect(cx - 9 + r * 6, cy - 3, 6, 3); ctx.fillRect(cx + 1, cy - 1 + r * 3, 7, 3); ctx.fillStyle = 'rgba(40,35,30,0.9)'; ctx.fillRect(cx - 3, cy + 2, 5, 2); }
    if (g.rad[i] > 0.05) { ctx.fillStyle = `rgba(140,255,40,${Math.min(0.55, g.rad[i] * 0.4) * (0.8 + 0.2 * Math.sin(t * 3 + x))})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); }
    if (g.unrest[i] > 0.1) { ctx.fillStyle = `rgba(255,50,80,${Math.min(0.4, g.unrest[i] * 0.4)})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); }
    if (g.pop[i] > 0.3 && g.inf[i] > 0.05) { const fr = g.inf[i] / g.pop[i]; ctx.fillStyle = `rgba(190,60,255,${Math.min(0.55, fr * 0.7)})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); }
    if (g.lava[i] > 0) { const l = Math.min(1, g.lava[i] * 1.4); ctx.fillStyle = `rgba(255,${80 + 80 * Math.sin(t * 5 + x * 2) | 0},20,${0.5 + l * 0.45})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); }
    if (g.flood[i] > 0.02) { ctx.fillStyle = `rgba(60,130,230,${Math.min(0.75, 0.25 + g.flood[i] * 0.4)})`; diamond(ctx, cx, cy, hw, hh); ctx.fill(); if (Math.sin(t * 3 + x + y) > 0.6) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(cx - 5, cy, 8, 1); } }
  }
  // --- パス2: 立体物 ---
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = (x - y) * hw, cy = (x + y) * hh; if (!vis(cx, cy)) continue;
    const i = y * N + x, tr = g.terrain[i], b = g.bld[i];
    if (tr === T.WATER) continue;
    const hv = hash2(x + 9, y + 3);
    if (tr === T.FOREST && b === B.NONE) { for (let k = 0; k < (lod ? 1 : 3); k++) { const ox = (hash2(x + k, y * 3) - 0.5) * 34, oy = (hash2(x * 5, y + k) - 0.5) * 12; tree(ctx, cx + ox, cy + oy, 0.8 + hash2(x + k * 7, y) * 0.5, g.burnt[i]); } }
    else if (tr === T.HILL && b === B.NONE) { ctx.fillStyle = 'rgba(30,40,10,0.18)'; ctx.beginPath(); ctx.moveTo(cx - 24, cy + 2); ctx.lineTo(cx, cy - 12); ctx.lineTo(cx + 24, cy + 2); ctx.lineTo(cx, cy + 10); ctx.closePath(); ctx.fill(); mount(ctx, cx, cy, 12, 22, '#8fa05a', '#6f8040', '#5b6a35'); }
    else if (tr === T.MOUNT && b === B.NONE) { mount(ctx, cx, cy, 30 + hv * 10, 28, '#a6a8ad', '#85878d', '#6b6d73', true); if (g.lava[i] > 0 || g.fx.some(f => f.type === 'erupt' && f.x === x && f.y === y)) { ctx.fillStyle = '#ff6a00'; ctx.beginPath(); ctx.arc(cx, cy - 30, 4, 0, 6.3); ctx.fill(); } }
    if (b !== B.NONE && b !== B.ROAD && b !== B.FARM) drawBuilding(ctx, i, cx, cy, t); else if (b === B.FARM) drawBuilding(ctx, i, cx, cy, t);
    // 人
    const p = g.pop[i];
    if (p > 0.3) {
      const k = Math.min(lod ? 3 : 9, 1 + Math.floor(Math.sqrt(p) * 0.9)), fr = g.inf[i] / p;
      for (let q = 0; q < k; q++) {
        const ph = hash2(x * 13 + q, y * 17 + q * 3), ph2 = hash2(x * 5 + q * 9, y * 11 + q);
        let px = cx + (ph - 0.5) * 30 + Math.sin(t * (0.6 + ph2) + q) * 3, py = cy + (ph2 - 0.5) * 12 + 5 + Math.cos(t * (0.5 + ph) + q) * 1.5;
        if (BI[b].h > 16) { py = cy + hh * 0.65 + (ph2 - 0.5) * 3; px = cx + (ph - 0.5) * 26; }
        ctx.fillStyle = (q / k) < fr * 1.4 ? '#c46bff' : '#ffeab8'; ctx.fillRect(px - 1, py - 2.5, 2, 3);
      }
    }
    if (g.zom[i] > 0.1) { const k = Math.min(10, 1 + Math.floor(g.zom[i] * 0.7)); for (let q = 0; q < k; q++) { const ph = hash2(x * 31 + q, y * 7), ph2 = hash2(x + q * 5, y * 9 + q); const px = cx + (ph - 0.5) * 30 + Math.sin(t * 1.5 + q * 2) * 3, py = cy + (ph2 - 0.5) * 12 + 4; ctx.fillStyle = '#4b8f2a'; ctx.fillRect(px - 1.5, py - 4, 3, 5); ctx.fillStyle = '#e63946'; ctx.fillRect(px - 1, py - 3.5, 1, 1); } }
    if (g.rob[i] > 0.1) { const k = Math.min(10, 1 + Math.floor(g.rob[i] * 0.5)); for (let q = 0; q < k; q++) { const ph = hash2(x * 31 + q, y * 7), ph2 = hash2(x + q * 5, y * 9 + q); const px = cx + (ph - 0.5) * 30 + Math.sin(t * 2 + q * 2) * 3, py = cy + (ph2 - 0.5) * 12 + 4; ctx.fillStyle = '#9fb3c8'; ctx.fillRect(px - 2, py - 5, 4, 6); ctx.fillStyle = '#ff2a2a'; ctx.fillRect(px - 1, py - 4, 2, 1); } }
    // 炎・煙
    if (g.fire[i] > 0.05) flames(ctx, cx, cy, g.fire[i], t, x, y);
    if (g.lava[i] > 0.3 && Math.sin(t * 4 + x * 3 + y) > 0.7) { ctx.fillStyle = '#ffb347'; ctx.fillRect(cx + (hv - 0.5) * 20, cy - 4 - (t * 20) % 10, 2, 2); }
  }
  // UFO
  for (const u of g.ufos) { const [sx, sy] = tileToWorld(u.x, u.y); drawUfo(ctx, sx, sy - 46, u, t); }
  // エフェクト
  drawFx(ctx, t);
  // ホバー
  drawHover(ctx, t);
  // --- スクリーン空間オーバーレイ ---
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (g.dust > 0.02) { ctx.fillStyle = `rgba(60,40,25,${Math.min(0.55, g.dust * 0.65)})`; ctx.fillRect(0, 0, R.W, R.H); }
  if (g.temp > 0.1) { ctx.fillStyle = `rgba(255,90,20,${Math.min(0.25, g.temp * 0.04)})`; ctx.fillRect(0, 0, R.W, R.H); }
  if (g.aiHack > 0) { ctx.fillStyle = `rgba(255,0,40,${0.05 + 0.04 * Math.sin(t * 6)})`; ctx.fillRect(0, 0, R.W, R.H); ctx.fillStyle = '#ff3355'; ctx.font = 'bold 12px monospace'; ctx.fillText('⚠ AI REBELLION: 防衛システム機能不全', 12, R.H - 14); }
  if (g.flash > 0.02) { ctx.fillStyle = `rgba(255,250,230,${Math.min(0.9, g.flash)})`; ctx.fillRect(0, 0, R.W, R.H); }
  // バナー
  for (const f of g.fx) if (f.type === 'text') { const a = Math.min(1, Math.min(f.age / 0.2, (f.dur - f.age) / 0.5)); ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#a00'; ctx.lineWidth = 6; ctx.font = 'bold 54px "Hiragino Sans","Yu Gothic",sans-serif'; ctx.textAlign = 'center'; ctx.strokeText(f.text, R.W / 2, R.H * 0.28); ctx.fillText(f.text, R.W / 2, R.H * 0.28); ctx.textAlign = 'left'; ctx.globalAlpha = 1; }
}

function tree(ctx, x, y, s, burnt) {
  const dark = burnt > 0.3;
  ctx.fillStyle = dark ? '#2a2420' : '#2d5a22'; ctx.beginPath(); ctx.moveTo(x - 5 * s, y); ctx.lineTo(x, y - 14 * s); ctx.lineTo(x + 5 * s, y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = dark ? '#3a302a' : '#3f7a2e'; ctx.beginPath(); ctx.moveTo(x - 4 * s, y - 5 * s); ctx.lineTo(x, y - 17 * s); ctx.lineTo(x + 4 * s, y - 5 * s); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a3a22'; ctx.fillRect(x - 0.7, y, 1.4, 2);
}
function mount(ctx, x, y, hw, ht, light, mid, dark, snow) {
  ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(x - hw, y + 4); ctx.lineTo(x + 3, y - ht); ctx.lineTo(x + hw * 1.1, y + 4); ctx.lineTo(x, y + 9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = mid; ctx.beginPath(); ctx.moveTo(x - hw, y + 4); ctx.lineTo(x + 3, y - ht); ctx.lineTo(x + 2, y + 9); ctx.closePath(); ctx.fill();
  ctx.fillStyle = light; ctx.beginPath(); ctx.moveTo(x - hw * 0.6, y - 4); ctx.lineTo(x + 3, y - ht); ctx.lineTo(x - 2, y - ht * 0.3); ctx.closePath(); ctx.fill();
  if (snow) { ctx.fillStyle = '#f4f7fb'; ctx.beginPath(); ctx.moveTo(x + 3, y - ht); ctx.lineTo(x - 5, y - ht * 0.68); ctx.lineTo(x + 0, y - ht * 0.74); ctx.lineTo(x + 4, y - ht * 0.66); ctx.lineTo(x + 9, y - ht * 0.72); ctx.closePath(); ctx.fill(); }
}
function flames(ctx, cx, cy, f, t, x, y) {
  const n = Math.min(4, 1 + Math.floor(f * 3.2));
  for (let k = 0; k < n; k++) {
    const ph = hash2(x * 3 + k, y * 5), ox = (ph - 0.5) * 22, fl = 0.7 + 0.5 * Math.sin(t * 9 + ph * 20 + k), H = (7 + 14 * f) * fl;
    const bx = cx + ox, by = cy + (hash2(x + k, y * 9) - 0.5) * 8;
    ctx.fillStyle = 'rgba(255,90,10,0.9)'; ctx.beginPath(); ctx.moveTo(bx - 4, by); ctx.quadraticCurveTo(bx - 3, by - H * 0.6, bx + Math.sin(t * 7 + k) * 2, by - H); ctx.quadraticCurveTo(bx + 4, by - H * 0.5, bx + 4, by); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,215,70,0.95)'; ctx.beginPath(); ctx.moveTo(bx - 2, by); ctx.quadraticCurveTo(bx - 1.5, by - H * 0.4, bx, by - H * 0.65); ctx.quadraticCurveTo(bx + 2, by - H * 0.3, bx + 2, by); ctx.closePath(); ctx.fill();
  }
  if (f > 0.3) for (let k = 0; k < 2; k++) { const ph = (t * 0.5 + k * 0.5 + hash2(x, y)) % 1; ctx.fillStyle = `rgba(60,55,55,${0.45 * (1 - ph)})`; ctx.beginPath(); ctx.arc(cx + Math.sin(ph * 5 + k) * 6 + 4, cy - 14 - ph * 34, 3 + ph * 7, 0, 6.3); ctx.fill(); }
}
function drawUfo(ctx, x, y, u, t) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x, y + 46, 14, 5, 0, 0, 6.3); ctx.fill();
  if (u.beam > 0) { const gr = ctx.createLinearGradient(0, y, 0, y + 46); gr.addColorStop(0, 'rgba(120,255,200,0.7)'); gr.addColorStop(1, 'rgba(120,255,200,0.1)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(x - 6, y + 4); ctx.lineTo(x + 6, y + 4); ctx.lineTo(x + 22, y + 46); ctx.lineTo(x - 22, y + 46); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = '#8ad8ff'; ctx.beginPath(); ctx.ellipse(x, y - 4, 7, 6, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#a7b0bd'; ctx.beginPath(); ctx.ellipse(x, y, 16, 5, 0, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#6b7482'; ctx.beginPath(); ctx.ellipse(x, y + 1.5, 16, 3.5, 0, 0, 3.15); ctx.fill();
  for (let k = -1; k <= 1; k++) { ctx.fillStyle = Math.sin(t * 8 + k) > 0 ? '#ffe66d' : '#ff6b6b'; ctx.fillRect(x + k * 8 - 1, y, 2, 2); }
}

function drawFx(ctx, t) {
  for (const f of G.fx) {
    const p = Math.min(1, f.age / f.dur), [wx, wy] = tileToWorld(f.x || 0, f.y || 0);
    switch (f.type) {
      case 'meteor': {
        const e = p * p, sx = wx + 260 * (1 - e), sy = wy - 620 * (1 - e);
        const gr = ctx.createLinearGradient(sx + 90, sy - 220, sx, sy); gr.addColorStop(0, 'rgba(255,120,20,0)'); gr.addColorStop(1, 'rgba(255,200,90,0.95)');
        ctx.strokeStyle = gr; ctx.lineWidth = f.big ? 14 : 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sx + 90, sy - 220); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.fillStyle = '#fff4c2'; ctx.beginPath(); ctx.arc(sx, sy, f.big ? 12 : 6, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(255,60,30,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(wx, wy, (f.big ? 5.8 : 2.5) * TW / 2 * p, (f.big ? 5.8 : 2.5) * TH / 2 * p, 0, 0, 6.3); ctx.stroke(); break;
      }
      case 'missile': {
        const e = p, sx = wx - 300 * (1 - e), sy = wy - 520 * (1 - e);
        ctx.strokeStyle = 'rgba(230,230,230,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx - 300 * 0.2, sy - 520 * 0.2); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.fillStyle = '#ff5533'; ctx.beginPath(); ctx.arc(sx, sy, 4, 0, 6.3); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(sx - 1, sy - 1, 3, 3); break;
      }
      case 'boom': {
        const r = (f.r || 2) * TW / 2 * (0.3 + p * 0.9);
        ctx.fillStyle = `rgba(255,${200 - 120 * p | 0},40,${0.8 * (1 - p)})`; ctx.beginPath(); ctx.ellipse(wx, wy, r, r * 0.5, 0, 0, 6.3); ctx.fill();
        ctx.fillStyle = `rgba(255,240,180,${0.9 * (1 - p * 1.5)})`; ctx.beginPath(); ctx.ellipse(wx, wy - 10 * p, r * 0.5, r * 0.3, 0, 0, 6.3); ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${0.6 * (1 - p)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(wx, wy, r * 1.2, r * 0.6, 0, 0, 6.3); ctx.stroke();
        for (let k = 0; k < 8; k++) { const a = k * 0.785 + f.x; ctx.fillStyle = `rgba(90,70,50,${0.8 * (1 - p)})`; ctx.fillRect(wx + Math.cos(a) * r * p * 0.9, wy + Math.sin(a) * r * p * 0.45 - p * 40 * (1 - p) * 3, 4, 4); }
        break;
      }
      case 'nuke': {
        const r = (f.r || 3) * TW / 2;
        ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - p)})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(wx, wy, r * 1.5 * Math.min(1, p * 2), r * 0.75 * Math.min(1, p * 2), 0, 0, 6.3); ctx.stroke();
        const h = 150 * Math.min(1, p * 1.6) * (1 - p * 0.2), a = 1 - Math.max(0, p - 0.6) / 0.4;
        ctx.fillStyle = `rgba(110,90,80,${0.8 * a})`; ctx.fillRect(wx - 10, wy - h, 20, h);
        ctx.fillStyle = `rgba(255,150,50,${0.9 * a})`; ctx.beginPath(); ctx.ellipse(wx, wy - h, 42 * Math.min(1, p * 2.5), 26 * Math.min(1, p * 2.5), 0, 0, 6.3); ctx.fill();
        ctx.fillStyle = `rgba(255,230,150,${0.9 * a})`; ctx.beginPath(); ctx.ellipse(wx, wy - h - 4, 28 * Math.min(1, p * 2.5), 16 * Math.min(1, p * 2.5), 0, 0, 6.3); ctx.fill();
        ctx.fillStyle = `rgba(255,120,30,${0.8 * (1 - p)})`; ctx.beginPath(); ctx.ellipse(wx, wy, r * 0.8 * Math.min(1, p * 3), r * 0.4 * Math.min(1, p * 3), 0, 0, 6.3); ctx.fill();
        break;
      }
      case 'flash': ctx.fillStyle = `rgba(255,200,80,${0.8 * (1 - p)})`; ctx.beginPath(); ctx.arc(wx, wy - 8, 24 * p + 6, 0, 6.3); ctx.fill(); break;
      case 'quake': {
        for (let k = 0; k < 3; k++) { const q = (p + k * 0.2) % 1; ctx.strokeStyle = `rgba(210,170,110,${0.8 * (1 - q)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(wx, wy, f.r * TW / 2 * q, f.r * TH / 2 * q, 0, 0, 6.3); ctx.stroke(); }
        break;
      }
      case 'wave': { ctx.strokeStyle = `rgba(120,190,255,${0.8 * (1 - p)})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(wx, wy, 220 * p, 110 * p, 0, 0, 6.3); ctx.stroke(); break; }
      case 'ring': { ctx.strokeStyle = f.color; ctx.globalAlpha = 1 - p; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(wx, wy, 10 + 70 * p, 5 + 35 * p, 0, 0, 6.3); ctx.stroke(); ctx.globalAlpha = 1; break; }
      case 'build': { ctx.strokeStyle = `rgba(120,255,160,${1 - p})`; ctx.lineWidth = 2; diamond(ctx, wx, wy, 32 * (1 - p * 0.3), 16 * (1 - p * 0.3)); ctx.stroke(); break; }
      case 'erupt': {
        for (let k = 0; k < 26; k++) { const q = (p * 3 + k / 26) % 1, a = hash2(k, 5) * 6.28; const hh = q * 120; ctx.fillStyle = k % 3 ? `rgba(70,60,60,${0.8 * (1 - q)})` : `rgba(255,${120 + 90 * (1 - q) | 0},30,${1 - q})`; ctx.beginPath(); ctx.arc(wx + Math.cos(a) * 14 * q * 2.2, wy - 28 - hh, 4 + q * 12, 0, 6.3); ctx.fill(); }
        break;
      }
      case 'smite': {
        ctx.strokeStyle = `rgba(255,255,255,${1 - p})`; ctx.shadowColor = '#9be7ff'; ctx.shadowBlur = 12; ctx.lineWidth = 3; ctx.beginPath(); let px = wx + 10, py = wy - 500; ctx.moveTo(px, py);
        for (let k = 1; k <= 12; k++) { px = wx + (k === 12 ? 0 : (hash2(k, Math.floor(f.age * 20)) - 0.5) * 36); py = wy - 500 + k * 500 / 12; ctx.lineTo(px, py); } ctx.stroke(); ctx.shadowBlur = 0; break;
      }
      case 'intercept': { ctx.strokeStyle = `rgba(120,255,160,${1 - p})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(wx - 200, wy - 420); ctx.lineTo(wx, wy - 120); ctx.stroke(); ctx.fillStyle = `rgba(255,255,220,${1 - p})`; ctx.beginPath(); ctx.arc(wx, wy - 120, 30 * p + 4, 0, 6.3); ctx.fill(); break; }
    }
  }
}
function drawHover(ctx, t) {
  if (!R.hover) return; const [x, y] = R.hover; if (x < 0 || y < 0 || x >= G.N || y >= G.N) return;
  const [wx, wy] = tileToWorld(x, y);
  const tool = R.tool && toolById(R.tool);
  let rad = 0; if (tool) rad = { fire: 1.3, quake: 5.5, flood: 7, meteor: 2.5, bigmeteor: 5.8, riot: 3, nuke: 3.6, volcano: 2.4 }[tool.id] || 0;
  ctx.strokeStyle = tool ? 'rgba(255,90,70,0.95)' : 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2; diamond(ctx, wx, wy, TW / 2, TH / 2); ctx.stroke();
  if (rad) { ctx.strokeStyle = 'rgba(255,90,70,0.6)'; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.ellipse(wx, wy, rad * TW / 2 * 0.72, rad * TH / 2 * 0.72, 0, 0, 6.3); ctx.stroke(); ctx.setLineDash([]); }
}

/* ---- ミニマップ ---- */
function renderMini() {
  const g = G, c = R.mctx, N = g.N; if (!g) return;
  const s = Math.floor(R.mini.width / N), img = c.createImageData(R.mini.width, R.mini.height); const W = R.mini.width;
  const cols = [[42, 93, 158], [217, 195, 138], [98, 160, 67], [74, 138, 53], [138, 145, 80], [141, 143, 147]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; let [r, gg, b] = cols[g.terrain[i]];
    if (g.bld[i] === B.ROAD) { r = 90; gg = 92; b = 98; }
    else if (g.bld[i] !== B.NONE && g.terrain[i] !== T.WATER) { r = 150; gg = 140; b = 120; }
    if (g.pop[i] > 0.3) { const a = Math.min(1, 0.4 + g.pop[i] / 60); r = r * (1 - a) + 255 * a; gg = gg * (1 - a) + 240 * a; b = b * (1 - a) + 200 * a; if (g.inf[i] > 0.1) { r = 190; gg = 70; b = 255; } }
    if (g.zom[i] > 0.1) { r = 40; gg = 200; b = 40; }
    if (g.rob[i] > 0.1) { r = 120; gg = 200; b = 255; }
    if (g.rad[i] > 0.1) { r = r * 0.4 + 140; gg = gg * 0.4 + 255 * 0.6; b = 30; }
    if (g.flood[i] > 0.05) { r = 60; gg = 130; b = 230; }
    if (g.lava[i] > 0.05) { r = 255; gg = 100; b = 20; }
    if (g.fire[i] > 0.05) { r = 255; gg = 110; b = 0; }
    if (g.bld[i] === B.EXO) { r = 255; gg = 209; b = 102; }
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const o = ((y * s + dy) * W + x * s + dx) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255; }
  }
  c.putImageData(img, 0, 0);
  // 視野枠
  const cm = R.cam; const k = s;
  const cx = (cm.x / (TW / 2) + (cm.y / (TH / 2))) / 2, cy = ((cm.y / (TH / 2)) - cm.x / (TW / 2)) / 2;
  c.strokeStyle = '#fff'; c.lineWidth = 1; c.strokeRect(Math.max(0, cx * k - 4), Math.max(0, cy * k - 4), 8, 8);
}
