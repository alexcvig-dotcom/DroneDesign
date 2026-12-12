import { droneSvg } from './drone-svg.js';
import { install, remove, canInstall, canRemove, partWeight, partQty, assemblyOrder, nextInstallable, nextRemovable, assembleAllButProps, isReadyForChecks, isPropPart } from '../build.js';
import { formatMass, formatPartMass } from '../physics.js';
import { partCardHtml } from './part-card.js';
import { costBreakdown, formatNT } from '../cost.js';
import { downloadText, toCsv, printHtml, esc } from './export.js';

let log = [];
let focus = null;
let confirmRemove = null; // 已點選、等待確認拆下的零件
let view3d = null;
let mode3d = null; // null = 依偏好；true／false = 使用者切換
const PREF = 'dronedesign:build3d';

export function destroy() {
  view3d?.destroy();
  view3d = null;
}

function want3d() {
  if (mode3d != null) return mode3d;
  try { return localStorage.getItem(PREF) !== '0'; } catch { return true; }
}

export function render(root, app) {
  log = [];
  focus = null;
  confirmRemove = null;
  root.innerHTML = `
    <div class="grid-2">
      <section class="panel">
        <div class="panel-head">
          <h3 id="stagetitle">機體模型</h3>
          <div class="btn-row">
            <button class="btn" data-act="next">下一步組裝</button>
            <button class="btn ghost" data-act="prev">下一步拆解</button>
          </div>
        </div>
        <div class="stage-tools">
          <div class="seg" role="group" aria-label="顯示方式">
            <button class="seg-btn" data-act="mode3d" aria-pressed="false">3D</button>
            <button class="seg-btn" data-act="mode2d" aria-pressed="false">俯視圖</button>
          </div>
          <label class="explode" id="explodebox"><span>爆炸圖</span><input type="range" id="explode" min="0" max="100" step="1" value="0" aria-label="爆炸圖展開程度" /></label>
          <button class="btn small ghost" data-act="explode" id="explodebtn">展開</button>
          <button class="btn small ghost" data-act="resetview" id="resetview" title="回到預設視角">重設視角</button>
        </div>
        <div class="drone-stage" id="stage"></div>
        <div class="stage3d" id="stage3d" hidden></div>
        <p class="hint" id="stagehint"></p>
        <div id="tip"></div>
      </section>
      <section class="panel">
        <div class="panel-head">
          <h3>零件清單</h3>
          <div class="btn-row">
            <button class="btn small" data-act="all" title="螺旋槳要等通電檢查通過後再裝">全部組裝（不含槳）</button>
            <button class="btn small ghost" data-act="none">全部拆解</button>
          </div>
        </div>
        <ol class="parts" id="parts"></ol>
        <div class="btn-row export-row"><button class="btn small ghost" data-act="print-parts">🖨 列印零件清單</button><button class="btn small ghost" data-act="csv-parts">匯出 CSV</button></div>
        <div id="nextstep"></div>
        <div class="log" id="log" aria-live="polite"></div>
      </section>
    </div>`;

  const refresh = () => draw(root, app);
  // 已安裝的零件：先顯示說明，按「拆下」才拆，避免誤觸；未安裝的直接安裝
  const pickPart = (id) => {
    if (app.build.installed.includes(id)) { focus = id; confirmRemove = id; }
    else { confirmRemove = null; doToggle(app, id, true); }
    refresh();
  };
  const setMode = async (on) => {
    destroy();
    if (on) {
      try {
        const m = await import('./build3d.js');
        if (!m.webglAvailable()) throw new Error('no webgl');
        if (!root.isConnected) return;
        view3d = m.mountBuild3D(root.querySelector('#stage3d'), { onPick: pickPart });
      } catch {
        view3d = null;
        if (on) app.toast('這個瀏覽器無法顯示 3D，改用俯視圖', 'warn');
      }
    }
    refresh();
  };
  const explodeInput = root.querySelector('#explode');
  explodeInput.addEventListener('input', () => { view3d?.setExplode(explodeInput.value / 100); syncExplode(root); });
  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const partEl = e.target.closest('[data-part]');
    const { model } = app;
    if (act === 'mode3d' || act === 'mode2d') {
      mode3d = act === 'mode3d';
      try { localStorage.setItem(PREF, mode3d ? '1' : '0'); } catch { /* 私密模式 */ }
      return setMode(mode3d);
    }
    if (act === 'explode') {
      const k = view3d && view3d.explode > 0.5 ? 0 : 1;
      view3d?.setExplode(k); explodeInput.value = k * 100; syncExplode(root);
      return;
    }
    if (act === 'resetview') return view3d?.resetView();
    if (act === 'gochecks') return app.goto('checks');
    if (act === 'remove-focus') { const id = confirmRemove; confirmRemove = null; if (id) doToggle(app, id, false); return refresh(); }
    if (act === 'cancel-remove') { confirmRemove = null; return refresh(); }
    if (act === 'print-parts') return printHtml(`${model.name} 零件清單`, partsTableHtml(app));
    if (act === 'csv-parts') return downloadText(`零件清單-${model.id}.csv`, toCsv(partsRows(app)), 'text/csv');
    if (act === 'next') {
      const id = nextInstallable(model, app.build);
      if (!id) {
        if (model.parts.every((p) => app.build.installed.includes(p.id))) return app.toast('已全部組裝完成', 'good');
        addLog('螺旋槳以外都裝好了。螺旋槳要等「通電檢查」的馬達方向測試通過後再裝。', 'warn');
        return refresh();
      }
      doToggle(app, id, true);
    } else if (act === 'prev') {
      const id = nextRemovable(model, app.build);
      if (!id) return app.toast('已全部拆解', 'info');
      doToggle(app, id, false);
    } else if (act === 'all') {
      app.setBuild(assembleAllButProps(model, app.build));
      addLog('一次組裝螺旋槳以外的所有零件', 'good');
      app.log('一次組裝螺旋槳以外的所有零件');
      app.task('build');
    } else if (act === 'none') {
      let b = app.build;
      for (const id of [...assemblyOrder(model)].reverse()) if (b.installed.includes(id)) b = remove(model, b, id).build;
      app.setBuild(b); addLog('一次拆解全部零件'); app.log('一次拆解全部零件');
    } else if (partEl) {
      return pickPart(partEl.dataset.part);
    } else return;
    confirmRemove = null;
    refresh();
  });
  if (want3d()) setMode(true); else refresh();
}

