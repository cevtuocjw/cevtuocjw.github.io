// core/redteam.js — M4 Red Team 红队（最坏情况风暴 · 纯函数 · 只读压力测试）
// 6 张固定风暴卡；默认全开；对确定性内核重跑（不改原案状态 / 哈希）；
// 输出崩坏顺序（逐卡累积首次翻红）、最脆弱一环、三条杀手问题（可一键进 BID 澄清）、补救杠杆（来自敏感度 / 反推）。

import { bidSummary } from "./bid.js";
import {
  MODEL, economicsOf, cycleModel, proveAssumptions, backsolve, sensitivity, FIELDS, fmtFieldValue, shortHash,
  acceptanceTargets,
} from "./prove.js";
import { clearView } from "./clear.js";

export const PAYBACK_LIMIT_MONTHS = 30; // 演示阈值：回本 ≤30 月视为 PROVE 通过
export const SHIP_DEADLINE_DAYS = 28;   // 演示：2026-12-21 → 招标截止 2027-01-18 = D+28
export const GATE_CN = { prove: "PROVE", bid: "BID", clear: "CLEAR" };

function ensureAssump(s) {
  if (!s.prove) s.prove = {};
  if (!s.prove.assumptions) s.prove.assumptions = {};
  return s.prove.assumptions;
}
function round2(v) { return Math.round(v * 100) / 100; }

export const STORM_CARDS = [
  {
    id: "ST-LABOR", label: "当地人工成本 −40%", desc: "替代不划算：月度人工节省下降 40%",
    apply: (s) => { s.market.laborCostYuanMonth = round2(s.market.laborCostYuanMonth * 0.6); },
  },
  {
    id: "ST-ACC", label: "识别率 −5 个百分点", desc: "贴着阈值：假设识别率 95% → 90%，低于 §4.4 施封锁 ≥95%",
    apply: (s) => { const a = ensureAssump(s); a.accuracyAssumedPct = Math.max(0, Number(a.accuracyAssumedPct ?? 95) - 5); },
  },
  {
    id: "ST-PRICE", label: "设备单价 +15%", desc: "CAPEX 上升，回本拉长、TCO 变差",
    apply: (s) => { s.product.unitPriceM = Math.round(s.product.unitPriceM * 1.15 * 1000) / 1000; },
  },
  {
    id: "ST-CERT", label: "认证 / 测试周期 +3 周", desc: "认证域整体延误 21 天，关键路径推后",
    apply: (s) => { if (!s.clear) s.clear = {}; if (!s.clear.shock) s.clear.shock = {}; s.clear.shock.certDelayDays = 21; },
  },
  {
    id: "ST-TRAFFIC", label: "高峰车流 ×2", desc: "编组翻倍：整列节拍超 30:00",
    apply: (s) => { s.site.cars = Math.min(120, Math.trunc(s.site.cars) * 2); },
  },
  {
    id: "ST-OFFLINE", label: "现场断网 8 小时/天", desc: "不能实时回传：需存储转发与补传演练",
    apply: (s) => { if (!s.clear) s.clear = {}; if (!s.clear.shock) s.clear.shock = {}; s.clear.shock.offline = true; },
  },
];
const CARD_BY_ID = Object.fromEntries(STORM_CARDS.map((c) => [c.id, c]));

