// 存储适配层（网页版）
//
// 只暴露 getItem / setItem / removeItem 三个方法，业务代码一律走这里。
// 移植到小游戏时，把 webDriver 换成对应 SDK 即可，其余代码不用动：
//
//   // 微信小游戏
//   import { createStorage } from "./storage.js";
//   export const storageAdapter = createStorage({
//     getItem: (k) => (wx.getStorageSync(k) ?? null),
//     setItem: (k, v) => wx.setStorageSync(k, v),
//     removeItem: (k) => wx.removeStorageSync(k),
//   });
//
//   // 抖音小游戏
//   export const storageAdapter = createStorage({
//     getItem: (k) => (tt.getStorageSync(k) ?? null),
//     setItem: (k, v) => tt.setStorageSync(k, v),
//     removeItem: (k) => tt.removeStorageSync(k),
//   });

/** 内存兜底：隐身模式 / 小程序未登录时不至于崩 */
function memoryDriver() {
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
}

function webDriver() {
  try {
    if (typeof localStorage === "undefined") return null;
    const probe = "__capy_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => localStorage.setItem(k, String(v)),
      removeItem: (k) => localStorage.removeItem(k),
    };
  } catch {
    return null; // 隐私模式 / 空间已满
  }
}

export function createStorage(driver) {
  const mem = memoryDriver();
  const d = driver || mem;
  let ok = driver !== mem;
  return {
    get available() {
      return ok;
    },
    getItem(key) {
      try {
        if (!ok) return mem.getItem(key);
        return d.getItem(key);
      } catch {
        ok = false;
        return mem.getItem(key);
      }
    },
    setItem(key, value) {
      try {
        if (!ok) return mem.setItem(key, value);
        d.setItem(key, value);
      } catch {
        ok = false;
        mem.setItem(key, value);
      }
    },
    removeItem(key) {
      try {
        if (ok) d.removeItem(key);
      } catch {
        /* ignore */
      }
      mem.removeItem(key);
    },
  };
}

export const storageAdapter = createStorage(webDriver());
