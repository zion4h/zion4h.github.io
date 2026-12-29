'use strict';

const crypto = require('crypto');
const { escapeHTML, stripHTML } = require('hexo-util');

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
