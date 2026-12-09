/* metronome.js: メトロノーム(先読みスケジュール)とクリック時の解析停止
   提供: metro, metroBpm, metroStart, metroStop, metroTick, metroClick, inMetroClick
   依存: config.js, audio-input.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- メトロノーム ---------- */
const metro = {on:false, next:0, beat:0, timer:null, clicks:[]};
function metroBpm(){ return Math.min(300, Math.max(30, parseFloat(S.bpm) || 60)); }
function metroStart(){
  ensureCtx();
  if (metro.on) return;
  metro.on = true; metro.beat = 0; metro.next = ctx.currentTime + 0.06;
  metroTick();
  metro.timer = setInterval(metroTick, 25);
  $('metroBtn').textContent = '■ 止める'; $('metroBtn').classList.add('rec-on');
}
function metroStop(){
  metro.on = false;
  if (metro.timer) clearInterval(metro.timer);
  metro.timer = null;
  $('metroBtn').textContent = '▶ 鳴らす'; $('metroBtn').classList.remove('rec-on');
}
// 少し先(0.12秒)までのクリックを予約しておくことで、画面の処理が重くても正確な間隔で鳴らす
function metroTick(){
  if (!metro.on) return;
  const iv = 60 / metroBpm(), beats = parseInt(S.metroBeats, 10);
  while (metro.next < ctx.currentTime + 0.12){
    metroClick(metro.next, beats > 1 && metro.beat % beats === 0);
    metro.next += iv; metro.beat++;
  }
}
function metroClick(t, accent){
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = accent ? 1760 : 1175;
  const vol = parseFloat(S.metroVol) * (accent ? 1 : 0.7);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
  osc.connect(g).connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.05);
  const perfAt = performance.now() + (t - ctx.currentTime) * 1000;
  metro.clicks.push(perfAt);
  while (metro.clicks.length && metro.clicks[0] < performance.now() - 1000) metro.clicks.shift();
}
// マイク入力ではクリック音を拾うので、その瞬間(解析窓に入っている間)だけ解析を止める
function inMetroClick(now){
  if (!metro.on || S.metroMute !== '1') return false;
  for (const c of metro.clicks) if (now >= c - 5 && now <= c + 95) return true;
  return false;
}
