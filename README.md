# 水豚泡汤 · Capybara Onsen

治愈系温泉解谜：每行、每列、每块温泉池只泡 **1 只水豚**，水豚怕挤，八向都不能相邻。

- 线上：https://keithsyu.github.io/hidden-kittens/
- 100 关，最小 5×5，25 组「2 简单 + 1 正常 + 1 困难」的难度波浪；**每组四关同一尺寸**
- 纯静态：`index.html` + 原生 ES 模块，无构建步骤

## 目录

```
index.html                入口
src/core/                 纯游戏逻辑（不碰 DOM / 存储，可直接搬进小游戏）
  levels.js               100 关数据（tools/build_ladder.py + gen10.py 生成）
  rules.js                行/列/区/八邻规则、区域与解法索引
  board.js                棋盘状态机：落子、红叉、草稿、温泉水面、爱心、倒计时
  economy.js              体力 / 金币 / 计时 / 奖励的全部常量与计算
  save.js                 存档结构、版本迁移、解锁推导
  colors.js               莫兰迪调色板 + 相邻色差最大化
  hints.js                约束传播推理（提示 / 划叉解释）
  solver.js               唯一解校验（逐行回溯，最多数到 2 个解）
  index.js                统一出口
src/adapters/             平台适配层（换平台只动这里）
  storage.js              storageAdapter：网页 localStorage → 小游戏 wx/tt.setStorageSync
  ads.js                  adAdapter：网页 3 秒模拟激励视频 → 小游戏激励视频 SDK
  audio.js                audioAdapter：BGM 循环 + Web Audio 合成音效 + 静音偏好
assets/app.js             界面与交互（只做渲染 + 事件 + 调 core / adapter）
assets/store.js           会话存档：读 storageAdapter、写 core 的存档结构
assets/capy.css           设计系统
public/assets/theme/      棋子、爱心、弹窗、主视觉、序列帧、背景与水面贴图 PNG
public/assets/audio/      背景音乐 bgm.mp3（循环、音量 0.4；仅这一个音频文件）
tools/validate-levels.mjs 独立关卡校验（唯一解 + 逻辑深度）
tools/test-core.mjs       core 纯逻辑自测（体力 / 状态机 / 存档迁移 / 唯一解）
legacy/                   旧「找小猫」版本的打包产物，仅作对照
```

## 移植到微信 / 抖音小游戏

规则和数值全在 `src/core/`，目录内**没有任何** `document` / `window` / `localStorage` 引用：

```bash
grep -rn "document\|window\|localStorage" src/core/   # 只应命中注释
```

需要替换的只有三个适配文件：

- `src/adapters/storage.js`：把 `webDriver()` 换成 `wx.setStorageSync` / `tt.setStorageSync`（文件顶部有示例）
- `src/adapters/ads.js`：把 `showWebAd()` 换成 `wx.createRewardedVideoAd` 的 `show/onClose`（文件顶部有示例）
- `src/adapters/audio.js`：把 `createWebBackend()` 换成 `wx.createInnerAudioContext()`（BGM）+ `wx.createWebAudioContext()`（音效），文件顶部有示例；`RECIPES` 与静音逻辑原样复用

## 声音

- **BGM**：`public/assets/audio/bgm.mp3`，`loop` 循环，音量 0.4。手机浏览器不给自动播放，所以第一次 `pointerdown / touchstart / keydown` 时才 `AudioContext.resume()` 并起播，失败就等下一次手势——全程 `try/catch`，不会因为被拦而报错。
- **曲目**：OpenTracks「usual feeling」（いつもの感じ），作曲 いまたく，https://opentracks.com/en/bgm/detail/8865。
- **音效**：没有音频文件，全部由 Web Audio 现场合成，0 KB。配方在 `src/adapters/audio.js` 的 `RECIPES`：
  `tap_x`（短促木头「哒」）、`place_animal`（上滑水滴「啵」）、`error`（196→122Hz 低沉「咚」）、`win`（E5-G5-C6 上行三连）、`button`（气泡）。改音色只调频率/时长/增益这几个数，不用重新出素材。
- **静音**：首页右上角与关卡顶栏各一个小喇叭，状态存 `capy-onsen-sound`（`"0"` 静音 / `"1"` 有声，不占存档版本），刷新后保持；静音时 BGM 暂停、音效直接不合成。

## 体力 / 金币 / 计时

`assets/app.js` 是网页专属渲染层，小游戏侧要另写一套 canvas 渲染，但棋盘状态、经济结算、存档结构可以原样复用。

## 体力 / 金币 / 计时

| 项 | 规则 |
|---|---|
| 体力上限 | 30 ⚡，每分钟自动回 1，按离线时间戳补算 |
| 进关 / 重开 | 3 ⚡ |
| 局内生命 | 3 ❤️；正式模式放错位置 → 该格打**红色不可消除的 ×**、扣 1 心、提示「这里没有人哦」 |
| 倒计时 | 简单 120s / 正常 180s / 困难 240s |
| 复活 | 看广告满血 或 120 金币 |
| 续时 | 看广告 +60s 或 80 金币 +60s |
| 牛奶 | 40 金币 +15 ⚡，或看广告免费喝 |
| 广告金币 | 看一次 +50 金币 |
| 通关奖励 | 简单 +15 / 正常 +20 / 困难 +35 |

放对一只动物后，**所有格子都保留自己的区块颜色**，任何格子都不换成 `tile-onsen-water.png` 那层蓝绿底——那会盖掉区块色，相邻的蓝/绿区糊成一片、反而更难推理。动物格靠把棋子缩到 80% 让四周露色，同色块其余格子锁定并盖一个很淡的 ×。棋盘页背景是 `game-bg-onsen.png`，压在 26% 透明度上只做环境感，底部停在操作栏上沿。

首页主图是 `home-*-sheet.png`——1×4 横排序列帧（闭眼微笑 → 睁眼眨 → 拨水 → 擦汗），用 CSS 换 `background-position` 逐帧切，只加载一张图、不开定时器；上面叠一层很淡的飘动热气。`prefers-reduced-motion` 下停在第一帧。

存档 key `capy-onsen-v4`，实时保存已通关关卡、金币、体力与恢复时间戳、皮肤，以及当前这一局的落子 / 红叉 / 草稿 / 剩余时间 / 剩余心数；回到首页可「继续闯关」直接接上。旧 `capy-onsen-v3` 与 `gemao-v1` 会自动迁移。

皮肤在 `assets/store.js` 的 `SKINS` 里，每套带一个 `animal` 字段（水豚 / 刺猬 / 鸭子）。界面文案里的物种叫法都从 `animal()` 取，`src/core/hints.js` 的 `explain()` 也接受调用方传入的叫法，所以加新皮肤只需补一条 `animal`，不必再翻字符串。应用名「水豚泡汤」不随皮肤变。

## 本地预览

```bash
python -m http.server 8123
# http://127.0.0.1:8123/
```

## 自测

```bash
node tools/test-core.mjs        # core 纯逻辑：体力、落子、红叉、存档迁移、唯一解
node tools/validate-levels.mjs  # 100 关：唯一解 / 同构 / 难度波浪 / 每组同尺寸
```

校验唯一解、同构重复、每组难度位置、每组四关同尺寸，以及「简单/正常 = 纯逻辑可解（0 步假设）、困难 ≤ 1 步假设」。

界面回归（Playwright + 本机 Chrome）的脚本放在工作区 `tools/` 下，不随仓库发布。
