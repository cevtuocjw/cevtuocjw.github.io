// CEVTUO MANIFEST — M0 活舱单原型（Under10Archive 视觉体系）
// 只用 core/case.js 的确定性内核；这里负责活舱单壳、折页插页、胶片带与动效。
import {
  createReferenceCaseState, CaseLog, derive, mutate, hashState,
  signManifest, verifyManifestSignature,
} from "../core/case.js";
import { createNewCaseState } from "../core/newcase.js";
import { manifestToMarkdown, manifestToCsv, manifestToHtml } from "../core/export.js";
import { sha256Hex } from "../core/sha256.js";
import {
  lintTender, bidSummary, effectiveStatus, canSetStatus, aiProposals, clarificationFromFinding,
  findClarification, CLAR_NEXT, CLAR_CN, STATUSES, STATUS_CN,
} from "../core/bid.js";
import {
  clearView, clearDiff, WHATIF_LABELS, whatifOf, CLEAR_RULESET,
} from "../core/clear.js";
import { provenanceLedger, evidenceCounts, provenanceChains } from "../core/prov.js";
import {
  STORM_CARDS, redTeam, redTeamClarificationEvent, redTeamNoteEvent,
  PAYBACK_LIMIT_MONTHS, SHIP_DEADLINE_DAYS,
} from "../core/redteam.js";
import { diffStates } from "../core/twins.js";
import { dossierAudit, privacyScan } from "../core/dossier.js";
import { t as trKey, LANGS, translateZhToEn } from "../core/i18n.js";
import { seedCaseLaw, matchPrecedents, precedentText, precedentFromManifest } from "../core/caselaw.js";
import {
  MODEL, simulateRun, cycleModel, economicsOf, shipDaysOf, collectSecOf, travelSecOf,
  assumptionLedger, FIELDS, getFieldValue, setFieldOnState, fieldEventFor, fmtFieldValue, fmtClock,
  CLOUD_MAPPINGS, tornado,
  acceptanceTargets, acceptanceProtocol,
  backsolve, backsolveApplyEvent, TARGETS,
  XRAY_GRAPH, xray, xrayGates, GATE_TO_LOWER,
} from "../core/prove.js";

const app = document.getElementById("app");
const foldoutEl = document.getElementById("foldout");
const drawerEl = document.getElementById("provDrawer");

let log = new CaseLog(createReferenceCaseState());
let view = "rack";          // 'rack' | 'sheet'
let replayIdx = log.head;
let foldout = null;         // null | 'bid' | 'prove' | 'clear' | 'dossier'
let theme = "light";
let lang = (() => { try { return localStorage.getItem("cevtuo.lang") || "zh"; } catch { return "zh"; } })();
let plainMode = (() => { try { return localStorage.getItem("cevtuo.plain") === "1"; } catch { return false; } })();
// 卷宗架：分发 / 展示默认带参考案（脱敏示例）直接展示；可随时「拆卸」回空架并记住选择。
// URL 覆盖：?sample=1 强制带案例展示（分发页链接），?empty=1 强制空卷宗架展示。
let shelfEmpty = (() => {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get("empty") === "1") return true;
    if (q.get("sample") === "1") return false;
    return localStorage.getItem("cevtuo.shelf") === "empty";
  } catch { return false; }
})();
let twinExternal = null;       // 外部 .manifest 双卷 [{label, state}]
let twinExternalMode = false;
let newCaseDraft = { tenderText: "" };
let pendingAiRequest = false;
let lastFocusBeforeDrawer = null;
let foldCloseTimer = null;
let enterTimer = null;
let routeToken = 0;
const WS_KEY = "cevtuo.workspace.v1";
let workspace = { activeId: null, cases: [] };
function readWorkspace() {
  try {
    const raw = JSON.parse(localStorage.getItem(WS_KEY) || "null");
    if (raw && Array.isArray(raw.cases)) return { activeId: raw.activeId || null, cases: raw.cases.filter((c) => c && c.manifest && c.id).slice(0, 8) };
  } catch {}
  return { activeId: null, cases: [] };
}
function persistWorkspace() {
  if (!log || shelfEmpty) return;
  try {
    const m = log.toManifest();
    const id = log.initial.meta.caseId;
    const entry = { id, title: m.state.meta?.title || id, updatedAt: new Date().toISOString(), manifest: m };
    workspace.cases = [entry, ...(workspace.cases || []).filter((c) => c.id !== id)].slice(0, 8);
    workspace.activeId = id;
    try { localStorage.setItem(WS_KEY, JSON.stringify(workspace)); }
    catch {
      // 配额不足：移除最旧的非当前案卷后重试
      while (workspace.cases.length > 1) {
        workspace.cases = [entry, ...workspace.cases.filter((c) => c.id !== id).slice(0, -1)];
        try { localStorage.setItem(WS_KEY, JSON.stringify(workspace)); break; } catch {}
      }
    }
  } catch {}
}
function initWorkspace() {
  workspace = readWorkspace();
  if (shelfEmpty) return;
  const active = workspace.cases.find((c) => c.id === workspace.activeId) || workspace.cases[0];
  if (!active) return;
  try {
    const imported = CaseLog.fromManifest(active.manifest);
    log = imported; replayIdx = 0;
  } catch {}
}
function resetCaseUiState() {
  replayIdx = 0; twinSeq = null; twinArchive = false; twinExternal = null; twinExternalMode = false;
  dossierStamp = null; lastClearDelta = null; proveAb = null; lastChange = null; foldout = null;
}
function bytesToBase64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function openCaseLawDrawer() {
  ensureDrawerBackdrop();
  const rows = localPrecedents.map((m, i) => {
    const st = m.state || {};
    const bad = privacyScan(m);
    return `<div class="ws-row cl-row" data-search="${esc(((st.meta?.title || "") + " " + (st.meta?.caseId || "") + " " + (m.exportedAt || "")).toLowerCase())}">
      <div class="ws-main"><b class="serif">${esc(st.meta?.title || st.meta?.caseId || "历史卷 " + (i + 1))}</b>
        <p class="serif-sm dim">${esc(st.meta?.caseId || "—")} · ${esc(m.exportedAt || "—")} · ${bad.length ? `<span class="chip sig">含受限标识 ${esc(bad.join("/"))}</span>` : '<span class="chip verify">脱敏检查通过</span>'}</p></div>
      <div class="ws-acts"><button class="prov-btn display" data-act="cl-del" data-idx="${i}">删除</button></div>
    </div>`;
  }).join("");
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">CASE LAW / 先例库管理</div><h3 class="serif">本机历史先例（${localPrecedents.length}/6）</h3><div class="display prov-val tabular">只读参考</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="key-form">
      <label class="serif-sm">搜索标题 / 编号 / 日期
        <input id="clSearch" class="key-input" placeholder="输入关键词过滤…" autocomplete="off" spellcheck="false">
      </label>
      <div class="key-actions">
        <label class="fbtn display">导入 .manifest 作为先例<input type="file" id="clImport" accept=".manifest,.json,application/json" multiple hidden></label>
        <button class="prov-btn display" data-act="cl-clear" ${localPrecedents.length ? "" : "disabled"}>清空历史</button>
      </div>
      <p class="prov-note serif-sm">新增先例先经隐私闸门扫描受限标识；只存本机 localStorage（最多 6 份），不随 .manifest 导出。内置 2 份脱敏先例始终可用。</p>
    </div>
    <div class="ws-list">${rows || '<p class="serif-sm dim">暂无本机历史先例。导出一次 .manifest 或导入历史文件即可加入。</p>'}</div>`;
  showDrawer();
}
function openWorkspaceDrawer() {
  ensureDrawerBackdrop();
  const rows = workspace.cases.map((c) => {
    const mm = c.manifest?.state?.meta || {};
    const ev = c.manifest?.events?.length || 0;
    return `<div class="ws-row">
      <div class="ws-main"><b class="serif">${esc(c.title || mm.title || c.id)}</b>
        <p class="serif-sm dim">${esc(c.id)} · 事件 ${ev} · ${esc((c.updatedAt || "").slice(0, 16).replace("T", " "))}${workspace.activeId === c.id ? " · 当前" : ""}</p></div>
      <div class="ws-acts">
        <button class="prov-btn display" data-act="ws-open" data-id="${esc(c.id)}">打开</button>
        <button class="prov-btn display" data-act="ws-dup" data-id="${esc(c.id)}">复制</button>
        <button class="prov-btn display" data-act="ws-del" data-id="${esc(c.id)}">删除</button>
      </div>
    </div>`;
  }).join("");
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">WORKSPACE / 本机案卷库</div><h3 class="serif">最近案卷（${workspace.cases.length}/8）</h3><div class="display prov-val tabular">自动保存</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="ws-list">${rows || '<p class="serif-sm dim">本机还没有保存的案卷。新建案卷或载入参考案后会自动保存到本机。</p>'}</div>
    <div class="key-actions">
      <button class="prov-btn display" data-act="new-case">新建案卷</button>
      <button class="prov-btn display" data-act="open-manifest">打开 .manifest</button>
    </div>
    <input type="file" id="openManifest" accept=".manifest,application/json" hidden>
    <p class="prov-note serif-sm">工作区仅保存在本机浏览器 localStorage（最多 8 份）；密钥、Keychain 与 AI 配置不写入 .manifest。跨机器请导出 / 打开 .manifest。</p>`;
  showDrawer();
}
function switchWorkspaceCase(id) {
  const entry = workspace.cases.find((c) => c.id === id);
  if (!entry) return;
  try {
    persistWorkspace();
    workspace = readWorkspace();
    const target = workspace.cases.find((c) => c.id === id) || entry;
    log = CaseLog.fromManifest(target.manifest);
    shelfEmpty = false;
    try { localStorage.setItem("cevtuo.shelf", "case"); } catch {}
    workspace.activeId = id;
    try { localStorage.setItem(WS_KEY, JSON.stringify(workspace)); } catch {}
    resetCaseUiState(); closeDrawer();
    go("#/case");
    toast(`已打开案卷 · ${log.state.meta.title}`);
  } catch (e) { toast("打开失败：" + e.message); }
}
function duplicateWorkspaceCase(id) {
  const entry = workspace.cases.find((c) => c.id === id);
  if (!entry) return;
  try {
    const src = CaseLog.fromManifest(entry.manifest);
    const st = structuredClone(src.state);
    const nid = st.meta.caseId + "-copy-" + String(Date.now()).slice(-4);
    st.meta.caseId = nid;
    st.meta.title = (st.meta.title || entry.title) + "（副本）";
    const copy = new CaseLog(st, src.events[0].ts, "复制自 · " + (entry.title || entry.id));
    const m = copy.toManifest();
    workspace.cases = [{ id: nid, title: st.meta.title, updatedAt: new Date().toISOString(), manifest: m }, ...workspace.cases].slice(0, 8);
    try { localStorage.setItem(WS_KEY, JSON.stringify(workspace)); } catch {}
    openWorkspaceDrawer();
    toast("已复制案卷");
  } catch (e) { toast("复制失败：" + e.message); }
}
function deleteWorkspaceCase(id) {
  workspace.cases = workspace.cases.filter((c) => c.id !== id);
  const wasActive = workspace.activeId === id;
  if (wasActive) workspace.activeId = workspace.cases[0]?.id || null;
  try { localStorage.setItem(WS_KEY, JSON.stringify(workspace)); } catch {}
  if (wasActive && log?.initial?.meta?.caseId === id) {
    if (workspace.cases.length) { switchWorkspaceCase(workspace.cases[0].id); return; }
    shelfEmpty = true;
    try { localStorage.setItem("cevtuo.shelf", "empty"); } catch {}
    closeDrawer();
    log = new CaseLog(createReferenceCaseState());
    resetCaseUiState();
    go("#/");
    toast("案卷已删除 · 回到空卷宗架");
    return;
  }
  openWorkspaceDrawer();
  toast("案卷已删除");
}
function openNewCaseDrawer() {
  ensureDrawerBackdrop();
  newCaseDraft = { tenderText: "" };
  const v = (id) => document.getElementById(id)?.value || "";
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">NEW CASE / 新建案卷</div><h3 class="serif">建立空白案卷</h3><div class="display prov-val tabular">结构化输入</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="nc-form">
      <label class="serif-sm">案卷标题<input id="ncTitle" class="key-input" value="新出海案卷" autocomplete="off"></label>
      <div class="nc-grid">
        <label class="serif-sm">产品名称<input id="ncProduct" class="key-input" value="巡检机器人" autocomplete="off"></label>
        <label class="serif-sm">市场名称<input id="ncMarket" class="key-input" value="马来西亚" autocomplete="off"></label>
        <label class="serif-sm">电池容量 kWh<input id="ncBattery" class="key-input" type="number" step="0.1" min="0.4" max="6" value="1.2"></label>
        <label class="serif-sm">设备单价 百万元<input id="ncPrice" class="key-input" type="number" step="0.01" min="0.01" value="0.48"></label>
        <label class="serif-sm">当地月人工 ¥<input id="ncLabor" class="key-input" type="number" step="100" min="1" value="4200"></label>
        <label class="serif-sm">编组（节）<input id="ncCars" class="key-input" type="number" step="1" min="1" max="120" value="29"></label>
        <label class="serif-sm">投标截止<input id="ncDeadline" class="key-input" type="date" value="2027-06-30"></label>
        <label class="serif-sm">标书名称/编号<input id="ncTenderRef" class="key-input" value="客户 RFP" autocomplete="off"></label>
      </div>
      <label class="serif-sm">RFP 条款文本文件（.txt / .md，每行条款如「3.4 ...」；可选）<input id="ncTenderFile" type="file" accept=".txt,.md,.text,text/plain"></label>
      <p class="serif-sm dim" id="ncTenderHint">未选择文件：将建立 0 条款案卷，可在 BID 中后续补条。</p>
      <div class="key-actions">
        <button class="prov-btn display" data-act="nc-create">创建案卷</button>
        <button class="prov-btn display" data-act="close-drawer">取消</button>
      </div>
      <p class="prov-note serif-sm">创建后会写入本机工作区并自动保存；确定性内核（DES / 经济账本 / CLEAR 规则库）立即对它重算。AI 建议仍需人工确认。</p>
    </div>`;
  showDrawer();
}
function createCaseFromDrawer() {
  const val = (id) => document.getElementById(id)?.value ?? "";
  try {
    const st = createNewCaseState({
      title: val("ncTitle"), productName: val("ncProduct"), marketName: val("ncMarket"),
      batteryWh: Number(val("ncBattery")), unitPriceM: Number(val("ncPrice")),
      laborCostYuanMonth: Number(val("ncLabor")), cars: Number(val("ncCars")),
      deadline: val("ncDeadline"), tenderRef: val("ncTenderRef"), tenderText: newCaseDraft.tenderText,
      createdAt: new Date().toISOString(), verifiedOn: new Date().toISOString().slice(0, 10),
      stamp: new Date().toISOString().slice(0, 10).replace(/-/g, ""),
    });
    log = new CaseLog(st, new Date().toISOString(), "新建案卷");
    shelfEmpty = false;
    try { localStorage.setItem("cevtuo.shelf", "case"); } catch {}
    resetCaseUiState();
    closeDrawer();
    persistWorkspace();
    go("#/case");
    toast(`已创建案卷 · ${st.meta.title} · ${st.tender.clauses.length} 条款`);
  } catch (e) { toast(e.message); }
}
const T = (key, vars) => trKey(lang, key, vars);
const lz = (text) => (lang === "en" ? translateZhToEn(text) : text);
function localizeEnDom(root = document.body) {
  if (lang !== "en" || !root) return;
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
      return /[\u4e00-\u9fff]/.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) n.nodeValue = translateZhToEn(n.nodeValue);
  root.querySelectorAll?.("[title],[aria-label],[placeholder]").forEach((el) => {
    for (const a of ["title", "aria-label", "placeholder"]) {
      const v = el.getAttribute(a);
      if (v && /[\u4e00-\u9fff]/.test(v)) el.setAttribute(a, translateZhToEn(v));
    }
  });
}
function localizeUi() { if (lang === "en") localizeEnDom(document.body); }
// Case Law：内置脱敏先例 + 本机导出的历史案卷（localStorage，最近 6 份）
let localPrecedents = (() => {
  try { return JSON.parse(localStorage.getItem("cevtuo.precedents") || "[]"); } catch { return []; }
})();
function allPrecedents() {
  return [...seedCaseLaw(), ...localPrecedents.map((m, i) => precedentFromManifest(m, m.state?.meta?.title ? `${m.state.meta.title}（本机历史）` : `本机历史 ${i + 1}`))];
}
let ghosts = {};            // key -> { old, timer }
let lastChange = null;      // { chips, affected }
let proveAnim = null;
let toastTimer = null;
let stripTimer = null;
let foldoutShown = null;
let justEntered = false;
// M2 · PROVE 状态（预览不改案卷，松手才落事件）
let proveSimCache = null;
let proveLastSimKey = null;
let lastClearDelta = null;     // M3：最近一次改动对 CLEAR 的精确差异
let proveReplayT = 0;
let provePlaying = false;
let proveSpeed = 1;
let proveAckWait = false;
let provePauseWait = null;
let proveAb = null;            // A 跑摘要（A/B 叠影）
let forgePreview = null;       // { confidence, marginPct } 预览
let forgeTargetIdx = 0;
let tornadoMetric = "payback";
let bsSel = null;              // { target, compare, value, param }
let xrayActive = null;         // { field, sourceEl, previewState, dragging }
let xrayPreview = null;        // 拖滑块时的预演状态（不改案卷）
let xrayHoldTimer = null;
let xrayLayer = null;
let xrayAltHover = false;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const isReviewing = () => replayIdx !== log.head;
const activeState = () => log.stateAt(replayIdx);
const activeDerive = () => derive(activeState());
const fmtSec = (sec) => {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
};

/* ================= HOME · 卷宗架（封面） ================= */
function renderEmptyRack() {
  app.innerHTML = `
  <div class="home empty-shelf" id="home">
    <section class="home-left">
      <div class="hl-top">
        <div class="logo-display">CEVTUO<br>MANIFEST</div>
        <p class="lead serif">${T("rack.lead")}</p>
      </div>
      <div class="hl-bottom">
        <div class="statline"><span class="display tabular" id="homeStat">00 CASE · 03 GATES · EMPTY</span><span class="display tabular accent">—</span></div>
        <p class="note serif">空卷宗架 · 示例案卷可随时载入或拆卸 · 用户案卷由 .manifest 载入</p>
        <div class="cover-links">
          <button class="uk-link display" data-act="new-case">New case</button>
          <button class="uk-link display" data-act="open-workspace">本机案卷</button>
          <button class="uk-link display" data-act="lang">${T("nav.lang")}</button>
          <button class="uk-link display" data-act="plain">${plainMode ? "Paper" : "Plain"}</button>
          <button class="uk-link display" data-act="theme">${theme === "light" ? "Dark" : "Light"}</button>
          <a class="uk-link display" href="/distribution/">Distribution</a>
        </div>
      </div>
    </section>
    <section class="home-right empty-shelf">
      <h2 class="hr-title display">CASE : —</h2>
      <div class="hr-sub serif-lg"><p>空卷宗架</p></div>
      <p class="hr-desc serif">载入示例案卷，或打开一份 .manifest。</p>
      <div class="empty-actions">
        <button class="uk-link display" data-act="load-sample">载入参考案（示例）</button>
        <button class="uk-link display" data-act="open-manifest">打开 .manifest</button>
        ${workspace.cases.length ? `<button class="uk-link display" data-act="open-workspace">本机案卷（${workspace.cases.length}）</button>` : ""}
      </div>
      <input type="file" id="openManifest" accept=".manifest,application/json" hidden>
      <div class="hr-foot">
        <div class="credits serif-sm">读标 / 推演 / 通关 · 数据对应 · 出处可查</div>
      </div>
    </section>
  </div>`;
}

function renderRack() {
  if (shelfEmpty) { renderEmptyRack(); return; }
  const s = log.state;
  const d = derive(s);
  const bsum = bidSummary(s);
  const statusWord = (st) => (st === "green" ? "通过" : st === "amber" ? "有缺口" : "阻塞");
  app.innerHTML = `
  <div class="home" id="home">
    <section class="home-left">
      <div class="hl-top">
        <div class="logo-display">CEVTUO<br>MANIFEST</div>
        <p class="lead serif">${T("rack.lead")}</p>
      </div>
      <div class="hl-bottom">
        <div class="statline"><span class="display tabular" id="homeStat">01 CASE · 03 GATES · ${String(d.obligations.length).padStart(2, "0")} OBLIGATIONS</span><span class="display tabular accent">D+${d.shipDays}</span></div>
        <p class="note serif">CEVTUO MANIFEST is a local-first embodied export workbench. 参考案：铁路货场车体智能巡检（脱敏）· 改编组、电池或拖动底部胶片带，看三关联动。</p>
        <div class="cover-links">
          <button class="uk-link display" data-act="new-case">New case</button>
          <button class="uk-link display" data-act="open-workspace">本机案卷</button>
          <button class="uk-link display" data-act="lang">${T("nav.lang")}</button>
          <button class="uk-link display" data-act="plain">${plainMode ? "Paper" : "Plain"}</button>
          <button class="uk-link display" data-act="eject-case">拆卸案例</button>
          <button class="uk-link display" data-act="theme">${theme === "light" ? "Dark" : "Light"}</button>
          <a class="uk-link display" href="/distribution/">Distribution</a>
        </div>
      </div>
    </section>
    <section class="home-right" data-act="open-case" role="button" tabindex="0" aria-label="抽出参考案卷">
      <h2 class="hr-title display">CASE : 01</h2>
      <div class="hr-sub serif-lg"><p>CEVTUO MANIFEST <em>presents</em></p><p>‘铁路货场车体智能巡检’</p></div>
      <p class="hr-desc serif">${T("rack.desc")}</p>
      <ul class="hr-names display">
        <li>BID 读标 <span class="name-st">${esc(bsum.verdict)}</span></li>
        <li>PROVE 推演 <span class="name-st">${statusWord(d.proveStatus)}</span></li>
        <li>CLEAR 通关 <span class="name-st">${statusWord(d.clearStatus)}</span></li>
      </ul>
      <div class="hr-meta serif-lg">
        <p>轮式巡检机器人 R-1 · 马来西亚</p>
        <p>参考 RFP（脱敏）· 截止 2027-01-18</p>
        <p class="serif-sm">电池 ${s.product.batteryWh} kWh — 编组 ${s.site.cars} 节 — 整列节拍 ${d.cycleMin.toFixed(1)} min</p>
      </div>
      <div class="hr-foot">
        <div class="credits serif-sm">${T("rack.click")}<br>Status：BID ${statusWord(d.bidStatus)} / PROVE ${statusWord(d.proveStatus)} / CLEAR ${statusWord(d.clearStatus)}<br>Ruleset ${esc(s.meta.ruleset)} · 事件 ${log.events.length}</div>
        <span class="uk-link display">${T("rack.extract")}</span>
      </div>
      <span class="spine-peek" aria-hidden="true"></span>
    </section>
  </div>`;
}

/* ================= SHEET · 活舱单 ================= */
function ghostHtml(key) {
  const g = ghosts[key];
  return g ? `<span class="ghost" title="改动前的值">${esc(g.old)}</span>` : "";
}
const rollCls = (key) => (ghosts[key] ? " roll" : "");

function statusText(gate, d) {
  if (gate === "bid") return T("verdict.bid." + d.bidStatus);
  if (gate === "prove") return T("verdict.prove." + d.proveStatus);
  return T("verdict.clear." + d.clearStatus);
}
function subText(gate, d) {
  if (gate === "bid") { const b = bidSummary(activeState()); return `${b.unresolved} 未决`; }
  if (gate === "prove") return `${d.marginMin >= 0 ? "+" : "−"}${Math.abs(d.marginMin).toFixed(1)} min`;
  const flagN = d.clearFlags ? d.clearFlags.conflict + d.clearFlags.unverified : 0;
  return (d.airRestricted ? "空运受限" : "无阻塞") + (flagN ? ` · ${flagN} 待核验` : "");
}

function posterHtml(s, d) {
  const n = Math.min(s.site.cars, 44);
  const cars = Array.from({ length: n }, (_, i) => `<i class="pr-car${i === 0 ? " first" : ""}"></i>`).join("");
  return `
  <button class="poster" data-act="gate" data-gate="prove" aria-label="展开 PROVE 推演">
    <div class="poster-top">
      <span class="display xs">RUN POSTER / 推演</span>
      <span class="display xs">${s.site.cars} 节 · 每端 ${s.site.imagesPerEnd} 图 + ≥${s.site.videoSec}s</span>
    </div>
    <div class="poster-main">
      <div class="poster-clock display tabular" data-out="o_cycle">${fmtSec(d.cycleSec)}</div>
      <div class="poster-right">
        <p class="serif-lg">整列节拍 ${d.cycleMin.toFixed(1)} min</p>
        <p class="serif-sm">${d.proveStatus === "green" ? `限制 30:00 · 余量 +${d.marginMin.toFixed(1)} min` : `限制 30:00 · 超时 ${(-d.marginMin).toFixed(1)} min`}</p>
      </div>
    </div>
    <div class="poster-rail">${cars}</div>
    <div class="poster-foot">
      <span class="display xs">电池 ${s.product.batteryWh} kWh · 续航 ${fmt1(d.batteryRuntimeH)} h · 回本 ${d.paybackMonths.toFixed(1)} 月</span>
      <span class="display xs">展开 PROVE →</span>
    </div>
  </button>`;
}

function renderSheet() {
  const s = activeState();
  const d = activeDerive();
  const bsum = bidSummary(s);
  const review = isReviewing();
  const rv = review ? `<span class="fs-review display">回看 #${replayIdx} · 只读</span>` : "";
  const ticks = log.events.map((e, i) => {
    const p = log.events.length === 1 ? 0 : (i / (log.events.length - 1)) * 100;
    const major = e.type !== "case.init" ? "major" : "";
    const h = e.type === "case.init" ? 9 : 15;
    return `<i class="fs-tick ${major}" style="left:${p}%;height:${h}px" title="#${e.seq} ${esc(e.label || e.type)}"></i>`;
  }).join("");

  const evItems = [
    { k: "出处", v: d.evidence.sources, cls: "" },
    { k: "假设", v: d.evidence.assumptions, cls: "warn" },
    { k: "待核验", v: d.evidence.unverified, cls: "warn" },
    { k: "AI", v: d.evidence.aiPending, cls: "" },
  ].map((c) => `<button class="ev-btn display ${c.cls}" data-act="ev-chip" data-kind="${c.k}" title="证据表">${c.k} ${c.v}</button>`).join("");

  const changeChips = lastChange ? lastChange.chips.map((c) => `<span class="cs-chip ${c.kind || ""}">${esc(c.text)}</span>`).join("") : "";

  app.innerHTML = `
  <div class="page-root ${justEntered ? "entering" : ""}">
    <div class="spine-col" aria-hidden="true"><i class="s-black"></i><i class="s-accent"></i></div>
    <div class="page-sheet">
      <header class="masthead">
        <div class="mast-left">
          <button class="back-btn display" data-act="back-rack" title="返回封面（Esc）">${T("nav.cover")}</button>
          <span class="brand display">CEVTUO MANIFEST</span>
        </div>
        <nav class="spine-nav" id="spine" aria-label="三关与时间脊">
          <button class="nav-gate display ${d.bidStatus}" data-act="gate" data-gate="bid"><i class="lamp"></i>${T("gate.bid")} <span class="gs">${subText("bid", d)}</span></button>
          <span class="slash display">/</span>
          <button class="nav-gate display ${d.proveStatus}" data-act="gate" data-gate="prove"><i class="lamp"></i>${T("gate.prove")} <span class="gs">${subText("prove", d)}</span></button>
          <span class="slash display">/</span>
          <button class="nav-gate display ${d.clearStatus}" data-act="gate" data-gate="clear"><i class="lamp"></i>${T("gate.clear")} <span class="gs">${subText("clear", d)}</span></button>
          <span class="slash display">/</span>
          <button class="nav-gate display" data-act="gate" data-gate="dossier"><i class="lamp solid"></i>${T("gate.dossier")}</button>
        </nav>
        <div class="mast-right">
          <div class="ev" aria-label="证据表">${evItems}</div>
          <button class="uk-link sm display" data-act="gate" data-gate="redteam">${T("nav.redteam")}</button>
          <button class="uk-link sm display" data-act="open-twins">${T("nav.twins")}</button>
          <button class="uk-link sm display" data-act="lang">${T("nav.lang")}</button>
          <button class="uk-link sm display" data-act="plain">${plainMode ? "Paper" : "Plain"}</button>
          <button class="uk-link sm display" data-act="key">AI Key</button>
          <button class="uk-link sm display" data-act="open-workspace" title="本机案卷库">案卷库</button>
          <button class="uk-link sm display" data-act="eject-case" title="拆卸本案，回到空卷宗架">拆卸</button>
          <button class="uk-link sm display" data-act="theme">${theme === "light" ? "Dark" : "Light"}</button>
          <button class="uk-link sm display" data-act="gate" data-gate="dossier">${T("nav.export")}</button>
        </div>
      </header>

      <div class="page-inner">
        <section class="intro-grid">
          <aside class="intro-left">
            <h1 class="case-title serif">${esc(s.meta.title)}</h1>
            <div class="meta-rows serif-md">
              <p>产品 — ${esc(s.product.name)} · 电池 ${s.product.batteryWh} kWh</p>
              <p>市场 — ${esc(s.market.name)} <span class="tag verify">已核验 ${esc(s.market.verifiedOn)}</span></p>
              <p>标书 — ${esc(s.tender.ref)} · ${(s.tender.clauses || []).length} 条款 · 截止 ${esc(s.tender.deadline)}</p>
              <p>规则库 — ${esc(s.meta.ruleset)} · 事件 ${log.events.length}</p>
            </div>
            <p class="tiny serif-sm">参考案 · 脱敏 · 顶栏 <em>BID / PROVE / CLEAR / 案卷</em> 或左侧大字 = 折页入口 · 底部胶片带 = 时间倒带 · <em>← 封面</em> 或 Esc 返回 · 浏览器返回键可用</p>

            <ul class="verdict-list display">
              <li class="${bsum.status}"><button data-act="gate" data-gate="bid">BID ${statusText("bid", d)}<span>读标 · ${bsum.unresolved} 未决 · ${bsum.partial} 部分</span></button></li>
              <li class="${d.proveStatus}"><button data-act="gate" data-gate="prove">PROVE ${statusText("prove", d)}<span>整列 ${d.cycleMin.toFixed(1)} min</span></button></li>
              <li class="${d.clearStatus}"><button data-act="gate" data-gate="clear">CLEAR ${statusText("clear", d)}<span>最早发运 D+${d.shipDays}</span></button></li>
            </ul>

            <div class="side-block">
              <h3 class="block-title display">LINT / 体检书签</h3>
              <button class="lint-book red" data-act="gate" data-gate="bid"><i></i><span>SL-02 端到端 ≤10ms 与链路不符</span></button>
              <button class="lint-book amber" data-act="gate" data-gate="bid"><i></i><span>SL-03 ≥1TB/天 × 30 天存储账</span></button>
              <button class="lint-book grey" data-act="gate" data-gate="bid"><i></i><span>SL-01 识别率缺样本量口径</span></button>
            </div>

            <div class="side-block">
              <h3 class="block-title display">MARGIN AI / 页边批注</h3>
              <p class="ai-note serif-sm"><span class="tag">待确认</span>「≤10ms」建议拆成边缘推理时延与端到端时延两项。</p>
            </div>

            <div class="side-block">
              <h3 class="block-title display">CASE LAW / 先例</h3>
              ${(() => {
                const pm = matchPrecedents(s, allPrecedents());
                const sample = precedentText(pm, "clauses", "c04") || precedentText(pm, "obligations", "UN383") || "";
                return `<p class="serif-sm">匹配 ${pm.total} 条先例 · 历史 ${allPrecedents().length} 卷（悬停 BID 条款 / CLEAR 站点看先例纸条）</p>${sample ? `<p class="ai-note serif-sm" data-prec="clause" data-prec-id="c04">${esc(sample)}</p>` : ""}<button class="more display" data-act="caselaw-manage">管理先例库（${localPrecedents.length}）→</button>`;
              })()}
            </div>

            <div class="side-block">
              <h3 class="block-title display">EVIDENCE / 证据栏</h3>
              <div class="ev-line"><span class="serif-md">RFP p.12 §3.4</span><span class="display xs muted">A-01 人工成本 — 假设</span></div>
              <div class="ev-line"><span class="serif-md">规则 CL-042</span><span class="display xs muted">A-03 复核率 5% — 假设</span></div>
              <div class="ev-line"><span class="serif-md">官方来源 · 核验 2026-12-01</span><span class="display xs muted">A-07 识别率 — 假设</span></div>
            </div>
          </aside>

          <div class="intro-right">
            ${posterHtml(s, d)}

            <div class="rows">
              <div class="row">
                <div class="rn display">01</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">PRODUCT</span><span class="rname serif">标的</span></div>
                  <div class="fieldline">
                    <span class="val serif">${esc(s.product.name)}</span>
                    <span class="chip input">输入</span>
                  </div>
                  <div class="fieldline">
                    <span class="k serif">电池容量</span>
                    <span class="val big serif${rollCls("battery")}" data-xray="batteryWh" title="按住 600ms 或按住 ⌥ 看影响面">${esc(s.product.batteryWh)}<span class="unit">kWh</span></span>
                    ${ghostHtml("battery")}
                    <span class="stepper">
                      <button class="display" data-act="batt-dec" ${review || s.product.batteryWh <= 0.8 ? "disabled" : ""} aria-label="电池减 0.2">−</button>
                      <span class="cur display">${Number(s.product.batteryWh).toFixed(1)}</span>
                      <button class="display" data-act="batt-inc" ${review || s.product.batteryWh >= 2.4 ? "disabled" : ""} aria-label="电池加 0.2">+</button>
                    </span>
                    <button class="chip rule" data-act="prov" data-chain="battery">CL-demo-battery · ≥2.0 kWh 触发空运限制</button>
                  </div>
                  <div class="fieldline">
                    <span class="k serif">单班续航</span>
                    <span class="val serif${rollCls("runtime")}" data-out="o_runtime">${fmt1(d.batteryRuntimeH)}<span class="unit">h</span></span>
                    <span class="chip${d.airRestricted ? " sig" : " input"}" data-out="o_air">${d.airRestricted ? "空运受限：UN38.3 · MSDS 补件" : "空运无附加限制"}</span>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="rn display">02</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">MARKET</span><span class="rname serif">市场</span></div>
                  <div class="fieldline">
                    <span class="val serif">${esc(s.market.name)}</span>
                    <span class="chip verify">已核验 ${esc(s.market.verifiedOn)}</span>
                    <span class="chip assume">A-01 当地人工 ¥${s.market.laborCostYuanMonth}/月</span>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="rn display">03</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">SITE</span><span class="rname serif">现场</span></div>
                  <div class="fieldline">
                    <span class="k serif">编组</span>
                    <span class="val big serif${rollCls("cycle")}" data-xray="cars" title="按住 600ms 或按住 ⌥ 看影响面">${s.site.cars}<span class="unit">节</span></span>
                    <span class="stepper">
                      <button class="display" data-act="cars-dec" ${review || s.site.cars <= 12 ? "disabled" : ""} aria-label="编组减 1">−</button>
                      <span class="cur display">${s.site.cars}</span>
                      <button class="display" data-act="cars-inc" ${review || s.site.cars >= 48 ? "disabled" : ""} aria-label="编组加 1">+</button>
                    </span>
                    <span class="chip input">每端 ${s.site.imagesPerEnd} 图 + ≥${s.site.videoSec}s 视频</span>
                    <span class="chip input" data-xray="collectSec" title="按住 600ms 或按住 ⌥ 看影响面">单点采集 ${collectSecOf(s)}s</span>
                    <span class="chip input" data-xray="travelSec" title="按住 600ms 或按住 ⌥ 看影响面">移动 ${travelSecOf(s)}s</span>
                    <span class="chip input">置信度 &lt;${s.site.confidenceThreshold}% 转人工复核</span>
                  </div>
                  <div class="fieldline">
                    <span class="k serif">整列节拍</span>
                    <span class="val big serif${rollCls("cycle")}" data-out="o_cycle">${d.cycleMin.toFixed(1)}<span class="unit">min</span></span>
                    ${ghostHtml("cycle")}
                    <button class="chip rule" data-act="prov" data-chain="cycle">SIM-01 · 60 + N × 2 × 28s</button>
                    <span class="chip ${d.proveStatus === "green" ? "verify" : "sig"}" data-out="o_provestatus">${d.proveStatus === "green" ? `达标 · 余量 +${d.marginMin.toFixed(1)} min` : `超时 ${(-d.marginMin).toFixed(1)} min`}</span>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="rn display">04</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">TENDER</span><span class="rname serif">标书</span></div>
                  <div class="fieldline">
                    <span class="val serif">${esc(s.tender.ref)}</span>
                    <button class="chip rfp" data-act="prov" data-chain="ship">${(s.tender.clauses || []).length} 条款 · RFP p.12 §3.4</button>
                    <span class="chip assume">未决 ${bsum.unresolved}</span>
                    <span class="chip input">部分 ${bsum.partial}</span>
                    <span class="chip input">澄清 ${bsum.clarifications}</span>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="rn display">05</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">VERDICTS</span><span class="rname serif">三关裁决</span></div>
                  <div class="verdicts">
                    <div class="vline ${bsum.status}"><span class="vn display">BID</span><span class="vt serif">${statusText("bid", d)}</span><span class="vs serif-sm">${bsum.comply} 符合 · ${bsum.partial} 部分 · ${bsum.unresolved} 待定 · ${bsum.clarifications} 澄清</span><button class="more display" data-act="gate" data-gate="bid">展开 →</button></div>
                    <div class="vline ${d.proveStatus}"><span class="vn display">PROVE</span><span class="vt serif">${statusText("prove", d)}</span><span class="vs serif-sm">节拍 <span data-out="o_cycle">${d.cycleMin.toFixed(1)} min</span> · 回本 <span data-out="o_payback">${d.paybackMonths.toFixed(1)} 月</span></span><button class="more display" data-act="gate" data-gate="prove">展开 →</button></div>
                    <div class="vline ${d.clearStatus}"><span class="vn display">CLEAR</span><span class="vt serif">${statusText("clear", d)}</span><span class="vs serif-sm">最早发运 <span data-out="o_ship">D+${d.shipDays}</span> · <span data-out="o_obligations">${d.obligations.length} 项义务</span>${d.airRestricted ? " · 空运受限" : ""}${(d.clearFlags && (d.clearFlags.conflict + d.clearFlags.unverified)) ? ` · ${d.clearFlags.conflict} 冲突 / ${d.clearFlags.unverified} 待核验` : ""}</span><button class="more display" data-act="gate" data-gate="clear">展开 →</button></div>
                  </div>
                </div>
              </div>

              <div class="row">
                <div class="rn display">06</div>
                <div class="rc">
                  <div class="rh"><span class="rt display">OPEN ITEMS</span><span class="rname serif">未决与假设</span></div>
                  <div class="assume-chips">
                    <span class="chip assume">A-01 人工成本 ¥${s.market.laborCostYuanMonth}/月</span>
                    <span class="chip assume">A-03 人工复核率 5%</span>
                    <span class="chip assume">A-07 识别率假设 ≥95%</span>
                    <span class="chip input">假设 7 · 待核验 ${d.evidence.unverified} · AI 待确认 3</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="change-strip ${lastChange ? "show" : ""}" id="changeStrip">
        <span class="cs-tag display">改动摘要</span>${changeChips || '<span class="cs-chip">无改动</span>'}
      </div>

      <footer class="filmstrip ${review ? "reviewing" : ""}">
        <div class="fs-label"><span class="display">${T("common.rewind")}</span><span class="display tabular">#${replayIdx} ${esc(log.events[replayIdx].label || log.events[replayIdx].type)}</span>${rv}</div>
        <div class="fs-track">
          <div class="fs-ticks">${ticks}</div>
          <input class="fs-range" id="scrub" type="range" min="0" max="${log.head}" step="1" value="${replayIdx}" aria-label="倒带事件时间轴">
        </div>
        <button class="fs-btn display" data-act="fs-prev" ${replayIdx <= 0 ? "disabled" : ""}>←</button>
        <button class="fs-btn display" data-act="fs-next" ${replayIdx >= log.head ? "disabled" : ""}>→</button>
        <button class="fs-btn display" data-act="open-twins">${T("common.compare")}</button>
        <button class="${isReviewing() ? "fs-btn display primary" : "fs-btn display"}" data-act="fs-now" ${!isReviewing() ? "disabled" : ""}>${T("common.now")}</button>
      </footer>
    </div>
  </div>`;
}

