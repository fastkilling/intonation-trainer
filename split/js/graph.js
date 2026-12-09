/* graph.js: メーター・直近10秒の線グラフ・スライドの非表示・毎フレームの処理(loop)
   提供: fitCanvas, needleV, drawMeter, drawMeterFan, drawMeterBar, graphView, drawGraph, drawNoteLabels, nearestIndex, hoverX, trackHover, drawHover, COL_OK, TRANSIT_MIN_MS, SLIDE_CENTS_PER_SEC, SLIDE_EDGE_CENTS_PER_SEC, MIN_VISIBLE_MS, SMOOTH_HALF_MS, SLOPE_BASE_MS, computeShowMask, drawPitchLines, updateReadout, loop
   依存: config.js, elements.js, pitch.js, segmenter.js, playback.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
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

let needleV = 0, needleOn = false;   // 扇形メーターの針の位置(慣性を付けて動かす)
function drawMeter(c){
  if (S.meterStyle === 'bar') drawMeterBar(c); else drawMeterFan(c);
}

/* アナログメーター風の扇形。±50セントを±60度に割り当てる */
function drawMeterFan(c){
  const {g, w, h} = fitCanvas(el.meter);
  g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h - 16;
  // 扇の両端(±60度)の数字と、上端の「0」が枠に収まる大きさにする
  const R = Math.max(30, Math.min((w / 2 - 34) / Math.sin(Math.PI / 3), cy - 30));
  const SPAN = Math.PI / 3;
  const ang = v => -Math.PI / 2 + Math.max(-50, Math.min(50, v)) / 50 * SPAN;
  const pt = (v, r) => [cx + r * Math.cos(ang(v)), cy + r * Math.sin(ang(v))];
  // 目盛りの弧と閾値の範囲
  g.lineCap = 'butt';
  g.strokeStyle = '#2c3038'; g.lineWidth = 10;
  g.beginPath(); g.arc(cx, cy, R, ang(-50), ang(50)); g.stroke();
  g.strokeStyle = 'rgba(76,195,138,0.45)';
  g.beginPath(); g.arc(cx, cy, R, ang(-S.thr), ang(S.thr)); g.stroke();
  g.strokeStyle = 'rgba(229,83,75,0.25)';
  g.beginPath(); g.arc(cx, cy, R, ang(S.thr), ang(50)); g.stroke();
  g.strokeStyle = 'rgba(74,144,226,0.25)';
  g.beginPath(); g.arc(cx, cy, R, ang(-50), ang(-S.thr)); g.stroke();
  // 目盛り(5セントごと、10セントごとに長く数字付き)
  g.strokeStyle = '#8b919c'; g.fillStyle = '#8b919c'; g.font = '11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let v = -50; v <= 50; v += 5){
    const major = v % 10 === 0;
    const [x0, y0] = pt(v, R - 5 - (major ? 12 : 6)), [x1, y1] = pt(v, R - 5);
    g.lineWidth = v === 0 ? 2 : 1;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    if (major){ const [tx, ty] = pt(v, R + 16); g.fillText(v === 0 ? '0' : (v > 0 ? '+' + v : String(v)), tx, ty); }
  }
  g.font = '15px system-ui';
  g.fillText('♭', ...pt(-44, R - 34)); g.fillText('♯', ...pt(44, R - 34));
  g.textBaseline = 'alphabetic';
  // 針(実物のメーターのように少しだけ慣性を付ける)
  if (c !== null){ needleV = needleOn ? needleV + (c - needleV) * 0.5 : c; needleOn = true; }
  else { needleOn = false; }
  const v = needleOn ? needleV : 0;
  const col = !needleOn ? '#3a404b' : (Math.abs(v) <= S.thr ? COL_OK : (v > 0 ? COL_SHARP : COL_FLAT));
  const [nx, ny] = pt(v, R - 8);
  g.strokeStyle = col; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(nx, ny); g.stroke();
  g.fillStyle = col; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
  g.lineCap = 'butt'; g.lineWidth = 1;
}

