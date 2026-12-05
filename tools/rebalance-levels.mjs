#!/usr/bin/env node
/**
 * rebalance-levels.mjs — 《水豚泡汤》关卡生成与难度重排脚本
 * (Queens / Star Battle 1★ 类: 每行、每列、每颜色区块各 1 只动物, 任意两只不相邻含斜角)
 *
 * 用法:
 *   node tools/rebalance-levels.mjs [--out=src/core/levels.js] [--seed=12345]
 *
 * 输出: src/core/levels.js（与现有关卡模块同一格式，勿手改）:
 *   {id:"001", size, regions:number[]（行优先）, solution:number[]（格子下标）, chest?:true}
 *   每第 4 关 (id % 4 === 0) 带 chest:true。id 仍是 "001".."200"，旧存档按关卡 id 对得上。
 *
 * 尺寸梯度: 1~5=5×5, 6~20=6×6, 21~55=7×7, 56~120=8×8, 121~160=9×9, 161~200=10×10
 *
 * 难度保证 (每关生成时强制校验, 不满足即重摇):
 *   1. 回溯枚举验证「唯一解」;
 *   2. 内置逻辑求解器 (唯一候选 / 包含消除 / 子集计数 / 邻域挤压) 验证「纯逻辑可解, 无需盲猜」;
 *   3. 常规关: 无 1 格区块, 2~3 格小区块最多 2 个;
 *   4. 宝箱关 (isChest): 严禁 1~2 格小区块 (所有区块 ≥3 格),
 *      且 ≥60% 区块为跨行跨列的弯折形 (非直条、非实心矩形), 尺寸为中大块。
 *
 * 生成管线: 随机解 → 蛇形互锁区域生长 (多次择优, 取备选解最少的) →
 *           备选解修复循环 (击杀移动 / 走廊移动 / 随机逃逸) → 逻辑求解器验收。
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/* ---------------- CLI 参数 ---------------- */
let outPath = resolve(__dirname, '..', 'src', 'core', 'levels.js');
let seed = (Math.random() * 2 ** 31) >>> 0;
for (const a of process.argv.slice(2)) {
  if (a.startsWith('--out=')) outPath = resolve(process.cwd(), a.slice(6));
  else if (a.startsWith('--seed=')) seed = Number(a.slice(7)) >>> 0;
  else if (!a.startsWith('--')) outPath = resolve(process.cwd(), a);
}

const TOTAL = 200;

