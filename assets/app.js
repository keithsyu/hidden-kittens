// Capybara Onsen · 界面层（原生 ES 模块，无构建）
// 这里只做三件事：渲染、绑事件、调用 core / adapter。
// 规则、经济、存档结构全在 src/core；存储 / 广告 / 平台 / 多语言各自走 src/adapters、src/i18n。
import {
  LEVELS,
  Board,
  PLACE,
  assignColors,
  deduce,
  reasonOf,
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
  isChestLevel,
  hintSource,
  HINT_COIN_COST,
  LENS_COST,
  SHIELD_COST,
  adDoubleBonus,
  victoryAdDoubleOffered,
} from "../src/core/index.js";
import * as S from "./store.js";
import { bindVictoryClickGuard } from "./victory-click.js";
import { adAdapter } from "../src/adapters/ads.js";
import { host } from "../src/adapters/host.js";
import { audio } from "../src/adapters/audio.js";
import { i18n } from "../src/i18n/index.js";

const ART = "./public/assets/theme/";
const app = document.getElementById("app");
const byId = new Map(LEVELS.map((l) => [l.id, l]));
const TUTORIAL_ID = "001";
// 教程 5 步：一行 → 一列 → 同色池 → 八向相邻 → 假设模式
// 行和列分开演示，各自单独高亮，不合成十字，免得看着像「一个 L 形区域」
const TUT_STEPS = 5;

let game = null;
let tut = null;
let clock = 0;
let staminaClock = 0;
let lastTap = { i: -1, t: 0 };
let drag = null;
let toastTimer = 0;
let tutPending = false;
let syncQueued = 0;

const pad = (n) => String(n).padStart(3, "0");
const t = (key, vars) => i18n.t(key, vars);

/* ------------------------------ 语言 ------------------------------ */
/** 把语言同步到文档层：<html lang>、标题、描述（分享卡片和审核都会看） */
function applyDocumentLang() {
  const m = i18n.meta;
  document.documentElement.lang = m.html;
  document.title = m.title;
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute("content", m.desc);
  const mt = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (mt) mt.setAttribute("content", m.title);
}

/** 当前语言的皮肤文案（名字 / 描述 / 物种叫法） */
const skinName = (sk) => t(`skin.${sk.id}.name`);
const skinDesc = (sk) => t(`skin.${sk.id}.desc`);

/* ------------------------------ 声音开关 ------------------------------ */
// 没有现成图标素材，用 inline SVG：一条 path 填充喇叭，另一条画声波或斜线，
// 颜色跟 currentColor 走，暗色/皮肤都不用另配图。
const ICON_SOUND =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.3L12 5.5v13L7.3 14.6H4z" fill="currentColor"/><path d="M15.5 8.7a4.7 4.7 0 0 1 0 6.6M18 6.2a8.2 8.2 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const ICON_MUTED =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.4h3.3L12 5.5v13L7.3 14.6H4z" fill="currentColor"/><path d="M15.4 9.7l5 5M20.4 9.7l-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
function soundBtnHTML(extra = "") {
  const on = audio.muted;
  const label = on ? t("sound.on") : t("sound.off");
  return `<button class="sound-btn${on ? " off" : ""}${extra ? " " + extra : ""}" data-act="mute"
    aria-label="${label}" aria-pressed="${on}">${on ? ICON_MUTED : ICON_SOUND}</button>`;
}
function syncSoundBtn() {
  app.querySelectorAll('[data-act="mute"]').forEach((btn) => {
    const label = audio.muted ? t("sound.on") : t("sound.off");
    btn.classList.toggle("off", audio.muted);
    btn.setAttribute("aria-pressed", String(audio.muted));
    btn.setAttribute("aria-label", label);
    btn.innerHTML = audio.muted ? ICON_MUTED : ICON_SOUND;
  });
}

