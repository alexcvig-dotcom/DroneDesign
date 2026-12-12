import { MODELS, MODEL_BY_ID } from './data/models.js';
import { groupByCaa, caaClassOf, CAA_BY_ID } from './data/caa.js';
import { createBuild, defaultSelection, liveStats, designReport, readiness, isReadyForChecks } from './build.js';
import { formatMass, formatMinutes } from './physics.js';
import { droneIcon } from './ui/drone-svg.js';
import { DRONE_PHOTOS } from './data/media.js';
import { creditHtml } from './ui/credit.js';
import * as buildView from './ui/build-view.js';
import * as checksView from './ui/checks-view.js';
import * as calcView from './ui/calc-view.js';
import * as wiringView from './ui/wiring-view.js';
import * as cliView from './ui/cli-view.js';
import * as simView from './ui/sim-view.js';
import * as quizView from './ui/quiz-view.js';
import * as mavlinkView from './ui/mavlink-view.js';
import * as tasksView from './ui/tasks-view.js';
import { tasksFor, progress } from './practice.js';
import { modelFromHash, hashFor } from './routes.js';
import { matchesSearch } from './search.js';

const STORAGE_KEY = 'dronedesign:v1';
const TABS = [
  { id: 'build', label: '組裝／拆解', view: buildView },
  { id: 'checks', label: '通電檢查', view: checksView },
  { id: 'calc', label: '設計計算機', view: calcView },
  { id: 'wiring', label: '接線圖', view: wiringView },
  { id: 'cli', label: '韌體 CLI', view: cliView },
  { id: 'sim', label: '模擬飛行', view: simView },
  { id: 'mavlink', label: 'MAVLink 解析', view: mavlinkView },
  { id: 'quiz', label: '測驗', view: quizView },
  { id: 'tasks', label: '練習任務', view: tasksView },
];

function loadStore() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {}; } catch { return {}; }
}

const store = loadStore();
// 全新使用者（沒有任何存檔）：顯示新手引導、預設 450 教學機與組裝頁
const firstVisit = !store.current && !Object.keys(store.models ?? {}).length;
store.models ??= {};
const BEGINNER_ID = 'trainer';

function modelState(id) {
  const model = MODEL_BY_ID[id];
  const s = (store.models[id] ??= {});
  s.build ??= createBuild(model);
  s.sel ??= defaultSelection(model);
  // 選項若已不在清單（例如資料更新），回到預設
  for (const k of ['battery', 'motor', 'prop']) if (!model.options[k].includes(s.sel[k])) s.sel[k] = model.defaults[k];
  for (const k of ['kv', 'c']) if (s.sel[k] != null && !(s.sel[k] > 0)) delete s.sel[k];
  return s;
}

const logListeners = new Set();
let reportCache = { key: '', value: null };

