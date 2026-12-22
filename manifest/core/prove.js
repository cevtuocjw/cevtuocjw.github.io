// core/prove.js — M2 PROVE 推演引擎（纯函数、确定性、无 DOM）
// 覆盖：DES 离散事件回放（确定性事件日志 + 守恒）· Acceptance Forge 验收协议（正态 / Wilson 样本量、
//       通过判定、复测规则、抽检矩阵、非识别指标测试步骤）· 经济账本与假设账本（CAPEX/OPEX/TCO、
//       云边端服务映射、龙卷风图）· Backsolve 反推（步进二分 + 敏感度选杠杆 + 可行域包络）·
//       X-Ray 耦合图可达集。全部演示参数在注释与界面显式标注；正式规则库须带来源与核验日期。

import { extractMetrics } from "./bid.js";
import { clearView } from "./clear.js";

export const MODEL = {
  SETUP_SEC: 60,          // 每列起始准备（演示参数）
  MIN_PER_END_SEC: 25,    // 每个采集点：7 张关键图 + ≥2s 视频（演示参数）
  TRAVEL_SEC: 3,          // 相邻采集点移动与定位（演示参数）
  CYCLE_LIMIT_SEC: 1800,  // 整列 ≤30 min（参考 RFP 脱敏指标）
  WH_PER_HOUR: 0.15,      // 电量消耗（演示参数：1.2 kWh ≈ 8 h）
  AIR_WH_LIMIT: 2.0,      // 演示规则：≥2.0 kWh 触发空运限制与 UN38.3 / MSDS 补件
  BATTERY_RESERVE_PCT: 0.20, // 电量保留值（守恒断言：最低电量不得低于 20%）
  DOCK_OCCUPIED_SEC: 3.2, // 单充电桩占用/换电节拍（演示参数；2 台 1 桩时产生阻塞等待）
  IMAGE_MB: 4,            // 单张关键图体积（演示参数）
  VIDEO_MBPS: 8,          // 视频码率 MB/s（演示参数）
};

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round2 = (v) => Math.round(v * 100) / 100;
const roundStep = (v, step) => Math.round(v / step) * step;

