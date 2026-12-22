// M2 verify：PROVE 推演（DES 内核 / 守恒 / Acceptance Forge / 经济账本 / Backsolve / X-Ray）
// Run: bun core/verify-m2.mjs
import {
  createReferenceCaseState, CaseLog, derive, hashState, applyEvent,
} from "./case.js";
import {
  MODEL, simulateRun, cycleModel, economicsOf, shipDaysOf, assumptionLedger, FIELDS,
  fieldEventFor, setFieldOnState, getFieldValue, fmtFieldValue,
  CLOUD_MAPPINGS, cloudMonthlyOf, tornado,
  zForConfidence, normalSampleSize, wilsonSampleSize, wilsonHalfWidth, wilsonLowerBound,
  maxFailuresFor, acceptanceTargets, acceptanceProtocol, validateAcceptanceParams,
  backsolve, backsolveApplyEvent, sensitivity, TARGETS, LEVER_TARGETS, targetMetric,
  XRAY_GRAPH, xray, xrayGates, allOutputValues, shortHash,
} from "./prove.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const init = createReferenceCaseState();
const sim0 = simulateRun(init);
const d0 = derive(init);
const econ0 = economicsOf(init);

section("1. DES 确定性内核：确定性 / 守恒 / 负向对照");
ok(sim0.cycleSec === d0.cycleSec && sim0.cycleSec === 1684, "DES 节拍 = 闭式模型 = 1684s（28.07 min）", `${sim0.cycleSec}/${d0.cycleSec}`);
ok(near(sim0.cycleMin, 28.0667, 1e-3) && near(sim0.marginMin, 1.9333, 1e-3), "节拍 28.07 min · 余量 +1.93 min");
const sim0b = simulateRun(init);
ok(sim0.runId === sim0b.runId && JSON.stringify(sim0.events) === JSON.stringify(sim0b.events), "两次运行事件日志与 Run # 完全一致");
ok(sim0.events.length === 120 && sim0.byKind.collect === 58 && sim0.byKind.travel === 58, "事件数 = 准备1 + 移动58 + 采集58 + 复核3 = 120", JSON.stringify(sim0.byKind));
ok(sim0.collectedPoints === 29 * 2, "采集次数 = 编组 × 2 端 = 58");
ok(sim0.reviewCount === 3 && sim0.reviewIndices.length === 3, "复核队列 = round(58 × 5%) = 3 点");
ok(sim0.events.every((e) => Number.isFinite(e.t0) && Number.isFinite(e.t1) && e.t1 >= e.t0 && e.t0 >= 0), "时间戳非负且 t1 ≥ t0");
ok(sim0.events.every((e, i, arr) => i === 0 || arr[i - 1].t0 <= e.t0), "全局时间戳单调");
const byRobot = (sim, rid) => sim.events.filter((e) => e.robot === rid).sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
const nonOverlap = (sim, rid) => { const ev = byRobot(sim, rid); for (let i = 1; i < ev.length; i++) if (ev[i].t0 < ev[i - 1].t1 - 1e-9) return false; return true; };
ok(sim0.robots.every((r) => nonOverlap(sim0, r.robot)), "单机器人事件区间不重叠");
ok(sim0.robots[0].endT === sim0.cycleSec && sim0.robots[0].endT === 1684, "最后完成时刻 = 节拍");
ok(sim0.minBatteryWh >= sim0.reserveWh && sim0.minBatteryWh > 1.1, `最低电量 ${sim0.minBatteryWh} kWh ≥ 保留值 ${sim0.reserveWh} kWh`);
ok(near(sim0.minBatteryWh, 1.2 - 1684 * 0.15 / 3600, 0.011), "电量消耗 = 节拍 × 0.15 kWh/h");
ok(sim0.dailyDataGb > 0 && sim0.peakUplinkMbps > 0 && sim0.dataMbPerColumn > 0, "输出单日数据量 / 峰值带宽 / 单列数据量");
ok(sim0.firstWait === null && sim0.waits.length === 0, "默认 1 台 1 桩：无阻塞等待");

