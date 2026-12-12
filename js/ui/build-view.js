import { droneSvg } from './drone-svg.js';
import { install, remove, canInstall, canRemove, partWeight, partQty, assemblyOrder, nextInstallable, nextRemovable, assembleAllButProps, isReadyForChecks, isPropPart } from '../build.js';
import { formatMass } from '../physics.js';
import { partCardHtml } from './part-card.js';

let log = [];
let focus = null;

export function render(root, app) {
  log = [];
  focus = null;
  root.innerHTML = `
    <div class="grid-2">
      <section class="panel">
        <div class="panel-head">
          <h3>機體俯視圖</h3>
          <div class="btn-row">
            <button class="btn" data-act="next">下一步組裝</button>
            <button class="btn ghost" data-act="prev">下一步拆解</button>
          </div>
        </div>
        <div class="drone-stage" id="stage"></div>
        <p class="hint">點擊圖上的零件或右側清單來安裝／拆下，下方會顯示零件說明。虛線表示尚未安裝。</p>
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
        <div id="nextstep"></div>
        <div class="log" id="log" aria-live="polite"></div>
      </section>
    </div>`;

  const refresh = () => draw(root, app);
  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const partEl = e.target.closest('[data-part]');
    const { model } = app;
    if (act === 'gochecks') return app.goto('checks');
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
      const id = partEl.dataset.part;
      focus = id;
      doToggle(app, id, !app.build.installed.includes(id));
    } else return;
    refresh();
  });
  refresh();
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
  root.querySelector('#stage').innerHTML = droneSvg(model, { installed: build.installed, sel, size: 420, highlight: focus });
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
        <span class="pw">${formatMass(partWeight(model, p, sel))}</span>
        <span class="pact">${on ? '拆下' : '安裝'}</span>
      </button>
    </li>`;
  }).join('');
  const fp = model.parts.find((x) => x.id === focus);
  root.querySelector('#tip').innerHTML = partCardHtml(app, fp?.id, '提示：先從機架開始，螺旋槳要等通電檢查都通過後再裝。點選零件可以看它的用途、規格與參考價。');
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
