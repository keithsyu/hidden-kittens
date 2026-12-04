// 平台生命周期适配层（Poki / CrazyGames / 普通网页）
//
// 这一层只管「我现在在哪个平台、什么时候开始/暂停玩法」，
// 广告本身在 ads.js，两者拆开是为了让广告逻辑只关心一遍发奖。
//
// Poki 规范（硬性）：
//   PokiSDK.init() → gameLoadingFinished() 收尾加载；
//   真正可玩时 gameplayStart()，弹窗/广告/暂停必须 gameplayStop()，
//   两者必须成对，绝不能连着触发两次同一状态。
// CrazyGames 同构：SDK.game.gameplayStart() / gameplayStop()，外加 loadingStart/Stop。
//
// 线上页不预置任何外部 SDK 脚本（零外链），SDK 由平台在页面加载后自行注入，
// 所以这里要盯一段时间：一旦 window.PokiSDK / window.CrazyGames.SDK 出现，
// 自动补跑一次 init + 加载完成通知，且全局只补一次。
//
// 所有调用都吞异常：SDK 挂了也不能让游戏停摆。

const noop = () => {};
/** SDK 轮询间隔（只读 window 上的属性，开销可忽略） */
const SDK_POLL_MS = 250;
/** 最多盯 60 秒；超过就认定是普通网页，不再轮询 */
const SDK_WATCH_MS = 60 * 1000;

function findPoki(w) {
  return w && w.PokiSDK && typeof w.PokiSDK.rewardedBreak === "function" ? w.PokiSDK : null;
}

function findCrazy(w) {
  const sdk = w && w.CrazyGames && w.CrazyGames.SDK;
  return sdk && sdk.ad && typeof sdk.ad.requestAd === "function" ? sdk : null;
}

export function detectEnv(w = typeof window !== "undefined" ? window : null) {
  if (findPoki(w)) return "poki";
  if (findCrazy(w)) return "crazygames";
  return "web";
}

export const ENV_LABEL = {
  poki: "Poki",
  crazygames: "CrazyGames",
  web: "Web",
};