export function gateStates(s) {
  const bid = bidSummary(s);
  const targets = acceptanceTargets(s);
  const maxAcc = targets.length ? Math.max(...targets.map((t) => t.targetPct)) : 0;
  const acc = Number(proveAssumptions(s).accuracyAssumedPct);
  const accFail = targets.length > 0 && acc < maxAcc;
  const bidStatus = (bid.hardFail || bid.status === "red" || accFail) ? "red" : bid.status;
  const econ = economicsOf(s);
  const cycSec = cycleModel(s);
  const proveRed = cycSec > MODEL.CYCLE_LIMIT_SEC || econ.paybackMonths > PAYBACK_LIMIT_MONTHS;
  const proveStatus = proveRed ? "red" : "green";
  const cl = clearView(s);
  const air = Number(s.product?.batteryWh) >= MODEL.AIR_WH_LIMIT;
  const offline = !!(s.clear?.shock?.offline);
  const clearStatus = offline ? "red" : cl.shipDays > SHIP_DEADLINE_DAYS ? "red" : (air ? "amber" : "green");
  const proveReasons = [];
  if (econ.paybackMonths > PAYBACK_LIMIT_MONTHS) proveReasons.push(`回本 ${econ.paybackMonths.toFixed(1)} 月 > ${PAYBACK_LIMIT_MONTHS} 月`);
  if (cycSec > MODEL.CYCLE_LIMIT_SEC) proveReasons.push(`整列节拍 ${(cycSec / 60).toFixed(1)} min > 30:00`);
  const reasons = {
    bid: accFail ? `识别率假设 ${acc}% < 验收阈值 ${maxAcc}%（§4.4）` : bid.verdict,
    prove: proveRed
      ? proveReasons.join(" · ")
      : `达标 · 回本 ${econ.paybackMonths.toFixed(1)} 月 · 节拍 ${(cycSec / 60).toFixed(1)} min`,
    clear: offline ? "断网 8h/天：无法满足 §3.1 实时上传要求" : cl.shipDays > SHIP_DEADLINE_DAYS ? `最早发运 D+${cl.shipDays} > 招标截止 D+${SHIP_DEADLINE_DAYS}` : (air ? "空运受限（未超期）" : "无阻塞"),
  };
  return {
    bid: bidStatus, prove: proveStatus, clear: clearStatus,
    metrics: {
      payback: econ.paybackMonths, cycleMin: cycSec / 60, shipDays: cl.shipDays,
      accuracy: acc, maxAcc, capex: econ.capex, tco: econ.tco, obligations: cl.rows.length,
      flags: cl.flags.conflictCount + cl.flags.unverifiedCount,
    },
    reasons,
  };
}

const KQ_DEFS = {
  "ST-LABOR": {
    rule: "RT-01", clauseId: "c14", section: "§6.2",
    question: (m) => `当地人工成本按 ¥${(m.labor ?? 4200).toLocaleString("en-US")}/月 假设；若实际低 40%，回本周期将升至 ${m.payback.toFixed(1)} 月（>${PAYBACK_LIMIT_MONTHS} 月）。是否接受按实际人工成本重新测算 TCO 并调整报价 / 付款节点？`,
    why: "回本周期是商务报价核心杠杆，人工成本压力下最先越过 PROVE 阈值",
    suggested: "Tie price validity to verified local labor rate; cap payback assumption",
  },
  "ST-ACC": {
    rule: "RT-02", clauseId: "c09", section: "§4.4",
    question: (m) => `识别率假设 ${m.accuracy}% 低于 §4.4 验收阈值 ${m.maxAcc}%（施封锁 ≥95% / 防撬锁 ≥90%）；请明确测试集构成（光照 / 角度 / 污损）、样本量、漏检口径与不达标复测规则。`,
    why: "识别率贴着阈值，−5 个百分点即判定不符合",
    suggested: "Define test set composition, sample size, miss-rate cap and retest rule",
  },
  "ST-CERT": {
    rule: "RT-03", clauseId: "c01", section: "§2.1",
    question: (m) => `若认证与测试周期延长 3 周，最早发运变为 D+${m.shipDays}（超过招标截止 D+${SHIP_DEADLINE_DAYS}）；是否接受分批发运或调整首台样机交付节点？`,
    why: "认证周期位于关键路径，延迟 3 周直接超期",
    suggested: "Allow phased delivery or extend sample delivery window",
  },
  "ST-OFFLINE": {
    rule: "RT-04", clauseId: "c03", section: "§3.1",
    question: () => "现场断网 8 小时/天时，巡检图像 / 视频「实时上传」如何验收？是否接受断点续传与本地缓存补传机制？",
    why: "§3.1 要求实时上传，断网时该项无法满足",
    suggested: "Accept store-and-forward with local buffer and reconciliation",
  },
  "ST-TRAFFIC": {
    rule: "RT-05", clauseId: "c05", section: "§3.5",
    question: (m) => `高峰车流 ×2（编组翻倍）时整列节拍升至 ${m.cycleMin.toFixed(1)} min，超过 ≤30 min 要求；是否允许增配台数 / 调整采集密度或分批验收？`,
    why: "节拍在车流翻倍时超时",
    suggested: "Allow multi-robot split or phased acceptance",
  },
  "ST-PRICE": {
    rule: "RT-06", clauseId: "c13", section: "§5.3",
    question: (m) => `若设备单价上浮 15%，回本周期升至 ${m.payback.toFixed(1)} 月、CAPEX 升至 ¥${(m.capex / 10000).toFixed(1)} 万；报价有效期与价格调整机制如何约定？`,
    why: "单价波动直接影响回本与预算审批",
    suggested: "Lock unit price validity / FX adjustment clause",
  },
};

