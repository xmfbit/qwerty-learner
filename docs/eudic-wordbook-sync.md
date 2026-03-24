# 欧路词典生词本同步

这个项目已经支持把本机欧路词典的生词本同步成一个可练习的词库。

## 前提

- macOS
- 已安装欧路词典
- 欧路词典数据目录存在 `~/Library/Eudb_en`
- 目录中至少有一个 `study_*.eubak` 备份文件

## 一次性同步

在项目根目录执行：

```bash
node scripts/eudic-sync.js
```

脚本会自动：

- 找到 `~/Library/Eudb_en` 下最新的 `study_*.eubak`
- 解析欧路生词本
- 生成 `public/dicts/eudic-wordbook.json`

生成后，在 Qwerty Learner 里选择 `欧路生词本` 即可练习。

## 可选参数

```bash
node scripts/eudic-sync.js --source-file "/path/to/study_20260310T005805.eubak"
node scripts/eudic-sync.js --source-dir "$HOME/Library/Eudb_en"
node scripts/eudic-sync.js --output "./public/dicts/eudic-wordbook.json"
node scripts/eudic-sync.js --include-deleted
```

## 每天自动更新

仓库提供了一个 `launchd` 模板：

`scripts/com.qwerty-learner.sync-eudic-wordbook.plist`

先把模板里的这两个路径改成你自己的绝对路径：

- `YOUR_PROJECT_ROOT`
- `YOUR_USERNAME`

然后加载：

```bash
launchctl unload ~/Library/LaunchAgents/com.qwerty-learner.sync-eudic-wordbook.plist 2>/dev/null || true
cp scripts/com.qwerty-learner.sync-eudic-wordbook.plist ~/Library/LaunchAgents/com.qwerty-learner.sync-eudic-wordbook.plist
launchctl load ~/Library/LaunchAgents/com.qwerty-learner.sync-eudic-wordbook.plist
```

这个模板默认每天 `06:30` 执行一次。

## 说明

- 当前同步的是“单词本条目”本身，以及加入时间、评分、查询次数等元数据。
- 欧路备份文件里不包含稳定可复用的释义字段，所以生成的词库不会自动带中文释义。
- 如果后续需要释义补全，可以在这个同步脚本基础上继续加第二步处理。