/** 语言按钮：显示当前语言缩写（中 / EN / 日 / 한），点开是四语菜单 */
function langBtnHTML() {
  const m = i18n.meta;
  return `<div class="lang-wrap">
    <button class="sound-btn lang-btn" data-act="lang-menu" aria-haspopup="true" aria-expanded="false"
      aria-label="${t("lang.aria", { name: m.label })}">${m.short}</button>
  </div>`;
}
function closeLangMenus() {
  app.querySelectorAll(".lang-menu").forEach((n) => n.remove());
  app.querySelectorAll('[data-act="lang-menu"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
}
function toggleLangMenu(btn) {
  const wrap = btn.closest(".lang-wrap");
  if (!wrap) return;
  if (wrap.querySelector(".lang-menu")) {
    closeLangMenus();
    return;
  }
  closeLangMenus();
  const menu = document.createElement("div");
  menu.className = "lang-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = i18n.langs
    .map(
      (l) =>
        `<button role="menuitem" data-act="lang" data-lang="${l.id}" class="${l.id === i18n.lang ? "on" : ""}">
           <span>${l.label}</span>${l.id === i18n.lang ? '<span class="tick">✓</span>' : ""}
         </button>`
    )
    .join("");
  wrap.appendChild(menu);
  btn.setAttribute("aria-expanded", "true");
}
function setLang(id) {
  if (id === i18n.lang) {
    closeLangMenus();
    return;
  }
  if (!i18n.set(id)) return;
  applyDocumentLang();
  closeLangMenus();
  if (!game) refreshScreen();
  toast(t("toast.lang", { name: i18n.meta.label }));
}

/* ------------------------------ 通用小工具 ------------------------------ */
// 未解锁关卡用一枚同色系小锁，避免彩色 emoji 破坏奶油调
const LOCK_ICON =
  '<svg viewBox="0 0 12 14" width="12" height="14" aria-hidden="true"><path d="M3.3 6V4.3a2.7 2.7 0 0 1 5.4 0V6" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="1.6" y="6" width="8.8" height="6.8" rx="1.7" fill="currentColor"/></svg>';
const skin = () => S.SKINS.find((s) => s.id === S.get().skin) || S.SKINS[0];
// 教程关卡固定用水豚演示，棋子和文案都不吃皮肤；正式关卡才跟皮肤走
const tutSkin = () => (game && game.tutorial ? S.SKINS[0] : skin());
const skinFile = () => tutSkin().file;
// 棋子在文案里的叫法跟着皮肤走（水豚 / 小刺猬 / 小鸭），且按当前语言翻译
const animal = () => t(`skin.${tutSkin().id}.animal`);
const adsOn = () => adAdapter.supported;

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
  return `<div class="hero-sheet" data-sheet="${src}" style="background-image:url('${src}')" role="img" aria-label="${skinName(sk)}"></div>`;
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
  const [first, second] = splitTitle(i18n.meta.title);

  app.innerHTML = `
    <div class="screen home${run ? " has-run" : ""}">
      <div class="home-top">
        <button class="chip stamina" data-act="milk" data-stamina>${staminaHTML()}</button>
        <div class="chip coins">🪙 <b>${s.coins}</b></div>
        ${adsOn() ? `<button class="chip ad" data-act="ad-coins">${t("home.ad", { n: AD_COIN_REWARD })}</button>` : ""}
        ${soundBtnHTML()}
        ${langBtnHTML()}
      </div>
      ${heroHTML()}
      <h1>${first}<span>${second}</span></h1>
      <p class="desc">${t("home.slogan")}</p>
      <p class="desc">${t("home.rule", { animal: animal() })}</p>
      <div class="spacer"></div>
      <div class="home-foot">
        <button class="milk" data-act="milk"><img class="milk-icon" src="${ART}icon-milk.png" alt="" />${t("home.milk")}<i>${t("home.milkGain", { n: MILK_GAIN })}</i></button>
        <div class="meta">${t("home.cleared", { done: S.countCleared(), total: LEVELS.length })}</div>
      </div>
      ${
        run
          ? `<button class="btn resume" data-act="resume">
               <span>${t("home.resume", { n: runIdx })}</span>
               <i>${t("home.resumeInfo", {
                 time: clockText(run.board.timeLeft),
                 hearts: run.board.hearts,
                 cats: run.board.cats.length,
               })}</i>
             </button>`
          : ""
      }
      <button class="btn ${run ? "ghost" : ""}" data-act="start">${run ? t("home.startNew") : t("home.start")}</button>
      <div class="row2">
        <button class="mini" data-act="skins"><img src="${ART}btn-skin-shop.png" alt="" />${t("home.skins")}</button>
        <button class="mini" data-act="levels">${t("home.levels")}</button>
      </div>
    </div>`;
  bindArtFallback(app);
  bindHeroSheet();
  startStaminaClock();
}

/** 标题拆两段上色：水豚|泡汤 · Capybara|Onsen · カピバラ|温泉 · 카피바라|온천 */
function splitTitle(title) {
  const demo = { zh: 2, en: 8, ja: 4, ko: 4 }[i18n.lang];
  if (demo && title.length > demo) return [title.slice(0, demo), title.slice(demo)];
  const sp = title.indexOf(" ");
  return sp > 0 ? [title.slice(0, sp), title.slice(sp + 1)] : [title, ""];
}

