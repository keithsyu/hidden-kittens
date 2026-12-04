// 水豚泡汤 · 提示推理（纯函数）
// 用约束传播推一步：唯一余格 / 隐性唯一 / 行列↔区块指向。
import { neighbors } from "./rules.js";

/** 每行、每列、每个色块都算一个「单元」 */
export function unitIndex(n, regions) {
  const rows = [];
  const cols = [];
  const regs = new Map();
  for (let r = 0; r < n; r++) rows.push(Array.from({ length: n }, (_, c) => r * n + c));
  for (let c = 0; c < n; c++) cols.push(Array.from({ length: n }, (_, r) => r * n + c));
  regions.forEach((g, i) => {
    if (!regs.has(g)) regs.set(g, []);
    regs.get(g).push(i);
  });
  return [...rows, ...cols, ...regs.values()];
}

/** 把「已放水豚 + 已划叉」翻成每格三态：1 水豚 / 2 排除 / 0 未定 */
export function stateOf(level, cats, marks) {
  const n = level.size;
  const N = n * n;
  const st = new Uint8Array(N);
  const nb = neighbors(n);
  for (const i of cats) st[i] = 1;
  for (let i = 0; i < N; i++) {
    if (st[i] === 1) {
      for (const j of nb[i]) if (st[j] === 0) st[j] = 2;
    }
  }
  for (const i of marks) if (st[i] === 0) st[i] = 2;
  return st;
}

/**
 * 推一步：返回 { cell, cat } 表示这一格可确定，
 * { dead: true } 表示当前标记已经矛盾，推不出来返回 null。
 */
export function deduce(level, cats, marks) {
  const n = level.size;
  const N = n * n;
  const st = stateOf(level, cats, marks);
  const units = unitIndex(n, level.regions);
  const nb = neighbors(n);

  const propagate = () => {
    for (let guard = 0; guard < 200; guard++) {
      let changed = false;
      for (const unit of units) {
        let cat = 0;
        let possible = 0;
        for (const i of unit) {
          if (st[i] === 1) cat++;
          else if (st[i] === 0) possible++;
        }
        if (cat > 1) return false;
        if (cat === 0 && possible === 0) return false;
      }
      for (const unit of units) {
        const hasCat = unit.some((i) => st[i] === 1);
        if (hasCat) {
          for (const i of unit) {
            if (st[i] === 0) {
              st[i] = 2;
              changed = true;
            }
          }
          continue;
        }
        const poss = unit.filter((i) => st[i] === 0);
        if (poss.length === 1) {
          st[poss[0]] = 1;
          changed = true;
        }
      }
      for (let i = 0; i < N; i++) {
        if (st[i] !== 1) continue;
        for (const j of nb[i]) {
          if (st[j] === 1) return false;
          if (st[j] === 0) {
            st[j] = 2;
            changed = true;
          }
        }
      }
      // 行列 ↔ 区块：某行可放的位置只剩同一个区，就把这个区在行外的格子划掉
      for (const unit of units) {
        const poss = unit.filter((i) => st[i] === 0);
        if (!poss.length || unit.some((i) => st[i] === 1)) continue;
        const regs = new Set(poss.map((i) => level.regions[i]));
        if (regs.size === 1) {
          const g = level.regions[poss[0]];
          const inUnit = new Set(unit);
          for (let i = 0; i < N; i++) {
            if (!inUnit.has(i) && level.regions[i] === g && st[i] === 0) {
              st[i] = 2;
              changed = true;
            }
          }
        }
        const rows = new Set(poss.map((i) => Math.floor(i / n)));
        if (rows.size === 1) {
          const r = Math.floor(poss[0] / n);
          for (let c = 0; c < n; c++) {
            const i = r * n + c;
            if (st[i] === 0 && !poss.includes(i)) {
              st[i] = 2;
              changed = true;
            }
          }
        }
        const cols = new Set(poss.map((i) => i % n));
        if (cols.size === 1) {
          const c = poss[0] % n;
          for (let r = 0; r < n; r++) {
            const i = r * n + c;
            if (st[i] === 0 && !poss.includes(i)) {
              st[i] = 2;
              changed = true;
            }
          }
        }
      }
      if (!changed) return true;
    }
    return true;
  };

  if (!propagate()) return { dead: true };

  for (let i = 0; i < N; i++) {
    if (st[i] === 0) continue;
    const known = st[i] === 1 ? cats.has(i) : marks.has(i);
    if (!known) return { cell: i, cat: st[i] === 1 };
  }
  return null;
}

/**
 * 说清「为什么这一格可以划掉」——只返回原因代码，不返回句子。
 *
 * 多语言之后文案全部走 i18n 词典（why.neighbor / why.row / why.col /
 * why.block / why.none），core 保持纯逻辑、不认语言也不认皮肤：
 *
 *   const code = reasonOf(level, cats, cell);      // "row"
 *   t(`why.${code}`, { animal: t("skin.default.animal") });
 */
export function reasonOf(level, cats, cell) {
  const n = level.size;
  const r = Math.floor(cell / n);
  const c = cell % n;
  const nb = neighbors(n)[cell];
  for (const i of cats) {
    if (i === cell) continue;
    if (nb.includes(i)) return "neighbor";
    if (Math.floor(i / n) === r) return "row";
    if (i % n === c) return "col";
    if (level.regions[i] === level.regions[cell]) return "block";
  }
  return "none";
}