export const app = {
  get model() { return MODEL_BY_ID[store.current] ?? MODELS[0]; },
  get state() { return modelState(this.model.id); },
  get build() { return this.state.build; },
  get sel() { return this.state.sel; },
  get report() {
    const key = `${this.model.id}|${JSON.stringify(this.sel)}`;
    if (reportCache.key !== key) reportCache = { key, value: designReport(this.model, this.sel) };
    return reportCache.value;
  },
  get stats() { return liveStats(this.model, this.build, this.sel); },
  get ready() { return readiness(this.model, this.build, this.report); },
  tab: 'build',
  setBuild(build) { this.state.build = build; save(); renderStats(); },
  setSel(patch) {
    Object.assign(this.state.sel, patch);
    for (const [k, v] of Object.entries(patch)) if (v == null) delete this.state.sel[k];
    // 動力零件改變後 CLI 參數需重新產生
    delete this.state.cli;
    save(); renderStats();
  },
  setCli(cli) { this.state.cli = cli; save(); },
  setQuizBest(score) { this.state.quizBest = Math.max(this.state.quizBest ?? 0, score); save(); },
  /** 保存作答歷史（每個機型最近 30 次）。 */
  addQuizResult(r) {
    const st = this.state;
    st.quizHistory = [...(st.quizHistory ?? []), { date: new Date().toISOString(), ...r }].slice(-30);
    save();
  },
  goto(tab) { selectTab(tab); },
  toast,
  // 電池是否插著（只在這次瀏覽有效，不存檔）
  power: false,
  setPower(on) { this.power = on; this.log(on ? '電池已插上' : '電池已拔下'); },
  /** 飛控事件紀錄（Betaflight／ArduPilot 風格的時間戳記），每個機型保留最近 120 筆。 */
  log(text, kind = '') {
    const d = new Date();
    const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    const st = this.state;
    st.fcLog = [...(st.fcLog ?? []), { t, text, kind, m: this.model.id }].slice(-120);
    save();
    logListeners.forEach((f) => f());
  },
  onLog(f) { logListeners.add(f); return () => logListeners.delete(f); },
  /** 完成練習任務的一個步驟（機型沒有這個步驟時忽略）。 */
  task(id) {
    const st = this.state;
    st.tasks ??= {};
    if (st.tasks[id]) return false;
    const t = tasksFor(this.model).find((x) => x.id === id);
    if (!t) return false;
    st.tasks[id] = true;
    save();
    const p = progress(this.model, st.tasks);
    this.log(`任務完成：${t.text}（${p.done}/${p.total}）`, 'good');
    toast(p.complete ? `🎉 ${this.model.short} 的練習任務全部完成！` : `任務完成：${t.text}（${p.done}/${p.total}）`, 'good');
    return true;
  },
};

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch { /* 私密模式忽略 */ }
}

let toastTimer;
/** 短暫訊息：顯示在畫面上方、不擋點擊（只有關閉鈕可點），錯誤停留久一點。 */
function toast(msg, kind = 'info') {
  const el = document.getElementById('toast');
  el.innerHTML = '';
  const t = document.createElement('span');
  t.textContent = msg;
  const x = document.createElement('button');
  x.className = 'toast-x'; x.type = 'button'; x.setAttribute('aria-label', '關閉訊息'); x.textContent = '×';
  x.addEventListener('click', () => { el.className = 'toast'; clearTimeout(toastTimer); });
  el.append(t, x);
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, kind === 'bad' ? 4000 : 2600);
}

/** 機型卡的狀態標記：✓ 已組裝（不含槳）、★ 練習任務全部完成。 */
function cardMarks(m) {
  const st = store.models[m.id];
  const built = st?.build && isReadyForChecks(m, st.build);
  const allTasks = st?.tasks && progress(m, st.tasks).complete;
  return `${built ? '<i class="mk built" title="已組裝（不含槳）">✓</i>' : ''}${allTasks ? '<i class="mk star" title="練習任務全部完成">★</i>' : ''}`;
}

function renderPicker() {
  const nav = document.getElementById('model-picker');
  const hit = (m) => matchesSearch(m, searchQ);
  const card = (m) => {
    const active = m.id === app.model.id;
    return `<button class="model-card ${active ? 'active' : ''}" data-model="${m.id}" title="${m.name}${active ? '（目前選擇）' : ''}" aria-pressed="${active}">
      ${m.id === BEGINNER_ID ? '<span class="rec">新手建議</span>' : ''}
      <span class="icon">${droneIcon(m)}</span>
      <span class="label">${m.short}</span>
      <span class="cat">${m.category}<span class="marks">${cardMarks(m)}</span></span>
    </button>`;
  };
  // 依民航局構造分類分組
  const groups = groupByCaa(MODELS).map((g) => ({ ...g, shown: g.models.filter(hit) }));
  const total = groups.reduce((a, g) => a + g.shown.length, 0);
  nav.innerHTML = groups.filter((g) => !searchQ || g.shown.length).map((g) => `<section class="model-group ${g.models.length ? '' : 'empty'}" data-group="${g.id}" aria-label="${g.name}">
      <h3 class="group-label" title="${g.desc}">${g.name}<small>${searchQ ? `${g.shown.length}/${g.models.length}` : g.models.length}</small></h3>
      <div class="group-cards">${g.shown.length ? g.shown.map(card).join('') : `<div class="model-card placeholder" title="${g.desc}"><span class="label">尚無機型</span><span class="cat">${g.short}</span></div>`}</div>
    </section>`).join('') || '<p class="muted no-hit">找不到符合的機型，換個關鍵字試試（例如「四軸」「固定翼」「Betaflight」）。</p>';
  document.getElementById('search-count').textContent = searchQ ? `找到 ${total} 台` : '';
  revealActive('model-picker', '.model-card.active');
  const cur = caaClassOf(app.model);
  document.getElementById('caa-nav').innerHTML = groupByCaa(MODELS).map((g) => `<button class="caa-chip ${g.id === cur ? 'active' : ''}" data-caa="${g.id}" title="${g.desc}" aria-pressed="${g.id === cur}">${g.name}<small>${g.models.length}</small></button>`).join('');
}

