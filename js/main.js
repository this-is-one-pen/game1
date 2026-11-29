'use strict';
/* ====== メインループ ====== */
let lastT = 0, acc = 0, hudT = 0, miniT = 0;
const BASE_TPS = 4;

function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000 || 0.016); lastT = now;
  if (G) {
    if (APP.state === 'play' && !APP.paused && !APP.modal) {
      acc += dt * APP.speed * BASE_TPS; let n = 0; const t0 = performance.now();
      while (acc >= 1 && n < 16 && performance.now() - t0 < 22) { step(); acc -= 1; n++; if (G.won || G.lost) break; }
      if (acc > 2) acc = 2;
      if (G.won && !APP.endTimer) APP.endTimer = performance.now() + 2800;
      if (G.lost && !APP.endTimer) APP.endTimer = performance.now() + 1500;
      if (APP.endTimer && performance.now() > APP.endTimer) { APP.endTimer = 0; if (G.won) onWin(); else if (G.lost) onLose(); }
    }
    // エフェクト進行
    if (!APP.modal || APP.state === 'play') for (let k = G.fx.length - 1; k >= 0; k--) { const f = G.fx[k]; f.age += dt; if (f.age >= f.dur) { G.fx.splice(k, 1); if (f.onDone) f.onDone(); } }
    render(dt);
    hudT += dt; if (hudT > 0.2) { hudT = 0; updateHud(); updateTileInfo(); }
    miniT += dt; if (miniT > 0.4) { miniT = 0; renderMini(); }
  }
  requestAnimationFrame(frame);
}

window.addEventListener('DOMContentLoaded', () => {
  APP.meta = loadMeta();
  // 背景用に最初のワールドを生成しておく
  G = newGame(0, { upg: APP.meta.upg, retry: 0 });
  initRender(); resetCamera(); initInput(); buildTools(); updateHud(true);
  showTitle();
  requestAnimationFrame(t => { lastT = t; frame(t); });
});
