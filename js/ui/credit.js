// 圖片出處標示（作者、授權、來源連結）。資料來自 js/data/media.js，一律跳脫。

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 例：「照片：作者 · CC BY-SA 4.0 · Wikimedia Commons」 */
export function creditHtml(m, label = '照片') {
  const lic = m.licenseUrl ? `<a href="${esc(m.licenseUrl)}" target="_blank" rel="noopener">${esc(m.license)}</a>` : esc(m.license);
  const src = m.source ? `<a href="${esc(m.source)}" target="_blank" rel="noopener">${esc(m.sourceName ?? '來源')}</a>` : '';
  return [`${label}：${esc(m.author || '佚名')}`, lic, src].filter(Boolean).join(' · ');
}
