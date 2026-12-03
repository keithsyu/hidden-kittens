// 水豚泡汤 · 界面层（原生 ES 模块，无构建）
// 这里只做三件事：渲染、绑事件、调用 core / adapter。
// 规则、经济、存档结构全在 src/core；存储与广告各自走 src/adapters。
import {
  LEVELS,
  Board,
  PLACE,
  assignColors,
  deduce,
  explain,
  nextCat,
  neighbors,
  MAX_STAMINA,
  ENTER_COST,
  MAX_HEARTS,
  MILK_COST,
  MILK_GAIN,
  AD_COIN_REWARD,
  REVIVE_COST,
  EXTEND_COST,
  EXTEND_SECONDS,
  timeLimitOf,
  msToNextStamina,
} from "../src/core/index.js";
import * as S from "./store.js";
import { adAdapter } from "../src/adapters/ads.js";
import { audio } from "../src/adapters/audio.js";

const ART = "./public/assets/theme/";
const app = document.getElementById("app");
const byId = new Map(LEVELS.map((l) => [l.id, l]));
const TUTORIAL_ID = "001";

let game = null;
let tut = null;
let clock = 0;
let staminaClock = 0;
let lastTap = { i: -1, t: 0 };
let drag = null;
let toastTimer = 0;
let tutPending = false;

const pad = (n) => String(n).padStart(3, "0");

/* ------------------------------ 声音开关 ------------------------------ */
// 没有现成图标素材，用 inline SVG：一条 path 填充喇叭，另一条画声波或斜线，
// 颜色跟 currentColor 走，暗色/皮肤都不用另配图。
const ICON_SOUND =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.3L12 5.5v13L7.3 14.6H4z" fill="currentColor"/><path d="M15.5 8.7a4.7 4.7 0 0 1 0 6.6M18 6.2a8.2 8.2 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const ICON_MUTED =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.3L12 5.5v13L7.3 14.6H4z" fill="currentColor"/><path d="M15.4 9.7l5 5M20.4 9.7l-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
function soundBtnHTML(extra = "") {
  const on = audio.muted;
  return `<button class="sound-btn${on ? " off" : ""}${extra ? " " + extra : ""}" data-act="mute"
    aria-label="${on ? "打开声音" : "关闭声音"}" aria-pressed="${on}">${on ? ICON_MUTED : ICON_SOUND}</button>`;
}
function syncSoundBtn() {
  app.querySelectorAll('[data-act="mute"]').forEach((btn) => {
    btn.classList.toggle("off", audio.muted);
    btn.setAttribute("aria-pressed", String(audio.muted));
    btn.setAttribute("aria-label", audio.muted ? "打开声音" : "关闭声音");
    btn.innerHTML = audio.muted ? ICON_MUTED : ICON_SOUND;
  });
}

// 未解锁关卡用一枚同色系小锁，避免彩色 emoji 破坏奶油调
const LOCK_ICON =
  '<svg viewBox="0 0 12 14" width="12" height="14" aria-hidden="true"><path d="M3.3 6V4.3a2.7 2.7 0 0 1 5.4 0V6" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="1.6" y="6" width="8.8" height="6.8" rx="1.7" fill="currentColor"/></svg>';
const skin = () => S.SKINS.find((s) => s.id === S.get().skin) || S.SKINS[0];
// 教程关卡固定用水豚演示，棋子和文案都不吃皮肤；正式关卡才跟皮肤走
const tutSkin = () => (game && game.tutorial ? S.SKINS[0] : skin());
const skinFile = () => tutSkin().file;
// 棋子在文案里的叫法跟着皮肤走（水豚 / 小刺猬 / 小鸭），别在字符串里写死物种
const animal = () => tutSkin().animal || "水豚";

const clockText = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

// 皮肤大图：文件存在就用它；万一缺图，onerror 换成该皮肤的棋子图放大顶上
const artImg = (file, cls) => `<img class="${cls}" src="${ART}${file}" data-fb="${skinFile()}" alt="" />`;

/** 首页主图：1×4 横排序列帧，靠 CSS 换 background-position 逐帧切换，
 *  不做 JS 定时器也不解码 4 张图，只加载这一张 sheet。
 *  注意 url 用绝对地址：浏览器解析 var() 里的相对地址时会按样式表所在目录算。 */
function heroHTML() {
  const sk = skin();
  const src = new URL(ART + (sk.sheet || sk.home), location.href).href;
  return `<div class="hero-sheet" data-sheet="${src}" style="background-image:url('${src}')" role="img" aria-label="${sk.name}"></div>`;
}

/** sheet 缺图时退回单张 home 大图，避免首页空一块 */
function bindHeroSheet() {
  const el = app.querySelector(".hero-sheet");
  if (!el) return;
  const probe = new Image();
  probe.onerror = () => {
    const sk = skin();
    const img = document.createElement("img");
    img.className = "hero";
    img.src = `${ART}${sk.home}`;
    img.dataset.fb = sk.file;
    el.replaceWith(img);
    bindArtFallback(app);
  };
  probe.src = el.dataset.sheet;
}

/** 给带 data-fb 的图挂兜底：缺图就换成本皮肤的棋子图，绝不回退默认水豚 */
function bindArtFallback(scope) {
  scope.querySelectorAll("img[data-fb]").forEach((img) => {
    const swap = () => {
      if (img.dataset.broken) return;
      img.dataset.broken = "1";
      img.src = `${ART}${img.dataset.fb}`;
      img.classList.add("pieceart");
    };
    img.addEventListener("error", swap);
    if (img.complete && img.naturalWidth === 0) swap();
  });
}

/** 体力条：⚡ 12/30 + 下一点倒计时 */
function staminaHTML() {
  const s = S.regen();
  const left = msToNextStamina(s.stamina, s.staminaAt);
  return `<span class="st-icon">⚡</span><b>${s.stamina}<span class="st-max">/${MAX_STAMINA}</span></b>${
    s.stamina < MAX_STAMINA ? `<i data-regen>· ${clockText(Math.ceil(left / 1000))}</i>` : ""
  }`;
}

