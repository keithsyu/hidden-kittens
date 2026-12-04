// 水豚泡汤 · 棋盘配色（纯函数）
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
  "#E9D8A6", // 浅麦芽（11×11 用）
];

const labCache = new Map();

/** sRGB → CIE Lab（D65）：算人眼色差，而不是 RGB 通道差 */
function lab(hex) {
  const hit = labCache.get(hex);
  if (hit) return hit;
  const v = parseInt(hex.slice(1), 16);
  const [r0, g0, b0] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => {
    const c = x / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const X = (r0 * 0.4124 + g0 * 0.3576 + b0 * 0.1805) / 0.95047;
  const Y = r0 * 0.2126 + g0 * 0.7152 + b0 * 0.0722;
  const Z = (r0 * 0.0193 + g0 * 0.1192 + b0 * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? t ** (1 / 3) : 7.787 * t + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  const out = [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  labCache.set(hex, out);
  return out;
}

export function colorDistance(a, b) {
  const p = lab(a);
  const q = lab(b);
  return Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
}

/** 给每个色块分配颜色：相邻块尽量拉开色差，且一块一个色（免得被误认为同一区）。 */
export function assignColors(n, regions) {
  const ids = [...new Set(regions)];
  const adj = new Map(ids.map((g) => [g, new Set()]));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      const a = regions[i];
      if (c + 1 < n) {
        const b = regions[i + 1];
        if (a !== b) {
          adj.get(a).add(b);
          adj.get(b).add(a);
        }
      }
      if (r + 1 < n) {
        const b = regions[i + n];
        if (a !== b) {
          adj.get(a).add(b);
          adj.get(b).add(a);
        }
      }
    }
  }

  // 整盘最小相邻色差，越大越好
  const score = (map) => {
    let worst = Infinity;
    for (const [g, set] of adj) {
      for (const o of set) {
        const d = colorDistance(map.get(g), map.get(o));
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
    let best = PALETTE[0];
    let bestD = -1;
    for (const color of PALETTE) {
      if (unique && taken.has(color)) continue;
      let d = Infinity;
      for (const o of adj.get(g)) if (map.has(o)) d = Math.min(d, colorDistance(color, map.get(o)));
      if (d === Infinity) d = 999;
      if (d > bestD) {
        bestD = d;
        best = color;
      }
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
        if (s > cur + 0.01) {
          cur = s;
          improved = true;
        } else map.set(g, own);
      }
    }
    if (!improved) break;
  }
  return map;
}
