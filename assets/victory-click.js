// 通关弹窗是在棋盘 pointerup 里同步插进去的。
// 手机浏览器接着会在同一坐标补一个 click，并重新做命中测试，
// 可能正好打在刚出现的「下一关 / 再来一次 / 选关」上。
// 那个 click 前面没有落在弹窗上的完整手势；玩家再点一次才会先 pointerdown 再 pointerup。

export function createVictoryClickGuard() {
  // idle：还没有新手势。down：按下了还没松开。ready：弹窗上已经完整点过一次。
  let phase = "idle";
  return {
    pointerdown(e) {
      if (e && e.button > 0) return;
      phase = "down";
    },
    pointerup(e) {
      // 有的浏览器 touch pointerup 的 button 是 -1，那也算松手。右键不算。
      if (e && e.button > 0) return;
      if (phase === "down") phase = "ready";
    },
    pointercancel() {
      if (phase === "down") phase = "idle";
    },
    /** 返回 true 表示这个 click 必须丢掉，不能落到按钮上。 */
    shouldBlock(e) {
      // detail 0 是键盘激活（Enter / Space），不是落子补出来的 click。
      if (e && e.detail === 0) return false;
      return phase !== "ready";
    },
  };
}

/** 在捕获阶段拦住，按钮上的冒泡监听还没机会跑。 */
export function bindVictoryClickGuard(root) {
  const guard = createVictoryClickGuard();
  root.addEventListener("pointerdown", (e) => guard.pointerdown(e), true);
  root.addEventListener("pointerup", (e) => guard.pointerup(e), true);
  root.addEventListener("pointercancel", () => guard.pointercancel(), true);
  root.addEventListener(
    "click",
    (e) => {
      if (!guard.shouldBlock(e)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );
  return guard;
}