// 编组 29 → 40：超时红灯 + 哈希变化
const s40 = structuredClone(init); s40.site.cars = 40;
const sim40 = simulateRun(s40);
ok(sim40.cycleSec === 60 + 40 * 56 && sim40.status === "red" && sim40.marginSec < 0, "40 节：节拍 2300s / 超时 8.3 min / 红灯", `${sim40.cycleSec}/${sim40.marginSec}`);
ok(sim40.inputHash !== sim0.inputHash && sim40.runId !== sim0.runId, "改输入 → Run # / 输入哈希变化");
ok(derive(s40).proveStatus === "red" && derive(s40).cycleSec === sim40.cycleSec, "derive 与 DES 同步翻红");

// 2 台 1 桩：阻塞等待 + 分段并行
const s2 = structuredClone(init); s2.baseline.units = 2; s2.prove.assumptions.docks = 1;
const sim2 = simulateRun(s2);
ok(sim2.cycleSec === 900 && near(sim2.cycleSec, derive(s2).cycleSec, 1e-9), "2 台分段并行：节拍 900s（= 闭式模型）", sim2.cycleSec);
ok(sim2.waits.length === 1 && sim2.waits[0].t1 === 3.2 && /充电位被占用/.test(sim2.waits[0].reason), "2 台 1 桩出现阻塞等待 3.2s（充电位被占用 / 单充电桩）");
ok(sim2.firstWait && sim2.firstWait.t1 > 2, "首个等待 > 2s（可触发阻塞暂停）");
ok(sim2.byKind.collect === 58 && sim2.byKind.setup === 2 && sim2.byKind.wait === 1, "2 台：仍 58 次采集 · 2 次准备 · 1 次等待", JSON.stringify(sim2.byKind));
ok(sim2.robots.every((r) => nonOverlap(sim2, r.robot)), "2 台：各自事件区间不重叠");
ok(sim2.minBatteryWh >= sim2.reserveWh, "2 台：最低电量仍高于保留值");

// 负向对照：非法输入明确报错，不出空结果
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
ok(throws(() => simulateRun({ ...init, site: { ...init.site, cars: 0 } })), "负向对照：编组 0 抛错");
ok(throws(() => simulateRun({ ...init, site: { ...init.site, travelSec: -1 } })), "负向对照：移动耗时负数抛错");
ok(throws(() => simulateRun({ ...init, site: { ...init.site, collectSec: 0 } })), "负向对照：采集耗时 0 抛错");
ok(throws(() => simulateRun({ ...init, baseline: { ...init.baseline, units: 0 } })), "负向对照：台数 0 抛错");