/* ------------------------------ 首页 ------------------------------ */
function screenHome() {
  game = null;
  tut = null;
  stopClock();
  const s = S.get();
  const run = s.run && byId.get(s.run.id) ? s.run : null;
  const runIdx = run ? LEVELS.findIndex((l) => l.id === run.id) + 1 : 0;

  app.innerHTML = `
    <div class="screen home">
      <div class="home-top">
        <button class="chip stamina" data-act="milk" data-stamina>${staminaHTML()}</button>
        <div class="chip coins">🪙 <b>${s.coins}</b></div>
        <button class="chip ad" data-act="ad-coins">广告 +${AD_COIN_REWARD}</button>
        ${soundBtnHTML()}
      </div>
      ${heroHTML()}
      <h1>水豚<span>泡汤</span></h1>
      <p class="desc">一人一池 · <b>怕挤别挨着</b></p>
      <p class="desc">每行、每列、每块温泉池，只泡 1 只水豚</p>
      <div class="spacer"></div>
      <div class="home-foot">
        <button class="milk" data-act="milk"><img class="milk-icon" src="${ART}icon-milk.png" alt="" />喝牛奶<i>+${MILK_GAIN}⚡</i></button>
        <div class="meta">已通关 ${S.countCleared()} / ${LEVELS.length}</div>
      </div>
      ${
        run
          ? `<button class="btn resume" data-act="resume">
               <span>继续闯关 · 第 ${runIdx} 关</span>
               <i>剩 ${clockText(run.board.timeLeft)} · ❤ ${run.board.hearts} · ${run.board.cats.length} 只已入池</i>
             </button>`
          : ""
      }
      <button class="btn ${run ? "ghost" : ""}" data-act="start">${run ? "开 始 新 的 一 关" : "开 始 泡 汤"}</button>
      <div class="row2">
        <button class="mini" data-act="skins"><img src="${ART}btn-skin-shop.png" alt="" />皮肤衣柜</button>
        <button class="mini" data-act="levels">选 关</button>
      </div>
    </div>`;
  bindArtFallback(app);
  bindHeroSheet();
  startStaminaClock();
}

