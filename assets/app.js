// 水豚泡汤 · 界面层（原生 ES 模块，无构建）
import { LEVELS } from "./levels.js";
import * as E from "./engine.js";
import * as S from "./store.js";
import { triggerRewardedAd } from "./ads.js";

const ART = "./public/assets/theme/";
const app = document.getElementById("app");
const byId = new Map(LEVELS.map((l) => [l.id, l]));
const TUTORIAL_ID = "001";

let game = null;
let tut = null;
let lastTap = { i: -1, t: 0 };
let drag = null;
let toastTimer = 0;
let tutPending = false;

const pad = (n) => String(n).padStart(3, "0");
const skin = () => S.SKINS.find((s) => s.id === S.get().skin) || S.SKINS[0];
const skinFile = () => skin().file;
// 皮肤大图：文件存在就用它；万一缺图，onerror 换成该皮肤的棋子图放大顶上
const artImg = (file, cls) => `<img class="${cls}" src="${ART}${file}" data-fb="${skinFile()}" alt="" />`;
const fmt = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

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

/* ------------------------------ 首页 ------------------------------ */
function screenHome() {
  game = null;
  tut = null;
  const done = S.clearedCount();
  app.innerHTML = `
    <div class="screen home">
      <div class="brand">CAPYBARA ONSEN</div>
      ${artImg(skin().home, "hero")}
      <h1>水豚<span>泡汤</span></h1>
      <p class="desc">一人一池 · <b>怕挤别挨着</b></p>
      <p class="desc">每行、每列、每块温泉池，只泡 1 只水豚</p>
      <div class="spacer"></div>
      <button class="btn" data-act="start">开 始 泡 汤</button>
      <div class="row2">
        <button class="mini" data-act="skins"><img src="${ART}btn-skin-shop.png" alt="" />皮肤衣柜</button>
        <button class="mini" data-act="levels">选 关</button>
      </div>
      <div class="meta">已通关 ${done} / 100 · 金币 ${S.get().coins}</div>
    </div>`;
  bindArtFallback(app);
}

