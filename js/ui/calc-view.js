import { MOTORS, PROPS, BATTERIES, CHEMISTRY } from '../data/catalog.js';
import { operatingPoint, formatMass, formatMinutes } from '../physics.js';
import { partWeight, partQty } from '../build.js';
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
    const k = e.target.dataset.sel;
    if (!k) return;
    app.setSel({ [k]: e.target.value });
    draw(root, app);
  });
  draw(root, app);
}

function select(kind, label, ids, catalog, value, desc) {
  return `<label class="field"><span>${label}</span>
    <select data-sel="${kind}">${ids.map((id) => `<option value="${id}" ${id === value ? 'selected' : ''}>${catalog[id].name}</option>`).join('')}</select>
    <small>${desc}</small></label>`;
}

function bar(label, value, limit, unit, okText, badText) {
  const scale = Math.max(limit, value) * 1.1;
  const bad = value > limit;
  const warn = !bad && value > limit * 0.85;
  return `<div class="bar-row ${bad ? 'bad' : warn ? 'warn' : 'good'}">
    <div class="bar-label"><span>${label}</span><strong>${value.toFixed(value < 10 ? 1 : 0)} / ${limit.toFixed(limit < 10 ? 1 : 0)} ${unit}</strong></div>
    <div class="bar"><div class="fill" style="width:${(value / scale) * 100}%"></div><div class="limit" style="left:${(limit / scale) * 100}%" title="上限"></div></div>
    <small>${bad ? badText : warn ? '接近上限，建議保留 15% 以上餘裕。' : okText}</small>
  </div>`;
}