/* ---------------- 随机数 ---------------- */
function mulberry32(s) {
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(seed);
const randInt = (n) => (rand() * n) | 0;
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ---------------- 尺寸梯度 ---------------- */
function sizeFor(id) {
  if (id <= 5) return 5;
  if (id <= 20) return 6;
  if (id <= 55) return 7;
  if (id <= 120) return 8;
  if (id <= 160) return 9;
  return 10;
}

/* ---------------- 1. 随机合法解 ---------------- */
/** 逐行回溯: 每行 1 只, 列不重复, 与上一行不相邻 (含斜角) */
function randomSolution(n) {
  const sol = new Array(n).fill(-1);
  const used = new Array(n).fill(false);
  function bt(r) {
    if (r === n) return true;
    for (const c of shuffle([...Array(n).keys()])) {
      if (used[c]) continue;
      if (r > 0 && Math.abs(sol[r - 1] - c) <= 1) continue;
      sol[r] = c; used[c] = true;
      if (bt(r + 1)) return true;
      used[c] = false; sol[r] = -1;
    }
    return false;
  }
  return bt(0) ? sol : null;
}

/* ---------------- 2. 解枚举器 (区域唯一性/备选解分析用) ---------------- */
/** 枚举至多 cap 个解; 每个解是 length-n 的数组, sol[r]=c 表示第 r 行的动物在第 c 列 (位掩码加速) */
function enumSolutions(n, grid, cap) {
  const out = [];
  const cur = new Array(n);
  const FULL = (1 << n) - 1;
  let colMask = 0, regMask = 0;
  function bt(r, adjMask) {
    if (out.length >= cap) return;
    if (r === n) { out.push([...cur]); return; }
    let avail = FULL & ~colMask & ~adjMask;
    while (avail) {
      const bit = avail & -avail;
      avail ^= bit;
      const c = 31 - Math.clz32(bit);
      const g = grid[r][c];
      if (regMask & (1 << g)) continue;
      cur[r] = c;
      colMask |= bit; regMask |= (1 << g);
      bt(r + 1, ((bit << 1) | bit | (bit >> 1)) & FULL);
      colMask ^= bit; regMask ^= (1 << g);
      if (out.length >= cap) return;
    }
  }
  bt(0, 0);
  return out;
}

/* ---------------- 3. 蛇形互锁区域生长 ---------------- */
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * 以解的 n 个格子为种子, 蛇形游走生长 n 个连通区域
 * (偏好从各区域最新格子继续延伸, 形成细长互锁、跨行弯折的色块)。
 * 阶段1: 轮流把不足 minSize 的区域补到 minSize;
 * 阶段2: 剩余空格随机并入相邻区域 (不超过 maxSize)。
 */
function growRegions(n, sol, minSize, maxSize) {
  const grid = Array.from({ length: n }, () => new Array(n).fill(-1));
  const cells = sol.map((c, r) => [[r, c]]);
  sol.forEach((c, r) => { grid[r][c] = r; });
  let remaining = n * n - n;

  const frontierOf = (g) => {
    const seen = new Set(), out = [];
    for (const [r, c] of cells[g]) for (const [dr, dc] of DIRS4) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= n || nc < 0 || nc >= n || grid[nr][nc] !== -1) continue;
      const k = nr * n + nc;
      if (!seen.has(k)) { seen.add(k); out.push([nr, nc]); }
    }
    return out;
  };

  // 阶段1: 补足最小尺寸
  for (let guard = 0; guard < n * n * 6; guard++) {
    const needy = [];
    for (let g = 0; g < n; g++) if (cells[g].length < minSize) needy.push(g);
    if (!needy.length) break;
    let grew = false;
    for (const g of shuffle(needy)) {
      const fr = frontierOf(g);
      if (!fr.length) continue;
      const [r, c] = fr[randInt(fr.length)];
      grid[r][c] = g; cells[g].push([r, c]); remaining--; grew = true;
      break;
    }
    if (!grew) return null; // 有区域被围死, 无法达标
  }
  for (let g = 0; g < n; g++) if (cells[g].length < minSize) return null;

  // 阶段2: 蛇形填满
  for (let guard = 0; remaining > 0; guard++) {
    if (guard > n * n * 6) return null;
    const empties = new Map(); // key -> [r, c, Set<g>]
    for (let g = 0; g < n; g++) {
      if (cells[g].length >= maxSize) continue;
      for (const [r, c] of frontierOf(g)) {
        const k = r * n + c;
        if (!empties.has(k)) empties.set(k, [r, c, new Set()]);
        empties.get(k)[2].add(g);
      }
    }
    if (!empties.size) return null;
    const list = [...empties.values()];
    const [r, c, gs] = list[randInt(list.length)];
    // 蛇形偏好: 该格子紧邻某区域 tip (最新格) 时优先延续该区域
    const scored = shuffle([...gs]).map((g) => {
      const tip = cells[g][cells[g].length - 1];
      return { g, near: Math.abs(r - tip[0]) + Math.abs(c - tip[1]) === 1 };
    });
    scored.sort((a, b) => (b.near ? 1 : 0) - (a.near ? 1 : 0));
    const g = scored[0].g;
    grid[r][c] = g; cells[g].push([r, c]); remaining--;
  }
  return grid;
}

/* ---------------- 4. 区域形状校验 ---------------- */
function regionStats(n, grid) {
  const stats = Array.from({ length: n }, () => null);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const g = grid[r][c];
    if (!stats[g]) stats[g] = { cells: 0, minR: r, maxR: r, minC: c, maxC: c };
    const s = stats[g];
    s.cells++;
    s.minR = Math.min(s.minR, r); s.maxR = Math.max(s.maxR, r);
    s.minC = Math.min(s.minC, c); s.maxC = Math.max(s.maxC, c);
  }
  return stats;
}

