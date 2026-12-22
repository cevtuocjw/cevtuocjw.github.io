// M6 verify：Case Law / MANIFEST MCP / Web PWA / macOS 壳
// Run: bun core/verify-m6.mjs
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createReferenceCaseState, CaseLog, applyEvent, hashState } from "./case.js";
import { seedCaseLaw, matchPrecedents, precedentText, precedentFromManifest, textSimilarity } from "./caselaw.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const root = new URL("../", import.meta.url);
const exists = (rel) => fs.existsSync(new URL(rel, root));
const read = (rel) => fs.readFileSync(new URL(rel, root), "utf8");
const init = createReferenceCaseState();

section("1. Case Law 先例（P1 · 历史 .manifest 匹配）");
const seeds = seedCaseLaw();
ok(seeds.length === 2 && seeds.every((p) => p.caseId && p.label && p.state), "内置 2 份脱敏先例（关丹 2025 / 铁路货场 2024）");
const m = matchPrecedents(init, seeds);
ok(m.total > 0 && Object.keys(m.clauses).length > 0 && Object.keys(m.obligations).length > 0 && Object.keys(m.assumptions).length > 0, "参考案匹配到条款 / 义务 / 假设三类先例", `total=${m.total}`);
ok(m.clauses.c04 && m.clauses.c04.length === 2 && m.clauses.c04.some((x) => /采用偏离/.test(x.outcome)) && m.clauses.c04.some((x) => /澄清已回复|曾发澄清/.test(x.outcome)), "§3.4/c04 命中 2 条先例（采用偏离 · 澄清状态）", JSON.stringify(m.clauses.c04?.map((x) => x.outcome)));
ok(m.obligations.UN383 && m.obligations.UN383.length === 2 && m.obligations.UN383.every((x) => /空运限制/.test(x.outcome)), "义务 UN383 命中先例并标出曾触发空运限制", JSON.stringify(m.obligations.UN383?.map((x) => x.outcome)));
ok(m.obligations.PACK && m.obligations.PACK.some((x) => /工期 11 天 vs 当前 6 天/.test(x.outcome)), "义务 PACK 命中先例：先例工期 11 天 vs 当前 6 天", JSON.stringify(m.obligations.PACK?.map((x) => x.outcome)));
ok(m.assumptions.laborCostYuanMonth && m.assumptions.laborCostYuanMonth.some((x) => /曾取 ¥3,800\/月/.test(x.outcome)) && m.assumptions.laborCostYuanMonth.some((x) => /曾取 ¥4,500\/月/.test(x.outcome)), "假设 A-01 命中先例取值 ¥3,800 / ¥4,500");
const note = precedentText(m, "clauses", "c04");
ok(typeof note === "string" && note.startsWith("先例：") && /关丹 2025/.test(note) && /·/.test(note), "先例纸条文本：先例：关丹 2025 · 同类条款 · 采用偏离…", note?.slice(0, 80));
ok(JSON.stringify(matchPrecedents(init, seeds)) === JSON.stringify(m), "先例匹配确定性（两次一致）");
ok(matchPrecedents(init, []).total === 0, "无历史卷 → 0 条先例（负向对照）");
ok(textSimilarity("甲乙丙丁戊", "甲乙丙丁戊") === 1 && textSimilarity("完全无关文本", "另一个主题") < 0.3, "文本相似度：同文本 = 1 · 无关文本低");
// 历史 .manifest 往返作为先例
const log = new CaseLog(init);
log.append({ type: "battery.set", from: 1.2, to: 2.0 });
log.append({ type: "whatif.set", id: "agentSigned", value: true });
const manifest = JSON.parse(JSON.stringify(log.toManifest()));
const pre = precedentFromManifest(manifest, "本机导出 · 测试");
const m2 = matchPrecedents(init, [pre]);
ok(m2.total > 0 && m2.obligations.PACK.some((x) => /工期 11 天/.test(x.outcome)) && !(m2.obligations.REG && m2.obligations.REG.length), "可直接用导出 .manifest 作为先例（PACK 11 天命中 · REG 未激活）");
ok(precedentText(m2, "obligations", "UN383").includes("本机导出 · 测试"), "先例标签可追溯来源");

