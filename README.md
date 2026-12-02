# 水豚泡汤 · Capybara Onsen

治愈系温泉解谜：每行、每列、每块温泉池只泡 **1 只水豚**，水豚怕挤，八向都不能相邻。

- 线上：https://keithsyu.github.io/hidden-kittens/
- 100 关，最小 5×5，25 组「2 简单 + 1 正常 + 1 困难」的难度波浪；**每组四关同一尺寸**
- 纯静态：`index.html` + 原生 ES 模块，无构建步骤

## 目录

```
index.html              入口
assets/app.js           界面与交互
assets/engine.js        规则、配色、提示推导
assets/levels.js        100 关数据（由 tools/build_ladder.py + gen10.py 生成）
assets/store.js         存档 v3（进度 / 金币 / 皮肤 / 教程）
assets/ads.js           triggerRewardedAd 模拟激励广告
assets/capy.css         设计系统
public/assets/theme/    棋子、爱心、弹窗、主视觉 PNG
tools/validate-levels.mjs  独立关卡校验（唯一解 + 逻辑深度）
legacy/                 旧「找小猫」版本的打包产物，仅作对照
```

## 本地预览

```bash
python -m http.server 8123
# http://127.0.0.1:8123/
```

## 关卡校验

```bash
node tools/validate-levels.mjs
```

校验唯一解、同构重复、每组难度位置、每组四关同尺寸，以及「简单/正常 = 纯逻辑可解（0 步假设）、困难 ≤ 1 步假设」。
