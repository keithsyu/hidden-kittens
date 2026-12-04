// 音频适配层（网页版）
//
// 业务侧只认四个接口：unlock() / playBgm() / playSfx(type) / toggleMute()。
// 播放器藏在 backend 里，移植小游戏时只换 backend，配方与静音逻辑原样复用：
//
//   // 微信小游戏
//   const bgm = wx.createInnerAudioContext();
//   bgm.src = "audio/bgm.mp3"; bgm.loop = true; bgm.volume = 0.4;
//   const ctx = wx.createWebAudioContext();
//   const backend = {
//     unlock: () => ctx.resume(),
//     startBgm: () => bgm.play(),
//     stopBgm: () => bgm.stop(),
//     setBgmVolume: (v) => (bgm.volume = v),
//     sfx: (name) => playRecipe(ctx, ctx.destination, RECIPES[name], ctx.currentTime),
//   };
//   export const audio = createAudio({ backend, storage: storageAdapter });
//
// 抖音小游戏把 wx 换成 tt 即可（tt.createInnerAudioContext / tt.getStorageSync）。
//
// 音效不是素材文件，是下面 RECIPES 里的"配方"：频率、滑音、时长、包络。
// playRecipe 按配方现场合成，所以零体积、不占首屏、也不会 404。

import { storageAdapter } from "./storage.js";

/** 静音偏好单独存一个键，不动存档版本（存档只关心游戏进度） */
export const SOUND_KEY = "capy-onsen-sound";

/** 背景音乐：相对模块定位，部署到子路径也不会错 */
export const BGM_URL = new URL("../../public/assets/audio/bgm.mp3", import.meta.url).href;

/**
 * 音效配方。每个音效是一组音符，字段都可选：
 *   at      相对起播时间（秒），默认 0
 *   wave    振荡器波形，默认 sine
 *   freq    起始频率（Hz）
 *   glide   结束频率，指数滑过去（水滴/气泡靠它）
 *   dur     时长（秒）
 *   gain    峰值音量（0~1，别超过 0.22，会盖过 BGM）
 *   noise   true 时走白噪声 + 带通，用来做木头的"啪"瞬态
 *   band/q  带通中心频率与 Q 值，只在 noise 时有效
 */
export const RECIPES = {
  // 划叉：木头敲一下，"哒"。短促、偏中高频，带一点噪声瞬态才像木头不像电子音。
  tap_x: [
    { wave: "triangle", freq: 940, glide: 560, dur: 0.055, gain: 0.17 },
    { noise: true, band: 1900, q: 1.2, dur: 0.022, gain: 0.10 },
  ],
  // 放上动物 / 毛巾：水滴"啵"，音调往上挑一点，才可爱不笨重。
  place_animal: [
    { wave: "sine", freq: 430, glide: 900, dur: 0.11, gain: 0.17 },
    { wave: "sine", freq: 1290, dur: 0.07, gain: 0.045 },
  ],
  // 放错扣心：低沉"咚"。压到 200Hz 以下，音量收小，不刺耳。
  error: [
    { wave: "sine", freq: 196, glide: 122, dur: 0.24, gain: 0.19 },
    { wave: "triangle", freq: 98, dur: 0.20, gain: 0.09 },
  ],
  // 通关：E5-G5-C6 上行三连，最后一个音拖长并叠高八度泛音，听感清亮。
  win: [
    { at: 0, wave: "triangle", freq: 659.25, dur: 0.13, gain: 0.14 },
    { at: 0.1, wave: "triangle", freq: 783.99, dur: 0.13, gain: 0.15 },
    { at: 0.2, wave: "triangle", freq: 1046.5, dur: 0.36, gain: 0.16 },
    { at: 0.2, wave: "sine", freq: 2093, dur: 0.3, gain: 0.045 },
  ],
  // 按钮：一口气泡浮上来，频率上滑 + 一个短促的高点。
  button: [
    { wave: "sine", freq: 640, glide: 1180, dur: 0.075, gain: 0.11 },
    { at: 0.045, wave: "sine", freq: 1560, dur: 0.05, gain: 0.05 },
  ],
};

