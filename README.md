# Capybara Onsen · 水豚泡汤 · カピバラ温泉 · 카피바라 온천

治愈系温泉解谜：每行、每列、每块温泉池只泡 **1 只动物**，怕挤，八向都不能相邻。

- 纯静态：`index.html` + 原生 ES 模块，无构建步骤、零外部请求
- 200 关，从 5×5 递进到 11×11：50 组「3 关纯逻辑顺畅关 + 1 关高难度挑战关」，每组四关同一尺寸，界面不再标难度文字
- 四语：简体中文 / English / 日本語 / 한국어，默认英语，右上角手动切换（`?lang=` 可强制）
- 面向海外 H5 平台（Poki / CrazyGames）投稿：已接入两家官方激励广告 SDK 与玩法生命周期

## 四语与标题

| 代码 | 语言 | 产品名 | html lang |
|---|---|---|---|
| `zh` | 简体中文 | 水豚泡汤 | `zh-CN` |
| `en` | English | Capybara Onsen | `en`（默认） |
| `ja` | 日本語 | カピバラ温泉 | `ja` |
| `ko` | 한국어 | 카피바라 온천 | `ko` |

语言取值优先级：显式传入 > URL 参数 > 已存偏好 > 英语。**网页默认就是英语**，不按浏览器语言自动切；
需要自动识别时加 `?autoLang=1`（给中文/日韩单独构建用），`?lang=ja` 可临时强制某语言，方便截图自测。
偏好存 `capy-onsen-lang`（无痕模式下退回内存）。

## 目录

```
index.html                入口（默认英文 title/description，JS 按语言覆盖）
src/core/                 纯游戏逻辑（不碰 DOM / 存储，可直接搬进小游戏）
  levels.js               200 关数据（5×5 → 11×11，每关唯一解，每 4 关一组同尺寸）
  rules.js                行/列/区/八邻规则、区域与解法索引
  board.js                棋盘状态机：落子、红叉、草稿、水面锁定、爱心、倒计时
  economy.js              体力 / 金币 / 计时 / 奖励的全部常量与计算
  save.js                 存档结构、版本迁移、解锁推导
  colors.js               莫兰迪调色板 + 相邻色差最大化
  hints.js                约束传播推理；只返回原因代码（neighbor/row/col/block/none）
  solver.js               唯一解校验（逐行回溯，最多数到 2 个解）
  index.js                统一出口
src/i18n/
  dict.js                 四语词典（纯数据，138 条 × 4）
  index.js                i18n：语言识别、t(key, vars)、set/next、偏好落盘
src/adapters/             平台适配层（换平台只动这里）
  storage.js              storageAdapter：网页 localStorage → 小游戏 wx/tt.setStorageSync
  host.js                 平台生命周期：Poki / CrazyGames 识别、init、gameplayStart/Stop
  ads.js                  adAdapter：Poki rewardedBreak / CrazyGames requestAd / ?mockAd=1 模拟
  audio.js                audioAdapter：BGM 循环 + Web Audio 合成音效 + 静音偏好
assets/app.js             界面与交互（渲染 + 事件 + 调 core / adapter / i18n）
assets/store.js           会话存档 + 皮肤表（素材路径与价格）
assets/capy.css           设计系统（含 16:9 桌面布局与日韩文字宽度适配）
public/assets/theme/      棋子、爱心、图标 PNG + 大图 WebP（序列帧 / 首页 / 通关 / 复活）
public/assets/audio/      背景音乐 bgm.mp3（循环、音量 0.4；仅这一个音频文件）
tools/                    关卡校验、core 自测、WebP 转换
legacy/                   旧「找小猫」版本的打包产物，仅作对照，不参与加载
```

## 多语言系统

界面里不再出现写死的中文，全部走 `t(key, vars)`：

```js
import { i18n } from "../src/i18n/index.js";
const t = (k, v) => i18n.t(k, v);

t("home.ad", { n: 50 });              // "广告 +50" / "Ad +50" / "広告 +50" / "광고 +50"
t("why.row", { animal: "capybara" }); // 提示里的推理理由
```

- **加一条文案**：只在 `src/i18n/dict.js` 里加 4 个语言的同名键，界面侧不用改。
- **加一门语言**：`LANGS` 补一条（`id/label/short/html/title/desc`），再补一份同构词典即可。
- **皮肤名字与物种叫法**也在词典里（`skin.<id>.name / .desc / .animal`），`store.js` 只留素材与价格。教程固定水豚演示，正式关卡跟皮肤走。
- **一套皮肤五个文件**：`piece-<id>.png`（棋子，必需）、`home-<id>.webp`（首页单图）、`home-<id>-sheet.webp`（1×4 序列帧）、`win-<id>.webp`（通关）、`revive-<id>.webp`（复活）。后四个缺失时自动退化成把棋子图放大，不白屏也不撑破卡片，但首页会明显偏小、留白偏多。
- **推理理由**：`src/core/hints.js` 只返回 `neighbor/row/col/block/none`，句子在 `why.*`，core 保持无语言、无皮肤依赖。
- **关卡标题**：统一为「第 64 关 · 7×7」这种干净格式（`play.stage`），不再有中文诗意名与难度词；棋盘上方那行小字只留尺寸。手机上顶栏只显示关卡号，尺寸段由 CSS 隐掉，把宽度让给关卡号。
- **切语言入口**：首页右上角与选关页顶栏各一枚方形按钮（显示当前语言缩写 中/EN/日/한），点开是四语菜单，选中后立即重绘并写入偏好。
- **宽度适配**：英文标题降字号与字距（`html[lang="en"] .home h1`）；日韩按钮字距归零；底栏副标 `nowrap + ellipsis`；提示气泡允许两行；320 宽顶排 5 个元素（有广告入口时）间距收到 5px。

