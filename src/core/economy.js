// 水豚泡汤 · 体力 / 金币 / 计时规则
// 纯计算模块：不碰 DOM、不碰存储，小游戏里可以原样复用。

/* ------------------------------ 常量 ------------------------------ */
export const MAX_STAMINA = 30; // 体力上限
export const STAMINA_REGEN_MS = 60 * 1000; // 每分钟回 1 点
export const ENTER_COST = 3; // 进关 / 重开都要 3 点
export const MAX_HEARTS = 3;

export const MILK_COST = 40; // 一杯牛奶 40 金币
export const MILK_GAIN = 15; // 一杯回 15 点体力
export const AD_COIN_REWARD = 50; // 看一次广告 50 金币

export const REVIVE_COST = 120; // 花金币满血复活
export const EXTEND_COST = 80; // 花金币续时
export const EXTEND_SECONDS = 60;

export const TIME_LIMIT = { 简单: 120, 正常: 180, 困难: 240 };
export const CLEAR_REWARD = { 简单: 15, 正常: 20, 困难: 35 };

export function timeLimitOf(difficulty) {
  return TIME_LIMIT[difficulty] || TIME_LIMIT["正常"];
}

export function clearRewardOf(difficulty) {
  return CLEAR_REWARD[difficulty] || CLEAR_REWARD["正常"];
}

/* ------------------------------ 体力 ------------------------------ */
/**
 * 按离线时间补算体力：每满 1 分钟 +1，回满后计时基准直接推到 now。
 * @param {number} stamina 上次记录的体力
 * @param {number} at      上次结算的时间戳（下一次 +1 从这里开始算）
 * @param {number} now     当前时间戳
 */
export function regenStamina(stamina, at, now = Date.now()) {
  let s = Math.floor(Number(stamina));
  if (!Number.isFinite(s)) s = MAX_STAMINA;
  s = Math.max(0, Math.min(MAX_STAMINA, s));

  const base = Number(at);
  if (!Number.isFinite(base) || base <= 0) return { stamina: s, at: now };
  if (base > now) return { stamina: s, at: now };
  if (s >= MAX_STAMINA) return { stamina: MAX_STAMINA, at: now };

  const gained = Math.floor((now - base) / STAMINA_REGEN_MS);
  if (gained <= 0) return { stamina: s, at: base };

  const next = Math.min(MAX_STAMINA, s + gained);
  if (next >= MAX_STAMINA) return { stamina: MAX_STAMINA, at: now };
  // 只把「真正换成了体力」的那几分钟算掉，余数留到下次
  return { stamina: next, at: base + gained * STAMINA_REGEN_MS };
}

/** 距离下一点体力还有多久（毫秒），满了返回 0 */
export function msToNextStamina(stamina, at, now = Date.now()) {
  if (stamina >= MAX_STAMINA) return 0;
  const base = Number(at);
  if (!Number.isFinite(base) || base <= 0) return STAMINA_REGEN_MS;
  const used = ((now - base) % STAMINA_REGEN_MS + STAMINA_REGEN_MS) % STAMINA_REGEN_MS;
  return STAMINA_REGEN_MS - used;
}

export function staminaFull(stamina) {
  return stamina >= MAX_STAMINA;
}

/** 加体力并返回实际加了多少（不超过上限） */
export function addStamina(stamina, gain) {
  const s = Math.max(0, Math.min(MAX_STAMINA, Math.floor(stamina) + Math.floor(gain)));
  return { stamina: s, gained: s - Math.max(0, Math.min(MAX_STAMINA, Math.floor(stamina))) };
}

export function canEnter(stamina, cost = ENTER_COST) {
  return stamina >= cost;
}