function syncExplode(root) {
  const on = view3d && view3d.explode > 0.5;
  root.querySelector('#explodebtn').textContent = on ? '收合' : '展開';
}

function addLog(text, kind = '') {
  log.unshift({ text, kind });
  log = log.slice(0, 6);
}

function doToggle(app, id, wantInstall) {
  const { model } = app;
  const p = model.parts.find((x) => x.id === id);
  focus = id;
  if (id === 'props' && app.power) {
    addLog('安全規則：裝／拆螺旋槳前先拔下電池（到「通電檢查」拔電）。', 'bad');
    return;
  }
  const res = wantInstall ? install(model, app.build, id) : remove(model, app.build, id);
  if (res.error) {
    // 錯誤只顯示在零件清單下方的紀錄，不再重複跳 toast
    addLog(`${wantInstall ? '無法安裝' : '無法拆下'}「${p.name}」：${res.error}`, 'bad');
    return;
  }
  if (wantInstall && isPropPart(model, id) && !app.build.checks.motors) {
    app.toast('提醒：螺旋槳通常等馬達方向測試通過後再裝；裝著槳不能做馬達測試。', 'warn');
  }
  log = log.filter((l) => l.kind !== 'bad'); // 操作成功後清掉舊的錯誤
  const lostChecks = !wantInstall && (app.build.checks.smoke || app.build.checks.motors) && !(res.build.checks.smoke || res.build.checks.motors);
  app.setBuild(res.build);
  app.log(`${wantInstall ? '安裝' : '拆下'} ${p.name}`);
  if (wantInstall && isReadyForChecks(model, res.build)) app.task('build');
  addLog(`${wantInstall ? '安裝' : '拆下'}「${p.name}」${wantInstall ? '' : `（−${formatMass(partWeight(model, p, app.sel))}）`}`, wantInstall ? 'good' : '');
  if (lostChecks) addLog('已拆下電子零件，通電檢查需重新進行。', 'warn');
  if (!wantInstall && p.electrical && app.power) { app.setPower(false); addLog('拆電子零件前已自動拔下電池。', 'warn'); }
}

