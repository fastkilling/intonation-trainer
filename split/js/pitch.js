/* pitch.js: FFT・音程検出(MPM)・音名の計算
   提供: fftN, fftPrepare, fft, allocBuffers, detect, detectAdaptive, detectCore, midiFloat, midiToFreq, noteName, degName, parseNote, median, fmtC, cls, r1
   依存: config.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- FFT(基数2) ---------- */
// ビット反転の並びと回転因子は最初に一度だけ計算しておく
let fftN = 0, fftRev = null, fftCos = null, fftSin = null;
function fftPrepare(n){
  if (fftN === n) return;
  fftN = n;
  fftRev = new Uint32Array(n);
  for (let a = 0, j = 0; a < n; a++){
    fftRev[a] = j;
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  fftCos = new Float64Array(n / 2); fftSin = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k++){ fftCos[k] = Math.cos(-2 * Math.PI * k / n); fftSin[k] = Math.sin(-2 * Math.PI * k / n); }
}
function fft(r, i){
  const n = r.length;
  fftPrepare(n);
  for (let a = 0; a < n; a++){
    const j = fftRev[a];
    if (a < j){ let t = r[a]; r[a] = r[j]; r[j] = t; t = i[a]; i[a] = i[j]; i[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1){
    const half = len >> 1, step = n / len;
    for (let s = 0; s < n; s += len){
      for (let k = 0; k < half; k++){
        const cr = fftCos[k * step], ci = fftSin[k * step];
        const a = s + k, b = a + half;
        const xr2 = r[b] * cr - i[b] * ci, xi2 = r[b] * ci + i[b] * cr;
        r[b] = r[a] - xr2; i[b] = i[a] - xi2;
        r[a] += xr2; i[a] += xi2;
      }
    }
  }
}

/* ---------- 音程検出(MPM / NSDF) ---------- */
function allocBuffers(){
  sr = ctx.sampleRate; N = 4096; M = 2 * N;
  if (xbuf && xbuf.length === N) return;
  xbuf = new Float32Array(N); xr = new Float64Array(N);
  re = new Float64Array(M); im = new Float64Array(M);
  prefix = new Float64Array(N + 1); nsdf = new Float64Array(N);
}

function detect(an){
  an.getFloatTimeDomainData(xbuf);
  return detectAdaptive();
}

/* 高めの音は短い窓(約43ms)で解析して反応を速くする。短い窓で SHORT_MIN_F 以上の音が
   取れなかったとき(低い音・弾き始め)は、通常の窓(約85ms)で解析し直す */
function detectAdaptive(){
  const r = detectCore(SHORT_N);
  if (r.valid && r.freq >= SHORT_MIN_F){ r.win = SHORT_N; return r; }
  const r2 = detectCore(N);
  r2.win = N;
  return r2;
}

// xbuf の末尾 L サンプル(既定は全体 N)から基本周波数を求める
function detectCore(L){
  L = L || N;
  const off = N - L;
  let mean = 0;
  for (let k = 0; k < L; k++) mean += xbuf[off + k];
  mean /= L;
  let sumSq = 0;
  for (let k = 0; k < L; k++){ const v = xbuf[off + k] - mean; xr[k] = v; sumSq += v * v; }
  const db = 20 * Math.log10(Math.sqrt(sumSq / L) + 1e-12);
  if (db < S.volDb) return {db, valid:false};

  // 自己相関を FFT で計算(M は 2N なので、L ≤ N なら折り返しは起きない)
  re.fill(0); im.fill(0);
  for (let k = 0; k < L; k++) re[k] = xr[k];
  fft(re, im);
  for (let k = 0; k < M; k++){ re[k] = re[k] * re[k] + im[k] * im[k]; im[k] = 0; }
  fft(re, im); // 実偶関数なので順変換で逆変換の代わりになる(M倍)

  prefix[0] = 0;
  for (let k = 0; k < L; k++) prefix[k + 1] = prefix[k] + xr[k] * xr[k];
  const maxLag = Math.min(Math.floor(sr / MIN_F), L - 2);
  const minLag = Math.max(2, Math.floor(sr / MAX_F));
  for (let t = 0; t <= maxLag + 1; t++){
    const m = prefix[L - t] + prefix[L] - prefix[t];
    nsdf[t] = m > 0 ? 2 * (re[t] / M) / m : 0;
  }

  // 正の区間ごとの最大値(キーマキシマ)を集める
  const peaks = [];
  let t = 1;
  while (t <= maxLag && nsdf[t] > 0) t++;
  let inPos = false, best = -1, bestVal = -Infinity;
  for (; t <= maxLag; t++){
    const v = nsdf[t];
    if (v > 0){
      if (!inPos){ inPos = true; best = t; bestVal = v; }
      else if (v > bestVal){ best = t; bestVal = v; }
    } else if (inPos){
      inPos = false; if (best >= minLag) peaks.push(best);
    }
  }
  if (inPos && best >= minLag) peaks.push(best);
  if (!peaks.length) return {db, valid:false};

  let maxV = 0;
  for (const p of peaks) if (nsdf[p] > maxV) maxV = nsdf[p];
  const thrV = PEAK_K * maxV;
  let pick = peaks[0];
  for (const p of peaks){ if (nsdf[p] >= thrV){ pick = p; break; } }

  // 放物線補間
  const a = nsdf[pick - 1], b = nsdf[pick], c = nsdf[pick + 1];
  const den = a - 2 * b + c;
  let shift = 0;
  if (Math.abs(den) > 1e-12) shift = 0.5 * (a - c) / den;
  if (shift > 1 || shift < -1) shift = 0;
  const tau = pick + shift;
  const clarity = b - 0.25 * (a - c) * shift;
  const freq = sr / tau;
  const valid = clarity >= S.clarity && freq >= MIN_F && freq <= MAX_F;
  return {db, valid, freq, clarity};
}

/* ---------- 音名 ---------- */
function midiFloat(f){ return 69 + 12 * Math.log2(f / S.a4); }
function midiToFreq(m){ return S.a4 * Math.pow(2, (m - 69) / 12); }
function noteName(midi){ return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1); }
function degName(midi, root){ return DEG_NAMES[(((midi - root) % 12) + 12) % 12]; }
function parseNote(tok){
  const m = tok.trim().match(/^([A-Ga-g])([#♯b♭]?)(-?\d)$/);
  if (!m) return null;
  const base = {C:0, D:2, E:4, F:5, G:7, A:9, B:11}[m[1].toUpperCase()];
  const acc = (m[2] === '#' || m[2] === '♯') ? 1 : (m[2] === 'b' || m[2] === '♭') ? -1 : 0;
  return 12 * (parseInt(m[3], 10) + 1) + base + acc;
}
function median(arr){
  if (!arr.length) return 0;
  const s = arr.slice().sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
// 表示の細かさ(1セント単位 / 0.1セント単位)に合わせて丸めてから符号を付ける
function fmtC(c){
  const d = S.centsDigits === '0.1' ? 1 : 0;
  const v = Number(c.toFixed(d));
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
}
function cls(c){ return Math.abs(c) <= S.thr ? 'ok' : (c > 0 ? 'sharp' : 'flat'); }
const r1 = v => Math.round(v * 10) / 10;
