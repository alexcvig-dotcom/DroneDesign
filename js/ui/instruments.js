// 飛航儀表：水平儀（姿態儀）、高度儀、航向儀、爬升率表。SVG 建一次，之後只改 transform。

const NS = 'http://www.w3.org/2000/svg';
const PX_PER_DEG = 2.4; // 水平儀俯仰刻度：每度幾個單位（表面半徑 88）

/* ---------- 由 MAVLink 訊息挑出儀表數值（純函式，可測試） ---------- */

// latest: 訊息名稱 → 解碼後的 values
export function instrumentValues(latest) {
  const att = latest.ATTITUDE;
  const vfr = latest.VFR_HUD;
  const gpi = latest.GLOBAL_POSITION_INT;
  const deg = (r) => (r * 180) / Math.PI;
  const out = { roll: null, pitch: null, heading: null, alt: null, altSource: null, climb: null, speed: null };
  if (att) { out.roll = deg(att.roll); out.pitch = deg(att.pitch); out.heading = (deg(att.yaw) + 360) % 360; }
  if (gpi) {
    out.alt = gpi.relative_alt / 1000; out.altSource = '相對起飛點';
    out.climb = -gpi.vz / 100;
    if (gpi.hdg !== 0xffff) out.heading = gpi.hdg / 100;
    out.speed = Math.hypot(gpi.vx, gpi.vy) / 100;
  }
  if (vfr) {
    if (out.alt == null) { out.alt = vfr.alt; out.altSource = 'VFR_HUD'; }
    out.climb = vfr.climb;
    out.heading ??= vfr.heading;
    out.speed = vfr.groundspeed;
  }
  return out;
}

// 模擬器狀態 → 儀表數值。模擬器 pitch 正值為機頭朝下，儀表（MAVLink 慣例）為機頭朝上，故取負號。
export function simInstrumentValues(sim) {
  const deg = (r) => (r * 180) / Math.PI;
  return {
    roll: deg(sim.roll),
    pitch: -deg(sim.pitch),
    heading: ((deg(sim.yaw) % 360) + 360) % 360,
    alt: sim.pos[1], altSource: '相對起飛點',
    climb: sim.vel[1],
    speed: Math.hypot(sim.vel[0], sim.vel[2]),
  };
}

// 示範動畫：平滑的轉彎、爬升與下降
export function demoValues(tSec, opts = {}) {
  if (opts.indoor) {
    // 室內球場示範（F9A-B）：高度 0.4–2.6 m（籠高 3 m 內），速度 1–4 m/s
    const roll = 18 * Math.sin(tSec * 0.7) + 4 * Math.sin(tSec * 1.9);
    const pitch = 10 * Math.sin(tSec * 0.5 + 1);
    const alt = 1.5 + 0.9 * Math.sin(tSec * 0.35) + 0.2 * Math.sin(tSec * 1.1);
    const climb = 0.9 * 0.35 * Math.cos(tSec * 0.35) + 0.2 * 1.1 * Math.cos(tSec * 1.1);
    const heading = ((180 + 160 * Math.sin(tSec * 0.25)) % 360 + 360) % 360;
    return { roll, pitch, heading, alt, altSource: '示範（室內球場）', climb, speed: 2.5 + 1.5 * Math.sin(tSec * 0.6) };
  }
  const roll = 25 * Math.sin(tSec * 0.45) + 5 * Math.sin(tSec * 1.3);
  const pitch = 8 * Math.sin(tSec * 0.3 + 1) + 2 * Math.sin(tSec * 1.7);
  const alt = 60 + 45 * Math.sin(tSec * 0.12) + 8 * Math.sin(tSec * 0.5);
  const climb = 45 * 0.12 * Math.cos(tSec * 0.12) + 8 * 0.5 * Math.cos(tSec * 0.5);
  const heading = ((tSec * 9) % 360 + 360) % 360;
  return { roll, pitch, heading, alt, altSource: '示範', climb, speed: 8 + 2 * Math.sin(tSec * 0.4) };
}

/* ---------- SVG 工具 ---------- */

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}
const polar = (r, deg) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];

function bezel(svg, id) {
  el('circle', { r: 98, fill: '#0b0f13', stroke: '#2b3643', 'stroke-width': 3 }, svg);
  const clip = el('clipPath', { id }, el('defs', {}, svg));
  el('circle', { r: 88 }, clip);
  return id;
}

function needle(parent, length, width, color) {
  const g = el('g', {}, parent);
  el('path', { d: `M ${-width / 2} 12 L ${-width / 4} ${-length} L 0 ${-length - 6} L ${width / 4} ${-length} L ${width / 2} 12 Z`, fill: color, stroke: '#000', 'stroke-width': 0.6 }, g);
  return g;
}

/* ---------- 水平儀 ---------- */

