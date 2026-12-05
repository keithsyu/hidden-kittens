#!/usr/bin/env node
// core 纯逻辑自测：不启动浏览器，直接 node 跑
//   node tools/test-core.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const core = await import(pathToFileURL(path.join(root, "src/core/index.js")).href);
const audioMod = await import(pathToFileURL(path.join(root, "src/adapters/audio.js")).href);
const store = await import(pathToFileURL(path.join(root, "assets/store.js")).href);
const victoryClick = await import(pathToFileURL(path.join(root, "assets/victory-click.js")).href);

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

/* ---------- 切后台停音频 ---------- */
{
  const { planPageAudio, documentIsHidden, createAudio, createWebBackend, attachPageAudioGuards } = audioMod;

  const playing = { muted: false, wantBgm: true, bgmPlaying: true, held: false };
  const held = planPageAudio(playing, true);
  ok("正在播放时切后台会记住续播", held.held === true && held.suspend === true && held.resumeBgm === false);
  const still = planPageAudio({ ...playing, bgmPlaying: false, held: true }, true);
  ok("连续切后台不会忘掉续播", still.held === true);
  const back = planPageAudio({ muted: false, wantBgm: true, bgmPlaying: false, held: true }, false);
  ok("回到前台且未静音才续 BGM", back.resumeBgm === true && back.held === false);
  ok("静音时不记住 BGM", planPageAudio({ ...playing, muted: true }, true).held === false);
  ok("没在播回来不自动开", planPageAudio({ muted: false, wantBgm: true, bgmPlaying: false, held: false }, false).resumeBgm === false);
  ok(
    "挂起期间被静音则回来不续",
    planPageAudio({ muted: true, wantBgm: true, bgmPlaying: false, held: true }, false).resumeBgm === false
  );
  ok("pauseBgm 之后不续", planPageAudio({ muted: false, wantBgm: false, bgmPlaying: true, held: false }, true).held === false);
  ok("不可见：hidden 或 visibilityState", documentIsHidden({ hidden: true }) && documentIsHidden({ visibilityState: "hidden" }));
  ok("可见页不是 hidden", documentIsHidden({ hidden: false, visibilityState: "visible" }) === false);

  function mockBackend() {
    const calls = [];
    let playingNow = false;
    return {
      calls,
      unlock: async () => {
        calls.push("unlock");
        return true;
      },
      startBgm: async () => {
        calls.push("start");
        playingNow = true;
        return true;
      },
      stopBgm: () => {
        calls.push("stop");
        playingNow = false;
      },
      isBgmPlaying: () => playingNow,
      suspendForPage: () => {
        calls.push("suspend");
        playingNow = false;
      },
      resumeForPage: (bgm) => {
        calls.push(`resume:${bgm}`);
        playingNow = !!bgm;
      },
      kickAfterReturn: (bgm) => {
        calls.push(`kick:${bgm}`);
        if (bgm) playingNow = true;
      },
      sfx() {
        calls.push("sfx");
      },
      get playing() {
        return playingNow;
      },
    };
  }

  const live = mockBackend();
  const on = createAudio({ backend: live, storage: null, muted: false });
  await on.unlock();
  ok("未静音解锁会开 BGM", live.playing === true);
  on.toggleMute();
  ok("静音关掉 BGM", on.muted === true && live.playing === false);
  on.toggleMute();
  ok("取消静音会再开", on.muted === false && live.playing === true);
  on.onPageHidden();
  ok("播放中切走会 suspend", live.calls.includes("suspend") && live.playing === false && on.pageHidden === true);
  on.onPageHidden();
  on.onPageVisible();
  ok("切走再回来会续播", live.calls.includes("resume:true") && live.playing === true);
  on.onPageVisible();
  ok("没在后台时 visible 是空操作", live.calls.filter((c) => c === "resume:true").length === 1);

  const quiet = mockBackend();
  const muted = createAudio({ backend: quiet, storage: null, muted: true });
  await muted.unlock();
  ok("静音解锁不开 BGM", quiet.playing === false);
  muted.onPageHidden();
  muted.onPageVisible();
  ok("静音用户回来不自动开", quiet.calls.includes("resume:false") && quiet.playing === false);

  const idle = mockBackend();
  const never = createAudio({ backend: idle, storage: null, muted: false });
  never.onPageHidden();
  never.onPageVisible();
  ok("从没播过回来不自动开", idle.calls.includes("resume:false") && idle.playing === false);

  const paused = mockBackend();
  const heldOff = createAudio({ backend: paused, storage: null, muted: false });
  await heldOff.unlock();
  heldOff.pauseBgm();
  heldOff.onPageHidden();
  heldOff.onPageVisible();
  ok("pauseBgm 之后回来仍关闭", paused.playing === false && paused.calls.includes("resume:false"));

  const hiddenTap = mockBackend();
  const buried = createAudio({ backend: hiddenTap, storage: null, muted: false });
  await buried.unlock();
  const n = hiddenTap.calls.length;
  buried.onPageHidden();
  await buried.unlock();
  buried.playSfx("button");
  ok("后台里的点击和音效不会重新出声", hiddenTap.calls.length === n + 1 && hiddenTap.calls.at(-1) === "suspend");

  class FakeCtx {
    constructor() {
      this.state = "suspended";
      this.currentTime = 0;
      this.destination = {};
      this.master = null;
      FakeCtx.latest = this;
    }
    createGain() {
      this.master = { gain: { value: 1 }, connect() {} };
      return this.master;
    }
    resume() {
      this.state = "running";
      return Promise.resolve();
    }
    suspend() {
      this.state = "suspended";
      return Promise.resolve();
    }
  }
  class FakeAudio {
    constructor() {
      this.paused = true;
      this.ended = false;
      this.volume = 1;
      this.muted = false;
      this.loop = false;
      this.src = "";
      FakeAudio.latest = this;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    addEventListener() {}
  }

  const fakeNav = {
    audioSession: { type: "auto" },
    mediaSession: { playbackState: "playing" },
  };
  {
    const backend = createWebBackend({
      bgmUrl: "bgm.mp3",
      AudioImpl: FakeAudio,
      audioContextImpl: FakeCtx,
      nav: fakeNav,
    });
    await backend.unlock();
    ok("解锁后 AudioContext 在跑且还没开 BGM", FakeCtx.latest.state === "running" && backend.isBgmPlaying() === false);
    await backend.startBgm();
    const node = FakeAudio.latest;
    ok("BGM 元素在播", backend.isBgmPlaying() && node.paused === false && node.volume === 0.4);
    backend.suspendForPage();
    ok(
      "切后台立刻暂停并静音元素",
      node.paused === true && node.muted === true && node.volume === 0 && backend.isBgmPlaying() === false
    );
    ok(
      "切后台 suspend 上下文并清掉媒体会话",
      FakeCtx.latest.state === "suspended" && fakeNav.mediaSession.playbackState === "none"
    );
    ok("切后台音频会话改为 ambient", fakeNav.audioSession.type === "ambient");
    await backend.resumeForPage(true);
    ok("回来后续播并还原音量", node.paused === false && node.muted === false && node.volume === 0.4);
    ok("回来还原 audioSession", fakeNav.audioSession.type === "auto");
    backend.suspendForPage();
    await backend.resumeForPage(false);
    ok("不该续播时元素保持暂停", node.paused === true);
    await backend.kickAfterReturn(false);
    ok("回来重试也不会强行开音乐", node.paused === true);
    const kicked = await backend.kickAfterReturn(true);
    ok("明确要求时重试可以再开", kicked === true && node.paused === false);

    let release = null;
    class SlowAudio extends FakeAudio {
      constructor() {
        super();
        SlowAudio.latest = this;
      }
      play() {
        return new Promise((resolve) => {
          release = () => {
            this.paused = false;
            resolve();
          };
        });
      }
    }
    const slow = createWebBackend({ bgmUrl: "bgm.mp3", AudioImpl: SlowAudio, audioContextImpl: FakeCtx });
    const pending = slow.startBgm();
    ok("play 未落定也算正在播", slow.isBgmPlaying() === true);
    slow.suspendForPage();
    release();
    const started = await pending;
    ok("切后台会取消还没落定的 play", started === false && SlowAudio.latest.paused === true);

    const sfxOnly = createWebBackend({ bgmUrl: "bgm.mp3", AudioImpl: FakeAudio, audioContextImpl: FakeCtx });
    await sfxOnly.unlock();
    sfxOnly.suspendForPage();
    await sfxOnly.resumeForPage(false);
    ok("只开过音效上下文时回来不创建 BGM", sfxOnly.isBgmPlaying() === false);
  }

  class RecordingCtx extends FakeCtx {
    constructor() {
      super();
      RecordingCtx.latest = this;
    }
  }
  const recorded = createWebBackend({
    bgmUrl: "bgm.mp3",
    AudioImpl: FakeAudio,
    audioContextImpl: RecordingCtx,
  });
  await recorded.unlock();
  ok("上下文音量初始为 0.9", RecordingCtx.latest.master.gain.value === 0.9 && RecordingCtx.latest.state === "running");
  await recorded.startBgm();
  recorded.suspendForPage();
  ok("切后台主音量为 0 且上下文 suspended", RecordingCtx.latest.master.gain.value === 0 && RecordingCtx.latest.state === "suspended");
  await recorded.resumeForPage(true);
  ok("回来主音量还原且上下文 running", RecordingCtx.latest.master.gain.value === 0.9 && RecordingCtx.latest.state === "running");

  const log = [];
  const api = {
    onPageHidden: () => log.push("hide"),
    onPageVisible: () => log.push("show"),
  };
  const doc = new EventTarget();
  const win = new EventTarget();
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.webkitHidden = false;
  const detach = attachPageAudioGuards(api, { document: doc, window: win });
  doc.hidden = true;
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  ok("visibility hidden 会停播", log.at(-1) === "hide");
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  ok("visibility visible 会恢复", log.at(-1) === "show");
  win.dispatchEvent(new Event("pagehide"));
  ok("pagehide 会停播", log.at(-1) === "hide");
  doc.hidden = true;
  doc.visibilityState = "hidden";
  win.dispatchEvent(new Event("pageshow"));
  ok("文档仍 hidden 时 pageshow 不续播", log.at(-1) === "hide");
  doc.dispatchEvent(new Event("freeze"));
  ok("freeze 会停播", log.at(-1) === "hide");
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("resume"));
  ok("回到可见才会 resume", log.at(-1) === "show");
  doc.webkitHidden = true;
  doc.dispatchEvent(new Event("webkitvisibilitychange"));
  ok("webkit 前缀的 hidden 也会停播", log.at(-1) === "hide");
  detach();
  const nLog = log.length;
  doc.hidden = false;
  doc.webkitHidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  ok("卸掉监听后不再响应", log.length === nLog);
}

