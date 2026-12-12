// 以 SVG 繪製機體俯視圖。未安裝的零件以虛線外框顯示。

import { motorLayout } from '../data/models.js';
import { PROPS } from '../data/catalog.js';

const DUCTED = new Set(['whoop', 'cine3']);

/** 單動力機型（固定翼、直升機）的馬達位置，以 SVG 座標表示。 */
const SINGLE_MOTOR = { plane: { x: 0, y: -150 }, heli: { x: 0, y: 26 } };

export function motorPositions(model, radius) {
  const single = SINGLE_MOTOR[model.layout];
  if (single) return motorLayout(model).map((m) => ({ ...m, ...single }));
  return motorLayout(model).map((m) => {
    const a = (m.angle * Math.PI) / 180;
    return { ...m, x: Math.sin(a) * radius, y: -Math.cos(a) * radius };
  });
}

/**
 * 俯視轉向箭頭：3/4 圓弧，箭頭固定停在馬達正上方，CW 箭頭朝右、CCW 箭頭朝左，
 * 一眼就能分辨。方向只讀 dir（來自 motorLayout，文字標籤也讀同一份資料）。
 */
export function arcArrow(x, y, r, dir, cls) {
  const cw = dir === 'CW';
  const a1 = -Math.PI / 2; // 終點：正上方
  const a0 = a1 - (cw ? 1 : -1) * Math.PI * 1.5; // 起點：CW 從右側、CCW 從左側開始
  const p0 = [x + r * Math.cos(a0), y + r * Math.sin(a0)];
  const p1 = [x + r * Math.cos(a1), y + r * Math.sin(a1)];
  const tang = cw ? a1 + Math.PI / 2 : a1 - Math.PI / 2; // 沿轉向的切線方向
  const hx = p1[0] + 7 * Math.cos(tang), hy = p1[1] + 7 * Math.sin(tang);
  const l = [p1[0] + 7 * Math.cos(tang + 2.6), p1[1] + 7 * Math.sin(tang + 2.6)];
  const rr = [p1[0] + 7 * Math.cos(tang - 2.6), p1[1] + 7 * Math.sin(tang - 2.6)];
  return `<path class="${cls}" data-dir="${cw ? 'CW' : 'CCW'}" d="M${p0[0].toFixed(1)},${p0[1].toFixed(1)} A${r},${r} 0 1 ${cw ? 1 : 0} ${p1[0].toFixed(1)},${p1[1].toFixed(1)}" fill="none"/>
    <path class="${cls} head" d="M${l[0].toFixed(1)},${l[1].toFixed(1)} L${hx.toFixed(1)},${hy.toFixed(1)} L${rr[0].toFixed(1)},${rr[1].toFixed(1)}" fill="none"/>
    <text class="dirlabel ${cls}" x="${x.toFixed(1)}" y="${(y + r + 13).toFixed(1)}">${cw ? 'CW' : 'CCW'}</text>`;
}

/**
 * opts: { installed: string[] | null（null＝全部）, sel, size, showDirs, highlight, motorState: {idx: {spinning, actualDir}} }
 */
