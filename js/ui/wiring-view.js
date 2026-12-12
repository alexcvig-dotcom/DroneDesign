import { CHEMISTRY } from '../data/catalog.js';
import { motorLayout } from '../data/models.js';
import { escProtocol, wireGauge, mainPowerSpec, BURST_FACTOR } from '../cli.js';
import { posName } from '../quiz.js';
import { partCardHtml } from './part-card.js';

let selected = null;

export { wireGauge };

const UART = { rx: 'UART1（CRSF）', vtx: 'UART2（MSP／SmartAudio）', gps: 'UART3（GPS）', rtk: 'UART4（RTK）', cam: '視訊 + 5V', deck: '擴充排針（I²C／SPI）', airspeed: 'I²C', servos: 'PWM 輸出 1–4', winch: 'PWM 輸出 9', chute: 'PWM 輸出 10', pump: 'PWM 輸出 11', radar: 'UART5', canopy: null, leds: 'LED_STRIP 腳位（WS2812）+ 5V', rearled: 'LED_STRIP 串接 + 5V' };

export function render(root, app) {
  root.innerHTML = `<section class="panel">
    <div class="panel-head"><h3>接線圖</h3><span class="muted">數值與設計計算機同步</span></div>
    <div class="wiring-tools"><button class="btn small ghost" data-act="zoom" aria-pressed="false">🔍 放大檢視</button><span class="hint" id="zoomhint">已縮放成整張圖；按放大可看清文字（再左右捲動）。</span></div>
    <div class="wiring" id="wiring"></div>
    <div id="legend" class="legend"></div>
    <div id="wcard"></div>
  </section>`;
  selected = null;
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="zoom"]')) {
      const w = root.querySelector('#wiring');
      const on = w.classList.toggle('zoomed');
      const b = e.target.closest('[data-act="zoom"]');
      b.textContent = on ? '↔ 縮放成整張' : '🔍 放大檢視';
      b.setAttribute('aria-pressed', on);
      root.querySelector('#zoomhint').textContent = on ? '左右捲動查看；按「縮放成整張」回到全圖。' : '已縮放成整張圖；按放大可看清文字（再左右捲動）。';
      return;
    }
    const g = e.target.closest('[data-part]');
    if (!g) return;
    selected = g.dataset.part;
    root.querySelectorAll('.wiring-svg [data-part]').forEach((x) => x.classList.toggle('sel', x.dataset.part === selected));
    drawCard(root, app);
  });
  draw(root, app);
}

function box(x, y, w, h, title, lines, cls = '', part = '') {
  return `<g class="wbox ${cls}"${part ? ` data-part="${part}" role="button" tabindex="0"` : ''}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>
    <text class="wtitle" x="${x + 12}" y="${y + 24}">${title}</text>
    ${lines.map((l, i) => `<text class="wline" x="${x + 12}" y="${y + 46 + i * 18}">${l}</text>`).join('')}</g>`;
}

function wire(x1, y1, x2, y2, cls, label = '', below = '') {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return `<g class="wire ${cls}"><path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>${label ? `<text x="${mx}" y="${my - 8}">${label}</text>` : ''}${below ? `<text x="${mx}" y="${my + 18}">${below}</text>` : ''}</g>`;
}

