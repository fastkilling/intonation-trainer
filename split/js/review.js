/* review.js: 直近の音の保持(リングバッファ)・停止中の振り返り・WAV保存
   提供: ring, clockMap, rv, CAPTURE_CODE, ringAlloc, ringWrite, ringConnect, ringDisconnect, clockMark, ringOldestSample, interp, vtToSample, sampleToVt, reviewAvailable, reviewRange, rvSetCursor, rvStop, rvPlay, rvToggle, rvUpdate, reviewReading, saveRecentWav, updateReviewUI
   依存: config.js, elements.js, audio-input.js, pitch.js, graph.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 振り返り(直近の音のリングバッファ) ---------- */
/* 入力の音を直近 S.ringSec 秒ぶんメモリに保持する。停止中はグラフ上で位置を選び、
   その位置から音を再生して、記録済みの音程と照らし合わせられる */
const ring = {buf:null, cap:0, total:0, sr:48000, node:null, sink:null, workletReady:false};
const clockMap = [];   // グラフの時計(ms)と、その時点までに取り込んだ音のサンプル数の対応 {t, s}
const rv = {cursor:null, playing:false, src:null, startS:0, ctxT0:0};

const CAPTURE_CODE = `
class RingCapture extends AudioWorkletProcessor {
  constructor(){ super(); this.b = new Float32Array(512); this.n = 0; }
  process(inputs){
    const inp = inputs[0];
    if (inp && inp.length){
      const a = inp[0], c = inp.length > 1 ? inp[1] : null;
      for (let i = 0; i < a.length; i++){
        this.b[this.n++] = c ? (a[i] + c[i]) * 0.5 : a[i];
        if (this.n === 512){ this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(512); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('ring-capture', RingCapture);`;

function ringAlloc(){
  const cap = Math.round(ctx.sampleRate * parseFloat(S.ringSec));
  if (!ring.buf || ring.cap !== cap || ring.sr !== ctx.sampleRate){
    ring.buf = new Float32Array(cap); ring.cap = cap; ring.total = 0; ring.sr = ctx.sampleRate;
    clockMap.length = 0; rv.cursor = null;
  }
}
function ringWrite(data){
  const cap = ring.cap;
  let pos = ring.total % cap, i = 0;
  while (i < data.length){
    const n = Math.min(data.length - i, cap - pos);
    ring.buf.set(data.subarray(i, i + n), pos);
    i += n; pos = (pos + n) % cap;
  }
  ring.total += data.length;
}
async function ringConnect(){
  ringAlloc();
  try{
    if (!ring.workletReady){
      const url = URL.createObjectURL(new Blob([CAPTURE_CODE], {type:'application/javascript'}));
      await ctx.audioWorklet.addModule(url);
      ring.workletReady = true;
    }
    const node = new AudioWorkletNode(ctx, 'ring-capture', {numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1]});
    node.port.onmessage = e => { if (running) ringWrite(e.data); };
    ring.node = node;
  }catch(e){
    // AudioWorklet が使えない環境では古い方式で取り込む
    const node = ctx.createScriptProcessor(1024, 2, 1);
    node.onaudioprocess = ev => {
      if (!running) return;
      const ib = ev.inputBuffer, a = ib.getChannelData(0), b = ib.numberOfChannels > 1 ? ib.getChannelData(1) : null;
      const out = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) out[i] = b ? (a[i] + b[i]) * 0.5 : a[i];
      ringWrite(out);
    };
    ring.node = node;
  }
  ring.sink = ctx.createGain(); ring.sink.gain.value = 0;   // 処理を動かすためだけに出力へつなぐ(音は出さない)
  tap.connect(ring.node); ring.node.connect(ring.sink); ring.sink.connect(ctx.destination);
}
function ringDisconnect(){
  for (const n of [ring.node, ring.sink]){ try{ if (n) n.disconnect(); }catch(e){} }
  if (ring.node && ring.node.port) ring.node.port.onmessage = null;
  ring.node = null; ring.sink = null;
}
// 解析しているフレームごとに、グラフの時計と取り込んだサンプル数の対応を残す
function clockMark(vt){
  if (!ring.buf) return;
  const last = clockMap[clockMap.length - 1];
  if (last && last.t === vt) return;
  clockMap.push({t:vt, s:ring.total});
  const oldest = ring.total - ring.cap;
  while (clockMap.length > 2 && clockMap[1].s < oldest) clockMap.shift();
}
function ringOldestSample(){ return Math.max(0, ring.total - ring.cap); }
function interp(arr, key, val, other){
  if (!arr.length) return null;
  if (val <= arr[0][key]) return arr[0][other] - (arr[0][key] - val) * (key === 't' ? ring.sr / 1000 : 1000 / ring.sr);
  if (val >= arr[arr.length - 1][key]){ const a = arr[arr.length - 1]; return a[other] + (val - a[key]) * (key === 't' ? ring.sr / 1000 : 1000 / ring.sr); }
  let lo = 0, hi = arr.length - 1;
  while (hi - lo > 1){ const mid = (lo + hi) >> 1; if (arr[mid][key] <= val) lo = mid; else hi = mid; }
  const a = arr[lo], b = arr[hi];
  return b[key] === a[key] ? a[other] : a[other] + (b[other] - a[other]) * (val - a[key]) / (b[key] - a[key]);
}
const vtToSample = t => interp(clockMap, 't', t, 's');
const sampleToVt = s => interp(clockMap, 's', s, 't');