/* ================= FOLD-OUTS · 三关折页 ================= */
function renderBidBody(s, stable, review) {
  const clauses = s.tender?.clauses || [];
  const findings = lintTender(s);
  const summary = bidSummary(s);
  const ai = aiProposals(s);
  const clar = s.bid?.clarifications || [];
  const lintByClause = {};
  for (const f of findings) for (const cid of f.clauseIds) (lintByClause[cid] = lintByClause[cid] || []).push(f);
  const sevOf = (c) => { const fs = lintByClause[c.id] || []; return fs.some((f) => f.severity === "red") ? "red" : fs.some((f) => f.severity === "amber") ? "amber" : fs.length ? "grey" : ""; };
  const sectionOf = (cid) => (clauses.find((c) => c.id === cid) || {}).section || "?";

  const clausesHtml = clauses.map((c) => {
    const sev = sevOf(c);
    const fs = lintByClause[c.id] || [];
    return `<div class="clause ${sev === "red" ? "bad" : sev === "amber" ? "warn" : ""}" data-clause="${c.id}" data-prec="clause" data-prec-id="${c.id}">
      <span class="cnum display">${esc(c.section)}</span>
      <span class="ctext serif">${esc(c.text)}</span>
      ${sev ? `<button class="bookmark ${sev}" data-act="goto-finding" data-fid="${fs[0].id}" title="Lint ${fs.map((f) => f.rule).join(" / ")} · 点击跳到发现"></button>` : ""}
    </div>`;
  }).join("");

  const findingsHtml = findings.map((f) => {
    const existing = findClarification(s, f.rule, f.clauseIds[0]);
    const anchors = f.anchors.map((a) => `${a.section} · p.${a.page}`).join(" / ");
    const sevCn = f.severity === "red" ? "红" : f.severity === "amber" ? "黄" : "灰";
    return `<div class="finding" id="finding-${f.id}">
      <div class="fh"><span class="fno display">${f.rule} <em class="fid">${f.id}</em></span><span class="chip ${f.severity === "red" ? "sig" : f.severity === "amber" ? "assume" : "input"}">${sevCn} · 影响 ${f.impact.map((g) => g.toUpperCase()).join(" / ")}</span><button class="more display" data-act="locate-clause" data-clause="${f.clauseIds[0]}">原文 ${esc(anchors)} ↗</button></div>
      <div class="fttl serif">${esc(f.title)}</div>
      <p class="serif-sm">${esc(f.why)}</p>
      <div class="fix serif-sm">${esc(f.suggestion)}</div>
      <div class="fact">
        ${existing ? `<span class="chip verify">已加入澄清 ${existing.id} ✓</span>` : `<button class="chip rule" data-act="add-clarification" data-find="${f.id}" ${review ? "disabled" : ""}>生成澄清问题 →</button>`}
      </div>
    </div>`;
  }).join("");

  const matrixHtml = clauses.map((c) => {
    const st = effectiveStatus(s, c);
    const decided = !!s.bid?.matrix?.[c.id];
    const prop = ai[c.id];
    const btns = STATUSES.map((x) => {
      const ok = canSetStatus(c, x).ok;
      return `<button class="stbtn display ${st === x ? "on" : ""}" data-act="clause-set" data-clause="${c.id}" data-status="${x}" ${review || !ok ? "disabled" : ""} title="${ok ? "判为 " + STATUS_CN[x] : "缺证据：不能判为 " + STATUS_CN[x]}">${STATUS_CN[x]}</button>`;
    }).join("");
    return `<div class="matrix-row" data-mrow="${c.id}">
      <div class="mrow-top">
        <span class="msec display">${esc(c.section)}</span>
        <span class="mtext serif">${esc(c.text.length > 58 ? c.text.slice(0, 58) + " …" : c.text)}</span>
        <span class="mstatus display st-${st}">${STATUS_CN[st]}</span>
      </div>
      <div class="mrow-mid">
        <div class="stbtns">${btns}</div>
        ${!decided && prop ? `<span class="ai-chip display">AI 建议 ${STATUS_CN[prop.status]} · ${Math.round(prop.confidence * 100)}% · ${esc(prop.basis)}<button class="ai-accept display" data-act="clause-accept-ai" data-clause="${c.id}" ${review ? "disabled" : ""}>确认 AI 建议</button></span>` : ""}
      </div>
      <div class="mevidence">
        ${(c.evidence || []).length ? c.evidence.map((e) => `<span class="chip input">证据 · ${esc(e)}</span>`).join("") : `<span class="chip sig">缺证据 · 只能待定或偏离</span>`}
        ${decided ? `<span class="chip verify">已确认 ${STATUS_CN[st]}</span>` : `<span class="chip assume">未确认 · 待定</span>`}
      </div>
    </div>`;
  }).join("");

  const clarHtml = clar.length ? clar.map((x) => {
    const sec = sectionOf(x.clauseId);
    return `<div class="clar-item" data-clar="${x.id}">
      <div class="clar-top"><span class="fno display">${esc(x.id)}</span><span class="chip ${x.status === "answered" ? "verify" : x.status === "sent" ? "input" : "assume"}">${CLAR_CN[x.status] || x.status}</span><span class="chip input">${esc(sec)} · ${esc(x.rule)}</span><button class="more display" data-act="clar-next" data-id="${x.id}" ${review ? "disabled" : ""}>推进：${CLAR_CN[CLAR_NEXT[x.status]]} →</button></div>
      <p class="clar-q serif">${esc(x.question)}</p>
      <p class="serif-sm dim">为什么问：${esc(x.why)}${x.impact ? " · " + esc(x.impact) : ""}</p>
      ${x.suggested ? `<div class="fix serif-sm">建议措辞：${esc(x.suggested)}</div>` : ""}
    </div>`;
  }).join("") : `<p class="serif-sm dim">暂无澄清问题。</p>`;

  const scoreItems = [];
  if (summary.hardFailClauses.length) scoreItems.push(`硬门槛：${summary.hardFailClauses.map((c) => c.section).join(" / ")} 判为偏离（强制条款）`);
  for (const c of summary.unresolvedClauses) scoreItems.push(`${c.section} 待定 — 缺证据或待判定`);
  for (const c of summary.partialClauses) scoreItems.push(`${c.section} 部分符合 — 有缺口，需澄清或补证`);
  const openClar = clar.filter((x) => x.status !== "answered").length;
  if (openClar) scoreItems.push(`澄清问题 ${openClar} 条未回复`);

  return `
    <div class="bid-topline">
      <div class="bid-stat"><span class="display xs muted">条款</span><b class="display">${clauses.length}</b></div>
      <div class="bid-stat"><span class="display xs muted">符合</span><b class="display">${summary.comply}</b></div>
      <div class="bid-stat amber"><span class="display xs muted">部分</span><b class="display">${summary.partial}</b></div>
      <div class="bid-stat"><span class="display xs muted">待定</span><b class="display">${summary.unresolved}</b></div>
      <div class="bid-stat"><span class="display xs muted">体检</span><b class="display">${findings.length}</b></div>
      <div class="bid-stat"><span class="display xs muted">澄清</span><b class="display">${clar.length}</b></div>
      <div class="bid-stat verdict ${summary.status}"><span class="display xs muted">记分卡 BID / NO-BID</span><b class="display">${esc(summary.verdict)}</b></div>
    </div>
    <div class="proof">
      <div class="proof-doc">
        ${stable ? "" : '<div class="scanline"></div>'}
        <div class="doc-head">
          <span class="display xs">REFERENCE RFP / 脱敏摘录</span>
          <span class="display xs">P.3 — P.17 · 点页边书签跳到体检发现</span>
        </div>
        <div class="doc-sheet">${clausesHtml}</div>
        <div class="doc-foot serif-sm"><span>条款矩阵 — 符合 ${summary.comply} · 部分 ${summary.partial} · 偏离 ${summary.deviate} · 待定 ${summary.unresolved}</span><span>澄清 — ${clar.length} 条</span></div>
      </div>
      <div class="proof-side">
        <section class="bid-sec" id="bid-lint">
          <h4 class="bid-sec-h display">01 / SPEC LINT · 体检发现 ${findings.length}</h4>
          ${findingsHtml}
        </section>
        <section class="bid-sec" id="bid-matrix">
          <h4 class="bid-sec-h display">02 / MATRIX · 条款级合规矩阵（点状态即确认，AI 建议须人确认）</h4>
          ${matrixHtml}
        </section>
        <section class="bid-sec" id="bid-clarify">
          <h4 class="bid-sec-h display">03 / CLARIFY · 澄清问题单 ${clar.length}</h4>
          ${clarHtml}
        </section>
        <section class="bid-sec" id="bid-scorecard">
          <h4 class="bid-sec-h display">04 / BID / NO-BID · 记分卡</h4>
          <div class="score-verdict display ${summary.status}">${esc(summary.verdict)}</div>
          <p class="serif-sm">${summary.status === "red" ? "存在强制条款偏离（硬门槛未过）—— 不建议投标。" : summary.status === "green" ? "全部条款符合，可直接进入 PROVE 推演。" : `三色关口：${summary.unresolved} 条待定 · ${summary.partial} 条部分 · ${openClar} 条澄清未回复。`}</p>
          <ol class="score-list serif-sm">${scoreItems.map((x) => `<li>${esc(x)}</li>`).join("") || "<li>没有卡点。</li>"}</ol>
          <p class="serif-sm dim">记分卡只做三色关口与可解释依据，不打不可综合的评分。改一条判定，左列裁决与顶栏 BID 灯同时重算（可倒带）。</p>
        </section>
      </div>
    </div>`;
}

function stationXs(n) {
  if (n <= 0) return [];
  if (n === 1) return [340];
  if (n === 2) return [280, 540];
  const out = [];
  for (let i = 0; i < n; i++) out.push(230 + i * 190);
  return out;
}

/* ================= M3 · CLEAR 通关（六域规则引擎 / What-if / 关键路径 / 风险库） ================= */
function wrapLabel(label, max = 13) {
  const str = String(label);
  if (str.length <= max) return [str];
  const lines = [];
  let rest = str;
  while (rest.length > max && lines.length < 2) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    if (lines.length < 2) lines.push(rest.length > max ? rest.slice(0, max - 1) + "…" : rest);
    else lines[1] = lines[1].slice(0, Math.max(1, max - 1)) + "…";
  }
  return lines.slice(0, 2);
}

