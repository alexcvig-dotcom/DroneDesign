import { MOTORS, PROPS, BATTERIES, CHEMISTRY } from '../data/catalog.js';
import { operatingPoint, formatMass, formatMinutes, formatPartMass } from '../physics.js';
import { partWeight, partQty, propFit, cleanCustom, CUSTOM_LIMITS, MATCH_FACTOR, SET_MIN } from '../build.js';
import { costBreakdown, formatNT } from '../cost.js';

export function render(root, app) {
  root.innerHTML = `<div class="grid-calc">
    <section class="panel" id="inputs"></section>
    <section class="panel" id="results"></section>
  </div>
  <div class="grid-2">
    <section class="panel" id="curve"></section>
    <section class="panel" id="weights"></section>
  </div>
  <section class="panel" id="cost"></section>`;
  root.addEventListener('change', (e) => {
    if (e.target.dataset.custom) return; // 自訂參數已在 input 事件即時處理
    const k = e.target.dataset.sel;
    if (!k) return;
    app.setSel({ [k]: e.target.value });
    draw(root, app);
  });
  // 所有機型：自訂參數邊打邊算，超出範圍立刻提示（無效時不套用，保留上一個有效值）
  let t = 0;
  root.addEventListener('input', (e) => {
    const c = e.target.dataset.custom;
    if (!c) return;
    const msg = customError(c, e.target.value);
    const hint = root.querySelector(`[data-err="${c}"]`);
    if (hint) hint.textContent = msg;
    e.target.classList.toggle('invalid', !!msg);
    if (msg) return;
    clearTimeout(t);
    // 記下輸入時的機型：250 ms 內切換機型時，不可把數值套到新機型上
    const mid = app.model.id, val = e.target.value;
    t = setTimeout(() => { if (app.model.id !== mid || !root.isConnected) return; app.setSel({ [c]: cleanCustom(c, val) }); drawKeepFocus(root, app, c); }, 250);
  });
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="custom-reset"]')) { app.setSel({ payload: null, kv: null, c: null }); draw(root, app); }
  });
  root.addEventListener('pointermove', (e) => curveHover(e, root, app));
  root.addEventListener('pointerleave', () => { const t = root.querySelector('#ctip'); if (t) t.setAttribute('visibility', 'hidden'); }, true);
  draw(root, app);
}

/** 自訂參數的錯誤提示（空白＝用型錄值，不算錯）。 */
export function customError(key, raw) {
  if (raw === '' || raw == null) return '';
  const v = Number(raw);
  const [lo, hi] = CUSTOM_LIMITS[key];
  const name = { payload: '酬載', kv: 'KV', c: 'C 數' }[key];
  if (!Number.isFinite(v)) return `${name}要填數字`;
  if (key === 'payload' ? v < 0 : v <= 0) return `${name}必須大於 0（留白＝用型錄值）`;
  if (v < lo || v > hi) return `${name}超出合理範圍 ${lo}–${hi}`;
  return '';
}

/** 重畫後把游標放回原本的輸入框（即時更新時不打斷輸入）。 */
function drawKeepFocus(root, app, key) {
  const el = root.querySelector(`[data-custom="${key}"]`);
  const pos = el?.selectionStart;
  draw(root, app);
  const n = root.querySelector(`[data-custom="${key}"]`);
  if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* number 輸入框不支援 */ } }
}

function select(kind, label, ids, catalog, value, desc, note = () => '') {
  return `<label class="field"><span>${label}</span>
    <select data-sel="${kind}">${ids.map((id) => `<option value="${id}" ${id === value ? 'selected' : ''}>${catalog[id].name}${note(id)}</option>`).join('')}</select>
    <small>${desc}</small></label>`;
}

