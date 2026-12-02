// 水豚泡汤 · core 统一入口
// 这里的所有模块都是纯 JS：不引用 document / window / localStorage，
// 移植到微信 / 抖音小游戏时可以直接整目录搬走。
export * from "./levels.js";
export * from "./rules.js";
export * from "./colors.js";
export * from "./economy.js";
export * from "./save.js";
export * from "./board.js";
export * from "./hints.js";
export * from "./solver.js";