// 振り返りができる状態か(停止中で、保持している音があり、録音ファイルの再生中でない)
function reviewAvailable(){ return !running && ring.total > 0 && clockMap.length > 1 && !(pb && pb.playing); }
function reviewRange(){ return [sampleToVt(ringOldestSample()), clockMap[clockMap.length - 1].t]; }
function rvSetCursor(t){
  if (!reviewAvailable()) return;
  const [a, b] = reviewRange();
  rv.cursor = Math.max(a, Math.min(b, t));
  if (rv.playing) rvPlay();
}
function rvStop(){
  if (rv.src){ rv.src.onended = null; try{ rv.src.stop(); }catch(e){} }
  rv.src = null; rv.playing = false;
}
function rvPlay(){
  if (!reviewAvailable()) return;
  ensureCtx();
  const [a, b] = reviewRange();
  if (rv.cursor === null) rv.cursor = Math.max(a, b - 5000);
  if (rv.cursor >= b - 50) rv.cursor = Math.max(a, b - 5000);
  rvStop();
  const s = Math.max(ringOldestSample(), Math.round(vtToSample(rv.cursor)));
  const len = ring.total - s;
  if (len < ring.sr * 0.05) return;
  const ab = ctx.createBuffer(1, len, ring.sr), d = ab.getChannelData(0);
  const p0 = s % ring.cap, first = Math.min(len, ring.cap - p0);
  d.set(ring.buf.subarray(p0, p0 + first), 0);
  if (first < len) d.set(ring.buf.subarray(0, len - first), first);
  const src = ctx.createBufferSource();
  src.buffer = ab; src.connect(ctx.destination);
  src.start();
  rv.src = src; rv.startS = s; rv.ctxT0 = ctx.currentTime; rv.playing = true;
  src.onended = () => { if (rv.src === src){ rv.playing = false; rv.src = null; } };
}
function rvToggle(){ rv.playing ? rvStop() : rvPlay(); }
// 再生中はカーソルを再生位置に合わせて進める
function rvUpdate(){
  if (rv.playing) rv.cursor = sampleToVt(rv.startS + (ctx.currentTime - rv.ctxT0) * ring.sr);
}
// 振り返り中の数値と針は、記録済みの音程(カーソル付近の中央値)から表示する
function reviewReading(){
  if (rv.cursor === null) return null;
  const near = graphPts.filter(p => p.c !== null && p.t >= rv.cursor - 90 && p.t <= rv.cursor + 10);
  if (!near.length) return null;
  const lastMidi = near[near.length - 1].m;
  const same = near.filter(p => p.m === lastMidi);
  return {midi:lastMidi, c:median(same.map(p => p.c))};
}

// 保持している直近の音を WAV(16bit・モノラル)で保存する
function saveRecentWav(){
  if (!ring.buf || ring.total === 0) return;
  const s = ringOldestSample(), len = ring.total - s;
  const out = new DataView(new ArrayBuffer(44 + len * 2));
  const str = (o, t) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + len * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, ring.sr, true); out.setUint32(28, ring.sr * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++){
    const v = Math.max(-1, Math.min(1, ring.buf[(s + i) % ring.cap]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([out], {type:'audio/wav'}));
  a.download = `intonation_recent_${stamp()}.wav`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function updateReviewUI(){
  const ok = ring.buf && ring.total > 0;
  $('saveRecent').disabled = !ok;
  const avail = ok ? Math.min(ring.total, ring.cap) / ring.sr : 0;
  $('ringInfo').textContent = ok ? `保持中: ${avail.toFixed(0)}秒` : '';
  $('reviewHint').hidden = !reviewAvailable();
}