## 平台与广告

`src/adapters/ads.js` 对业务只暴露 `adAdapter.supported` 与 `showRewarded(scene)`，跑在哪个平台由运行时决定：

| 环境 | 判定 | 行为 |
|---|---|---|
| Poki | `window.PokiSDK.rewardedBreak` 存在 | `PokiSDK.init()` → `gameLoadingFinished()`；广告走 `rewardedBreak()`，resolve `true` 才发奖 |
| CrazyGames | `window.CrazyGames.SDK.ad.requestAd` 存在 | `SDK.init()` → `game.loadingStart/Stop`；广告走 `requestAd("rewarded", {adFinished, adError})` |
| 普通网页 | 都没有 | **不显示任何「看广告」入口**（首页金币、额外提示、牛奶、复活、续时、皮肤全部隐藏），点击提示位只给一句「广告暂时不可用」 |
| 本地自测 | URL 带 `?mockAd=1`（或 `?mockAd=true`） | 启用 3 秒本地模拟广告，纯前端、不联网 |

- **审核保护**：无 SDK 时绝不弹模拟广告，避免平台判为虚假广告位；模拟通道只在带参数时存在。
- **玩法生命周期**（`src/adapters/host.js`）：`gameplayStart()` / `gameplayStop()` 内部有状态锁，同一状态连发会被吞掉；出口统一由 `syncGameplay()` 用 `requestAnimationFrame` 合并成一次结算，弹窗、广告、切后台都会先 `stop`，回到可玩状态再 `start`。打开「怎么玩」说明卡也算弹窗，会暂停倒计时并 `gameplayStop()`。
- **SDK 后注入**：首轮判定为普通网页时，`host` 每 250ms 看一眼 `window.PokiSDK` / `window.CrazyGames.SDK`（最多 60 秒）。一旦出现就补跑一次 `init()` + 加载完成通知（Poki `gameLoadingFinished()` / CrazyGames `game.loadingStop()`），`lateInited` 锁保证全局只补一次；若玩家已经在玩，补报一次 `gameplayStart()`。首页的「看广告」入口跟着出现，不需要刷新页面。
- **回调兜底**：两家 SDK 的 promise / 回调都加了 90 秒超时，广告没回调按「没看完」处理，不会卡死游戏。
- **发奖点**：只在 `showRewarded` resolve `true` 后执行，取消或失败只会 toast，不扣金币、不给奖励。

线上页不预置任何 SDK `<script>`：平台（Poki / CrazyGames）在页面加载后自行注入，静态页保持零外链，普通网页打开时也不会白等一个超时请求。

## 审核合规

- **无痕模式**：所有 `localStorage` 读写都经过 `storageAdapter`，内部 `try/catch` 且失败自动降级到内存；语言偏好、静音偏好、存档都一样。无痕下开局、进关、结算都正常，只是不持久化。
- **零外部请求**：字体用系统字体栈，图片音频全部本地相对路径，无统计脚本、无外链、无社交跳转。自测脚本会断言首屏 20+ 个请求全部同源。
- **响应式**：手机竖屏沿用原布局（最小 320×568 一屏放得下「继续闯关 + 开始新的一关」）；桌面 16:9 把容器放宽到 660px、字号与棋盘放大（10×10 单格 30px → 48px），1280×720 / 1440×810 / 1920×1080 均一屏完整显示、无滚动。
- **体积**：大图全部转 WebP（`tools/to_webp.js` 用本机 Chrome 的 canvas 编码），仓库交付体积约 **2.4 MB**，首屏（含 BGM）约 **1.4 MB**，远低于 8 MB 上限。棋子、爱心、图标保留 PNG 以保住透明边缘。

## 玩法与经济

