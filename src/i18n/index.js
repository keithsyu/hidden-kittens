// 多语言适配层（纯 JS，不碰 DOM）
//
// 业务侧只认四个东西：lang（当前语言）/ t(key, vars) / set(id) / next()。
// 词典在 dict.js，语言偏好走 storageAdapter（无痕模式下自动退回内存）。
//
// 识别规则（海外投稿为主，默认英语）：
//   zh* → zh    ja* → ja    ko* → ko    其他 → en
// 玩家手动切过语言就不再自动识别，偏好存 capy-onsen-lang。

import { LANGS, MESSAGES } from "./dict.js";
import { storageAdapter } from "../adapters/storage.js";

export { LANGS, MESSAGES };

export const LANG_KEY = "capy-onsen-lang";
export const DEFAULT_LANG = "en";

const isLang = (id) => LANGS.some((l) => l.id === id);

/** 从 navigator.language / languages 推断，前缀匹配即可（zh-TW / ja-JP / ko-KR） */
export function detectLang(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav) return DEFAULT_LANG;
  const list = Array.isArray(nav.languages) && nav.languages.length ? nav.languages : [nav.language];
  for (const raw of list) {
    const tag = String(raw || "").toLowerCase();
    if (tag.startsWith("zh")) return "zh";
    if (tag.startsWith("ja")) return "ja";
    if (tag.startsWith("ko")) return "ko";
  }
  return DEFAULT_LANG;
}

/** {name} 占位替换；缺变量时原样保留，便于发现漏填 */
export function format(str, vars) {
  if (!vars) return str;
  return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k])));
}

/**
 * @param {object} opts
 * @param {{getItem:Function,setItem:Function}} [opts.storage] storageAdapter
 * @param {string} [opts.lang] 强制初始语言（测试用）
 * @param {{language?:string,languages?:string[]}} [opts.nav] 指定 navigator（测试用）
 */
export function createI18n({ storage = null, lang = null, nav = null } = {}) {
  const stored = storage ? storage.getItem(LANG_KEY) : null;
  const navObj = nav || (typeof navigator !== "undefined" ? navigator : null);
  let current = isLang(lang) ? lang : isLang(stored) ? stored : detectLang(navObj);

  const listeners = new Set();

  const api = {
    get lang() {
      return current;
    },
    get meta() {
      return LANGS.find((l) => l.id === current) || LANGS[1];
    },
    get langs() {
      return LANGS;
    },
    /** 该语言下有没有这条文案（漏翻时回退到英语，再回退到键名） */
    has(key) {
      return !!MESSAGES[current]?.[key];
    },
    t(key, vars) {
      const own = MESSAGES[current]?.[key];
      const str = own != null ? own : MESSAGES[DEFAULT_LANG]?.[key] != null ? MESSAGES[DEFAULT_LANG][key] : key;
      return format(str, vars);
    },
    /** 切语言：写偏好 + 通知订阅者。返回是否真的变了 */
    set(id) {
      if (!isLang(id) || id === current) return false;
      current = id;
      if (storage) storage.setItem(LANG_KEY, id);
      listeners.forEach((fn) => {
        try {
          fn(current);
        } catch {
          /* 订阅者出错不能影响切语言 */
        }
      });
      return true;
    },
    /** 循环切：中 → EN → 日本語 → 한국어 → 中 */
    next() {
      const idx = LANGS.findIndex((l) => l.id === current);
      const id = LANGS[(idx + 1) % LANGS.length].id;
      api.set(id);
      return id;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  return api;
}

/** 网页单例：语言偏好走 storageAdapter（无痕模式自动退回内存） */
export const i18n = createI18n({ storage: storageAdapter });