/** 换肤 / 体力变化后当前页要立刻跟着变，不用等下一次路由 */
function refreshScreen() {
  const hash = location.hash.replace(/^#/, "") || "/home";
  if (game) return;
  if (hash === "/levels") screenLevels();
  else screenHome();
}

/* ------------------------------ 选关 ------------------------------ */
function screenLevels() {
  game = null;
  tut = null;
  stopClock();
  const s = S.get();
  const waves = [];
  for (let i = 0; i < LEVELS.length; i += 4) waves.push(LEVELS.slice(i, i + 4));

  app.innerHTML = `
    <div class="screen">
      <div class="head">
        <button class="icon-btn" data-act="home">‹</button>
        <h2>选 关</h2>
        <button class="chip stamina sm" data-act="milk" data-stamina>${staminaHTML()}</button>
        <div class="sub">${S.countCleared()} / ${LEVELS.length}</div>
      </div>
      <div class="levels">
        ${waves
          .map(
            (w, wi) => `
          <div class="wave"><span class="tag">第 ${wi + 1} 组</span><span class="rule"></span></div>
          <div class="grid-lv">
            ${w
              .map((lv) => {
                const idx = LEVELS.indexOf(lv);
                const locked = idx > s.unlocked;
                return `
              <button class="lv-btn ${lv.difficulty === "困难" ? "hard" : ""} ${
                  s.cleared[lv.id] ? "done" : ""
                } ${locked ? "locked" : ""}" data-act="open" data-id="${lv.id}">
                <span class="n">${locked ? LOCK_ICON : Number(lv.id)}</span>
                <span class="d">${lv.difficulty}</span>
              </button>`;
              })
              .join("")}
          </div>`
          )
          .join("")}
      </div>
    </div>`;
  startStaminaClock();
}

/* ------------------------------ 棋盘 ------------------------------ */
function screenPlay(id, opts = {}) {
  const level = byId.get(id) || LEVELS[0];
  const idx = LEVELS.indexOf(level);
  const limit = timeLimitOf(level.difficulty);
  const tutorial = !!opts.tutorial;
  const s = S.get();

  let board = null;
  let resumed = false;

  if (tutorial) {
    // 教程固定在第 1 关：不扣体力、不计时、不写存档
    board = new Board(level, { hearts: MAX_HEARTS, timeLeft: limit });
  } else if (!opts.restart && s.run && s.run.id === level.id) {
    board = Board.fromJSON(level, s.run.board);
    resumed = true;
  } else {
    if (!S.spendStamina(ENTER_COST)) {
      location.hash = "#/home";
      setTimeout(() => openMilk("体力不够啦，先喝杯牛奶？"), 60);
      return;
    }
    board = new Board(level, { hearts: MAX_HEARTS, timeLeft: limit });
  }

  tut = null;
  if (staminaClock) {
    clearInterval(staminaClock);
    staminaClock = 0;
  }
  game = {
    level,
    board,
    index: idx,
    tutorial,
    resumed,
    freeHint: resumed ? !!(s.run && s.run.freeHint) : S.hasFreeHint(level.id),
    startedAt: Date.now(),
  };

  app.innerHTML = `
    <div class="screen play">
      <div class="topbar">
        <button class="icon-btn" data-act="back">‹</button>
        <div class="title">第 ${idx + 1} 关</div>
        <div class="timer" data-timer>${clockText(board.timeLeft)}</div>
        <div class="hearts" data-hearts></div>
        <button class="icon-btn" data-act="rules" aria-label="玩法">?</button>
        ${soundBtnHTML()}
      </div>
      <div class="notice">
        <div class="rule-line">每行 · 每列 · 每块，只留 <b>1 只</b>${animal()}</div>
        <div class="status"><span>${level.name} · ${level.difficulty} · ${level.size}×${level.size}</span><span data-prog></span></div>
      </div>
      <div class="board-wrap">
        <div class="board">
          <div class="grid" data-grid></div>
        </div>
      </div>
      <div class="dock">
        <button data-act="clear">清除<span class="k">清标记</span></button>
        <button data-act="hint">提示<span class="k" data-hint-cost></span></button>
        <button data-act="reveal">额外提示<span class="k">看广告</span></button>
        <button data-act="hypo">假设<span class="k">草稿不扣心</span></button>
      </div>
      <div class="toast" data-toast></div>
    </div>`;

  bindBoard();
  buildBoard();
  layoutBoard();
  paintAll();
  if (!tutorial) persistRun();
  if (tutorial) startTutorial();

  startClock();
  if (!tutorial && board.hearts <= 0) setTimeout(showRevive, 260);
}

function buildBoard() {
  const { level } = game;
  const n = level.size;
  const colors = assignColors(n, level.regions);
  const grid = app.querySelector("[data-grid]");
  grid.innerHTML = level.regions
    .map(
      (g, i) => `<div class="cell" data-i="${i}" style="--tint:${colors.get(g)}"></div>`
    )
    .join("");
  grid.style.gridTemplateColumns = `repeat(${n}, var(--cell))`;
}

function layoutBoard() {
  if (!game) return;
  const n = game.level.size;
  const wrap = app.querySelector(".board-wrap");
  const board = app.querySelector(".board");
  if (!wrap || !board) return;
  // 底座内边距 / 缝隙默认 8px / 3px（1px 描边两侧共 2px）。
  // 10×10 这种大盘在小屏上被宽度卡死，这时才收紧内边距和缝隙换更大的格子；
  // 收紧换不来更大格子时保持默认，所以大屏和小盘的观感都不变。
  const rim = 2;
  const availW = wrap.clientWidth - 32;
  const availH = wrap.clientHeight - 12;
  const avail = Math.min(availW, availH);
  // 10×10 封顶 30px，再大就挤到底栏了。
  const cap = n >= 10 ? 30 : 999;
  const fits = n >= 9
    ? [[8, 3], [6, 2], [4, 2]]
    : [[8, 3]];
  let padSize = 8;
  let gap = 3;
  let cell = 18;
  for (const [p, g] of fits) {
    const inner = avail - 2 * p - rim - (n - 1) * g;
    const c = Math.max(18, Math.min(cap, Math.floor(inner / n)));
    // 格子更大才换；一样大就留用更宽松的那套（先出现的优先）
    if (c > cell) { padSize = p; gap = g; cell = c; }
  }
  const size = cell * n + (n - 1) * gap + 2 * padSize + rim;
  board.style.setProperty("--cell", `${cell}px`);
  board.style.setProperty("--gap", `${gap}px`);
  board.style.setProperty("--pad", `${padSize}px`);
  board.style.setProperty("--tile-radius", `${Math.min(8, Math.round(cell * 0.16))}px`);
  board.style.width = `${size}px`;
  board.style.height = `${size}px`;
  const grid = app.querySelector("[data-grid]");
  if (grid) grid.style.gridTemplateColumns = `repeat(${n}, var(--cell))`;
}

function cellAt(i) {
  const grid = app.querySelector("[data-grid]");
  return grid ? grid.children[i] : null;
}

function paintCell(i) {
  const el = cellAt(i);
  if (!el || !game) return;
  const b = game.board;
  const isCat = b.cats.has(i);

  // 动物格也不再换底图：所有格子始终保留自己的区块色，
  // 靠把棋子缩到 80% 让四周露色。整块变蓝绿会丢掉色块识别度，反而更难推理。
  el.classList.toggle("water", isCat);
  el.classList.toggle("locked", b.isLocked(i) && !isCat);

  if (isCat) {
    el.innerHTML = `<img class="piece" src="${ART}${skinFile()}" alt="" />`;
  } else if (b.isRed(i)) {
    el.innerHTML = `<span class="x red"></span>`;
  } else if (b.isWater(i)) {
    // 该区块已解完：格子留原色，只盖一个很淡的 × 表示别再点了
    el.innerHTML = `<span class="x done"></span>`;
  } else if (b.drafts.has(i)) {
    el.innerHTML = `<img class="draft dot" src="${ART}draft-dot.png" alt="" />`;
  } else if (b.towels.has(i)) {
    el.innerHTML = `<img class="draft towel" src="${ART}mark-towel.png" alt="" />`;
    // 毛巾素材缺图时用实心圆点占位，不留空
    const img = el.querySelector("img");
    const fallback = () => {
      if (!img.isConnected) return;
      img.remove();
      el.innerHTML = `<span class="towel-fallback"></span>`;
    };
    img.addEventListener("error", fallback);
    if (img.complete && img.naturalWidth === 0) fallback();
  } else if (b.marks.has(i)) {
    el.innerHTML = `<span class="x"></span>`;
  } else {
    el.innerHTML = "";
  }
}

function paintAll() {
  const b = game.board;
  const n = b.n;
  for (let i = 0; i < n * n; i++) paintCell(i);

  const hearts = app.querySelector("[data-hearts]");
  if (hearts) {
    hearts.innerHTML = Array.from({ length: MAX_HEARTS })
      .map((_, k) => `<img src="${ART}${k < b.hearts ? "heart-full" : "heart-empty"}.png" alt="" />`)
      .join("");
  }

  const prog = app.querySelector("[data-prog]");
  if (prog) prog.textContent = `${b.catsCount} / ${n} 只`;

  updateTimer(b.timeLeft);

  const hintCost = app.querySelector("[data-hint-cost]");
  if (hintCost) hintCost.textContent = game.freeHint ? "本关免费 1 次" : "看广告";

  const hypoBtn = app.querySelector('[data-act="hypo"]');
  if (hypoBtn) hypoBtn.classList.toggle("on", b.hypo);

  const notice = app.querySelector(".rule-line");
  if (notice) {
    notice.innerHTML = b.hypo
      ? `点一下<em>虚线圆</em>，点两下<em>毛巾</em>，点三下<em>清空</em>`
      : `每行 · 每列 · 每块，只留 <b>1 只</b>${animal()}`;
  }
}

function updateTimer(left) {
  const el = app.querySelector("[data-timer]");
  if (!el) return;
  el.textContent = clockText(left);
  el.classList.toggle("warn", left <= 30);
}

/* ------------------------------ 计时 ------------------------------ */
function startClock() {
  stopClock();
  if (!game) return;
  clock = setInterval(() => {
    if (!game || game.board.done || tut) return;
    if (app.querySelector(".overlay")) return; // 弹窗打开时暂停倒计时
    const left = game.board.tick();
    updateTimer(left);
    if (!game.tutorial) persistRun();
    if (left <= 0) {
      stopClock();
      showTimeout();
    }
  }, 1000);
}

function stopClock() {
  if (clock) clearInterval(clock);
  clock = 0;
}

/** 首页 / 选关上的体力倒计时与恢复 */
function startStaminaClock() {
  if (staminaClock) clearInterval(staminaClock);
  staminaClock = setInterval(() => {
    if (game) return;
    const before = S.get().stamina;
    const s = S.regen();
    const hash = location.hash.replace(/^#/, "");
    if (s.stamina !== before) {
      // 体力真的涨了才重绘，避免每秒闪；有弹窗时先不动，免得把弹窗刷掉
      if (app.querySelector(".overlay")) return;
      if (hash === "" || hash === "/home") screenHome();
      else if (hash === "/levels") screenLevels();
      return;
    }
    const regen = app.querySelector("[data-regen]");
    if (regen) regen.textContent = clockText(Math.ceil(msToNextStamina(s.stamina, s.staminaAt) / 1000));
  }, 1000);
}

function persistRun() {
  if (!game || game.tutorial || game.board.done) return;
  S.saveRun(game.level.id, game.board, { freeHint: game.freeHint });
}

/* ------------------------------ 交互 ------------------------------ */
function toast(msg) {
  // 首页 / 选关没有棋盘，缺 toast 节点时补一个，保证提示都能看到
  let el = app.querySelector("[data-toast]");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.dataset.toast = "";
    el.style.bottom = "88px";
    app.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 1500);
}

/** 正式落子：对了这一格泡进温泉、同色块其余格子锁住，错了红叉扣心 */
function placeAt(i) {
  if (!game || game.board.done) return;
  const b = game.board;
  if (b.isLocked(i)) return;
  lastTap = { i: -1, t: 0 };

  const res = b.place(i);
  if (res.kind === PLACE.BLOCKED) return;

  if (res.kind === PLACE.RIGHT) {
    audio.playSfx("place_animal");
    paintAll();
    if (!game.tutorial) persistRun();
    if (res.solved) win();
    else toast("这一池泡上啦，剩下的格子先锁住");
    return;
  }

  if (res.kind === PLACE.WRONG) {
    audio.playSfx("error");
    // 教程里演示不扣心
    if (game.tutorial) b.hearts = MAX_HEARTS;
    paintCell(i);
    paintAll();
    const el = cellAt(i);
    if (el) {
      el.classList.add("shake");
      setTimeout(() => el.classList.remove("shake"), 340);
    }
    toast("这里没有人哦");
    if (!game.tutorial) persistRun();
    if (b.hearts <= 0 && !game.tutorial) setTimeout(showRevive, 380);
  }
}

function tap(i) {
  if (!game || game.board.done) return;
  const b = game.board;
  if (b.hypo) {
    const r = b.cycleDraft(i);
    paintCell(i);
    // 点出虚线圆是"划记"，翻成毛巾才是"放上去"
    if (r === "towel") audio.playSfx("place_animal");
    else if (r) audio.playSfx("tap_x");
    if (!game.tutorial) persistRun();
    return;
  }
  // 正式模式：单击划叉，同一格 320ms 内再点一次就落子
  const now = Date.now();
  const dbl = lastTap.i === i && now - lastTap.t < 320;
  lastTap = { i, t: now };
  if (dbl) {
    b.marks.delete(i);
    paintCell(i);
    placeAt(i);
    return;
  }
  b.toggleMark(i);
  paintCell(i);
  audio.playSfx("tap_x");
  if (!game.tutorial) persistRun();
}

function bindBoard() {
  const grid = app.querySelector("[data-grid]");
  const board = app.querySelector(".board");
  if (!grid || !board) return;

  // 用坐标换算格子下标，而不是 elementFromPoint：
  // 手指滑过缝隙、滑到圆角外面时也能判出目标格，不会中断。
  function hit(px, py) {
    const n = game.level.size;
    const box = grid.getBoundingClientRect();
    const cellSize = parseFloat(getComputedStyle(board).getPropertyValue("--cell")) || 0;
    const gap = parseFloat(getComputedStyle(board).getPropertyValue("--gap")) || 0;
    if (!cellSize) return -1;
    const step = cellSize + gap;
    const c = Math.floor((px - box.left) / step);
    const r = Math.floor((py - box.top) / step);
    if (c < 0 || c >= n || r < 0 || r >= n) return -1;
    return r * n + c;
  }

  // 两次指针采样之间可能跨好几格，沿直线补齐，快速滑动也不漏格
  function walk(from, to, cb) {
    const n = game.level.size;
    const x1 = from % n;
    const y1 = Math.floor(from / n);
    const x2 = to % n;
    const y2 = Math.floor(to / n);
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 0; s <= steps; s++) {
      const t = steps ? s / steps : 0;
      const x = Math.round(x1 + (x2 - x1) * t);
      const y = Math.round(y1 + (y2 - y1) * t);
      cb(y * n + x);
    }
  }

  const paintDrag = (i) => {
    if (game.board.dragMark(i)) paintCell(i);
  };

  grid.addEventListener("pointerdown", (e) => {
    if (!game || game.board.done) return;
    if (e.button > 0) return;
    const i = hit(e.clientX, e.clientY);
    if (i < 0) return;
    drag = { start: i, last: i, moved: false };
    // 手指/鼠标滑出棋盘范围也继续收到事件，不会被当作中断
    try {
      grid.setPointerCapture(e.pointerId);
    } catch (err) {
      /* 老浏览器不支持就算了 */
    }
  });

  grid.addEventListener("pointermove", (e) => {
    if (!drag || !game) return;
    const i = hit(e.clientX, e.clientY);
    if (i < 0 || i === drag.last) return;
    if (!drag.moved) {
      drag.moved = true;
      paintDrag(drag.start);
    }
    walk(drag.last, i, paintDrag);
    drag.last = i;
    if (!game.tutorial) persistRun();
  });

  grid.addEventListener("pointerup", () => {
    if (!drag) return;
    const moved = drag.moved;
    const i = drag.start;
    drag = null;
    if (!moved) tap(i);
  });

  grid.addEventListener("pointercancel", () => {
    drag = null;
  });
  grid.addEventListener("lostpointercapture", () => {
    drag = null;
  });
}