| 项 | 规则 |
|---|---|
| 体力上限 | 30 ⚡，每分钟自动回 1，按离线时间戳补算 |
| 进关 / 重开 | 3 ⚡ |
| 局内生命 | 3 ❤️；放错位置 → 该格红叉（不可消除）、扣 1 心，提示「这里没有人哦 / No one is here! / ここにはいませんよ！ / 여긴 아무도 없어요!」 |
| 倒计时 | 按尺寸给：5–6×6 150s / 7–9×9 210s / 10×10 及以上 270s，剩 30s 变红闪烁 |
| 复活 | 看广告满血 或 120 金币 |
| 续时 | 看广告 +60s 或 80 金币 +60s |
| 牛奶 | 40 金币 +15 ⚡，或看广告免费喝 |
| 广告金币 | 看一次 +50 金币 |
| 通关奖励 | 按尺寸 5×5 +15 / 6×6 +18 / 7×7 +22 / 8×8 +26 / 9×9 +30 / 10×10 +35 / 11×11 +40，挑战关再 +15 |

放对一只动物后，**所有格子都保留自己的区块颜色**，任何格子都不换成 `tile-onsen-water.png` 那层蓝绿底——那会盖掉区块色，相邻的蓝/绿区糊成一片、反而更难推理。动物格靠把棋子缩到 80% 让四周露色，同色块其余格子锁定并盖一个很淡的 ×。棋盘页背景是 `game-bg-onsen.png`，压在 26% 透明度上只做环境感，底部停在操作栏上沿。

首页主图是 `home-*-sheet.webp`——1×4 横排序列帧（闭眼微笑 → 睁眼眨 → 拨水 → 擦汗），用 CSS 换 `background-position` 逐帧切，只加载一张图、不开定时器；上面叠一层很淡的飘动热气。`prefers-reduced-motion` 下停在第一帧。

存档 key `capy-onsen-v4`，实时保存已通关关卡、金币、体力与恢复时间戳、皮肤，以及当前这一局的落子 / 红叉 / 草稿 / 剩余时间 / 剩余心数；回首页可「继续闯关」直接接上。旧 `capy-onsen-v3` 与 `gemao-v1` 会自动迁移。

## 声音

- **BGM**：`public/assets/audio/bgm.mp3`（いまたく / OpenTracks），`loop` 循环，音量 0.4。手机浏览器不给自动播放，第一次 `pointerdown / touchstart / keydown` 才 `AudioContext.resume()` 并起播，失败等下次手势——全程 `try/catch`，不会因为被拦而报错。
- **音效**：无音频文件，Web Audio 现场合成，0 KB。配方在 `src/adapters/audio.js` 的 `RECIPES`：`tap_x`（木头「哒」）、`place_animal`（水滴「啵」）、`error`（196→122Hz「咚」）、`win`（E5-G5-C6 三连）、`button`（气泡）。
- **静音**：首页与关卡顶栏各一个小喇叭，状态存 `capy-onsen-sound`（`"0"` 静音 / `"1"` 有声），刷新后保持。

## 移植到微信 / 抖音小游戏

`src/core/` 与 `src/i18n/dict.js` 都不引用 `document` / `window` / `localStorage`：

```bash
grep -rn "document\|window\|localStorage" src/core/ src/i18n/dict.js   # 只应命中注释
```

需要替换的是四个适配文件：

- `src/adapters/storage.js`：`webDriver()` → `wx.setStorageSync` / `tt.setStorageSync`（文件顶部有示例）
- `src/adapters/audio.js`：`createWebBackend()` → `wx.createInnerAudioContext()` + `wx.createWebAudioContext()`；`RECIPES` 与静音逻辑原样复用
- `src/adapters/ads.js`：保留结构，把 `showRewarded` 接到小游戏激励视频（`ad.onClose` 里判 `isEnded`）
- `src/adapters/host.js`：换成小游戏的 `onShow/onHide` 即可，接口仍是 `gameplayStart/Stop`

`assets/app.js` 是网页专属渲染层，小游戏侧要另写 canvas 渲染，但棋盘状态、经济结算、存档结构、文案词典可以原样复用。

## 本地预览

```bash
python -m http.server 8123
# http://127.0.0.1:8123/           正常形态（无广告入口）
# http://127.0.0.1:8123/?mockAd=1  本地模拟激励广告
```

## 自测

```bash
# 仓库内（node 直接跑，无依赖）
node tools/test-core.mjs        # 体力、落子、红叉、存档迁移、唯一解
node tools/validate-levels.mjs  # 200 关：唯一解 / 同构 / 深度 0·1 波浪 / 每组同尺寸
```

```bash
# 工作区 tools/ 下（Playwright + 本机 Chrome，不随仓库发布）
node tools/check_intl.js all     # 四语布局、棋盘、教程、广告通道、平台桩、桌面 16:9
node tools/to_webp.js            # 大图 PNG → WebP
```

`check_intl.js` 覆盖：四语首页 390/320 无溢出、10×10 棋盘与底栏、教程五步（一行、一列分开高亮）、无 SDK 隐藏广告入口、`?mockAd=1` 发奖、Poki/CrazyGames 桩的 `gameplayStart/Stop` 成对性、语言自动识别与手动切换、零外部请求、无痕模式（localStorage 抛异常）、1280×720 / 1440×810 / 1920×1080 一屏放下。