let searchQ = '';
document.getElementById('model-search').addEventListener('input', (e) => { searchQ = e.target.value.trim(); renderPicker(); });

/** 把選中的卡片／分頁捲進可視範圍（只捲水平，不動整頁）。 */
function revealActive(id, sel) {
  const box = document.getElementById(id);
  const el = box?.querySelector(sel);
  if (!el) return;
  const l = el.offsetLeft - box.offsetLeft;
  if (l < box.scrollLeft || l + el.offsetWidth > box.scrollLeft + box.clientWidth) {
    box.scrollLeft = Math.max(0, l - (box.clientWidth - el.offsetWidth) / 2);
  }
  updateFade(box);
}

/** 橫捲列的邊緣漸層：還有內容可以捲時顯示。 */
function updateFade(box) {
  const wrap = box.parentElement;
  wrap.classList.toggle('more-left', box.scrollLeft > 4);
  wrap.classList.toggle('more-right', box.scrollLeft + box.clientWidth < box.scrollWidth - 4);
}
for (const id of ['model-picker', 'tabs']) {
  const box = document.getElementById(id);
  box.addEventListener('scroll', () => updateFade(box), { passive: true });
}
window.addEventListener('resize', () => ['model-picker', 'tabs'].forEach((id) => updateFade(document.getElementById(id))));

function renderIntro() {
  const el = document.getElementById('intro');
  el.hidden = !!store.introDismissed;
  if (el.hidden) return;
  el.innerHTML = `<div class="intro-head"><strong>第一次使用？跟著 3 步驟走</strong><button class="link" data-intro="close" aria-label="關閉新手引導">知道了，關閉</button></div>
    <ol class="intro-steps">
      <li><b>1 選機型</b>：新手建議從 <button class="link" data-intro="trainer">450 教學機</button> 開始。</li>
      <li><b>2 組裝 → 通電檢查</b>：在「組裝／拆解」裝好螺旋槳以外的零件，再到「通電檢查」做冒煙測試、馬達方向測試與校正。</li>
      <li><b>3 模擬飛行</b>：檢查全部通過、裝上螺旋槳後，就能到「模擬飛行」試飛。</li>
    </ol>`;
}
document.getElementById('intro').addEventListener('click', (e) => {
  const a = e.target.closest('[data-intro]')?.dataset.intro;
  if (a === 'close') { store.introDismissed = true; save(); renderIntro(); }
  if (a === 'trainer') { app.tab = 'build'; selectModel(BEGINNER_ID); }
});

