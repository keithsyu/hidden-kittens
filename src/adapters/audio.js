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
 * 网页 backend：AudioContext 合成音效 + <audio loop> 播 BGM。
 * 所有方法都要能安全失败——iOS 拦自动播放、文件缺失、AudioContext 不可用，
 * 一律吞掉不抛，游戏不能因为没声音就玩不了。
 */
export function createWebBackend({ bgmUrl = BGM_URL, bgmVolume = 0.4, volume = 0.9 } = {}) {
  let ctx = null;
  let master = null;
  let el = null;
  let broken = false; // BGM 文件缺失或解码失败：静默降级，不再重试

  const ensureCtx = () => {
    if (ctx) return ctx;
    const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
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
    if (el || broken || typeof Audio === "undefined") return el;
    try {
      el = new Audio();
      el.src = bgmUrl;
      el.loop = true;
      el.preload = "auto";
      el.volume = bgmVolume;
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

  return {
    get supported() {
      return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
    },
    get bgmBroken() {
      return broken;
    },
    /** 必须在用户手势里调用：恢复 AudioContext，否则 iOS 上全是静音 */
    async unlock() {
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
    async startBgm() {
      const a = ensureEl();
      if (!a || broken) return false;
      if (!a.paused) return true;
      try {
        await a.play();
        return true;
      } catch {
        // NotAllowedError：还没拿到手势授权，下次点击再试
        return false;
      }
    },
    stopBgm() {
      if (!el) return;
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    },
    setBgmVolume(v) {
      if (el) el.volume = Math.max(0, Math.min(1, v));
    },
    sfx(name) {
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

  function sync() {
    if (!backend) return;
    if (isMuted || !wantBgm) backend.stopBgm();
    else if (unlocked) backend.startBgm();
  }

  function setMuted(v) {
    isMuted = !!v;
    if (storage) storage.setItem(SOUND_KEY, isMuted ? "0" : "1");
    sync();
    return isMuted;
  }

  return {
    get muted() {
      return isMuted;
    },
    get unlocked() {
      return unlocked;
    },
    /** 每次点击都可以调，内部幂等；失败不抛 */
    async unlock() {
      if (!backend) return false;
      try {
        await backend.unlock();
      } catch {
        /* ignore */
      }
      unlocked = true;
      if (!isMuted && wantBgm) {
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
      sync();
    },
    pauseBgm() {
      wantBgm = false;
      if (backend) backend.stopBgm();
    },
    playSfx(type) {
      if (isMuted || !backend) return;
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
  };
}

/** 网页单例。小游戏构建时把这一行换成对应的 backend 即可。 */
export const audio = createAudio({
  backend: createWebBackend(),
  storage: storageAdapter,
});