/** 刻度數字：0、一半、上限、最大刻度。 */
function ticks(scale, limit, unit) {
  const f = (v) => (v < 10 ? v.toFixed(1) : Math.round(v));
  const marks = [[0, '0'], [scale / 2, f(scale / 2)], [limit, `${f(limit)} ${unit}`]];
  return `<div class="ticks" aria-hidden="true">${marks.map(([v, t], i) => `<span class="${i === 2 ? 'lim' : ''}" style="left:${(v / scale) * 100}%">${t}</span>`).join('')}</div>`;
}

function bar(label, value, limit, unit, okText, badText) {
  const scale = Math.max(limit, value) * 1.1;
  const bad = value > limit;
  const warn = !bad && value > limit * 0.85;
  return `<div class="bar-row ${bad ? 'bad' : warn ? 'warn' : 'good'}">
    <div class="bar-label"><span>${label}</span><strong>${value.toFixed(value < 10 ? 1 : 0)} / ${limit.toFixed(limit < 10 ? 1 : 0)} ${unit}</strong></div>
    <div class="bar"><div class="fill" style="width:${(value / scale) * 100}%"></div><div class="limit" style="left:${(limit / scale) * 100}%" title="上限"></div></div>
    ${ticks(scale, limit, unit)}
    <small>${bad ? badText : warn ? '接近上限，建議保留 15% 以上餘裕。' : okText}</small>
  </div>`;
}

/** 越低越危險的量（例如負載電壓）：低於下限為紅色。 */
function floorBar(label, value, min, max, unit, okText, badText) {
  const bad = value < min;
  const warn = !bad && value < min * 1.08;
  return `<div class="bar-row ${bad ? 'bad' : warn ? 'warn' : 'good'}">
    <div class="bar-label"><span>${label}</span><strong>${value.toFixed(2)} ${unit}（下限 ${min.toFixed(1)}）</strong></div>
    <div class="bar"><div class="fill" style="width:${Math.min(100, (value / max) * 100)}%"></div><div class="limit" style="left:${(min / max) * 100}%" title="安全下限"></div></div>
    <small>${bad ? badText : warn ? '接近下限，電池壓降偏大。' : okText}</small>
  </div>`;
}

