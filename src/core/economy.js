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

export const TIME_LIMIT_BY_SIZE = {
  small: 150, // 7×7 以下（5×5、6×6）：2 分 30 秒
  medium: 210, // 7×7 ~ 9×9：3 分 30 秒
  large: 270, // 10×10 及以上：4 分 30 秒
};

export const CLEAR_REWARD_BY_SIZE = {
  5: 15,
  6: 18,
  7: 22,
  8: 26,
  9: 30,
  10: 35,
  11: 40,
};
export const CHALLENGE_BONUS = 15;

export function isChallengeLevel(levelOrId, index = -1) {
  if (typeof levelOrId === "object" && levelOrId !== null) {
    if (typeof levelOrId.challenge === "boolean") return levelOrId.challenge;
    if (typeof levelOrId.id === "string") {
      const n = Number(levelOrId.id);
      if (Number.isFinite(n) && n > 0) return n % 4 === 0;
    }
  }
  if (index >= 0) return index % 4 === 3;
  return false;
}

export function timeLimitOf(sizeOrLevel) {
  const size =
    typeof sizeOrLevel === "object" && sizeOrLevel !== null
      ? Number(sizeOrLevel.size)
      : Number(sizeOrLevel);
  if (!Number.isFinite(size) || size < 7) return TIME_LIMIT_BY_SIZE.small;
  if (size <= 9) return TIME_LIMIT_BY_SIZE.medium;
  return TIME_LIMIT_BY_SIZE.large;
}

export function clearRewardOf(levelOrSize, isChallenge = false) {
  if (typeof levelOrSize === "object" && levelOrSize !== null) {
    const size = Number(levelOrSize.size) || 5;
    const base = CLEAR_REWARD_BY_SIZE[size] || (size >= 11 ? 40 : 15);
    return base + (isChallengeLevel(levelOrSize) ? CHALLENGE_BONUS : 0);
  }
  const size = Number(levelOrSize) || 5;
  const base = CLEAR_REWARD_BY_SIZE[size] || (size >= 11 ? 40 : 15);
  return base + (isChallenge ? CHALLENGE_BONUS : 0);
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
