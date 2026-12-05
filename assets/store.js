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
  hasLevelFreeHint,
} from "../src/core/economy.js";
import { LEVELS } from "../src/core/levels.js";

const LEGACY_V3 = "capy-onsen-v3";
const LEGACY_V2 = "gemao-v1";

// 每套皮肤三张大图（首页 / 通关 / 复活）都跟着皮肤走，缺图时前端用棋子图顶上。
// 名字、物种叫法、描述全在 src/i18n/dict.js（skin.<id>.name / .desc / .animal），
// 这里只留素材与价格，加皮肤时不必再改界面字符串。
export const SKINS = [
  {
    id: "default",
    file: "piece-capybara-default.png",
    price: 0,
    home: "home-capybara.webp",
    sheet: "home-capybara-sheet.webp",
    win: "win-capybara.webp",
    revive: "revive-capybara.webp",
  },
  {
    id: "hedgehog",
    file: "piece-hedgehog.png",
    price: 300,
    home: "home-hedgehog.webp",
    sheet: "home-hedgehog-sheet.webp",
    win: "win-hedgehog.webp",
    revive: "revive-hedgehog.webp",
  },
  {
    id: "glasses",
    file: "piece-capybara-glasses.png",
    price: 300,
    home: "home-capybara-glasses.webp",
    sheet: "home-capybara-glasses-sheet.webp",
    win: "win-capybara-glasses.webp",
    revive: "revive-capybara-glasses.webp",
  },
  {
    id: "duck",
    file: "piece-duck.png",
    price: 300,
    home: "home-duck.webp",
    sheet: "home-duck-sheet.webp",
    win: "win-duck.webp",
    revive: "revive-duck.webp",
  },
  {
    id: "seal",
    file: "piece-seal.png",
    price: 350,
    home: "home-seal.webp",
    sheet: "home-seal-sheet.webp",
    win: "win-seal.webp",
    revive: "revive-seal.webp",
  },
  {
    id: "pig",
    file: "piece-pig.png",
    price: 400,
    home: "home-pig.webp",
    sheet: "home-pig-sheet.webp",
    win: "win-pig.webp",
    revive: "revive-pig.webp",
  },
  {
    id: "gold-pig",
    file: "piece-gold-pig.png",
    price: 1200,
    home: "home-gold-pig.webp",
    sheet: "home-gold-pig-sheet.webp",
    win: "win-gold-pig.webp",
    revive: "revive-gold-pig.webp",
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
export function clearLevel(id, levelOrElapsed, maybeElapsedMs) {
  const s = load();
  const fresh = !s.cleared[id];
  s.cleared[id] = 1;
  const elapsedMs = typeof levelOrElapsed === "number" ? levelOrElapsed : Number(maybeElapsedMs) || 0;
  if (!s.best[id] || (elapsedMs > 0 && elapsedMs < s.best[id])) s.best[id] = elapsedMs;

  const idx = LEVELS.findIndex((l) => l.id === id);
  const level = idx >= 0 ? LEVELS[idx] : typeof levelOrElapsed === "object" ? levelOrElapsed : null;
  if (idx >= 0) s.unlocked = Math.max(s.unlocked, Math.min(LEVELS.length - 1, idx + 1));

  const reward = clearRewardOf(level || 5);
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
  return hasLevelFreeHint(levelId, load().freeHints);
}

export function hintStock() {
  return load().hintStock;
}

/** 用掉一次全局提示库存。没有就返回 false，不改存档。 */
export function spendHintStock() {
  const s = load();
  if (s.hintStock <= 0) return false;
  s.hintStock -= 1;
  persist();
  return true;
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