export function droneSvg(model, opts = {}) {
  const size = opts.size ?? 360;
  const installed = opts.installed ? new Set(opts.installed) : null;
  const has = (id) => !installed || installed.has(id);
  const st = (id) => (has(id) ? 'on' : 'ghost') + (opts.highlight === id ? ' hl' : '');
  if (model.layout === 'plane' || model.layout === 'heli') return singleSvg(model, opts, st, size);
  const exists = (id) => model.parts.some((p) => p.id === id);
  const R = model.layout === 'quadplane' ? 95 : 105;
  const motors = motorPositions(model, R);
  const prop = PROPS[opts.sel?.prop ?? model.defaults.prop];
  const propR = model.layout === 'hex6x' ? 50 : model.layout === 'x8coax' ? 58 : model.layout === 'quadplane' ? 46 : DUCTED.has(model.id) ? 42 : 56;
  const parts = [];
  const frameId = exists('frame') ? 'frame' : exists('pcb') ? 'pcb' : 'frame';

  // 機架
  if (model.layout === 'quadplane') {
    parts.push(`<g class="part ${st('wings')}" data-part="wings"><path d="M-170,-6 L170,-6 L160,22 L-160,22 Z"/></g>`);
    parts.push(`<g class="part ${st('frame')}" data-part="frame"><path d="M-14,-120 Q0,-140 14,-120 L10,130 L-10,130 Z"/><path d="M-50,120 L50,120 L44,136 L-44,136 Z"/></g>`);
    parts.push(`<g class="part ${st('booms')}" data-part="booms">${[-1, 1].map((s) => `<rect x="${s * 68 - 4}" y="-90" width="8" height="180" rx="3"/>`).join('')}</g>`);
    parts.push(`<g class="part ${st('pusher')}" data-part="pusher"><circle cx="0" cy="146" r="9"/><rect x="-34" y="150" width="68" height="5" rx="2"/></g>`);
  } else if (model.id === 'crazyflie') {
    parts.push(`<g class="part ${st('pcb')}" data-part="pcb"><rect x="-34" y="-34" width="68" height="68" rx="6"/>${motors.map((m) => `<line x1="0" y1="0" x2="${m.x * 0.6}" y2="${m.y * 0.6}"/>`).join('')}</g>`);
    parts.push(`<g class="part ${st('mounts')}" data-part="mounts">${motors.map((m) => `<rect x="${m.x * 0.6 - 6}" y="${m.y * 0.6 - 6}" width="12" height="12" rx="2"/><line x1="${m.x * 0.6}" y1="${m.y * 0.6}" x2="${m.x}" y2="${m.y}"/>`).join('')}</g>`);
  } else {
    const body = model.wheelbase > 600 ? 44 : 30;
    parts.push(`<g class="part ${st(frameId)}" data-part="${frameId}">
      ${motors.filter((m) => m.level !== 'bottom').map((m) => `<line class="arm" x1="0" y1="0" x2="${m.x.toFixed(1)}" y2="${m.y.toFixed(1)}"/>`).join('')}
      <rect x="${-body}" y="${-body * 1.3}" width="${body * 2}" height="${body * 2.6}" rx="10"/>
      ${DUCTED.has(model.id) ? motors.map((m) => `<circle class="duct" cx="${m.x}" cy="${m.y}" r="${propR + 6}"/>`).join('') : ''}
    </g>`);
  }
  if (exists('pdb')) parts.push(`<g class="part ${st('pdb')}" data-part="pdb"><rect x="-24" y="-24" width="48" height="48" rx="4"/></g>`);
  const escPart = model.parts.find((p) => p.id === 'esc' || p.id === 'mosfet');
  if (escPart) {
    if (escPart.qty === 'motors') parts.push(`<g class="part ${st(escPart.id)}" data-part="${escPart.id}">${motors.filter((m) => m.level !== 'bottom').map((m) => `<rect x="${m.x * 0.55 - 7}" y="${m.y * 0.55 - 5}" width="14" height="10" rx="2"/>`).join('')}</g>`);
    else parts.push(`<g class="part ${st(escPart.id)}" data-part="${escPart.id}"><rect x="-20" y="-20" width="40" height="40" rx="4"/></g>`);
  }
  const fcId = ['fc', 'aio', 'board'].find(exists);
  if (fcId) parts.push(`<g class="part ${st(fcId)}" data-part="${fcId}"><rect x="-15" y="-15" width="30" height="30" rx="3"/><path class="arrow" d="M0,-10 L6,-2 L-6,-2 Z"/></g>`);
  if (exists('rx')) parts.push(`<g class="part ${st('rx')}" data-part="rx"><rect x="-20" y="18" width="12" height="9" rx="2"/></g>`);
  if (exists('vtx')) parts.push(`<g class="part ${st('vtx')}" data-part="vtx"><rect x="6" y="18" width="16" height="14" rx="2"/></g>`);
  if (exists('antenna')) parts.push(`<g class="part ${st('antenna')}" data-part="antenna"><line x1="14" y1="32" x2="14" y2="52"/><circle cx="14" cy="55" r="5"/></g>`);
  if (exists('cam')) parts.push(`<g class="part ${st('cam')}" data-part="cam"><rect x="-10" y="-52" width="20" height="16" rx="3"/><circle cx="0" cy="-52" r="5"/></g>`);
  if (exists('canopy')) parts.push(`<g class="part ${st('canopy')}" data-part="canopy"><path d="M-18,-40 Q0,-60 18,-40 L14,20 L-14,20 Z"/></g>`);
  if (exists('camera')) parts.push(`<g class="part ${st('camera')}" data-part="camera"><rect x="-16" y="${model.id === 'cine3' ? -70 : 40}" width="32" height="22" rx="4"/></g>`);
  if (exists('gimbal')) parts.push(`<g class="part ${st('gimbal')}" data-part="gimbal"><circle cx="0" cy="52" r="20"/></g>`);
  for (const [id, y] of [['gps', -32], ['rtk', -46], ['deck', 0]]) {
    if (exists(id)) parts.push(`<g class="part ${st(id)}" data-part="${id}"><circle cx="0" cy="${y}" r="${id === 'deck' ? 26 : 9}"/></g>`);
  }
  for (const [id, x, y, w, h] of [['winch', -18, 32, 36, 18], ['chute', -14, -56, 28, 18], ['parcel', -26, 56, 52, 36], ['radar', -10, -62, 20, 10], ['pump', -18, 34, 36, 14], ['tank', -40, -30, 80, 60], ['airspeed', 16, -130, 6, 18], ['servos', -120, 10, 12, 8], ['booms', 0, 0, 0, 0]]) {
    if (exists(id) && id !== 'booms') parts.push(`<g class="part ${st(id)}" data-part="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/></g>`);
  }

  // 無人機足球：LED 燈條與後方燈（球籠在最後疊上，才不會擋住內部零件的點擊）
  if (exists('leds')) parts.push(`<g class="part led ${st('leds')}" data-part="leds"><circle class="ledring" cx="0" cy="0" r="160"/></g>`);
  if (exists('rearled')) parts.push(`<g class="part led ${st('rearled')}" data-part="rearled"><rect x="-14" y="138" width="28" height="9" rx="3"/></g>`);

  // 馬達、槳、轉向
  const mstate = opts.motorState ?? {};
  const motorEls = motors.map((m, i) => {
    const off = m.level === 'bottom' ? 7 : m.level === 'top' ? -7 : 0;
    const s = mstate[i] ?? {};
    const spin = s.spinning ? `<g class="spin ${s.actualDir === 'CCW' ? 'ccw' : 'cw'}" style="transform-origin:${m.x + off}px ${m.y + off}px"><line x1="${m.x + off - 14}" y1="${m.y + off}" x2="${m.x + off + 14}" y2="${m.y + off}"/></g>` : '';
    return `<g class="motor-wrap" data-motor="${i}">
      <g class="part ${st('motors')}" data-part="motors"><circle cx="${m.x + off}" cy="${m.y + off}" r="${model.wheelbase > 600 ? 13 : 10}"/></g>
      ${spin}
      ${model.layout === 'x8coax' && m.level === 'bottom' ? '' : `<g class="part prop ${st('props')}" data-part="props"><circle cx="${m.x}" cy="${m.y}" r="${propR}"/></g>`}
      ${opts.showDirs ? arcArrow(m.x + off, m.y + off, model.layout === 'x8coax' ? 20 : 24, s.actualDir ?? m.dir, `dir ${(s.actualDir ?? m.dir).toLowerCase()} ${s.wrong ? 'wrong' : ''}`) : ''}
      ${opts.labels !== false ? `<text class="mlabel" x="${m.x + off}" y="${m.y + off + 4}">${m.num}</text>` : ''}
    </g>`;
  }).join('');

  const batt = exists('battery') ? `<g class="part battery ${st('battery')}" data-part="battery"><rect x="-18" y="-34" width="36" height="58" rx="5"/><text x="0" y="0" class="blabel">${opts.sel ? '' : ''}</text></g>` : '';
  // 球形保護籠：外圈＋經緯線，畫成線框（fill none），點擊外圈即可安裝／拆下
  const cage = exists('cage') ? `<g class="part cage ${st('cage')}" data-part="cage"><circle cx="0" cy="0" r="168"/>${[0.35, 0.7].map((k) => `<ellipse cx="0" cy="0" rx="${(168 * k).toFixed(0)}" ry="168"/><ellipse cx="0" cy="0" rx="168" ry="${(168 * k).toFixed(0)}"/>`).join('')}<line x1="-168" y1="0" x2="168" y2="0"/><line x1="0" y1="-168" x2="0" y2="168"/></g>` : '';
  const view = model.layout === 'quadplane' ? '-185 -170 370 340' : '-180 -180 360 360';
  return `<svg class="drone-svg" viewBox="${view}" width="${size}" height="${size}" role="img" aria-label="${model.name} 俯視圖">
    ${model.layout === 'plane' ? '<g class="front-mark"><path d="M-140,-176 L-148,-162 L-132,-162 Z"/><text x="-140" y="-150">機頭</text></g>' : '<g class="front-mark"><path d="M0,-176 L-8,-162 L8,-162 Z"/><text x="0" y="-150">機頭</text></g>'}
    ${parts.join('')}
    ${motorEls}
    ${batt}
    ${cage}
  </svg>`;
}