/** 换肤 / 体力变化 / 切语言后当前页要立刻跟着变，不用等下一次路由 */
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
        <button class="icon-btn" data-act="home" aria-label="${t("common.back")}">‹</button>
        <h2>${t("levels.title")}</h2>
        <button class="chip stamina sm" data-act="milk" data-stamina>${staminaHTML()}</button>
        <div class="sub">${S.countCleared()} / ${LEVELS.length}</div>
        ${langBtnHTML()}
      </div>
      <div class="levels">
        ${waves
          .map(
            (w, wi) => `
          <div class="wave"><span class="tag">${t("levels.set", { n: wi + 1 })}</span><span class="rule"></span></div>
          <div class="grid-lv">
            ${w
              .map((lv, wiIdx) => {
                const idx = wi * 4 + wiIdx;
                const locked = idx > s.unlocked;
                const chest = isChestLevel(lv, idx);
                return `
              <button class="lv-btn ${chest ? "hard" : ""} ${
                  s.cleared[lv.id] ? "done" : ""
                } ${locked ? "locked" : ""}" data-act="open" data-id="${lv.id}">
                <span class="n">${locked ? LOCK_ICON : Number(lv.id)}</span>
                <span class="d">${chest ? t("levels.chest") : `${lv.size}×${lv.size}`}</span>
              </button>`;
              })
              .join("")}
          </div>`
          )
          .join("")}
      </div>
    </div>`;
  startStaminaClock();
  syncGameplay();
}

/* ------------------------------ 棋盘 ------------------------------ */
function screenPlay(id, opts = {}) {
  const level = byId.get(id) || LEVELS[0];
  const idx = LEVELS.indexOf(level);
  const limit = timeLimitOf(level);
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
      setTimeout(() => openMilk(t("milk.needTitle")), 60);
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
    freeHint: (resumed ? !!(s.run && s.run.freeHint) : true) && S.hasFreeHint(level.id),
    startedAt: Date.now(),
  };

  app.innerHTML = `
    <div class="screen play">
      <div class="topbar">
        <button class="icon-btn" data-act="back" aria-label="${t("common.back")}">‹</button>
        <div class="title">${stageTitleHTML(level, idx)}</div>
        <div class="timer" data-timer>${clockText(board.timeLeft)}</div>
        <div class="hearts" data-hearts></div>
        <button class="icon-btn" data-act="rules" aria-label="${t("play.rulesAria")}">?</button>
        ${soundBtnHTML()}
      </div>
      <div class="notice">
        <div class="rule-line">${t("play.ruleLine", { animal: animal() })}</div>
        <div class="status"><span>${statusLine(level)}</span><span data-prog></span></div>
      </div>
      <div class="board-wrap">
        <div class="board">
          <div class="grid" data-grid></div>
        </div>
      </div>
      <div class="dock">
        <button data-act="clear">${t("dock.clear")}<span class="k">${t("dock.clearHint")}</span></button>
        <button data-act="hint">${t("dock.hint")}<span class="k" data-hint-cost></span></button>
        ${
          adsOn()
            ? `<button data-act="reveal">${t("dock.reveal")}<span class="k">${t("dock.revealHint")}</span></button>`
            : ""
        }
        <button data-act="hypo">${t("dock.hypo")}<span class="k">${t("dock.hypoHint")}</span></button>
        ${
          tutorial
            ? ""
            : `<button data-act="lens">${t("item.lens")}<span class="k">${LENS_COST}</span></button>
        <button data-act="shield">${t("item.shield")}<span class="k" data-shield-cost>${SHIELD_COST}</span></button>`
        }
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
  syncGameplay();
}

/** 棋盘上方那行小字：只保留干净的尺寸信息 */
function statusLine(level) {
  const size = `${level.size}×${level.size}`;
  return isChestLevel(level) ? `${t("levels.chest")} · ${size}` : size;
}

function buildBoard() {
  const { level } = game;
  const n = level.size;
  const colors = assignColors(n, level.regions);
  const grid = app.querySelector("[data-grid]");
  grid.innerHTML = level.regions
    .map((g, i) => `<div class="cell" data-i="${i}" style="--tint:${colors.get(g)}"></div>`)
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
  const wide = window.innerWidth >= 760;
  const availW = wrap.clientWidth - 32;
  const availH = wrap.clientHeight - 12;
  const avail = Math.min(availW, availH);
  // 桌面 16:9 放大上限，手机保持原先的紧凑尺寸
  const cap = n >= 10 ? (wide ? 48 : 30) : n <= 5 ? (wide ? 118 : 999) : 999;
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
  if (prog) prog.textContent = t("play.progress", { n: b.catsCount, total: n });

  updateTimer(b.timeLeft);

  const hintCost = app.querySelector("[data-hint-cost]");
  if (hintCost) hintCost.textContent = hintCostText();

  const shieldBtn = app.querySelector('[data-act="shield"]');
  if (shieldBtn) {
    shieldBtn.classList.toggle("on", b.shield > 0);
    const k = shieldBtn.querySelector("[data-shield-cost]");
    if (k) k.textContent = b.shield > 0 ? t("item.shieldOn") : String(SHIELD_COST);
  }

  const hypoBtn = app.querySelector('[data-act="hypo"]');
  if (hypoBtn) hypoBtn.classList.toggle("on", b.hypo);

  const notice = app.querySelector(".rule-line");
  if (notice) {
    notice.innerHTML = b.hypo
      ? t("play.hypoLine")
      : t("play.ruleLine", { animal: animal() });
  }
}