function draw(root, app) {
  const { model, sel } = app;
  const r = app.report;
  const { design } = r;
  const b = design.battery;
  const chem = CHEMISTRY[b.chem];
  const strict = !!model.soccerStrict;
  const errSpan = (k) => `<small class="field-err" data-err="${k}" aria-live="polite"></small>`;
  // 酬載範例依機型大小縮放（約起飛重量的 10%，取整）
  const exG = payloadExample(r.auw);

  root.querySelector('#inputs').innerHTML = `
    <div class="panel-head"><h3>動力組合</h3></div>
    ${select('battery', '電池', model.options.battery, BATTERIES, sel.battery, `${chem.label}，標稱 ${(b.cells * chem.nominal).toFixed(1)} V、滿電 ${(b.cells * chem.full).toFixed(1)} V，${formatMass(b.w)}`)}
    ${select('motor', '馬達', model.options.motor, MOTORS, sel.motor, `最大持續 ${design.motor.maxA} A，單顆 ${formatMass(design.motor.w)}`)}
    ${select('prop', '螺旋槳', model.options.prop, PROPS, sel.prop, `${design.prop.blades} 葉，螺距／直徑 ${(design.prop.p / design.prop.d).toFixed(2)}${r.checks.prop.ok ? '' : '　<b class="bad">⚠ 超過機架槳徑上限</b>'}`, (id) => (propFit(model, PROPS[id]).ok ? '' : '（⚠ 不相容：槳太大）'))}
    <fieldset class="custom">
      <legend>自訂參數（留白＝用型錄值）</legend>
      <label class="field mini"><span>酬載重量（g）</span><input type="number" inputmode="numeric" min="0" max="${CUSTOM_LIMITS.payload[1]}" step="10" data-custom="payload" value="${sel.payload || ''}" placeholder="0" />${errSpan('payload')}</label>
      <label class="field mini"><span>馬達 KV</span><input type="number" inputmode="numeric" min="${CUSTOM_LIMITS.kv[0]}" max="${CUSTOM_LIMITS.kv[1]}" step="10" data-custom="kv" value="${sel.kv ?? ''}" placeholder="${MOTORS[sel.motor].kv}" />${errSpan('kv')}</label>
      <label class="field mini"><span>電池 C 數</span><input type="number" inputmode="numeric" min="${CUSTOM_LIMITS.c[0]}" max="${CUSTOM_LIMITS.c[1]}" step="1" data-custom="c" value="${sel.c ?? ''}" placeholder="${BATTERIES[sel.battery].C}" />${errSpan('c')}</label>
      ${sel.payload || sel.kv || sel.c ? '<button class="btn small ghost" data-act="custom-reset">還原型錄值</button>' : ''}
      <small>例：加掛 ${formatMass(exG)} ${r.auw < 150 ? '的小配件' : r.auw < 2000 ? '運動相機' : '的設備'}看懸停時間少多少；KV 提高，轉速與電流一起變大；C 數太低，滿油門電池撐不住。</small>
    </fieldset>
    <div class="fixed-spec"><span>電調</span><strong>${model.esc.name}</strong><small>單路額定 ${model.esc.ratingA} A（共 ${model.motorCount} 路，每顆馬達各自一路，額定不能相加）</small></div>
    ${voltHtml(r)}
    ${model.vtol ? `<div class="fixed-spec"><span>後推馬達（固定，不在選配）</span><strong>${MOTORS[model.vtol.pusher].name}＋${PROPS[model.vtol.pusherProp].name}</strong><small>只在固定翼巡航時使用；巡航電流由機翼升阻比估算（下方「巡航」），不影響懸停計算。</small></div>` : ''}
    <p class="hint">選單與自訂參數邊改邊算（不用離開欄位），變更會同步到上方統計、接線圖、韌體 CLI 與模擬器。</p>`;

  const stat = (label, value, cls = '') => `<div class="kpi ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const twCls = r.tw < model.minTw ? 'bad' : model.maxTw && r.tw > model.maxTw ? 'warn' : 'good';
  const blocking = r.warnings.filter((w) => !w.advisory).length;
  const advisories = r.warnings.length - blocking;
  const badge = blocking ? ['bad', `${blocking} 項警告${advisories ? `＋${advisories} 項提醒` : ''}`] : advisories ? ['warn', `可飛，${advisories} 項提醒`] : ['good', '設計合理'];
  // 100 g 以下的重量與推力顯示到 0.1 g，讓「推力 ÷ 重量」和推重比對得上
  const fm = (g) => (g < 100 ? `${g.toFixed(1)} g` : formatMass(g));
  root.querySelector('#results').innerHTML = `
    <div class="panel-head"><h3>計算結果</h3><span class="badge ${badge[0]}">${badge[1]}</span></div>
    <div class="kpis">
      ${stat('起飛重量', fm(r.auw))}
      ${stat('總推力（滿油門）', fm(r.full.thrustG))}
      ${stat('推重比', `${r.tw.toFixed(2)}:1`, twCls)}
      ${r.wing ? `
      ${stat('翼負載', `${r.wing.loading.toFixed(1)} g/dm²<small>翼面積 ${(model.wing.wingAreaM2 * 100).toFixed(0)} dm²，展弦比 ${r.wing.aspect.toFixed(1)}</small>`, r.wing.loading > 45 ? 'bad' : '')}
      ${stat('失速速度', `${r.wing.stallSpeed.toFixed(1)} m/s<small>約 ${(r.wing.stallSpeed * 3.6).toFixed(0)} km/h；起飛需超過此速度</small>`)}
      ${stat('巡航電流', `${r.cruise.amps.toFixed(1)} A<small>${model.wing.cruiseSpeed} m/s 平飛約 ${r.cruise.powerW.toFixed(0)} W</small>`)}` : `
      ${stat('懸停油門', r.hover ? `${(r.hover.throttle * 100).toFixed(0)}%<small>電池 60% 時${r.hoverFull ? `；滿電 ${(r.hoverFull.throttle * 100).toFixed(0)}%` : ''}</small>` : '無法懸停', r.hover && r.hover.throttle < 0.6 ? '' : 'bad')}
      ${strict
    ? stat('懸停電流', r.hover ? `${r.hover.batteryA.toFixed(2)} A<small>${model.motorCount} × ${((r.hover.batteryA - model.avionicsA) / model.motorCount).toFixed(2)} A 馬達＋${model.avionicsA.toFixed(1)} A 航電與 LED（電池 60% 時）</small>` : '—')
    : stat('懸停電流', r.hover ? `${r.hover.batteryA.toFixed(1)} A` : '—')}
      ${stat('懸停時間（實務估計）', `${formatMinutes(r.flightMinReal)}<small>理想值 ${formatMinutes(r.flightMin)} ÷ ${r.hoverReal ? r.hoverReal.factor.toFixed(2) : '—'}（${design.motor.brushed ? '有刷微型機' : `${design.prop.d} 吋槳`}的實務修正）</small>`)}
      ${strict && r.match ? stat('比賽強度可飛', `${formatMinutes(r.match.minutes)}<small>約懸停電流 × ${MATCH_FACTOR}（${r.match.amps.toFixed(1)} A）；一局 ${SET_MIN} 分鐘，${r.match.enough ? `夠撐一局（每局換一顆電池，一場三局要 3 顆）` : '撐不完一局'}</small>`, r.match.enough ? 'good' : 'bad') : ''}
      ${r.envelope ? stat('槳尖包絡', `${r.envelope.envelopeMm.toFixed(1)} mm<small>球籠內徑 ${r.envelope.innerMm} mm，每側餘裕 ${r.envelope.marginMm.toFixed(1)} mm</small>`, r.envelope.ok ? 'good' : 'bad') : ''}`}
      ${stat('滿油門電流', `${r.full.batteryA.toFixed(1)} A<small>${model.motorCount} × ${r.full.motorA.toFixed(1)} A 馬達＋${(r.full.batteryA - r.full.motorA * model.motorCount).toFixed(1)} A 航電；是所有馬達同時滿載的數秒峰值${r.hover ? `，懸停只需 ${r.hover.batteryA.toFixed(1)} A` : ''}</small>`)}
      ${stat('滿油門電壓下降', `${r.full.sag.toFixed(2)} V`)}
      ${r.cruise ? stat(model.wing ? '巡航時間' : '固定翼巡航時間', formatMinutes(r.cruise.minutes), 'good') : ''}
      ${r.cruise ? stat('巡航航程', `${r.cruise.rangeKm.toFixed(0)} km`, 'good') : ''}
    </div>
    ${bar('電調負載（單路）', r.checks.esc.perChannel, model.esc.ratingA, 'A', `每路滿油門 ${r.checks.esc.perChannel.toFixed(1)} A，在單路額定 ${model.esc.ratingA} A 內。`, `超過電調單路額定！每路 ${r.checks.esc.perChannel.toFixed(1)} A ＞ ${model.esc.ratingA} A。`)}
    ${bar('電池放電（C 值）', r.full.batteryA, r.battMaxA, 'A', `${b.mAh}mAh × ${b.C}C = ${r.battMaxA.toFixed(0)} A 可持續輸出。`, `${b.mAh}mAh × ${b.C}C 只能提供 ${r.battMaxA.toFixed(0)} A，電池會過熱與嚴重壓降。`)}
    ${floorBar('滿油門每芯電壓', r.checks.vcell.value, r.checks.vcell.limit, chem.full, 'V', `每芯 ${r.checks.vcell.value.toFixed(2)} V，高於 ${r.checks.vcell.limit.toFixed(1)} V 安全門檻。`, `⚠ 每芯只剩 ${r.checks.vcell.value.toFixed(2)} V，低於 ${r.checks.vcell.limit.toFixed(1)} V 安全門檻，電池會過度放電！`)}
    ${bar('馬達電流（單顆）', r.full.motorA, design.motor.maxA, 'A', '在馬達額定內。', '超過馬達最大電流，會過熱。')}
    ${r.pdb ? bar(`配電（${r.pdb.name}）峰值`, r.pdb.peakUse, r.pdb.peakA, 'A', `滿油門 ${r.pdb.peakUse.toFixed(0)} A 在峰值額定 ${r.pdb.peakA} A 內；懸停 ${r.pdb.contUse.toFixed(0)} A 對持續額定 ${r.pdb.contA} A。`, `滿油門 ${r.pdb.peakUse.toFixed(0)} A 超過配電峰值額定 ${r.pdb.peakA} A！`) : ''}
    ${r.rules && strict ? strictRulesHtml(model, r) : ''}
    ${r.rules && !strict ? `<div class="rules"><h4>${model.rules.cls} 比賽規則檢查（FAI CIAM F9 2026）</h4><table class="table stack"><thead><tr><th>檢查項目</th><th>目前</th><th>FAI 規則</th></tr></thead><tbody>${r.rules.map((c) => `<tr class="${c.ok ? '' : 'bad'}"><td data-label="檢查項目">${c.ok ? '✓' : '✗'} ${c.label}</td><td data-label="目前">${c.value}</td><td data-label="FAI 規則" class="muted">${c.limit}</td></tr>`).join('')}</tbody></table><p class="hint">球場 ${model.rules.arena}；球門圈內徑 ${model.rules.ringInnerCm} cm、外徑 ${model.rules.ringOuterCm} cm。每隊 3–5 架，只有前鋒穿過對方球門圈才算得分；一場三局、每局 3 分鐘，先贏兩局者勝。</p></div>` : ''}
    ${r.warnings.length ? `<ul class="warnings">${r.warnings.map((w) => `<li class="${w.advisory ? 'advisory' : ''}">${w.text}</li>`).join('')}</ul>` : ''}
    <p class="assume">估算假設：${model.wing ? `可用電量 80%、無風、以 ${model.wing.cruiseSpeed} m/s 平飛巡航` : '可用電量 80%、無風、純懸停（不含爬升與機動）'}、海平面 15 °C 空氣密度。${model.wing ? '巡航時間是理想值，實際飛行通常再少 20–40%。' : '理想懸停公式用靜態推力、不含姿態修正；小槳在低雷諾數下效率差、涵道與機身也會擋風，所以「實務估計」再按槳徑除以 1.15（10 吋以上）到 2（3 吋以下）。花式或競速飛行的電流是懸停的 2–4 倍，時間會更短。'}</p>
    ${model.wing ? `<p class="hint">固定翼靠機翼產生升力，推力只需克服阻力：平飛時需要的推力約為重量 ÷ 升阻比（${model.wing.liftToDrag}），所以推重比小於 1 也能飛。推重比越高，滑跑越短、爬升越快。</p>` : ''}
    ${model.layout === 'heli' ? `<p class="hint">直升機的主馬達經 11.5:1 齒輪減速帶動主旋翼，馬達選單中的「主軸等效 KV」已換算齒比。尾旋翼與高轉速主旋翼的阻力約吃掉四成功率，所以推力已乘上 ${Math.round(model.thrustEff * 100)}% 效率。</p>` : ''}
    ${r.cruise && model.vtol ? `<p class="hint">VTOL 的懸停時間只代表升力馬達持續懸停；實際任務多半是起降各約 1 分鐘懸停，其餘時間以固定翼巡航（${model.vtol.cruiseSpeed} m/s，升阻比約 ${model.vtol.liftToDrag}）。</p>
    <p class="hint">法規提醒：巡航航程 ${r.cruise.rangeKm.toFixed(0)} km 遠超過目視範圍。依台灣民航法規，遙控無人機原則上須在目視範圍內操作，超視距（BVLOS）、夜間或特定區域飛行要先向民航局申請核准；自用機 250 g 以上也要註冊並由持證操作人飛行。</p>` : ''}`;

  const pts = [0.25, 0.5, 0.75, 1].map((t) => ({ t, hover: false }));
  if (r.hoverFull) pts.push({ t: r.hoverFull.throttle, hover: true });
  pts.sort((a, b2) => a.t - b2.t);
  const rows = pts.map(({ t, hover }) => {
    const op = operatingPoint(design, t, 1);
    return `<tr class="${hover ? 'hover-row' : ''}"><td>${hover ? `懸停 ${(t * 100).toFixed(0)}%` : `${t * 100}%`}</td><td>${formatMass(op.thrustG)}</td><td>${op.batteryA.toFixed(1)} A</td><td>${op.voltage.toFixed(2)} V</td><td>${Math.round(op.rpm).toLocaleString()}</td><td>${op.powerW.toFixed(0)} W</td></tr>`;
  }).join('');
  root.querySelector('#curve').innerHTML = `
    <div class="panel-head"><h3>油門曲線（滿電）</h3></div>
    ${curveSvg(model, r)}
    <details><summary>數字表</summary>
    <table class="table"><thead><tr><th>油門</th><th>總推力</th><th>電流</th><th>電池電壓</th><th>轉速 rpm</th><th>功率</th></tr></thead><tbody>${rows}</tbody></table></details>
    ${model.wing ? `<p class="hint">表中「總推力」是靜止時的推力；飛行中空速越快，螺旋槳吃到的相對氣流越大，推力會下降（螺距速度約 ${Math.round(operatingPoint(design, 1, 1).rpm / 60 * design.prop.p * 0.0254)} m/s 時趨近於零）。</p>` : `<p class="hint">「懸停」列是滿電時總推力剛好等於起飛重量 ${formatMass(r.auw)} 的油門。推力並非單純與油門平方成正比：電流越大，電池內阻造成的電壓下降（sag）越明顯，所以高油門的推力會比平方關係推算的少。電池用到約 60% 時電壓較低，懸停油門會升到 ${r.hover ? (r.hover.throttle * 100).toFixed(0) + '%' : '—'}（上方計算結果採用這個較保守的值）。</p>`}`;

  const parts = model.parts.map((p) => ({ p, w: partWeight(model, p, sel) }));
  if (sel.payload > 0) parts.push({ p: { name: '自訂酬載', qty: 1 }, w: sel.payload });
  parts.sort((a, b2) => b2.w - a.w);
  const total = r.auw;
  root.querySelector('#weights').innerHTML = `
    <div class="panel-head"><h3>重量分佈</h3><strong>${formatPartMass(model, total)}</strong></div>
    <ul class="weights">${parts.map(({ p, w }) => `<li><span>${p.name}${partQty(model, p) > 1 ? ` ×${partQty(model, p)}` : ''}</span><span class="wbar"><i style="width:${(w / total) * 100}%"></i></span><strong>${formatPartMass(model, w)}</strong></li>`).join('')}</ul>`;

  const c = costBreakdown(model, sel);
  root.querySelector('#cost').innerHTML = `
    <div class="panel-head"><h3>成本估算</h3><strong>${formatNT(c.total)}</strong></div>
    <div class="grid-2 cost-grid">
      <table class="table"><thead><tr><th>分類</th><th>品項數</th><th>小計</th></tr></thead><tbody>
        ${Object.values(c.groups).map((g) => `<tr><td>${g.label}</td><td>${g.count}</td><td>${formatNT(g.total)}</td></tr>`).join('')}
        <tr class="total"><td><strong>合計（約）</strong></td><td>${c.rows.length}</td><td><strong>${formatNT(c.total)}</strong></td></tr>
      </tbody></table>
      <table class="table"><thead><tr><th>零件</th><th>數量</th><th>單價</th><th>小計</th></tr></thead><tbody>
        ${[...c.rows].sort((a, b) => b.total - a.total).map((r) => `<tr><td>${r.name}</td><td>${r.qty}</td><td>${r.unit ? formatNT(r.unit) : '—'}</td><td>${r.total ? formatNT(r.total) : '含在其他零件'}</td></tr>`).join('')}
      </tbody></table>
    </div>
    <p class="hint">教學用參考價（新台幣），依規格粗估，不含遙控器、眼鏡、充電器與運費。換電池、馬達或螺旋槳後會即時更新。</p>`;
}

/** 電池串數與電調／馬達／飛控的適用電壓。 */
function voltHtml(r) {
  if (!r.volts?.length) return '';
  const n = r.design.battery.cells;
  return `<div class="fixed-spec volt ${r.volts.every((v) => v.ok) ? '' : 'bad'}"><span>電壓額定（電池 ${n}S）</span>
    <strong>${r.volts.map((v) => `${v.ok ? '✓' : '✗'} ${v.label.replace(/（.*）/, '')} ${v.range}`).join('　')}</strong>
    <small>電池串數必須落在每個零件的適用範圍內；只看電流會漏掉「高壓電池接低壓電調」這種一通電就燒的錯誤。</small></div>`;
}

/** 酬載範例：約起飛重量的 10%，取好讀的整數。 */
export function payloadExample(auw) {
  const g = auw * 0.1;
  const step = g < 10 ? 1 : g < 100 ? 5 : g < 1000 ? 50 : 500;
  return Math.max(step, Math.round(g / step) * step);
}

/** F9A-B 規則表：目前值／FAI 規則兩欄，下限與上限都寫明符號；場地與球門列為參考資訊。 */
function strictRulesHtml(model, r) {
  const R = model.rules;
  const row = (c) => `<tr class="${c.ok ? '' : 'bad'} ${c.info ? 'info' : ''}"><td data-label="檢查項目">${c.info ? 'ℹ' : c.ok ? '✓' : '✗'} ${c.label}</td><td data-label="目前">${c.value}</td><td data-label="FAI 規則" class="muted">${c.limit}</td></tr>`;
  return `<div class="rules strict-rules"><h4>${R.cls} 比賽規則檢查（FAI CIAM F9 2026 B.1–B.3）</h4>
    <table class="table stack"><thead><tr><th>檢查項目</th><th>目前</th><th>FAI 規則</th></tr></thead><tbody>${r.rules.map(row).join('')}</tbody></table>
    <p class="hint">✓／✗ 是本機的檢查結果，ℹ 是場地與球門的參考規格（FAI 標為建議尺寸）。每隊 3–5 架，只有前鋒穿過對方球門圈才算得分；一場三局、每局 3 分鐘，先贏兩局者勝。</p></div>`;
}

/** 推力曲線取樣（滿電，0–100% 油門）。 */
export function curveSamples(design, n = 21) {
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const op = operatingPoint(design, t, 1);
    return { t, thrustG: op.thrustG, amps: op.batteryA };
  });
}

let curveCache = null;
/** 推力對油門的曲線圖：單一 y 軸（推力），水平線為起飛重量（固定翼為平飛所需推力），標出懸停點。 */
function curveSvg(model, r) {
  const W = 520, H = 240, L = 52, R = 22, T = 14, B = 34;
  const pts = curveSamples(r.design);
  const need = model.wing ? r.auw / model.wing.liftToDrag : r.auw;
  const yMax = Math.max(pts[pts.length - 1].thrustG, need) * 1.08;
  const x = (t) => L + t * (W - L - R);
  const y = (g) => T + (1 - g / yMax) * (H - T - B);
  curveCache = { pts, x, y, L, R, W, H, T, B };
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.thrustG).toFixed(1)}`).join('');
  const yt = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);
  const hov = r.hoverFull;
  const grid = yt.map((g) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}"/><text class="ax" x="${L - 6}" y="${(y(g) + 4).toFixed(1)}" text-anchor="end">${formatMass(g)}</text>`).join('');
  const xt = [0, 25, 50, 75, 100].map((v) => `<text class="ax" x="${x(v / 100)}" y="${H - B + 16}" text-anchor="middle">${v}%</text>`).join('');
  return `<svg class="curve-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="總推力對油門曲線，${hov ? `懸停點約 ${(hov.throttle * 100).toFixed(0)}% 油門` : '無懸停點'}">
    ${grid}${xt}
    <text class="ax" x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">油門</text>
    <line class="need" x1="${L}" x2="${W - R}" y1="${y(need).toFixed(1)}" y2="${y(need).toFixed(1)}"/>
    <text class="need-l" x="${W - R}" y="${(y(need) - 6).toFixed(1)}" text-anchor="end">${model.wing ? `平飛所需推力 ≈ ${formatMass(need)}` : `起飛重量 ${formatMass(need)}`}</text>
    <path class="thrust" d="${path}"/>
    ${hov ? `<line class="hov-l" x1="${x(hov.throttle).toFixed(1)}" x2="${x(hov.throttle).toFixed(1)}" y1="${y(need).toFixed(1)}" y2="${H - B}"/><circle class="hov" cx="${x(hov.throttle).toFixed(1)}" cy="${y(need).toFixed(1)}" r="5"/><text class="hov-t" x="${(x(hov.throttle) + 8).toFixed(1)}" y="${(y(need) + 18).toFixed(1)}">懸停 ${(hov.throttle * 100).toFixed(0)}%</text>` : ''}
    <g id="ctip" visibility="hidden"><line class="cross" y1="${T}" y2="${H - B}"/><circle class="dot" r="4"/><rect class="tipbg" rx="6" width="150" height="40"/><text class="tip1"></text><text class="tip2"></text></g>
    <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>
  </svg>`;
}

