import { droneSvg } from './drone-svg.js';
import { wiredReversed } from '../build.js';
import { motorLayout } from '../data/models.js';
import { operatingPoint } from '../physics.js';
import { dirName, posName } from '../quiz.js';

let mt = null; // 馬達測試的暫存狀態
let timers = [];

export function destroy() { timers.forEach(clearTimeout); timers = []; }

export function render(root, app) {
  destroy();
  const { model } = app;
  const reversed = new Set(wiredReversed(model));
  mt = { motors: motorLayout(model).map((m, i) => ({ ...m, reversed: reversed.has(i), fixed: false, verified: false, spinning: false, asked: false })), msg: '' };
  root.innerHTML = `
    <div class="grid-2">
      <section class="panel" id="smoke"></section>
      <section class="panel" id="motortest"></section>
    </div>
    <section class="panel" id="preflight"></section>`;
  root.addEventListener('click', (e) => onClick(e, root, app));
  draw(root, app);
}

function onClick(e, root, app) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const i = Number(el.dataset.i);
  const { build } = app;
  if (act === 'smoke') {
    if (!app.ready.smoke.ok) return app.toast(app.ready.smoke.reason, 'bad');
    mt.smokeRunning = true; draw(root, app);
    timers.push(setTimeout(() => {
      mt.smokeRunning = false;
      app.setBuild({ ...app.build, checks: { ...app.build.checks, smoke: true } });
      app.toast('冒煙測試通過', 'good');
      draw(root, app);
    }, 1400));
    return;
  }
  if (act === 'gotobuild') return app.goto('build');
  if (act === 'gotosim') return app.goto('sim');
  if (!app.ready.motors.ok && act !== 'reset') return app.toast(app.ready.motors.reason, 'bad');
  const m = mt.motors[i];
  if (act === 'spin') {
    mt.motors.forEach((x) => { x.spinning = false; });
    m.spinning = true; m.asked = true;
    mt.msg = `馬達 ${m.num}（${posName(m.angle)}）正在轉動，應為${dirName(m.dir)}。實際轉向正確嗎？`;
    timers.push(setTimeout(() => { m.spinning = false; draw(root, app); }, 2500));
  } else if (act === 'ok' || act === 'wrong') {
    const actuallyWrong = m.reversed && !m.fixed;
    if (act === 'ok' && actuallyWrong) mt.msg = `再看仔細：馬達 ${m.num} 的實際轉向和應有方向相反（紅色箭頭）。`;
    else if (act === 'wrong' && !actuallyWrong) mt.msg = `馬達 ${m.num} 的轉向其實是正確的，不需要反轉。`;
    else if (act === 'ok') { m.verified = true; mt.msg = `馬達 ${m.num} 確認正確。`; }
    else { m.needsFix = true; mt.msg = `沒錯，馬達 ${m.num} 轉反了。可以在電調設定軟體中反轉方向，或對調任意兩條馬達線。`; }
  } else if (act === 'fix') {
    m.fixed = true; m.needsFix = false; m.asked = false;
    mt.msg = `已反轉馬達 ${m.num} 的方向，請再轉一次確認。`;
  }
  if (mt.motors.every((x) => x.verified) && !build.checks.motors) {
    app.setBuild({ ...app.build, checks: { ...app.build.checks, motors: true } });
    mt.msg = '全部馬達轉向正確，馬達測試通過！現在可以裝上螺旋槳了。';
    app.toast('馬達方向測試通過', 'good');
  }
  draw(root, app);
}

