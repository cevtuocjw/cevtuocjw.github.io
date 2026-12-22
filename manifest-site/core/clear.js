// core/clear.js — M3 CLEAR 通关规则引擎（纯函数、确定性、无 DOM）
// 覆盖：六域义务规则库（每条必须带 source_url / source_org / verified_on）· 依赖 DAG 与关键路径 ·
//       费用低/中/高区间 · What-if 精确差异 · 退运 / 合规风险库 · 待核验 / 冲突标记。
// 所有天数 / 费用为演示数据；规则来源为公开机构或脱敏参考 RFP，正式版须按项目逐条复核核验日期。

export const CLEAR_RULESET = "v2026.12-clear";
export const CLEAR_DISCLAIMER = "规划辅助，最终以认证机构和海关要求为准。";
export const WHATIF_LABELS = {
  ceHeld: "已有 CE 认证",
  agentSigned: "本地代理已签约",
  crossBorderCloud: "数据跨境上云",
};
export const CLEAR_DOMAINS = [
  { key: "cert", name: "认证与准入" },
  { key: "battery", name: "电池与运输" },
  { key: "customs", name: "归类与税费" },
  { key: "data", name: "数据与网络安全" },
  { key: "entity", name: "实体与人员" },
  { key: "service", name: "售后与合同" },
];
const DOMAIN_NAME = Object.fromEntries(CLEAR_DOMAINS.map((d) => [d.key, d.name]));

export function whatifOf(s) {
  const w = s.clear?.whatif || {};
  return {
    ceHeld: w.ceHeld !== false,
    agentSigned: w.agentSigned === true,
    crossBorderCloud: w.crossBorderCloud === true,
  };
}
const isAir = (s) => Number(s.product?.batteryWh) >= 2.0;
const clauseText = (s, id) => ((s.tender?.clauses || []).find((c) => c.id === id) || {}).text || "";