/* ---------- 通关弹窗不吃落子补发的 click ---------- */
{
  const { createVictoryClickGuard, bindVictoryClickGuard } = victoryClick;

  const stray = createVictoryClickGuard();
  ok("落子后补发的 click 被丢掉", stray.shouldBlock({ detail: 1 }) === true);
  ok("双击落子的第二下（detail 2）也丢掉", stray.shouldBlock({ detail: 2 }) === true);
  stray.pointerdown({ button: 0 });
  ok("只按下、还没松手时的 click 仍丢掉", stray.shouldBlock({ detail: 1 }) === true);
  stray.pointerup({ button: -1 });
  ok("松手后的 click 放行（button -1 也算松手）", stray.shouldBlock({ detail: 1 }) === false);

  const keys = createVictoryClickGuard();
  ok("键盘激活（detail 0）不用指针也放行", keys.shouldBlock({ detail: 0 }) === false);

  const right = createVictoryClickGuard();
  right.pointerdown({ button: 2 });
  right.pointerup({ button: 2 });
  ok("右键不会把守卫打开", right.shouldBlock({ detail: 1 }) === true);

  const cancelled = createVictoryClickGuard();
  cancelled.pointerdown({ button: 0 });
  cancelled.pointercancel();
  ok("手势取消后补发的 click 仍丢掉", cancelled.shouldBlock({ detail: 1 }) === true);
  cancelled.pointerdown({ button: 0 });
  cancelled.pointerup({ button: 0 });
  ok("取消之后重新点一次可以放行", cancelled.shouldBlock({ detail: 1 }) === false);

  // 捕获阶段必须赶在按钮的冒泡监听之前。用一棵最小的事件树，不启动浏览器。
  function node(parent) {
    const listeners = [];
    const el = {
      parent,
      addEventListener(type, fn, capture) {
        listeners.push({
          type,
          fn,
          capture: capture === true || !!(capture && capture.capture),
        });
      },
      dispatch(type, event) {
        const path = [];
        for (let n = el; n; n = n.parent) path.push(n);
        path.reverse();
        const fire = (list, capture) => {
          for (const n of list) {
            if (event.propagationStopped) return;
            for (const l of n.listeners) {
              if (l.type !== type || l.capture !== capture) continue;
              l.fn(event);
              if (event.propagationStopped) return;
            }
          }
        };
        fire(path, true);
        fire([...path].reverse(), false);
      },
      listeners,
    };
    return el;
  }
  function click(detail) {
    return {
      detail,
      button: 0,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.propagationStopped = true;
      },
    };
  }

  const overlay = node(null);
  const next = node(overlay);
  let advances = 0;
  bindVictoryClickGuard(overlay);
  next.addEventListener("click", () => {
    advances += 1;
  });

  const ghost = click(1);
  next.dispatch("click", ghost);
  ok("补发的 click 到不了下一关", advances === 0 && ghost.defaultPrevented && ghost.propagationStopped);

  const duringPress = click(1);
  next.dispatch("pointerdown", click(0));
  next.dispatch("click", duringPress);
  ok("按下过程中插进来的 click 仍然到不了按钮", advances === 0 && duringPress.propagationStopped);

  next.dispatch("pointerup", { button: 0, detail: 0, preventDefault() {}, stopPropagation() {} });
  const real = click(1);
  next.dispatch("click", real);
  ok("弹窗上再完整点一次才会进下一关", advances === 1 && real.propagationStopped !== true);
}

