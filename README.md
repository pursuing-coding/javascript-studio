# JavaScript 放映室

从改第一行文字到独立写出票夹的 JavaScript 入门课程。

## 本地运行

在本目录运行以下命令，然后打开 [本地放映室](http://127.0.0.1:49381/javascript-studio/)。大厅与课程共用一个地址，已有的课程草稿可以继续使用。

```bash
sh ../pursuing-coding.github.io/preview.sh
```

单独下载本仓库时，可在本目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 `http://127.0.0.1:8000/`。

第 8 场后进入中途实作。学员自己拆解散场投票牌的需求，在本机建页面、写脚本，再用三次投票验证领先和平票。第 12 场后进入结课验收，从空目录交付入场计数器，验证撤回、刷新恢复和追加的三人上限。售票窗口可下载，交班小结可选做。

## 开发验证

使用 Node.js 20 或以上版本，在本仓库运行 `npm ci` 和 `npx playwright-core install webkit`，再用 `npm test` 运行后台 WebKit 回归。课程本身可由任意静态服务器提供。
