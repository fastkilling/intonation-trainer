/* recorder.js: 録音・無音時の一時停止・録音一覧・部分再生
   提供: recorder, RECS, DECODED, pickMime, startRec, stopRec, recTimeAt, recWake, recAutoPause, recFileName, fmtDate, fmtDur, fmtClock, renderRecs, getDecoded, stopPlayback, playSnippet
   依存: config.js, elements.js, audio-input.js, playback.js, segmenter.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 録音 ---------- */
let recorder = null, recChunks = [], recInfo = null;
const RECS = new Map();      // id -> {blob, url, ext, saved, durSec}
const DECODED = new Map();   // id -> AudioBuffer

function pickMime(){
  const list = [['audio/webm;codecs=opus','webm'], ['audio/webm','webm'], ['audio/ogg;codecs=opus','ogg'], ['audio/mp4','m4a']];
  for (const [m, ext] of list){ try{ if (MediaRecorder.isTypeSupported(m)) return {mime:m, ext}; }catch(e){} }
  return {mime:'', ext:'webm'};
}

function startRec(){
  if (!running || !recDest) return;
  const {mime, ext} = pickMime();
  recChunks = [];
  try{
    const bps = parseInt(S.recKbps, 10) * 1000;
    recorder = new MediaRecorder(recDest.stream, mime ? {mimeType:mime, audioBitsPerSecond:bps} : {audioBitsPerSecond:bps});
  }catch(e){ el.status.textContent = '録音を開始できませんでした: ' + e.message; return; }
  const now = performance.now();
  // accum: 実際に録音された時間(ms)。segStart: 現在の録音区間の開始時刻
  const info = {id: Date.now(), startPerf: now, segStart: now, accum: 0, paused: false, lastSound: now, ext,
                curveT: [], curveM: []};
  const rec = recorder;
  rec.ondataavailable = e => { if (e.data && e.data.size) recChunks.push(e.data); };
  rec.onstop = () => {
    const blob = new Blob(recChunks, {type: rec.mimeType || mime || 'audio/webm'});
    RECS.set(info.id, {blob, url:URL.createObjectURL(blob), ext:info.ext, saved:false, durSec:info.accum / 1000,
                       curve:{t:Float32Array.from(info.curveT), m:Float32Array.from(info.curveM)}});
    recChunks = [];
    renderRecs(); renderTables();
  };
  rec.onstart = () => { const t = performance.now(); info.startPerf = t; info.segStart = t; info.lastSound = t; };
  recInfo = info;
  rec.start(1000);
  el.recKbps.disabled = true;
  el.recBtn.textContent = '■ 録音停止';
  el.recBtn.classList.add('rec-on');
}

function stopRec(){
  if (!recorder || !recInfo) return;
  if (cur){ finalize(cur); cur = null; }
  if (!recInfo.paused) recInfo.accum += performance.now() - recInfo.segStart;
  try{ recorder.stop(); }catch(e){}
  recInfo = null;
  el.recKbps.disabled = false;
  el.recBtn.textContent = '● 録音開始';
  el.recBtn.classList.remove('rec-on');
  el.recTime.textContent = '';
}

// 録音開始からの実時間を、録音ファイル内の位置(ms)に換算する
function recTimeAt(t){
  if (!recInfo) return 0;
  if (recInfo.paused) return recInfo.accum;
  return recInfo.accum + Math.max(0, t - recInfo.segStart);
}
function recWake(now){
  if (!recInfo || !recInfo.paused) return;
  try{ recorder.resume(); }catch(e){}
  recInfo.paused = false; recInfo.segStart = now; recInfo.lastSound = now;
}
function recAutoPause(now, db, hearing){
  if (!recInfo || !recorder) return;
  const sound = hearing && db > S.volDb - REC_WAKE_DB;
  if (sound){
    recInfo.lastSound = now;
    if (recInfo.paused) recWake(now);
  } else if (S.recAuto === '1' && !recInfo.paused && now - recInfo.lastSound > REC_IDLE_MS && recorder.state === 'recording'){
    try{ recorder.pause(); }catch(e){ return; }
    recInfo.accum += now - recInfo.segStart;
    recInfo.paused = true;
  }
}

