import { CHEMISTRY } from '../data/catalog.js';
import { motorLayout } from '../data/models.js';
import { escProtocol, wireGauge, mainPowerSpec, BURST_FACTOR } from '../cli.js';
import { posName } from '../quiz.js';
import { partCardHtml } from './part-card.js';
import { ledCurrent } from '../build.js';

let selected = null;

export { wireGauge };

// F9A-B：ELRS 接 UART1（CLI serial 0）；後方 LED 接在外圈燈條尾端，單線串接
const UART_STRICT = { rx: 'UART1（CRSF）＝ CLI serial 0', leds: 'LED_STRIP 腳位 → DIN・5V BEC', rearled: '外圈燈條 DOUT → DIN（串接）' };
const UART = { rx: 'UART1（CRSF）', vtx: 'UART2（MSP／SmartAudio）', gps: 'UART3（GPS）', rtk: 'UART4（RTK）', cam: '視訊 + 5V', deck: '擴充排針（I²C／SPI）', airspeed: 'I²C', imu: 'I²C（SDA／SCL）+ 3.3V', winch: 'PWM 輸出 9', chute: 'PWM 輸出 10', pump: 'PWM 輸出 11', radar: 'UART5', canopy: null, leds: 'LED_STRIP 腳位（WS2812）+ 5V', rearled: '外圈燈條 DOUT → DIN（串接）' };
// 多 GPS 或 RTK 的說明
const UART_BY_MODEL = { delivery: { gps: 'GPS1＝UART3、GPS2＝UART4' }, agri: { gps: 'UART3（RTK）＋CAN 天線' } };