/** 按配方合成一段音效，挂到 dest 上。ctx 必须是 running 状态。 */
export function playRecipe(ctx, dest, notes, t0 = ctx.currentTime) {
  if (!notes) return;
  for (const n of notes) {
    const t = t0 + (n.at || 0);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, n.gain), t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
    gain.connect(dest);

    if (n.noise) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = n.band || 1800;
      bp.Q.value = n.q || 1;
      src.connect(bp).connect(gain);
      src.start(t);
      src.stop(t + n.dur);
    } else {
      const osc = ctx.createOscillator();
      osc.type = n.wave || "sine";
      osc.frequency.setValueAtTime(n.freq, t);
      if (n.glide) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, n.glide), t + n.dur);
      }
      osc.connect(gain);
      osc.start(t);
      osc.stop(t + n.dur + 0.02);
    }
    // 播完自动断开，避免节点堆积
    setTimeout(() => gain.disconnect(), (t - ctx.currentTime + n.dur + 0.1) * 1000);
  }
}

/** 0.4 秒白噪声复用一个 buffer，不用每次 new */
let NOISE = null;
function noiseBuffer(ctx) {
  if (NOISE && NOISE.sampleRate === ctx.sampleRate) return NOISE;
  const len = Math.floor(ctx.sampleRate * 0.4);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  NOISE = buf;
  return buf;
}

/**
 * 页面是否已经不可见。hidden 和 visibilityState 任一说「不在前台」都算，
 * 老 WebKit 只填 webkit* 前缀时也认。
 */
export function documentIsHidden(doc = globalThis.document) {
  if (!doc) return false;
  if (doc.hidden === true || doc.webkitHidden === true) return true;
  if (typeof doc.visibilityState === "string" && doc.visibilityState !== "visible") return true;
  if (typeof doc.webkitVisibilityState === "string" && doc.webkitVisibilityState !== "visible") return true;
  return false;
}

/**
 * 切后台时要不要把 BGM 记下来、回来时要不要续上。纯函数，方便单测。
 * 只有「当时真的在播、没静音、也没被 pauseBgm」才续；没开过声音的不能在回前台时自动开。
 */
export function planPageAudio(state, hidden) {
  const muted = !!state.muted;
  const wantBgm = state.wantBgm !== false;
  const bgmPlaying = !!state.bgmPlaying;
  const held = !!state.held;
  if (hidden) {
    return {
      held: held || (!muted && wantBgm && bgmPlaying),
      suspend: true,
      resumeBgm: false,
    };
  }
  return {
    held: false,
    suspend: false,
    resumeBgm: held && !muted && wantBgm,
  };
}

/**
 * 网页 backend：AudioContext 合成音效 + <audio loop> 播 BGM。
 * 所有方法都要能安全失败——iOS 拦自动播放、文件缺失、AudioContext 不可用，
 * 一律吞掉不抛，游戏不能因为没声音就玩不了。
 *
 * AudioImpl / audioContextImpl 只给单测注入假播放器，正式环境不传。
 */