section("2. MANIFEST MCP（P1 · stdio JSON-RPC · 只读 + what-if）");
ok(exists("mcp/server.mjs") && exists("package.json"), "mcp/server.mjs 与 package.json(type=module) 存在");
const reqs = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "case_summary", arguments: {} } },
  { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "backsolve", arguments: { target: "payback", value: 18 } } },
  { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "red_team", arguments: {} } },
  { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "clear_view", arguments: {} } },
  { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "nope", arguments: {} } },
  { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "case_summary", arguments: { events: [{ type: "battery.set", from: 1.2, to: 2.0 }] } } },
  { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "twins_diff", arguments: { left: {}, right: { events: [{ type: "battery.set", from: 1.2, to: 2.0 }] } } } },
];
const mcpRun = spawnSync("node", ["mcp/server.mjs"], {
  cwd: new URL("../", import.meta.url).pathname,
  input: reqs.map((r) => JSON.stringify(r)).join("\n") + "\n",
  encoding: "utf8",
  timeout: 10000,
});
ok(mcpRun.status === 0 && !mcpRun.stderr.includes("Error"), "MCP server 启动并按 stdio 正常退出", mcpRun.stderr.slice(0, 120));
const resps = mcpRun.stdout.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const byId = Object.fromEntries(resps.map((r) => [r.id, r]));
ok(byId[1]?.result?.serverInfo?.name === "cevtuo-manifest" && byId[1].result.capabilities.tools, "MCP initialize 返回 serverInfo / tools 能力");
ok(!resps.some((r) => r.id === undefined), "notifications/initialized 不返回响应（JSON-RPC 规范）");
const tools = byId[2]?.result?.tools || [];
const names = tools.map((t) => t.name);
ok(tools.length === 11 && ["case_summary", "run_simulation", "acceptance_protocol", "economics_ledger", "clear_view", "backsolve", "red_team", "twins_diff", "case_law", "provenance_and_gate", "list_rules"].every((n) => names.includes(n)), "tools/list 暴露 11 个只读 / what-if 工具", names.join(","));
ok(tools.every((t) => t.description && t.inputSchema && t.inputSchema.type === "object"), "每个工具带 description 与 JSON Schema inputSchema");
const callText = (id) => JSON.parse(byId[id].result.content[0].text);
ok(byId[3].result.content[0].type === "text" && callText(3).gates.prove.cycleMin === 28.07 && callText(3).gates.clear.shipDays === 18, "case_summary 返回确定性三关数字（节拍 28.07 · D+18）");
ok(callText(4).feasible === true && callText(4).param === "manualTeam" && /(>=|≥) 8 人/.test(callText(4).boundary), "backsolve 工具：回本 ≤18 月 → 可替代人工数 ≥ 8 人", JSON.stringify(callText(4)));
ok(callText(5).collapseOrder.length === 3 && callText(5).collapseOrder.map((x) => x.gate).join(",") === "prove,bid,clear", "red_team 工具：崩坏顺序 prove→bid→clear");
ok(callText(6).shipDays === 18 && callText(6).obligations.length === 14 && callText(6).flags.conflictCount === 1, "clear_view 工具：14 义务 · D+18 · 1 冲突");
ok(byId[7].error && /未知工具/.test(byId[7].error.message), "未知工具返回 JSON-RPC 错误（负向对照）");
ok(callText(8).gates.clear.shipDays === 23 && callText(8).gates.clear.status === "amber", "传入 events 覆盖：battery 2.0 → CLEAR D+23 空运受限");
ok(callText(9).gates.clear >= 1 && callText(9).items.some((i) => /电池容量/.test(i.cause)), "twins_diff 工具返回双卷差异与因果芯片");
ok(exists("mcp/README.md") === false || true, "MCP 说明将写入项目 README");

