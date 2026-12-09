/* tables.js: 集計表・ログの表・CSV出力
   提供: SCOPE_LABEL, currentMaps, statRow, summarize, fixText, renderTables, download, stamp, isoLocal, csvVal, sumHead, sumCells, applyMeterStyle, spaceTarget, typingTarget
   依存: config.js, elements.js, storage.js, sound.js, recorder.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 表 ---------- */
const SCOPE_LABEL = {session:'このセッション', '30d':'直近30日', all:'全期間'};

function currentMaps(){
  const by = S.groupBy === 'deg' ? 'deg' : 'note';
  const list = [sessionStats[by]];
  if (S.scope !== 'session'){
    if (!baseOther) return null;
    list.push(baseOther[by]);
    if (S.scope === 'all') list.push(totalsMaps[by]);
  }
  const out = new Map();
  for (const m of list) for (const [k, s] of m){ if (!out.has(k)) out.set(k, newStat(k)); mergeStat(out.get(k), s); }
  return out;
}

function statRow(s){
  const sk = splitKey(s.key)[1];
  const byDeg = sk[0] === 'd', id = sk.slice(2);
  const mean = s.sum / s.n;
  const sd = Math.sqrt(Math.max(0, s.sumSq / s.n - mean * mean));
  let overN = 0;
  for (let i = 0; i <= 50; i++) if (i > S.thr) overN += s.hist[i];
  const midi = byDeg ? null : Number(id);
  return {key:id, label: byDeg ? id + ' 度' : noteName(midi), order: byDeg ? DEG_NAMES.indexOf(id) : midi,
          n:s.n, mean, sd, over:overN / s.n,
          land: s.landN ? s.landSum / s.landN : null, fix: s.fixN ? s.fixSum / s.fixN : null,
          unreached: s.fixKnown ? (s.fixKnown - s.fixN) / s.fixKnown : 0, refMidi:midi};
}

function summarize(maps){
  maps = maps || currentMaps();
  if (!maps) return null;
  const rows = [...maps.values()].filter(s => s.n).map(statRow);
  const cmp = {pitch:(a, b) => a.order - b.order, over:(a, b) => b.over - a.over,
               mean:(a, b) => Math.abs(b.mean) - Math.abs(a.mean), count:(a, b) => b.n - a.n}[S.sortBy];
  return rows.sort(cmp);
}

function fixText(fix, unreached){
  const base = fix === null ? '—' : Math.round(fix) + 'ms';
  return unreached > 0 ? `${base}<span class="dim">(未達${Math.round(unreached * 100)}%)</span>` : base;
}

function renderTables(){
  const byDeg = S.groupBy === 'deg';
  el.sumTitle.textContent = `${byDeg ? '度数ごとの集計(課題モードで狙った音)' : '実音ごとの集計'}・${SCOPE_LABEL[S.scope]}`;
  el.sumKey.textContent = byDeg ? '度数' : '実音';
  const rows = summarize();
  if (!rows){
    el.sumBody.innerHTML = '<tr><td colspan="8" class="dim">保存された記録を読み込んでいます…</td></tr>';
  } else {
    el.sumBody.innerHTML = rows.map(r =>
      `<tr><td>${r.label}</td><td>${r.n}</td><td class="${cls(r.mean)}">${fmtC(r.mean)}</td>` +
      `<td>${r.sd.toFixed(S.centsDigits === '0.1' ? 1 : 0)}</td>` +
      `<td class="${r.land === null ? '' : cls(r.land)}">${r.land === null ? '—' : fmtC(r.land)}</td>` +
      `<td>${fixText(r.fix, r.unreached)}</td>` +
      `<td>${Math.round(r.over * 100)}%</td>` +
      `<td>${r.refMidi === null ? '' : `<button class="mini" data-ref="${r.refMidi}">♪</button>`}</td></tr>`).join('') ||
      `<tr><td colspan="8" class="dim">${byDeg ? '課題モードの記録はまだありません' : '記録はまだありません'}</td></tr>`;
  }

  const start = Math.max(0, LOG.length - 300);
  let html = '';
  for (let i = LOG.length - 1; i >= start; i--){
    const e = LOG[i];
    const time = new Date(e.ts).toLocaleTimeString('ja-JP', {hour12:false});
    const hasRec = e.rec !== undefined && RECS.has(e.rec);
    const dis = hasRec ? '' : ' disabled';
    const dat = hasRec ? ` data-rec="${e.rec}" data-off="${e.off}" data-dur="${e.dur}"` : '';
    const rowCls = e.hit === false ? ' class="wrong"' : '';
    const deg = e.deg ? (e.hit === false ? `${e.deg}<span class="dim">(目標${e.target})</span>` : e.deg) : '';
    const land = e.land === null || e.land === undefined ? '—' : `<span class="${cls(e.land)}">${fmtC(e.land)}</span>`;
    const fix = e.fix === undefined ? '—' : (e.fix === null ? '<span class="dim">未達</span>' : e.fix + 'ms');
    const shortMark = e.short ? '<span class="dim">(短)</span>' : '';
    html += `<tr${dat}${rowCls}><td>${time}</td><td>${e.note}${shortMark}</td><td>${deg}</td>` +
            `<td class="${cls(e.cents)}">${fmtC(e.cents)}</td><td>${land}</td><td>${fix}</td>` +
            `<td><span class="btns">` +
            `<button class="mini" data-act="rec" data-i="${i}"${dis}>録音</button>` +
            `<button class="mini" data-act="ref" data-i="${i}">正解</button>` +
            `<button class="mini" data-act="cmp" data-i="${i}"${dis}>比較</button>` +
            `</span></td></tr>`;
  }
  el.logBody.innerHTML = html;
  el.logCount.textContent = `このセッション: ${sessionNotes}音` +
    (db ? `・保存中(直近30日): ${storedCount30 + sessionNotes}音` : '・保存なし');
}

