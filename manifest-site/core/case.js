// CEVTUO MANIFEST — core (pure ES module, no DOM, no platform API).
// 契约：事件溯源 + 确定性派生 + 可复算哈希；Web 与 macOS 共用这一份逻辑。
// M0：coupling 演示种子；M1：接入 BID 读标（条款矩阵 / 体检 / 澄清 / 记分卡，见 core/bid.js）。

import { referenceTender, bidSummary, canSetStatus, STATUS_CN, CLAR_CN } from "./bid.js";
import {
  MODEL, cycleModel, economicsOf, collectSecOf, travelSecOf, unitsOf,
  validateAcceptanceParams, setFieldOnState, targetMetric, satisfiesTarget, FIELDS, fmtFieldValue,
} from "./prove.js";
import { clearView, WHATIF_LABELS, CLEAR_RULES } from "./clear.js";
import { evidenceCounts } from "./prov.js";
import { sha256Hex, hmacSha256Hex } from "./sha256.js";

export const SCHEMA = "cevtuo.manifest.case/2";
export const LEGACY_SCHEMA_V1 = "cevtuo.manifest.case/1";
export const HASH_ALG = "SHA-256";
export const RULESET = "v2026.12-demo";

const MIN_PER_END_SEC = MODEL.MIN_PER_END_SEC;
const TRAVEL_SEC = MODEL.TRAVEL_SEC;
const SETUP_SEC = MODEL.SETUP_SEC;
const CYCLE_LIMIT_SEC = MODEL.CYCLE_LIMIT_SEC;
const WH_PER_HOUR = MODEL.WH_PER_HOUR;
const AIR_WH_LIMIT = MODEL.AIR_WH_LIMIT;

export function createReferenceCaseState() {
  const tender = referenceTender();
  return {
    meta: {
      caseId: "ref-rail-inspection-01",
      title: "铁路货场车体智能巡检",
      subtitle: "参考案 · 脱敏",
      createdAt: "2026-12-21T09:00:00+08:00",
      ruleset: RULESET,
    },
    product: {
      name: "轮式巡检机器人 R-1",
      category: "wheeled-inspection",
      batteryWh: 1.2,
      unitPriceM: 0.48, // 百万元
      lidar: false,
      cloud: false,
    },
    market: {
      code: "MY",
      name: "马来西亚",
      laborCostYuanMonth: 4200,
      verifiedOn: "2026-12-01",
      source: "示例市场档案",
    },
    site: {
      template: "rail-yard-inspection",
      cars: 29,
      imagesPerEnd: 7,
      videoSec: 2,
      confidenceThreshold: 85,
      gravelInaccessible: true,
      collectSec: 25,        // M2 · A-04 演示参数（单点采集 25s）
      travelSec: 3,          // M2 · A-05 演示参数（相邻点移动定位 3s）
    },
    tender: {
      ref: "参考 RFP（脱敏）",
      clauses: tender.clauses,        // M1：条款级原文（15 条 · 每条带原文锚点与指标）
      unresolved: 3,                   // 兼容 M0 字段；动态值见 bidSummary()
      clarifications: 3,
      deadline: "2027-01-18",
    },
    bid: {
      matrix: tender.matrix,           // M1：已确认的条款判定（缺省项 = 待定 / 待确认 AI 建议）
      clarifications: tender.clarifications,
    },
    baseline: { manualTeam: 6, manualMinPerCar: 4.5, integrationYuan: 120000, units: 1 },
    prove: {
      acceptance: null,      // M2：写入 acceptance.set 后为 { confidence, marginPct }
      assumptions: {
        maintenancePct: 0.08, cloudProvider: "edge-local", reviewRatePct: 5,
        accuracyAssumedPct: 95, reviewMinPerImage: 0.5, periodYears: 5, carsPerDay: 2, docks: 1,
      },
      appliedBacksolves: [],
    },
    clear: {
      whatif: { ceHeld: true, agentSigned: false, crossBorderCloud: false },
    },
    redteam: { notes: [] },
    dossier: { appendices: [] },
  };
}

