import { createExperience } from './crane.js';
import { modules, scenarios, archGroups, safetyItems } from './data.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const moduleById = Object.fromEntries(modules.map(m => [m.id, m]));

/* ---------- static sections ---------- */
function buildArchitecture() {
  const host = $('#archGroups');
  archGroups.forEach(g => {
    const el = document.createElement('div'); el.className = 'arch-group reveal';
    el.innerHTML = `<div class="arch-g-head"><small>${g.en}</small><h3>${g.key}</h3><p>${g.desc}</p></div>`;
    g.modules.forEach(m => {
      const b = document.createElement('button');
      b.className = 'arch-mod' + (m.map ? ' has3d' : '');
      b.innerHTML = `<span class="an">${m.no}</span><span><b>${m.name}<span>${m.abbr}</span></b><small>${m.desc}</small></span><span class="go">3D 查看 →</span>`;
      if (m.map) b.addEventListener('click', () => {
        setScenario('free', true);
        selectModule(m.map, true);
        $('#explorer').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el.appendChild(b);
    });
    host.appendChild(el);
  });
}
function buildSafety() {
  const host = $('#safetyGrid');
  safetyItems.forEach(s => {
    const d = document.createElement('div'); d.className = 'safety-item';
    d.innerHTML = `<div class="s-top"><span class="s-no">${s.no}</span><span class="s-abbr">${s.abbr}</span></div><h4>${s.name}</h4><p>${s.desc}</p><div class="s-metric">${s.metric}</div>`;
    host.appendChild(d);
  });
}
buildArchitecture();
buildSafety();

/* ---------- module list ---------- */
const listOrder = [2, 1, 11, 3, 6, 7, 4, 5, 8, 9, 10, 12];
const groupLabel = { 2: '中控调度', 1: '远控交互', 11: '远控交互', 3: '机上自动化', 6: '机上自动化', 7: '机上自动化', 4: '安全防护', 5: '安全防护', 8: '安全防护', 9: '安全防护', 10: '现场识别', 12: '网络与平台' };
function buildModuleList() {
  const host = $('#moduleListInner');
  let lastGroup = '';
  listOrder.forEach(id => {
    const m = moduleById[id];
    if (groupLabel[id] !== lastGroup) {
      lastGroup = groupLabel[id];
      const g = document.createElement('div'); g.className = 'mod-group'; g.textContent = lastGroup; host.appendChild(g);
    }
    const b = document.createElement('button'); b.className = 'mod-btn'; b.dataset.id = id;
    b.innerHTML = `<span class="no">${String(id).padStart(2, '0')}</span><span class="mt"><b>${m.name}</b><small>${m.abbr}</small></span>`;
    b.addEventListener('click', () => { stopTour(); selectModule(id, true); });
    host.appendChild(b);
  });
}
buildModuleList();

/* ---------- hotspots ---------- */
const hotspotEls = {};
function buildHotspots() {
  const host = $('#hotspots');
  modules.forEach(m => {
    const b = document.createElement('button'); b.className = 'hotspot'; b.type = 'button';
    b.innerHTML = String(m.id).padStart(2, '0');
    b.setAttribute('aria-label', m.name);
    b.addEventListener('click', (e) => { e.stopPropagation(); stopTour(); selectModule(m.id, true); });
    b.addEventListener('mouseenter', () => {
      const r = b.getBoundingClientRect(), sr = $('#stage').getBoundingClientRect();
      showTip(m.id, r.left - sr.left + r.width / 2, r.top - sr.top);
    });
    b.addEventListener('mouseleave', hideTip);
    host.appendChild(b); hotspotEls[m.id] = b;
  });
}
buildHotspots();

/* ---------- tooltip ---------- */
const tipEl = $('#stageTip');
function showTip(id, x, y) {
  const m = moduleById[id]; if (!m || !tipEl) return;
  tipEl.querySelector('.tip-no').textContent = String(m.id).padStart(2, '0');
  tipEl.querySelector('.tip-title').textContent = m.name + ' · ' + m.abbr;
  tipEl.querySelector('.tip-desc').textContent = m.summary;
  tipEl.querySelector('.tip-metrics').innerHTML = m.metrics.map(s => `<span>${s}</span>`).join('');
  tipEl.hidden = false;
  const stage = $('#stage'); const sw = stage.clientWidth, sh = stage.clientHeight;
  const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
  let tx = x + 18, ty = y + 18;
  if (tx + tw > sw - 8) tx = x - tw - 18;
  if (ty + th > sh - 8) ty = y - th - 16;
  tx = Math.max(8, Math.min(sw - tw - 8, tx)); ty = Math.max(8, Math.min(sh - th - 8, ty));
  tipEl.style.left = tx + 'px'; tipEl.style.top = ty + 'px';
}
function hideTip() { if (tipEl) tipEl.hidden = true; }

/* ---------- panel & steps ---------- */
let selectedId = 2;
let currentScen = 'free';
let currentStep = -1;
let viewMode = 'focus';
function renderPanel(id) {
  const m = moduleById[id]; if (!m) return;
  const sc = scenarios[currentScen];
  const total = sc && sc.steps.length ? sc.steps.length : 0;
  const progress = total ? Math.max(0, (currentStep + 1) / total * 100) : 0;
  const panel = $('#detailPanel');
  panel.innerHTML = `
    <div class="panel-group">${m.group} · 模块 ${String(m.id).padStart(2, '0')}</div>
    <h3 class="panel-title">${m.name}</h3>
    <div class="panel-en">${m.abbr} · ${m.en}</div>
    <div class="panel-progress" style="${total ? '' : 'display:none'}"><i style="width:${progress}%"></i></div>
    <p class="panel-sum">${m.summary}</p>
    <div class="panel-steps">${m.steps.map(s => `<div class="panel-step">${s}</div>`).join('')}</div>
    <div class="panel-metrics">${m.metrics.map(s => `<span>${s}</span>`).join('')}</div>
    <div class="panel-block"><b>说明</b>${m.note}
      <button class="panel-link" id="panelFocus">在 3D 中聚焦此模块 <span>→</span></button>
    </div>`;
  $('#panelFocus').addEventListener('click', () => { stopTour(); if (currentScen !== 'free') setScenario('free', true); selectModule(id, true); });
}
function updateActiveUI() {
  $$('#moduleList .mod-btn').forEach(b => b.classList.toggle('on', +b.dataset.id === selectedId));
  Object.entries(hotspotEls).forEach(([id, el]) => {
    el.classList.toggle('on', +id === selectedId);
    const sc = scenarios[currentScen];
    const dim = currentScen !== 'free' && sc.ids && !sc.ids.includes(+id);
    el.classList.toggle('dim', dim && +id !== selectedId);
  });
}
function setViewUI(mode) {
  viewMode = mode;
  $$('#viewModes button').forEach(x => x.classList.toggle('on', x.dataset.view === mode));
  exp && exp.setViewMode(mode);
}
function selectModule(id, fly = true) {
  selectedId = id; currentStep = -1;
  if (viewMode === 'solid') setViewUI('focus');
  exp && exp.selectModule(id, { fly });
  renderPanel(id); updateActiveUI();
}

/* ---------- scenario controls ---------- */
function buildSteps(scenKey) {
  const sc = scenarios[scenKey];
  const list = $('#stepList');
  $('#scenName').textContent = sc.name;
  $('#scenSub').textContent = sc.sub;
  list.innerHTML = sc.steps.map((s, i) => `<li data-i="${i}"><b>${i + 1}</b><span>${s}</span></li>`).join('');
  $('#stepStrip').classList.toggle('hidden', scenKey === 'free');
}
function onStep(i) {
  currentStep = i;
  $$('#stepList li').forEach((li, k) => { li.classList.toggle('done', k < i); li.classList.toggle('now', k === i); });
  renderPanel(selectedId);
}
function setScenario(key, silent = false) {
  stopTour();
  currentScen = key;
  $$('#scenarioTabs button').forEach(b => b.classList.toggle('on', b.dataset.scen === key));
  buildSteps(key);
  currentStep = -1;
  if (key !== 'free') {
    selectedId = scenarios[key].focus || scenarios[key].ids[0];
    if (viewMode === 'solid') setViewUI('focus');
  }
  renderPanel(selectedId);
  updateActiveUI();
  exp && exp.runScenario(key);
}
$('#scenarioTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-scen]'); if (!b) return;
  if (b.classList.contains('on') && currentScen === b.dataset.scen) return;
  setScenario(b.dataset.scen);
});
$$('.scen-link').forEach(b => b.addEventListener('click', () => {
  const key = b.dataset.run;
  $('#explorer').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => setScenario(key), 450);
}));

