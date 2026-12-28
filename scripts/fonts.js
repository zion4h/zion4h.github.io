'use strict';

// 自己喜欢的字体和代码字号，不用再去改 node_modules 里的主题文件。
hexo.extend.filter.register('after_render:css', css => css
  .replace(/font-family: Ubuntu, Roboto/g, "font-family: Merriweather, 'Noto Sans SC', Ubuntu, Roboto")
  .replace(/font-family: 'Source Code Pro', monospace/g, "font-family: 'Azeret Mono', 'Source Code Pro', monospace")
  .replace(/(figure\.highlight \.highlight-body \{\s*overflow: auto;)/, '$1\n  font-size: 1.125rem;'));
