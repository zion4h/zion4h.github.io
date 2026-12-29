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

  // 代码块的复制按钮；浏览器不允许访问剪贴板时不显示
  // 终端记录只复制命令，标了增删的不复制删掉的行，行尾编号和提示符也去掉
  const codeOf = e => [...e.querySelectorAll(e.matches('.ses') ? '.cmd' : '.l:not(.del)')].map(l => {
    const c = l.cloneNode(true);
    c.querySelectorAll('.pr,.n').forEach(x => x.remove());
    return c.textContent;
  }).join('').trimEnd();
  if (navigator.clipboard) document.querySelectorAll('.cb').forEach(e => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '复制';
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(codeOf(e)); b.textContent = '已复制'; } catch { b.textContent = '复制失败'; }
      setTimeout(() => { b.textContent = '复制'; }, 1500);
    };
    e.querySelector('.bar').append(b);
  });

  // 长代码先收起，点一下展开；聚焦的代码块可以用键盘选中，选中后全部恢复清晰
  document.querySelectorAll('.fold').forEach(e => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'more';
    const show = open => { e.classList.toggle('open', open); b.setAttribute('aria-expanded', open); b.textContent = open ? '收起' : `展开全部 ${e.querySelectorAll('.l').length} 行`; };
    b.onclick = () => {
      const open = !e.classList.contains('open');
      show(open);
      if (!open && e.getBoundingClientRect().top < 0) e.scrollIntoView();
    };
    show(false);
    e.append(b);
  });
  document.querySelectorAll('.foc pre').forEach(e => { e.tabIndex = 0; });

  // 点图片在当前页看大图：先完整显示，图比窗口大时再点一下看原尺寸
  // 按 Esc、点空白处或再点一下关闭；按住 Ctrl、Cmd 点还是开新标签页
  document.querySelectorAll('.md img').forEach(img => {
    let a = img.closest('a');
    if (!a) {
      a = document.createElement('a');
      a.href = img.src;
      img.replaceWith(a);
      a.append(img);
    }
    if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(a.pathname)) return;
    a.classList.add('pic');
    a.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const d = document.createElement('dialog');
      d.className = 'zoom';
      d.setAttribute('aria-label', img.alt || '大图');
      const big = new Image();
      big.src = a.href;
      big.alt = img.alt;
      d.append(big);
      const fit = () => big.classList.toggle('more', !d.classList.contains('full') && big.naturalWidth > big.clientWidth + 1);
      big.onload = fit;
      addEventListener('resize', fit);
      d.onclick = e => {
        if (e.target !== big || !big.classList.contains('more')) return d.close();
        // 放大后让刚才点的位置留在窗口中间
        const x = e.offsetX / big.clientWidth, y = e.offsetY / big.clientHeight;
        d.classList.add('full');
        fit();
        d.scrollTo(big.offsetLeft + x * big.clientWidth - d.clientWidth / 2, big.offsetTop + y * big.clientHeight - d.clientHeight / 2);
      };
      d.onclose = () => { removeEventListener('resize', fit); d.remove(); };
      document.body.append(d);
      d.showModal();
    });
  });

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
