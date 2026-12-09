/* audio-input.js: AudioContext とマイク入力・入力デバイス・チャンネル
   提供: ctx, ensureCtx, stream, running, N, xbuf, start, stop, restart, listDevices, escapeHtml
   依存: config.js, elements.js, pitch.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 音声の土台 ---------- */
let ctx = null;
function ensureCtx(){
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)({latencyHint:'interactive'});
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/* ---------- 音声入力 ---------- */
let stream = null, srcNode = null, splitter = null, tap = null, analyser = null, recDest = null;
let running = false, wakeLock = null;
let N = 4096, sr = 48000, M = 8192;
let xbuf, xr, re, im, prefix, nsdf;

async function start(){
  rvStop(); rv.cursor = null;
  try{
    ensureCtx();
    await ctx.resume();
    const audio = {echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:{ideal:2}};
    if (S.deviceId) audio.deviceId = {exact:S.deviceId};
    stream = await navigator.mediaDevices.getUserMedia({audio});
    srcNode = ctx.createMediaStreamSource(stream);
    tap = ctx.createGain();
    if (S.channel === 'mix'){
      srcNode.connect(tap);
    } else {
      splitter = ctx.createChannelSplitter(2);
      srcNode.connect(splitter);
      splitter.connect(tap, S.channel === 'L' ? 0 : 1);
    }
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    tap.connect(analyser);
    recDest = ctx.createMediaStreamDestination();
    tap.connect(recDest);
    allocBuffers();
    await ringConnect();
    running = true;
    if (S.metroLink === '1') metroStart();
    el.start.textContent = '停止';
    el.recBtn.disabled = !window.MediaRecorder;
    const track = stream.getAudioTracks()[0];
    const ch = track && track.getSettings ? (track.getSettings().channelCount || '?') : '?';
    el.status.textContent = `入力中: ${track ? track.label : ''} / ${sr}Hz / ${ch}ch`;
    await listDevices();
    try{ if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); }catch(e){}
  }catch(err){
    el.status.textContent = 'マイクを開けませんでした: ' + err.message;
    stop();
  }
}

function stop(){
  if (recorder && recorder.state !== 'inactive') stopRec();
  running = false;
  if (cur) { finalize(cur); cur = null; }
  cand = null;
  if (stream) stream.getTracks().forEach(t => t.stop());
  for (const n of [srcNode, splitter, tap]) { try{ if (n) n.disconnect(); }catch(e){} }
  ringDisconnect();
  if (S.metroLink === '1') metroStop();
  stream = null; srcNode = null; splitter = null; tap = null; analyser = null; recDest = null;
  try{ if (wakeLock) wakeLock.release(); }catch(e){}
  wakeLock = null;
  el.start.textContent = '開始';
  el.recBtn.disabled = true;
  if (!el.status.textContent.startsWith('マイクを開けません')) el.status.textContent = '停止中';
}
async function restart(){ stop(); await start(); }

async function listDevices(){
  try{
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    el.device.innerHTML = '<option value="">既定</option>' +
      devs.map(d => `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || 'マイク')}</option>`).join('');
    el.device.value = devs.some(d => d.deviceId === S.deviceId) ? S.deviceId : '';
  }catch(e){}
}
function escapeHtml(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
