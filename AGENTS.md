# AGENTS.md

给在这个仓库里工作的 AI 编程助手（任何工具）看的规则。详细的架构、命令和调试说明见 `CLAUDE.md`，玩法介绍见 `README.md`。

## 必须遵守

1. **版本号在分支里也可以直接定。** 在 `main`、其他分支或 worktree 上都可以提交新的版本号（以 `vX.Y：` 开头的提交），不用先问，也不用等合回 `main`。定之前用 `git log --all --oneline` 看所有分支，不要和别的分支已经用过的版本号重复。
2. **版本号规则**：仓库所有者亲自提出的新想法升大版本（v12.0 → v13.0），自查发现的修正升小版本（v12.1、v12.2）。下一个版本号看 `git log --all`。每个版本同时改页面上显示的版本号（`src/head.html` 里的 `<div id="ver">`），然后重新构建 `index.html`。一个版本可以分几步提交，各步共用同一个版本号。
3. **不要推送到远程仓库**，只在本地提交，由仓库所有者自己上传。
4. **确定性**：同一个随机种子必须打出完全一样的比赛。模拟代码（`src/01`–`08`）里的随机数一律用 `rng()`、`rr()`、`ri()`、`pick()`，不要用 `Math.random`。
5. **原创内容**：所有角色、战队、地图、名字都是原创的，不要复刻任何现有游戏的具体英雄、地图或美术。
6. **当前方向**：优先让模拟更像真实的战术射击比赛，不主动去调胜率。回归测试照跑，用来发现卡住之类的 bug。两张地图不必刻意调平，进攻胜率大致在 42–60% 就行。
7. **地图由仓库所有者定**：两张图的地形都是他亲自改过的，要动先问；每张图哪里关键写在 `src/07_know.js` 的 `KNOW`，也由他说了算，不要自己填。地形改 `tools/editor/maps/port.json` / `mist.json` 再用 `land.js` 转，不要手改 `src/03_map_port.js`、`src/03_map_mist.js`。
8. **分支合并**：分支上的工作，仓库所有者明确说可以了才合回 `main`，不要主动提议。
9. 用中文和仓库所有者交流。汇报要实事求是：改动没效果就照实说，并撤掉无效的改动。

## 常用命令

```bash
node tools/build.js               # 改完 src 后重新生成 index.html
node tools/test.js 30 501 port    # 无头批量测试：场数 起始种子 地图（port / mist）
node tools/duel2.js 300           # 对枪场景表
node tools/mapcheck.js            # 检查地形：走得通、跨区视线、缺口、架位、到达时间（不写地图 = 两张图和沙盒里的候选）
node tools/editor/build.js        # 拼出地图编辑器 tools/editor/index.html（单个文件，双击就能用）
node tools/editor/land.js 图.json harbor   # 把编辑器存的地图转成 src/03_map_harbor.js，再构建就多出一张图
node tools/board/build.js         # 拼出战术板 tools/board/index.html（在地图上摆战术、分步播放）
node tools/board/read.js 战术.json # 读用户在战术板上摆的战术
node tools/sandbox/build.js       # 拼出地图沙盒（v16，只用来选地形，不进游戏）：index.html 赤砂港、mist.html 雾林站
```