function drawMeterBar(c){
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

let graphView = null;   // グラフをクリックした位置から時刻を求めるための表示情報
function drawGraph(now, latest, cursor){
  // now は表示の右端の時刻。latest は最新の時刻(「何秒前」の基準)。cursor は振り返りの位置
  if (latest === undefined) latest = now;
  const {g, w, h} = fitCanvas(el.graph);
  g.clearRect(0, 0, w, h);
  const padL = 34, padR = 8, padT = 20, padB = 8;
  const span = graphMs();
  const Y = v => padT + (50 - v) / 100 * (h - padT - padB);
  const X = t => padL + (1 - (now - t) / span) * (w - padL - padR);
  graphView = {now, span, padL, padR, w};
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
  // 表示範囲より少し前から描く(左端で線が途切れないように)
  let from = 0;
  while (from < graphPts.length && graphPts[from].t < now - span - 200) from++;
  const pts = graphPts.slice(from);
  const mask = S.hideSlide === '1'
    ? computeShowMask(pts.length, k => pts[k].t, k => pts[k].c === null ? NaN : pts[k].m + pts[k].c / 100, 80)
    : null;
  g.save(); g.beginPath(); g.rect(padL, 0, w - padL - padR, h); g.clip();
  drawPitchLines(g, pts.length, k => pts[k].t, k => pts[k].c, k => pts[k].m, X, Y, 80, 0, mask);
  drawNoteLabels(g, pts.length, k => pts[k].t, k => pts[k].c, k => pts[k].m, X, 80, mask, padL, 13);
  if (cursor !== null && cursor !== undefined){
    const cx = X(cursor);
    g.strokeStyle = '#e6e8ec'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, padT - 4); g.lineTo(cx, h - padB); g.stroke();
    g.lineWidth = 1;
    g.fillStyle = '#e6e8ec'; g.font = '11px system-ui'; g.textAlign = cx > w - 80 ? 'right' : 'left';
    g.fillText(`${((latest - cursor) / 1000).toFixed(1)}秒前`, cx + (cx > w - 80 ? -5 : 5), h - padB - 4);
  }
  g.restore();
  drawHover(g, el.graph, padL, padR, padT, padB, w, h, x => {
    const t = now - (1 - (x - padL) / (w - padL - padR)) * span;
    const k = nearestIndex(pts.length, i => pts[i].t, t, i => pts[i].c !== null && (!mask || mask[i]));
    if (k < 0 || Math.abs(X(pts[k].t) - x) > 6) return null;
    return {x:X(pts[k].t), y:Y(Math.max(-50, Math.min(50, pts[k].c))), midi:pts[k].m, c:pts[k].c,
            sub:`${((latest - pts[k].t) / 1000).toFixed(1)}秒前`};
  });
}

/* 線の上に音名を表示する。同じ音が続く区間ごとに、区間の中央値のズレで色を付ける。
   ラベル同士が重なる場合は間引く */
function drawNoteLabels(g, n, getT, getC, getM, X, maxGap, mask, minX, y){
  const segs = [];
  let cur = null;
  for (let k = 0; k < n; k++){
    const c = getC(k);
    if (c === null || c !== c) continue;
    if (mask && !mask[k]){ cur = null; continue; }
    const t = getT(k), m = getM(k);
    if (!cur || m !== cur.m || t - cur.t1 > maxGap){ cur = {m, t0:t, t1:t, cs:[]}; segs.push(cur); }
    cur.t1 = t; cur.cs.push(c);
  }
  g.font = '12px system-ui'; g.textAlign = 'left';
  let lastRight = -Infinity;
  for (const sg of segs){
    const x0 = Math.max(minX + 2, X(sg.t0)), x1 = X(sg.t1);
    if (x1 < minX) continue;
    const med = median(sg.cs);
    const wide = x1 - x0 > 70;
    const text = wide ? `${noteName(sg.m)} ${fmtC(med)}` : noteName(sg.m);
    const tw = g.measureText(text).width;
    if (x0 < lastRight + 6) continue;
    g.fillStyle = Math.abs(med) <= S.thr ? COL_OK : (med > 0 ? COL_SHARP : COL_FLAT);
    g.fillText(text, x0, y);
    lastRight = x0 + tw;
  }
}

