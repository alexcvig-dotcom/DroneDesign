import { partInfo } from '../data/part-info.js';
import { formatPartMass } from '../physics.js';
import { formatNT } from '../cost.js';

/** 零件說明卡 HTML。沒有選取零件時顯示提示文字。 */
export function partCardHtml(app, partId, emptyText = '點選任一零件查看說明。') {
  const info = partId ? partInfo(app.model, partId, app.sel, app.build.installed) : null;
  if (!info) return `<div class="part-card empty">${emptyText}</div>`;
  return `<div class="part-card">
    <div class="pc-head"><span class="badge ${info.installed ? 'good' : ''}">${info.installed ? '已安裝' : '未安裝'}</span>
      <strong>${info.name}${info.qty > 1 ? ` ×${info.qty}` : ''}</strong></div>
    ${info.spec ? `<div class="pc-spec">${info.spec}</div>` : ''}
    <p>${info.role}</p>
    <div class="pc-meta"><span>重量 <strong>${formatPartMass(app.model, info.weightG)}</strong>${app.model.soccerStrict && info.qty > 1 ? `（每個 ${formatPartMass(app.model, info.weightG / info.qty)}）` : ''}</span>
      <span>參考價 <strong>${info.price ? formatNT(info.price) : '含在其他零件內'}</strong>${info.qty > 1 && info.unitPrice ? `（每個 ${formatNT(info.unitPrice)}）` : ''}</span></div>
    ${info.tip ? `<p class="pc-tip">💡 ${info.tip}</p>` : ''}
    ${info.deps.length || info.neededBy.length ? `<p class="muted pc-deps">${info.deps.length ? `要先裝：${info.deps.join('、')}` : ''}${info.deps.length && info.neededBy.length ? '　' : ''}${info.neededBy.length ? `之後才能裝：${info.neededBy.join('、')}` : ''}</p>` : ''}
  </div>`;
}