/* ---------- experience init ---------- */
let exp = null;
const stageFallback = $('#stageFallback');
const canvas = $('#webgl');
try {
  exp = createExperience(canvas, {
    onAnchors(positions) { updateHotspots(positions); },
    onStep(i) { onStep(i); }
  });
} catch (err) {
  window.__initError = err && (err.stack || String(err));
  console.error('WebGL init failed', err && (err.stack || err));
  stageFallback.hidden = false;
  $('#loader')?.classList.add('hide');
}
function updateHotspots(positions) {
  positions.forEach(p => {
    const el = hotspotEls[p.id]; if (!el) return;
    if (!p.visible) { el.style.display = 'none'; return; }
    el.style.display = 'flex';
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  });
}

/* ---------- pointer: hover tooltip + click select ---------- */
canvas.addEventListener('pointermove', e => {
  if (!exp) return;
  if (e.buttons) { hideTip(); return; }
  const hit = exp.pickAt(e.clientX, e.clientY);
  if (hit) {
    const sr = $('#stage').getBoundingClientRect();
    showTip(hit.moduleId, e.clientX - sr.left, e.clientY - sr.top);
    canvas.classList.add('pick-hover');
  } else {
    hideTip(); canvas.classList.remove('pick-hover');
  }
});
canvas.addEventListener('pointerleave', () => { hideTip(); canvas.classList.remove('pick-hover'); });
canvas.addEventListener('pointerdown', hideTip, { passive: true });
canvas.addEventListener('click', e => {
  if (!exp) return;
  const hit = exp.pickAt(e.clientX, e.clientY);
  if (hit) { stopTour(); selectModule(hit.moduleId, true); }
});
canvas.addEventListener('pointerdown', () => stopTour(), { passive: true });

