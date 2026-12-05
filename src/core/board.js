// 水豚泡汤 · 棋盘状态机（纯 JS，无 DOM / 无存储）
// 局内的所有落子、标记、爱心、倒计时都收敛在这里，小游戏里可以原样复用。
import { isSolved, regionCellsOf, solutionSet } from "./rules.js";
import { MAX_HEARTS } from "./economy.js";

/** 一次落子的结果类型 */
export const PLACE = {
  RIGHT: "right", // 放对了：该色块其余格子锁住（water 里记着这些格子）
  WRONG: "wrong", // 放错了：打红叉、扣 1 颗心
  BLOCKED: "blocked", // 这一格不能再点（红叉 / 温泉 / 已结束）
  UNDO: "undo", // 收回一只（正常情况下不会发生，温泉区已锁）
};

const toSet = (arr) => new Set(Array.isArray(arr) ? arr : []);

export class Board {
  constructor(level, { hearts = MAX_HEARTS, timeLeft = 0 } = {}) {
    this.level = level;
    this.cats = new Set();
    this.reds = new Set(); // 放错位置后的红叉，不可消除
    this.marks = new Set(); // 玩家自己划的叉
    this.drafts = new Set(); // 假设模式：虚线圆
    this.towels = new Set(); // 假设模式：毛巾
    this.water = new Set(); // 已解完色块中除动物外的格子；只用于锁定，不再改画法
    this.hearts = hearts;
    this.timeLeft = timeLeft;
    this.hypo = false;
    this.done = false;
    this.shield = 0; // 防滑护盾：>0 时下一次放错不扣心，红叉照打
  }

  static fromJSON(level, data) {
    const b = new Board(level, {
      hearts: Math.max(0, Math.min(MAX_HEARTS, Number(data && data.hearts))),
      timeLeft: Math.max(0, Number(data && data.timeLeft) || 0),
    });
    if (!data) return b;
    b.cats = toSet(data.cats);
    b.reds = toSet(data.reds);
    b.marks = toSet(data.marks);
    b.drafts = toSet(data.drafts);
    b.towels = toSet(data.towels);
    b.water = toSet(data.water);
    b.hypo = !!data.hypo;
    b.done = !!data.done;
    b.shield = Math.max(0, Math.floor(Number(data.shield) || 0));
    return b;
  }

  toJSON() {
    return {
      cats: [...this.cats],
      reds: [...this.reds],
      marks: [...this.marks],
      drafts: [...this.drafts],
      towels: [...this.towels],
      water: [...this.water],
      hearts: this.hearts,
      timeLeft: this.timeLeft,
      hypo: this.hypo,
      done: this.done,
      shield: this.shield,
    };
  }

  get n() {
    return this.level.size;
  }

  get catsCount() {
    return this.cats.size;
  }

  get solved() {
    return this.done;
  }

  isWater(i) {
    return this.water.has(i);
  }

  isRed(i) {
    return this.reds.has(i);
  }

  /** 红叉、已解色块里的锁定格、已经结算的盘面：都不再接受点击 */
  isLocked(i) {
    return this.done || this.reds.has(i) || this.water.has(i);
  }

  /** 正式落子：对 → 同色块其余格子锁进 water；错 → 红叉 + 扣心 */
  place(i) {
    if (this.done) return { kind: PLACE.BLOCKED };
    if (this.reds.has(i) || this.water.has(i)) return { kind: PLACE.BLOCKED };
    if (this.cats.has(i)) return { kind: PLACE.UNDO };

    this.marks.delete(i);
    this.drafts.delete(i);
    this.towels.delete(i);

    if (solutionSet(this.level).has(i)) {
      this.cats.add(i);
      for (const j of regionCellsOf(this.level, i)) {
        if (j === i) continue;
        this.water.add(j);
        this.marks.delete(j);
        this.drafts.delete(j);
        this.towels.delete(j);
      }
      const solved = isSolved(this.level, this.cats);
      if (solved) this.done = true;
      return { kind: PLACE.RIGHT, region: this.level.regions[i], solved };
    }

    this.reds.add(i);
    let absorbed = false;
    if (this.shield > 0) {
      this.shield -= 1;
      absorbed = true;
    } else {
      this.hearts = Math.max(0, this.hearts - 1);
    }
    return { kind: PLACE.WRONG, hearts: this.hearts, absorbed };
  }

  /** 装备一层防滑护盾。已经有的话不再叠。 */
  armShield() {
    if (this.shield > 0) return false;
    this.shield = 1;
    return true;
  }

  /** 正式模式：单击划 / 取消自己的叉 */
  toggleMark(i) {
    if (this.isLocked(i) || this.cats.has(i)) return null;
    this.drafts.delete(i);
    this.towels.delete(i);
    const on = this.marks.has(i);
    if (on) this.marks.delete(i);
    else this.marks.add(i);
    return on ? "off" : "on";
  }

  /** 假设模式：虚线圆 → 毛巾 → 清空 */
  cycleDraft(i) {
    if (this.isLocked(i) || this.cats.has(i)) return null;
    this.marks.delete(i);
    if (this.drafts.has(i)) {
      this.drafts.delete(i);
      this.towels.add(i);
      return "towel";
    }
    if (this.towels.has(i)) {
      this.towels.delete(i);
      return "clear";
    }
    this.drafts.add(i);
    return "dot";
  }

  /** 滑动：只加不减，滑过已标记的格子保持原样 */
  dragMark(i) {
    if (this.isLocked(i) || this.cats.has(i)) return false;
    if (this.hypo) {
      if (this.drafts.has(i)) return false;
      this.marks.delete(i);
      this.towels.delete(i);
      this.drafts.add(i);
      return true;
    }
    if (this.marks.has(i)) return false;
    this.drafts.delete(i);
    this.towels.delete(i);
    this.marks.add(i);
    return true;
  }

  /** 清除：只清自己的标记，红叉和温泉不动 */
  clearMarks() {
    const had = this.marks.size + this.drafts.size + this.towels.size;
    this.marks.clear();
    this.drafts.clear();
    this.towels.clear();
    return had;
  }

  /** 倒计时走 1 秒；返回剩余秒数 */
  tick(seconds = 1) {
    if (this.done) return this.timeLeft;
    this.timeLeft = Math.max(0, this.timeLeft - seconds);
    return this.timeLeft;
  }

  addTime(seconds) {
    this.timeLeft = Math.max(0, this.timeLeft + seconds);
    return this.timeLeft;
  }

  revive() {
    this.hearts = MAX_HEARTS;
    return this.hearts;
  }

  /** 把某个色块里除了动物之外的所有格子登记为已解（供外部/存档修复用） */
  floodRegion(i) {
    const g = this.level.regions[i];
    for (const j of regionCellsOf(this.level, i)) {
      if (j === i) continue;
      if (this.level.regions[j] !== g) continue;
      this.water.add(j);
    }
  }
}

/** 这一关是否已经被玩家清过的存档（用于解锁判断，纯计算） */
export function furthestUnlocked(levels, cleared) {
  let max = 0;
  levels.forEach((lv, idx) => {
    if (cleared && cleared[lv.id] && idx + 1 > max) max = idx + 1;
  });
  return Math.min(levels.length - 1, max);
}
