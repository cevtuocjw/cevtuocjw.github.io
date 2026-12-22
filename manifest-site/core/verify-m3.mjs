// M3 verify：CLEAR 通关规则引擎（六域义务 / 来源三字段校验 / 依赖 DAG 与关键路径 / 费用区间 / 风险库 / What-if 精确差异 / 事件溯源）
// Run: bun core/verify-m3.mjs
import { createReferenceCaseState, CaseLog, derive, hashState, applyEvent } from "./case.js";
import {
  CLEAR_RULES, CLEAR_RISKS, CLEAR_RULESET, CLEAR_DISCLAIMER, CLEAR_DOMAINS, WHATIF_LABELS,
  clearView, clearDiff, validateRuleSources, validateRuleLibrary, whatifOf,
} from "./clear.js";
import { shipDaysOf } from "./prove.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

const init = createReferenceCaseState();
const v0 = clearView(init);

section("1. 规则库完整性：三字段来源校验 / 六域 / 费用区间 / 证据");
ok(CLEAR_RULES.length === 17, "规则库 17 条规则", CLEAR_RULES.length);
ok(validateRuleSources(CLEAR_RULES).length === 0, "全部规则带合法 source_url / source_org / verified_on");
ok(validateRuleLibrary(CLEAR_RULES).length === 0, "规则库校验通过（域名 / 市场 / 证据 / 费用区间）");
ok(validateRuleSources(CLEAR_RISKS).length === 0, "风险库 8 条也全部带三字段来源");
ok(new Set(CLEAR_RULES.map((r) => r.id)).size === CLEAR_RULES.length, "规则 id 无重复");
const allIds = new Set(CLEAR_RULES.map((r) => r.id));
ok(CLEAR_RULES.every((r) => (r.deps || []).every((d) => allIds.has(d))), "依赖引用全部指向已定义规则");
ok(CLEAR_RULES.every((r) => Array.isArray(r.markets) && r.markets.includes("MY")), "每条规则标注适用市场（MY）");
ok(CLEAR_RULES.every((r) => r.source_url && r.source_org && /^\d{4}-\d{2}-\d{2}$/.test(r.verified_on)), "来源三字段逐一非空 + 日期格式 YYYY-MM-DD");
ok(CLEAR_DISCLAIMER.includes("规划辅助") && CLEAR_DISCLAIMER.includes("认证机构和海关要求"), "固定免责声明：规划辅助，最终以认证机构和海关要求为准");
ok(CLEAR_DOMAINS.length === 6 && CLEAR_DOMAINS.map((d) => d.name).join(",") === "认证与准入,电池与运输,归类与税费,数据与网络安全,实体与人员,售后与合同", "六域名称与顺序");

// 负向对照：缺失来源的规则被排除，且报告缺失字段
const badRules = CLEAR_RULES.map((r) => (r.id === "WARRANTY" ? { ...r, source_url: "" } : r));
const issues = validateRuleSources(badRules);
ok(issues.length === 1 && issues[0].ruleId === "WARRANTY" && issues[0].missing.includes("source_url"), "来源校验检出缺失 source_url（负向对照）");
const vBad = clearView(init, badRules);
ok(vBad.sourceIssues.length === 1 && vBad.sourceIssues[0].ruleId === "WARRANTY" && !vBad.rows.some((r) => r.id === "WARRANTY"), "无来源规则被排除出义务表并列入 sourceIssues");
const badOrg = CLEAR_RULES.map((r) => (r.id === "MECH" ? { ...r, source_org: "", verified_on: "2026/12/01" } : r));
const isOrg = validateRuleSources(badOrg);
ok(isOrg.length === 1 && isOrg[0].missing.includes("source_org") && isOrg[0].missing.includes("verified_on"), "同时缺 source_org / 日期格式错误均被检出");
const vCascade = clearView(init, badOrg);
ok(!vCascade.rows.some((r) => r.id === "MECH") && !vCascade.rows.some((r) => r.id === "EMC"), "无来源规则的下游依赖级联排除（不抛空结果）");
const badCost = CLEAR_RULES.map((r) => (r.id === "HS" ? { ...r, cost: { low: 9, mid: 2, high: 1 } } : r));
ok(validateRuleLibrary(badCost).some((x) => x.ruleId === "HS" && /费用区间/.test(x.reason)), "费用区间 low ≤ mid ≤ high 校验（负向对照）");

