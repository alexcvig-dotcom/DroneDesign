import { parseHex, parseStream, toHex, EXAMPLES, MESSAGES, validateHexInput } from '../mavlink.js';
import { mountInstruments, instrumentValues, demoValues } from './instruments.js';
import { LinkMonitor, SerialLink, BAUD_RATES, serialSupport, armedLabel, STREAM_REQUEST } from '../mavlink-link.js';

// 連線在切換分頁／機型時保持，只有畫面會重建
const monitor = new LinkMonitor();
let redraw = () => {};
const link = new SerialLink(monitor, { onChange: () => redraw() });
let baud = 57600;
let instSource = 'auto';
const SOURCES = [['auto', '自動'], ['live', '數傳即時'], ['parsed', '解析器封包'], ['demo', '示範動畫']];
const INST_MSGS = ['ATTITUDE', 'VFR_HUD', 'GLOBAL_POSITION_INT'];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex2 = (n) => `0x${n.toString(16).toUpperCase().padStart(2, '0')}`;
const hex4 = (n) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;

let lastInput = null; // 切換機型時保留輸入

// 把每個位元組標上所屬區段，用來畫位元組圖
function byteSegments(p) {
  const v2 = p.version === 2;
  const seg = [];
  const add = (cls, label, n = 1) => { for (let k = 0; k < n; k++) seg.push({ cls, label }); };
  add('magic', `magic ${hex2(p.header.magic)}（MAVLink ${p.version}）`);
  add('len', `len = ${p.header.len}`);
  if (v2) { add('flags', `incompat_flags = ${hex2(p.header.incompat_flags)}`); add('flags', `compat_flags = ${hex2(p.header.compat_flags)}`); }
  add('seq', `seq = ${p.header.seq}`);
  add('sys', `sysid = ${p.header.sysid}`);
  add('comp', `compid = ${p.header.compid}`);
  add('msgid', `msgid = ${p.header.msgid}`, v2 ? 3 : 1);
  const fieldAt = [];
  if (p.decoded) for (const f of p.decoded.fields) for (let k = 0; k < f.size; k++) fieldAt[f.offset + k] = f.name;
  for (let k = 0; k < p.payload.length; k++) seg.push({ cls: 'payload', label: `payload[${k}]${fieldAt[k] ? ` → ${fieldAt[k]}` : ''}` });
  add('crc', `checksum 低位元組（${p.crc.ok ? '正確' : '錯誤'}）`);
  add('crc', `checksum 高位元組（${p.crc.ok ? '正確' : '錯誤'}）`);
  if (p.signed) add('sig', 'signature', 13);
  return seg;
}

