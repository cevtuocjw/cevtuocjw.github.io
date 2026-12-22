// core/prov.js — M4 Provenance Threads · Evidence Meter（出处账本 / 证据链 / 数值溯源类型）
// 纯函数、确定性、无 DOM。Evidence Meter 计数严格等于账本行数（verify-m4 断言）。

import { aiProposals, STATUS_CN } from "./bid.js";
import {
  MODEL, economicsOf, cycleModel, assumptionLedger, FIELDS, fmtFieldValue,
  simulateRun, acceptanceProtocol, acceptanceTargets,
} from "./prove.js";
import { clearView, CLEAR_RULESET } from "./clear.js";

export function provenanceLedger(state) {
  const items = [];
  const clauses = state.tender?.clauses || [];
  // 1) RFP 条款原文锚点
  for (const c of clauses) {
    items.push({
      id: "SRC-RFP-" + c.id, kind: "source", label: `RFP ${c.section} · p.${c.page}`,
      detail: c.text.length > 42 ? c.text.slice(0, 42) + "…" : c.text,
      anchor: `${c.section} · p.${c.page}`, source: "参考 RFP（脱敏）",
    });
  }
  if (!clauses.length) {
    items.push({
      id: "SRC-CASE", kind: "source", label: `案卷声明 · ${state.meta?.title || state.meta?.caseId || "新案卷"}`,
      detail: "尚无 RFP 条款（后续可补条 / 挂附件）", anchor: `创建 ${state.meta?.createdAt || "—"}`, source: "新建案卷",
    });
  }
  // 1b) 证据附件（原始文件哈希）
  for (const a of (state.evidence?.attachments || [])) {
    items.push({
      id: "SRC-ATT-" + a.id, kind: "source", label: `附件 · ${a.name}`,
      detail: `${a.size} B · SHA-256 ${String(a.sha256 || "").slice(0, 16)}…`,
      anchor: `${a.targetType === "clause" ? a.targetId + " · " : ""}${a.note || "本机附件"}`, source: "证据附件",
    });
  }
  // 2) CLEAR 激活义务的规则来源 + 待核验 / 冲突
  const cl = clearView(state);
  for (const r of cl.rows) {
    items.push({
      id: "SRC-RULE-" + r.id, kind: "source", label: `规则 ${r.id} · ${r.source.org}`,
      detail: `${r.label} · ${r.days} 天 · ${r.domainName}`,
      anchor: `核验 ${r.source.verifiedOn} · ${r.source.url}`, source: r.source.org,
    });
    if (r.flag) {
      items.push({
        id: "UNV-" + r.id, kind: "unverified", label: `${r.flag.status === "conflict" ? "冲突" : "待核验"} · ${r.id} ${r.label}`,
        detail: r.flag.note, anchor: `${r.source.org} · 核验 ${r.source.verifiedOn}`, source: r.source.org,
      });
    }
  }
  if (cl.sourceIssues.length) {
    for (const issue of cl.sourceIssues) {
      items.push({ id: "UNV-SRC-" + issue.ruleId, kind: "unverified", label: `来源校验失败 · ${issue.ruleId}`, detail: `缺少 ${issue.missing.join(" / ")}`, anchor: "规则来源表", source: "" });
    }
  }
  // 3) 市场档案
  if (state.market?.name) {
    items.push({
      id: "SRC-MKT", kind: "source", label: `市场档案 · ${state.market.name}`,
      detail: `当地人工 ¥${Number(state.market.laborCostYuanMonth).toLocaleString("en-US")}/月 · A-01`,
      anchor: `核验 ${state.market.verifiedOn || "未核验"} · ${state.market.source || "无来源"}`, source: state.market.source || "",
    });
  }
  // 4) 假设账本（全部标黄）
  for (const a of assumptionLedger(state)) {
    items.push({
      id: "ASM-" + a.id, kind: "assumption", label: `${a.code} ${a.label}`,
      detail: a.display, anchor: `假设 · ${a.note}`, source: "假设账本",
    });
  }
  // 5) 验收协议（写入后成为出处）
  if (state.prove?.acceptance) {
    const proto = acceptanceProtocol(state);
    items.push({
      id: "SRC-ACC", kind: "source", label: "验收协议（Acceptance Forge）",
      detail: `置信 ${proto.params.confidencePct}% / ±${proto.params.marginPct100}% · N=${proto.targets.map((t) => t.n).join(" / ") || "—"}`,
      anchor: "来自 RFP 指标层（c09 §4.4）+ 统计口径", source: "Acceptance Forge",
    });
  }
  // 6) 已应用反推
  for (const b of state.prove?.appliedBacksolves || []) {
    items.push({
      id: "SRC-" + b.runId, kind: "source", label: `反推 ${b.runId}`,
      detail: `${b.target} ${b.compare} ${b.targetValue} → ${b.param} ${fmtFieldValue(b.param, b.value)}`,
      anchor: "确定性反推 · 容差内求解", source: "Backsolve",
    });
  }
  // 7) AI 建议（待人工确认）
  const ai = aiProposals(state);
  for (const [cid, prop] of Object.entries(ai)) {
    const c = clauses.find((x) => x.id === cid);
    items.push({
      id: "AI-" + cid, kind: "ai", label: `AI 建议 · ${c ? c.section : cid} → ${STATUS_CN[prop.status]}`,
      detail: `置信 ${Math.round(prop.confidence * 100)}% · ${prop.basis}`,
      anchor: `待人工确认${c ? ` · ${c.section} p.${c.page}` : ""}`, source: "Margin AI 预填",
    });
  }
  return items;
}

