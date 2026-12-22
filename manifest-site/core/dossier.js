// core/dossier.js — M4 Dossier Press 导出闸门（出处 / 假设覆盖检查 · 过期检查 · 隐私闸门）
// 纯函数、确定性、无 DOM。

import { bidSummary, effectiveStatus } from "./bid.js";
import { provenanceLedger, numericProvenance } from "./prov.js";
import { clearView } from "./clear.js";
import { acceptanceProtocol, acceptanceTargets } from "./prove.js";

export const FORBIDDEN_TOKENS = ["HIT ERTG", "ERTG", "中铁特货", "JSQ车体", "JSQ 车体", "香港 HIT", "Hong Kong HIT"];
export const ALLOWED_PROV_KINDS = ["source", "assumption", "rule", "derived"];

export function privacyScan(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const low = text.toLowerCase();
  return FORBIDDEN_TOKENS.filter((t) => low.includes(t.toLowerCase()));
}

// 导出闸门：ready=false 时 issues 逐条列出，导出按钮必须拦截。
export function dossierAudit(state, opts = {}) {
  const issues = [];
  const warnings = [];
  const ledger = provenanceLedger(state);
  const ledgerIds = new Set(ledger.map((x) => x.id));
  const numeric = numericProvenance(state);
  let covered = 0;
  for (const [key, p] of Object.entries(numeric)) {
    const refsOk = p && Array.isArray(p.refs) && p.refs.length > 0 && p.refs.every((r) => ledgerIds.has(r));
    if (!p || !ALLOWED_PROV_KINDS.includes(p.kind) || !refsOk) {
      issues.push({ code: "PROV-MISSING", key, text: `${p ? p.label : key} 缺出处 / 假设标记（无法追溯到账本）` });
    } else covered++;
  }
  if (!state.market?.source || !state.market?.verifiedOn) {
    issues.push({ code: "MARKET-SRC", text: "市场档案缺出处或核验日期（A-01 人工成本无法追溯）" });
  }
  const cl = clearView(state);
  for (const si of cl.sourceIssues) {
    issues.push({ code: "RULE-SRC", ruleId: si.ruleId, text: `规则 ${si.ruleId} 缺来源字段：${si.missing.join(" / ")}（已排除）` });
  }
  for (const c of state.tender?.clauses || []) {
    const st = effectiveStatus(state, c);
    if (st !== "Unresolved" && (!c.section || !c.page)) {
      issues.push({ code: "CLAUSE-ANCHOR", clauseId: c.id, text: `条款 ${c.id} 已判定「${st}」但缺原文锚点（section / page）` });
    }
  }
  if (state.prove?.acceptance && acceptanceTargets(state).length === 0) {
    issues.push({ code: "ACCEPTANCE-EMPTY", text: "已写入验收协议，但当前标书没有识别率指标（协议无出处）" });
  }
  if (opts.stale) {
    issues.push({ code: "STALE", text: "案卷已过期：压印后参数发生改动，请重新压印后再导出" });
  }
  const privacy = privacyScan(state);
  if (privacy.length) {
    issues.push({ code: "PRIVACY", text: `隐私闸门：状态中含受限标识 ${privacy.join(" / ")}` });
  }
  for (const a of (state.evidence?.attachments || [])) {
    if (!/^[0-9a-f]{64}$/.test(String(a.sha256 || "")) || !a.name) {
      issues.push({ code: "ATTACH-HASH", attachmentId: a.id, text: `证据附件 ${a.name || a.id} 缺少有效 SHA-256 哈希` });
    }
  }
  if (!(state.tender?.clauses || []).length) warnings.push("新建案卷尚未包含 RFP 条款（可粘贴/导入条款文本后重算体检）");
  if (cl.expiredSources?.length) warnings.push(`规则来源过期 ${cl.expiredSources.length} 条：${cl.expiredSources.map((x) => `${x.id}（核验 ${x.verifiedOn}）`).join(" / ")}——请复核来源`);
  if (cl.flags.items.length) warnings.push(`案卷含 ${cl.flags.unverifiedCount} 待核验 / ${cl.flags.conflictCount} 冲突项（已随案卷列出，不阻断导出）`);
  const ai = Object.keys(bidSummary(state)).length ? [] : [];
  return {
    ready: issues.length === 0,
    issues,
    warnings,
    stats: {
      ledgerCount: ledger.length,
      numericChecked: Object.keys(numeric).length,
      numericCovered: covered,
      clauses: (state.tender?.clauses || []).length,
      obligations: cl.rows.length,
      risks: cl.activeRisks.length,
      privacy: privacy.length === 0,
      attachments: (state.evidence?.attachments || []).length,
      expiredRules: cl.expiredSources?.length || 0,
      stale: !!opts.stale,
    },
  };
}
