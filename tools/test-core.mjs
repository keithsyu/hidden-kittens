#!/usr/bin/env node
// core 纯逻辑自测：不启动浏览器，直接 node 跑
//   node tools/test-core.mjs
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const core = await import(pathToFileURL(path.join(root, "src/core/index.js")).href);

let failed = 0;
function ok(name, cond, extra = "") {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

console.log("core 自测");
console.log("─".repeat(48));

/* ---------- 体力 ---------- */
{
  const { regenStamina, msToNextStamina, MAX_STAMINA, addStamina } = core;
  const now = 1_800_000_000_000;
  ok("满体力不再累积", regenStamina(30, now - 10 * 60000, now).stamina === MAX_STAMINA);
  ok("离线 3 分钟 +3", regenStamina(5, now - 3 * 60000, now).stamina === 8);
  ok("余数留到下次", regenStamina(5, now - 3.5 * 60000, now).at === now - 0.5 * 60000);
  ok("未来时间戳重置", regenStamina(5, now + 60000, now).at === now);
  ok("下一点倒计时 ≤ 60s", msToNextStamina(5, now - 30000, now) === 30000);
  ok("加体力不超上限", addStamina(25, 15).stamina === 30);
}

/* ---------- 棋盘状态机 ---------- */
{
  const level = core.LEVELS[0];
  const b = new core.Board(level, { hearts: 3, timeLeft: 120 });
  const good = level.solution[0];
  const bad = [...Array(level.size * level.size).keys()].find(
    (i) => !level.solution.includes(i) && level.regions[i] === level.regions[good]
  );
  const right = b.place(good);
  ok("放对返回 right", right.kind === "right");
  const region = level.regions[good];
  const expectWater = level.regions.filter((g) => g === region).length - 1;
  ok("整块变温泉", b.water.size === expectWater, `${b.water.size} vs ${expectWater}`);
  ok("温泉格锁定", [...b.water].every((i) => b.isLocked(i)));

  const b2 = new core.Board(level, { hearts: 3, timeLeft: 120 });
  const wrong = b2.place(bad);
  ok("放错返回 wrong", wrong.kind === "wrong");
  ok("放错扣心", b2.hearts === 2);
  ok("放错打红叉", b2.isRed(bad) && b2.isLocked(bad));
  ok("红叉不能重复点", b2.place(bad).kind === "blocked");
  ok("清除不动红叉", (b2.clearMarks(), b2.isRed(bad)));
}

/* ---------- 倒计时 / 复活 ---------- */
{
  const b = new core.Board(core.LEVELS[0], { hearts: 1, timeLeft: 2 });
  ok("倒计时递减", b.tick() === 1 && b.tick() === 0 && b.tick() === 0);
  ok("续时累加", b.addTime(60) === 60);
  ok("复活回满", b.revive() === 3 && b.hearts === 3);
}

/* ---------- 存档 ---------- */
{
  const s = core.normalizeSave({ v: 3, cleared: { "001": 1 }, coins: 12, unlocked: { default: true } }, 1_800_000_000_000);
  ok("v3 会迁移成 v4", s.v === 4 && s.coins === 12 && !!s.cleared["001"]);
  ok("迁移后体力满", s.stamina === 30);

  const run = {
    id: "001",
    board: { cats: [1], reds: [], marks: [], drafts: [], towels: [], water: [], hearts: 2, timeLeft: 99, hypo: false },
  };
  const s2 = core.normalizeSave({ ...core.defaultSave(), run }, 1_800_000_000_000);
  ok("局内快照被接受", s2.run && s2.run.board.timeLeft === 99 && s2.run.board.hearts === 2);

  const s3 = core.normalizeSave({ ...core.defaultSave(), run: { id: "999", board: {} } }, 1_800_000_000_000);
  ok("非法关卡快照被丢弃", s3.run === null);

  const s4 = core.normalizeSave(
    {
      ...core.defaultSave(),
      cleared: { "001": 1, "100": 1 },
      unlocked: 99,
      coins: 500,
      owned: { default: true, duck: true },
      skin: "duck",
      run: { id: "002", board: { cats: [99], reds: [], marks: [], drafts: [], towels: [], water: [], hearts: 3, timeLeft: 100 } },
    },
    1_800_000_000_000
  );
  ok("旧存档升级 200 关保留进度并解锁 101 关", s4.unlocked === 100 && s4.coins === 500 && s4.skin === "duck");
  ok("重排后错位残局快照被安全清理", s4.run === null);
}

/* ---------- 计时与奖励 ---------- */
{
  const { timeLimitOf, clearRewardOf, LEVELS } = core;
  ok("5×5 / 6×6 倒计时 150s", timeLimitOf(5) === 150 && timeLimitOf(6) === 150);
  ok("7×7 ~ 9×9 倒计时 210s", timeLimitOf(7) === 210 && timeLimitOf(9) === 210);
  ok("10×10 及以上倒计时 270s", timeLimitOf(10) === 270 && timeLimitOf(11) === 270);
  ok("挑战关金币高于常规关", clearRewardOf(LEVELS[3]) > clearRewardOf(LEVELS[0]));
}

/* ---------- 200 关唯一解 ---------- */
{
  ok("总关卡数为 200", core.LEVELS.length === 200, `got ${core.LEVELS.length}`);
  const bad = core.LEVELS.filter((lv) => core.countSolutions(lv, 2) !== 1).map((l) => l.id);
  ok("200 关都是唯一解", bad.length === 0, bad.join(","));
  const mismatch = core.LEVELS.filter((lv) => !lv.solution.every((i) => Number.isInteger(i)));
  ok("解法数据完整", mismatch.length === 0);
}

console.log("─".repeat(48));
console.log(failed ? `${failed} 项失败` : "全部通过");
process.exit(failed ? 1 : 0);
