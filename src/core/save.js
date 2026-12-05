// 水豚泡汤 · 存档结构与迁移（纯函数）
// 只负责「数据长什么样、怎么升级」，读写交给 adapters/storage。
import { LEVELS } from "./levels.js";
import {
  MAX_STAMINA,
  regenStamina,
  timeLimitOf,
  MAX_HEARTS,
  HINT_STOCK_START,
} from "./economy.js";

export const SAVE_VERSION = 4;
export const SAVE_KEY = "capy-onsen-v4";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function defaultSave(now = Date.now()) {
  return {
    v: SAVE_VERSION,
    coins: 0,
    stamina: MAX_STAMINA,
    staminaAt: now,
    cleared: {},
    best: {},
    unlocked: 0,
    skin: "default",
    owned: { default: true },
    tutorialDone: false,
    freeHints: {},
    hintStock: HINT_STOCK_START,
    run: null,
  };
}

/**
 * 老存档迁移：
 * v3（capy-onsen-v3）已有通关/金币/皮肤；v2（gemao-v1）只有通关数量，按顺序平移。
 */
export function migrateSave(raw, legacy, now = Date.now()) {
  const base = defaultSave(now);

  if (isObj(raw) && (raw.v === 3 || raw.v === 2)) {
    base.cleared = isObj(raw.cleared) ? { ...raw.cleared } : {};
    base.best = isObj(raw.best) ? { ...raw.best } : {};
    base.coins = Math.max(0, Math.floor(num(raw.coins)));
    base.tutorialDone = !!raw.tutorialDone;
    base.freeHints = isObj(raw.freeHints) ? { ...raw.freeHints } : {};
    base.skin = typeof raw.skin === "string" ? raw.skin : "default";
    // v3 的 unlocked 是「皮肤解锁表」
    if (isObj(raw.unlocked)) base.owned = { default: true, ...raw.unlocked };
    return base;
  }

  if (isObj(legacy)) {
    const done = Array.isArray(legacy.cleared) ? legacy.cleared.length : 0;
    for (let i = 0; i < Math.min(done, LEVELS.length); i++) {
      base.cleared[String(i + 1).padStart(3, "0")] = 1;
    }
    base.coins = Math.max(0, Math.floor(num(legacy.coins)));
    base.tutorialDone = true; // 老玩家不再看教程
  }
  return base;
}

/** 把任意来源的存档洗成当前版本，并顺手补算体力 */
export function normalizeSave(raw, now = Date.now()) {
  if (!isObj(raw) || raw.v !== SAVE_VERSION) return migrateSave(raw, null, now);

  const s = defaultSave(now);
  s.coins = Math.max(0, Math.floor(num(raw.coins)));
  s.stamina = Math.max(0, Math.min(MAX_STAMINA, Math.floor(num(raw.stamina, MAX_STAMINA))));
  s.staminaAt = num(raw.staminaAt, now);
  s.cleared = isObj(raw.cleared) ? { ...raw.cleared } : {};
  s.best = isObj(raw.best) ? { ...raw.best } : {};
  s.skin = typeof raw.skin === "string" ? raw.skin : "default";
  s.owned = isObj(raw.owned) ? { default: true, ...raw.owned } : { default: true };
  s.tutorialDone = !!raw.tutorialDone;
  s.freeHints = isObj(raw.freeHints) ? { ...raw.freeHints } : {};
  // 老存档没有库存字段：按新规则从 2 次开始，不把已经用过的每关免费提示折算进来
  s.hintStock =
    raw.hintStock == null
      ? HINT_STOCK_START
      : Math.max(0, Math.floor(num(raw.hintStock)));

  // 体力：按离线时间补算
  const regen = regenStamina(s.stamina, s.staminaAt, now);
  s.stamina = regen.stamina;
  s.staminaAt = regen.at;

  // 解锁进度：既看显式字段，也按已通关的最高关兜底
  let unlocked = Math.max(0, Math.floor(num(raw.unlocked)));
  LEVELS.forEach((lv, idx) => {
    if (s.cleared[lv.id] && idx + 1 > unlocked) unlocked = idx + 1;
  });
  s.unlocked = Math.min(LEVELS.length - 1, unlocked);

  // 局内快照：关卡还存在、格子数与解法都能对上才认（重排关卡后不保留错位的残局，但保留已通关/金币/皮肤进度）
  const run = raw.run;
  if (isObj(run) && typeof run.id === "string") {
    const level = LEVELS.find((l) => l.id === run.id);
    const b = run.board;
    const totalCells = level ? level.size * level.size : 0;
    const solSet = level ? new Set(level.solution) : null;
    const validCats =
      level &&
      isObj(b) &&
      Array.isArray(b.cats) &&
      b.cats.every((i) => Number.isInteger(i) && i >= 0 && i < totalCells && solSet.has(i));
    const validReds =
      validCats &&
      (!Array.isArray(b.reds) ||
        b.reds.every((i) => Number.isInteger(i) && i >= 0 && i < totalCells && !solSet.has(i)));
    if (level && validReds) {
      const limit = timeLimitOf(level);
      s.run = {
        id: run.id,
        at: num(run.at, now),
        freeHint: !!run.freeHint,
        board: {
          cats: b.cats.slice(),
          reds: Array.isArray(b.reds) ? b.reds : [],
          marks: Array.isArray(b.marks) ? b.marks : [],
          drafts: Array.isArray(b.drafts) ? b.drafts : [],
          towels: Array.isArray(b.towels) ? b.towels : [],
          water: Array.isArray(b.water) ? b.water : [],
          hearts: Math.max(0, Math.min(MAX_HEARTS, Math.floor(num(b.hearts, MAX_HEARTS)))),
          timeLeft: Math.max(0, Math.min(limit + 600, Math.floor(num(b.timeLeft, limit)))),
          hypo: !!b.hypo,
          done: false,
          shield: Math.max(0, Math.floor(num(b.shield))),
        },
      };
    }
  }

  return s;
}

export function clearedCount(save) {
  return Object.keys(save.cleared || {}).length;
}

/** 下一关：第一个还没通关的关；全通了就停在最后一关 */
export function nextLevelId(save) {
  for (const lv of LEVELS) if (!save.cleared[lv.id]) return lv.id;
  return LEVELS[LEVELS.length - 1].id;
}

export function isUnlocked(save, id) {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) return false;
  return idx <= save.unlocked;
}