function curveHover(e, root) {
  const svg = e.target.closest?.('.curve-svg');
  const tip = root.querySelector('#ctip');
  if (!svg || !tip || !curveCache) { if (tip) tip.setAttribute('visibility', 'hidden'); return; }
  const { pts, x, y, L, R, W, T } = curveCache;
  const box = svg.getBoundingClientRect();
  const sx = ((e.clientX - box.left) / box.width) * W;
  const t = Math.min(1, Math.max(0, (sx - L) / (W - L - R)));
  const p = pts[Math.round(t * (pts.length - 1))];
  const px = x(p.t), py = y(p.thrustG);
  tip.setAttribute('visibility', 'visible');
  tip.querySelector('.cross').setAttribute('x1', px); tip.querySelector('.cross').setAttribute('x2', px);
  const dot = tip.querySelector('.dot'); dot.setAttribute('cx', px); dot.setAttribute('cy', py);
  const bx = px + 160 > W ? px - 158 : px + 8, by = T + 4;
  const bg = tip.querySelector('.tipbg'); bg.setAttribute('x', bx); bg.setAttribute('y', by);
  const t1 = tip.querySelector('.tip1'); t1.setAttribute('x', bx + 8); t1.setAttribute('y', by + 16); t1.textContent = `油門 ${Math.round(p.t * 100)}%・${formatMass(p.thrustG)}`;
  const t2 = tip.querySelector('.tip2'); t2.setAttribute('x', bx + 8); t2.setAttribute('y', by + 32); t2.textContent = `電流 ${p.amps.toFixed(1)} A`;
}
