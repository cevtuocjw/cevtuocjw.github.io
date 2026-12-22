// core/twins.js — M4 Case Twins / 对案卷 + Causal Diff（纯函数、确定性、无 DOM）
// 两卷同一模型口径：逐关差异计数、逐项左右值、因果芯片（由输入差异汇聚）、派生零差异检查。

import { bidSummary, effectiveStatus, STATUS_CN } from "./bid.js";
import {
  MODEL, economicsOf, cycleModel, proveAssumptions, acceptanceProtocol,
} from "./prove.js";
import { clearView } from "./clear.js";
import { provenanceLedger } from "./prov.js";

const fmtMin = (v) => `${v.toFixed(1)} min`;
const fmtHy = (v) => `${v} 小时`;
const fmtPct = (v) => `${Math.round(v * 100)}%`;
const fmtYuan = (v) => `¥${Math.round(v).toLocaleString("en-US")}`;
const fmtWan = (v) => `¥${(v / 10000).toFixed(1)} 万`;

const INPUT_DEFS = [
  { id: "batteryWh", gate: "clear", label: "电池容量", get: (s) => s.product.batteryWh, fmt: (v) => `${Number(v).toFixed(1)} kWh` },
  { id: "cars", gate: "prove", label: "编组", get: (s) => s.site.cars, fmt: (v) => `${v} 节` },
  { id: "collectSec", gate: "prove", label: "单点采集耗时", get: (s) => s.site.collectSec ?? MODEL.MIN_PER_END_SEC, fmt: (v) => `${v} s` },
  { id: "travelSec", gate: "prove", label: "移动定位耗时", get: (s) => s.site.travelSec ?? MODEL.TRAVEL_SEC, fmt: (v) => `${v} s` },
  { id: "lidar", gate: "clear", label: "LiDAR", get: (s) => !!s.product.lidar, fmt: (v) => (v ? "开" : "关") },
  { id: "unitPriceM", gate: "prove", label: "设备单价", get: (s) => s.product.unitPriceM, fmt: (v) => `¥${Math.round(v * 100)} 万` },
  { id: "laborCostYuanMonth", gate: "prove", label: "当地人工成本", get: (s) => s.market.laborCostYuanMonth, fmt: fmtYuan },
  { id: "manualTeam", gate: "prove", label: "可替代人工数", get: (s) => s.baseline.manualTeam, fmt: (v) => `${v} 人` },
  { id: "integrationYuan", gate: "prove", label: "集成部署与培训", get: (s) => s.baseline.integrationYuan ?? 120000, fmt: fmtYuan },
  { id: "units", gate: "prove", label: "机器人台数", get: (s) => s.baseline.units ?? 1, fmt: (v) => `${v} 台` },
  { id: "cloudProvider", gate: "prove", label: "云边端映射", get: (s) => varOf(s).cloudProvider, fmt: (v) => ({ "edge-local": "本地边缘", "alibaba-intl": "阿里云国际", "tencent-intl": "腾讯云国际" }[v] || v) },
  { id: "maintenancePct", gate: "prove", label: "年维保比例", get: (s) => varOf(s).maintenancePct, fmt: fmtPct },
  { id: "reviewRatePct", gate: "prove", label: "人工复核率", get: (s) => varOf(s).reviewRatePct, fmt: (v) => `${v}%` },
  { id: "carsPerDay", gate: "prove", label: "日均检查列数", get: (s) => varOf(s).carsPerDay, fmt: (v) => `${v} 列/日` },
  { id: "whatif.ceHeld", gate: "clear", label: "What-if 已有 CE 认证", get: (s) => wfOf(s).ceHeld, fmt: (v) => (v ? "开" : "关") },
  { id: "whatif.agentSigned", gate: "clear", label: "What-if 本地代理已签约", get: (s) => wfOf(s).agentSigned, fmt: (v) => (v ? "开" : "关") },
  { id: "whatif.crossBorderCloud", gate: "clear", label: "What-if 数据跨境上云", get: (s) => wfOf(s).crossBorderCloud, fmt: (v) => (v ? "开" : "关") },
  { id: "acceptance", gate: "prove", label: "验收协议参数", get: (s) => (s.prove?.acceptance ? `${Math.round(s.prove.acceptance.confidence * 100)}% / ±${+(s.prove.acceptance.marginPct * 100).toFixed(1)}%` : "未写入"), fmt: (v) => String(v) },
];
function varOf(s) {
  const a = s.prove?.assumptions || {};
  return { cloudProvider: a.cloudProvider || "edge-local", maintenancePct: a.maintenancePct ?? 0.08, reviewRatePct: a.reviewRatePct ?? 5, carsPerDay: a.carsPerDay ?? 2 };
}
function wfOf(s) {
  const w = s.clear?.whatif || {};
  return { ceHeld: w.ceHeld !== false, agentSigned: w.agentSigned === true, crossBorderCloud: w.crossBorderCloud === true };
}
export function gateSnapshot(s) {
  const bid = bidSummary(s);
  const econ = economicsOf(s);
  const cyc = cycleModel(s);
  const cl = clearView(s);
  return {
    bid: { status: bid.status, verdict: bid.verdict },
    prove: { status: cyc <= MODEL.CYCLE_LIMIT_SEC ? "green" : "red", payback: econ.paybackMonths, cycleMin: cyc / 60 },
    clear: { status: Number(s.product.batteryWh) >= MODEL.AIR_WH_LIMIT ? "amber" : "green", shipDays: cl.shipDays },
    econ, cl, bidSummary: bid, protocol: acceptanceProtocol(s),
    provCounts: provenanceLedger(s).length,
  };
}

