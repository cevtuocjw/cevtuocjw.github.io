// M4 verify：Provenance Threads + Evidence Meter / Red Team 红队 / Case Twins 对案卷 + 因果差异 / Dossier 导出闸门
// Run: bun core/verify-m4.mjs
import { createReferenceCaseState, CaseLog, derive, hashState, applyEvent } from "./case.js";
import {
  provenanceLedger, evidenceCounts, numericProvenance, provenanceChains,
} from "./prov.js";
import {
  STORM_CARDS, redTeam, gateStates, redTeamClarificationEvent, redTeamNoteEvent, PAYBACK_LIMIT_MONTHS, SHIP_DEADLINE_DAYS,
} from "./redteam.js";
import { diffStates, gateSnapshot } from "./twins.js";
import { dossierAudit, privacyScan, FORBIDDEN_TOKENS, ALLOWED_PROV_KINDS } from "./dossier.js";
import { aiProposals, bidSummary } from "./bid.js";
import { clearView } from "./clear.js";
import { economicsOf, cycleModel, acceptanceProtocol } from "./prove.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

const init = createReferenceCaseState();

section("1. Provenance Threads 与 Evidence Meter（真实计数 = 账本行数）");
const ledger0 = provenanceLedger(init);
const c0 = evidenceCounts(init);
ok(c0.sources === 30 && c0.assumptions === 13 && c0.unverified === 2 && c0.aiPending === 3, "初始账本计数：出处 30 · 假设 13 · 待核验 2 · AI 3", JSON.stringify(c0));
ok(ledger0.length === 48 && c0.sources + c0.assumptions + c0.unverified + c0.aiPending === ledger0.length, "计数之和 = 账本行数 48");
ok(new Set(ledger0.map((x) => x.id)).size === ledger0.length, "账本 id 无重复");
ok(ledger0.every((x) => x.label && x.detail && x.anchor && ["source", "assumption", "unverified", "ai"].includes(x.kind)), "每行都有标签 / 明细 / 锚点 / 类型");
const d0 = derive(init);
ok(JSON.stringify(d0.evidence) === JSON.stringify(c0), "derive().evidence 与 evidenceCounts 完全一致（不再是演示值）");
ok(c0.aiPending === Object.keys(aiProposals(init)).length, "AI 待确认数 = aiProposals 条数（3）");
const sDec = applyEvent(init, { type: "clause.decide", clauseId: "c07", status: "Partial", section: "§4.2" });
const cDec = evidenceCounts(sDec);
ok(cDec.aiPending === 2 && cDec.sources === c0.sources && cDec.assumptions === c0.assumptions, "确认条款 c07 后 AI 待确认 3 → 2，其余计数不变");
const sLidar = applyEvent(init, { type: "lidar.set", value: true });
ok(evidenceCounts(sLidar).sources === c0.sources + 1, "加装 LiDAR：LASER 规则来源进入账本（出处 30 → 31）");
const sAcc = applyEvent(init, { type: "acceptance.set", confidence: 0.95, marginPct: 0.03 });
ok(evidenceCounts(sAcc).sources === c0.sources + 1 && provenanceLedger(sAcc).some((x) => x.id === "SRC-ACC"), "写入验收协议：出处 +1（SRC-ACC）");
const sAsm = applyEvent(init, { type: "assumption.set", id: "laborCostYuanMonth", value: 5000 });
const asmItem = provenanceLedger(sAsm).find((x) => x.id === "ASM-laborCostYuanMonth");
ok(asmItem && /5,000/.test(asmItem.detail), "改假设 A-01：账本明细同步为 ¥5,000/月");
const mktBad = structuredClone(init); mktBad.market.source = "";
ok(/无来源/.test(provenanceLedger(mktBad).find((x) => x.id === "SRC-MKT").anchor), "市场来源缺失时账本显式标注无来源");

