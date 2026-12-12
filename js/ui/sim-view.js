import { createSim, step, arm, toggleTransition, forwardVec, FLIGHT_MODES, flightModeOf, setFlightMode, cycleFlightMode, setWind } from '../sim/flight.js';
import { makeCamera, buildScene, drawWorld, drawDrone, drawOsd, drawRaceOsd, drawMatchOsd } from '../sim/render.js';
import { createRace, updateRace, lapTime, nextGateBearing } from '../sim/race.js';
import { soccerArena, containInArena, createMatch, updateMatch, teamSetup } from '../sim/arena.js';
import { mountSticks } from './touch-sticks.js';
import { fullWeight, designFor } from '../build.js';
import { SIM_MEDIA } from '../data/media.js';
import { creditHtml } from './credit.js';
import { mountInstruments, simInstrumentValues } from './instruments.js';
import { tasksFor, progress } from '../practice.js';

let raf = 0;
const BEST_KEY = 'dronedesign-race-best';
const loadBest = () => { try { return JSON.parse(localStorage.getItem(BEST_KEY)) ?? {}; } catch { return {}; } };
const saveBest = (b) => { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch { /* 私密模式忽略 */ } };
// 預設：觸控裝置（手機、平板）自動顯示虛擬搖桿
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let sticksOn = COARSE;
let cleanup = [];

export function destroy() {
  cancelAnimationFrame(raf);
  cleanup.forEach((f) => f());
  cleanup = [];
}

const KEYMAP = {
  KeyW: 'thrUp', KeyS: 'thrDown', KeyA: 'yawL', KeyD: 'yawR',
  ArrowUp: 'fwd', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  KeyI: 'fwd', KeyK: 'back', KeyJ: 'left', KeyL: 'right',
};

let team = 'red';
const arena0 = (model) => (model.rules ? soccerArena(model) : null);

