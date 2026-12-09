/* storage.js: IndexedDB への保存・集計・月/年へのまとめ
   提供: RETAIN_DAYS, SESSION_ID, db, baseOther, totalsMaps, sessionStats, storedCount30, idbReq, idbDone, dbOpen, newStat, addStat, mergeStat, statKeys, emptyMaps, addToMaps, migrateLegacy, monthPeriod, splitKey, periodLabel, rollNotesToMonths, rollMonthsToYears, rollover, periodMaps, loadBase, storeNote, getStoredNotes, loadNotesForRec, initStorage
   依存: config.js, elements.js, pitch.js
   読み込み順は index.html を参照。各ファイルは同じグローバル領域で変数と関数を共有する。
   このファイルは 1ファイル版(../index.html)から自動で切り出したもの。 */
"use strict";

/* ---------- 記録の保存(IndexedDB) ---------- */
const RETAIN_DAYS = 30;
const SESSION_ID = Date.now();      // ページを開いた日時をセッションの開始とする
let db = null;
let baseOther = null;   // 直近30日のうち、このセッション以外の集計 {note:Map, deg:Map}
let totalsMaps = null;  // 30日を過ぎて統合した全体の集計 {note:Map, deg:Map}
const sessionStats = {note:new Map(), deg:new Map()};
let storedCount30 = 0, sessionNotes = 0;

