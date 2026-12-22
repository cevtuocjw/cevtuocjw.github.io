// M7 verify：新建案卷 / 本地工作区 / 证据附件 / AI 建议 / 规则库 / SHA-256 / 导出 / 先例管理 / 可访问性 / 性能
// Run: bun core/verify-m7.mjs
import fs from "node:fs";
import { sha256Hex, hmacSha256Hex, utf8Bytes } from "./sha256.js";
import {
  SCHEMA, LEGACY_SCHEMA_V1, createReferenceCaseState, CaseLog, hashState, legacyHashState,
  applyEvent, signManifest, verifyManifestSignature,
} from "./case.js";
import { createNewCaseState, caseIdFromTitle } from "./newcase.js";
import { parseTenderText, aiProposals, canSetStatus } from "./bid.js";
import { clearView } from "./clear.js";
import { derive } from "./case.js";
import { provenanceLedger, evidenceCounts, numericProvenance } from "./prov.js";
import { dossierAudit, privacyScan } from "./dossier.js";
import { manifestToMarkdown, manifestToCsv, manifestToHtml } from "./export.js";
import { seedCaseLaw, precedentFromManifest, matchPrecedents } from "./caselaw.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const exists = (rel) => fs.existsSync(new URL(rel, import.meta.url));
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

