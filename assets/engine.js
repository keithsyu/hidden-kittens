// 水豚泡汤 · 规则引擎（纯函数，不碰 DOM）

// 没有区界线之后，颜色就是唯一的区域信息：
// 10 个色相拉开、明度 84–93（仍然浅）、彩度 7–12（仍然低饱和），
// 任意两色的 CIE Lab 色差 ≥ 8.9，放在相邻块上也分得清。
export const PALETTE = [
  "#F7E9D4", // 奶油杏
  "#C2D3E7", // 雾蓝
  "#E6CDBF", // 燕麦
  "#CFE9F2", // 冰川
  "#D2D3BC", // 橄榄
  "#FFE3EB", // 藕粉
  "#B8D8D2", // 水青
  "#DBCDE2", // 香芋紫
  "#E0F0DB", // 浅苔绿
  "#E8E4F2", // 长春花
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

/** sRGB → CIE Lab（D65），用来算人眼色差而不是 RGB 通道差 */
const labCache = new Map();
function lab(hex) {
  const hit = labCache.get(hex);
  if (hit) return hit;
  const [r0, g0, b0] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const X = (r0 * 0.4124 + g0 * 0.3576 + b0 * 0.1805) / 0.95047;
  const Y = r0 * 0.2126 + g0 * 0.7152 + b0 * 0.0722;
  const Z = (r0 * 0.0193 + g0 * 0.1192 + b0 * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? t ** (1 / 3) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  const out = [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  labCache.set(hex, out);
  return out;
}

function dist(a, b) {
  const [l1, a1, b1] = lab(a), [l2, a2, b2] = lab(b);
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}

/** 给每个色块分配颜色：相邻块尽量拉开色差，且一块一个色（免得被误认为同一区）。 */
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

  // 整盘最小相邻色差，越大越好
  const score = (map) => {
    let worst = Infinity;
    for (const [g, set] of adj) {
      for (const o of set) {
        const d = dist(map.get(g), map.get(o));
        if (d < worst) worst = d;
      }
    }
    return worst === Infinity ? 0 : worst;
  };

  const unique = ids.length <= PALETTE.length;
  const order = ids.slice().sort((a, b) => adj.get(b).size - adj.get(a).size);
  const map = new Map();
  const taken = new Set();
  for (const g of order) {
    let best = PALETTE[0], bestD = -1;
    for (const color of PALETTE) {
      if (unique && taken.has(color)) continue;
      let d = Infinity;
      for (const o of adj.get(g)) if (map.has(o)) d = Math.min(d, dist(color, map.get(o)));
      if (d === Infinity) d = 999;
      if (d > bestD) { bestD = d; best = color; }
    }
    map.set(g, best);
    taken.add(best);
  }

  // 换色爬山：反复尝试把某块换成别的色，只保留能抬高「最差相邻色差」的改动
  let cur = score(map);
  for (let pass = 0; pass < 24; pass++) {
    let improved = false;
    for (const g of ids) {
      const own = map.get(g);
      for (const color of PALETTE) {
        if (color === own) continue;
        if (unique && [...map].some(([o, v]) => o !== g && v === color)) continue;
        map.set(g, color);
        const s = score(map);
        if (s > cur + 0.01) { cur = s; improved = true; }
        else map.set(g, own);
      }
    }
    if (!improved) break;
  }
  return map;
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