section("2. Acceptance Forge：样本量黄金样例 / 判定 / 复测 / 抽检矩阵");
ok(near(zForConfidence(0.90), 1.6449, 1e-4) && near(zForConfidence(0.95), 1.96, 1e-4) && near(zForConfidence(0.99), 2.5758, 1e-4), "z 值：90% 1.6449 · 95% 1.9600 · 99% 2.5758");
const targets = acceptanceTargets(init);
ok(targets.length === 2 && targets.every((t) => t.clauseId === "c09" && t.section === "§4.4"), "从 c09 §4.4 抽出 2 个识别率目标", JSON.stringify(targets.map((t) => t.targetPct)));
ok(targets[0].targetPct === 90 && targets[1].targetPct === 95 && /防撬锁/.test(targets[0].label) && /施封锁/.test(targets[1].label), "目标 90%（防撬锁/棘爪）与 95%（施封锁）", targets.map((t) => t.label).join(" / "));
ok(normalSampleSize(0.95, 0.03, zForConfidence(0.95)) === 203, "正态样本量黄金样例：p=95% / ±3% / 95% → 203");
ok(normalSampleSize(0.90, 0.05, zForConfidence(0.95)) === 139, "正态样本量黄金样例：p=90% / ±5% / 95% → 139");
const z95 = zForConfidence(0.95);
const nW = wilsonSampleSize(0.95, 0.03, z95);
ok(wilsonHalfWidth(0.95, nW, z95) <= 0.03 + 1e-12 && wilsonHalfWidth(0.95, nW - 1, z95) > 0.03, `Wilson 最小样本量 ${nW}（n-1 半宽仍 > 误差）`);
const k95 = maxFailuresFor(215, 0.95, z95);
const proto = acceptanceProtocol(init);
const p95 = proto.targets.find((t) => t.targetPct === 95);
ok(p95.n === Math.max(p95.nNormal, p95.nWilson) && p95.n === 215, "协议 N = max(正态, Wilson) = 215", p95.n);
ok(wilsonLowerBound(p95.n - p95.maxFailures, p95.n, z95) >= 0.95 && wilsonLowerBound(p95.n - p95.maxFailures - 1, p95.n, z95) < 0.95, `通过判定：${p95.n} 件中不合格 ≤ ${p95.maxFailures} 件（Wilson 下界 ≥95%）`);
ok(/抽检 215 件/.test(p95.decisionRule) && /复测/.test(p95.retestRule) && /323/.test(p95.retestRule), "判定规则 / 复测规则（复测样本 ceil(1.5×215)=323）");
ok(p95.matrix.cells.length === 20 && p95.matrix.cells.reduce((a, c) => a + c.count, 0) === p95.n, "抽检矩阵 4×5=20 格，格内样本合计 = N");
ok(p95.matrix.cells.every((c) => c.count >= Math.floor(p95.n / 20)) && proto.coverage.covered === 20 && proto.coverage.pct === 100, "每格 ≥ floor(N/20) · 覆盖率 20/20 = 100%");
ok(p95.matrix.lights.join(",") === "顺光,逆光,阴天,夜间" && p95.matrix.angles.join(",") === "正对,45°,遮挡,泥污,雨雾", "抽检矩阵轴：光照 × 角度与污损");
const proto90 = acceptanceProtocol(init, { confidence: 0.99, marginPct: 0.03 });
const protoLo = acceptanceProtocol(init, { confidence: 0.95, marginPct: 0.05 });
ok(proto90.targets[1].n > p95.n && protoLo.targets[1].n < p95.n, "改置信水平 / 允许误差 → N 同步重算", `${proto90.targets[1].n}/${protoLo.targets[1].n}`);
ok(proto90.targets[1].matrix.lights.join() === p95.matrix.lights.join() && proto90.targets[1].label === p95.label, "改置信度不改无关协议项（目标 / 矩阵轴不变）");
ok(proto.nonAccuracy.length >= 4 && proto.nonAccuracy.some((x) => /节拍/.test(x.label)) && proto.nonAccuracy.some((x) => /续航/.test(x.label)) && proto.nonAccuracy.some((x) => /IP65/.test(x.label)) && proto.nonAccuracy.some((x) => /可用率/.test(x.label)), `非识别指标测试步骤 ${proto.nonAccuracy.length} 项（节拍 / 续航 / IP65 / 可用率）`);
ok(proto.nonAccuracy.every((x) => x.step && x.evidence && x.evidence.length && x.retestRule), "非识别指标均带测试步骤 / 证据 / 复测规则");
const emptyState = structuredClone(init);
emptyState.tender.clauses = [{ id: "t01", section: "§1", page: 1, category: "商务", modality: "must", text: "质保期 24 个月。", evidence: [], metrics: [] }];
const protoEmpty = acceptanceProtocol(emptyState);
ok(protoEmpty.empty === true && protoEmpty.targets.length === 0 && protoEmpty.coverage.covered === 0, "无识别率指标 → 不生成协议（负向对照）");
ok(validateAcceptanceParams(0.95, 0.03).confidence === 0.95 && throws(() => validateAcceptanceParams(0.5, 0.03)) && throws(() => validateAcceptanceParams(0.95, 0.5)), "验收参数校验：非法置信度 / 误差抛错");
ok(JSON.stringify(acceptanceProtocol(init)) === JSON.stringify(acceptanceProtocol(init)), "验收协议两次计算完全一致（确定性）");

