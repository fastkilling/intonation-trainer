/* playback.js: 録音の再生と解析・録音全体の音程カーブ
   提供: pbAn, pbEl, getPbAnalyser, pbOpen, rcEl, analyzeRecording, rcView, rcCache, rcCacheKey, drawRecCurve, drawRcHover, drawRcCursor, drawRecCurveBody, pbStopSource, pbStartAt, pbPos, pbPause, pbClose, pbUpdateUI, highlightRows, processPlayback
   依存: config.js, elements.js, pitch.js, recorder.js, graph.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 録音を再生しながら解析 ---------- */
let pbAn = null, pb = null, snippetUntil = 0, pbDragging = false, pbWasInvalid = false;
const pbEl = {bar:$('pbBar'), label:$('pbLabel'), toggle:$('pbToggle'), seek:$('pbSeek'), time:$('pbTime')};

function getPbAnalyser(){
  ensureCtx();
  allocBuffers();
  if (!pbAn){ pbAn = ctx.createAnalyser(); pbAn.fftSize = 4096; pbAn.smoothingTimeConstant = 0; }
  return pbAn;
}

async function pbOpen(id){
  stopPlayback();
  let buf;
  try{ buf = await getDecoded(id); }
  catch(e){ el.status.textContent = '録音を読み込めませんでした: ' + e.message; return; }
  if (!buf) return;
  pbStopSource();
  if (cur){ finalize(cur); cur = null; }
  cand = null;
  pb = {id, buf, src:null, t0:0, offset:0, playing:false};
  graphPts.length = 0; recent.length = 0;
  pbEl.label.textContent = '再生: ' + fmtDate(id);
  pbEl.bar.hidden = false;
  pbStartAt(0);
  const r = RECS.get(id);
  if (r && !r.curve && !r.analyzing) analyzeRecording(id, buf);
}

/* ---------- 録音全体の音程カーブ ---------- */
const rcEl = $('recCurve'), rcZoom = $('rcZoom');
rcZoom.value = S.rcZoom;
rcZoom.addEventListener('change', () => { S.rcZoom = rcZoom.value; saveSettings(); });

// 保存したファイルを読み込んだ場合など、カーブがない録音を後から解析する
async function analyzeRecording(id, buf){
  const r = RECS.get(id);
  if (!r) return;
  allocBuffers();
  r.analyzing = 0;
  const ch0 = buf.getChannelData(0), ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const hop = Math.max(1, Math.round(sr * ANALYZE_HOP_SEC));
  const total = Math.max(0, Math.floor((ch0.length - N) / hop) + 1);
  const T = new Float32Array(total), Mv = new Float32Array(total);
  let i = 0;
  await new Promise(resolve => {
    const step = () => {
      const until = performance.now() + 12;   // 1回あたり約12msずつ進めて画面を止めない
      while (i < total && performance.now() < until){
        const p = i * hop;
        if (ch1) for (let k = 0; k < N; k++) xbuf[k] = (ch0[p + k] + ch1[p + k]) * 0.5;
        else xbuf.set(ch0.subarray(p, p + N));
        const d = detectAdaptive();
        T[i] = (p + N / 2) / sr;
        Mv[i] = d.valid ? midiFloat(d.freq) : NaN;
        i++;
      }
      r.analyzing = total ? i / total : 1;
      if (i < total && RECS.get(id) === r) setTimeout(step, 0); else resolve();
    };
    step();
  });
  if (RECS.get(id) !== r) return;
  r.curve = {t:T, m:Mv};
  delete r.analyzing;
}

function rcView(){
  const dur = pb.buf.duration, pos = pbPos();
  if (S.rcZoom === 'all') return [0, dur];
  const span = Math.min(dur, parseFloat(S.rcZoom));
  const t0 = Math.max(0, Math.min(dur - span, pos - span * 0.3));
  return [t0, t0 + span];
}

