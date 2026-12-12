import { tasksFor, homework, progress } from '../practice.js';
import { resourcesFor } from '../data/resources.js';

const WHERE = { build: '組裝／拆解', checks: '通電檢查', cli: '韌體 CLI', sim: '模擬飛行', quiz: '測驗' };

export function render(root, app) {
  const draw = () => {
    const { model } = app;
    const done = app.state.tasks ?? {};
    const list = tasksFor(model);
    const p = progress(model, done);
    root.innerHTML = `<div class="grid-2">
      <section class="panel">
        <div class="panel-head"><h3>${model.short} 練習任務</h3><span class="badge ${p.complete ? 'good' : ''}">${p.done} / ${p.total}</span></div>
        <div class="progress"><i style="width:${(p.done / p.total) * 100}%"></i></div>
        <ol class="tasks">${list.map((t) => `<li class="${done[t.id] ? 'ok' : ''}">
          <span class="tk">${done[t.id] ? '✓' : '○'}</span><span>${t.text}</span>
          ${done[t.id] ? '' : `<button class="btn small ghost" data-go="${t.where}">去${WHERE[t.where]}</button>`}</li>`).join('')}</ol>
        <div class="btn-row"><button class="btn small ghost" data-act="reset">重設這台的任務</button></div>
        <p class="hint">任務會在你完成動作時自動打勾，進度存在這個瀏覽器。</p>
      </section>
      <section class="panel">
        <div class="panel-head"><h3>實作作業</h3></div>
        <p>${homework(model)}</p>
        <p class="muted">模擬做完之後，到真實場地重做一次，把實測數據和計算機、模擬器的估計值放在一起比較。</p>
        <h4 class="res-h">延伸資源（官方文件，另開新分頁）</h4>
        <ul class="resources">${resourcesFor(model).map((r) => `<li><span class="tag">${r.kind}</span><a href="${r.url}" target="_blank" rel="noopener noreferrer">${r.title} ↗</a></li>`).join('')}</ul>
      </section>
    </div>`;
  };
  root.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go) return app.goto(go);
    if (e.target.closest('[data-act="reset"]')) { app.state.tasks = {}; app.log('練習任務已重設'); draw(); }
  });
  draw();
}
