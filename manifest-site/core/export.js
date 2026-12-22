// core/export.js — 可携带案卷导出（Markdown / CSV / 可打印 HTML）；纯函数、确定性、无 DOM。
import { derive, hashState } from "./case.js";
import { bidSummary, effectiveStatus, lintTender, STATUS_CN } from "./bid.js";
import { clearView, CLEAR_RULESET } from "./clear.js";
import { economicsOf } from "./prove.js";
import { provenanceLedger } from "./prov.js";
import { dossierAudit } from "./dossier.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const csvCell = (v) => {
  const t = String(v ?? "");
  return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};

export function exportSummary(log) {
  const s = log.state;
  const d = derive(s);
  const b = bidSummary(s);
  const cl = clearView(s);
  const econ = economicsOf(s);
  const audit = dossierAudit(s);
  return { s, d, b, cl, econ, audit, hash: hashState(s) };
}

export function manifestToMarkdown(log) {
  const { s, d, b, cl, econ, audit, hash } = exportSummary(log);
  const counts = { source: 0, assumption: 0, unverified: 0, ai: 0 };
  for (const it of provenanceLedger(s)) counts[it.kind] = (counts[it.kind] || 0) + 1;
  const lines = [
    `# CEVTUO MANIFEST · ${s.meta.title}`,
    "",
    `- 案卷：${s.meta.caseId} · ${s.meta.subtitle || ""}`,
    `- 规则集：${s.meta.ruleset} / ${CLEAR_RULESET}`,
    `- 状态哈希（SHA-256）：${hash}`,
    `- 导出闸门：${audit.ready ? "通过" : "拦截（" + audit.issues.map((x) => x.code).join(", ") + "）"}`,
    "",
    "## 三关结论",
    "",
    `| 关口 | 状态 | 关键数字 |`,
    `|---|---|---|`,
    `| BID 读标 | ${b.verdict} | 符合 ${b.comply} · 部分 ${b.partial} · 偏离 ${b.deviate} · 待定 ${b.unresolved} · 澄清 ${b.clarifications} |`,
    `| PROVE 推演 | 节拍 ${d.cycleMin.toFixed(1)} min | 余量 ${d.marginMin >= 0 ? "+" : "−"}${Math.abs(d.marginMin).toFixed(1)} min · 回本 ${econ.paybackMonths.toFixed(1)} 月 · ${econ.periodYears} 年 TCO ${(econ.tco / 10000).toFixed(1)} 万 |`,
    `| CLEAR 通关 | 最早发运 D+${cl.shipDays} | 义务 ${cl.rows.length} 项 · 关键路径 ${cl.criticalPath.join(" → ") || "—"} · 费用 ¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万 |`,
    "",
    "## 案卷信息",
    "",
    `- 产品：${s.product.name} · 电池 ${s.product.batteryWh} kWh · LiDAR ${s.product.lidar ? "是" : "否"}`,
    `- 市场：${s.market.name}（${s.market.code}）· 当地人工 ¥${Number(s.market.laborCostYuanMonth).toLocaleString("en-US")}/月 · 来源 ${s.market.source}（核验 ${s.market.verifiedOn}）`,
    `- 现场：${s.site.cars} 节 · 每端 ${s.site.imagesPerEnd} 图 + ≥${s.site.videoSec}s · 置信阈值 ${s.site.confidenceThreshold}%`,
    `- 标书：${s.tender.ref} · ${(s.tender.clauses || []).length} 条款 · 截止 ${s.tender.deadline}`,
    "",
    "## BID 条款矩阵",
    "",
    "| 条款 | 原文 | 状态 | 证据 |",
    "|---|---|---|---|",
    ...(s.tender.clauses || []).map((c) => `| ${c.section} p.${c.page} | ${String(c.text).replace(/\|/g, "\\|")} | ${STATUS_CN[effectiveStatus(s, c)] || effectiveStatus(s, c)} | ${(c.evidence || []).join("；") || "—"} |`),
    "",
    "### 体检发现",
    "",
    ...(lintTender(s).length ? lintTender(s).map((f) => `- **${f.rule} ${f.title}**（${f.severity}）：${f.why}`) : ["- 无"]),
    "",
    "## CLEAR 义务与关键路径",
    "",
    "| 规则 | 域 | 义务 | 天数 | 开始→完成 | 来源 |",
    "|---|---|---|---|---|---|",
    ...cl.rows.map((r) => `| ${r.id} | ${r.domainName} | ${r.label}${r.critical ? "（关键）" : ""} | ${r.days} | D+${r.earliestStart}→D+${r.earliestFinish} | ${r.source.org} · ${r.source.verifiedOn} |`),
    "",
    "## 证据附件",
    "",
    ...((s.evidence?.attachments || []).length
      ? (s.evidence.attachments).map((a) => `- ${a.name}（${a.size} B，${a.mime}）· SHA-256 \`${a.sha256}\` · ${a.targetType}${a.targetId ? " " + a.targetId : ""}`)
      : ["- 无"]),
    "",
    "## 出处统计",
    "",
    `- 出处 ${counts.source} · 假设 ${counts.assumption} · 待核验 ${counts.unverified} · AI 待确认 ${counts.ai}`,
    `- 数值出处覆盖：${audit.stats.numericCovered}/${audit.stats.numericChecked}`,
    "",
    `> 隐私闸门：${audit.stats.privacy ? "通过" : "未通过"}。${audit.warnings.map((w) => "\n> ⚠ " + w).join("")}`,
  ];
  return lines.join("\n");
}