function stableStr(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(stableStr).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStr(v[k])).join(",") + "}";
}
function hashStr(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
export function shortHash(v) {
  return hashStr(typeof v === "string" ? v : stableStr(v));
}

export function collectSecOf(s) { return num(s.site?.collectSec, MODEL.MIN_PER_END_SEC); }
export function travelSecOf(s) { return num(s.site?.travelSec, MODEL.TRAVEL_SEC); }
export function unitsOf(s) { return Math.trunc(num(s.baseline?.units, 1)); }
export function integrationOf(s) { return num(s.baseline?.integrationYuan, 120000); }
export function proveAssumptions(s) {
  const a = s.prove?.assumptions || {};
  return {
    maintenancePct: num(a.maintenancePct, 0.08),
    cloudProvider: CLOUD_MAPPINGS[a.cloudProvider] ? a.cloudProvider : "edge-local",
    reviewRatePct: num(a.reviewRatePct, 5),
    accuracyAssumedPct: num(a.accuracyAssumedPct, 95),
    reviewMinPerImage: num(a.reviewMinPerImage, 0.5),
    periodYears: num(a.periodYears, 5),
    carsPerDay: num(a.carsPerDay, 2),
    docks: Math.max(1, Math.trunc(num(a.docks, 1))),
  };
}
export function docksOf(s) { return proveAssumptions(s).docks; }
function checkUnits(units) {
  if (!Number.isInteger(units) || units < 1) throw new Error("机器人台数必须 ≥ 1");
}

// M3：最早发运日改由 CLEAR 依赖 DAG 关键路径计算（保留导出名供 M2 断言与 Backsolve 使用）。
export function shipDaysOf(s) {
  return clearView(s).shipDays;
}

/* ================= 1. DES 离散事件内核 ================= */
function partitionCars(cars, units) {
  const n = Math.min(units, cars);
  const base = Math.floor(cars / n), rem = cars % n;
  const out = [];
  let start = 1;
  for (let r = 0; r < n; r++) {
    const count = base + (r < rem ? 1 : 0);
    out.push({ robot: r + 1, startCar: start, count });
    start += count;
  }
  return out;
}
function waitSecFor(robotIdx, docks) {
  if (robotIdx < docks) return 0;
  return (robotIdx - docks + 1) * MODEL.DOCK_OCCUPIED_SEC;
}

// 闭式节拍模型（与 simulateRun 的 cycleSec 必须一致；verify-m2 断言）
export function cycleModel(s) {
  const cars = Math.trunc(num(s.site?.cars, 0));
  if (!Number.isInteger(cars) || cars < 1) throw new Error("cars 必须 ≥ 1");
  const c = collectSecOf(s), t = travelSecOf(s);
  if (!(c > 0)) throw new Error("单点采集耗时必须 > 0");
  if (!(t >= 0)) throw new Error("移动定位耗时不能为负");
  const units = unitsOf(s), docks = docksOf(s);
  checkUnits(units);
  let cycle = 0;
  for (const b of partitionCars(cars, units)) {
    const w = waitSecFor(b.robot - 1, docks);
    cycle = Math.max(cycle, w + MODEL.SETUP_SEC + b.count * 2 * (t + c));
  }
  return cycle;
}

function fmtClock1(sec) {
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return String(m).padStart(2, "0") + ":" + s.toFixed(1).padStart(4, "0");
}
export function fmtClock(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

// 确定性离散事件模拟：同输入同事件日志同 runId；不可变（不改 state）。
export function simulateRun(s) {
  const cars = Math.trunc(num(s.site?.cars, 0));
  if (!Number.isInteger(cars) || cars < 1) throw new Error("cars 必须 ≥ 1");
  if (cars > 120) throw new Error("cars 超出上限 120");
  const collectSec = collectSecOf(s), travelSec = travelSecOf(s);
  if (!(collectSec > 0)) throw new Error("单点采集耗时必须 > 0");
  if (!(travelSec >= 0)) throw new Error("移动定位耗时不能为负");
  const units = unitsOf(s), docks = docksOf(s);
  checkUnits(units);
  const A = proveAssumptions(s);
  if (!(A.reviewRatePct >= 0)) throw new Error("复核率不能为负");
  const images = Math.trunc(num(s.site?.imagesPerEnd, 7));
  const videoSec = num(s.site?.videoSec, 2);
  const blocks = partitionCars(cars, units);
  const totalPoints = cars * 2;
  const reviewCount = Math.max(0, Math.min(totalPoints, Math.round(totalPoints * A.reviewRatePct / 100)));
  const reviewSet = new Set();
  for (let k = 0; k < reviewCount; k++) {
    reviewSet.add(Math.min(totalPoints - 1, Math.floor((k + 0.5) * totalPoints / reviewCount)));
  }

  const events = [];
  const robots = [];
  for (const b of blocks) {
    const w = waitSecFor(b.robot - 1, docks);
    if (w > 0) {
      events.push({ kind: "wait", robot: b.robot, car: 0, end: "", t0: 0, t1: w,
        label: `R${b.robot} 等待 ${fmtClock1(w)} — 充电位被占用`, reason: "充电位被占用 / 原因：单充电桩" });
    }
    let t = w;
    events.push({ kind: "setup", robot: b.robot, car: 0, end: "", t0: t, t1: t + MODEL.SETUP_SEC, label: `R${b.robot} 列前准备 / 定位` });
    t += MODEL.SETUP_SEC;
    for (let k = 0; k < b.count; k++) {
      const car = b.startCar + k;
      for (const end of ["A", "B"]) {
        events.push({ kind: "travel", robot: b.robot, car, end, t0: t, t1: t + travelSec, label: `R${b.robot} 移动至第 ${car} 节 ${end} 端` });
        t += travelSec;
        const pIdx = (car - 1) * 2 + (end === "B" ? 1 : 0);
        const review = reviewSet.has(pIdx);
        events.push({ kind: "collect", robot: b.robot, car, end, t0: t, t1: t + collectSec, review,
          label: `R${b.robot} 采集第 ${car} 节 ${end} 端 · ${images} 图 + ≥${videoSec}s 视频` });
        t += collectSec;
        if (review) {
          events.push({ kind: "review", robot: b.robot, car, end, t0: t, t1: t, label: `第 ${car} 节 ${end} 端 低置信度 → 人工复核队列` });
        }
      }
    }
    robots.push({ robot: b.robot, startCar: b.startCar, endCar: b.startCar + b.count - 1, waitSec: w, startT: w, endT: t });
  }
  // 稳定排序：按开始时刻 → 机器人 → 原始插入顺序
  events.sort((a, b) => a.t0 - b.t0 || a.robot - b.robot || 0);
  const cycleSec = Math.max(...robots.map((r) => r.endT));
  const limitSec = MODEL.CYCLE_LIMIT_SEC;
  const marginSec = limitSec - cycleSec;
  const byKind = { setup: 0, travel: 0, collect: 0, review: 0, wait: 0 };
  for (const e of events) byKind[e.kind]++;
  const batteryWh = num(s.product?.batteryWh, 1.2);
  const energyUsedKwh = cycleSec / 3600 * MODEL.WH_PER_HOUR;
  const minBatteryWh = round2(batteryWh - energyUsedKwh);
  const reserveWh = round2(batteryWh * MODEL.BATTERY_RESERVE_PCT);
  const perPointMb = images * MODEL.IMAGE_MB + videoSec * MODEL.VIDEO_MBPS;
  const dataMbPerColumn = totalPoints * perPointMb;
  const dailyDataGb = dataMbPerColumn * A.carsPerDay / 1024;
  const peakUplinkMbps = collectSec > 0 ? perPointMb * 8 / collectSec : 0;
  const waits = events.filter((e) => e.kind === "wait" && e.t1 - e.t0 > 2);
  const firstWait = waits[0] || null;
  const inputKey = { cars, collectSec, travelSec, units, docks, images, videoSec, reviewRatePct: A.reviewRatePct, batteryWh };
  const inputHash = hashStr(stableStr(inputKey));
  return {
    cars, collectSec, travelSec, units, docks, images, videoSec, reviewRatePct: A.reviewRatePct,
    events, robots,
    cycleSec, cycleMin: cycleSec / 60, limitSec, marginSec, marginMin: marginSec / 60,
    status: cycleSec <= limitSec ? "green" : "red",
    collectedPoints: totalPoints, reviewCount: reviewSet.size,
    reviewIndices: [...reviewSet].sort((a, b) => a - b),
    byKind,
    batteryWh, energyUsedKwh, minBatteryWh, reserveWh,
    perPointMb, dataMbPerColumn, dailyDataGb, peakUplinkMbps,
    waits, firstWait,
    inputHash,
    runId: "RUN #" + inputHash.slice(0, 4).toUpperCase(),
  };
}

/* ================= 2. 假设账本 / 输入字段注册表 ================= */
// 每个字段同时是：活舱单/PROVE 输入、假设账本行（标黄）、Backsolve 杠杆候选、X-Ray 节点。
function ensureAssump(s) {
  if (!s.prove) s.prove = {};
  if (!s.prove.assumptions) s.prove.assumptions = {};
  return s.prove.assumptions;
}
export const FIELDS = {
  laborCostYuanMonth: {
    code: "A-01", label: "当地人工成本", unit: "¥/月", min: 2500, max: 9000, step: 50,
    get: (s) => s.market.laborCostYuanMonth,
    set: (s, v) => { s.market.laborCostYuanMonth = Math.round(v); },
    fmt: (v) => `¥${Math.round(v).toLocaleString("en-US")}/月`, note: "示例市场档案 · 待核验",
  },
  manualTeam: {
    code: "A-02", label: "可替代人工数", unit: "人", min: 2, max: 10, step: 1,
    get: (s) => s.baseline.manualTeam,
    set: (s, v) => { s.baseline.manualTeam = Math.round(v); },
    fmt: (v) => `${Math.round(v)} 人`, note: "基线：人工巡检班组",
  },
  reviewRatePct: {
    code: "A-03", label: "人工复核率", unit: "%", min: 0, max: 20, step: 1,
    get: (s) => proveAssumptions(s).reviewRatePct,
    set: (s, v) => { ensureAssump(s).reviewRatePct = v; },
    fmt: (v) => `${v}%`, note: "置信度 <85% 自动触发人工复核",
  },
  collectSec: {
    code: "A-04", label: "单点采集耗时", unit: "s", min: 15, max: 60, step: 1,
    get: (s) => collectSecOf(s),
    set: (s, v) => { s.site.collectSec = v; },
    fmt: (v) => `${v} s`, note: "演示参数：每点 7 图 + ≥2s 视频",
  },
  travelSec: {
    code: "A-05", label: "相邻点移动定位", unit: "s", min: 2, max: 10, step: 1,
    get: (s) => travelSecOf(s),
    set: (s, v) => { s.site.travelSec = v; },
    fmt: (v) => `${v} s`, note: "演示参数",
  },
  unitPriceM: {
    code: "A-06", label: "设备单价", unit: "百万元", min: 0.30, max: 1.20, step: 0.01,
    get: (s) => s.product.unitPriceM,
    set: (s, v) => { s.product.unitPriceM = round2(v); },
    fmt: (v) => `¥${Math.round(v * 100)}万`, note: "CAPEX 主项",
  },
  accuracyAssumedPct: {
    code: "A-07", label: "识别率假设", unit: "%", min: 85, max: 100, step: 0.5,
    get: (s) => proveAssumptions(s).accuracyAssumedPct,
    set: (s, v) => { ensureAssump(s).accuracyAssumedPct = v; },
    fmt: (v) => `≥${v}%`, note: "内部初测 · 未审计；不进入任何自动判定（影响 0 项）",
  },
  integrationYuan: {
    code: "A-08", label: "集成部署与培训", unit: "¥", min: 40000, max: 400000, step: 5000,
    get: (s) => integrationOf(s),
    set: (s, v) => { s.baseline.integrationYuan = Math.round(v); },
    fmt: (v) => `¥${(v / 10000).toFixed(1)}万`, note: "CAPEX 次项",
  },
  cloudProvider: {
    code: "A-09", label: "云边端映射", unit: "", enum: true, options: ["edge-local", "alibaba-intl", "tencent-intl"],
    get: (s) => proveAssumptions(s).cloudProvider,
    set: (s, v) => { if (!CLOUD_MAPPINGS[v]) throw new Error("未知云厂商映射: " + v); ensureAssump(s).cloudProvider = v; },
    fmt: (v) => CLOUD_MAPPINGS[v].name, note: "服务映射口径 · 演示月费",
  },
  maintenancePct: {
    code: "A-10", label: "年维保比例", unit: "%", min: 0, max: 0.25, step: 0.01, uiScale: 100,
    get: (s) => proveAssumptions(s).maintenancePct,
    set: (s, v) => { ensureAssump(s).maintenancePct = round2(v); },
    fmt: (v) => `${Math.round(v * 100)}%/年`, note: "按硬件 CAPEX 计",
  },
  carsPerDay: {
    code: "A-11", label: "日均检查列数", unit: "列/日", min: 1, max: 8, step: 1,
    get: (s) => proveAssumptions(s).carsPerDay,
    set: (s, v) => { ensureAssump(s).carsPerDay = Math.round(v); },
    fmt: (v) => `${Math.round(v)} 列/日`, note: "决定单日数据量与复核成本",
  },
  units: {
    code: "A-12", label: "机器人台数", unit: "台", min: 1, max: 4, step: 1,
    get: (s) => unitsOf(s),
    set: (s, v) => { s.baseline.units = Math.round(v); },
    fmt: (v) => `${Math.round(v)} 台`, note: "多台分段并行；台数 > 充电位数时出现等待",
  },
  docks: {
    code: "A-13", label: "充电位数", unit: "个", min: 1, max: 4, step: 1,
    get: (s) => docksOf(s),
    set: (s, v) => { ensureAssump(s).docks = Math.round(v); },
    fmt: (v) => `${Math.round(v)} 个`, note: "单充电桩 → 多台排队阻塞",
  },
  // 活舱单上的既有输入（不是假设账本行，但共用字段注册表以便 Backsolve / X-Ray）
  cars: {
    code: "SITE", label: "编组", unit: "节", min: 12, max: 48, step: 1, ledger: false,
    get: (s) => s.site.cars,
    set: (s, v) => { s.site.cars = Math.round(v); },
    fmt: (v) => `${Math.round(v)} 节`, note: "参考 RFP §3.5 / 现场",
  },
  batteryWh: {
    code: "PROD", label: "电池容量", unit: "kWh", min: 0.8, max: 2.4, step: 0.1, ledger: false,
    get: (s) => s.product.batteryWh,
    set: (s, v) => { s.product.batteryWh = round2(v); },
    fmt: (v) => `${Number(v).toFixed(1)} kWh`, note: "≥2.0 kWh 触发空运限制",
  },
};

export function normalizeFieldValue(id, raw) {
  const f = FIELDS[id];
  if (!f) throw new Error("未知字段: " + id);
  if (f.enum) {
    if (!f.options.includes(raw)) throw new Error("非法枚举值: " + raw);
    return raw;
  }
  const v = Number(raw);
  if (!Number.isFinite(v)) throw new Error("非法数值: " + raw);
  const q = f.step ? roundStep(v, f.step) : v;
  if (q < f.min - 1e-9 || q > f.max + 1e-9) throw new Error(`${f.label} 超出范围 [${f.min}, ${f.max}]: ${raw}`);
  return f.step >= 1 ? Math.round(q) : round2(q);
}
export function getFieldValue(state, id) {
  const f = FIELDS[id];
  if (!f) throw new Error("未知字段: " + id);
  return f.get(state);
}
// 在已克隆的 state 上写入字段（applyEvent / 预览共用）。
export function setFieldOnState(state, id, raw) {
  const f = FIELDS[id];
  if (!f) throw new Error("未知字段: " + id);
  const v = normalizeFieldValue(id, raw);
  f.set(state, v);
  return v;
}
export function fieldEventFor(state, id, raw) {
  const f = FIELDS[id];
  if (!f) throw new Error("未知字段: " + id);
  const v = normalizeFieldValue(id, raw);
  const from = f.get(state);
  if (v === from) return null;
  if (id === "cars") return { type: "cars.set", from, to: v };
  if (id === "batteryWh") return { type: "battery.set", from, to: v };
  return { type: "assumption.set", id, value: v, from, to: v };
}
export function fmtFieldValue(id, value) {
  const f = FIELDS[id];
  if (!f) return String(value);
  return f.fmt ? f.fmt(value) : String(value);
}

// 假设账本：全部标黄（假设）可改，带编号 / 来源状态 / 编辑范围。
export function assumptionLedger(state) {
  return Object.entries(FIELDS).filter(([, f]) => f.ledger !== false).map(([id, f]) => ({
    id, code: f.code, label: f.label, unit: f.unit, value: f.get(state), display: f.fmt ? f.fmt(f.get(state)) : String(f.get(state)),
    min: f.min, max: f.max, step: f.step, enum: !!f.enum, options: f.options || null,
    uiScale: f.uiScale || 1,
    status: "assume", statusCn: "假设", note: f.note || "示例假设 · 待核验",
  }));
}

/* ================= 3. 云边端成本映射（演示口径，待核验） ================= */
export const CLOUD_MAPPINGS = {
  "edge-local": {
    id: "edge-local", name: "本地边缘（现场机房）",
    services: [
      { role: "边缘推理节点", service: "工控机 / 边缘服务器", monthlyYuan: 0, note: "计入 CAPEX" },
      { role: "对象存储 ≥30 TB", service: "本地 NAS / 存储服务器", monthlyYuan: 0, note: "计入 CAPEX" },
      { role: "管理平台", service: "本地服务器", monthlyYuan: 0, note: "计入 CAPEX" },
    ],
    residency: "数据驻留：全部留在现场，本地留存 ≥30 天",
    note: "本地边缘口径：不产生月租，算力与存储计入 CAPEX（演示口径）",
  },
  "alibaba-intl": {
    id: "alibaba-intl", name: "阿里云国际版 Alibaba Cloud International",
    services: [
      { role: "边缘推理节点", service: "ECS 国际站（按量）", monthlyYuan: 980, note: "演示月费" },
      { role: "对象存储 ≥30 TB", service: "OSS 国际站 · 标准存储", monthlyYuan: 1450, note: "演示月费" },
      { role: "设备接入", service: "IoT 平台 / 消息队列", monthlyYuan: 320, note: "演示月费" },
      { role: "公网回传", service: "EIP / 流量包", monthlyYuan: 260, note: "演示月费" },
    ],
    residency: "数据驻留：需选择目的国/区域 Region 并确认跨境合规",
    note: "服务映射口径 · 演示月费（未附官网价目与核验日期，正式规则库替换）",
  },
  "tencent-intl": {
    id: "tencent-intl", name: "腾讯云国际版 Tencent Cloud International",
    services: [
      { role: "边缘推理节点", service: "CVM 国际站（按量）", monthlyYuan: 920, note: "演示月费" },
      { role: "对象存储 ≥30 TB", service: "COS 国际站 · 标准存储", monthlyYuan: 1380, note: "演示月费" },
      { role: "设备接入", service: "IoT Hub / CKafka", monthlyYuan: 300, note: "演示月费" },
      { role: "公网回传", service: "EIP / 流量包", monthlyYuan: 240, note: "演示月费" },
    ],
    residency: "数据驻留：需选择目的国/区域并确认跨境合规",
    note: "服务映射口径 · 演示月费（未附官网价目与核验日期，正式规则库替换）",
  },
};
export function cloudMonthlyOf(provider) {
  const m = CLOUD_MAPPINGS[provider];
  if (!m) return 0;
  return m.services.reduce((a, x) => a + x.monthlyYuan, 0);
}

/* ================= 4. 经济账本 ================= */
// 口径说明：回本周期 = CAPEX ÷ 月度人工节省（毛口径，沿用 M0 演示锚点 23.8 月）；
// OPEX（云边端 + 维保 + 人工复核）计入 TCO 与净值。全部为演示参数。
export function economicsOf(s) {
  const A = proveAssumptions(s);
  const units = unitsOf(s);
  const priceM = num(s.product?.unitPriceM, 0.48);
  const hardwareCapex = priceM * 1e6 * units;
  const integration = integrationOf(s);
  const capex = hardwareCapex + integration;
  const manualTeam = num(s.baseline?.manualTeam, 6);
  const labor = num(s.market?.laborCostYuanMonth, 4200);
  const monthlySaving = manualTeam * labor;
  const paybackMonths = monthlySaving > 0 ? capex / monthlySaving : Infinity;
  const provider = A.cloudProvider;
  const cloudMonthly = cloudMonthlyOf(provider);
  const maintenanceMonthly = hardwareCapex * A.maintenancePct / 12;
  const cars = Math.trunc(num(s.site?.cars, 29));
  const images = Math.trunc(num(s.site?.imagesPerEnd, 7));
  const dailyImages = A.carsPerDay * cars * 2 * images;
  const reviewImagesPerDay = dailyImages * A.reviewRatePct / 100;
  const reviewHoursPerMonth = reviewImagesPerDay * A.reviewMinPerImage / 60 * 30;
  const hourlyLabor = labor / 176; // 月工时 176h（演示口径）
  const reviewMonthly = reviewHoursPerMonth * hourlyLabor;
  const opexMonthly = cloudMonthly + maintenanceMonthly + reviewMonthly;
  const opexAnnual = opexMonthly * 12;
  const years = A.periodYears;
  const totalSaving = monthlySaving * 12 * years;
  const totalOpex = opexAnnual * years;
  const tco = capex + totalOpex - totalSaving; // 负值 = 净收益
  const totalCost = capex + totalOpex;
  const roiPct = totalCost > 0 ? (-tco) / totalCost * 100 : 0;
  const netMonthlyBenefit = monthlySaving - opexMonthly;
  return {
    units, priceM,
    hardwareCapex, integration, capex,
    monthlySaving, paybackMonths,
    provider, cloudMonthly, maintenanceMonthly, reviewMonthly, opexMonthly, opexAnnual,
    dailyImages, reviewImagesPerDay, reviewHoursPerMonth,
    periodYears: years, totalSaving, totalOpex, tco, roiPct, netMonthlyBenefit,
    capexLines: [
      { label: "设备硬件", value: hardwareCapex, note: `${fmtFieldValue("unitPriceM", priceM)} × ${units} 台` },
      { label: "集成部署与培训", value: integration, note: "A-08 假设" },
    ],
    opexLines: [
      { label: `云边端 · ${CLOUD_MAPPINGS[provider].name}`, value: cloudMonthly, note: "A-09 映射" },
      { label: "年维保摊销", value: maintenanceMonthly, note: `硬件 × ${Math.round(A.maintenancePct * 100)}% / 12` },
      { label: "人工复核", value: reviewMonthly, note: `A-03 ${A.reviewRatePct}%` },
    ],
  };
}

// 龙卷风图：把每个杠杆推到 [min, max]，看目标值的摆动幅度，按 span 降序。
export const TORNADO_LEVERS = {
  payback: ["manualTeam", "unitPriceM", "laborCostYuanMonth", "integrationYuan"],
  tco: ["manualTeam", "unitPriceM", "laborCostYuanMonth", "cloudProvider", "maintenancePct", "reviewRatePct", "units"],
  cycle: ["collectSec", "cars", "travelSec", "units"],
};
export function tornado(state, metric = "payback") {
  const ids = TORNADO_LEVERS[metric] || TORNADO_LEVERS.payback;
  const getVal = (st) => {
    if (metric === "payback") return economicsOf(st).paybackMonths;
    if (metric === "tco") return economicsOf(st).tco;
    if (metric === "cycle") return cycleModel(st) / 60;
    throw new Error("未知龙卷风指标: " + metric);
  };
  const base = getVal(state);
  const rows = ids.map((id) => {
    const f = FIELDS[id];
    let loVal = f.min, hiVal = f.max;
    if (f.enum) {
      const sorted = f.options.slice().sort((a, b) => cloudMonthlyOf(a) - cloudMonthlyOf(b));
      loVal = sorted[0]; hiVal = sorted[sorted.length - 1];
    }
    const sLo = structuredClone(state); setFieldOnState(sLo, id, loVal);
    const sHi = structuredClone(state); setFieldOnState(sHi, id, hiVal);
    const lowResult = getVal(sLo), highResult = getVal(sHi);
    return {
      id, code: f.code, label: f.label, min: loVal, max: hiVal,
      minDisplay: f.fmt ? f.fmt(loVal) : String(loVal), maxDisplay: f.fmt ? f.fmt(hiVal) : String(hiVal),
      lowResult, highResult, span: Math.abs(highResult - lowResult),
    };
  });
  rows.sort((a, b) => b.span - a.span || a.id.localeCompare(b.id));
  return { metric, base, rows };
}

/* ================= 5. Acceptance Forge 验收协议 ================= */
const Z_TABLE = null; // z 由 Acklam 逆正态近似计算，避免硬编码
export function zForConfidence(conf) {
  const c = Number(conf);
  if (!(c > 0.5 && c < 1)) throw new Error("置信水平必须在 (0.5, 1) 内: " + conf);
  const p = (1 + c) / 2; // 双侧置信区间 → 上分位点
  // Acklam's inverse normal CDF approximation
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c2 = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const plow = 0.02425, phigh = 1 - plow;
  let q, r;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c2[0] * q + c2[1]) * q + c2[2]) * q + c2[3]) * q + c2[4]) * q + c2[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= phigh) {
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c2[0] * q + c2[1]) * q + c2[2]) * q + c2[3]) * q + c2[4]) * q + c2[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

export function wilsonHalfWidth(p, n, z) {
  if (!(n > 0)) return 1;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  return (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / denom;
}
export function wilsonLowerBound(successes, n, z) {
  if (!(n > 0)) return 0;
  const p = successes / n, z2 = z * z, denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / denom;
  return Math.max(0, center - half);
}
export function normalSampleSize(p, margin, z) {
  return Math.ceil(z * z * p * (1 - p) / (margin * margin));
}
// Wilson 口径最小样本量：使 Wilson 区间半宽 ≤ 允许误差 的最小 n（p 固定为标称值）。
export function wilsonSampleSize(p, margin, z) {
  let hi = Math.max(10, normalSampleSize(p, margin, z) * 2);
  while (wilsonHalfWidth(p, hi, z) > margin && hi < 1e7) hi *= 2;
  let lo = 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (wilsonHalfWidth(p, mid, z) <= margin) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
// 通过判定：N 个样本中不合格 ≤ maxFailures（等价 Wilson 下界 ≥ 标称阈值）
export function maxFailuresFor(n, p, z) {
  if (wilsonLowerBound(n, n, z) < p) return -1;
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (wilsonLowerBound(n - mid, n, z) >= p) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export const SAMPLING_LIGHTS = ["顺光", "逆光", "阴天", "夜间"];
export const SAMPLING_ANGLES = ["正对", "45°", "遮挡", "泥污", "雨雾"];

export function validateAcceptanceParams(confidence, marginPct) {
  const c = Number(confidence), m = Number(marginPct);
  if (!Number.isFinite(c) || c < 0.80 || c > 0.999) throw new Error("置信水平超出范围 [0.80, 0.999]: " + confidence);
  if (!Number.isFinite(m) || m < 0.005 || m > 0.10) throw new Error("允许误差超出范围 [0.5%, 10%]: " + marginPct);
  return { confidence: round2(c * 1e4) / 1e4, marginPct: Math.round(m * 1e4) / 1e4 };
}

// 从 RFP 条款指标层抽出识别率目标（无指标 → 返回空数组，不生成协议）。
export function acceptanceTargets(state) {
  const clauses = state.tender?.clauses || [];
  const out = [];
  for (const c of clauses) {
    const metrics = (c.metrics && c.metrics.length ? c.metrics : extractMetrics(c.text)).filter((m) => m.type === "accuracy_pct");
    if (!metrics.length) continue;
    // 按句切分，把每个 ≥NN% 对应到它所在分句的识别对象（如 防撬锁 / 棘爪、施封锁）
    const segs = String(c.text || "").split(/[；;。\n]+/).map((x) => x.trim()).filter(Boolean);
    const parsed = [];
    segs.forEach((seg) => {
      for (const m of seg.matchAll(/(?:≥|>=|不少于|不低于|达到)\s*(\d+(?:\.\d+)?)\s*%/g)) {
        const ctx = seg.slice(Math.max(0, m.index - 14), m.index + m[0].length + 2);
        if (!/识别|准确/.test(ctx)) continue;
        let label = seg.slice(0, m.index).replace(/(?:识别准确率|识别率|准确率|应|达到|不低于|不少于|≥|>=)/g, "").replace(/[、，,\s]+$/g, "").trim();
        if (!label) label = "识别项";
        parsed.push({ label, targetPct: Number(m[1]), raw: (`${label} ${m[0]}`).trim() });
      }
    });
    if (parsed.length === metrics.length) {
      parsed.forEach((p, i) => out.push({ clauseId: c.id, section: c.section, page: c.page, label: p.label, targetPct: p.targetPct, raw: p.raw, metricIndex: i }));
    } else {
      metrics.forEach((m, i) => out.push({ clauseId: c.id, section: c.section, page: c.page, label: `识别项 ${i + 1}`, targetPct: m.value, raw: m.raw, metricIndex: i }));
    }
  }
  return out;
}

function allocateMatrix(n) {
  const cells = [];
  const total = SAMPLING_LIGHTS.length * SAMPLING_ANGLES.length; // 4 × 5 = 20 格
  const base = Math.floor(n / total), rem = n % total;
  let idx = 0;
  for (const light of SAMPLING_LIGHTS) {
    for (const angle of SAMPLING_ANGLES) {
      cells.push({ light, angle, count: base + (idx < rem ? 1 : 0) });
      idx++;
    }
  }
  return cells;
}

function nonAccuracyItems(state) {
  const clauses = state.tender?.clauses || [];
  const items = [];
  // 节拍来自确定性内核（参考 RFP 整列 ≤30 min）
  items.push({
    clauseId: null, section: "RFP / SIM", label: `整列节拍 ≤ ${fmtClock(MODEL.CYCLE_LIMIT_SEC)}`,
    metric: "cycle", target: MODEL.CYCLE_LIMIT_SEC,
    step: `按 DES 回放实测：${Math.trunc(state.site.cars)} 节编组、每端 ${state.site.imagesPerEnd} 图 + ≥${state.site.videoSec}s；计时从列前准备到最后一端采集完成。`,
    evidence: ["Run 回放事件日志（时间戳）", "现场录像 / 计时记录"],
    retestRule: "超时 → 调整编组、采集耗时或台数后重跑回放，复测 1 次。",
  });
  const seen = new Set();
  for (const c of clauses) {
    const ms = c.metrics && c.metrics.length ? c.metrics : extractMetrics(c.text);
    const push = (key, label, step, evidence) => {
      if (seen.has(key)) return;
      seen.add(key);
      items.push({
        clauseId: c.id, section: c.section, label, metric: key,
        step, evidence,
        retestRule: "不达标 → 7 日内整改并复验 1 次，仍不达标按偏离处理。",
      });
    };
    for (const m of ms) {
      if (m.type === "runtime_h") push("runtime", `连续作业续航 ≥${m.value} h`, `满电连续作业至电量 ${Math.round(MODEL.BATTERY_RESERVE_PCT * 100)}% 保留值，依据 DES 回放最低电量。`, ["DES 回放电量曲线", "现场连续作业记录"]);
      if (m.type === "availability_pct") push("availability", `综合可用率 ≥${m.value}%（72h 试运行）`, "现场连续 72 小时试运行记录；停机、故障与人工接管时间计入不可用时间。", ["72h 试运行日志", "故障与恢复记录"]);
      if (m.type === "ip_rating") push("ip", `防护等级 ${m.value}（含冲洗方式确认）`, "第三方 IP 测试报告；按澄清结果确认水压 / 距离 / 频次。", ["第三方 IP 测试报告", "冲洗方式澄清回复"]);
      if (m.type === "image_count" || m.type === "video_s") push("capture", `采集完整性：每端 ≥${(ms.find((x) => x.type === "image_count") || {}).value ?? "?"} 图 + ≥${(ms.find((x) => x.type === "video_s") || {}).value ?? "?"}s`, "抽检 10% 车次原始图片 / 视频条目与命名时间戳。", ["原始影像条目清单", "抽检记录"]);
      if (m.type === "daily_tb" || m.type === "retention_days") push("storage", `存储：单日 ≥${(ms.find((x) => x.type === "daily_tb") || {}).value ?? "?"} TB · 留存 ≥${(ms.find((x) => x.type === "retention_days") || {}).value ?? "?"} 天`, "核对本地 / 边缘容量与留存策略；核对超期清理与回放调取。", ["容量清单 / 采购单", "留存与清理策略截图", "回放调取演示"]);
    }
  }
  return items;
}

// 验收协议：params 可传预览覆盖（不改 state）；写入后进入 state.prove.acceptance。
export function acceptanceProtocol(state, override = null) {
  const base = state.prove?.acceptance || { confidence: 0.95, marginPct: 0.03 };
  const params = validateAcceptanceParams(
    override && override.confidence !== undefined ? override.confidence : base.confidence,
    override && override.marginPct !== undefined ? override.marginPct : base.marginPct,
  );
  const z = zForConfidence(params.confidence);
  const targets = acceptanceTargets(state);
  const confPct = Math.round(params.confidence * 100);
  const marginPct100 = round2(params.marginPct * 100);
  const targetProtocols = targets.map((t) => {
    const p = t.targetPct / 100;
    const nNormal = normalSampleSize(p, params.marginPct, z);
    const nWilson = wilsonSampleSize(p, params.marginPct, z);
    const N = Math.max(nNormal, nWilson);
    const maxFailures = maxFailuresFor(N, p, z);
    const cells = allocateMatrix(N);
    return {
      ...t,
      z: Math.round(z * 1000) / 1000,
      nNormal, nWilson, n: N, maxFailures,
      decisionRule: `抽检 ${N} 件，不合格（漏检 / 误识）≤ ${maxFailures} 件即通过（等价 Wilson ${confPct}% 单侧下界 ≥ ${t.targetPct}%）`,
      retestRule: `首轮不通过 → 7 日内整改并复测 1 次，复测样本量 ceil(1.5 × ${N}) = ${Math.ceil(1.5 * N)}；仍不通过按不符合处理并进入偏差流程。`,
      matrix: { lights: SAMPLING_LIGHTS, angles: SAMPLING_ANGLES, cells, total: cells.length, minPerCell: Math.min(...cells.map((c) => c.count)) },
    };
  });
  return {
    params: { ...params, z: Math.round(z * 1000) / 1000, confidencePct: confPct, marginPct100 },
    committed: !!state.prove?.acceptance,
    current: state.prove?.acceptance || null,
    empty: targetProtocols.length === 0,
    targets: targetProtocols,
    coverage: { covered: targetProtocols.length ? SAMPLING_LIGHTS.length * SAMPLING_ANGLES.length : 0, total: SAMPLING_LIGHTS.length * SAMPLING_ANGLES.length, pct: targetProtocols.length ? 100 : 0 },
    nonAccuracy: nonAccuracyItems(state),
  };
}

/* ================= 6. Backsolve 反推 ================= */
export const TARGETS = {
  payback: {
    id: "payback", label: "回本周期", unit: "月", min: 1, max: 120, step: 0.5, defaultTarget: 18, tol: 0.05,
    get: (s) => economicsOf(s).paybackMonths,
    fmt: (v) => `${v.toFixed(1)} 月`,
  },
  cycle: {
    id: "cycle", label: "整列节拍", unit: "min", min: 5, max: 60, step: 0.5, defaultTarget: 30, tol: 0.05,
    get: (s) => cycleModel(s) / 60,
    fmt: (v) => `${v.toFixed(1)} min`,
  },
  shipDays: {
    id: "shipDays", label: "最早发运日", unit: "天", min: 5, max: 60, step: 1, defaultTarget: 20, tol: 0.5,
    get: (s) => shipDaysOf(s),
    fmt: (v) => `D+${Math.round(v)} 天`,
  },
};
export const LEVER_TARGETS = {
  payback: ["manualTeam", "laborCostYuanMonth", "unitPriceM", "integrationYuan"],
  cycle: ["collectSec", "travelSec", "cars", "units"],
  shipDays: ["batteryWh"],
};
export function targetMetric(state, targetId) {
  const t = TARGETS[targetId];
  if (!t) throw new Error("未知反推目标: " + targetId);
  return t.get(state);
}
export function satisfiesTarget(metric, compare, target, tol = 0) {
  if (compare === "<=") return metric <= target + tol;
  if (compare === ">=") return metric >= target - tol;
  throw new Error("未知比较符: " + compare);
}

export function sensitivity(state, targetId) {
  const t = TARGETS[targetId];
  if (!t) throw new Error("未知反推目标: " + targetId);
  const out = (LEVER_TARGETS[targetId] || []).map((id) => {
    const f = FIELDS[id];
    const sLo = structuredClone(state); setFieldOnState(sLo, id, f.min);
    const sHi = structuredClone(state); setFieldOnState(sHi, id, f.max);
    const lowResult = t.get(sLo), highResult = t.get(sHi);
    return {
      param: id, code: f.code, label: f.label,
      min: f.min, max: f.max, step: f.step,
      lowResult, highResult, span: Math.abs(highResult - lowResult),
      lowDisplay: t.fmt ? t.fmt(lowResult) : String(lowResult),
      highDisplay: t.fmt ? t.fmt(highResult) : String(highResult),
    };
  });
  out.sort((a, b) => b.span - a.span || a.param.localeCompare(b.param));
  return out;
}

// 单参数步进二分：只在离散网格上判定，边界值本身必满足目标。
function solveLever(state, targetId, compare, targetValue, param, tol) {
  const t = TARGETS[targetId];
  const f = FIELDS[param];
  if (!f) throw new Error("未知杠杆: " + param);
  if (f.enum) throw new Error("枚举字段不能作为反推杠杆: " + param);
  const evalAt = (v) => { const s = structuredClone(state); setFieldOnState(s, param, v); return t.get(s); };
  const current = f.get(state);
  const currentOk = satisfiesTarget(t.get(state), compare, targetValue, tol);
  const step = f.step;
  const nSteps = Math.round((f.max - f.min) / step);
  const valAt = (i) => (step >= 1 ? Math.round(f.min + i * step) : round2(f.min + i * step));
  const okIdx = (i) => satisfiesTarget(evalAt(valAt(i)), compare, targetValue, tol);
  const okMin = okIdx(0), okMax = okIdx(nSteps);
  const baseInfo = { param, code: f.code, label: f.label, unit: f.unit, current, currentDisplay: fmtFieldValue(param, current), currentOk, min: f.min, max: f.max, step };
  if (okMin && okMax) {
    return { ...baseInfo, feasible: true, unconstrained: true, op: null, boundary: null, recommended: null, boundaryDisplay: "全范围可行", best: null, gap: null, resultAtRecommended: t.get(state), resultAtBoundary: null };
  }
  if (!okMin && !okMax) {
    const r0 = evalAt(valAt(0)), r1 = evalAt(valAt(nSteps));
    const better = compare === "<=" ? Math.min(r0, r1) : Math.max(r0, r1);
    const gap = compare === "<=" ? Math.max(0, better - targetValue) : Math.max(0, targetValue - better);
    return { ...baseInfo, feasible: false, unconstrained: false, op: null, boundary: null, recommended: null, boundaryDisplay: "不可达", best: better, gap, bestAt: better === r0 ? valAt(0) : valAt(nSteps), resultAtRecommended: better, resultAtBoundary: null };
  }
  let idx;
  const feasibleAtLow = okMin;
  if (feasibleAtLow) {
    let lo = 0, hi = nSteps; // okIdx(lo)=true, okIdx(hi)=false
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (okIdx(mid)) lo = mid; else hi = mid; }
    idx = lo;
  } else {
    let lo = 0, hi = nSteps; // okIdx(lo)=false, okIdx(hi)=true
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (okIdx(mid)) hi = mid; else lo = mid; }
    idx = hi;
  }
  const boundary = valAt(idx);
  const op = feasibleAtLow ? "<=" : ">=";
  return {
    ...baseInfo, feasible: true, unconstrained: false, op,
    boundary, recommended: boundary,
    boundaryDisplay: `${op} ${fmtFieldValue(param, boundary)}`,
    best: null, gap: null,
    resultAtBoundary: evalAt(boundary), resultAtRecommended: evalAt(boundary),
  };
}

// 反推：纯函数，不改 state；返回目标 / 边界 / 容差 / 反推 Run # / 可行域包络 / 墙。
export function backsolve(state, opts = {}) {
  const targetId = opts.target || "payback";
  const t = TARGETS[targetId];
  if (!t) throw new Error("未知反推目标: " + targetId);
  const compare = opts.compare === ">=" ? ">=" : "<=";
  const value = Number(opts.value !== undefined ? opts.value : t.defaultTarget);
  if (!Number.isFinite(value)) throw new Error("目标值非法: " + opts.value);
  const tol = Number.isFinite(Number(opts.tol)) ? Number(opts.tol) : t.tol;
  const sens = sensitivity(state, targetId);
  const allowed = LEVER_TARGETS[targetId] || [];
  if (!allowed.length) throw new Error("该目标没有可用杠杆: " + targetId);
  // 包络按敏感度排序；auto 杠杆 = 敏感度最高且可达的那个（全不可达时取敏感度最高者）
  const ordered = sens.map((x) => x.param).filter((id) => allowed.includes(id));
  const envelope = ordered.map((id) => solveLever(state, targetId, compare, value, id, tol));
  const auto = envelope.find((e) => e.feasible);
  const param = opts.param && allowed.includes(opts.param) ? opts.param : (auto ? auto.param : ordered[0]);
  if (!param) throw new Error("该目标没有可用杠杆: " + targetId);
  const primary = envelope.find((e) => e.param === param);
  const baseVal = t.get(state);
  const satisfiedNow = satisfiesTarget(baseVal, compare, value, tol);
  // 单参数不可达时，跨杠杆给出「最好只能到」的全局上限/下限与差距
  let globalBest = null;
  if (!primary.feasible) {
    const cands = envelope.filter((e) => e.best !== null && e.best !== undefined).map((e) => ({
      param: e.param, code: e.code, label: e.label, best: e.best, at: e.bestAt,
      display: t.fmt(e.best), atDisplay: fmtFieldValue(e.param, e.bestAt),
    }));
    if (cands.length) {
      const pick = cands.reduce((a, b) => (compare === "<=" ? (b.best < a.best ? b : a) : (b.best > a.best ? b : a)));
      const gap = compare === "<=" ? Math.max(0, pick.best - value) : Math.max(0, value - pick.best);
      globalBest = { ...pick, gap, gapDisplay: t.fmt(gap) };
    }
  }
  const runId = "BS-" + hashStr(stableStr({ target: targetId, compare, value, tol, param, stateHash: hashStr(stableStr(state)) })).slice(0, 4).toUpperCase();

  // 把推荐值代入后检查会不会撞上 CLEAR / PROVE 的墙
  const walls = [];
  if (primary.feasible && primary.recommended !== null) {
    const s2 = structuredClone(state);
    setFieldOnState(s2, param, primary.recommended);
    const air = s2.product.batteryWh >= MODEL.AIR_WH_LIMIT;
    const cyc = cycleModel(s2);
    if (param === "batteryWh") {
      if (air) walls.push({ gate: "CLEAR", status: "amber", text: `电池 ${s2.product.batteryWh} kWh ≥ ${MODEL.AIR_WH_LIMIT} → 触发空运限制（UN38.3 / MSDS · +5 天）` });
      else walls.push({ gate: "CLEAR", status: "green", text: `电池 ${s2.product.batteryWh} kWh < ${MODEL.AIR_WH_LIMIT} → 不触发空运限制（绿色）` });
    }
    if (cyc > MODEL.CYCLE_LIMIT_SEC) walls.push({ gate: "PROVE", status: "red", text: `整列节拍 ${(cyc / 60).toFixed(1)} min 超过 30:00 → PROVE 超时` });
    else if (param === "collectSec" || param === "travelSec" || param === "cars" || param === "units") walls.push({ gate: "PROVE", status: "green", text: `整列节拍 ${(cyc / 60).toFixed(1)} min ≤ 30:00 → PROVE 通过` });
  }
  return {
    target: targetId, targetLabel: t.label, unit: t.unit, compare, value, tol, runId,
    param, primary,
    envelope,
    sensitivity: sens,
    baseValue: baseVal, baseDisplay: t.fmt(baseVal),
    satisfiedNow,
    applyable: primary.feasible && !satisfiedNow && primary.recommended !== null && primary.recommended !== primary.current,
    globalBest,
    walls,
  };
}

export function backsolveApplyEvent(bs) {
  if (!bs || !bs.primary || !bs.primary.feasible || bs.primary.recommended === null) throw new Error("反推无可行解，不能应用");
  if (bs.applyable === false) throw new Error("反推结果无需或不能应用（当前已满足或推荐值与当前相同）");
  return {
    type: "backsolve.apply",
    target: bs.target, compare: bs.compare, targetValue: bs.value, tol: bs.tol,
    param: bs.param, value: bs.primary.recommended, runId: bs.runId,
  };
}

/* ================= 7. X-Ray 耦合图 ================= */
// 字段 → 下游输出（id / 名称 / 所属关口）。xray() 的可达集严格等于此图，不多不少。
export const XRAY_GRAPH = {
  batteryWh: { label: "电池容量", outputs: [
    { id: "o_runtime", label: "单班续航", gate: "PROVE" },
    { id: "o_minbatt", label: "最低电量", gate: "PROVE" },
    { id: "o_air", label: "空运限制", gate: "CLEAR" },
    { id: "o_ship", label: "最早发运日", gate: "CLEAR" },
    { id: "o_obligations", label: "义务清单", gate: "CLEAR" },
    { id: "o_clearstatus", label: "CLEAR 状态", gate: "CLEAR" },
  ] },
  cars: { label: "编组", outputs: [
    { id: "o_cycle", label: "整列节拍", gate: "PROVE" },
    { id: "o_margin", label: "余量", gate: "PROVE" },
    { id: "o_provestatus", label: "PROVE 状态", gate: "PROVE" },
    { id: "o_points", label: "采集点", gate: "PROVE" },
    { id: "o_review", label: "复核队列", gate: "PROVE" },
    { id: "o_data", label: "单日数据量", gate: "PROVE" },
  ] },
  collectSec: { label: "单点采集耗时", outputs: [
    { id: "o_cycle", label: "整列节拍", gate: "PROVE" },
    { id: "o_margin", label: "余量", gate: "PROVE" },
    { id: "o_provestatus", label: "PROVE 状态", gate: "PROVE" },
    { id: "o_uplink", label: "峰值上行带宽", gate: "PROVE" },
  ] },
  travelSec: { label: "相邻点移动定位", outputs: [
    { id: "o_cycle", label: "整列节拍", gate: "PROVE" },
    { id: "o_margin", label: "余量", gate: "PROVE" },
    { id: "o_provestatus", label: "PROVE 状态", gate: "PROVE" },
  ] },
  lidar: { label: "LiDAR", outputs: [
    { id: "o_ship", label: "最早发运日", gate: "CLEAR" },
    { id: "o_obligations", label: "义务清单", gate: "CLEAR" },
    { id: "o_clearstatus", label: "CLEAR 状态", gate: "CLEAR" },
  ] },
  unitPriceM: { label: "设备单价", outputs: [
    { id: "o_capex", label: "CAPEX", gate: "PROVE" },
    { id: "o_payback", label: "回本周期", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  integrationYuan: { label: "集成部署与培训", outputs: [
    { id: "o_capex", label: "CAPEX", gate: "PROVE" },
    { id: "o_payback", label: "回本周期", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  laborCostYuanMonth: { label: "当地人工成本", outputs: [
    { id: "o_saving", label: "月度节省", gate: "PROVE" },
    { id: "o_payback", label: "回本周期", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
    { id: "o_opex", label: "月 OPEX", gate: "PROVE" },
  ] },
  manualTeam: { label: "可替代人工数", outputs: [
    { id: "o_saving", label: "月度节省", gate: "PROVE" },
    { id: "o_payback", label: "回本周期", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  units: { label: "机器人台数", outputs: [
    { id: "o_cycle", label: "整列节拍", gate: "PROVE" },
    { id: "o_margin", label: "余量", gate: "PROVE" },
    { id: "o_provestatus", label: "PROVE 状态", gate: "PROVE" },
    { id: "o_capex", label: "CAPEX", gate: "PROVE" },
    { id: "o_payback", label: "回本周期", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
  ] },
  cloudProvider: { label: "云边端映射", outputs: [
    { id: "o_opex", label: "月 OPEX", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  maintenancePct: { label: "年维保比例", outputs: [
    { id: "o_opex", label: "月 OPEX", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  reviewRatePct: { label: "人工复核率", outputs: [
    { id: "o_review", label: "复核队列", gate: "PROVE" },
    { id: "o_opex", label: "月 OPEX", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  carsPerDay: { label: "日均检查列数", outputs: [
    { id: "o_data", label: "单日数据量", gate: "PROVE" },
    { id: "o_opex", label: "月 OPEX", gate: "PROVE" },
    { id: "o_tco", label: "5 年 TCO", gate: "PROVE" },
    { id: "o_roi", label: "ROI", gate: "PROVE" },
  ] },
  docks: { label: "充电位数", outputs: [
    { id: "o_cycle", label: "整列节拍", gate: "PROVE" },
    { id: "o_margin", label: "余量", gate: "PROVE" },
    { id: "o_provestatus", label: "PROVE 状态", gate: "PROVE" },
  ] },
  accuracyAssumedPct: { label: "识别率假设", outputs: [] }, // 影响 0 项 → 不出现丝线
};

export function xrayGates(fieldId) {
  const g = XRAY_GRAPH[fieldId];
  if (!g) return [];
  return [...new Set(g.outputs.map((o) => o.gate))];
}
export const GATE_TO_LOWER = { BID: "bid", PROVE: "prove", CLEAR: "clear", META: "meta" };

// 全部下游输出的当前值（verify 用它比对「实际联动集」与「耦合图」是否一致）。
export function allOutputValues(state) {
  const sim = simulateRun(state);
  const econ = economicsOf(state);
  const d = xrayDerive(state);
  return {
    o_runtime: d.batteryRuntimeH,
    o_minbatt: sim.minBatteryWh,
    o_air: d.airRestricted,
    o_ship: d.shipDays,
    o_obligations: d.obligations,
    o_clearstatus: d.clearStatus,
    o_cycle: d.cycleMin,
    o_margin: d.marginMin,
    o_provestatus: d.proveStatus,
    o_points: sim.collectedPoints,
    o_review: sim.reviewCount,
    o_data: sim.dailyDataGb,
    o_uplink: sim.peakUplinkMbps,
    o_capex: econ.capex,
    o_payback: econ.paybackMonths,
    o_saving: econ.monthlySaving,
    o_tco: econ.tco,
    o_roi: econ.roiPct,
    o_opex: econ.opexMonthly,
  };
}
function xrayDerive(s) {
  const cycleSec = cycleModel(s);
  const batteryRuntimeH = num(s.product?.batteryWh, 1.2) / MODEL.WH_PER_HOUR;
  const airRestricted = num(s.product?.batteryWh, 1.2) >= MODEL.AIR_WH_LIMIT;
  return {
    cycleSec, cycleMin: cycleSec / 60, marginMin: (MODEL.CYCLE_LIMIT_SEC - cycleSec) / 60,
    proveStatus: cycleSec <= MODEL.CYCLE_LIMIT_SEC ? "green" : "red",
    batteryRuntimeH, airRestricted,
    shipDays: clearView(s).shipDays,
    obligations: clearView(s).rows.length,
    clearStatus: airRestricted ? "amber" : "green",
  };
}
function isBlockingOutput(id, value) {
  if (id === "o_provestatus") return value === "red";
  if (id === "o_clearstatus") return value !== "green";
  if (id === "o_air") return value === true;
  return false;
}
export function xray(state, fieldId) {
  const g = XRAY_GRAPH[fieldId];
  if (!g) {
    return { field: fieldId, label: fieldId, count: 0, gates: [], blocks: 0, reachable: [] };
  }
  const vals = allOutputValues(state);
  const reachable = g.outputs.map((o) => ({ ...o, value: vals[o.id] }));
  const gates = [...new Set(reachable.map((r) => r.gate))];
  const blocks = reachable.filter((r) => isBlockingOutput(r.id, r.value)).length;
  return { field: fieldId, label: g.label, count: reachable.length, gates, blocks, reachable };
}