// Red Team 纯函数：selectedIds 默认全开；不得修改传入 state。
export function redTeam(state, selectedIds) {
  const selected = selectedIds === undefined
    ? STORM_CARDS.map((c) => c.id)
    : STORM_CARDS.map((c) => c.id).filter((id) => selectedIds.includes(id));
  const base = gateStates(state);
  const baseRed = new Set(["prove", "bid", "clear"].filter((g) => base[g] === "red"));
  const order = STORM_CARDS.filter((c) => selected.includes(c.id));

  // 逐卡单测（从原案出发）
  const singleCard = order.map((card) => {
    const s1 = structuredClone(state);
    card.apply(s1);
    const g = gateStates(s1);
    return {
      id: card.id, label: card.label, desc: card.desc,
      gates: { bid: g.bid, prove: g.prove, clear: g.clear },
      changedGates: ["prove", "bid", "clear"].filter((x) => g[x] !== base[x]),
      metrics: g.metrics, reasons: g.reasons,
    };
  });

  // 逐卡累积（按固定卡序）：记录每个关口首次翻红
  const current = structuredClone(state);
  const steps = [];
  const recorded = new Set();
  const collapseOrder = [];
  let prev = base;
  order.forEach((card, idx) => {
    card.apply(current);
    const g = gateStates(current);
    steps.push({ step: idx + 1, cardId: card.id, cardLabel: card.label, gates: { bid: g.bid, prove: g.prove, clear: g.clear }, metrics: g.metrics });
    for (const gate of ["prove", "bid", "clear"]) {
      if (g[gate] === "red" && !baseRed.has(gate) && !recorded.has(gate)) {
        recorded.add(gate);
        collapseOrder.push({
          gate, gateName: GATE_CN[gate], cardId: card.id, cardLabel: card.label, step: idx + 1,
          reason: g.reasons[gate],
          paybackBefore: prev.metrics.payback, paybackAfter: g.metrics.payback,
          cycleBefore: prev.metrics.cycleMin, cycleAfter: g.metrics.cycleMin,
          shipBefore: prev.metrics.shipDays, shipAfter: g.metrics.shipDays,
          accuracyBefore: prev.metrics.accuracy, accuracyAfter: g.metrics.accuracy,
        });
      }
    }
    prev = g;
  });
  const finalG = gateStates(current);
  const finalCl = clearView(current);
  const finalEcon = economicsOf(current);
  const finalMetrics = {
    ...finalG.metrics,
    labor: current.market?.laborCostYuanMonth,
    unitPriceM: current.product?.unitPriceM,
    cars: current.site?.cars,
  };
  const baseMetrics = { ...base.metrics, labor: state.market?.laborCostYuanMonth, unitPriceM: state.product?.unitPriceM, cars: state.site?.cars };

  // weakest：首个翻红卡对应的假设
  let weakest = null;
  if (collapseOrder.length) {
    const c = collapseOrder[0];
    const map = {
      "ST-LABOR": { id: "laborCostYuanMonth", code: "A-01", label: "当地人工成本", why: `人工成本 −40% 后回本周期 ${c.paybackBefore.toFixed(1)} → ${c.paybackAfter.toFixed(1)} 月，第一个越过 PROVE ${PAYBACK_LIMIT_MONTHS} 月阈值` },
      "ST-ACC": { id: "accuracyAssumedPct", code: "A-07", label: "识别率假设", why: `识别率 ${c.accuracyBefore}% → ${c.accuracyAfter}%，低于 §4.4 阈值，触发 BID 不符合` },
      "ST-PRICE": { id: "unitPriceM", code: "A-06", label: "设备单价", why: `单价 +15% 推动回本 ${c.paybackBefore.toFixed(1)} → ${c.paybackAfter.toFixed(1)} 月` },
      "ST-CERT": { id: "clear.certDelay", code: "规则", label: "认证 / 测试周期", why: `认证域 +21 天使最早发运 D+${c.shipBefore} → D+${c.shipAfter}，超过招标截止 D+${SHIP_DEADLINE_DAYS}` },
      "ST-TRAFFIC": { id: "cars", code: "SITE", label: "编组", why: `车流 ×2 使节拍 ${c.cycleBefore.toFixed(1)} → ${c.cycleAfter.toFixed(1)} min，超过 30:00` },
      "ST-OFFLINE": { id: "clear.shock.offline", code: "规则", label: "现场网络可用性", why: "断网 8h/天使 §3.1 实时上传无法满足，CLEAR 阻塞" },
    }[c.cardId] || { id: "?", code: "规则", label: c.cardLabel, why: c.reason };
    weakest = { ...map, cardId: c.cardId, gate: c.gate, reason: c.reason };
  }

  // 三条杀手问题：优先崩坏卡，其次已选卡，再按固定卡序补齐
  const poolIds = [];
  const pushId = (id) => { if (id && !poolIds.includes(id)) poolIds.push(id); };
  for (const c of collapseOrder) pushId(c.cardId);
  for (const c of order) pushId(c.id);
  for (const c of STORM_CARDS) pushId(c.id);
  const kqMetrics = { ...finalMetrics, labor: state.market?.laborCostYuanMonth };
  const killerQuestions = order.length === 0 ? [] : poolIds.slice(0, 3).map((cid, i) => {
    const def = KQ_DEFS[cid];
    const m = kqMetrics;
    return {
      id: "KQ-" + (i + 1), rule: def.rule, clauseId: def.clauseId, section: def.section,
      cardId: cid, question: def.question(m), why: def.why, suggested: def.suggested,
      impact: "压力测试发现的杀手问题 → 影响报价 / 验收口径 / 交付排期",
    };
  });

  // 补救杠杆（来自敏感度 / 反推；基于受压状态）
  const remedies = [];
  if (order.length > 0) {
    if (finalG.prove === "red" || collapseOrder.some((c) => c.gate === "prove")) {
      const bs = backsolve(current, { target: "payback", compare: "<=", value: PAYBACK_LIMIT_MONTHS });
      if (bs.primary.feasible && bs.primary.recommended !== null) {
        remedies.push(`PROVE / 回本：${FIELDS[bs.param].code} ${FIELDS[bs.param].label} ${bs.primary.op === "<=" ? "≤" : "≥"} ${fmtFieldValue(bs.param, bs.primary.boundary)}（把回本压回 ≤${PAYBACK_LIMIT_MONTHS} 月 · 反推 ${bs.runId}）`);
      } else if (bs.globalBest) {
        remedies.push(`PROVE / 回本：单参数不可达（最好 ${bs.globalBest.display}）——需多参数组合复核单价与人工假设`);
      }
      if (selected.includes("ST-TRAFFIC")) {
        const bsc = backsolve(state, { target: "cycle", compare: "<=", value: 30 });
        if (bsc.primary.feasible && bsc.primary.recommended !== null) {
          remedies.push(`PROVE / 节拍：${FIELDS[bsc.param].code} ${FIELDS[bsc.param].label} ${bsc.primary.op === "<=" ? "≤" : "≥"} ${fmtFieldValue(bsc.param, bsc.primary.boundary)}（或增配台数 / 分批验收 · 反推 ${bsc.runId}）`);
        }
      }
    }
    if (finalG.bid === "red") {
      remedies.push("BID / 验收：把识别率假设与 §4.4 阈值重新对齐——先发澄清（测试集 / 样本量 / 复测规则），或按 RFP 分项拆分验收目标");
    }
    if (finalG.clear === "red") {
      if (selected.includes("ST-CERT")) remedies.push("CLEAR / 认证：认证材料并行提交 / 申请加急，或与客户约定分批发运，把最早发运拉回 D+28 前");
      if (selected.includes("ST-OFFLINE")) remedies.push("CLEAR / 数据：启用边缘缓存 + 断点续传，并把实时性条款改为准实时验收（附补传对账）");
    }
    if (remedies.length < 3) {
      const sens = sensitivity(state, "payback");
      if (sens[0]) remedies.push(`最敏感假设复核：${sens[0].code} ${sens[0].label}（摆幅 ${sens[0].span.toFixed(1)} 月）——把假设写进报价有效期与澄清问题单`);
    }
  }

  const runId = "RT-" + shortHash({ selected: order.map((c) => c.id), stateHash: shortHash(state) }).slice(0, 4).toUpperCase();
  const unchanged = order.length === 0 || (JSON.stringify(baseMetrics) === JSON.stringify(finalMetrics) && base.bid === finalG.bid && base.prove === finalG.prove && base.clear === finalG.clear);
  return {
    runId, selected: order.map((c) => c.id), allOff: order.length === 0,
    base: { gates: { bid: base.bid, prove: base.prove, clear: base.clear }, metrics: baseMetrics, reasons: base.reasons },
    stressed: { gates: { bid: finalG.bid, prove: finalG.prove, clear: finalG.clear }, metrics: finalMetrics, reasons: finalG.reasons },
    steps, singleCard, collapseOrder, collapsedGates: collapseOrder.map((c) => c.gate),
    weakest, killerQuestions, remedies,
    flags: { conflict: finalCl.flags.conflictCount, unverified: finalCl.flags.unverifiedCount },
    unchanged,
  };
}

