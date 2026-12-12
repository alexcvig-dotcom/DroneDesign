import { buildQuiz } from '../quiz.js';

export function render(root, app) {
  let seed = Math.floor(Math.random() * 1e6);
  let quiz, idx, score, answered;
  const start = () => { quiz = buildQuiz(app.model, app.report, { seed, count: 8 }); idx = 0; score = 0; answered = null; draw(); };

  const draw = () => {
    if (idx >= quiz.length) {
      app.setQuizBest(score);
      app.log(`測驗完成：${score}/${quiz.length}`);
      if (score >= quiz.length * 0.8) app.task('quiz');
      root.innerHTML = `<section class="panel quiz">
        <h3>測驗完成</h3>
        <p class="score">${score} / ${quiz.length}</p>
        <p>${score === quiz.length ? '滿分！你已經掌握這台機型了。' : score >= quiz.length * 0.75 ? '很好！再看一次錯的題目就更完整了。' : '建議回到設計計算機與組裝頁面再複習一次。'}</p>
        <p class="muted">此機型最佳成績：${app.state.quizBest ?? score} / ${quiz.length}</p>
        <button class="btn" data-act="again">再測一次</button>
      </section>`;
      return;
    }
    const q = quiz[idx];
    root.innerHTML = `<section class="panel quiz">
      <div class="panel-head"><h3>第 ${idx + 1} / ${quiz.length} 題</h3><span class="badge">得分 ${score}</span></div>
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

  root.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-opt]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (opt && answered == null) {
      answered = Number(opt.dataset.opt);
      if (answered === quiz[idx].answer) score++;
      draw();
    } else if (act === 'next') { idx++; answered = null; draw(); }
    else if (act === 'again') { seed++; start(); }
  });
  start();
}