// 出处链 / 数值溯源
const chains = provenanceChains(init);
ok(Object.keys(chains).sort().join(",") === "acceptance,battery,cost,cycle,payback,ship,tco", "7 条出处链：battery / cycle / ship / payback / tco / acceptance / cost", Object.keys(chains).join(","));
ok(Object.values(chains).every((ch) => ch.title && ch.head && Array.isArray(ch.nodes) && ch.nodes.length >= 3 && ch.nodes.every((n) => n.k && n.v && n.d)), "每条链都有标题 / 头部值 / ≥3 节点（可展开到叶子）");
ok(chains.ship.nodes.some((n) => n.rule && /MECH|UN383/.test(n.k + n.v)) && chains.ship.nodes.some((n) => /核验 2026-12-01/.test(n.v + n.d)), "ship 链展开到 CLEAR 关键路径规则与核验日期");
ok(chains.battery.nodes.some((n) => n.rule && /PACK|UN383/.test(n.v) && /核验/.test(n.d)), "battery 链的规则节点带来源与核验日期");
ok(chains.payback.nodes.some((n) => /CAPEX/.test(n.k + n.v)) && chains.payback.nodes.some((n) => /月度节省/.test(n.k + n.v)), "payback 链包含 CAPEX 与月度节省输入");
ok(chains.acceptance.nodes.some((n) => /N=/.test(n.v)) && chains.acceptance.head.includes("N="), "acceptance 链给出样本量 N", chains.acceptance.head);
ok(chains.cost.head.includes("¥") && chains.cost.nodes.length === 3, "cost 链给出费用区间");
ok(["battery", "cycle", "ship", "payback", "tco", "acceptance", "cost"].every((k) => chains[k].nodes.some((n) => n.rule)), "每条链至少一个 rule 节点（支持「去掉来源」降级实验）");
const np = numericProvenance(init);
const ledgerIds = new Set(ledger0.map((x) => x.id));
ok(Object.keys(np).length === 21, "数值溯源覆盖 21 个数值节点", Object.keys(np).length);
ok(Object.values(np).every((p) => ALLOWED_PROV_KINDS.includes(p.kind) && Array.isArray(p.refs) && p.refs.length > 0 && p.refs.every((r) => ledgerIds.has(r))), "每个数值节点都有合法 provenance 类型且引用可解析到账本");
ok(JSON.stringify(provenanceLedger(init)) === JSON.stringify(ledger0), "账本两次计算一致（确定性）");