function nearestIndex(n, getT, t, ok){
  let lo = 0, hi = n - 1;
  if (n === 0) return -1;
  while (lo < hi){ const mid = (lo + hi) >> 1; if (getT(mid) < t) lo = mid + 1; else hi = mid; }
  let best = -1, bd = Infinity;
  for (let k = Math.max(0, lo - 8); k < Math.min(n, lo + 8); k++){
    if (!ok(k)) continue;
    const d = Math.abs(getT(k) - t);
    if (d < bd){ bd = d; best = k; }
  }
  return best;
}

/* マウスを乗せた位置の縦線と、そこの音程の吹き出しを描く */
const hoverX = new Map();   // canvas -> マウスのx座標(CSSピクセル)
function trackHover(cv){
  cv.addEventListener('mousemove', e => { hoverX.set(cv, e.clientX - cv.getBoundingClientRect().left); });
  cv.addEventListener('mouseleave', () => { hoverX.delete(cv); });
}
function drawHover(g, cv, padL, padR, padT, padB, w, h, find){
  const x = hoverX.get(cv);
  if (x === undefined || x < padL || x > w - padR) return;
  g.strokeStyle = 'rgba(230,232,236,0.35)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(x, padT); g.lineTo(x, h - padB); g.stroke();
  const p = find(x);
  if (!p) return;
  g.fillStyle = '#e6e8ec';
  g.beginPath(); g.arc(p.x, p.y, 3.5, 0, Math.PI * 2); g.fill();
  const main = `${noteName(p.midi)} ${fmtC(p.c)} セント`;
  g.font = '12px system-ui';
  const tw = Math.max(g.measureText(main).width, g.measureText(p.sub || '').width) + 14;
  const bh = p.sub ? 36 : 22;
  let bx = p.x + 10, by = Math.max(padT, Math.min(h - padB - bh, p.y - bh / 2));
  if (bx + tw > w - padR) bx = p.x - 10 - tw;
  g.fillStyle = 'rgba(16,18,22,0.92)'; g.strokeStyle = '#3a404b';
  g.fillRect(bx, by, tw, bh); g.strokeRect(bx, by, tw, bh);
  g.textAlign = 'left';
  g.fillStyle = Math.abs(p.c) <= S.thr ? COL_OK : (p.c > 0 ? COL_SHARP : COL_FLAT);
  g.fillText(main, bx + 7, by + 15);
  if (p.sub){ g.fillStyle = '#8b919c'; g.font = '11px system-ui'; g.fillText(p.sub, bx + 7, by + 30); }
}

/* 音程を線グラフで描く。音が途切れたとき・別の音に変わったとき・間隔が maxGap を超えたときは線を切る。
   色は閾値内=緑、シャープ=赤、フラット=青で、同じ色が続く区間はまとめて1本のパスにする。 */
const COL_OK = '#4cc38a', COL_SHARP = '#e5534b', COL_FLAT = '#4a90e2';
const TRANSIT_MIN_MS = 50;      // これより短く通過した音は隠す
const SLIDE_CENTS_PER_SEC = 800; // これより速く動いている区間は隠す

