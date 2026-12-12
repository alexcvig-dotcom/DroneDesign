// 匯出與列印：CSV 下載（含 BOM，Excel 開啟不會亂碼）與「只印報表」的列印模式。

export function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** 二維陣列轉 CSV（RFC 4180：含逗號、引號、換行的欄位加引號）。 */
export function toCsv(rows) {
  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

export function downloadText(filename, text, type = 'text/plain') {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** 把報表放進列印區後呼叫列印；列印樣式只顯示列印區。 */
export function printHtml(title, bodyHtml) {
  let el = document.getElementById('print-area');
  if (!el) { el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
  const d = new Date();
  el.innerHTML = `<h1>${esc(title)}</h1><p class="pmeta">實踐大學 AI無人機中心・無人機設計工坊　列印日期 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}</p>${bodyHtml}`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}