/* ---------- 首屏 / 衣柜图标预热 ---------- */
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const block = html.match(/<script id="art-warm">([\s\S]*?)<\/script>/);
  ok("index.html 有图标预热脚本", !!block);
  const src = block ? block[1] : "";
  ok("牛奶和衣柜按钮在解析 HTML 时就 preload", html.includes('rel="preload"') && html.includes("icon-milk.png") && html.includes("btn-skin-shop.png"));
  for (const sk of store.SKINS) {
    ok(`预热棋子 ${sk.id}`, src.includes(sk.file));
    ok(`预热序列帧 ${sk.id}`, src.includes(`"${sk.id}"`) && src.includes(sk.sheet));
    ok(`不预热通关图 ${sk.id}`, !src.includes(sk.win));
    ok(`不预热复活图 ${sk.id}`, !src.includes(sk.revive));
    ok(`不预热首页静图 ${sk.id}`, !src.includes(`"${sk.home}"`) && !src.includes(`'${sk.home}'`));
  }
  ok("预热爱心和棋盘背景", src.includes("heart-full.png") && src.includes("heart-empty.png") && src.includes("game-bg-onsen.png"));
  ok("衣柜图用 prefetch，不跟首屏抢", src.includes('"prefetch"') || src.includes("'prefetch'"));
}