/* ------------------------------ 提示 ------------------------------ */
// foot 是可选的页脚小字，目前只有「怎么泡？」用它挂 BGM 署名
function showHint(title, body, foot = "") {
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
  const el = document.createElement("div");
  el.className = foot ? "hint-card with-foot" : "hint-card";
  el.innerHTML = `
    <div class="hc-head"><b>${title}</b><button class="close" data-act="close-hint">×</button></div>
    <div class="hc-body">${body}</div>
    ${foot ? `<div class="hc-foot">${foot}</div>` : ""}`;
  app.querySelector(".screen").appendChild(el);
}

function closeHint() {
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
}

function doHint() {
  const b = game.board;
  const d = deduce(game.level, b.cats, b.marks);
  if (!d || d.dead) {
    doReveal();
    return;
  }
  if (d.cat) {
    const res = b.place(d.cell);
    paintAll();
    if (res.kind !== PLACE.RIGHT) {
      showHint("这一格推不出来", "<p>当前标记和规则打架了，先用「清除」把叉号清一清。</p>");
      return;
    }
    if (!game.tutorial) persistRun();
    showHint(
      "这一格可以确定",
      `<p>把已经泡上的${animal()}排除掉，这一格<b>只剩它</b>能泡。</p><p>放上去之后，这个颜色剩下的格子会自动锁住，不用再管。</p>`
    );
    if (res.solved) win();
  } else {
    b.marks.add(d.cell);
    b.drafts.delete(d.cell);
    b.towels.delete(d.cell);
    paintCell(d.cell);
    if (!game.tutorial) persistRun();
    showHint("先划掉这一格", `<p>${explain(game.level, b.cats, d.cell, animal())}</p>`);
  }
}

