#!/usr/bin/env node
// 海外投稿打包（Poki / CrazyGames）
//
// 只把「跑起来需要的文件」拷进干净目录，并压成一个 zip：
//   index.html / 404.html / manifest.webmanifest / favicon.svg
//   assets/（界面层）  src/（core + adapters + i18n）  public/（图 + 音频）
// 明确排除：docs/（含 screenshots）、legacy/、tools/、.git、README、package.json。
//
// 用法：
//   node tools/package-submission.mjs             # 生成 dist-submission/
//   node tools/package-submission.mjs --no-zip    # 只生成目录
//   node tools/package-submission.mjs --clean     # 顺手删掉包内上一版的残留文件
//
// 不整体删目录：直接覆盖写入。上一版多出来的文件只报告，加 --clean 才删，
// 免得脚本误伤别的目录。
//
// 打包后会自检：必需文件存在、被禁目录不存在、HTML/CSS/JS 里的相对引用都能对上，
// 任何一项不过就以非 0 退出，避免把残缺包传上平台。

import fs from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "dist-submission");
const PKG = "capybara-onsen";
const PKG_DIR = path.join(OUT_DIR, PKG);
const ZIP_PATH = path.join(OUT_DIR, `${PKG}.zip`);
const NO_ZIP = process.argv.includes("--no-zip");
const CLEAN = process.argv.includes("--clean");

/** 白名单：只有这些进包 */
const INCLUDE = ["index.html", "404.html", "manifest.webmanifest", "favicon.svg", "assets", "src", "public"];
/** 万一素材目录里混进了这些东西，也一律丢掉 */
const DENY_DIRS = new Set(["docs", "legacy", "tools", "node_modules", ".git", "screenshots"]);
const DENY_FILES = new Set(["README.md", "package.json", ".nojekyll", ".gitignore", "package-lock.json"]);

function walk(abs, rel, out) {
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(abs)) {
      if (DENY_DIRS.has(name)) continue;
      walk(path.join(abs, name), rel ? `${rel}/${name}` : name, out);
    }
    return;
  }
  if (DENY_FILES.has(path.basename(abs))) return;
  if (/\.(md|map|psd|ai|zip)$/i.test(abs)) return;
  out.push({ abs, rel, size: st.size });
}

/* ------------------------------ ZIP ------------------------------ */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosStamp(d = new Date()) {
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) | 0),
    date: (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

/** 已压缩格式直接 store，省时间也不涨体积 */
const STORE_RE = /\.(webp|mp3|png|jpe?g|gif|woff2?|zip)$/i;

function writeZip(files, target) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const data = fs.readFileSync(f.abs);
    const nameBuf = Buffer.from(f.rel, "utf8");
    const method = STORE_RE.test(f.rel) ? 0 : 8;
    const body = method === 8 ? deflateRawSync(data, { level: 9 }) : data;
    const crc = crc32(data);
    const { time, date } = dosStamp();

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 文件名 UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(0x0314, 4); // made by: unix
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += 30 + nameBuf.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(target, Buffer.concat([...parts, cdBuf, eocd]));
  return fs.statSync(target).size;
}

/* ------------------------------ 引用自检 ------------------------------ */
const reqs = [];
function need(from, ref) {
  const clean = ref.split("#")[0].split("?")[0];
  if (!clean || /^(https?:)?\/\//.test(clean) || clean.startsWith("data:") || clean.startsWith("mailto:")) return;
  const abs = path.resolve(path.dirname(from), clean);
  reqs.push({ from: path.relative(ROOT, from), ref: clean, abs });
}

function scanRefs() {
  const htmlFiles = ["index.html", "404.html"].map((f) => path.join(PKG_DIR, f));
  for (const file of htmlFiles) {
    if (!fs.existsSync(file)) continue;
    const txt = fs.readFileSync(file, "utf8");
    for (const m of txt.matchAll(/(?:src|href)="([^"]+)"/g)) need(file, m[1]);
  }
  const css = path.join(PKG_DIR, "assets/capy.css");
  if (fs.existsSync(css)) {
    const txt = fs.readFileSync(css, "utf8");
    for (const m of txt.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) need(css, m[1]);
  }
  const jsDir = [path.join(PKG_DIR, "assets"), path.join(PKG_DIR, "src")];
  const stack = [...jsDir];
  while (stack.length) {
    const dir = stack.pop();
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) {
        stack.push(p);
        continue;
      }
      if (!p.endsWith(".js")) continue;
      const txt = fs.readFileSync(p, "utf8");
      for (const m of txt.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) need(p, m[1]);
    }
  }
  return reqs.filter((r) => !fs.existsSync(r.abs));
}