section("3. 经济账本 / 假设账本 / 云边端映射 / 龙卷风");
ok(econ0.capex === 600000 && econ0.monthlySaving === 25200, "初始 CAPEX ¥60 万 · 月度节省 ¥25,200");
ok(near(econ0.paybackMonths, 23.8095, 1e-3) && near(d0.paybackMonths, 23.8095, 1e-3), "回本周期 23.8 月（M0 演示锚点保持）");
ok(near(econ0.cloudMonthly, 0) && near(econ0.maintenanceMonthly, 3200) && econ0.reviewMonthly > 200 && econ0.reviewMonthly < 300, "OPEX 拆分：云边端 0 + 维保 3200 + 复核 ≈ 242 / 月", `${econ0.cloudMonthly}/${econ0.maintenanceMonthly}/${econ0.reviewMonthly.toFixed(1)}`);
ok(near(econ0.opexMonthly, econ0.cloudMonthly + econ0.maintenanceMonthly + econ0.reviewMonthly, 1e-6), "月 OPEX = 三项之和");
const tcoExpect = econ0.capex + econ0.opexMonthly * 12 * 5 - econ0.monthlySaving * 12 * 5;
ok(near(econ0.tco, tcoExpect, 1e-4) && econ0.tco < 0 && econ0.roiPct > 0, `5 年 TCO ¥${(econ0.tco / 10000).toFixed(1)} 万（净收益）· ROI ${econ0.roiPct.toFixed(1)}%`);
ok(cloudMonthlyOf("edge-local") === 0 && cloudMonthlyOf("alibaba-intl") === 3010 && cloudMonthlyOf("tencent-intl") === 2840, "云边端映射：本地 0 · 阿里云国际 3010 · 腾讯云国际 2840 元/月");
ok(Object.keys(CLOUD_MAPPINGS).length === 3 && CLOUD_MAPPINGS["alibaba-intl"].services.length >= 3 && CLOUD_MAPPINGS["alibaba-intl"].residency && CLOUD_MAPPINGS["tencent-intl"].services.every((x) => x.service && x.role), "三家映射均带服务角色 / 数据驻留口径");
const sAli = structuredClone(init); setFieldOnState(sAli, "cloudProvider", "alibaba-intl");
const econAli = economicsOf(sAli);
ok(near(econAli.cloudMonthly, 3010) && near(econAli.opexMonthly - econ0.opexMonthly, 3010) && near(econAli.tco - econ0.tco, 3010 * 12 * 5, 1e-4), "切阿里云国际版：月 OPEX +3010，5 年 TCO +3010×60");
ok(near(econAli.paybackMonths, econ0.paybackMonths), "云边端不改变毛口径回本周期（不回本幻觉）");
const ledger = assumptionLedger(init);
ok(ledger.length === 13 && ledger.every((x) => x.status === "assume" && x.code.startsWith("A-")), `假设账本 ${ledger.length} 行，全部标黄（假设）`);
ok(ledger.slice(0, 7).map((x) => x.code).join(",") === "A-01,A-02,A-03,A-04,A-05,A-06,A-07", "编号 A-01 ~ A-13 连续", ledger.map((x) => x.code).join(","));
ok(ledger.every((x) => (x.enum ? x.options && x.options.length > 1 : x.min !== undefined && x.max !== undefined && x.step > 0)), "每条假设都有可改范围 / 步进 / 枚举选项");
const tor = tornado(init, "payback");
ok(tor.rows.length === 4 && tor.rows[0].id === "manualTeam" && tor.rows.every((r, i, a) => i === 0 || a[i - 1].span >= r.span), "龙卷风（回本）按摆幅降序，首项 = 可替代人工数", tor.rows.map((r) => r.id).join(","));
ok(tor.rows.every((r) => r.span >= 0) && tor.base === econ0.paybackMonths, "龙卷风围绕基准值展开");
const torTco = tornado(init, "tco");
ok(torTco.rows.some((r) => r.id === "cloudProvider") && torTco.rows.some((r) => r.id === "maintenancePct"), "龙卷风（5 年 TCO）含云边端与维保");
const torCycle = tornado(init, "cycle");
ok(torCycle.rows[0].id === "collectSec" && torCycle.rows.length === 4, "龙卷风（节拍）首项 = 单点采集耗时");

