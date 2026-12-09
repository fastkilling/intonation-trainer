/* config.js: 定数と設定(localStorage)の読み書き
   提供: NOTE_NAMES, DEG_NAMES, SCALES, MIN_F, PEAK_K, SMOOTH_MS, SHORT_N, SHORT_MIN_F, graphKeepMs, vPaused, vNow, vSetActive, graphMs, LAND_FROM, SETTLE_MS, START_MS, CHANGE_MS, END_MS, ONSET_DB, MIN_SAMPLES, SHORT_MIN_SAMPLES, BEEP_MUTE_MS, PRE_ROLL, REF_SEC, REC_IDLE_MS, REC_WAKE_DB, WIN_CENTER_MS, ANALYZE_HOP_SEC, DEFAULTS, loadJSON, saveJSON, S, LOG, saveSettings
   依存: (なし)
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 定数 ---------- */
const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const DEG_NAMES = ['1','b2','2','b3','3','4','#4','5','b6','6','b7','7'];
const SCALES = {
  major:[0,2,4,5,7,9,11], minor:[0,2,3,5,7,8,10], majpent:[0,2,4,7,9], minpent:[0,3,5,7,10],
  ryukyu:[0,4,5,7,11], triad:[0,4,7], dom7:[0,4,7,10], chrom:[0,1,2,3,4,5,6,7,8,9,10,11]
};
const MIN_F = 28, MAX_F = 2000;     // 検出範囲 (Hz)
const PEAK_K = 0.9;                 // MPM のピーク選択係数
const SMOOTH_MS = 350;              // 表示用の中央値の時間幅(同じ音が続いている範囲だけを使う)
const SHORT_N = 2048;               // 高めの音に使う短い解析窓(サンプル数)
const SHORT_MIN_F = 120;            // 短い窓を使う下限の周波数(Hz)。これより低い音は通常の窓で解析する
// グラフ用に保持する時間。表示幅の最大(60秒)と振り返りの保持時間の長い方
const graphKeepMs = () => Math.max(60000, parseFloat(S.ringSec) * 1000 + 1000);
// グラフと表示用の時計。解析していない間は止まり、再開すると止まっていた時間を飛ばして続きから進む
let vPaused = true, vPauseStart = performance.now(), vPausedTotal = 0;
function vNow(real){ return vPaused ? vPauseStart - vPausedTotal : real - vPausedTotal; }
function vSetActive(active, real){
  if (active && vPaused){ vPausedTotal += real - vPauseStart; vPaused = false; }
  else if (!active && !vPaused){ vPauseStart = real; vPaused = true; }
}
const graphMs = () => parseFloat(S.graphSec) * 1000;
const LAND_FROM = 40, LAND_TO = 120;// 着地を測る時間帯(弾き始めからのms)
const SETTLE_MS = 120;              // これ以降を「安定した部分」とする
const START_MS = 50;                // 音の開始と判断する継続時間
const CHANGE_MS = 60;               // 別の音に変わったと判断する継続時間
const END_MS = 90;                  // 音の終了と判断する無音時間
const ONSET_DB = 9;                 // 同じ音の弾き直しと判断する音量の跳ね上がり
const MIN_SAMPLES = 5, MIN_STABLE_MS = 80; // 安定した部分で記録する条件
const SHORT_MIN_SAMPLES = 3, SHORT_MIN_MS = 30; // 短い音として記録する最低条件(弾き始め40ms以降の値)
const BEEP_MUTE_MS = 140;           // エラー音の間は解析を止める
const PRE_ROLL = 0.25, POST_ROLL = 0.3; // 録音再生の前後の余白(秒)
const REF_SEC = 1.6;                // 参照音の長さ(秒)
const REC_IDLE_MS = 2000;           // 無音がこれだけ続いたら録音を一時停止
const REC_WAKE_DB = 6;              // 音量の下限よりこれだけ下から録音を再開
const WIN_CENTER_MS = 43;           // 解析窓(4096サンプル)の中央までの遅れ
const ANALYZE_HOP_SEC = 0.02;       // 読み込んだ録音を後から解析するときの間隔

/* ---------- 設定の保存 ---------- */
const DEFAULTS = {a4:440, thr:10, beepOn:true, beepMode:'once', volDb:-58, clarity:0.85, channel:'mix',
                  deviceId:'', sortBy:'pitch', groupBy:'note', refOct:'0', refVol:'0.16', droneNote:'4', droneOct:'1',
                  recKbps:'64', recAuto:'1', rcZoom:'30', hideSlide:'1', centsDigits:'1', scope:'session', graphSec:'10', meterStyle:'fan', ringSec:'60', bpm:60, metroBeats:'4', metroVol:'0.3', metroLink:'0', metroMute:'0',
                  taskType:'scale', taskRoot:'4', taskRootOct:'1', taskScale:'major', taskLo:'28', taskHi:'40',
                  taskOrder:'updown', taskSeq:''};
function loadJSON(key, fallback){
  try{ const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }catch(e){ return fallback; }
}
function saveJSON(key, val){ try{ localStorage.setItem(key, JSON.stringify(val)); }catch(e){} }
const S = Object.assign({}, DEFAULTS, loadJSON('fltSettings', {}));
let LOG = [];   // ログの表に表示する音(このセッション+読み込んだ録音の分)
const saveSettings = () => saveJSON('fltSettings', S);