section("2. 参考案初始 CLEAR 视图：义务 / 关键路径 / 日期复算 / 费用 / 待核验冲突 / 风险库");
ok(v0.rows.length === 14, "初始激活义务 14 条（17 规则中 LASER / CE_NEW / DATA_X 未触发）", v0.rows.length);
ok(v0.domains.reduce((a, d) => a + d.rows.length, 0) === v0.rows.length, "线路站点数 = 义务数（6 域分组无遗漏）");
ok(v0.domains.every((d) => d.rows.length >= 2), "六个域各 ≥2 条义务", v0.domains.map((d) => d.key + ":" + d.rows.length).join(","));
ok(v0.shipDays === 18 && v0.statement !== 0, "最早发运 D+18（关键路径 18 天）", v0.shipDays);
ok(v0.criticalPaths.length === 2 && v0.criticalPaths.some((p) => p.join("→") === "MECH→EMC") && v0.criticalPaths.some((p) => p.join("→") === "UN383→PACK"), "两条并列关键路径：MECH→EMC 与 UN383→PACK", JSON.stringify(v0.criticalPaths));
ok([...v0.criticalIds].sort().join(",") === "EMC,MECH,PACK,UN383", "关键路径节点集合 4 项", v0.criticalIds.join(","));
const row = (v, id) => v.rows.find((r) => r.id === id);
const sched = (v, id, a, b) => { const r = row(v, id); return r && r.earliestStart === a && r.earliestFinish === b; };
ok(sched(v0, "MECH", 0, 11) && sched(v0, "EMC", 11, 18), "MECH 0→11 · EMC 11→18（依赖 MECH）");
ok(sched(v0, "UN383", 0, 12) && sched(v0, "PACK", 12, 18), "UN383 0→12 · PACK 12→18（依赖 UN383）");
ok(sched(v0, "HS", 0, 5) && sched(v0, "ORIGIN", 5, 8), "HS 0→5 · ORIGIN 5→8");
ok(sched(v0, "DATA", 0, 7) && sched(v0, "DPA", 7, 11), "DATA 0→7 · DPA 7→11");
ok(sched(v0, "ENTITY", 0, 12) && sched(v0, "REG", 12, 17), "ENTITY 0→12 · REG 12→17");
ok(sched(v0, "IPWASH", 11, 14) && sched(v0, "TRAIN", 11, 16) && sched(v0, "WARRANTY", 0, 2), "IPWASH / TRAIN / WARRANTY 起始与完成日可复算");
ok(v0.rows.every((r) => Number.isFinite(r.days) && r.days >= 0 && r.earliestStart >= 0 && r.earliestFinish === r.earliestStart + r.days), "全部义务 finish = start + days（日期可复算）");
ok(v0.rows.every((r) => r.deps.every((d) => row(v0, d).earliestFinish <= r.earliestStart)), "所有依赖均先于后续义务完成（无逆序）");
const sumCost = v0.rows.reduce((a, r) => ({ low: a.low + r.cost.low, mid: a.mid + r.cost.mid, high: a.high + r.cost.high }), { low: 0, mid: 0, high: 0 });
ok(JSON.stringify(v0.cost) === JSON.stringify(sumCost), "费用区间 = 各义务低/中/高之和", JSON.stringify(v0.cost));
ok(v0.cost.low === 83500 && v0.cost.mid === 167500 && v0.cost.high === 289000, "初始费用区间 ¥8.35 万 – ¥28.9 万（中位 ¥16.75 万）", JSON.stringify(v0.cost));
ok(v0.rows.every((r) => r.cost.low <= r.cost.mid && r.cost.mid <= r.cost.high), "每条义务 low ≤ mid ≤ high");
ok(v0.flags.conflictCount === 1 && v0.flags.unverifiedCount === 1, "待核验 / 冲突各 1 条（可见，不被绿色覆盖）");
ok(v0.flags.items.find((f) => f.id === "IPWASH")?.status === "conflict" && /SL-08/.test(v0.flags.items.find((f) => f.id === "IPWASH").note), "冲突：IPWASH IP65 与高压水冲洗（引用 BID SL-08）");
ok(v0.flags.items.find((f) => f.id === "MCMC")?.status === "unverified" && /无线模块/.test(v0.flags.items.find((f) => f.id === "MCMC").note), "待核验：MCMC 无线模块型号 / 频段");
ok(v0.sourceIssues.length === 0 && v0.rows.every((r) => r.source.org && r.source.verifiedOn === r.source.verifiedOn && r.source.url), "每条激活义务带来源机构 / 核验日期 / URL");
ok(v0.ruleset === CLEAR_RULESET && v0.disclaimer === CLEAR_DISCLAIMER, "规则库版本与免责声明随视图返回");
ok(JSON.stringify(v0) === JSON.stringify(clearView(init)), "clearView 两次计算完全一致（确定性）");

