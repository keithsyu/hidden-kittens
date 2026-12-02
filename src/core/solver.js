// 水豚泡汤 · 唯一解校验（纯函数）
// 逐行回溯：每行一只、列/区不重复、八向不相邻。
import { neighbors } from "./rules.js";

const searchCache = new WeakMap();

function search(level, cap) {
  const n = level.size;
  const nb = neighbors(n);
  const reg = level.regions;
  const cols = new Set();
  const regs = new Set();
  const placed = [];
  let found = 0;
  let first = null;

  const dfs = (row) => {
    if (found >= cap) return;
    if (row === n) {
      found++;
      if (!first) first = placed.slice();
      return;
    }
    for (let c = 0; c < n; c++) {
      const cell = row * n + c;
      if (cols.has(c) || regs.has(reg[cell])) continue;
      if (placed.length && nb[cell].some((j) => placed.includes(j))) continue;
      cols.add(c);
      regs.add(reg[cell]);
      placed.push(cell);
      dfs(row + 1);
      placed.pop();
      regs.delete(reg[cell]);
      cols.delete(c);
      if (found >= cap) return;
    }
  };

  dfs(0);
  return { count: found, solution: first };
}

/** 解的个数（最多数到 cap 就停，默认 2） */
export function countSolutions(level, cap = 2) {
  return search(level, cap).count;
}

/** 恰好一个解 */
export function isUnique(level) {
  return countSolutions(level, 2) === 1;
}

/** 一个解（用于生成 / 补数据） */
export function firstSolution(level) {
  const key = level;
  const hit = searchCache.get(key);
  if (hit && hit.cap >= 1) return hit.solution;
  const res = search(level, 1);
  searchCache.set(key, { cap: 1, solution: res.solution });
  return res.solution;
}