function attitude(svg) {
  const clip = bezel(svg, 'clip-att');
  const face = el('g', { 'clip-path': `url(#${clip})` }, svg);
  const horizon = el('g', {}, face);
  el('rect', { x: -300, y: -600, width: 600, height: 600, fill: '#2f7fc8' }, horizon);
  el('rect', { x: -300, y: 0, width: 600, height: 600, fill: '#8a5a2b' }, horizon);
  el('line', { x1: -300, y1: 0, x2: 300, y2: 0, stroke: '#fff', 'stroke-width': 1.6 }, horizon);
  for (let p = -60; p <= 60; p += 5) {
    if (p === 0) continue;
    const y = -p * PX_PER_DEG;
    const w = p % 10 === 0 ? 26 : 12;
    el('line', { x1: -w, y1: y, x2: w, y2: y, stroke: '#fff', 'stroke-width': 1.2 }, horizon);
    if (p % 10 === 0) for (const x of [-w - 10, w + 10]) el('text', { x, y: y + 3.5, fill: '#fff', 'font-size': 9, 'text-anchor': 'middle' }, horizon).textContent = Math.abs(p);
  }
  // 滾轉刻度（固定在錶框）與天空指標（跟著地平線轉）
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const [x1, y1] = polar(88, a); const [x2, y2] = polar(a % 30 === 0 ? 76 : 81, a);
    el('line', { x1, y1, x2, y2, stroke: '#fff', 'stroke-width': a === 0 ? 0 : 1.6 }, svg);
  }
  el('path', { d: 'M 0 -76 L -6 -87 L 6 -87 Z', fill: '#fff' }, svg);
  const rollPtr = el('g', {}, svg);
  el('path', { d: 'M 0 -75 L -6 -65 L 6 -65 Z', fill: '#ffc857' }, rollPtr);
  // 固定的飛機符號
  const plane = el('g', { stroke: '#ffc857', 'stroke-width': 4, 'stroke-linecap': 'round', fill: 'none' }, svg);
  el('path', { d: 'M -52 0 L -18 0 L -10 8 M 52 0 L 18 0 L 10 8' }, plane);
  el('circle', { r: 2.5, fill: '#ffc857', stroke: 'none' }, plane);
  return (v) => {
    const roll = v.roll ?? 0; const pitch = Math.max(-60, Math.min(60, v.pitch ?? 0));
    horizon.setAttribute('transform', `rotate(${-roll}) translate(0 ${pitch * PX_PER_DEG})`);
    rollPtr.setAttribute('transform', `rotate(${-roll})`);
  };
}

/* ---------- 高度儀：長針 100 m 一圈、短針 1000 m 一圈 ---------- */

function altimeter(svg) {
  bezel(svg, 'clip-alt');
  for (let i = 0; i < 50; i++) {
    const a = i * 7.2; const big = i % 5 === 0;
    const [x1, y1] = polar(88, a); const [x2, y2] = polar(big ? 76 : 82, a);
    el('line', { x1, y1, x2, y2, stroke: '#e6edf3', 'stroke-width': big ? 2 : 1 }, svg);
    if (big) { const [x, y] = polar(64, a); el('text', { x, y: y + 5, fill: '#e6edf3', 'font-size': 14, 'text-anchor': 'middle', 'font-weight': 600 }, svg).textContent = i / 5; }
  }
  el('text', { x: 0, y: -34, fill: '#8b9aab', 'font-size': 9, 'text-anchor': 'middle' }, svg).textContent = 'ALT  ×10 m';
  el('rect', { x: -30, y: 22, width: 60, height: 20, rx: 3, fill: '#000', stroke: '#2b3643' }, svg);
  const readout = el('text', { x: 0, y: 37, fill: '#37d0b5', 'font-size': 14, 'text-anchor': 'middle', 'font-family': 'ui-monospace, monospace' }, svg);
  const short = needle(svg, 44, 9, '#e6edf3');
  const long = needle(svg, 74, 5, '#ffffff');
  el('circle', { r: 5, fill: '#2b3643', stroke: '#e6edf3' }, svg);
  return (v) => {
    const alt = v.alt ?? 0;
    long.setAttribute('transform', `rotate(${((alt % 100) / 100) * 360})`);
    short.setAttribute('transform', `rotate(${((alt % 1000) / 1000) * 360})`);
    readout.textContent = v.alt == null ? '----' : `${alt.toFixed(1)} m`;
  };
}

/* ---------- 航向儀 ---------- */

function headingInd(svg) {
  bezel(svg, 'clip-hdg');
  const card = el('g', {}, svg);
  for (let a = 0; a < 360; a += 5) {
    const big = a % 30 === 0; const mid = a % 10 === 0;
    const [x1, y1] = polar(86, a); const [x2, y2] = polar(big ? 72 : mid ? 78 : 82, a);
    el('line', { x1, y1, x2, y2, stroke: '#e6edf3', 'stroke-width': big ? 2 : 1 }, card);
    if (big) {
      const [x, y] = polar(58, a);
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] ?? a / 10;
      el('text', { x, y: y + 5, fill: a === 0 ? '#ff5c5c' : '#e6edf3', 'font-size': typeof label === 'string' ? 16 : 12, 'font-weight': 700, 'text-anchor': 'middle', transform: `rotate(${a} ${x} ${y})` }, card).textContent = label;
    }
  }
  el('path', { d: 'M 0 -88 L -6 -98 L 6 -98 Z', fill: '#ffc857' }, svg);
  const plane = el('g', { fill: '#ffc857' }, svg);
  el('path', { d: 'M 0 -30 L 4 -8 L 26 4 L 26 9 L 4 4 L 3 20 L 10 26 L 10 30 L 0 27 L -10 30 L -10 26 L -3 20 L -4 4 L -26 9 L -26 4 L -4 -8 Z' }, plane);
  const readout = el('text', { x: 0, y: 52, fill: '#37d0b5', 'font-size': 13, 'text-anchor': 'middle', 'font-family': 'ui-monospace, monospace' }, svg);
  return (v) => {
    card.setAttribute('transform', `rotate(${-(v.heading ?? 0)})`);
    readout.textContent = v.heading == null ? '---°' : `${String(Math.round(v.heading) % 360).padStart(3, '0')}°`;
  };
}