function doReveal() {
  const b = game.board;
  const i = nextCat(game.level, b.cats);
  if (i < 0) return;
  const res = b.place(i);
  paintAll();
  if (res.kind !== PLACE.RIGHT) return;
  if (!game.tutorial) persistRun();
  showHint(
    "标出一只",
    `<p>这一只是对的：<em>第 ${Math.floor(i / game.level.size) + 1} 行，第 ${
      (i % game.level.size) + 1
    } 列</em>。这个颜色剩下的格子已经跟着锁住了。</p>`
  );
  if (res.solved) win();
}

function useHint() {
  if (game.freeHint) {
    game.freeHint = false;
    S.useFreeHint(game.level.id);
    paintAll();
    doHint();
    return;
  }
  askAd("hint", "看一段广告，换一次提示？", () => doHint());
}

function useReveal() {
  askAd("reveal", `看一段广告，直接标出 1 只${animal()}？`, () => doReveal());
}

/* ------------------------------ 弹窗 ------------------------------ */
function closeOverlays() {
  app.querySelectorAll(".overlay:not([data-ad])").forEach((n) => n.remove());
}

function modal(html, opts = {}) {
  closeOverlays();
  const el = document.createElement("div");
  el.className = "overlay";
  el.dataset.modal = opts.name || "modal";
  el.innerHTML = `<div class="card">${html}</div>`;
  if (opts.dismiss !== false) {
    el.addEventListener("click", (e) => {
      if (e.target === el) closeOverlays();
    });
  }
  app.appendChild(el);
  bindArtFallback(el);
  return el;
}

async function askAd(scene, text, onOk) {
  const el = modal(
    `<h3>${text}</h3>
     <p>网页版用 ${(3000 / 1000).toFixed(0)} 秒模拟激励视频<br>不会真的联网，也不会扣费</p>
     <button class="cta" data-act="ad-ok">看 广 告</button>
     <div class="sub-actions"><button data-act="close">先不用</button></div>`,
    { name: "ask-ad", dismiss: true }
  );
  el.querySelector('[data-act="ad-ok"]').addEventListener("click", async () => {
    closeOverlays();
    const ok = await adAdapter.showRewarded(scene);
    if (ok && onOk) onOk();
    if (!ok) toast("广告没看完，没有奖励");
  });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

/** 体力不足 / 主动点牛奶：40 金币或看广告换 +15⚡ */
function openMilk(title) {
  const s = S.regen();
  const el = modal(
    `<h3>${title || "喝杯牛奶补体力"}</h3>
     <p>当前 ⚡ ${s.stamina} / ${MAX_STAMINA} · 金币 ${s.coins}<br>一杯牛奶恢复 ${MILK_GAIN} ⚡，进一关要 ${ENTER_COST} ⚡</p>
     <button class="cta" data-act="milk-coin">${MILK_COST} 金币 · 喝一杯</button>
     <div class="sub-actions">
       <button data-act="milk-ad">看广告 · 免费喝</button>
       <button data-act="close">先不喝</button>
     </div>`,
    { name: "milk", dismiss: true }
  );
  el.querySelector('[data-act="milk-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(MILK_COST)) {
      toast("金币不够，看广告能领 50");
      return;
    }
    const got = S.gainStamina(MILK_GAIN);
    closeOverlays();
    toast(got > 0 ? `体力 +${got}⚡，继续泡汤` : "体力已经满啦");
    refreshScreen();
  });
  el.querySelector('[data-act="milk-ad"]').addEventListener("click", async () => {
    closeOverlays();
    const ok = await adAdapter.showRewarded("milk");
    if (!ok) return;
    const got = S.gainStamina(MILK_GAIN);
    toast(got > 0 ? `体力 +${got}⚡，继续泡汤` : "体力已经满啦");
    refreshScreen();
  });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