function renderHead() {
  const m = app.model;
  document.getElementById('model-name').textContent = m.name;
  document.getElementById('model-summary').textContent = m.summary;
  const fig = document.getElementById('model-photo');
  const photo = DRONE_PHOTOS[m.id];
  fig.hidden = !photo;
  fig.innerHTML = photo ? `<img src="${photo.file}" alt="${m.name}的真實照片" loading="lazy" decoding="async" /><figcaption>${creditHtml(photo)}</figcaption>` : '';
  const fw = m.layout === 'plane' ? 'ArduPlane' : m.layout === 'heli' ? 'ArduPilot TradHeli' : { betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie 韌體', espdrone: 'ESP-Drone' }[m.firmware];
  const layout = { quadx: '四軸 X', hex6x: '六軸 X', x8coax: 'X8 同軸', quadplane: 'Quadplane VTOL', plane: '固定翼（上單翼）', heli: '單旋翼＋尾旋翼' }[m.layout];
  const sizeTag = m.layout === 'plane' ? `翼展 ${m.wheelbase} mm` : m.layout === 'heli' ? `主旋翼直徑 ${m.wheelbase} mm` : `軸距 ${m.wheelbase} mm`;
  const motorTag = m.layout === 'plane' ? '1 顆拉力馬達' : m.layout === 'heli' ? '1 顆主馬達' : `${m.motorCount} 升力馬達`;
  const caa = CAA_BY_ID[caaClassOf(m)];
  const R = m.soccerStrict ? m.rules : null;
  // F9A-B：頁首直接列出比賽規格
  const ruleTags = R ? [`≤ ${R.maxWeightG} g`, `≤ ${R.maxCells}S`, `槳 ≤ ${R.maxPropIn} 吋`, `球籠 ${R.cageMm / 10} cm（≤ ${(R.cageMm + R.cageTolMm) / 10} cm）`, `LED ≥ ${R.minLeds}＋後 ≥ ${R.rearLeds}`, `場地 ${R.arenaL}×${R.arenaW} m・籠高 ${R.cageHeightM} m`, `球門 外 ${R.ringOuterCm}／內 ${R.ringInnerCm} cm`] : [];
  document.getElementById('model-tags').innerHTML = `<span class="tag caa" title="民航局構造分類：${caa.desc}">${caa.name}</span>` + [layout, motorTag, sizeTag, fw].map((t) => `<span class="tag">${t}</span>`).join('') + ruleTags.map((t) => `<span class="tag rule" title="FAI CIAM F9 2026 規格">${t}</span>`).join('');
  document.body.classList.toggle('m-strict', !!m.soccerStrict);
}

export function renderStats() {
  const s = app.stats;
  const r = app.ready;
  const item = (label, value, cls = '', hint = '') => `<div class="stat ${cls}" title="${hint}"><span>${label}</span><strong>${value}</strong></div>`;
  const twCls = s.tw == null ? 'muted' : s.tw < app.model.minTw ? 'bad' : 'good';
  document.getElementById('stats').innerHTML = [
    item('目前重量', formatMass(s.weightG), '', '只計算已安裝的零件'),
    item('起飛重量', formatMass(s.auwG), 'muted', '全部零件裝好的重量'),
    item('推重比', s.tw == null ? '—' : `${s.tw.toFixed(2)}:1`, twCls, s.powered ? '以目前已安裝的零件計算' : '需裝好馬達、槳、電調與電池'),
    item(app.model.wing ? '巡航時間' : '懸停時間', s.flightMin == null ? '—' : formatMinutes(s.flightMin), s.flightMin == null ? 'muted' : '', app.model.wing ? '使用 80% 電量、以巡航速度平飛的估計' : '使用 80% 電量的懸停實務估計（理想值已按槳徑修正，見設計計算機）'),
    item('組裝', `${s.installedCount}/${s.totalParts}`, s.complete ? 'good' : ''),
    r.gates
      ? item('可飛行', r.fly.ok ? '是' : '否', r.fly.ok ? 'good' : r.gates.assembled.ok ? 'bad' : 'muted', `組裝完成：${r.gates.assembled.ok ? '✓' : '✗'}　${r.gates.rulesLabel}：${r.gates.rules.ok ? '✓' : '✗'}　電系安全：${r.gates.power.ok ? '✓' : '✗'}${r.fly.reason ? `\n${r.fly.reason}` : ''}`)
      : item('可飛行', r.fly.ok ? '是' : '否', r.fly.ok ? 'good' : 'muted', r.fly.reason ?? ''),
  ].join('');
  const marks = document.querySelector(`.model-card[data-model="${app.model.id}"] .marks`);
  if (marks) marks.innerHTML = cardMarks(app.model);
}

let current = null;
function renderTabs() {
  // 不用 MAVLink 的韌體（Betaflight／Crazyflie／ESP-Drone）在分頁上標示不適用
  const label = (t) => (t.id === 'mavlink' && app.model.firmware !== 'ardupilot' ? 'MAVLink（此機不適用）' : t.label);
  document.getElementById('tabs').innerHTML = TABS.map((t) => `<button role="tab" aria-selected="${t.id === app.tab}" class="tab ${t.id === app.tab ? 'active' : ''}" data-tab="${t.id}">${label(t)}</button>`).join('');
  revealActive('tabs', '.tab.active');
}

function selectTab(id) {
  if (current?.view.destroy) current.view.destroy();
  logListeners.clear();
  app.tab = id;
  store.tab = id; save();
  syncHash();
  current = TABS.find((t) => t.id === id) ?? TABS[0];
  renderTabs();
  // 換新節點，避免前一個分頁的事件監聽殘留
  const old = document.getElementById('view');
  const el = old.cloneNode(false);
  old.replaceWith(el);
  current.view.render(el, app);
}

/** 網址同步：#fpv5 或 #fpv5/sim，可直接分享或放進課綱。 */
function syncHash() {
  const h = hashFor(app.model.id, app.tab);
  if (location.hash !== h) history.replaceState(null, '', h);
}

function selectModel(id) {
  if (store.current !== id) app.power = false;
  store.current = id; save();
  renderPicker(); renderHead(); renderStats();
  selectTab(app.tab);
}

document.getElementById('model-picker').addEventListener('click', (e) => {
  const b = e.target.closest('[data-model]');
  if (b) selectModel(b.dataset.model);
});
document.getElementById('caa-nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-caa]');
  if (!b) return;
  const box = document.getElementById('model-picker');
  const g = box.querySelector(`.model-group[data-group="${b.dataset.caa}"]`);
  if (g) box.scrollTo({ left: g.offsetLeft - box.offsetLeft - 8, behavior: 'smooth' });
});
document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) selectTab(b.dataset.tab);
});
// 重設與復原：重設前把舊資料存起來，10 秒內可按「復原」還原
let undoSnap = null, undoTimer;
function offerUndo(text, restore) {
  undoSnap = restore;
  const el = document.getElementById('undo');
  document.getElementById('undo-text').textContent = text;
  el.hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { el.hidden = true; undoSnap = null; }, 10000);
}
document.getElementById('undo-btn').addEventListener('click', () => {
  if (undoSnap) { undoSnap(); undoSnap = null; toast('已復原', 'good'); }
  document.getElementById('undo').hidden = true;
});
document.getElementById('undo-x').addEventListener('click', () => { document.getElementById('undo').hidden = true; undoSnap = null; });

