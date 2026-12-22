// M1 verify：BID 读标（条款矩阵 / 体检 SL-01~08 / AI 预填 / 澄清 / 记分卡 / 事件溯源 / 文本解析）
// Run: bun core/verify-m1.mjs
import { createReferenceCaseState, CaseLog, derive, hashState, applyEvent } from "./case.js";
import {
  referenceTender, extractMetrics, parseTenderText, lintTender, effectiveStatus, canSetStatus,
  aiProposals, bidSummary, clarificationFromFinding, findClarification, CLAR_NEXT, STATUS_CN,
} from "./bid.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }

section("1. 参考 RFP 种子与记分卡初始态");
const init = createReferenceCaseState();
const sum0 = bidSummary(init);
ok(init.tender.clauses.length === 15, "15 条条款（带原文锚点与指标）", init.tender.clauses.length);
ok(sum0.counts.Comply === 8 && sum0.counts.Partial === 4 && sum0.counts.Unresolved === 3, "8 符合 / 4 部分 / 3 待定", JSON.stringify(sum0.counts));
ok(sum0.verdict === "有条件下投" && sum0.status === "amber", "记分卡：有条件下投（amber）", sum0.verdict + "/" + sum0.status);
ok(derive(init).bidStatus === "amber", "derive().bidStatus 联动 = amber");

section("2. 需求体检 SL-01 ~ SL-08（确定性）");
const f1 = lintTender(init), f2 = lintTender(init);
ok(JSON.stringify(f1) === JSON.stringify(f2), "两次运行结果完全一致（确定性）");
ok(f1.length === 8, "8 条体检发现", f1.length);
const rules = [...new Set(f1.map((f) => f.rule))].sort();
ok(JSON.stringify(rules) === JSON.stringify(["SL-01", "SL-02", "SL-03", "SL-04", "SL-05", "SL-06", "SL-07", "SL-08"]), "SL-01~SL-08 各命中一次", rules.join(","));
const byRule = Object.fromEntries(f1.map((f) => [f.rule, f]));
ok(byRule["SL-02"].severity === "red" && byRule["SL-02"].clauseIds[0] === "c04", "SL-02 红 · §3.4 ≤10ms 无测量点");
ok(byRule["SL-05"].severity === "red" && byRule["SL-05"].clauseIds.join(",") === "c04,c12", "SL-05 红 · §3.4 与 §5.1 冲突", byRule["SL-05"].clauseIds.join(","));
ok(/30\s*TB/.test(byRule["SL-03"].why), "SL-03 算出 ≥30 TB 容量账", byRule["SL-03"].why);
ok(byRule["SL-01"].clauseIds[0] === "c09" && byRule["SL-04"].clauseIds[0] === "c09", "SL-01 / SL-04 命中 §4.4 识别率");
ok(byRule["SL-06"].clauseIds[0] === "c11", "SL-06 命中 §4.6 可用率缺整改");
ok(byRule["SL-07"].severity === "grey" && byRule["SL-07"].clauseIds[0] === "c05", "SL-07 灰 · §3.5 单位/范围歧义");
ok(byRule["SL-08"].clauseIds[0] === "c08", "SL-08 命中 §4.3 IP65 + 高压水冲洗");
ok(f1.every((f) => f.anchors.length > 0 && f.anchors[0].page > 0 && f.suggestion && f.clarification?.question), "每条发现都有原文锚点 / 建议 / 澄清措辞");

section("3. 证据闸门（无证据不得判符合/部分符合）");
const c04 = init.tender.clauses.find((c) => c.id === "c04");
const c07 = init.tender.clauses.find((c) => c.id === "c07");
ok(canSetStatus(c04, "Comply").ok === false, "c04 无证据：Comply 被拒");
ok(canSetStatus(c04, "Partial").ok === false, "c04 无证据：Partial 被拒");
ok(canSetStatus(c04, "Unresolved").ok === true && canSetStatus(c04, "Deviate").ok === true, "c04 仍可判 待定 / 偏离");
ok(canSetStatus(c07, "Partial").ok === true, "c07 有证据：Partial 允许");
let threw = false;
try { applyEvent(init, { type: "clause.decide", clauseId: "c04", status: "Comply" }); } catch (e) { threw = /缺证据/.test(e.message); }
ok(threw, "applyEvent 强校验：c04→Comply 抛错（负向对照）");
ok(effectiveStatus(init, c04) === "Unresolved", "未决定条款 effectiveStatus = Unresolved");