/* ---------- 爬升率表：±10 m/s，0 在 9 點鐘方向 ---------- */

function vsi(svg) {
  bezel(svg, 'clip-vsi');
  const ang = (ms) => -90 + Math.max(-10, Math.min(10, ms)) * 17; // ±10 m/s → ±170°
  for (let ms = -10; ms <= 10; ms += 1) {
    const a = ang(ms); const big = ms % 5 === 0;
    const [x1, y1] = polar(88, a); const [x2, y2] = polar(big ? 76 : 82, a);
    el('line', { x1, y1, x2, y2, stroke: '#e6edf3', 'stroke-width': big ? 2 : 1 }, svg);
    if (ms % 5 === 0 || Math.abs(ms) === 2) { const [x, y] = polar(64, a); el('text', { x, y: y + 5, fill: '#e6edf3', 'font-size': 13, 'text-anchor': 'middle', 'font-weight': 600 }, svg).textContent = Math.abs(ms); }
  }
  el('text', { x: -20, y: -38, fill: '#3ccf7a', 'font-size': 10, 'text-anchor': 'middle' }, svg).textContent = '▲ 爬升';
  el('text', { x: -20, y: 46, fill: '#ff8a5c', 'font-size': 10, 'text-anchor': 'middle' }, svg).textContent = '▼ 下降';
  el('text', { x: 26, y: 4, fill: '#8b9aab', 'font-size': 9, 'text-anchor': 'middle' }, svg).textContent = 'm/s';
  const readout = el('text', { x: 26, y: 30, fill: '#37d0b5', 'font-size': 13, 'text-anchor': 'middle', 'font-family': 'ui-monospace, monospace' }, svg);
  const n = needle(svg, 74, 5, '#ffffff');
  el('circle', { r: 5, fill: '#2b3643', stroke: '#e6edf3' }, svg);
  return (v) => {
    n.setAttribute('transform', `rotate(${ang(v.climb ?? 0)})`);
    readout.textContent = v.climb == null ? '--' : `${v.climb >= 0 ? '+' : ''}${v.climb.toFixed(1)}`;
  };
}

/* ---------- 組合 ---------- */

const GAUGES = [['attitude', '水平儀（姿態儀）', attitude], ['altimeter', '高度儀', altimeter], ['heading', '航向儀', headingInd], ['vsi', '爬升率表', vsi]];

export function mountInstruments(container) {
  container.innerHTML = GAUGES.map(([id, label]) => `<figure class="gauge"><svg viewBox="-100 -100 200 200" data-g="${id}" role="img" aria-label="${label}"></svg><figcaption>${label}<span data-read="${id}"></span></figcaption></figure>`).join('');
  const updaters = GAUGES.map(([id, , fn]) => fn(container.querySelector(`[data-g="${id}"]`)));
  const reads = Object.fromEntries(GAUGES.map(([id]) => [id, container.querySelector(`[data-read="${id}"]`)]));
  let shown = null;
  // 用指數平滑讓指針不跳動；角度取最短路徑
  const smooth = (a, b, k, wrap) => {
    if (a == null || b == null) return b;
    let d = b - a; if (wrap) d = ((d + 540) % 360) - 180;
    return a + d * k;
  };
  return (target, dt = 1 / 60) => {
    const k = 1 - Math.exp(-dt * 12);
    shown = shown ? {
      ...target,
      roll: smooth(shown.roll, target.roll, k), pitch: smooth(shown.pitch, target.pitch, k),
      heading: target.heading == null ? null : (smooth(shown.heading, target.heading, k, true) + 360) % 360,
      alt: smooth(shown.alt, target.alt, k), climb: smooth(shown.climb, target.climb, k),
    } : { ...target };
    for (const u of updaters) u(shown);
    const f = (x, d = 1) => (x == null ? '—' : x.toFixed(d));
    reads.attitude.textContent = `滾轉 ${f(shown.roll)}°・俯仰 ${f(shown.pitch)}°`;
    reads.altimeter.textContent = shown.altSource ? `（${shown.altSource}）` : '';
    reads.heading.textContent = shown.speed == null ? '' : `地速 ${f(shown.speed)} m/s`;
    reads.vsi.textContent = '';
  };
}