function packetCard(p, idx) {
  if (p.truncated) {
    return `<article class="mav-pkt bad"><div class="mav-pkt-head"><strong>#${idx + 1} 不完整的 MAVLink ${p.version} 封包</strong><span class="badge bad">缺 ${p.need - p.have} bytes</span></div>
      <p class="hint">位移 ${p.offset} 開始，需要 ${p.need} bytes 但只有 ${p.have}。可能是複製時少貼了結尾。</p>
      <div class="mav-bytes">${[...p.bytes].map((b) => `<span class="b">${b.toString(16).toUpperCase().padStart(2, '0')}</span>`).join('')}</div></article>`;
  }
  const h = p.header;
  const name = p.msg ? p.msg.name : `未知訊息（${h.msgid}）`;
  const segs = byteSegments(p);
  const crcBadge = p.msg == null
    ? '<span class="badge">無 CRC_EXTRA，無法驗證</span>'
    : p.crc.ok ? '<span class="badge good">CRC 正確</span>' : '<span class="badge bad">CRC 錯誤</span>';
  const headRows = Object.entries(h).map(([k, v]) => `<tr><td>${k}</td><td class="num">${k === 'magic' || k.endsWith('flags') ? hex2(v) : v}</td><td class="hint">${headerNote(k, v, p)}</td></tr>`).join('');
  const fieldRows = p.decoded ? p.decoded.fields.map((f) => `<tr class="${f.present ? '' : 'trunc'}">
      <td>${f.name}${f.ext ? ' <span class="ext">ext</span>' : ''}</td><td class="muted">${f.type}</td><td class="num muted">${f.offset}</td><td>${esc(f.text)}${f.present ? '' : ' <span class="hint">（已截斷，視為 0）</span>'}</td></tr>`).join('') : '';
  return `<article class="mav-pkt ${p.msg && !p.crc.ok ? 'bad' : ''}">
    <div class="mav-pkt-head">
      <strong>#${idx + 1} ${name}</strong>
      <span class="badge">MAVLink ${p.version}</span>
      <span class="badge">${p.length} bytes @ ${p.offset}</span>
      ${crcBadge}
      ${p.signed ? '<span class="badge">已簽章</span>' : ''}
    </div>
    ${p.msg ? `<p class="hint">${esc(p.msg.desc)}</p>` : '<p class="hint">這個 msgid 不在內建清單中，只顯示標頭與原始酬載。</p>'}
    <div class="mav-bytes">${[...p.bytes].map((b, k) => `<span class="b ${segs[k]?.cls ?? ''}" title="[${k}] ${esc(segs[k]?.label ?? '')}">${b.toString(16).toUpperCase().padStart(2, '0')}</span>`).join('')}</div>
    <div class="mav-crc">
      ${p.msg ? `CRC-16/MCRF4XX（從 len 到酬載結尾）再累加 CRC_EXTRA <code>${p.crc.extra}</code>：計算值 <code>${hex4(p.crc.expected)}</code>，封包內 <code>${hex4(p.crc.got)}</code>${p.crc.ok ? ' ✓' : ' ✗'}` : `封包內 checksum <code>${hex4(p.crc.got)}</code>`}
    </div>
    ${p.notes ? `<p class="hint">ℹ ${esc(p.notes)}</p>` : ''}
    ${p.warnings.map((w) => `<p class="mav-warn">⚠ ${esc(w)}</p>`).join('')}
    ${p.signature ? `<p class="hint">簽章：link_id ${p.signature.linkId}、timestamp ${p.signature.timestamp}（10 µs 單位）、signature <code>${p.signature.sig}</code>（需金鑰才能驗證）</p>` : ''}
    <div class="mav-tables">
      <table class="mav-table"><thead><tr><th colspan="3">標頭</th></tr></thead><tbody>${headRows}</tbody></table>
      ${p.decoded ? `<table class="mav-table"><thead><tr><th>欄位</th><th>型別</th><th>位移</th><th>值</th></tr></thead><tbody>${fieldRows}</tbody></table>`
        : `<div><p class="hint">原始酬載（${p.payload.length} bytes）</p><code class="mav-raw">${toHex(p.payload) || '（空）'}</code></div>`}
    </div>
  </article>`;
}

function headerNote(k, v, p) {
  if (k === 'magic') return v === 0xfd ? 'MAVLink 2 起始字元' : 'MAVLink 1 起始字元';
  if (k === 'len') return '酬載長度';
  if (k === 'incompat_flags') return v & 1 ? '有簽章（0x01）' : '無簽章';
  if (k === 'seq') return '序號，每送一包 +1，可用來算掉包率';
  if (k === 'sysid') return v === 255 ? '通常是地面站' : '系統 ID（哪一台機）';
  if (k === 'compid') return v === 1 ? 'AUTOPILOT1（飛控）' : v === 190 ? 'MISSIONPLANNER' : '元件 ID';
  if (k === 'msgid') return p.msg?.name ?? '未知';
  return '';
}

const STATE_TEXT = {
  closed: ['未連線', ''], opening: ['開啟中…', 'warn'], error: ['錯誤', 'bad'],
  waiting: ['已開啟序列埠，等待資料…', 'warn'], noise: ['有收到資料但找不到 MAVLink 封包（鮑率可能不對）', 'bad'],
  'no-heartbeat': ['收到 MAVLink，但還沒有飛控心跳', 'warn'], connected: ['已連上飛控', 'good'], lost: ['心跳中斷（超過 3 秒沒收到）', 'bad'],
};

