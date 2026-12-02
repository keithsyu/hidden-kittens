// 水豚泡汤 · 棋盘规则（纯函数）
// 每行 / 每列 / 每块彩色温泉池各 1 只，且八向互不相邻。

export const DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

const nbCache = new Map();

/** 每格的八邻（含斜角），按边长缓存 */
export function neighbors(n) {
  const hit = nbCache.get(n);
  if (hit) return hit;
  const out = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const list = [];
      for (const [dr, dc] of DIRS) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n) list.push(rr * n + cc);
      }
      out.push(list);
    }
  }
  nbCache.set(n, out);
  return out;
}

const regionCache = new WeakMap();

/** 区号 → 该区的所有格子下标 */
export function regionCells(level) {
  const hit = regionCache.get(level);
  if (hit) return hit;
  const map = new Map();
  level.regions.forEach((g, i) => {
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(i);
  });
  regionCache.set(level, map);
  return map;
}

const solutionCache = new WeakMap();

/** 标准解的格子集合（用于判断落子对错） */
export function solutionSet(level) {
  const hit = solutionCache.get(level);
  if (hit) return hit;
  const set = new Set(level.solution || []);
  solutionCache.set(level, set);
  return set;
}

export function isSolutionCell(level, i) {
  return solutionSet(level).has(i);
}

export function regionCellsOf(level, i) {
  return regionCells(level).get(level.regions[i]) || [];
}

/** 该格与已放水豚的冲突类型：row / col / reg / near，没有冲突返回 null */
export function conflictOf(level, cats, cell) {
  const n = level.size;
  const r = Math.floor(cell / n);
  const c = cell % n;
  const nb = neighbors(n)[cell];
  for (const i of cats) {
    if (i === cell) continue;
    if (Math.floor(i / n) === r) return "row";
    if (i % n === c) return "col";
    if (level.regions[i] === level.regions[cell]) return "reg";
    if (nb.includes(i)) return "near";
  }
  return null;
}

/** 是否已经满足全部规则（每行列区各一只） */
export function isSolved(level, cats) {
  if (cats.size !== level.size) return false;
  const n = level.size;
  const rows = new Set();
  const cols = new Set();
  const regs = new Set();
  for (const i of cats) {
    const r = Math.floor(i / n);
    const c = i % n;
    const g = level.regions[i];
    if (rows.has(r) || cols.has(c) || regs.has(g)) return false;
    rows.add(r);
    cols.add(c);
    regs.add(g);
  }
  return true;
}

/** 找一只还没放的水豚（额外提示用） */
export function nextCat(level, cats) {
  for (const i of level.solution) if (!cats.has(i)) return i;
  return -1;
}
