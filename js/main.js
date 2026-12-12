import { MODELS, MODEL_BY_ID } from './data/models.js';
import { createBuild, defaultSelection, liveStats, designReport, readiness } from './build.js';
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
store.models ??= {};

function modelState(id) {
  const model = MODEL_BY_ID[id];
  const s = (store.models[id] ??= {});
  s.build ??= createBuild(model);
  s.sel ??= defaultSelection(model);
  // 選項若已不在清單（例如資料更新），回到預設
  for (const k of ['battery', 'motor', 'prop']) if (!model.options[k].includes(s.sel[k])) s.sel[k] = model.defaults[k];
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
    const key = `${this.model.id}|${this.sel.battery}|${this.sel.motor}|${this.sel.prop}`;
    if (reportCache.key !== key) reportCache = { key, value: designReport(this.model, this.sel) };
    return reportCache.value;
  },
  get stats() { return liveStats(this.model, this.build, this.sel); },
  get ready() { return readiness(this.model, this.build); },
  tab: 'build',
  setBuild(build) { this.state.build = build; save(); renderStats(); },
  setSel(patch) {
    Object.assign(this.state.sel, patch);
    // 動力零件改變後 CLI 參數需重新產生
    delete this.state.cli;
    save(); renderStats();
  },
  setCli(cli) { this.state.cli = cli; save(); },
  setQuizBest(score) { this.state.quizBest = Math.max(this.state.quizBest ?? 0, score); save(); },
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
    st.fcLog = [...(st.fcLog ?? []), { t, text, kind }].slice(-120);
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
function toast(msg, kind = 'info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

function renderPicker() {
  const nav = document.getElementById('model-picker');
  nav.innerHTML = MODELS.map((m) => {
    const st = store.models[m.id];
    const done = st?.build && st.build.installed.length === m.parts.length;
    return `<button class="model-card ${m.id === app.model.id ? 'active' : ''}" data-model="${m.id}" title="${m.name}">
      <span class="icon">${droneIcon(m)}</span>
      <span class="label">${m.short}</span>
      <span class="cat">${m.category}${done ? ' · ✓' : ''}</span>
    </button>`;
  }).join('');
}

function renderHead() {
  const m = app.model;
  document.getElementById('model-name').textContent = m.name;
  document.getElementById('model-summary').textContent = m.summary;
  const fig = document.getElementById('model-photo');
  const photo = DRONE_PHOTOS[m.id];
  fig.hidden = !photo;
  fig.innerHTML = photo ? `<img src="${photo.file}" alt="${m.name}的真實照片" loading="lazy" decoding="async" /><figcaption>${creditHtml(photo)}</figcaption>` : '';
  const fw = { betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie 韌體', espdrone: 'ESP-Drone' }[m.firmware];
  const layout = { quadx: '四軸 X', hex6x: '六軸 X', x8coax: 'X8 同軸', quadplane: 'Quadplane VTOL' }[m.layout];
  document.getElementById('model-tags').innerHTML = [layout, `${m.motorCount} 升力馬達`, `軸距 ${m.wheelbase} mm`, fw].map((t) => `<span class="tag">${t}</span>`).join('');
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
    item('懸停時間', s.flightMin == null ? '—' : formatMinutes(s.flightMin), s.flightMin == null ? 'muted' : '', '使用 80% 電量的懸停估計'),
    item('組裝', `${s.installedCount}/${s.totalParts}`, s.complete ? 'good' : ''),
    item('可飛行', r.fly.ok ? '是' : '否', r.fly.ok ? 'good' : 'muted', r.fly.reason ?? ''),
  ].join('');
  const card = document.querySelector(`.model-card[data-model="${app.model.id}"] .cat`);
  if (card) card.textContent = `${app.model.category}${s.complete ? ' · ✓' : ''}`;
}

let current = null;
function renderTabs() {
  document.getElementById('tabs').innerHTML = TABS.map((t) => `<button role="tab" aria-selected="${t.id === app.tab}" class="tab ${t.id === app.tab ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`).join('');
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
document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) selectTab(b.dataset.tab);
});
document.getElementById('reset-all').addEventListener('click', () => {
  store.models = {}; save(); selectModel(app.model.id); toast('已重設所有機型的進度');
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

store.current = MODEL_BY_ID[store.current] ? store.current : MODELS[0].id;
app.tab = TABS.some((t) => t.id === store.tab) ? store.tab : 'build';
if (!applyHash()) selectModel(store.current);