/** 看广告领金币 */
async function watchForCoins() {
  const ok = await adAdapter.showRewarded("coins");
  if (!ok) return;
  S.addCoins(AD_COIN_REWARD);
  toast(`金币 +${AD_COIN_REWARD}`);
  if (!game) refreshScreen();
}

/** 时间到：续时 / 重开 */
function showTimeout() {
  const b = game.board;
  const el = modal(
    `<h3>汤凉啦，时间到！</h3>
     <p>${game.level.name} · 还差 ${b.n - b.catsCount} 只${animal()}<br>续 ${EXTEND_SECONDS} 秒继续泡，或者重新开一局。</p>
     <button class="cta" data-act="t-ad">看广告 · 续 ${EXTEND_SECONDS} 秒</button>
     <div class="sub-actions">
       <button data-act="t-coin">${EXTEND_COST} 金币续时</button>
       <button data-act="t-restart">重新开始（${ENTER_COST}⚡）</button>
     </div>
     <div class="sub-actions"><button data-act="quit">先回首页</button></div>`,
    { name: "timeout", dismiss: false }
  );

  const extend = (seconds) => {
    b.addTime(seconds);
    closeOverlays();
    updateTimer(b.timeLeft);
    persistRun();
    startClock();
    toast(`时间 +${seconds} 秒`);
  };

  el.querySelector('[data-act="t-ad"]').addEventListener("click", async () => {
    const ok = await adAdapter.showRewarded("timeout");
    if (ok) extend(EXTEND_SECONDS);
    else toast("广告没看完，没有续时");
  });
  el.querySelector('[data-act="t-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(EXTEND_COST)) {
      toast("金币不够，看广告能领 50");
      return;
    }
    extend(EXTEND_SECONDS);
  });
  el.querySelector('[data-act="t-restart"]').addEventListener("click", () => restartLevel());
  el.querySelector('[data-act="quit"]').addEventListener("click", () => {
    S.clearRun();
    closeOverlays();
    location.hash = "#/home";
  });
}

/** 心用完了：广告 / 金币复活 */
function showRevive() {
  if (!game) return;
  const el = modal(
    `${artImg(skin().revive, "art")}
     <h3>被挤出水池啦</h3>
     <p>爱心用完了，不过汤还热着。<br>看一小段广告或花金币，都能满血继续这一关。</p>
     <button class="cta" data-act="r-ad">看广告 · 满血复活</button>
     <div class="sub-actions">
       <button data-act="r-coin">${REVIVE_COST} 金币复活</button>
       <button data-act="quit">放弃这局</button>
     </div>
     <div class="tiny">本关进度会保留到复活后</div>`,
    { name: "revive", dismiss: false }
  );

  const revive = () => {
    game.board.revive();
    paintAll();
    closeOverlays();
    persistRun();
    if (!clock) startClock();
    toast("满血复活，继续泡汤");
  };

  el.querySelector('[data-act="r-ad"]').addEventListener("click", async () => {
    const ok = await adAdapter.showRewarded("revive");
    if (ok) revive();
    else toast("广告没看完，没有复活");
  });
  el.querySelector('[data-act="r-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(REVIVE_COST)) {
      toast("金币不够，看广告能领 50");
      return;
    }
    revive();
  });
  el.querySelector('[data-act="quit"]').addEventListener("click", () => {
    S.clearRun();
    closeOverlays();
    location.hash = "#/home";
  });
}

function restartLevel() {
  if (!game) return;
  if (!S.canPlay()) {
    openMilk("体力不够啦，先喝杯牛奶？");
    return;
  }
  closeOverlays();
  stopClock();
  screenPlay(game.level.id, { restart: true });
}

/* ------------------------------ 通关 ------------------------------ */
function win() {
  if (!game || !game.board.done) return;
  audio.playSfx("win");
  // 教程只是演示，不发奖励也不写进度
  if (game.tutorial) {
    stopClock();
    toast("干得漂亮，教程结束");
    return;
  }
  stopClock();
  const level = game.level;
  const elapsed = Date.now() - game.startedAt;
  const { reward, coins } = S.clearLevel(level.id, level.difficulty, elapsed);
  const idx = game.index;
  const isLast = idx >= LEVELS.length - 1;
  const next = LEVELS[Math.min(idx + 1, LEVELS.length - 1)].id;

  const el = modal(
    `${artImg(skin().win, "art")}
     <h3>泡汤完成！</h3>
     <p>${level.name} · 用时 ${clockText(elapsed / 1000)}<br>金币 +${reward}（现在 ${coins}）</p>
     <button class="cta" data-act="next">${isLast ? "回到选关" : "下一关"}</button>
     <div class="sub-actions">
       <button data-act="again">再玩一次（${ENTER_COST}⚡）</button>
       <button data-act="pick">选关</button>
     </div>`,
    { name: "victory", dismiss: false }
  );

  el.querySelector('[data-act="next"]').addEventListener("click", () => {
    closeOverlays();
    location.hash = isLast ? "#/levels" : `#/play/${next}`;
  });
  el.querySelector('[data-act="again"]').addEventListener("click", () => {
    closeOverlays();
    screenPlay(level.id, { restart: true });
  });
  el.querySelector('[data-act="pick"]').addEventListener("click", () => {
    closeOverlays();
    location.hash = "#/levels";
  });
}