const clone = (o) => JSON.parse(JSON.stringify(o));
document.getElementById('reset-model').addEventListener('click', () => {
  const id = app.model.id;
  const before = store.models[id] ? clone(store.models[id]) : null;
  delete store.models[id];
  app.power = false; save(); selectModel(id);
  offerUndo(`已重設「${app.model.short}」的進度`, () => { if (before) store.models[id] = before; save(); selectModel(id); });
});
document.getElementById('reset-all').addEventListener('click', () => {
  const before = { models: clone(store.models), intro: store.introDismissed, tab: app.tab };
  store.models = {}; store.introDismissed = false; app.tab = 'build'; save(); renderIntro(); selectModel(app.model.id);
  offerUndo('已重設所有機型的進度', () => { store.models = before.models; store.introDismissed = before.intro; app.tab = before.tab; save(); renderIntro(); selectModel(app.model.id); });
});

document.getElementById('share').addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}${hashFor(app.model.id, app.tab)}`;
  const ok = () => toast(`已複製連結：${url}`, 'good');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(ok, () => toast(`請手動複製：${url}`, 'info'));
  else toast(`請手動複製：${url}`, 'info');
});

const TAB_IDS = TABS.map((t) => t.id);
function applyHash() {
  const r = modelFromHash(location.hash, TAB_IDS);
  if (!r) return false;
  if (r.tab) app.tab = r.tab;
  selectModel(r.model);
  return true;
}
window.addEventListener('hashchange', applyHash);

store.current = MODEL_BY_ID[store.current] ? store.current : firstVisit ? BEGINNER_ID : MODELS[0].id;
app.tab = TABS.some((t) => t.id === store.tab) ? store.tab : 'build';
// 沒有存檔時一律從可以操作的組裝頁開始（模擬飛行等頁面要先完成組裝與檢查）
if (firstVisit) app.tab = 'build';
renderIntro();
if (!applyHash()) selectModel(store.current);