export function render(root, app) {
  destroy();
  const { model } = app;
  // F9A-B：室內足球場、只有自穩／手動（FAI 禁止自動高度修正）、沒有風與競速門，改成比賽模式
  const strict = !!model.soccerStrict;
  // 依韌體與感測器：沒有氣壓計（或規則禁止定高）就沒有定高模式；室內機型沒有風
  const noAlt = strict || !!model.noBaro;
  const indoor = strict || !!model.indoor;
  const modes = noAlt ? FLIGHT_MODES.filter((m) => m.id !== 'althold') : FLIGHT_MODES;
  const ready = app.ready.fly;
  if (!ready.ok) {
    root.innerHTML = `<section class="panel sim-locked">
      <h3>還不能起飛</h3>
      <p>${ready.reason}</p>
      <p class="muted">流程：組裝除螺旋槳外的零件 → 冒煙測試 → 馬達方向測試（不裝槳）→ 裝上螺旋槳 → 起飛。</p>
      <div class="btn-row"><button class="btn" data-go="build">前往組裝</button><button class="btn ghost" data-go="checks">前往通電檢查</button></div>
    </section>`;
    root.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) app.goto(g.dataset.go); });
    return;
  }

  root.innerHTML = `<div class="sim-layout">
    <div class="sim-main">
      <div class="sim-canvas-wrap"><canvas id="sim" tabindex="0" aria-label="飛行模擬畫面（點一下後可用鍵盤操作）"></canvas>
        <div class="sim-msg" id="simmsg"></div>
        ${COARSE ? '' : '<div class="sim-focus" id="simfocus">點一下畫面，就能用鍵盤（空白鍵解鎖）操作</div>'}</div>
      <section class="panel race-board" id="raceboard" hidden></section>
      <section class="panel sim-inst" aria-label="飛行儀表板">
        <div class="gauges" id="siminst"></div>
      </section>
    </div>
    <aside class="panel sim-side">
      <div class="btn-row wrap">
        <button class="btn" data-act="arm">解鎖／上鎖</button>
        <button class="btn ghost" data-act="view">視角：<span id="viewname">第三人稱</span></button>
        ${model.vtol ? '<button class="btn warn" data-act="trans">轉換（T）</button>' : ''}
        <button class="btn ghost" data-act="reset">重置</button>
      </div>
      <div><span class="muted">飛行模式（H 切換）</span>
        <div class="mode-row" id="modes">${modes.map((m) => `<button class="btn ghost" data-mode="${m.id}">${m.label}</button>`).join('')}</div></div>
      <div class="btn-row wrap">
        ${strict ? `<button class="btn ghost" data-act="match">比賽：<span id="matchname">關</span></button>
        <button class="btn ghost" data-act="team">隊伍：<span id="teamname"></span></button>` : `<button class="btn ghost" data-act="race">競速：<span id="racename">關</span></button>
        ${indoor ? '' : '<button class="btn ghost" data-act="wind">風：<span id="windname">關</span></button>'}`}
        <button class="btn ghost" data-act="sticks">觸控搖桿：<span id="stickname"></span></button>
      </div>
      <label class="field"><span>油門 <strong id="thrval"></strong></span><input type="range" id="thr" min="0" max="100" step="1" /></label>
      <table class="keys">
        <tr><td><kbd>W</kbd>／<kbd>S</kbd></td><td>油門（輕點 ±5%，按住連續）</td></tr>
        <tr><td><kbd>A</kbd>／<kbd>D</kbd></td><td>偏航（轉向）</td></tr>
        <tr><td><kbd>↑↓←→</kbd> 或 <kbd>IJKL</kbd></td><td>俯仰／橫滾</td></tr>
        <tr><td><kbd>空白</kbd></td><td>解鎖／上鎖</td></tr>
        <tr><td><kbd>X</kbd></td><td>油門歸零</td></tr>
        <tr><td><kbd>V</kbd>／<kbd>R</kbd></td><td>視角／重置</td></tr>
        ${strict ? `<tr><td><kbd>H</kbd></td><td>飛行模式：自穩 ⇄ 手動（比賽禁止定高）</td></tr>
        <tr><td><kbd>G</kbd>／<kbd>C</kbd></td><td>比賽開始／換隊伍</td></tr>` : `<tr><td><kbd>H</kbd></td><td>飛行模式：定高 → 自穩 → 手動</td></tr>
        <tr><td><kbd>G</kbd>／<kbd>B</kbd></td><td>競速計圈／風</td></tr>`}
        ${model.vtol ? '<tr><td><kbd>T</kbd></td><td>多旋翼 ⇄ 固定翼轉換</td></tr>' : ''}
      </table>
      <div class="sim-tasks" id="simtasks" aria-live="polite"></div>
      <div class="telemetry" id="tele"></div>
      <p class="hint" id="modehint"></p>
      ${model.wing ? `<p class="hint">固定翼：解鎖後油門推到 80% 以上沿跑道滑跑，速度超過約 ${Math.round(model.wing.stallSpeed * 3.6 * 1.2)} km/h 再拉桿（↓）起飛。搖桿是 FBWA 模式：放開自動改平；左右壓坡度轉彎。降落時收油門、以小角度下滑，接地下降率要低於 2.5 m/s。</p>` : ''}
      ${!strict && (noAlt || indoor) ? `<p class="hint">這台${noAlt ? '沒有氣壓計，所以沒有「定高」模式（Angle 要自己用油門維持高度）' : ''}${noAlt && indoor ? '；' : ''}${indoor ? '是室內機型，所以不開風' : ''}。</p>` : ''}
      ${model.layout === 'heli' ? '<p class="hint">直升機：主旋翼改變螺距產生升力，尾旋翼抵消反扭力。操作方式與多旋翼相同（定高／自穩），但主旋翼較大、反應較慢。</p>' : ''}
      ${strict ? `<p class="hint">F9A-B 比賽：你是前鋒，球籠 LED 亮<strong>對方隊伍的顏色</strong>。從己方底線的起飛區出發，整顆球（${model.rules.cageMm / 10} cm）要完全穿過對方球門圈（內徑 ${model.rules.ringInnerCm} cm，離圈心 ${((model.rules.ringInnerCm - model.rules.cageMm / 10) / 2).toFixed(0)} cm 內）才算進球；進球後要先飛回己方半場才能再得分。一局 3 分鐘。</p>` : ''}
      ${model.vtol ? '<p class="hint">VTOL：先定高爬升到 10 m 以上再按 T 轉換，空速超過失速速度 1.2 倍後升力馬達停轉。</p>' : ''}
      ${Object.values(SIM_MEDIA).map((m) => `<p class="sim-credit">${creditHtml(m, m.label ?? '素材')}</p>`).join('')}
    </aside>
  </div>`;

  const canvas = root.querySelector('#sim');
  const ctx = canvas.getContext('2d');
  const scene = buildScene(model);
  const design = designFor(model, app.sel);
  const mass = fullWeight(model, app.sel);
  let ts = arena0(model) ? teamSetup(arena0(model), team) : null;
  const placeAtStart = (sm) => { if (strict && ts) { sm.pos = [...ts.start]; sm.yaw = ts.yaw; sm.ledColor = ts.led; } return sm; };
  let sim = placeAtStart(createSim(model, design, mass, noAlt ? { flightMode: 'angle' } : {}));
  let match = null;
  const gates = scene.filter((o) => o.type === 'gate' || o.type === 'ring');
  const arena = model.rules ? soccerArena(model) : null;
  let netMsg = false;
  let race = null;
  const best = loadBest();
  let fpv = false;
  const keys = new Set();
  const camState = { yaw: sim.yaw };
  let msgTimer;

  const say = (m) => {
    const el = root.querySelector('#simmsg');
    el.textContent = m; el.classList.add('show');
    clearTimeout(msgTimer); msgTimer = setTimeout(() => el.classList.remove('show'), 1800);
  };
  // 練習任務的飛行紀錄
  let tr = { air: { althold: 0, angle: 0, acro: 0 }, windAir: 0, flown: 0, maxDist: 0, crashed: false, spray: 0 };
  const track = (dt) => {
    if (sim.crashed && !tr.crashed) { tr.crashed = true; app.log(`墜毀：${sim.crashReason}`, 'bad'); }
    const airborne = sim.armed && sim.pos[1] > 0.3;
    if (airborne) {
      const m = flightModeOf(sim);
      tr.air[m] += dt; tr.flown += dt;
      if (sim.wind.on) tr.windAir += dt;
      tr.maxDist = Math.max(tr.maxDist, Math.hypot(sim.pos[0], sim.pos[2]));
      if (tr.air.althold >= 20) app.task('hover');
      if (tr.air.angle >= 20) app.task('angle');
      if (sim.acro && (Math.abs(sim.roll) > 2.6 || Math.abs(sim.pitch) > 2.6)) app.task('flip');
      if (tr.windAir >= 30) app.task('wind');
      if (sim.mode === 'fw') app.task(model.wing ? 'takeoff' : 'fw');
      // 噴灑作業：定高 2–4 m、地速 2–6 m/s 連續飛 50 m（一行噴灑）；離開條件就重新累計
      const gs = Math.hypot(sim.vel[0], sim.vel[2]);
      if (flightModeOf(sim) === 'althold' && sim.pos[1] >= 2 && sim.pos[1] <= 4 && gs >= 2 && gs <= 6) tr.spray += gs * dt; else tr.spray = 0;
      if (tr.spray >= 50) app.task('spray');
    }
    if (!sim.armed && !sim.crashed && sim.pos[1] <= 0 && tr.flown > 5) {
      app.task('land');
      if (tr.maxDist > 100 && Math.hypot(sim.pos[0], sim.pos[2]) < 15) app.task('far');
      app.log(`降落上鎖：飛行 ${tr.flown.toFixed(0)} 秒、最遠 ${tr.maxDist.toFixed(0)} m、用電 ${Math.round(sim.mAh)} mAh`);
      tr.flown = 0; tr.maxDist = 0;
    }
  };
  // 模擬頁內的即時任務進度（不必回任務頁看）
  const drawTasks = () => {
    const done = app.state.tasks ?? {};
    const list = tasksFor(model).filter((t) => t.where === 'sim');
    const p = progress(model, done);
    const timer = { hover: ['althold', 20], angle: ['angle', 20] };
    root.querySelector('#simtasks').innerHTML = `<span class="muted">飛行任務（全部 ${p.done}/${p.total}）</span><ol>${list.map((t) => {
      const tm = timer[t.id];
      const extra = !done[t.id] && tm ? ` <span class="tk-time">${Math.min(tm[1], tr.air[tm[0]]).toFixed(0)}/${tm[1]} 秒</span>`
        : !done[t.id] && t.id === 'wind' ? ` <span class="tk-time">${Math.min(30, tr.windAir).toFixed(0)}/30 秒</span>`
        : !done[t.id] && t.id === 'spray' ? ` <span class="tk-time">${Math.min(50, tr.spray).toFixed(0)}/50 m</span>`
          : !done[t.id] && t.id === 'far' ? ` <span class="tk-time">最遠 ${tr.maxDist.toFixed(0)}/100 m</span>` : '';
      return `<li class="${done[t.id] ? 'ok' : ''}">${done[t.id] ? '✓ ' : ''}${t.text}${extra}</li>`;
    }).join('')}</ol>`;
  };
  const reset = () => {
    tr = { air: { althold: 0, angle: 0, acro: 0 }, windAir: 0, flown: 0, maxDist: 0, crashed: false, spray: 0 };
    sim = placeAtStart(createSim(model, design, mass, { flightMode: flightModeOf(sim), wind: sim.wind.on, windSeed: Math.floor(Math.random() * 1000) }));
    if (race) race = createRace(gates);
    if (match) match = createMatch(arena, team);
    camState.yaw = sim.yaw; say('已重置'); refresh();
  };
  const refresh = () => {
    const cur = flightModeOf(sim);
    root.querySelectorAll('[data-mode]').forEach((b) => { const on = b.dataset.mode === cur; b.classList.toggle('ghost', !on); b.setAttribute('aria-pressed', on); b.disabled = sim.mode !== 'hover'; });
    root.querySelector('#modehint').textContent = model.wing ? '固定翼 FBWA：搖桿控制坡度與爬升角，放開自動改平；油門直接控制馬達。' : FLIGHT_MODES.find((m) => m.id === cur).hint;
    if (strict) {
      root.querySelector('#matchname').textContent = match ? (match.over ? '結束' : '進行中') : '關';
      root.querySelector('#teamname').textContent = `${ts.name}（燈色${ts.ledName}）`;
    } else {
      root.querySelector('#racename').textContent = race ? '開' : '關';
      const wn = root.querySelector('#windname');
      if (wn) wn.textContent = sim.wind.on ? `${sim.wind.speed.toFixed(1)} m/s` : '關';
    }
    root.querySelector('#stickname').textContent = sticksOn ? '開' : '關';
    sticks.setVisible(sticksOn);
    renderBoard();
  };
  let lastMode = null;
  const logMode = () => { const m = flightModeOf(sim); if (m !== lastMode) { lastMode = m; app.log(`飛行模式：${FLIGHT_MODES.find((x) => x.id === m).osd}`); } };
  const renderBoard = () => {
    const el = root.querySelector('#raceboard');
    if (strict) {
      el.hidden = !match;
      if (!match) return;
      const t = Math.max(0, match.timeLeft);
      el.innerHTML = `<h3>F9A-B 比賽（一局 ${match.setSec / 60} 分鐘）</h3>
        <p class="muted">${match.name}：從己方起飛區出發，往${match.dir > 0 ? '藍隊' : '紅隊'}底線方向穿過對方球門圈（${match.dir > 0 ? '藍' : '紅'}色圈）。只有前鋒能得分；進球後要先回己方半場（過中線）。</p>
        <div>進球：<strong>${match.score}</strong>　剩餘時間：<strong>${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}</strong>${match.posts ? `　擦框：${match.posts} 次` : ''}${match.needReturn ? '　<span class="bad">先回己方半場</span>' : ''}</div>
        ${match.over ? `<p><strong>本局結束：進球 ${match.score}。</strong>一場比賽三局、先贏兩局者勝；局間約 2–3 分鐘可以換電池。</p>` : ''}`;
      return;
    }
    el.hidden = !race;
    if (!race) return;
    const b = best[model.id];
    el.innerHTML = `<h3>穿越門競速</h3>
      <p class="muted">依序穿過 ${gates.length} 個門（下一個門是綠色，畫面右上角的箭頭指向它）。穿過第 1 個門開始計時，繞完一圈回到第 1 個門算一圈。</p>
      <div>本機型最佳：<strong>${b != null ? `${b.toFixed(2)} 秒` : '—'}</strong>${race.missed ? `　擦框／沒穿過：${race.missed} 次` : ''}</div>
      ${race.laps.length ? `<ol>${race.laps.map((t) => `<li>${t.toFixed(2)} 秒${t === race.best ? '（本次最佳）' : ''}</li>`).join('')}</ol>` : ''}`;
  };
  const actions = {
    arm: () => { const m = arm(sim); say(m); app.log(m === '已解鎖' ? `ARMED（${FLIGHT_MODES.find((x) => x.id === flightModeOf(sim)).osd}）` : m === '已上鎖' ? 'DISARMED' : `解鎖被拒：${m}`, m === '已解鎖' || m === '已上鎖' ? '' : 'bad'); },
    view: () => { fpv = !fpv; root.querySelector('#viewname').textContent = fpv ? 'FPV 第一人稱' : '第三人稱'; },
    mode: () => { say(noAlt ? setFlightMode(sim, flightModeOf(sim) === 'angle' ? 'acro' : 'angle') : cycleFlightMode(sim)); logMode(); refresh(); },
    match: () => {
      match = match ? null : createMatch(arena, team);
      if (match) { sim = placeAtStart(createSim(model, design, mass, { flightMode: flightModeOf(sim) })); camState.yaw = sim.yaw; }
      say(match ? `比賽開始：${match.name}，攻對方球門` : '比賽關閉'); app.log(match ? `比賽開始（${match.name}）` : '比賽結束'); refresh();
    },
    team: () => {
      team = team === 'red' ? 'blue' : 'red';
      ts = teamSetup(arena, team);
      if (match) match = createMatch(arena, team);
      if (!sim.armed) { sim = placeAtStart(createSim(model, design, mass, { flightMode: flightModeOf(sim) })); camState.yaw = sim.yaw; }
      else sim.ledColor = ts.led;
      say(`換成${ts.name}：燈色${ts.ledName}`); refresh();
    },
    race: () => {
      race = race ? null : createRace(gates);
      say(race ? '競速開始：先穿過亮綠色的門' : '競速關閉'); app.log(race ? '競速模式開啟' : '競速模式關閉'); refresh();
    },
    wind: () => { if (indoor) return; const m = setWind(sim, !sim.wind.on); say(m); app.log(m); refresh(); },
    sticks: () => { sticksOn = !sticksOn; refresh(); },
    trans: () => { const m = toggleTransition(sim); say(m); app.log(`VTOL：${m}`); },
    reset,
    cut: () => sim.throttle.set(0),
  };

  const onKey = (e, down) => {
    if (e.target.matches('input, select, textarea') && e.target.id !== 'thr') return;
    const k = KEYMAP[e.code];
    const now = performance.now() / 1000;
    if (k) {
      e.preventDefault();
      if (down) {
        keys.add(k);
        if (k === 'thrUp') sim.throttle.press('up', now);
        if (k === 'thrDown') sim.throttle.press('down', now);
      } else {
        keys.delete(k);
        if (k === 'thrUp') sim.throttle.release('up');
        if (k === 'thrDown') sim.throttle.release('down');
      }
      return;
    }
    if (!down || e.repeat) return;
    // 焦點在按鈕上時，空白鍵交給按鈕本身，避免「按鈕＋解鎖」重複觸發
    if (e.code === 'Space' && e.target.closest?.('button, a, select')) return;
    const map = strict ? { Space: 'arm', KeyV: 'view', KeyH: 'mode', KeyR: 'reset', KeyX: 'cut', KeyG: 'match', KeyC: 'team' }
      : { Space: 'arm', KeyV: 'view', KeyH: 'mode', KeyR: 'reset', KeyX: 'cut', KeyT: 'trans', KeyG: 'race', KeyB: 'wind' };
    if (map[e.code] && (map[e.code] !== 'trans' || model.vtol)) { e.preventDefault(); actions[map[e.code]](); }
  };
  const kd = (e) => onKey(e, true), ku = (e) => onKey(e, false);
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  const blur = () => { keys.clear(); sim.throttle.release('up'); sim.throttle.release('down'); };
  window.addEventListener('blur', blur);
  cleanup.push(() => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); clearTimeout(msgTimer); });

  root.addEventListener('click', (e) => {
    const m = e.target.closest('[data-mode]')?.dataset.mode;
    if (m) { say(setFlightMode(sim, m)); logMode(); refresh(); canvas.focus({ preventScroll: true }); return; }
    const a = e.target.closest('[data-act]')?.dataset.act; if (a) { actions[a](); canvas.focus({ preventScroll: true }); }
  });
  const sticks = mountSticks(root.querySelector('.sim-canvas-wrap'), {
    getThrottle: () => sim.throttle.value,
    setThrottle: (v) => sim.throttle.set(v),
  });
  cleanup.push(() => sticks.destroy());
  refresh();
  const thr = root.querySelector('#thr');
  thr.addEventListener('input', () => sim.throttle.set(thr.value / 100));

  const focusTip = root.querySelector('#simfocus');
  if (focusTip) {
    const upd = () => focusTip.classList.toggle('hide', document.activeElement === canvas);
    canvas.addEventListener('focus', upd); canvas.addEventListener('blur', upd);
    focusTip.addEventListener('click', () => canvas.focus({ preventScroll: true }));
    setTimeout(upd, 0);
  }
  const resize = () => {
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.width * 9 / 16 * dpr);
    canvas.style.height = `${r.width * 9 / 16}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  // 以容器實際寬度為準（版面在載入後才變窄時也能跟著縮放，不會只畫半邊）
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas.parentElement); else window.addEventListener('resize', resize);
  cleanup.push(() => { ro?.disconnect(); window.removeEventListener('resize', resize); });

  const drawInst = mountInstruments(root.querySelector('#siminst'));

  let last = performance.now();
  let acc = 0;
  let teleT = 0;
  const DT = 1 / 120;
  const frame = (tms) => {
    const dtReal = Math.min(0.1, (tms - last) / 1000);
    last = tms;
    const now = tms / 1000;
    sim.throttle.update(dtReal, now);
    const input = {
      pitch: (keys.has('fwd') ? 1 : 0) - (keys.has('back') ? 1 : 0),
      roll: (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0),
      yaw: (keys.has('yawR') ? 1 : 0) - (keys.has('yawL') ? 1 : 0),
    };
    if (sticksOn) {
      const c = (v) => Math.max(-1, Math.min(1, v));
      input.pitch = c(input.pitch + sticks.input.pitch);
      input.roll = c(input.roll + sticks.input.roll);
      input.yaw = c(input.yaw + sticks.input.yaw);
    }
    acc += dtReal;
    while (acc >= DT) {
      const prev = [...sim.pos];
      const wasMode = sim.mode;
      step(sim, input, DT);
      if (arena && containInArena(sim, arena, model.rules.cageMm / 2000) && !netMsg) { netMsg = true; say('撞到圍網，球籠保護了機體'); setTimeout(() => { netMsg = false; }, 2500); }
      acc -= DT;
      if (wasMode !== sim.mode) { refresh(); app.log(`VTOL 模式：${sim.mode === 'fw' ? '固定翼巡航' : sim.mode === 'transition' ? '轉換中' : '多旋翼'}`); }
      track(DT);
      if (match && sim.armed && !sim.crashed) {
        const ev = updateMatch(match, prev, sim.pos, model.rules.cageMm / 2000, DT);
        if (ev) {
          say(ev);
          if (/^進球！/.test(ev)) { app.log(`比賽：${ev}`, 'good'); app.task('goal'); if (match.score >= 3) app.task('goal3'); }
          if (/本局結束/.test(ev)) app.log(ev);
          renderBoard(); refresh();
        }
      }
      if (race && sim.armed) {
        const ev = updateRace(race, prev, sim.pos, sim.time);
        if (ev) {
          say(ev);
          if (/圈/.test(ev)) {
            app.log(`競速：${ev}`, 'good');
            app.task('lap');
            if (race.laps[race.laps.length - 1] < 25) app.task('lap20');
          }
          if (race.best != null && (best[model.id] == null || race.best < best[model.id])) { best[model.id] = race.best; saveBest(best); }
          renderBoard();
        }
      }
    }

    const w = canvas.clientWidth, h = canvas.clientHeight;
    let cam;
    if (fpv) {
      const tilt = ((model.sim?.fpvTilt ?? 20) * Math.PI) / 180;
      cam = makeCamera([sim.pos[0], sim.pos[1] + 0.05, sim.pos[2]], sim.yaw, sim.pitch - tilt, sim.roll, 110, w, h);
    } else {
      const size = Math.max(0.15, model.wheelbase / 1000);
      // F9A-B：鏡頭貼近（球場只有 6 × 3 m，鏡頭不要跑到圍網外）
      const dist = strict ? 0.75 : 1.2 + size * 5, height = strict ? 0.35 : 0.4 + size * 3.2;
      let dy = sim.yaw - camState.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      camState.yaw += dy * Math.min(1, dtReal * 3);
      const f = forwardVec(camState.yaw);
      const cpos = [sim.pos[0] - f[0] * dist, Math.max(0.3, sim.pos[1] + height), sim.pos[2] - f[2] * dist];
      const pitch = Math.atan2(cpos[1] - sim.pos[1], dist) * 0.8;
      cam = makeCamera(cpos, camState.yaw, pitch, 0, 70, w, h);
    }
    drawWorld(ctx, cam, scene, sim, { terrain: strict ? 'indoor' : model.id === 'agri' ? 'crop' : 'grass', nextGate: race ? gates[race.next] : null });
    if (!fpv) drawDrone(ctx, cam, sim);
    drawOsd(ctx, w, h, sim, fpv, fpv ? cam : null);
    if (race) drawRaceOsd(ctx, w, h, race, { lapTime: lapTime(race, sim.time), next: nextGateBearing(race, sim.pos, sim.yaw) });
    if (match) drawMatchOsd(ctx, w, h, { ...match, teamName: match.name });
    if (sticksOn) sticks.sync();
    drawInst(simInstrumentValues(sim), dtReal);

    teleT += dtReal;
    if (teleT > 0.15) {
      teleT = 0;
      if (document.activeElement !== thr) thr.value = Math.round(sim.throttle.value * 100);
      drawTasks();
      if (match && !match.over) renderBoard();
      root.querySelector('#thrval').textContent = `${Math.round(sim.throttle.value * 100)}%`;
      const t = sim.telemetry;
      root.querySelector('#tele').innerHTML = `
        <div><span>電池電壓</span><strong>${t.voltage.toFixed(2)} V</strong></div>
        <div><span>壓降 sag</span><strong>${(t.sag ?? 0).toFixed(2)} V</strong></div>
        <div><span>電流</span><strong>${t.current.toFixed(1)} A</strong></div>
        <div><span>剩餘電量</span><strong>${(sim.soc * 100).toFixed(0)}%</strong></div>
        <div><span>推力</span><strong>${(t.thrustG / 1000).toFixed(2)} kg</strong></div>
        <div><span>最高速度</span><strong>${(sim.maxSpeed * 3.6).toFixed(0)} km/h</strong></div>`;
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  canvas.focus({ preventScroll: true });
}