/* ------------------------------ 皮肤衣柜 ------------------------------ */
function openSkins() {
  const s = S.get();
  const rows = S.SKINS.map((sk) => {
    const owned = !!s.owned[sk.id];
    const on = s.skin === sk.id;
    return `
      <div class="skin ${on ? "on" : ""}">
        <div class="thumb"><img src="${ART}${sk.file}" alt="" /></div>
        <div class="info">
          <b>${sk.name}</b>
          <p>${sk.desc}</p>
        </div>
        <div class="act">
          ${
            owned
              ? on
                ? `<span class="tagline">使用中</span>`
                : `<button class="primary" data-act="wear" data-skin="${sk.id}">换上</button>`
              : `<button data-act="ad-skin" data-skin="${sk.id}">看广告</button>
                 <button data-act="buy-skin" data-skin="${sk.id}">${sk.price} 金币</button>`
          }
        </div>
      </div>`;
  }).join("");

  closeOverlays();
  const el = document.createElement("div");
  el.className = "overlay";
  el.dataset.modal = "skins";
  el.innerHTML = `
    <div class="sheet">
      <div class="sh-head"><b>皮肤衣柜</b><span class="coins">金币 ${s.coins}</span><button class="close" data-act="close">×</button></div>
      <div class="sh-sub">解锁后，棋盘上的${animal()}会立刻换装</div>
      <div class="skins">${rows}</div>
    </div>`;
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest('[data-act="close"]')) closeOverlays();
  });
  el.addEventListener("click", (e) => {
    const wear = e.target.closest('[data-act="wear"]');
    const ad = e.target.closest('[data-act="ad-skin"]');
    const buy = e.target.closest('[data-act="buy-skin"]');
    if (wear) {
      S.setSkin(wear.dataset.skin);
      refreshScreen();
      openSkins();
    } else if (ad) {
      const id = ad.dataset.skin;
      closeOverlays();
      adAdapter.showRewarded("skin").then((ok) => {
        if (!ok) return;
        S.unlockSkin(id);
        S.setSkin(id);
        refreshScreen();
        openSkins();
        toast("换装成功，去棋盘上看看");
      });
    } else if (buy) {
      const id = buy.dataset.skin;
      const sk = S.SKINS.find((x) => x.id === id);
      if (S.spendCoins(sk.price)) {
        S.unlockSkin(id);
        S.setSkin(id);
        refreshScreen();
        openSkins();
      } else {
        toast("金币不够，通关或看广告都能攒");
      }
    }
  });
  app.appendChild(el);
}

/* ------------------------------ 教程 ------------------------------ */
function startTutorial() {
  tut = { step: 1 };
  renderTutorial();
}

function tutorialCells(step) {
  const n = game.level.size;
  if (step === 1) {
    const row = Array.from({ length: n }, (_, c) => c);
    const reg = game.level.regions
      .map((g, i) => (g === game.level.regions[0] ? i : -1))
      .filter((i) => i >= 0);
    return [...new Set([...row, ...reg])];
  }
  if (step === 2) {
    const center = Math.floor(n / 2) * n + Math.floor(n / 2);
    return [center, ...neighbors(n)[center]];
  }
  return [];
}

