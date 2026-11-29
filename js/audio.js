'use strict';
/* ====== レトロ BGM / SE (Web Audio で合成。音声ファイル不使用) ====== */
const SND = { ctx: null, master: null, bgm: null, se: null, on: true, noise: null, step: 0, nextT: 0, timer: null, prof: null, tension: 0, duck: 1, lastNews: 0 };
SND.vol = 1;
try { const v = localStorage.getItem('doomcity_snd'); if (v === '0') SND.on = false; const vv = parseFloat(localStorage.getItem('doomcity_vol')); if (vv >= 0 && vv <= 1) SND.vol = vv; } catch (e) { }
const MASTER_MAX = 4.5;
function sndMasterVal() { return SND.on ? SND.vol * MASTER_MAX : 0; }
function sndSetVol(v) { SND.vol = v; try { localStorage.setItem('doomcity_vol', String(v)); } catch (e) { } if (SND.master) SND.master.gain.setTargetAtTime(sndMasterVal(), SND.ctx.currentTime, 0.03); }

// mood profiles: root=MIDI, prog=和音ルート(半音), lead=リード波形
const MUS = {
  title: { bpm: 76, root: 57, prog: [0, 8, 3, 10], lead: 'square', arp: 1, drums: 0, seed: 3, bass: 1 },
  0: { bpm: 96, root: 52, prog: [0, 0, 5, 7], lead: 'triangle', arp: 0, drums: 2, seed: 11, bass: 1 },   // 石器: 太鼓
  1: { bpm: 104, root: 50, prog: [0, 10, 7, 5], lead: 'square', arp: 1, drums: 1, seed: 21, bass: 1 },   // 中世
  2: { bpm: 116, root: 55, prog: [0, 3, 8, 7], lead: 'square', arp: 1, drums: 1, seed: 33, bass: 1 },    // 産業
  3: { bpm: 126, root: 57, prog: [0, 8, 3, 10], lead: 'square', arp: 1, drums: 1, seed: 45, bass: 1 },   // 現代
  4: { bpm: 138, root: 52, prog: [0, 8, 10, 7], lead: 'sawtooth', arp: 1, drums: 1, seed: 57, bass: 1 }, // 未来
};
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const hsh = (a, b) => { let h = (a * 2654435761 + b * 40503 + 12345) | 0; h = (h ^ (h >>> 15)) * 2246822519 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

function sndInit() {
  if (SND.ctx) { if (SND.ctx.state === 'suspended') SND.ctx.resume(); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = SND.ctx = new AC();
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.15; comp.connect(c.destination);
    SND.master = c.createGain(); SND.master.gain.value = sndMasterVal(); SND.master.connect(comp);
    SND.bgm = c.createGain(); SND.bgm.gain.value = 0.85; SND.bgm.connect(SND.master);
    SND.se = c.createGain(); SND.se.gain.value = 1.8; SND.se.connect(SND.master);
    const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; SND.noise = b;
    SND.timer = setInterval(sndSched, 30);
    if (SND.pending) { sndMusic(SND.pending); }
  } catch (e) { SND.ctx = null; }
}
function sndToggle() {
  SND.on = !SND.on; try { localStorage.setItem('doomcity_snd', SND.on ? '1' : '0'); } catch (e) { }
  sndInit(); if (SND.master) SND.master.gain.setTargetAtTime(sndMasterVal(), SND.ctx.currentTime, 0.05);
  const b = document.getElementById('sndbtn'); if (b) b.textContent = SND.on ? '🔊' : '🔇';
}
function sndMusic(key) { SND.pending = key; if (!SND.ctx) return; const p = MUS[key]; if (p === SND.prof) return; SND.prof = p; SND.step = 0; SND.nextT = SND.ctx.currentTime + 0.1; }
function sndStop() { SND.prof = null; SND.pending = null; }
function sndMood(tension, quiet) { SND.tension = Math.max(0, Math.min(1, tension)); if (SND.bgm) SND.bgm.gain.setTargetAtTime(quiet ? 0.3 : 0.85, SND.ctx.currentTime, 0.2); }

/* --- 低レベル --- */
function tone(f, t, dur, type, vol, dest, f2) {
  const c = SND.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest || SND.se); o.start(t); o.stop(t + dur + 0.02);
}
function noiseBurst(t, dur, vol, ftype, f0, f1, dest) {
  const c = SND.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = SND.noise; s.loop = true;
  fl.type = ftype; fl.frequency.setValueAtTime(f0, t); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(dest || SND.se); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}