function draw(root, app) {
  const { model, sel } = app;
  const r = app.report;
  const { design } = r;
  const b = design.battery;
  const chem = CHEMISTRY[b.chem];

  root.querySelector('#inputs').innerHTML = `
    <div class="panel-head"><h3>動力組合</h3></div>
    ${select('battery', '電池', model.options.battery, BATTERIES, sel.battery, `${chem.label}，標稱 ${(b.cells * chem.nominal).toFixed(1)} V、滿電 ${(b.cells * chem.full).toFixed(1)} V，${formatMass(b.w)}`)}
    ${select('motor', '馬達', model.options.motor, MOTORS, sel.motor, `最大持續 ${design.motor.maxA} A，單顆 ${formatMass(design.motor.w)}`)}
    ${select('prop', '螺旋槳', model.options.prop, PROPS, sel.prop, `${design.prop.blades} 葉，螺距／直徑 ${(design.prop.p / design.prop.d).toFixed(2)}`)}
    <div class="fixed-spec"><span>電調</span><strong>${model.esc.name}</strong><small>每路 ${model.esc.ratingA} A × ${model.motorCount} = ${model.esc.ratingA * model.motorCount} A</small></div>
    <p class="hint">變更會同步到上方統計、接線圖、韌體 CLI 與模擬器。</p>`;

  const stat = (label, value, cls = '') => `<div class="kpi ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const twCls = r.tw < model.minTw ? 'bad' : 'good';
  root.querySelector('#results').innerHTML = `
    <div class="panel-head"><h3>計算結果</h3><span class="badge ${r.warnings.length ? 'bad' : 'good'}">${r.warnings.length ? `${r.warnings.length} 項警告` : '設計合理'}</span></div>
    <div class="kpis">
      ${stat('起飛重量', formatMass(r.auw))}
      ${stat('總推力（滿油門）', formatMass(r.full.thrustG))}
      ${stat('推重比', `${r.tw.toFixed(2)}:1`, twCls)}
      ${stat('懸停油門', r.hover ? `${(r.hover.throttle * 100).toFixed(0)}%` : '無法懸停', r.hover && r.hover.throttle < 0.6 ? '' : 'bad')}
      ${stat('懸停電流', r.hover ? `${r.hover.batteryA.toFixed(1)} A` : '—')}
      ${stat('懸停時間', formatMinutes(r.flightMin))}
      ${stat('滿油門電流', `${r.full.batteryA.toFixed(0)} A`)}
      ${stat('滿油門電壓下降', `${r.full.sag.toFixed(2)} V`)}
      ${r.cruise ? stat('固定翼巡航時間', formatMinutes(r.cruise.minutes), 'good') : ''}
      ${r.cruise ? stat('巡航航程', `${r.cruise.rangeKm.toFixed(0)} km`, 'good') : ''}
    </div>
    ${bar('電調負載（總電流）', r.escTotalA, r.escLimitA, 'A', `每路 ${r.checks.esc.perChannel.toFixed(1)} A，在 ${model.esc.ratingA} A 額定內。`, `超過電調額定！每路 ${r.checks.esc.perChannel.toFixed(1)} A ＞ ${model.esc.ratingA} A。`)}
    ${bar('電池放電（C 值）', r.full.batteryA, r.battMaxA, 'A', `${b.mAh}mAh × ${b.C}C = ${r.battMaxA.toFixed(0)} A 可持續輸出。`, `${b.mAh}mAh × ${b.C}C 只能提供 ${r.battMaxA.toFixed(0)} A，電池會過熱與嚴重壓降。`)}
    ${bar('馬達電流（單顆）', r.full.motorA, design.motor.maxA, 'A', '在馬達額定內。', '超過馬達最大電流，會過熱。')}
    ${r.warnings.length ? `<ul class="warnings">${r.warnings.map((w) => `<li>${w.text}</li>`).join('')}</ul>` : ''}
    ${r.cruise ? `<p class="hint">VTOL 的懸停時間只代表升力馬達持續懸停；實際任務多半是起降各約 1 分鐘懸停，其餘時間以固定翼巡航（${model.vtol.cruiseSpeed} m/s，升阻比約 ${model.vtol.liftToDrag}）。</p>` : ''}`;

  const rows = [0.25, 0.5, 0.75, 1].map((t) => {
    const op = operatingPoint(design, t, 1);
    return `<tr><td>${t * 100}%</td><td>${formatMass(op.thrustG)}</td><td>${op.batteryA.toFixed(1)} A</td><td>${op.voltage.toFixed(2)} V</td><td>${Math.round(op.rpm).toLocaleString()}</td><td>${op.powerW.toFixed(0)} W</td></tr>`;
  }).join('');
  root.querySelector('#curve').innerHTML = `
    <div class="panel-head"><h3>油門曲線（滿電）</h3></div>
    <table class="table"><thead><tr><th>油門</th><th>總推力</th><th>電流</th><th>電池電壓</th><th>轉速 rpm</th><th>功率</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="hint">電流越大，電池內阻造成的電壓下降（sag）越明顯；模擬器的 OSD 會即時顯示。</p>`;

  const parts = model.parts.map((p) => ({ p, w: partWeight(model, p, sel) })).sort((a, b2) => b2.w - a.w);
  const total = r.auw;
  root.querySelector('#weights').innerHTML = `
    <div class="panel-head"><h3>重量分佈</h3><strong>${formatMass(total)}</strong></div>
    <ul class="weights">${parts.map(({ p, w }) => `<li><span>${p.name}${partQty(model, p) > 1 ? ` ×${partQty(model, p)}` : ''}</span><span class="wbar"><i style="width:${(w / total) * 100}%"></i></span><strong>${formatMass(w)}</strong></li>`).join('')}</ul>`;

  const c = costBreakdown(model, sel);
  root.querySelector('#cost').innerHTML = `
    <div class="panel-head"><h3>成本估算</h3><strong>${formatNT(c.total)}</strong></div>
    <div class="grid-2 cost-grid">
      <table class="table"><thead><tr><th>分類</th><th>零件數</th><th>小計</th></tr></thead><tbody>
        ${Object.values(c.groups).map((g) => `<tr><td>${g.label}</td><td>${g.count}</td><td>${formatNT(g.total)}</td></tr>`).join('')}
        <tr class="total"><td><strong>合計（約）</strong></td><td>${c.rows.length}</td><td><strong>${formatNT(c.total)}</strong></td></tr>
      </tbody></table>
      <table class="table"><thead><tr><th>零件</th><th>數量</th><th>單價</th><th>小計</th></tr></thead><tbody>
        ${[...c.rows].sort((a, b) => b.total - a.total).map((r) => `<tr><td>${r.name}</td><td>${r.qty}</td><td>${r.unit ? formatNT(r.unit) : '—'}</td><td>${r.total ? formatNT(r.total) : '含在其他零件'}</td></tr>`).join('')}
      </tbody></table>
    </div>
    <p class="hint">教學用參考價（新台幣），依規格粗估，不含遙控器、眼鏡、充電器與運費。換電池、馬達或螺旋槳後會即時更新。</p>`;
}