export function evidenceCounts(state) {
  const items = provenanceLedger(state);
  const c = { sources: 0, assumptions: 0, unverified: 0, aiPending: 0 };
  for (const it of items) {
    if (it.kind === "source") c.sources++;
    else if (it.kind === "assumption") c.assumptions++;
    else if (it.kind === "unverified") c.unverified++;
    else if (it.kind === "ai") c.aiPending++;
  }
  return c;
}

// 数值节点 → 出处类型（source / assumption / rule / derived）+ 账本引用。
// Dossier 导出闸门逐项检查：每个数值必须有 provenance 类型且引用能在账本中解析。
export function numericProvenance(state) {
  const cl = clearView(state);
  const ruleRefs = cl.rows.map((r) => "SRC-RULE-" + r.id);
  const proto = acceptanceProtocol(state);
  const N = proto.targets.length ? proto.targets.map((t) => t.n).join("/") : "—";
  const clauses = state.tender?.clauses || [];
  const refBy = (...types) => {
    const c = clauses.find((x) => (x.metrics || []).some((m) => types.includes(m.type)));
    if (c) return "SRC-RFP-" + c.id;
    if (clauses.length) return "SRC-RFP-" + clauses[0].id;
    return "SRC-CASE";
  };
  const refRuntime = refBy("runtime_h");
  const refCollect = refBy("image_count", "video_s");
  const refAcc = refBy("accuracy_pct");
  return {
    batteryWh: { label: "电池容量", value: state.product.batteryWh, kind: "source", refs: [refRuntime] },
    cars: { label: "编组", value: state.site.cars, kind: "source", refs: [refCollect] },
    collectSec: { label: "单点采集耗时", value: FIELDS.collectSec.get(state), kind: "assumption", refs: ["ASM-collectSec"] },
    travelSec: { label: "移动定位耗时", value: FIELDS.travelSec.get(state), kind: "assumption", refs: ["ASM-travelSec"] },
    cycleMin: { label: "整列节拍", value: +(cycleModel(state) / 60).toFixed(2), kind: "derived", refs: ["ASM-collectSec", "ASM-travelSec", refCollect] },
    marginMin: { label: "余量", value: +((MODEL.CYCLE_LIMIT_SEC - cycleModel(state)) / 60).toFixed(2), kind: "derived", refs: ["ASM-collectSec", "ASM-travelSec", refCollect] },
    batteryRuntimeH: { label: "单班续航", value: +(state.product.batteryWh / MODEL.WH_PER_HOUR).toFixed(2), kind: "derived", refs: [refRuntime] },
    unitPriceM: { label: "设备单价", value: state.product.unitPriceM, kind: "assumption", refs: ["ASM-unitPriceM"] },
    capex: { label: "CAPEX", value: economicsOf(state).capex, kind: "derived", refs: ["ASM-unitPriceM", "ASM-integrationYuan"] },
    monthlySaving: { label: "月度人工节省", value: economicsOf(state).monthlySaving, kind: "derived", refs: ["ASM-laborCostYuanMonth", "ASM-manualTeam"] },
    paybackMonths: { label: "回本周期", value: +economicsOf(state).paybackMonths.toFixed(2), kind: "derived", refs: ["ASM-unitPriceM", "ASM-integrationYuan", "ASM-laborCostYuanMonth", "ASM-manualTeam"] },
    opexMonthly: { label: "月 OPEX", value: +economicsOf(state).opexMonthly.toFixed(2), kind: "derived", refs: ["ASM-cloudProvider", "ASM-maintenancePct", "ASM-reviewRatePct"] },
    tco5y: { label: "5 年 TCO", value: economicsOf(state).tco, kind: "derived", refs: ["ASM-unitPriceM", "ASM-laborCostYuanMonth", "ASM-cloudProvider"] },
    roiPct: { label: "ROI", value: +economicsOf(state).roiPct.toFixed(2), kind: "derived", refs: ["ASM-unitPriceM", "ASM-manualTeam", "ASM-laborCostYuanMonth"] },
    acceptanceN: { label: "验收最小样本量 N", value: N, kind: "derived", refs: state.prove?.acceptance ? ["SRC-ACC", refAcc] : [refAcc] },
    shipDays: { label: "最早发运日", value: cl.shipDays, kind: "derived", refs: ruleRefs.length ? ruleRefs : ["SRC-MKT"] },
    clearCostLow: { label: "费用区间（低）", value: cl.cost.low, kind: "derived", refs: ruleRefs.length ? ruleRefs : ["SRC-MKT"] },
    clearCostMid: { label: "费用区间（中）", value: cl.cost.mid, kind: "derived", refs: ruleRefs.length ? ruleRefs : ["SRC-MKT"] },
    clearCostHigh: { label: "费用区间（高）", value: cl.cost.high, kind: "derived", refs: ruleRefs.length ? ruleRefs : ["SRC-MKT"] },
    activeRisks: { label: "激活风险数", value: cl.activeRisks.length, kind: "derived", refs: ruleRefs.slice(0, 1).length ? ruleRefs.slice(0, 1) : ["SRC-MKT"] },
    unverifiedFlags: { label: "待核验 / 冲突数", value: cl.flags.unverifiedCount + cl.flags.conflictCount, kind: "derived", refs: cl.flags.items.length ? cl.flags.items.map((f) => "UNV-" + f.id) : (clauses.length ? ["SRC-CASE"] : ["SRC-CASE"]) },
  };
}

