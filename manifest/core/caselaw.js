// core/caselaw.js — M6 Case Law 先例（P1）：扫描历史 .manifest / 案卷状态，为当前条款、义务、假设匹配先例。
// 纯函数、确定性、无 DOM；先例只读，绝不修改当前案卷。

import { effectiveStatus } from "./bid.js";
import { FIELDS } from "./prove.js";
import { clearView } from "./clear.js";
import { createReferenceCaseState } from "./case.js";

function bigrams(text) {
  const s = String(text || "").replace(/\s+/g, "");
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
export function textSimilarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function precedentFromManifest(obj, label) {
  if (!obj) throw new Error("先例为空");
  const state = obj.state || obj;
  if (!state || !state.meta) throw new Error("先例缺少 state");
  const year = obj.exportedAt ? String(obj.exportedAt).slice(0, 4) : (state.meta.createdAt ? String(state.meta.createdAt).slice(0, 4) : "");
  return {
    caseId: state.meta.caseId || obj.caseId || "precedent",
    label: label || state.meta.title || `先例 ${year}`.trim(),
    year,
    market: state.market?.code || "?",
    exportedAt: obj.exportedAt || null,
    state,
  };
}

// 两个脱敏内置先例（演示 Case Law；真实产品扫描本机历史 .manifest 与本地库）。
export function seedCaseLaw() {
  const base = createReferenceCaseState();
  const mk = (mut, label, exportedAt, caseId) => {
    const st = structuredClone(base);
    st.meta.caseId = caseId;
    mut(st);
    return precedentFromManifest({ state: st, exportedAt }, label);
  };
  const p1 = mk((st) => {
    st.bid.matrix = { ...st.bid.matrix, c04: { status: "Deviate" }, c07: { status: "Partial" } };
    st.bid.clarifications = [
      { id: "C-01", clauseId: "c04", rule: "SL-02", status: "answered", question: "端到端时延口径？", why: "口径争议", impact: "选型", suggested: "" },
      { id: "C-02", clauseId: "c07", rule: "SL-03", status: "answered", question: "存储容量与回传？", why: "验收", impact: "成本", suggested: "" },
    ];
    st.product.batteryWh = 2.0;
    st.market.laborCostYuanMonth = 3800;
    st.site.cars = 32;
    st.clear.whatif.agentSigned = true;
  }, "先例 · 关丹 2025 · 同类条款（脱敏）", "2025-06-18T10:00:00+08:00", "precedent-kuantan-2025");
  const p2 = mk((st) => {
    st.bid.matrix = { ...st.bid.matrix, c04: { status: "Partial" }, c09: { status: "Deviate" }, c07: { status: "Partial" } };
    st.bid.clarifications = [
      { id: "C-01", clauseId: "c04", rule: "SL-02", status: "sent", question: "端到端时延口径？", why: "口径争议", impact: "选型", suggested: "" },
    ];
    st.product.lidar = true;
    st.product.batteryWh = 2.0;
    st.market.laborCostYuanMonth = 4500;
    st.clear.whatif.ceHeld = false;
  }, "先例 · 铁路货场 2024 · 同类条款（脱敏）", "2024-11-05T10:00:00+08:00", "precedent-railyard-2024");
  return [p1, p2];
}

export function matchPrecedents(state, precedents = []) {
  const cases = precedents.map((p) => (p && p.state && p.state.meta ? p : precedentFromManifest(p)));
  const out = { clauses: {}, obligations: {}, assumptions: {}, total: 0 };
  const push = (bucket, id, item) => {
    (bucket[id] = bucket[id] || []).push(item);
    out.total++;
  };
  // 条款：同章节号优先；否则同类别 + 文本相似度 ≥ 0.45
  for (const c of state.tender?.clauses || []) {
    for (const pc of cases) {
      const pClauses = pc.state.tender?.clauses || [];
      const exact = pClauses.find((x) => x.section === c.section);
      const similar = exact || pClauses.find((x) => x.category === c.category && textSimilarity(x.text, c.text) >= 0.45);
      if (!similar) continue;
      const st = effectiveStatus(pc.state, similar);
      let outcome = st === "Comply" ? "采用符合" : st === "Partial" ? "部分符合（有缺口）" : st === "Deviate" ? "采用偏离" : st === "N/A" ? "判不适用" : "留待澄清";
      const pCl = (pc.state.bid?.clarifications || []).find((x) => x.clauseId === similar.id);
      if (pCl && pCl.status === "answered") outcome += " · 澄清已回复";
      else if (pCl) outcome += " · 曾发澄清";
      push(out.clauses, c.id, {
        caseId: pc.caseId, label: pc.label, year: pc.year, section: similar.section,
        outcome, status: st, score: exact ? 1 : Math.round(textSimilarity(similar.text, c.text) * 100) / 100,
      });
    }
  }
  // 义务：按规则 id 命中先例激活义务
  const curCl = clearView(state);
  const cache = new Map(cases.map((pc) => [pc.caseId, clearView(pc.state)]));
  for (const r of curCl.rows) {
    for (const pc of cases) {
      const pr = cache.get(pc.caseId).rows.find((x) => x.id === r.id);
      if (!pr) continue;
      const parts = [];
      if (pr.extra !== r.extra) parts.push(pr.extra ? "曾触发空运限制" : "未触发空运限制");
      if (pr.days !== r.days) parts.push(`工期 ${pr.days} 天 vs 当前 ${r.days} 天`);
      if (pr.earliestFinish !== r.earliestFinish) parts.push(`完成 D+${pr.earliestFinish} vs 当前 D+${r.earliestFinish}`);
      if (pr.flag?.status === "conflict") parts.push("曾遇条款冲突");
      if (!parts.length) parts.push("同类义务 · 按期完成");
      push(out.obligations, r.id, {
        caseId: pc.caseId, label: pc.label, year: pc.year, section: pr.domainName,
        outcome: parts.join(" · "), status: pr.flag?.status === "conflict" ? "conflict" : (pr.extra ? "amber" : "green"),
      });
    }
  }
  // 假设：先例取值与当前不同
  for (const [id, f] of Object.entries(FIELDS)) {
    if (f.enum) continue;
    for (const pc of cases) {
      try {
        const cur = f.get(state), pv = f.get(pc.state);
        if (pv === cur) continue;
        push(out.assumptions, id, {
          caseId: pc.caseId, label: pc.label, year: pc.year, section: `${f.code} ${f.label}`,
          outcome: `曾取 ${f.fmt ? f.fmt(pv) : pv}（当前 ${f.fmt ? f.fmt(cur) : cur}）`, status: "assume",
        });
      } catch { /* 先例缺少字段时跳过 */ }
    }
  }
  return out;
}

export function precedentText(matches, kind, id) {
  const list = matches?.[kind]?.[id] || [];
  if (!list.length) return null;
  return list.slice(0, 3).map((x) => `先例：${x.label}${x.section ? " · " + x.section : ""} · ${x.outcome}`).join(" ｜ ");
}
