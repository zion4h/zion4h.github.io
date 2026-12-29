'use strict';

const crypto = require('crypto');
const { escapeHTML, stripHTML, unescapeHTML } = require('hexo-util');

// ---------- 公式 ----------
// 先把 $...$ 换成占位，免得被 Markdown 改坏；渲染完换回来，由页面里的 KaTeX 显示
hexo.extend.filter.register('before_post_render', data => {
  if (!data.content || !data.content.includes('$')) return data;
  const keep = [];
  const put = (t, block) => {
    const tag = block ? 'div' : 'span';
    const src = t.trim().replace(/\\([_[\]*])/g, '$1').replace(/\\\\([{}])/g, '\\$1').replace(/−/g, '-');
    keep.push(`<${tag} class="tex"${block ? ' data-d' : ''}>${escapeHTML(src)}</${tag}>`);
    return `TEXKEEP${keep.length - 1}X`;
  };
  data.content = data.content.split(/(^ *```[\s\S]*?^ *```|`[^`\n]*`)/m).map((t, i) => i % 2 ? t : t
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => put(m, true))
    .replace(/(^|[^\\$\w])\$([^\s$][^$\n\u4e00-\u9fa5]*?)\$(?![\w$])/g, (_, a, m) => a + put(m, false))).join('');
  if (keep.length) data.plainTex = keep;
  return data;
}, 1);

hexo.extend.filter.register('after_post_render', data => {
  const keep = data.plainTex;
  if (keep) data.content = data.content.replace(/<p>TEXKEEP(\d+)X<\/p>/g, (_, n) => keep[n]).replace(/TEXKEEP(\d+)X/g, (_, n) => keep[n]);
  data.content = data.content.replace(/<img (?![^>]*loading=)/g, '<img loading="lazy" ');
  return data;
}, 1);

// ---------- 代码高亮 ----------
const Prism = require('prismjs');
require('prismjs/components/')(['bash', 'nginx', 'cpp', 'docker', 'sql']);
// Prism 不认的语言写法，换成它认的
Object.assign(Prism.languages, { 'c++': Prism.languages.cpp, Dockerfile: Prism.languages.docker });
// 下面补上 Prism 没有标出来的部分：sudo 后面的命令、文件路径、IP、Nginx 的正则
const { bash, nginx } = Prism.languages;
const ip = { pattern: /\b\d+(?:\.\d+)+(?::\d+)?\b/, alias: 'number' };
Prism.languages.insertBefore('bash', 'function', {
  'sudo-command': { pattern: /(\bsudo\s+)[\w.-]+/, lookbehind: true, alias: 'function' },
  path: { pattern: /(^|[\s=])(?:~|\.{1,2})?\/[\w.@%+~/-]+/, lookbehind: true }
});
Prism.languages.insertBefore('inside', 'keyword', {
  regex: { pattern: /(\s~\*?\s+)\S+/, lookbehind: true },
  path: { pattern: /(\s)\/[\w./-]+/, lookbehind: true },
  ip
}, nginx.directive);
// map 里以 ~ 或引号开头的行不算指令，单独处理
Object.assign(nginx, {
  regex: { pattern: /(^\s*)~\*?\^\S+/m, lookbehind: true },
  string: /'[^'\n]*'|"[^"\n]*"/,
  variable: /\$\w+/
});

// ---------- 代码块 ----------
// 标题栏：写了文件名就显示文件名，没写就显示语言。文件名后面可以加标记，写在 ``` 那一行：
//   ```nginx /etc/nginx/nginx.conf {6-8}   强调第 6 到 8 行，多段写成 {2,6-8}
//   focus{6-8}   其他行变淡        -{3} +{5}   标出删除和新增的行
//   [$host]      圈出这个词        fold / nofold   折叠 / 不折叠，默认超过 30 行且没有别的标记才折叠
// 代码行尾写 # (1) 或 // (1) 会变成编号，解释用编号列表接在代码块后面。
// 带 [root@xxx]# 这类提示符的终端记录自动识别，不用标记
const langName = { bash: '终端', powershell: 'PowerShell', nginx: 'Nginx', go: 'Go', python: 'Python', java: 'Java', c: 'C', cpp: 'C++', 'c++': 'C++', rust: 'Rust', sql: 'SQL', yaml: 'YAML', json: 'JSON', ini: 'INI', markup: 'XML', javascript: 'JavaScript', typescript: 'TypeScript', X86ASM: '汇编', properties: 'Properties' };
const FOLD = 30;
const shellPrompt = /^\s*(?:\[[^\]\n]*@[^\]\n]*\][#$]|[\w.-]+@[\w.-]+:[^\n#$]*[#$]|PS [A-Z]:\\[^>\n]*>)(?: |$)/;
// 下面两种只在标成 bash、shell 的代码块里认，免得和别的语言混淆：~/tmp$、sh-3.2#，以及 gdb、mysql、redis 里的提示符
const pathPrompt = /^\s*(?:[~/][\w./-]*\$|sh-[\d.]+[#$])(?: |$)/;
const replPrompt = /^\s*(?:\(gdb\)|mysql>|redis [\d.:]+>) /;
const plain = html => unescapeHTML(html.replace(/<[^>]+>/g, '')).replace(/&#123;/g, '{').replace(/&#125;/g, '}');
// 按行拆开，跨行的 <span> 在行尾补上结束标签、下一行重新打开
const splitLines = html => {
  const out = [];
  const open = [];
  let cur = '';
  for (const t of html.split(/(<[^>]+>|\n)/)) {
    if (t === '\n') { out.push(cur + '</span>'.repeat(open.length)); cur = open.join(''); continue; }
    if (t.startsWith('<span')) open.push(t); else if (t === '</span>') open.pop();
    cur += t;
  }
  return [...out, cur];
};
// 逐字处理一行里的文字，标签原样保留；&lt; 这类转义算一个字
const mapText = (html, fn) => {
  let i = 0;
  return html.split(/(<[^>]+>)/).map(t => t.startsWith('<') ? t : fn(t.match(/&[#\w]+;|[\s\S]/gu) || [], i, n => { i += n; })).join('');
};
const cut = (html, end) => mapText(html, (cs, at, add) => { let n = at; const keep = cs.filter(c => { const ok = n < end; n += plain(c).length; return ok; }).join(''); add(n - at); return keep; });
const markWords = (html, words) => {
  const text = plain(html);
  const hit = new Set();
  for (const w of words) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) for (let j = 0; j < w.length; j++) hit.add(i + j);
  if (!hit.size) return html;
  return mapText(html, (cs, at, add) => {
    let n = at, on = false, out = '';
    for (const c of cs) { if (hit.has(n) !== on) { on = !on; out += on ? '<mark>' : '</mark>'; } out += c; n += plain(c).length; }
    add(n - at);
    return out + (on ? '</mark>' : '');
  });
};
const parseMarks = caption => {
  const m = { words: [] };
  const lines = s => new Set(s.split(',').flatMap(x => { const [a, b = a] = x.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }));
  const title = ` ${caption} `
    .replace(/ (focus|\+|-|)\{([\d,-]+)\}(?= )/g, (_, k, s) => { m[{ focus: 'f', '+': 'add', '-': 'del', '': 'hl' }[k]] = lines(s); return ''; })
    .replace(/ \[([^\]]+)\](?= )/g, (_, w) => { m.words.push(w); return ''; })
    .replace(/ (fold|nofold)(?= )/g, (_, k) => { m.fold = k === 'fold'; return ''; }).trim();
  return { m, title };
};
const codeBlock = (lang, attr, caption, code) => {
  // Hexo 给的是 <span>标题</span>，后面可能还有一个链接
  const [, name0 = '', link = ''] = (caption || '').match(/^<span>([\s\S]*?)<\/span>(<a [\s\S]*)?$/) || [];
  const { m, title } = parseMarks(name0.replace(/&#123;/g, '{').replace(/&#125;/g, '}'));
  const raw = plain(code).split('\n');
  const prompts = lang === 'bash' ? [shellPrompt, pathPrompt, replPrompt] : [shellPrompt, replPrompt];
  const promptOf = l => prompts.map(p => (l.match(p) || [])[0]).find(Boolean);
  const session = raw.some(l => lang === 'bash' ? promptOf(l) : shellPrompt.test(l));
  let noted = false;
  const lines = splitLines(code).map((html, i) => {
    const cls = ['l'];
    if (session) {
      const p = promptOf(raw[i]);
      const sql = p && p.includes('mysql');
      const more = !p && i && /\\$/.test(raw[i - 1]);
      cls.push(p || more ? 'cmd' : 'out');
      const cmd = p ? raw[i].slice(p.length) : raw[i];
      html = p || more ? (p ? `<span class="pr">${escapeHTML(p)}</span>` : '') + (sql ? Prism.highlight(cmd, Prism.languages.sql, 'sql') : Prism.highlight(cmd, bash, 'bash')).replace(p && !sql ? /^[\w./-]+/ : /^$/, c => `<span class="token function">${c}</span>`) : escapeHTML(raw[i]);
    }
    const note = raw[i].match(/\s*(?:#|\/\/|--)\s*\((\d{1,2})\)\s*$/);
    if (note) { html = cut(html, note.index); noted = true; }
    if (m.words.length) html = markWords(html, m.words);
    for (const k of ['hl', 'f', 'add', 'del']) if (m[k] && m[k].has(i + 1)) cls.push(k);
    return `<span class="${cls.join(' ')}">${html}${note ? `<i class="n">${note[1]}</i>` : ''}\n</span>`;
  });
  const marked = noted || m.words.length || m.hl || m.f || m.add || m.del;
  const sh = session || lang === 'bash';
  const box = ['cb', sh && 'sh', session && 'ses', m.f && 'foc', (m.add || m.del) && 'diff', (m.fold ?? (lines.length > FOLD && !marked)) && 'fold'].filter(Boolean).join(' ');
  const name = title ? escapeHTML(title) : session ? '终端' : langName[lang] || (/^(none|text|plain-text)$/.test(lang) ? '文本' : lang);
  return `<div class="${box}"><div class="bar"><span>${name}</span>${link}</div><pre class="language-${lang}"${attr}><code class="language-${lang}">${lines.join('')}</code></pre></div>`.replace(/{/g, '&#123;').replace(/}/g, '&#125;');
};
hexo.extend.filter.register('after_post_render', data => {
  data.content = data.content.replace(/<pre class="language-([^"]+)"([^>]*)>(?:<div class="caption">([\s\S]*?)<\/div>)?<code[^>]*>([\s\S]*?)<\/code><\/pre>/g, (_, lang, attr, caption, code) => codeBlock(lang, attr, caption, code));
  return data;
});

// ---------- 分组 ----------
// hidden: true 的文章不出现在任何列表里，但原链接还能打开
const shown = posts => posts.toArray().filter(p => !p.hidden);
const leaves = theme => theme.topics.flatMap(t => t.children || [t]).map(t => t.name);
const topicOf = (post, theme) => {
  if (leaves(theme).includes(post.topic)) return post.topic;
  hexo.log.warn(`文章《${post.title}》的 topic 没写或写错，先归到 ${theme.default_topic}`);
  return theme.default_topic;
};
hexo.extend.helper.register('shown', shown);
hexo.extend.helper.register('topic_of', function(post) { return topicOf(post, this.theme); });
hexo.extend.helper.register('topic_groups', function() {
  const posts = shown(this.site.posts.sort('-date'));
  const fill = (t, asc) => { const list = posts.filter(p => topicOf(p, this.theme) === t.name); return { ...t, posts: asc ? list.reverse() : list }; };
  return this.theme.topics.map(t => {
    if (!t.children) return fill(t);
    // 课程按先后顺序排，从第一个实验开始
    const children = t.children.map(c => fill(c, true)).filter(c => c.posts.length);
    return { ...t, children, posts: children.flatMap(c => c.posts) };
  }).filter(g => g.posts.length);
});

// ---------- 小节和摘要 ----------
const text = html => stripHTML(html).replace(/\s+/g, ' ').trim();
const headings = post => {
  const all = [...post.content.matchAll(/<h([1-4])[^>]*? id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g)].map(m => ({ level: +m[1], id: m[2], text: text(m[3]) })).filter(h => h.text);
  const top = Math.min(...all.map(h => h.level));
  return all.map(h => ({ ...h, depth: h.level - top })).filter(h => h.depth < 2);
};
hexo.extend.helper.register('headings', headings);
// 首页列出的小节：小节少的连第二级一起列
hexo.extend.helper.register('sections', post => {
  const all = headings(post);
  return all.filter(h => all.length < 7 || h.depth === 0).slice(0, 14);
});
// 首页正文：取开头连着的几段，跳过图片、手写目录、只为引出列表的半句话
hexo.extend.helper.register('intro', (post, max) => {
  const all = (post.content.match(/<p>[\s\S]*?<\/p>/g) || []).filter(s => !/<img|footnote/.test(s) && text(s).length > 14 && !/^(目录|[•·])/.test(text(s)));
  const good = all.filter(s => !/[：:]$|•/.test(text(s)) && text(s).length > 26 && /[。！？.!?…”）)]$/.test(text(s)));
  const own = post.excerpt ? text(post.excerpt) : '';
  if (own && (!good.length || text(good[0]).length < 80)) return `<p>${own}</p>`;
  const out = [];
  let n = 0;
  for (const s of good.length ? good : all.slice(0, 1)) {
    const prev = out[out.length - 1];
    if (prev && (n + text(s).length > max || !post.content.replace(/>\s+</g, '><').includes((prev + s).replace(/>\s+</g, '><')))) break;
    out.push(s);
    n += text(s).length;
    if (n > max * 0.7) break;
  }
  return out.join('');
});

// 评论编号和原来 Icarus 主题的算法一致，旧评论才接得上
hexo.extend.helper.register('comment_id', post => crypto.createHash('md5').update(post.path).digest('hex'));

// ---------- 标签、分类总页 ----------
hexo.extend.generator.register('plain-index-pages', () => [
  { path: 'tags/index.html', layout: ['terms'], data: { title: '标签', terms: 'tags' } },
  { path: 'categories/index.html', layout: ['terms'], data: { title: '分类', terms: 'categories' } }
]);
