// 激励广告统一入口。网页阶段只做 1.5 秒模拟，以后接小程序 SDK 时替换本文件即可。
const SCENES = {
  revive: { title: "看广告 · 满血复活", note: "模拟激励视频" },
  hint: { title: "看广告 · 换一次提示", note: "模拟激励视频" },
  reveal: { title: "看广告 · 直接标 1 只", note: "模拟激励视频" },
  skin: { title: "看广告 · 解锁皮肤", note: "模拟激励视频" },
};

let busy = false;

export function triggerRewardedAd(scene, onSuccess) {
  if (busy) return;
  busy = true;
  const meta = SCENES[scene] || SCENES.hint;
  const dur = window.__CAPY_AD_MS__ || 1500;

  const layer = document.createElement("div");
  layer.className = "overlay";
  layer.dataset.ad = scene;
  layer.innerHTML = `
    <div class="card ad-card">
      <div class="frame"><b>${meta.title}</b><span>AD · ${meta.note}</span></div>
      <div class="bar"><i></i></div>
      <div class="count">广告播放中… <span>1.5</span>s</div>
      <div class="tiny">模拟回调，不会真的联网</div>
    </div>`;
  document.getElementById("app").appendChild(layer);
  layer.style.zIndex = 60;

  const bar = layer.querySelector(".bar i");
  const count = layer.querySelector(".count span");
  const t0 = performance.now();

  return new Promise((resolve) => {
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      bar.style.width = `${p * 100}%`;
      count.textContent = ((dur * (1 - p)) / 1000).toFixed(1);
      if (p < 1) return requestAnimationFrame(tick);
      layer.remove();
      busy = false;
      try {
        onSuccess && onSuccess();
      } finally {
        resolve(true);
      }
    };
    requestAnimationFrame(tick);
  });
}

window.triggerRewardedAd = triggerRewardedAd;