function createHost() {
  const win = typeof window !== "undefined" ? window : null;
  let env = detectEnv(win);
  let starting = false; // 正在 init，避免并发
  let readyPromise = null;
  let ready = env === "web";
  let playing = false;
  let inAd = false;
  let lateInited = false; // 已经为「后注入的 SDK」补跑过一次
  let watchTimer = 0;
  let watchSince = 0;
  const log = [];
  const listeners = new Set();

  /** 页面里的 SDK 可能是异步注入的：这次判断是 web 的话，每次调用都重新看一眼 */
  function refresh() {
    if (env === "web") env = detectEnv(win);
    return env;
  }

  function poki() {
    return findPoki(win);
  }
  function crazy() {
    return findCrazy(win);
  }

  function call(fn, label) {
    try {
      fn();
      log.push(label);
    } catch {
      /* SDK 内部报错不影响游戏 */
    }
  }

  function emit() {
    for (const fn of listeners) {
      try {
        fn(env);
      } catch {
        /* 订阅者出错不影响其它人 */
      }
    }
  }

  function sendStart(id) {
    if (id === "poki") {
      const p = poki();
      if (p && typeof p.gameplayStart === "function") call(() => p.gameplayStart(), "gameplayStart");
    } else if (id === "crazygames") {
      const c = crazy();
      if (c && c.game && typeof c.game.gameplayStart === "function")
        call(() => c.game.gameplayStart(), "gameplayStart");
    }
  }

  function sendStop(id) {
    if (id === "poki") {
      const p = poki();
      if (p && typeof p.gameplayStop === "function") call(() => p.gameplayStop(), "gameplayStop");
    } else if (id === "crazygames") {
      const c = crazy();
      if (c && c.game && typeof c.game.gameplayStop === "function")
        call(() => c.game.gameplayStop(), "gameplayStop");
    }
  }

  /**
   * 跑一次平台初始化。late 表示 SDK 后注入、这是补跑：
   * 补跑时如果玩家已经在玩，要把当初落空的 gameplayStart 补上。
   */
  function runInit(id, late = false) {
    const p = poki();
    const c = crazy();
    starting = true;
    return (async () => {
      try {
        if (id === "poki" && p) {
          if (typeof p.setDebug === "function") p.setDebug(false);
          if (typeof p.gameLoadingStart === "function") p.gameLoadingStart();
          if (typeof p.init === "function") await p.init();
          if (typeof p.gameLoadingFinished === "function") p.gameLoadingFinished();
        } else if (id === "crazygames" && c) {
          if (typeof c.init === "function") await c.init();
          if (c.game && typeof c.game.loadingStart === "function") c.game.loadingStart();
          if (c.game && typeof c.game.loadingStop === "function") c.game.loadingStop();
        }
        log.push(late ? `init:${id}:late` : `init:${id}`);
      } catch {
        /* 初始化失败就当作普通网页，广告入口会在 supported 里关掉 */
      }
      ready = true;
      starting = false;
      if (late) {
        emit();
        if (playing && !inAd) sendStart(id);
      }
      return id;
    })();
  }

  function stopWatch() {
    if (!watchTimer) return;
    clearInterval(watchTimer);
    watchTimer = 0;
  }

  /** 首轮判定为普通网页时开始盯 SDK；补跑成功后立刻停表，绝不重复触发 */
  function watchForSdk() {
    if (watchTimer || lateInited) return;
    if (typeof setInterval !== "function") return;
    watchSince = Date.now();
    watchTimer = setInterval(() => {
      if (lateInited) {
        stopWatch();
        return;
      }
      const id = detectEnv(win);
      if (id !== "web") {
        stopWatch();
        lateInited = true;
        env = id;
        readyPromise = runInit(id, true);
        return;
      }
      if (Date.now() - watchSince >= SDK_WATCH_MS) stopWatch();
    }, SDK_POLL_MS);
    // 浏览器里没有 unref；Node 测试环境下别让它吊住进程
    if (watchTimer && typeof watchTimer.unref === "function") watchTimer.unref();
  }

  return {
    get env() {
      return refresh();
    },
    get label() {
      return ENV_LABEL[refresh()];
    },
    get ready() {
      return ready;
    },
    get isPlaying() {
      return playing;
    },
    get inAd() {
      return inAd;
    },
    /** 是否已经为后注入的 SDK 补跑过（测试用） */
    get lateInited() {
      return lateInited;
    },
    /** 最近的调用序列，方便本地自检成对性 */
    get log() {
      return log.slice();
    },

    /** 加载阶段调用一次；重复调用安全 */
    init() {
      if (readyPromise) return readyPromise;
      const id = refresh();
      if (id === "web") {
        ready = true;
        readyPromise = Promise.resolve("web");
        // 现在没有 SDK 不代表平台没注入：盯一会儿，来了再补跑
        watchForSdk();
        return readyPromise;
      }
      readyPromise = runInit(id);
      return readyPromise;
    },

    /** 平台环境补跑成功时通知；返回取消订阅函数 */
    onEnvChange(fn) {
      if (typeof fn !== "function") return noop;
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** 进入可玩状态；已经在玩或正在播广告时直接忽略 */
    gameplayStart() {
      if (playing || inAd || starting) return;
      const id = refresh();
      playing = true;
      sendStart(id);
    },

    /** 暂停/离开可玩状态；没在玩时直接忽略，保证不成对重复 */
    gameplayStop() {
      if (!playing) return;
      const id = refresh();
      playing = false;
      sendStop(id);
    },

    /** 广告期间对外暴露一个标记，业务侧据此暂停计时 */
    setAd(on) {
      inAd = !!on;
    },

    /** 供测试/调试注入 SDK 后重新识别 */
    reset() {
      stopWatch();
      lateInited = false;
      env = "web";
      readyPromise = null;
      ready = true;
      refresh();
    },
  };
}

export const host = createHost();
export default host;