/* スライド中の点を隠すための表示マスク(1=表示、0=非表示)。getT はms、getMF は小数のMIDI番号(NaN=無音) */
const SLIDE_EDGE_CENTS_PER_SEC = 250; // スライドに隣接してこれより速く動いている点も隠す
const MIN_VISIBLE_MS = 40;            // これより短く残った断片は隠す
const SMOOTH_HALF_MS = 40;            // 速さを測る前に前後この範囲の中央値で揺れを抑える
const SLOPE_BASE_MS = 50;             // 速さはこれ以上離れた点との差で測る
function computeShowMask(n, getT, getMF, maxGapMs){
  const T = new Float64Array(n), MF = new Float64Array(n);
  for (let k = 0; k < n; k++){ T[k] = getT(k); MF[k] = getMF(k); }
  const valid = k => MF[k] === MF[k];
  // 0) フレームごとの揺れを抑えるため、前後の有効な点(同じ音・±SMOOTH_HALF_MS以内)の中央値を使う
  const SM = new Float64Array(n).fill(NaN), win = [];
  for (let k = 0; k < n; k++){
    if (!valid(k)) continue;
    const midi = Math.round(MF[k]);
    win.length = 0;
    for (let j = k; j >= 0 && T[k] - T[j] <= SMOOTH_HALF_MS; j--) if (valid(j) && Math.round(MF[j]) === midi) win.push(MF[j]);
    for (let j = k + 1; j < n && T[j] - T[k] <= SMOOTH_HALF_MS; j++) if (valid(j) && Math.round(MF[j]) === midi) win.push(MF[j]);
    SM[k] = median(win);
  }
  // 1) 速さは SLOPE_BASE_MS 以上離れた点との差で測る(隣のフレームとの差は揺れに敏感すぎるため)
  const slope = new Float64Array(n).fill(NaN);
  let j = 0;
  for (let k = 0; k < n; k++){
    if (!valid(k)) continue;
    while (j < k && T[k] - T[j + 1] >= SLOPE_BASE_MS) j++;
    let b = j;
    while (b >= 0 && !valid(b)) b--;
    if (b < 0 || b === k) continue;
    const dt = T[k] - T[b];
    if (dt < SLOPE_BASE_MS || dt > SLOPE_BASE_MS + maxGapMs) continue;
    slope[k] = Math.abs(SM[k] - SM[b]) * 100 / (dt / 1000);
  }
  // 2) 速く動いている点と、その前後で動き続けている点をスライドとみなす
  const slide = new Uint8Array(n), queue = [];
  for (let k = 0; k < n; k++) if (slope[k] > SLIDE_CENTS_PER_SEC){ slide[k] = 1; queue.push(k); }
  while (queue.length){
    const k = queue.pop();
    for (const step of [-1, 1]){
      let q = k + step;
      while (q >= 0 && q < n && !valid(q)) q += step;      // 検出の抜けは飛ばして隣を見る
      if (q < 0 || q >= n || slide[q] || Math.abs(T[q] - T[k]) > maxGapMs) continue;
      if (slope[q] > SLIDE_EDGE_CENTS_PER_SEC){ slide[q] = 1; queue.push(q); }
    }
  }
  // 平滑化で判定が前後にずれる分(SMOOTH_HALF_MS)だけ、スライド区間を前後に広げる
  const slideEdge = new Uint8Array(n);
  for (let k = 0; k < n; k++){
    if (!slide[k]) continue;
    for (let q = k - 1; q >= 0 && T[k] - T[q] <= SMOOTH_HALF_MS; q--) slideEdge[q] = 1;
    for (let q = k + 1; q < n && T[q] - T[k] <= SMOOTH_HALF_MS; q++) slideEdge[q] = 1;
  }
  for (let k = 0; k < n; k++) if (slideEdge[k]) slide[k] = 1;
  // 3) 同じ音にとどまった時間が短い区間(通過した音)を隠す。短い検出の抜けでは区切らない
  const mask = new Uint8Array(n);
  let s0 = -1, last = -1;
  const close = () => {
    if (s0 >= 0 && T[last] - T[s0] >= TRANSIT_MIN_MS)
      for (let k = s0; k <= last; k++) if (valid(k)) mask[k] = slide[k] ? 0 : 1;
    s0 = -1;
  };
  for (let k = 0; k < n; k++){
    if (!valid(k)) continue;
    if (s0 >= 0 && (Math.round(MF[k]) !== Math.round(MF[s0]) || T[k] - T[last] > maxGapMs)) close();
    if (s0 < 0) s0 = k;
    last = k;
  }
  if (last >= 0) close();
  // 4) 残った断片のうち短すぎるものを隠す(短い抜けはつながっているとみなす)
  for (let k = 0; k < n; ){
    if (!mask[k]){ k++; continue; }
    let e = k, q = k + 1;
    while (q < n){
      if (!valid(q)){ q++; continue; }
      if (!mask[q] || T[q] - T[e] > maxGapMs) break;
      e = q; q++;
    }
    if (T[e] - T[k] < MIN_VISIBLE_MS) for (let i = k; i <= e; i++) mask[i] = 0;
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
    if (c === null || c !== c) continue;                       // 検出の抜けは飛ばす(短ければ前後の線をつなぐ)
    if (mask && !mask[k]){ flush(); prevM = null; continue; }   // スライド中として隠す点では線を切る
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

function updateReadout(realNow, now){
  // now はグラフ用の時計(停止中は進まない)
  while (recent.length && now - recent[0].t > SMOOTH_MS) recent.shift();
  while (graphPts.length && now - graphPts[0].t > graphKeepMs()) graphPts.shift();
  // 最新の点から過去へたどり、同じ音で途切れていない範囲だけを使う(音が変わったらすぐ切り替える)
  const span = [];
  if (recent.length){
    const lastMidi = Math.round(recent[recent.length - 1].mf);
    for (let k = recent.length - 1; k >= 0; k--){
      const p = recent[k];
      if (Math.round(p.mf) !== lastMidi) break;
      if (span.length && span[span.length - 1].t - p.t > 80) break;
      span.push(p);
    }
  }
  const rd = reviewAvailable() ? reviewReading() : null;
  if (rd){
    el.note.textContent = noteName(rd.midi);
    el.note.className = cls(rd.c);
    el.cents.textContent = fmtC(rd.c) + ' セント';
    el.cents.className = cls(rd.c);
    el.freq.textContent = '振り返り中';
    drawMeter(rd.c);
  } else if (reviewAvailable() && rv.cursor !== null){
    el.note.textContent = '—'; el.note.className = ''; el.cents.textContent = '\u00a0'; el.freq.textContent = '振り返り中';
    drawMeter(null);
  } else if (span.length >= 1 && now - span[0].t < SMOOTH_MS){
    const mf = median(span.map(p => p.mf));
    const midi = Math.round(mf), c = (mf - midi) * 100;
    const f = median(span.map(p => p.f));
    el.note.textContent = noteName(midi);
    el.note.className = cls(c);
    el.cents.textContent = fmtC(c) + ' セント';
    el.cents.className = cls(c);
    el.freq.textContent = f.toFixed(S.centsDigits === '0.1' ? 2 : 1) + ' Hz';
    drawMeter(c);
  } else {
    drawMeter(null);
  }
  let viewEnd = now;
  const cursor = reviewAvailable() ? rv.cursor : null;
  if (cursor !== null){
    const sp = graphMs();
    if (cursor < now - sp * 0.9) viewEnd = Math.min(now, cursor + sp * 0.5);
  }
  drawGraph(viewEnd, now, cursor);
  if (recInfo){
    el.recTime.textContent = fmtDur(recTimeAt(realNow) / 1000) + (recInfo.paused ? '(無音のため一時停止中)' : '');
  }
}

function loop(){
  const now = performance.now();
  const fromPlayback = (pb && pb.playing) || now < snippetUntil;
  vSetActive(running || fromPlayback, now);
  if (fromPlayback && pbAn) processPlayback(now);
  else if (running && analyser){ processFrame(now); clockMark(vNow(now)); }
  rvUpdate();
  updateReviewUI();
  recAutoPause(now, lastDb, running && !fromPlayback && now >= muteUntil);
  el.mode.textContent = fromPlayback ? '録音を解析中' : (running ? '入力を解析中' : '');
  if (pb){ pbUpdateUI(); highlightRows(); drawRecCurve(); }
  updateReadout(now, vNow(now));
  requestAnimationFrame(loop);
}