/* initial state */
renderPanel(selectedId);
buildSteps('free');
if (exp) {
  $$('#scenarioTabs button').forEach(b => b.classList.toggle('on', b.dataset.scen === 'free'));
  exp.setViewMode('focus');
  exp.runScenario('free');
  exp.selectModule(2, { fly: false });
  exp.setCamera([52, 34, 76], [0, 9, 5]);
  window.__exp = exp;
  setTimeout(() => exp.setAutoRotate(true), 1200);
  $('#btnRotate').setAttribute('aria-pressed', 'true');
}

/* view modes */
$('#viewModes').addEventListener('click', e => {
  const b = e.target.closest('button[data-view]'); if (!b) return;
  setViewUI(b.dataset.view);
});
/* tool buttons */
let rotating = true;
$('#btnRotate').addEventListener('click', () => {
  rotating = !rotating; exp && exp.setAutoRotate(rotating);
  $('#btnRotate').setAttribute('aria-pressed', String(rotating));
});
$('#btnReset').addEventListener('click', () => exp && exp.resetView());
$('#btnTour').addEventListener('click', () => { tourActive ? stopTour() : startTour(); });

/* tour */
let tourActive = false, tourTimer = null, tourIndex = 0;
const tourOrder = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
function startTour() {
  if (!exp) return;
  stopTour(true);
  tourActive = true; tourIndex = 0;
  $('#btnTour').classList.add('active'); $('#btnTour').querySelector('span').textContent = '停止导览';
  if (currentScen !== 'free') setScenario('free', true);
  exp.setAutoRotate(false); rotating = false; $('#btnRotate').setAttribute('aria-pressed', 'false');
  const tick = () => {
    if (!tourActive) return;
    const id = tourOrder[tourIndex % tourOrder.length]; tourIndex++;
    selectModule(id, true);
    tourTimer = setTimeout(tick, 5600);
  };
  tick();
}
function stopTour(silent) {
  if (!tourActive) return;
  tourActive = false; clearTimeout(tourTimer);
  const btn = $('#btnTour'); if (btn) { btn.classList.remove('active'); btn.querySelector('span').textContent = '自动导览'; }
  if (!silent && exp) exp.setAutoRotate(rotating);
}

/* film modal */
const filmModal = $('#filmModal'), filmVideo = $('#filmVideo');
$('#btnFilm')?.addEventListener('click', () => { filmModal.classList.add('open'); filmModal.setAttribute('aria-hidden', 'false'); filmVideo.currentTime = 0; filmVideo.play().catch(() => { }); });
filmModal?.addEventListener('click', e => { if (e.target.closest('[data-close]')) { filmModal.classList.remove('open'); filmModal.setAttribute('aria-hidden', 'true'); filmVideo.pause(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && filmModal.classList.contains('open')) { filmModal.classList.remove('open'); filmVideo.pause(); } });

/* loader hide */
window.addEventListener('load', () => setTimeout(() => $('#loader')?.classList.add('hide'), 650));
setTimeout(() => $('#loader')?.classList.add('hide'), 3200);

/* nav scroll state */
const nav = $('#siteNav');
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 40);
window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

/* reveal animations */
const io = new IntersectionObserver(entries => {
  entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
}, { threshold: .05, rootMargin: '0px 0px -4% 0px' });
$$('.reveal').forEach(el => io.observe(el));
setTimeout(() => $$('.reveal').forEach(el => el.classList.add('in')), 2200);

/* hero count-up */
$$('[data-count]').forEach(el => {
  const target = +el.dataset.count; let started = false;
  const run = () => {
    if (started) return; started = true;
    const dur = 900, t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / dur); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  setTimeout(run, 900);
});