/** 常规关: 2~3 格的小区块最多 2 个 (生长时已保证无 1 格区块) */
function regularOk(stats) {
  return stats.filter((s) => s.cells <= 3).length <= 2;
}

/** 宝箱关: 全部 ≥3 格, 且 ≥60% 为跨行跨列弯折形 (非直条、非实心矩形) */
function chestOk(n, stats) {
  let bent = 0;
  for (const s of stats) {
    if (s.cells < 3) return false;
    const rs = s.maxR - s.minR + 1, cs = s.maxC - s.minC + 1;
    if (rs >= 2 && cs >= 2 && s.cells < rs * cs) bent++;
  }
  return bent >= Math.ceil(n * 0.6);
}

/* ---------------- 5. 唯一解修复 ---------------- */
function connected(n, grid, g) {
  let first = null, total = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    if (grid[r][c] === g) { total++; if (!first) first = [r, c]; }
  if (total <= 1) return true;
  const seen = new Set([first[0] * n + first[1]]);
  const q = [first];
  while (q.length) {
    const [r, c] = q.pop();
    for (const [dr, dc] of DIRS4) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const k = nr * n + nc;
      if (grid[nr][nc] === g && !seen.has(k)) { seen.add(k); q.push([nr, nc]); }
    }
  }
  return seen.size === total;
}

/**
 * 备选解修复循环: 枚举当前备选解, 用边界格改色把它们逐一杀掉, 直到唯一解。
 *  - 击杀移动: 备选解 S 的格子 x 改色到 S 已占用的相邻区域 → S 同区两星, 被废;
 *  - 走廊移动: x 与目标区域不相邻时, 先把中间格 w 并入目标区域, 再并入 x;
 *  - 随机逃逸: 无击杀机会时随机改色一个边界格, 跳出局部最优。
 * 所有改色保持区域连通且不小于 minSize。收敛后返回唯一解, 失败返回 null。
 */
function repairToUnique(n, grid, minSize, maxIter) {
  const sizes = new Array(n).fill(0);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) sizes[grid[r][c]]++;

  const tryMove = (r, c, g, h) => {
    if (sizes[g] - 1 < minSize) return false;
    grid[r][c] = h; sizes[g]--; sizes[h]++;
    if (connected(n, grid, g) && connected(n, grid, h)) return true;
    grid[r][c] = g; sizes[g]++; sizes[h]--;
    return false;
  };

  for (let it = 0; it < maxIter; it++) {
    const sols = enumSolutions(n, grid, 3);
    if (sols.length === 1) return sols[0];
    // 每个备选解占用的区域集合
    const solRegs = sols.map((s) => {
      const set = new Set();
      s.forEach((c, r) => set.add(grid[r][c]));
      return set;
    });

    // 1) 单步击杀
    const kills = [];
    sols.forEach((s, si) => {
      for (let r = 0; r < n; r++) {
        const c = s[r], g = grid[r][c];
        for (const [dr, dc] of DIRS4) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
          const h = grid[nr][nc];
          if (h !== g && solRegs[si].has(h)) kills.push([r, c, g, h]);
        }
      }
    });
    let moved = false;
    for (const [r, c, g, h] of shuffle(kills)) if (tryMove(r, c, g, h)) { moved = true; break; }

    // 2) 走廊移动
    if (!moved) {
      const corr = [];
      sols.forEach((s, si) => {
        for (let r = 0; r < n; r++) {
          const c = s[r], g = grid[r][c];
          for (const [dr, dc] of DIRS4) {
            const wr = r + dr, wc = c + dc;
            if (wr < 0 || wr >= n || wc < 0 || wc >= n) continue;
            const j = grid[wr][wc];
            if (j === g) continue;
            for (const [er, ec] of DIRS4) {
              const hr = wr + er, hc = wc + ec;
              if (hr < 0 || hr >= n || hc < 0 || hc >= n) continue;
              const h = grid[hr][hc];
              if (h !== g && h !== j && solRegs[si].has(h)) corr.push([r, c, g, wr, wc, j, h]);
            }
          }
        }
      });
      for (const [r, c, g, wr, wc, j, h] of shuffle(corr)) {
        if (!tryMove(wr, wc, j, h)) continue;
        if (tryMove(r, c, g, h)) { moved = true; break; }
        tryMove(wr, wc, h, j); // 回滚中间格
      }
    }

    // 3) 随机逃逸
    if (!moved) {
      const all = [];
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const g = grid[r][c];
        for (const [dr, dc] of DIRS4) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
          const h = grid[nr][nc];
          if (h !== g) all.push([r, c, g, h]);
        }
      }
      shuffle(all);
      for (const [r, c, g, h] of all) if (tryMove(r, c, g, h)) { moved = true; break; }
      if (!moved) return null;
    }
  }
  const sols = enumSolutions(n, grid, 2);
  return sols.length === 1 ? sols[0] : null;
}