/** 固定翼與直升機的俯視圖（零件位置依真實構造手動排列）。 */
function singleSvg(model, opts, st, size) {
  const g = (id, inner, cls = '') => `<g class="part ${cls} ${st(id)}" data-part="${id}">${inner}</g>`;
  const m = motorPositions(model, 0)[0];
  const s = (opts.motorState ?? {})[0] ?? {};
  const motorEl = (r, propEl) => `<g class="motor-wrap" data-motor="0">
      ${g('motors', `<circle cx="${m.x}" cy="${m.y}" r="${r}"/>`)}
      ${s.spinning ? `<g class="spin ${s.actualDir === 'CCW' ? 'ccw' : 'cw'}" style="transform-origin:${m.x}px ${m.y}px"><line x1="${m.x - 14}" y1="${m.y}" x2="${m.x + 14}" y2="${m.y}"/></g>` : ''}
      ${propEl}
      ${opts.showDirs ? arcArrow(m.x, m.y, 22, s.actualDir ?? m.dir, `dir ${(s.actualDir ?? m.dir).toLowerCase()} ${s.wrong ? 'wrong' : ''}`) : ''}
      ${opts.labels !== false ? `<text class="mlabel" x="${m.x}" y="${m.y + 4}">${m.num}</text>` : ''}
    </g>`;
  const parts = [];
  if (model.layout === 'plane') {
    parts.push(g('frame', '<path d="M-13,-142 Q0,-160 13,-142 L7,150 L-7,150 Z"/>'));
    parts.push(g('gear', '<circle cx="0" cy="-122" r="5"/><circle cx="-32" cy="20" r="6"/><circle cx="32" cy="20" r="6"/>'));
    parts.push(g('battery', '<rect x="-10" y="-116" width="20" height="48" rx="4"/>', 'battery'));
    parts.push(g('esc', '<rect x="-8" y="-136" width="16" height="12" rx="2"/>'));
    parts.push(g('wings', '<path d="M-178,-38 L178,-38 L172,12 L-172,12 Z"/><path d="M-178,0 L-110,0 L-110,12 L-172,12 Z"/><path d="M178,0 L110,0 L110,12 L172,12 Z"/>'));
    parts.push(g('tail', '<path d="M-66,118 L66,118 L60,146 L-60,146 Z"/><rect x="-2" y="104" width="4" height="46" rx="2"/>'));
    parts.push(g('fc', '<rect x="-10" y="20" width="20" height="20" rx="3"/><path class="arrow" d="M0,24 L5,31 L-5,31 Z"/>'));
    parts.push(g('gps', '<circle cx="0" cy="54" r="8"/>'));
    parts.push(g('rx', '<rect x="-6" y="68" width="12" height="8" rx="2"/>'));
    parts.push(g('servos', '<rect x="-108" y="-24" width="12" height="8" rx="2"/><rect x="96" y="-24" width="12" height="8" rx="2"/><rect x="-14" y="96" width="9" height="7" rx="2"/><rect x="5" y="96" width="9" height="7" rx="2"/>'));
    parts.push(g('airspeed', '<rect x="150" y="-56" width="5" height="16" rx="2"/>'));
    parts.push(motorEl(10, g('props', `<rect x="${m.x - 52}" y="${m.y - 14}" width="104" height="6" rx="3"/>`, 'prop')));
  } else {
    parts.push(g('props', '<circle cx="0" cy="0" r="150"/><rect x="-150" y="-4" width="300" height="8" rx="4"/>', 'prop'));
    parts.push(g('boom', '<rect x="-3" y="48" width="6" height="116" rx="3"/><path d="M-3,130 L-26,150 L-22,156 L-3,140 Z"/>'));
    parts.push(g('tail', '<rect x="-14" y="146" width="6" height="26" rx="2"/><rect x="2" y="150" width="14" height="6" rx="2"/>'));
    parts.push(g('frame', '<rect x="-20" y="-52" width="40" height="104" rx="8"/>'));
    parts.push(g('battery', '<rect x="-12" y="-46" width="24" height="34" rx="4"/>', 'battery'));
    parts.push(g('esc', '<rect x="-17" y="36" width="12" height="12" rx="2"/>'));
    parts.push(g('fc', '<rect x="4" y="36" width="13" height="13" rx="2"/><path class="arrow" d="M10.5,38 L14,43 L7,43 Z"/>'));
    parts.push(g('rx', '<rect x="-5" y="70" width="10" height="8" rx="2"/>'));
    parts.push(g('gps', '<circle cx="0" cy="96" r="7"/>'));
    parts.push(motorEl(9, ''));
    parts.push(g('head', '<circle cx="0" cy="0" r="14"/><circle cx="0" cy="0" r="6"/>'));
    parts.push(g('servos', [0, 120, 240].map((a) => { const r = (a * Math.PI) / 180; return `<rect x="${(Math.sin(r) * 22 - 5).toFixed(1)}" y="${(-Math.cos(r) * 22 - 4).toFixed(1)}" width="10" height="8" rx="2"/>`; }).join('')));
    parts.push(g('canopy', '<path d="M-20,-52 Q-18,-100 0,-112 Q18,-100 20,-52 Z"/>'));
  }
  return `<svg class="drone-svg" viewBox="-185 -180 370 360" width="${size}" height="${size}" role="img" aria-label="${model.name} 俯視圖">
    ${model.layout === 'plane' ? '<g class="front-mark"><path d="M-140,-176 L-148,-162 L-132,-162 Z"/><text x="-140" y="-150">機頭</text></g>' : '<g class="front-mark"><path d="M0,-176 L-8,-162 L8,-162 Z"/><text x="0" y="-150">機頭</text></g>'}
    ${parts.join('')}
  </svg>`;
}

/** 小圖示（模型選單用） */
export function droneIcon(model) {
  return droneSvg(model, { size: 56, labels: false });
}