// 沿高亮格的外沿画一条细线：跨过格子缝隙连起来，整块看起来是一体的
function paintOutline(cells) {
  const board = app.querySelector(".board");
  if (!board) return;
  const old = board.querySelector(".tut-outline");
  if (!cells.length) {
    if (old) old.remove();
    return;
  }
  const n = game.level.size;
  const cs = getComputedStyle(board);
  const cell = parseFloat(cs.getPropertyValue("--cell")) || 0;
  const gap = parseFloat(cs.getPropertyValue("--gap")) || 0;
  const padSize = parseFloat(cs.getPropertyValue("--pad")) || 0;
  if (!cell) return;
  const stride = cell + gap;
  // 轮廓落在缝隙里、沿高亮块外沿走一圈；四角各外扩半个缝隙，转折处正好接上
  const d0 = gap / 2 + 1;
  const size = board.clientWidth;
  let svg = old;
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tut-outline");
    board.appendChild(svg);
  }
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  const on = new Set(cells);
  const at = (r, c) => r >= 0 && r < n && c >= 0 && c < n && on.has(r * n + c);
  const d = [];
  for (const i of cells) {
    const r = Math.floor(i / n);
    const c = i % n;
    const x = padSize + c * stride;
    const y = padSize + r * stride;
    const l = x - d0;
    const rt = x + cell + d0;
    const t = y - d0;
    const bt = y + cell + d0;
    if (!at(r - 1, c)) d.push(`M${l} ${t}H${rt}`);
    if (!at(r + 1, c)) d.push(`M${l} ${bt}H${rt}`);
    if (!at(r, c - 1)) d.push(`M${l} ${t}V${bt}`);
    if (!at(r, c + 1)) d.push(`M${rt} ${t}V${bt}`);
  }
  svg.innerHTML = `<path d="${d.join("")}" fill="none" stroke="rgba(226, 148, 72, 0.92)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function renderTutorial() {
  app.querySelectorAll(".tut-card").forEach((n) => n.remove());
  const grid = app.querySelector("[data-grid]");
  if (!grid || !tut) return;
  const cells = tutorialCells(tut.step);
  grid.classList.add("tut");
  [...grid.children].forEach((c) => c.classList.remove("lit"));
  cells.forEach((i) => grid.children[i] && grid.children[i].classList.add("lit"));
  paintOutline(cells);
  const hypo = app.querySelector('[data-act="hypo"]');
  if (hypo) hypo.classList.toggle("lit", tut.step === 3);

  // 教程固定用水豚演示，文案不跟皮肤变
  const copy = {
    1: ["每行每列每池，只泡 1 只水豚。", "先看这一行，再看这块同色温泉池。"],
    2: ["水豚怕挤，上下左右斜角都不能挨着。", "按住格子滑一下，可以连续划叉。"],
    3: ["拿不准就点假设，草稿不扣爱心。", "一点虚线圈，两点毛巾，第三下清空。"],
  }[tut.step];

  const card = document.createElement("div");
  card.className = "tut-card";
  card.innerHTML = `
    <div class="txt">${copy[0]}<i>${copy[1]}</i></div>
    <button data-act="tut-next">${tut.step === 3 ? "开始泡汤" : "知道了"}</button>`;
  app.querySelector(".screen").appendChild(card);
}

function nextTutorial() {
  if (!tut) return;
  if (tut.step < 3) {
    tut.step += 1;
    renderTutorial();
    return;
  }
  const grid = app.querySelector("[data-grid]");
  if (grid) grid.classList.remove("tut");
  paintOutline([]);
  app.querySelectorAll(".cell.lit").forEach((c) => c.classList.remove("lit"));
  const hypo = app.querySelector('[data-act="hypo"]');
  if (hypo) hypo.classList.remove("lit");
  app.querySelectorAll(".tut-card").forEach((n) => n.remove());
  tut = null;
  S.finishTutorial();
  // 教程结束才开始计时
  game.startedAt = Date.now();
  startClock();
  toast("教程结束，开始泡汤");
}

/* ------------------------------ 路由 ------------------------------ */
function route() {
  closeOverlays();
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
  stopClock();
  const hash = location.hash.replace(/^#/, "") || "/home";
  if (hash.startsWith("/play/")) {
    const id = pad(hash.slice(6));
    const tutorial = tutPending && id === TUTORIAL_ID;
    tutPending = false;
    screenPlay(id, { tutorial });
    return;
  }
  if (hash === "/levels") return screenLevels();
  screenHome();
}

app.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  // 静音键自己不出声（刚关掉时也没声可出），其余按钮统一一声气泡
  if (act !== "mute") audio.playSfx("button");

  if (act === "start") {
    if (!S.tutorialDone()) {
      tutPending = true;
      location.hash = `#/play/${TUTORIAL_ID}`;
      return;
    }
    const id = S.nextId();
    if (!S.canPlay()) {
      openMilk("体力不够啦，先喝杯牛奶？");
      return;
    }
    location.hash = `#/play/${id}`;
  } else if (act === "resume") {
    const run = S.get().run;
    if (!run) return;
    location.hash = `#/play/${run.id}`;
  } else if (act === "levels") {
    location.hash = "#/levels";
  } else if (act === "home" || act === "back") {
    location.hash = "#/home";
  } else if (act === "open") {
    const id = btn.dataset.id;
    if (!S.canOpen(id)) {
      toast("先通关前面的关卡");
      return;
    }
    if (!S.canPlay()) {
      openMilk("体力不够啦，先喝杯牛奶？");
      return;
    }
    location.hash = `#/play/${id}`;
  } else if (act === "skins") {
    openSkins();
  } else if (act === "milk") {
    openMilk();
  } else if (act === "ad-coins") {
    await watchForCoins();
  } else if (act === "clear") {
    if (!game) return;
    game.board.clearMarks();
    paintAll();
    persistRun();
    toast("标记都清干净了");
  } else if (act === "hint") {
    if (game && !game.board.done) useHint();
  } else if (act === "reveal") {
    if (game && !game.board.done) useReveal();
  } else if (act === "hypo") {
    if (!game || game.board.done) return;
    game.board.hypo = !game.board.hypo;
    paintAll();
    persistRun();
    toast(game.board.hypo ? "假设模式：虚线圆 → 毛巾 → 清空" : "回到正式模式，双击落子");
  } else if (act === "rules") {
    showHint(
      "怎么泡？",
      `<p>每个<b>温泉池</b>（同色块）、每一行、每一列，都只能泡一只${animal()}。${animal()}怕挤，<b>八向</b>相邻都不行。</p><p>放对了这一格会泡进温泉、同色块剩下的格子自动锁住；放错了会打红叉并扣 1 颗心。拿不准就点「假设」先做草稿。</p>`,
      "BGM：いまたく (OpenTracks)"
    );
  } else if (act === "close-hint") {
    closeHint();
  } else if (act === "tut-next") {
    nextTutorial();
  } else if (act === "mute") {
    audio.toggleMute();
    syncSoundBtn();
    audio.playSfx("button");
  }
});

window.addEventListener("resize", () => {
  if (game) {
    layoutBoard();
    const grid = app.querySelector("[data-grid]");
    if (grid && tut) renderTutorial();
  }
});
window.addEventListener("orientationchange", () => setTimeout(() => game && layoutBoard(), 120));
window.addEventListener("hashchange", route);

// 离开页面（切后台）时把倒计时挂起，回来再续上，避免后台把时间耗光
document.addEventListener("visibilitychange", () => {
  if (!game || game.board.done || tut) return;
  if (document.hidden) stopClock();
  else if (!app.querySelector(".overlay")) startClock();
});

// iOS Safari 双指 / 双击缩放的最后一层兜底：连点棋盘也不会把画面放大
["gesturestart", "gesturechange", "gestureend"].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false })
);
document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });

// 手机浏览器（尤其 iOS Safari）不给自动播放：必须在用户手势里恢复 AudioContext。
// 每次触摸/点击都试一次，内部幂等——第一次失败（音频还没缓冲好）下次还能成。
const kickAudio = () => audio.unlock();
["pointerdown", "touchstart", "keydown"].forEach((ev) =>
  window.addEventListener(ev, kickAudio, { passive: true, capture: true })
);

route();