/* ---------------- 6. 逻辑求解器 (纯推理, 不猜测) ---------------- */
/**
 * 规则1 唯一候选: 某行/列/区域只剩 1 格可放 → 放置;
 * 规则2 包含消除: 区域全在某行(列) → 该行(列)区外格排除; 行(列)全在某区域 → 区外格排除;
 * 规则3 子集计数: k 行(列)候选恰好落在 k 个区域/列(行)内 → 这些区域/列(行)的星必在这 k 行(列);
 *        对偶地, k 个区域候选恰好落在 k 行(列) → 这些行(列)的星必在这些区域 (k=2,3);
 * 规则4 邻域挤压: 某行/列/区域的候选格全部与格外某格 x 相邻 (Chebyshev ≤1),
 *        则无论星落在哪, x 都不能放 → 排除 x。
 * 返回 'solved' | 'stuck' | 'contradiction'
 */
function logicSolve(n, grid) {
  const cand = Array.from({ length: n }, () => new Array(n).fill(true));
  const star = Array.from({ length: n }, () => new Array(n).fill(false));
  let stars = 0;

  function place(r, c) {
    star[r][c] = true; stars++;
    for (let i = 0; i < n; i++) { cand[r][i] = false; cand[i][c] = false; }
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < n && cc >= 0 && cc < n) cand[rr][cc] = false;
    }
    const g = grid[r][c];
    for (let rr = 0; rr < n; rr++) for (let cc = 0; cc < n; cc++)
      if (grid[rr][cc] === g) cand[rr][cc] = false;
    cand[r][c] = true;
  }
  const elim = (r, c) => {
    if (cand[r][c] && !star[r][c]) { cand[r][c] = false; return true; }
    return false;
  };

  function* combos(m, k) {
    const idx = Array.from({ length: k }, (_, i) => i);
    while (true) {
      yield idx;
      let i = k - 1;
      while (i >= 0 && idx[i] === m - k + i) i--;
      if (i < 0) return;
      idx[i]++;
      for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
  }

  for (let pass = 0; pass < 10000; pass++) {
    const rows = [], cols = [], regs = [];
    for (let i = 0; i < n; i++) {
      const rl = [], cl = [], gl = [];
      for (let j = 0; j < n; j++) {
        if (cand[i][j]) rl.push([i, j]);
        if (cand[j][i]) cl.push([j, i]);
      }
      rows.push(rl); cols.push(cl);
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
        if (grid[r][c] === i && cand[r][c]) gl.push([r, c]);
      regs.push(gl);
    }
    for (const u of [...rows, ...cols, ...regs]) if (u.length === 0) return 'contradiction';

    let changed = false;

    // 规则1
    for (const u of [...rows, ...cols, ...regs])
      if (u.length === 1 && !star[u[0][0]][u[0][1]]) { place(u[0][0], u[0][1]); changed = true; }
    if (changed) continue;

    // 规则2: 区域 ⊆ 单行/单列
    for (let g = 0; g < n; g++) {
      const u = regs[g];
      if (new Set(u.map(([r]) => r)).size === 1) {
        const r = u[0][0];
        for (let c = 0; c < n; c++) if (grid[r][c] !== g) changed = elim(r, c) || changed;
      }
      if (new Set(u.map(([, c]) => c)).size === 1) {
        const c = u[0][1];
        for (let r = 0; r < n; r++) if (grid[r][c] !== g) changed = elim(r, c) || changed;
      }
    }
    // 规则2: 行/列 ⊆ 单区域
    for (let r = 0; r < n; r++) {
      if (new Set(rows[r].map(([, c]) => grid[r][c])).size === 1) {
        const g = grid[r][rows[r][0][1]];
        for (const [rr, cc] of regs[g]) if (rr !== r) changed = elim(rr, cc) || changed;
      }
    }
    for (let c = 0; c < n; c++) {
      if (new Set(cols[c].map(([r]) => grid[r][c])).size === 1) {
        const g = grid[cols[c][0][0]][c];
        for (const [rr, cc] of regs[g]) if (cc !== c) changed = elim(rr, cc) || changed;
      }
    }
    if (changed) continue;

    // 规则3: 子集计数 k=2,3
    for (const k of [2, 3]) {
      if (n < k) break;
      // k 行 ⊆ k 区域
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const r of combo) for (const [, c] of rows[r]) u.add(grid[r][c]);
        if (u.size === k)
          for (const g of u) for (const [rr, cc] of regs[g])
            if (!combo.includes(rr)) changed = elim(rr, cc) || changed;
      }
      // k 列 ⊆ k 区域
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const c of combo) for (const [r] of cols[c]) u.add(grid[r][c]);
        if (u.size === k)
          for (const g of u) for (const [rr, cc] of regs[g])
            if (!combo.includes(cc)) changed = elim(rr, cc) || changed;
      }
      // k 行 ⊆ k 列
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const r of combo) for (const [, c] of rows[r]) u.add(c);
        if (u.size === k)
          for (const c of u) for (let rr = 0; rr < n; rr++)
            if (!combo.includes(rr)) changed = elim(rr, c) || changed;
      }
      // k 列 ⊆ k 行
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const c of combo) for (const [r] of cols[c]) u.add(r);
        if (u.size === k)
          for (const r of u) for (let cc = 0; cc < n; cc++)
            if (!combo.includes(cc)) changed = elim(r, cc) || changed;
      }
      // k 区域 ⊆ k 行
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const g of combo) for (const [r] of regs[g]) u.add(r);
        if (u.size === k) {
          const gs = new Set(combo);
          for (const r of u) for (let c = 0; c < n; c++)
            if (!gs.has(grid[r][c])) changed = elim(r, c) || changed;
        }
      }
      // k 区域 ⊆ k 列
      for (const combo of combos(n, k)) {
        const u = new Set();
        for (const g of combo) for (const [, c] of regs[g]) u.add(c);
        if (u.size === k) {
          const gs = new Set(combo);
          for (const c of u) for (let r = 0; r < n; r++)
            if (!gs.has(grid[r][c])) changed = elim(r, c) || changed;
        }
      }
      if (changed) break;
    }
    if (changed) continue;

    // 规则4: 邻域挤压 (候选少的单元才可能有覆盖全部候选的邻格)
    for (const u of [...rows, ...cols, ...regs]) {
      if (u.length < 2 || u.length > 5) continue;
      let minR = n, maxR = -1, minC = n, maxC = -1;
      for (const [r, c] of u) {
        if (r < minR) minR = r; if (r > maxR) maxR = r;
        if (c < minC) minC = c; if (c > maxC) maxC = c;
      }
      for (let rr = Math.max(0, minR - 1); rr <= Math.min(n - 1, maxR + 1); rr++)
        for (let cc = Math.max(0, minC - 1); cc <= Math.min(n - 1, maxC + 1); cc++) {
          if (!cand[rr][cc] || star[rr][cc]) continue;
          if (u.some(([r, c]) => r === rr && c === cc)) continue; // x 本身是候选, 不能排除
          if (u.every(([r, c]) => Math.max(Math.abs(r - rr), Math.abs(c - cc)) <= 1))
            changed = elim(rr, cc) || changed;
        }
    }
    if (!changed) break;
  }
  return stars === n ? 'solved' : 'stuck';
}

