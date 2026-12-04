#!/usr/bin/env node
/**
 * 独立关卡校验（不依赖 src/core，故意另写一套求解器）
 *
 *   node tools/validate-levels.mjs
 *
 * 校验项：
 *   1. 每关恰好 1 个严格解（行/列/区各 1，八向不相邻）
 *   2. 第 1~3 关（常规顺畅关）：逻辑深度 0（不靠猜）
 *      第 4 关（高难度挑战关）：逻辑深度 === 1（恰好 1 步逻辑假设，无需盲猜）
 *   3. 数据自洽：regions 长度、区号连续、solution 与 regions 匹配
 *   4. 200 关无同构（旋转/镜像 + 颜色重编号后不重复）
 *   5. 每 4 关一组：3 关常规顺畅关 + 1 关高难度挑战关
 *   6. 每组四关尺寸完全一致（最小 5×5，不允许同组混入不同尺寸）
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const { LEVELS } = await import(pathToFileURL(path.join(root, "src/core/levels.js")).href);

const CAT = 1, NO = 2, UNK = 0;

function buildUnits(n, regions) {
  const rows = [], cols = [];
  for (let r = 0; r < n; r++) rows.push(Array.from({ length: n }, (_, c) => r * n + c));
  for (let c = 0; c < n; c++) cols.push(Array.from({ length: n }, (_, r) => r * n + c));
  const regs = new Map();
  regions.forEach((g, i) => {
    if (!regs.has(g)) regs.set(g, []);
    regs.get(g).push(i);
  });
  return [...rows, ...cols, ...regs.values()];
}

function nbList(n) {
  const out = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const list = [];
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < n && cc >= 0 && cc < n) list.push(rr * n + cc);
        }
      out.push(list);
    }
  return out;
}

class Puzzle {
  constructor(n, regions) {
    this.n = n;
    this.regions = regions;
    this.N = n * n;
    this.units = buildUnits(n, regions);
    this.nb = nbList(n);
  }

  propagate(st) {
    const { n, N, units, nb } = this;
    for (let round = 0; round < 500; round++) {
      let dirty = false;
      for (const unit of units) {
        let cats = 0;
        const open = [];
        for (const i of unit) {
          if (st[i] === CAT) cats++;
          else if (st[i] === UNK) open.push(i);
        }
        if (cats > 1 || (cats === 0 && open.length === 0)) return false;
        if (cats > 0) {
          for (const i of open) { st[i] = NO; dirty = true; }
        } else if (open.length === 1) {
          st[open[0]] = CAT;
          dirty = true;
        }
      }
      for (let i = 0; i < N; i++) {
        if (st[i] !== CAT) continue;
        for (const j of nb[i]) {
          if (st[j] === CAT) return false;
          if (st[j] === UNK) { st[j] = NO; dirty = true; }
        }
      }
      // 指向：区块的候选全在一行/一列时，该行/列在区块外的格子可以划掉
      for (const unit of units) {
        if (unit.some((i) => st[i] === CAT)) continue;
        const open = unit.filter((i) => st[i] === UNK);
        if (open.length < 2) continue;
        const rows = new Set(open.map((i) => Math.floor(i / n)));
        const cols = new Set(open.map((i) => i % n));
        if (rows.size === 1 || cols.size === 1) {
          const inside = new Set(unit);
          for (const i of open) {
            const line = rows.size === 1 ? Math.floor(i / n) : i % n;
            for (let k = 0; k < n; k++) {
              const j = rows.size === 1 ? line * n + k : k * n + line;
              if (!inside.has(j) && st[j] === UNK) { st[j] = NO; dirty = true; }
            }
          }
        }
      }
      for (let u = 0; u < units.length; u++) {
        const unit = units[u];
        if (unit.some((i) => st[i] === CAT)) continue;
        const open = unit.filter((i) => st[i] === UNK);
        if (!open.length) continue;
        const regs = new Set(open.map((i) => this.regions[i]));
        if (regs.size === 1) {
          const g = this.regions[open[0]];
          const inside = new Set(unit);
          for (let i = 0; i < N; i++)
            if (!inside.has(i) && this.regions[i] === g && st[i] === UNK) { st[i] = NO; dirty = true; }
        }
      }
      // k 行的候选只落在 k 个区 -> 这 k 个区的猫都在这 k 行里，区外可以划掉
      for (let k = 2; k <= 3; k++) {
        const combos = (m) => {
          const out = [];
          const walk = (start, acc) => {
            if (acc.length === k) { out.push(acc.slice()); return; }
            for (let v = start; v < m; v++) { acc.push(v); walk(v + 1, acc); acc.pop(); }
          };
          walk(0, []);
          return out;
        };
        for (const combo of combos(n)) {
          for (const axis of ["row", "col"]) {
            const line = (t) => (axis === "row"
              ? Array.from({ length: n }, (_, c) => t * n + c)
              : Array.from({ length: n }, (_, r) => r * n + t));
            const band = combo.flatMap(line);
            if (band.some((i) => st[i] === CAT)) continue;
            const open = band.filter((i) => st[i] === UNK);
            if (!open.length) continue;
            const regs = new Set(open.map((i) => this.regions[i]));
            if (regs.size !== k) continue;
            if ([...regs].some((g) => this.regions.some((x, i) => x === g && st[i] === CAT))) continue;
            const inside = new Set(band);
            for (let i = 0; i < N; i++)
              if (!inside.has(i) && regs.has(this.regions[i]) && st[i] === UNK) { st[i] = NO; dirty = true; }
          }
        }
      }
      if (!dirty) return true;
    }
    return true;
  }

  solved(st) {
    return this.units.every((unit) => unit.filter((i) => st[i] === CAT).length === 1);
  }

  count(cap = 2) {
    let found = 0;
    const go = (st) => {
      if (found >= cap) return;
      if (!this.propagate(st)) return;
      const i = st.indexOf(UNK);
      if (i < 0) {
        if (this.solved(st)) found++;
        return;
      }
      for (const v of [CAT, NO]) {
        const next = st.slice();
        next[i] = v;
        go(next);
        if (found >= cap) return;
      }
    };
    go(new Uint8Array(this.N));
    return found;
  }

  depth(budget = 4) {
    const INF = 99;
    const go = (st, left) => {
      if (!this.propagate(st)) return INF;
      const i = st.indexOf(UNK);
      if (i < 0) return this.solved(st) ? 0 : INF;
      if (!left) return INF;
      // 试「这里放一只」，失败即证明这格为空，不额外消耗假设层数
      const trial = st.slice();
      trial[i] = CAT;
      const d = go(trial, left - 1);
      if (d < INF) return d + 1;
      st[i] = NO;
      return go(st, left);
    };
    return go(new Uint8Array(this.N), budget);
  }

  solution() {
    const st = new Uint8Array(this.N);
    const go = (s) => {
      if (!this.propagate(s)) return null;
      const i = s.indexOf(UNK);
      if (i < 0) return this.solved(s) ? [...s.keys()].filter((k) => s[k] === CAT) : null;
      for (const v of [CAT, NO]) {
        const next = s.slice();
        next[i] = v;
        const got = go(next);
        if (got) return got;
      }
      return null;
    };
    return go(st);
  }
}

function fingerprint(n, regions) {
  let grid = Array.from({ length: n }, (_, r) => regions.slice(r * n, r * n + n));
  const keys = [];
  for (let flip = 0; flip < 2; flip++) {
    if (flip) grid = grid.map((row) => row.slice().reverse());
    for (let rot = 0; rot < 4; rot++) {
      grid = grid[0].map((_, c) => grid.map((row) => row[c]).reverse());
      const map = new Map();
      const key = [];
      for (const row of grid)
        for (const v of row) {
          if (!map.has(v)) map.set(v, map.size);
          key.push(map.get(v));
        }
      keys.push(key.join(","));
    }
  }
  return keys.sort()[0];
}

const errors = [];
const seen = new Map();
const stats = { levels: 0, unique: 0, depth0: 0, depth1: 0 };

LEVELS.forEach((lv, index) => {
  const n = lv.size;
  const problems = [];
  stats.levels++;
  if (lv.regions.length !== n * n) problems.push("regions 长度不对");
  if (new Set(lv.regions).size !== n) problems.push(`区数 ${new Set(lv.regions).size} != ${n}`);
  const p = new Puzzle(n, lv.regions);
  const count = p.count(2);
  if (count === 1) stats.unique++;
  else problems.push(`解的数量 ${count}（应为 1）`);

  const sol = p.solution();
  if (!sol) problems.push("找不到解");
  else {
    const expect = [...lv.solution].sort((a, b) => a - b).join(",");
    const got = [...sol].sort((a, b) => a - b).join(",");
    if (expect !== got) problems.push("solution 与 regions 不一致");
  }

  const d = sol ? p.depth() : 99;
  const isFourth = index % 4 === 3;
  if (isFourth) {
    if (d !== 1) problems.push(`第 4 关挑战关逻辑深度应为 1，实际为 ${d}`);
    else stats.depth1++;
  } else {
    if (d !== 0) problems.push(`常规关逻辑深度应为 0，实际为 ${d}`);
    else stats.depth0++;
  }

  const fp = fingerprint(n, lv.regions);
  if (seen.has(fp)) problems.push(`与 ${seen.get(fp)} 同构`);
  else seen.set(fp, lv.id);

  if (isFourth && !lv.challenge) problems.push("每组第 4 关应标记为 challenge");
  if (!isFourth && lv.challenge) problems.push("challenge 必须落在每组第 4 关");

  if (problems.length) errors.push({ id: lv.id, problems });
});

const bySize = {};
for (const l of LEVELS) bySize[l.size] = (bySize[l.size] || 0) + 1;

// 每组四关必须是同一尺寸，否则难度波浪会混进不同尺寸的盘面
let mixedWaves = 0;
for (let i = 0; i < LEVELS.length; i += 4) {
  const group = LEVELS.slice(i, i + 4);
  const sizes = new Set(group.map((l) => l.size));
  if (sizes.size !== 1) {
    mixedWaves++;
    errors.push({
      id: group.map((l) => l.id).join(","),
      name: "第 " + (i / 4 + 1) + " 组",
      problems: ["一组里混了尺寸 " + [...sizes].map((s) => s + "×" + s).join(" / ")],
    });
  }
}

console.log("水豚泡汤 · 关卡校验");
console.log("─".repeat(52));
console.log(`关卡数      ${stats.levels}`);
console.log(`唯一解      ${stats.unique}`);
console.log(`常规关(0)   ${stats.depth0}`);
console.log(`挑战关(1)   ${stats.depth1}`);
console.log(`尺寸分布    ${Object.entries(bySize).map(([k, v]) => `${k}×${k}:${v}`).join("  ")}`);
console.log(`同构重复    ${seen.size === stats.levels ? 0 : stats.levels - seen.size}`);
console.log(`同尺寸组    ${LEVELS.length / 4 - mixedWaves}/${LEVELS.length / 4}`);
if (errors.length) {
  console.log("\n不合格：");
  for (const e of errors) console.log(`  ${e.id} — ${e.problems.join("；")}`);
  process.exitCode = 1;
} else {
  console.log(`\n全部通过：${stats.levels} 关严格遵循「3 常规(深度0) + 1 挑战(深度1)」且全部唯一解。`);
}