export function createWebBackend({
  bgmUrl = BGM_URL,
  bgmVolume = 0.4,
  volume = 0.9,
  AudioImpl = null,
  audioContextImpl = null,
  nav = null,
} = {}) {
  let ctx = null;
  let master = null;
  let el = null;
  let broken = false; // BGM 文件缺失或解码失败：静默降级，不再重试
  let pageSuspended = false;
  let pendingStarts = 0;
  let stopGen = 0; // stop / 切后台都会加，用来作废还没结束的 play()
  let savedElVolume = null;
  let savedMaster = null;
  let contextNeedsResume = false;
  let savedSessionType = null;

  const ensureCtx = () => {
    if (ctx) return ctx;
    const AC =
      audioContextImpl ||
      (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext));
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
    }
    return ctx;
  };

  const ensureEl = () => {
    const AudioCtor = AudioImpl || (typeof Audio === "undefined" ? null : Audio);
    if (el || broken || !AudioCtor) return el;
    try {
      el = new AudioCtor();
      el.src = bgmUrl;
      el.loop = true;
      el.preload = "auto";
      el.volume = bgmVolume;
      // 游戏循环乐不是「正在播放的歌曲」，别让系统把它收成可后台续播的媒体会话
      try {
        el.disableRemotePlayback = true;
      } catch {
        /* ignore */
      }
      // 文件不存在 / 格式不支持：标记降级，别在控制台里反复报错
      el.addEventListener("error", () => {
        broken = true;
        el = null;
      });
    } catch {
      broken = true;
      el = null;
    }
    return el;
  };

  const currentNav = () => nav || globalThis.navigator;

  function clearMediaSession() {
    try {
      const ms = currentNav()?.mediaSession;
      // 不要登记成「正在播放」。循环 BGM 一旦被系统当成媒体会话，切到别的 app 还会继续响。
      if (ms && "playbackState" in ms) ms.playbackState = "none";
    } catch {
      /* ignore */
    }
  }

  // 切走时把会话降成 ambient，系统才能把麦克风让给微信语音；回来再还原。
  function releaseAudioSession() {
    try {
      const session = currentNav()?.audioSession;
      if (session && "type" in session) {
        if (savedSessionType == null) savedSessionType = session.type || "auto";
        session.type = "ambient";
      }
    } catch {
      /* ignore */
    }
    clearMediaSession();
  }

  function restoreAudioSession() {
    try {
      const session = currentNav()?.audioSession;
      if (session && "type" in session && savedSessionType != null) session.type = savedSessionType;
    } catch {
      /* ignore */
    }
    savedSessionType = null;
  }

  function silenceElement() {
    if (!el) return;
    try {
      if (savedElVolume == null) savedElVolume = el.volume;
      el.volume = 0;
      el.muted = true;
      el.pause();
    } catch {
      /* ignore */
    }
  }

  function restoreElement() {
    if (!el) return;
    try {
      el.muted = false;
      if (savedElVolume != null) {
        el.volume = savedElVolume;
        savedElVolume = null;
      }
    } catch {
      /* ignore */
    }
  }

  function silenceMaster() {
    if (!master) return;
    try {
      if (savedMaster == null) savedMaster = master.gain.value;
      master.gain.value = 0;
    } catch {
      /* ignore */
    }
  }

  function restoreMaster() {
    if (!master) return;
    try {
      master.gain.value = savedMaster == null ? volume : savedMaster;
      savedMaster = null;
    } catch {
      /* ignore */
    }
  }

  function tryResumeContext() {
    if (!contextNeedsResume || !ctx || ctx.state === "closed") return;
    if (ctx.state === "running") {
      contextNeedsResume = false;
      return;
    }
    try {
      const pending = ctx.resume();
      if (pending && typeof pending.then === "function") {
        pending.then(() => {
          if (ctx && ctx.state === "running") contextNeedsResume = false;
        }, () => {});
      }
    } catch {
      /* 没手势就等下一次点击 */
    }
  }

  async function startBgm() {
    if (pageSuspended || broken) return false;
    const a = ensureEl();
    if (!a) return false;
    if (!a.paused) return true;
    const gen = stopGen;
    pendingStarts++;
    let played = false;
    try {
      await a.play();
      played = true;
    } catch {
      // NotAllowedError：还没拿到手势授权，下次点击再试
      played = false;
    } finally {
      pendingStarts = Math.max(0, pendingStarts - 1);
    }
    // play() 落定前用户可能已经切走或按下静音：晚到的成功不能把声音又打开
    if (pageSuspended || gen !== stopGen) {
      try {
        a.pause();
      } catch {
        /* ignore */
      }
      return false;
    }
    if (!played || a.paused) return false;
    return true;
  }

  return {
    get supported() {
      return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
    },
    get bgmBroken() {
      return broken;
    },
    /** 正在播，或 play() 还没落定。切后台要在 pause 之前读，才知道回来该不该续。 */
    isBgmPlaying() {
      if (pendingStarts > 0) return true;
      return !!(el && !el.paused && !el.ended && !broken);
    },
    /** 必须在用户手势里调用：恢复 AudioContext，否则 iOS 上全是静音 */
    async unlock() {
      if (pageSuspended) return false;
      const c = ensureCtx();
      if (c && c.state !== "running") {
        try {
          await c.resume();
        } catch {
          /* 被拦就等下一次手势 */
        }
      }
      return !!c;
    },
    startBgm,
    stopBgm() {
      stopGen++;
      if (el) {
        try {
          el.pause();
        } catch {
          /* ignore */
        }
      }
      clearMediaSession();
    },
    /**
     * 页面不可见：立刻停 BGM 和音效，并放开音频焦点。
     * 只 pause 不够——running 的 AudioContext 在 iOS / Android 上会继续占着会话，
     * 切到微信发语音时游戏音乐还在响。音量先打到 0，避免 suspend 异步生效前漏出一声。
     */
    suspendForPage() {
      pageSuspended = true;
      stopGen++;
      silenceElement();
      silenceMaster();
      if (ctx && ctx.state !== "closed" && ctx.state !== "suspended") {
        contextNeedsResume = true;
        try {
          const pending = ctx.suspend();
          if (pending && typeof pending.catch === "function") pending.catch(() => {});
        } catch {
          /* ignore */
        }
      }
      releaseAudioSession();
    },
    /** 回到前台。shouldBgm 为假时只恢复音效上下文，不自动开音乐。 */
    resumeForPage(shouldBgm) {
      pageSuspended = false;
      restoreAudioSession();
      restoreElement();
      restoreMaster();
      tryResumeContext();
      if (shouldBgm) return startBgm();
      clearMediaSession();
      return false;
    },
    /**
     * iOS 在 visibilitychange 里调用的 resume() 有时会空成功。
     * 稍后再试一次；页面如果又藏起来了，startBgm / 这里的 pageSuspended 会拦住。
     */
    kickAfterReturn(shouldBgm) {
      if (pageSuspended) return false;
      tryResumeContext();
      if (shouldBgm) return startBgm();
      return false;
    },
    setBgmVolume(v) {
      const next = Math.max(0, Math.min(1, v));
      if (savedElVolume != null) savedElVolume = next;
      else if (el) el.volume = next;
    },
    sfx(name) {
      if (pageSuspended) return;
      const c = ensureCtx();
      if (!c || c.state !== "running" || !master) return;
      playRecipe(c, master, RECIPES[name], c.currentTime + 0.001);
    },
  };
}

