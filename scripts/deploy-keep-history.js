'use strict';

// 部署前先把线上分支拉到 .deploy_git，在它后面追加提交。
// 不然换台电脑部署时，插件会新建空仓库再强推，线上分支的历史就没了。

const fs = require('fs');
const path = require('path');
const { spawn } = require('hexo-util');

const deployGit = hexo.extend.deployer.get('git');

hexo.extend.deployer.register('git', async function(args) {
  const dir = path.join(this.base_dir, '.deploy_git');
  const git = (cwd, ...params) => spawn('git', params, { cwd, stdio: 'inherit' });

  if (!fs.existsSync(dir)) {
    await git(this.base_dir, 'clone', '--single-branch', '--branch', args.branch, args.repo, dir);
  } else {
    await git(dir, 'fetch', args.repo, args.branch);
    await git(dir, 'reset', '--hard', 'FETCH_HEAD');
  }
  if (args.name) await git(dir, 'config', 'user.name', args.name);
  if (args.email) await git(dir, 'config', 'user.email', args.email);

  return deployGit.call(this, args);
});