// 规则库：active(state) 为假表示该状态下不适用（What-if 关闭 / 条件未触发）。
// days / cost 可为常量或函数；flag 返回 { status: "conflict" | "unverified", note } 或 null。
export const CLEAR_RULES = [
  // ---------- 认证与准入 ----------
  {
    id: "MECH", domain: "cert", severity: "required",
    label: "机械安全 (EN ISO 3691-4)", when: "所有工业移动机器人出口（强制）",
    days: 11, deps: [], cost: { low: 18000, mid: 35000, high: 60000 },
    evidence: ["ISO 3691-4 测试报告", "风险评估文档"],
    source_url: "https://www.iso.org/standard/70626.html", source_org: "ISO / 第三方检测机构", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "EMC", domain: "cert", severity: "required",
    label: "EMC 测试 (MS IEC 61000-6-2/-6-4)", when: "含电子控制与无线通信的整机（强制）",
    days: 7, deps: ["MECH"], cost: { low: 12000, mid: 22000, high: 38000 },
    evidence: ["EMC 测试报告", "整改记录（如有）"],
    source_url: "https://www.sirim.com.my/", source_org: "SIRIM QAS / IEC", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "IPWASH", domain: "cert", severity: "required",
    label: "IP65 防护等级与冲洗方式确认", when: "参考 RFP §4.3：IP65 且每日高压水冲洗",
    days: 3, deps: ["MECH"], cost: { low: 2000, mid: 5000, high: 9000 },
    evidence: ["第三方 IP 测试报告", "冲洗方式澄清回复"],
    source_url: "local://reference-rfp#§4.3", source_org: "参考 RFP（脱敏）§4.3", verified_on: "2026-12-21",
    flag: (s) => (/IP\s?65/i.test(clauseText(s, "c08")) && /(高压水冲洗|冲洗)/.test(clauseText(s, "c08")))
      ? { status: "conflict", note: "IP65 仅防喷水，不等于可承受高压水冲洗（BID SL-08 待澄清）" } : null,
    markets: ["MY"],
  },
  {
    id: "MCMC", domain: "cert", severity: "required",
    label: "无线型式认证（MCMC / SIRIM）", when: "含无线遥控 / 图传模块",
    days: 5, deps: [], cost: { low: 4000, mid: 8000, high: 14000 },
    evidence: ["无线模块型号与频段清单", "MCMC 型式认证证书"],
    source_url: "https://www.mcmc.gov.my/", source_org: "马来西亚通讯与多媒体委员会 (MCMC)", verified_on: "2026-12-01",
    flag: () => ({ status: "unverified", note: "无线模块型号与频段未确认（待研发确认后复核认证路径）" }),
    markets: ["MY"],
  },
  {
    id: "LASER", domain: "cert", severity: "conditional", added: (s) => !!s.product?.lidar,
    label: "激光安全 Class 1 补充测试与备案", when: "加装 LiDAR",
    active: (s) => !!s.product?.lidar,
    days: 2, deps: ["EMC"], cost: { low: 3000, mid: 6000, high: 10000 },
    evidence: ["IEC 60825-1 测试报告", "激光安全说明"],
    source_url: "https://www.iec.ch/", source_org: "IEC / 第三方检测机构", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "CE_NEW", domain: "cert", severity: "conditional",
    label: "CE 测试与认证（新做）", when: "尚未取得 CE 认证（What-if：已有 CE = 关）",
    active: (s) => !whatifOf(s).ceHeld,
    days: 14, deps: ["MECH"], cost: { low: 30000, mid: 55000, high: 90000 },
    evidence: ["CE 符合性声明", "公告机构测试报告"],
    source_url: "https://single-market-economy.ec.europa.eu/", source_org: "欧盟委员会 / 公告机构", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  // ---------- 电池与运输 ----------
  {
    id: "UN383", domain: "battery", severity: "required", extra: (s) => isAir(s),
    label: "UN38.3 运输测试 · MSDS", when: "含锂电池设备运输（强制）",
    days: 12, deps: [], cost: { low: 15000, mid: 28000, high: 45000 },
    evidence: ["UN38.3 测试报告（摘要）", "MSDS 第 14 节运输信息"],
    source_url: "https://unece.org/transport/dangerous-goods", source_org: "UNECE / IATA", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "PACK", domain: "battery", severity: "required",
    label: (s) => isAir(s) ? "空运包装方案与航空条件鉴定" : "包装方案与运输鉴定",
    when: (s) => isAir(s) ? "电池 ≥2.0 kWh：触发空运限制，需补充航空条件鉴定" : "常规海运 / 陆运包装鉴定",
    days: (s) => isAir(s) ? 11 : 6, deps: ["UN383"],
    cost: (s) => isAir(s) ? { low: 9000, mid: 14000, high: 24000 } : { low: 4000, mid: 8000, high: 15000 },
    evidence: ["包装测试报告", "航空条件鉴定（如空运）"],
    source_url: "https://www.iata.org/en/programs/cargo/dgr/", source_org: "IATA DGR", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  // ---------- 归类与税费 ----------
  {
    id: "HS", domain: "customs", severity: "required",
    label: "归类 · 原产地证 (HS 编码)", when: "整机及备件出口报关",
    days: 5, deps: [], cost: { low: 3000, mid: 6000, high: 10000 },
    evidence: ["HS 归类意见", "装箱单 / 发票"],
    source_url: "https://www.customs.gov.my/", source_org: "马来西亚皇家关税局 (JKDM)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "ORIGIN", domain: "customs", severity: "required",
    label: "Form E / 原产地证 (ACFTA)", when: "申请东盟—中国自贸协定优惠税率",
    days: 3, deps: ["HS"], cost: { low: 500, mid: 1500, high: 3000 },
    evidence: ["Form E 证书", "原产地声明"],
    source_url: "https://www.miti.gov.my/", source_org: "马来西亚国际贸易与工业部 (MITI)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  // ---------- 数据与网络安全 ----------
  {
    id: "DATA", domain: "data", severity: "required",
    label: "本地留存 ≥30 天 · 数据合规 (PDPA 2010)", when: "采集图像 / 视频并在本地存储",
    days: 7, deps: [], cost: { low: 5000, mid: 12000, high: 20000 },
    evidence: ["数据流图", "本地留存与清理策略"],
    source_url: "https://www.pdp.gov.my/", source_org: "马来西亚个人资料保护局 (PDP)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "DPA", domain: "data", severity: "required",
    label: "数据处理协议与数据驻留说明", when: "涉及客户现场数据与运维访问",
    days: 4, deps: ["DATA"], cost: { low: 2000, mid: 4000, high: 8000 },
    evidence: ["数据处理协议 (DPA)", "数据驻留说明"],
    source_url: "https://www.pdp.gov.my/", source_org: "马来西亚个人资料保护局 (PDP)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "DATA_X", domain: "data", severity: "conditional",
    label: "跨境数据传输评估 / 区域驻留确认", when: "数据跨境上云（What-if：数据跨境上云 = 开）",
    active: (s) => whatifOf(s).crossBorderCloud,
    days: 4, deps: ["DATA"], cost: { low: 3000, mid: 7000, high: 14000 },
    evidence: ["跨境传输评估记录", "云端 Region 与驻留确认"],
    source_url: "https://www.pdp.gov.my/", source_org: "马来西亚个人资料保护局 (PDP)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  // ---------- 实体与人员 ----------
  {
    id: "ENTITY", domain: "entity", severity: "required",
    label: (s) => whatifOf(s).agentSigned ? "本地代理授权交接（已签约）" : "本地代理 / 服务网点设立",
    when: (s) => whatifOf(s).agentSigned ? "已有本地代理，仅需授权与交接" : "中标后 60 天内设立或签约本地代理（参考 RFP §2.3）",
    days: (s) => whatifOf(s).agentSigned ? 4 : 12, deps: [],
    cost: (s) => whatifOf(s).agentSigned ? { low: 3000, mid: 6000, high: 9000 } : { low: 10000, mid: 20000, high: 35000 },
    evidence: ["本地代理协议 / 授权书", "本地联系人与备件地址"],
    source_url: "https://www.ssm.com.my/", source_org: "马来西亚公司委员会 (SSM)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  {
    id: "REG", domain: "entity", severity: "required",
    label: "本地实体 / 代理注册备案", when: "尚未签约本地代理（What-if：本地代理已签约 = 关）",
    active: (s) => !whatifOf(s).agentSigned,
    days: 5, deps: ["ENTITY"], cost: { low: 2000, mid: 4000, high: 7000 },
    evidence: ["SSM 注册回执 / 代理备案"],
    source_url: "https://www.ssm.com.my/", source_org: "马来西亚公司委员会 (SSM)", verified_on: "2026-12-01",
    markets: ["MY"],
  },
  // ---------- 售后与合同 ----------
  {
    id: "WARRANTY", domain: "service", severity: "required",
    label: "质保 24 个月 · 48h 响应承诺", when: "参考 RFP §5.3 合同条款",
    days: 2, deps: [], cost: { low: 0, mid: 2000, high: 5000 },
    evidence: ["质保与响应承诺函", "服务 SLA"],
    source_url: "local://reference-rfp#§5.3", source_org: "参考 RFP（脱敏）§5.3", verified_on: "2026-12-21",
    markets: ["MY"],
  },
  {
    id: "TRAIN", domain: "service", severity: "required",
    label: "备件包与操作培训", when: "参考 RFP §6.2 供货范围",
    days: 5, deps: ["MECH"], cost: { low: 6000, mid: 12000, high: 20000 },
    evidence: ["备件清单", "培训签到与记录"],
    source_url: "local://reference-rfp#§6.2", source_org: "参考 RFP（脱敏）§6.2", verified_on: "2026-12-21",
    markets: ["MY"],
  },
];

// 退运 / 合规风险库：每条挂到具体义务、检查项与预防控制点。
export const CLEAR_RISKS = [
  {
    id: "R-BATT", title: "电池标签与状态", severity: "high", markets: ["MY"],
    active: () => true, obligations: ["UN383", "PACK"],
    check: "电量 ≤30% 运输、UN3480 / UN3481 标签、防短路包装",
    control: "出厂前电量与标签双检并拍照留存；与 UN38.3 报告同批归档",
    source_url: "https://www.iata.org/en/programs/cargo/dgr/", source_org: "IATA DGR", verified_on: "2026-12-01",
  },
  {
    id: "R-RADIO", title: "无线模块未申报", severity: "medium", markets: ["MY"],
    active: () => true, obligations: ["MCMC", "EMC"],
    check: "无线模块型号 / 频段 / 功率与 MCMC 认证一致性",
    control: "投标前锁定无线模块型号并确认型式认证路径",
    source_url: "https://www.mcmc.gov.my/", source_org: "MCMC", verified_on: "2026-12-01",
  },
  {
    id: "R-MSDS", title: "MSDS 缺失或版本过期", severity: "high", markets: ["MY"],
    active: () => true, obligations: ["UN383"],
    check: "MSDS 第 14 节运输信息与电池批次一致",
    control: "与 UN38.3 报告同批复核，发运前 30 天更新",
    source_url: "https://unece.org/transport/dangerous-goods", source_org: "UNECE", verified_on: "2026-12-01",
  },
  {
    id: "R-PLUG", title: "电压 / 插头不匹配", severity: "medium", markets: ["MY"],
    active: () => true, obligations: ["MECH", "TRAIN"],
    check: "马来西亚 240V / 50Hz、Type G 插头与铭牌标识",
    control: "发运前电源适配与铭牌检查，纳入培训清单",
    source_url: "https://www.st.gov.my/", source_org: "马来西亚能源委员会 (Suruhanjaya Tenaga)", verified_on: "2026-12-01",
  },
  {
    id: "R-ISPM15", title: "木质包装未做 ISPM 15 处理", severity: "medium", markets: ["MY"],
    active: () => true, obligations: ["PACK", "HS"],
    check: "木箱 / 托盘 ISPM 15 熏蒸标识与处理证书",
    control: "包装供应商声明 + 照片留存；优先免熏蒸材料",
    source_url: "https://www.ippc.int/en/", source_org: "IPPC / 马来西亚检疫部门", verified_on: "2026-12-01",
  },
  {
    id: "R-DATA", title: "数据合规 / 跨境传输", severity: "high", markets: ["MY"],
    active: () => true, obligations: ["DATA", "DPA", "DATA_X"],
    check: "PDPA 2010 告知同意、本地留存 ≥30 天、跨境传输评估",
    control: "数据流图 + DPA；默认本地边缘，跨境上云前完成评估",
    source_url: "https://www.pdp.gov.my/", source_org: "马来西亚个人资料保护局 (PDP)", verified_on: "2026-12-01",
  },
  {
    id: "R-ENTITY", title: "本地实体 / 代理缺失", severity: "high", markets: ["MY"],
    active: (s) => !whatifOf(s).agentSigned, obligations: ["ENTITY", "REG"],
    check: "本地代理授权协议、本地联系人与备件地址",
    control: "中标后 60 天内完成签约（参考 RFP §2.3）并保留进度周报",
    source_url: "local://reference-rfp#§2.3", source_org: "参考 RFP（脱敏）§2.3", verified_on: "2026-12-21",
  },
  {
    id: "R-CERT", title: "CE 认证未取得或过期", severity: "high", markets: ["MY"],
    active: (s) => !whatifOf(s).ceHeld, obligations: ["CE_NEW", "MECH"],
    check: "CE 符合性声明与测试报告在有效期内",
    control: "发运前取得 CE 或提交发运前取得承诺（参考 RFP §2.1）",
    source_url: "https://single-market-economy.ec.europa.eu/", source_org: "欧盟委员会", verified_on: "2026-12-01",
  },
];

/* ---------- 来源校验 ---------- */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /^(https?:\/\/|local:\/\/|ref:\/\/)\S+/;
export function validateRuleSources(rules = CLEAR_RULES) {
  const issues = [];
  for (const r of rules) {
    const missing = [];
    if (typeof r.source_url !== "string" || !URL_RE.test(r.source_url.trim())) missing.push("source_url");
    if (typeof r.source_org !== "string" || !r.source_org.trim()) missing.push("source_org");
    if (typeof r.verified_on !== "string" || !DATE_RE.test(r.verified_on.trim())) missing.push("verified_on");
    if (missing.length) issues.push({ ruleId: r.id, missing });
  }
  return issues;
}
export function validateRuleLibrary(rules = CLEAR_RULES) {
  const issues = [];
  for (const r of rules) {
    if (!r.id || !r.domain || !DOMAIN_NAME[r.domain]) issues.push({ ruleId: r.id || "?", reason: "domain 非法" });
    if (!Array.isArray(r.markets) || !r.markets.length) issues.push({ ruleId: r.id, reason: "缺少适用市场 markets" });
    if (!Array.isArray(r.evidence) || !r.evidence.length) issues.push({ ruleId: r.id, reason: "缺少证据清单 evidence" });
    const cost = typeof r.cost === "function" ? r.cost({ product: { batteryWh: 1.2 }, clear: {}, tender: {} }) : r.cost;
    if (!cost || !(cost.low <= cost.mid && cost.mid <= cost.high)) issues.push({ ruleId: r.id, reason: "费用区间不满足 low ≤ mid ≤ high" });
  }
  return issues;
}

/* ---------- 依赖 DAG / 关键路径 ---------- */
function computeSchedule(rows, shock = {}) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const certDelay = Number(shock.certDelayDays) || 0;
  for (const r of rows) {
    for (const d of r.deps) {
      if (!byId.has(d)) throw new Error(`依赖缺失：${r.id} 依赖 ${d}（该义务在当前状态未激活）`);
    }
  }
  // Kahn 拓扑排序（按 rows 顺序稳定）
  const indeg = new Map(rows.map((r) => [r.id, 0]));
  const children = new Map(rows.map((r) => [r.id, []]));
  for (const r of rows) for (const d of r.deps) { indeg.set(r.id, indeg.get(r.id) + 1); children.get(d).push(r.id); }
  const queue = rows.filter((r) => indeg.get(r.id) === 0).map((r) => r.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const ch of children.get(id)) {
      indeg.set(ch, indeg.get(ch) - 1);
      if (indeg.get(ch) === 0) queue.push(ch);
    }
  }
  if (order.length !== rows.length) {
    const cyc = rows.filter((r) => indeg.get(r.id) > 0).map((r) => r.id);
    throw new Error("CLEAR 依赖成环: " + cyc.join(" → "));
  }
  for (const id of order) {
    const r = byId.get(id);
    let start = r.deps.length ? Math.max(...r.deps.map((d) => byId.get(d).earliestFinish)) : 0;
    // 压力测试用：认证域整体延误只在该域线头加一次，沿依赖传播
    if (r.domain === "cert" && certDelay > 0 && !r.deps.some((d) => byId.get(d).domain === "cert")) start += certDelay;
    r.earliestStart = start;
    r.earliestFinish = start + r.days;
    r.critical = false;
  }
  const shipDays = rows.length ? Math.max(...rows.map((r) => r.earliestFinish)) : 0;
  // 回溯所有达到 shipDays 的路径（多条并列时都返回）
  const ends = rows.filter((r) => r.earliestFinish === shipDays && shipDays > 0);
  const paths = [];
  const backtrack = (id, trail) => {
    const r = byId.get(id);
    const preds = r.deps.filter((d) => byId.get(d).earliestFinish === r.earliestStart);
    if (!preds.length) { paths.push([...trail, id].reverse()); return; }
    for (const p of preds) backtrack(p, [...trail, id]);
  };
  for (const e of ends) backtrack(e.id, []);
  // 去重并稳定排序
  const seen = new Set();
  const criticalPaths = [];
  for (const p of paths) {
    const k = p.join("→");
    if (!seen.has(k)) { seen.add(k); criticalPaths.push(p); }
  }
  criticalPaths.sort((a, b) => a.join("→").localeCompare(b.join("→")));
  const criticalIds = new Set(criticalPaths.flat());
  for (const r of rows) r.critical = criticalIds.has(r.id);
  return { shipDays, criticalPaths, criticalPath: criticalPaths[0] || [], criticalIds: [...criticalIds] };
}

/* ---------- 主视图 ---------- */
export function clearView(state, rules = CLEAR_RULES, risks = CLEAR_RISKS) {
  const market = state.market?.code || "?";
  rules = [...rules, ...((state.clear?.customRules || []).filter((r) => r && r.id && r.label))];
  const asOf = state.meta?.asOf || "2026-12-22";
  const ageDays = (d) => {
    const t = Date.parse(d + "T00:00:00Z");
    const now = Date.parse(asOf + "T00:00:00Z");
    return Number.isFinite(t) && Number.isFinite(now) ? Math.floor((now - t) / 86400000) : null;
  };
  const sourceIssues = validateRuleSources(rules);
  const excluded = new Set(sourceIssues.map((x) => x.ruleId));
  // 来源校验不通过的规则连同其下游依赖一并排除，避免依赖缺失导致整表抛错
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rules) {
      if (excluded.has(r.id)) continue;
      if ((r.deps || []).some((d) => excluded.has(d))) { excluded.add(r.id); grew = true; }
    }
  }
  const rows = [];
  for (const r of rules) {
    if (excluded.has(r.id)) continue;
    if (Array.isArray(r.markets) && !r.markets.includes(market)) continue;
    if (r.active && !r.active(state)) continue;
    const val = (x) => (typeof x === "function" ? x(state) : x);
    const days = Number(val(r.days));
    const cost = val(r.cost) || { low: 0, mid: 0, high: 0 };
    const flag = r.flag ? r.flag(state) : null;
    const age = ageDays(r.verified_on);
    const stale = age === null ? false : age > 365;
    rows.push({
      id: r.id, domain: r.domain, domainName: DOMAIN_NAME[r.domain] || r.domain,
      label: val(r.label), when: val(r.when), severity: r.severity || "required",
      days, deps: [...(r.deps || [])], cost: { low: cost.low, mid: cost.mid, high: cost.high },
      evidence: [...(r.evidence || [])],
      custom: !CLEAR_RULES.some((b) => b.id === r.id),
      source: { url: r.source_url, org: r.source_org, verifiedOn: r.verified_on, status: stale ? "expired" : "verified", ageDays: age },
      flag: flag ? { status: flag.status, note: flag.note } : null,
      extra: r.extra ? !!r.extra(state) : false,
      added: r.added ? !!r.added(state) : false,
    });
  }
  const shock = state.clear?.shock || {};
  if (shock.offline) {
    const data = rows.find((r) => r.id === "DATA");
    rows.push({
      id: "OFFLINE", domain: "data", domainName: DOMAIN_NAME.data,
      label: "断网 8h/天：存储转发与补传验证", when: "压力测试：现场每日断网 8 小时（只读）",
      severity: "required", days: 5, deps: data ? ["DATA"] : [], cost: { low: 3000, mid: 6000, high: 10000 },
      evidence: ["断网演练记录", "补传对账报告"],
      source: { url: "local://reference-rfp#§3.1", org: "参考 RFP（脱敏）§3.1", verifiedOn: "2026-12-21", status: "verified" },
      flag: { status: "conflict", note: "无法满足 §3.1 实时上传要求（压力测试）" },
      extra: false, added: false,
    });
  }
  const sched = computeSchedule(rows, shock); // 会原地写入 earliestStart / earliestFinish / critical
  const rowIds = new Set(rows.map((r) => r.id));
  const domains = CLEAR_DOMAINS.map((d) => {
    const list = rows.filter((r) => r.domain === d.key);
    return {
      key: d.key, name: d.name, rows: list,
      critical: list.some((r) => r.critical),
      cost: sumCost(list),
    };
  });
  const cost = sumCost(rows);
  const flags = rows.filter((r) => r.flag).map((r) => ({ id: r.id, section: r.label, status: r.flag.status, note: r.flag.note }));
  const riskViews = risks
    .filter((rk) => !Array.isArray(rk.markets) || rk.markets.includes(market))
    .map((rk) => ({
      id: rk.id, title: rk.title, severity: rk.severity,
      active: rk.active ? !!rk.active(state) : true,
      obligations: (rk.obligations || []).filter((id) => rowIds.has(id)),
      declaredObligations: [...(rk.obligations || [])],
      check: rk.check, control: rk.control,
      source: { url: rk.source_url, org: rk.source_org, verifiedOn: rk.verified_on },
    }));
  const activeRisks = riskViews.filter((r) => r.active);
  const expiredSources = rows.filter((r) => r.source.status === "expired").map((r) => ({ id: r.id, label: r.label, verifiedOn: r.source.verifiedOn, ageDays: r.source.ageDays }));
  return {
    expiredSources,
    customRules: (state.clear?.customRules || []).length,
    ruleset: CLEAR_RULESET,
    disclaimer: CLEAR_DISCLAIMER,
    market, marketOk: market === "MY",
    whatif: whatifOf(state),
    rows, domains,
    schedule: { shipDays: sched.shipDays, criticalPaths: sched.criticalPaths, criticalPath: sched.criticalPath, criticalIds: sched.criticalIds },
    shipDays: sched.shipDays,
    criticalPath: sched.criticalPath,
    criticalPaths: sched.criticalPaths,
    criticalIds: sched.criticalIds,
    cost,
    flags: { conflictCount: flags.filter((f) => f.status === "conflict").length, unverifiedCount: flags.filter((f) => f.status === "unverified").length, items: flags },
    risks: riskViews,
    activeRisks,
    sourceIssues,
    ruleCount: rules.length,
    sourceCount: rows.length,
  };
}
function sumCost(rows) {
  return rows.reduce((a, r) => ({ low: a.low + r.cost.low, mid: a.mid + r.cost.mid, high: a.high + r.cost.high }), { low: 0, mid: 0, high: 0 });
}

