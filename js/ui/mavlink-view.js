import { parseHex, parseStream, toHex, EXAMPLES, MESSAGES } from '../mavlink.js';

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

export function render(root, app) {
  root.innerHTML = `<div class="grid-mav">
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

  const run = () => {
    lastInput = input.value;
    const { bytes, error } = parseHex(input.value);
    root.querySelector('#mav-err').textContent = error ?? (bytes.length ? `${bytes.length} bytes` : '');
    if (!bytes.length) {
      out.innerHTML = '<div class="panel"><p class="hint">貼上封包或點左邊的範例開始。每個位元組滑鼠移上去可看它屬於哪個欄位。</p></div>';
      root.querySelector('#mav-count').textContent = '';
      return;
    }
    const { packets, junk } = parseStream(bytes);
    const ok = packets.filter((p) => !p.truncated && (p.crc.ok || !p.msg)).length;
    root.querySelector('#mav-count').textContent = `${packets.length} 個封包・${ok} 個通過`;
    out.innerHTML = [
      packets.length ? '' : '<div class="panel"><p class="mav-warn">找不到 0xFE 或 0xFD 起始字元，這段資料不像 MAVLink。</p></div>',
      ...packets.map(packetCard),
      junk.length ? `<div class="panel"><p class="hint">略過 ${junk.reduce((s, j) => s + j.bytes.length, 0)} 個不屬於封包的位元組：${junk.map((j) => `@${j.offset}: <code>${toHex(j.bytes)}</code>`).join('　')}</p></div>` : '',
    ].join('');
  };

  input.addEventListener('input', run);
  root.addEventListener('click', (e) => {
    const ex = EXAMPLES.find((x) => x.id === e.target.closest('[data-ex]')?.dataset.ex);
    if (ex) { input.value = toHex(ex.bytes); note.textContent = ex.note; run(); }
    if (e.target.closest('[data-act="clear"]')) { input.value = ''; note.textContent = ''; run(); input.focus(); }
  });

  if (lastInput == null) { input.value = toHex(EXAMPLES[0].bytes); note.textContent = EXAMPLES[0].note; } else input.value = lastInput;
  run();
}