/* ------------------------------ 主流程 ------------------------------ */
function mb(n) {
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

fs.mkdirSync(PKG_DIR, { recursive: true });

const files = [];
for (const entry of INCLUDE) {
  const abs = path.join(ROOT, entry);
  if (!fs.existsSync(abs)) {
    console.error(`✗ 缺少必需入口：${entry}`);
    process.exit(1);
  }
  walk(abs, entry, files);
}

for (const f of files) {
  const dest = path.join(PKG_DIR, f.rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(f.abs, dest);
}

/* 上一版残留：只报告，--clean 才删 */
function listFiles(dir, rel = "") {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    if (fs.statSync(abs).isDirectory()) out.push(...listFiles(abs, r));
    else out.push(r);
  }
  return out;
}
const expected = new Set(files.map((f) => f.rel));
const stale = listFiles(PKG_DIR).filter((r) => !expected.has(r));
if (stale.length) {
  if (CLEAN) {
    for (const r of stale) fs.rmSync(path.join(PKG_DIR, r), { force: true });
  } else {
    console.log(`\n⚠ 包内有 ${stale.length} 个上一版残留（加 --clean 可删除）：`);
    stale.slice(0, 8).forEach((r) => console.log(`   ${r}`));
  }
}

const totalRaw = files.reduce((s, f) => s + f.size, 0);
const zipSize = NO_ZIP ? 0 : writeZip(files, ZIP_PATH);

/* 自检 */
const problems = [];
for (const must of [
  "index.html",
  "assets/app.js",
  "assets/capy.css",
  "src/core/index.js",
  "src/adapters/host.js",
  "src/adapters/ads.js",
  "src/i18n/dict.js",
  "public/assets/audio/bgm.mp3",
]) {
  if (!fs.existsSync(path.join(PKG_DIR, must))) problems.push(`包里少了 ${must}`);
}
for (const deny of ["docs", "legacy", "tools"]) {
  if (fs.existsSync(path.join(PKG_DIR, deny))) problems.push(`包里混进了 ${deny}/`);
}
const missing = scanRefs();
for (const r of missing.slice(0, 8)) problems.push(`${r.from} 引用了不存在的 ${r.ref}`);
if (missing.length > 8) problems.push(`另有 ${missing.length - 8} 处断链`);

const extRefs = fs
  .readFileSync(path.join(PKG_DIR, "index.html"), "utf8")
  .match(/(?:src|href)="(?:https?:)?\/\//g);
if (extRefs) problems.push(`index.html 里有 ${extRefs.length} 个外链，海外审核要求零外链`);

/* 体积排行，便于判断还能不能瘦 */
const top = [...files].sort((a, b) => b.size - a.size).slice(0, 6);

console.log(`\n📦 ${PKG}/  共 ${files.length} 个文件，${mb(totalRaw)}`);
console.log("   最大文件：");
for (const f of top) console.log(`   ${String(Math.round(f.size / 1024)).padStart(5)} KB  ${f.rel}`);
if (!NO_ZIP) console.log(`\n🗜  ${path.relative(ROOT, ZIP_PATH)}  ${mb(zipSize)}`);
console.log(
  `\n   已排除：docs/（含 screenshots ${fs.existsSync(path.join(ROOT, "docs/screenshots")) ? "✓" : "-"}）、legacy/、tools/、README、package.json`
);

if (problems.length) {
  console.error("\n✗ 自检未通过：");
  problems.forEach((p) => console.error("  -", p));
  process.exit(1);
}
console.log("✓ 自检通过：必需文件齐全、无 docs/legacy/tools、相对引用全部可解析、无外部链接");
console.log(`\n下一步：把 ${NO_ZIP ? PKG_DIR : path.relative(ROOT, ZIP_PATH)} 上传到 Poki / CrazyGames 后台即可。`);
