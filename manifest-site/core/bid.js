// core/bid.js — M1 BID 读标引擎（纯函数、确定性、无 DOM）
// 负责：参考 RFP 条款种子、文本切分与指标抽取、需求体检（SL-01~SL-08）、
//       AI 建议（只做预填，不替人确认）、条款状态与 Bid/No-Bid 记分卡、澄清问题。

export const STATUSES = ["Comply", "Partial", "Deviate", "N/A", "Unresolved"];
export const STATUS_CN = { Comply: "符合", Partial: "部分符合", Deviate: "偏离", "N/A": "不适用", Unresolved: "待定" };

/* ---------- 指标抽取（真实规则，不是硬编码结果） ---------- */
export function extractMetrics(text) {
  const out = [];
  const t = String(text || "");
  const add = (type, value, unit, raw) => out.push({ type, value, unit, raw });
  // 时延 ms
  for (const m of t.matchAll(/(?:≤|<=|不超过|不大于|小于等于|≥|>=|不少于|不低于)\s*(\d+(?:\.\d+)?)\s*(ms|毫秒)/gi)) {
    add("latency_ms", Number(m[1]), "ms", m[0].trim());
  }
  // 百分比：识别准确率 / 可用率 / 置信度
  for (const m of t.matchAll(/(?:≥|>=|不少于|不低于|达到)\s*(\d+(?:\.\d+)?)\s*%/g)) {
    const ctx = t.slice(Math.max(0, m.index - 14), m.index + m[0].length + 2);
    if (/识别|准确率|准确/.test(ctx)) add("accuracy_pct", Number(m[1]), "%", m[0].trim());
    else if (/可用率|可用性/.test(ctx)) add("availability_pct", Number(m[1]), "%", m[0].trim());
    else add("pct", Number(m[1]), "%", m[0].trim());
  }
  for (const m of t.matchAll(/<\s*(\d+(?:\.\d+)?)\s*%/g)) {
    const ctx = t.slice(Math.max(0, m.index - 8), m.index + m[0].length + 6);
    if (/置信/.test(ctx)) add("confidence_pct", Number(m[1]), "%", m[0].trim());
  }
  // 续航 h
  for (const m of t.matchAll(/(?:≥|>=|不少于|不低于)\s*(\d+(?:\.\d+)?)\s*h\b/gi)) {
    const ctx = t.slice(Math.max(0, m.index - 10), m.index + m[0].length + 4);
    if (/续航|连续作业|作业时间/.test(ctx)) add("runtime_h", Number(m[1]), "h", m[0].trim());
  }
  // 单日数据量 TB
  for (const m of t.matchAll(/(?:≥|>=|不少于|不低于)\s*(\d+(?:\.\d+)?)\s*TB/gi)) {
    const ctx = t.slice(Math.max(0, m.index - 12), m.index + m[0].length + 2);
    if (/单日|每天|每日|原始数据/.test(ctx)) add("daily_tb", Number(m[1]), "TB", m[0].trim());
  }
  // 留存天数
  for (const m of t.matchAll(/(?:不少于|不低于|≥|>=)\s*(\d+)\s*天/g)) {
    const ctx = t.slice(Math.max(0, m.index - 16), m.index + m[0].length + 2);
    if (/留存|保存|存储|保留/.test(ctx)) add("retention_days", Number(m[1]), "天", m[0].trim());
  }
  // IP 防护等级
  for (const m of t.matchAll(/IP\s?(\d{2})/gi)) add("ip_rating", "IP" + m[1], "", "IP" + m[1]);
  // 图片张数 / 视频秒数
  for (const m of t.matchAll(/(?:不少于|不低于|≥|>=)\s*(\d+)\s*张/g)) {
    const ctx = t.slice(Math.max(0, m.index - 10), m.index + m[0].length + 8);
    if (/图片|关键部位|采集/.test(ctx)) add("image_count", Number(m[1]), "张", m[0].trim());
  }
  for (const m of t.matchAll(/(?:不低于|不少于|≥|>=)\s*(\d+(?:\.\d+)?)\s*s\b/gi)) {
    const ctx = t.slice(Math.max(0, m.index - 10), m.index + m[0].length + 6);
    if (/视频|采样/.test(ctx)) add("video_s", Number(m[1]), "s", m[0].trim());
  }
  return out;
}