/* ---------- 200 关重排 / 宝箱 / 提示 / 道具 / 旧存档 ---------- */
{
  const {
    LEVELS,
    SAVE_KEY,
    HINT_STOCK_START,
    HINT_COIN_COST,
    LENS_COST,
    SHIELD_COST,
    CLEAR_REWARD_BY_SIZE,
    clearRewardOf,
    hasLevelFreeHint,
    hintSource,
    victoryAdDoubleOffered,
    adDoubleBonus,
    defaultSave,
    normalizeSave,
    Board,
  } = core;

  const expectSize = (n) => (n <= 5 ? 5 : n <= 20 ? 6 : n <= 55 ? 7 : n <= 120 ? 8 : n <= 160 ? 9 : 10);
  const bad = [];
  LEVELS.forEach((lv, i) => {
    const n = i + 1;
    const id = String(n).padStart(3, "0");
    if (lv.id !== id || lv.size !== expectSize(n)) bad.push(id);
    if (lv.regions.length !== lv.size * lv.size || lv.solution.length !== lv.size) bad.push(id + ":len");
    if (!!lv.chest !== (n % 4 === 0)) bad.push(id + ":chest");
    const rows = new Set(lv.solution.map((c) => Math.floor(c / lv.size)));
    if (rows.size !== lv.size || lv.solution.some((c) => c < 0 || c >= lv.size * lv.size)) bad.push(id + ":sol");
  });
  ok("200 关 id / 尺寸梯度 / 宝箱关", LEVELS.length === 200 && bad.length === 0, bad.slice(0, 6).join(","));

  const chest = LEVELS[3];
  const plain = LEVELS[0];
  ok("宝箱关基础金币翻倍", chest.chest === true && clearRewardOf(chest) === CLEAR_REWARD_BY_SIZE[chest.size] * 2);
  ok("常规关不翻倍", !plain.chest && clearRewardOf(plain) === CLEAR_REWARD_BY_SIZE[plain.size]);
  ok("看广告再领一份同等金币", adDoubleBonus(clearRewardOf(chest)) === clearRewardOf(chest));
  ok("普通网页不给结算双倍按钮", victoryAdDoubleOffered(false) === false && victoryAdDoubleOffered(true) === true);

  ok("新档提示库存是 2", defaultSave().hintStock === HINT_STOCK_START && HINT_STOCK_START === 2);
  ok("只有 1–5 关有每关免费提示", hasLevelFreeHint("001", {}) && hasLevelFreeHint("005", {}) && !hasLevelFreeHint("006", {}));
  ok("用过的免费提示不再送", !hasLevelFreeHint("003", { "003": 1 }));
  ok("有免费就不用库存", hintSource({ free: true, stock: 2, ads: false }) === "free");
  ok("没免费先扣库存", hintSource({ free: false, stock: 1, ads: true }) === "stock");
  ok("库存空了可以广告或 30 金币", hintSource({ free: false, stock: 0, ads: true }) === "ad-or-coin" && HINT_COIN_COST === 30);
  ok("没有广告时只剩金币", hintSource({ free: false, stock: 0, ads: false }) === "coin");

  const now = 1_800_000_000_000;
  const old = normalizeSave(
    { v: 4, coins: 80, cleared: { "001": 1, "006": 1, "200": 1 }, freeHints: { "001": 1 }, unlocked: 5, skin: "default", owned: { default: true } },
    now
  );
  ok("SAVE_KEY 仍是 capy-onsen-v4", SAVE_KEY === "capy-onsen-v4" && old.v === 4);
  ok("旧 v4 没有库存字段时从 2 开始", old.hintStock === 2 && old.coins === 80);
  ok("旧通关 id 仍能对上", old.cleared["001"] === 1 && old.cleared["006"] === 1 && old.cleared["200"] === 1);
  ok("1 关已用过的免费次数保留", !hasLevelFreeHint("001", old.freeHints) && hasLevelFreeHint("002", old.freeHints));
  const zero = normalizeSave({ v: 4, hintStock: 0, coins: 3, cleared: {} }, now);
  ok("显式库存 0 不会被填回 2", zero.hintStock === 0 && zero.coins === 3);

  const lv = LEVELS[0];
  const lens = new Board(lv, { hearts: 3, timeLeft: 100 });
  const cell = lv.solution[0];
  const placed = lens.place(cell);
  const region = lv.regions[cell];
  const rest = lv.regions.map((g, i) => (g === region && i !== cell ? i : -1)).filter((i) => i >= 0);
  ok("放大镜按正确落子放 1 只", placed.kind === "right" && lens.cats.has(cell) && lens.hearts === 3 && LENS_COST === 30);
  ok("同色块其余格子锁成叉", rest.length > 0 && rest.every((i) => lens.isWater(i) && lens.isLocked(i)));

  const shield = new Board(lv, { hearts: 3, timeLeft: 100 });
  const badCells = lv.regions.map((_, i) => i).filter((i) => !lv.solution.includes(i));
  ok("护盾只能装备一层", shield.armShield() === true && shield.armShield() === false && SHIELD_COST === 40);
  const first = shield.place(badCells[0]);
  ok("第一次放错不扣心，红叉还在", first.absorbed === true && shield.hearts === 3 && shield.isRed(badCells[0]));
  const second = shield.place(badCells[1]);
  ok("护盾用完后再放错扣心", second.absorbed !== true && shield.hearts === 2 && shield.isRed(badCells[1]));

  const snap = normalizeSave(
    {
      ...defaultSave(now),
      run: {
        id: lv.id,
        board: { cats: [cell], reds: [], marks: [], hearts: 3, timeLeft: 40, shield: 1 },
      },
    },
    now
  );
  ok("护盾跟着残局存档走", snap.run && snap.run.board.shield === 1 && snap.run.board.cats[0] === cell);

  const dict = await import(pathToFileURL(path.join(root, "src/i18n/dict.js")).href);
  for (const lang of ["zh", "en", "ja", "ko"]) {
    const m = dict.MESSAGES[lang];
    ok(
      `${lang} 有宝箱、双倍、道具、提示文案`,
      !!(m["levels.chest"] && m["win.adDouble"] && m["item.lens"] && m["item.shield"] && m["hint.payAd"] && m["hint.payCoin"])
    );
  }
  ok("中文宝箱关与双倍按钮用指定文案", dict.MESSAGES.zh["levels.chest"] === "温泉宝箱关" && dict.MESSAGES.zh["win.adDouble"] === "看广告领双倍金币");
  ok("中文道具名", dict.MESSAGES.zh["item.lens"] === "放大镜" && dict.MESSAGES.zh["item.shield"] === "防滑护盾");

  const ads = await import(pathToFileURL(path.join(root, "src/adapters/ads.js")).href);
  ok("无 SDK 的普通环境不开启假广告", ads.adAdapter.mode === "none" && ads.adAdapter.supported === false);
}

console.log("─".repeat(48));
console.log(failed ? `${failed} 项失败` : "全部通过");
process.exit(failed ? 1 : 0);