section("4. 事件溯源：acceptance.set / assumption.set / backsolve.apply");
const log = new CaseLog(init);
const h0 = hashState(log.state);
log.append({ type: "acceptance.set", confidence: 0.95, marginPct: 0.03 });
ok(log.state.prove.acceptance && log.state.prove.acceptance.confidence === 0.95 && log.state.prove.acceptance.marginPct === 0.03, "acceptance.set 写入协议参数");
ok(/验收协议/.test(log.events[log.head].label), "acceptance.set 事件标签", log.events[log.head].label);
ok(throws(() => applyEvent(init, { type: "acceptance.set", confidence: 0.2, marginPct: 0.03 })), "acceptance.set 非法置信度被拒（负向对照）");
const evAss = fieldEventFor(init, "laborCostYuanMonth", 5000);
ok(evAss && evAss.type === "assumption.set" && evAss.from === 4200 && evAss.to === 5000, "假设事件带前后值");
log.append(evAss);
ok(log.state.market.laborCostYuanMonth === 5000 && economicsOf(log.state).paybackMonths < econ0.paybackMonths, "改 A-01 人工成本 → 回本周期下降");
ok(/A-01/.test(log.events[log.head].label), "假设事件标签含编号", log.events[log.head].label);
ok(throws(() => applyEvent(init, { type: "assumption.set", id: "laborCostYuanMonth", value: 999999 })), "assumption.set 越界被拒（负向对照）");
ok(throws(() => applyEvent(init, { type: "assumption.set", id: "cloudProvider", value: "aws" })), "assumption.set 非法枚举被拒（负向对照）");
const evCloud = fieldEventFor(init, "cloudProvider", "tencent-intl");
log.append(evCloud);
ok(log.state.prove.assumptions.cloudProvider === "tencent-intl" && near(economicsOf(log.state).cloudMonthly, 2840), "assumption.set 切腾讯云国际版");
ok(fieldEventFor(init, "laborCostYuanMonth", 4200) === null, "同值事件返回 null（不产生空事件）");
ok(log.verifyReplay().ok, "新增事件回放哈希全部一致");
ok(hashState(log.stateAt(0)) === h0, "历史状态不可变");
const m = JSON.parse(JSON.stringify(log.toManifest()));
const log2 = CaseLog.fromManifest(m);
ok(hashState(log2.state) === hashState(log.state) && log2.state.prove.acceptance.confidence === 0.95 && log2.state.prove.assumptions.cloudProvider === "tencent-intl", ".manifest 往返带走验收协议与假设");
const tamp = JSON.parse(JSON.stringify(m)); tamp.events[1].confidence = 0.9;
ok(throws(() => CaseLog.fromManifest(tamp)), "篡改验收协议被哈希校验拦截（负向对照）");