function updateTimer(left) {
  const el = app.querySelector("[data-timer]");
  if (!el) return;
  el.textContent = clockText(left);
  el.classList.toggle("warn", left <= 30);
}

/* ------------------------------ 平台生命周期 ------------------------------ */
/** 弹窗 / 广告 / 离开棋盘时暂停玩法上报；同一帧内多次调用只结算一次最终状态 */
function syncGameplay() {
  if (syncQueued) return;
  syncQueued = requestAnimationFrame(() => {
    syncQueued = 0;
    const playing = !!game && !game.board.done && !app.querySelector(".overlay, .help-layer");
    if (playing && !document.hidden) host.gameplayStart();
    else host.gameplayStop();
  });
}

/* ------------------------------ 计时 ------------------------------ */
function startClock() {
  stopClock();
  if (!game) return;
  if (game.level.id === TUTORIAL_ID) return; // 第 1 关新手引导关暂停计时，避免新玩家超时
  clock = setInterval(() => {
    if (!game || game.board.done || tut) return;
    if (app.querySelector(".overlay, .help-layer")) return; // 弹窗 / 说明卡打开时暂停倒计时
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
function hideToast() {
  const el = app.querySelector("[data-toast]");
  if (el) el.classList.remove("on");
  clearTimeout(toastTimer);
}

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
    else toast(t("toast.poolDone"));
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
    toast(res.absorbed ? t("toast.shielded") : t("toast.nobody"));
    if (!game.tutorial) persistRun();
    if (b.hearts <= 0 && !res.absorbed && !game.tutorial) setTimeout(showRevive, 380);
  }
}

function hintCostText() {
  const src = hintSource({ free: game && game.freeHint, stock: S.hintStock(), ads: adsOn() });
  if (src === "free") return t("dock.hintFree");
  if (src === "stock") return t("dock.hintStock", { n: S.hintStock() });
  if (src === "ad-or-coin") return t("dock.hintPay");
  return t("dock.hintCoin", { cost: HINT_COIN_COST });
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
  app.querySelectorAll(".help-layer").forEach((n) => n.remove());
  syncGameplay();
}

/**
 * 「怎么玩」说明：挂进 .board-wrap 里，只盖棋盘那一块。
 * 顶栏的倒计时/爱心、棋盘上方的规则条、底部操作栏都完整露在外面，
 * 位置随棋盘区域自适应，不用量尺寸也不用管横竖屏。
 */
function showHelp(title, body, foot = "") {
  closeHint();
  const wrap = app.querySelector(".board-wrap");
  if (!wrap) return;
  const el = document.createElement("div");
  el.className = "help-layer";
  el.innerHTML = `
    <div class="help-card" role="dialog" aria-modal="true">
      <div class="hc-head"><b>${title}</b><button class="close" data-act="close-hint">×</button></div>
      <div class="hc-body">${body}</div>
      ${foot ? `<div class="hc-foot">${foot}</div>` : ""}
    </div>`;
  // 点卡片外的暗色区域关闭；点卡片本身不关
  el.addEventListener("click", (e) => {
    if (e.target === el) closeHint();
  });
  wrap.appendChild(el);
  // 说明卡是模态：期间暂停玩法状态（Poki / CrazyGames 要求弹窗时 gameplayStop）
  syncGameplay();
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
      showHint(t("hint.deadTitle"), t("hint.deadBody"));
      return;
    }
    if (!game.tutorial) persistRun();
    showHint(t("hint.hintTitle"), t("hint.hintBody", { animal: animal() }));
    if (res.solved) win();
  } else {
    b.marks.add(d.cell);
    b.drafts.delete(d.cell);
    b.towels.delete(d.cell);
    paintCell(d.cell);
    if (!game.tutorial) persistRun();
    showHint(t("hint.markTitle"), `<p>${t(`why.${reasonOf(game.level, b.cats, d.cell)}`, { animal: animal() })}</p>`);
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
    t("hint.revealTitle"),
    t("hint.revealBody", {
      r: Math.floor(i / game.level.size) + 1,
      c: (i % game.level.size) + 1,
    })
  );
  if (res.solved) win();
}

function useHint() {
  if (!game || game.board.done) return;
  const src = hintSource({ free: game.freeHint, stock: S.hintStock(), ads: adsOn() });
  if (src === "free") {
    game.freeHint = false;
    S.useFreeHint(game.level.id);
    paintAll();
    doHint();
    return;
  }
  if (src === "stock") {
    if (!S.spendHintStock()) return;
    paintAll();
    doHint();
    return;
  }
  openHintPay(src === "ad-or-coin");
}

