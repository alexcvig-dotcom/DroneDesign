import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, MSG_BY_NAME, MESSAGES, parseHex, parseStream, encodePacket, EXAMPLES, toHex } from '../js/mavlink.js';

test('X.25 CRC 檢查值（"123456789" → 0x6F91）', () => {
  assert.equal(crc16([...'123456789'].map((c) => c.charCodeAt(0))), 0x6f91);
});

test('CRC_EXTRA 與官方 common.xml 產生值一致', () => {
  const known = { HEARTBEAT: 50, SYS_STATUS: 124, SYSTEM_TIME: 137, PARAM_VALUE: 220, GPS_RAW_INT: 24, ATTITUDE: 39, GLOBAL_POSITION_INT: 104, SERVO_OUTPUT_RAW: 222, RC_CHANNELS: 118, VFR_HUD: 20, COMMAND_LONG: 152, COMMAND_ACK: 143, BATTERY_STATUS: 154, STATUSTEXT: 83 };
  for (const m of MESSAGES) assert.equal(m.crcExtra, known[m.name], m.name);
});

test('酬載長度：基本長度與含延伸欄位的最大長度', () => {
  const len = { HEARTBEAT: [9, 9], SYS_STATUS: [31, 43], ATTITUDE: [28, 28], GLOBAL_POSITION_INT: [28, 28], COMMAND_LONG: [33, 33], COMMAND_ACK: [3, 10], GPS_RAW_INT: [30, 52], STATUSTEXT: [51, 54], BATTERY_STATUS: [36, 54] };
  for (const [n, [b, x]] of Object.entries(len)) { assert.equal(MSG_BY_NAME[n].baseLen, b, n); assert.equal(MSG_BY_NAME[n].maxLen, x, n); }
});

test('HEARTBEAT v1 線上順序：custom_mode 在最前面', () => {
  const p = encodePacket({ version: 1, msg: 'HEARTBEAT', values: { type: 2, autopilot: 3, base_mode: 0x51, custom_mode: 0, system_status: 3, mavlink_version: 3 } });
  assert.equal(toHex(p.subarray(0, 12)), 'FE 09 00 01 01 00 00 00 00 00 02 03');
});

test('解析輸入格式：空白、0x、逗號與連續字串', () => {
  assert.deepEqual([...parseHex('fe 09').bytes], [0xfe, 0x09]);
  assert.deepEqual([...parseHex('0xFE,0x9').bytes], [0xfe, 0x09]);
  assert.deepEqual([...parseHex('FE0900').bytes], [0xfe, 0x09, 0x00]);
  assert.ok(parseHex('FE0').error);
});

test('所有範例都能解析且 CRC 正確（除了刻意壞掉的那個）', () => {
  for (const ex of EXAMPLES) {
    const { packets } = parseStream(ex.bytes);
    assert.ok(packets.length >= 1, ex.id);
    for (const p of packets) assert.equal(p.crc.ok, ex.id !== 'bad', ex.id);
  }
});

test('v2 截斷尾端 0 後仍能正確解碼', () => {
  const p = encodePacket({ msg: 'COMMAND_LONG', values: { target_system: 1, target_component: 1, command: 400, param1: 1 } });
  const [pkt] = parseStream(p).packets;
  assert.ok(pkt.header.len < 33);
  assert.equal(pkt.decoded.values.command, 400);
  assert.equal(pkt.decoded.values.param1, 1);
  assert.equal(pkt.decoded.values.target_system, 1);
});

test('解碼數值：GLOBAL_POSITION_INT、ATTITUDE、STATUSTEXT', () => {
  const g = parseStream(EXAMPLES.find((e) => e.id === 'gpi').bytes).packets[0].decoded.values;
  assert.equal(g.lat, 250835000); assert.equal(g.relative_alt, 25000); assert.equal(g.vy, -40);
  const a = parseStream(EXAMPLES.find((e) => e.id === 'att').bytes).packets[0].decoded.values;
  assert.ok(Math.abs(a.yaw - Math.PI / 2) < 1e-6);
  const t = parseStream(EXAMPLES.find((e) => e.id === 'txt').bytes).packets[0].decoded.values;
  assert.equal(t.text, 'PreArm: Compass not calibrated');
});

test('資料流：跳過雜訊、切出多個封包；不完整封包會標示', () => {
  const { packets, junk } = parseStream(EXAMPLES.find((e) => e.id === 'stream').bytes);
  assert.deepEqual(packets.map((p) => p.msg.name), ['HEARTBEAT', 'ATTITUDE', 'COMMAND_ACK']);
  assert.equal(junk[0].bytes.length, 3);
  const hb = EXAMPLES[0].bytes;
  const cut = parseStream(hb.subarray(0, hb.length - 3)).packets[0];
  assert.ok(cut.truncated);
});

test('簽章封包：incompat_flags 0x01 會多讀 13 bytes', () => {
  const p = encodePacket({ msg: 'HEARTBEAT', incompat: 1, values: { type: 2, autopilot: 3, mavlink_version: 3 } });
  const signed = Uint8Array.from([...p, 7, 1, 2, 3, 4, 5, 6, ...Array(6).fill(0xaa)]);
  const [pkt] = parseStream(signed).packets;
  assert.ok(pkt.signed && pkt.crc.ok);
  assert.equal(pkt.signature.linkId, 7);
  assert.equal(pkt.length, signed.length);
});

test('未知 msgid 仍顯示標頭', () => {
  const bytes = Uint8Array.from([0xfe, 2, 0, 1, 1, 200, 0xaa, 0xbb, 0x12, 0x34]);
  const [pkt] = parseStream(bytes).packets;
  assert.equal(pkt.msg, null);
  assert.equal(pkt.header.msgid, 200);
});
