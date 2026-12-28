'use strict';

// 两栏布局时把正文栏加宽，不用再去改 node_modules 里的主题文件。
hexo.extend.filter.register('after_render:html', html =>
  html.replace('is-8-tablet is-8-desktop is-8-widescreen', 'is-8-tablet is-8-desktop is-9-widescreen'));