function clearMetroSvg(cl) {
  const W = 940, x0 = 176, x1 = 818, y0 = 48, dy = 86;
  const coords = {};
  cl.domains.forEach((dm, di) => {
    const y = y0 + di * dy;
    const n = dm.rows.length;
    dm.rows.forEach((r, ri) => {
      const x = n === 1 ? (x0 + x1) / 2 : x0 + (ri * (x1 - x0)) / (n - 1);
      coords[r.id] = { x, y };
    });
  });
  const rowById = Object.fromEntries(cl.rows.map((r) => [r.id, r]));
  let svg = "";
  for (const r of cl.rows) {
    for (const dep of r.deps) {
      const a = coords[dep], b = coords[r.id];
      if (!a || !b) continue;
      const crit = r.critical && rowById[dep] && rowById[dep].critical;
      const mx = (a.x + b.x) / 2;
      const my = Math.min(a.y, b.y) - 30;
      svg += `<path class="dep-line ${crit ? "critical" : ""}" d="M ${a.x.toFixed(1)} ${(a.y - 8).toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${(b.y - 8).toFixed(1)}"/>`;
    }
  }
  cl.domains.forEach((dm, di) => {
    const y = y0 + di * dy;
    svg += `<path class="mline ${dm.critical ? "critical" : ""}" pathLength="1" style="animation-delay:${(di * 0.05).toFixed(2)}s" d="M ${x0 - 40} ${y} L ${x1 + 20} ${y}"/>`;
    svg += `<text class="lname" x="4" y="${y + 3}">${esc(dm.name)}</text>`;
    svg += `<text class="ldur ${dm.critical ? "critical" : ""}" x="${W - 2}" y="${y + 3}" text-anchor="end">${dm.critical ? "CRITICAL · " : ""}${dm.rows.length} 站</text>`;
    dm.rows.forEach((r, ri) => {
      const { x } = coords[r.id];
      const flagCls = r.flag ? `flag-${r.flag.status}` : "";
      const dotCls = ["station-dot", r.critical ? "critical" : "", r.extra ? "extra" : "", r.added ? "added" : "", flagCls].filter(Boolean).join(" ");
      svg += `<g class="stn" data-prec="obligation" data-prec-id="${r.id}" style="animation-delay:${(0.25 + di * 0.05 + ri * 0.04).toFixed(2)}s">`;
      svg += `<title>${esc(`${r.id} · ${r.label} · ${r.days} 天 · D+${r.earliestStart}→D+${r.earliestFinish}${r.flag ? ` · ${r.flag.status === "conflict" ? "冲突" : "待核验"}：${r.flag.note}` : ""}`)}</title>`;
      if (r.flag) svg += `<circle class="station-ring ${flagCls}" cx="${x.toFixed(1)}" cy="${y}" r="12"/>`;
      svg += `<circle class="${dotCls}" cx="${x.toFixed(1)}" cy="${y}" r="6.5"/>`;
      const lines = wrapLabel(r.label, 13);
      lines.forEach((ln, li) => {
        svg += `<text class="stlabel ${r.flag ? flagCls : ""}" x="${x.toFixed(1)}" y="${y + 24 + li * 13}" text-anchor="middle">${esc(ln)}</text>`;
      });
      const baseY = y + 24 + lines.length * 13;
      svg += `<text class="stdays" x="${x.toFixed(1)}" y="${baseY + 2}" text-anchor="middle">D+${r.earliestStart}→${r.earliestFinish} · ${r.days}d</text>`;
      if (r.flag) svg += `<text class="stflag ${flagCls}" x="${x.toFixed(1)}" y="${baseY + 14}" text-anchor="middle">${r.flag.status === "conflict" ? "冲突" : "待核验"}</text>`;
      svg += `</g>`;
    });
  });
  const H = y0 + (cl.domains.length - 1) * dy + 92;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="通关线路图（站点 = 义务）">${svg}</svg>`;
}

function clearDeltaHtml(delta) {
  if (!delta || delta.empty) {
    return `<div class="clear-delta empty serif-sm dim">拨动上方开关或改电池 / 编组：这里给出精确差异（只增删预期站点与日期、费用区间、关键路径、风险）。</div>`;
  }
  const costFmt = (c) => `¥${(c.low / 10000).toFixed(1)}–${(c.high / 10000).toFixed(1)} 万（中位 ¥${(c.mid / 10000).toFixed(1)} 万）`;
  const sign = (n) => `${n > 0 ? "+" : ""}${n}`;
  const added = delta.added.map((r) => `<span class="chip verify">+ ${esc(r.id)} ${esc(r.label)} · ${r.days}d → D+${r.earliestFinish}</span>`).join("");
  const removed = delta.removed.map((r) => `<span class="chip sig">− ${esc(r.id)} ${esc(r.label)} · ${r.days}d</span>`).join("");
  const riskChips = [
    ...delta.risks.added.map((t) => `<span class="chip assume">+ 风险 ${esc(t)}</span>`),
    ...delta.risks.removed.map((t) => `<span class="chip verify">− 风险 ${esc(t)}</span>`),
  ].join("");
  const changed = delta.changed.map((c) => {
    const parts = c.diffs.filter((x) => x.field !== "label").map((x) => {
      if (x.field === "cost") return `费用（中位）¥${(x.before.mid / 10000).toFixed(1)}→¥${(x.after.mid / 10000).toFixed(1)}万`;
      if (x.field === "earliestFinish") return `完成 D+${x.before}→D+${x.after}`;
      if (x.field === "earliestStart") return `开始 D+${x.before}→D+${x.after}`;
      if (x.field === "days") return `${x.before}→${x.after} 天`;
      if (x.field === "extra") return x.after ? "标记空运补充" : "移除空运补充";
      if (x.field === "flag") return `标记 ${x.before || "无"}→${x.after || "无"}`;
      return `${x.field} ${x.before}→${x.after}`;
    });
    const renamed = c.diffs.some((x) => x.field === "label") ? "（名称已更新）" : "";
    return `<div class="cd-change"><span class="display xs">${esc(c.id)}</span><span class="serif-sm">${esc(c.label)}${renamed}</span><span class="display xs cd-diff">${esc(parts.join(" · "))}</span></div>`;
  }).join("");
  return `<div class="clear-delta">
    <div class="cd-title display xs">WHAT-IF 精确差异 · 上次改动</div>
    <div class="cd-chips">${added}${removed}${riskChips}</div>
    ${changed ? `<div class="cd-changes">${changed}</div>` : ""}
    <div class="cd-grid serif-sm">
      <div><span class="display xs muted">最早发运</span><b>D+${delta.shipDays.before} → D+${delta.shipDays.after}（${sign(delta.shipDays.delta)} 天）</b></div>
      <div><span class="display xs muted">费用区间</span><b>${esc(costFmt(delta.cost.before))} → ${esc(costFmt(delta.cost.after))}</b></div>
      <div><span class="display xs muted">关键路径</span><b>${esc(delta.criticalPath.before.join("→") || "—")} → ${esc(delta.criticalPath.after.join("→") || "—")}</b></div>
    </div>
  </div>`;
}

function renderClearBody(s, d, review) {
  const cl = clearView(s);
  const w = cl.whatif;
  const critText = cl.criticalPaths.map((p) => p.join(" → ")).join("  /  ");
  const switches = [
    { key: "battery", title: "电池 2.0 kWh", desc: "≥2.0 kWh 触发空运限制 · PACK 6→11 天 · +5 天 · 费用 +¥0.6 万（中位）", on: s.product.batteryWh >= 2.0, act: "toggle-battery" },
    { key: "lidar", title: "加装 LiDAR", desc: "新增激光安全 Class 1 义务 LASER（依赖 EMC）· +2 天", on: s.product.lidar, act: "toggle-lidar" },
    { key: "ceHeld", title: "已有 CE 认证", desc: "关闭 → 新增 CE 测试与认证 CE_NEW（依赖 MECH · 14 天）· 激活 CE 风险", on: w.ceHeld, act: "clear-whatif", whatif: "ceHeld" },
    { key: "agentSigned", title: "本地代理已签约", desc: "开启 → 移除 REG 备案，ENTITY 12→4 天，关闭本地实体风险", on: w.agentSigned, act: "clear-whatif", whatif: "agentSigned" },
    { key: "crossBorderCloud", title: "数据跨境上云", desc: "开启 → 新增跨境数据传输评估 DATA_X（依赖 DATA · 4 天）", on: w.crossBorderCloud, act: "clear-whatif", whatif: "crossBorderCloud" },
  ];
  const switchHtml = switches.map((sw) => `<div class="switchrow">
      <span class="sl serif"><b>${esc(sw.title)}</b><small>${esc(sw.desc)}</small></span>
      <button class="sw ${sw.on ? "on" : ""}" data-act="${sw.act}" ${sw.whatif ? `data-whatif="${sw.whatif}"` : ""} ${review ? "disabled" : ""} role="switch" aria-checked="${sw.on}" aria-label="${esc(sw.title)}"></button>
    </div>`).join("");
  const flagChips = cl.flags.items.map((f) => `<span class="chip ${f.status === "conflict" ? "sig" : "assume"}">${f.status === "conflict" ? "冲突" : "待核验"} · ${esc(f.id)} ${esc(f.section)}</span>`).join("");
  const flagNotes = cl.flags.items.map((f) => `<p class="serif-sm cf-note"><b>${f.status === "conflict" ? "冲突" : "待核验"} ${esc(f.id)}</b> — ${esc(f.note)}</p>`).join("");
  const riskCards = cl.risks.map((r) => `<div class="risk-card ${r.active ? "" : "inactive"} ${r.severity}">
      <div class="rc-top"><span class="chip ${r.severity === "high" ? "sig" : "assume"}">${r.severity === "high" ? "高" : "中"}</span><b class="serif">${esc(r.title)}</b>${r.active ? "" : '<span class="chip input">未激活</span>'}</div>
      <div class="rc-links">${r.obligations.map((id) => `<span class="chip rfp">${esc(id)}</span>`).join("") || '<span class="chip input">关联义务未激活</span>'}</div>
      <p class="serif-sm"><span class="dim">检查项：</span>${esc(r.check)}</p>
      <p class="serif-sm"><span class="dim">预防控制：</span>${esc(r.control)}</p>
      <p class="serif-xs dim">${esc(r.source.org)} · 核验 ${esc(r.source.verifiedOn)}</p>
    </div>`).join("");
  const sourceRows = cl.rows.map((r) => `<tr><td class="display xs">${esc(r.id)}</td><td>${esc(r.label)}</td><td>${esc(r.source.org)}</td><td class="display xs">${esc(r.source.verifiedOn)}</td><td class="src-url">${esc(r.source.url)}</td><td>${r.flag ? `<span class="chip ${r.flag.status === "conflict" ? "sig" : "assume"}">${r.flag.status === "conflict" ? "冲突" : "待核验"}</span>` : '<span class="chip verify">已核验来源</span>'}</td></tr>`).join("");
  const sourceIssues = cl.sourceIssues.length
    ? `<div class="source-issues"><span class="chip sig">来源校验失败 ${cl.sourceIssues.length} 条：${cl.sourceIssues.map((x) => `${esc(x.ruleId)} 缺 ${esc(x.missing.join("/"))}`).join("；")}（已排除）</span></div>`
    : `<div class="source-ok serif-sm"><span class="chip verify">来源校验通过</span> ${cl.sourceCount}/${cl.ruleCount} 条规则带 source_url / source_org / verified_on</div>`;
  return `
    <div class="clear-topline">
      <div class="bid-stat"><span class="display xs muted">义务</span><b class="display">${cl.rows.length}</b></div>
      <div class="bid-stat"><span class="display xs muted">最早发运</span><b class="display">D+${cl.shipDays}</b></div>
      <div class="bid-stat"><span class="display xs muted">关键路径</span><b class="display sm">${esc(cl.criticalPath.join(" → "))}</b></div>
      <div class="bid-stat"><span class="display xs muted">费用区间（低–高）</span><b class="display sm">¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万</b></div>
      <div class="bid-stat"><span class="display xs muted">风险</span><b class="display">${cl.activeRisks.length}<small>/${cl.risks.length}</small></b></div>
      <div class="bid-stat ${cl.flags.conflictCount ? "amber" : ""}"><span class="display xs muted">待核验 / 冲突</span><b class="display">${cl.flags.unverifiedCount} / ${cl.flags.conflictCount}</b></div>
      <div class="bid-stat verdict ${d.clearStatus}"><span class="display xs muted">通关状态</span><b class="display">${d.clearStatus === "green" ? "无阻塞" : "空运受限"}</b></div>
    </div>
    <div class="clear-wrap">
      <div class="metro clear-metro">
        <div class="display xs muted" style="margin-bottom:10px">CLEARANCE METRO / 线路 = 六域工作流 · 站点 = 义务 · 钴蓝粗线 = 关键路径 · 虚线环 = 待核验 / 冲突</div>
        ${clearMetroSvg(cl)}
        <div class="metro-legend serif-sm dim">关键路径：${esc(critText || "—")} · 最早发运 D+${cl.shipDays} 天 · 费用区间 ¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万（中位 ¥${(cl.cost.mid / 10000).toFixed(1)} 万） <button class="more display" data-act="prov" data-chain="ship">发运出处链 →</button> <button class="more display" data-act="prov" data-chain="cost">费用出处链 →</button></div>
      </div>
      <div class="clear-side">
        <div class="display xs muted">WHAT-IF / 条件开关</div>
        ${switchHtml}
        ${review ? `<div class="clear-delta empty serif-sm dim">回看中 · 只读：当前显示事件 #${replayIdx} 时刻的 CLEAR 规则视图；点「回到现在 →」恢复最新。</div>` : clearDeltaHtml(lastClearDelta)}
        <div class="display xs muted" style="margin-top:8px">通关数字</div>
        <div class="clear-metrics serif-md">
          <div class="cm"><span>最早发运</span><b class="${d.airRestricted ? "warn" : ""}" data-out="o_ship">D+${cl.shipDays} 天</b></div>
          <div class="cm"><span>义务 / 站点</span><b data-out="o_obligations">${cl.rows.length} 项</b></div>
          <div class="cm"><span>关键路径</span><b>${esc(cl.criticalPaths.map((p) => p.join(" → ")).join(" / "))} · ${cl.shipDays} 天</b></div>
          <div class="cm"><span>费用区间</span><b>¥${(cl.cost.low / 10000).toFixed(1)}万 / ¥${(cl.cost.mid / 10000).toFixed(1)}万 / ¥${(cl.cost.high / 10000).toFixed(1)}万</b></div>
          <div class="cm"><span>状态</span><b class="${d.clearStatus === "green" ? "" : "warn"}">${d.clearStatus === "green" ? "可发运" : "空运受限 · 需补件"}</b></div>
        </div>
        <div class="clear-flags">
          <div class="display xs muted">待核验 / 冲突 · 不被绿色覆盖</div>
          <div class="cf-chips">${flagChips || '<span class="chip verify">无待核验 / 冲突项</span>'}</div>
          ${flagNotes}
        </div>
      </div>
    </div>
    <div class="clear-extra">
      <section class="clear-risk-sec">
        <h4 class="bid-sec-h display">RISK LIBRARY · 退运 / 合规风险库（激活 ${cl.activeRisks.length}/${cl.risks.length} · 每条挂义务 / 检查项 / 预防控制）</h4>
        <div class="risk-grid">${riskCards}</div>
      </section>
      <section class="clear-source-sec">
        <h4 class="bid-sec-h display">RULE SOURCES · 规则来源表（${esc(cl.ruleset)}）</h4>
        ${cl.expiredSources.length ? `<div class="source-issues"><span class="chip sig">来源过期预警 ${cl.expiredSources.length} 条：${cl.expiredSources.map((x) => `${esc(x.id)}（核验 ${esc(x.verifiedOn)} · ${x.ageDays} 天）`).join("；")}—— 请复核后更新核验日期</span></div>` : ""}
        ${sourceIssues}
        <details class="clear-sources"><summary class="display">展开 ${cl.rows.length} 条激活义务的来源机构 / 核验日期 / URL</summary>
          <div class="source-table-wrap"><table class="source-table serif-sm"><thead><tr><th>编号</th><th>义务</th><th>来源机构</th><th>核验日期</th><th>来源 URL</th><th>状态</th></tr></thead><tbody>${sourceRows}</tbody></table></div>
        </details>
        <p class="serif-sm dim">${esc(cl.disclaimer)} 规则库 ${esc(cl.ruleset)} · 演示天数 / 费用与来源日期；正式版须按项目逐条复核。</p>
      </section>
      <section class="clear-source-sec">
        <h4 class="bid-sec-h display">RULE LIBRARY · 自定义规则（${(s.clear?.customRules || []).length}）</h4>
        <div class="key-actions">
          <label class="fbtn display">导入规则 JSON<input type="file" id="ruleFile" accept=".json,application/json" hidden></label>
          <span class="serif-sm dim">每条须带 source_url / source_org / verified_on（YYYY-MM-DD）；支持单条对象或 {"rules":[...]}</span>
        </div>
        <div class="ws-list">${(s.clear?.customRules || []).map((r) => `<div class="ws-row"><div class="ws-main"><b class="serif">${esc(r.id)} · ${esc(r.label)}</b><p class="serif-sm dim">${esc(r.domain)} · ${r.days} 天 · ${esc(r.source_org)} · 核验 ${esc(r.verified_on)} · ${esc(r.source_url)}</p></div><div class="ws-acts"><button class="prov-btn display" data-act="rule-remove" data-id="${esc(r.id)}" ${review ? "disabled" : ""}>移除</button></div></div>`).join("") || '<p class="serif-sm dim">未导入自定义规则（内置演示规则库 ' + esc(CLEAR_RULESET) + '）。</p>'}</div>
      </section>
    </div>`;
}

function toggleWhatIf(id) {
  if (isReviewing()) return;
  const s = activeState();
  const cur = whatifOf(s)[id];
  const nextVal = !cur;
  const cl0 = clearView(s);
  hideXray(); xrayPreview = null;
  appendWithAb({ type: "whatif.set", id, value: nextVal });
  const cl1 = clearView(log.state);
  const label = WHATIF_LABELS[id] || id;
  const chips = [{ text: `What-if ${label} → ${nextVal ? "开" : "关"}`, kind: "" }];
  if (cl0.shipDays !== cl1.shipDays) chips.push({ text: `CLEAR · 最早发运 D+${cl0.shipDays} → D+${cl1.shipDays}`, kind: cl1.shipDays > cl0.shipDays ? "sig" : "" });
  else if (cl0.rows.length !== cl1.rows.length) chips.push({ text: `CLEAR · 义务 ${cl0.rows.length}→${cl1.rows.length}`, kind: "" });
  else chips.push({ text: `CLEAR · 费用中位 ¥${(cl0.cost.mid / 10000).toFixed(1)}→¥${(cl1.cost.mid / 10000).toFixed(1)} 万`, kind: "" });
  toast(chips[0].text);
  finishEvent(chips, ["clear"]);
}

/* ================= M4 · Provenance / Red Team / Case Twins / Dossier Gate ================= */
let rtSelected = null;
let rtRunToken = 0;
let twinSeq = null;
let twinArchive = false;
let twinsOnlyDiff = false;
let archivedLogs = [];
let dossierStamp = null;

function ensureRtSelected() {
  if (!rtSelected) rtSelected = new Set(STORM_CARDS.map((c) => c.id));
  return rtSelected;
}
function ensureTwinsInit() {
  if (twinSeq === null) twinSeq = isReviewing() ? replayIdx : 0;
  twinSeq = Math.max(0, Math.min(log.head, twinSeq));
}

/* ---------- Red Team ---------- */
function renderRedTeamBody(s, review) {
  const sel = [...ensureRtSelected()];
  const rt = redTeam(s, sel);
  const cards = STORM_CARDS.map((c) => `<button class="rt-card ${sel.includes(c.id) ? "on" : ""}" data-act="rt-card" data-card="${c.id}" ${review ? "disabled" : ""} role="switch" aria-checked="${sel.includes(c.id)}">
      <span class="rt-check display">${sel.includes(c.id) ? "■" : "□"}</span>
      <span class="rt-card-txt"><b class="serif">${esc(c.label)}</b><small>${c.desc}</small></span>
    </button>`).join("");
  const gates = [["bid", "BID"], ["prove", "PROVE"], ["clear", "CLEAR"]].map(([g, name]) => {
    const st = rt.stressed.gates[g];
    const idx = rt.collapseOrder.findIndex((c) => c.gate === g);
    const flipped = idx >= 0;
    return `<div class="rt-gate ${st} ${flipped ? "flipped" : ""}" ${flipped && rtRunToken > 0 ? `style="animation-delay:${(0.45 + idx * 0.14).toFixed(2)}s"` : ""}>
      <span class="display xs">${name} · 压力后</span>
      <b class="display">${st === "red" ? "崩坏" : st === "green" ? "通过" : "有缺口"}</b>
      <small class="serif-sm">${esc(rt.stressed.reasons[g])}</small>
      ${flipped ? `<span class="rt-rank display">#${idx + 1}${idx === 0 ? " · 最脆弱" : ""}</span>` : ""}
    </div>`;
  }).join("");
  const collapseTxt = rt.collapseOrder.length
    ? rt.collapseOrder.map((c, i) => `${c.gateName} ${i === 0 ? "先崩" : i === 1 ? "次之" : "随后"}（${c.reason}）`).join(" → ")
    : "无关口翻红";
  const steps = rt.collapseOrder.map((c) => `<div class="rt-step">
      <div class="rt-step-top"><span class="display xs">#${c.step} ${esc(c.gateName)}</span><b class="serif">${esc(c.cardLabel)}</b><span class="chip sig">${esc(c.reason)}</span></div>
      <div class="rt-step-nums display xs muted">回本 ${c.paybackBefore.toFixed(1)}→${c.paybackAfter.toFixed(1)} 月 · 节拍 ${c.cycleBefore.toFixed(1)}→${c.cycleAfter.toFixed(1)} min · 发运 D+${c.shipBefore}→D+${c.shipAfter} · 识别率 ${c.accuracyBefore}%→${c.accuracyAfter}%</div>
    </div>`).join("");
  const kqHtml = rt.killerQuestions.map((k, idx) => {
    const existing = (s.bid?.clarifications || []).find((x) => x.rule === k.rule);
    return `<div class="rt-kq">
      <div class="rt-kq-top"><span class="fno display">${esc(k.id)} <em class="fid">${esc(k.rule)} · ${esc(k.section)} · ${esc(k.clauseId)}</em></span>
        ${existing ? `<span class="chip verify">已加入澄清 ${esc(existing.id)} ✓</span>` : `<button class="chip rule" data-act="rt-add-clar" data-idx="${idx}" ${review ? "disabled" : ""}>加入澄清问题单 →</button>`}
      </div>
      <p class="clar-q serif">${esc(k.question)}</p>
      <p class="serif-sm dim">为什么问：${esc(k.why)}${k.suggested ? ` · 建议措辞：${esc(k.suggested)}` : ""}</p>
    </div>`;
  }).join("");
  const remedies = rt.remedies.map((r) => `<li>${esc(r)}</li>`).join("");
  const notes = s.redteam?.notes || [];
  const noteHtml = notes.length ? `<div class="rt-notes"><div class="display xs muted">案卷附录 · 已收风险纪要 ${notes.length}</div>${notes.slice(-3).map((n) => `<div class="serif-sm"><b class="display xs">${esc(n.runId)}</b> 崩坏：${esc((n.collapsed || []).map((c) => c.gate.toUpperCase()).join(" → ") || "无")} · 最脆弱：${esc(n.weakest ? n.weakest.code + " " + n.weakest.label : "—")}</div>`).join("")}</div>` : "";
  return `
    <div class="rt-wrap">
      <div class="rt-banner"><span class="chip assume">压力测试 · 只读</span><span class="serif-sm">所有扰动只在副本上重跑确定性内核：<b>不改原案数值 / 哈希</b>；同输入同崩坏顺序（可复算）。</span></div>
      <div class="rt-stage ${rtRunToken > 0 ? "fired" : ""}" id="rtStage">
        ${rtRunToken > 0 ? '<div class="rt-scan" aria-hidden="true"></div>' : ""}
        <div class="rt-cards">${cards}</div>
        <div class="rt-controls">
          <button class="btn-solid display" data-act="rt-storm" ${review || rt.allOff ? "disabled" : ""}>⚡ 放风暴</button>
          <span class="run-tag display">${esc(rt.runId)} · 已选 ${sel.length}/6 卡 · 默认全开 · 回本阈值 ≤${PAYBACK_LIMIT_MONTHS} 月 · 发运截止 D+${SHIP_DEADLINE_DAYS}</span>
          <span class="chip ${rt.allOff ? "verify" : "assume"}">${rt.allOff ? "全部风暴卡关闭 = 原案（负向对照）" : "累积风暴：按卡序依次施加"}</span>
        </div>
        <div class="rt-gates">${gates}</div>
        ${rt.allOff ? `<div class="rt-nochange serif-sm">六张风暴卡全部关闭 → 三关状态与数字逐项等于原案（回本 ${rt.base.metrics.payback.toFixed(1)} 月 · 节拍 ${rt.base.metrics.cycleMin.toFixed(1)} min · 最早发运 D+${rt.base.metrics.shipDays}）。</div>` : ""}
      </div>
      ${rt.allOff ? "" : `
      <div class="rt-grid">
        <section class="rt-sec rt-summary">
          <h4 class="bid-sec-h display">崩坏顺序 / COLLAPSE ORDER</h4>
          <div class="rt-order serif-md">${esc(collapseTxt)}</div>
          ${steps || '<p class="serif-sm dim">已选风暴卡未使任何关口翻红。</p>'}
          ${rt.weakest ? `<div class="rt-weak"><span class="display xs">最脆弱一环</span><b class="serif">${esc(rt.weakest.code)} ${esc(rt.weakest.label)}</b><p class="serif-sm">${esc(rt.weakest.why)}</p></div>` : ""}
        </section>
        <section class="rt-sec">
          <h4 class="bid-sec-h display">三条杀手问题 / KILLER QUESTIONS</h4>
          ${kqHtml || '<p class="serif-sm dim">无。</p>'}
        </section>
        <section class="rt-sec">
          <h4 class="bid-sec-h display">补救杠杆 / REMEDIES（敏感度 · 反推）</h4>
          <ol class="rt-remedies serif-sm">${remedies}</ol>
          <div class="rt-actions">
            <button class="btn-solid display" data-act="rt-note" ${review ? "disabled" : ""}>收为风险纪要 →</button>
            <span class="serif-sm dim">写入案卷附录（不改原案数值）</span>
          </div>
          ${noteHtml}
        </section>
      </div>
      <div class="rt-steps-matrix">
        <h4 class="bid-sec-h display">逐卡单测 · 与累积崩坏顺序一致</h4>
        <div class="rt-sc-grid">${rt.singleCard.map((sc) => `<div class="rt-sc"><span class="display xs">${esc(sc.id)}</span><b class="serif">${esc(sc.label)}</b>
          <span class="rt-sc-gates display xs">${["bid", "prove", "clear"].map((g) => `<i class="${sc.gates[g]}">${g.toUpperCase()} ${sc.gates[g] === "red" ? "红" : sc.gates[g] === "amber" ? "黄" : "绿"}</i>`).join(" ")}</span></div>`).join("")}</div>
      </div>`}
    </div>`;
}

/* ---------- Case Twins ---------- */
function twinStates() {
  ensureTwinsInit();
  if (twinExternalMode && twinExternal && twinExternal.length >= 2) {
    return { leftState: twinExternal[0].state, rightState: twinExternal[1].state, leftLabel: twinExternal[0].label, rightLabel: twinExternal[1].label, external: true };
  }
  let leftState, leftLabel;
  const rightState = log.state;
  const rightLabel = `现在 #${log.head} ${log.events[log.head].label || log.events[log.head].type}`;
  if (twinArchive && archivedLogs.length) {
    const a = archivedLogs[archivedLogs.length - 1];
    leftState = a.log.state;
    leftLabel = `原案（派生前）· #${a.log.head} ${a.log.events[a.log.head].label || ""}`;
  } else {
    const seq = Math.max(0, Math.min(log.head, twinSeq));
    leftState = log.stateAt(seq);
    leftLabel = `#${seq} ${log.events[seq].label || log.events[seq].type}`;
  }
  return { leftState, rightState, leftLabel, rightLabel };
}
function paperSummary(s) {
  const cl = clearView(s);
  const econ = economicsOf(s);
  const rows = [
    ["产品 / 电池", `${s.product.batteryWh} kWh · LiDAR ${s.product.lidar ? "开" : "关"}`],
    ["编组 / 采集", `${s.site.cars} 节 · ${s.site.collectSec ?? 25}s + ${s.site.travelSec ?? 3}s`],
    ["BID", bidSummary(s).verdict],
    ["PROVE", `节拍 ${(cycleModel(s) / 60).toFixed(1)} min · 回本 ${econ.paybackMonths.toFixed(1)} 月`],
    ["CLEAR", `D+${cl.shipDays} · ${cl.rows.length} 义务 · ¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万`],
    ["验收", s.prove?.acceptance ? `置信 ${Math.round(s.prove.acceptance.confidence * 100)}% / ±${+(s.prove.acceptance.marginPct * 100).toFixed(1)}%` : "未写入"],
  ];
  return rows.map(([k, v]) => `<div class="tw-kv"><span class="display xs">${esc(k)}</span><b class="serif-sm">${esc(v)}</b></div>`).join("");
}
function twinsBodyHtml() {
  const { leftState, rightState, leftLabel, rightLabel } = twinStates();
  const diff = diffStates(leftState, rightState);
  const heads = `<div class="tw-heads">
    <div class="tw-counts display">
      <span class="bid">BID ${diff.gates.bid} 差异</span><span class="prove">PROVE ${diff.gates.prove} 差异</span><span class="clear">CLEAR ${diff.gates.clear} 差异</span>
    </div>
    <div class="tw-status display xs">${["bid", "prove", "clear"].map((g) => `<i class="${diff.gateStatuses.left[g]}">${g.toUpperCase()} ${diff.gateStatuses.left[g]}</i> → <i class="${diff.gateStatuses.right[g]}">${diff.gateStatuses.right[g]}</i>`).join(" · ")}</div>
  </div>`;
  const papers = `<div class="tw-papers">
    <div class="tw-paper left"><div class="tw-ptitle display xs">卷 A · 左展开 · ${esc(leftLabel)}</div>${paperSummary(leftState)}</div>
    <div class="tw-paper right"><div class="tw-ptitle display xs">卷 B · 右展开 · ${esc(rightLabel)}</div>${paperSummary(rightState)}</div>
  </div>`;
  const rows = diff.items.length
    ? diff.items.map((it, i) => `<div class="tw-row ${it.gate}" data-twrow="${esc(it.id)}" style="animation-delay:${Math.min(i * 0.08, 1.2).toFixed(2)}s">
      <div class="tw-side left"><span class="display xs">${esc(it.label)} · 卷 A</span><b class="serif-sm">${esc(it.left)}</b></div>
      <button class="tw-cause display" data-act="twins-pulse" data-id="${esc(it.id)}" title="点击脉冲红线上两端">${esc(it.cause)}</button>
      <div class="tw-side right"><span class="display xs">${esc(it.label)} · 卷 B</span><b class="serif-sm">${esc(it.right)}</b></div>
    </div>`).join("")
    : '<div class="tw-empty serif-sm">两卷无差异（程序化 diff 为空）。</div>';
  const diffHtml = `<div class="tw-diff">${rows}<div class="tw-seam ${twinsOnlyDiff ? "flat" : ""}"><span class="display xs">相同 · ${diff.sameCount} 项${twinsOnlyDiff ? "（已压平）" : ""}</span></div></div>`;
  return `<div class="twins-table">${heads}${papers}${diffHtml}</div>`;
}
function renderTwinsBody(s, review) {
  ensureTwinsInit();
  const seq = Math.min(twinSeq, log.head);
  const ext = !!(twinExternalMode && twinExternal && twinExternal.length >= 2);
  return `<div class="twins-wrap">
    <div class="twins-controls">
      ${ext ? `<span class="chip verify">外部双卷 · 拖入 / 载入的 .manifest 对比</span><button class="fbtn display" data-act="twins-ext-exit">退出外部双卷</button>` : `
      <label class="tw-seq"><span class="display xs">卷 A 事件</span>
        <input type="range" id="twinSeq" min="0" max="${log.head}" step="1" value="${seq}" ${log.head === 0 ? "disabled" : ""} aria-label="对案台卷 A 事件">
        <b class="display xs" id="twinSeqLabel">#${seq} ${esc(log.events[seq].label || log.events[seq].type)}</b>
      </label>`}
      <button class="fbtn display ${twinsOnlyDiff ? "on" : ""}" data-act="twins-only">${twinsOnlyDiff ? "显示相同缝" : "只看差异"}</button>
      ${!ext && archivedLogs.length ? `<button class="fbtn display ${twinArchive ? "on" : ""}" data-act="twins-archive">${twinArchive ? "退出对比原案" : "对比原案（派生前）"}</button>` : ""}
      ${ext ? "" : `<button class="btn-solid display" data-act="twins-fork" ${review || twinArchive || seq >= log.head ? "disabled" : ""}>从此刻派生 →</button>`}
      <button class="btn-solid display" data-act="twins-append" ${review ? "disabled" : ""}>压入案卷 →</button>
      <label class="fbtn display twins-file">载入两份 .manifest<input type="file" id="twinFiles" accept=".manifest,application/json" multiple hidden></label>
      <span class="serif-sm dim">红线连接差异项 · 点中点因果芯片脉冲两端 · 相同区块压成一条缝 · 壳内可直接拖入两份 .manifest</span>
    </div>
    <div id="twinsBody">${twinsBodyHtml()}</div>
  </div>`;
}
function updateTwinsDom() {
  if (foldout !== "twins") return;
  const b = document.getElementById("twinsBody");
  if (b) b.innerHTML = twinsBodyHtml();
  const lab = document.getElementById("twinSeqLabel");
  if (lab) { const seq = Math.min(twinSeq, log.head); lab.textContent = `#${seq} ${log.events[seq].label || log.events[seq].type}`; }
  const only = document.querySelector('[data-act="twins-only"]');
  if (only) only.classList.toggle("on", twinsOnlyDiff);
  localizeUi();
}