// 风险库
ok(CLEAR_RISKS.length === 8 && v0.risks.length === 8 && v0.activeRisks.length === 7, "风险库 8 条，初始激活 7 条（CE 风险未激活）", v0.activeRisks.length);
ok(CLEAR_RISKS.every((r) => r.check && r.control && Array.isArray(r.obligations) && r.obligations.length && r.markets.includes("MY")), "每条风险带检查项 / 预防控制点 / 关联义务 / 适用市场");
ok(CLEAR_RISKS.every((r) => r.obligations.every((id) => allIds.has(id))), "风险关联义务全部指向已定义规则");
ok(v0.activeRisks.every((r) => r.obligations.length > 0 && r.obligations.every((id) => v0.rows.some((x) => x.id === id))), "初始激活风险的关联义务均为当前激活义务");
ok(!v0.risks.find((r) => r.id === "R-CERT").active && v0.risks.find((r) => r.id === "R-ENTITY").active, "R-CERT 未激活 · R-ENTITY 激活（与 What-if 一致）");

section("3. What-if 精确差异（只增删预期站点与日期 / 费用）");
// 电池 2.0 kWh
const sA = applyEvent(init, { type: "battery.set", to: 2.0 });
const vA = clearView(sA);
const dA = clearDiff(v0, vA);
ok(dA.added.length === 0 && dA.removed.length === 0, "电池 2.0：不增删义务站点");
ok(dA.changed.map((c) => c.id).sort().join(",") === "PACK,UN383", "电池 2.0：仅 PACK 与 UN383 发生变化", dA.changed.map((c) => c.id).join(","));
const packCh = dA.changed.find((c) => c.id === "PACK");
ok(packCh.diffs.some((x) => x.field === "days" && x.before === 6 && x.after === 11) && packCh.diffs.some((x) => x.field === "earliestFinish" && x.before === 18 && x.after === 23), "PACK 6→11 天 · 完成日 18→23");
ok(dA.shipDays.before === 18 && dA.shipDays.after === 23 && dA.shipDays.delta === 5, "最早发运 D+18 → D+23（+5 天）");
ok(JSON.stringify(dA.cost.delta) === JSON.stringify({ low: 5000, mid: 6000, high: 9000 }), "费用区间差异 +¥0.5万 / +¥0.6万 / +¥0.9万", JSON.stringify(dA.cost.delta));
ok(vA.criticalPaths.length === 1 && vA.criticalPath.join("→") === "UN383→PACK", "电池 2.0 后唯一关键路径 = UN383→PACK");
ok(vA.flags.conflictCount === 1 && vA.flags.unverifiedCount === 1, "电池 2.0 不改变待核验 / 冲突计数");
ok(row(vA, "UN383").extra === true && row(v0, "UN383").extra === false, "UN383.extra 标记随空运限制翻转（M0 契约保持）");

// 加装 LiDAR
const sL = applyEvent(init, { type: "lidar.set", value: true });
const vL = clearView(sL);
const dL = clearDiff(v0, vL);
ok(dL.added.length === 1 && dL.added[0].id === "LASER" && dL.removed.length === 0 && dL.changed.length === 0, "LiDAR：仅新增 LASER 站点");
ok(dL.shipDays.delta === 2 && dL.shipDays.after === 20 && row(vL, "LASER").earliestStart === 18 && row(vL, "LASER").earliestFinish === 20, "LASER 18→20 · 最早发运 D+18 → D+20（+2 天）");
ok(vL.criticalPath.join("→") === "MECH→EMC→LASER", "LiDAR 后关键路径 = MECH→EMC→LASER");
ok(JSON.stringify(dL.cost.delta) === JSON.stringify({ low: 3000, mid: 6000, high: 10000 }), "LiDAR 费用差异 +¥0.3万 / +¥0.6万 / +¥1万");
const vLoff = clearView(applyEvent(sL, { type: "lidar.set", value: false }));
ok(clearDiff(v0, vLoff).empty === true && JSON.stringify(vLoff) === JSON.stringify(v0), "关掉 LiDAR 精确回到初始视图（差异为空）");