section("4. AI 预填（只建议，不替人确认）");
const ai = aiProposals(init);
ok(Object.keys(ai).sort().join(",") === "c04,c07,c12", "只为 3 条未决条款给建议", Object.keys(ai).join(","));
ok(ai.c04.status === "Unresolved" && typeof ai.c04.confidence === "number" && ai.c04.basis, "c04 建议 Unresolved + 置信度 + 依据");
ok(ai.c07.status === "Partial" && /30 TB/.test(ai.c07.basis), "c07 建议 Partial · 依据 30 TB", ai.c07.basis);
ok(effectiveStatus(init, c07) === "Unresolved", "AI 建议不等于决定：c07 仍是 Unresolved（待确认）");

section("5. 条款决定事件 + 记分卡联动 + Rewind + .manifest");
const log = new CaseLog(init);
const h0 = hashState(log.state);
log.append({ type: "clause.decide", clauseId: "c07", status: "Partial", section: "§4.2" });
ok(effectiveStatus(log.state, c07) === "Partial", "确认 c07 → Partial");
ok(!("c07" in aiProposals(log.state)), "已决定条款不再出现在 AI 建议里");
log.append({ type: "clause.decide", clauseId: "c04", status: "Deviate", section: "§3.4" });
const sumD = bidSummary(log.state);
ok(sumD.hardFail === true && sumD.verdict === "不建议投" && sumD.status === "red", "强制条款偏离 → 硬门槛未过 / 不建议投 / 红灯", sumD.verdict);
ok(derive(log.state).bidStatus === "red", "derive().bidStatus 联动翻红");
ok(hashState(log.stateAt(0)) === h0 && bidSummary(log.stateAt(0)).verdict === "有条件下投", "Rewind 到 #0 恢复初始记分卡");
ok(log.verifyReplay().ok, "事件回放哈希全部一致");
const m = JSON.parse(JSON.stringify(log.toManifest()));
const log2 = CaseLog.fromManifest(m);
ok(hashState(log2.state) === hashState(log.state) && bidSummary(log2.state).verdict === "不建议投", ".manifest 往返带走 BID 状态");

section("6. 澄清问题单（发现 → 澄清 → 状态推进）");
const fSL06 = f1.find((f) => f.rule === "SL-06");
ok(findClarification(init, "SL-06", "c11") === null, "SL-06 尚未生成澄清");
const cl = clarificationFromFinding(init, fSL06);
ok(cl && cl.id === "C-04" && cl.rule === "SL-06" && cl.clauseId === "c11" && cl.status === "open", "从 SL-06 生成 C-04", JSON.stringify(cl));
log.append({ type: "clarification.add", ...cl });
ok(findClarification(log.state, "SL-06", "c11")?.id === "C-04", "C-04 已写入案卷");
ok(clarificationFromFinding(log.state, fSL06) === null, "同一发现不会重复生成澄清（负向对照）");
log.append({ type: "clarification.set", id: "C-04", status: CLAR_NEXT.open });
ok(findClarification(log.state, "SL-06", "c11").status === "sent", "澄清状态 open → sent");
let badClar = false;
try { log.append({ type: "clarification.set", id: "C-99", status: "sent" }); } catch (e) { badClar = /未知澄清/.test(e.message); }
ok(badClar, "未知澄清 id 抛错（负向对照）");
ok(bidSummary(log.state).clarifications === 4, "澄清计数 4");

section("7. 文本切分与指标抽取（真实规则，不依赖内置条款）");
const sample = "§3.4 端到端传输时延应 ≤10 ms。\n§4.4 防撬锁识别准确率 ≥90%；\n§4.6 系统可用率 ≥99%，验收以现场试运行为准。\n5.2 质保期不少于 24 个月，质保期内提供 48 小时响应。";
const parsed = parseTenderText(sample);
ok(parsed.length === 4, "4 条切分", parsed.length);
ok(parsed[0].metrics.some((x) => x.type === "latency_ms" && x.value === 10), "抽到时延 10 ms");
ok(parsed[1].metrics.some((x) => x.type === "accuracy_pct" && x.value === 90), "抽到识别率 90%");
ok(parsed[2].metrics.some((x) => x.type === "availability_pct" && x.value === 99), "抽到可用率 99%");
ok(parsed[3].section === "§5.2", "无 § 前缀的条款号也归一化为 §5.2", parsed[3].section);
const fakeState = { ...init, tender: { ...init.tender, clauses: parsed }, bid: { matrix: {}, clarifications: [] } };
const pf = lintTender(fakeState);
ok(pf.some((x) => x.rule === "SL-02"), "解析出的文本也能命中 SL-02");
ok(pf.some((x) => x.rule === "SL-01"), "解析出的文本也能命中 SL-01");
ok(extractMetrics("图像采集部件防护等级达到 IP65").some((x) => x.type === "ip_rating" && x.value === "IP65"), "抽到 IP65");

console.log(`\nM1 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
