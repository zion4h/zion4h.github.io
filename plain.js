'use strict';
(() => {
  // 首页搜索
  const q = document.getElementById('q');
  if (q) {
    const items = [...document.querySelectorAll('main article')].map(e => [e, `${e.textContent} ${e.dataset.k}`.toLowerCase()]);
    const run = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/);
      let n = 0;
      for (const [e, t] of items) { e.hidden = !words.every(w => t.includes(w)); n += !e.hidden; }
      document.querySelectorAll('main section').forEach(s => { s.hidden = !s.querySelector('article:not([hidden])'); });
      document.getElementById('no').hidden = n > 0;
    };
    q.oninput = run;
    run();
    addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== q && !e.metaKey && !e.ctrlKey) { e.preventDefault(); q.focus(); }
    });
  }

  // 公式
  if (window.katex) document.querySelectorAll('.tex').forEach(e => katex.render(e.textContent, e, { displayMode: e.hasAttribute('data-d'), throwOnError: false }));

  // 评论：快滚到底时才加载
  const box = document.getElementById('comments');
  if (box) {
    const cdn = 'https://cdn.jsdelivr.net/npm/gitalk@1.7.2/dist/gitalk';
    const load = () => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `${cdn}.css`;
      document.head.prepend(css);
      const js = document.createElement('script');
      js.src = `${cdn}.min.js`;
      js.onload = () => new Gitalk(JSON.parse(box.dataset.gitalk)).render('comments');
      document.head.append(js);
    };
    // 登录 GitHub 后会带着 code 跳回来，这时要马上加载
    if (new URLSearchParams(location.search).has('code')) load();
    else new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); load(); } }, { rootMargin: '600px' }).observe(box);
  }
})();