section("2. Red Team 红队（6 卡 · 崩坏顺序 · 最脆弱 · 杀手问题 · 补救 · 风险纪要）");
const base = gateStates(init);
ok(STORM_CARDS.length === 6 && STORM_CARDS.map((c) => c.id).join(",") === "ST-LABOR,ST-ACC,ST-PRICE,ST-CERT,ST-TRAFFIC,ST-OFFLINE", "6 张固定风暴卡与顺序");
ok(base.bid === "amber" && base.prove === "green" && base.clear === "green", "原案三关基线：BID 黄 / PROVE 绿 / CLEAR 绿");
ok(near(base.metrics.payback, 23.8095, 1e-3) && near(base.metrics.cycleMin, 28.0667, 1e-3) && base.metrics.shipDays === 18, "基线数字：回本 23.8 月 · 节拍 28.07 min · D+18");
const hInit = hashState(init);
const rt = redTeam(init);
ok(hashState(init) === hInit, "红队风暴是纯函数：原案哈希不变");
ok(rt.selected.length === 6 && !rt.allOff, "默认六张风暴卡全开");
ok(rt.stressed.gates.bid === "red" && rt.stressed.gates.prove === "red" && rt.stressed.gates.clear === "red", "全风暴：三关全部翻红");
ok(near(rt.stressed.metrics.payback, (0.48 * 1.15 * 1e6 + 120000) / (4200 * 0.6 * 6), 1e-3), "全风暴回本 23.8 → 44.4 月", rt.stressed.metrics.payback);
ok(near(rt.stressed.metrics.cycleMin, (60 + 58 * 2 * 28) / 60, 1e-3), "全风暴节拍 → 55.1 min（编组 58）", rt.stressed.metrics.cycleMin);
ok(rt.stressed.metrics.shipDays === 39 && rt.stressed.metrics.accuracy === 90 && rt.stressed.metrics.capex === 672000, "全风暴：最早发运 D+39 · 识别率 90% · CAPEX ¥67.2 万");
ok(rt.stressed.metrics.flags === 3 && rt.stressed.metrics.obligations === 15, "全风暴：待核验/冲突 3（+OFFLINE）· 义务 15 条");
ok(rt.collapsedGates.join(",") === "prove,bid,clear", "崩坏顺序：PROVE → BID → CLEAR", rt.collapsedGates.join(","));
ok(rt.collapseOrder.map((c) => c.cardId).join(",") === "ST-LABOR,ST-ACC,ST-CERT" && rt.collapseOrder.map((c) => c.step).join(",") === "1,2,4", "崩坏对应卡与累积步：ST-LABOR@1 → ST-ACC@2 → ST-CERT@4");
ok(near(rt.collapseOrder[0].paybackBefore, 23.8095, 1e-3) && near(rt.collapseOrder[0].paybackAfter, 600000 / (2520 * 6), 1e-3), "PROVE 先崩：回本 23.8 → 39.7 月（> 30 月阈值）");
ok(rt.collapseOrder[1].reason.includes("90%") && rt.collapseOrder[1].reason.includes("95%"), "BID 次崩：识别率假设 90% < 阈值 95%", rt.collapseOrder[1].reason);
ok(rt.collapseOrder[2].shipBefore === 18 && rt.collapseOrder[2].shipAfter === 39 && rt.collapseOrder[2].reason.includes("D+39"), "CLEAR 随后崩：D+18 → D+39 > D+28", rt.collapseOrder[2].reason);
ok(rt.weakest && rt.weakest.code === "A-01" && rt.weakest.id === "laborCostYuanMonth" && rt.weakest.gate === "prove" && /39\.7/.test(rt.weakest.why), "最脆弱一环 = A-01 当地人工成本（回本 39.7 月第一个越线）", JSON.stringify(rt.weakest));
ok(rt.killerQuestions.length === 3 && rt.killerQuestions.map((k) => k.rule).join(",") === "RT-01,RT-02,RT-03", "三条杀手问题对应崩坏卡 RT-01 / RT-02 / RT-03");
ok(rt.killerQuestions[0].clauseId === "c14" && /4,200/.test(rt.killerQuestions[0].question) && /44\.4/.test(rt.killerQuestions[0].question), "KQ-1 挂 §6.2/c14，引用基准人工 ¥4,200 与受压回本 44.4 月", rt.killerQuestions[0].question);
ok(rt.killerQuestions[1].clauseId === "c09" && /90%/.test(rt.killerQuestions[1].question) && rt.killerQuestions[2].clauseId === "c01" && /D\+39/.test(rt.killerQuestions[2].question), "KQ-2 挂 §4.4/c09（90% vs 95%）· KQ-3 挂 §2.1/c01（D+39）");
ok(rt.killerQuestions.every((k) => k.why && k.suggested && k.impact), "每条杀手问题带原因 / 建议措辞 / 影响");
ok(rt.remedies.length >= 3 && rt.remedies.some((r) => /PROVE \/ 回本/.test(r)) && rt.remedies.some((r) => /BID \/ 验收/.test(r)) && rt.remedies.some((r) => /CLEAR \/ 认证/.test(r)), "补救杠杆覆盖 PROVE 回本 / BID 验收 / CLEAR 认证", rt.remedies.join(" | "));
ok(rt.remedies.some((r) => /≥|≤/.test(r) && /反推 BS-/.test(r)), "补救杠杆来自敏感度 / 反推（含边界与 Run #）");

