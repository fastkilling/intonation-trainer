/* segmenter.js: 音の区切り・着地・補正・エラー音の判定・ログ記録
   提供: cur, recent, graphPts, newNote, checkBeep, finalize, processFrame
   依存: config.js, pitch.js, sound.js, recorder.js, task.js, storage.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 音の区切りとログ ---------- */
let cur = null, cand = null, invalidSince = null, prevDb = -120, lastDb = -120;
const recent = [];   // 表示用 {t, mf, f}
const graphPts = []; // グラフ用 {t, c} / c=null は途切れ

function newNote(midi, t0){
  return {midi, t0, wall: Date.now() - (performance.now() - t0), samples:[], st:[], early:[], et:[],
          fix:null, lastValid:t0, beeped:false, lastBeep:0, diffMidi:null, diffSince:0};
}

function checkBeep(n, now){
  if (!S.beepOn || n.samples.length < 4) return;
  const med = median(n.samples.slice(-6));
  if (Math.abs(med) <= S.thr) return;
  if (S.beepMode === 'once'){
    if (!n.beeped){ n.beeped = true; beep(med); }
  } else if (now - n.lastBeep > 400){
    n.lastBeep = now; beep(med);
  }
}

function finalize(n){
  // 安定した部分が十分にある音はその中央値、短い音(スタッカートなど)は弾き始め40ms以降の中央値で記録する
  let vals = n.samples, isShort = false;
  if (n.samples.length < MIN_SAMPLES || n.st[n.st.length - 1] - n.st[0] < MIN_STABLE_MS){
    if (n.early.length < SHORT_MIN_SAMPLES || n.et[n.et.length - 1] - n.et[0] < SHORT_MIN_MS) return;
    vals = n.early; isShort = true;
  }
  const med = median(vals);
  let maxAbs = 0, maxSigned = 0;
  for (const s of vals) if (Math.abs(s) > maxAbs){ maxAbs = Math.abs(s); maxSigned = s; }
  // 着地: 弾き始めから40〜120msの中央値(その時間帯に値がなければ最初の値)
  const landWin = n.early.filter((_, k) => n.et[k] - n.t0 <= LAND_TO);
  const land = landWin.length ? median(landWin) : (n.early.length ? n.early[0] : null);
  const entry = {ts:n.wall, note:noteName(n.midi), midi:n.midi, cents:r1(med), max:r1(maxSigned),
                 land: land === null ? null : r1(land), fix: n.fix === null ? null : Math.round(n.fix),
                 dur:Math.round(n.lastValid - n.t0)};
  if (isShort) entry.short = 1;
  if (recInfo && n.t0 >= recInfo.startPerf){
    entry.rec = recInfo.id;
    entry.off = Math.round(recTimeAt(n.t0)) / 1000;
  }
  taskJudge(entry);
  LOG.push(entry);
  storeNote(entry);
  if (LOG.length > 20000) LOG = LOG.slice(-20000);
  renderTables();
  if (recInfo) renderRecs();
}

function processFrame(now){
  if (now < muteUntil || inMetroClick(now)){ cand = null; return; }
  const r = detect(analyser);
  lastDb = r.db;
  // 録音中は音程カーブも残す(解析窓の中央の時刻に合わせる)
  if (recInfo && !recInfo.paused){
    const cm = recInfo.curveM;
    if (r.valid || (cm.length && !isNaN(cm[cm.length - 1]))){
      recInfo.curveT.push(Math.max(0, recTimeAt(now) - (r.win === SHORT_N ? WIN_CENTER_MS / 2 : WIN_CENTER_MS)) / 1000);
      cm.push(r.valid ? midiFloat(r.freq) : NaN);
    }
  }
  if (r.valid){
    invalidSince = null;
    const mf = midiFloat(r.freq), midi = Math.round(mf);
    const vt = vNow(now);
    recent.push({t:vt, mf, f:r.freq});
    graphPts.push({t:vt, c:(mf - midi) * 100, m:midi});
    const onset = r.db - prevDb > ONSET_DB;
    if (cur){
      if (onset && now - cur.t0 > 150){
        finalize(cur); cur = null; cand = {midi, since:now};
      } else if (midi !== cur.midi){
        if (cur.diffMidi !== midi){ cur.diffMidi = midi; cur.diffSince = now; }
        else if (now - cur.diffSince >= CHANGE_MS){
          const t0 = cur.diffSince; finalize(cur); cur = newNote(midi, t0);
        }
      } else {
        cur.diffMidi = null; cur.lastValid = now;
        const c = (mf - cur.midi) * 100, age = now - cur.t0;
        if (age >= LAND_FROM){
          cur.early.push(c); cur.et.push(now);
          // 補正: 直近3フレームの中央値が初めて閾値内に入った時間
          if (cur.fix === null && cur.early.length >= 3 && Math.abs(median(cur.early.slice(-3))) <= S.thr) cur.fix = age;
        }
        if (age >= SETTLE_MS){
          cur.samples.push(c); cur.st.push(now);
          checkBeep(cur, now);
        }
      }
    }
    if (!cur){
      if (!cand || cand.midi !== midi) cand = {midi, since:now};
      else if (now - cand.since >= START_MS){ cur = newNote(midi, cand.since); cand = null; }
    }
  } else {
    cand = null;
    if (invalidSince === null){ invalidSince = now; graphPts.push({t:vNow(now), c:null}); }
    if (cur && now - invalidSince >= END_MS){ finalize(cur); cur = null; }
  }
  prevDb = r.db;
}