/* ---------- 参考 RFP 条款种子（脱敏，15 条） ---------- */
const REF_RAW = [
  { id: "c01", section: "§2.1", page: 3, category: "资质", modality: "must", text: "投标人须具备有效的 ISO 9001 质量管理体系认证及 CE 认证（或承诺在发运前取得）。",
    evidence: ["ISO 9001 证书（有效期内）", "CE 认证：发运前取得承诺"] },
  { id: "c02", section: "§2.3", page: 4, category: "本地化", modality: "must", text: "投标人须在目的国设有本地服务网点或授权代理（可在中标后 60 天内设立）。",
    evidence: ["本地代理：设立计划（60 天内）· 尚未签约"] },
  { id: "c03", section: "§3.1", page: 5, category: "技术", modality: "must", text: "机器人应支持自主巡检与遥控两种作业模式，巡检图像、视频应实时上传后台管理平台。",
    evidence: ["产品：轮式巡检机器人 R-1 · 自主 / 遥控双模式"] },
  { id: "c04", section: "§3.4", page: 6, category: "技术", modality: "must", text: "巡检图像与视频实时上传后台管理平台，端到端传输时延应 ≤10 ms。",
    evidence: [] },
  { id: "c05", section: "§3.5", page: 7, category: "任务", modality: "must", text: "单车两端采集不少于 7 张关键部位图片，各部位视频采样时长不低于 2s。",
    evidence: ["Site：每端 7 图 + ≥2s 视频（参考案参数）"] },
  { id: "c06", section: "§4.1", page: 8, category: "性能", modality: "must", text: "机器人整机连续作业续航时间 ≥8 h，满足铁路现场电磁环境兼容要求。",
    evidence: ["Product：1.2 kWh → 续航 8.0 h（演示参数）"] },
  { id: "c07", section: "§4.2", page: 9, category: "数据", modality: "must", text: "巡检原始影像、识别结果本地存储留存不少于 30 天，支持后台调取回放；单日原始数据存储能力 ≥1 TB。",
    evidence: ["Site：场地供电与网络已确认", "缺口：本地/边缘容量 ≥30 TB 未报价"] },
  { id: "c08", section: "§4.3", page: 10, category: "防护", modality: "must", text: "图像采集部件防护等级达到 IP65，并应满足每日作业结束后高压水冲洗要求。",
    evidence: ["Product：采集部件 IP65（不承诺高压冲洗）"] },
  { id: "c09", section: "§4.4", page: 11, category: "技术", modality: "must", text: "防撬锁 / 棘爪识别准确率 ≥90%；施封锁识别准确率 ≥95%。",
    evidence: ["内部初测：施封锁 96.2% / 防撬锁 91.5%（样本 60，未审计）"] },
  { id: "c10", section: "§4.5", page: 11, category: "技术", modality: "must", text: "AI 识别结果置信度 <85% 时自动触发人工复核流程。",
    evidence: ["Site：置信度阈值 85%（参考案参数）"] },
  { id: "c11", section: "§4.6", page: 12, category: "性能", modality: "must", text: "整套巡检系统综合可用率 ≥99%，验收以现场连续 72 小时试运行记录为准。",
    evidence: ["参考案：试运行计划 72h（待排期）"] },
  { id: "c12", section: "§5.1", page: 14, category: "验收", modality: "must", text: "验收时以现场实测为准，端到端时延 ≤50 ms 视为满足；其余指标按本规范执行。",
    evidence: [] },
  { id: "c13", section: "§5.3", page: 15, category: "商务", modality: "must", text: "设备质保期不少于 24 个月，质保期内提供 48 小时响应。",
    evidence: ["商务：质保 24 个月 · 48h 响应（参考案）"] },
  { id: "c14", section: "§6.2", page: 16, category: "交付", modality: "must", text: "供货范围含备件包与培训；首台样机交付周期不超过 90 天。",
    evidence: ["交付计划：备件包 + 培训；样机 90 天（参考案）"] },
  { id: "c15", section: "§7.1", page: 17, category: "资质", modality: "must", text: "投标人近三年应具有至少 2 个同类铁路货场或港口巡检项目业绩。",
    evidence: ["业绩：港口 / 口岸智能化项目 3 个（可类比，铁路货场待补）"] },
];

