// 存档 v3：通关进度、金币、皮肤、教程状态
const KEY = "capy-onsen-v3";
const LEGACY = "gemao-v1";

// 每套皮肤三张大图（首页 / 通关 / 复活）都跟着皮肤走，缺图时前端用棋子图顶上
export const SKINS = [
  {
    id: "default", name: "泡汤水豚", file: "piece-capybara-default.png", price: 0,
    desc: "头顶橘子，本店招牌",
    home: "home-capybara.png", win: "win-capybara.png", revive: "revive-capybara.png",
  },
  {
    id: "hedgehog", name: "小刺猬", file: "piece-hedgehog.png", price: 300,
    desc: "缩成一团也能泡",
    home: "home-hedgehog.png", win: "win-hedgehog.png", revive: "revive-hedgehog.png",
  },
  {
    id: "glasses", name: "墨镜水豚", file: "piece-capybara-glasses.png", price: 300,
    desc: "泡汤也要有型",
    home: "home-capybara-glasses.png", win: "win-capybara-glasses.png",
    revive: "revive-capybara-glasses.png",
  },
  {
    id: "duck", name: "温泉小鸭", file: "piece-duck.png", price: 300,
    desc: "隔壁池子来串门",
    home: "home-duck.png", win: "win-duck.png", revive: "revive-duck.png",
  },
];

const EMPTY = () => ({
  v: 3,
  cleared: {},
  best: {},
  coins: 0,
  skin: "default",
  unlocked: { default: true },
  tutorialDone: false,
  freeHints: {},
});

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

function migrate() {
  const base = EMPTY();
  const old = parse(localStorage.getItem(LEGACY) || "");
  if (!old) return base;
  // 旧档按「已通关数量」平移到新编号：新序列重排过，逐关 id 已不可比。
  const done = Array.isArray(old.cleared) ? old.cleared.length : 0;
  for (let i = 0; i < Math.min(done, 100); i++) {
    base.cleared[String(i + 1).padStart(3, "0")] = 1;
  }
  if (typeof old.coins === "number") base.coins = old.coins;
  base.tutorialDone = true; // 老玩家不再看教程
  return base;
}

let state = null;

export function load() {
  if (state) return state;
  const raw = parse(localStorage.getItem(KEY) || "");
  state = raw && raw.v === 3 ? { ...EMPTY(), ...raw } : migrate();
  save();
  return state;
}

export function save() {
  if (!state) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* 隐身模式下写不进去，本次会话照常玩 */
  }
}

export const get = () => load();

export function isCleared(id) {
  return !!load().cleared[id];
}

export function clearedCount() {
  return Object.keys(load().cleared).length;
}

export function nextLevelId() {
  const s = load();
  for (let i = 1; i <= 100; i++) {
    const id = String(i).padStart(3, "0");
    if (!s.cleared[id]) return id;
  }
  return "100";
}

export function markCleared(id, ms) {
  const s = load();
  const fresh = !s.cleared[id];
  s.cleared[id] = 1;
  if (!s.best[id] || ms < s.best[id]) s.best[id] = ms;
  if (fresh) s.coins += 20;
  save();
  return fresh;
}

export function setSkin(id) {
  const s = load();
  if (!s.unlocked[id]) return false;
  s.skin = id;
  save();
  return true;
}

export function unlock(id) {
  const s = load();
  s.unlocked[id] = true;
  save();
}

export function addCoins(n) {
  load().coins += n;
  save();
}

export function spendCoins(n) {
  const s = load();
  if (s.coins < n) return false;
  s.coins -= n;
  save();
  return true;
}

export function hasFreeHint(levelId) {
  return !load().freeHints[levelId];
}

export function useFreeHint(levelId) {
  load().freeHints[levelId] = 1;
  save();
}

export function tutorialDone() {
  return !!load().tutorialDone;
}

export function finishTutorial() {
  load().tutorialDone = true;
  save();
}

export function reset() {
  state = EMPTY();
  save();
}