function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// 稳定序列化（key 排序），保证跨端哈希一致。
export function stableStringify(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(v[k])).join(",") + "}";
}

// SHA-256（64 位十六进制）—— 跨端一致；v1 旧案的 FNV-1a 仅用于迁移校验。
export function hashState(state) {
  return sha256Hex(stableStringify(state));
}
export function legacyHashState(state) {
  const s = stableStringify(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// 纯函数：不可变地应用一个事件。
export function applyEvent(state, ev) {
  const next = structuredClone(state);
  switch (ev.type) {
    case "battery.set": {
      const v = Number(ev.to);
      if (!Number.isFinite(v) || v < 0.4 || v > 6) throw new Error("battery.set 超出范围: " + ev.to);
      next.product.batteryWh = Math.round(v * 100) / 100;
      return next;
    }
    case "cars.set": {
      const v = Math.trunc(Number(ev.to));
      if (!Number.isFinite(v) || v < 1 || v > 120) throw new Error("cars.set 超出范围: " + ev.to);
      next.site.cars = v;
      return next;
    }
    case "lidar.set": {
      next.product.lidar = Boolean(ev.value);
      return next;
    }
    case "clause.decide": {
      const c = (next.tender.clauses || []).find((x) => x.id === ev.clauseId);
      if (!c) throw new Error("clause.decide 未知条款: " + ev.clauseId);
      const chk = canSetStatus(c, ev.status);
      if (!chk.ok) throw new Error(chk.reason);
      next.bid = next.bid || { matrix: {}, clarifications: [] };
      next.bid.matrix = { ...(next.bid.matrix || {}), [ev.clauseId]: { status: ev.status } };
      return next;
    }
    case "clarification.add": {
      next.bid = next.bid || { matrix: {}, clarifications: [] };
      const list = next.bid.clarifications || [];
      if (!list.find((x) => x.id === ev.id)) {
        next.bid.clarifications = [...list, {
          id: ev.id, clauseId: ev.clauseId, rule: ev.rule, status: "open",
          question: ev.question || "", why: ev.why || "", impact: ev.impact || "", suggested: ev.suggested || "",
        }];
      }
      return next;
    }
    case "clarification.set": {
      if (!["open", "sent", "answered"].includes(ev.status)) throw new Error("clarification.set 非法状态: " + ev.status);
      next.bid = next.bid || { matrix: {}, clarifications: [] };
      const list = next.bid.clarifications || [];
      if (!list.find((x) => x.id === ev.id)) throw new Error("clarification.set 未知澄清: " + ev.id);
      next.bid.clarifications = list.map((x) => (x.id === ev.id ? { ...x, status: ev.status } : x));
      return next;
    }
    case "acceptance.set": {
      const a = validateAcceptanceParams(ev.confidence, ev.marginPct);
      next.prove = { ...(next.prove || {}) };
      next.prove.acceptance = a;
      return next;
    }
    case "assumption.set": {
      if (!FIELDS[ev.id]) throw new Error("assumption.set 未知字段: " + ev.id);
      setFieldOnState(next, ev.id, ev.value);
      return next;
    }
    case "redteam.note": {
      if (!ev.note) throw new Error("redteam.note 缺少 note");
      next.redteam = { ...(next.redteam || { notes: [] }) };
      next.redteam.notes = [...(next.redteam.notes || []), structuredClone(ev.note)];
      return next;
    }
    case "dossier.append": {
      if (!ev.title) throw new Error("dossier.append 缺少 title");
      next.dossier = { ...(next.dossier || { appendices: [] }) };
      next.dossier.appendices = [...(next.dossier.appendices || []), { kind: ev.kind || "appendix", title: ev.title, summary: ev.summary || "" }];
      return next;
    }
    case "whatif.set": {
      if (!["ceHeld", "agentSigned", "crossBorderCloud"].includes(ev.id)) throw new Error("whatif.set 未知开关: " + ev.id);
      if (typeof ev.value !== "boolean") throw new Error("whatif.set 需要布尔值");
      next.clear = { ...(next.clear || {}) };
      next.clear.whatif = { ...(next.clear.whatif || {}), [ev.id]: ev.value };
      return next;
    }
    case "backsolve.apply": {
      if (!FIELDS[ev.param]) throw new Error("backsolve.apply 未知杠杆: " + ev.param);
      if (!ev.runId) throw new Error("backsolve.apply 缺少反推 Run #");
      setFieldOnState(next, ev.param, ev.value);
      if (ev.target && ev.compare && Number.isFinite(Number(ev.targetValue))) {
        const metric = targetMetric(next, ev.target);
        const tol = Number.isFinite(Number(ev.tol)) ? Number(ev.tol) : 0.05;
        if (!satisfiesTarget(metric, ev.compare, Number(ev.targetValue), tol)) {
          throw new Error(`反推应用值不满足目标：${ev.target} = ${metric.toFixed(3)}（目标 ${ev.compare} ${ev.targetValue} ± ${tol}）`);
        }
      }
      next.prove = { ...(next.prove || {}) };
      next.prove.appliedBacksolves = [...(next.prove.appliedBacksolves || []), {
        runId: ev.runId, target: ev.target, compare: ev.compare, targetValue: Number(ev.targetValue),
        param: ev.param, value: FIELDS[ev.param].get(next),
      }];
      return next;
    }
    case "evidence.attach": {
      if (!ev.id || !ev.name || !/^[0-9a-f]{64}$/.test(String(ev.sha256 || ""))) throw new Error("evidence.attach 缺少 id / name / sha256");
      const size = Number(ev.size);
      if (!Number.isFinite(size) || size < 0 || size > 2 * 1024 * 1024) throw new Error("evidence.attach 文件过大（上限 2MB）或大小非法");
      const targetType = ["case", "clause", "ledger"].includes(ev.targetType) ? ev.targetType : "case";
      const targetId = String(ev.targetId || "");
      if (targetType === "clause") {
        const c = (next.tender?.clauses || []).find((x) => x.id === targetId);
        if (!c) throw new Error("evidence.attach 未知条款: " + targetId);
        c.evidence = Array.isArray(c.evidence) ? [...c.evidence] : [];
        if (!c.evidence.includes(ev.name)) c.evidence.push(ev.name);
      }
      if (targetType === "ledger") {
        next.evidence = next.evidence || { attachments: [] };
        const ledgerRefs = ev.ledgerIds || (targetId ? [targetId] : []);
        if (!ledgerRefs.length) throw new Error("evidence.attach ledger 目标缺少引用");
      }
      next.evidence = next.evidence || { attachments: [] };
      const list = (next.evidence.attachments || []).filter((a) => a.id !== ev.id);
      list.push({
        id: ev.id, name: String(ev.name).slice(0, 180), size, mime: String(ev.mime || "application/octet-stream"),
        sha256: ev.sha256, targetType, targetId, note: String(ev.note || ""),
        contentBase64: typeof ev.contentBase64 === "string" ? ev.contentBase64 : "",
        attachedAt: ev.attachedAt || "2026-12-22T00:00:00+08:00",
      });
      next.evidence.attachments = list;
      return next;
    }
    case "evidence.remove": {
      if (!ev.id) throw new Error("evidence.remove 缺少 id");
      next.evidence = next.evidence || { attachments: [] };
      const removed = (next.evidence.attachments || []).find((a) => a.id === ev.id);
      if (!removed) throw new Error("evidence.remove 未知附件: " + ev.id);
      next.evidence.attachments = (next.evidence.attachments || []).filter((a) => a.id !== ev.id);
      if (removed.targetType === "clause") {
        const c = (next.tender?.clauses || []).find((x) => x.id === removed.targetId);
        if (c && Array.isArray(c.evidence) && !next.evidence.attachments.some((a) => a.targetType === "clause" && a.targetId === removed.targetId && a.name === removed.name)) {
          c.evidence = c.evidence.filter((x) => x !== removed.name);
        }
      }
      return next;
    }
    case "ai.suggest": {
      if (!ev.cid || !ev.status) throw new Error("ai.suggest 缺少 cid / status");
      if (!["Comply", "Partial", "Deviate", "N/A", "Unresolved"].includes(ev.status)) throw new Error("ai.suggest 未知状态: " + ev.status);
      next.bid = next.bid || { matrix: {}, clarifications: [] };
      next.bid.aiSuggestions = { ...(next.bid.aiSuggestions || {}), [ev.cid]: {
        status: ev.status, confidence: Math.max(0, Math.min(1, Number(ev.confidence) || 0.5)),
        basis: String(ev.basis || "").slice(0, 200), source: ev.source || "model", at: ev.at || "2026-12-22T00:00:00+08:00",
      } };
      return next;
    }
    case "rule.add": {
      const r = ev.rule || {};
      for (const k of ["id", "domain", "label", "source_url", "source_org", "verified_on"]) {
        if (!r[k] || typeof r[k] !== "string") throw new Error("rule.add 缺少字段: " + k);
      if (!/^[A-Z][A-Z0-9_]{1,15}$/.test(r.id)) throw new Error("rule.add 规则 ID 须为大写字母/数字/下划线（2–16 位）");
      }
      if (CLEAR_RULES.some((x) => x.id === r.id)) throw new Error("rule.add 与内置规则 ID 冲突: " + r.id);
      if (!/^https?:\/\/|^local:\/\//.test(r.source_url)) throw new Error("rule.add source_url 须为 http(s) 或 local://");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.verified_on)) throw new Error("rule.add verified_on 须为 YYYY-MM-DD");
      const days = Number(r.days);
      if (!Number.isFinite(days) || days < 0 || days > 365) throw new Error("rule.add days 非法");
      const costIn = r.cost || {};
      const num = (x) => Math.max(0, Number(x) || 0);
      const known = new Set([...CLEAR_RULES.map((x) => x.id), ...((next.clear?.customRules || []).map((x) => x.id))]);
      const deps = Array.isArray(r.deps) ? r.deps.filter((d) => typeof d === "string" && known.has(d) && d !== r.id).slice(0, 8) : [];
      const clean = {
        id: r.id, domain: ["cert", "battery", "customs", "data", "entity", "service"].includes(r.domain) ? r.domain : "service",
        severity: "required", label: r.label.slice(0, 120), when: String(r.when || "自定义义务").slice(0, 200),
        days: Math.round(days), deps,
        cost: { low: num(costIn.low), mid: num(costIn.mid), high: num(costIn.high) },
        evidence: Array.isArray(r.evidence) ? r.evidence.map((x) => String(x).slice(0, 80)).slice(0, 8) : [],
        source_url: r.source_url, source_org: r.source_org.slice(0, 120), verified_on: r.verified_on,
        markets: Array.isArray(r.markets) && r.markets.length ? r.markets : [next.market?.code || "MY"],
      };
      next.clear = next.clear || {};
      next.clear.customRules = [...(next.clear.customRules || []).filter((x) => x.id !== clean.id), clean];
      return next;
    }
    case "rule.remove": {
      if (!ev.id) throw new Error("rule.remove 缺少 id");
      next.clear = next.clear || {};
      const before = next.clear.customRules || [];
      if (!before.some((x) => x.id === ev.id)) throw new Error("rule.remove 未知自定义规则: " + ev.id);
      next.clear.customRules = before.filter((x) => x.id !== ev.id);
      return next;
    }
    default:
      throw new Error("未知事件类型: " + ev.type);
  }
}

// 确定性派生：三关状态、数字与证据计数（M2：节拍/经济性改由 core/prove.js 的确定性模型给出）。
export function derive(s) {
  const cycleSec = cycleModel(s);
  const cycleMin = cycleSec / 60;
  const marginMin = (CYCLE_LIMIT_SEC - cycleSec) / 60;
  const batteryRuntimeH = s.product.batteryWh / WH_PER_HOUR;
  const airRestricted = s.product.batteryWh >= AIR_WH_LIMIT;

  // M3：CLEAR 六域规则引擎（DAG / 关键路径 / 费用区间 / 待核验与冲突）
  const cl = clearView(s);
  const obligations = cl.rows.map((r) => ({
    id: r.id, line: r.domain, label: r.label, days: r.days,
    extra: r.extra, added: r.added, critical: r.critical,
    earliestStart: r.earliestStart, earliestFinish: r.earliestFinish, flag: r.flag,
  }));
  const shipDays = cl.shipDays;
  const bidStatus = bidSummary(s).status;
  const proveStatus = cycleSec <= CYCLE_LIMIT_SEC ? "green" : "red";
  const clearStatus = airRestricted ? "amber" : "green";

  // M4：Evidence Meter 计数 = 出处账本行数（不再使用演示常数值）
  const evidence = evidenceCounts(s);

  const econ = economicsOf(s);
  const capex = econ.capex;
  const monthlySaving = econ.monthlySaving;
  const paybackMonths = econ.paybackMonths;

  return {
    cycleSec,
    cycleMin,
    marginMin,
    cycleLimitSec: CYCLE_LIMIT_SEC,
    batteryRuntimeH,
    airRestricted,
    obligations,
    shipDays,
    bidStatus,
    proveStatus,
    clearStatus,
    evidence,
    capex,
    monthlySaving,
    paybackMonths,
    // M3 CLEAR 摘要
    clearCost: cl.cost,
    clearFlags: { conflict: cl.flags.conflictCount, unverified: cl.flags.unverifiedCount },
    clearCriticalPath: cl.criticalPath,
    clearCriticalPaths: cl.criticalPaths,
    clearRisks: cl.activeRisks.length,
    // M2 经济账本摘要
    units: unitsOf(s),
    collectSec: collectSecOf(s),
    travelSec: travelSecOf(s),
    opexMonthly: econ.opexMonthly,
    tco5y: econ.tco,
    roiPct: econ.roiPct,
    acceptanceCommitted: !!(s.prove && s.prove.acceptance),
  };
}

// 事件日志：追加不可变事件，记录每步状态哈希，支持回放到任意时刻。
export class CaseLog {
  constructor(initialState, ts = "2026-12-21T09:00:00+08:00", initLabel = "载入参考案") {
    if (!initialState) throw new Error("CaseLog 需要初始状态");
    this.initial = deepFreeze(structuredClone(initialState));
    this.events = [{ seq: 0, type: "case.init", ts, label: initLabel, state: structuredClone(this.initial) }];
    this.hashes = [hashState(this.initial)];
    this._cache = [this.initial];
  }

  get head() {
    return this.events.length - 1;
  }

  stateAt(i) {
    if (i < 0 || i > this.head) throw new Error("事件索引越界: " + i);
    if (this._cache[i]) return this._cache[i];
    // 从最近的已缓存状态折叠到 i
    let k = i;
    while (!this._cache[k]) k--;
    let st = this._cache[k];
    for (let j = k + 1; j <= i; j++) {
      st = deepFreeze(applyEvent(st, this.events[j]));
      this._cache[j] = st;
    }
    return st;
  }

  get state() {
    return this.stateAt(this.head);
  }

  append(ev, ts = null) {
    const from = this.state;
    const to = applyEvent(from, ev);
    const seq = this.events.length;
    const fallbackTs = new Date((Date.UTC(2026, 11, 21, 9, seq * 4, 0))).toISOString();
    const full = {
      seq,
      ts: ts || fallbackTs,
      ...ev,
      label: labelFor(ev),
    };
    this.events.push(full);
    this.hashes.push(hashState(to));
    this._cache[seq] = deepFreeze(to);
    return full;
  }

  // M4：以任意历史时刻为起点派生新分支；原 log 与事件不可变。
  forkAt(seq) {
    if (seq < 0 || seq > this.head) throw new Error("事件索引越界: " + seq);
    const st = this.stateAt(seq);
    const fork = new CaseLog(st, this.events[seq].ts);
    fork.events[0].label = `派生自 #${seq} ${this.events[seq].label || this.events[seq].type}`;
    return fork;
  }

  verifyReplay() {
    for (let i = 0; i <= this.head; i++) {
      const st = this.stateAt(i);
      if (hashState(st) !== this.hashes[i]) return { ok: false, at: i };
    }
    return { ok: true, at: -1 };
  }

  toManifest() {
    return {
      schema: SCHEMA,
      ruleset: RULESET,
      hashAlg: HASH_ALG,
      caseId: this.initial.meta.caseId,
      exportedAt: "2026-12-21T17:40:00+08:00",
      events: structuredClone(this.events),
      hashes: this.hashes.slice(),
      state: structuredClone(this.state),
    };
  }

  static fromManifest(obj) {
    if (!obj || (obj.schema !== SCHEMA && obj.schema !== LEGACY_SCHEMA_V1)) throw new Error("不支持的 .manifest schema");
    if (!Array.isArray(obj.events) || obj.events[0]?.type !== "case.init") throw new Error("缺少 case.init");
    const legacy = obj.schema === LEGACY_SCHEMA_V1;
    // 从事件本身重建初始状态（以事件为真相源）
    const initState = obj.events[0].state;
    if (!initState) throw new Error("case.init 缺少 state");
    const log = new CaseLog(initState, obj.events[0].ts, obj.events[0].label || "载入案卷");
    log.events = [];
    log.hashes = [];
    log._cache = [];
    log.events.push(structuredClone(obj.events[0]));
    log.hashes.push(hashState(initState));
    log._cache.push(log.initial);
    const legacyHashes = [legacyHashState(initState)];
    for (let i = 1; i < obj.events.length; i++) {
      const ev = obj.events[i];
      const next = applyEvent(log.state, ev);
      log.events.push(structuredClone(ev));
      log.hashes.push(hashState(next));
      log._cache.push(deepFreeze(next));
      legacyHashes.push(legacyHashState(next));
    }
    // 校验：每个哈希必须与文件记录一致（防篡改 / 损坏）；v1 旧案按旧 FNV 校验后升级为 SHA-256
    for (let i = 0; i < obj.events.length; i++) {
      const expected = legacy ? legacyHashes[i] : log.hashes[i];
      if (expected !== obj.hashes?.[i]) throw new Error("哈希校验失败 @事件 " + i);
    }
    return log;
  }
}

// 可选 HMAC-SHA-256 完整性签名（对称密钥仅存本机；不替代非对称签名）。
export function signManifest(manifest, key) {
  if (!key) throw new Error("签名需要本机签名密钥");
  const m = structuredClone(manifest);
  m.integrity = { alg: "SHA-256", hashAlg: HASH_ALG, stateHash: hashState(m.state), signedAt: m.exportedAt || "2026-12-22T00:00:00+08:00" };
  const body = stableStringify({ schema: m.schema, ruleset: m.ruleset, caseId: m.caseId, exportedAt: m.exportedAt, events: m.events, hashes: m.hashes, state: m.state, integrity: m.integrity });
  m.integrity.hmac = hmacSha256Hex(key, body);
  return m;
}
export function verifyManifestSignature(manifest, key) {
  if (!manifest?.integrity?.hmac) return { ok: false, reason: "未签名" };
  if (!key) return { ok: false, reason: "缺少签名密钥" };
  const { hmac, ...rest } = manifest.integrity;
  const body = stableStringify({ schema: manifest.schema, ruleset: manifest.ruleset, caseId: manifest.caseId, exportedAt: manifest.exportedAt, events: manifest.events, hashes: manifest.hashes, state: manifest.state, integrity: rest });
  const expect = hmacSha256Hex(key, body);
  return expect === hmac ? { ok: true } : { ok: false, reason: "签名不匹配" };
}

function labelFor(ev) {
  switch (ev.type) {
    case "battery.set":
      return `电池 ${ev.from ?? "?"} → ${ev.to} kWh`;
    case "cars.set":
      return `编组 ${ev.from ?? "?"} → ${ev.to} 节`;
    case "lidar.set":
      return ev.value ? "加装 LiDAR" : "移除 LiDAR";
    case "clause.decide":
      return `条款 ${ev.section || ev.clauseId} → ${STATUS_CN[ev.status] || ev.status}`;
    case "clarification.add":
      return `新增澄清 ${ev.id} · ${ev.rule || ""}`.trim();
    case "clarification.set":
      return `澄清 ${ev.id} → ${CLAR_CN[ev.status] || ev.status}`;
    case "acceptance.set":
      return `验收协议 · 置信 ${Math.round(ev.confidence * 100)}% / 误差 ±${+(ev.marginPct * 100).toFixed(1)}%`;
    case "assumption.set": {
      const f = FIELDS[ev.id];
      if (!f) return `假设 ${ev.id}`;
      const fv = (v) => (f.fmt ? f.fmt(v) : String(v));
      return `假设 ${f.code} ${f.label} ${ev.from !== undefined ? fv(ev.from) : "?"} → ${fv(ev.value)}`;
    }
    case "whatif.set":
      return `What-if ${WHATIF_LABELS[ev.id] || ev.id} → ${ev.value ? "开" : "关"}`;
    case "redteam.note":
      return `风险纪要 · 红队风暴 ${ev.note?.runId || ""} · 崩坏 ${(ev.note?.collapsed || []).map((c) => c.gate.toUpperCase()).join("/") || "无"}`;
    case "dossier.append":
      return `压入案卷附录 · ${ev.title || ""}`;
    case "evidence.attach":
      return `证据附件 · ${ev.name || ev.id}${ev.targetType === "clause" ? " → " + ev.targetId : ""}`;
    case "evidence.remove":
      return `移除证据附件 · ${ev.id}`;
    case "ai.suggest":
      return `AI 建议 ${ev.cid} → ${ev.status}`;
    case "rule.add":
      return `新增自定义规则 ${ev.rule?.id || ""} · ${ev.rule?.label || ""}`;
    case "rule.remove":
      return `移除自定义规则 ${ev.id}`;
    case "backsolve.apply": {
      const f = FIELDS[ev.param];
      const T = { payback: "回本周期", cycle: "整列节拍", shipDays: "最早发运日" }[ev.target] || ev.target;
      return `反推应用 ${ev.runId} · ${T} ${ev.compare} ${ev.targetValue} → ${f ? f.label : ev.param} ${f && f.fmt ? f.fmt(ev.value) : ev.value}`;
    }
    default:
      return ev.type;
  }
}

// 便捷：用前值补全事件并追加。
export function mutate(log, type, patch, ts = null) {
  const s = log.state;
  let ev;
  if (type === "battery.set") ev = { type, from: s.product.batteryWh, to: patch.to };
  else if (type === "cars.set") ev = { type, from: s.site.cars, to: patch.to };
  else if (type === "lidar.set") ev = { type, from: s.product.lidar, value: Boolean(patch.value) };
  else throw new Error("未知事件类型");
  return log.append(ev, ts);
}