// 逐卡单测与默认卡顺序一致
const single = Object.fromEntries(STORM_CARDS.map((c) => [c.id, redTeam(init, [c.id])]));
ok(JSON.stringify(single["ST-LABOR"].stressed.gates) === JSON.stringify({ bid: "amber", prove: "red", clear: "green" }), "单卡 ST-LABOR：仅 PROVE 翻红");
ok(JSON.stringify(single["ST-ACC"].stressed.gates) === JSON.stringify({ bid: "red", prove: "green", clear: "green" }), "单卡 ST-ACC：仅 BID 翻红");
ok(JSON.stringify(single["ST-PRICE"].stressed.gates) === JSON.stringify({ bid: "amber", prove: "green", clear: "green" }) && near(single["ST-PRICE"].stressed.metrics.payback, (0.552 * 1e6 + 120000) / 25200, 1e-3), "单卡 ST-PRICE：不翻红，回本 23.8 → 26.7 月");
ok(JSON.stringify(single["ST-CERT"].stressed.gates) === JSON.stringify({ bid: "amber", prove: "green", clear: "red" }) && single["ST-CERT"].stressed.metrics.shipDays === 39, "单卡 ST-CERT：仅 CLEAR 翻红（D+39）");
ok(JSON.stringify(single["ST-TRAFFIC"].stressed.gates) === JSON.stringify({ bid: "amber", prove: "red", clear: "green" }) && near(single["ST-TRAFFIC"].stressed.metrics.cycleMin, 55.1333, 1e-3), "单卡 ST-TRAFFIC：仅 PROVE 翻红（节拍 55.1 min）");
ok(JSON.stringify(single["ST-OFFLINE"].stressed.gates) === JSON.stringify({ bid: "amber", prove: "green", clear: "red" }) && single["ST-OFFLINE"].stressed.metrics.obligations === 15, "单卡 ST-OFFLINE：仅 CLEAR 翻红（+OFFLINE 义务）");
ok(rt.singleCard.every((sc) => JSON.stringify(sc.gates) === JSON.stringify(single[sc.id].stressed.gates)), "全开结果中的逐卡单测 = 各卡单独运行结果");
ok(rt.collapseOrder.every((c) => single[c.cardId].collapsedGates.includes(c.gate)), "崩坏顺序与逐卡单测相加一致");
const rtOff = redTeam(init, []);
ok(rtOff.allOff && rtOff.unchanged && rtOff.collapseOrder.length === 0 && rtOff.weakest === null && rtOff.killerQuestions.length === 0 && rtOff.remedies.length === 0, "关掉全部风暴卡：结果 = 原案（负向对照）");
ok(JSON.stringify(rtOff.stressed.gates) === JSON.stringify(rtOff.base.gates) && rtOff.stressed.metrics.payback === rtOff.base.metrics.payback, "全关：三关状态与数字逐项等于原案");
const rtSub = redTeam(init, ["ST-OFFLINE", "ST-CERT"]);
ok(rtSub.collapsedGates.length === 1 && rtSub.collapsedGates[0] === "clear" && rtSub.collapseOrder[0].cardId === "ST-CERT", "子集风暴（CERT+OFFLINE）：CLEAR 在 ST-CERT 步先崩");
ok(JSON.stringify(redTeam(init)) === JSON.stringify(rt), "红队结果可复算（确定性）");

// 杀手问题 → 澄清问题单
const log = new CaseLog(init);
const kqEv1 = redTeamClarificationEvent(init, rt.killerQuestions[0]);
ok(kqEv1 && kqEv1.type === "clarification.add" && kqEv1.id === "C-04" && kqEv1.rule === "RT-01" && kqEv1.clauseId === "c14" && kqEv1.status === "open", "KQ-1 一键生成澄清事件 C-04（窗口：c14 / RT-01）", JSON.stringify(kqEv1));
log.append(kqEv1);
ok(redTeamClarificationEvent(log.state, rt.killerQuestions[0]) === null, "同一杀手问题不重复生成澄清（负向对照）");
log.append(redTeamClarificationEvent(log.state, rt.killerQuestions[1]));
log.append(redTeamClarificationEvent(log.state, rt.killerQuestions[2]));
ok(log.state.bid.clarifications.length === 6 && log.state.bid.clarifications.slice(3).map((x) => x.id).join(",") === "C-04,C-05,C-06", "三条杀手问题全部进入澄清问题单（C-04 / C-05 / C-06）");
ok(bidSummary(log.state).clarifications === 6, "BID 记分卡澄清计数同步 = 6");

// 收为风险纪要：不改原案数值
const logN = new CaseLog(init);
const noteEv = redTeamNoteEvent(rt);
logN.append(noteEv);
ok(noteEv.type === "redteam.note" && noteEv.note.runId === rt.runId && noteEv.note.collapsed.length === 3 && noteEv.note.killerQuestions.length === 3 && noteEv.note.remedies.length >= 3, "风险纪要事件携带崩坏序列 / 最脆弱 / 杀手问题 / 补救杠杆");
ok(logN.state.redteam.notes.length === 1 && /风险纪要/.test(logN.events[logN.head].label), "风险纪要写入案卷附录且事件标签可读", logN.events[logN.head].label);
const beforeNums = { ship: clearView(init).shipDays, pay: economicsOf(init).paybackMonths, cyc: cycleModel(init), bid: bidSummary(init).verdict };
const afterNums = { ship: clearView(logN.state).shipDays, pay: economicsOf(logN.state).paybackMonths, cyc: cycleModel(logN.state), bid: bidSummary(logN.state).verdict };
ok(JSON.stringify(beforeNums) === JSON.stringify(afterNums), "收为风险纪要后原案数值 / 三关结论零变化");
ok(logN.verifyReplay().ok && hashState(CaseLog.fromManifest(JSON.parse(JSON.stringify(logN.toManifest()))).state) === hashState(logN.state), "风险纪要事件可回放 / 可往返 .manifest");
const mN = JSON.parse(JSON.stringify(logN.toManifest())); mN.events[1].note.collapsed = [];
ok(throws(() => CaseLog.fromManifest(mN)), "篡改风险纪要被哈希校验拦截（负向对照）");