// 出处链（活舱单 / 折页抽屉）：全部来自当前状态与规则库，可展开到叶子；带 rule 节点的链支持「去掉来源」实验。
export function provenanceChains(state) {
  const cl = clearView(state);
  const econ = economicsOf(state);
  const sim = simulateRun(state);
  const d = {
    cycleMin: sim.cycleMin, marginMin: sim.marginMin,
    batteryRuntimeH: Number(state.product.batteryWh) / MODEL.WH_PER_HOUR,
    airRestricted: Number(state.product.batteryWh) >= MODEL.AIR_WH_LIMIT,
  };
  const ruleNode = (id) => cl.rows.find((r) => r.id === id);
  const rowDesc = (r) => `${r.label} · ${r.days} 天 · D+${r.earliestStart}→${r.earliestFinish} · ${r.source.org}（核验 ${r.source.verifiedOn}）`;
  const critRows = cl.criticalPath.map((id) => ruleNode(id)).filter(Boolean);

  const batteryRule = ruleNode("PACK") || ruleNode("UN383");
  const batteryNodes = [
    { k: "输入 · 活舱单 01 标的", v: `电池容量 ${state.product.batteryWh} kWh（A-05 关联：${batteryRule ? batteryRule.days + " 天包装鉴定" : "—"}）`, d: "用户在活舱单上直接修改 / 步进" },
    { k: "规则 · CLEAR PACK（" + CLEAR_RULESET + "）", v: d.airRestricted ? "≥2.0 kWh ⇒ 触发空运限制：PACK 11 天 · UN38.3 / MSDS 补件 · +5 天" : "<2.0 kWh ⇒ 常规运输：PACK 6 天", d: batteryRule ? `${batteryRule.source.org} · ${batteryRule.source.url} · 核验 ${batteryRule.source.verifiedOn}（演示规则）` : "规则未激活", rule: true },
    { k: "中间量 · CLEAR DAG", v: `空运限制 = ${d.airRestricted ? "是" : "否"} · 义务 ${cl.rows.length} 项 · 关键路径 ${cl.criticalPath.join(" → ")} · D+${cl.shipDays}`, d: "由依赖 DAG 确定性重算（clearView）" },
    { k: "结果 · CLEAR", v: `最早发运 D+${cl.shipDays} 天 · 费用区间 ¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万 · ${d.airRestricted ? "空运受限 · 需补件" : "无阻塞"}`, d: "同时改变活舱单 05 裁决与通关线路图" },
    { k: "旁支 · PROVE", v: `单班续航 ${d.batteryRuntimeH.toFixed(1)} h（${state.product.batteryWh} ÷ 0.15 kWh/h）· 最低电量 ${sim.minBatteryWh} kWh`, d: "同一输入的另一下游（DES 回放）" },
  ];
  return {
    battery: { title: "电池容量 → 空运限制 / 关键路径", head: `${state.product.batteryWh} kWh`, nodes: batteryNodes },
    cycle: {
      title: "编组 + 采集节拍 → 整列节拍",
      head: `${d.cycleMin.toFixed(1)} min`,
      nodes: [
        { k: "输入 · 活舱单 03 现场", v: `编组 ${state.site.cars} 节 · 每端 ${state.site.imagesPerEnd} 图 + ≥${state.site.videoSec}s 视频`, d: "参考 RFP §3.5 · p.7（SRC-RFP-c05）" },
        { k: "输入 · 采集节拍", v: `单点采集 ${FIELDS.collectSec.get(state)}s + 移动定位 ${FIELDS.travelSec.get(state)}s · ${sim.units} 台 / ${sim.docks} 充电位`, d: "假设账本 A-04 / A-05 / A-12 / A-13（演示参数）" },
        { k: "规则 · SIM-01 / DES 内核", v: `节拍 = 60 + N × 2 × (采集 + 移动)（多台分段取最大 + 排队等待）`, d: `确定性；${sim.events.length} 条事件 · ${sim.runId} · 输入哈希 ${sim.inputHash.toUpperCase()}`, rule: true },
        { k: "结果 · PROVE", v: `${d.cycleMin.toFixed(1)} min · ${d.marginMin >= 0 ? "余量 +" : "超时 "}${Math.abs(d.marginMin).toFixed(1)} min · 限制 ${MODEL.CYCLE_LIMIT_SEC / 60}:00`, d: "参考 RFP 整列 ≤30 min（脱敏指标）；可倒带复算" },
      ],
    },
    ship: {
      title: "最早发运日（CLEAR 依赖 DAG 关键路径）",
      head: `D+${cl.shipDays} 天`,
      nodes: [
        ...(critRows.length ? critRows.map((r) => ({ k: `关键路径 · ${r.id}`, v: rowDesc(r), d: `${r.domainName} · ${r.when}`, rule: true })) : [{ k: "规则库", v: "当前市场未覆盖任何义务规则", d: "市场：" + (state.market?.code || "?"), rule: true }]),
        { k: "其余义务（非关键）", v: `${cl.rows.length - critRows.length} 条并行 · 待核验/冲突 ${cl.flags.unverifiedCount + cl.flags.conflictCount} 条`, d: cl.flags.items.map((f) => `${f.id}:${f.status}`).join(" · ") || "无" },
        { k: "结果 · CLEAR", v: `最早发运 D+${cl.shipDays} 天 · 费用区间 ¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万`, d: "拖动 What-if 开关可观察精确差异（只增删预期站点与日期）" },
      ],
    },
    payback: {
      title: "CAPEX ÷ 月度人工节省 → 回本周期",
      head: `${econ.paybackMonths.toFixed(1)} 月`,
      nodes: [
        { k: "输入 · CAPEX", v: econ.capexLines.map((l) => `${l.label} ¥${(l.value / 10000).toFixed(1)} 万`).join(" + ") + ` = ¥${(econ.capex / 10000).toFixed(1)} 万`, d: "A-06 设备单价 / A-08 集成部署与培训（假设账本）" },
        { k: "输入 · 月度节省", v: `${FIELDS.manualTeam.get(state)} 人 × ¥${Number(FIELDS.laborCostYuanMonth.get(state)).toLocaleString("en-US")}/月 = ¥${econ.monthlySaving.toLocaleString("en-US")}/月`, d: "A-01 当地人工成本 / A-02 可替代人工数（假设）" },
        { k: "规则 · 经济账本", v: "回本周期 = CAPEX ÷ 月度人工节省（毛口径，沿用 M0 演示锚点）", d: "确定性；OPEX 计入 5 年 TCO 与净收益", rule: true },
        { k: "结果 · PROVE", v: `回本 ${econ.paybackMonths.toFixed(1)} 月 · 净月度收益 ¥${Math.round(econ.netMonthlyBenefit).toLocaleString("en-US")}`, d: "与假设账本 / Backsolve 同源" },
      ],
    },
    tco: {
      title: "CAPEX + OPEX × 年 − 人工节省 → 5 年 TCO",
      head: `${econ.tco < 0 ? "−" : ""}¥${(Math.abs(econ.tco) / 10000).toFixed(1)} 万`,
      nodes: [
        { k: "CAPEX", v: `¥${(econ.capex / 10000).toFixed(1)} 万`, d: "设备硬件 + 集成部署与培训" },
        { k: "OPEX（每月）", v: econ.opexLines.map((l) => `${l.label} ¥${Math.round(l.value).toLocaleString("en-US")}`).join(" + "), d: `月 OPEX ¥${Math.round(econ.opexMonthly).toLocaleString("en-US")} · 年 ¥${Math.round(econ.opexAnnual).toLocaleString("en-US")}` },
        { k: "规则 · TCO", v: `CAPEX + OPEX × ${econ.periodYears} 年 − 月度节省 × 12 × ${econ.periodYears} 年`, d: "云边端映射：阿里云国际 / 腾讯云国际 / 本地边缘（演示月费）", rule: true },
        { k: "结果 · PROVE", v: `${econ.periodYears} 年 TCO ${econ.tco < 0 ? "−" : "+"}¥${(Math.abs(econ.tco) / 10000).toFixed(1)} 万 · ROI ${econ.roiPct.toFixed(1)}%`, d: "负 TCO = 净收益" },
      ],
    },
    acceptance: {
      title: "RFP 指标层 → 验收协议（样本量 / 判定 / 复测）",
      head: (() => { const p = acceptanceProtocol(state); return p.targets.length ? p.targets.map((t) => `N=${t.n}`).join(" / ") : "未生成"; })(),
      nodes: [
        { k: "输入 · RFP 指标层", v: acceptanceTargets(state).map((t) => `${t.label} ≥${t.targetPct}%（${t.section} p.${t.page}）`).join("；") || "无识别率指标", d: "来自 tender.clauses 的 accuracy_pct 指标（SRC-RFP-c09）" },
        { k: "参数 · 置信 / 误差", v: `置信 ${acceptanceProtocol(state).params.confidencePct}% · 允许误差 ±${acceptanceProtocol(state).params.marginPct100} 个百分点 · z = ${acceptanceProtocol(state).params.z}`, d: state.prove?.acceptance ? "已写入验收协议（acceptance.set 事件）" : "预览参数 · 尚未写入案卷" },
        { k: "规则 · 统计公式", v: "正态 n = z²p(1−p)/d²；Wilson 口径求最小 n 使区间半宽 ≤ d；N = max(正态, Wilson)；通过判定 = Wilson 单侧下界 ≥ 标称阈值", d: "确定性；无识别率指标时不生成", rule: true },
        { k: "结果 · 抽检矩阵", v: acceptanceProtocol(state).targets.map((t) => `${t.label} N=${t.n}（允许不合格 ≤${t.maxFailures}）· 4×5 抽检矩阵`).join("；") || "—", d: "光照 4 × 角度与污损 5 = 20 格，覆盖率 100%" },
      ],
    },
    cost: {
      title: "CLEAR 费用区间（低 / 中 / 高）",
      head: `¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万`,
      nodes: [
        { k: "输入 · 激活义务", v: `${cl.rows.length} 条（六域）· 规则库 ${CLEAR_RULESET}`, d: "每条规则带费用 low / mid / high 区间与来源" },
        { k: "规则 · 区间求和", v: "费用区间 = Σ 激活义务 low / mid / high", d: "随 What-if 精确变化（如电池 2.0 → PACK 费用 +¥0.6 万中位）", rule: true },
        { k: "结果 · CLEAR", v: `低 ¥${(cl.cost.low / 10000).toFixed(1)} 万 · 中 ¥${(cl.cost.mid / 10000).toFixed(1)} 万 · 高 ¥${(cl.cost.high / 10000).toFixed(1)} 万`, d: "演示费用；正式版须替换为真实报价 / 官方费率" },
      ],
    },
  };
}
