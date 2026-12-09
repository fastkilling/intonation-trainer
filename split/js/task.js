/* task.js: 課題モード(スケール・音列・判定)
   提供: task, showTaskType, buildTask, startTask, endTask, taskSummary, renderTask, taskJudge
   依存: config.js, elements.js, pitch.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 課題モード ---------- */
let task = null; // {seq:[midi], i, root, results:[], wrong, label}

function showTaskType(){
  const isSeq = el.taskType.value === 'seq';
  el.scaleOpts.style.display = isSeq ? 'none' : '';
  el.taskSeq.hidden = !isSeq;
}

function buildTask(){
  const root = 12 * (parseInt(S.taskRootOct, 10) + 1) + parseInt(S.taskRoot, 10);
  if (S.taskType === 'seq'){
    const toks = S.taskSeq.split(/[\s,、]+/).filter(Boolean);
    const seq = [], bad = [];
    for (const t of toks){ const m = parseNote(t); if (m === null) bad.push(t); else seq.push(m); }
    if (bad.length) return {error:`読み取れない音があります: ${bad.slice(0, 5).join(' ')}`};
    if (!seq.length) return {error:'音列を入力してください(例: G2 C3 E3)'};
    return {seq, root, label:`音列(${seq.length}音)・ルート${noteName(root)}`};
  }
  const lo = Math.min(+S.taskLo, +S.taskHi), hi = Math.max(+S.taskLo, +S.taskHi);
  const set = SCALES[S.taskScale];
  const notes = [];
  for (let m = lo; m <= hi; m++) if (set.includes((((m - root) % 12) + 12) % 12)) notes.push(m);
  if (!notes.length) return {error:'音域の中にスケールの音がありません'};
  let seq;
  if (S.taskOrder === 'up') seq = notes.slice();
  else if (S.taskOrder === 'down') seq = notes.slice().reverse();
  else if (S.taskOrder === 'updown') seq = notes.concat(notes.slice(0, -1).reverse());
  else {
    seq = [];
    for (let k = 0; k < 16; k++){
      let m;
      do { m = notes[Math.floor(Math.random() * notes.length)]; } while (notes.length > 1 && m === seq[seq.length - 1]);
      seq.push(m);
    }
  }
  const scaleLabel = el.taskScale.options[el.taskScale.selectedIndex].text;
  return {seq, root, label:`${NOTE_NAMES[((root % 12) + 12) % 12]} ${scaleLabel}・${noteName(lo)}〜${noteName(hi)}`};
}

function startTask(){
  S.taskSeq = el.taskSeq.value; saveSettings();
  const t = buildTask();
  if (t.error){ el.taskResult.textContent = t.error; return; }
  task = {seq:t.seq, i:0, root:t.root, results:[], wrong:0, label:t.label, id:Date.now()};
  el.taskBtn.textContent = '課題を終了';
  el.taskView.hidden = false;
  el.taskResult.textContent = '';
  renderTask();
}
function endTask(done){
  if (!task) return;
  const t = task;
  task = null;
  el.taskBtn.textContent = '課題を開始';
  el.taskView.hidden = true;
  el.taskResult.innerHTML = taskSummary(t, done);
}
function taskSummary(t, done){
  const res = t.results;
  if (!res.length) return done ? '' : '課題を終了しました。';
  const ok = res.filter(e => Math.abs(e.cents) <= S.thr).length;
  const mean = res.reduce((a, e) => a + e.cents, 0) / res.length;
  const lands = res.filter(e => e.land !== null && e.land !== undefined);
  const landMean = lands.length ? lands.reduce((a, e) => a + e.land, 0) / lands.length : null;
  const fixes = res.filter(e => e.fix !== null && e.fix !== undefined);
  const fixMean = fixes.length ? fixes.reduce((a, e) => a + e.fix, 0) / fixes.length : null;
  return `<strong>${done ? '完了' : '終了'}:${escapeHtml(t.label)}</strong><br>` +
    `${res.length}音中 <span class="ok">${ok}音が閾値内</span>(${Math.round(ok / res.length * 100)}%)・` +
    `平均 <span class="${cls(mean)}">${fmtC(mean)}</span>・` +
    `着地平均 ${landMean === null ? '—' : `<span class="${cls(landMean)}">${fmtC(landMean)}</span>`}・` +
    `補正平均 ${fixMean === null ? '—' : Math.round(fixMean) + 'ms'}・違う音 ${t.wrong}回`;
}
function renderTask(){
  if (!task) return;
  const target = task.seq[task.i];
  el.taskTarget.textContent = noteName(target);
  el.taskDeg.textContent = degName(target, task.root) + ' 度';
  el.taskNext.textContent = task.seq.slice(task.i + 1, task.i + 6).map(noteName).join('  ');
  const res = task.results;
  const ok = res.filter(e => Math.abs(e.cents) <= S.thr).length;
  const last = res[res.length - 1];
  el.taskInfo.innerHTML = `${escapeHtml(task.label)}<br>${task.i + 1} / ${task.seq.length}・閾値内 ${ok}/${res.length}・違う音 ${task.wrong}` +
    (last ? `<br>直前: ${last.note} <span class="${cls(last.cents)}">${fmtC(last.cents)}</span>` : '');
}
function taskJudge(entry){
  if (!task) return;
  const target = task.seq[task.i];
  entry.task = task.id;
  entry.target = noteName(target);
  entry.deg = degName(entry.midi, task.root);
  if (entry.midi === target){
    entry.hit = true;
    task.results.push(entry);
    task.i++;
    if (task.i >= task.seq.length){ endTask(true); return; }
  } else {
    entry.hit = false;
    task.wrong++;
  }
  renderTask();
}

el.taskBtn.addEventListener('click', () => { task ? endTask(false) : startTask(); });