/** 库存空了：看广告，或者花 30 金币。没有广告通道时只显示金币。 */
function openHintPay(withAd) {
  const coin = `<button class="${withAd ? "" : "cta"}" data-act="hint-coin">${t("hint.payCoin", { cost: HINT_COIN_COST })}</button>`;
  const later = `<button data-act="close">${t("ad.later")}</button>`;
  const el = modal(
    `<h3>${t("hint.payTitle")}</h3>
     <p>${t("hint.payBody", { cost: HINT_COIN_COST })}</p>
     ${
       withAd
         ? `<button class="cta" data-act="hint-ad">${t("hint.payAd")}</button>
            <div class="sub-actions">${coin}${later}</div>`
         : `${coin}<div class="sub-actions">${later}</div>`
     }`,
    { name: "hint-pay", dismiss: true }
  );
  const adBtn = el.querySelector('[data-act="hint-ad"]');
  if (adBtn)
    adBtn.addEventListener("click", () => {
      closeOverlays();
      askAd("hint", t("ad.reward.hint"), () => doHint());
    });
  el.querySelector('[data-act="hint-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(HINT_COIN_COST)) {
      toast(t("toast.noCoins"));
      return;
    }
    closeOverlays();
    doHint();
  });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

/** 放大镜：花金币，立刻放对一只。同色块其余格子走 place() 的锁定叉。 */
function useLens() {
  if (!game || game.board.done || game.tutorial) return;
  const i = nextCat(game.level, game.board.cats);
  if (i < 0) {
    toast(t("toast.lensNone"));
    return;
  }
  if (!S.spendCoins(LENS_COST)) {
    toast(t("toast.noCoins"));
    return;
  }
  const res = game.board.place(i);
  if (res.kind !== PLACE.RIGHT) {
    S.addCoins(LENS_COST);
    return;
  }
  paintAll();
  persistRun();
  if (res.solved) win();
  else toast(t("toast.lens"));
}

/** 防滑护盾：花金币，本关第一次放错不扣心，红叉照打。 */
function useShield() {
  if (!game || game.board.done || game.tutorial) return;
  if (game.board.shield > 0) {
    toast(t("toast.shieldOn"));
    return;
  }
  if (!S.spendCoins(SHIELD_COST)) {
    toast(t("toast.noCoins"));
    return;
  }
  game.board.armShield();
  paintAll();
  persistRun();
  toast(t("toast.shield"));
}

function useReveal() {
  if (!adsOn()) {
    toast(t("toast.adsOff"));
    return;
  }
  askAd("reveal", t("ad.reward.reveal", { animal: animal() }), () => doReveal());
}

/* ------------------------------ 弹窗 ------------------------------ */
function closeOverlays() {
  app.querySelectorAll(".overlay:not([data-ad])").forEach((n) => n.remove());
  // 关掉弹窗就回到可玩状态；与 modal() 里的调用同一帧合并，不会多报一次
  syncGameplay();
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
  syncGameplay();
  return el;
}

async function askAd(scene, rewardText, onOk) {
  if (!adsOn()) {
    toast(t("toast.adsOff"));
    return;
  }
  const mock = adAdapter.mode === "mock";
  const el = modal(
    `<h3>${t("ad.title", { reward: rewardText })}</h3>
     <p>${t("ad.body")}</p>
     ${mock ? `<div class="tiny">${t("ad.mock", { sec: adAdapter.mockSeconds })}</div>` : ""}
     <button class="cta" data-act="ad-ok">${t("ad.cta")}</button>
     <div class="sub-actions"><button data-act="close">${t("ad.later")}</button></div>`,
    { name: "ask-ad", dismiss: true }
  );
  el.querySelector('[data-act="ad-ok"]').addEventListener("click", async () => {
    closeOverlays();
    const ok = await adAdapter.showRewarded(scene);
    syncGameplay();
    if (ok && onOk) onOk();
    if (!ok) toast(t("toast.adFail"));
  });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

/** 体力不足 / 主动点牛奶：金币或广告换体力 */
function openMilk(title) {
  const s = S.regen();
  const el = modal(
    `<h3>${title || t("milk.title")}</h3>
     <p>${t("milk.body", { stamina: s.stamina, max: MAX_STAMINA, coins: s.coins, gain: MILK_GAIN, cost: ENTER_COST })}</p>
     <button class="cta" data-act="milk-coin">${t("milk.buy", { cost: MILK_COST })}</button>
     <div class="sub-actions">
       ${adsOn() ? `<button data-act="milk-ad">${t("milk.ad")}</button>` : ""}
       <button data-act="close">${t("milk.quit")}</button>
     </div>`,
    { name: "milk", dismiss: true }
  );
  el.querySelector('[data-act="milk-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(MILK_COST)) {
      toast(t("toast.noCoins"));
      return;
    }
    const got = S.gainStamina(MILK_GAIN);
    closeOverlays();
    toast(got > 0 ? t("toast.stamina", { n: got }) : t("toast.staminaFull"));
    refreshScreen();
  });
  const adBtn = el.querySelector('[data-act="milk-ad"]');
  if (adBtn)
    adBtn.addEventListener("click", async () => {
      closeOverlays();
      const ok = await adAdapter.showRewarded("milk");
      syncGameplay();
      if (!ok) return;
      const got = S.gainStamina(MILK_GAIN);
      toast(got > 0 ? t("toast.stamina", { n: got }) : t("toast.staminaFull"));
      refreshScreen();
    });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