// 「全体」表示は再生位置の線以外は動かないので、一度描いた画像を使い回す
const rcCache = document.createElement('canvas');
let rcCacheKey = '';
function drawRecCurve(){
  if (!pb) return;
  const {g, w, h} = fitCanvas(rcEl);
  const r = RECS.get(pb.id);
  const padL = 34, padR = 8, padT = 18, padB = 16;
  const [t0, t1] = rcView();
  const X = t => padL + (t - t0) / (t1 - t0) * (w - padL - padR);
  const Y = v => padT + (50 - v) / 100 * (h - padT - padB);
  const cacheable = S.rcZoom === 'all' && r && r.curve;
  const key = cacheable ? [pb.id, rcEl.width, rcEl.height, S.thr, S.a4, S.hideSlide, r.curve.t.length, LOG.length].join('|') : '';
  if (cacheable && key === rcCacheKey){
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, rcEl.width, rcEl.height);
    g.drawImage(rcCache, 0, 0);
    const dpr = window.devicePixelRatio || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRcCursor(g, X, padT, padB, h);
    drawRcHover(g, w, h, r, t0, t1, X, Y, padL, padR, padT, padB);
    return;
  }
  g.clearRect(0, 0, w, h);
  drawRecCurveBody(g, w, h, r, t0, t1, X, Y, padL, padR, padT, padB);
  if (cacheable){
    rcCache.width = rcEl.width; rcCache.height = rcEl.height;
    rcCache.getContext('2d').drawImage(rcEl, 0, 0);
    rcCacheKey = key;
  }
  drawRcCursor(g, X, padT, padB, h);
  drawRcHover(g, w, h, r, t0, t1, X, Y, padL, padR, padT, padB);
}
// 録音全体のカーブ上でマウスを乗せた位置の音程を表示する
function drawRcHover(g, w, h, r, t0, t1, X, Y, padL, padR, padT, padB){
  if (!r || !r.curve) return;
  const {t, m} = r.curve, mask = S.hideSlide === '1' ? r.curve.mask : null;
  drawHover(g, rcEl, padL, padR, padT, padB, w, h, x => {
    const tt = t0 + (x - padL) / (w - padL - padR) * (t1 - t0);
    const k = nearestIndex(t.length, i => t[i], tt, i => m[i] === m[i] && (!mask || mask[i]));
    if (k < 0 || Math.abs(X(t[k]) - x) > 6) return null;
    const midi = Math.round(m[k]), c = (m[k] - midi) * 100;
    const sec = t[k], mm = Math.floor(sec / 60), ss = (sec % 60).toFixed(1).padStart(4, '0');
    return {x:X(t[k]), y:Y(Math.max(-50, Math.min(50, c))), midi, c, sub:`録音の ${mm}:${ss}`};
  });
}
function drawRcCursor(g, X, padT, padB, h){
  const px = X(pbPos());
  g.strokeStyle = '#e6e8ec'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(px, padT - 4); g.lineTo(px, h - padB); g.stroke();
  g.lineWidth = 1;
}
function drawRecCurveBody(g, w, h, r, t0, t1, X, Y, padL, padR, padT, padB){
  g.fillStyle = 'rgba(76,195,138,0.10)';
  g.fillRect(padL, Y(S.thr), w - padL - padR, Y(-S.thr) - Y(S.thr));
  g.strokeStyle = '#3a404b'; g.fillStyle = '#8b919c'; g.font = '11px system-ui'; g.textAlign = 'right';
  for (const v of [-50, 0, 50]){
    g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(w - padR, Y(v)); g.stroke();
    g.fillText(v > 0 ? '+' + v : String(v), padL - 4, Y(v) + 4);
  }
  // 時間の目盛り
  const span = t1 - t0, stepT = span > 300 ? 60 : span > 60 ? 10 : span > 20 ? 5 : 1;
  g.textAlign = 'center';
  for (let t = Math.ceil(t0 / stepT) * stepT; t <= t1; t += stepT) g.fillText(fmtClock(t), X(t), h - 3);
  g.setLineDash([4, 4]); g.strokeStyle = '#d9a441';
  for (const v of [S.thr, -S.thr]){ g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(w - padR, Y(v)); g.stroke(); }
  g.setLineDash([]);

  if (r && r.curve){
    const {t, m} = r.curve;
    let lo = 0, hi = t.length;
    while (lo < hi){ const mid = (lo + hi) >> 1; if (t[mid] < t0) lo = mid + 1; else hi = mid; }
    let end = lo;
    while (end < t.length && t[end] <= t1) end++;
    const from = Math.max(0, lo - 1), to = Math.min(t.length, end + 1);
    g.save();
    g.beginPath(); g.rect(padL, 0, w - padL - padR, h); g.clip();
    let mask = null;
    if (S.hideSlide === '1'){
      if (!r.curve.mask) r.curve.mask = computeShowMask(t.length, k => t[k] * 1000, k => m[k], 80);
      mask = r.curve.mask;
    }
    drawPitchLines(g, to, k => t[k], k => (m[k] - Math.round(m[k])) * 100, k => Math.round(m[k]), X, Y, 0.08, from, mask);
    g.restore();
    // ログの音名を上に表示(混みすぎるときは省略)
    const notes = LOG.filter(e => e.rec === pb.id && e.off >= t0 && e.off <= t1);
    if (notes.length <= (w - padL) / 28){
      g.textAlign = 'left'; g.font = '11px system-ui';
      for (const e of notes){
        g.fillStyle = Math.abs(e.cents) <= S.thr ? '#4cc38a' : (e.cents > 0 ? '#e5534b' : '#4a90e2');
        g.fillText(e.note, X(e.off), 12);
      }
    }
  } else {
    g.fillStyle = '#8b919c'; g.textAlign = 'center'; g.font = '13px system-ui';
    const p = r && r.analyzing !== undefined ? Math.round(r.analyzing * 100) : 0;
    g.fillText(`録音を解析しています… ${p}%`, w / 2, h / 2);
  }
}