export function referenceTender() {
  const clauses = REF_RAW.map((c) => ({ ...c, testable: true, metrics: extractMetrics(c.text) }));
  const matrix = {
    c01: { status: "Comply" }, c02: { status: "Partial" }, c03: { status: "Comply" },
    c05: { status: "Comply" }, c06: { status: "Comply" }, c08: { status: "Partial" },
    c09: { status: "Partial" }, c10: { status: "Comply" }, c11: { status: "Comply" },
    c13: { status: "Comply" }, c14: { status: "Comply" }, c15: { status: "Partial" },
  };
  const clarifications = [
    { id: "C-01", clauseId: "c04", rule: "SL-02", status: "open",
      question: "「端到端传输时延 ≤10 ms」的测量点、网络条件（5G 公网 / 专网 / 本地边缘）与统计口径是什么？是否接受拆分为边缘推理时延与端到端时延两项？",
      why: "不澄清将导致验收口径争议与硬件选型返工", impact: "影响 PROVE 节拍与 CLEAR 数据回传成本",
      suggested: "Rewrite: edge inference ≤ ___ ms; end-to-end (incl. 5G backhaul) ≤ ___ ms" },
    { id: "C-02", clauseId: "c07", rule: "SL-03", status: "sent",
      question: "按单日 ≥1 TB、留存 ≥30 天计算需要 ≥30 TB 存储；是否允许边缘 + 本地组合存储与断点续传？超期数据如何清理？",
      why: "容量口径不清，验收时无法判定", impact: "影响 PROVE 单日数据量与 CLEAR 本地存储义务/成本",
      suggested: "Add: local / edge capacity ≥30 TB, or store-and-forward plan" },
    { id: "C-03", clauseId: "c09", rule: "SL-01", status: "open",
      question: "识别准确率指标的测试样本量、测试集构成（光照/角度/污损）与抽检规则是什么？",
      why: "无样本量与口径，≥90%/95% 无法判定通过", impact: "PROVE 将据此生成验收协议（样本量 + 抽检矩阵）",
      suggested: "Define sample size, test set composition and acceptance sampling plan" },
  ];
  return { clauses, matrix, clarifications };
}

