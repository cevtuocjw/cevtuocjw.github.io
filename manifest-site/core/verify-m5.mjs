// M5 verify：视觉 / 对比度 AA / reduced-motion / 可访问性 / 双语（i18n）
// Run: bun core/verify-m5.mjs
import fs from "node:fs";
import { DICT, LANGS, t, dictParity, translateZhToEn } from "./i18n.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const css = read("../web/app.css");
const js = read("../web/app.js");
const html = read("../web/index.html");

function lum(hex) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function contrast(a, b) { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
function block(selector) {
  const i = css.indexOf(selector);
  if (i < 0) return "";
  const j = css.indexOf("}", i);
  return css.slice(i, j);
}
function token(blockText, name) {
  const m = blockText.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{3,6})`));
  return m ? m[1] : null;
}
const lightBlock = block(":root{");
const darkBlock = block('[data-theme="dark"]{');

section("1. 对比度 AA（浅色 / 深色 token）");
const L = {
  paper: token(lightBlock, "--paper"), ink: token(lightBlock, "--ink"), accent: token(lightBlock, "--accent"),
  accentText: token(lightBlock, "--accent-text"), accentBright: token(lightBlock, "--accent-bright"), onAccent: token(lightBlock, "--on-accent"),
  warn: token(lightBlock, "--warn"), onWarn: token(lightBlock, "--on-warn"), warnText: token(lightBlock, "--warn-text"),
  dangerText: token(lightBlock, "--danger-text"), okText: token(lightBlock, "--ok-text"), gris: token(lightBlock, "--gris"),
};
const D = {
  accent: token(darkBlock, "--accent"), accentText: token(darkBlock, "--accent-text"), onAccent: token(darkBlock, "--on-accent"),
  warnText: token(darkBlock, "--warn-text"), dangerText: token(darkBlock, "--danger-text"), okText: token(darkBlock, "--ok-text"),
  pageBg: token(darkBlock, "--page-bg"), fg: token(darkBlock, "--fg"),
};
ok(Object.values(L).every(Boolean) && Object.values(D).every(Boolean), "浅 / 深主题 token 全部可解析", JSON.stringify({ L, D }));
const pairChecks = [
  ["浅：墨字 / 纸底", L.ink, L.paper, 4.5],
  ["浅：钴蓝强调 / 纸底", L.accent, L.paper, 4.5],
  ["浅：钴蓝文字 / 纸底", L.accentText, L.paper, 4.5],
  ["浅：蓝块上的字", L.onAccent, L.accent, 4.5],
  ["浅：亮钴蓝 / 黑", L.accentBright, "#000000", 4.5],
  ["浅：琥珀块上的字", L.onWarn, L.warn, 4.5],
  ["浅：琥珀文字 / 纸底", L.warnText, L.paper, 4.5],
  ["浅：琥珀文字 / gris", L.warnText, L.gris, 4.5],
  ["浅：危险文字 / 纸底", L.dangerText, L.paper, 4.5],
  ["浅：通过文字 / 纸底", L.okText, L.paper, 4.5],
  ["深：前景 / 页面底", D.fg, D.pageBg, 4.5],
  ["深：亮钴蓝 / 页面底", D.accentText, D.pageBg, 4.5],
  ["深：蓝块上的字", D.onAccent, D.accent, 4.5],
  ["深：琥珀文字 / 页面底", D.warnText, D.pageBg, 4.5],
  ["深：危险文字 / 页面底", D.dangerText, D.pageBg, 4.5],
  ["深：通过文字 / 页面底", D.okText, D.pageBg, 4.5],
];
for (const [name, a, b, min] of pairChecks) {
  const ratio = contrast(a, b);
  ok(ratio >= min, `${name}：${ratio.toFixed(2)}:1 ≥ ${min}`, `${a} on ${b}`);
}

section("2. 平面规则 / 动效 / reduced-motion");
ok(/\*\{[^}]*font-synthesis:none/.test(css), "全站 font-synthesis:none（不合成字重）");
ok(/:focus-visible\{[^}]*outline:2px solid/.test(css), "焦点可见：focus-visible 2px 轮廓");
ok(/@media \(prefers-reduced-motion:reduce\)\{[\s\S]*animation-duration:\.001ms !important[\s\S]*transition-duration:\.001ms !important/.test(css), "prefers-reduced-motion：动画 / 过渡降到 0.001ms 终态");
ok(js.includes('matchMedia("(prefers-reduced-motion: reduce)")') && js.includes("reducedMotion()"), "回放尊重 reduced-motion（直接跳终值）");
ok((css.match(/border-radius\s*:\s*([^;}]+)/g) || []).every((x) => /border-radius\s*:\s*0\s*[;}]?$/.test(x.trim()) || /0 0 0 0/.test(x)), "零圆角：全站 border-radius 仅允许 0");
ok(!/box-shadow\s*:\s*(?!none)/.test(css), "零投影：不使用 box-shadow（none 除外）");
ok(/\.foldout\[hidden\]\{display:none\}/.test(css), "foldout[hidden] 覆盖 display:flex（M0 约定保持）");

section("3. 可访问性（无聊天框 / 语义 / 状态播报）");
ok(!/<textarea/i.test(js + html) && !/contenteditable/i.test(js + html) && !/type=["']text["']/i.test(js + html), "无聊天输入框 / 无自由文本聊天框（公理三 + S-09）");
ok(!/data-act=["']chat/i.test(js), "无聊天动作入口");
ok(/<a class="skip-link" href="#app">/.test(html) && /\.skip-link:focus\{/.test(css), "跳过链接 skip-link 可聚焦");
ok(/setAttribute\("role", "status"\)/.test(js) && /setAttribute\("aria-live", "polite"\)/.test(js), "toast 使用 role=status / aria-live=polite 播报改动");
ok(js.includes('role="switch"') && js.includes("aria-checked="), "开关控件带 role=switch / aria-checked");
ok(js.includes('document.documentElement.lang = lang === "en" ? "en" : "zh-CN"'), "html lang 随语言切换同步");
ok(/\.mline\.critical|\.station-dot\.critical/.test(css) && /flag-conflict/.test(css), "状态色始终配文字 / 形状（关键路径实心 + 冲突虚线环 + 标签）");

section("4. 双语 i18n（词典完整 / 取词 / 切换）");
const parity = dictParity();
ok(parity.ok && parity.keyCount >= 50, `词典 zh / en 键完全对齐（${parity.keyCount} 键）`, JSON.stringify(parity));
ok(LANGS.join(",") === "zh,en" && DICT.zh && DICT.en, "LANGS = zh,en 且两套词典存在");
ok(DICT.zh["gate.bid"] === "BID 读标" && DICT.en["gate.bid"] === "BID Read", "取词：gate.bid 中 / 英正确");
ok(t("en", "fold.prove.title") === "PROVE / Dark Lab" && t("zh", "fold.prove.title") === "PROVE / 墨色实验台", "取词：折页标题中 / 英正确");
ok(t("xx", "nav.cover") === DICT.zh["nav.cover"], "未知语言回退 zh");
ok(t("en", "dossier.blocked") === "Blocked" && t("zh", "nope.key") === "nope.key", "缺键回退 key 本身（不抛错）");
ok(t("en", "nav.redteam") === "Red Team" && t("en", "ev.unverified") === "Unverified", "M4 新增界面词条已双语");
ok(js.includes('from "../core/i18n.js"') && js.includes('T("gate.bid")') && js.includes('case "lang"'), "app.js 接入 i18n（T() 取词 + 语言切换动作）");
ok(/localStorage\.setItem\("cevtuo\.lang"/.test(js), "语言偏好写入 localStorage（跨刷新保留）");

section("5. 边界补齐：整页英译 / 朴素模式 / 性能基准");
ok(translateZhToEn("投标人须具备有效的 ISO 9001 质量管理体系认证及 CE 认证（或承诺在发运前取得）。").includes("ISO 9001"), "translateZhToEn：RFP 条款译成英文（保留标准号）");
ok(translateZhToEn("证据 · ISO 9001 证书（有效期内）") === "Evidence · ISO 9001 certificate (valid)", "translateZhToEn：证据行整句翻译");
ok(translateZhToEn("AI 建议 待定 · 55% · 与 §5.1 数值冲突、无测量点；缺证据").startsWith("AI suggestion Unresolved"), "translateZhToEn：AI 建议整句翻译");
ok(translateZhToEn("链路物理不可行") === "Physically infeasible" || !/[\u4e00-\u9fff]/.test(translateZhToEn("链路物理不可行")), "translateZhToEn：体检发现标题无中文残留");
ok(translateZhToEn("先例：先例 · 关丹 2025 · 同类条款（脱敏）") === "Precedent · Kuantan 2025 · same-type clause (anonymized)", "translateZhToEn：先例前缀去重");
ok(js.includes("localizeEnDom") && js.includes("localizeUi") && js.includes("translateZhToEn"), "app.js 在渲染 / 抽屉 / toast 后执行 DOM 英译");
ok(js.includes('plainMode ? "Paper" : "Plain"') && js.includes("cevtuo.plain") && /data-plain/.test(css), "朴素模式（plain mode）：切换 + localStorage 持久化 + CSS");
ok(js.includes("openKeyDrawer") && js.includes("CevtuoNative.keychain") && js.includes("type=\"password\""), "AI Key 抽屉：密码输入 + 原生 Keychain 桥");
ok(js.includes("twinExternal") && js.includes("twinExternalMode") && js.includes('id="twinFiles"') && js.includes("onManifests"), "外部双卷对比：双 .manifest 导入 + 原生桥 onManifests");
const perf = JSON.parse(read("../perf/results.json"));
ok(perf.pass === true && perf.replay.fps >= 50 && perf.replay.p95FrameMs <= 20, `60fps 基准：回放 ${perf.replay.fps} fps · p95 ${perf.replay.p95FrameMs}ms`, JSON.stringify(perf.replay));
ok(perf.rerenderMs && perf.rerenderMs.battery < 300 && perf.rerenderMs.redTeamStorm < 300, "重渲染耗时在预算内（<300ms）", JSON.stringify(perf.rerenderMs));
ok(js.includes("shelfEmpty") && js.includes("renderEmptyRack") && js.includes('data-act="load-sample"') && js.includes('data-act="open-manifest"') && js.includes('data-act="eject-case"'), "案例可拆卸：默认空卷宗架 + 载入参考案 / 打开 .manifest / 拆卸");
ok(js.includes('localStorage.getItem("cevtuo.shelf") === "empty"') && js.includes('localStorage.setItem("cevtuo.shelf"'), "卷宗架状态持久化（默认带示例案，可拆卸为空架）");
ok(js.includes('q.get("sample") === "1"') && js.includes('q.get("empty") === "1"'), "分发 / 展示 URL 覆盖：?sample=1 带案例，?empty=1 空架");

console.log(`\nM5 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
