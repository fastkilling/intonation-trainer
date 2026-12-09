/* graph.js: メーター・直近10秒の線グラフ・毎フレームの処理(loop)
   提供: fitCanvas, drawMeter, drawGraph, COL_OK, TRANSIT_MIN_MS, SLIDE_CENTS_PER_SEC, SLIDE_EDGE_CENTS_PER_SEC, MIN_VISIBLE_MS, computeShowMask, drawPitchLines, updateReadout, loop
   依存: config.js, elements.js, segmenter.js, playback.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。 */
"use strict";

/* ---------- 描画 ---------- */
function fitCanvas(cv){
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)){
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return {g, w, h};
}

function drawMeter(c){
  const {g, w, h} = fitCanvas(el.meter);
  g.clearRect(0, 0, w, h);
  const pad = 16, x0 = pad, x1 = w - pad;
  const X = v => x0 + (v + 50) / 100 * (x1 - x0);
  g.fillStyle = 'rgba(76,195,138,0.18)';
  g.fillRect(X(-S.thr), 8, X(S.thr) - X(-S.thr), h - 26);
  g.strokeStyle = '#3a404b'; g.fillStyle = '#8b919c'; g.font = '11px system-ui'; g.textAlign = 'center';
  for (let v = -50; v <= 50; v += 10){
    g.beginPath(); g.moveTo(X(v), v === 0 ? 6 : 14); g.lineTo(X(v), h - 20); g.stroke();
    g.fillText(v === 0 ? '0' : (v > 0 ? '+' + v : String(v)), X(v), h - 6);
  }
  if (c !== null){
    const v = Math.max(-50, Math.min(50, c));
    g.fillStyle = Math.abs(c) <= S.thr ? '#4cc38a' : (c > 0 ? '#e5534b' : '#4a90e2');
    g.fillRect(X(v) - 3, 6, 6, h - 24);
  }
}

function drawGraph(now){
  const {g, w, h} = fitCanvas(el.graph);
  g.clearRect(0, 0, w, h);
  const padL = 34, padR = 8, padT = 8, padB = 8;
  const Y = v => padT + (50 - v) / 100 * (h - padT - padB);
  const X = t => padL + (1 - (now - t) / GRAPH_MS) * (w - padL - padR);
  g.fillStyle = 'rgba(76,195,138,0.10)';
  g.fillRect(padL, Y(S.thr), w - padL - padR, Y(-S.thr) - Y(S.thr));
  g.strokeStyle = '#3a404b'; g.fillStyle = '#8b919c'; g.font = '11px system-ui'; g.textAlign = 'right';
  for (const v of [-50, -25, 0, 25, 50]){
    g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(w - padR, Y(v)); g.stroke();
    g.fillText(v > 0 ? '+' + v : String(v), padL - 4, Y(v) + 4);
  }
  g.setLineDash([4, 4]); g.strokeStyle = '#d9a441';
  for (const v of [S.thr, -S.thr]){ g.beginPath(); g.moveTo(padL, Y(v)); g.lineTo(w - padR, Y(v)); g.stroke(); }
  g.setLineDash([]);
  const mask = S.hideSlide === '1'
    ? computeShowMask(graphPts.length, k => graphPts[k].t, k => graphPts[k].c === null ? NaN : graphPts[k].m + graphPts[k].c / 100, 80)
    : null;
  drawPitchLines(g, graphPts.length, k => graphPts[k].t, k => graphPts[k].c, k => graphPts[k].m, X, Y, 80, 0, mask);
}

/* 音程を線グラフで描く。音が途切れたとき・別の音に変わったとき・間隔が maxGap を超えたときは線を切る。
   色は閾値内=緑、シャープ=赤、フラット=青で、同じ色が続く区間はまとめて1本のパスにする。 */
const COL_OK = '#4cc38a', COL_SHARP = '#e5534b', COL_FLAT = '#4a90e2';
const TRANSIT_MIN_MS = 50;      // これより短く通過した音は隠す
const SLIDE_CENTS_PER_SEC = 800; // これより速く動いている区間は隠す