/* ---------- Dossier Press（导出闸门 / 过期 / 隐私 / 附录） ---------- */
function dossierAuditNow(s) {
  const stale = dossierStamp ? (dossierStamp.hash !== hashState(s) || dossierStamp.seq !== replayIdx) : false;
  return { stale, audit: dossierAudit(s, { stale }) };
}
function renderDossierBody(s, d, review) {
  const { stale, audit } = dossierAuditNow(s);
  const cl = clearView(s);
  const econ = economicsOf(s);
  const bsum = bidSummary(s);
  const proto = acceptanceProtocol(s);
  const ledger = provenanceLedger(s);
  const counts = evidenceCounts(s);
  const assumptions = ledger.filter((x) => x.kind === "assumption");
  const sources = ledger.filter((x) => x.kind === "source");
  const unresolved = (s.tender?.clauses || []).filter((c) => effectiveStatus(s, c) === "Unresolved");
  const openClar = s.bid?.clarifications || [];
  const stampCls = (st) => (st === "green" ? "pass" : st === "amber" ? "warn" : "bad");
  const botId = s.identities || "";
  const auditBox = `<div class="dos-gate ${audit.ready ? "ok" : "blocked"}">
    <div class="dos-gate-top"><span class="display xs">${T("dossier.gate")}</span>${audit.ready ? `<span class="chip verify">${T("dossier.pass")}</span>` : `<span class="chip sig">${T("dossier.blocked")} · ${audit.issues.length}</span>`}</div>
    ${audit.ready
      ? `<p class="serif-sm dim">${audit.stats.numericCovered}/${audit.stats.numericChecked} 数值带出处或假设标记 · 账本 ${audit.stats.ledgerCount} 行 · 隐私闸门通过 · ${stale ? "案卷已过期" : "案卷为最新"}</p>`
      : `<ul class="dos-issues serif-sm">${audit.issues.map((x) => `<li><b class="display xs">${esc(x.code)}</b> ${esc(x.text)}</li>`).join("")}</ul>`}
    ${audit.warnings.map((w) => `<p class="serif-sm dim">⚠ ${esc(w)}</p>`).join("")}
  </div>`;
  const staleBox = stale ? `<div class="dos-stale"><span class="chip assume">${T("dossier.stale")}</span><span class="serif-sm">压印后参数已改动（事件 #${dossierStamp.seq} → #${replayIdx}），请重新压印后再导出。</span><button class="btn-solid display" data-act="dossier-stamp" ${review ? "disabled" : ""}>${T("dossier.restamp")}</button></div>` : "";
  const protoHtml = proto.targets.length
    ? proto.targets.map((t) => `<li>${esc(t.label)} ≥${t.targetPct}%：<b>N=${t.n}</b>（正态 ${t.nNormal} / Wilson ${t.nWilson}，允许不合格 ≤${t.maxFailures}）· ${esc(t.decisionRule)}</li>`).join("")
    : "<li>当前标书无识别率指标 → 不生成协议</li>";
  const flags = cl.flags.items.map((f) => `<span class="chip ${f.status === "conflict" ? "sig" : "assume"}">${f.status === "conflict" ? "冲突" : "待核验"} · ${esc(f.id)} ${esc(f.section)}</span>`).join("") || '<span class="chip verify">无</span>';
  const rtNotes = s.redteam?.notes || [];
  const appendices = s.dossier?.appendices || [];
  return `
    <div class="dossier-wrap">
      <div class="dossier-paper">
        <div class="display xs muted">CASE DOSSIER · ${esc(s.meta.caseId)} · ${esc(s.meta.ruleset)} · ${esc(CLEAR_RULESET)} · 压印 #${dossierStamp ? dossierStamp.seq : replayIdx}</div>
        <h3 class="serif">${esc(s.meta.title)}</h3>
        ${staleBox}
        ${auditBox}
        <div class="stamps">
          <div class="stamp ${stampCls(d.bidStatus)}" style="animation-delay:.12s"><span class="display xs">BID · 读标</span><b>${statusText("bid", d)}</b></div>
          <div class="stamp ${stampCls(d.proveStatus)}" style="animation-delay:.24s"><span class="display xs">PROVE · 推演</span><b>${statusText("prove", d)}</b></div>
          <div class="stamp ${stampCls(d.clearStatus)}" style="animation-delay:.36s"><span class="display xs">CLEAR · 通关</span><b>${statusText("clear", d)}</b></div>
        </div>
        <div class="dossier-grid serif-md">
          <div class="di"><span>产品</span><b>${esc(s.product.name)}</b></div>
          <div class="di"><span>市场</span><b>${esc(s.market.name)}</b></div>
          <div class="di"><span>电池</span><b>${s.product.batteryWh} kWh</b></div>
          <div class="di"><span>编组</span><b>${s.site.cars} 节</b></div>
          <div class="di"><span>整列节拍</span><b>${d.cycleMin.toFixed(1)} min</b></div>
          <div class="di"><span>余量</span><b>${d.marginMin >= 0 ? "+" : "−"}${Math.abs(d.marginMin).toFixed(1)} min</b></div>
          <div class="di"><span>最早发运</span><b>D+${d.shipDays} 天</b></div>
          <div class="di"><span>义务</span><b>${cl.rows.length} 项</b></div>
          <div class="di"><span>出处 / 假设 / 待核验 / AI</span><b>${counts.sources} / ${counts.assumptions} / ${counts.unverified} / ${counts.aiPending}</b></div>
          <div class="di"><span>回本周期（毛）</span><b>${econ.paybackMonths.toFixed(1)} 月</b></div>
          <div class="di"><span>${econ.periodYears} 年 TCO</span><b>${fmtWan(econ.tco)}</b></div>
          <div class="di"><span>验收协议</span><b>${s.prove?.acceptance ? `置信 ${Math.round(s.prove.acceptance.confidence * 100)}% / ±${+(s.prove.acceptance.marginPct * 100).toFixed(1)}%` : "未写入"}</b></div>
          <div class="di"><span>反推应用</span><b>${(s.prove?.appliedBacksolves || []).length} 次</b></div>
          <div class="di"><span>关键路径</span><b>${esc(cl.criticalPath.join(" → "))} · D+${cl.shipDays}</b></div>
          <div class="di"><span>费用区间</span><b>¥${(cl.cost.low / 10000).toFixed(1)}–${(cl.cost.high / 10000).toFixed(1)} 万（中位 ¥${(cl.cost.mid / 10000).toFixed(1)} 万）</b></div>
          <div class="di"><span>待核验 / 冲突</span><b>${cl.flags.unverifiedCount} / ${cl.flags.conflictCount}</b></div>
          <div class="di"><span>激活风险</span><b>${cl.activeRisks.length} 条</b></div>
          <div class="di"><span>状态哈希</span><b>${hashState(s)}</b></div>
        </div>
        <section class="dos-sec">
          <h4 class="display xs">01 / BID 读标摘要</h4>
          <p class="serif-sm">${esc(bsum.verdict)} · 符合 ${bsum.comply} · 部分 ${bsum.partial} · 偏离 ${bsum.deviate} · 待定 ${bsum.unresolved} · 澄清 ${bsum.clarifications}（${bsum.openClar} 未回复）· 未决条款：${esc(unresolved.map((c) => c.section).join(" / ") || "无")}</p>
        </section>
        <section class="dos-sec">
          <h4 class="display xs">02 / PROVE 推演摘要</h4>
          <p class="serif-sm">整列节拍 ${d.cycleMin.toFixed(1)} min（余量 ${d.marginMin >= 0 ? "+" : "−"}${Math.abs(d.marginMin).toFixed(1)} min）· 回本 ${econ.paybackMonths.toFixed(1)} 月 · ${econ.periodYears} 年 TCO ${fmtWan(econ.tco)} · ROI ${econ.roiPct.toFixed(1)}%</p>
          <p class="serif-sm"><b>验收协议</b>：${s.prove?.acceptance ? `已写入（置信 ${proto.params.confidencePct}% / ±${proto.params.marginPct100}%，z=${proto.params.z}）` : "未写入（下方为预览，不进入正式验收）"}</p>
          <ul class="dos-list serif-sm">${protoHtml}</ul>
        </section>
        <section class="dos-sec">
          <h4 class="display xs">03 / CLEAR 通关摘要</h4>
          <p class="serif-sm">最早发运 <b>D+${cl.shipDays}</b> · 关键路径 <b>${esc(cl.criticalPaths.map((p) => p.join(" → ")).join(" / "))}</b> · 费用区间 <b>¥${(cl.cost.low / 10000).toFixed(1)} / ¥${(cl.cost.mid / 10000).toFixed(1)} / ¥${(cl.cost.high / 10000).toFixed(1)} 万</b>（低 / 中 / 高）· 激活风险 ${cl.activeRisks.length}/${cl.risks.length}</p>
          <div class="dos-flags">${flags}</div>
          <p class="serif-sm dim">${esc(cl.disclaimer)}</p>
        </section>
        <section class="dos-sec">
          <h4 class="display xs">04 / 假设与未决清单</h4>
          <div class="dos-chips">${assumptions.map((a) => `<span class="chip assume">${esc(a.label)} · ${esc(a.detail)}</span>`).join("")}</div>
          ${openClar.length ? `<ul class="dos-list serif-sm">${openClar.map((c) => `<li><b class="display xs">${esc(c.id)}</b> ${esc(c.question)} <span class="dim">（${esc(c.status)}·${esc(c.clauseId)}）</span></li>`).join("")}</ul>` : ""}
        </section>
        ${rtNotes.length ? `<section class="dos-sec">
          <h4 class="display xs">附录 A / 红队风险纪要（压力测试 · 只读）</h4>
          ${rtNotes.map((n) => `<div class="dos-note"><b class="display xs">${esc(n.runId)}</b><p class="serif-sm">崩坏顺序：${esc((n.collapsed || []).map((c) => `${c.gate.toUpperCase()} @ ${c.cardId}`).join(" → ") || "无")} · 最脆弱：${esc(n.weakest ? `${n.weakest.code} ${n.weakest.label} — ${n.weakest.why}` : "—")}</p><p class="serif-sm dim">补救：${esc((n.remedies || []).join("；") || "—")}</p></div>`).join("")}
        </section>` : ""}
        <section class="dos-sec">
          <h4 class="display xs">附录 B / 对案台与压入记录（${appendices.length}）</h4>
          ${appendices.length ? appendices.map((a) => `<div class="dos-note"><b class="display xs">${esc(a.kind)}</b> <span class="serif-sm"><b>${esc(a.title)}</b> — ${esc(a.summary)}</span></div>`).join("") : '<p class="serif-sm dim">暂无。在「对案台」点「压入案卷 →」将差异摘要压入本附录。</p>'}
        </section>
        <section class="dos-sec">
          <h4 class="display xs">出处附录（PROVENANCE APPENDIX）</h4>
          <div class="dos-chips"><span class="chip verify">出处 ${counts.sources}</span><span class="chip assume">假设 ${counts.assumptions}</span><span class="chip ${counts.unverified ? "assume" : "input"}">待核验 ${counts.unverified}</span><span class="chip input">AI 待确认 ${counts.aiPending}</span><span class="chip input">账本 ${ledger.length} 行</span></div>
          <details class="clear-sources"><summary class="display">展开出处清单（${sources.length} 条）</summary>
            <div class="source-table-wrap"><table class="source-table serif-sm"><thead><tr><th>编号</th><th>出处</th><th>明细</th><th>锚点</th></tr></thead><tbody>${sources.map((x) => `<tr><td class="display xs">${esc(x.id.replace("SRC-", ""))}</td><td>${esc(x.label)}</td><td>${esc(x.detail)}</td><td class="src-url">${esc(x.anchor)}</td></tr>`).join("")}</tbody></table></div>
          </details>
        </section>
        <section class="dos-sec">
          <h4 class="display xs">05 / 证据附件（原始文件 · SHA-256 哈希）</h4>
          <div class="key-actions">
            <label class="serif-sm">关联目标
              <select id="evTarget" class="key-input">
                <option value="case:">案卷</option>
                ${(s.tender?.clauses || []).map((c) => `<option value="clause:${esc(c.id)}">${esc(c.section)} · ${esc(c.text.slice(0, 24))}…</option>`).join("")}
              </select>
            </label>
            <label class="fbtn display">添加证据文件（≤1MB）<input type="file" id="evidenceFile" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json,.doc,.docx,.xlsx" hidden></label>
          </div>
          <div class="ws-list">${(s.evidence?.attachments || []).map((a) => `<div class="ws-row"><div class="ws-main"><b class="serif">${esc(a.name)}</b><p class="serif-sm dim">${a.size} B · ${esc(a.mime)} · 目标 ${esc(a.targetType)}${a.targetId ? " " + esc(a.targetId) : ""} · SHA-256 <code>${esc(a.sha256.slice(0, 16))}…</code></p></div><div class="ws-acts"><button class="prov-btn display" data-act="ev-remove" data-id="${esc(a.id)}" ${review ? "disabled" : ""}>移除</button></div></div>`).join("") || '<p class="serif-sm dim">暂无附件。附件会出现在出处账本（SRC-ATT-*），关联合同时自动补入条款证据，可把条款判为符合 / 部分符合。</p>'}</div>
        </section>
        <div class="dossier-actions">
          <button class="btn-solid display" data-act="export-manifest" ${review || stale || !audit.ready ? "disabled" : ""} data-i18n-state="1" title="${review ? "回看只读" : stale ? "案卷已过期，请重新压印" : !audit.ready ? "导出闸门未通过" : "导出 .manifest"}">${T("dossier.export")}</button>
          ${stale ? `<button class="btn-solid display" data-act="dossier-stamp" ${review ? "disabled" : ""}>${T("dossier.restamp")}</button>` : ""}
          <button class="uk-link display" data-act="export-md" ${review || stale || !audit.ready ? "disabled" : ""}>导出 Markdown</button>
          <button class="uk-link display" data-act="export-csv" ${review || stale || !audit.ready ? "disabled" : ""}>导出 CSV</button>
          <button class="uk-link display" data-act="export-html" ${review || stale || !audit.ready ? "disabled" : ""}>导出 HTML</button>
          <button class="uk-link display" data-act="export-print" ${review || stale || !audit.ready ? "disabled" : ""}>打印 / PDF</button>
          <button class="uk-link display" data-act="close-foldout">继续改案卷</button>
        </div>
        <div class="dossier-note serif-sm">导出闸门（M4）：每个数值必须带出处或假设标记（${audit.stats.numericCovered}/${audit.stats.numericChecked}），缺出处 / 无来源规则 / 过期 / 隐私闸门均拦截导出；导出文件包含事件日志与每步状态哈希，Web / macOS 双端导入往返哈希一致（M0–M4 已验证）。</div>
      </div>
    </div>`;
}

/* ---------- Evidence Meter 账本抽屉 ---------- */
function ensureDrawerBackdrop() {
  if (!drawerBackdrop) {
    drawerBackdrop = document.createElement("div");
    drawerBackdrop.className = "drawer-backdrop";
    drawerBackdrop.addEventListener("click", closeDrawer);
    document.body.appendChild(drawerBackdrop);
  }
}
function showDrawer() {
  lastFocusBeforeDrawer = document.activeElement;
  drawerEl.setAttribute("role", "dialog");
  drawerEl.setAttribute("aria-modal", "true");
  drawerEl.setAttribute("tabindex", "-1");
  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
  localizeEnDom(drawerEl);
  requestAnimationFrame(() => { try { drawerEl.focus({ preventScroll: true }); } catch {} });
}
function openEvidenceDrawer(kind) {
  ensureDrawerBackdrop();
  const st = activeState();
  const items = provenanceLedger(st);
  const counts = evidenceCounts(st);
  const map = { "出处": "source", "假设": "assumption", "待核验": "unverified", "AI": "ai", "source": "source", "assumption": "assumption", "unverified": "unverified", "ai": "ai", "all": "all" };
  const k = map[kind] || "all";
  const labelOf = { source: "出处", assumption: "假设", unverified: "待核验", ai: "AI 待确认" };
  const filtered = k === "all" ? items : items.filter((x) => x.kind === k);
  const tab = (t, label, n) => `<button class="fbtn display ${k === t ? "on" : ""}" data-act="ev-tab" data-kind="${t}">${label} ${n}</button>`;
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">EVIDENCE LEDGER / 证据表</div><h3 class="serif">出处账本 · 计数 = 账本行数</h3><div class="display prov-val tabular">${items.length} 行</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="ev-tabs">${tab("all", "全部", items.length)}${tab("source", "出处", counts.sources)}${tab("assumption", "假设", counts.assumptions)}${tab("unverified", "待核验", counts.unverified)}${tab("ai", "AI", counts.aiPending)}</div>
    <div class="ev-list">${filtered.map((it) => `<div class="evd-item ${it.kind}">
        <div class="evd-kind display xs">${labelOf[it.kind]}</div>
        <div class="evd-main"><b class="serif">${esc(it.label)}</b><p class="serif-sm">${esc(it.detail)}</p><p class="serif-xs">${esc(it.anchor)}</p></div>
      </div>`).join("") || '<p class="serif-sm dim">无记录。</p>'}</div>
    <div class="prov-note serif-sm">出处 ${counts.sources} · 假设 ${counts.assumptions} · 待核验 ${counts.unverified} · AI 待确认 ${counts.aiPending}；与顶栏证据表数字一致。</div>`;
  showDrawer();
}

/* ---------- M4 提交动作 ---------- */
/* ---------- Keychain 界面入口（macOS 原生桥 / Web 演示回退） ---------- */
function aiCfg() {
  let endpoint = "https://api.openai.com/v1/chat/completions", model = "gpt-4o-mini";
  try { endpoint = localStorage.getItem("cevtuo.ai.endpoint") || endpoint; model = localStorage.getItem("cevtuo.ai.model") || model; } catch {}
  return { endpoint, model };
}
function openKeyDrawer() {
  ensureDrawerBackdrop();
  const native = !!(window.CevtuoNative && window.CevtuoNative.keychain);
  const saved = native ? "" : (() => { try { return localStorage.getItem("cevtuo.key.margin-ai") || ""; } catch { return ""; } })();
  const signSaved = native ? "" : (() => { try { return localStorage.getItem("cevtuo.sign.key") || ""; } catch { return ""; } })();
  const cfg = aiCfg();
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">KEYCHAIN / 本机密钥与 AI</div><h3 class="serif">AI Key · 仅存本机</h3><div class="display prov-val tabular">${native ? "macOS Keychain" : "Web 本机"}</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="key-form">
      <div class="key-account serif-sm">账户 <span class="chip input">margin-ai</span></div>
      <label class="serif-sm">密钥 / API Key
        <input id="keyValue" class="key-input" type="password" value="${esc(saved)}" autocomplete="off" spellcheck="false" placeholder="${native ? "写入 macOS Keychain（不随 .manifest 导出）" : "Web：仅存本机 localStorage"}">
      </label>
      <div class="key-actions">
        <button class="prov-btn display" data-act="key-save">保存</button>
        <button class="prov-btn display" data-act="key-load">读取</button>
      </div>
      <label class="serif-sm">AI 接口地址（OpenAI-compatible chat/completions）
        <input id="aiEndpoint" class="key-input" type="url" value="${esc(cfg.endpoint)}" autocomplete="off" spellcheck="false">
      </label>
      <label class="serif-sm">模型名
        <input id="aiModel" class="key-input" value="${esc(cfg.model)}" autocomplete="off" spellcheck="false">
      </label>
      <div class="key-actions">
        <button class="prov-btn display" data-act="ai-generate">联网生成建议（发送当前条款文本）</button>
      </div>
      <p class="prov-note serif-sm">AI 只返回建议与依据，写入事件供人工确认（clause.decide）；不改数字、不代签结论。发送内容仅限当前标书条款原文与产品名，不含密钥 / 市场档案 / 附件内容。</p>
      <label class="serif-sm">.manifest 签名密钥（可选 · HMAC-SHA-256）
        <input id="signValue" class="key-input" type="password" value="${esc(signSaved)}" autocomplete="off" spellcheck="false" placeholder="本机对称签名密钥，不随 .manifest 导出">
      </label>
      <div class="key-actions">
        <button class="prov-btn display" data-act="sign-save">保存签名密钥</button>
      </div>
      <p class="prov-note serif-sm">${native ? "密钥通过 WKWebView 原生桥写入 macOS Keychain（service com.cevtuo.manifest）；" : "当前在浏览器中运行：演示回退写入 localStorage；"}不进状态哈希、不随 .manifest 导出。签名是对称 HMAC，供本机 / 同密钥方校验完整性。</p>
    </div>`;
  showDrawer();
}
function saveKey() {
  const el = document.getElementById("keyValue");
  const value = el ? el.value : "";
  if (!value) { toast("请输入密钥"); return; }
  const cfg = aiCfg();
  const ep = document.getElementById("aiEndpoint")?.value.trim() || cfg.endpoint;
  const md = document.getElementById("aiModel")?.value.trim() || cfg.model;
  try { localStorage.setItem("cevtuo.ai.endpoint", ep); localStorage.setItem("cevtuo.ai.model", md); } catch {}
  if (window.CevtuoNative && window.CevtuoNative.keychain && window.CevtuoNative.keychain.set) {
    window.CevtuoNative.keychain.set("margin-ai", value);
    toast("已发送到 macOS Keychain");
  } else {
    try { localStorage.setItem("cevtuo.key.margin-ai", value); } catch {}
    toast("Web 模拟：已保存到 localStorage（非 Keychain）");
  }
}
function loadKey() {
  if (window.CevtuoNative && window.CevtuoNative.keychain && window.CevtuoNative.keychain.get) {
    window.CevtuoNative.keychain.get("margin-ai");
    toast("读取请求已发送到 Keychain");
    return;
  }
  let v = "";
  try { v = localStorage.getItem("cevtuo.key.margin-ai") || ""; } catch {}
  const el = document.getElementById("keyValue");
  if (el) el.value = v;
  toast(v ? "已从本机读取" : "本机未保存密钥");
}
function saveSignKey() {
  const v = document.getElementById("signValue")?.value || "";
  if (!v) { toast("请输入签名密钥"); return; }
  if (window.CevtuoNative && window.CevtuoNative.keychain?.set) window.CevtuoNative.keychain.set("signing", v);
  else { try { localStorage.setItem("cevtuo.sign.key", v); } catch {} }
  toast("签名密钥已保存（仅本机）");
}
function readSignKeySync() {
  try { return localStorage.getItem("cevtuo.sign.key") || ""; } catch { return ""; }
}
function requestSignKeyNative() {
  if (window.CevtuoNative && window.CevtuoNative.keychain?.get) window.CevtuoNative.keychain.get("signing");
  else toast("本机未保存签名密钥");
}
async function generateAiSuggestions(keyOverride) {
  if (isReviewing()) { toast("回看状态下不可生成建议 · 先点「现在」"); return; }
  const s = activeState();
  const clauses = (s.tender?.clauses || []).filter((c) => !(s.bid?.matrix?.[c.id]));
  if (!clauses.length) { toast("没有待定条款需要生成建议"); return; }
  const cfg = aiCfg();
  const ep = document.getElementById("aiEndpoint")?.value.trim() || cfg.endpoint;
  const md = document.getElementById("aiModel")?.value.trim() || cfg.model;
  try { localStorage.setItem("cevtuo.ai.endpoint", ep); localStorage.setItem("cevtuo.ai.model", md); } catch {}
  let key = keyOverride || document.getElementById("keyValue")?.value || "";
  if (!key) { try { key = localStorage.getItem("cevtuo.key.margin-ai") || ""; } catch {} }
  if (!key) {
    if (window.CevtuoNative && window.CevtuoNative.keychain?.get) {
      pendingAiRequest = true;
      window.CevtuoNative.keychain.get("margin-ai");
      toast("正在从 Keychain 读取密钥后生成…");
    } else toast("请先输入并保存 AI Key");
    return;
  }
  const payloadClauses = clauses.slice(0, 30).map((c) => ({ section: c.section, text: c.text }));
  const prompt = `你是投标读标助手。只给建议，不给结论，不改数字。产品：${s.product.name}。请逐条判断以下 RFP 条款的投标响应状态（Comply / Partial / Deviate / N/A / Unresolved）与置信度，并给出简短依据；缺证据时必须 Unresolved 或 Deviate。只输出 JSON：{"suggestions":[{"section":"§3.4","status":"Unresolved","confidence":0.55,"basis":"..."}]}。条款：${JSON.stringify(payloadClauses)}`;
  toast("正在请求 AI 建议…");
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    const res = await fetch(ep, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({ model: md, temperature: 0, messages: [{ role: "user", content: prompt }] }),
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error("HTTP " + res.status + " " + (await res.text()).slice(0, 120));
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? data.content ?? "";
    const txt = typeof content === "string" ? content : JSON.stringify(content);
    const jsonStr = txt.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "");
    let parsed;
    try { parsed = JSON.parse(jsonStr); } catch {
      const m = jsonStr.match(/\{[\s\S]*\}/);
      if (!m) throw new Error("AI 返回不是 JSON");
      parsed = JSON.parse(m[0]);
    }
    const list = Array.isArray(parsed) ? parsed : (parsed.suggestions || []);
    const valid = ["Comply", "Partial", "Deviate", "N/A", "Unresolved"];
    let applied = 0;
    for (const sug of list) {
      const sec = String(sug.section || "").replace(/^§?/, "§");
      const c = clauses.find((x) => x.section === sec || x.section === String(sug.section || ""));
      if (!c) continue;
      const status = valid.includes(sug.status) ? sug.status : "Unresolved";
      const conf = Math.max(0, Math.min(1, Number(sug.confidence) || 0.5));
      if (status === "Comply" || status === "Partial") {
        // AI 仍可建议，但条款缺证据时由有效状态规则阻止直接确认；建议照存供人复核
      }
      appendWithAb({ type: "ai.suggest", cid: c.id, status, confidence: conf, basis: String(sug.basis || "AI 建议"), source: md, at: new Date().toISOString() });
      applied++;
    }
    if (!applied) throw new Error("AI 返回中没有可匹配的条款 section");
    closeDrawer();
    render();
    toast(`AI 已生成 ${applied} 条建议（仅建议，需到 BID 人工确认）`);
  } catch (e) {
    pendingAiRequest = false;
    toast("AI 请求失败：" + (e.name === "AbortError" ? "超时" : e.message));
  }
}
function saveSignKeyIfNeeded() {}