function draw(root, app) {
  const { model, build, ready } = app;
  const idle = operatingPoint(app.report.design, 0, 1);
  const smoke = root.querySelector('#smoke');
  smoke.innerHTML = `
    <div class="panel-head"><h3>1. 冒煙測試</h3>${badge(build.checks.smoke)}</div>
    <p>第一次通電時，在電池與機體之間串接限流器（smoke stopper）。若有焊錫短路，限流器會先切斷，避免燒毀飛控與電調。</p>
    ${ready.smoke.ok ? '' : `<p class="warn-box">${ready.smoke.reason}</p>`}
    <div class="meter-row">
      <div class="meter"><span>電壓</span><strong>${build.checks.smoke ? idle.voltage.toFixed(2) + ' V' : '—'}</strong></div>
      <div class="meter"><span>待機電流</span><strong>${build.checks.smoke ? (model.avionicsA).toFixed(2) + ' A' : '—'}</strong></div>
      <div class="meter"><span>限流器</span><strong>${mt.smokeRunning ? '<span class="blink">測試中…</span>' : build.checks.smoke ? '未觸發 ✓' : '—'}</strong></div>
    </div>
    <div class="btn-row">
      <button class="btn" data-act="smoke" ${ready.smoke.ok && !mt.smokeRunning ? '' : 'disabled'}>接上限流器並插電</button>
      ${ready.smoke.ok ? '' : '<button class="btn ghost" data-act="gotobuild">前往組裝</button>'}
    </div>`;

  const motorState = Object.fromEntries(mt.motors.map((m, i) => {
    const actual = m.reversed && !m.fixed ? (m.dir === 'CW' ? 'CCW' : 'CW') : m.dir;
    return [i, { spinning: m.spinning, actualDir: m.asked || m.verified ? actual : m.dir, wrong: (m.asked || m.verified) && actual !== m.dir }];
  }));
  const mtEl = root.querySelector('#motortest');
  mtEl.innerHTML = `
    <div class="panel-head"><h3>2. 馬達方向測試</h3>${badge(build.checks.motors)}</div>
    <p>在韌體的馬達分頁逐一轉動馬達（<strong>螺旋槳必須拆下</strong>），確認轉向和配置圖一致。</p>
    ${ready.motors.ok ? '' : `<p class="warn-box">${ready.motors.reason}</p>`}
    <div class="motor-test ${ready.motors.ok ? '' : 'disabled'}">
      <div class="drone-stage small">${droneSvg(model, { installed: build.installed, sel: app.sel, size: 280, showDirs: true, motorState })}</div>
      <div class="motor-list">
        ${mt.motors.map((m, i) => `<div class="motor-item ${m.verified ? 'done' : ''}">
          <span>M${m.num} · ${posName(m.angle)}${m.level ? (m.level === 'top' ? '（上）' : '（下）') : ''} · ${m.dir}</span>
          ${m.verified ? '<span class="ok">✓</span>' : `
            <button class="btn small" data-act="spin" data-i="${i}">轉動</button>
            ${m.asked ? `<button class="btn small ghost" data-act="ok" data-i="${i}">正確</button><button class="btn small ghost" data-act="wrong" data-i="${i}">相反</button>` : ''}
            ${m.needsFix ? `<button class="btn small warn" data-act="fix" data-i="${i}">反轉方向</button>` : ''}`}
        </div>`).join('')}
      </div>
    </div>
    <p class="msg">${mt.msg || '綠色箭頭為應有轉向；轉動後若出現紅色箭頭表示接反。'}</p>`;

  const items = [
    ['所有零件安裝完成', app.stats.complete],
    ['冒煙測試通過', build.checks.smoke],
    ['馬達方向測試通過', build.checks.motors],
    ['螺旋槳已安裝且方向正確', build.installed.includes('props')],
    ['設計計算無過載警告', app.report.warnings.filter((w) => w.key !== 'hover' || !app.report.hover).length === 0],
  ];
  root.querySelector('#preflight').innerHTML = `
    <div class="panel-head"><h3>3. 起飛前檢查</h3>${badge(ready.fly.ok)}</div>
    <ul class="checklist">${items.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✓' : '○'} ${t}</li>`).join('')}</ul>
    ${app.report.warnings.length ? `<p class="warn-box">設計計算機有 ${app.report.warnings.length} 項警告，仍可試飛，但實機可能過熱或損壞。</p>` : ''}
    <div class="btn-row"><button class="btn" data-act="gotosim" ${ready.fly.ok ? '' : 'disabled'}>前往模擬飛行</button>${ready.fly.ok ? '' : `<span class="muted">${ready.fly.reason}</span>`}</div>`;
}

function badge(ok) { return `<span class="badge ${ok ? 'good' : ''}">${ok ? '通過' : '未完成'}</span>`; }