// 已有 CE 认证 = 关
const sCE = applyEvent(init, { type: "whatif.set", id: "ceHeld", value: false });
const vCE = clearView(sCE);
const dCE = clearDiff(v0, vCE);
ok(dCE.added.length === 1 && dCE.added[0].id === "CE_NEW" && dCE.shipDays.delta === 7 && vCE.shipDays === 25, "CE 认证 = 关：新增 CE_NEW，最早发运 18 → 25（+7 天）");
ok(vCE.criticalPath.join("→") === "MECH→CE_NEW" && row(vCE, "CE_NEW").earliestStart === 11, "CE_NEW 依赖 MECH（11 起 14 天 → 25）");
ok(dCE.risks.added.includes("CE 认证未取得或过期") && vCE.activeRisks.length === 8, "CE 风险随之激活");
ok(JSON.stringify(dCE.cost.delta) === JSON.stringify({ low: 30000, mid: 55000, high: 90000 }), "CE 费用差异 +¥3万 / +¥5.5万 / +¥9万");

// 本地代理已签约 = 开
const sAg = applyEvent(init, { type: "whatif.set", id: "agentSigned", value: true });
const vAg = clearView(sAg);
const dAg = clearDiff(v0, vAg);
ok(dAg.removed.length === 1 && dAg.removed[0].id === "REG" && dAg.added.length === 0, "代理已签约：移除 REG 站点");
ok(dAg.changed.length === 1 && dAg.changed[0].id === "ENTITY" && dAg.changed[0].diffs.some((x) => x.field === "days" && x.before === 12 && x.after === 4), "ENTITY 12 → 4 天（已签约授权交接）");
ok(dAg.shipDays.delta === 0 && vAg.shipDays === 18, "代理已签约不改最早发运（仍 D+18）");
ok(dAg.cost.delta.low < 0 && dAg.cost.delta.high < 0, "代理已签约费用区间下降");
ok(dAg.risks.removed.includes("本地实体 / 代理缺失") && !vAg.activeRisks.some((r) => r.id === "R-ENTITY"), "本地实体风险随之关闭");

// 数据跨境上云 = 开
const sCB = applyEvent(init, { type: "whatif.set", id: "crossBorderCloud", value: true });
const vCB = clearView(sCB);
const dCB = clearDiff(v0, vCB);
ok(dCB.added.length === 1 && dCB.added[0].id === "DATA_X" && dCB.changed.length === 0 && dCB.shipDays.delta === 0, "跨境上云：仅新增 DATA_X，日期不变");
ok(row(vCB, "DATA_X").earliestStart === 7 && row(vCB, "DATA_X").earliestFinish === 11, "DATA_X 依赖 DATA（7 起 4 天 → 11）");
ok(JSON.stringify(dCB.cost.delta) === JSON.stringify({ low: 3000, mid: 7000, high: 14000 }), "跨境上云费用差异 +¥0.3万 / +¥0.7万 / +¥1.4万");
ok(dCB.risks.added.length === 0 && dCB.risks.removed.length === 0, "跨境上云不改风险激活集合（R-DATA 原本激活）");

// 组合：电池 2.0 + LiDAR（并行，取最大）
const sBoth = applyEvent(sA, { type: "lidar.set", value: true });
const vBoth = clearView(sBoth);
ok(vBoth.shipDays === 23 && vBoth.criticalPath.join("→") === "UN383→PACK", "电池 2.0 + LiDAR：最早发运 23（取并行最大，不叠加）", vBoth.shipDays);
ok(row(vBoth, "LASER").earliestFinish === 20 && vBoth.rows.length === 15, "组合场景 LASER 20 完成 · 义务 15 条");

// What-if 全部拨回初始：差异为空且视图逐字段相等
const sBack = applyEvent(applyEvent(applyEvent(applyEvent(init, { type: "battery.set", to: 2.0 }), { type: "lidar.set", value: true }), { type: "whatif.set", id: "ceHeld", value: false }), { type: "whatif.set", id: "ceHeld", value: true });
ok(applyEvent(sBack, { type: "lidar.set", value: false }).product.batteryWh === 2.0, "组合事件序列可正常应用");
const sInitBack = applyEvent(applyEvent(sBack, { type: "lidar.set", value: false }), { type: "battery.set", to: 1.2 });
const vBack = clearView(sInitBack);
ok(clearDiff(v0, vBack).empty === true && JSON.stringify(vBack) === JSON.stringify(v0), "全部拨回初始态：What-if 差异为空、视图与初始完全一致");