/** 看广告领金币 */
async function watchForCoins() {
  const ok = await adAdapter.showRewarded("coins");
  syncGameplay();
  if (!ok) {
    toast(t("toast.adFail"));
    return;
  }
  S.addCoins(AD_COIN_REWARD);
  toast(t("toast.coins", { n: AD_COIN_REWARD }));
  if (!game) refreshScreen();
}

/** 时间到：续时 / 重开 */
function showTimeout() {
  const b = game.board;
  const stage = stageName(game.level, game.index);
  const el = modal(
    `<h3>${t("timeout.title")}</h3>
     <p>${t("timeout.body", { name: stage, n: b.n - b.catsCount, animal: animal(), sec: EXTEND_SECONDS })}</p>
     ${
       adsOn()
         ? `<button class="cta" data-act="t-ad">${t("timeout.ad", { sec: EXTEND_SECONDS })}</button>
            <div class="sub-actions">
              <button data-act="t-coin">${t("timeout.coin", { cost: EXTEND_COST })}</button>
              <button data-act="t-restart">${t("timeout.restart", { cost: ENTER_COST })}</button>
            </div>`
         : `<button class="cta" data-act="t-coin">${t("timeout.coin", { cost: EXTEND_COST })}</button>
            <div class="sub-actions">
              <button data-act="t-restart">${t("timeout.restart", { cost: ENTER_COST })}</button>
            </div>`
     }
     <div class="sub-actions"><button data-act="quit">${t("timeout.quit")}</button></div>`,
    { name: "timeout", dismiss: false }
  );

  const extend = (seconds) => {
    b.addTime(seconds);
    closeOverlays();
    updateTimer(b.timeLeft);
    persistRun();
    startClock();
    toast(t("toast.timeAdded", { n: seconds }));
    syncGameplay();
  };

  const adBtn = el.querySelector('[data-act="t-ad"]');
  if (adBtn)
    adBtn.addEventListener("click", async () => {
      const ok = await adAdapter.showRewarded("timeout");
      if (ok) extend(EXTEND_SECONDS);
      else toast(t("toast.adFailTime"));
    });
  el.querySelector('[data-act="t-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(EXTEND_COST)) {
      toast(t("toast.noCoins"));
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
     <h3>${t("revive.title")}</h3>
     <p>${t("revive.body")}</p>
     ${
       adsOn()
         ? `<button class="cta" data-act="r-ad">${t("revive.ad")}</button>
            <div class="sub-actions">
              <button data-act="r-coin">${t("revive.coin", { cost: REVIVE_COST })}</button>
              <button data-act="quit">${t("revive.quit")}</button>
            </div>`
         : `<button class="cta" data-act="r-coin">${t("revive.coin", { cost: REVIVE_COST })}</button>
            <div class="sub-actions"><button data-act="quit">${t("revive.quit")}</button></div>`
     }
     <div class="tiny">${t("revive.tiny")}</div>`,
    { name: "revive", dismiss: false }
  );

  const revive = () => {
    game.board.revive();
    paintAll();
    closeOverlays();
    persistRun();
    if (!clock) startClock();
    toast(t("toast.revived"));
    syncGameplay();
  };

  const adBtn = el.querySelector('[data-act="r-ad"]');
  if (adBtn)
    adBtn.addEventListener("click", async () => {
      const ok = await adAdapter.showRewarded("revive");
      if (ok) revive();
      else toast(t("toast.adFailRevive"));
    });
  el.querySelector('[data-act="r-coin"]').addEventListener("click", () => {
    if (!S.spendCoins(REVIVE_COST)) {
      toast(t("toast.noCoins"));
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
    openMilk(t("milk.needTitle"));
    return;
  }
  closeOverlays();
  stopClock();
  screenPlay(game.level.id, { restart: true });
}

/** 关卡标题统一只保留干净格式：第 64 关 · 7×7 / Stage 64 · 7×7 等 */
function stageName(level, idx) {
  const base = t("play.stage", { n: idx + 1, size: level.size });
  return isChestLevel(level) ? `${base} · ${t("levels.chest")}` : base;
}

/** 顶栏标题：尺寸单独成段，窄屏靠 CSS 隐掉（棋盘上方已经有 11×11，不必挤在这里） */
function stageTitleHTML(level, idx) {
  return (
    `<span class="tname">${t("play.level", { n: idx + 1 })}</span>` +
    `<span class="tsize"> · ${level.size}×${level.size}</span>`
  );
}

/* ------------------------------ 通关 ------------------------------ */
function win() {
  if (!game || !game.board.done) return;
  audio.playSfx("win");
  // 教程只是演示，不发奖励也不写进度
  if (game.tutorial) {
    stopClock();
    toast(t("toast.tutDone"));
    syncGameplay();
    return;
  }
  stopClock();
  hideToast();
  const level = game.level;
  const elapsed = Date.now() - game.startedAt;
  const { reward, coins } = S.clearLevel(level.id, level, elapsed);
  const idx = game.index;
  const isLast = idx >= LEVELS.length - 1;
  const next = LEVELS[Math.min(idx + 1, LEVELS.length - 1)].id;

  const offerDouble = victoryAdDoubleOffered(adsOn());
  const el = modal(
    `${artImg(skin().win, "art")}
     <h3>${t("win.title")}</h3>
     <p data-win-body>${t("win.body", { name: stageName(level, idx), time: clockText(elapsed / 1000), coins: reward, total: coins })}</p>
     <button class="cta" data-act="next">${isLast ? t("win.levels") : t("win.next")}</button>
     ${offerDouble ? `<button class="cta ad-double" data-act="win-double">${t("win.adDouble")}</button>` : ""}
     <div class="sub-actions">
       <button data-act="again">${t("win.again", { cost: ENTER_COST })}</button>
       <button data-act="pick">${t("win.pick")}</button>
     </div>`,
    { name: "victory", dismiss: false }
  );

  // 落子发生在 pointerup 里，弹窗必须马上出现。浏览器随后补发的 click
  // 会按新布局命中测试，手指若压在按钮区域上就会直接进下一关。这里吃掉那一下。
  bindVictoryClickGuard(el);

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
  const doubleBtn = el.querySelector('[data-act="win-double"]');
  if (doubleBtn)
    doubleBtn.addEventListener("click", async () => {
      if (doubleBtn.disabled) return;
      doubleBtn.disabled = true;
      const ok = await adAdapter.showRewarded("win");
      syncGameplay();
      if (!ok) {
        doubleBtn.disabled = false;
        toast(t("toast.adFail"));
        return;
      }
      const extra = adDoubleBonus(reward);
      const total = S.addCoins(extra);
      const body = el.querySelector("[data-win-body]");
      if (body) {
        body.innerHTML = t("win.body", {
          name: stageName(level, idx),
          time: clockText(elapsed / 1000),
          coins: reward + extra,
          total,
        });
      }
      doubleBtn.textContent = t("win.adDoubleDone");
      toast(t("toast.coins", { n: extra }));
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
          <b>${skinName(sk)}</b>
          <p>${skinDesc(sk)}</p>
        </div>
        <div class="act">
          ${
            owned
              ? on
                ? `<span class="tagline">${t("skins.using")}</span>`
                : `<button class="primary" data-act="wear" data-skin="${sk.id}">${t("skins.wear")}</button>`
              : `${adsOn() ? `<button data-act="ad-skin" data-skin="${sk.id}">${t("skins.ad")}</button>` : ""}
                 <button data-act="buy-skin" data-skin="${sk.id}">${t("skins.buy", { n: sk.price })}</button>`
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
      <div class="sh-head"><b>${t("skins.title")}</b><span class="coins">${t("skins.coins", { n: s.coins })}</span><button class="close" data-act="close">×</button></div>
      <div class="sh-sub">${t("skins.sub", { animal: animal() })}</div>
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
        syncGameplay();
        if (!ok) {
          toast(t("toast.adFail"));
          return;
        }
        S.unlockSkin(id);
        S.setSkin(id);
        refreshScreen();
        openSkins();
        toast(t("toast.skinOn"));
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
        toast(t("toast.noCoins"));
      }
    }
  });
  app.appendChild(el);
  syncGameplay();
}

/* ------------------------------ 教程 ------------------------------ */
function startTutorial() {
  tut = { step: 1 };
  renderTutorial();
}

// 教程高亮：一行 → 一列 → 同色池 → 八向邻居 → 假设模式
function tutorialCells(step) {
  const n = game.level.size;
  if (step === 1) return Array.from({ length: n }, (_, c) => c); // 第 0 行
  if (step === 2) return Array.from({ length: n }, (_, r) => r * n); // 第 0 列
  if (step === 3) {
    return game.level.regions.map((g, i) => (g === game.level.regions[0] ? i : -1)).filter((i) => i >= 0);
  }
  if (step === 4) {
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
  if (hypo) hypo.classList.toggle("lit", tut.step === TUT_STEPS);

  // 教程固定用水豚演示，文案不跟皮肤变（物种名仍按语言翻译）
  const copy = [t(`tut.${tut.step}.main`, { animal: animal() }), t(`tut.${tut.step}.sub`, { animal: animal() })];

  const card = document.createElement("div");
  card.className = "tut-card";
  card.innerHTML = `
    <div class="txt">${copy[0]}<i>${copy[1]}</i></div>
    <button data-act="tut-next">${tut.step === TUT_STEPS ? t("tut.start") : t("tut.next")}</button>`;
  app.querySelector(".screen").appendChild(card);
}

function nextTutorial() {
  if (!tut) return;
  if (tut.step < TUT_STEPS) {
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
  toast(t("toast.tutStart"));
  syncGameplay();
}

/* ------------------------------ 路由 ------------------------------ */
function route() {
  closeOverlays();
  closeLangMenus();
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
  stopClock();
  host.gameplayStop();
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
  if (!btn) {
    closeLangMenus();
    return;
  }
  const act = btn.dataset.act;
  // 静音键自己不出声（刚关掉时也没声可出），语言菜单也不出声
  if (act !== "mute" && act !== "lang" && act !== "lang-menu") audio.playSfx("button");
  if (act !== "lang" && act !== "lang-menu") closeLangMenus();

  if (act === "start") {
    if (!S.tutorialDone()) {
      tutPending = true;
      location.hash = `#/play/${TUTORIAL_ID}`;
      return;
    }
    const id = S.nextId();
    if (!S.canPlay()) {
      openMilk(t("milk.needTitle"));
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
      toast(t("toast.locked"));
      return;
    }
    if (!S.canPlay()) {
      openMilk(t("milk.needTitle"));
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
    toast(t("toast.cleared"));
  } else if (act === "hint") {
    if (game && !game.board.done) useHint();
  } else if (act === "lens") {
    useLens();
  } else if (act === "shield") {
    useShield();
  } else if (act === "reveal") {
    if (game && !game.board.done) useReveal();
  } else if (act === "hypo") {
    if (!game || game.board.done) return;
    game.board.hypo = !game.board.hypo;
    paintAll();
    persistRun();
    toast(game.board.hypo ? t("toast.hypoOn") : t("toast.hypoOff"));
  } else if (act === "rules") {
    // 「怎么玩」只盖棋盘区域，不挡顶栏计时/爱心，也不压规则条
    showHelp(t("hint.howTitle"), t("hint.howBody", { animal: animal() }), t("hint.bgm"));
  } else if (act === "close-hint") {
    closeHint();
  } else if (act === "tut-next") {
    nextTutorial();
  } else if (act === "mute") {
    audio.toggleMute();
    syncSoundBtn();
    audio.playSfx("button");
  } else if (act === "lang-menu") {
    toggleLangMenu(btn);
  } else if (act === "lang") {
    setLang(btn.dataset.lang);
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

// 离开页面（切后台）时把倒计时挂起，回来再续上，避免后台把时间耗光。
// 音乐和音效不在这里停：audio.js 会在页面不可见时暂停 BGM 并 suspend AudioContext。
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    host.gameplayStop();
    if (game && !game.board.done && !tut) stopClock();
    return;
  }
  if (!game || game.board.done || tut) return;
  if (!app.querySelector(".overlay")) startClock();
  syncGameplay();
});