export function manifestToCsv(log) {
  const { s, d, b, cl, econ, audit, hash } = exportSummary(log);
  const rows = [["section", "item", "value", "detail", "source"]];
  rows.push(["meta", "title", s.meta.title, `caseId ${s.meta.caseId}`, "case.meta"]);
  rows.push(["meta", "stateHash", hash, `schema ${s.meta.ruleset}`, "SHA-256"]);
  rows.push(["gate", "BID", b.verdict, `comply ${b.comply}/partial ${b.partial}/deviate ${b.deviate}/unresolved ${b.unresolved}`, "bidSummary"]);
  rows.push(["gate", "PROVE", `cycle ${d.cycleMin.toFixed(1)} min`, `payback ${econ.paybackMonths.toFixed(1)} mo/tco ${econ.tco}`, "economicsOf"]);
  rows.push(["gate", "CLEAR", `D+${cl.shipDays}`, `obligations ${cl.rows.length}/cost ${cl.cost.low}-${cl.cost.mid}-${cl.cost.high}`, CLEAR_RULESET]);
  rows.push(["gate", "dossier", audit.ready ? "ready" : "blocked", `${audit.stats.numericCovered}/${audit.stats.numericChecked} numeric`, "dossierAudit"]);
  for (const c of s.tender.clauses || []) rows.push(["clause", c.section, effectiveStatus(s, c), c.text, `p.${c.page}`]);
  for (const r of cl.rows) rows.push(["obligation", r.id, `D+${r.earliestFinish}`, r.label, `${r.source.org} ${r.source.verifiedOn}`]);
  for (const a of s.evidence?.attachments || []) rows.push(["attachment", a.name, a.sha256, `${a.size} B ${a.targetType}`, "evidence.attach"]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export function manifestToHtml(log) {
  const { s, d, b, cl, econ, audit, hash } = exportSummary(log);
  const md = manifestToMarkdown(log);
  const rows = (s.tender.clauses || []).map((c) => `<tr><td>${esc(c.section)} · p.${c.page}</td><td>${esc(c.text)}</td><td>${esc(STATUS_CN[effectiveStatus(s, c)])}</td><td>${esc((c.evidence || []).join("；") || "—")}</td></tr>`).join("");
  const orows = cl.rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.domainName)}</td><td>${esc(r.label)}${r.critical ? " ★" : ""}</td><td>${r.days}</td><td>D+${r.earliestStart}→D+${r.earliestFinish}</td><td>${esc(r.source.org)} · ${esc(r.source.verifiedOn)}</td></tr>`).join("");
  const atts = (s.evidence?.attachments || []).map((a) => `<li>${esc(a.name)} · ${a.size} B · <code>${esc(a.sha256)}</code></li>`).join("");
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>CEVTUO MANIFEST · ${esc(s.meta.title)}</title>
<style>body{font-family:"Noto Sans SC",system-ui,sans-serif;color:#111;margin:32px auto;max-width:960px;padding:0 20px;line-height:1.5}h1,h2{letter-spacing:-.02em}h1{border-bottom:4px solid #2743E0;padding-bottom:8px}h2{margin-top:28px;font-size:16px;text-transform:uppercase}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #bbb;padding:6px 8px;vertical-align:top;text-align:left}code{font-size:11px;word-break:break-all}.stamp{display:inline-block;border:2px solid #2743E0;padding:6px 10px;margin:6px 8px 6px 0;font-weight:900}.warn{color:#8a4b00}.foot{margin-top:32px;font-size:11px;color:#555}pre{white-space:pre-wrap;font-size:11px;background:#f4f4f0;padding:12px}</style></head><body>
<h1>CEVTUO MANIFEST · ${esc(s.meta.title)}</h1>
<p>${esc(s.meta.caseId)} · ${esc(s.meta.subtitle || "")} · 规则集 ${esc(s.meta.ruleset)} / ${esc(CLEAR_RULESET)} · 状态哈希 <code>${esc(hash)}</code></p>
<p><span class="stamp">BID · ${esc(b.verdict)}</span><span class="stamp">PROVE · 节拍 ${d.cycleMin.toFixed(1)} min · 回本 ${econ.paybackMonths.toFixed(1)} 月</span><span class="stamp">CLEAR · D+${cl.shipDays}</span><span class="stamp">${audit.ready ? "DOSSIER 通过" : "DOSSIER 拦截"}</span></p>
<h2>BID 条款矩阵</h2><table><thead><tr><th>条款</th><th>原文</th><th>状态</th><th>证据</th></tr></thead><tbody>${rows || '<tr><td colspan="4">暂无条款</td></tr>'}</tbody></table>
<h2>CLEAR 义务与关键路径</h2><table><thead><tr><th>规则</th><th>域</th><th>义务</th><th>天</th><th>开始→完成</th><th>来源</th></tr></thead><tbody>${orows}</tbody></table>
<h2>证据附件</h2>${atts ? `<ul>${atts}</ul>` : "<p>无</p>"}
<h2>完整摘要</h2><pre>${esc(md)}</pre>
<p class="foot">隐私闸门：${audit.stats.privacy ? "通过" : "未通过"} · 数值出处覆盖 ${audit.stats.numericCovered}/${audit.stats.numericChecked} · ${audit.warnings.map(esc).join(" · ")}</p>
</body></html>`;
}