/**
 * 业务侧音频对象：负责静音、BGM 开关状态，把播放细节全推给 backend。
 * 移植时只要换 backend，这个对象和调用方都不用改。
 */
export function createAudio({ backend, storage = null, muted: initial = null } = {}) {
  let isMuted = initial;
  if (isMuted === null) {
    const raw = storage ? storage.getItem(SOUND_KEY) : null;
    isMuted = raw === "0"; // 只有明确存过"关"才静音，默认有声
  }
  let unlocked = false;
  let wantBgm = true;
  let heldForPage = false;
  let pageHidden = false;
  let returnToken = 0;

  function sync() {
    if (!backend) return;
    if (isMuted || !wantBgm) backend.stopBgm();
    else if (unlocked && !pageHidden) backend.startBgm();
  }

  function setMuted(v) {
    isMuted = !!v;
    if (isMuted) heldForPage = false;
    if (storage) storage.setItem(SOUND_KEY, isMuted ? "0" : "1");
    sync();
    return isMuted;
  }

  // iOS 从后台回来时，visibility 里的 resume() 偶尔不真正出声，过一会儿再试一次。
  function scheduleReturnKick(resumeBgm) {
    const token = ++returnToken;
    const timer = setTimeout(() => {
      if (token !== returnToken || pageHidden || !backend) return;
      const still = !!(resumeBgm && !isMuted && wantBgm);
      try {
        if (typeof backend.kickAfterReturn === "function") backend.kickAfterReturn(still);
        else if (still) backend.startBgm();
      } catch {
        /* ignore */
      }
    }, 200);
    if (timer && typeof timer.unref === "function") timer.unref();
  }

  function onPageHidden() {
    let playing = false;
    try {
      playing = !!(backend && typeof backend.isBgmPlaying === "function" && backend.isBgmPlaying());
    } catch {
      playing = false;
    }
    const next = planPageAudio(
      { muted: isMuted, wantBgm, bgmPlaying: playing, held: heldForPage },
      true
    );
    heldForPage = next.held;
    pageHidden = true;
    returnToken++;
    try {
      if (backend && typeof backend.suspendForPage === "function") backend.suspendForPage();
      else if (backend) backend.stopBgm();
    } catch {
      /* 停播失败也不能影响切后台 */
    }
  }

  function onPageVisible() {
    if (!pageHidden) return;
    const next = planPageAudio(
      { muted: isMuted, wantBgm, bgmPlaying: false, held: heldForPage },
      false
    );
    const resumeBgm = next.resumeBgm;
    heldForPage = next.held;
    pageHidden = false;
    try {
      if (backend && typeof backend.resumeForPage === "function") backend.resumeForPage(resumeBgm);
      else if (resumeBgm && backend) backend.startBgm();
    } catch {
      /* 回来没续上就等下一次点击 */
    }
    scheduleReturnKick(resumeBgm);
  }

  return {
    get muted() {
      return isMuted;
    },
    get unlocked() {
      return unlocked;
    },
    get pageHidden() {
      return pageHidden;
    },
    /** 每次点击都可以调，内部幂等；失败不抛。页面在后台时不恢复音频会话。 */
    async unlock() {
      if (!backend) return false;
      if (pageHidden) {
        // 没有 document（单测）或页面确实不可见：保持停播。前台误标记时顺手纠正。
        if (!globalThis.document || documentIsHidden()) return false;
        onPageVisible();
      }
      try {
        await backend.unlock();
      } catch {
        /* ignore */
      }
      unlocked = true;
      if (!isMuted && wantBgm && !pageHidden) {
        try {
          await backend.startBgm();
        } catch {
          /* 下次手势再试 */
        }
      }
      return true;
    },
    playBgm() {
      wantBgm = true;
      if (pageHidden && !isMuted) heldForPage = true;
      sync();
    },
    pauseBgm() {
      wantBgm = false;
      heldForPage = false;
      if (backend) backend.stopBgm();
    },
    playSfx(type) {
      if (isMuted || !backend || pageHidden) return;
      try {
        backend.sfx(type);
      } catch {
        /* 音效失败绝不影响操作 */
      }
    },
    setMuted,
    toggleMute() {
      return setMuted(!isMuted);
    },
    onPageHidden,
    onPageVisible,
  };
}

