import { buildQuiz } from '../quiz.js';
import { downloadText, toCsv, printHtml, esc } from './export.js';

const fmtDate = (iso) => { const d = new Date(iso); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function render(root, app) {
  let seed = Math.floor(Math.random() * 1e6);
  let quiz, idx, score, answered, wrong, review;
  const begin = (qs, isReview = false) => { quiz = qs; idx = 0; score = 0; answered = null; wrong = []; review = isReview; draw(); };
  const start = () => begin(buildQuiz(app.model, app.report, { seed, count: 8 }));

  const historyHtml = () => {
    const h = [...(app.state.quizHistory ?? [])].reverse();
    if (!h.length) return '<p class="muted">還沒有作答紀錄。</p>';
    return `<table class="table"><thead><tr><th>日期</th><th>類型</th><th>得分</th></tr></thead><tbody>${h.slice(0, 10).map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${r.review ? '錯題重練' : '測驗'}</td><td>${r.score} / ${r.total}</td></tr>`).join('')}</tbody></table>`;
  };

  const draw = () => {
    if (idx >= quiz.length) {
      if (!review) {
        app.setQuizBest(score);
        if (score >= quiz.length * 0.8) app.task('quiz');
      }
      app.addQuizResult({ score, total: quiz.length, review, wrong: wrong.map((q) => q.q) });
      app.log(`${review ? '錯題重練' : '測驗'}完成：${score}/${quiz.length}`);
      root.innerHTML = `<div class="grid-2"><section class="panel quiz">
        <h3>${review ? '錯題重練完成' : '測驗完成'}</h3>
        <p class="score">${score} / ${quiz.length}</p>
        <p>${score === quiz.length ? (review ? '錯題都會了！' : '滿分！你已經掌握這台機型了。') : score >= quiz.length * 0.75 ? '很好！再看一次錯的題目就更完整了。' : '建議回到設計計算機與組裝頁面再複習一次。'}</p>
        <p class="muted">此機型最佳成績：${app.state.quizBest ?? score} / 8${review ? '（錯題重練不計入最佳成績與任務）' : ''}</p>
        ${wrong.length ? `<details class="review" open><summary>錯了 ${wrong.length} 題，看解說</summary><ol>${wrong.map((q) => `<li><strong>${q.q}</strong><br>正解：${q.options[q.answer]}<br><span class="muted">${q.explain}</span></li>`).join('')}</ol></details>` : ''}
        <div class="btn-row">
          ${wrong.length ? '<button class="btn" data-act="retry">重答錯的題目</button>' : ''}
          <button class="btn ${wrong.length ? 'ghost' : ''}" data-act="again">換一組新題目</button>
        </div>
      </section>
      <section class="panel"><div class="panel-head"><h3>作答紀錄・${app.model.short}</h3><div class="btn-row"><button class="btn small ghost" data-act="csv">匯出 CSV</button><button class="btn small ghost" data-act="print">列印</button></div></div>${historyHtml()}</section></div>`;
      return;
    }
    const q = quiz[idx];
    root.innerHTML = `<section class="panel quiz">
      <div class="panel-head"><h3>${review ? '錯題重練・' : ''}第 ${idx + 1} / ${quiz.length} 題</h3><span class="badge">得分 ${score}</span></div>
      <p class="question">${q.q}</p>
      <div class="options">${q.options.map((o, i) => {
        let cls = '';
        if (answered != null) cls = i === q.answer ? 'right' : i === answered ? 'wrong' : 'dim';
        return `<button class="option ${cls}" data-opt="${i}" ${answered != null ? 'disabled' : ''}>${String.fromCharCode(65 + i)}. ${o}</button>`;
      }).join('')}</div>
      ${answered != null ? `<div class="explain ${answered === q.answer ? 'good' : 'bad'}"><strong>${answered === q.answer ? '答對了！' : '答錯了。'}</strong> ${q.explain}</div>
        <button class="btn" data-act="next">${idx + 1 === quiz.length ? '看結果' : '下一題'}</button>` : ''}
    </section>`;
  };

  const exportRows = () => [['日期', '機型', '類型', '得分', '題數', '答錯的題目'], ...(app.state.quizHistory ?? []).map((r) => [fmtDate(r.date), app.model.name, r.review ? '錯題重練' : '測驗', r.score, r.total, (r.wrong ?? []).join('｜')])];
  root.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-opt]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (opt && answered == null) {
      answered = Number(opt.dataset.opt);
      if (answered === quiz[idx].answer) score++; else wrong.push(quiz[idx]);
      draw();
    } else if (act === 'next') { idx++; answered = null; draw(); }
    else if (act === 'again') { seed++; start(); }
    else if (act === 'retry') { const w = wrong; begin(w.map((q) => ({ ...q })), true); }
    else if (act === 'csv') downloadText(`測驗成績-${app.model.id}.csv`, toCsv(exportRows()), 'text/csv');
    else if (act === 'print') printHtml(`${app.model.name} 測驗成績`, `<table><thead><tr>${exportRows()[0].map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${exportRows().slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
  });
  start();
}