export function diffStates(a, b) {
  const items = [];
  const causes = [];
  let tracked = 0, sameCount = 0;
  // 1) 输入差异（同时作为因果芯片文本）
  for (const def of INPUT_DEFS) {
    tracked++;
    const lv = def.get(a), rv = def.get(b);
    if (lv === rv) { sameCount++; continue; }
    const text = `${def.label} ${def.fmt(lv)} → ${def.fmt(rv)}`;
    causes.push(text);
    items.push({ id: "in:" + def.id, gate: def.gate, kind: "input", label: def.label, left: def.fmt(lv), right: def.fmt(rv), cause: text });
  }
  const causeText = causes.length ? causes.join(" + ") : "—";
  const add = (id, gate, kind, label, left, right, cause) => {
    tracked++;
    if (left === right) { sameCount++; return; }
    items.push({ id, gate, kind, label, left: String(left), right: String(right), cause: cause || causeText });
  };
  const gA = gateSnapshot(a), gB = gateSnapshot(b);

  // 2) BID 差异：裁决 / 逐条款判定 / 澄清
  add("bid:verdict", "bid", "derived", "BID 记分卡", gA.bid.verdict, gB.bid.verdict);
  const clauses = (b.tender?.clauses || []);
  const mapA = Object.fromEntries((a.tender?.clauses || []).map((c) => [c.id, c]));
  for (const c of clauses) {
    const ca = mapA[c.id] || c;
    const sa = effectiveStatus(a, ca), sb = effectiveStatus(b, c);
    if (sa !== sb) add("bid:clause:" + c.id, "bid", "clause", `条款 ${c.section} 判定`, STATUS_CN[sa] || sa, STATUS_CN[sb] || sb);
  }
  const clarA = a.bid?.clarifications || [], clarB = b.bid?.clarifications || [];
  for (const cb of clarB) {
    const ca = clarA.find((x) => x.id === cb.id);
    if (!ca) add("bid:clar:add:" + cb.id, "bid", "clarification", `澄清 ${cb.id} · ${cb.clauseId}`, "—", `${cb.rule || ""} ${cb.status}`.trim());
    else if (ca.status !== cb.status) add("bid:clar:" + cb.id, "bid", "clarification", `澄清 ${cb.id} 状态`, ca.status, cb.status);
  }
  for (const ca of clarA) if (!clarB.find((x) => x.id === ca.id)) add("bid:clar:rm:" + ca.id, "bid", "clarification", `澄清 ${ca.id}`, ca.status, "—");

  // 3) PROVE 差异
  add("prove:cycle", "prove", "derived", "整列节拍", fmtMin(gA.prove.cycleMin), fmtMin(gB.prove.cycleMin));
  add("prove:margin", "prove", "derived", "余量", fmtMin((MODEL.CYCLE_LIMIT_SEC - cycleModel(a)) / 60), fmtMin((MODEL.CYCLE_LIMIT_SEC - cycleModel(b)) / 60));
  add("prove:status", "prove", "derived", "PROVE 状态", gA.prove.status === "green" ? "达标" : "超时", gB.prove.status === "green" ? "达标" : "超时");
  add("prove:runtime", "prove", "derived", "单班续航", `${(a.product.batteryWh / MODEL.WH_PER_HOUR).toFixed(1)} h`, `${(b.product.batteryWh / MODEL.WH_PER_HOUR).toFixed(1)} h`);
  add("prove:payback", "prove", "derived", "回本周期（毛）", `${gA.econ.paybackMonths.toFixed(1)} 月`, `${gB.econ.paybackMonths.toFixed(1)} 月`);
  add("prove:capex", "prove", "derived", "CAPEX", fmtWan(gA.econ.capex), fmtWan(gB.econ.capex));
  add("prove:opex", "prove", "derived", "月 OPEX", `${fmtYuan(gA.econ.opexMonthly)}/月`, `${fmtYuan(gB.econ.opexMonthly)}/月`);
  add("prove:tco", "prove", "derived", `${gA.econ.periodYears} 年 TCO`, fmtWan(gA.econ.tco), fmtWan(gB.econ.tco));
  add("prove:roi", "prove", "derived", "ROI", `${gA.econ.roiPct.toFixed(1)}%`, `${gB.econ.roiPct.toFixed(1)}%`);
  const accA = gA.protocol.targets.map((t) => `${t.label} N=${t.n}`).join(" / ") || "未生成";
  const accB = gB.protocol.targets.map((t) => `${t.label} N=${t.n}`).join(" / ") || "未生成";
  add("prove:acceptanceN", "prove", "derived", "验收最小样本量", accA, accB);

  // 4) CLEAR 差异
  add("clear:ship", "clear", "derived", "最早发运", `D+${gA.cl.shipDays}`, `D+${gB.cl.shipDays}`);
  add("clear:cost", "clear", "derived", "费用区间", `${fmtWan(gA.cl.cost.low)}–${fmtWan(gA.cl.cost.high)}`, `${fmtWan(gB.cl.cost.low)}–${fmtWan(gB.cl.cost.high)}`);
  add("clear:critical", "clear", "derived", "关键路径", gA.cl.criticalPath.join(" → ") || "—", gB.cl.criticalPath.join(" → ") || "—");
  const rowA = new Map(gA.cl.rows.map((r) => [r.id, r])), rowB = new Map(gB.cl.rows.map((r) => [r.id, r]));
  for (const r of gB.cl.rows) {
    const ra = rowA.get(r.id);
    if (!ra) add("clear:ob:add:" + r.id, "clear", "obligation", `新增义务 ${r.id} · ${r.label}`, "—", `${r.days} 天 · D+${r.earliestFinish}`);
    else if (ra.days !== r.days || ra.label !== r.label || ra.earliestFinish !== r.earliestFinish) {
      const cs = [];
      if (ra.label !== r.label) cs.push("名称");
      if (ra.days !== r.days) cs.push(`工期 ${ra.days}→${r.days} 天`);
      if (ra.earliestFinish !== r.earliestFinish) cs.push(`完成 D+${ra.earliestFinish}→D+${r.earliestFinish}`);
      add("clear:ob:" + r.id, "clear", "obligation", `义务 ${r.id} · ${r.label}`, `${ra.days} 天 · D+${ra.earliestFinish}`, `${r.days} 天 · D+${r.earliestFinish}`, cs.join(" · "));
    }
  }
  for (const r of gA.cl.rows) if (!rowB.has(r.id)) add("clear:ob:rm:" + r.id, "clear", "obligation", `移除义务 ${r.id} · ${r.label}`, `${r.days} 天 · D+${r.earliestFinish}`, "—");
  const flagA = gA.cl.flags.items.map((f) => f.id + ":" + f.status).sort().join(","), flagB = gB.cl.flags.items.map((f) => f.id + ":" + f.status).sort().join(",");
  add("clear:flags", "clear", "derived", "待核验 / 冲突", flagA || "无", flagB || "无");
  const riskA = gA.cl.activeRisks.map((r) => r.id).sort().join(","), riskB = gB.cl.activeRisks.map((r) => r.id).sort().join(",");
  add("clear:risks", "clear", "derived", "激活风险", `${gA.cl.activeRisks.length} 条`, `${gB.cl.activeRisks.length} 条`);

  const gates = { bid: 0, prove: 0, clear: 0 };
  for (const it of items) gates[it.gate] = (gates[it.gate] || 0) + 1;
  return {
    items, causes, causeText,
    total: items.length,
    tracked, sameCount,
    gates,
    gateStatuses: { left: { bid: gA.bid.status, prove: gA.prove.status, clear: gA.clear.status }, right: { bid: gB.bid.status, prove: gB.prove.status, clear: gB.clear.status } },
    empty: items.length === 0,
  };
}
