/* elements.js: 画面の要素の取得と設定欄の結び付け
   提供: el, bindSettings
   依存: config.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 要素 ---------- */
const $ = id => document.getElementById(id);
const el = {
  start:$('startBtn'), status:$('status'), note:$('note'), cents:$('cents'), freq:$('freq'), mode:$('mode'),
  meter:$('meter'), graph:$('graph'), device:$('device'), channel:$('channel'),
  a4:$('a4'), thr:$('thr'), beepOn:$('beepOn'), beepMode:$('beepMode'), volDb:$('volDb'), clarity:$('clarity'),
  sortBy:$('sortBy'), groupBy:$('groupBy'), sumTitle:$('sumTitle'), sumKey:$('sumKey'),
  sumBody:document.querySelector('#sumTable tbody'), logBody:document.querySelector('#logTable tbody'),
  logCount:$('logCount'), recBtn:$('recBtn'), recTime:$('recTime'), recList:$('recList'), recLoad:$('recLoad'),
  recKbps:$('recKbps'), recAuto:$('recAuto'),
  refOct:$('refOct'), refVol:$('refVol'), droneNote:$('droneNote'), droneOct:$('droneOct'), droneBtn:$('droneBtn'),
  taskType:$('taskType'), taskRoot:$('taskRoot'), taskRootOct:$('taskRootOct'), taskScale:$('taskScale'),
  taskLo:$('taskLo'), taskHi:$('taskHi'), taskOrder:$('taskOrder'), taskSeq:$('taskSeq'), taskBtn:$('taskBtn'),
  scaleOpts:$('scaleOpts'), taskView:$('taskView'), taskTarget:$('taskTarget'), taskDeg:$('taskDeg'),
  taskNext:$('taskNext'), taskInfo:$('taskInfo'), taskResult:$('taskResult')
};

function bindSettings(){
  const noteOpts = NOTE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  const octOpts = [0,1,2,3,4].map(o => `<option value="${o}">${o}</option>`).join('');
  el.droneNote.innerHTML = noteOpts; el.droneOct.innerHTML = octOpts;
  el.taskRoot.innerHTML = noteOpts; el.taskRootOct.innerHTML = octOpts;
  let rangeOpts = '';
  for (let m = 23; m <= 79; m++) rangeOpts += `<option value="${m}">${noteName(m)}</option>`;
  el.taskLo.innerHTML = rangeOpts; el.taskHi.innerHTML = rangeOpts;

  el.a4.value = S.a4; el.thr.value = S.thr; el.beepOn.value = S.beepOn ? '1':'0';
  el.beepMode.value = S.beepMode; el.volDb.value = S.volDb; el.clarity.value = S.clarity;
  el.channel.value = S.channel; el.sortBy.value = S.sortBy; el.groupBy.value = S.groupBy;
  el.refOct.value = S.refOct; el.refVol.value = S.refVol;
  el.droneNote.value = S.droneNote; el.droneOct.value = S.droneOct;
  el.recKbps.value = S.recKbps; el.recAuto.value = S.recAuto;
  $('meterStyle').value = S.meterStyle; applyMeterStyle();
  $('meterStyle').addEventListener('change', () => { S.meterStyle = $('meterStyle').value; saveSettings(); applyMeterStyle(); });
  for (const id of ['ringSec','metroBeats','metroVol','metroLink','metroMute']){
    $(id).value = S[id];
    $(id).addEventListener('change', () => { S[id] = $(id).value; saveSettings(); if (id === 'ringSec' && ctx && !running){ ringAlloc(); } });
  }
  $('bpm').value = S.bpm;
  $('bpm').addEventListener('change', () => {
    const v = parseFloat($('bpm').value);
    S.bpm = Math.min(300, Math.max(30, isNaN(v) ? 60 : Math.round(v)));
    $('bpm').value = S.bpm; saveSettings();
  });
  $('metroBtn').addEventListener('click', () => { metro.on ? metroStop() : metroStart(); });
  $('saveRecent').addEventListener('click', saveRecentWav);
  $('graphSec').value = S.graphSec;
  $('graphSec').addEventListener('change', () => { S.graphSec = $('graphSec').value; saveSettings(); });
  $('scope').value = S.scope;
  $('scope').addEventListener('change', () => { S.scope = $('scope').value; saveSettings(); renderTables(); });
  $('centsDigits').value = S.centsDigits;
  $('centsDigits').addEventListener('change', () => { S.centsDigits = $('centsDigits').value; saveSettings(); renderTables(); renderTask(); });
  $('hideSlide').value = S.hideSlide;
  $('hideSlide').addEventListener('change', () => { S.hideSlide = $('hideSlide').value; saveSettings(); });
  el.taskType.value = S.taskType; el.taskRoot.value = S.taskRoot; el.taskRootOct.value = S.taskRootOct;
  el.taskScale.value = S.taskScale; el.taskLo.value = S.taskLo; el.taskHi.value = S.taskHi;
  el.taskOrder.value = S.taskOrder; el.taskSeq.value = S.taskSeq;
  showTaskType();

  const num = (input, key, min, max) => input.addEventListener('change', () => {
    let v = parseFloat(input.value);
    if (isNaN(v)) v = DEFAULTS[key];
    v = Math.min(max, Math.max(min, v));
    S[key] = v; input.value = v; saveSettings(); renderTables();
    if (key === 'a4') updateDrone();
  });
  num(el.a4,'a4',415,466); num(el.thr,'thr',1,49); num(el.volDb,'volDb',-90,-10); num(el.clarity,'clarity',0.5,0.99);
  const sel = (input, key, after) => input.addEventListener('change', () => { S[key] = input.value; saveSettings(); if (after) after(); });
  el.beepOn.addEventListener('change', () => { S.beepOn = el.beepOn.value === '1'; saveSettings(); });
  sel(el.beepMode, 'beepMode');
  sel(el.sortBy, 'sortBy', renderTables);
  sel(el.groupBy, 'groupBy', renderTables);
  sel(el.channel, 'channel', () => { if (running) restart(); });
  sel(el.device, 'deviceId', () => { if (running) restart(); });
  sel(el.recKbps, 'recKbps');
  sel(el.recAuto, 'recAuto', () => { if (S.recAuto !== '1' && recInfo && recInfo.paused) recWake(performance.now()); });
  sel(el.refOct, 'refOct', updateDrone);
  sel(el.refVol, 'refVol', updateDrone);
  sel(el.droneNote, 'droneNote', updateDrone);
  sel(el.droneOct, 'droneOct', updateDrone);
  sel(el.taskType, 'taskType', showTaskType);
  for (const k of ['taskRoot','taskRootOct','taskScale','taskLo','taskHi','taskOrder']) sel(el[k], k);
  el.taskSeq.addEventListener('change', () => { S.taskSeq = el.taskSeq.value; saveSettings(); });
}
