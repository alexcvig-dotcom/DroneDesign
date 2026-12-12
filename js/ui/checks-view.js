import { droneSvg } from './drone-svg.js';
import { wiredReversed } from '../build.js';
import { motorLayout } from '../data/models.js';
import { operatingPoint } from '../physics.js';
import { mainPowerSpec } from '../cli.js';
import { dirName, posName } from '../quiz.js';
import { printHtml, esc } from './export.js';

let mt = null; // 馬達測試的暫存狀態
let level = null; // 加速度計校正：機體目前的傾斜（度）
let cg = { pct: 38, msg: '', bad: false }; // 固定翼重心（% 翼弦，自主翼前緣量起）
let timers = [];

export function destroy() { timers.forEach(clearTimeout); timers = []; }

export function render(root, app) {
  destroy();
  const { model } = app;
  const reversed = new Set(wiredReversed(model));
  level = { pitch: 3 + Math.random() * 5, roll: -(2 + Math.random() * 5), msg: '', bad: false };
  cg = { pct: app.build.checks.cg ? 28 : 38, msg: '', bad: false };
  mt = { motors: motorLayout(model).map((m, i) => ({ ...m, reversed: reversed.has(i), fixed: false, verified: false, spinning: false, asked: false })), msg: '' };
  root.innerHTML = `
    <div class="grid-2">
      <section class="panel" id="smoke"></section>
      <section class="panel" id="motortest"></section>
    </div>
    <div class="grid-2">
      <section class="panel" id="power"></section>
      <section class="panel" id="acc"></section>
    </div>
    ${app.model.wing ? '<section class="panel" id="cg"></section>' : ''}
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
    if (app.power) return app.toast('先拔下電池，再串接限流器插電', 'bad');
    mt.smokeRunning = true; draw(root, app);
    app.log('限流器串接，通電中…');
    timers.push(setTimeout(() => {
      mt.smokeRunning = false;
      app.setBuild({ ...app.build, checks: { ...app.build.checks, smoke: true } });
      app.log(`冒煙測試通過：待機電流 ${app.model.avionicsA.toFixed(2)} A，限流器未觸發`, 'good');
      app.task('smoke');
      app.toast('冒煙測試通過，拔掉限流器後可以直接插電池', 'good');
      draw(root, app);
    }, 1400));
    return;
  }
  if (act === 'plug') {
    if (mt.msgBad) { mt.msg = ''; mt.msgBad = false; }
    if (!app.power) {
      if (!app.ready.smoke.ok) return app.toast(app.ready.smoke.reason, 'bad');
      if (!build.checks.smoke) return app.toast('第一次通電必須先接限流器做冒煙測試', 'bad');
      app.setPower(true);
      if (build.installed.includes('props')) app.toast('螺旋槳已裝上：插電後手遠離槳葉，不要解鎖', 'warn');
    } else app.setPower(false);
    return draw(root, app);
  }
  if (act === 'level') {
    level.pitch = (Math.random() - 0.5) * 0.6; level.roll = (Math.random() - 0.5) * 0.6;
    level.msg = '已放到水平桌面，氣泡在中心。'; level.bad = false;
    return draw(root, app);
  }
  if (act === 'tilt') {
    level.pitch = 3 + Math.random() * 6; level.roll = (Math.random() - 0.5) * 10;
    level.msg = '機體被碰歪了。'; level.bad = false;
    return draw(root, app);
  }
  if (act === 'acc') {
    if (!app.ready.acc.ok) return app.toast(app.ready.acc.reason, 'bad');
    if (!app.power) return app.toast('校正需要通電：請先插上電池（或接 USB）', 'bad');
    const tilt = Math.hypot(level.pitch, level.roll);
    if (tilt > 2) {
      level.bad = true;
      level.msg = `校正失敗的示範：機體傾斜 ${tilt.toFixed(1)}° 時校正，飛控會把「歪的」當成水平，自穩模式放開搖桿也會一直往一邊飄。請先放平再校正。`;
      app.log(`ACC 校正被拒：傾斜 ${tilt.toFixed(1)}°`, 'bad');
      return draw(root, app);
    }
    app.setBuild({ ...app.build, checks: { ...app.build.checks, acc: true } });
    level.msg = '加速度計校正完成：飛控記住了這個姿態就是水平。'; level.bad = false;
    app.log(`ACC 校正完成（偏移 pitch ${level.pitch.toFixed(2)}°, roll ${level.roll.toFixed(2)}°）`, 'good');
    app.task('acc');
    app.toast('加速度計校正完成', 'good');
    return draw(root, app);
  }
  if (act === 'cg-fwd' || act === 'cg-back') {
    cg.pct = Math.max(15, Math.min(45, cg.pct + (act === 'cg-fwd' ? -3 : 3)));
    cg.msg = ''; return draw(root, app);
  }
  if (act === 'cg-ok') {
    const ok = cgInRange(cg.pct);
    if (!app.build.installed.includes('battery')) return app.toast('先裝上電池再量重心（電池是最重、最常移動的零件）', 'bad');
    if (!ok) {
      cg.bad = true;
      cg.msg = cg.pct > 30 ? `重心在 ${cg.pct}% 翼弦，太後面：機頭會一直想抬、失速後很難救回。把電池往前移。` : `重心在 ${cg.pct}% 翼弦，太前面：要一直拉桿才能平飛，降落時拉不起來。把電池往後移一點。`;
      app.log(`重心檢查未通過：${cg.pct}% 翼弦`, 'bad');
      return draw(root, app);
    }
    app.setBuild({ ...app.build, checks: { ...app.build.checks, cg: true } });
    cg.bad = false; cg.msg = `重心 ${cg.pct}% 翼弦，在 25–30% 範圍內；舵面方向確認：拉桿升降舵上揚、右壓桿右副翼上揚。`;
    app.log(`重心與舵面檢查完成（${cg.pct}% 翼弦）`, 'good');
    app.task('cg');
    app.toast('重心與舵面檢查完成', 'good');
    return draw(root, app);
  }
  if (act === 'gotobuild') return app.goto('build');
  if (act === 'gotosim') return app.goto('sim');
  if (act === 'print-check') return printHtml(`${app.model.name} 通電與起飛前檢查表`, checklistHtml(app));
  const m = mt.motors[i];
  // 被擋下的操作一律在面板內顯示原因與下一步，不可靜默
  if (!app.ready.motors.ok && act !== 'reset') {
    mt.msg = `M${m?.num ?? ''} 無法轉動：${app.ready.motors.reason}`;
    mt.msgBad = true;
    return draw(root, app);
  }
  if (act === 'spin' && !app.power) {
    mt.msg = `M${m.num} 沒有反應：馬達測試需要插上電池（只接 USB 時電調沒有電，馬達不會轉）。請先按下方「插上電池」。`;
    mt.msgBad = true;
    return draw(root, app);
  }
  mt.msgBad = false;
  if (act === 'spin') {
    app.log(`馬達測試：M${m.num} 以 5% 油門轉動`);
    mt.motors.forEach((x) => { x.spinning = false; });
    m.spinning = true; m.asked = true; m.observed = false;
    mt.msg = `馬達 ${m.num}（${posName(m.angle)}）正在轉動，應為${dirName(m.dir)}。觀察中…轉完後再判斷轉向是否正確。`;
    timers.push(setTimeout(() => {
      m.spinning = false; m.observed = true;
      mt.msg = `馬達 ${m.num} 轉完了。和綠色（應有）箭頭比較，實際轉向正確嗎？`;
      draw(root, app);
    }, 2500));
  } else if ((act === 'ok' || act === 'wrong') && (m.spinning || !m.observed)) {
    mt.msg = m.spinning ? `馬達 ${m.num} 還在轉，觀察完再判斷。` : `請先按「轉動」觀察馬達 ${m.num}，再判斷方向。`;
  } else if (act === 'ok' || act === 'wrong') {
    const actuallyWrong = m.reversed && !m.fixed;
    if (act === 'ok' && actuallyWrong) mt.msg = `再看仔細：馬達 ${m.num} 的實際轉向和應有方向相反（紅色箭頭）。`;
    else if (act === 'wrong' && !actuallyWrong) mt.msg = `馬達 ${m.num} 的轉向其實是正確的，不需要反轉。`;
    else if (act === 'ok') { m.verified = true; mt.msg = `馬達 ${m.num} 確認正確。`; }
    else { m.needsFix = true; app.log(`M${m.num} 轉向相反`, 'bad'); mt.msg = `沒錯，馬達 ${m.num} 轉反了。可以在電調設定軟體中反轉方向，或對調任意兩條馬達線。`; }
  } else if (act === 'fix') {
    m.fixed = true; m.needsFix = false; m.asked = false; m.observed = false;
    app.log(`M${m.num} 已設定反轉（電調方向設定）`);
    mt.msg = `已反轉馬達 ${m.num} 的方向，請再轉一次確認。`;
  }
  if (mt.motors.every((x) => x.verified) && !build.checks.motors) {
    app.setBuild({ ...app.build, checks: { ...app.build.checks, motors: true } });
    mt.msg = '全部馬達轉向正確，馬達測試通過！拔下電池後就可以裝上螺旋槳了。';
    app.log('馬達方向測試通過', 'good');
    app.task('motors');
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
    ${build.checks.smoke && model.soccerStrict ? `<p class="hint">待機電流 ${model.avionicsA.toFixed(2)} A 怎麼來：馬達不轉時，飛控＋接收機約 0.15 A，加上 LED 燈條 ${model.rules.minLeds + model.rules.rearLeds} 顆亮隊伍單色約 ${((model.rules.minLeds + model.rules.rearLeds) * model.rules.ledMa / 3000).toFixed(2)} A（教學估計值）。LED 全亮白光時會到約 ${((model.rules.minLeds + model.rules.rearLeds) * model.rules.ledMa / 1000 + 0.15).toFixed(1)} A。若沒開 LED 就超過約 1 A，或電流持續上升、有零件發燙，代表可能短路，應立即斷電檢查。</p>` : ''}
    ${build.checks.smoke && !model.soccerStrict ? `<p class="hint">待機電流 ${model.avionicsA.toFixed(2)} A 是馬達不轉時飛控、接收機${model.parts.some((p) => p.cat === 'vtx') ? '、圖傳' : ''}${model.parts.some((p) => p.cat === 'gps') ? '、GPS' : ''}等電子設備的耗電（教學估計值）。若明顯高出很多（例如超過 2 倍）或持續上升，代表可能有短路或零件發熱，應立即斷電檢查。</p>` : ''}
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
    ${ready.motors.ok ? '' : `<div class="warn-box block-box"><span>${ready.motors.reason}</span>${blockActions(app)}</div>`}
    ${ready.motors.ok && !app.power ? '<div class="warn-box block-box"><span>電池未插上：馬達測試需要通電。</span><button class="btn small" data-act="plug">插上電池</button></div>' : ''}
    <div class="motor-test ${ready.motors.ok ? '' : 'disabled'}">
      <div class="drone-stage small">${droneSvg(model, { installed: build.installed, sel: app.sel, size: 280, showDirs: true, motorState })}</div>
      <div class="motor-list">
        ${mt.motors.map((m, i) => `<div class="motor-item ${m.verified ? 'done' : ''}">
          <span>M${m.num} · ${posName(m.angle)}${m.level ? (m.level === 'top' ? '（上）' : '（下）') : ''} · ${m.dir}</span>
          ${m.verified ? '<span class="ok">✓</span>' : `
            <button class="btn small" data-act="spin" data-i="${i}" ${m.spinning || (model.soccerStrict && !ready.motors.ok) ? 'disabled' : ''}>${m.observed ? '再轉一次' : '轉動'}</button>
            ${m.spinning ? '<button class="btn small ghost" disabled>觀察中…</button>' : m.observed && !m.needsFix ? `<button class="btn small ghost" data-act="ok" data-i="${i}">正確</button><button class="btn small ghost" data-act="wrong" data-i="${i}">相反</button>` : ''}
            ${m.needsFix ? `<button class="btn small warn" data-act="fix" data-i="${i}">反轉方向</button>` : ''}`}
        </div>`).join('')}
      </div>
    </div>
    <p class="msg ${mt.msgBad ? 'bad' : ''}" aria-live="polite">${mt.msg || '綠色箭頭為應有轉向；轉動後若出現紅色箭頭表示接反。'}</p>`;

  drawPowerAcc(root, app);
  const items = [
    ['所有零件安裝完成', app.stats.complete],
    ['冒煙測試通過', build.checks.smoke],
    ['馬達方向測試通過', build.checks.motors],
    ['加速度計已校正', build.checks.acc],
    ...(model.wing ? [['重心在主翼前緣後 25–30% 翼弦、舵面方向正確', !!build.checks.cg]] : []),
    ['螺旋槳已安裝且方向正確', build.installed.includes('props')],
    ...(ready.gates
    ? [[model.rules ? `規則合格（FAI ${model.rules.cls}）` : '零件相容（槳徑、機架）', ready.gates.rules.ok], ['電系安全（無過載、電壓額定相符、配電足夠）', ready.gates.power.ok]]
    : [['設計計算無過載警告', app.report.warnings.filter((w) => !w.advisory).length === 0]]),
  ];
  root.querySelector('#preflight').innerHTML = `
    <div class="panel-head"><h3>4. 起飛前檢查</h3>${badge(ready.fly.ok)}</div>
    <ul class="checklist">${items.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✓' : '○'} ${t}</li>`).join('')}</ul>
    ${ready.gates
    ? (!ready.gates.rules.ok || !ready.gates.power.ok ? `<p class="warn-box">${[ready.gates.rules, ready.gates.power].filter((g) => !g.ok).map((g) => g.reason).join('<br>')}<br>回設計計算機換零件後再試。</p>` : app.report.warnings.length ? `<p class="hint">設計計算機有 ${app.report.warnings.length} 項提醒（不影響${model.rules ? '上場' : '起飛'}）。</p>` : '')
    : app.report.warnings.length ? `<p class="warn-box">設計計算機有 ${app.report.warnings.length} 項警告，仍可試飛，但實機可能過熱或損壞。</p>` : ''}
    <div class="btn-row"><button class="btn" data-act="gotosim" ${ready.fly.ok ? '' : 'disabled'}>前往模擬飛行</button>${ready.fly.ok ? '' : `<span class="muted">${ready.fly.reason}</span>`}</div>
    <div class="btn-row export-row"><button class="btn small ghost" data-act="print-check">🖨 列印紙本檢查表（實機用）</button></div>`;
}

/** 固定翼重心的合理範圍：主翼前緣後方 25–30% 翼弦（教練機）。 */
export function cgInRange(pct) { return pct >= 25 && pct <= 30; }

function drawCg(root, app) {
  const el = root.querySelector('#cg');
  if (!el) return;
  const ok = cgInRange(cg.pct);
  el.innerHTML = `
    <div class="panel-head"><h3>重心與舵面檢查（固定翼）</h3>${badge(!!app.build.checks.cg)}</div>
    <p>固定翼起飛前一定要量重心（CG）：用手指頂在主翼下方，機體要剛好水平或機頭稍微朝下。這台的合理範圍是<strong>主翼前緣後方 25–30% 翼弦</strong>，靠前後移動電池調整。最後確認舵面方向：拉桿升降舵上揚、右壓桿右副翼上揚、右打方向舵往右。</p>
    <div class="cg-bar" role="img" aria-label="重心位置 ${cg.pct}% 翼弦"><span class="cg-ok" style="left:25%;width:5%"></span><span class="cg-dot ${ok ? 'ok' : 'bad'}" style="left:${cg.pct}%"></span></div>
    <div class="meter-row"><div class="meter"><span>重心位置</span><strong class="${ok ? 'good' : 'bad'}">${cg.pct}% 翼弦</strong></div></div>
    <div class="btn-row">
      <button class="btn ghost" data-act="cg-fwd">電池往前移</button>
      <button class="btn ghost" data-act="cg-back">電池往後移</button>
      <button class="btn" data-act="cg-ok">確認重心與舵面</button>
    </div>
    ${cg.msg ? `<p class="msg ${cg.bad ? 'bad' : ''}">${cg.msg}</p>` : ''}`;
}

function drawPowerAcc(root, app) {
  drawCg(root, app);
  const { build, ready } = app;
  root.querySelector('#power').innerHTML = `
    <div class="panel-head"><h3>電池</h3><span class="badge ${app.power ? 'warn' : ''}">${app.power ? '已插上' : '已拔下'}</span></div>
    <p>冒煙測試通過、拿掉限流器後，才直接插電池。馬達測試與加速度計校正都需要通電；<strong>裝或拆螺旋槳前一定要先拔電池</strong>。</p>
    <div class="power-plug ${app.power ? 'on' : ''}" aria-hidden="true"><span class="plug-a">${mainPowerSpec(app.model, app.report).connector}</span><span class="plug-gap"></span><span class="plug-b">電池</span></div>
    <div class="btn-row"><button class="btn ${app.power ? 'warn' : ''}" data-act="plug" ${build.checks.smoke ? '' : 'disabled'}>${app.power ? '拔下電池' : '插上電池'}</button>
      ${build.checks.smoke ? '' : '<span class="muted">先完成冒煙測試</span>'}</div>`;
  const tilt = Math.hypot(level.pitch, level.roll);
  const bx = 60 + Math.max(-40, Math.min(40, level.roll * 6)), by = 60 + Math.max(-40, Math.min(40, level.pitch * 6));
  root.querySelector('#acc').innerHTML = `
    <div class="panel-head"><h3>3. 加速度計校正</h3>${badge(build.checks.acc)}</div>
    ${app.model.soccerStrict
    ? '<p>自穩（Angle）模式靠加速度計判斷「哪邊是下面」，放開搖桿才會自動改平。把整顆球放在水平面上（球籠底部的平面朝下）、保持不動再校正（Betaflight：設定頁的 Calibrate Accelerometer）。這台沒有氣壓計，比賽也禁止自動定高，所以不需要做定高設定。</p>'
    : '<p>自穩與定高模式靠加速度計判斷「哪邊是下面」。把機體放在水平面上、保持不動再校正（Betaflight：設定頁的 Calibrate Accelerometer；ArduPilot：Accel Calibration）。</p>'}
    ${ready.acc.ok ? '' : `<p class="warn-box">${ready.acc.reason}</p>`}
    <div class="level-row">
      <svg viewBox="0 0 120 120" class="bubble" role="img" aria-label="水平儀，傾斜 ${tilt.toFixed(1)} 度">
        <circle cx="60" cy="60" r="54" class="bub-bg"/><circle cx="60" cy="60" r="14" class="bub-ring"/>
        <circle cx="${bx}" cy="${by}" r="10" class="bub ${tilt > 2 ? 'off' : ''}"/>
      </svg>
      <div class="meter-row"><div class="meter"><span>Pitch</span><strong>${level.pitch.toFixed(1)}°</strong></div>
        <div class="meter"><span>Roll</span><strong>${level.roll.toFixed(1)}°</strong></div>
        <div class="meter"><span>傾斜</span><strong class="${tilt > 2 ? 'bad' : 'good'}">${tilt.toFixed(1)}°</strong></div></div>
    </div>
    <div class="btn-row">
      <button class="btn ghost" data-act="level">放到水平桌面</button>
      <button class="btn ghost" data-act="tilt">碰歪一點</button>
      <button class="btn" data-act="acc" ${ready.acc.ok ? '' : 'disabled'}>校正加速度計</button>
    </div>
    ${level.msg ? `<p class="msg ${level.bad ? 'bad' : ''}">${level.msg}</p>` : ''}`;
}

/** 馬達測試被擋時的下一步按鈕。 */
function blockActions(app) {
  const { build } = app;
  if (build.installed.includes('props')) {
    return app.power
      ? '<button class="btn small warn" data-act="plug">1. 拔下電池</button><button class="btn small ghost" data-act="gotobuild">2. 回組裝頁拆槳</button>'
      : '<button class="btn small" data-act="gotobuild">回組裝頁拆下螺旋槳</button>';
  }
  if (!app.ready.smoke.ok) return '<button class="btn small" data-act="gotobuild">前往組裝</button>';
  return '';
}

function badge(ok) { return `<span class="badge ${ok ? 'good' : ''}">${ok ? '通過' : '未完成'}</span>`; }

/** 實機用的紙本檢查表：依機型的馬達配置、接頭與步驟產生，空格讓學生打勾簽名。 */
function checklistHtml(app) {
  const { model, report } = app;
  const pw = mainPowerSpec(model, report);
  const motors = motorLayout(model);
  const box = (t) => `<li><span class="box"></span>${esc(t)}</li>`;
  return `<p>機型：${esc(model.name)}　學生：＿＿＿＿＿＿　日期：＿＿＿＿＿＿</p>
  <h2>1. 組裝後、第一次通電前</h2><ul style="list-style:none;padding:0">
    ${box('所有螺絲鎖緊（馬達螺絲長度不可頂到線圈）')}${box('焊點無短路、無冷焊，正負極已用三用電表量過不導通')}
    ${box('螺旋槳尚未安裝')}${box(`主電源接頭 ${pw.connector}、${pw.awg} AWG 線材已確認`)}${box('串接限流器（smoke stopper）')}</ul>
  <h2>2. 冒煙測試</h2><ul style="list-style:none;padding:0">${box(`接上限流器插電，限流器未觸發；待機電流約 ${model.avionicsA.toFixed(2)} A`)}${box('無異味、無冒煙、無零件發燙')}</ul>
  <h2>3. 馬達方向測試（拆槳）</h2>
  <table><thead><tr><th>馬達</th><th>位置</th><th>應有轉向</th><th>實際轉向</th><th>確認</th></tr></thead><tbody>
    ${motors.map((m) => `<tr><td>M${m.num}</td><td>${esc(posName(m.angle))}${m.level ? (m.level === 'top' ? '（上）' : '（下）') : ''}</td><td>${m.dir}</td><td></td><td><span class="box"></span></td></tr>`).join('')}
  </tbody></table>
  <h2>4. 校正與設定</h2><ul style="list-style:none;padding:0">${box('加速度計已在水平面校正')}${box('韌體參數已寫入並存檔（電池容量、低電壓保護、失控保護）')}${box('遙控器搖桿方向、開關、解鎖動作已確認')}</ul>
  <h2>5. 起飛前</h2><ul style="list-style:none;padding:0">${box('拔電池後依轉向安裝正反槳，槳帽鎖緊')}${box('電池充滿、固定帶確實')}${box('場地淨空、人員在安全距離外')}${box('先低空懸停確認，再進行任務')}</ul>
  <p>指導老師簽名：＿＿＿＿＿＿＿＿</p>`;
}