/** 有 channels 的零件（舵機）拆成每個輸出一格，避免和馬達輸出重疊。 */
function periphRows(model, U) {
  const rows = [];
  for (const p of model.parts) {
    if (!p.electrical) continue;
    if (p.channels) { for (const [ch, label] of p.channels) rows.push({ id: p.id, name: label, link: `PWM 輸出 ${ch}` }); continue; }
    if (U[p.id]) rows.push({ id: p.id, name: p.name, link: U[p.id] });
  }
  return rows;
}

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
  const strict = !!model.soccerStrict;
  const U = strict ? { ...UART, ...UART_STRICT } : { ...UART, ...UART_BY_MODEL[model.id] };
  const periph = periphRows(model, U);
  const led = model.rules?.minLeds ? ledCurrent(model) : null;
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
      ? (r.pdb
        ? [`${r.pdb.name}`, `額定 持續 ${r.pdb.contA} A／峰值 ${r.pdb.peakA} A`, `懸停 ${r.pdb.contUse.toFixed(0)} A・滿油門 ${r.pdb.peakUse.toFixed(0)} A`, `${n} 顆電調，每顆 ${model.esc.ratingA} A`, r.pdb.ok ? '電源模組 → 飛控' : '⚠ 配電超載']
        : [`總電流 ${mainA.toFixed(0)} A`, `${n} 顆分離式電調`, `每顆 ${model.esc.ratingA} A`, '電源模組 → 飛控'])
      : [`額定 ${model.esc.ratingA} A × ${n}`, `滿油門 ${r.escTotalA.toFixed(0)} A`, `每路 ${r.full.motorA.toFixed(1)} A`, escOk ? '負載正常' : '⚠ 電調過載'], escOk && (!r.pdb || r.pdb.ok) ? '' : 'bad', (separate ? model.parts.find((p) => p.cat === 'pdb')?.id : model.parts.find((p) => p.cat === 'esc' || p.isEsc)?.id) ?? ''));
  out.push(wire(210, H / 2, escX, H / 2, battOk ? 'power' : 'power bad', `${pw.connector}・${pw.awg} AWG`, pw.burst ? `峰值 ${mainA.toFixed(0)} A（短時）` : `連續 ${mainA.toFixed(0)} A`));

  // 飛控
  const fcX = 330, fcY = 30, fcW = 200, fcH = 110;
  const fcPart = model.parts.find((p) => p.cat === 'fc');
  out.push(box(fcX, fcY, fcW, fcH, fcPart?.name ?? '飛控', [{ betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie 韌體', espdrone: 'ESP-Drone' }[model.firmware], `混控 ${model.layout.toUpperCase()}`, '電壓／電流感測'], '', fcPart?.id ?? ''));
  if (!brushed) out.push(`<g class="wire signal"><path d="M${fcX + fcW / 2},${fcY + fcH} L${fcX + fcW / 2},${escY}"/><text x="${fcX + fcW / 2 + 8}" y="${(fcY + fcH + escY) / 2}">${escProtocol(model, design).name} ×${n}・電流計</text></g>`);

  // 周邊
  periph.forEach((p, i) => {
    const px = 20, py = 20 + i * 50;
    out.push(`<g class="wbox mini" data-part="${p.id}" role="button" tabindex="0"><rect x="${px}" y="${py}" width="230" height="42" rx="8"/><text class="wline strong" x="${px + 10}" y="${py + 18}">${p.name}</text><text class="wline dim" x="${px + 10}" y="${py + 35}">${p.link}</text></g>`);
    // 後方 LED 串在外圈燈條後面（單線 DOUT→DIN），不是另一條線回飛控
    const chainFrom = p.id === 'rearled' ? periph.findIndex((q) => q.id === 'leds') : -1;
    if (chainFrom >= 0) out.push(`<g class="wire data"><path d="M${px + 215},${20 + chainFrom * 50 + 42} L${px + 215},${py}"/><text x="${px + 236}" y="${py + 2}">DOUT→DIN</text></g>`);
    else out.push(wire(px + 230, py + 21, fcX, fcY + 20 + (i * 70) / Math.max(1, periph.length - 1), 'data', led && p.id === 'leds' ? `5V ${led.fullA.toFixed(1)} A` : ''));
  });

  // 馬達
  const mx = 700;
  layout.forEach((m, i) => {
    const y = 150 + i * ((H - 190) / Math.max(1, n - 1 || 1));
    const yy = n === 1 ? H / 2 : y;
    // ArduPilot：Quadplane 的升力馬達 1–4 預設接輸出 5–8（輸出 1–4 給舵面與後推油門）；直升機主馬達電調接輸出 8、固定翼油門接輸出 3
    const outNo = model.layout === 'quadplane' ? m.num + 4 : m.num;
    const label = `M${m.num}${model.firmware === 'ardupilot' ? `（輸出 ${outNo}）` : ''} ${m.center ? (model.layout === 'heli' ? '主旋翼（齒輪減速）' : '機頭拉力') : posName(m.angle)}${m.level ? (m.level === 'top' ? '上' : '下') : ''}`;
    out.push(`<g class="wbox motor ${motorOk ? '' : 'bad'}" data-part="${model.parts.find((p) => p.id === 'motors') ? 'motors' : ''}"><circle cx="${mx + 30}" cy="${yy}" r="22"/><text class="wtitle" x="${mx + 30}" y="${yy + 5}" text-anchor="middle">M${m.num}</text>
      <text class="wline" x="${mx + 62}" y="${yy - 4}">${label}・${m.dir}</text>
      <text class="wline dim" x="${mx + 62}" y="${yy + 14}">${strict ? `${design.motor.name.split(' ')[0]}・` : ''}${design.motor.kv}KV・${r.full.motorA.toFixed(1)} A 峰值</text></g>`);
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
    out.push(box(20, H - 120, 230, 92, '後推馬達（巡航）', ['4120 560KV・13x8 推進槳', '獨立電調 60A・飛控輸出 3'], '', 'pusher'));
    out.push(wire(250, H - 74, escX + 20, escY + escH, 'power thin', '配電板'));
  }

  root.querySelector('#wiring').innerHTML = `<svg viewBox="0 0 960 ${H}" class="wiring-svg" role="img" aria-label="${model.name} 接線圖">${out.join('')}</svg>`;
  root.querySelector('#legend').innerHTML = `
    ${[['power', '主電源（粗實線）'], ['phase', '馬達相線'], ['signal', `電調訊號 ${escProtocol(model, design).name}（虛線）`], ['data', '資料／UART（細線）'], ['bad', '⚠ 超過額定（洋紅點線）']].map(([c, t]) => `<span class="${c}"><svg viewBox="0 0 30 10" aria-hidden="true"><line x1="2" y1="5" x2="28" y2="5"/></svg>${t}</span>`).join('')}
    <p class="hint">主電源：${pw.note}</p>
    ${model.parts.some((p) => p.channels) ? `<p class="hint">舵機輸出：${periph.filter((p) => /^PWM 輸出/.test(p.link)).map((p) => `${p.link.replace('PWM ', '')} ${p.name}`).join('、')}；${model.layout === 'quadplane' ? '升力馬達 M1–M4 接輸出 5–8、後推油門接輸出 3' : model.layout === 'heli' ? '主馬達電調接輸出 8（H_RSC）' : '油門（電調）接輸出 3'}，和舵機不重疊（與 CLI 的 SERVOn_FUNCTION 一致）。</p>` : ''}
    ${r.pdb ? `<p class="hint">配電：${r.pdb.name}要同時看兩個額定。持續額定 ${r.pdb.contA} A 對懸停與巡航的長時間電流（約 ${r.pdb.contUse.toFixed(0)} A）；峰值額定 ${r.pdb.peakA} A 對所有馬達同時滿油門的數秒電流（約 ${r.pdb.peakUse.toFixed(0)} A）。${r.pdb.peakUse > 150 ? `超過單一 AS150 的電流時，電池到配電板要用 ${pw.connector} 加粗線或銅排，每顆電調再各自從配電板分出。` : ''}</p>` : ''}
    ${strict ? `<p class="hint">LED 供電：外圈 ${model.rules.minLeds} 顆＋後方 ${model.rules.rearLeds} 顆共 ${led.count} 顆 WS2812，全亮白光每顆約 ${model.rules.ledMa} mA，最多約 ${led.fullA.toFixed(2)} A（只亮隊伍單色約 ${led.teamA.toFixed(2)} A）。飛控 5V BEC 至少要能輸出 2 A（接收機與飛控另需約 0.3 A）。資料線只有一條：飛控 LED_STRIP → 外圈 DIN → 外圈 DOUT → 後方 DIN。</p>
    <p class="hint">點選方塊可查看零件說明。接收機 TX 接飛控 RX、RX 接 TX（UART1）。這台沒有圖傳與攝影機。</p>
    ${segmentsHtml(model, r, design, pw, led, n)}` : `<p class="hint">點選方塊可查看零件說明。接收機 TX 接飛控 RX、RX 接 TX${model.parts.some((p) => p.cat === 'vtx') ? '；圖傳天線未接上前不要通電' : '。這台沒有圖傳'}。</p>
    ${genericSegments(model, r, design, pw, periph, n)}`}`;
  drawCard(root, app);
}

/** F9A-B：分段接線表（手機上比整張圖好讀）。 */
function segmentsHtml(model, r, design, pw, led, n) {
  const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
  const seg = (title, rows) => `<section class="wseg-part"><h4>${title}</h4><ul>${rows.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
  return `<details class="wseg" ${narrow ? 'open' : ''}><summary>分段接線表（電源／訊號／LED／馬達）</summary>
    ${seg('① 電源', [`電池 ${design.battery.name} → ${pw.connector}（${pw.awg} AWG）→ ${model.esc.name}`, `滿油門約 ${r.full.batteryA.toFixed(1)} A（短時峰值）`])}
    ${seg('② 訊號', [`電調 ↔ 飛控：${escProtocol(model, design).name} ×${n}＋電流計（排線）`, 'ELRS 接收機 → 飛控 UART1（CRSF；CLI 為 serial 0）'])}
    ${seg('③ LED', [`飛控 LED_STRIP → 外圈燈條 DIN（${model.rules.minLeds} 顆）`, `外圈 DOUT → 後方燈 DIN（${model.rules.rearLeds} 顆），單線串接`, `5V BEC 供電：全亮約 ${led.fullA.toFixed(2)} A、隊色約 ${led.teamA.toFixed(2)} A`])}
    ${seg('④ 馬達', motorLayout(model).map((m) => `M${m.num} ${posName(m.angle)}・${m.dir}・${design.motor.name.split(' ')[0]} ${design.motor.kv}KV・三相線`))}
  </details>`;
}

/** 其他機型：分段接線表（手機上比整張圖好讀）。 */
function genericSegments(model, r, design, pw, periph, n) {
  const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches;
  const seg = (title, rows) => (rows.length ? `<section class="wseg-part"><h4>${title}</h4><ul>${rows.map((x) => `<li>${x}</li>`).join('')}</ul></section>` : '');
  const sig = periph.filter((p) => !/^PWM 輸出/.test(p.link));
  const pwm = periph.filter((p) => /^PWM 輸出/.test(p.link));
  const outNo = (m) => (model.layout === 'quadplane' ? m.num + 4 : m.num);
  return `<details class="wseg" ${narrow ? 'open' : ''}><summary>分段接線表（電源／訊號／舵機／馬達）</summary>
    ${seg('① 電源', [`電池 ${design.battery.name} → ${pw.connector}（${pw.awg} AWG）→ ${r.pdb ? r.pdb.name : model.esc.name}`, r.pdb ? `配電額定：持續 ${r.pdb.contA} A（懸停 ${r.pdb.contUse.toFixed(0)} A）、峰值 ${r.pdb.peakA} A（滿油門 ${r.pdb.peakUse.toFixed(0)} A）` : `滿油門約 ${r.full.batteryA.toFixed(1)} A`])}
    ${seg('② 訊號', sig.map((p) => `${p.name} → ${p.link}`))}
    ${seg('③ 舵機（PWM）', pwm.map((p) => `${p.link}：${p.name}`))}
    ${seg('④ 馬達', motorLayout(model).map((m) => `M${m.num}${model.firmware === 'ardupilot' ? `（輸出 ${outNo(m)}）` : ''} ${m.center ? '' : posName(m.angle)}・${m.dir}・${design.motor.kv}KV・${escProtocol(model, design).name}`))}
  </details>`;
}

function drawCard(root, app) {
  root.querySelector('#wcard').innerHTML = partCardHtml(app, selected, '點選接線圖上的方塊（電池、電調、飛控、周邊、馬達）查看零件說明。');
}