section("3. Case Twins 双卷 / 因果差异 / 从此刻派生");
const logT = new CaseLog(init);
logT.append({ type: "battery.set", from: 1.2, to: 2.0 });
logT.append({ type: "lidar.set", from: false, value: true });
logT.append({ type: "whatif.set", id: "ceHeld", value: false });
logT.append({ type: "clause.decide", clauseId: "c07", status: "Partial", section: "§4.2" });
logT.append({ type: "cars.set", from: 29, to: 31 });
const twin = diffStates(init, logT.state);
ok(twin.gates.bid >= 1 && twin.gates.prove >= 1 && twin.gates.clear >= 3, "对案台三关差异计数：BID / PROVE / CLEAR 均有差异", JSON.stringify(twin.gates));
ok(twin.items.length === twin.total && twin.total === twin.gates.bid + twin.gates.prove + twin.gates.clear, "差异总数 = 三关计数之和");
ok(twin.causes.some((c) => /电池容量 1\.2 kWh → 2\.0 kWh/.test(c)) && twin.causes.some((c) => /LiDAR 关 → 开/.test(c)) && twin.causes.some((c) => /已有 CE 认证 开 → 关/.test(c)), "因果芯片来源：电池 / LiDAR / CE What-if", twin.causes.join(" | "));
ok(twin.items.some((i) => i.id === "bid:clause:c07" && i.label.includes("§4.2") && i.left === "待定" && i.right === "部分符合"), "BID 差异：§4.2 待定 → 部分符合");
ok(twin.items.some((i) => i.id === "prove:cycle" && /min/.test(i.left) && /min/.test(i.right)), "PROVE 差异：整列节拍左右值");
ok(twin.items.some((i) => i.id === "clear:ob:add:LASER") && twin.items.some((i) => i.id === "clear:ob:add:CE_NEW") && twin.items.some((i) => i.id === "clear:ob:PACK"), "CLEAR 差异：新增 LASER / CE_NEW，PACK 工期变化");
ok(twin.items.some((i) => i.id === "clear:ob:PACK" && i.cause.includes("6→11")), "PACK 变化的因果芯片显示工期 6→11");
ok(twin.items.some((i) => i.id === "clear:ship" && i.left === "D+18" && i.right === "D+25"), "CLEAR 最早发运 D+18 → D+25");
ok(twin.items.every((i) => i.label && i.left !== undefined && i.right !== undefined && i.cause && i.gate), "每个差异项都有标签 / 左右值 / 因果 / 所属关");
ok(JSON.stringify(diffStates(init, init)) === JSON.stringify(diffStates(init, init)) && diffStates(init, init).empty === true, "相同两卷差异为空（负向对照）");
const onlyBat = diffStates(init, applyEvent(init, { type: "battery.set", to: 2.0 }));
ok(onlyBat.gates.bid === 0 && onlyBat.gates.clear >= 1 && onlyBat.causes.join().includes("电池容量"), "仅改电池：BID 零差异，CLEAR 有差异");
// 派生分支
const headBefore = logT.head, hashBefore = hashState(logT.state);
const fork = logT.forkAt(1);
ok(fork !== logT && logT.head === headBefore && hashState(logT.state) === hashBefore, "从此刻派生：原案 head 与哈希不变");
ok(fork.head === 0 && fork.events[0].label.includes("派生自 #1") && fork.state.product.batteryWh === 2.0 && fork.state.product.lidar === false, "派生卷以事件 #1 状态为起点（2.0 kWh · 无 LiDAR）");
ok(diffStates(logT.stateAt(1), fork.state).empty === true, "派生后未改动项差异为空（程序化 diff 为空）");
fork.append({ type: "cars.set", from: 29, to: 33 });
ok(fork.state.site.cars === 33 && logT.state.site.cars === 31 && hashState(logT.state) === hashBefore, "在派生卷上继续改：原案不受影响");
ok(fork.verifyReplay().ok && logT.verifyReplay().ok, "原案与派生卷回放哈希均一致");