function forkFromTwin() {
  if (isReviewing()) return;
  ensureTwinsInit();
  const seq = Math.max(0, Math.min(log.head, twinSeq));
  if (seq >= log.head) { toast("当前已是最后一刻，无可派生差异"); return; }
  const origHash = hashState(log.state);
  const fork = log.forkAt(seq);
  archivedLogs.push({ log, hash: origHash, fromSeq: seq });
  log = fork;
  persistWorkspace();
  replayIdx = log.head;
  twinSeq = 0; twinArchive = false; lastClearDelta = null; proveAb = null; lastChange = null; dossierStamp = null;
  toast(`已从 #${seq} 派生新分支 · 原案保留（哈希 ${origHash.slice(0, 8)}）`);
  render();
}
function appendTwinsToDossier() {
  if (isReviewing()) return;
  const { leftState, rightState, leftLabel, rightLabel } = twinStates();
  const diff = diffStates(leftState, rightState);
  const clL = clearView(leftState), clR = clearView(rightState);
  const eL = economicsOf(leftState), eR = economicsOf(rightState);
  const title = `对案台：${leftLabel} vs ${rightLabel}`;
  const summary = `${diff.total} 项差异（BID ${diff.gates.bid} · PROVE ${diff.gates.prove} · CLEAR ${diff.gates.clear}）· 最早发运 D+${clL.shipDays} → D+${clR.shipDays} · 回本 ${eL.paybackMonths.toFixed(1)} → ${eR.paybackMonths.toFixed(1)} 月`;
  appendWithAb({ type: "dossier.append", kind: "twins", title, summary });
  toast("已压入案卷附录 · 对案台");
  finishEvent([{ text: `压入案卷 · ${title}`, kind: "" }, { text: summary, kind: "" }], []);
}
function addRedTeamClarification(idx) {
  if (isReviewing()) return;
  const rt = redTeam(activeState(), [...ensureRtSelected()]);
  const kq = rt.killerQuestions[idx];
  if (!kq) return;
  const ev = redTeamClarificationEvent(activeState(), kq);
  if (!ev) { toast("该杀手问题已加入澄清问题单"); return; }
  appendWithAb(ev);
  toast(`澄清 ${ev.id} 已加入 · ${kq.rule} · ${kq.clauseId}`);
  finishEvent([{ text: `澄清 ${ev.id} 已加入 · ${kq.rule} · ${kq.clauseId}`, kind: "" }], ["bid"]);
}
function saveRedTeamNote() {
  if (isReviewing()) return;
  const rt = redTeam(activeState(), [...ensureRtSelected()]);
  const ev = redTeamNoteEvent(rt);
  appendWithAb(ev);
  toast(`风险纪要已写入案卷附录 · ${rt.runId}`);
  finishEvent([{ text: `风险纪要 ${rt.runId} 已收 · 崩坏 ${rt.collapsedGates.map((g) => g.toUpperCase()).join(" → ") || "无"}`, kind: "" }], []);
}