section("1. 完整性：SHA-256 / HMAC / schema v2 / 迁移 / 签名");
ok(sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 向量 abc 正确");
ok(sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "SHA-256 空串向量正确");
ok(sha256Hex("中文 UTF-8") === sha256Hex(utf8Bytes("中文 UTF-8")) && /^[0-9a-f]{64}$/.test(sha256Hex("中文 UTF-8")), "SHA-256 UTF-8 中文 / 64 hex");
ok(hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog") === "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8", "HMAC-SHA-256 RFC 向量正确");
const init = createReferenceCaseState();
ok(SCHEMA === "cevtuo.manifest.case/2" && hashState(init).length === 64, "schema v2 + 64 位 SHA-256 状态哈希");
const log = new CaseLog(init);
const m = log.toManifest();
ok(m.hashAlg === "SHA-256" && m.hashes.every((h) => h.length === 64), "toManifest 标注 SHA-256 与 64 位哈希");
// v1 迁移
const m1 = structuredClone(m);
m1.schema = LEGACY_SCHEMA_V1; delete m1.hashAlg;
const l1 = new CaseLog(init);
l1.append({ type: "battery.set", from: 1.2, to: 2.0 });
const m1s = l1.toManifest();
m1.events = m1s.events; m1.hashes = m1s.events.map((_, i) => legacyHashState(l1.stateAt(i)));
const mig = CaseLog.fromManifest(m1);
ok(mig.state.product.batteryWh === 2 && hashState(mig.state) === hashState(l1.state), "v1（FNV 哈希）旧案可校验并迁移为 v2 SHA-256");
const m1bad = structuredClone(m1); m1bad.hashes[1] = "00000000";
ok(throws(() => CaseLog.fromManifest(m1bad)), "v1 篡改哈希仍被拦截（负向对照）");
const signed = signManifest(m, "local-secret");
ok(signed.integrity.alg === "SHA-256" && verifyManifestSignature(signed, "local-secret").ok, "HMAC 签名生成并验证通过");
ok(!verifyManifestSignature(signed, "wrong-key").ok, "错误密钥验签失败（负向对照）");
const tampered = structuredClone(signed); tampered.caseId = "evil";
ok(!verifyManifestSignature(tampered, "local-secret").ok, "签名后篡改 caseId 验签失败");
ok(throws(() => CaseLog.fromManifest(tampered)) || !verifyManifestSignature(tampered, "local-secret").ok, "篡改文件不可通过签名核验");

section("2. 新建案卷");
const rfp = "3.1 机器人须支持自主巡检与遥控，巡检图像实时上传。\n3.4 端到端传输时延应 ≤10 ms。\n4.4 识别准确率 ≥90%，需提供测试样本量。\n5.3 质保期不少于 24 个月。";
const nc = createNewCaseState({ title: "雅加达港巡检案", productName: "港口巡检机器人 P-2", marketName: "印度尼西亚", batteryWh: 1.5, unitPriceM: 0.6, laborCostYuanMonth: 3800, cars: 18, tenderText: rfp, deadline: "2027-05-01", stamp: "20261222" });
ok(nc.meta.caseId === "case-20261222" && nc.meta.subtitle === "新建案卷" && nc.tender.clauses.length === 4, "新建案卷：元数据 + 4 条款解析");
ok(nc.tender.clauses.every((c) => /^n\d{2}$/.test(c.id) && Array.isArray(c.evidence) && c.evidence.length === 0), "解析条款重编号且证据为空");
ok(nc.site.cars === 18 && nc.product.batteryWh === 1.5 && nc.bid.matrix && Object.keys(nc.bid.matrix).length === 0, "新建案卷产品 / 现场 / 空矩阵");
ok(parsecCheck(), "parseTenderText 指标抽取接入新建案卷");
function parsecCheck() { return nc.tender.clauses.some((c) => (c.metrics || []).some((x) => x.type === "latency_ms")) && nc.tender.clauses.some((c) => (c.metrics || []).some((x) => x.type === "accuracy_pct")); }
ok(throws(() => createNewCaseState({ title: "x", productName: "p", marketName: "m" })), "标题过短抛错（负向对照）");
ok(throws(() => createNewCaseState({ title: "测试案卷", productName: "p", marketName: "m", batteryWh: 9 })), "电池超范围抛错（负向对照）");
ok(throws(() => createNewCaseState({ title: "测试案卷", productName: "p", marketName: "m", cars: 0 })), "编组 0 抛错（负向对照）");
const ncLog = new CaseLog(nc, "2026-12-22T09:00:00+08:00", "新建案卷");
const ncD = derive(ncLog.state);
ok(ncLog.events[0].label === "新建案卷" && ncD.cycleMin > 0 && ncD.shipDays === 18, "新建案卷可派生（节拍 / CLEAR 18 天）");
ok(dossierAudit(ncLog.state).ready, "新建案卷 Dossier 闸门通过（动态出处引用）");
ok(caseIdFromTitle("Port Inspection Robot") === "case-port-inspection-robot-20261222", "caseId 生成稳定 slug");

section("3. 证据附件（哈希 · 条款关联 · 出处账本）");
const evHash = sha256Hex("ISO 9001 certificate demo evidence");
const l2 = new CaseLog(nc, "2026-12-22T09:00:00+08:00", "新建案卷");
const cid0 = l2.state.tender.clauses[0].id;
l2.append({ type: "evidence.attach", id: "E-" + evHash.slice(0, 10), name: "cert.txt", size: 34, mime: "text/plain", sha256: evHash, targetType: "clause", targetId: cid0, contentBase64: "SVNP", attachedAt: "2026-12-22T10:00:00+08:00" });
ok(l2.state.evidence.attachments.length === 1 && l2.state.evidence.attachments[0].sha256 === evHash, "evidence.attach 写入附件与 SHA-256");
ok(l2.state.tender.clauses[0].evidence.includes("cert.txt"), "附件关联条款后自动补入条款证据");
ok(canSetStatus(l2.state.tender.clauses[0], "Comply").ok, "补入证据后条款可判为符合");
const led = provenanceLedger(l2.state);
ok(led.some((x) => x.id === "SRC-ATT-E-" + evHash.slice(0, 10) && x.kind === "source"), "出处账本出现附件行 SRC-ATT-*");
ok(evidenceCounts(l2.state).sources > evidenceCounts(nc).sources, "Evidence Meter 出处计数随附件增长");
ok(numericProvenance(ncLog.state).batteryWh.refs.every((r) => led.some((x) => x.id === r)) && dossierAudit(l2.state).ready, "动态出处引用仍全部可解析");
ok(throws(() => l2.append({ type: "evidence.attach", id: "E-bad", name: "x", size: 1, sha256: "nothex" })), "非法哈希附件被拒绝（负向对照）");
l2.append({ type: "evidence.remove", id: "E-" + evHash.slice(0, 10) });
ok(l2.state.evidence.attachments.length === 0 && !l2.state.tender.clauses[0].evidence.includes("cert.txt"), "evidence.remove 移除附件并清理条款证据");
ok(throws(() => l2.append({ type: "evidence.remove", id: "E-nope" })), "移除不存在附件抛错（负向对照）");

section("4. AI 建议（事件化 · 仍需人工确认 · 无直接改矩阵）");
const l3 = new CaseLog(nc, "2026-12-22T09:00:00+08:00", "新建案卷");
let before = JSON.stringify(l3.state);
let prop0 = aiProposals(l3.state)[cid0];
ok(prop0 && prop0.status === "Unresolved", "初始 aiProposals 给默认建议");
l3.append({ type: "ai.suggest", cid: cid0, status: "Partial", confidence: 0.61, basis: "缺样本量，建议澄清", source: "mock-model", at: "2026-12-22T10:00:00+08:00" });
const prop1 = aiProposals(l3.state)[cid0];
ok(prop1.status === "Partial" && prop1.confidence === 0.61 && prop1.basis.includes("样本量"), "ai.suggest 事件覆盖 AI 建议");
ok(l3.state.bid.matrix[cid0] === undefined, "AI 建议不写矩阵决定（须人工 clause.decide）");
ok(provenanceLedger(l3.state).some((x) => x.id === "AI-" + cid0), "AI 建议进出处账本（待人工确认）");
ok(throws(() => l3.append({ type: "ai.suggest", cid: cid0, status: "Bogus" })), "非法 AI 状态被拒绝（负向对照）");

section("5. 规则库维护 / 来源过期预警");
const oldDate = "2025-01-01";
const l4 = new CaseLog(createReferenceCaseState());
const rule = { id: "CUSTOM_AUDIT", domain: "service", label: "第三方抽检", when: "客户要求", days: 4, deps: [], cost: { low: 1000, mid: 2000, high: 3000 }, source_url: "https://example.org/rules", source_org: "自定义规则库", verified_on: oldDate, markets: ["MY"], evidence: ["抽检报告"] };
l4.append({ type: "rule.add", rule });
const cv4 = clearView(l4.state);
ok(cv4.customRules === 1 && cv4.rows.some((r) => r.id === "CUSTOM_AUDIT" && r.custom), "rule.add 自定义规则激活进入 CLEAR DAG");
ok(cv4.expiredSources.some((x) => x.id === "CUSTOM_AUDIT"), "来源核验超过 365 天进入过期预警");
ok(dossierAudit(l4.state).warnings.some((w) => w.includes("来源过期")), "Dossier 警告提示过期规则来源");
ok(throws(() => l4.append({ type: "rule.add", rule: { ...rule, id: "MECH" } })), "与内置规则 ID 冲突被拒绝（负向对照）");
ok(throws(() => l4.append({ type: "rule.add", rule: { ...rule, id: "BAD RUle" } })), "非法规则 ID 被拒绝（负向对照）");
ok(throws(() => l4.append({ type: "rule.add", rule: { ...rule, id: "NODEPS", source_url: "ftp://x" } })), "非法来源 URL 被拒绝（负向对照）");
l4.append({ type: "rule.remove", id: "CUSTOM_AUDIT" });
ok(clearView(l4.state).customRules === 0 && !clearView(l4.state).rows.some((r) => r.id === "CUSTOM_AUDIT"), "rule.remove 移除自定义规则");

section("6. 导出（Markdown / CSV / HTML）");
const refLog = new CaseLog(createReferenceCaseState());
const md = manifestToMarkdown(refLog);
const csv = manifestToCsv(refLog);
const html = manifestToHtml(refLog);
ok(md.includes("# CEVTUO MANIFEST") && md.includes("BID 条款矩阵") && md.includes("状态哈希（SHA-256）"), "Markdown 导出含标题 / 矩阵 / 哈希");
ok(md.includes("CLEAR 义务与关键路径") && md.includes("MECH") && md.includes("D+18"), "Markdown 导出含 CLEAR 义务表");
ok(csv.startsWith("section,item,value,detail,source") && csv.includes("clause") && csv.includes("obligation"), "CSV 导出表头与条款 / 义务行");
ok(html.startsWith("<!DOCTYPE html>") && html.includes("BID 条款矩阵") && html.includes("@media") === false && html.includes("CEVTUO MANIFEST"), "HTML 导出可打印文档");
const htmlTxt = manifestToHtml(new CaseLog(nc, "2026-12-22T09:00:00+08:00", "新建案卷"));
ok(htmlTxt.includes("雅加达港巡检案") && htmlTxt.includes("暂无条款") === false, "新建案卷导出包含解析条款");

section("7. 本地工作区 / 先例库 / 可访问性 / 文案静态检查");
const js = read("../web/app.js"), css = read("../web/app.css"), sw = read("../web/sw.js");
ok(js.includes("cevtuo.workspace.v1") && js.includes("persistWorkspace()") && js.includes("initWorkspace()"), "工作区 localStorage 自动保存 / 启动恢复");
ok(js.includes("openWorkspaceDrawer") && js.includes("switchWorkspaceCase") && js.includes("duplicateWorkspaceCase") && js.includes("deleteWorkspaceCase"), "多案卷：打开 / 切换 / 复制 / 删除");
ok(js.includes("openNewCaseDrawer") && js.includes("createCaseFromDrawer") && js.includes("createNewCaseState"), "新建案卷抽屉接入核心校验");
ok(js.includes("openCaseLawDrawer") && js.includes("cl-search") === false && js.includes("clSearch") && js.includes("cl-del") && js.includes("cl-clear") && js.includes("clImport"), "先例库管理：搜索 / 删除 / 清空 / 导入");
ok(js.includes("privacyScan(m).length") && js.includes("拒绝"), "先例导入经隐私闸门扫描受限标识");
ok(js.includes("evidenceFile") && js.includes("evTarget") && js.includes("sha256Hex(u8)") && js.includes("remaining") === false, "证据附件 UI 计算 SHA-256 并可关联条款");
ok(js.includes("aiEndpoint") && js.includes("generateAiSuggestions") && js.includes('type: "ai.suggest"') && js.includes("pendingAiRequest"), "AI 可选联网建议（OpenAI-compatible）写事件需人工确认");
ok(js.includes("ruleFile") && js.includes("rule-remove") && js.includes("expiredSources"), "规则库导入 / 移除 / 过期预警 UI");
ok(js.includes("export-md") && js.includes("export-csv") && js.includes("export-html") && js.includes("export-print"), "Dossier 导出 Markdown / CSV / HTML / 打印");
ok(js.includes("signManifest") && js.includes("verifyManifestSignature") && js.includes("HMAC-SHA-256"), "可选 HMAC-SHA-256 签名导出 / 验签");
ok(js.includes("showDrawer") && js.includes('setAttribute("role", "dialog")') && js.includes('aria-modal') && js.includes("e.key === \"Tab\"") && js.includes("lastFocusBeforeDrawer"), "抽屉可访问性：dialog / aria-modal / 焦点陷阱 / 焦点恢复");
ok(/@media print\{/.test(css), "Web 打印样式表存在");
ok(sw.includes("../core/newcase.js") && sw.includes("../core/export.js") && sw.includes("../core/sha256.js") && sw.includes("cevtuo-manifest-m7-v1"), "Service Worker 预缓存新模块与新版本");
if (exists("../perf/en-residual.json")) {
  const er = JSON.parse(read("../perf/en-residual.json"));
  ok(er.ok === true && er.errors.length === 0, "英文模式界面骨架中文残留自动断言通过（perf/en-residual.cjs）");
} else ok(false, "英文残留结果 perf/en-residual.json 缺失");
const perf = JSON.parse(read("../perf/results.json"));
ok(perf.pass === true && perf.replay.fps >= 50, "既有 60fps 基准仍通过");
if (exists("../perf/stress-results.json")) {
  const sr = JSON.parse(read("../perf/stress-results.json"));
  ok(sr.ok === true && sr.replayMs < 1500 && sr.deriveMs < 1000, `压力基准通过（${sr.clauses} 条款 · ${sr.events} 事件 · replay ${sr.replayMs}ms · derive ${sr.deriveMs}ms）`);
} else ok(false, "压力基准结果 perf/stress-results.json 缺失");

console.log(`\nM7 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