section("4. Dossier Press 导出闸门 / 过期检查 / 隐私闸门 / 附录");
const audit0 = dossierAudit(init);
ok(audit0.ready === true && audit0.issues.length === 0, "初始案卷通过导出闸门");
ok(audit0.stats.numericChecked === 21 && audit0.stats.numericCovered === 21 && audit0.stats.ledgerCount === 48, "闸门统计：21/21 数值有出处或假设标记 · 账本 48 行");
ok(audit0.stats.privacy === true && audit0.stats.stale === false && audit0.warnings.some((w) => /待核验/.test(w)), "隐私闸门通过 · 未过期 · 待核验/冲突列为警示（不阻断）");
const auditStale = dossierAudit(init, { stale: true });
ok(auditStale.ready === false && auditStale.issues.some((x) => x.code === "STALE"), "案卷过期（压印后参数改动）→ 拦截并提示重新压印");
const auditMkt = dossierAudit(mktBad);
ok(auditMkt.ready === false && auditMkt.issues.some((x) => x.code === "MARKET-SRC"), "市场档案缺出处 → 导出被拦截（负向对照）");
const sAnchor = structuredClone(init);
sAnchor.tender.clauses = sAnchor.tender.clauses.map((c) => (c.id === "c07" ? { ...c, page: 0 } : c));
sAnchor.bid.matrix = { ...sAnchor.bid.matrix, c07: { status: "Partial" } };
ok(dossierAudit(sAnchor).issues.some((x) => x.code === "CLAUSE-ANCHOR" && x.clauseId === "c07"), "已判定条款缺原文锚点 → 拦截（负向对照）");
const sEmptyAcc = structuredClone(init);
sEmptyAcc.prove.acceptance = { confidence: 0.95, marginPct: 0.03 };
sEmptyAcc.tender.clauses = [];
ok(dossierAudit(sEmptyAcc).issues.some((x) => x.code === "ACCEPTANCE-EMPTY"), "验收协议无指标出处 → 拦截（负向对照）");
const sPrivacy = structuredClone(init); sPrivacy.meta.title = "中铁特货 JSQ车体项目";
ok(dossierAudit(sPrivacy).issues.some((x) => x.code === "PRIVACY"), "隐私闸门：受限标识进入状态 → 拦截（负向对照）");
ok(privacyScan(init).length === 0 && privacyScan({ a: "HIT ERTG" }).length >= 1 && FORBIDDEN_TOKENS.length >= 3, "隐私扫描：参考案干净，合成受限串被检出");
// 压入附录事件
const logD = new CaseLog(init);
const appendEv = { type: "dossier.append", kind: "twins", title: "对案台：初始 vs 现在", summary: "BID 0 · PROVE 0 · CLEAR 0" };
logD.append(appendEv);
ok(logD.state.dossier.appendices.length === 1 && logD.state.dossier.appendices[0].kind === "twins" && /压入案卷附录/.test(logD.events[logD.head].label), "压入案卷附录事件写入 state.dossier.appendices");
ok(clearView(logD.state).shipDays === clearView(init).shipDays && economicsOf(logD.state).paybackMonths === economicsOf(init).paybackMonths, "压入附录不改变原案数值");
ok(throws(() => applyEvent(init, { type: "dossier.append" }), /缺少 title/), "dossier.append 缺 title 抛错（负向对照）");
const manifestD = logD.toManifest();
ok(privacyScan(manifestD).length === 0 && manifestD.state.dossier.appendices.length === 1, "导出 .manifest 通过隐私扫描并携带附录");
ok(logD.verifyReplay().ok && hashState(CaseLog.fromManifest(JSON.parse(JSON.stringify(manifestD))).state) === hashState(logD.state), "附录事件可回放 / 可往返 .manifest");

console.log(`\nM4 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