function draw(root, app) {
  const { model, build, sel } = app;
  const is3d = !!view3d;
  root.querySelector('#stage').hidden = is3d;
  root.querySelector('#stage3d').hidden = !is3d;
  root.querySelector('[data-act="mode3d"]').setAttribute('aria-pressed', String(is3d));
  root.querySelector('[data-act="mode2d"]').setAttribute('aria-pressed', String(!is3d));
  for (const id of ['explodebox', 'explodebtn', 'resetview']) root.querySelector(`#${id}`).hidden = !is3d;
  root.querySelector('#stagehint').textContent = is3d
    ? '拖曳旋轉、滾輪或雙指縮放；點選零件或右側清單來安裝／拆下。半透明表示尚未安裝。拉動「爆炸圖」可把零件展開，看清楚每一層怎麼疊。'
    : '點擊圖上的零件或右側清單來安裝／拆下，下方會顯示零件說明。虛線表示尚未安裝。';
  if (is3d) {
    view3d.setModel(model, sel);
    view3d.setState(build.installed, focus);
  } else {
    root.querySelector('#stage').innerHTML = droneSvg(model, { installed: build.installed, sel, size: 420, highlight: focus });
  }
  const order = assemblyOrder(model);
  root.querySelector('#parts').innerHTML = order.map((id) => {
    const p = model.parts.find((x) => x.id === id);
    const on = build.installed.includes(id);
    const can = on ? canRemove(model, build, id) : canInstall(model, build, id);
    const qty = partQty(model, p);
    return `<li class="part-row ${on ? 'installed' : ''} ${can.ok ? '' : 'locked'} ${focus === id ? 'focus' : ''}">
      <button data-part="${id}" title="${can.ok ? '' : can.reason}">
        <span class="check">${on ? '✓' : ''}</span>
        <span class="pname">${p.name}${qty > 1 ? ` ×${qty}` : ''}</span>
        <span class="pw">${formatPartMass(model, partWeight(model, p, sel))}</span>
        <span class="pact">${on ? '拆下' : '安裝'}</span>
      </button>
    </li>`;
  }).join('');
  const fp = model.parts.find((x) => x.id === focus);
  const rm = confirmRemove && build.installed.includes(confirmRemove) ? canRemove(model, build, confirmRemove) : null;
  root.querySelector('#tip').innerHTML = partCardHtml(app, fp?.id, '提示：先從機架開始，螺旋槳要等通電檢查都通過後再裝。點選零件可以看它的用途、規格與參考價。')
    + (rm ? `<div class="remove-confirm">${rm.ok ? `<span>要拆下「${model.parts.find((x) => x.id === confirmRemove).name}」嗎？</span><button class="btn small warn" data-act="remove-focus">拆下</button>` : `<span class="muted">目前不能拆：${rm.reason}</span>`}<button class="btn small ghost" data-act="cancel-remove">${rm.ok ? '不用了' : '知道了'}</button></div>` : '');
  root.querySelector('#nextstep').innerHTML = nextStepHtml(model, build);
  root.querySelector('#log').innerHTML = log.map((l) => `<div class="log-line ${l.kind}">${l.text}</div>`).join('');
}

/** 依目前進度提示下一步，讓「先檢查、後裝槳」的順序一目了然。 */
function nextStepHtml(model, build) {
  if (!isReadyForChecks(model, build)) return '';
  const props = build.installed.includes('props');
  if (!build.checks.smoke || !build.checks.motors) {
    return `<div class="next-step"><span>${props ? '⚠ 螺旋槳已裝上：馬達方向測試前要先拆槳。' : '✓ 除螺旋槳外都裝好了。下一步：冒煙測試與馬達方向測試（不裝槳）。'}</span><button class="btn small" data-act="gochecks">前往通電檢查</button></div>`;
  }
  if (!props) return '<div class="next-step"><span>✓ 通電檢查已通過，現在可以（先拔電池）安裝螺旋槳，注意正反槳。</span></div>';
  return '';
}

/** 零件清單（列印／匯出用）：名稱、數量、重量、參考價，含合計。 */
function partsRows(app) {
  const { model, sel, build } = app;
  const c = costBreakdown(model, sel);
  const rows = assemblyOrder(model).map((id) => {
    const p = model.parts.find((x) => x.id === id);
    const cr = c.rows.find((r) => r.id === id);
    return [p.name, partQty(model, p), Math.round(partWeight(model, p, sel) * 10) / 10, cr?.total ?? 0, build.installed.includes(id) ? '已安裝' : '未安裝'];
  });
  if (sel.payload > 0) rows.push(['自訂酬載', 1, sel.payload, 0, '']);
  const totalW = rows.reduce((a, r) => a + Number(r[2]), 0);
  return [['零件', '數量', '重量 (g)', '參考價 (NT$)', '狀態'], ...rows, ['合計', '', Math.round(totalW * 10) / 10, c.total, '']];
}

function partsTableHtml(app) {
  const [head, ...rows] = partsRows(app);
  return `<p>依組裝順序排列。參考價為教學用粗估（新台幣），不含遙控器、充電器與運費。</p>
    <table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr${i === rows.length - 1 ? ' style="font-weight:700"' : ''}>${r.map((c, j) => `<td>${esc(j === 3 && c !== '' ? formatNT(c) : c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
