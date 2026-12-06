import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodePacket, parseStream } from '../js/mavlink.js';
import { LinkMonitor, gcsHeartbeat, messageIntervalCommands, serialSupport, HEARTBEAT_TIMEOUT_MS } from '../js/mavlink-link.js';

const hb = (seq, extra = {}) => encodePacket({ seq, msg: 'HEARTBEAT', values: { type: 2, autopilot: 3, base_mode: 0x81, custom_mode: 5, system_status: 4, mavlink_version: 3, ...extra } });
const att = (seq) => encodePacket({ seq, msg: 'ATTITUDE', values: { time_boot_ms: seq, roll: 0.1 } });

function clock() { let t = 1000; const f = () => t; f.add = (ms) => { t += ms; }; return f; }

test('封包被切成小段送進來也能組回', () => {
  const m = new LinkMonitor();
  const stream = Uint8Array.from([0x11, 0x22, ...hb(0), ...att(1), ...att(2), ...hb(3)]);
  for (let i = 0; i < stream.length; i += 3) m.feed(stream.subarray(i, i + 3));
  assert.equal(m.packets, 4);
  assert.equal(m.crcErrors, 0);
  assert.equal(m.dropped, 0);
  assert.equal(m.buf.length, 0);
});

test('連線狀態：等待 → 已連上 → 心跳中斷', () => {
  const now = clock();
  const m = new LinkMonitor({ now });
  assert.equal(m.status().state, 'waiting');
  m.feed(Uint8Array.from([1, 2, 3]));
  assert.equal(m.status().state, 'noise');
  m.feed(hb(0));
  const s = m.status();
  assert.equal(s.state, 'connected');
  assert.equal(s.vehicle.sysid, 1);
  assert.equal(s.vehicle.armed, true);
  assert.match(s.vehicle.text.custom_mode, /LOITER/);
  now.add(HEARTBEAT_TIMEOUT_MS + 1);
  assert.equal(m.status().state, 'lost');
});

test('地面站自己的心跳不算飛控', () => {
  const m = new LinkMonitor();
  m.feed(gcsHeartbeat(0));
  assert.equal(m.vehicle(), null);
  assert.equal(m.status().state, 'no-heartbeat');
});

test('用 seq 計算掉包（含 255 → 0 繞回）', () => {
  const m = new LinkMonitor();
  m.feed(Uint8Array.from([...att(250), ...att(253), ...att(1)]));
  assert.equal(m.dropped, 2 + 3);
});

test('CRC 錯誤的封包會計數且不影響後面的封包', () => {
  const m = new LinkMonitor();
  const bad = att(0); bad[bad.length - 1] ^= 0xff;
  m.feed(Uint8Array.from([...bad, ...hb(1)]));
  assert.equal(m.crcErrors, 1);
  assert.equal(m.packets, 1);
});

test('STATUSTEXT 會被收集', () => {
  const m = new LinkMonitor();
  m.feed(encodePacket({ msg: 'STATUSTEXT', values: { severity: 4, text: 'PreArm: RC not calibrated' } }));
  assert.equal(m.status().texts[0].text, 'PreArm: RC not calibrated');
});

test('請求資料流：SET_MESSAGE_INTERVAL 指令格式', () => {
  const pkts = messageIntervalCommands({ sysid: 1, compid: 1 });
  const p = parseStream(pkts[2]).packets[0];
  assert.ok(p.crc.ok);
  assert.equal(p.decoded.values.command, 511);
  assert.equal(p.decoded.values.param1, 30); // ATTITUDE
  assert.equal(p.decoded.values.param2, 100000); // 10 Hz
  assert.equal(p.header.sysid, 255);
});

test('沒有 Web Serial 時給出原因', () => {
  assert.equal(serialSupport({}, { isSecureContext: true }).ok, false);
  assert.match(serialSupport({}, { isSecureContext: false }).reason, /HTTPS/);
  assert.equal(serialSupport({ serial: {} }).ok, true);
});