/* ---------- What-if 精确差异 ---------- */
const slimRow = (r) => ({ id: r.id, domain: r.domain, label: r.label, days: r.days, cost: r.cost, earliestStart: r.earliestStart, earliestFinish: r.earliestFinish, flag: r.flag ? r.flag.status : null });
export function clearDiff(before, after) {
  const bMap = new Map(before.rows.map((r) => [r.id, r]));
  const aMap = new Map(after.rows.map((r) => [r.id, r]));
  const added = after.rows.filter((r) => !bMap.has(r.id)).map(slimRow);
  const removed = before.rows.filter((r) => !aMap.has(r.id)).map(slimRow);
  const changed = [];
  for (const ar of after.rows) {
    const br = bMap.get(ar.id);
    if (!br) continue;
    const diffs = [];
    if (br.label !== ar.label) diffs.push({ field: "label", before: br.label, after: ar.label });
    if (br.days !== ar.days) diffs.push({ field: "days", before: br.days, after: ar.days });
    if (br.cost.low !== ar.cost.low || br.cost.mid !== ar.cost.mid || br.cost.high !== ar.cost.high) diffs.push({ field: "cost", before: br.cost, after: ar.cost });
    if (br.earliestStart !== ar.earliestStart) diffs.push({ field: "earliestStart", before: br.earliestStart, after: ar.earliestStart });
    if (br.earliestFinish !== ar.earliestFinish) diffs.push({ field: "earliestFinish", before: br.earliestFinish, after: ar.earliestFinish });
    if ((br.flag ? br.flag.status : null) !== (ar.flag ? ar.flag.status : null)) diffs.push({ field: "flag", before: br.flag ? br.flag.status : null, after: ar.flag ? ar.flag.status : null });
    if (br.extra !== ar.extra) diffs.push({ field: "extra", before: br.extra, after: ar.extra });
    if (diffs.length) changed.push({ id: ar.id, label: ar.label, diffs });
  }
  const risksAdded = after.activeRisks.filter((r) => !before.activeRisks.some((x) => x.id === r.id)).map((r) => r.title);
  const risksRemoved = before.activeRisks.filter((r) => !after.activeRisks.some((x) => x.id === r.id)).map((r) => r.title);
  const delta = {
    shipDays: after.shipDays - before.shipDays,
    cost: { low: after.cost.low - before.cost.low, mid: after.cost.mid - before.cost.mid, high: after.cost.high - before.cost.high },
  };
  return {
    added, removed, changed,
    shipDays: { before: before.shipDays, after: after.shipDays, delta: delta.shipDays },
    criticalPath: { before: before.criticalPath, after: after.criticalPath },
    cost: { before: before.cost, after: after.cost, delta: delta.cost },
    flags: { before: { conflict: before.flags.conflictCount, unverified: before.flags.unverifiedCount }, after: { conflict: after.flags.conflictCount, unverified: after.flags.unverifiedCount } },
    risks: { added: risksAdded, removed: risksRemoved },
    empty: added.length === 0 && removed.length === 0 && changed.length === 0 && delta.shipDays === 0 && delta.cost.low === 0 && delta.cost.mid === 0 && delta.cost.high === 0 && risksAdded.length === 0 && risksRemoved.length === 0,
  };
}