/* ---------------- 7. 单关生成 ---------------- */
function generateLevel(id) {
  const size = sizeFor(id);
  const isChest = id % 4 === 0;
  const minSize = isChest ? 3 : 2;          // 宝箱关严禁 1~2 格; 常规关无 1 格
  const maxSize = isChest ? size + 3 : size + 4;
  const K = size >= 9 ? 6 : 3;              // 生长择优次数
  const maxIter = size >= 9 ? 260 : 150;    // 修复迭代上限
  const maxAttempts = size >= 9 ? 300 : 600;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // 多次生长, 择优 (先过形状, 再取备选解最少的)
    let best = null, bestCnt = Infinity, bestSol = null;
    for (let k = 0; k < K; k++) {
      const sol = randomSolution(size);
      if (!sol) continue;
      const grid = growRegions(size, sol, minSize, maxSize);
      if (!grid) continue;
      const stats = regionStats(size, grid);
      if (isChest ? !chestOk(size, stats) : !regularOk(stats)) continue;
      const cnt = enumSolutions(size, grid, 30).length;
      if (cnt < bestCnt) { bestCnt = cnt; best = grid; bestSol = sol; }
      if (cnt === 1) break;
    }
    if (!best) continue;

    // 唯一解: 已唯一或修复至唯一
    let solution;
    if (bestCnt === 1) {
      solution = enumSolutions(size, best, 2)[0];
    } else {
      solution = repairToUnique(size, best, minSize, maxIter);
      if (!solution) continue;
      // 修复可能改变形状, 重新校验
      const stats = regionStats(size, best);
      if (isChest ? !chestOk(size, stats) : !regularOk(stats)) continue;
    }

    // 必须纯逻辑可解
    if (logicSolve(size, best) !== 'solved') continue;

    return { id, size, isChest, grid: best, solution, attempt };
  }
  throw new Error(`第 ${id} 关生成失败: 超过最大尝试次数, 请换个 --seed 重试`);
}

