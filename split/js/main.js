/* main.js: 起動処理(最後に読み込む)
   提供: (画面のイベント登録のみ)
   依存: すべて
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 開始 ---------- */
el.start.addEventListener('click', () => { running ? stop() : start(); });
el.recBtn.addEventListener('click', () => { recInfo ? stopRec() : startRec(); });
el.droneBtn.addEventListener('click', toggleDrone);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && running && !wakeLock){
    try{ if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); }catch(e){}
  }
});
window.addEventListener('beforeunload', e => {
  const unsaved = [...RECS.values()].some(r => !r.saved) || !!recInfo;
  if (unsaved){ e.preventDefault(); e.returnValue = ''; }
});
trackHover(el.graph);
trackHover(rcEl);
fftPrepare(8192);   // 三角関数の表はページを開いたときに一度だけ計算して保持する
bindSettings();
renderTables();
renderRecs();
initStorage();
requestAnimationFrame(loop);