function draw(root, app) {
  const { model } = app;
  const r = app.report;
  const { design } = r;
  const b = design.battery;
  const chem = CHEMISTRY[b.chem];
  const layout = motorLayout(model);
  const n = layout.length;
  const periph = model.parts.filter((p) => p.electrical && UART[p.id]);
  const H = Math.max(600, 140 + n * 64, 2 * (periph.length * 50 + 110));
  const mainA = r.full.batteryA;
  const pw = mainPowerSpec(model, r);
  const brushed = design.motor.brushed;
  const separate = model.parts.find((p) => p.id === 'esc')?.qty === 'motors';
  const escOk = r.checks.esc.ok;
  const battOk = r.checks.battC.ok;
  const motorOk = r.checks.motor.ok;
  const out = [];

  // 電池
  out.push(box(20, H / 2 - 70, 190, 150, '電池', [b.name, `${(b.cells * chem.full).toFixed(1)} V 滿電`, `最大持續 ${r.battMaxA.toFixed(0)} A`, `接頭 ${pw.connector}`, battOk ? '放電能力足夠' : '⚠ C 值不足'], battOk ? '' : 'bad', 'battery'));

  // 配電 / 電調
  const escX = 330, escY = H / 2 - 90, escW = 200, escH = 180;
  const escTitle = brushed ? 'MOSFET 驅動' : separate ? '配電板 PDB' : model.esc.name;
  out.push(box(escX, escY, escW, escH, escTitle, brushed
    ? [`每路 ${model.esc.ratingA} A`, `峰值 ${r.full.motorA.toFixed(1)} A／路`, 'PWM 直接驅動有刷馬達']
    : separate
      ? [`總電流 ${mainA.toFixed(0)} A`, `${n} 顆分離式電調`, `每顆 ${model.esc.ratingA} A`, '電源模組 → 飛控']
      : [`額定 ${model.esc.ratingA} A × ${n}`, `滿油門 ${r.escTotalA.toFixed(0)} A`, `每路 ${r.full.motorA.toFixed(1)} A`, escOk ? '負載正常' : '⚠ 電調過載'], escOk ? '' : 'bad', (separate ? model.parts.find((p) => p.cat === 'pdb')?.id : model.parts.find((p) => p.cat === 'esc' || p.isEsc)?.id) ?? ''));
  out.push(wire(210, H / 2, escX, H / 2, battOk ? 'power' : 'power bad', `${pw.connector}・${pw.awg} AWG`, pw.burst ? `峰值 ${mainA.toFixed(0)} A（短時）` : `連續 ${mainA.toFixed(0)} A`));

  // 飛控
  const fcX = 330, fcY = 30, fcW = 200, fcH = 110;
  const fcPart = model.parts.find((p) => p.cat === 'fc');
  out.push(box(fcX, fcY, fcW, fcH, fcPart?.name ?? '飛控', [{ betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie 韌體', espdrone: 'ESP-Drone' }[model.firmware], `混控 ${model.layout.toUpperCase()}`, '電壓／電流感測'], '', fcPart?.id ?? ''));
  if (!brushed) out.push(`<g class="wire signal"><path d="M${fcX + fcW / 2},${fcY + fcH} L${fcX + fcW / 2},${escY}"/><text x="${fcX + fcW / 2 + 8}" y="${(fcY + fcH + escY) / 2}">${escProtocol(model, design).name} ×${n}・電流計</text></g>`);

  // 周邊
  periph.forEach((p, i) => {
    const px = 20, py = 20 + i * 50;
    out.push(`<g class="wbox mini" data-part="${p.id}" role="button" tabindex="0"><rect x="${px}" y="${py}" width="230" height="42" rx="8"/><text class="wline strong" x="${px + 10}" y="${py + 18}">${p.name}</text><text class="wline dim" x="${px + 10}" y="${py + 35}">${UART[p.id]}</text></g>`);
    out.push(wire(px + 230, py + 21, fcX, fcY + 20 + (i * 70) / Math.max(1, periph.length - 1), 'data'));
  });

  // 馬達
  const mx = 700;
  layout.forEach((m, i) => {
    const y = 150 + i * ((H - 190) / Math.max(1, n - 1 || 1));
    const yy = n === 1 ? H / 2 : y;
    const label = `M${m.num} ${m.center ? (model.layout === 'heli' ? '主旋翼（齒輪減速）' : '機頭拉力') : posName(m.angle)}${m.level ? (m.level === 'top' ? '上' : '下') : ''}`;
    out.push(`<g class="wbox motor ${motorOk ? '' : 'bad'}" data-part="${model.parts.find((p) => p.id === 'motors') ? 'motors' : ''}"><circle cx="${mx + 30}" cy="${yy}" r="22"/><text class="wtitle" x="${mx + 30}" y="${yy + 5}" text-anchor="middle">M${m.num}</text>
      <text class="wline" x="${mx + 62}" y="${yy - 4}">${label}・${m.dir}</text>
      <text class="wline dim" x="${mx + 62}" y="${yy + 14}">${design.motor.kv}KV・${r.full.motorA.toFixed(1)} A 峰值</text></g>`);
    if (separate) {
      const ex = 560, ey = yy - 14;
      out.push(`<g class="wbox mini ${escOk ? '' : 'bad'}" data-part="esc"><rect x="${ex}" y="${ey}" width="70" height="28" rx="6"/><text class="wline" x="${ex + 10}" y="${ey + 19}">ESC ${m.num}</text></g>`);
      out.push(wire(escX + escW, H / 2, ex, yy, 'power thin', ''));
      out.push(wire(ex + 70, yy, mx + 8, yy, escOk ? 'phase' : 'phase bad', brushed ? '' : '三相'));
    } else {
      out.push(wire(escX + escW, H / 2 - 60 + (i * 120) / Math.max(1, n - 1), mx + 8, yy, escOk ? 'phase' : 'phase bad', i === 0 ? (brushed ? '2 線' : `三相・${wireGauge(r.full.motorA * (pw.burst ? BURST_FACTOR : 1))} AWG`) : ''));
    }
  });
  if (model.vtol) {
    out.push(box(20, H - 120, 230, 92, '後推馬達（巡航）', ['4120 560KV・13x8 推進槳', '獨立電調 60A・飛控 PWM'], ''));
    out.push(wire(250, H - 74, escX + 20, escY + escH, 'power thin', '配電板'));
  }

  root.querySelector('#wiring').innerHTML = `<svg viewBox="0 0 960 ${H}" class="wiring-svg" role="img" aria-label="${model.name} 接線圖">${out.join('')}</svg>`;
  root.querySelector('#legend').innerHTML = `
    ${[['power', '主電源（粗實線）'], ['phase', '馬達相線'], ['signal', `電調訊號 ${escProtocol(model, design).name}（虛線）`], ['data', '資料／UART（細線）'], ['bad', '⚠ 超過額定（洋紅點線）']].map(([c, t]) => `<span class="${c}"><svg viewBox="0 0 30 10" aria-hidden="true"><line x1="2" y1="5" x2="28" y2="5"/></svg>${t}</span>`).join('')}
    <p class="hint">主電源：${pw.note}</p>
    <p class="hint">點選方塊可查看零件說明。接收機 TX 接飛控 RX、RX 接 TX；圖傳天線未接上前不要通電。</p>`;
  drawCard(root, app);
}

function drawCard(root, app) {
  root.querySelector('#wcard').innerHTML = partCardHtml(app, selected, '點選接線圖上的方塊（電池、電調、飛控、周邊、馬達）查看零件說明。');
}