function renderFoldout() {
  if (!foldout) { foldoutEl.hidden = true; foldoutEl.innerHTML = ""; foldoutShown = null; stopProvePlayback(); hideXray(); return; }
  const stable = foldoutShown === foldout;
  foldoutShown = foldout;
  if (proveAnim) { cancelAnimationFrame(proveAnim); proveAnim = null; }
  const s = activeState();
  const d = activeDerive();
  const review = isReviewing();
  let title = "", sub = "", body = "";

  if (foldout === "bid") {
    title = T("fold.bid.title"); sub = T("fold.bid.sub");
    body = renderBidBody(s, stable, review);
  }

  if (foldout === "prove") {
    title = T("fold.prove.title"); sub = T("fold.prove.sub");
    body = renderProveBody(s, d, stable, review);
  }

  if (foldout === "clear") {
    title = T("fold.clear.title"); sub = T("fold.clear.sub");
    body = renderClearBody(s, d, review);
  }

  if (foldout === "twins") {
    title = T("fold.twins.title"); sub = T("fold.twins.sub");
    body = renderTwinsBody(s, review);
  }

  if (foldout === "redteam") {
    title = T("fold.redteam.title"); sub = T("fold.redteam.sub");
    body = renderRedTeamBody(s, review);
  }

  if (foldout === "dossier") {
    title = T("fold.dossier.title"); sub = T("fold.dossier.sub");
    if (!dossierStamp) dossierStamp = { hash: hashState(s), seq: replayIdx };
    body = renderDossierBody(s, d, review);
  }

  const prevBody = foldoutEl.querySelector(".foldout-body");
  const keepTop = (stable && prevBody) ? prevBody.scrollTop : 0;
  foldoutEl.hidden = false;
  foldoutEl.className = "foldout" + (stable ? " stable" : "");
  foldoutEl.innerHTML = `
    <div class="foldout-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="fold-spine" aria-hidden="true"><i class="b"></i><i class="a"></i></div>
      <div class="foldout-head">
        <div class="ft"><button class="back-btn display" data-act="close-foldout" title="返回活舱单（Esc）">${T("nav.sheet")}</button><b class="display">${esc(title)}</b><span class="display xs">${esc(sub)} · ${esc(s.meta.title)}</span>${review ? `<span class="fs-review display">回看 #${replayIdx} · 只读</span><button class="uk-link sm display" data-act="fs-now">${T("common.toNow")}</button>` : ""}</div>
        <button class="uk-link display foldout-close" data-act="close-foldout">${T("nav.close")} <span class="xs">ESC</span></button>
      </div>
      <div class="foldout-body">${body}</div>
    </div>`;
  if (stable && keepTop > 0) {
    const nb = foldoutEl.querySelector(".foldout-body");
    if (nb) nb.scrollTop = keepTop;
  }
  if (foldout === "prove") initProveReplay(stable);
  else stopProvePlayback();
  localizeUi();
}

/* ================= M2 · PROVE 推演（LAB / FORGE / ECON / BACKSOLVE / X-RAY） ================= */
const safeSim = (st) => { try { return simulateRun(st); } catch { return null; } };
const simKey = (sm) => sm ? [sm.cars, sm.units, sm.cycleSec, sm.collectSec, sm.travelSec].join("|") : "";
const summarizeSim = (sm) => ({ cars: sm.cars, units: sm.units, collectSec: sm.collectSec, travelSec: sm.travelSec, cycleSec: sm.cycleSec, marginSec: sm.marginSec, status: sm.status, limitSec: sm.limitSec });
const fmtMargin = (sec) => `${sec >= 0 ? "+" : "−"}${(Math.abs(sec) / 60).toFixed(1)} min`;
const fmtWan = (v) => `${v < 0 ? "−" : ""}¥${(Math.abs(v) / 10000).toFixed(1)} 万`;
const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
const SHORT_CLOUD = { "edge-local": "本地边缘", "alibaba-intl": "阿里云国际", "tencent-intl": "腾讯云国际" };
let xrayPendingEl = null;
let sliderCancelUntil = 0;

function proveForgeParams(s) {
  const base = s.prove?.acceptance || { confidence: 0.95, marginPct: 0.03 };
  return forgePreview ? { confidence: forgePreview.confidence ?? base.confidence, marginPct: forgePreview.marginPct ?? base.marginPct } : { confidence: base.confidence, marginPct: base.marginPct };
}
function liveBsSel() {
  if (!bsSel) bsSel = { target: "payback", compare: "<=", value: TARGETS.payback.defaultTarget, param: null };
  return bsSel;
}

function coverageRingHtml(coverage) {
  const r = 22, c = 2 * Math.PI * r;
  const pct = coverage.total ? coverage.covered / coverage.total : 0;
  return `<svg class="cov-ring" viewBox="0 0 60 60" role="img" aria-label="现场条件覆盖率 ${coverage.pct}%">
    <circle cx="30" cy="30" r="${r}" class="cov-bg"/>
    <circle cx="30" cy="30" r="${r}" class="cov-fg" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(2)}"/>
    <text x="30" y="29" text-anchor="middle" class="cov-num display">${coverage.covered}/${coverage.total}</text>
    <text x="30" y="41" text-anchor="middle" class="cov-pct display">${coverage.pct}%</text>
  </svg>`;
}

function forgeOutHtml(s, proto) {
  if (proto.empty) return `<p class="serif-sm dim">当前标书没有识别率（accuracy_pct）指标 → 不生成验收协议（无指标不出数）。</p>`;
  const idx = Math.max(0, Math.min(forgeTargetIdx, proto.targets.length - 1));
  const sel = proto.targets[idx];
  const cards = proto.targets.map((t, i) => `
    <div class="forge-card ${i === idx ? "sel" : ""}">
      <div class="fc-top">
        <button class="fc-pick display" data-act="forge-target" data-idx="${i}">${esc(t.label)} <em>≥${t.targetPct}%</em></button>
        <span class="chip input">${esc(t.section)} · p.${t.page}</span>
        <button class="more display" data-act="prov" data-chain="acceptance">出处链 →</button>
      </div>
      <div class="fc-n"><b class="display">${t.n}</b><span class="display xs">最小样本量 N</span></div>
      <div class="fc-formula serif-sm">正态 n = ${t.nNormal} · Wilson n = ${t.nWilson} · z = ${t.z}（双侧置信 ${proto.params.confidencePct}%）</div>
      <div class="fc-rule serif-sm"><b class="display xs">通过判定</b>${esc(t.decisionRule)}</div>
      <div class="fc-rule serif-sm"><b class="display xs">复测规则</b>${esc(t.retestRule)}</div>
    </div>`).join("");
  const matrix = `
    <div class="matrix-wrap">
      <div class="mx-head display xs">抽检矩阵 · ${esc(sel.label)} ≥${sel.targetPct}% · 每格最少样本（合计 ${sel.n}）</div>
      <div class="mx-grid" style="grid-template-columns:90px repeat(${sel.matrix.angles.length}, minmax(0,1fr))">
        <span class="mx-corner display xs">光照 ＼ 角度·污损</span>
        ${sel.matrix.angles.map((a) => `<span class="mx-col display xs">${esc(a)}</span>`).join("")}
        ${sel.matrix.lights.map((light) => `
          <span class="mx-row display xs">${esc(light)}</span>
          ${sel.matrix.cells.filter((c) => c.light === light).map((c) => `<span class="mx-cell display tabular" title="${esc(c.light)} × ${esc(c.angle)}">${c.count}</span>`).join("")}
        `).join("")}
      </div>
      <div class="mx-foot serif-sm dim">光照 4 × 角度与污损 5 = ${sel.matrix.total} 格 · 最小格 ${sel.matrix.minPerCell} · 覆盖率环 ${proto.coverage.pct}%</div>
    </div>`;
  const nonAcc = proto.nonAccuracy.map((x) => `
    <div class="nonacc">
      <div class="na-top"><span class="display xs">${esc(x.section || "RFP")}</span><b class="serif">${esc(x.label)}</b></div>
      <p class="serif-sm"><span class="dim">步骤：</span>${esc(x.step)}</p>
      <p class="serif-sm"><span class="dim">证据：</span>${(x.evidence || []).map((e) => `<span class="chip input">${esc(e)}</span>`).join(" ")}</p>
      <p class="serif-sm dim">复测：${esc(x.retestRule)}</p>
    </div>`).join("");
  return `<div class="forge-cards">${cards}</div>${matrix}
    <div class="nonacc-wrap"><div class="mx-head display xs">非识别指标 · 测试步骤 + 证据 + 复测</div>${nonAcc}</div>`;
}

function renderForgeSection(s, review, proto, targets) {
  const p = proto.params;
  const confBtns = [0.90, 0.95, 0.99].map((c) => `<button class="fbtn display ${Math.abs(p.confidence - c) < 1e-6 ? "on" : ""}" data-act="forge-param" data-key="confidence" data-val="${c}" ${review ? "disabled" : ""}>${Math.round(c * 100)}%</button>`).join("");
  const marginBtns = [0.02, 0.03, 0.05, 0.07].map((m) => `<button class="fbtn display ${Math.abs(p.marginPct - m) < 1e-6 ? "on" : ""}" data-act="forge-param" data-key="marginPct" data-val="${m}" ${review ? "disabled" : ""}>±${Math.round(m * 100)}%</button>`).join("");
  const committed = s.prove?.acceptance;
  return `
  <section class="prove-sec" id="prove-forge">
    <div class="psec-head">
      <h4 class="bid-sec-h display">02 / ACCEPTANCE FORGE · 验收锻造台</h4>
      ${committed ? `<span class="forge-stamp display">已写入 · 置信 ${Math.round(committed.confidence * 100)}% / ±${+(committed.marginPct * 100).toFixed(1)}%</span>` : `<span class="chip assume">未写入协议</span>`}
    </div>
    <div class="forge-grid">
      <div class="forge-controls">
        <div class="forge-targets">
          <span class="display xs muted">RFP 识别率指标（指标层 · 带原文锚点）</span>
          <div class="ft-chips">${targets.map((t) => `<span class="chip rfp">${esc(t.label)} ≥${t.targetPct}% · ${esc(t.section)}</span>`).join("") || '<span class="chip sig">无识别率指标 → 不生成协议</span>'}</div>
        </div>
        <div class="forge-row"><span class="display xs muted">置信水平</span><div class="fbtns">${confBtns}</div></div>
        <div class="forge-row"><span class="display xs muted">允许误差</span><div class="fbtns">${marginBtns}</div></div>
        <div class="forge-row cover-row"><div id="forgeCover">${coverageRingHtml(proto.coverage)}</div>
          <div class="serif-sm"><b class="display xs">现场条件覆盖率</b><br>${proto.coverage.covered}/${proto.coverage.total} 种光照 × 角度·污损组合进入抽检矩阵${committed ? "" : "（预览 · 未写入）"}</div></div>
        <button class="btn-solid display forge-commit-btn" data-act="forge-commit" ${review || proto.empty ? "disabled" : ""}>${committed ? "更新验收协议 →" : "写入验收协议 →"}</button>
        <p class="serif-sm dim">置信 / 误差变化实时重算右侧：最小样本量（正态 + Wilson）、通过判定、复测规则、抽检矩阵；点「写入验收协议」才落事件并进入案卷。</p>
      </div>
      <div id="forgeOut">${forgeOutHtml(s, proto)}</div>
    </div>
  </section>`;
}

function tornadoHtml(s, metric) {
  const tor = tornado(s, metric);
  const fmt = metric === "payback" ? (v) => `${v.toFixed(1)} 月` : metric === "tco" ? fmtWan : (v) => `${v.toFixed(1)} min`;
  const maxSpan = Math.max(...tor.rows.map((r) => r.span), 1e-9);
  const rows = tor.rows.map((r) => {
    const lo = Math.min(r.lowResult, r.highResult), hi = Math.max(r.lowResult, r.highResult);
    const negPct = (Math.max(0, tor.base - lo) / maxSpan) * 50;
    const posPct = (Math.max(0, hi - tor.base) / maxSpan) * 50;
    const left = Math.max(0, 50 - negPct), width = Math.max(1.5, negPct + posPct);
    return `<div class="tor-row">
      <div class="tor-lab"><span class="display xs">${esc(r.code)}</span> <span class="serif-sm">${esc(r.label)}</span></div>
      <div class="tor-track"><i class="tor-mid"></i><i class="tor-bar" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%"></i></div>
      <div class="tor-vals display xs"><span>${esc(fmt(lo))} <em>${esc(r.minDisplay)}</em></span><span>${esc(fmt(hi))} <em>${esc(r.maxDisplay)}</em></span></div>
    </div>`;
  }).join("");
  return `<div class="tor-head">
      <span class="display xs muted">敏感度龙卷风 · 基准 ${esc(fmt(tor.base))}</span>
      <div class="tor-tabs">${[["payback", "回本"], ["tco", "5 年 TCO"], ["cycle", "节拍"]].map(([k, n]) => `<button class="fbtn display ${metric === k ? "on" : ""}" data-act="tornado-metric" data-metric="${k}">${n}</button>`).join("")}</div>
    </div><div class="tor-rows">${rows}</div>`;
}

function renderEconSection(s, econ, review) {
  const ledger = assumptionLedger(s);
  const A = CLOUD_MAPPINGS[econ.provider];
  const provBtns = Object.values(CLOUD_MAPPINGS).map((m) => `<button class="fbtn display prov-btn ${econ.provider === m.id ? "on" : ""}" data-act="set-cloud" data-provider="${m.id}" ${review ? "disabled" : ""}>${esc(SHORT_CLOUD[m.id])}</button>`).join("");
  const ledgerRows = ledger.map((a) => `
    <div class="as-row">
      <span class="as-code display">${esc(a.code)}</span>
      <span class="chip assume">假设</span>
      <span class="as-label serif">${esc(a.label)}</span>
      <span class="as-edit" data-xray="${esc(a.id)}" title="按住 600ms 或按住 ⌥ 看影响面">
        ${a.enum
          ? a.options.map((o) => `<button class="fbtn display ${a.value === o ? "on" : ""}" data-act="set-cloud" data-provider="${o}" ${review ? "disabled" : ""}>${esc(SHORT_CLOUD[o])}</button>`).join("")
          : `<input class="asin display tabular" type="number" data-assumption="${esc(a.id)}" min="${a.min * a.uiScale}" max="${a.max * a.uiScale}" step="${a.step * a.uiScale}" value="${+(a.value * a.uiScale).toFixed(4)}" ${review ? "disabled" : ""} aria-label="${esc(a.label)}">
             <span class="as-cur display">${esc(a.display)}</span>`}
      </span>
      <span class="as-note serif-sm dim">${esc(a.note)}</span>
    </div>`).join("");
  return `
  <section class="prove-sec" id="prove-econ">
    <div class="psec-head">
      <h4 class="bid-sec-h display">03 / ECONOMICS · 经济账本 · 假设账本 · 云边端</h4>
      <span class="chip assume">演示参数 · 假设全部标黄可改</span>
    </div>
    <div class="econ-grid">
      <div class="econ-col">
        <div class="econ-table">
          <div class="et-sec display xs">CAPEX · 一次性</div>
          ${econ.capexLines.map((l) => `<div class="et-row"><span class="serif-sm">${esc(l.label)}</span><span class="display tabular">${fmtWan(l.value)}</span><em class="serif-sm dim">${esc(l.note)}</em></div>`).join("")}
          <div class="et-total"><span class="display xs">CAPEX 合计</span><b class="display tabular" data-out="o_capex">${fmtWan(econ.capex)}</b></div>
          <div class="et-sec display xs">OPEX · 每月</div>
          ${econ.opexLines.map((l) => `<div class="et-row"><span class="serif-sm">${esc(l.label)}</span><span class="display tabular">¥${Math.round(l.value).toLocaleString("en-US")}</span><em class="serif-sm dim">${esc(l.note)}</em></div>`).join("")}
          <div class="et-total"><span class="display xs">月 OPEX 合计 · 年 ¥${Math.round(econ.opexAnnual).toLocaleString("en-US")}</span><b class="display tabular" data-out="o_opex">¥${Math.round(econ.opexMonthly).toLocaleString("en-US")}/月</b></div>
          <div class="et-sum">
            <div><span class="display xs muted">月度人工节省</span><b class="display" data-out="o_saving">¥${econ.monthlySaving.toLocaleString("en-US")}</b></div>
            <div><span class="display xs muted">回本周期（毛）</span><b class="display" data-out="o_payback">${econ.paybackMonths.toFixed(1)} 月</b></div>
            <div><span class="display xs muted">净月度收益</span><b class="display">¥${Math.round(econ.netMonthlyBenefit).toLocaleString("en-US")}</b></div>
            <div><span class="display xs muted">${econ.periodYears} 年 TCO</span><b class="display" data-out="o_tco">${fmtWan(econ.tco)}</b></div>
            <div><span class="display xs muted">ROI</span><b class="display" data-out="o_roi">${econ.roiPct.toFixed(1)}%</b></div>
          </div>
        </div>
        <div class="cloud-box">
          <div class="cloud-head"><span class="display xs">云边端成本 · 服务映射口径</span><div class="cloud-btns">${provBtns}</div></div>
          <table class="cloud-table serif-sm">
            <thead><tr><th>角色</th><th>映射服务</th><th>月费</th></tr></thead>
            <tbody>${A.services.map((x) => `<tr><td>${esc(x.role)}</td><td>${esc(x.service)}</td><td class="display tabular">¥${x.monthlyYuan}</td></tr>`).join("")}</tbody>
          </table>
          <p class="serif-sm"><b>${esc(A.name)}</b> · ${esc(A.residency)}</p>
          <p class="serif-sm dim">${esc(A.note)}</p>
        </div>
      </div>
      <div class="econ-col">
        <div id="tornadoBox" class="tornado">${tornadoHtml(s, tornadoMetric)}</div>
        <p class="serif-sm dim">龙卷风：每个假设推到边界 [min, max] 看目标摆动幅度；条越长越敏感。数据全部来自确定性内核。</p>
      </div>
    </div>
    <div class="assume-ledger">
      <div class="al-head display xs">假设账本 · 全部标黄 · 改完即入事件日志（可倒带）</div>
      ${ledgerRows}
    </div>
  </section>`;
}

function backsolveOutHtml(s, bs, review) {
  const p = bs.primary;
  const T = TARGETS[bs.target];
  const opSym = (op) => (op === "<=" ? "≤" : "≥");
  const leverChips = bs.sensitivity.map((x) => `<button class="lev-chip display ${bs.param === x.param ? "on" : ""}" data-act="bs-param" data-param="${x.param}" title="范围摆幅 ${esc(x.lowDisplay)} → ${esc(x.highDisplay)}">${esc(x.code)} ${esc(x.label)} <em>摆幅 ${x.span.toFixed(1)}</em></button>`).join("");
  let verdict;
  if (p.feasible && p.unconstrained) {
    verdict = `<div class="bs-verdict display green">全范围可行</div><p class="serif-sm">${esc(p.label)} 在 [${esc(fmtFieldValue(p.param, p.min))}..${esc(fmtFieldValue(p.param, p.max))}] 内任意取值都满足目标 ${bs.compare} ${esc(T.fmt(bs.value))}。</p>`;
  } else if (p.feasible) {
    verdict = `<div class="bs-verdict display">可行域：${esc(p.label)} <b>${opSym(p.op)} ${esc(fmtFieldValue(p.param, p.boundary))}</b></div>
      <p class="serif-sm">推荐值 <b>${opSym(p.op)} ${esc(fmtFieldValue(p.param, p.recommended))}</b> → ${esc(bs.targetLabel)} = ${esc(T.fmt(p.resultAtRecommended))}（目标 ${opSym(bs.compare)} ${esc(T.fmt(bs.value))} ± ${bs.tol}）· 当前 ${esc(p.currentDisplay)} ${bs.satisfiedNow ? '<span class="chip verify">当前已满足</span>' : ""}</p>`;
  } else {
    const g = bs.globalBest;
    verdict = `<div class="bs-verdict display red">无解 · 最好只能到 ${esc(g ? g.display : "—")}</div>
      <p class="serif-sm">${g ? `差距 ${esc(g.gapDisplay)} · 全局最佳杠杆：${esc(g.code)} ${esc(g.label)} → ${esc(g.atDisplay)}` : "当前无可用杠杆"}（本杠杆 ${esc(p.label)} 最好 ${esc(T.fmt(p.best))}）</p>`;
  }
  const walls = bs.walls.length ? `<div class="bs-walls">${bs.walls.map((w) => `<span class="chip ${w.status === "green" ? "verify" : w.status === "red" ? "sig" : "assume"}">${esc(w.gate)} · ${esc(w.text)}</span>`).join("")}</div>` : "";
  const envRows = bs.envelope.map((e) => `
    <div class="env-row ${e.feasible ? (e.unconstrained ? "ok" : "feas") : "no"}">
      <span class="env-code display">${esc(e.code)}</span>
      <span class="env-name serif">${esc(e.label)}</span>
      <span class="env-bracket display">${e.feasible ? (e.unconstrained ? "[ 全范围可行 ]" : `[ ${opSym(e.op)} ${esc(fmtFieldValue(e.param, e.boundary))} ]`) : `[ 不可达 · 最好 ${esc(T.fmt(e.best))} ]`}</span>
      <span class="env-now display xs">当前 ${esc(e.currentDisplay)}</span>
    </div>`).join("");
  const applied = s.prove?.appliedBacksolves || [];
  const ledger = applied.length ? `<div class="bs-ledger serif-sm dim">出处账本 · 已应用反推 ${applied.slice(-3).map((a) => `${esc(a.runId)} → ${esc(FIELDS[a.param] ? FIELDS[a.param].label : a.param)} ${esc(fmtFieldValue(a.param, a.value))}`).join(" · ")}</div>` : "";
  return `
    <div class="bs-run display xs">反推 ${esc(bs.runId)} · 目标 ${esc(bs.targetLabel)} ${opSym(bs.compare)} ${esc(T.fmt(bs.value))} · 容差 ±${bs.tol} · 确定性重算（不改案卷）</div>
    <div class="bs-levers"><span class="display xs muted">敏感度排序 · 选杠杆</span><div class="lev-chips">${leverChips}</div></div>
    <div class="bs-result">${verdict}${walls}</div>
    <div class="bs-env"><div class="display xs muted">可行域包络（输入字段边界）</div>${envRows}</div>
    <div class="bs-actions">
      <button class="btn-solid display" data-act="bs-apply" ${review || !bs.applyable ? "disabled" : ""}>${bs.satisfiedNow ? "当前已满足目标" : p.feasible ? "应用至案卷 →" : "无可行解"}</button>
      <span class="serif-sm dim">${bs.applyable ? "应用后写入事件并触发联动（可倒带）" : bs.satisfiedNow ? "无需改动；包络边界为允许上限/下限" : "不可达：只展示差距，不写入"}</span>
    </div>
    ${ledger}`;
}

function renderBacksolveSection(s, review) {
  const sel = liveBsSel();
  const T = TARGETS[sel.target];
  const bs = backsolve(s, sel);
  const tabs = Object.values(TARGETS).map((t) => `<button class="fbtn display ${sel.target === t.id ? "on" : ""}" data-act="bs-target" data-target="${t.id}">${esc(t.label)}</button>`).join("");
  const presets = {
    payback: [[18, "回本 ≤ 18 月"], [14, "回本 ≤ 14 月"], [10, "回本 ≤ 10 月"]],
    cycle: [[30, "节拍 ≤ 30 min"], [25, "节拍 ≤ 25 min"], [15, "节拍 ≤ 15 min"]],
    shipDays: [[20, "发运 ≤ D+20"], [18, "发运 ≤ D+18"], [15, "发运 ≤ D+15"]],
  }[sel.target].map(([v, label]) => `<button class="fbtn display ${Number(sel.value) === v ? "on" : ""}" data-act="bs-preset" data-target="${sel.target}" data-compare="<=" data-value="${v}" ${review ? "disabled" : ""}>${label}</button>`).join("");
  const pct = Math.max(0, Math.min(100, ((bs.baseValue - T.min) / (T.max - T.min)) * 100));
  return `
  <section class="prove-sec" id="prove-backsolve">
    <div class="psec-head">
      <h4 class="bid-sec-h display">04 / BACKSOLVE · 反推可行域</h4>
      <span class="chip input">单目标 × 单参数 · 步进二分 + 敏感度排序</span>
    </div>
    <div class="bs-controls">
      <div class="bs-row"><span class="display xs muted">目标</span><div class="fbtns">${tabs}</div></div>
      <div class="bs-row"><span class="display xs muted">比较</span><div class="fbtns">
        <button class="fbtn display ${sel.compare === "<=" ? "on" : ""}" data-act="bs-compare" data-compare="<=" ${review ? "disabled" : ""}>≤ 不超过</button>
        <button class="fbtn display ${sel.compare === ">=" ? "on" : ""}" data-act="bs-compare" data-compare=">=" ${review ? "disabled" : ""}>≥ 不低于</button>
      </div></div>
      <div class="bs-row"><span class="display xs muted">快捷靶线</span><div class="fbtns">${presets}</div></div>
    </div>
    <div class="bs-chart">
      <div class="bs-axis display xs"><span>现状 ${esc(bs.baseDisplay)}</span><span id="bsAxisTarget">目标 ${sel.compare === "<=" ? "≤" : "≥"} ${esc(T.fmt(sel.value))}</span><span>容差 ±${bs.tol}</span></div>
      <div class="bs-track">
        <i class="bs-now" style="left:${pct.toFixed(1)}%"></i>
        <span class="bs-now-lab display xs" style="left:${pct.toFixed(1)}%">现状</span>
        <input type="range" id="bsValue" class="bs-range" min="${T.min}" max="${T.max}" step="${T.step}" value="${sel.value}" ${review ? "disabled" : ""} aria-label="反推目标线">
      </div>
      <div class="bs-scale display xs"><span>${T.fmt(T.min)}</span><span>拖动竖线设定目标线 · 松手前实时求根（不写案卷）</span><span>${T.fmt(T.max)}</span></div>
    </div>
    <div id="backsolveOut">${backsolveOutHtml(s, bs, review)}</div>
  </section>`;
}

function sliderFieldHtml(s, id, label, review) {
  const f = FIELDS[id];
  const v = getFieldValue(s, id);
  return `<label class="xsl-wrap">
    <span class="xsl-head display xs">${esc(label)} <b id="xval-${id}">${esc(fmtFieldValue(id, v))}</b></span>
    <input class="xslider" type="range" data-slider-field="${id}" data-xray="${id}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}" ${review ? "disabled" : ""} aria-label="${esc(label)}（X-Ray 预演）">
  </label>`;
}

function abGhostHtml(sim) {
  if (!proveAb) return "";
  if (proveAb.cars === sim.cars && proveAb.units === sim.units && Math.abs(proveAb.cycleSec - sim.cycleSec) < 1e-6 && proveAb.collectSec === sim.collectSec && proveAb.travelSec === sim.travelSec) return "";
  const ab = proveAb;
  const limitPct = ab.cycleSec > ab.limitSec ? Math.min(100, (ab.limitSec / ab.cycleSec) * 100) : 100;
  const ghostCars = Array.from({ length: Math.min(ab.cars, 60) }, () => '<i class="ghost-car"></i>').join("");
  const abTxt = ab.status === "green" ? `达标 · 余量 +${(ab.marginSec / 60).toFixed(1)} min` : `超时 ${(-ab.marginSec / 60).toFixed(1)} min`;
  const bTxt = sim.status === "green" ? `达标 · 余量 +${(sim.marginSec / 60).toFixed(1)} min` : `超时 ${(-sim.marginSec / 60).toFixed(1)} min`;
  return `
  <div class="ab-ghost">
    <div class="ab-line"><span class="display xs">A 跑（旧）· ${ab.cars} 节 · ${fmtSec(ab.cycleSec)} · ${abTxt}</span><button class="more display" data-act="prove-ab-clear">清除叠影 ✕</button></div>
    <div class="ab-track" style="--limit:${limitPct.toFixed(1)}%">${ghostCars}<i class="ab-limit"></i></div>
    <div class="ab-line b"><span class="display xs">B 跑（当前）· ${sim.cars} 节 · ${fmtSec(sim.cycleSec)} · ${bTxt}</span></div>
  </div>`;
}

function renderReplaySection(s, d, sim, econ, review) {
  const collectTimes = {};
  const reviews = [];
  for (const e of sim.events) {
    if (e.kind === "collect") collectTimes[`${e.car}-${e.end}`] = e.t1;
    if (e.kind === "review") reviews.push({ ...e, t: e.t0 });
  }
  const carsHtml = Array.from({ length: sim.cars }, (_, i) => {
    const car = i + 1;
    const showIdx = car === 1 || car === sim.cars || car % 5 === 0;
    const tA = collectTimes[`${car}-A`], tB = collectTimes[`${car}-B`];
    return `<div class="car" data-car="${car}" title="第 ${car} 节"><div class="ends"><span class="end" data-end="A" data-t="${tA ?? ""}"></span><span class="end" data-end="B" data-t="${tB ?? ""}"></span></div>${showIdx ? `<span class="idx display">${car}</span>` : ""}</div>`;
  }).join("");
  const robotsHtml = sim.robots.map((r) => `<i class="robot2" data-robot="${r.robot}" title="R${r.robot} · 第 ${r.startCar}–${r.endCar} 节"></i>`).join("");
  const reviewDots = reviews.map((r) => `<span class="rr-dot" data-t="${r.t}" title="第 ${r.car} 节 ${r.end} 端 · T+${fmtSec(r.t)}">${r.car}${r.end}</span>`).join("") || '<span class="serif-sm dim">无低置信度采集点</span>';
  const limitPct = sim.cycleSec > sim.limitSec ? Math.min(100, (sim.limitSec / sim.cycleSec) * 100) : 100;
  const w = sim.firstWait;
  const eventRows = sim.events.map((e) => `<div class="rl-row ${e.kind === "wait" || e.kind === "review" ? "hi" : ""}"><span class="rl-t display tabular">${fmtSec(e.t0)}</span><span class="rl-k display xs">${esc(e.kind)}</span><span class="serif-sm">${esc(e.label)}</span></div>`).join("");
  return `
  <section class="prove-sec" id="prove-replay">
    <div class="psec-head">
      <h4 class="bid-sec-h display">01 / RUN REPLAY · 确定性离散事件回放</h4>
      <span class="run-tag display">${esc(sim.runId)} · 输入哈希 ${sim.inputHash.toUpperCase()} · 事件 ${sim.events.length}</span>
    </div>
    <div class="lab2" id="labStage">
      <div class="lab-top">
        <div>
          <div class="lab-title display xs">DISCRETE EVENT SIMULATION / ${sim.cars} 节 · ${sim.units} 台 · ${sim.docks} 充电位 · 每端 ${sim.images} 图 + ≥${s.site.videoSec}s · 单点 ${sim.collectSec}s + 移动 ${sim.travelSec}s</div>
          <div class="lab-clock display tabular" id="labClock">00:00<span class="lab-limit-inline display">/ 限制 ${fmtSec(sim.limitSec)}</span></div>
          <div class="xray-preview-banner" id="xrayPreviewBanner" hidden></div>
        </div>
        <div class="lab-right">
          <div class="margin-ruler">
            <div class="mr-top display xs">余量尺 / MARGIN</div>
            <div class="mr-val display tabular ${sim.status === "red" ? "over" : ""}">${fmtMargin(sim.marginSec)}</div>
            <div class="mr-track"><i class="mr-fill ${sim.status === "red" ? "over" : ""}" style="width:${Math.max(0, Math.min(100, 50 + (sim.marginSec / sim.limitSec) * 150)).toFixed(1)}%"></i></div>
            <div class="mr-sub display xs">限制 ${fmtSec(sim.limitSec)} · 当前 ${fmtSec(sim.cycleSec)}</div>
          </div>
          <div class="lab-limit serif-sm">
            ${sim.cars} 节编组 · ${sim.collectSec}s 采集 + ${sim.travelSec}s 移动<br>
            ${sim.status === "red" ? `<span class="over">超时 ${(-sim.marginSec / 60).toFixed(1)} min</span>` : `余量 <b>+${(sim.marginSec / 60).toFixed(1)} min</b>`} · 最低电量 ${sim.minBatteryWh} kWh ≥ 保留 ${sim.reserveWh} kWh
          </div>
        </div>
      </div>
      ${abGhostHtml(sim)}
      <div class="rail2">
        <div class="rail-over" style="left:${limitPct.toFixed(1)}%"></div>
        <div class="rail-limitline" style="left:${limitPct.toFixed(1)}%"></div>
        <div class="rail-track">${carsHtml}</div>
        <div class="robot-layer">${robotsHtml}</div>
      </div>
      <div class="review-rail" id="reviewRail">
        <span class="display xs">复核队列 · 置信度 &lt;${s.site.confidenceThreshold}%</span>
        <div class="rr-dots">${reviewDots}</div>
        <span class="display xs muted">${sim.reviewCount} 点 / 列</span>
      </div>
      <div class="batt-strip" title="电量（保留 20%）"><i id="battFill" style="width:100%"></i></div>
      <div class="lab-foot">
        <button class="lab-btn display" data-act="prove-play">▶ 重跑回放</button>
        <div class="speed-btns">${[0.5, 1, 4, 16].map((sp) => `<button class="speed-btn display ${proveSpeed === sp ? "on" : ""}" data-act="prove-speed" data-speed="${sp}">${sp}×</button>`).join("")}</div>
        <input type="range" id="proveScrub" class="lab-scrub" min="0" max="${sim.cycleSec}" step="1" value="${Math.round(proveReplayT)}" ${review ? "" : ""} aria-label="回放时间轴">
        <span class="lab-res display" id="labRes">就绪</span>
      </div>
      <div class="wait-bubble" id="waitBubble" hidden>
        <b class="display">等待 <span data-wait-time>${w ? (w.t1 - w.t0).toFixed(1) : "0.0"}</span> s — 充电位被占用</b>
        <span class="serif-sm">原因：单充电桩（台数 ${sim.units} > 充电位 ${sim.docks}）</span>
        <button class="lab-btn display" data-act="prove-skip-wait">跳到解除时刻 →</button>
      </div>
    </div>
    <details class="runlog">
      <summary class="display">事件日志 ${sim.events.length} 条（= 沙盘事件）· 准备 ${sim.byKind.setup} · 移动 ${sim.byKind.travel} · 采集 ${sim.byKind.collect} · 复核 ${sim.byKind.review} · 等待 ${sim.byKind.wait} —— 展开逐条回放</summary>
      <div class="runlog-list">${eventRows}</div>
    </details>
    <div class="xray-bar">
      <div class="xray-hint display xs">X-RAY 预演 · 按住滑块 600ms 或按住 ⌥ 亮丝线并看影响面；拖动实时预演（不改案卷），松手才落改动；Esc 取消</div>
      <div class="xsliders">
        ${sliderFieldHtml(s, "cars", "编组", review)}
        ${sliderFieldHtml(s, "collectSec", "单点采集", review)}
        ${sliderFieldHtml(s, "travelSec", "移动定位", review)}
      </div>
    </div>
    <div class="prove-stats">
      <div class="stat ${sim.status === "green" ? "ok" : "bad"}"><div class="sk display">整列节拍</div><div class="sv serif" data-out="o_cycle">${sim.cycleMin.toFixed(1)}<small>min</small></div><div class="sd display" data-out="o_provestatus">${sim.status === "green" ? `达标 · 余量 +${(sim.marginSec / 60).toFixed(1)} min` : `超时 ${(-sim.marginSec / 60).toFixed(1)} min`} · <button class="more display" data-act="prov" data-chain="cycle">出处链 →</button></div></div>
      <div class="stat"><div class="sk display">余量尺</div><div class="sv serif" data-out="o_margin">${fmtMargin(sim.marginSec)}</div><div class="sd display">限制 ${fmtSec(sim.limitSec)} · ${sim.cars} 节</div></div>
      <div class="stat"><div class="sk display">单班续航</div><div class="sv serif" data-out="o_runtime">${fmt1(d.batteryRuntimeH)}<small>h</small></div><div class="sd display">${s.product.batteryWh} kWh · 0.15 kWh/h</div></div>
      <div class="stat"><div class="sk display">最低电量（守恒）</div><div class="sv serif" data-out="o_minbatt">${sim.minBatteryWh.toFixed(2)}<small>kWh</small></div><div class="sd display">保留值 ${sim.reserveWh} kWh · ≥ 20%</div></div>
      <div class="stat"><div class="sk display">采集点</div><div class="sv serif" data-out="o_points">${sim.collectedPoints}<small>端</small></div><div class="sd display">每端 ${sim.images} 图 + ≥${sim.videoSec}s 视频</div></div>
      <div class="stat"><div class="sk display">复核队列</div><div class="sv serif" data-out="o_review">${sim.reviewCount}<small>点/列</small></div><div class="sd display">复核率 A-03 ${sim.reviewRatePct}%</div></div>
      <div class="stat"><div class="sk display">单日数据量</div><div class="sv serif" data-out="o_data">${sim.dailyDataGb.toFixed(2)}<small>GB</small></div><div class="sd display">每点 ${sim.perPointMb} MB · 日均 ${economicsOf(s).dailyImages} 图</div></div>
      <div class="stat"><div class="sk display">峰值上行带宽</div><div class="sv serif" data-out="o_uplink">${sim.peakUplinkMbps.toFixed(1)}<small>Mbps</small></div><div class="sd display">每点数据 ÷ 采集耗时</div></div>
      <div class="stat"><div class="sk display">CAPEX</div><div class="sv serif" data-out="o_capex">${(econ.capex / 10000).toFixed(0)}<small>万元</small></div><div class="sd display">硬件 + 集成部署与培训</div></div>
      <div class="stat"><div class="sk display">回本周期</div><div class="sv serif" data-out="o_payback">${econ.paybackMonths.toFixed(1)}<small>月</small></div><div class="sd display">CAPEX ÷ 月度人工节省（毛） · <button class="more display" data-act="prov" data-chain="payback">出处链 →</button></div></div>
      <div class="stat"><div class="sk display">${econ.periodYears} 年 TCO</div><div class="sv serif" data-out="o_tco">${fmtWan(econ.tco)}</div><div class="sd display">CAPEX + OPEX − 节省（负 = 净收益） · <button class="more display" data-act="prov" data-chain="tco">出处链 →</button></div></div>
      <div class="stat"><div class="sk display">素材 · 电量</div><div class="sv serif">${fmtSec(sim.cycleSec)}</div><div class="sd display">${sim.byKind.wait ? `等待 ${sim.byKind.wait} 次` : "无阻塞等待"} · ${sim.byKind.collect} 次采集</div></div>
      <div class="stat"><div class="sk display">空运限制（CLEAR）</div><div class="sv serif" data-out="o_air">${d.airRestricted ? "受限" : "无"}</div><div class="sd display">电池 ≥${MODEL.AIR_WH_LIMIT} kWh 触发 · +5 天</div></div>
      <div class="stat"><div class="sk display">最早发运（CLEAR）</div><div class="sv serif" data-out="o_ship">D+${d.shipDays}</div><div class="sd display">与电池 / LiDAR 联动</div></div>
      <div class="stat"><div class="sk display">义务清单（CLEAR）</div><div class="sv serif" data-out="o_obligations">${d.obligations.length}<small>项</small></div><div class="sd display">认证 / 电池 / 归类 / 数据 / 实体</div></div>
      <div class="stat"><div class="sk display">CLEAR 状态</div><div class="sv serif" data-out="o_clearstatus">${d.clearStatus === "green" ? "通过" : "受限"}</div><div class="sd display">${d.airRestricted ? "空运受限 · 需补件" : "无阻塞"}</div></div>
    </div>
  </section>`;
}

function renderProveBody(s, d, stable, review) {
  const sim = simulateRun(s);
  const econ = economicsOf(s);
  const proto = acceptanceProtocol(s, proveForgeParams(s));
  const targets = acceptanceTargets(s);
  const uncommitted = s.prove?.acceptance ? `已写入 ${Math.round(s.prove.acceptance.confidence * 100)}% / ±${+(s.prove.acceptance.marginPct * 100).toFixed(1)}%` : "未写入";
  return `
    <div class="prove-topline">
      <div class="bid-stat"><span class="display xs muted">整列节拍</span><b class="display">${sim.cycleMin.toFixed(1)}<small> min</small></b></div>
      <div class="bid-stat ${sim.status === "green" ? "" : sim.status === "red" ? "red" : "amber"}"><span class="display xs muted">余量</span><b class="display">${fmtMargin(sim.marginSec)}</b></div>
      <div class="bid-stat"><span class="display xs muted">事件</span><b class="display">${sim.events.length}</b></div>
      <div class="bid-stat"><span class="display xs muted">回本（毛）</span><b class="display">${econ.paybackMonths.toFixed(1)}<small> 月</small></b></div>
      <div class="bid-stat"><span class="display xs muted">${econ.periodYears} 年 TCO</span><b class="display">${fmtWan(econ.tco)}</b></div>
      <div class="bid-stat"><span class="display xs muted">验收协议</span><b class="display sm">${esc(uncommitted)}</b></div>
      <div class="bid-stat"><span class="display xs muted">Acceptance N</span><b class="display">${proto.targets.length ? proto.targets.map((t) => t.n).join(" / ") : "—"}</b></div>
    </div>
    <div class="prove-wrap">
      ${renderReplaySection(s, d, sim, econ, review)}
      ${renderForgeSection(s, review, proto, targets)}
      ${renderEconSection(s, econ, review)}
      ${renderBacksolveSection(s, review)}
      <div class="display xs muted">M2 PROVE：DES 内核 · Run Replay · 阻塞暂停 · A/B 叠影 · Acceptance Forge · 经济账本与假设账本 · Backsolve 反推 · X-Ray 耦合图（全部可倒带，事件溯源）。</div>
    </div>`;
}

/* ---------- 回放播放器（画面是事件日志的播放器） ---------- */
let proveLastTs = 0;
function updatePlayBtn() {
  const btn = document.querySelector('#labStage [data-act="prove-play"]');
  if (btn) btn.textContent = provePauseWait ? "▶ 跳到解除并继续" : provePlaying ? "⏸ 暂停" : "▶ 重跑回放";
}
function stopProvePlayback() {
  provePlaying = false;
  if (proveAnim) { cancelAnimationFrame(proveAnim); proveAnim = null; }
}
function paintReplay(t) {
  const el = document.getElementById("labStage");
  const sim = proveSimCache;
  if (!el || !sim) return;
  t = Math.max(0, Math.min(sim.cycleSec, t));
  proveReplayT = t;
  const clock = document.getElementById("labClock");
  if (clock) {
    clock.childNodes[0].nodeValue = fmtSec(t);
    clock.classList.toggle("over", sim.status === "red" || t > sim.limitSec);
  }
  const scrub = document.getElementById("proveScrub");
  if (scrub && document.activeElement !== scrub) scrub.value = String(Math.round(t));
  el.querySelectorAll(".robot2").forEach((rk) => {
    const r = sim.robots.find((x) => x.robot === Number(rk.dataset.robot));
    if (!r) return;
    const span = Math.max(1e-6, r.endT - r.startT);
    const frac = Math.max(0, Math.min(1, (t - r.startT) / span));
    const startPct = ((r.startCar - 1) / sim.cars) * 100;
    const endPct = (r.endCar / sim.cars) * 100;
    rk.style.left = (startPct + frac * (endPct - startPct)) + "%";
    rk.classList.toggle("waiting", t < r.startT - 1e-9);
  });
  el.querySelectorAll(".car .end").forEach((sp) => {
    const tt = Number(sp.dataset.t);
    sp.classList.toggle("on", Number.isFinite(tt) && sp.dataset.t !== "" && t >= tt);
  });
  el.querySelectorAll(".rr-dot").forEach((d) => d.classList.toggle("on", t >= Number(d.dataset.t)));
  const done = sim.events.filter((e) => e.t1 <= t + 1e-9).length;
  const res = document.getElementById("labRes");
  if (res) {
    res.textContent = lz(t >= sim.cycleSec
      ? `事件 ${done}/${sim.events.length} · ${sim.status === "green" ? `达标 · 余量 +${(sim.marginSec / 60).toFixed(1)} min` : `超时 ${(-sim.marginSec / 60).toFixed(1)} min`}`
      : `事件 ${done}/${sim.events.length} · T+${fmtSec(t)}`);
  }
  const batt = document.getElementById("battFill");
  if (batt) {
    const remain = Math.max(0, sim.batteryWh - (t / 3600) * MODEL.WH_PER_HOUR);
    batt.style.width = Math.max(0, Math.min(100, (remain / sim.batteryWh) * 100)).toFixed(1) + "%";
  }
  const bubble = document.getElementById("waitBubble");
  if (bubble) {
    bubble.hidden = !provePauseWait;
    if (provePauseWait) {
      const tEl = bubble.querySelector("[data-wait-time]");
      if (tEl) tEl.textContent = (provePauseWait.t1 - provePauseWait.t0).toFixed(1);
    }
  }
  const speedBtns = document.querySelectorAll(".speed-btn");
  speedBtns.forEach((b) => b.classList.toggle("on", Number(b.dataset.speed) === proveSpeed));
  updatePlayBtn();
}
function startProvePlay() {
  const sim = proveSimCache;
  if (!sim) return;
  if (proveReplayT >= sim.cycleSec) { proveReplayT = 0; proveAckWait = false; }
  if (!proveAckWait && sim.firstWait && proveReplayT <= sim.firstWait.t0 + 1e-6) {
    provePauseWait = sim.firstWait; provePlaying = false; proveReplayT = sim.firstWait.t0;
    paintReplay(proveReplayT); return;
  }
  provePauseWait = null; provePlaying = true; updatePlayBtn();
  proveLastTs = performance.now();
  const durationMs = 9000; // 1× 播完整列
  function frame(now) {
    if (!provePlaying || foldout !== "prove" || proveSimCache !== sim) { proveAnim = null; return; }
    const dt = (now - proveLastTs) / 1000; proveLastTs = now;
    const prevT = proveReplayT;
    const nextT = prevT + dt * (sim.cycleSec / (durationMs / 1000)) * proveSpeed;
    if (!proveAckWait && sim.firstWait && prevT <= sim.firstWait.t0 + 1e-6 && nextT > sim.firstWait.t0) {
      proveReplayT = sim.firstWait.t0; provePauseWait = sim.firstWait; provePlaying = false;
      paintReplay(proveReplayT); proveAnim = null; return;
    }
    if (nextT >= sim.cycleSec) { proveReplayT = sim.cycleSec; paintReplay(proveReplayT); provePlaying = false; proveAnim = null; return; }
    proveReplayT = nextT; paintReplay(proveReplayT);
    proveAnim = requestAnimationFrame(frame);
  }
  proveAnim = requestAnimationFrame(frame);
}
function skipWaitAndResume() {
  if (!provePauseWait || !proveSimCache) return;
  proveReplayT = Math.max(proveReplayT, provePauseWait.t1);
  proveAckWait = true; provePauseWait = null;
  paintReplay(proveReplayT);
  startProvePlay();
}
function initProveReplay(stable) {
  stopProvePlayback();
  const s = activeState();
  const sim = safeSim(s);
  proveSimCache = sim;
  if (!sim) return;
  const key = simKey(sim);
  const desChanged = stable && proveLastSimKey !== null && proveLastSimKey !== key;
  if (!stable || desChanged) { proveReplayT = 0; proveAckWait = false; provePauseWait = null; }
  proveLastSimKey = key;
  proveReplayT = Math.max(0, Math.min(sim.cycleSec, proveReplayT));
  paintReplay(proveReplayT);
  if (!stable || desChanged) {
    if (reducedMotion()) { proveReplayT = sim.cycleSec; paintReplay(proveReplayT); return; }
    const token = sim;
    setTimeout(() => { if (foldout === "prove" && proveSimCache === token && !provePlaying) startProvePlay(); }, desChanged ? 460 : 480);
  }
}

/* ---------- 局部刷新（不整页重绘，保住拖动与回放） ---------- */
function updateForgeDom() {
  if (foldout !== "prove") return;
  const s = activeState();
  const proto = acceptanceProtocol(s, proveForgeParams(s));
  const out = document.getElementById("forgeOut");
  if (out) out.innerHTML = forgeOutHtml(s, proto);
  document.querySelectorAll("#prove-forge [data-act='forge-param']").forEach((b) => {
    const key = b.dataset.key, val = Number(b.dataset.val);
    b.classList.toggle("on", Math.abs((proto.params[key] ?? 0) - val) < 1e-6);
  });
  const cover = document.getElementById("forgeCover");
  if (cover) cover.innerHTML = coverageRingHtml(proto.coverage);
  localizeUi();
}
function updateBacksolveDom() {
  if (foldout !== "prove") return;
  const s = activeState();
  const bs = backsolve(s, liveBsSel());
  const out = document.getElementById("backsolveOut");
  if (out) out.innerHTML = backsolveOutHtml(s, bs, isReviewing());
  document.querySelectorAll("#prove-backsolve [data-act='bs-target']").forEach((b) => b.classList.toggle("on", b.dataset.target === bsSel.target));
  document.querySelectorAll("#prove-backsolve [data-act='bs-compare']").forEach((b) => b.classList.toggle("on", b.dataset.compare === bsSel.compare));
  document.querySelectorAll("#prove-backsolve [data-act='bs-param']").forEach((b) => b.classList.toggle("on", b.dataset.param === bs.param));
  document.querySelectorAll("#prove-backsolve [data-act='bs-preset']").forEach((b) => b.classList.toggle("on", b.dataset.target === bsSel.target && b.dataset.compare === bsSel.compare && Number(b.dataset.value) === Number(bsSel.value)));
  const axis = document.getElementById("bsAxisTarget");
  if (axis) axis.textContent = lz(`目标 ${bsSel.compare === "<=" ? "≤" : "≥"} ${TARGETS[bsSel.target].fmt(bsSel.value)}`);
  localizeUi();
}
function updateTornadoDom() {
  if (foldout !== "prove") return;
  const box = document.getElementById("tornadoBox");
  if (box) { box.innerHTML = tornadoHtml(activeState(), tornadoMetric); localizeEnDom(box); }
}
function updatePreviewBanner(pv, id, val) {
  const banner = document.getElementById("xrayPreviewBanner");
  const sim = safeSim(pv);
  const s0 = activeState();
  const d0 = derive(s0);
  if (banner && sim) {
    banner.hidden = false;
    banner.innerHTML = `<b class="display xs">${xrayActive ? "X 光预演" : "预演"}（未写入）</b> <span class="serif-sm">${esc(FIELDS[id].label)} ${esc(fmtFieldValue(id, getFieldValue(s0, id)))} → <b>${esc(fmtFieldValue(id, val))}</b> · 整列节拍 ${d0.cycleMin.toFixed(1)} → <b>${(sim.cycleSec / 60).toFixed(1)} min</b>${sim.status === "red" ? ` · <span class="over">超时 ${(-sim.marginSec / 60).toFixed(1)} min</span>` : ` · 余量 +${(sim.marginSec / 60).toFixed(1)} min`}</span>`;
  }
  const lab = document.getElementById("xval-" + id);
  if (lab) lab.textContent = fmtFieldValue(id, val);
  if (banner && lang === "en") localizeEnDom(banner);
}

/* ---------- X-Ray 丝线层 ---------- */
function xrayFieldElOf(el) {
  if (!el || !el.closest) return null;
  return el.closest("[data-slider-field]") || el.closest("[data-xray]");
}
function xrayFieldIdOf(el) {
  if (!el) return null;
  const host = xrayFieldElOf(el);
  if (!host) return null;
  return host.dataset.sliderField || host.dataset.xray;
}
function ensureXrayLayer() {
  if (!xrayLayer) {
    xrayLayer = document.createElement("div");
    xrayLayer.id = "xrayLayer";
    xrayLayer.className = "xray-layer";
    xrayLayer.innerHTML = '<svg class="xray-svg" aria-hidden="true"></svg><div class="xray-chip display" id="xrayChip"></div>';
    document.body.appendChild(xrayLayer);
  }
  return xrayLayer;
}
function visibleOutEls(id) {
  const scope = foldout ? foldoutEl : app;
  const hit = [...scope.querySelectorAll(`[data-out="${id}"]`)].find((e) => {
    if (e.closest("[hidden]")) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
  });
  return hit ? [hit] : [];
}
function chipHtmlFor(info) {
  return `影响 <b>${info.count}</b> 项 · ${info.gates.length} 关${info.blocks ? ` · <b>${info.blocks}</b> 阻塞` : ""}<span>${info.gates.join(" / ") || "无下游"}</span>`;
}
function drawXrayLayer(el, info, state) {
  const layer = ensureXrayLayer();
  layer.classList.add("on");
  const sr = el.getBoundingClientRect();
  const sx = sr.left + sr.width / 2, sy = sr.top + sr.height / 2;
  const chip = layer.querySelector("#xrayChip");
  chip.innerHTML = chipHtmlFor(info);
  const svg = layer.querySelector("svg");
  document.querySelectorAll(".xray-hit").forEach((e) => e.classList.remove("xray-hit"));
  let paths = "";
  let wi = 0;
  if (info.count > 0) {
    for (const o of info.reachable) {
      for (const tgt of visibleOutEls(o.id)) {
        const tr = tgt.getBoundingClientRect();
        const tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
        const bend = (tx >= sx ? 1 : -1) * 26;
        const mx = (sx + tx) / 2 + bend, my = (sy + ty) / 2 - 22;
        paths += `<path class="xray-wire" pathLength="1" style="animation-delay:${(wi * 0.06).toFixed(2)}s" d="M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}"/>`;
        paths += `<circle class="xray-end" cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="4" style="animation-delay:${(wi * 0.06 + 0.28).toFixed(2)}s"/>`;
        tgt.classList.add("xray-hit");
        wi++;
      }
    }
  }
  svg.innerHTML = paths;
  layer.dataset.count = String(info.count);
  layer.dataset.wires = String(wi);
}
function refreshXrayChip(state) {
  if (!xrayActive || !xrayLayer) return;
  const info = xray(state, xrayActive.field);
  const chip = xrayLayer.querySelector("#xrayChip");
  if (chip) chip.innerHTML = chipHtmlFor(info);
}
function activateXray(el) {
  const id = xrayFieldIdOf(el);
  if (!id || !XRAY_GRAPH[id]) return;
  if (provePlaying) { stopProvePlayback(); updatePlayBtn(); }
  if (xrayActive && xrayActive.sourceEl === el) return;
  const prevSrc = xrayActive?.sourceEl;
  if (prevSrc) prevSrc.classList.remove("xray-src");
  const state = xrayActive?.previewState || xrayPreview || activeState();
  const dragging = !!(el.matches && el.matches("[data-slider-field]"));
  xrayActive = { field: id, sourceEl: el, previewState: state, dragging };
  el.classList.add("xray-src");
  drawXrayLayer(el, xray(state, id), state);
}
function hideXray() {
  clearTimeout(xrayHoldTimer); xrayHoldTimer = null;
  xrayPendingEl = null;
  xrayAltHover = false;
  if (xrayActive?.sourceEl) xrayActive.sourceEl.classList.remove("xray-src");
  xrayActive = null;
  document.querySelectorAll(".xray-hit").forEach((e) => e.classList.remove("xray-hit"));
  if (xrayLayer) {
    xrayLayer.classList.remove("on");
    const svg = xrayLayer.querySelector("svg");
    if (svg) svg.innerHTML = "";
  }
}

/* ---------- PROVE 提交 ---------- */
function appendWithAb(ev) {
  const prev = safeSim(log.state);
  const prevClear = clearView(log.state);
  const full = log.append(ev);
  replayIdx = log.head;
  const next = safeSim(log.state);
  if (prev && next && simKey(prev) !== simKey(next)) proveAb = summarizeSim(prev);
  try {
    const cd = clearDiff(prevClear, clearView(log.state));
    lastClearDelta = cd.empty ? null : cd;
  } catch { lastClearDelta = null; }
  persistWorkspace();
  return full;
}
function fieldDiffChips(id, s0, s1, d0, d1, e0, e1) {
  const chips = [];
  if (id === "batteryWh" || id === "cars" || id === "lidar") {
    if (id === "batteryWh") {
      chips.push({ text: `电池 ${s0.product.batteryWh} → ${s1.product.batteryWh} kWh`, kind: "" });
      chips.push({ text: `PROVE · 续航 ${fmt1(d0.batteryRuntimeH)} → ${fmt1(d1.batteryRuntimeH)} h`, kind: "" });
      if (d0.airRestricted !== d1.airRestricted) chips.push({ text: d1.airRestricted ? "CLEAR · 空运受限 · 最早发运 +5 天" : "CLEAR · 解除空运限制 · 最早发运 −5 天", kind: d1.airRestricted ? "sig" : "" });
    } else if (id === "cars") {
      chips.push({ text: `编组 ${s0.site.cars} → ${s1.site.cars} 节`, kind: "" });
      if (d0.proveStatus !== d1.proveStatus) chips.push({ text: d1.proveStatus === "red" ? `PROVE · 超时 ${(-d1.marginMin).toFixed(1)} min` : `PROVE · 恢复达标 · 余量 +${d1.marginMin.toFixed(1)} min`, kind: d1.proveStatus === "red" ? "sig" : "" });
      else chips.push({ text: `PROVE · 节拍 ${d0.cycleMin.toFixed(1)} → ${d1.cycleMin.toFixed(1)} min`, kind: "" });
    } else {
      chips.push({ text: s1.product.lidar ? "加装 LiDAR" : "移除 LiDAR", kind: "" });
      chips.push({ text: s1.product.lidar ? "CLEAR · 新增激光安全义务 · 发运 +2 天" : "CLEAR · 移除激光安全义务 · 发运 −2 天", kind: s1.product.lidar ? "sig" : "" });
    }
    return chips;
  }
  const f = FIELDS[id];
  chips.push({ text: `${f.code} ${f.label} ${fmtFieldValue(id, getFieldValue(s0, id))} → ${fmtFieldValue(id, getFieldValue(s1, id))}`, kind: "" });
  if (Math.abs(d0.cycleSec - d1.cycleSec) > 1e-6) {
    if (d0.proveStatus !== d1.proveStatus) chips.push({ text: d1.proveStatus === "red" ? `PROVE · 超时 ${(-d1.marginMin).toFixed(1)} min` : `PROVE · 恢复达标 · 余量 +${d1.marginMin.toFixed(1)} min`, kind: d1.proveStatus === "red" ? "sig" : "" });
    else chips.push({ text: `PROVE · 节拍 ${d0.cycleMin.toFixed(1)} → ${d1.cycleMin.toFixed(1)} min`, kind: "" });
  }
  if (Math.abs(e0.paybackMonths - e1.paybackMonths) > 1e-6) chips.push({ text: `PROVE · 回本 ${e0.paybackMonths.toFixed(1)} → ${e1.paybackMonths.toFixed(1)} 月`, kind: "" });
  if (Math.abs(e0.opexMonthly - e1.opexMonthly) > 0.5) chips.push({ text: `PROVE · 月 OPEX ¥${Math.round(e0.opexMonthly)} → ¥${Math.round(e1.opexMonthly)}`, kind: "" });
  else if (Math.abs(e0.tco - e1.tco) > 1) chips.push({ text: `PROVE · ${e0.periodYears} 年 TCO ${fmtWan(e0.tco)} → ${fmtWan(e1.tco)}`, kind: "" });
  if (d0.shipDays !== d1.shipDays) chips.push({ text: `CLEAR · 最早发运 D+${d0.shipDays} → D+${d1.shipDays}`, kind: d1.airRestricted ? "sig" : "" });
  if (id === "accuracyAssumedPct") chips.push({ text: "影响 0 项（不入任何自动判定）", kind: "" });
  return chips;
}
function commitField(id, raw) {
  if (isReviewing()) return;
  const s0 = activeState();
  let ev;
  try { ev = fieldEventFor(s0, id, raw); } catch (e) { toast(e.message); xrayPreview = null; hideXray(); render(); return; }
  if (!ev) { xrayPreview = null; hideXray(); render(); return; }
  const d0 = derive(s0), e0 = economicsOf(s0);
  hideXray(); xrayPreview = null;
  appendWithAb(ev);
  const s1 = log.state;
  const d1 = derive(s1), e1 = economicsOf(s1);
  if (id === "batteryWh") { addGhost("battery", s0.product.batteryWh); addGhost("runtime", fmt1(d0.batteryRuntimeH)); }
  if (id === "cars") addGhost("cycle", d0.cycleMin.toFixed(1));
  const chips = fieldDiffChips(id, s0, s1, d0, d1, e0, e1);
  const affected = xrayGates(id).map((g) => GATE_TO_LOWER[g]);
  toast(chips[0].text);
  finishEvent(chips, affected);
}
function commitAcceptance() {
  if (isReviewing()) return;
  const s = activeState();
  let p;
  try { p = acceptanceProtocol(s, proveForgeParams(s)); } catch (e) { toast(e.message); return; }
  if (p.empty) { toast("无识别率指标，不生成协议"); return; }
  const prev = p.params;
  if (s.prove?.acceptance && s.prove.acceptance.confidence === prev.confidence && s.prove.acceptance.marginPct === prev.marginPct) { toast("验收协议参数未变化"); return; }
  appendWithAb({ type: "acceptance.set", confidence: prev.confidence, marginPct: prev.marginPct });
  forgePreview = null;
  const ns = acceptanceProtocol(log.state);
  toast(`验收协议已写入 · 置信 ${prev.confidencePct}% / ±${prev.marginPct100}%`);
  finishEvent([
    { text: `验收协议 · 置信 ${prev.confidencePct}% / ±${prev.marginPct100}%`, kind: "" },
    { text: `样本量 N=${ns.targets.map((t) => t.n).join(" / ")}`, kind: "" },
    { text: "已进入案卷（可倒带）", kind: "" },
  ], ["prove"]);
}
function applyBacksolve() {
  if (isReviewing()) return;
  const s0 = activeState();
  let bs, ev;
  try { bs = backsolve(s0, liveBsSel()); ev = backsolveApplyEvent(bs); } catch (e) { toast(e.message); return; }
  const d0 = derive(s0);
  hideXray(); xrayPreview = null;
  appendWithAb(ev);
  const s1 = log.state, d1 = derive(s1);
  const f = FIELDS[ev.param];
  const chips = [{ text: `反推 ${ev.runId} → ${f.label} ${fmtFieldValue(ev.param, ev.value)}`, kind: "" }];
  if (ev.param === "batteryWh") { addGhost("battery", s0.product.batteryWh); addGhost("runtime", fmt1(d0.batteryRuntimeH)); }
  if (ev.param === "cars" || ev.param === "collectSec" || ev.param === "travelSec") addGhost("cycle", d0.cycleMin.toFixed(1));
  if (Math.abs(d0.cycleSec - d1.cycleSec) > 1e-6) {
    if (d0.proveStatus !== d1.proveStatus) chips.push({ text: d1.proveStatus === "red" ? `PROVE · 超时 ${(-d1.marginMin).toFixed(1)} min` : `PROVE · 恢复达标 · 余量 +${d1.marginMin.toFixed(1)} min`, kind: d1.proveStatus === "red" ? "sig" : "" });
    else chips.push({ text: `PROVE · 节拍 ${d0.cycleMin.toFixed(1)} → ${d1.cycleMin.toFixed(1)} min`, kind: "" });
  }
  if (Math.abs(d0.paybackMonths - d1.paybackMonths) > 1e-6) chips.push({ text: `PROVE · 回本 ${d0.paybackMonths.toFixed(1)} → ${d1.paybackMonths.toFixed(1)} 月`, kind: "" });
  if (d0.shipDays !== d1.shipDays) chips.push({ text: `CLEAR · 最早发运 D+${d0.shipDays} → D+${d1.shipDays}`, kind: d1.airRestricted ? "sig" : "" });
  toast(chips[0].text);
  finishEvent(chips, xrayGates(ev.param).map((g) => GATE_TO_LOWER[g]));
}
/* ================= render ================= */
function renderMain() {
  document.documentElement.dataset.theme = theme;
  document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  document.documentElement.dataset.plain = plainMode ? "1" : "0";
  const keepY = (view === "sheet" && !justEntered) ? window.scrollY : null;
  if (view === "rack") renderRack(); else renderSheet();
  if (keepY !== null && Math.abs(window.scrollY - keepY) > 1) window.scrollTo(0, keepY);
  if (view === "rack") window.scrollTo(0, 0);
  localizeUi();
}
function render() {
  if (!(xrayActive && xrayActive.dragging)) hideXray();
  renderMain(); renderFoldout();
}

/* ================= actions ================= */
function commit(type, patch) {
  if (isReviewing()) return;
  const s0 = log.state;
  const d0 = derive(s0);
  const prevSim = safeSim(s0);
  const prevClear = clearView(s0);
  hideXray(); xrayPreview = null;
  mutate(log, type, patch);
  replayIdx = log.head;
  const s1 = log.state;
  const d1 = derive(s1);
  const nextSim = safeSim(s1);
  if (prevSim && nextSim && simKey(prevSim) !== simKey(nextSim)) proveAb = summarizeSim(prevSim);
  try {
    const cd = clearDiff(prevClear, clearView(s1));
    lastClearDelta = cd.empty ? null : cd;
  } catch { lastClearDelta = null; }
  persistWorkspace();
  const { chips, affected } = diffChips(type, s0, s1, d0, d1);
  if (type === "battery.set") { addGhost("battery", s0.product.batteryWh); addGhost("runtime", fmt1(d0.batteryRuntimeH)); }
  if (type === "cars.set") addGhost("cycle", d0.cycleMin.toFixed(1));
  if (type === "lidar.set") addGhost("runtime", fmt1(d0.batteryRuntimeH));
  lastChange = { chips, affected };
  render();
  pulse(affected);
  clearTimeout(stripTimer);
  stripTimer = setTimeout(() => {
    const cs = document.getElementById("changeStrip");
    if (cs) cs.classList.remove("show");
  }, 9000);
}

function diffChips(type, s0, s1, d0, d1) {
  const chips = [];
  const affected = [];
  if (type === "battery.set") {
    affected.push(...xrayGates("batteryWh").map((g) => GATE_TO_LOWER[g]));
    chips.push({ text: `电池 ${s0.product.batteryWh} → ${s1.product.batteryWh} kWh`, kind: "" });
    chips.push({ text: `PROVE · 续航 ${fmt1(d0.batteryRuntimeH)} → ${fmt1(d1.batteryRuntimeH)} h`, kind: "" });
    if (d0.airRestricted !== d1.airRestricted) {
      if (d1.airRestricted) chips.push({ text: "CLEAR · 空运受限 · 最早发运 +5 天", kind: "sig" });
      else chips.push({ text: "CLEAR · 解除空运限制 · 最早发运 −5 天", kind: "" });
    }
  } else if (type === "cars.set") {
    chips.push({ text: `编组 ${s0.site.cars} → ${s1.site.cars} 节`, kind: "" });
    affected.push(...xrayGates("cars").map((g) => GATE_TO_LOWER[g]));
    if (d0.proveStatus !== d1.proveStatus) {
      if (d1.proveStatus === "red") chips.push({ text: `PROVE · 超时 ${(-d1.marginMin).toFixed(1)} min`, kind: "sig" });
      else chips.push({ text: `PROVE · 恢复达标 · 余量 +${d1.marginMin.toFixed(1)} min`, kind: "" });
    } else {
      chips.push({ text: `PROVE · 节拍 ${d0.cycleMin.toFixed(1)} → ${d1.cycleMin.toFixed(1)} min`, kind: "" });
    }
  } else if (type === "lidar.set") {
    affected.push(...xrayGates("lidar").map((g) => GATE_TO_LOWER[g]));
    chips.push({ text: s1.product.lidar ? "加装 LiDAR" : "移除 LiDAR", kind: "" });
    chips.push({ text: s1.product.lidar ? "CLEAR · 新增激光安全义务 · 发运 +2 天" : "CLEAR · 移除激光安全义务 · 发运 −2 天", kind: s1.product.lidar ? "sig" : "" });
  }
  return { chips, affected };
}

function finishEvent(chips, affected) {
  lastChange = { chips, affected };
  render();
  pulse(affected);
  clearTimeout(stripTimer);
  stripTimer = setTimeout(() => {
    const cs = document.getElementById("changeStrip");
    if (cs) cs.classList.remove("show");
  }, 9000);
}
function decideClause(cid, status) {
  if (isReviewing()) return;
  const s = activeState();
  const c = (s.tender?.clauses || []).find((x) => x.id === cid);
  if (!c) return;
  const chk = canSetStatus(c, status);
  if (!chk.ok) { toast(chk.reason); return; }
  if (s.bid?.matrix?.[cid]?.status === status) return;
  const before = bidSummary(s);
  appendWithAb({ type: "clause.decide", clauseId: cid, status, section: c.section });
  const after = bidSummary(log.state);
  const chips = [{ text: `条款 ${c.section} → ${STATUS_CN[status]}`, kind: status === "Deviate" ? "sig" : "" }];
  if (after.verdict !== before.verdict) chips.push({ text: `BID · ${after.verdict}`, kind: after.status === "red" ? "sig" : "" });
  else chips.push({ text: `BID · 待定 ${before.unresolved}→${after.unresolved} · 部分 ${before.partial}→${after.partial}`, kind: "" });
  finishEvent(chips, ["bid"]);
}
function addClarificationFromFinding(fid) {
  if (isReviewing()) return;
  const s = activeState();
  const f = lintTender(s).find((x) => x.id === fid);
  if (!f) return;
  const cl = clarificationFromFinding(s, f);
  if (!cl) { toast("该发现已有对应澄清"); return; }
  appendWithAb({ type: "clarification.add", ...cl });
  finishEvent([{ text: `澄清 ${cl.id} 已加入 · ${cl.rule} · ${cl.clauseId}`, kind: "" }], ["bid"]);
}
function advanceClarification(id) {
  if (isReviewing()) return;
  const s = activeState();
  const c = (s.bid?.clarifications || []).find((x) => x.id === id);
  if (!c) return;
  const next = CLAR_NEXT[c.status];
  appendWithAb({ type: "clarification.set", id, status: next });
  finishEvent([{ text: `澄清 ${id} → ${CLAR_CN[next]}`, kind: "" }], ["bid"]);
}
function flashEl(el) {
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1400);
}

function addGhost(key, old) {
  if (ghosts[key]?.timer) clearTimeout(ghosts[key].timer);
  const timer = setTimeout(() => {
    delete ghosts[key];
    if (view === "sheet") renderMain();
  }, 2800);
  ghosts[key] = { old: String(old), timer };
}

function pulse(affected) {
  const spine = document.getElementById("spine");
  if (spine) {
    spine.classList.add("rippling");
    setTimeout(() => spine.classList.remove("rippling"), 640);
  }
  affected.forEach((g) => {
    const el = document.querySelector(`.nav-gate[data-gate="${g}"]`);
    if (!el) return;
    el.classList.add("ripple");
    setTimeout(() => el.classList.remove("ripple"), 900);
  });
}

/* 层级路由：封面 #/  →  活舱单 #/case  →  折页 #/case/<gate>
   浏览器返回键、Esc、← 封面、← 活舱单 走同一条路，保证「怎么进来就怎么回去」。 */
const GATES = ["bid", "prove", "clear", "dossier", "twins", "redteam"];
function readRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "case") return { view: "sheet", foldout: GATES.includes(parts[1]) ? parts[1] : null };
  return { view: "rack", foldout: null };
}
function go(hash) {
  if (location.hash === hash) return;
  location.hash = hash;
}
let routeClosing = false;
function afterEnter() {
  clearTimeout(enterTimer);
  const token = routeToken;
  enterTimer = setTimeout(() => {
    if (token !== routeToken) return;
    justEntered = false;
    document.querySelector(".page-root")?.classList.remove("entering");
    routeClosing = false;
  }, 950);
}
function applyRoute() {
  const token = ++routeToken;
  clearTimeout(foldCloseTimer); foldCloseTimer = null;
  clearTimeout(enterTimer); enterTimer = null;
  let r = readRoute();
  if (shelfEmpty && r.view === "sheet" && !(r.foldout === "twins" && twinExternalMode)) {
    if (location.hash && location.hash !== "#/") { location.replace("#/"); return; }
    r = { view: "rack", foldout: null };
  }
  const prevView = view, prevFoldout = foldout;
  const entering = r.view === "sheet" && prevView !== "sheet";
  const fromSheetToCover = r.view === "rack" && prevView === "sheet";
  view = r.view;
  if (r.foldout) {
    // 折页之间直接切换时保持 stable：不重播入场动画，避免闪跳
    if (r.foldout !== prevFoldout) foldoutShown = (prevFoldout || routeClosing) ? r.foldout : null;
    foldout = r.foldout; routeClosing = false;
    foldoutEl.classList.remove("closing");
    if (entering) justEntered = true;
    renderMain();
    if (token !== routeToken) return;
    renderFoldout();
    if (entering) afterEnter();
    return;
  }
  if (foldout) {
    // 折页 → 活舱单：立即收起（无延迟竞争），避免快速切换时旧定时器把新视图闪掉
    foldout = null; routeClosing = false;
    if (proveAnim) { cancelAnimationFrame(proveAnim); proveAnim = null; }
    foldoutShown = null;
    foldoutEl.className = "foldout";
    foldoutEl.hidden = true;
    foldoutEl.innerHTML = "";
    renderMain();
    if (entering) afterEnter();
    return;
  }
  if (entering) justEntered = true;
  if (fromSheetToCover) closeDrawer();
  renderMain();
  if (token !== routeToken) return;
  renderFoldout();
  if (entering) afterEnter();
}
function openGate(g) { go("#/case/" + g); }
function closeFoldout() { if (foldout) go("#/case"); }

function toast(msg) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite"); document.body.appendChild(t); }
  t.textContent = lz(msg);
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

/* ================= provenance drawer ================= */
function chains(s, d) {
  return {
    battery: {
      title: "电池容量 → 空运限制",
      head: `${s.product.batteryWh} kWh`,
      nodes: [
        { k: "输入 · 活舱单 01 标的", v: `电池容量 ${s.product.batteryWh} kWh`, d: "用户在活舱单上直接修改 / 步进" },
        { k: "规则 · CL-demo-battery（v2026.12-demo）", v: "≥ 2.0 kWh ⇒ 触发空运限制 · UN38.3 / MSDS 补件 · +5 天", d: "示例规则；正式规则库带官方来源与核验日期", rule: true },
        { k: "中间量", v: `空运限制 = ${d.airRestricted ? "是" : "否"}`, d: "由规则对输入求值得到" },
        { k: "结果 · CLEAR", v: `最早发运 D+${d.shipDays} 天 · 义务 ${d.obligations.length} 项 · 状态 ${statusText("clear", d)}`, d: "同时改变活舱单 05 裁决与通关线路图" },
        { k: "旁支 · PROVE", v: `单班续航 ${fmt1(d.batteryRuntimeH)} h（${s.product.batteryWh} ÷ 0.15 kWh/h）`, d: "同一输入的另一下游" },
      ],
    },
    cycle: {
      title: "编组 → 整列节拍",
      head: `${d.cycleMin.toFixed(1)} min`,
      nodes: [
        { k: "输入 · 活舱单 03 现场", v: `编组 ${s.site.cars} 节 · 每端 ${s.site.imagesPerEnd} 图 + ≥${s.site.videoSec}s 视频`, d: "参考 RFP（脱敏）§3.5" },
        { k: "输入 · 采集口令", v: "单点 25s（采集）+ 3s（移动定位）", d: "演示参数；正式版拆分到动作级内核" },
        { k: "规则 · SIM-01", v: "节拍 = 60 + N × 2 × 28s", d: "确定性；同输入同输出，可复跑", rule: true },
        { k: "结果 · PROVE", v: `${d.cycleMin.toFixed(1)} min · ${d.marginMin >= 0 ? "余量 +" : "超时 "}${Math.abs(d.marginMin).toFixed(1)} min · ${statusText("prove", d)}`, d: `限制 ${fmtSec(d.cycleLimitSec)}（参考 RFP）` },
      ],
    },
    ship: {
      title: "最早发运日",
      head: `D+${d.shipDays} 天`,
      nodes: [
        { k: "规则 · CL-demo-battery", v: d.airRestricted ? "已触发：空运限制 +5 天" : "未触发（电池 < 2.0 kWh）", d: "示例规则", rule: true },
        { k: "规则 · CL-lidar", v: s.product.lidar ? "已触发：激光安全 +2 天" : "未触发", d: "示例规则" },
        { k: "依赖", v: "认证线 21 天 · 电池线 10 天 · 归类 5 天 · 数据 7 天 · 实体 12 天", d: "关键路径（M3 完整依赖图）" },
        { k: "结果 · CLEAR", v: `最早发运 D+${d.shipDays} 天`, d: "拖动 What-if 开关可观察因果链" },
      ],
    },
  };
}

let drawerBackdrop = null;
function openDrawer(kind) {
  if (!kind) return;
  if (!drawerBackdrop) {
    drawerBackdrop = document.createElement("div");
    drawerBackdrop.className = "drawer-backdrop";
    drawerBackdrop.addEventListener("click", closeDrawer);
    document.body.appendChild(drawerBackdrop);
  }
  const c = provenanceChains(activeState())[kind];
  if (!c) return;
  drawerEl.innerHTML = `
    <div class="prov-head">
      <div><div class="display xs muted">PROVENANCE / 出处链</div><h3 class="serif">${esc(c.title)}</h3><div class="display prov-val tabular">${esc(c.head)}</div></div>
      <button class="uk-link sm display" data-act="close-drawer">关闭 ✕</button>
    </div>
    <div class="prov-chain">
      ${c.nodes.map((n, i) => `<div class="pnode ${i === 0 || i === c.nodes.length - 1 ? "leaf" : ""} ${n.rule ? "rule-node" : ""}">
        <div class="pk display">${esc(n.k)}</div><div class="pv serif">${esc(n.v)}</div><div class="pd serif-sm">${esc(n.d)}</div>
      </div>`).join("")}
    </div>
    <button class="prov-btn display" data-act="prov-drop">去掉这条来源会怎样？</button>
    <div class="prov-note serif-sm" id="provNote">点一下模拟移除规则 / 来源：下游节点必须降级为「待核验」——出处不是装饰。</div>`;
  showDrawer();
}
function closeDrawer() {
  drawerEl.classList.remove("open");
  drawerEl.setAttribute("aria-hidden", "true");
  drawerEl.removeAttribute("role"); drawerEl.removeAttribute("aria-modal");
  drawerEl.innerHTML = "";
  if (drawerBackdrop) { drawerBackdrop.remove(); drawerBackdrop = null; }
  try { lastFocusBeforeDrawer?.focus?.({ preventScroll: true }); } catch {}
  lastFocusBeforeDrawer = null;
}

function toggleProvDrop() {
  const rule = drawerEl.querySelector(".pnode.rule-node");
  if (!rule) return;
  const dropping = !rule.classList.contains("downgraded");
  [...drawerEl.querySelectorAll(".pnode")].forEach((n) => {
    const pv = n.querySelector(".pv"), pd = n.querySelector(".pd");
    if (n._origPv === undefined) { n._origPv = pv.textContent; n._origPd = pd.textContent; }
    if (n === rule) {
      n.classList.toggle("downgraded", dropping);
      pv.textContent = dropping ? "已移除 · 来源不可用" : n._origPv;
    } else if (!n.textContent.includes("输入")) {
      n.classList.toggle("downgraded", dropping);
      pd.textContent = dropping ? "降级为「待核验」：这条结论没有出处支撑。" : n._origPd;
    }
  });
  const note = document.getElementById("provNote");
  if (note) note.textContent = dropping ? "已模拟移除：下游节点降级为待核验。再点一次恢复。" : "已恢复。点一下模拟移除规则 / 来源：下游节点必须降级为「待核验」。";
}

function downloadBlob(filename, text, mime = "application/json") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function checkManifestSignature(obj) {
  if (!obj?.integrity?.hmac) return;
  const key = readSignKeySync();
  if (!key) { toast("提示：该 .manifest 含 HMAC 签名，本机未配置签名密钥（已跳过验签）"); return; }
  const v = verifyManifestSignature(obj, key);
  if (!v.ok) throw new Error("签名校验失败：" + v.reason);
}
function exportManifest() {
  if (isReviewing()) { toast("回看状态下不可导出 · 先点「现在」"); return; }
  const { stale, audit } = dossierAuditNow(log.state);
  if (!audit.ready) { toast("导出被拦截：" + audit.issues[0].text); render(); return; }
  let m = log.toManifest();
  const signKey = readSignKeySync();
  if (signKey) m = signManifest(m, signKey);
  if (privacyScan(m).length) { toast("隐私闸门拦截：导出内容含受限标识 " + privacyScan(m).join(" / ")); return; }
  const text = JSON.stringify(m, null, 2);
  const filename = `cevtuo-manifest-${log.initial.meta.caseId}.manifest`;
  if (window.CevtuoNative && window.CevtuoNative.exportManifest) {
    window.CevtuoNative.exportManifest(filename, text);
  } else {
    downloadBlob(filename, text, "application/json");
  }
  try {
    localPrecedents = [...localPrecedents.slice(-5), { schema: m.schema, exportedAt: m.exportedAt, state: m.state }];
    localStorage.setItem("cevtuo.precedents", JSON.stringify(localPrecedents));
  } catch {}
  toast(`已导出 .manifest · 事件 ${m.events.length} · 闸门 ${audit.stats.numericCovered}/${audit.stats.numericChecked} 数值有出处 · 隐私通过 · 哈希 ${hashState(log.state).slice(0, 12)}…${signKey ? " · 已签名" : ""}`);
}
function exportDossierFormat(fmt) {
  if (isReviewing()) { toast("回看状态下不可导出 · 先点「现在」"); return; }
  const { stale, audit } = dossierAuditNow(log.state);
  if (!audit.ready) { toast("导出被拦截：" + audit.issues[0].text); render(); return; }
  const base = `cevtuo-dossier-${log.initial.meta.caseId}`;
  try {
    if (fmt === "md") { downloadBlob(base + ".md", manifestToMarkdown(log), "text/markdown;charset=utf-8"); }
    else if (fmt === "csv") { downloadBlob(base + ".csv", "\ufeff" + manifestToCsv(log), "text/csv;charset=utf-8"); }
    else if (fmt === "html") { downloadBlob(base + ".html", manifestToHtml(log), "text/html;charset=utf-8"); }
    else if (fmt === "print") {
      const html = manifestToHtml(log);
      const w = window.open("", "_blank");
      if (!w) { toast("浏览器拦截了新窗口 · 允许弹窗后重试"); return; }
      w.document.write(html); w.document.close();
      setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 250);
      toast("已打开打印视图");
      return;
    }
    toast(`已导出案卷 ${fmt.toUpperCase()}`);
  } catch (e) { toast("导出失败：" + e.message); }
}

/* ================= events ================= */
function handleActionClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const s = activeState();
  switch (act) {
    case "theme": theme = theme === "light" ? "dark" : "light"; render(); break;
    case "lang": lang = lang === "zh" ? "en" : "zh"; try { localStorage.setItem("cevtuo.lang", lang); } catch {} render(); break;
    case "plain": plainMode = !plainMode; try { localStorage.setItem("cevtuo.plain", plainMode ? "1" : "0"); } catch {} render(); break;
    case "key": openKeyDrawer(); break;
    case "key-save": saveKey(); break;
    case "key-load": loadKey(); break;
    case "ai-generate": generateAiSuggestions(); break;
    case "sign-save": saveSignKey(); break;
    case "caselaw-manage": openCaseLawDrawer(); break;
    case "cl-del": localPrecedents.splice(Number(el.dataset.idx), 1); try { localStorage.setItem("cevtuo.precedents", JSON.stringify(localPrecedents)); } catch {} openCaseLawDrawer(); toast("已删除先例"); break;
    case "cl-clear": localPrecedents = []; try { localStorage.setItem("cevtuo.precedents", "[]"); } catch {} openCaseLawDrawer(); toast("已清空本机先例"); break;
    case "rule-remove": appendWithAb({ type: "rule.remove", id: el.dataset.id }); render(); toast("已移除自定义规则"); break;
    case "ev-remove": appendWithAb({ type: "evidence.remove", id: el.dataset.id }); render(); toast("已移除证据附件"); break;
    case "twins-ext-exit": twinExternalMode = false; twinExternal = null; if (shelfEmpty) { foldout = null; go("#/"); } else updateTwinsDom(); break;
    case "open-case": go("#/case"); break;
    case "new-case": openNewCaseDrawer(); break;
    case "nc-create": createCaseFromDrawer(); break;
    case "open-workspace": openWorkspaceDrawer(); break;
    case "ws-open": switchWorkspaceCase(el.dataset.id); break;
    case "ws-dup": duplicateWorkspaceCase(el.dataset.id); break;
    case "ws-del": deleteWorkspaceCase(el.dataset.id); break;
    case "load-sample": loadReferenceCase(); break;
    case "open-manifest":
      if (window.CevtuoNative && window.CevtuoNative.openManifest) window.CevtuoNative.openManifest();
      else document.getElementById("openManifest")?.click();
      break;
    case "eject-case": ejectCase(); break;
    case "back-rack": closeDrawer(); go("#/"); break;
    case "gate": openGate(el.dataset.gate); break;
    case "close-foldout": closeFoldout(); break;
    case "batt-dec": commit("battery.set", { to: Math.max(0.8, +(s.product.batteryWh - 0.2).toFixed(1)) }); break;
    case "batt-inc": commit("battery.set", { to: Math.min(2.4, +(s.product.batteryWh + 0.2).toFixed(1)) }); break;
    case "cars-dec": commit("cars.set", { to: s.site.cars - 1 }); break;
    case "cars-inc": commit("cars.set", { to: s.site.cars + 1 }); break;
    case "toggle-battery": commit("battery.set", { to: s.product.batteryWh >= 2.0 ? 1.2 : 2.0 }); break;
    case "toggle-lidar": commit("lidar.set", { value: !s.product.lidar }); break;
    case "clear-whatif": toggleWhatIf(el.dataset.whatif); break;
    case "prove-play":
      if (provePauseWait) skipWaitAndResume();
      else if (provePlaying) { stopProvePlayback(); updatePlayBtn(); }
      else startProvePlay();
      break;
    case "prove-speed":
      proveSpeed = Number(el.dataset.speed);
      document.querySelectorAll(".speed-btn").forEach((b) => b.classList.toggle("on", Number(b.dataset.speed) === proveSpeed));
      break;
    case "prove-skip-wait": skipWaitAndResume(); break;
    case "prove-ab-clear": proveAb = null; render(); break;
    case "forge-param": {
      const base = proveForgeParams(activeState());
      forgePreview = { ...base, [el.dataset.key]: Number(el.dataset.val) };
      updateForgeDom();
      break;
    }
    case "forge-target": forgeTargetIdx = Number(el.dataset.idx); updateForgeDom(); break;
    case "forge-commit": commitAcceptance(); break;
    case "set-cloud": commitField("cloudProvider", el.dataset.provider); break;
    case "tornado-metric": tornadoMetric = el.dataset.metric; updateTornadoDom(); break;
    case "bs-target": {
      const t = el.dataset.target;
      bsSel = { target: t, compare: "<=", value: TARGETS[t].defaultTarget, param: null };
      render();
      break;
    }
    case "bs-compare": bsSel = { ...liveBsSel(), compare: el.dataset.compare }; updateBacksolveDom(); break;
    case "bs-param": bsSel = { ...liveBsSel(), param: el.dataset.param }; updateBacksolveDom(); break;
    case "bs-preset": bsSel = { target: el.dataset.target, compare: el.dataset.compare || "<=", value: Number(el.dataset.value), param: null }; render(); break;
    case "bs-apply": applyBacksolve(); break;
    case "fs-prev": if (replayIdx > 0) { replayIdx--; render(); } break;
    case "fs-next": if (replayIdx < log.head) { replayIdx++; render(); } break;
    case "fs-now": replayIdx = log.head; render(); break;
    case "prov": openDrawer(el.dataset.chain); break;
    case "close-drawer": closeDrawer(); break;
    case "prov-drop": toggleProvDrop(); break;
    case "ev-chip": openEvidenceDrawer(el.dataset.kind); break;
    case "ev-tab": openEvidenceDrawer(el.dataset.kind); break;
    case "open-twins": ensureTwinsInit(); twinSeq = isReviewing() ? replayIdx : 0; twinArchive = false; go("#/case/twins"); break;
    case "twins-pulse": {
      const row = [...document.querySelectorAll("[data-twrow]")].find((r) => r.dataset.twrow === el.dataset.id);
      if (row) { row.classList.add("pulse"); setTimeout(() => row.classList.remove("pulse"), 900); }
      break;
    }
    case "twins-only": twinsOnlyDiff = !twinsOnlyDiff; updateTwinsDom(); break;
    case "twins-archive": twinArchive = !twinArchive; updateTwinsDom(); break;
    case "twins-fork": forkFromTwin(); break;
    case "twins-append": appendTwinsToDossier(); break;
    case "rt-card": {
      const set = ensureRtSelected();
      const id = el.dataset.card;
      if (set.has(id)) set.delete(id); else set.add(id);
      renderFoldout();
      break;
    }
    case "rt-storm": rtRunToken++; renderFoldout(); break;
    case "rt-add-clar": addRedTeamClarification(Number(el.dataset.idx)); break;
    case "rt-note": saveRedTeamNote(); break;
    case "dossier-stamp": dossierStamp = { hash: hashState(activeState()), seq: replayIdx }; toast("案卷已重新压印"); render(); break;
    case "export-manifest": exportManifest(); break;
    case "export-md": exportDossierFormat("md"); break;
    case "export-csv": exportDossierFormat("csv"); break;
    case "export-html": exportDossierFormat("html"); break;
    case "export-print": exportDossierFormat("print"); break;
    case "clause-set": decideClause(el.dataset.clause, el.dataset.status); break;
    case "clause-accept-ai": { const prop = aiProposals(activeState())[el.dataset.clause]; if (prop) decideClause(el.dataset.clause, prop.status); break; }
    case "add-clarification": addClarificationFromFinding(el.dataset.find); break;
    case "clar-next": advanceClarification(el.dataset.id); break;
    case "goto-finding": flashEl(document.getElementById("finding-" + el.dataset.fid)); break;
    case "locate-clause": flashEl(document.querySelector(`.clause[data-clause="${el.dataset.clause}"]`)); break;
  }
}
app.addEventListener("click", handleActionClick);
foldoutEl.addEventListener("click", handleActionClick);
drawerEl.addEventListener("click", handleActionClick);
app.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".home-right")) { e.preventDefault(); handleActionClick({ target: e.target }); }
});

app.addEventListener("input", (e) => {
  if (e.target.id !== "scrub") return;
  replayIdx = Number(e.target.value);
  renderMain();
  if (foldout && foldout !== "prove") renderFoldout();
});
app.addEventListener("change", (e) => {
  if (e.target.id !== "scrub") return;
  if (foldout === "prove") renderFoldout();
});

foldoutEl.addEventListener("click", (e) => { if (e.target === foldoutEl) closeFoldout(); });

/* M2 · PROVE 滑块 / 目标线 / 假设输入 / X-Ray */
foldoutEl.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "proveScrub" && foldout === "prove") {
    stopProvePlayback(); provePauseWait = null;
    paintReplay(Number(t.value));
    return;
  }
  if (t.matches && t.matches("[data-slider-field]")) {
    const id = t.dataset.sliderField;
    const val = Number(t.value);
    const pv = structuredClone(activeState());
    try { setFieldOnState(pv, id, val); } catch { return; }
    xrayPreview = pv;
    updatePreviewBanner(pv, id, val);
    if (xrayActive) {
      xrayActive.previewState = pv;
      refreshXrayChip(pv);
    }
    return;
  }
  if (t.id === "bsValue" && foldout === "prove") {
    bsSel = { ...liveBsSel(), value: Number(t.value) };
    updateBacksolveDom();
    return;
  }
  if (t.id === "twinSeq" && foldout === "twins") {
    twinSeq = Number(t.value); twinArchive = false;
    updateTwinsDom();
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t) return;
  if (t.id === "ncTenderFile") {
    const f = (t.files || [])[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast("RFP 文本文件过大（≤2MB）"); t.value = ""; return; }
    f.text().then((txt) => {
      newCaseDraft.tenderText = txt;
      const hint = document.getElementById("ncTenderHint");
      if (hint) hint.textContent = `已读取 ${f.name}（${txt.length} 字符）；创建时将按行切分条款并抽取指标。`;
    }).catch((err) => toast("读取失败：" + err.message));
    return;
  }
  if (t.id === "evidenceFile") {
    const f = (t.files || [])[0];
    if (!f) return;
    if (f.size > 1024 * 1024) { toast("附件过大：建议 ≤1MB（上限 2MB）"); t.value = ""; return; }
    const raw = document.getElementById("evTarget")?.value || "case:";
    const [targetType, targetId] = raw.split(":");
    f.arrayBuffer().then((buf) => {
      const u8 = new Uint8Array(buf);
      const hash = sha256Hex(u8);
      appendWithAb({
        type: "evidence.attach", id: "E-" + hash.slice(0, 10), name: f.name, size: f.size,
        mime: f.type || "application/octet-stream", sha256: hash, targetType: targetType || "case", targetId: targetId || "",
        contentBase64: bytesToBase64(u8), attachedAt: new Date().toISOString(),
      });
      render();
      toast(`已附加证据 · SHA-256 ${hash.slice(0, 12)}…${targetType === "clause" ? " · 已补入条款证据" : ""}`);
    }).catch((err) => toast("附加失败：" + err.message));
    t.value = "";
    return;
  }
  if (t.id === "ruleFile") {
    const f = (t.files || [])[0];
    if (!f) return;
    f.text().then((txt) => {
      const j = JSON.parse(txt);
      const list = Array.isArray(j) ? j : (Array.isArray(j.rules) ? j.rules : [j]);
      let ok = 0, failMsg = "";
      for (const r of list) {
        try { appendWithAb({ type: "rule.add", rule: r }); ok++; }
        catch (err) { failMsg = err.message; }
      }
      render();
      toast(`已导入 ${ok} 条规则${failMsg ? " · 跳过：" + failMsg : ""}`);
    }).catch((err) => toast("规则导入失败：" + err.message));
    t.value = "";
    return;
  }
  if (t.id === "clImport") {
    const files = [...(t.files || [])].slice(0, 6);
    if (!files.length) return;
    Promise.all(files.map((f) => f.text())).then((texts) => {
      let added = 0, rejected = 0;
      for (const txt of texts) {
        try {
          const m = JSON.parse(txt);
          const st = m.state || m;
          if (!st.meta || !st.product) throw new Error("无效 .manifest");
          if (privacyScan(m).length) { rejected++; continue; }
          localPrecedents = [...localPrecedents, { schema: m.schema || "cevtuo.manifest.case/1", exportedAt: m.exportedAt || "", state: st }].slice(-6);
          added++;
        } catch { rejected++; }
      }
      try { localStorage.setItem("cevtuo.precedents", JSON.stringify(localPrecedents)); } catch {}
      openCaseLawDrawer();
      toast(`已导入 ${added} 份先例${rejected ? " · 拒绝 " + rejected + " 份（无效或含受限标识）" : ""}`);
    }).catch((err) => toast("导入失败：" + err.message));
    t.value = "";
    return;
  }
});
document.addEventListener("input", (e) => {
  if (e.target?.id !== "clSearch") return;
  const q = String(e.target.value || "").toLowerCase();
  document.querySelectorAll(".cl-row").forEach((row) => {
    row.hidden = q && !(row.dataset.search || "").includes(q);
  });
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t || t.id !== "openManifest") return;
  const file = (t.files || [])[0];
  if (!file) return;
  file.text().then((text) => {
    const parsedM = JSON.parse(text);
    checkManifestSignature(parsedM);
    const imported = CaseLog.fromManifest(parsedM);
    if (log && !shelfEmpty) archivedLogs.push({ log, hash: hashState(log.state), fromSeq: log.head });
    log = imported; shelfEmpty = false;
    try { localStorage.setItem("cevtuo.shelf", "case"); } catch {}
    resetCaseUiState();
    persistWorkspace();
    go("#/case");
    toast("已载入 .manifest · 原案保留，可在双卷对比");
  }).catch((err) => toast("导入失败：" + err.message));
  t.value = "";
});
foldoutEl.addEventListener("change", (e) => {
  const t = e.target;
  if (t.matches && t.matches("[data-assumption]")) {
    const id = t.dataset.assumption;
    const f = FIELDS[id];
    const scale = f.uiScale || 1;
    commitField(id, Number(t.value) / scale);
    return;
  }
  if (t.matches && t.matches("[data-slider-field]")) {
    if (performance.now() < sliderCancelUntil) {
      // Esc 取消后残留的 change：丢弃，不落案卷
      sliderCancelUntil = 0; xrayPreview = null;
      if (foldout === "prove") renderFoldout();
      return;
    }
    const id = t.dataset.sliderField;
    const val = Number(t.value);
    xrayPreview = null;
    commitField(id, val);
    return;
  }
  if (t.id === "bsValue" && foldout === "prove") {
    bsSel = { ...liveBsSel(), value: Number(t.value) };
    updateBacksolveDom();
    return;
  }
  if (t.id === "twinFiles" && foldout === "twins") {
    const files = [...(t.files || [])].slice(0, 2);
    if (!files.length) return;
    Promise.all(files.map((f) => f.text())).then((texts) => {
      const states = texts.map((x) => {
        const m = JSON.parse(x);
        const st = m.state || m;
        if (!st.meta || !st.product) throw new Error("不是有效的 .manifest（缺少 state / meta）");
        return st;
      });
      if (states.length >= 2) {
        twinExternal = [
          { label: `外部卷 A · ${states[0].meta.title || states[0].meta.caseId}`, state: states[0] },
          { label: `外部卷 B · ${states[1].meta.title || states[1].meta.caseId}`, state: states[1] },
        ];
      } else {
        twinExternal = [
          { label: `外部卷 A · ${states[0].meta.title || states[0].meta.caseId}`, state: states[0] },
          { label: `现在 · ${log.state.meta.title}（${log.state.meta.caseId}）`, state: log.state },
        ];
      }
      twinExternalMode = true;
      renderFoldout();
      toast(`已载入 ${files.length} 份 .manifest 进入对案台`);
    }).catch((err) => toast("载入失败：" + err.message));
    t.value = "";
  }
});
document.addEventListener("pointerdown", (e) => {
  const host = xrayFieldElOf(e.target);
  if (!host) return;
  const id = host.dataset.sliderField || host.dataset.xray;
  if (!id || !XRAY_GRAPH[id]) return;
  if (!(xrayActive && xrayActive.dragging)) hideXray();
  if (e.altKey) {
    activateXray(host);
    if (xrayActive) xrayActive.dragging = !!(host.matches && host.matches("[data-slider-field]"));
    return;
  }
  clearTimeout(xrayHoldTimer);
  xrayPendingEl = host;
  xrayHoldTimer = setTimeout(() => {
    if (xrayPendingEl === host && document.contains(host)) {
      activateXray(host);
      if (xrayActive) xrayActive.dragging = !!(host.matches && host.matches("[data-slider-field]"));
    }
  }, 600);
}, true);
document.addEventListener("pointerup", (e) => {
  clearTimeout(xrayHoldTimer); xrayHoldTimer = null;
  xrayPendingEl = null;
  const host = xrayFieldElOf(e.target);
  if (host && host.matches && host.matches("[data-slider-field]")) {
    // 滑块松手：值有变 → change 事件提交；值未变 → 清掉预览与丝线
    const id = host.dataset.sliderField;
    try {
      if (Number(host.value) === Number(getFieldValue(activeState(), id))) {
        xrayPreview = null; hideXray();
        if (foldout === "prove") renderFoldout();
      }
    } catch { hideXray(); }
    return;
  }
  hideXray();
}, true);
document.addEventListener("pointercancel", () => {
  clearTimeout(xrayHoldTimer); xrayHoldTimer = null; xrayPendingEl = null;
  xrayPreview = null;
  hideXray();
}, true);
let precTipEl = null;
function showPrecTip(text) {
  if (!text) { hidePrecTip(); return; }
  if (!precTipEl) { precTipEl = document.createElement("div"); precTipEl.className = "prec-note"; precTipEl.id = "precNote"; document.body.appendChild(precTipEl); }
  precTipEl.textContent = lz(text);
  requestAnimationFrame(() => precTipEl.classList.add("on"));
}
function hidePrecTip() {
  if (precTipEl) precTipEl.classList.remove("on");
}
document.addEventListener("pointerover", (e) => {
  const host = e.target.closest && e.target.closest("[data-prec-id]");
  if (!host) return;
  const kind = host.dataset.prec || "clause";
  const id = host.dataset.precId;
  const matches = matchPrecedents(activeState(), allPrecedents());
  const txt = precedentText(matches, kind === "obligation" ? "obligations" : kind === "assumption" ? "assumptions" : "clauses", id);
  if (txt) showPrecTip(txt);
});
document.addEventListener("pointerout", (e) => {
  if (e.target.closest && e.target.closest("[data-prec-id]")) hidePrecTip();
});
document.addEventListener("pointermove", (e) => {
  if (!e.altKey) {
    if (xrayAltHover && !(xrayActive && xrayActive.dragging)) hideXray();
    return;
  }
  const host = xrayFieldElOf(e.target);
  if (!host) return;
  const id = host.dataset.sliderField || host.dataset.xray;
  if (!id || !XRAY_GRAPH[id]) return;
  if (!(xrayActive && xrayActive.sourceEl === host)) {
    hideXray();
    activateXray(host);
    xrayAltHover = true;
  }
});
document.addEventListener("keyup", (e) => {
  if (e.key === "Alt" && !(xrayActive && xrayActive.dragging)) hideXray();
});
window.addEventListener("resize", () => hideXray());

document.addEventListener("keydown", (e) => {
  if (drawerEl.classList.contains("open") && e.key === "Tab") {
    const f = [...drawerEl.querySelectorAll('button:not([disabled]),[href],input:not([disabled]):not([type="hidden"]),select:not([disabled]),summary')].filter((x) => x.offsetParent !== null);
    if (f.length) {
      const first = f[0], last = f[f.length - 1];
      if (!drawerEl.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    return;
  }
  if (e.key === "Escape") {
    if (xrayActive || xrayPendingEl) {
      clearTimeout(xrayHoldTimer); xrayHoldTimer = null;
      xrayPendingEl = null; xrayPreview = null;
      sliderCancelUntil = performance.now() + 700;
      hideXray();
      if (foldout === "prove") renderFoldout();
      return;
    }
    if (drawerEl.classList.contains("open")) return closeDrawer();
    if (foldout) return closeFoldout();
    if (view === "sheet") return go("#/");
    return;
  }
  if (view !== "sheet") return;
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === "1") openGate("bid");
  else if (e.key === "2") openGate("prove");
  else if (e.key === "3") openGate("clear");
  else if (e.key === "4") openGate("dossier");
  else if (e.key === "t") openGate("twins");
  else if (e.key === "r") openGate("redteam");
  else if (e.key === "ArrowLeft" && replayIdx > 0) { replayIdx--; render(); }
  else if (e.key === "ArrowRight" && replayIdx < log.head) { replayIdx++; render(); }
});

window.addEventListener("hashchange", applyRoute);
initWorkspace();
applyRoute();

// PWA：注册 Service Worker（仅 http/https；离线缓存 app shell 与 core 模块）
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

// macOS 壳（WKWebView 原生桥）：菜单命令 / 拖放与打开 .manifest / 导出回调 / Keychain
window.CevtuoShell = Object.assign(window.CevtuoShell || {}, {
  menu(cmd) {
    if (cmd === "export") exportManifest();
    else if (cmd === "open") { if (window.CevtuoNative && window.CevtuoNative.openManifest) window.CevtuoNative.openManifest(); }
    else if (cmd === "print") { if (window.CevtuoNative && window.CevtuoNative.print) window.CevtuoNative.print(); else window.print(); }
    else if (cmd === "theme") { const b = document.querySelector('[data-act="theme"]'); if (b) b.click(); }
    else if (cmd === "lang") { const b = document.querySelector('[data-act="lang"]'); if (b) b.click(); }
  },
  onNative(msg) {
    if (!msg) return;
    if (msg.action === "exported") toast(msg.ok ? `已导出 .manifest → ${msg.path || ""}` : "已取消导出");
    else if (msg.action === "keychain") {
      if (msg.op === "get") {
        const el = document.getElementById("keyValue");
        if (el) el.value = msg.value || "";
        if (pendingAiRequest) { pendingAiRequest = false; generateAiSuggestions(msg.value || ""); }
        else toast(msg.value ? "已从 macOS Keychain 读取" : "Keychain 中未找到该账户");
      } else toast(msg.ok ? "已保存到 macOS Keychain" : "Keychain 写入失败");
    }
  },
  onManifests(texts) {
    if (!Array.isArray(texts) || !texts.length) return;
    try {
      if (texts.length >= 2) {
        // 外部双卷：直接进入对案台对比（不改当前案卷）
        twinExternal = texts.slice(0, 2).map((x, i) => {
          const m = JSON.parse(x);
          const st = m.state || m;
          if (!st.meta || !st.product) throw new Error("无效 .manifest");
          return { label: `外部卷 ${i === 0 ? "A" : "B"} · ${st.meta.title || st.meta.caseId}`, state: st };
        });
        twinExternalMode = true;
        go("#/case/twins");
        toast(`已载入 ${texts.length} 份 .manifest · 外部双卷对案台`);
        return;
      }
      const parsedM = JSON.parse(texts[0]);
      checkManifestSignature(parsedM);
      const imported = CaseLog.fromManifest(parsedM);
      if (log && !shelfEmpty) archivedLogs.push({ log, hash: hashState(log.state), fromSeq: log.head });
      shelfEmpty = false;
      try { localStorage.setItem("cevtuo.shelf", "case"); } catch {}
      log = imported; resetCaseUiState(); persistWorkspace();
      render();
      toast("已载入 .manifest · 原案保留，可在双卷对比");
    } catch (e) { toast("导入失败：" + e.message); }
  },
});