function recFileName(id, ext){ return `fretless_rec_${id}.${ext}`; }
function fmtDate(ts){
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function fmtDur(sec){ const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return `${m}分${String(s).padStart(2, '0')}秒`; }
function fmtClock(sec){ const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return `${m}:${String(s).padStart(2, '0')}`; }

function renderRecs(){
  const ids = [...RECS.keys()].sort((a, b) => b - a);
  el.recList.innerHTML = ids.map(id => {
    const r = RECS.get(id);
    const n = LOG.filter(e => e.rec === id).length;
    return `<li><span>${fmtDate(id)}${r.durSec ? '(' + fmtDur(r.durSec) + ')' : ''} ・${n}音</span>` +
           `<span class="btns"><button class="mini" data-play="${id}">▶</button>` +
           `<button class="mini" data-save="${id}">${r.saved ? '保存済み' : '保存'}</button></span></li>`;
  }).join('');
}

el.recList.addEventListener('click', e => {
  const pbtn = e.target.closest('button[data-play]');
  if (pbtn){ pbOpen(Number(pbtn.dataset.play)); return; }
  const b = e.target.closest('button[data-save]');
  if (!b) return;
  const id = Number(b.dataset.save), r = RECS.get(id);
  if (!r) return;
  const a = document.createElement('a');
  a.href = r.url; a.download = recFileName(id, r.ext);
  document.body.appendChild(a); a.click(); a.remove();
  r.saved = true; renderRecs();
});

el.recLoad.addEventListener('change', async () => {
  const f = el.recLoad.files && el.recLoad.files[0];
  if (!f) return;
  const m = f.name.match(/fretless_rec_(\d+)/);
  if (!m){ el.status.textContent = 'ファイル名から録音IDを読み取れませんでした(fretless_rec_数字 の形式が必要です)'; el.recLoad.value = ''; return; }
  const id = Number(m[1]);
  const ext = (f.name.split('.').pop() || 'webm');
  const old = RECS.get(id);
  if (old) URL.revokeObjectURL(old.url);
  RECS.set(id, {blob:f, url:URL.createObjectURL(f), ext, saved:true, durSec:0, curve:null});
  DECODED.delete(id);
  let n = 0;
  try{ n = await loadNotesForRec(id); }catch(e){ n = LOG.filter(x => x.rec === id).length; }
  el.status.textContent = n ? `録音を読み込みました(ログの${n}音と対応)` : '録音を読み込みましたが、対応するログがありません';
  el.recLoad.value = '';
  renderRecs(); renderTables();
});

async function getDecoded(id){
  if (DECODED.has(id)) return DECODED.get(id);
  const r = RECS.get(id);
  if (!r) return null;
  ensureCtx();
  const buf = await ctx.decodeAudioData(await r.blob.arrayBuffer());
  DECODED.set(id, buf);
  if (!r.durSec){ r.durSec = buf.duration; renderRecs(); }
  return buf;
}

function stopPlayback(){
  for (const s of activeSources){ try{ s.stop(); }catch(e){} }
  activeSources = [];
}

async function playSnippet(entry, thenRef){
  stopPlayback();
  let buf;
  try{ buf = await getDecoded(entry.rec); }
  catch(e){ el.status.textContent = '録音を読み込めませんでした: ' + e.message; return; }
  if (!buf) return;
  const off = Math.max(0, entry.off - PRE_ROLL);
  const dur = Math.min(buf.duration - off, entry.dur / 1000 + PRE_ROLL + POST_ROLL);
  if (dur <= 0) return;
  if (pb && pb.playing) pbPause();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.connect(getPbAnalyser());
  const t0 = ctx.currentTime + 0.02;
  src.start(t0, off, dur);
  activeSources.push(src);
  snippetUntil = performance.now() + (dur + 0.05) * 1000;
  muteUntil = Math.max(muteUntil, performance.now() + (dur + 0.15) * 1000);
  if (thenRef) playRef(entry.midi, t0 + dur + 0.25, REF_SEC);
}
