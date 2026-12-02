// 激励广告适配层（网页版：3 秒倒计时模拟弹窗）
//
// 业务侧只调用： const ok = await adAdapter.showRewarded("milk");
// 以后接小游戏 SDK 时，替换 showRewarded 的实现即可：
//
//   const ad = wx.createRewardedVideoAd({ adUnitId: "xxxx" });
//   function showRewarded() {
//     return new Promise((resolve) => {
//       const onClose = (res) => {
//         ad.offClose(onClose);
//         resolve(!!(res && res.isEnded));
//       };
//       ad.onClose(onClose);
//       ad.show().catch(() => ad.load().then(() => ad.show()).catch(() => resolve(false)));
//     });
//   }

export const AD_SCENES = {
  revive: { title: "看广告 · 满血复活", note: "激励视频" },
  timeout: { title: "看广告 · 续 60 秒", note: "激励视频" },
  hint: { title: "看广告 · 换一次提示", note: "激励视频" },
  reveal: { title: "看广告 · 直接标 1 只", note: "激励视频" },
  skin: { title: "看广告 · 解锁皮肤", note: "激励视频" },
  milk: { title: "看广告 · 免费喝牛奶", note: "激励视频" },
  coins: { title: "看广告 · 领 50 金币", note: "激励视频" },
};

const DEFAULT_MS = 3000;

let busy = false;

/** 网页版的模拟广告：3 秒进度条，播完返回 true */
function showWebAd(scene) {
  const meta = AD_SCENES[scene] || AD_SCENES.hint;
  const host = typeof document !== "undefined" ? document.getElementById("app") : null;
  if (!host || busy) return Promise.resolve(false);
  busy = true;

  const dur = (typeof window !== "undefined" && window.__CAPY_AD_MS__) || DEFAULT_MS;
  const layer = document.createElement("div");
  layer.className = "overlay";
  layer.dataset.ad = scene;
  layer.style.zIndex = "70";
  layer.innerHTML = `
    <div class="card ad-card">
      <div class="frame"><b>${meta.title}</b><span>AD · ${meta.note}</span></div>
      <div class="bar"><i></i></div>
      <div class="count">广告播放中… <span>${(dur / 1000).toFixed(1)}</span>s</div>
      <div class="tiny">网页版为模拟播放，不联网、不扣费</div>
    </div>`;
  host.appendChild(layer);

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
      busy = false;
      resolve(true);
    };
    requestAnimationFrame(tick);
  });
}

export const adAdapter = {
  /** 是否还有广告位（网页版恒为 true） */
  get supported() {
    return true;
  },
  /**
   * 播放一次激励视频。
   * @returns {Promise<boolean>} 是否完整看完（false = 中途放弃 / 拉取失败）
   */
  showRewarded(scene) {
    return showWebAd(scene);
  },
};

export default adAdapter;