function idbReq(r){ return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function idbDone(t){ return new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); }
function dbOpen(){
  return new Promise((res, rej) => {
    const rq = indexedDB.open('fretlessTrainer', 1);
    rq.onupgradeneeded = () => {
      const d = rq.result;
      const ns = d.createObjectStore('notes', {keyPath:'id', autoIncrement:true});
      ns.createIndex('ts', 'ts'); ns.createIndex('session', 'session'); ns.createIndex('rec', 'rec');
      d.createObjectStore('sessions', {keyPath:'id'});
      d.createObjectStore('totals', {keyPath:'key'});
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}

/* 集計の器。合計・二乗和・閾値超えを数えるヒストグラムを持つので、
   平均・ばらつき・着地・補正・閾値超え率を後から(閾値を変えても)計算し直せる */
function newStat(key){ return {key, n:0, sum:0, sumSq:0, landN:0, landSum:0, fixKnown:0, fixN:0, fixSum:0, hist:new Array(51).fill(0)}; }
function addStat(s, e){
  s.n++; s.sum += e.cents; s.sumSq += e.cents * e.cents;
  if (e.land !== null && e.land !== undefined){ s.landN++; s.landSum += e.land; }
  if (e.fix !== undefined){ s.fixKnown++; if (e.fix !== null){ s.fixN++; s.fixSum += e.fix; } }
  s.hist[Math.min(50, Math.round(Math.abs(e.cents)))]++;
}
function mergeStat(a, b){
  for (const k of ['n','sum','sumSq','landN','landSum','fixKnown','fixN','fixSum']) a[k] += b[k];
  for (let i = 0; i <= 50; i++) a.hist[i] += b.hist[i];
}
function statKeys(e){
  const keys = ['n:' + e.midi];
  if (e.hit && e.deg) keys.push('d:' + e.deg);
  return keys;
}
function emptyMaps(){ return {note:new Map(), deg:new Map()}; }
function addToMaps(maps, e){
  for (const key of statKeys(e)){
    const m = key[0] === 'n' ? maps.note : maps.deg;
    if (!m.has(key)) m.set(key, newStat(key));
    addStat(m.get(key), e);
  }
}

// 古い形式(ブラウザの簡易保存)のログがあれば移す
async function migrateLegacy(){
  const old = loadJSON('fltLog', null);
  if (!old || !old.length){ try{ localStorage.removeItem('fltLog'); }catch(e){} return; }
  const sid = old[0].ts || SESSION_ID - 1;
  const t = db.transaction(['notes','sessions'], 'readwrite');
  const ns = t.objectStore('notes');
  for (const e of old){ const c = Object.assign({}, e); delete c.id; c.session = sid; ns.add(c); }
  t.objectStore('sessions').put({id:sid, start:sid, end:old[old.length - 1].ts, count:old.length});
  await idbDone(t);
  try{ localStorage.removeItem('fltLog'); }catch(e){}
}

/* 集計の保存キーは「期間|集計キー」。期間は M2026-11(月)・Y2025(年)・U(時期不明) */
function monthPeriod(ts){ const d = new Date(ts); return `M${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function splitKey(k){ const i = k.indexOf('|'); return i < 0 ? ['U', k] : [k.slice(0, i), k.slice(i + 1)]; }
function periodLabel(p){
  if (p[0] === 'Y') return `${p.slice(1)}年`;
  if (p[0] === 'M'){ const [y, m] = p.slice(1).split('-'); return `${y}年${Number(m)}月`; }
  return '時期不明';
}

// 1) 30日を過ぎた音を、その音を弾いた月の集計に足し込んでから削除する
function rollNotesToMonths(){
  return new Promise((res, rej) => {
    const cutoff = Date.now() - RETAIN_DAYS * 86400000;
    const t = db.transaction(['notes','totals','sessions'], 'readwrite');
    const totalsStore = t.objectStore('totals');
    const add = new Map();
    const cur = t.objectStore('notes').index('ts').openCursor(IDBKeyRange.upperBound(cutoff, true));
    cur.onsuccess = () => {
      const c = cur.result;
      if (c){
        const e = c.value, per = monthPeriod(e.ts);
        for (const k of statKeys(e)){
          const key = per + '|' + k;
          if (!add.has(key)) add.set(key, newStat(key));
          addStat(add.get(key), e);
        }
        c.delete(); c.continue();
        return;
      }
      for (const [key, st] of add){
        const g = totalsStore.get(key);
        g.onsuccess = () => { const old = g.result; if (old){ mergeStat(old, st); totalsStore.put(old); } else totalsStore.put(st); };
      }
      const ss = t.objectStore('sessions').openCursor();
      ss.onsuccess = () => {
        const c2 = ss.result;
        if (!c2) return;
        if ((c2.value.end || c2.value.start) < cutoff) c2.delete();
        c2.continue();
      };
    };
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}

// 2) 12か月を過ぎた月の集計を年の集計にまとめる(期間のない古い形式は「時期不明」に移す)
async function rollMonthsToYears(){
  const t = db.transaction('totals', 'readwrite');
  const store = t.objectStore('totals');
  const all = await idbReq(store.getAll());
  const byKey = new Map(all.map(x => [x.key, x]));
  const changed = new Set();
  const now = new Date(), nowIdx = now.getFullYear() * 12 + now.getMonth();
  const moveInto = (target, src) => {
    let dst = byKey.get(target);
    if (!dst){ dst = newStat(target); byKey.set(target, dst); }
    mergeStat(dst, src); changed.add(target);
  };
  for (const st of all){
    if (st.key.indexOf('|') < 0){ store.delete(st.key); moveInto('U|' + st.key, st); continue; }
    const [per, sk] = splitKey(st.key);
    if (per[0] !== 'M') continue;
    const [y, m] = per.slice(1).split('-').map(Number);
    if (y * 12 + (m - 1) < nowIdx - 12){ store.delete(st.key); moveInto(`Y${y}|${sk}`, st); }
  }
  for (const k of changed) store.put(byKey.get(k));
  await idbDone(t);
}

async function rollover(){
  await rollNotesToMonths();
  await rollMonthsToYears();
}

let periodMaps = new Map();   // 期間 -> {note, deg}
async function loadBase(){
  const other = emptyMaps(), totals = emptyMaps(), periods = new Map();
  let count = 0;
  const t = db.transaction(['notes','totals'], 'readonly');
  const all = await idbReq(t.objectStore('totals').getAll());
  for (const st of all){
    const [per, sk] = splitKey(st.key);
    if (!periods.has(per)) periods.set(per, emptyMaps());
    for (const maps of [periods.get(per), totals]){
      const m = sk[0] === 'n' ? maps.note : maps.deg;
      if (!m.has(sk)) m.set(sk, newStat(sk));
      mergeStat(m.get(sk), st);
    }
  }
  await new Promise((res, rej) => {
    const cur = t.objectStore('notes').openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c){ res(); return; }
      if (c.value.session !== SESSION_ID){ addToMaps(other, c.value); count++; }
      c.continue();
    };
    cur.onerror = () => rej(cur.error);
  });
  baseOther = other; totalsMaps = totals; periodMaps = periods; storedCount30 = count;
}

function storeNote(entry){
  entry.session = SESSION_ID;
  sessionNotes++;
  addToMaps(sessionStats, entry);
  if (!db) return;
  try{
    const t = db.transaction(['notes','sessions'], 'readwrite');
    const r = t.objectStore('notes').add(Object.assign({}, entry));
    r.onsuccess = () => { entry.id = r.result; };
    t.objectStore('sessions').put({id:SESSION_ID, start:SESSION_ID, end:entry.ts, count:sessionNotes});
  }catch(e){ el.status.textContent = '記録を保存できませんでした: ' + e.message; }
}

async function getStoredNotes(){
  if (!db) return LOG.filter(e => e.session === SESSION_ID);
  const list = await idbReq(db.transaction('notes', 'readonly').objectStore('notes').index('ts').getAll());
  return list;
}

// 保存した録音を読み込んだとき、その録音に対応する過去の音をログの表に加える
async function loadNotesForRec(id){
  if (!db) return LOG.filter(e => e.rec === id).length;
  const list = await idbReq(db.transaction('notes', 'readonly').objectStore('notes').index('rec').getAll(id));
  const have = new Set(LOG.map(e => e.id).filter(x => x !== undefined));
  for (const e of list) if (!have.has(e.id)) LOG.push(e);
  LOG.sort((a, b) => a.ts - b.ts);
  return list.length;
}

async function initStorage(){
  try{
    if (!window.indexedDB) throw new Error('このブラウザでは保存できません');
    db = await dbOpen();
    await migrateLegacy();
    await rollover();
    await loadBase();
  }catch(e){
    db = null; baseOther = emptyMaps(); totalsMaps = emptyMaps();
    el.status.textContent = '記録を保存できません(このセッションの間だけ集計します): ' + e.message;
  }
  renderTables();
}
