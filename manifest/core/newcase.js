// core/newcase.js — 新建案卷（空白模板 + 结构化校验；纯函数、确定性）
import { parseTenderText } from "./bid.js";
import { RULESET } from "./case.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function caseIdFromTitle(title, stamp = "20261222") {
  const ascii = String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return (ascii ? "case-" + ascii : "case") + "-" + String(stamp).replace(/[^0-9]/g, "").slice(0, 8);
}
export function createNewCaseState(input = {}) {
  const title = String(input.title || "").trim();
  if (title.length < 2) throw new Error("案卷标题至少 2 个字");
  if (title.length > 80) throw new Error("案卷标题过长（≤80 字）");
  const productName = String(input.productName || "").trim();
  if (productName.length < 2) throw new Error("产品名称至少 2 个字");
  const marketName = String(input.marketName || "").trim();
  if (!marketName) throw new Error("市场名称必填");
  const batteryWh = Number(input.batteryWh ?? 1.2);
  if (!Number.isFinite(batteryWh) || batteryWh < 0.4 || batteryWh > 6) throw new Error("电池容量须在 0.4–6 kWh");
  const unitPriceM = Number(input.unitPriceM ?? 0.48);
  if (!Number.isFinite(unitPriceM) || unitPriceM <= 0 || unitPriceM > 100) throw new Error("设备单价须在 0–100 百万元");
  const labor = Number(input.laborCostYuanMonth ?? 4200);
  if (!Number.isFinite(labor) || labor <= 0) throw new Error("当地月人工成本须大于 0");
  const cars = Math.trunc(Number(input.cars ?? 29));
  if (!Number.isFinite(cars) || cars < 1 || cars > 120) throw new Error("编组车节须在 1–120");
  const deadline = String(input.deadline || "").trim() || "2027-06-30";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error("截止日期须为 YYYY-MM-DD");
  const marketCode = String(input.marketCode || "MY").trim().toUpperCase().slice(0, 2) || "MY";
  const stamp = String(input.stamp || "20261222");
  const createdAt = input.createdAt || "2026-12-22T09:00:00+08:00";
  const verifiedOn = input.verifiedOn || (createdAt.slice(0, 10) || "2026-12-22");
  const clauses = String(input.tenderText || "").trim() ? parseTenderText(input.tenderText) : [];
  clauses.forEach((c, i) => { c.id = "n" + String(i + 1).padStart(2, "0"); c.evidence = []; c.page = Math.max(1, Math.round(Number(c.page) || 1)); });
  return {
    meta: {
      caseId: String(input.caseId || caseIdFromTitle(title, stamp)).slice(0, 60),
      title, subtitle: "新建案卷", createdAt, ruleset: RULESET,
    },
    product: {
      name: productName, category: String(input.category || "wheeled-inspection"),
      batteryWh: Math.round(batteryWh * 100) / 100, unitPriceM: Math.round(unitPriceM * 1000) / 1000,
      lidar: Boolean(input.lidar), cloud: Boolean(input.cloud),
    },
    market: {
      code: marketCode, name: marketName, laborCostYuanMonth: Math.round(labor),
      verifiedOn, source: String(input.marketSource || input.marketSourceName || "新建案卷市场档案").trim() || "新建案卷市场档案",
    },
    site: {
      template: String(input.siteTemplate || "rail-yard-inspection"),
      cars, imagesPerEnd: clamp(Math.trunc(Number(input.imagesPerEnd ?? 7)), 1, 40),
      videoSec: clamp(Number(input.videoSec ?? 2), 0.5, 60),
      confidenceThreshold: clamp(Math.trunc(Number(input.confidenceThreshold ?? 85)), 50, 99),
      gravelInaccessible: input.gravelInaccessible !== false,
      collectSec: clamp(Number(input.collectSec ?? 25), 1, 300),
      travelSec: clamp(Number(input.travelSec ?? 3), 0, 120),
    },
    tender: {
      ref: String(input.tenderRef || "客户 RFP（未命名）").trim().slice(0, 100),
      clauses, unresolved: 0, clarifications: 0, deadline,
    },
    bid: { matrix: {}, clarifications: [] },
    baseline: {
      manualTeam: clamp(Math.trunc(Number(input.manualTeam ?? 6)), 1, 50),
      manualMinPerCar: clamp(Number(input.manualMinPerCar ?? 4.5), 0.1, 600),
      integrationYuan: clamp(Number(input.integrationYuan ?? 120000), 0, 1e8),
      units: clamp(Math.trunc(Number(input.units ?? 1)), 1, 100),
    },
    prove: {
      acceptance: null,
      assumptions: {
        maintenancePct: 0.08, cloudProvider: "edge-local", reviewRatePct: 5,
        accuracyAssumedPct: 95, reviewMinPerImage: 0.5, periodYears: 5, carsPerDay: 2, docks: 1,
      },
      appliedBacksolves: [],
    },
    clear: { whatif: { ceHeld: true, agentSigned: false, crossBorderCloud: false }, customRules: [] },
    redteam: { notes: [] },
    dossier: { appendices: [] },
    evidence: { attachments: [] },
  };
}
