'use strict';
/* ====== UI / 画面遷移 ====== */
const APP = { state: 'title', speed: 2, paused: false, meta: null, tool: null, modal: false, lastHud: 0, drag: null, endTimer: 0 };
const $ = id => document.getElementById(id);
const SAVE_KEY = 'doomcity_v1';
const PAR = [1800, 2200, 2600, 3000, 3400];

function defaultMeta() { return { unlocked: 0, ep: 0, upg: { pow: 0, dp: 0, cd: 0, start: 0 }, cleared: [], best: [], plays: 0 }; }
function loadMeta() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && typeof s === 'object') return Object.assign(defaultMeta(), s, { upg: Object.assign(defaultMeta().upg, s.upg || {}) }); } catch (e) { } return defaultMeta(); }
function saveMeta() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(APP.meta)); } catch (e) { } }

/* ---- 表示整形 ---- */
function fmtBig(n) {
  n = Math.max(0, n);
  if (n >= 1e8) return (n / 1e8).toFixed(n >= 1e9 ? 1 : 2) + '億';
  if (n >= 1e4) return (n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + '万';
  return Math.round(n).toLocaleString();
}
function fmtDate(g) {
  const y0 = g.cfg.year, d = g.tick, y = y0 + Math.floor(d / 365), doy = d % 365;
  const ml = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; let m = 0, dd = doy; while (dd >= ml[m]) { dd -= ml[m]; m++; }
  const ys = y < 0 ? '紀元前' + (-y) + '年' : y + '年';
  return `${ys}${m + 1}月${dd + 1}日`;
}
function fmtTime(ticks) { const s = Math.round(ticks / 4); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒(ゲーム内${(ticks / 365).toFixed(1)}年)`; }

/* ---- トースト ---- */
function toast(msg, err) { if (err) sfx('err'); const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; $('toast').appendChild(d); setTimeout(() => d.remove(), 2300); while ($('toast').children.length > 4) $('toast').firstChild.remove(); }

/* ---- モーダル ---- */
function showModal(title, body, buttons) {
  APP.modal = true; $('overlay').classList.remove('hidden');
  const m = $('modal'); m.innerHTML = `<div class="mt">${title}</div><div class="mb">${body}</div><div class="mf"></div>`;
  const f = m.querySelector('.mf');
  (buttons || []).forEach(b => { const el = document.createElement('button'); el.textContent = b.label; if (b.cls) el.className = b.cls; el.onclick = () => { sfx('click'); b.fn && b.fn(); }; f.appendChild(el); });
  m.scrollTop = 0;
}
function closeModal() { APP.modal = false; $('overlay').classList.add('hidden'); }

/* ---- ツールパネル ---- */
const TGROUP = { fire: '自然災害', quake: '自然災害', flood: '自然災害', volcano: '自然災害', meteor: '天体', bigmeteor: '天体', plague: '生物・社会', zombie: '生物・社会', famine: '生物・社会', riot: '生物・社会', climate: '文明の自滅', nuke: '文明の自滅', nukewar: '文明の自滅', ufo: '文明の自滅', ai: '文明の自滅', smite: '介入' };
const GROUP_ORDER = ['自然災害', '天体', '生物・社会', '文明の自滅', '介入'];
function buildTools() {
  const box = $('tools'); box.innerHTML = '';
  const avail = TOOLS.filter(t => t.min <= G.wi);
  GROUP_ORDER.forEach(grp => {
    const list = avail.filter(t => TGROUP[t.id] === grp); if (!list.length) return;
    const h = document.createElement('div'); h.className = 'tgroup'; h.textContent = '■ ' + grp; box.appendChild(h);
    list.forEach(t => {
      const b = document.createElement('button'); b.className = 'tool'; b.dataset.id = t.id; b.title = t.desc;
      b.innerHTML = `<span class="ic">${t.icon}</span><span class="nm">${t.name}<small>${t.mode === 'global' ? '全域' : '地点指定'}</small></span><span class="co"></span><span class="cdbar"></span>`;
      b.onclick = () => selectTool(t.id);
      box.appendChild(b);
    });
  });
  const nx = TOOLS.filter(t => t.min === G.wi + 1); if (nx.length) { const h = document.createElement('div'); h.className = 'tgroup'; h.textContent = '次の世界で解放: ' + nx.map(t => t.icon).join(' '); box.appendChild(h); }
}
function selectTool(id) {
  sfx('click'); const t = toolById(id);
  if (!t) { APP.tool = null; R.tool = null; updateToolHint(); return; }
  if (t.mode === 'global') { const r = useTool(id, 0, 0); if (!r.ok) toast(r.msg, true); updateHud(true); return; }
  APP.tool = APP.tool === id ? null : id; R.tool = APP.tool; updateToolHint(); updateToolButtons();
}
function updateToolHint() {
  const el = $('toolhint'); if (!APP.tool) { el.style.display = 'none'; $('view').style.cursor = 'grab'; return; }
  const t = toolById(APP.tool); el.style.display = 'block'; el.textContent = `${t.icon} ${t.name}:${t.desc}(右クリック/Escで解除)`; $('view').style.cursor = 'crosshair';
}
function updateToolButtons() {
  document.querySelectorAll('#tools .tool').forEach(b => {
    const t = toolById(b.dataset.id), cdl = toolCooldownLeft(t), cost = toolCost(t);
    b.querySelector('.co').textContent = cost; b.classList.toggle('poor', G.dp < cost); b.classList.toggle('sel', APP.tool === t.id);
    const frac = cdl > 0 ? Math.min(1, cdl / (t.cd * G.cdMult)) : 0; b.querySelector('.cdbar').style.width = (frac * 100) + '%';
  });
}

/* ---- HUD ---- */
function bar(label, val, cls, extra) { return `<div class="bar ${cls || ''}"><div class="bl"><span>${label}</span><span>${extra || Math.round(val) + '%'}</span></div><div class="bt"><div class="bf" style="width:${Math.max(0, Math.min(100, val))}%"></div></div></div>`; }
function updateHud(force) {
  const g = G; if (!g) return;
  $('wname').textContent = `第${g.wi + 1}世界「${g.cfg.name}」`; $('wdate').textContent = fmtDate(g);
  $('popn').textContent = fmtBig(g.totPop * g.scale); $('deadn').textContent = fmtBig(g.totalDead * g.scale); $('dpn').textContent = Math.floor(g.dp);
  document.querySelectorAll('#speedbox button').forEach(b => b.classList.toggle('on', +b.dataset.s === (APP.paused ? 0 : APP.speed)));
  updateToolButtons(); sndMood(APP.state === 'play' ? 1 - g.totPop / g.pop0 * 1.05 : 0, APP.state === 'play' && (APP.paused || APP.modal));
  const H = g.H, tech = g.cfg.tech, v = g.vir;
  let h = bar('警戒度', H.alert * 100, 'gold');
  if (tech.research > 0) h += bar('治療薬開発', v.cure, 'green', v.aware ? Math.round(v.cure) + '%' + (v.done ? ' 完成' : '') : '未発見');
  h += bar('脱出計画', H.exo, 'red', Math.round(H.exo) + '%');
  h += `<div class="small" style="margin:-1px 0 3px">${g.cfg.exoName}</div>`;
  h += bar('食料備蓄', g.food / g.foodCap * 100, 'gold');
  h += `<div class="kv"><span>${g.cfg.names.hosp}</span><b>${g.cnt.hosp}</b></div><div class="kv"><span>${g.cfg.names.mil}</span><b>${g.cnt.mil}</b></div><div class="kv"><span>シェルター</span><b>${g.cnt.shelter}</b></div><div class="kv"><span>${g.cfg.names.fire}</span><b>${g.cnt.fire}</b></div>`;
  h += `<div class="kv"><span>${g.cfg.names.exo}</span><b>${g.cnt.exo ? '稼働中' : '<span style="color:#c00">破壊</span>'}</b></div>`;
  if (g.temp > 0.05) h += `<div class="kv"><span>気温上昇</span><b>+${g.temp.toFixed(1)}℃</b></div>`;
  if (g.dust > 0.05) h += `<div class="kv"><span>日照低下</span><b>${Math.round(Math.min(0.9, g.dust) * 100)}%</b></div>`;
  if (g.aiHack > 0) h += `<div class="kv"><span style="color:#c00">AI支配</span><b>${Math.ceil(g.aiHack / 4)}s</b></div>`;
  $('humanbody').innerHTML = h;
  // ウイルス
  if (v.seeded) {
    $('viruspanel').style.display = '';
    let vh = `<div class="kv"><span>感染者</span><b>${fmtBig(g.totInf * g.scale)}</b></div><div class="kv"><span>感染率</span><b>${(g.totPop > 0 ? g.totInf / g.totPop * 100 : 0).toFixed(1)}%</b></div>`;
    TRAITS.forEach(tr => { const lv = v.lvl[tr.id], cost = tr.base * (lv + 1); vh += `<div class="trait"><div class="tn">${tr.name} <span class="lv">${'■'.repeat(lv)}${'□'.repeat(5 - lv)}</span><small>${tr.desc}</small></div><button data-tr="${tr.id}" ${lv >= 5 || g.dp < cost ? 'disabled' : ''}>${lv >= 5 ? 'MAX' : cost}</button></div>`; });
    if ($('virusbody').dataset.sig !== vh) { $('virusbody').innerHTML = vh; $('virusbody').dataset.sig = vh; }
  }
  // 死因
  const ents = Object.entries(g.dead).filter(e => e[1] > 0.01).sort((a, b) => b[1] - a[1]); const mx = ents.length ? ents[0][1] : 1;
  $('causes').innerHTML = ents.length ? ents.map(([k, v2]) => `<div class="cause"><span class="cn">${CAUSES[k][0]}</span><span class="cb"><i style="width:${v2 / mx * 100}%;background:${CAUSES[k][1]}"></i></span><span class="cv">${fmtBig(v2 * g.scale)}</span></div>`).join('') : '<span class="small">まだ犠牲者はいない</span>';
  // ニュース
  if (g.newsDirty || force) {
    g.newsDirty = false; const ns = g.news.slice(-3).reverse();
    $('newslines').innerHTML = ns.map(n => { const dd = new Date(0); return `<div class="${n.kind}"><span class="dt">${yearOf(g, n.t)}</span>${n.text}</div>`; }).join('');
  }
}
function yearOf(g, t) { const y = g.cfg.year + Math.floor(t / 365), doy = t % 365; const m = Math.floor(doy / 30.5) + 1; return (y < 0 ? 'BC' + (-y) : y) + '/' + String(m).padStart(2, '0'); }
function updateTileInfo() {
  const g = G; if (!R.hover) return; const [x, y] = R.hover; if (x < 0 || y < 0 || x >= g.N || y >= g.N) { $('tileinfo').textContent = '—'; return; }
  const i = y * g.N + x; const b = g.bld[i];
  let s = `<b>(${x}, ${y})</b> ${TERRAIN_NAME[g.terrain[i]]}<br>`;
  if (b !== B.NONE) { const nm = b === B.HOSP ? g.cfg.names.hosp : b === B.MIL ? g.cfg.names.mil : b === B.EXO ? g.cfg.names.exo : b === B.FIRE ? g.cfg.names.fire : BI[b].name; s += `${nm}(耐久 ${Math.max(0, Math.round(g.hp[i] / BI[b].hp * 100))}%)<br>`; }
  else if (g.ruin[i]) s += '廃墟<br>';
  if (g.pop[i] > 0.3) s += `人口 ${fmtBig(g.pop[i] * g.scale)}<br>`;
  if (g.inf[i] > 0.05) s += `<span style="color:#7a1fa2">感染 ${fmtBig(g.inf[i] * g.scale)}</span><br>`;
  if (g.zom[i] > 0.1) s += `<span style="color:#2a6a1a">ゾンビ ${Math.round(g.zom[i])}</span><br>`;
  if (g.rob[i] > 0.1) s += `<span style="color:#445">ロボ ${Math.round(g.rob[i])}</span><br>`;
  if (g.fire[i] > 0.05) s += '<span style="color:#c40">🔥燃えている</span><br>';
  if (g.rad[i] > 0.05) s += `<span style="color:#380">☢ 放射能 ${Math.round(g.rad[i] * 100)}</span><br>`;
  if (g.flood[i] > 0.05) s += '<span style="color:#04c">🌊 冠水</span><br>';
  if (g.unrest[i] > 0.1) s += '<span style="color:#c03">✊ 暴動</span><br>';
  $('tileinfo').innerHTML = s;
}

/* ---- 入力 ---- */
function initInput() {
  const cv = $('view');
  cv.addEventListener('contextmenu', e => { e.preventDefault(); selectTool(null); APP.tool = null; R.tool = null; updateToolHint(); updateToolButtons(); });
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); APP.drag = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y, moved: false, btn: e.button }; });
  cv.addEventListener('pointermove', e => {
    const rect = cv.getBoundingClientRect(), px = e.clientX - rect.left, py = e.clientY - rect.top;
    const d = APP.drag;
    if (d) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.hypot(dx, dy) > 5) d.moved = true; if (d.moved) { R.cam.x = d.cx - dx / R.cam.zoom; R.cam.y = d.cy - dy / R.cam.zoom; } }
    R.hover = screenToTile(px, py);
  });
  cv.addEventListener('pointerup', e => {
    const d = APP.drag; APP.drag = null; if (!d || d.moved || d.btn !== 0 || APP.modal) return;
    const rect = cv.getBoundingClientRect(), [x, y] = screenToTile(e.clientX - rect.left, e.clientY - rect.top);
    R.hover = [x, y];
    if (APP.tool) { const r = useTool(APP.tool, x, y); if (!r.ok) toast(r.msg, true); updateHud(true); }
  });
  cv.addEventListener('pointerleave', () => { R.hover = null; });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.offsetX, e.offsetY); }, { passive: false });
  $('zin').onclick = () => zoomAt(1.2, R.W / 2, R.H / 2); $('zout').onclick = () => zoomAt(1 / 1.2, R.W / 2, R.H / 2);
  document.querySelectorAll('#speedbox button').forEach(b => b.onclick = () => setSpeed(+b.dataset.s));
  $('menubtn').onclick = openMenu; $('sndbtn').onclick = () => { sndToggle(); if (SND.on) { const m = sndDiag(); setTimeout(() => toast(m + ' / 実状態:' + (SND.ctx ? SND.ctx.state : 'none')), 150); } }; $('volsl').value = SND.vol; $('volsl').oninput = e => { sndInit(); sndSetVol(+e.target.value); if (!SND.on) sndToggle(); sfx('click'); }; $('sndbtn').textContent = SND.on ? '🔊' : '🔇';
  $('virusbody').addEventListener('click', e => { const b = e.target.closest('button[data-tr]'); if (!b) return; const r = buyTrait(b.dataset.tr); if (!r.ok) toast(r.msg, true); updateHud(true); });
  window.addEventListener('keydown', e => {
    if (APP.state !== 'play' || APP.modal) return;
    const k = e.key;
    if (k === ' ') { e.preventDefault(); setSpeed(APP.paused ? APP.speed || 2 : 0); }
    else if (k === 'm' || k === 'M') sndToggle();
    else if (k === '1') setSpeed(1); else if (k === '2') setSpeed(2); else if (k === '3') setSpeed(4); else if (k === '4') setSpeed(8);
    else if (k === 'Escape') { if (APP.tool) { APP.tool = null; R.tool = null; updateToolHint(); updateToolButtons(); } else openMenu(); }
    else { const sp = 40 / R.cam.zoom; if (k === 'ArrowLeft' || k === 'a') R.cam.x -= sp; if (k === 'ArrowRight' || k === 'd') R.cam.x += sp; if (k === 'ArrowUp' || k === 'w') R.cam.y -= sp; if (k === 'ArrowDown' || k === 's') R.cam.y += sp; }
    // ホットキー: Q W E ... はツール選択
    const idx = 'qwertyuiop'.indexOf(k.toLowerCase()); if (idx >= 0 && !['w'].includes(k.toLowerCase())) { const ts = Array.from(document.querySelectorAll('#tools .tool')); if (ts[idx]) selectTool(ts[idx].dataset.id); }
  });
}
function zoomAt(f, px, py) {
  const c = R.cam, nz = Math.max(0.3, Math.min(3, c.zoom * f)); const wx = (px - R.W / 2) / c.zoom + c.x, wy = (py - R.H / 2) / c.zoom + c.y;
  c.zoom = nz; c.x = wx - (px - R.W / 2) / nz; c.y = wy - (py - R.H / 2) / nz;
}
function setSpeed(s) { sfx('click'); if (s === 0) APP.paused = true; else { APP.paused = false; APP.speed = s; } updateHud(); }

/* ---- 画面 ---- */
function showTitle() {
  APP.state = 'title'; sndMusic('title'); const m = APP.meta, has = m.unlocked > 0 || m.cleared.length > 0;
  const btns = [];
  if (has) btns.push({ label: '▶ つづきから(第' + (Math.min(4, m.unlocked) + 1) + '世界)', cls: 'primary', fn: () => showIntro(Math.min(4, m.unlocked)) });
  btns.push({ label: has ? '最初から' : '▶ はじめる', cls: has ? '' : 'primary', fn: () => { if (has && !confirm('セーブデータを消して最初から始めますか?')) return; if (has) APP.meta = defaultMeta(); saveMeta(); showIntro(0); } });
  if (has) btns.push({ label: 'ワールド選択', fn: showWorldSelect });
  btns.push({ label: '遊び方', fn: () => showHelp(showTitle) });
  showModal('DOOMSDAY CITY', `<div class="titleart">終末都市</div><div class="sub">人類滅亡シミュレーター</div>
    <p>あなたは「終末」そのもの。石器時代から未来都市まで、<b>5つの時代の人類</b>を、あらゆる手段で滅ぼしていく。</p>
    <p>疫病、火災、洪水、隕石、核戦争、ゾンビ、AIの反乱……災害を街に落とし、滅んでいく様子をシミュレーションで見守り、必要なら途中で介入せよ。人類もまた、治療薬を作り、シェルターに籠もり、星の彼方への脱出を企てる。</p>
    <p class="small">所要時間の目安:約1時間(全5世界)/ 進行状況は自動保存されます</p>`, btns);
}
function showHelp(back) {
  showModal('遊び方', `<p><b>目的:</b> 人類を絶滅させる。ただし人類の「脱出計画」が100%になる前に!</p>
  <div class="grid2"><div>
  <p><b>🖱 操作</b><br>左の災害ボタンを選び、マップをクリックして発動。ドラッグで移動、ホイールで拡大縮小。右クリック/Escで解除。<br>
  スペース:一時停止 / 1〜4:速度 / Q〜P:ツール選択</p>
  <p><b>💀 終末ポイント(DP)</b><br>人が死ぬほど、時間が経つほど貯まる。DPで災害を実行。</p></div><div>
  <p><b>🏙 人類の抵抗</b><br>警戒度が上がると、治療薬の開発・シェルター建設・軍の増強・脱出計画の加速が起こる。</p>
  <p><b>🔬 介入のコツ</b><br>⚡天罰で脱出施設や病院を破壊。🦠ウイルスは進化で治療を妨害。🤖AIで防衛網を麻痺させてから隕石や核を。</p></div></div>
  <p class="small">災害は組み合わせると効果的です(疫病で弱らせ→核→放射能で残党を狩る、津波→火山灰→飢餓…)。生き残りが少数になったら、天罰とピンポイント災害で追い詰めましょう。</p>`, [{ label: '閉じる', cls: 'primary', fn: () => { back ? back() : closeModal(); } }]);
}
function showWorldSelect() {
  const m = APP.meta; let h = '<p>解放済みの世界を選べます。</p>';
  WORLDS.forEach((w, i) => { const ok = i <= m.unlocked; h += `<button class="worldbtn ${ok ? '' : 'lock'}" data-w="${i}" ${ok ? '' : 'disabled'}><b>第${i + 1}世界「${w.name}」</b> — ${w.era}${m.cleared[i] ? ' ✔ ' + (m.best[i] ? 'ベスト ' + Math.round(m.best[i] / 4) + 's' : '') : ''}</button>`; });
  showModal('ワールド選択', h, [{ label: '戻る', fn: showTitle }]);
  $('modal').querySelectorAll('.worldbtn').forEach(b => b.onclick = () => showIntro(+b.dataset.w));
}
function showIntro(wi) {
  const w = WORLDS[wi], nt = TOOLS.filter(t => t.min === wi);
  closeModal(); G = newGame(wi, { upg: APP.meta.upg, retry: 0 }); resetCamera(); R.hover = null; APP.tool = null; R.tool = null; APP.state = 'intro'; buildTools(); updateToolHint(); updateHud(true);
  const par = (PAR[wi] / 4 / 60).toFixed(0);
  showModal(`第${wi + 1}世界「${w.name}」`, `<p class="small">${w.era} ・ ${w.year < 0 ? '紀元前' + (-w.year) : w.year}年 ・ 人口 約${fmtBig(w.dispPop)}人</p><p>${w.intro}</p>
    <p><b>人類の切り札:</b> ${w.exoName}</p>
    ${nt.length ? '<p><b>新しく使える災害:</b> ' + nt.map(t => `<span class="chip">${t.icon} ${t.name}</span>`).join(' ') + '</p>' : ''}
    <p>💡 ${w.hint}</p><p class="small">目安時間:約${Math.max(5, par * 2)}〜12分。初期DP: ${Math.floor(G.dp)}</p>`,
    [{ label: '世界を滅ぼす', cls: 'primary', fn: () => startPlay() }]);
}
function startPlay() {
  closeModal(); APP.state = 'play'; APP.paused = false; APP.speed = 2; APP.endTimer = 0; sndMusic(G.wi);
  addNews(['谷に暮らす人々の朝が始まった', '王国の朝。市場は活気に満ちている', '煙突の煙が空を覆う。今日も街は忙しい', '世界は平和に見える。今日のところは', '星間都市の朝。誰も終末など予想していない'][G.wi], '');
  APP.meta.plays++; updateHud(true);
}
function openMenu() {
  if (APP.state !== 'play') return; const was = APP.paused; APP.paused = true;
  showModal('メニュー', `<p>ゲームは一時停止中です。</p>`, [
    { label: '再開', cls: 'primary', fn: () => { closeModal(); APP.paused = was; } },
    { label: '遊び方', fn: () => showHelp(openMenuAgain) },
    { label: 'この世界をやり直す', fn: () => { if (confirm('この世界を最初からやり直しますか?')) showIntro(G.wi); } },
    { label: 'ワールド選択', fn: () => { APP.state = 'title'; showWorldSelect(); } },
  ]);
}
function openMenuAgain() { closeModal(); APP.paused = false; openMenu(); }

function onWin() {
  APP.state = 'result'; APP.paused = true; sndMusic('title'); sfx('win'); const g = G, m = APP.meta, wi = g.wi;
  const ticks = g.tick; let ep = 3 + (ticks < PAR[wi] ? 1 : 0) + (ticks < PAR[wi] * 0.6 ? 1 : 0);
  const first = !m.cleared[wi]; m.cleared[wi] = true; if (!m.best[wi] || ticks < m.best[wi]) m.best[wi] = ticks;
  m.ep += ep; m.unlocked = Math.max(m.unlocked, Math.min(4, wi + 1)); saveMeta();
  const ents = Object.entries(g.dead).filter(e => e[1] > 0.01).sort((a, b) => b[1] - a[1]), tot = g.totalDead;
  const rows = ents.slice(0, 6).map(([k, v]) => `<div class="stat"><span>${CAUSES[k][0]}</span><b>${fmtBig(v * g.scale)} (${Math.round(v / tot * 100)}%)</b></div>`).join('');
  const last = wi === 4;
  const body = `<h2>第${wi + 1}世界「${g.cfg.name}」— 人類絶滅</h2>
    <p>${['谷から最後の焚き火が消えた。', '城壁も、祈りも、王冠も、もう誰も必要としない。', '煙突の煙は止まり、機械だけが静かに止まっていった。', '無数の灯りが、一つずつ消えていった。', '星の海へ向かうはずだった方舟は、ついに出航しなかった。'][wi]}</p>
    <div class="grid2"><div>
    <div class="stat"><span>所要時間</span><b>${fmtTime(ticks)}</b></div>
    <div class="stat"><span>総死者</span><b>${fmtBig(tot * g.scale)}</b></div>
    <div class="stat"><span>獲得EP</span><b>+${ep}</b></div>
    <div class="stat"><span>最終脱出進捗</span><b>${Math.round(g.H.exo)}%</b></div></div>
    <div><b>主な死因</b>${rows}</div></div>
    ${first && !last ? `<p>➡ 第${wi + 2}世界が解放された。</p>` : ''}`;
  showModal('MISSION COMPLETE', body, last ? [{ label: '強化画面へ', cls: 'primary', fn: () => showShop(() => showEnding()) }] : [{ label: '強化して次へ', cls: 'primary', fn: () => showShop(() => showIntro(wi + 1)) }]);
}
function showShop(next) {
  const m = APP.meta;
  const render = () => {
    let h = `<p>終末の力を強化できます(次の世界から有効)。所持 <b>EP ${m.ep}</b></p>`;
    META.forEach(u => { const lv = m.upg[u.id], cost = lv + 2; h += `<div class="metarow"><div class="mn"><b>${u.name}</b> <span class="pips">${'◆'.repeat(lv)}${'◇'.repeat(u.max - lv)}</span><small>${u.desc}</small></div><button data-u="${u.id}" ${lv >= u.max || m.ep < cost ? 'disabled' : ''}>${lv >= u.max ? 'MAX' : 'EP ' + cost}</button></div>`; });
    showModal('終末の強化', h, [{ label: '次へ進む', cls: 'primary', fn: next }]);
    $('modal').querySelectorAll('button[data-u]').forEach(b => b.onclick = () => { const u = b.dataset.u, lv = m.upg[u], cost = lv + 2; if (m.ep >= cost && lv < 5) { m.ep -= cost; m.upg[u]++; saveMeta(); render(); } });
  };
  render();
}
function showEnding() {
  APP.state = 'title';
  showModal('EPILOGUE', `<div class="titleart" style="font-size:34px">そして、静寂</div><div class="sub">THE END OF HUMANITY</div>
    <p>石器の谷から星間都市まで、人類のあらゆる時代は終わりを迎えた。</p>
    <p>焚き火も、城も、煙突も、摩天楼も、方舟も——すべては風化し、やがて草木に覆われる。</p>
    <p>地球はようやく、静かになった。</p>
    <p class="small">プレイ回数 ${APP.meta.plays} ・ ご遊びいただきありがとうございました。ワールド選択から、別の手段での絶滅を試せます。</p>`,
    [{ label: 'ワールド選択', fn: showWorldSelect }, { label: 'タイトルへ', cls: 'primary', fn: showTitle }]);
}
function onLose() {
  APP.state = 'result'; APP.paused = true; sndMusic('title'); sfx('lose'); const g = G;
  showModal('人類は生き延びた…', `<h2>脱出成功</h2><p>人類は「${g.cfg.exoName}」を完遂し、あなたの手の届かない場所へ去っていった。</p>
    <p class="small">残存人口 約${fmtBig(g.totPop * g.scale)}人。脱出施設(⚡天罰)や、人口そのものを先に削ろう。警戒度が高いほど脱出は早まる点にも注意。</p>`,
    [{ label: 'もう一度挑む', cls: 'primary', fn: () => showIntro(g.wi) }, { label: 'ワールド選択', fn: showWorldSelect }]);
}
