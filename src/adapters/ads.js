// 激励广告适配层（Poki / CrazyGames / 无 SDK 网页）
//
// 业务侧只调用： const ok = await adAdapter.showRewarded("milk");
// 究竟走哪条通道由运行环境决定，调用方完全不用判断。
//
//   Poki         PokiSDK.rewardedBreak() → boolean
//   CrazyGames   CrazyGames.SDK.ad.requestAd("rewarded", { adFinished, adError })
//   无 SDK       默认关闭入口（adAdapter.supported === false）
//               只有 URL 带 ?mockAd=1 时才启用本地模拟广告，供自测
//
// 广告前后必须成对调用 gameplayStop / gameplayStart（Poki 与 CrazyGames 的硬规范），
// 这里统一在开播前 stop、播完清标记，由界面层的 syncGameplay() 决定是否恢复，
// 避免「通关弹窗还开着却报告 gameplayStart」这种误判。

import { host } from "./host.js";

const MOCK_FLAG = "mockAd";
const MOCK_DEFAULT_MS = 3000;
/** 广告回调没回来时的兜底：超过这个时间按「没看完」处理，绝不卡死 */
const AD_TIMEOUT_MS = 90 * 1000;

let busy = false;

function hasMockFlag() {
  if (typeof location === "undefined") return false;
  try {
    const q = new URLSearchParams(location.search);
    return q.get(MOCK_FLAG) === "1" || q.get(MOCK_FLAG) === "true";
  } catch {
    return false;
  }
}

function withTimeout(promise, ms = AD_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve(false);
    }, ms);
    Promise.resolve(promise).then(
      (v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(false);
      }
    );
  });
}

/* ------------------------------ 本地模拟广告 ------------------------------ */
/** 只在 ?mockAd=1 时使用：3 秒进度条，纯前端，不联网 */
function showMockAd() {
  const host_el = typeof document !== "undefined" ? document.getElementById("app") : null;
  if (!host_el) return Promise.resolve(false);

  const dur =
    (typeof window !== "undefined" && Number(window.__CAPY_AD_MS__)) || MOCK_DEFAULT_MS;
  const layer = document.createElement("div");
  layer.className = "overlay";
  layer.dataset.ad = "mock";
  layer.style.zIndex = "70";
  layer.innerHTML = `
    <div class="card ad-card">
      <div class="frame"><b>DEMO REWARDED AD</b><span>mock · local only</span></div>
      <div class="bar"><i></i></div>
      <div class="count">Playing… <span>${(dur / 1000).toFixed(1)}</span>s</div>
      <div class="tiny">Simulated locally — no network, no charge</div>
    </div>`;
  host_el.appendChild(layer);

  const bar = layer.querySelector(".bar i");
  const count = layer.querySelector(".count span");
  const t0 = performance.now();

  return new Promise((resolve) => {
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      bar.style.width = `${p * 100}%`;
      count.textContent = ((dur * (1 - p)) / 1000).toFixed(1);
      if (p < 1) {
        requestAnimationFrame(tick);
        return;
      }
      layer.remove();
      resolve(true);
    };
    requestAnimationFrame(tick);
  });
}

/* ------------------------------ 真实平台 ------------------------------ */
async function pokiRewarded() {
  const sdk = typeof window !== "undefined" ? window.PokiSDK : null;
  if (!sdk || typeof sdk.rewardedBreak !== "function") return false;
  const ok = await withTimeout(sdk.rewardedBreak());
  return !!ok;
}

function crazyRewarded() {
  const sdk = typeof window !== "undefined" ? (window.CrazyGames && window.CrazyGames.SDK) || null : null;
  if (!sdk || !sdk.ad || typeof sdk.ad.requestAd !== "function") return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      resolve(!!v);
    };
    try {
      sdk.ad.requestAd("rewarded", {
        adStarted: () => {},
        adFinished: () => finish(true),
        adError: () => finish(false),
      });
    } catch {
      finish(false);
    }
    setTimeout(() => finish(false), AD_TIMEOUT_MS);
  });
}

function env() {
  return host.env;
}

function mode() {
  const e = env();
  if (e === "poki" || e === "crazygames") return e;
  return hasMockFlag() ? "mock" : "none";
}

export const adAdapter = {
  /** 当前实际使用的通道：poki / crazygames / mock / none */
  get mode() {
    return mode();
  },
  /** 有没有可用的激励广告入口（false 时界面要隐藏所有「看广告」按钮） */
  get supported() {
    return mode() !== "none";
  },
  /** 无 SDK 的普通网页：入口一律不显示，避免审核误判为「假广告」 */
  get isReal() {
    const m = mode();
    return m === "poki" || m === "crazygames";
  },
  /** mock 模式下的模拟时长（秒），方便界面文案对齐 */
  get mockSeconds() {
    return MOCK_DEFAULT_MS / 1000;
  },

  /**
   * 播一次激励广告，resolve 是否完整看完。
   * 期间会先 gameplayStop()，播完只清 ad 标记，恢复由界面层 syncGameplay() 处理。
   * @param {string} _scene revive / timeout / hint / reveal / skin / milk / coins
   */
  async showRewarded(_scene) {
    if (busy) return false;
    const m = mode();
    if (m === "none") return false;
    busy = true;
    host.gameplayStop();
    host.setAd(true);
    try {
      if (m === "poki") return await pokiRewarded();
      if (m === "crazygames") return await crazyRewarded();
      return await showMockAd();
    } catch {
      return false;
    } finally {
      host.setAd(false);
      busy = false;
    }
  },
};

export default adAdapter;