/* --- BGM スケジューラ --- */
function sndSched() {
  const c = SND.ctx, P = SND.prof; if (!c || !P || !SND.on) { if (c && P && SND.nextT < c.currentTime) SND.nextT = c.currentTime + 0.1; return; }
  let guard = 0;
  while (SND.nextT < c.currentTime + 0.25 && guard++ < 16) {
    playStep(P, SND.step, SND.nextT);
    const bpm = P.bpm * (1 + SND.tension * 0.12); SND.nextT += 60 / bpm / 4; SND.step++;
  }
}
const MINOR = [0, 2, 3, 5, 7, 8, 10, 12, 14, 15];
function playStep(P, s, t) {
  const bar = (s / 16) | 0, p = s % 16, chord = P.prog[bar % 4], root = P.root + chord, T = SND.tension, bg = SND.bgm;
  const sparse = T > 0.9;   // ほぼ滅亡: ドローンのみ
  // ベース(三角波)
  const bassHit = sparse ? (p === 0) : (p === 0 || p === 8 || (T > 0.3 && (p === 4 || p === 12 || p === 6)) || (T > 0.65 && p % 2 === 0));
  if (P.bass && bassHit) tone(mtof(root - 24 + (p === 6 || p === 14 ? 7 : 0)), t, sparse ? 0.9 : 0.2, 'triangle', sparse ? 0.5 : 0.42, bg);
  // アルペジオ
  if (P.arp && !sparse && p % 2 === 0 && T < 0.75) { const tri = [0, 3, 7, 12][(p / 2 + bar) % 4]; tone(mtof(root + 12 + tri), t, 0.12, 'square', 0.07, bg); }
  // リード
  if (!sparse && T < 0.8 && (p === 0 || p === 3 || p === 6 || p === 8 || p === 11 || p === 12 || p === 14)) {
    const r = hsh(P.seed + (bar % 8), p); if (r < 0.72) { const n = MINOR[Math.floor(hsh(P.seed * 3 + bar % 8, p + 17) * MINOR.length)]; tone(mtof(root + 12 + n), t, 0.2, P.lead, 0.1 * (1 - T * 0.6), bg); }
  }
  // 不協和な不安音(崩壊が進むと)
  if (T > 0.45 && p === 0 && bar % 2 === 0) tone(mtof(root + 6), t, 1.2, 'sawtooth', 0.04 * T, bg, mtof(root + 5.7));
  // ドラム
  if (P.drums && !sparse) {
    if (p % 4 === 0 || (P.drums === 2 && (p === 6 || p === 10))) { tone(P.drums === 2 ? 110 : 150, t, 0.14, 'sine', 0.55, bg, 40); }
    if (P.drums === 1 && (p === 4 || p === 12)) noiseBurst(t, 0.12, 0.22, 'highpass', 1500, 800, bg);
    if (P.drums === 1 && T > 0.25 && p % 2 === 0) noiseBurst(t, 0.04, 0.07, 'highpass', 7000, 0, bg);
  }
}