// iOS Safari 双指 / 双击缩放的最后一层兜底：连点棋盘也不会把画面放大
["gesturestart", "gesturechange", "gestureend"].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false })
);
document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });

// Esc 关闭「怎么玩」/提示卡（桌面玩家习惯）
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeHint();
});

// 手机浏览器（尤其 iOS Safari）不给自动播放：必须在用户手势里恢复 AudioContext。
// 每次触摸/点击都试一次，内部幂等——第一次失败（音频还没缓冲好）下次还能成。
const kickAudio = () => audio.unlock();
["pointerdown", "touchstart", "keydown"].forEach((ev) =>
  window.addEventListener(ev, kickAudio, { passive: true, capture: true })
);

applyDocumentLang();
route();
// Poki / CrazyGames 的 SDK 可能比主脚本晚注入：初始化完再刷一次首页，
// 让「看广告」入口按真实环境出现或隐藏；同时把 init 期间被挡下的 gameplayStart 补上。
const adsBeforeInit = adsOn();
host.init().then(() => {
  if (!game && adsOn() !== adsBeforeInit) refreshScreen();
  syncGameplay();
});

// SDK 后注入时 host 会补跑一次 init（只补一次）并通知这里：
// 首页的「看广告」入口要跟着出现/隐藏，别停在「没有广告」的旧画面。
host.onEnvChange(() => {
  if (!game) refreshScreen();
  syncGameplay();
});