section("5. Backsolve 反推：敏感度 / 单调二分 / 边界必达 / 无解差距 / 不修改案卷");
const hashBefore = hashState(init);
const sensPB = sensitivity(init, "payback");
ok(sensPB[0].param === "manualTeam" && sensPB.every((r, i, a) => i === 0 || a[i - 1].span >= r.span), "敏感度排序（回本）：最有效杠杆 = 可替代人工数");
const bsPB = backsolve(init, { target: "payback", compare: "<=", value: 18 });
ok(hashState(init) === hashBefore, "反推不修改案卷（哈希不变）");
ok(bsPB.param === "manualTeam" && bsPB.primary.feasible && bsPB.primary.op === ">=" && bsPB.primary.boundary === 8, "回本 ≤18 月：auto 杠杆 可替代人工数 ≥ 8 人", JSON.stringify(bsPB.primary));
ok(bsPB.primary.resultAtBoundary <= 18 + bsPB.tol && near(bsPB.primary.resultAtBoundary, 600000 / (8 * 4200), 1e-6), "边界值 8 人代入模型 = 17.86 月 ≤ 18（±容差）");
const sMinus = structuredClone(init); setFieldOnState(sMinus, "manualTeam", 7);
ok(targetMetric(sMinus, "payback") > 18 + bsPB.tol, "边界再退一步（7 人 = 20.41 月）即不满足目标 → 边界紧");
const env = Object.fromEntries(bsPB.envelope.map((e) => [e.param, e]));
ok(env.unitPriceM.feasible && env.unitPriceM.boundary === 0.33 && env.unitPriceM.resultAtBoundary <= 18 + bsPB.tol, "包络：设备单价 ≤ ¥33万 可行（¥33万 → 17.86 月）", JSON.stringify(env.unitPriceM));
ok(env.laborCostYuanMonth.feasible && env.laborCostYuanMonth.boundary === 5550 && env.laborCostYuanMonth.resultAtBoundary <= 18 + bsPB.tol, "包络：人工成本 ≥ ¥5,550/月 可行", JSON.stringify(env.laborCostYuanMonth));
ok(env.integrationYuan.feasible === false && env.integrationYuan.best > 18 && /不可达/.test(env.integrationYuan.boundaryDisplay), "包络：集成部署不可达（最好 20.6 月）");
ok(bsPB.runId.startsWith("BS-") && bsPB.runId === backsolve(init, { target: "payback", compare: "<=", value: 18 }).runId, "同目标同输入 → 反推 Run # 一致", bsPB.runId);
const bsPB2 = backsolve(init, { target: "payback", compare: "<=", value: 18 });
ok(JSON.stringify(bsPB) === JSON.stringify(bsPB2), "反推结果可复算（确定性）");
// 不可达：给出最大可及值与差距
const bsNo = backsolve(init, { target: "payback", compare: "<=", value: 5 });
ok(bsNo.primary.feasible === false && bsNo.globalBest && bsNo.globalBest.param === "laborCostYuanMonth" && near(bsNo.globalBest.best, 600000 / (9000 * 6), 1e-6) && near(bsNo.globalBest.gap, bsNo.globalBest.best - 5, 1e-6), "回本 ≤5 月不可达：全局最好 11.1 月（人工 ≥¥9,000）· 差距 6.1 月", JSON.stringify(bsNo.globalBest));
ok(throws(() => backsolveApplyEvent(bsNo)), "无解时不能生成应用事件（负向对照）");
// 节拍：≤30 min 反推
const bsCyc = backsolve(init, { target: "cycle", compare: "<=", value: 30 });
ok(bsCyc.param === "collectSec" && bsCyc.primary.boundary === 27 && bsCyc.primary.resultAtBoundary <= 30 + bsCyc.tol, "节拍 ≤30 min：单点采集 ≤ 27 s（代入 = 30.0 min）", JSON.stringify(bsCyc.primary));
const envCyc = Object.fromEntries(bsCyc.envelope.map((e) => [e.param, e]));
ok(envCyc.travelSec.boundary === 5 && envCyc.cars.boundary === 31 && envCyc.units.unconstrained === true, "节拍包络：移动定位 ≤5 s · 编组 ≤31 节 · 台数全范围可行", envCyc.travelSec.boundaryDisplay + " / " + envCyc.cars.boundaryDisplay);
ok(bsCyc.satisfiedNow === true, "当前已满足节拍目标（28.07 ≤ 30）");
// 发运日：电池阈值分段函数 + 墙
const bsShip = backsolve(init, { target: "shipDays", compare: "<=", value: 20 });
ok(bsShip.param === "batteryWh" && bsShip.primary.feasible && bsShip.primary.boundary === 1.9 && bsShip.primary.resultAtBoundary === 18, "最早发运 ≤D+20：电池 ≤ 1.9 kWh（2.0 会触发空运 +5 天）", JSON.stringify(bsShip.primary));
ok(bsShip.walls.some((w) => w.gate === "CLEAR" && w.status === "green"), "边界 1.9 kWh 不触发空运限制（绿）");
const s20 = structuredClone(init); setFieldOnState(s20, "batteryWh", 2.0);
ok(shipDaysOf(s20) === 23 && bsShip.primary.resultAtBoundary === 18, "边界紧：2.0 kWh → 23 天 > 20");
const bsShipNo = backsolve(init, { target: "shipDays", compare: "<=", value: 15 });
ok(bsShipNo.primary.feasible === false && bsShipNo.primary.best === 18 && bsShipNo.globalBest.gap === 3, "最早发运 ≤D+15 不可达：最好 18 天 · 差距 3 天");
const bsShipGe = backsolve(init, { target: "shipDays", compare: ">=", value: 23 });
ok(bsShipGe.primary.feasible && bsShipGe.primary.op === ">=" && bsShipGe.primary.boundary === 2.0 && bsShipGe.walls.some((w) => w.gate === "CLEAR" && w.status === "amber"), "发运 ≥D+23：电池 ≥2.0 kWh，并标出会撞 CLEAR 空运墙（琥珀）", JSON.stringify(bsShipGe.walls));
ok(throws(() => backsolve(init, { target: "nope", value: 1 })) && throws(() => backsolve(init, { target: "payback", value: NaN })), "非法目标 / 目标值抛错（负向对照）");
// 应用：带目标校验的 backsolve.apply 事件
const applyEv = backsolveApplyEvent(bsPB);
const logB = new CaseLog(init);
logB.append(applyEv);
ok(logB.state.baseline.manualTeam === 8 && near(targetMetric(logB.state, "payback"), 600000 / (8 * 4200), 1e-6), "应用至案卷：可替代人工数 → 8 人，回本 17.86 月");
ok(applyEv.runId === bsPB.runId && logB.state.prove.appliedBacksolves.length === 1 && logB.state.prove.appliedBacksolves[0].param === "manualTeam", "反推结果写入出处账本（appliedBacksolves + Run #）");
ok(throws(() => applyEvent(init, { ...applyEv, value: 7 })), "applyEvent 强校验：不满足目标的推荐值被拒（负向对照）");
ok(throws(() => applyEvent(init, { ...applyEv, value: 99 })), "applyEvent 强校验：越界值被拒（负向对照）");
ok(logB.verifyReplay().ok && hashState(CaseLog.fromManifest(JSON.parse(JSON.stringify(logB.toManifest()))).state) === hashState(logB.state), "反推应用事件可回放 / 可往返 .manifest");