/** 换肤后首页大图要立刻跟着换，不用等下一次路由 */
function refreshHome() {
  const hash = location.hash.replace(/^#/, "") || "/home";
  if (hash === "/home") screenHome();
}

/* ------------------------------ 选关 ------------------------------ */
function screenLevels() {
  game = null;
  const cleared = S.get().cleared;
  const waves = [];
  for (let i = 0; i < LEVELS.length; i += 4) waves.push(LEVELS.slice(i, i + 4));
  app.innerHTML = `
    <div class="screen">
      <div class="head">
        <button class="icon-btn" data-act="home">‹</button>
        <h2>选 关</h2>
        <div class="sub">已通关 ${S.clearedCount()} / 100</div>
      </div>
      <div class="levels">
        ${waves
          .map(
            (w, wi) => `
          <div class="wave"><span class="tag">第 ${wi + 1} 组</span><span class="rule"></span></div>
          <div class="grid-lv">
            ${w
              .map(
                (lv) => `
              <button class="lv-btn ${lv.difficulty === "困难" ? "hard" : ""} ${
                  cleared[lv.id] ? "done" : ""
                }" data-act="open" data-id="${lv.id}">
                <span class="n">${Number(lv.id)}</span>
                <span class="d">${lv.difficulty}</span>
              </button>`
              )
              .join("")}
          </div>`
          )
          .join("")}
      </div>
    </div>`;
}

/* ------------------------------ 棋盘 ------------------------------ */
function screenPlay(id, { tutorial = false } = {}) {
  const level = byId.get(id) || LEVELS[0];
  const idx = LEVELS.indexOf(level);
  game = {
    level,
    cats: new Set(),
    marks: new Set(),
    drafts: new Set(),
    towels: new Set(),
    hearts: 3,
    hypo: false,
    done: false,
    t0: Date.now(),
    freeHint: S.hasFreeHint(level.id),
  };
  app.innerHTML = `
    <div class="screen play">
      <div class="topbar">
        <button class="icon-btn" data-act="back">‹</button>
        <div class="title">第 ${idx + 1} 关 · ${level.size}×${level.size}</div>
        <div class="grow"></div>
        <div class="hearts" data-hearts></div>
        <button class="icon-btn" data-act="rules" aria-label="玩法">?</button>
      </div>
      <div class="notice">
        <div class="rule-line">每行 · 每列 · 每块，只留 <b>1 只</b> 水豚</div>
        <div class="status"><span>${level.name} · ${level.difficulty}</span><span data-prog></span></div>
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

  buildBoard();
  layoutBoard();
  paintAll();
  if (tutorial) startTutorial();
}

function buildBoard() {
  const { level } = game;
  const n = level.size;
  const colors = E.assignColors(n, level.regions);
  const grid = app.querySelector("[data-grid]");
  grid.innerHTML = level.regions
    .map(
      (g, i) =>
        `<div class="cell" data-i="${i}" style="background-color:${colors.get(g)}"></div>`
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
  // 底座内边距 8px、1px 描边（两侧共 2px）、格子间隙 3px
  const pad = 8;
  const rim = 2;
  const gap = 3;
  const availW = wrap.clientWidth - 32;
  const availH = wrap.clientHeight - 12;
  const inner = Math.min(availW, availH) - 2 * pad - rim - (n - 1) * gap;
  // 关键：格子尺寸只由棋盘可用区域决定，提示卡开合、标记多少都不会改动它。
  // 10×10 封顶 30px，再大就挤到底栏了。
  const cap = n >= 10 ? 30 : 999;
  const cell = Math.max(18, Math.min(cap, Math.floor(inner / n)));
  const size = cell * n + (n - 1) * gap + 2 * pad + rim;
  board.style.setProperty("--cell", `${cell}px`);
  board.style.setProperty("--gap", `${gap}px`);
  board.style.setProperty("--pad", `${pad}px`);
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
  if (!el) return;
  if (game.cats.has(i)) el.innerHTML = `<img class="piece" src="${ART}${skinFile()}" alt="" />`;
  else if (game.drafts.has(i)) el.innerHTML = `<img class="draft dot" src="${ART}draft-dot.png" alt="" />`;
  else if (game.towels.has(i)) {
    el.innerHTML = `<img class="draft towel" src="${ART}mark-towel.png" alt="" />`;
    // 毛巾素材还没放进来时，用实心圆圈占位，不留空
    const img = el.querySelector("img");
    const fallback = () => {
      if (!img.isConnected) return;
      img.remove();
      el.innerHTML = `<span class="towel-fallback"></span>`;
    };
    img.addEventListener("error", fallback);
    if (img.complete && img.naturalWidth === 0) fallback();
  } else if (game.marks.has(i)) el.innerHTML = `<span class="x"></span>`;
  else el.innerHTML = "";
}

function paintAll() {
  const n = game.level.size;
  for (let i = 0; i < n * n; i++) paintCell(i);
  const hearts = app.querySelector("[data-hearts]");
  if (hearts) {
    hearts.innerHTML = Array.from({ length: 3 })
      .map((_, k) => `<img src="${ART}${k < game.hearts ? "heart-full" : "heart-empty"}.png" alt="" />`)
      .join("");
  }
  const prog = app.querySelector("[data-prog]");
  if (prog) prog.textContent = `${game.cats.size} / ${n} 只`;
  const hintCost = app.querySelector("[data-hint-cost]");
  if (hintCost) hintCost.textContent = game.freeHint ? "本关免费 1 次" : "看广告";
  const hypoBtn = app.querySelector('[data-act="hypo"]');
  if (hypoBtn) hypoBtn.classList.toggle("on", game.hypo);
  const notice = app.querySelector(".rule-line");
  if (notice) {
    notice.innerHTML = game.hypo
      ? `点一下<em>虚线圆</em>，点两下<em>毛巾</em>，点三下<em>清空</em>`
      : `每行 · 每列 · 每块，只留 <b>1 只</b> 水豚`;
  }
}

/* ------------------------------ 交互 ------------------------------ */
function toast(msg) {
  const el = app.querySelector("[data-toast]");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 1500);
}

function toggleMark(i) {
  if (game.cats.has(i)) return;
  game.drafts.delete(i);
  game.towels.delete(i);
  if (game.marks.has(i)) game.marks.delete(i);
  else game.marks.add(i);
  paintCell(i);
}

/** 假设模式：同格子按「虚线圆 → 毛巾 → 清空」循环，连点两下自然就是毛巾 */
function cycleDraft(i) {
  if (game.cats.has(i)) return;
  game.marks.delete(i);
  if (game.drafts.has(i)) {
    game.drafts.delete(i);
    game.towels.add(i);
  } else if (game.towels.has(i)) {
    game.towels.delete(i);
  } else {
    game.drafts.add(i);
  }
  paintCell(i);
}

function placeCat(i) {
  if (game.done) return;
  if (game.cats.has(i)) {
    game.cats.delete(i);
    paintCell(i);
    paintAll();
    return;
  }
  game.marks.delete(i);
  game.drafts.delete(i);
  game.towels.delete(i);
  const why = E.conflictOf(game.level, game.cats, i);
  if (why) {
    game.hearts -= 1;
    const el = cellAt(i);
    el.classList.add("shake");
    setTimeout(() => el.classList.remove("shake"), 340);
    paintCell(i);
    paintAll();
    toast(
      why === "near"
        ? "挨太近啦，八向都不能相邻"
        : why === "row"
        ? "这一行已经有水豚了"
        : why === "col"
        ? "这一列已经有水豚了"
        : "这块温泉池已经有水豚了"
    );
    if (game.hearts <= 0) setTimeout(showRevive, 380);
    return;
  }
  game.cats.add(i);
  paintCell(i);
  paintAll();
  if (E.isSolved(game.level, game.cats)) win();
}

function tap(i) {
  if (!game || game.done) return;
  if (game.hypo) {
    cycleDraft(i);
    return;
  }
  toggleMark(i);
  const now = Date.now();
  if (lastTap.i === i && now - lastTap.t < 320) {
    lastTap = { i: -1, t: 0 };
    game.marks.delete(i);
    placeCat(i);
  } else {
    lastTap = { i, t: now };
  }
}

/** 滑动时给一个格子落标记：只想加不想减，滑过已标记的格子保持原样 */
function dragMark(i) {
  if (!game || game.cats.has(i)) return;
  if (game.hypo) {
    // 滑动只铺虚线圆，不做三态循环，免得一路滑过去把标记擦掉
    if (game.drafts.has(i)) return;
    game.marks.delete(i);
    game.towels.delete(i);
    game.drafts.add(i);
  } else {
    if (game.marks.has(i)) return;
    game.drafts.delete(i);
    game.towels.delete(i);
    game.marks.add(i);
  }
  paintCell(i);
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
    const px2 = parseFloat(getComputedStyle(board).getPropertyValue("--cell")) || 0;
    const gap = parseFloat(getComputedStyle(board).getPropertyValue("--gap")) || 0;
    if (!px2) return -1;
    const step = px2 + gap;
    const c = Math.floor((px - box.left) / step);
    const r = Math.floor((py - box.top) / step);
    if (c < 0 || c >= n || r < 0 || r >= n) return -1;
    return r * n + c;
  }

  // 两次指针采样之间可能跨好几格，沿直线补齐，快速滑动也不漏格
  function walk(from, to, cb) {
    const n = game.level.size;
    const x1 = from % n, y1 = Math.floor(from / n);
    const x2 = to % n, y2 = Math.floor(to / n);
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let s = 0; s <= steps; s++) {
      const t = steps ? s / steps : 0;
      const x = Math.round(x1 + (x2 - x1) * t);
      const y = Math.round(y1 + (y2 - y1) * t);
      cb(y * n + x);
    }
  }

  grid.addEventListener("pointerdown", (e) => {
    if (!game || game.done) return;
    if (e.button > 0) return;
    const i = hit(e.clientX, e.clientY);
    if (i < 0) return;
    drag = { start: i, last: i, moved: false };
    // 手指/鼠标滑出棋盘范围也继续收到事件，不会被当作中断
    try { grid.setPointerCapture(e.pointerId); } catch (err) {}
  });

  grid.addEventListener("pointermove", (e) => {
    if (!drag || !game) return;
    const i = hit(e.clientX, e.clientY);
    if (i < 0 || i === drag.last) return;
    if (!drag.moved) {
      drag.moved = true;
      dragMark(drag.start);
    }
    walk(drag.last, i, dragMark);
    drag.last = i;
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
function showHint(title, body) {
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
  const el = document.createElement("div");
  el.className = "hint-card";
  el.innerHTML = `
    <div class="hc-head"><b>${title}</b><button class="close" data-act="close-hint">×</button></div>
    <div class="hc-body">${body}</div>`;
  app.querySelector(".screen").appendChild(el);
}

function closeHint() {
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
}

function doHint() {
  const d = E.deduce(game.level, game.cats, game.marks);
  if (!d || d.dead) {
    doReveal();
    return;
  }
  if (d.cat) {
    game.cats.add(d.cell);
    game.marks.delete(d.cell);
    game.drafts.delete(d.cell);
    game.towels.delete(d.cell);
    paintCell(d.cell);
    paintAll();
    showHint(
      "这一格可以确定",
      `<p>把已经泡上的水豚排除掉，这一格<b>只剩它</b>能泡。</p><p>先放上去，再顺着它把八邻划掉。</p>`
    );
    if (E.isSolved(game.level, game.cats)) win();
  } else {
    game.marks.add(d.cell);
    game.drafts.delete(d.cell);
    game.towels.delete(d.cell);
    paintCell(d.cell);
    showHint("先划掉这一格", `<p>${E.explain(game.level, game.cats, d.cell)}</p>`);
  }
}

function doReveal() {
  const i = E.nextCat(game.level, game.cats);
  if (i < 0) return;
  game.marks.delete(i);
  game.drafts.delete(i);
  game.towels.delete(i);
  game.cats.add(i);
  paintCell(i);
  paintAll();
  showHint("标出一只", `<p>这一只是对的：<em>第 ${Math.floor(i / game.level.size) + 1} 行，第 ${
    (i % game.level.size) + 1
  } 列</em>。剩下的用排除法慢慢来。</p>`);
  if (E.isSolved(game.level, game.cats)) win();
}

function useHint() {
  if (game.freeHint) {
    game.freeHint = false;
    S.useFreeHint(game.level.id);
    paintAll();
    doHint();
    return;
  }
  askAd("hint", "看一段广告，换一次提示？", () => {
    doHint();
  });
}

function useReveal() {
  askAd("reveal", "看一段广告，直接标出 1 只水豚？", () => doReveal());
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

function askAd(scene, text, onOk) {
  const el = modal(
    `<h3>${text}</h3>
     <p>网页测试阶段用 1.5 秒模拟激励视频<br>不会真的联网，也不会扣费</p>
     <button class="cta" data-act="ad-ok">看 广 告</button>
     <div class="sub-actions"><button data-act="close">先不用</button></div>`,
    { name: "ask-ad", dismiss: true }
  );
  el.querySelector('[data-act="ad-ok"]').addEventListener("click", () => {
    closeOverlays();
    triggerRewardedAd(scene, onOk);
  });
  el.querySelector('[data-act="close"]').addEventListener("click", closeOverlays);
}

function showRevive() {
  const el = modal(
    `${artImg(skin().revive, "art")}
     <h3>水豚被挤出池子啦</h3>
     <p>爱心用完了，不过汤还热着。<br>看一小段广告就能满血继续这一关。</p>
     <button class="cta" data-act="revive">看广告 · 满血复活</button>
     <div class="sub-actions">
       <button data-act="quit">先回首页</button>
     </div>
     <div class="tiny">本关进度会保留到复活后</div>`,
    { name: "revive", dismiss: false }
  );
  el.querySelector('[data-act="revive"]').addEventListener("click", () => {
    closeOverlays();
    triggerRewardedAd("revive", () => {
      game.hearts = 3;
      paintAll();
      toast("满血复活，继续泡汤");
    });
  });
  el.querySelector('[data-act="quit"]').addEventListener("click", () => {
    closeOverlays();
    location.hash = "#/home";
  });
}

function win() {
  if (game.done) return;
  game.done = true;
  const id = game.level.id;
  const fresh = S.markCleared(id, Date.now() - game.t0);
  const idx = LEVELS.indexOf(game.level);
  const isLast = idx >= LEVELS.length - 1;
  const next = LEVELS[Math.min(idx + 1, LEVELS.length - 1)].id;
  const el = modal(
    `${artImg(skin().win, "art")}
     <h3>泡汤完成！</h3>
     <p>${game.level.name} · 用时 ${fmt(Date.now() - game.t0)}${fresh ? " · 金币 +20" : ""}</p>
     <button class="cta" data-act="next">${isLast ? "回到选关" : "下一关"}</button>
     <div class="sub-actions">
       <button data-act="again">再玩一次</button>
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
    screenPlay(id);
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
    const owned = !!s.unlocked[sk.id];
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
      <div class="sh-sub">解锁后，棋盘上的水豚会立刻换装</div>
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
      refreshHome();
      openSkins();
    } else if (ad) {
      const id = ad.dataset.skin;
      closeOverlays();
      triggerRewardedAd("skin", () => {
        S.unlock(id);
        S.setSkin(id);
        refreshHome();
        openSkins();
        toast("换装成功，去棋盘上看看");
      });
    } else if (buy) {
      const id = buy.dataset.skin;
      const sk = S.SKINS.find((x) => x.id === id);
      if (S.spendCoins(sk.price)) {
        S.unlock(id);
        S.setSkin(id);
        refreshHome();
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
    return [center, ...E.neighbors(n)[center]];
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
  const pad = parseFloat(cs.getPropertyValue("--pad")) || 0;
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
    const x = pad + c * stride;
    const y = pad + r * stride;
    const l = x - d0, rt = x + cell + d0;
    const t = y - d0, bt = y + cell + d0;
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
  toast("教程结束，开始泡汤");
}

/* ------------------------------ 路由 ------------------------------ */
function route() {
  closeOverlays();
  app.querySelectorAll(".hint-card").forEach((n) => n.remove());
  const hash = location.hash.replace(/^#/, "") || "/home";
  if (hash.startsWith("/play/")) {
    const id = pad(hash.slice(6));
    screenPlay(id, { tutorial: tutPending && id === TUTORIAL_ID });
    tutPending = false;
    return;
  }
  if (hash === "/levels") return screenLevels();
  screenHome();
}

app.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "start") {
    if (!S.tutorialDone()) {
      // 教程固定在第 1 关，只演示，不写通关
      tutPending = true;
      location.hash = `#/play/${TUTORIAL_ID}`;
    } else {
      location.hash = `#/play/${S.nextLevelId()}`;
    }
  } else if (act === "levels") {
    location.hash = "#/levels";
  } else if (act === "home" || act === "back") {
    location.hash = "#/home";
  } else if (act === "open") {
    location.hash = `#/play/${btn.dataset.id}`;
  } else if (act === "skins") {
    openSkins();
  } else if (act === "clear") {
    if (!game) return;
    game.marks.clear();
    game.drafts.clear();
    game.towels.clear();
    paintAll();
    toast("标记都清干净了");
  } else if (act === "hint") {
    if (game && !game.done) useHint();
  } else if (act === "reveal") {
    if (game && !game.done) useReveal();
  } else if (act === "hypo") {
    if (!game || game.done) return;
    game.hypo = !game.hypo;
    paintAll();
    toast(game.hypo ? "假设模式：虚线圆 → 毛巾 → 清空" : "回到正式模式，双击落子");
  } else if (act === "rules") {
    showHint(
      "怎么泡？",
      "<p>每个<b>温泉池</b>（同色块）、每一行、每一列，都只能泡一只水豚。</p><p>水豚怕挤，<b>八向</b>相邻都不行。拿不准就点「假设」先做草稿。</p>"
    );
  } else if (act === "close-hint") {
    closeHint();
  } else if (act === "tut-next") {
    nextTutorial();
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

// iOS Safari 双指 / 双击缩放的最后一层兜底：连点棋盘也不会把画面放大
["gesturestart", "gesturechange", "gestureend"].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false })
);
document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });

// 棋盘事件在每次进入关卡时重新绑定（DOM 已换）
const origPlay = screenPlay;
screenPlay = function (id, opts) {
  origPlay(id, opts);
  bindBoard();
};

route();
