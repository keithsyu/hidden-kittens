// 水豚泡汤 · 规则引擎（纯函数，不碰 DOM）

// 前 4 个取自 theme-preview.html 的棋盘色，其余为同族扩展；
// 具体给哪块用哪个色由 assignColors 按「相邻色差最大」贪心分配。
export const PALETTE = [
  "#F2D9B8", // 燕麦杏
  "#D6E4E7", // 浅雾蓝
  "#E8D5C4", // 奶咖
  "#DCE3CE", // 淡鼠尾草
  "#F3DDE2", // 浅藕粉
  "#F4EBC9", // 浅鹅黄
  "#E1DCEF", // 浅紫
  "#D9E9DA", // 薄荷
  "#EFDCD2", // 陶土
  "#E4E6DC", // 米灰
];

export const DIRS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

export function neighbors(n) {
  const out = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const list = [];
      for (const [dr, dc] of DIRS) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n) list.push(rr * n + cc);
      }
      out.push(list);
    }
  }
  return out;
}

function rgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function dist(a, b) {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  // 人眼对亮度差更敏感，权重稍高
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/** 给每个色块分配一个调色板颜色：相邻色块尽量拉开色差。 */
export function assignColors(n, regions) {
  const ids = [...new Set(regions)];
  const adj = new Map(ids.map((g) => [g, new Set()]));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c, a = regions[i];
      if (c + 1 < n) {
        const b = regions[i + 1];
        if (a !== b) { adj.get(a).add(b); adj.get(b).add(a); }
      }
      if (r + 1 < n) {
        const b = regions[i + n];
        if (a !== b) { adj.get(a).add(b); adj.get(b).add(a); }
      }
    }
  }
  const order = ids.slice().sort((x, y) => adj.get(y).size - adj.get(x).size);
  const chosen = new Map();
  for (const g of order) {
    let best = null, bestScore = -1;
    for (const color of PALETTE) {
      // 与已用颜色全都要拉开，避免同一张盘上出现两块同色；
      // 相邻块自然拿到色差最大的那一档。
      let score = 999;
      for (const other of chosen.values()) {
        score = Math.min(score, dist(color, other));
      }
      if (score > bestScore) { bestScore = score; best = color; }
    }
    chosen.set(g, best);
  }
  return chosen;
}

export function unitIndex(n, regions) {
  const rows = [], cols = [], regs = new Map();
  for (let r = 0; r < n; r++) rows.push(Array.from({ length: n }, (_, c) => r * n + c));
  for (let c = 0; c < n; c++) cols.push(Array.from({ length: n }, (_, r) => r * n + c));
  regions.forEach((g, i) => {
    if (!regs.has(g)) regs.set(g, []);
    regs.get(g).push(i);
  });
  return [...rows, ...cols, ...regs.values()];
}

/** 把「已放水豚 + 已划叉」翻译成每格的三态：1 水豚 / 2 排除 / 0 未定。 */
export function stateOf(level, cats, marks) {
  const n = level.size, N = n * n;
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

/** 在当前局面下冲突的格子（同行/列/区/八邻已有水豚）。 */
export function conflictOf(level, cats, cell) {
  const n = level.size, r = Math.floor(cell / n), c = cell % n;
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

export function isSolved(level, cats) {
  if (cats.size !== level.size) return false;
  const n = level.size;
  const rows = new Set(), cols = new Set(), regs = new Set();
  for (const i of cats) {
    const r = Math.floor(i / n), c = i % n, g = level.regions[i];
    if (rows.has(r) || cols.has(c) || regs.has(g)) return false;
    rows.add(r); cols.add(c); regs.add(g);
  }
  return true;
}

/** 约束传播：唯一余格、隐性唯一、行列↔区块指向。返回推不出时 null。 */
export function deduce(level, cats, marks, budget = 3) {
  const n = level.size, N = n * n;
  const st = stateOf(level, cats, marks);
  const units = unitIndex(n, level.regions);
  const nb = neighbors(n);

  const prop = () => {
    for (let guard = 0; guard < 200; guard++) {
      let changed = false;
      for (const unit of units) {
        let cat = 0, possible = 0, last = -1;
        for (const i of unit) {
          if (st[i] === 1) cat++;
          else if (st[i] === 0) { possible++; last = i; }
        }
        if (cat > 1) return false;
        if (cat === 0 && possible === 0) return false;
      }
      for (const unit of units) {
        const hasCat = unit.some((i) => st[i] === 1);
        if (hasCat) {
          for (const i of unit) if (st[i] === 0) { st[i] = 2; changed = true; }
          continue;
        }
        const poss = unit.filter((i) => st[i] === 0);
        if (poss.length === 1) { st[poss[0]] = 1; changed = true; }
      }
      for (let i = 0; i < N; i++) {
        if (st[i] !== 1) continue;
        for (const j of nb[i]) {
          if (st[j] === 1) return false;
          if (st[j] === 0) { st[j] = 2; changed = true; }
        }
      }
      // 行列 ↔ 区块
      for (const unit of units) {
        const poss = unit.filter((i) => st[i] === 0);
        if (!poss.length || unit.some((i) => st[i] === 1)) continue;
        const regs = new Set(poss.map((i) => level.regions[i]));
        if (regs.size === 1) {
          const g = level.regions[poss[0]];
          const inUnit = new Set(unit);
          for (let i = 0; i < N; i++) {
            if (!inUnit.has(i) && level.regions[i] === g && st[i] === 0) { st[i] = 2; changed = true; }
          }
        }
        const rows = new Set(poss.map((i) => Math.floor(i / n)));
        if (rows.size === 1) {
          const r = Math.floor(poss[0] / n);
          for (let c = 0; c < n; c++) {
            const i = r * n + c;
            if (st[i] === 0 && !poss.includes(i)) { st[i] = 2; changed = true; }
          }
        }
        const cols = new Set(poss.map((i) => i % n));
        if (cols.size === 1) {
          const c = poss[0] % n;
          for (let r = 0; r < n; r++) {
            const i = r * n + c;
            if (st[i] === 0 && !poss.includes(i)) { st[i] = 2; changed = true; }
          }
        }
      }
      if (!changed) return true;
    }
    return true;
  };

  if (!prop()) return { dead: true };

  for (let i = 0; i < N; i++) {
    if (st[i] === 0) continue;
    const known = st[i] === 1 ? cats.has(i) : marks.has(i);
    if (!known) return { cell: i, cat: st[i] === 1, state: st };
  }
  return budget > 0 ? null : null;
}

/** 提示文案：说清「为什么这一格可以划掉」。 */
export function explain(level, cats, cell) {
  const n = level.size, r = Math.floor(cell / n), c = cell % n;
  const nb = neighbors(n)[cell];
  for (const i of cats) {
    if (i === cell) continue;
    if (nb.includes(i)) return "它挨着已经泡上的水豚，八向都不能相邻，先划掉。";
    if (Math.floor(i / n) === r) return "这一行已经有水豚了，一行只能泡一只。";
    if (i % n === c) return "这一列已经有水豚了，一列只能泡一只。";
    if (level.regions[i] === level.regions[cell]) return "同一块温泉池只能泡一只，这里得让出来。";
  }
  return "把已经确定的水豚排除掉，这一格泡不下了。";
}

/** 找一只还没放的水豚（额外提示用）。 */
export function nextCat(level, cats) {
  for (const i of level.solution) if (!cats.has(i)) return i;
  return -1;
}