function linkPanel() {
  const sup = serialSupport();
  return `<section class="panel mav-link">
    <div class="panel-head"><h3>數傳／USB 連線</h3><span id="link-badge" class="badge"></span></div>
    ${sup.ok ? `<div class="btn-row">
      <label class="mav-baud">鮑率 <select id="link-baud">${BAUD_RATES.map((b) => `<option ${b === baud ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
      <button class="btn small" data-link="connect" id="link-connect"></button>
      <label class="mav-check"><input type="checkbox" id="link-hb" ${link.sendHeartbeat ? 'checked' : ''}/> 每秒送出地面站心跳</label>
      <button class="btn small ghost" data-link="streams" id="link-streams" title="${STREAM_REQUEST.map(([n, hz]) => `${n} ${hz} Hz`).join('、')}">請求資料流</button>
      <button class="btn small ghost" data-link="capture" id="link-capture">把最近封包送進解析器</button>
    </div>
    <p class="hint">數傳電台（SiK 3DR／RFD900）預設 57600；飛控 USB 直連的鮑率不影響速度，任選即可。連線前請先關閉 Mission Planner／QGroundControl，同一個 COM port 只能給一個程式用。</p>`
    : `<p class="mav-warn">⚠ ${sup.reason}</p><p class="hint">Web Serial 只能在電腦版 Chrome／Edge 開啟本網站時使用（https 或 <code>npm start</code> 的 localhost）。嵌入式預覽框可能也會擋住序列埠。</p>`}
    <div id="link-live"></div>
  </section>`;
}

function liveHtml() {
  const st = monitor.status();
  const key = link.state === 'open' ? st.state : link.state;
  if (link.state === 'closed' && !st.packets) return '';
  const v = st.vehicle;
  const ago = (ms) => (ms == null ? '—' : ms < 1000 ? `${ms} ms 前` : `${(ms / 1000).toFixed(1)} s 前`);
  const vehicleHtml = v ? `<div class="mav-hb ${key === 'connected' ? 'ok' : 'lost'}">
      <div><span>飛控</span><strong>${esc(v.text.autopilot)}</strong></div>
      <div><span>機型</span><strong>${esc(v.text.type)}</strong></div>
      <div><span>SYSID / COMPID</span><strong>${v.sysid} / ${v.compid}</strong></div>
      <div><span>模式</span><strong>${esc(v.text.custom_mode)}</strong></div>
      <div><span>解鎖</span><strong class="${v.armed ? 'armed' : ''}">${armedLabel(v)}</strong></div>
      <div><span>狀態</span><strong>${esc(v.text.system_status)}</strong></div>
      <div><span>協定</span><strong>MAVLink ${v.version}</strong></div>
      <div><span>上次心跳</span><strong>${ago(st.sinceHeartbeat)}</strong></div>
    </div>` : '';
  return `${link.error ? `<p class="mav-warn">⚠ ${esc(link.error)}</p>` : ''}
    ${link.state === 'open' ? `<p class="hint">${esc(link.info ?? '')}・${link.baudRate} baud</p>` : ''}
    ${vehicleHtml}
    <div class="mav-stats">
      <span>收到 <strong>${st.bytesIn.toLocaleString()}</strong> bytes</span>
      <span>封包 <strong>${st.packets.toLocaleString()}</strong></span>
      <span>CRC 錯誤 <strong class="${st.crcErrors ? 'bad' : ''}">${st.crcErrors}</strong></span>
      <span>掉包 <strong class="${st.lossPct > 5 ? 'bad' : ''}">${st.dropped}（${st.lossPct.toFixed(1)} %）</strong></span>
      <span>送出 <strong>${link.txPackets}</strong></span>
    </div>
    ${st.rates.length ? `<div class="mav-rates">${st.rates.map((r) => `<span class="${r.age > 3000 ? 'stale' : ''}"><b>${r.name}</b> ${r.hz.toFixed(1)} Hz</span>`).join('')}</div>` : ''}
    ${st.texts.length ? `<div class="mav-texts">${st.texts.slice(-5).reverse().map((t) => `<div class="sev${t.severity}">${esc(t.text)}</div>`).join('')}</div>` : ''}`;
}

function updateLink(root) {
  const st = monitor.status();
  const key = link.state === 'open' ? st.state : link.state;
  const [label, cls] = STATE_TEXT[key] ?? STATE_TEXT.closed;
  const badge = root.querySelector('#link-badge');
  if (!badge) return;
  badge.textContent = label;
  badge.className = `badge ${cls}`;
  const btn = root.querySelector('#link-connect');
  if (btn) { btn.textContent = link.open ? '中斷連線' : '選擇 COM port 並連線'; btn.disabled = link.state === 'opening'; btn.classList.toggle('warn', link.open); }
  const s = root.querySelector('#link-streams');
  if (s) s.disabled = !(link.open && monitor.vehicle());
  const c = root.querySelector('#link-capture');
  if (c) c.disabled = !monitor.recent.length;
  root.querySelector('#link-live').innerHTML = liveHtml();
}

/** 不用 MAVLink 的韌體：說明這台實際用什麼協定（MSP／CRSF／CRTP）。 */
export function nonMavNotice(model) {
  const t = {
    betaflight: ['Betaflight 飛控＋ELRS 接收機', '遙控指令走 <strong>CRSF</strong>（接收機 → 飛控 UART1），回傳電壓、姿態也走 CRSF 遙測顯示在遙控器上；電腦設定走 <strong>MSP</strong>（Betaflight Configurator 經 USB）。Betaflight 雖可輸出簡易 MAVLink 遙測，但沒有地面站任務、參數或航點功能，教學上視為不適用。'],
    crazyflie: ['Crazyflie 韌體', '用 <strong>CRTP</strong> 協定經 Crazyradio（2.4 GHz）或藍牙通訊，電腦端用 <strong>cfclient</strong> 或 Python <strong>cflib</strong> 讀參數、記錄（log）資料與下指令，不使用 MAVLink 地面站。'],
    espdrone: ['ESP-Drone 韌體', '手機 App 或電腦經 <strong>Wi-Fi（UDP）</strong>傳送 CRTP 格式的封包（與 Crazyflie 相容，可用 cfclient 連線），不使用 MAVLink 地面站。'],
  }[model.firmware];
  if (!t) return '';
  return `<section class="panel mav-notice"><h3>這台 ${model.short} 不使用 MAVLink（不適用）</h3>
    <p>${model.short} 用 <strong>${t[0]}</strong>：${t[1]}</p>
    <p class="hint">下面是通用的 MAVLink 教學，只有 ArduPilot／PX4 機型（例如本站的 450 教學機、測繪機、農業六軸、VTOL、固定翼與直升機）才會用到。</p></section>`;
}

let destroyTimer = () => {};
export function destroy() { destroyTimer(); redraw = () => {}; }

export function render(root, app) {
  const strict = !!app.model.soccerStrict;
  root.innerHTML = `${!strict && app.model.firmware !== 'ardupilot' ? nonMavNotice(app.model) : ''}${strict ? `<section class="panel mav-notice"><h3>這台 ${app.model.short} 不使用 MAVLink</h3>
    <p>F9A-B 用 <strong>Betaflight 飛控＋ELRS 接收機</strong>：遙控指令走 <strong>CRSF</strong>（接收機 → 飛控 UART1），電腦設定走 <strong>MSP</strong>（Betaflight Configurator 經 USB）。比賽中沒有數傳，也禁止自動定位，所以用不到 MAVLink 地面站。</p>
    <p class="hint">下面是通用的 MAVLink 教學（ArduPilot／PX4 機型才會用到，例如本站的 450 教學機、農業六軸）。儀表的示範動畫已改成室內球場的高度範圍（0–3 m）。</p></section>` : ''}${linkPanel()}
  <section class="panel">
    <div class="panel-head"><h3>飛航儀表</h3>
      <div class="btn-row"><span id="inst-src" class="badge"></span>
        <div class="seg" role="radiogroup" aria-label="儀表資料來源">${SOURCES.map(([id, l]) => `<button class="seg-btn ${id === instSource ? 'active' : ''}" data-src="${id}" role="radio" aria-checked="${id === instSource}">${l}</button>`).join('')}</div>
      </div>
    </div>
    <div id="inst" class="gauges"></div>
    <p class="hint">姿態來自 ATTITUDE；高度優先用 GLOBAL_POSITION_INT 的相對高度，沒有時用 VFR_HUD；爬升率、航向、地速也從這兩個訊息取得。「自動」會依序使用數傳即時資料、解析器裡的封包，都沒有時播放示範動畫。</p>
  </section>
  <div class="grid-mav">
    <section class="panel">
      <div class="panel-head"><h3>MAVLink 封包解析器</h3><span class="badge" id="mav-count"></span></div>
      <textarea id="mav-in" class="mav-input" spellcheck="false" placeholder="貼上十六進位位元組，例如：FE 09 00 01 01 00 ...&#10;也接受 0xFE,0x09… 或連續的 FE0900…"></textarea>
      <div class="btn-row"><button class="btn small ghost" data-act="clear">清除</button><span id="mav-err" class="hint"></span></div>
      <h4 class="mav-sub">範例封包</h4>
      <div class="mav-examples">${EXAMPLES.map((e) => `<button class="btn small ghost" data-ex="${e.id}" title="${esc(e.note)}">${esc(e.label)}</button>`).join('')}</div>
      <p id="mav-note" class="hint"></p>
      <details class="mav-help">
        <summary>封包格式速查</summary>
        <pre class="config">MAVLink 1（0xFE）  6 + N + 2 bytes
  FE | len | seq | sysid | compid | msgid | payload… | crc_lo crc_hi

MAVLink 2（0xFD） 10 + N + 2 (+13 簽章) bytes
  FD | len | incompat | compat | seq | sysid | compid | msgid×3 | payload… | crc_lo crc_hi | [signature]

CRC = X.25（CRC-16/MCRF4XX，初值 0xFFFF）
      計算 len 到 payload 結尾，最後再累加一個 CRC_EXTRA。
CRC_EXTRA 由訊息名稱與欄位型別算出，雙方定義不同就驗不過。
MAVLink 2 會把酬載尾端的 0x00 截掉，接收端要補回。</pre>
        <p class="hint">內建 ${MESSAGES.length} 種常見訊息：${MESSAGES.map((m) => `${m.name}(${m.id})`).join('、')}。</p>
      </details>
      <div class="mav-legend">
        ${[['magic', 'magic'], ['len', 'len'], ['flags', 'flags'], ['seq', 'seq'], ['sys', 'sysid'], ['comp', 'compid'], ['msgid', 'msgid'], ['payload', 'payload'], ['crc', 'CRC'], ['sig', '簽章']].map(([c, l]) => `<span><i class="b ${c}"></i>${l}</span>`).join('')}
      </div>
    </section>
    <section id="mav-out" class="mav-out"></section>
  </div>`;

  const input = root.querySelector('#mav-in');
  const out = root.querySelector('#mav-out');
  const note = root.querySelector('#mav-note');

  let parsedLatest = {};
  const run = () => {
    lastInput = input.value;
    const { bytes, error } = parseHex(input.value);
    const errEl = root.querySelector('#mav-err');
    if (strict) {
      // 錯誤要醒目：不合法字元、奇數字元都用紅色警告，並標示輸入框
      const v = validateHexInput(input.value);
      const msgs = [];
      if (!v.ok) msgs.push(`有 ${v.count} 個不是十六進位的字元（${v.bad.map((c) => `「${esc(c)}」`).join('')}），已略過；只接受 0–9、A–F、空白、逗號與 0x。`);
      if (error) msgs.push(error);
      errEl.className = msgs.length ? 'mav-warn' : 'hint';
      errEl.innerHTML = msgs.length ? `⚠ ${msgs.join('<br>⚠ ')}` : bytes.length ? `${bytes.length} bytes` : '';
      input.classList.toggle('invalid', msgs.length > 0);
      input.setAttribute('aria-invalid', msgs.length > 0);
    } else errEl.textContent = error ?? (bytes.length ? `${bytes.length} bytes` : '');
    if (!bytes.length) {
      out.innerHTML = '<div class="panel"><p class="hint">貼上封包或點左邊的範例開始。每個位元組滑鼠移上去可看它屬於哪個欄位。</p></div>';
      root.querySelector('#mav-count').textContent = '';
      return;
    }
    const { packets, junk } = parseStream(bytes);
    parsedLatest = {};
    for (const p of packets) if (!p.truncated && p.crc.ok && INST_MSGS.includes(p.msg?.name)) parsedLatest[p.msg.name] = p.decoded.values;
    const ok = packets.filter((p) => !p.truncated && (p.crc.ok || !p.msg)).length;
    root.querySelector('#mav-count').textContent = `${packets.length} 個封包・${ok} 個通過`;
    out.innerHTML = [
      packets.length ? '' : `<div class="panel ${strict ? 'mav-err-panel' : ''}"><p class="mav-warn">${strict ? '✗ ' : ''}找不到 0xFE 或 0xFD 起始字元，這段資料不像 MAVLink。</p></div>`,
      ...packets.map(packetCard),
      junk.length ? `<div class="panel"><p class="hint">略過 ${junk.reduce((s, j) => s + j.bytes.length, 0)} 個不屬於封包的位元組：${junk.map((j) => `@${j.offset}: <code>${toHex(j.bytes)}</code>`).join('　')}</p></div>` : '',
    ].join('');
  };

  input.addEventListener('input', run);

  let pending = false;
  redraw = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; updateLink(root); }); } };
  const tick = setInterval(() => { if (link.open) updateLink(root); }, 500);
  root.addEventListener('change', (e) => {
    if (e.target.id === 'link-baud') baud = +e.target.value;
    if (e.target.id === 'link-hb') link.sendHeartbeat = e.target.checked;
  });
  root.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-link]')?.dataset.link;
    if (act === 'connect') link.open ? link.disconnect() : link.connect(baud);
    if (act === 'streams') app.toast((await link.requestStreams()) ? '已送出 SET_MESSAGE_INTERVAL 指令' : '還沒收到飛控心跳', 'info');
    if (act === 'capture') {
      input.value = monitor.recent.slice(-12).map((b) => toHex(b)).join('\n');
      note.textContent = `從序列埠擷取的最近 ${Math.min(12, monitor.recent.length)} 個封包`;
      run();
      root.querySelector('.grid-mav').scrollIntoView({ behavior: 'smooth' });
    }
  });
  // 儀表動畫
  const drawInst = mountInstruments(root.querySelector('#inst'));
  const srcBadge = root.querySelector('#inst-src');
  const liveLatest = () => Object.fromEntries(INST_MSGS.filter((n) => monitor.latest.has(n)).map((n) => [n, monitor.latest.get(n).decoded.values]));
  const pick = () => {
    const live = liveLatest();
    const hasLive = link.open && Object.keys(live).length;
    const hasParsed = Object.keys(parsedLatest).length;
    const src = instSource === 'auto' ? (hasLive ? 'live' : hasParsed ? 'parsed' : 'demo') : instSource;
    if (src === 'live') return [src, instrumentValues(live), Object.keys(live).length ? '' : '（尚未收到資料）'];
    if (src === 'parsed') return [src, instrumentValues(parsedLatest), hasParsed ? '' : '（解析器裡沒有 ATTITUDE／VFR_HUD／GLOBAL_POSITION_INT）'];
    return ['demo', demoValues(performance.now() / 1000, { indoor: strict }), ''];
  };
  let raf = 0; let lastT = performance.now(); let lastLabel = '';
  const frame = (t) => {
    const [src, vals, extra] = pick();
    drawInst(vals, Math.min(0.1, (t - lastT) / 1000)); lastT = t;
    const label = `${SOURCES.find(([id]) => id === src)[1]}${extra}`;
    if (label !== lastLabel) { srcBadge.textContent = label; srcBadge.className = `badge ${src === 'live' ? 'good' : ''}`; lastLabel = label; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-src]');
    if (!b) return;
    instSource = b.dataset.src;
    root.querySelectorAll('[data-src]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-checked', x === b); });
  });
  destroyTimer = () => { clearInterval(tick); cancelAnimationFrame(raf); };
  updateLink(root);
  root.addEventListener('click', (e) => {
    const ex = EXAMPLES.find((x) => x.id === e.target.closest('[data-ex]')?.dataset.ex);
    if (ex) { input.value = toHex(ex.bytes); note.textContent = ex.note; run(); }
    if (e.target.closest('[data-act="clear"]')) { input.value = ''; note.textContent = ''; run(); input.focus(); }
  });

  if (lastInput == null) { input.value = toHex(EXAMPLES[0].bytes); note.textContent = EXAMPLES[0].note; } else input.value = lastInput;
  run();
}