/* ---------------- 8. 输出（仓库现用的扁平行优先格式） ---------------- */
function levelToJs(L) {
  const id = String(L.id).padStart(3, '0');
  const regions = L.grid.flat();
  const solution = L.solution.map((c, r) => r * L.size + c);
  const chest = L.isChest ? ',chest:true' : '';
  return `  {id:"${id}",size:${L.size}${chest},regions:[${regions.join(',')}],solution:[${solution.join(',')}]}`;
}

/* ---------------- 主流程 ---------------- */
console.log(`《水豚泡汤》关卡生成  seed=${seed}  共 ${TOTAL} 关`);
const t0 = Date.now();
const levels = [];
for (let id = 1; id <= TOTAL; id++) {
  const t = Date.now();
  const L = generateLevel(id);
  levels.push(L);
  const tag = L.isChest ? '宝箱关' : '常规关';
  console.log(
    `[${String(id).padStart(3)}/${TOTAL}] ${L.size}x${L.size} ${tag}` +
    `  尝试 ${String(L.attempt).padStart(4)} 次  ${(Date.now() - t).toString().padStart(6)}ms`
  );
}
const body = levels.map(levelToJs).join(',\n');
const js = `// 水豚泡汤 · 200 关（tools/rebalance-levels.mjs 生成，seed=${seed}，勿手改）。
// 尺寸：1–5 为 5×5，6–20 为 6×6，21–55 为 7×7，56–120 为 8×8，121–160 为 9×9，161–200 为 10×10。
// 每 4 关的第 4 关（id 末位能被 4 整除）是温泉宝箱关（chest:true）：区块更大、更弯，通关基础金币翻倍。
// regions: 每格的色块编号（行优先）；solution: 动物所在格子的下标。id 保持 "001".."200"，旧存档按关卡 id 继续有效。
export const LEVELS = [
${body}
];
export const WAVES = 50;
`;
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, js);
const chests = levels.filter((l) => l.isChest).length;
console.log(`\n完成: ${levels.length} 关 (含宝箱关 ${chests} 个), 总耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`已写入: ${outPath}`);
