# 海斗助手项目交接

交接版本为 `1.5.2-beta.6`，目标平台为 Windows x64。下列路径和命令均从应用仓库根目录开始。海斗助手基于 League Akari 的上游提交 [262968d](https://github.com/LeagueAkari/LeagueAkari/commit/262968dd8de7b86f9d29fc2d0d84786a0ddc12fd)。独立仓库以当前源码快照起步，可用该提交追溯上游基线。

## 先跑起来

使用 Node.js 24 和仓库自带的 Yarn 4.19.0。在 Windows PowerShell 运行：

```powershell
node .yarn/releases/yarn-4.19.0.cjs install --immutable
node node_modules/electron/install.js
node .yarn/releases/yarn-4.19.0.cjs dev:no-watch
```

无需进入游戏即可进入「进行中 → 云顶之弈」浏览阵容。海斗浮窗从主窗口顶栏打开。桌面版将用户设置和数据库保存在 `%APPDATA%\HaiDou-Akari`。新机器安装依赖及 Electron 时需要网络，国服统计及 S19 阵容均附带离线数据。

## 功能从哪里接手

| 模块             | 入口                                                                                       | 维护要点                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 海克斯大乱斗选人 | `src/renderer/src-secondary-window/activity/ActivityAugmentSources.vue`                    | 当前英雄变化后更新 AramHex、OP.GG、腾讯 101 三组数据。三个来源的统计口径单独展示。                                             |
| 海斗浮窗与识别   | `src/main/shards/hex-assistant/`、`src/renderer/src-hex-overlay/`、`resources/hex-vision/` | 主进程负责快捷键、选卡识别和浮窗位置。Windows 简体中文 OCR 用于识别候选卡，识别失败时可以手动选卡。                            |
| 云顶阵容页面     | `src/renderer-shared/components/tft/`                                                      | 主、副窗口共用页面。支持查找弈子、固定阵容、查看平均名次、前四率、吃鸡率和双主 C 出装。                                        |
| 云顶来源与缓存   | `src/main/shards/champion-data/tft/`、`src/shared/tft/`                                    | 主进程在隔离页面中读取 OP.GG 阵容榜和 MetaTFT 弈子页，校验赛季及字段；成功数据缓存 30 分钟，失败时界面保留上次结果或内置快照。 |
| 应用装配与打包   | `src/main/bootstrap/`、`electron.vite.config.ts`、`electron-builder.yml`                   | Electron 主进程管理客户端连接和 IPC；Vue 3 渲染窗口通过 preload 访问功能。                                                     |

S19 快照位于 `src/shared/tft/set19.json`，采样日为 2026-12-03，版本为 19.1，共 16 套阵容。OP.GG 采用全球、全段位统计，挑选率保留来源原值。MetaTFT 出装以弈子为单位；强化在 `catalog.ts` 按羁绊、运营和符文效果匹配，目前没有「这套阵容拿某强化」的胜率或选取率。来源改版若导致更新失败，先比对公开页面与 `page-reader.js` 的提取规则，补充同目录解析测试，再更新快照。换赛季还需更新版本校验、弈子映射、强化规则和缓存键。

## 验证与打包

```powershell
node .yarn/releases/yarn-4.19.0.cjs test
node .yarn/releases/yarn-4.19.0.cjs build
node .yarn/releases/yarn-4.19.0.cjs exec electron-builder --win zip --x64 --config electron-builder.yml
node scripts/hex-smoke.mjs dist/win-unpacked/HaiDou.exe --tft-only
node scripts/hex-smoke.mjs dist/win-unpacked/HaiDou.exe
```

`build` 包含主进程与渲染进程类型检查。桌面冒烟脚本使用临时用户配置和离线模式。上一版交付记录为 131 个测试文件、773 项通过，Windows ZIP 已通过完整性校验。该次环境运行新版和旧版 EXE 时均在出现首个窗口前退出，因此以下项目仍需在可正常启动桌面应用的 Windows 机器上验收：

1. 未启动游戏时，在主、副窗口打开「进行中 → 云顶之弈」，按「薇恩」搜索。固定「编舞师 阿狸/拉露恩」，核对两组出装、适配强化、跨窗口及重开后的选中状态。
2. 联网更新阵容和主 C 出装，对照来源页的版本、阵容数值及获取时间，再断网重开，确认显示有日期的上次结果或内置快照。
3. 进入真实云顶对局检查模式识别。切回海斗选人后更换英雄，核对三个海克斯来源是否随英雄切换。进无边框游戏检查三卡、四卡和手动纠错。

## 交付与来源

主分支为 `main`。上游继承的 `.github/workflows/ci-release.yml` 对 `dev` 推送及 `v*` 标签有发布触发器；本次源码交接不需要打标签。Windows 便携包可按上方命令从源码生成。

仓库根目录的 [LICENSE](LICENSE) 保留 League Akari 原始版权声明。随包的 AramHex 国服快照使用 CC BY-NC 4.0，采样提交、数据处理和腾讯目录来源见 [NOTICE](resources/hex-assistant/NOTICE.txt) 与[数据许可全文](resources/hex-assistant/AramHex-CC-BY-NC-4.0.txt)。云顶页面保留各阵容、符文目录和弈子出装的原始来源链接。