/* --- 効果音 --- */
const SFX = {
  click() { const t = SND.ctx.currentTime; tone(880, t, 0.05, 'square', 0.12); },
  err() { const t = SND.ctx.currentTime; tone(180, t, 0.1, 'square', 0.18); tone(140, t + 0.11, 0.14, 'square', 0.18); },
  ping() { const t = SND.ctx.currentTime; tone(1320, t, 0.25, 'sine', 0.2, 0, 1760); },
  news() { const n = SND.ctx.currentTime; if (n - SND.lastNews < 2.5) return; SND.lastNews = n; tone(330, n, 0.08, 'square', 0.1); tone(247, n + 0.09, 0.14, 'square', 0.1); },
  boom(big) { const t = SND.ctx.currentTime, d = big ? 1.8 : 0.9; noiseBurst(t, d, big ? 0.9 : 0.6, 'lowpass', big ? 1200 : 900, 60); tone(90, t, d * 0.7, 'sine', 0.8, 0, 28); if (big) tone(55, t, 2.2, 'sawtooth', 0.25, 0, 25); },
  nuke() { const t = SND.ctx.currentTime; noiseBurst(t, 2.6, 1, 'lowpass', 1500, 40); tone(70, t, 2.2, 'sine', 1, 0, 20); noiseBurst(t + 0.05, 0.4, 0.6, 'highpass', 3000, 500); },
  win() { const t = SND.ctx.currentTime; [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => tone(mtof(60 + n), t + i * 0.11, 0.3, 'square', 0.16)); },
  lose() { const t = SND.ctx.currentTime; [12, 10, 7, 3, 0].forEach((n, i) => tone(mtof(55 + n), t + i * 0.22, 0.45, 'triangle', 0.3)); },
  tool(id) {
    const t = SND.ctx.currentTime;
    switch (id) {
      case 'fire': noiseBurst(t, 0.7, 0.5, 'bandpass', 700, 2800); for (let k = 0; k < 6; k++) noiseBurst(t + k * 0.08 + Math.random() * 0.05, 0.03, 0.4, 'highpass', 3500); break;
      case 'quake': noiseBurst(t, 1.4, 0.8, 'lowpass', 160, 50); tone(46, t, 1.4, 'sine', 0.7, 0, 30); break;
      case 'flood': noiseBurst(t, 1.3, 0.55, 'bandpass', 300, 1400); noiseBurst(t + 0.6, 1.0, 0.45, 'bandpass', 1200, 300); break;
      case 'volcano': tone(50, t, 1.8, 'sawtooth', 0.4, 0, 90); noiseBurst(t, 1.6, 0.6, 'lowpass', 500, 120); break;
      case 'meteor': case 'bigmeteor': tone(1900, t, 0.95, 'square', 0.12, 0, 160); noiseBurst(t, 0.95, 0.2, 'bandpass', 2500, 300); break;
      case 'plague': [0, 3, 7, 10].forEach((n, i) => tone(mtof(72 + n), t + i * 0.07, 0.16, 'sine', 0.2, 0, mtof(70 + n))); break;
      case 'smite': tone(2400, t, 0.25, 'sawtooth', 0.25, 0, 90); noiseBurst(t, 0.2, 0.6, 'highpass', 2000, 800); tone(70, t + 0.05, 0.3, 'sine', 0.6, 0, 30); break;
      case 'famine': [0, -3, -7].forEach((n, i) => tone(mtof(52 + n), t + i * 0.2, 0.4, 'sawtooth', 0.15, 0, mtof(50 + n))); break;
      case 'riot': for (let k = 0; k < 4; k++) noiseBurst(t + k * 0.1, 0.1, 0.4, 'highpass', 1500, 700); tone(500, t, 0.5, 'square', 0.1, 0, 200); break;
      case 'zombie': tone(95, t, 0.9, 'sawtooth', 0.28, 0, 55); tone(101, t + 0.05, 0.9, 'sawtooth', 0.2, 0, 52); break;
      case 'climate': tone(100, t, 1.6, 'sine', 0.35, 0, 420); noiseBurst(t, 1.6, 0.25, 'lowpass', 400, 2000); break;
      case 'nuke': tone(1400, t, 1.2, 'sawtooth', 0.1, 0, 120); break;
      case 'nukewar': for (let k = 0; k < 4; k++) { tone(560, t + k * 0.4, 0.2, 'square', 0.2); tone(800, t + k * 0.4 + 0.2, 0.2, 'square', 0.2); } break;
      case 'ufo': for (let k = 0; k < 10; k++) tone(380 + (k % 2) * 160, t + k * 0.1, 0.1, 'square', 0.15); break;
      case 'ai': for (let k = 0; k < 14; k++) tone(200 + Math.random() * 1500, t + k * 0.06, 0.05, 'square', 0.15); break;
      default: tone(600, t, 0.1, 'square', 0.15);
    }
  },
};
function sfx(name, a) { try { if (SND.ctx && SND.on && SFX[name]) SFX[name](a); } catch (e) { } }

// ブラウザの自動再生制限のため、最初の操作で初期化
// --- モバイル対策 ---
// iOS: タッチ開始(pointerdown)では音声を解錠できず、touchend/click が必要。マナーモードでも鳴らすため無音<audio>を再生してセッションを「再生」扱いにする。
let silentEl = null;
function silentWavUri() {
  const n = 800, rate = 8000, b = []; const w32 = v => b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255), w16 = v => b.push(v & 255, (v >> 8) & 255), ws = s => { for (const ch of s) b.push(ch.charCodeAt(0)); };
  ws('RIFF'); w32(36 + n); ws('WAVE'); ws('fmt '); w32(16); w16(1); w16(1); w32(rate); w32(rate); w16(1); w16(8); ws('data'); w32(n); for (let i = 0; i < n; i++) b.push(128);
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode.apply(null, b));
}
function sndUnlock() {
  try {
    sndInit(); let c = SND.ctx; if (!c) return;
    if (c.state !== 'running') { const pr = c.resume(); if (pr && pr.then) pr.then(() => { SND.fail = 0; }).catch(() => { }); }
    if (!SND.unlocked) { // 無音バッファを1回再生(iOS解錠)
      const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); SND.unlocked = true;
      try { silentEl = new Audio(silentWavUri()); silentEl.loop = true; silentEl.volume = 0.01; silentEl.setAttribute('playsinline', ''); const pr = silentEl.play(); if (pr && pr.catch) pr.catch(() => { }); } catch (e) { }
    }
  } catch (e) { }
}
['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'].forEach(ev => window.addEventListener(ev, sndUnlock, { passive: true, capture: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && SND.ctx && SND.ctx.state !== 'running') SND.ctx.resume(); });

// 診断: 🔊ボタンで呼ぶ。テスト音 + 状態を返す
function sndDiag() {
  sndUnlock(); const c = SND.ctx;
  if (!c) return '音声エンジン(AudioContext)が使えません';
  try { c.resume(); const t = c.currentTime; tone(660, t, 0.15, 'square', 0.4); tone(990, t + 0.16, 0.2, 'square', 0.4); } catch (e) { return 'エラー: ' + e.message; }
  return `音声状態: ${c.state} / 音量 ${Math.round(SND.vol * 100)}% / ${SND.on ? 'ON' : 'OFF'}` + (c.state === 'running' ? '(テスト音が鳴っているはず)' : '(未起動:もう一度タップ)');
}