section("4. DAG 安全与负向对照");
const cycRules = [
  { id: "A", domain: "cert", label: "A", when: "x", days: 1, deps: ["B"], cost: { low: 1, mid: 2, high: 3 }, evidence: ["e"], source_url: "https://a.example", source_org: "org", verified_on: "2026-12-01", markets: ["MY"] },
  { id: "B", domain: "cert", label: "B", when: "x", days: 1, deps: ["A"], cost: { low: 1, mid: 2, high: 3 }, evidence: ["e"], source_url: "https://b.example", source_org: "org", verified_on: "2026-12-01", markets: ["MY"] },
];
ok(throws(() => clearView(init, cycRules, []), /成环/), "依赖成环明确抛错（负向对照）");
const missRules = [{ id: "C", domain: "cert", label: "C", when: "x", days: 1, deps: ["Z"], cost: { low: 1, mid: 2, high: 3 }, evidence: ["e"], source_url: "https://c.example", source_org: "org", verified_on: "2026-12-01", markets: ["MY"] }];
ok(throws(() => clearView(init, missRules, []), /依赖缺失/), "依赖缺失明确抛错（负向对照）");
const thState = structuredClone(init); thState.market.code = "TH";
const vTH = clearView(thState);
ok(vTH.rows.length === 0 && vTH.marketOk === false, "未覆盖市场（TH）：不套用 MY 规则（负向对照）");

section("5. 事件溯源：whatif.set / 倒带 / .manifest / derive 联动");
const log = new CaseLog(init);
const h0 = hashState(log.state);
const evW = log.append({ type: "whatif.set", id: "ceHeld", value: false });
ok(log.state.clear.whatif.ceHeld === false && evW.label === "What-if 已有 CE 认证 → 关", "whatif.set 写入状态且标签可读", evW.label);
ok(derive(log.state).shipDays === 25 && derive(log.state).obligations.length === 15, "derive() 联动：shipDays 25 · 义务 15 条");
ok(derive(log.state).clearFlags.conflict === 1 && derive(log.state).clearFlags.unverified === 1, "derive() 带待核验 / 冲突计数");
ok(JSON.stringify(derive(log.state).clearCost) === JSON.stringify(vCE.cost), "derive() 费用区间与 clearView 一致");
log.append({ type: "whatif.set", id: "agentSigned", value: true });
log.append({ type: "battery.set", from: 1.2, to: 2.0 });
ok(clearView(log.state).shipDays === 25 && clearView(log.state).rows.length === 14, "多事件叠加：shipDays 25 · 义务 14（CE_NEW 在，REG 移除，LASER 未加）", clearView(log.state).rows.length);
ok(hashState(log.stateAt(0)) === h0 && derive(log.stateAt(0)).shipDays === 18, "倒带回 #0：CLEAR 回到初始（D+18）");
ok(log.verifyReplay().ok, "全部事件回放哈希一致");
ok(throws(() => applyEvent(init, { type: "whatif.set", id: "nope", value: true }), /未知开关/), "未知 What-if 开关抛错（负向对照）");
ok(throws(() => applyEvent(init, { type: "whatif.set", id: "ceHeld", value: "yes" }), /布尔值/), "非布尔值抛错（负向对照）");
const m = JSON.parse(JSON.stringify(log.toManifest()));
const log2 = CaseLog.fromManifest(m);
ok(hashState(log2.state) === hashState(log.state) && log2.state.clear.whatif.agentSigned === true && clearView(log2.state).shipDays === 25, ".manifest 往返带走 What-if 与 CLEAR 状态");
const tamp = JSON.parse(JSON.stringify(m)); tamp.events[1].value = true;
ok(throws(() => CaseLog.fromManifest(tamp)), "篡改 What-if 事件被哈希校验拦截（负向对照）");
ok(derive(init).obligations.find((o) => o.id === "UN383").extra === false && derive(sA).obligations.find((o) => o.id === "UN383").extra === true, "derive().obligations UN383.extra 随空运限制翻转");
ok(shipDaysOf(init) === 18 && shipDaysOf(sA) === 23 && shipDaysOf(sL) === 20, "shipDaysOf 与 DAG 一致（18 / 23 / 20）");
ok(whatifOf(init).ceHeld === true && whatifOf(init).agentSigned === false && whatifOf(init).crossBorderCloud === false, "What-if 默认值正确");

console.log(`\nM3 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