/**
 * 监听页面离开前台：切 app、切标签、锁屏、浏览器被挂起。
 * pagehide / freeze 补 visibilitychange 在部分手机浏览器上不触发的情况。
 * 回来时若文档仍是 hidden（例如后台标签被解冻），不要把音乐打开。
 */
export function attachPageAudioGuards(api, env = globalThis) {
  if (!api || typeof api.onPageHidden !== "function" || typeof api.onPageVisible !== "function") {
    return () => {};
  }
  const doc = env.document;
  if (!doc || typeof doc.addEventListener !== "function") return () => {};
  const win = env.window && typeof env.window.addEventListener === "function" ? env.window : env;
  if (!win || typeof win.addEventListener !== "function") return () => {};

  const hide = () => api.onPageHidden();
  const show = () => {
    if (documentIsHidden(doc)) return;
    api.onPageVisible();
  };
  const onVis = () => (documentIsHidden(doc) ? hide() : show());
  const bindings = [
    [doc, "visibilitychange", onVis],
    [win, "pagehide", hide],
    [win, "pageshow", show],
    [doc, "freeze", hide],
    [doc, "resume", show],
  ];
  if ("webkitHidden" in doc || "webkitVisibilityState" in doc) {
    bindings.push([doc, "webkitvisibilitychange", onVis]);
  }
  const capture = { capture: true };
  for (const [target, type, fn] of bindings) target.addEventListener(type, fn, capture);
  return () => {
    for (const [target, type, fn] of bindings) target.removeEventListener(type, fn, capture);
  };
}

/** 网页单例。小游戏构建时把这一行换成对应的 backend 即可。 */
export const audio = createAudio({
  backend: createWebBackend(),
  storage: storageAdapter,
});

attachPageAudioGuards(audio);