/* ---------- 文本切分（支持粘贴纯文本 RFP；参考案用内置 15 条） ---------- */
export function parseTenderText(text) {
  const lines = String(text || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const clauses = [];
  let cur = null, page = 1;
  for (const line of lines) {
    const m = line.match(/^((?:§\s*)?\d+(?:\.\d+)*)[、.:：\s]+(.+)$/);
    if (m && m[2].trim().length > 4) {
      if (cur) clauses.push(cur);
      cur = {
        id: "t" + String(clauses.length + 1).padStart(2, "0"),
        section: (m[1].startsWith("§") ? m[1] : "§" + m[1]).replace(/\s+/g, ""),
        page, category: "未分类",
        modality: /须|应|不得|必须|不含|shall|must/i.test(m[2]) ? "must" : "should",
        text: m[2].trim(), evidence: [],
      };
    } else if (cur) {
      cur.text += " " + line;
    } else {
      cur = { id: "t01", section: "§1", page, category: "未分类", modality: /须|应|必须/.test(line) ? "must" : "should", text: line, evidence: [] };
    }
  }
  if (cur) clauses.push(cur);
  clauses.forEach((c) => { c.metrics = extractMetrics(c.text); c.testable = true; });
  return clauses;
}

/* ---------- 需求体检规则引擎 SL-01 ~ SL-08 ---------- */
export function lintTender(state) {
  const clauses = state.tender?.clauses || [];
  const findings = [];
  let n = 0;
  const anchorOf = (id) => { const c = clauses.find((x) => x.id === id); return c ? { clauseId: c.id, section: c.section, page: c.page } : { clauseId: id, section: "?", page: 0 }; };
  const add = (f) => findings.push({
    id: "L-" + String(++n).padStart(2, "0"), anchors: f.clauseIds.map(anchorOf), ...f,
  });

  // SL-02 链路物理不可行：时延 ≤20ms 且没有测量点 / 边缘 / 现场实测口径
  for (const c of clauses) {
    const lat = c.metrics.find((m) => m.type === "latency_ms");
    if (lat && lat.value <= 20 && !/(测量点|测点|边缘|现场实测)/.test(c.text)) {
      add({ rule: "SL-02", severity: "red", clauseIds: [c.id], title: "链路物理不可行",
        why: `「端到端 ≤${lat.value} ms」没有限定网络与测量点；5G 公网实际链路很难稳定达到，且未区分边缘推理与端到端。`,
        impact: ["clear", "prove"],
        suggestion: "建议改写：边缘侧推理 ≤ ___ ms；端到端（含 5G 回传）≤ ___ ms",
        clarification: { question: `「端到端传输时延 ≤${lat.value} ms」的测量点、网络条件（5G 公网 / 专网 / 本地边缘）与统计口径是什么？是否接受拆分为边缘推理时延与端到端时延两项？`, why: "不澄清将导致验收口径争议与硬件选型返工", impact: "影响 PROVE 节拍与 CLEAR 数据回传成本", suggested: "Rewrite: edge inference ≤ ___ ms; end-to-end (incl. 5G backhaul) ≤ ___ ms" } });
    }
  }

  // SL-05 条款互相冲突：同类时延指标在不同条款给出不同数值
  const latList = clauses.map((c) => ({ c, m: c.metrics.find((x) => x.type === "latency_ms") })).filter((x) => x.m);
  for (let i = 0; i < latList.length; i++) {
    for (let j = i + 1; j < latList.length; j++) {
      if (latList[i].m.value !== latList[j].m.value) {
        const a = latList[i], b = latList[j];
        add({ rule: "SL-05", severity: "red", clauseIds: [a.c.id, b.c.id], title: "条款互相冲突",
          why: `${a.c.section} 要求 ≤${a.m.value} ms，${b.c.section} 却写 ≤${b.m.value} ms 视为满足——两处对同一指标给出不同数值。`,
          impact: ["prove"], suggestion: "建议只保留一个数值，或写明优先条款",
          clarification: { question: `${a.c.section} 的 ≤${a.m.value} ms 与 ${b.c.section} 的 ≤${b.m.value} ms 冲突，以哪一条为准？`, why: "条款冲突会让验收变成扯皮", impact: "决定 PROVE 的目标约束与 CLEAR 的边缘节点配置", suggested: "Keep one value or state precedence" } });
      }
    }
  }

  // SL-03 存储容量账不平：单日 TB × 留存天数，但没写容量
  for (const c of clauses) {
    const tb = c.metrics.find((m) => m.type === "daily_tb");
    const rd = c.metrics.find((m) => m.type === "retention_days");
    if (tb && rd) {
      const need = tb.value * rd.value;
      if (!/(容量|存储能力)/.test(c.text) || !new RegExp(`${need}\\s*TB`, "i").test(c.text)) {
        add({ rule: "SL-03", severity: "amber", clauseIds: [c.id], title: "存储容量账不平",
          why: `单日 ≥${tb.value} TB × 留存 ≥${rd.value} 天 = ≥${need} TB；本地 / 边缘容量与回传方式未写清。`,
          impact: ["prove", "clear"], suggestion: `建议补充：本地 / 边缘容量 ≥${need} TB，或断点续传方案与状态说明`,
          clarification: { question: `按单日 ≥${tb.value} TB、留存 ≥${rd.value} 天计算需要 ≥${need} TB 存储；是否允许边缘 + 本地组合存储与断点续传？超期数据如何清理？`, why: "容量口径不清，验收时无法判定", impact: "影响 PROVE 单日数据量与 CLEAR 本地存储义务/成本", suggested: `Add: local / edge capacity ≥${need} TB, or store-and-forward plan` } });
      }
    }
  }

  // SL-01 不可验收阈值：识别率没有样本量与口径
  for (const c of clauses) {
    const accs = c.metrics.filter((m) => m.type === "accuracy_pct");
    if (accs.length && !/(样本|抽检|测试集|抽样|置信)/.test(c.text)) {
      add({ rule: "SL-01", severity: "amber", clauseIds: [c.id], title: "识别率缺样本量与口径",
        why: `${accs.map((a) => `≥${a.value}%`).join(" / ")} 未写样本量、测试集构成与漏检口径——验收时必起争议。`,
        impact: ["prove"], suggestion: "已进入 Acceptance Forge（M2）：生成样本量与抽检矩阵",
        clarification: { question: "识别准确率指标的测试样本量、测试集构成（光照/角度/污损）与抽检规则是什么？", why: "无样本量与口径，≥90% / ≥95% 无法判定通过", impact: "PROVE 将据此生成验收协议（样本量 + 抽检矩阵）", suggested: "Define sample size, test set composition and sampling plan" } });
    }
  }

  // SL-04 缺漏检与复测口径
  for (const c of clauses) {
    const accs = c.metrics.filter((m) => m.type === "accuracy_pct");
    if (accs.length && !/(漏检|误检|复测|复验|整改)/.test(c.text)) {
      add({ rule: "SL-04", severity: "amber", clauseIds: [c.id], title: "缺漏检与复测口径",
        why: "只写识别率，未写漏检 / 误检代价与不达标后的复测规则。",
        impact: ["prove"], suggestion: "建议补充：漏检率上限、抽检比例、不达标复测流程",
        clarification: { question: "漏检与误检如何区分与计罚？不达标后的复测 / 整改规则是什么？", why: "漏检代价远高于误检，需单独约束", impact: "影响 PROVE 验收协议与合同罚则", suggested: "Add miss-rate cap, audit sampling and retest procedure" } });
    }
  }

  // SL-06 缺验收程序 / 整改条款
  for (const c of clauses) {
    const av = c.metrics.find((m) => m.type === "availability_pct");
    if (av && /(验收|试运行)/.test(c.text) && !/(整改|复验|不达标|罚则)/.test(c.text)) {
      add({ rule: "SL-06", severity: "amber", clauseIds: [c.id], title: "缺验收程序与整改条款",
        why: `写了 ≥${av.value}% 可用率与现场试运行，但没有不达标时的整改期限与复验方式。`,
        impact: ["prove"], suggestion: "建议补充：不达标后 ___ 日内整改并复验，复验次数上限 ___",
        clarification: { question: `现场试运行未达到 ≥${av.value}% 可用率时，整改期限、复验次数与责任如何约定？`, why: "没有整改与复验规则，验收无法闭环", impact: "影响 PROVE 验收协议与交付排期", suggested: "Add remediation window and retest cap" } });
    }
  }

  // SL-07 单位 / 范围歧义
  for (const c of clauses) {
    if (/(单车两端|每车)/.test(c.text) && /(张|幅)/.test(c.text) && !/每端/.test(c.text)) {
      add({ rule: "SL-07", severity: "grey", clauseIds: [c.id], title: "单位 / 范围歧义",
        why: "「单车两端采集不少于 7 张」未写明是每端 7 张还是整车合计 7 张。",
        impact: ["prove"], suggestion: "建议改写：每端不少于 7 张（整车两端合计 14 张），或整车合计 7 张",
        clarification: { question: "「单车两端采集不少于 7 张关键部位图片」是指每端 7 张（整车 14 张）还是整车合计 7 张？", why: "采集数量直接决定节拍与存储量", impact: "影响 PROVE 节拍模型与单日数据量", suggested: "Clarify per-end vs per-car count" } });
    }
  }

  // SL-08 环境指标超产品边界
  for (const c of clauses) {
    const ip = c.metrics.find((m) => m.type === "ip_rating");
    if (ip && /(高压水冲洗|冲洗|浸泡|喷淋)/.test(c.text)) {
      add({ rule: "SL-08", severity: "amber", clauseIds: [c.id], title: "环境指标超产品边界",
        why: `要求 ${ip.value} 同时满足「高压水冲洗」；IP65 仅防喷水，不等于可承受高压冲洗。`,
        impact: ["clear", "prove"], suggestion: "建议澄清冲洗方式（水压 / 距离 / 频次），或改标 IP66 / IP67 并补第三方测试",
        clarification: { question: "「高压水冲洗」的水压、距离与频次是多少？IP65 采集部件是否必须直接承受冲洗？", why: "IP65 仅防喷水，高压冲洗可能进水失效", impact: "影响 CLEAR 防护测试义务与选型边界", suggested: "Clarify wash pressure / distance / frequency" } });
    }
  }
  return findings;
}

/* ---------- 条款状态 / AI 建议 / 记分卡 ---------- */
export function effectiveStatus(state, clause) {
  const dec = state.bid?.matrix?.[clause.id];
  if (!dec) return "Unresolved";
  if ((dec.status === "Comply" || dec.status === "Partial") && !(clause.evidence && clause.evidence.length)) return "Unresolved";
  return dec.status;
}

export function canSetStatus(clause, status) {
  if (!STATUSES.includes(status)) return { ok: false, reason: "未知状态" };
  if ((status === "Comply" || status === "Partial") && !(clause.evidence && clause.evidence.length)) {
    return { ok: false, reason: "缺证据：不能判为「" + STATUS_CN[status] + "」——只能待定或偏离" };
  }
  return { ok: true };
}

// AI 预填：只给建议 + 依据，必须由人确认（clause.decide）才成为矩阵决定。
export function aiProposals(state) {
  const out = {};
  const clauses = state.tender?.clauses || [];
  for (const c of clauses) {
    if (state.bid?.matrix?.[c.id]) continue;
    let status = "Unresolved", confidence = 0.5, basis = "缺证据，待人工判断";
    if (c.id === "c04") { status = "Unresolved"; confidence = 0.55; basis = "与 §5.1 数值冲突、无测量点；缺证据"; }
    else if (c.id === "c07") { status = "Partial"; confidence = 0.72; basis = "单日 1 TB × 30 天 = 30 TB；容量与回传未确认"; }
    else if (c.id === "c12") { status = "Unresolved"; confidence = 0.5; basis = "与 §3.4 冲突；缺证据"; }
    else {
      // 通用推断：识别率类无样本量 → Partial/Unresolved；其余默认待定
      if (c.metrics.some((m) => m.type === "accuracy_pct")) { status = "Partial"; confidence = 0.6; basis = "有内部初测，缺样本量与口径"; }
    }
    const live = state.bid?.aiSuggestions?.[c.id];
    if (live && STATUSES.includes(live.status)) { status = live.status; confidence = live.confidence; basis = live.basis; }
    out[c.id] = { status, confidence, basis };
  }
  return out;
}

export function bidSummary(state) {
  const clauses = state.tender?.clauses || [];
  const counts = { Comply: 0, Partial: 0, Deviate: 0, "N/A": 0, Unresolved: 0 };
  let hardFail = false;
  const hardFailClauses = [], unresolvedClauses = [], partialClauses = [];
  for (const c of clauses) {
    const st = effectiveStatus(state, c);
    counts[st] = (counts[st] || 0) + 1;
    if (st === "Deviate" && c.modality === "must") { hardFail = true; hardFailClauses.push(c); }
    if (st === "Unresolved") unresolvedClauses.push(c);
    if (st === "Partial") partialClauses.push(c);
  }
  const clar = state.bid?.clarifications || [];
  const openClar = clar.filter((x) => x.status !== "answered").length;
  const verdict = hardFail ? "不建议投" : (counts.Unresolved === 0 && counts.Partial === 0 ? "建议投" : "有条件下投");
  return {
    counts, hardFail, hardFailClauses, unresolvedClauses, partialClauses,
    unresolved: counts.Unresolved, partial: counts.Partial, comply: counts.Comply, deviate: counts.Deviate,
    clarifications: clar.length, openClar,
    verdict, status: hardFail ? "red" : verdict === "建议投" ? "green" : "amber",
  };
}

/* ---------- 澄清问题工具 ---------- */
export function findClarification(state, rule, clauseId) {
  return (state.bid?.clarifications || []).find((x) => x.rule === rule && x.clauseId === clauseId) || null;
}
export function clarificationFromFinding(state, finding) {
  const existing = findClarification(state, finding.rule, finding.clauseIds[0]);
  if (existing) return null;
  const num = (state.bid?.clarifications || []).length + 1;
  const c = finding.clarification || {};
  return {
    id: "C-" + String(num).padStart(2, "0"),
    clauseId: finding.clauseIds[0], rule: finding.rule, status: "open",
    question: c.question || finding.why, why: c.why || finding.why, impact: c.impact || "",
    suggested: c.suggested || finding.suggestion || "",
  };
}
export const CLAR_NEXT = { open: "sent", sent: "answered", answered: "open" };
export const CLAR_CN = { open: "待发出", sent: "已发出", answered: "已回复" };