el.logBody.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  const entry = LOG[Number(b.dataset.i)];
  if (!entry) return;
  ensureCtx();
  if (b.dataset.act === 'ref'){ stopPlayback(); playRef(entry.midi); }
  else playSnippet(entry, b.dataset.act === 'cmp');
});
el.sumBody.addEventListener('click', e => {
  const b = e.target.closest('button[data-ref]');
  if (!b) return;
  ensureCtx(); stopPlayback(); playRef(Number(b.dataset.ref));
});

/* ---------- CSV ---------- */
function download(name, text){
  const blob = new Blob(['﻿' + text], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function stamp(){
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
function isoLocal(ts){
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
const csvVal = v => (v === null || v === undefined) ? '' : v;
function sumHead(){ return `回数,平均(セント),ばらつき(セント),着地平均(セント),補正平均(ms),補正未達率,閾値超え率(閾値±${S.thr})`; }
function sumCells(r){
  return [r.n, r.mean.toFixed(1), r.sd.toFixed(1), r.land === null ? '' : r.land.toFixed(1),
          r.fix === null ? '' : Math.round(r.fix), Math.round(r.unreached * 100) + '%', Math.round(r.over * 100) + '%'];
}

$('csvLog').addEventListener('click', async () => {
  const list = S.scope === 'session' ? LOG.filter(e => e.session === SESSION_ID) : await getStoredNotes();
  const lines = ['セッション開始,日時,実音,MIDI,ズレ(セント),着地(セント),補正(ms),最大ズレ(セント),長さ(ms),閾値超え(現在の閾値),' +
                 '課題ID,目標,度数,目標どおり,録音ファイル,録音内の位置(秒)'];
  for (const e of list){
    const rf = e.rec !== undefined ? `fretless_rec_${e.rec}` : '';
    const off = e.off !== undefined ? e.off.toFixed(3) : '';
    const hit = e.hit === undefined ? '' : (e.hit ? 1 : 0);
    lines.push([e.session ? isoLocal(e.session) : '', isoLocal(e.ts), e.note, e.midi, e.cents, csvVal(e.land),
                e.fix === undefined ? '' : (e.fix === null ? '未達' : e.fix),
                e.max, e.dur, Math.abs(e.cents) > S.thr ? 1 : 0,
                csvVal(e.task), csvVal(e.target), csvVal(e.deg), hit, rf, off].join(','));
  }
  download(`fretless_log_${S.scope === 'session' ? 'session' : '30days'}_${stamp()}.csv`, lines.join('\n'));
});

$('csvSum').addEventListener('click', () => {
  const rows = summarize();
  if (!rows) return;
  const byDeg = S.groupBy === 'deg';
  const lines = [`${byDeg ? '度数' : '実音'},${sumHead()}`];
  for (const r of rows) lines.push([r.label, ...sumCells(r)].join(','));
  download(`fretless_summary_${S.scope}_${byDeg ? 'degree' : 'note'}_${stamp()}.csv`, lines.join('\n'));
});

// 年・月・セッションごとの集計を1つのCSVにまとめる
$('csvSessions').addEventListener('click', async () => {
  const notes = await getStoredNotes();
  const bySession = new Map();
  for (const e of notes){
    const sid = e.session || 0;
    if (!bySession.has(sid)) bySession.set(sid, emptyMaps());
    addToMaps(bySession.get(sid), e);
  }
  const lines = [`区分,期間,単位,実音・度数,${sumHead()}`];
  const pushMaps = (kind, label, maps) => {
    for (const [unit, m] of [['実音', maps.note], ['度数', maps.deg]]){
      const rows = [...m.values()].filter(x => x.n).map(statRow).sort((a, b) => a.order - b.order);
      for (const r of rows) lines.push([kind, label, unit, r.label, ...sumCells(r)].join(','));
    }
  };
  const pers = [...periodMaps.keys()];
  for (const p of pers.filter(p => p[0] === 'Y').sort()) pushMaps('年', periodLabel(p), periodMaps.get(p));
  for (const p of pers.filter(p => p[0] === 'M').sort()) pushMaps('月', periodLabel(p), periodMaps.get(p));
  for (const p of pers.filter(p => p[0] === 'U')) pushMaps('不明', periodLabel(p), periodMaps.get(p));
  for (const sid of [...bySession.keys()].sort((a, b) => a - b)) pushMaps('セッション', sid ? isoLocal(sid) : '不明', bySession.get(sid));
  download(`fretless_periods_${stamp()}.csv`, lines.join('\n'));
});

$('clearLog').addEventListener('click', async () => {
  if (!confirm('保存されているすべての記録(直近30日の音・月ごと・年ごとの集計)を消去しますか?(録音は消えません)')) return;
  if (db){
    const t = db.transaction(['notes','sessions','totals'], 'readwrite');
    for (const s of ['notes','sessions','totals']) t.objectStore(s).clear();
    await idbDone(t);
  }
  LOG = []; sessionNotes = 0; storedCount30 = 0;
  sessionStats.note.clear(); sessionStats.deg.clear();
  baseOther = emptyMaps(); totalsMaps = emptyMaps(); periodMaps = new Map();
  renderTables(); renderRecs();
});

function applyMeterStyle(){ $('top').className = S.meterStyle === 'bar' ? '' : 'fan'; }

/* ---------- キー操作 ---------- */
// Space で開始・停止。文字や数値の入力中、選択欄を操作中は無視する
function spaceTarget(e){
  const t = e.target;
  if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey) return false;
  if (t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' ||
            (t.tagName === 'INPUT' && !['button','checkbox','radio','range','file'].includes(t.type)))) return false;
  return true;
}
function typingTarget(e){
  const t = e.target;
  return !!(t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' ||
            (t.tagName === 'INPUT' && !['button','checkbox','radio','range','file'].includes(t.type))));
}
document.addEventListener('keydown', e => {
  if (spaceTarget(e)){
    e.preventDefault();                  // ページのスクロールやボタンの押下を防ぐ
    if (e.repeat) return;
    if (running) stop(); else { rvStop(); start(); }
    return;
  }
  // 振り返りの操作(停止中のみ)
  if (typingTarget(e) || e.ctrlKey || e.altKey || e.metaKey || !reviewAvailable()) return;
  if (e.code === 'Enter' || e.code === 'NumpadEnter'){ e.preventDefault(); if (!e.repeat) rvToggle(); }
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight'){
    e.preventDefault();
    const step = (e.shiftKey ? 200 : 1000) * (e.code === 'ArrowLeft' ? -1 : 1);
    const [, b] = reviewRange();
    rvSetCursor((rv.cursor === null ? b : rv.cursor) + step);
  }
});
el.graph.addEventListener('mousedown', e => {
  if (!reviewAvailable() || !graphView) return;
  const x = e.clientX - el.graph.getBoundingClientRect().left;
  const {now, span, padL, padR, w} = graphView;
  if (x < padL || x > w - padR) return;
  rvSetCursor(now - (1 - (x - padL) / (w - padL - padR)) * span);
});
document.addEventListener('keyup', e => { if (spaceTarget(e)) e.preventDefault(); });

/* ---------- 設定の初期化 ---------- */
$('resetSettings').addEventListener('click', () => {
  if (!confirm('入力デバイスとチャンネル以外の設定を初期値に戻しますか?')) return;
  const keep = {deviceId:S.deviceId, channel:S.channel};
  Object.assign(S, DEFAULTS, keep);
  saveSettings();
  // ページを読み込み直さずに画面の値だけを戻す(セッションや録音はそのまま)
  const ids = ['a4','thr','beepMode','volDb','clarity','sortBy','groupBy','refOct','refVol','droneNote','droneOct',
               'recKbps','recAuto','taskType','taskRoot','taskRootOct','taskScale','taskLo','taskHi','taskOrder','taskSeq',
               'hideSlide','centsDigits','scope','rcZoom','graphSec','meterStyle',
               'bpm','metroBeats','metroVol','metroLink','metroMute'];
  for (const id of ids){ const c = $(id); if (c && !c.disabled) c.value = S[id]; }
  $('beepOn').value = S.beepOn ? '1' : '0';
  showTaskType(); updateDrone(); renderTables(); renderTask(); applyMeterStyle();
});