export function redTeamClarificationEvent(state, kq) {
  const list = state.bid?.clarifications || [];
  const existing = list.find((x) => x.rule === kq.rule && x.clauseId === kq.clauseId) || list.find((x) => x.rule === kq.rule);
  if (existing) return null;
  const num = list.length + 1;
  return {
    type: "clarification.add",
    id: "C-" + String(num).padStart(2, "0"),
    clauseId: kq.clauseId, rule: kq.rule, status: "open",
    question: kq.question, why: kq.why, impact: kq.impact || "压力测试发现的杀手问题",
    suggested: kq.suggested || "",
  };
}

export function redTeamNoteEvent(rt) {
  return {
    type: "redteam.note",
    note: {
      runId: rt.runId,
      selected: [...rt.selected],
      collapsed: rt.collapseOrder.map((c) => ({
        gate: c.gate, cardId: c.cardId, step: c.step, reason: c.reason,
        paybackBefore: +c.paybackBefore.toFixed(2), paybackAfter: +c.paybackAfter.toFixed(2),
        cycleBefore: +c.cycleBefore.toFixed(2), cycleAfter: +c.cycleAfter.toFixed(2),
        shipBefore: c.shipBefore, shipAfter: c.shipAfter,
      })),
      weakest: rt.weakest ? { code: rt.weakest.code, label: rt.weakest.label, why: rt.weakest.why } : null,
      killerQuestions: rt.killerQuestions.map((k) => ({ id: k.id, rule: k.rule, clauseId: k.clauseId, question: k.question })),
      remedies: [...rt.remedies],
      stressed: { ...rt.stressed.metrics },
    },
  };
}
