/* sound.js: エラー音・参照音・ドローン
   提供: muteUntil, beep, bassWave, activeSources, getWave, refMidi, playRef, drone, updateDrone, toggleDrone
   依存: config.js, audio-input.js, pitch.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- エラー音 ---------- */
let muteUntil = 0;      // この時刻まで解析しない(エラー音・再生中)
function beep(sign){
  if (!ctx) return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = sign > 0 ? 1320 : 520;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.18, t0 + 0.005);
  g.gain.linearRampToValueAtTime(0, t0 + 0.08);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + 0.09);
  muteUntil = Math.max(muteUntil, performance.now() + BEEP_MUTE_MS);
}

/* ---------- 参照音(正しい音) ---------- */
let bassWave = null;
let activeSources = [];
function getWave(){
  if (!bassWave){
    // 弦楽器らしい倍音を持つ波形(第1〜第8倍音)
    const amps = [0, 1, 0.7, 0.45, 0.3, 0.2, 0.12, 0.08, 0.05];
    const real = new Float32Array(amps.length), imag = new Float32Array(amps);
    bassWave = ctx.createPeriodicWave(real, imag);
  }
  return bassWave;
}
function refMidi(midi){ return midi + 12 * parseInt(S.refOct, 10); }

function playRef(midi, when, dur){
  ensureCtx();
  const t0 = when || ctx.currentTime;
  const d = dur || REF_SEC;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.setPeriodicWave(getWave());
  osc.frequency.value = midiToFreq(refMidi(midi));
  const vol = parseFloat(S.refVol);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
  g.gain.setValueAtTime(vol, t0 + d - 0.2);
  g.gain.linearRampToValueAtTime(0, t0 + d);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + d + 0.02);
  const endMs = performance.now() + (t0 - ctx.currentTime + d) * 1000 + 120;
  muteUntil = Math.max(muteUntil, endMs);
  activeSources.push(osc);
}

let drone = null;
function updateDrone(){
  if (!drone) return;
  const midi = 12 * (parseInt(S.droneOct, 10) + 1) + parseInt(S.droneNote, 10);
  drone.osc.frequency.setTargetAtTime(midiToFreq(refMidi(midi)), ctx.currentTime, 0.02);
  drone.g.gain.setTargetAtTime(parseFloat(S.refVol) * 0.7, ctx.currentTime, 0.05);
}
function toggleDrone(){
  ensureCtx();
  if (drone){
    const d = drone; drone = null;
    d.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    d.osc.stop(ctx.currentTime + 0.3);
    el.droneBtn.textContent = '鳴らす';
    return;
  }
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.setPeriodicWave(getWave());
  g.gain.value = 0;
  osc.connect(g).connect(ctx.destination);
  osc.start();
  drone = {osc, g};
  updateDrone();
  el.droneBtn.textContent = '止める';
}