section("6. X-Ray 耦合图：可达集 = 耦合图（不多不少）· 与联动集一致");
const xrBat = xray(init, "batteryWh");
ok(xrBat.count === 6 && xrBat.gates.join(",") === "PROVE,CLEAR" && xrBat.reachable.map((r) => r.id).join(",") === XRAY_GRAPH.batteryWh.outputs.map((o) => o.id).join(","), "电池可达集 = 耦合图 6 项 / 2 关（PROVE, CLEAR）", `${xrBat.count}/${xrBat.gates}`);
ok(xrBat.blocks === 0 && xray(s20, "batteryWh").blocks >= 1, "电池 2.0 kWh 时阻塞计数增加（空运限制 / CLEAR 黄灯）");
const xrAcc = xray(init, "accuracyAssumedPct");
ok(xrAcc.count === 0 && xrAcc.gates.length === 0 && xrAcc.reachable.length === 0, "识别率假设：影响 0 项 → 不出丝线");
ok(xray(init, "notAField").count === 0, "未知字段：影响 0 项（负向对照）");
ok(Object.values(XRAY_GRAPH).every((g) => new Set(g.outputs.map((o) => o.id)).size === g.outputs.length), "耦合图每个字段无重复输出");
const allVals = allOutputValues(init);
ok(Object.values(XRAY_GRAPH).every((g) => g.outputs.every((o) => o.id in allVals)), "耦合图所有输出 id 都有当前值");
const gateOfOutput = {};
for (const g of Object.values(XRAY_GRAPH)) for (const o of g.outputs) (gateOfOutput[o.id] = gateOfOutput[o.id] || new Set()).add(o.gate);
// 逐字段改一步，比对「实际发生变化的关口」与「X-Ray 预演关口」
const changes = [
  ["batteryWh", 2.0], ["cars", 31], ["collectSec", 40], ["travelSec", 9], ["lidar", true],
  ["unitPriceM", 0.6], ["integrationYuan", 200000], ["laborCostYuanMonth", 6000], ["manualTeam", 8],
  ["units", 2], ["cloudProvider", "alibaba-intl"], ["maintenancePct", 0.15], ["reviewRatePct", 10], ["carsPerDay", 3],
];
let exact = 0;
for (const [id, val] of changes) {
  const s2c = structuredClone(init);
  if (id === "lidar") s2c.product.lidar = val; else setFieldOnState(s2c, id, val);
  const b = allOutputValues(init), a = allOutputValues(s2c);
  const changedGateSet = new Set();
  for (const k of Object.keys(b)) if (b[k] !== a[k]) for (const g of gateOfOutput[k] || []) changedGateSet.add(g);
  const predicted = xrayGates(id);
  const same = predicted.length === changedGateSet.size && predicted.every((g) => changedGateSet.has(g));
  if (same) exact++;
  else console.log("     ·", id, "predicted", predicted.join(","), "actual", [...changedGateSet].join(","));
}
ok(exact === changes.length, `14 个字段的实际联动关口 = X-Ray 预演关口（不多不少）`, `${exact}/${changes.length}`);
// 改电量：实际变化项集合 ⊆ 可达集（6 项内）
const b0 = allOutputValues(init), a0 = allOutputValues(s20);
const changedBat = Object.keys(b0).filter((k) => b0[k] !== a0[k]);
const reachableBat = new Set(xrBat.reachable.map((r) => r.id));
ok(changedBat.every((id) => reachableBat.has(id)) && changedBat.length >= 3, `电池改变的实际变化项全部落在可达集内（${changedBat.length} 项 ⊆ 6 项）`, changedBat.join(","));
// 丝线终点 = xray.reachable，与 app 的受影响关口映射一致
ok(xrayGates("cars").join(",") === "PROVE" && xrayGates("lidar").join(",") === "CLEAR" && xrayGates("acceptance").length === 0, "受影响关口映射：编组→PROVE · LiDAR→CLEAR · 协议→无");

console.log(`\nM2 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
