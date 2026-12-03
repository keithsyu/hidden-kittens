// 多语言适配层（纯 JS，不碰 DOM）
//
// 业务侧只认四个东西：lang（当前语言）/ t(key, vars) / set(id) / next()。
// 词典在 dict.js，语言偏好走 storageAdapter（无痕模式下自动退回内存）。
//
// 语言优先级：显式传入 > URL 参数 ?lang=xx > 已保存偏好 > 英语
// 网页默认就是英语（海外平台投稿用），不再按浏览器语言自动切换。
// 需要按浏览器语言自动识别时，加 ?autoLang=1（给中文/日韩单独构建用）。
// 偏好存 capy-onsen-lang；?lang=en 可临时强制某语言，方便截图与自测。

import { LANGS, MESSAGES } from "./dict.js";
import { storageAdapter } from "../adapters/storage.js";

export { LANGS, MESSAGES };

export const LANG_KEY = "capy-onsen-lang";
export const DEFAULT_LANG = "en";

const isLang = (id) => LANGS.some((l) => l.id === id);

/** 读 URL 参数：?lang=ja 强制语言，?autoLang=1 打开浏览器语言识别 */
export function langFromQuery(search = typeof location !== "undefined" ? location.search : "") {
  try {
    const q = new URLSearchParams(search || "");
    const v = String(q.get("lang") || "").toLowerCase();
    if (isLang(v)) return v;
    if (q.get("autoLang") === "1") return detectLang();
  } catch {
    /* 参数异常就当没传 */
  }
  return null;
}

/** 从 navigator.language / languages 推断，前缀匹配即可（zh-TW / ja-JP / ko-KR）
 *  默认不启用，只有 ?autoLang=1 时才参与判断。 */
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
  const forced = langFromQuery();
  let current = isLang(lang) ? lang : isLang(forced) ? forced : isLang(stored) ? stored : DEFAULT_LANG;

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
