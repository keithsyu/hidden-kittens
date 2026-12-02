// 水豚泡汤 · 会话存档（唯一碰存储的地方）
// 规则在 src/core，读写在这里 → adapters/storage，移植时只需换 adapter。
import { storageAdapter } from "../src/adapters/storage.js";
import {
  SAVE_KEY,
  SAVE_VERSION,
  defaultSave,
  migrateSave,
  normalizeSave,
  clearedCount,
  nextLevelId,
  isUnlocked,
} from "../src/core/save.js";
import {
  MAX_STAMINA,
  ENTER_COST,
  addStamina,
  canEnter,
  clearRewardOf,
  regenStamina,
} from "../src/core/economy.js";
import { LEVELS } from "../src/core/levels.js";

const LEGACY_V3 = "capy-onsen-v3";
const LEGACY_V2 = "gemao-v1";

// 每套皮肤三张大图（首页 / 通关 / 复活）都跟着皮肤走，缺图时前端用棋子图顶上。
// animal 是这套皮肤的物种叫法，界面提示里的「水豚 / 小刺猬 / 小鸭」都从这里取，
// 换皮肤就不用再改字符串。
export const SKINS = [
  {
    id: "default",
    name: "泡汤水豚",
    animal: "水豚",
    file: "piece-capybara-default.png",
    price: 0,
    desc: "头顶橘子，本店招牌",
    home: "home-capybara.png",
    sheet: "home-capybara-sheet.png",
    win: "win-capybara.png",
    revive: "revive-capybara.png",
  },
  {
    id: "hedgehog",
    name: "小刺猬",
    animal: "小刺猬",
    file: "piece-hedgehog.png",
    price: 300,
    desc: "缩成一团也能泡",
    home: "home-hedgehog.png",
    sheet: "home-hedgehog-sheet.png",
    win: "win-hedgehog.png",
    revive: "revive-hedgehog.png",
  },
  {
    id: "glasses",
    name: "墨镜水豚",
    animal: "水豚",
    file: "piece-capybara-glasses.png",
    price: 300,
    desc: "泡汤也要有型",
    home: "home-capybara-glasses.png",
    sheet: "home-capybara-glasses-sheet.png",
    win: "win-capybara-glasses.png",
    revive: "revive-capybara-glasses.png",
  },
  {
    id: "duck",
    name: "温泉小鸭",
    animal: "小鸭",
    file: "piece-duck.png",
    price: 300,
    desc: "隔壁池子来串门",
    home: "home-duck.png",
    sheet: "home-duck-sheet.png",
    win: "win-duck.png",
    revive: "revive-duck.png",
  },
];

let state = null;

function readJSON(key) {
  const raw = storageAdapter.getItem(key);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function load() {
  if (state) return state;
  const main = readJSON(SAVE_KEY);
  if (main && main.v === SAVE_VERSION) {
    state = normalizeSave(main);
  } else {
    state = normalizeSave(migrateSave(main || readJSON(LEGACY_V3), readJSON(LEGACY_V2)));
  }
  persist();
  return state;
}

export function persist() {
  if (!state) return;
  try {
    storageAdapter.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    /* 写不进去也不能影响这一局 */
  }
}

export const get = () => load();

/* ------------------------------ 体力 ------------------------------ */
/** 结算离线恢复体力的体力；有变化就落盘 */
export function regen(now = Date.now()) {
  const s = load();
  const next = regenStamina(s.stamina, s.staminaAt, now);
  if (next.stamina !== s.stamina || next.at !== s.staminaAt) {
    s.stamina = next.stamina;
    s.staminaAt = next.at;
    persist();
  }
  return s;
}

export function stamina(now = Date.now()) {
  return regen(now).stamina;
}

export function canPlay() {
  return canEnter(stamina(), ENTER_COST);
}

export function spendStamina(n = ENTER_COST) {
  const s = regen();
  if (s.stamina < n) return false;
  const wasFull = s.stamina >= MAX_STAMINA;
  s.stamina -= n;
  // 从满体力开始扣：恢复计时从这一刻重新起算
  if (wasFull) s.staminaAt = Date.now();
  persist();
  return true;
}

export function gainStamina(n) {
  const s = regen();
  const r = addStamina(s.stamina, n);
  if (r.gained <= 0) return 0;
  s.stamina = r.stamina;
  if (s.stamina >= MAX_STAMINA) s.staminaAt = Date.now();
  else if (!s.staminaAt) s.staminaAt = Date.now();
  persist();
  return r.gained;
}

/* ------------------------------ 金币 ------------------------------ */
export function addCoins(n) {
  const s = load();
  s.coins = Math.max(0, s.coins + Math.floor(n));
  persist();
  return s.coins;
}

export function spendCoins(n) {
  const s = load();
  if (s.coins < n) return false;
  s.coins -= n;
  persist();
  return true;
}

/* ------------------------------ 关卡 ------------------------------ */
export function isCleared(id) {
  return !!load().cleared[id];
}

export function countCleared() {
  return clearedCount(load());
}

export function unlockedIndexOf(id) {
  const s = load();
  return LEVELS.findIndex((l) => l.id === id) <= s.unlocked;
}

export function canOpen(id) {
  return isUnlocked(load(), id);
}

export function nextId() {
  return nextLevelId(load());
}

/** 通关：记进度、解锁下一关、给金币奖励；返回 {fresh, reward, coins} */
export function clearLevel(id, difficulty, elapsedMs) {
  const s = load();
  const fresh = !s.cleared[id];
  s.cleared[id] = 1;
  if (!s.best[id] || elapsedMs < s.best[id]) s.best[id] = elapsedMs;

  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx >= 0) s.unlocked = Math.max(s.unlocked, Math.min(LEVELS.length - 1, idx + 1));

  const reward = clearRewardOf(difficulty);
  s.coins += reward;
  s.run = null;
  persist();
  return { fresh, reward, coins: s.coins };
}

/* ------------------------------ 局内快照 ------------------------------ */
export function getRun() {
  return load().run;
}

export function saveRun(id, board, extra = {}) {
  const s = load();
  s.run = { id, at: Date.now(), freeHint: !!extra.freeHint, board: board.toJSON() };
  persist();
}

export function clearRun() {
  const s = load();
  if (!s.run) return;
  s.run = null;
  persist();
}

/* ------------------------------ 皮肤 / 提示 / 教程 ------------------------------ */
export function hasFreeHint(levelId) {
  return !load().freeHints[levelId];
}

export function useFreeHint(levelId) {
  load().freeHints[levelId] = 1;
  persist();
}

export function ownSkin(id) {
  return !!load().owned[id];
}

export function setSkin(id) {
  const s = load();
  if (!s.owned[id]) return false;
  s.skin = id;
  persist();
  return true;
}

export function unlockSkin(id) {
  const s = load();
  s.owned[id] = true;
  persist();
}

export function tutorialDone() {
  return !!load().tutorialDone;
}

export function finishTutorial() {
  load().tutorialDone = true;
  persist();
}

export function reset() {
  state = defaultSave();
  persist();
}
