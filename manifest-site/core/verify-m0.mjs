// M0 verify：事件溯源 / 确定性派生 / .manifest 往返 / 负向对照
// Run: bun core/verify-m0.mjs   (或 node core/verify-m0.mjs，Node 18+)
import {
  SCHEMA, createReferenceCaseState, derive, hashState, CaseLog, mutate, applyEvent,
} from "./case.js";

let pass = 0, fail = 0;
function ok(cond, name, detail = "") {
  if (cond) { pass++; console.log("  ✅", name); }
  else { fail++; console.log("  ❌", name, detail); }
}
function section(t) { console.log("\n" + t); }

section("1. 参考案初始态与确定性派生");
const init = createReferenceCaseState();
const log0 = new CaseLog(init);
const d0 = derive(log0.state);
ok(Math.abs(d0.cycleMin - 28.0667) < 0.01, "29 节节拍 ≈ 28.07 min", d0.cycleMin);
ok(Math.abs(d0.marginMin - 1.9333) < 0.01, "余量 ≈ +1.93 min", d0.marginMin);
ok(d0.proveStatus === "green" && d0.bidStatus === "amber" && d0.clearStatus === "green", "三关初始灯：黄/绿/绿", JSON.stringify([d0.bidStatus, d0.proveStatus, d0.clearStatus]));
ok(d0.airRestricted === false && d0.shipDays === 18, "1.2kWh 不触发空运限制");

section("2. 联动：电池 1.2 → 2.0 kWh（CLEAR 变化，BID/PROVE 不动）");
const log = new CaseLog(init);
const before = hashState(log.state);
const ev1 = mutate(log, "battery.set", { to: 2.0 });
const d1 = derive(log.state);
ok(d1.airRestricted === true && d1.clearStatus === "amber", "电池 >2.0 → CLEAR 空运受限/黄灯");
ok(d1.shipDays === 23, "最早发运 +5 天", d1.shipDays);
ok(d1.obligations.find(o => o.id === "UN383")?.extra === true, "UN38.3 标记为补充义务");
ok(d1.bidStatus === d0.bidStatus && d1.proveStatus === d0.proveStatus, "无关关口状态不变（负向对照）");
ok(hashState(log.stateAt(0)) === before, "事件不修改历史状态");
ok(ev1.from === 1.2 && ev1.to === 2.0, "事件记录前后值");

section("3. 联动：编组 29 → 40 节（PROVE 超时翻红）");
const ev2 = mutate(log, "cars.set", { to: 40 });
const d2 = derive(log.state);
ok(d2.proveStatus === "red" && d2.marginMin < 0, "40 节 → PROVE 红灯/超时", `${d2.cycleMin.toFixed(2)} min, margin ${d2.marginMin.toFixed(2)}`);
ok(d2.airRestricted === true, "CLEAR 仍保持电池限制（不受编组影响）");
const d2cars = derive({ ...log.state, site: { ...log.state.site, cars: 40 } });
ok(Math.abs(d2.cycleMin - d2cars.cycleMin) < 1e-9, "确定性：同输入同输出");

section("4. Rewind：回放到任意事件，哈希与当时记录一致");
const vr = log.verifyReplay();
ok(vr.ok, "verifyReplay 全部一致", JSON.stringify(vr));
ok(log.stateAt(0).product.batteryWh === 1.2 && log.stateAt(0).site.cars === 29, "回看到 #0 = 初始态");
ok(log.stateAt(1).product.batteryWh === 2.0 && log.stateAt(1).site.cars === 29, "回看到 #1 = 仅电池改动");
ok(log.stateAt(2).product.batteryWh === 2.0 && log.stateAt(2).site.cars === 40, "回看到 #2 = 最新态");
ok(hashState(log.stateAt(log.head)) === hashState(log.state), "head 状态哈希自洽");

section("5. .manifest 单文件往返 + 负向对照（篡改检测）");
const manifest = log.toManifest();
ok(manifest.schema === SCHEMA && manifest.events.length === 3 && manifest.hashes.length === 3, "manifest 结构完整");
const round = JSON.parse(JSON.stringify(manifest));
const log2 = CaseLog.fromManifest(round);
ok(hashState(log2.state) === hashState(log.state), "导出 → 导入往返后当前状态哈希一致");
ok(log2.stateAt(1).product.batteryWh === 2.0 && log2.stateAt(1).site.cars === 29, "导入后仍可 Rewind");
ok(log2.verifyReplay().ok, "导入后回放校验通过");
// 负向对照：篡改事件但保留旧哈希 → 必须被拦截
const tampered = JSON.parse(JSON.stringify(manifest));
tampered.events[1].to = 2.4;
let caught = false;
try { CaseLog.fromManifest(tampered); } catch (e) { caught = /哈希/.test(e.message); }
ok(caught, "篡改事件被哈希校验拦截（负向对照）");
// 负向对照：改无关字段 → 派生数字只动该动的
const sOnlyCars = applyEvent(init, { type: "cars.set", to: 40 });
const dOnlyCars = derive(sOnlyCars);
ok(dOnlyCars.airRestricted === false && dOnlyCars.shipDays === 18, "只改编组不触发 CLEAR 变化");

console.log(`\nM0 verify: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