rcEl.addEventListener('click', e => {
  if (!pb) return;
  const rect = rcEl.getBoundingClientRect();
  const padL = 34, padR = 8;
  const [t0, t1] = rcView();
  const frac = (e.clientX - rect.left - padL) / (rect.width - padL - padR);
  const t = Math.max(0, Math.min(pb.buf.duration, t0 + frac * (t1 - t0)));
  if (pb.playing) pbStartAt(t); else { pb.offset = t; pbUpdateUI(); }
});
function pbStopSource(){
  if (pb && pb.src){ pb.src.onended = null; try{ pb.src.stop(); }catch(e){} pb.src = null; }
}
function pbStartAt(off){
  if (!pb) return;
  pbStopSource();
  off = Math.max(0, Math.min(pb.buf.duration - 0.01, off));
  const src = ctx.createBufferSource();
  src.buffer = pb.buf;
  src.connect(ctx.destination);
  src.connect(getPbAnalyser());
  src.start(0, off);
  pb.src = src; pb.t0 = ctx.currentTime; pb.offset = off; pb.playing = true;
  src.onended = () => {
    if (pb && pb.src === src){ pb.playing = false; pb.offset = pb.buf.duration; pb.src = null; pbUpdateUI(); }
  };
  pbUpdateUI();
}
function pbPos(){ return pb ? (pb.playing ? Math.min(pb.buf.duration, pb.offset + ctx.currentTime - pb.t0) : pb.offset) : 0; }
function pbPause(){ if (!pb || !pb.playing) return; const p = pbPos(); pbStopSource(); pb.playing = false; pb.offset = p; pbUpdateUI(); }
function pbClose(){ pbStopSource(); pb = null; pbEl.bar.hidden = true; graphPts.length = 0; recent.length = 0; highlightRows(); }
function pbUpdateUI(){
  if (!pb) return;
  const p = pbPos(), d = pb.buf.duration;
  pbEl.toggle.textContent = pb.playing ? '一時停止' : (p >= d - 0.02 ? '最初から' : '再生');
  if (!pbDragging) pbEl.seek.value = d ? Math.round(p / d * 1000) : 0;
  pbEl.time.textContent = `${fmtClock(p)} / ${fmtClock(d)}`;
}
function highlightRows(){
  const p = pb ? pbPos() : -1;
  for (const tr of el.logBody.rows){
    const on = pb && Number(tr.dataset.rec) === pb.id &&
               p >= Number(tr.dataset.off) && p <= Number(tr.dataset.off) + Number(tr.dataset.dur) / 1000;
    tr.classList.toggle('playing', !!on);
  }
}
function processPlayback(now){
  const r = detect(pbAn);
  if (r.valid){
    pbWasInvalid = false;
    const mf = midiFloat(r.freq), midi = Math.round(mf);
    const vt = vNow(now);
    recent.push({t:vt, mf, f:r.freq});
    graphPts.push({t:vt, c:(mf - midi) * 100, m:midi});
  } else if (!pbWasInvalid){
    pbWasInvalid = true; graphPts.push({t:vNow(now), c:null});
  }
}

pbEl.toggle.addEventListener('click', () => {
  if (!pb) return;
  if (pb.playing) pbPause();
  else pbStartAt(pbPos() >= pb.buf.duration - 0.02 ? 0 : pbPos());
});
$('pbBack').addEventListener('click', () => { if (pb){ const p = pbPos() - 5; if (pb.playing) pbStartAt(p); else { pb.offset = Math.max(0, p); pbUpdateUI(); } } });
$('pbFwd').addEventListener('click', () => { if (pb){ const p = pbPos() + 5; if (pb.playing) pbStartAt(p); else { pb.offset = Math.min(pb.buf.duration, p); pbUpdateUI(); } } });
$('pbClose').addEventListener('click', pbClose);
pbEl.seek.addEventListener('input', () => { pbDragging = true; if (pb) pbEl.time.textContent = `${fmtClock(pbEl.seek.value / 1000 * pb.buf.duration)} / ${fmtClock(pb.buf.duration)}`; });
pbEl.seek.addEventListener('change', () => {
  pbDragging = false;
  if (!pb) return;
  const p = pbEl.seek.value / 1000 * pb.buf.duration;
  if (pb.playing) pbStartAt(p); else { pb.offset = p; pbUpdateUI(); }
});