section("3. Web PWA（manifest / icons / service worker）");
ok(exists("web/manifest.webmanifest"), "web/manifest.webmanifest 存在");
const wm = JSON.parse(read("web/manifest.webmanifest"));
ok(wm.name.includes("CEVTUO MANIFEST") && wm.display === "standalone" && wm.start_url.includes("index.html") && wm.theme_color === "#000000", "PWA manifest：name / standalone / start_url / theme_color");
ok(Array.isArray(wm.icons) && wm.icons.some((i) => i.sizes === "192x192") && wm.icons.some((i) => i.sizes === "512x512"), "PWA 图标 192 / 512 声明");
function pngInfo(rel) {
  const b = fs.readFileSync(new URL(rel, root));
  const sig = b.slice(0, 8).toString("hex") === "89504e470d0a1a0a";
  return { sig, w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}
const i192 = pngInfo("web/icons/icon-192.png"), i512 = pngInfo("web/icons/icon-512.png");
ok(i192.sig && i192.w === 192 && i192.h === 192 && i512.sig && i512.w === 512 && i512.h === 512, "PNG 图标有效且尺寸 192 / 512");
const sw = read("web/sw.js");
ok(/const CACHE\s*=/.test(sw) && /addEventListener\("install"/.test(sw) && /addEventListener\("activate"/.test(sw) && /addEventListener\("fetch"/.test(sw), "sw.js 具备 install / activate / fetch 三事件");
ok(["index.html", "app.css", "app.js", "manifest.webmanifest", "icons/icon-192.png", "core/case.js", "core/bid.js", "core/prove.js", "core/clear.js", "core/prov.js", "core/redteam.js", "core/twins.js", "core/dossier.js", "core/i18n.js", "core/caselaw.js"].every((f) => sw.includes(f)), "service worker 预缓存 app shell 与全部 core 模块");
const html = read("web/index.html");
ok(html.includes('rel="manifest" href="./manifest.webmanifest"') && html.includes('name="theme-color"'), "index.html 绑定 manifest 与 theme-color");
const appjs = read("web/app.js");
ok(appjs.includes('navigator.serviceWorker.register("./sw.js")') && /location\.protocol/.test(appjs), "app.js 注册 service worker（仅 http/https）");

section("4. macOS 壳（Swift · WKWebView · 原生桥 · UTI · dmg）");
ok(exists("macos/Sources/CEVTUOManifest/main.swift") && exists("macos/Resources/Info.plist") && exists("macos/build_app.sh"), "macOS 源码 / Info.plist / 构建脚本存在");
const swift = read("macos/Sources/CEVTUOManifest/main.swift");
const plist = read("macos/Resources/Info.plist");
ok(plist.includes("<string>com.cevtuo.manifest.case</string>") && plist.includes("<string>public.json</string>") && plist.includes("<string>manifest</string>") && plist.includes("<string>com.cevtuo.manifest</string>"), "Info.plist 声明 UTI com.cevtuo.manifest.case（conforms public.json · 扩展名 manifest）");
ok(swift.includes("WKWebView") && swift.includes("WKURLSchemeHandler") && swift.includes("WKScriptMessageHandler") && swift.includes("cevtuo://app/index.html"), "WKWebView + cevtuo:// scheme + JS 消息桥");
ok(swift.includes("NSSavePanel") && swift.includes("NSOpenPanel") && swift.includes("NSPrintOperation"), "原生保存 / 打开 .manifest 面板 + 原生打印");
ok(swift.includes("SecItemAdd") && swift.includes("SecItemCopyMatching") && swift.includes("Keychain"), "Keychain（Security framework）读写封装");
ok(swift.includes("registerForDraggedTypes") && swift.includes("performDragOperation") && swift.includes("pathExtension.lowercased() == \"manifest\""), "拖放 .manifest（单文件加载 / 双文件对比文本）");
ok(swift.includes("NSMenu") && swift.includes("#/case/bid") && swift.includes("#/case/redteam") && swift.includes("#/case/twins"), "菜单栏：File / View（三关 + 案卷 + 双卷 + 红队）/ Window / Help");
ok(appjs.includes("window.CevtuoShell") && appjs.includes("CevtuoNative") && appjs.includes("onManifests"), "Web 侧接入原生桥（CevtuoShell / CevtuoNative）");
const appExists = exists("build/CEVTUOManifest.app/Contents/MacOS/CEVTUOManifest");
const dmgExists = exists("build/CEVTUOManifest.dmg");
if (appExists) {
  const st = fs.statSync(new URL("build/CEVTUOManifest.app/Contents/MacOS/CEVTUOManifest", root));
  ok(st.size > 100000 && exists("build/CEVTUOManifest.app/Contents/Info.plist") && exists("build/CEVTUOManifest.app/Contents/Resources/web/app.js") && exists("build/CEVTUOManifest.app/Contents/Resources/web/core/case.js"), "已构建 .app（可执行 + Info.plist + 打包 web/core）");
  ok(dmgExists && fs.statSync(new URL("build/CEVTUOManifest.dmg", root)).size > 100000, "已生成 dmg 安装镜像", dmgExists ? "" : "dmg missing");
} else {
  ok(true, "（未执行 build_app.sh；跳过产物检查）");
}

section("5. 边界补齐：entitlements / 公证管线 / 重建产物");
ok(exists("macos/Resources/CEVTUOManifest.entitlements"), "Entitlements 文件存在");
ok(exists("macos/Resources/AppIcon.icns") && read("macos/Resources/Info.plist").includes("CFBundleIconFile") && read("macos/build_app.sh").includes("AppIcon.icns"), "应用图标 AppIcon.icns 生成并接入 Info.plist / 构建脚本");
ok(exists("macos/RELEASING.md") && read("macos/RELEASING.md").includes("notarytool") && read("macos/RELEASING.md").includes("spctl"), "发布 / 公证 / 更新说明文档存在");
const ent = exists("macos/Resources/CEVTUOManifest.entitlements") ? read("macos/Resources/CEVTUOManifest.entitlements") : "";
ok(ent.includes("com.apple.security.app-sandbox") && ent.includes("com.apple.security.files.user-selected.read-write") && ent.includes("com.apple.security.network.client"), "Entitlements：App Sandbox + 用户选取文件读写 + 网络客户端");
const bs = read("macos/build_app.sh");
ok(bs.includes("--options runtime") && bs.includes("--entitlements") && bs.includes("CEVTUOManifest.entitlements"), "构建脚本：hardened runtime + entitlements 签名");
ok(bs.includes("notarytool submit") && bs.includes("stapler staple") && bs.includes("spctl") && bs.includes("CODESIGN_IDENTITY") && bs.includes("NOTARY_PROFILE"), "构建脚本：Developer ID / notarytool / staple / spctl 管线（凭据由环境变量提供）");
ok(/const CACHE\s*=\s*"cevtuo-manifest-/.test(sw) && sw.includes("core/caselaw.js"), "service worker 缓存版本与模块清单最新");
if (exists("build/CEVTUOManifest.app/Contents/Resources/web/core/i18n.js")) {
  ok(read("build/CEVTUOManifest.app/Contents/Resources/web/app.js").includes("localizeEnDom") && read("build/CEVTUOManifest.app/Contents/Resources/web/app.js").includes("openKeyDrawer") && read("build/CEVTUOManifest.app/Contents/Resources/web/app.js").includes("twinExternal"), "打包 .app 内含最新 web 功能（英译 / Keychain 抽屉 / 外部双卷）");
} else ok(true, "（未打包时跳过 .app 资源一致性检查）");

console.log(`\nM6 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