/* スライド中の点を隠すための表示マスク(1=表示、0=非表示)。getT はms、getMF は小数のMIDI番号(NaN=無音) */
const SLIDE_EDGE_CENTS_PER_SEC = 250; // スライドに隣接してこれより速く動いている点も隠す
const MIN_VISIBLE_MS = 40;            // これより短く残った断片は隠す
function computeShowMask(n, getT, getMF, maxGapMs){
  const T = new Float64Array(n), MF = new Float64Array(n), slope = new Float64Array(n).fill(NaN);
  for (let k = 0; k < n; k++){ T[k] = getT(k); MF[k] = getMF(k); }
  for (let k = 1; k < n; k++){
    if (MF[k] === MF[k] && MF[k - 1] === MF[k - 1] && T[k] > T[k - 1] && T[k] - T[k - 1] <= maxGapMs)
      slope[k] = Math.abs(MF[k] - MF[k - 1]) * 100 / ((T[k] - T[k - 1]) / 1000);
  }
  // 1) 速く動いている点と、その前後で動き続けている点をスライドとみなす
  const slide = new Uint8Array(n), queue = [];
  for (let k = 0; k < n; k++) if (slope[k] > SLIDE_CENTS_PER_SEC){ slide[k] = 1; queue.push(k); }
  while (queue.length){
    const k = queue.pop();
    for (const j of [k - 1, k + 1]){
      if (j < 0 || j >= n || slide[j]) continue;
      const s = Math.max(slope[j] || 0, j + 1 < n ? (slope[j + 1] || 0) : 0);
      if (s > SLIDE_EDGE_CENTS_PER_SEC){ slide[j] = 1; queue.push(j); }
    }
  }
  // 2) 同じ音にとどまった時間が短い区間(通過した音)を隠す
  const mask = new Uint8Array(n);
  let s0 = -1;
  const close = (end) => {
    if (s0 < 0) return;
    if (T[end] - T[s0] >= TRANSIT_MIN_MS) for (let k = s0; k <= end; k++) mask[k] = slide[k] ? 0 : 1;
    s0 = -1;
  };
  let last = -1;
  for (let k = 0; k < n; k++){
    if (MF[k] !== MF[k]){ close(last); last = -1; continue; }
    if (s0 >= 0 && (Math.round(MF[k]) !== Math.round(MF[s0]) || T[k] - T[last] > maxGapMs)) close(last);
    if (s0 < 0) s0 = k;
    last = k;
  }
  close(last);
  // 3) 残った断片のうち短すぎるものを隠す
  for (let k = 0; k < n; ){
    if (!mask[k]){ k++; continue; }
    let e = k;
    while (e + 1 < n && mask[e + 1] && T[e + 1] - T[e] <= maxGapMs) e++;
    if (T[e] - T[k] < MIN_VISIBLE_MS) for (let j = k; j <= e; j++) mask[j] = 0;
    k = e + 1;
  }
  return mask;
}

function drawPitchLines(g, n, getT, getC, getM, X, Y, maxGap, from, mask){
  g.lineWidth = 2; g.lineJoin = 'round'; g.lineCap = 'round';
  let path = null, color = null, count = 0, prevT = 0, prevM = null, prevX = 0, prevY = 0;
  const flush = () => {
    if (path){
      g.strokeStyle = color;
      if (count === 1){ g.fillStyle = color; g.fillRect(prevX - 1, prevY - 1, 2, 2); }
      else g.stroke(path);
    }
    path = null; count = 0;
  };
  for (let k = from || 0; k < n; k++){
    const c = getC(k);
    if (c === null || c !== c || (mask && !mask[k])){ flush(); prevM = null; continue; }   // c !== c は NaN
    const t = getT(k), m = getM(k);
    const x = X(t), y = Y(Math.max(-50, Math.min(50, c)));
    const col = Math.abs(c) <= S.thr ? COL_OK : (c > 0 ? COL_SHARP : COL_FLAT);
    const connect = path && m === prevM && t - prevT <= maxGap;
    if (!connect){
      flush(); path = new Path2D(); path.moveTo(x, y); color = col; count = 1;
    } else if (col !== color){
      path.lineTo(x, y); count++; flush();
      path = new Path2D(); path.moveTo(x, y); color = col; count = 1;
    } else if (x - prevX < 0.5 && k < n - 1){
      // 1ピクセル未満しか進まない点は省いて描画を軽くする(全体表示の長い録音向け)
      prevT = t; prevM = m;
      continue;
    } else {
      path.lineTo(x, y); count++;
    }
    prevT = t; prevM = m; prevX = x; prevY = y;
  }
  flush();
  g.lineWidth = 1;
}

function updateReadout(now){
  while (recent.length && now - recent[0].t > SMOOTH_MS) recent.shift();
  while (graphPts.length && now - graphPts[0].t > GRAPH_MS) graphPts.shift();
  if (recent.length >= 2){
    const mf = median(recent.map(p => p.mf));
    const midi = Math.round(mf), c = (mf - midi) * 100;
    const f = median(recent.map(p => p.f));
    el.note.textContent = noteName(midi);
    el.note.className = cls(c);
    el.cents.textContent = fmtC(c) + ' セント';
    el.cents.className = cls(c);
    el.freq.textContent = f.toFixed(S.centsDigits === '0.1' ? 2 : 1) + ' Hz';
    drawMeter(c);
  } else {
    drawMeter(null);
  }
  drawGraph(now);
  if (recInfo){
    el.recTime.textContent = fmtDur(recTimeAt(now) / 1000) + (recInfo.paused ? '(無音のため一時停止中)' : '');
  }
}

function loop(){
  const now = performance.now();
  const fromPlayback = (pb && pb.playing) || now < snippetUntil;
  if (fromPlayback && pbAn) processPlayback(now);
  else if (running && analyser) processFrame(now);
  recAutoPause(now, lastDb, running && !fromPlayback && now >= muteUntil);
  el.mode.textContent = fromPlayback ? '録音を解析中' : (running ? '入力を解析中' : '');
  if (pb){ pbUpdateUI(); highlightRows(); drawRecCurve(); }
  updateReadout(now);
  requestAnimationFrame(loop);
}
