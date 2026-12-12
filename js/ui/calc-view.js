import { MOTORS, PROPS, BATTERIES, CHEMISTRY } from '../data/catalog.js';
import { operatingPoint, formatMass, formatMinutes } from '../physics.js';
import { partWeight, partQty, propFit } from '../build.js';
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

function select(kind, label, ids, catalog, value, desc, note = () => '') {
  return `<label class="field"><span>${label}</span>
    <select data-sel="${kind}">${ids.map((id) => `<option value="${id}" ${id === value ? 'selected' : ''}>${catalog[id].name}${note(id)}</option>`).join('')}</select>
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

  root.querySelector('#inputs').innerHTML = `
    <div class="panel-head"><h3>動力組合</h3></div>
    ${select('battery', '電池', model.options.battery, BATTERIES, sel.battery, `${chem.label}，標稱 ${(b.cells * chem.nominal).toFixed(1)} V、滿電 ${(b.cells * chem.full).toFixed(1)} V，${formatMass(b.w)}`)}
    ${select('motor', '馬達', model.options.motor, MOTORS, sel.motor, `最大持續 ${design.motor.maxA} A，單顆 ${formatMass(design.motor.w)}`)}
    ${select('prop', '螺旋槳', model.options.prop, PROPS, sel.prop, `${design.prop.blades} 葉，螺距／直徑 ${(design.prop.p / design.prop.d).toFixed(2)}${r.checks.prop.ok ? '' : '　<b class="bad">⚠ 超過機架槳徑上限</b>'}`, (id) => (propFit(model, PROPS[id]).ok ? '' : '（⚠ 不相容：槳太大）'))}
    <div class="fixed-spec"><span>電調</span><strong>${model.esc.name}</strong><small>單路額定 ${model.esc.ratingA} A（共 ${model.motorCount} 路，每顆馬達各自一路，額定不能相加）</small></div>
    <p class="hint">變更會同步到上方統計、接線圖、韌體 CLI 與模擬器。</p>`;

  const stat = (label, value, cls = '') => `<div class="kpi ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const twCls = r.tw < model.minTw ? 'bad' : 'good';
  root.querySelector('#results').innerHTML = `
    <div class="panel-head"><h3>計算結果</h3><span class="badge ${r.warnings.length ? 'bad' : 'good'}">${r.warnings.length ? `${r.warnings.length} 項警告` : '設計合理'}</span></div>
    <div class="kpis">
      ${stat('起飛重量', formatMass(r.auw))}
      ${stat('總推力（滿油門）', formatMass(r.full.thrustG))}
      ${stat('推重比', `${r.tw.toFixed(2)}:1`, twCls)}
      ${r.wing ? `
      ${stat('翼負載', `${r.wing.loading.toFixed(1)} g/dm²<small>翼面積 ${(model.wing.wingAreaM2 * 100).toFixed(0)} dm²，展弦比 ${r.wing.aspect.toFixed(1)}</small>`, r.wing.loading > 45 ? 'bad' : '')}
      ${stat('失速速度', `${r.wing.stallSpeed.toFixed(1)} m/s<small>約 ${(r.wing.stallSpeed * 3.6).toFixed(0)} km/h；起飛需超過此速度</small>`)}
      ${stat('巡航電流', `${r.cruise.amps.toFixed(1)} A<small>${model.wing.cruiseSpeed} m/s 平飛約 ${r.cruise.powerW.toFixed(0)} W</small>`)}` : `
      ${stat('懸停油門', r.hover ? `${(r.hover.throttle * 100).toFixed(0)}%<small>電池 60% 時${r.hoverFull ? `；滿電 ${(r.hoverFull.throttle * 100).toFixed(0)}%` : ''}</small>` : '無法懸停', r.hover && r.hover.throttle < 0.6 ? '' : 'bad')}
      ${stat('懸停電流', r.hover ? `${r.hover.batteryA.toFixed(1)} A` : '—')}
      ${stat('懸停時間', formatMinutes(r.flightMin))}`}
      ${stat('滿油門電流', `${r.full.batteryA.toFixed(1)} A<small>${model.motorCount} × ${r.full.motorA.toFixed(1)} A 馬達＋${(r.full.batteryA - r.full.motorA * model.motorCount).toFixed(1)} A 航電</small>`)}
      ${stat('滿油門電壓下降', `${r.full.sag.toFixed(2)} V`)}
      ${r.cruise ? stat(model.wing ? '巡航時間' : '固定翼巡航時間', formatMinutes(r.cruise.minutes), 'good') : ''}
      ${r.cruise ? stat('巡航航程', `${r.cruise.rangeKm.toFixed(0)} km`, 'good') : ''}
    </div>
    ${bar('電調負載（單路）', r.checks.esc.perChannel, model.esc.ratingA, 'A', `每路滿油門 ${r.checks.esc.perChannel.toFixed(1)} A，在單路額定 ${model.esc.ratingA} A 內。`, `超過電調單路額定！每路 ${r.checks.esc.perChannel.toFixed(1)} A ＞ ${model.esc.ratingA} A。`)}
    ${bar('電池放電（C 值）', r.full.batteryA, r.battMaxA, 'A', `${b.mAh}mAh × ${b.C}C = ${r.battMaxA.toFixed(0)} A 可持續輸出。`, `${b.mAh}mAh × ${b.C}C 只能提供 ${r.battMaxA.toFixed(0)} A，電池會過熱與嚴重壓降。`)}
    ${floorBar('滿油門每芯電壓', r.checks.vcell.value, r.checks.vcell.limit, chem.full, 'V', `每芯 ${r.checks.vcell.value.toFixed(2)} V，高於 ${r.checks.vcell.limit.toFixed(1)} V 安全門檻。`, `⚠ 每芯只剩 ${r.checks.vcell.value.toFixed(2)} V，低於 ${r.checks.vcell.limit.toFixed(1)} V 安全門檻，電池會過度放電！`)}
    ${bar('馬達電流（單顆）', r.full.motorA, design.motor.maxA, 'A', '在馬達額定內。', '超過馬達最大電流，會過熱。')}
    ${r.rules ? `<div class="rules"><h4>${model.rules.cls} 比賽規則檢查（FAI CIAM F9 2026）</h4><table class="table"><tbody>${r.rules.map((c) => `<tr class="${c.ok ? '' : 'bad'}"><td>${c.ok ? '✓' : '✗'} ${c.label}</td><td>${c.value}</td><td class="muted">上限 ${c.limit}</td></tr>`).join('')}</tbody></table><p class="hint">球場 ${model.rules.arena}；球門圈內徑 ${model.rules.ringInnerCm} cm、外徑 ${model.rules.ringOuterCm} cm。每隊 3–5 架，只有前鋒穿過對方球門圈才算得分；一場三局、每局 3 分鐘，先贏兩局者勝。</p></div>` : ''}
    ${r.warnings.length ? `<ul class="warnings">${r.warnings.map((w) => `<li>${w.text}</li>`).join('')}</ul>` : ''}
    ${model.wing ? `<p class="hint">固定翼靠機翼產生升力，推力只需克服阻力：平飛時需要的推力約為重量 ÷ 升阻比（${model.wing.liftToDrag}），所以推重比小於 1 也能飛。推重比越高，滑跑越短、爬升越快。</p>` : ''}
    ${model.layout === 'heli' ? `<p class="hint">直升機的主馬達經 11.5:1 齒輪減速帶動主旋翼，馬達選單中的「主軸等效 KV」已換算齒比。尾旋翼與高轉速主旋翼的阻力約吃掉四成功率，所以推力已乘上 ${Math.round(model.thrustEff * 100)}% 效率。</p>` : ''}
    ${r.cruise && model.vtol ? `<p class="hint">VTOL 的懸停時間只代表升力馬達持續懸停；實際任務多半是起降各約 1 分鐘懸停，其餘時間以固定翼巡航（${model.vtol.cruiseSpeed} m/s，升阻比約 ${model.vtol.liftToDrag}）。</p>` : ''}`;

  const pts = [0.25, 0.5, 0.75, 1].map((t) => ({ t, hover: false }));
  if (r.hoverFull) pts.push({ t: r.hoverFull.throttle, hover: true });
  pts.sort((a, b2) => a.t - b2.t);
  const rows = pts.map(({ t, hover }) => {
    const op = operatingPoint(design, t, 1);
    return `<tr class="${hover ? 'hover-row' : ''}"><td>${hover ? `懸停 ${(t * 100).toFixed(0)}%` : `${t * 100}%`}</td><td>${formatMass(op.thrustG)}</td><td>${op.batteryA.toFixed(1)} A</td><td>${op.voltage.toFixed(2)} V</td><td>${Math.round(op.rpm).toLocaleString()}</td><td>${op.powerW.toFixed(0)} W</td></tr>`;
  }).join('');
  root.querySelector('#curve').innerHTML = `
    <div class="panel-head"><h3>油門曲線（滿電）</h3></div>
    <table class="table"><thead><tr><th>油門</th><th>總推力</th><th>電流</th><th>電池電壓</th><th>轉速 rpm</th><th>功率</th></tr></thead><tbody>${rows}</tbody></table>
    ${model.wing ? `<p class="hint">表中「總推力」是靜止時的推力；飛行中空速越快，螺旋槳吃到的相對氣流越大，推力會下降（螺距速度約 ${Math.round(operatingPoint(design, 1, 1).rpm / 60 * design.prop.p * 0.0254)} m/s 時趨近於零）。</p>` : `<p class="hint">「懸停」列是滿電時總推力剛好等於起飛重量 ${formatMass(r.auw)} 的油門。推力並非單純與油門平方成正比：電流越大，電池內阻造成的電壓下降（sag）越明顯，所以高油門的推力會比平方關係推算的少。電池用到約 60% 時電壓較低，懸停油門會升到 ${r.hover ? (r.hover.throttle * 100).toFixed(0) + '%' : '—'}（上方計算結果採用這個較保守的值）。</p>`}`;

  const parts = model.parts.map((p) => ({ p, w: partWeight(model, p, sel) })).sort((a, b2) => b2.w - a.w);
  const total = r.auw;
  root.querySelector('#weights').innerHTML = `
    <div class="panel-head"><h3>重量分佈</h3><strong>${formatMass(total)}</strong></div>
    <ul class="weights">${parts.map(({ p, w }) => `<li><span>${p.name}${partQty(model, p) > 1 ? ` ×${partQty(model, p)}` : ''}</span><span class="wbar"><i style="width:${(w / total) * 100}%"></i></span><strong>${formatMass(w)}</strong></li>`).join('')}</ul>`;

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
