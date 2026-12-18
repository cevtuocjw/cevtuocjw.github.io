import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { modules, scenarios } from './data.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/* =========================================================
   CANVAS TEXTURES
   ========================================================= */
function paint(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h); return c;
}
function tex(canvas, repeat) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function rawTex(canvas, repeat) {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function skyCanvas() {
  return paint(1024, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#a9cdf0'); grd.addColorStop(.34, '#cfe4f8');
    grd.addColorStop(.52, '#eef5fc'); grd.addColorStop(.60, '#f7fafc'); grd.addColorStop(1, '#e5ecf1');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    // soft high clouds
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * w, y = h * (.18 + Math.random() * .32), r = 40 + Math.random() * 110;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,' + (.12 + Math.random() * .16) + ')'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.beginPath(); g.ellipse(x, y, r, r * .42, 0, 0, TAU); g.fill();
    }
  });
}
function concreteCanvas() {
  return paint(1024, 1024, (g, w, h) => {
    g.fillStyle = '#c6ced5'; g.fillRect(0, 0, w, h);
    // large tonal patches
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * w, y = Math.random() * h, r = 40 + Math.random() * 150;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() > .45;
      rg.addColorStop(0, dark ? 'rgba(96,112,126,' + (.04 + Math.random() * .06) + ')' : 'rgba(255,255,255,' + (.04 + Math.random() * .07) + ')');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // speckle
    for (let i = 0; i < 12000; i++) {
      const v = 140 + Math.random() * 90;
      g.fillStyle = `rgba(${v},${v + 4},${v + 8},${.05 + Math.random() * .12})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
    // expansion joints
    g.strokeStyle = 'rgba(72,86,98,.38)'; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1.2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4 + 3, 0); g.lineTo(i * w / 4 + 3, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 4 + 3); g.lineTo(w, i * h / 4 + 3); g.stroke(); }
    // oil stains / wear along lanes
    for (let i = 0; i < 200; i++) {
      g.fillStyle = `rgba(50,60,70,${.02 + Math.random() * .05})`;
      g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 4 + Math.random() * 26, 2 + Math.random() * 8, Math.random() * 3, 0, TAU); g.fill();
    }
  });
}
function ballastCanvas() {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#8c8d8c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      const v = 95 + Math.random() * 100;
      g.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
      g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 1.5 + Math.random() * 3, Math.random() * 3, 0, TAU); g.fill();
    }
  });
}
function gratingCanvas() {
  return paint(128, 128, (g, w, h) => {
    g.fillStyle = '#7b8894'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#4c5863'; g.lineWidth = 3;
    for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1;
    for (let i = 0; i <= w; i += 16) { g.beginPath(); g.moveTo(i + 2, 0); g.lineTo(i + 2, h); g.stroke(); }
  });
}
function hazardCanvas() {
  return paint(128, 128, (g, w, h) => {
    g.fillStyle = '#f2b01e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#191d22';
    for (let i = -h; i < w + h; i += 40) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 20, 0); g.lineTo(i + 20 + h, h); g.lineTo(i + h, h); g.closePath(); g.fill();
    }
  });
}
/* grayscale paint map used by instanced containers (multiplied by instance colour) */
function containerPaintCanvas() {
  return paint(512, 256, (g, w, h) => {
    g.fillStyle = '#eef1f3'; g.fillRect(0, 0, w, h);
    // corrugation shading
    for (let x = 0; x < w; x += 12) {
      const grd = g.createLinearGradient(x, 0, x + 12, 0);
      grd.addColorStop(0, 'rgba(0,0,0,.20)'); grd.addColorStop(.32, 'rgba(255,255,255,.30)');
      grd.addColorStop(.62, 'rgba(255,255,255,.05)'); grd.addColorStop(1, 'rgba(0,0,0,.24)');
      g.fillStyle = grd; g.fillRect(x, 22, 12, h - 44);
    }
    // rails & corner posts
    g.fillStyle = '#5e666d'; g.fillRect(0, 0, w, 22); g.fillRect(0, h - 22, w, 22);
    g.fillStyle = '#7a838b'; g.fillRect(0, 0, 16, h); g.fillRect(w - 16, 0, 16, h);
    g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, 22, w, 3); g.fillRect(0, h - 25, w, 3);
    // corner castings
    g.fillStyle = '#30363c';
    [[0, 0], [w - 24, 0], [0, h - 26], [w - 24, h - 26]].forEach(([x, y]) => g.fillRect(x, y, 24, 26));
    // stencil marks (dark so they tint)
    g.fillStyle = 'rgba(40,48,56,.72)'; g.font = '700 30px "Arial Narrow",Arial,sans-serif'; g.textBaseline = 'middle';
    g.fillText('QYDU 204 871', 36, 62);
    g.font = '600 15px Menlo,monospace'; g.fillStyle = 'rgba(40,48,56,.55)'; g.fillText('42G1  ·  30,480 KG', 38, 92);
    // rust / dirt streaks
    for (let i = 0; i < 22; i++) {
      const x = 20 + Math.random() * (w - 40);
      g.strokeStyle = `rgba(92,66,44,${.06 + Math.random() * .1})`; g.lineWidth = 1 + Math.random() * 2.5;
      g.beginPath(); g.moveTo(x, 22); g.lineTo(x + Math.random() * 6 - 3, h - 22 - Math.random() * 80); g.stroke();
    }
    for (let i = 0; i < 50; i++) {
      g.fillStyle = `rgba(60,50,40,${.02 + Math.random() * .05})`;
      g.fillRect(Math.random() * w, 22 + Math.random() * (h - 44), 4 + Math.random() * 20, 2 + Math.random() * 6);
    }
  });
}
function containerSideCanvas(base, code, iso) {
  return paint(1024, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    // corrugation
    for (let x = 24; x < w - 24; x += 20) {
      const grd = g.createLinearGradient(x, 0, x + 20, 0);
      grd.addColorStop(0, 'rgba(0,0,0,.24)'); grd.addColorStop(.3, 'rgba(255,255,255,.24)');
      grd.addColorStop(.6, 'rgba(255,255,255,.02)'); grd.addColorStop(1, 'rgba(0,0,0,.26)');
      g.fillStyle = grd; g.fillRect(x, 22, 20, h - 44);
    }
    // rails
    g.fillStyle = 'rgba(20,26,32,.82)'; g.fillRect(0, 0, w, 22); g.fillRect(0, h - 22, w, 22);
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, 22, w, 3); g.fillRect(0, h - 25, w, 3);
    g.fillStyle = 'rgba(20,26,32,.78)'; g.fillRect(0, 0, 18, h); g.fillRect(w - 18, 0, 18, h);
    g.fillStyle = '#2a3036';
    [[0, 0], [w - 30, 0], [0, h - 30], [w - 30, h - 30], [w / 2 - 15, 0], [w / 2 - 15, h - 30]].forEach(([x, y]) => { if (x !== w / 2 - 15) g.fillRect(x, y, 30, 30); });
    // weathering
    for (let i = 0; i < 26; i++) {
      const x = 20 + Math.random() * (w - 40);
      g.strokeStyle = `rgba(60,40,24,${.05 + Math.random() * .08})`; g.lineWidth = 1 + Math.random() * 3;
      g.beginPath(); g.moveTo(x, 22); g.lineTo(x + Math.random() * 8 - 4, h - 22 - Math.random() * 90); g.stroke();
    }
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(30,24,18,${.015 + Math.random() * .04})`; g.fillRect(Math.random() * w, 22 + Math.random() * (h - 44), 4 + Math.random() * 26, 2 + Math.random() * 5); }
    // number + ISO
    g.fillStyle = 'rgba(250,250,248,.94)'; g.font = '700 58px "Arial Narrow",Arial,sans-serif'; g.textBaseline = 'middle';
    g.fillText(code.slice(0, 4) + ' ' + code.slice(4), 60, 86);
    g.font = '600 26px Menlo,monospace'; g.fillStyle = 'rgba(250,250,248,.82)'; g.fillText(iso, 64, 140);
    g.font = '600 18px Menlo,monospace'; g.fillStyle = 'rgba(250,250,248,.62)'; g.fillText('MAX GROSS 30,480 KG   TARE 3,750 KG   CUBE 67.7 CBM', 64, 172);
    // small owner logo block (neutral)
    g.fillStyle = 'rgba(250,250,248,.7)'; g.fillRect(w - 150, 62, 74, 44); g.fillStyle = base; g.font = '700 20px Arial'; g.fillText('INT', w - 140, 86);
  });
}
function containerEndCanvas(base, code) {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.20)'; g.fillRect(0, 0, w, 18); g.fillRect(0, h - 18, w, 18);
    // two doors
    g.strokeStyle = 'rgba(15,20,26,.75)'; g.lineWidth = 2;
    g.strokeRect(14, 22, w / 2 - 18, h - 44); g.strokeRect(w / 2 + 4, 22, w / 2 - 18, h - 44);
    g.beginPath(); g.moveTo(w / 2, 22); g.lineTo(w / 2, h - 22); g.stroke();
    // lock rods
    g.strokeStyle = 'rgba(205,212,218,.85)'; g.lineWidth = 3;
    [42, 74, 182, 214].forEach(x => { g.beginPath(); g.moveTo(x, 28); g.lineTo(x, h - 28); g.stroke(); });
    // handles
    g.fillStyle = 'rgba(30,36,42,.85)'; [42, 74, 182, 214].forEach(x => g.fillRect(x - 10, 150, 20, 8));
    // hinges
    g.fillStyle = 'rgba(25,30,36,.8)'; [60, 140, 190, 210].forEach(y => { g.fillRect(8, y, 10, 18); g.fillRect(w - 18, y, 10, 18); });
    // markings
    g.fillStyle = 'rgba(250,250,248,.9)'; g.font = '700 17px "Arial Narrow",Arial'; g.fillText(code.slice(4, 11), 88, 66);
    g.font = '600 11px Menlo,monospace'; g.fillStyle = 'rgba(250,250,248,.7)'; g.fillText('22G1', 190, 220);
    // dirt bottom
    const grd = g.createLinearGradient(0, h - 50, 0, h); grd.addColorStop(0, 'rgba(40,34,28,0)'); grd.addColorStop(1, 'rgba(40,34,28,.28)');
    g.fillStyle = grd; g.fillRect(0, h - 50, w, 50);
  });
}
function containerTopCanvas(base) {
  return paint(256, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.16)';
    for (let y = 8; y < h; y += 12) g.fillRect(4, y, w - 8, 4);
    g.fillStyle = 'rgba(255,255,255,.10)'; for (let y = 4; y < h; y += 12) g.fillRect(4, y, w - 8, 2);
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(80,70,60,${.03 + Math.random() * .06})`; g.fillRect(Math.random() * w, Math.random() * h, 10 + Math.random() * 40, 6 + Math.random() * 14); }
  });
}
function screenCanvas() {
  return paint(768, 432, (g, w, h) => {
    g.fillStyle = '#f4f8fd'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#192f73'; g.fillRect(0, 0, w, 56);
    g.fillStyle = '#ffffff'; g.font = '600 24px "PingFang SC",Arial'; g.fillText('远程操作台 · TRMG-01', 22, 36);
    g.fillStyle = '#7dd3fc'; g.fillRect(w - 160, 20, 130, 8); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(w - 160, 34, 90, 6);
    // left status cards
    const cards = [[20, 76, 220, 110, '设备状态', '远控 · 就绪', '#2563eb'], [20, 200, 220, 110, '当前任务', '卸车 → 堆场', '#0ea5e9'], [20, 324, 220, 90, '大车 / 小车', '12.4m / 6.0m', '#0d9488']];
    cards.forEach(([x, y, cw, ch, t, v, c]) => {
      g.fillStyle = '#ffffff'; g.fillRect(x, y, cw, ch); g.strokeStyle = '#dbe4f0'; g.lineWidth = 2; g.strokeRect(x, y, cw, ch);
      g.fillStyle = c; g.fillRect(x, y, 5, ch);
      g.fillStyle = '#64748b'; g.font = '500 15px "PingFang SC",Arial'; g.fillText(t, x + 18, y + 28);
      g.fillStyle = '#192f73'; g.font = '700 24px "PingFang SC",Arial'; g.fillText(v, x + 18, y + 68);
    });
    // right camera grid
    const cams = [[260, 76, 240, 160, '吊具视角', '#0f2c45'], [516, 76, 232, 160, '车道视角', '#102a3a'], [260, 252, 240, 162, '小车底', '#0d2636'], [516, 252, 232, 162, '股道视角', '#112b3a']];
    cams.forEach(([x, y, cw, ch, t, col], i) => {
      g.fillStyle = col; g.fillRect(x, y, cw, ch);
      g.strokeStyle = 'rgba(96,165,250,.85)'; g.lineWidth = 2; g.strokeRect(x, y, cw, ch);
      g.strokeStyle = 'rgba(125,211,252,.5)'; g.lineWidth = 1;
      for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(x + cw * k / 3, y); g.lineTo(x + cw * k / 3, y + ch); g.stroke(); g.beginPath(); g.moveTo(x, y + ch * k / 3); g.lineTo(x + cw, y + ch * k / 3); g.stroke(); }
      g.fillStyle = '#e0f2fe'; g.font = '600 14px Menlo,monospace'; g.fillText('CAM 0' + (i + 1) + ' · ' + t, x + 12, y + 24);
      g.fillStyle = 'rgba(125,211,252,.35)'; g.fillRect(x + cw * .3, y + ch * .35, cw * .4, ch * .3);
      g.fillStyle = '#ef4444'; g.beginPath(); g.arc(x + cw - 18, y + 18, 5, 0, TAU); g.fill();
    });
  });
}
function guideCanvas() {
  return paint(512, 160, (g, w, h) => {
    g.fillStyle = '#06121c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(125,211,252,.45)'; g.lineWidth = 4; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#4ade80'; g.font = '800 74px "Arial Narrow",Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STOP  0.0 m', w / 2, h / 2 + 6);
    g.fillStyle = '#a7f3d0'; g.font = '600 22px Menlo,monospace'; g.fillText('▲  20mm  AUTO GUIDE  ▼', w / 2, h - 20);
  });
}
function vestCanvas() {
  return paint(128, 128, (g, w, h) => {
    g.fillStyle = '#d9f23a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8e22e'; g.fillRect(0, 0, w, 10);
    g.fillStyle = '#e5edf2'; g.fillRect(0, 44, w, 12); g.fillRect(0, 82, w, 12);
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, 56, w, 2); g.fillRect(0, 94, w, 2);
  });
}
function wagonNumberCanvas(num) {
  return paint(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(240,244,248,.92)'; g.font = '700 34px "Arial Narrow",Arial'; g.textBaseline = 'middle';
    g.fillText('C70  ' + num, 8, 34);
  });
}

/* =========================================================
   MAIN
   ========================================================= */
export function createExperience(canvas, hooks = {}) {
  const stage = canvas.parentElement;
  const small = window.innerWidth < 900;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  scene.background = tex(skyCanvas());
  scene.fog = new THREE.Fog('#e4eef7', 95, 270);

  const camera = new THREE.PerspectiveCamera(38, 1, .1, 600);
  camera.position.set(52, 34, 76);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = .07;
  controls.target.set(0, 9, 5);
  controls.minDistance = 7; controls.maxDistance = 135;
  controls.maxPolarAngle = Math.PI * .492; controls.minPolarAngle = .12;
  controls.enablePan = false;
  controls.autoRotateSpeed = .5;
  controls.update();

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .55;

  // daylight rig
  const hemi = new THREE.HemisphereLight('#eaf4ff', '#8d99a6', 1.0); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff3df', 2.5);
  sun.position.set(44, 68, 36); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.near = 5; sun.shadow.camera.far = 210;
  const sc = 68; sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc; sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
  sun.shadow.bias = -0.00035; sun.shadow.normalBias = .035;
  scene.add(sun);
  const fill = new THREE.DirectionalLight('#c4dcff', .55); fill.position.set(-50, 30, -38); scene.add(fill);
  const rim = new THREE.DirectionalLight('#ffe6c8', .28); rim.position.set(-16, 14, 70); scene.add(rim);

  /* ---------- material system & bank ---------- */
  const bank = {};
  const craneParts = new Set(['gantry', 'bogies', 'trolley', 'spreader', 'cabin', 'control', 'gtps', 'cps', 'flps', 'ocr', 'cctv', 'network', 'container']);
  function reg(part, m, extra = {}) {
    if (!part) return m;
    if (!bank[part]) bank[part] = [];
    const b = {
      color: m.color ? m.color.clone() : null,
      opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite,
      roughness: m.roughness, metalness: m.metalness, map: m.map || null,
      emissive: m.emissive ? m.emissive.clone() : null,
      emissiveIntensity: (m.emissive && m.emissive.getHex() !== 0) ? (m.emissiveIntensity ?? 1) : 0,
      envMapIntensity: m.envMapIntensity, isBasic: !!m.isMeshBasicMaterial
    };
    bank[part].push({ m, b, noMap: !!extra.noMap });
    return m;
  }
  function mat(part, color, o = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? .5, metalness: o.metal ?? .3 });
    if (o.map) m.map = o.map;
    if (o.bump) { m.bumpMap = o.bump; m.bumpScale = o.bumpScale ?? .03; }
    if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.emissiveIntensity ?? 1; }
    if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    if (o.side !== undefined) m.side = o.side;
    if (o.envMapIntensity !== undefined) m.envMapIntensity = o.envMapIntensity;
    if (o.flatShading) m.flatShading = true;
    return reg(part, m, o);
  }
  function basic(part, color, o = {}) {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: o.opacity !== undefined, opacity: o.opacity ?? 1, depthWrite: o.depthWrite !== undefined ? o.depthWrite : (o.opacity === undefined) });
    if (o.map) m.map = o.map;
    if (o.side !== undefined) m.side = o.side;
    return reg(part, m, o);
  }
  const _hl = new THREE.Color('#2563eb');
  function restore(m, b) {
    m.transparent = b.transparent; m.depthWrite = b.depthWrite; m.opacity = b.opacity;
    if (b.color) m.color.copy(b.color);
    if (!b.isBasic) {
      if (m.map !== b.map) { m.map = b.map; m.needsUpdate = true; }
      m.roughness = b.roughness; m.metalness = b.metalness;
      if (m.emissive && b.emissive) { m.emissive.copy(b.emissive); m.emissiveIntensity = b.emissiveIntensity; }
      if (b.envMapIntensity !== undefined) m.envMapIntensity = b.envMapIntensity;
    }
  }
  function ghost(m, b) {
    if (b.isBasic) {
      m.transparent = true; m.opacity = Math.min(b.opacity ?? 1, .32); m.depthWrite = false;
      m.color.set('#9fb6ce'); return;
    }
    m.transparent = true; m.depthWrite = false;
    m.opacity = b.transparent ? Math.min(b.opacity, .2) : .3;
    if (b.color) m.color.set(b.map ? '#c2d3e4' : '#a3b9cf');
    m.roughness = .6; m.metalness = .06;
    if (m.emissive) { m.emissive.set('#000000'); m.emissiveIntensity = 0; }
  }
  function clay(m, b, sel) {
    m.transparent = false; m.depthWrite = true; m.opacity = 1;
    if (b.map && m.map) { m.map = null; m.needsUpdate = true; }
    if (b.isBasic) { m.color.set(sel ? '#60a5fa' : '#e2e8f0'); return; }
    m.color.set(sel ? '#2563eb' : '#eef2f6');
    m.roughness = .82; m.metalness = .02;
    if (m.emissive) { m.emissive.set(sel ? '#1d4ed8' : '#000000'); m.emissiveIntensity = sel ? .18 : 0; }
  }
  function xray(m, b, sel) {
    m.transparent = true; m.depthWrite = false; m.opacity = sel ? .85 : .15;
    if (b.isBasic) { m.opacity = sel ? .9 : .2; return; }
    if (b.color) m.color.copy(sel ? b.color : new THREE.Color('#a9c7e4'));
    m.roughness = .35; m.metalness = .15;
    if (m.emissive) { m.emissive.copy(sel && b.emissive ? b.emissive : new THREE.Color(sel ? '#2563eb' : '#000000')); m.emissiveIntensity = sel ? (b.emissiveIntensity || .18) : 0; }
  }

  /* ---------- geometry helpers ---------- */
  const gcache = new Map();
  const boxGeo = (w, h, d) => { const k = `b|${w}|${h}|${d}`; if (!gcache.has(k)) gcache.set(k, new THREE.BoxGeometry(w, h, d)); return gcache.get(k); };
  const cylGeo = (rt, rb, h, seg = 14) => { const k = `c|${rt}|${rb}|${h}|${seg}`; if (!gcache.has(k)) gcache.set(k, new THREE.CylinderGeometry(rt, rb, h, seg)); return gcache.get(k); };
  const roundGeo = (w, h, d, r = .1, seg = 2) => { const k = `r|${w}|${h}|${d}|${r}|${seg}`; if (!gcache.has(k)) gcache.set(k, new RoundedBoxGeometry(w, h, d, seg, r)); return gcache.get(k); };
  const dummy = new THREE.Object3D();
  function M(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    return dummy.matrix.clone();
  }
  function addBox(parent, w, h, d, material, x, y, z, opts = {}) {
    const m = new THREE.Mesh(opts.rounded ? roundGeo(w, h, d, opts.rounded, opts.seg || 2) : boxGeo(w, h, d), material);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx; if (opts.ry) m.rotation.y = opts.ry; if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== undefined ? opts.cast : ((w > .45 && h > .45) || (w > .45 && d > .45) || (h > .45 && d > .45)); m.receiveShadow = opts.receive !== false;
    parent.add(m); return m;
  }
  function addCyl(parent, rt, rb, h, seg, material, x, y, z, opts = {}) {
    const m = new THREE.Mesh(cylGeo(rt, rb, h, seg), material);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx; if (opts.ry) m.rotation.y = opts.ry; if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== undefined ? opts.cast : ((Math.max(rt, rb) > .22 && h > .22) || (h > 1.4 && Math.max(rt, rb) > .06)); m.receiveShadow = opts.receive !== false;
    parent.add(m); return m;
  }
  const _up = V3(0, 1, 0), _v1 = V3(0, 0, 0), _v2 = V3(0, 0, 0), _v3 = V3(0, 0, 0);
  function orient(m, ax, ay, az, bx, by, bz) {
    _v1.set(ax, ay, az); _v2.set(bx, by, bz);
    const dir = _v2.clone().sub(_v1); const len = Math.max(.0001, dir.length());
    m.position.copy(_v1).add(_v2).multiplyScalar(.5);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(_up, dir.normalize());
  }
  function pipe(parent, a, b, r, material, seg = 8) {
    const m = new THREE.Mesh(cylGeo(r, r, 1, seg), material); parent.add(m);
    orient(m, a[0], a[1], a[2], b[0], b[1], b[2]);
    m.castShadow = true; m.receiveShadow = true; return m;
  }
  function inst(parent, geo, material, matrices, opts = {}) {
    if (!matrices.length) return null;
    const im = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = opts.cast !== false; im.receiveShadow = opts.receive !== false;
    parent.add(im); return im;
  }
  function tag(parent, child, px = 0, py = 0, pz = 0) { child.position.set(px, py, pz); parent.add(child); return child; }

  /* =========================================================
     WORLD
     ========================================================= */
  const world = new THREE.Group(); world.name = 'world'; scene.add(world);
  const RAIL_Z = 19, LEG_X = 4.6, RAIL_TOP = .445;
  const TRACK_Z = -26.2, LANE_Z = 26.2;
  const GIRDER_Y = 23.3, GIRDER_LEN = 68;
  const TROLLEY_Y = 25.3;

  // ground
  const groundMap = tex(concreteCanvas(), [14, 11]); groundMap.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), new THREE.MeshStandardMaterial({ map: groundMap, roughness: .94, metalness: .02 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0; ground.receiveShadow = true; world.add(ground);

  // painted markings helper (flat planes slightly above ground)
  const markMat = (color, op = 1) => new THREE.MeshStandardMaterial({ color, roughness: .85, metalness: 0, transparent: op < 1, opacity: op, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  function groundRect(w, d, x, z, color, op = 1) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), markMat(color, op));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .018, z); m.receiveShadow = true; world.add(m); return m;
  }
  function groundLine(x1, z1, x2, z2, width, color, op = 1) {
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, width), markMat(color, op));
    m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(dz, dx); m.position.set((x1 + x2) / 2, .019, (z1 + z2) / 2); m.receiveShadow = true; world.add(m); return m;
  }
  // truck lane markings
  groundLine(-66, 22.15, 66, 22.15, .16, '#e0b22a', .95);
  groundLine(-66, 30.25, 66, 30.25, .16, '#e0b22a', .95);
  [-58, -45, -32, -19, 19, 32, 45, 58].forEach(x => groundLine(x, LANE_Z, x + 4.5, LANE_Z, .13, '#f1f5f9', .55));
  // stop line + container slot outline on lane
  groundLine(-11.2, 22.5, -11.2, 29.9, .32, '#f8fafc', .85);
  groundLine(0.9 - 6.3, LANE_Z - 1.45, 0.9 + 6.3, LANE_Z - 1.45, .1, '#f8fafc', .6);
  groundLine(0.9 - 6.3, LANE_Z + 1.45, 0.9 + 6.3, LANE_Z + 1.45, .1, '#f8fafc', .6);
  groundLine(0.9 - 6.3, LANE_Z - 1.45, 0.9 - 6.3, LANE_Z + 1.45, .1, '#f8fafc', .6);
  groundLine(0.9 + 6.3, LANE_Z - 1.45, 0.9 + 6.3, LANE_Z + 1.45, .1, '#f8fafc', .6);
  // yard bay outlines
  [-38.4, -25.6, -12.8, 0, 12.8, 25.6, 38.4].forEach(x => {
    [-11, -8, 8, 11].forEach(z => {
      groundLine(x - 6.35, z - 1.5, x + 6.35, z - 1.5, .07, '#e2e8f0', .35);
      groundLine(x - 6.35, z + 1.5, x + 6.35, z + 1.5, .07, '#e2e8f0', .35);
    });
  });
  // hazard walkway edge along rails
  groundLine(-64, RAIL_Z - 1.1, 64, RAIL_Z - 1.1, .12, '#e0b22a', .8);
  groundLine(-64, RAIL_Z + 1.1, 64, RAIL_Z + 1.1, .12, '#e0b22a', .8);
  groundLine(-64, -RAIL_Z - 1.1, 64, -RAIL_Z - 1.1, .12, '#e0b22a', .8);
  groundLine(-64, -RAIL_Z + 1.1, 64, -RAIL_Z + 1.1, .12, '#e0b22a', .8);

  // crane rails
  const railSteel = new THREE.MeshStandardMaterial({ color: '#8b959d', roughness: .32, metalness: .88 });
  const concrete = new THREE.MeshStandardMaterial({ color: '#aeb8c1', roughness: .9, metalness: .02 });
  const clipMat = new THREE.MeshStandardMaterial({ color: '#525d66', roughness: .7, metalness: .55 });
  [-RAIL_Z, RAIL_Z].forEach(z => {
    addBox(world, 134, .24, 1.35, concrete, 0, .12, z, { cast: false });
    addBox(world, 134, .035, .5, railSteel, 0, .258, z, { cast: false });
    addBox(world, 134, .12, .13, railSteel, 0, .335, z, { cast: false });
    addBox(world, 134, .055, .22, railSteel, 0, .42, z, { cast: false });
    const clips = [];
    for (let x = -66; x <= 66; x += 1.3) { clips.push(M(x, .3, z - .31)); clips.push(M(x, .3, z + .31)); }
    inst(world, boxGeo(.2, .07, .14), clipMat, clips, { cast: false });
  });

  // ===== train track(s) =====
  const ballastMap = tex(ballastCanvas(), [60, 3]);
  const ballastMat = new THREE.MeshStandardMaterial({ map: ballastMap, roughness: .98, metalness: 0 });
  const sleeperMat = new THREE.MeshStandardMaterial({ color: '#b9b9b4', roughness: .92, metalness: 0 });
  const sleeperDark = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: .95, metalness: 0 });
  const trackRailMat = new THREE.MeshStandardMaterial({ color: '#7d878f', roughness: .34, metalness: .86 });
  function buildTrack(zc, half = 0) {
    addBox(world, 134, .1, 4.0, ballastMat, 0, .05, zc, { cast: false });
    [-.7175, .7175].forEach(dz => {
      addBox(world, 134, .05, .16, trackRailMat, 0, .225, zc + dz, { cast: false });
      addBox(world, 134, .1, .08, trackRailMat, 0, .28, zc + dz, { cast: false });
      addBox(world, 134, .045, .14, trackRailMat, 0, .345, zc + dz, { cast: false });
    });
    const sl = [];
    for (let x = -64; x <= 64; x += .66) sl.push(M(x, .17, zc));
    inst(world, boxGeo(.24, .14, 2.5), sleeperMat, sl, { cast: false });
    const fast = [];
    for (let x = -64; x <= 64; x += .66) { fast.push(M(x, .225, zc - .7175 - .16)); fast.push(M(x, .225, zc - .7175 + .16)); fast.push(M(x, .225, zc + .7175 - .16)); fast.push(M(x, .225, zc + .7175 + .16)); }
    inst(world, boxGeo(.14, .05, .1), clipMat, fast, { cast: false });
  }
  buildTrack(TRACK_Z);
  // second (static) track further back
  buildTrack(-32.6);
  // ballast shoulder edges

  // =========================================================
  // CONTAINER GEOMETRY / TEXTURES
  // =========================================================
  function corrugatedGeo(len, h = 2.59, w = 2.44) {
    const geo = new THREE.BoxGeometry(len, h, w, Math.max(20, Math.round(len * 4)), 2, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const az = Math.abs(z), ax = Math.abs(x);
      if (az > w / 2 - .002) {
        if (Math.abs(y) < h / 2 - .12 && ax < len / 2 - .18) {
          const p = Math.tanh(Math.sin((x + len / 2) / .30 * Math.PI) * 2.2);
          pos.setZ(i, z + p * .035 * Math.sign(z));
        }
      } else if (ax > len / 2 - .002) {
        if (Math.abs(z) < w / 2 - .13 && Math.abs(y) < h / 2 - .14) {
          const p = Math.tanh(Math.sin((z + w / 2) / .21 * Math.PI) * 2.2);
          pos.setX(i, x + p * .028 * Math.sign(x));
        }
      }
    }
    geo.computeVertexNormals();
    return geo;
  }
  const geo40 = corrugatedGeo(12.19);
  const geo20 = corrugatedGeo(6.06);
  const paintCanvas = containerPaintCanvas();
  const paintMap = tex(paintCanvas); const paintBump = rawTex(paintCanvas);
  const instContainerMat = new THREE.MeshStandardMaterial({ map: paintMap, bumpMap: paintBump, bumpScale: .018, roughness: .68, metalness: .18 });

  // detailed container materials (side/end/top)
  function detailedContainerMats(base, code, iso) {
    const sideT = tex(containerSideCanvas(base, code, iso));
    const endT = tex(containerEndCanvas(base, code));
    const topT = tex(containerTopCanvas(base));
    const side = new THREE.MeshStandardMaterial({ map: sideT, roughness: .62, metalness: .2 });
    const end = new THREE.MeshStandardMaterial({ map: endT, roughness: .58, metalness: .25 });
    const top = new THREE.MeshStandardMaterial({ map: topT, roughness: .7, metalness: .18 });
    const plain = new THREE.MeshStandardMaterial({ color: base, roughness: .72, metalness: .16 });
    // box faces order: +x, -x, +y, -y, +z, -z
    return [end, plain, top, plain, side, side];
  }

  /* ---------- yard stacks ---------- */
  const palette = ['#b6483a', '#2f5f8f', '#32705f', '#c59a35', '#4b5663', '#8a5040', '#2c6d75', '#a04c3b', '#3f6b4a', '#6c5a86', '#b28a3a', '#556b7d', '#9a4034', '#2e5d7e', '#7a6a4f'];
  const rows = [-11, -8, 8, 11];
  const bays = [-38.4, -25.6, -12.8, 0, 12.8, 25.6, 38.4];
  const BASE_Y = .06, CH = 2.59, GAP = .008;
  const stackTopAt = {}; // cache top height by bay index,row
  function buildYard() {
    const mats40 = [], cols40 = [], mats20 = [], cols20 = [];
    const col = new THREE.Color();
    let seq = 0;
    const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
    rows.forEach((z, ri) => {
      bays.forEach((x, bi) => {
        const special = (x === 0 && (z === 8 || z === -8));
        let h = 1 + Math.floor(hash(ri + 1, bi + 3) * 3); // 1..3
        if (h < 2 && hash(ri + 5, bi) > .5) h = 2;
        if (special) h = 2;
        if (x === 0 && !special) h = Math.min(h, 2);
        // leave a few empty gaps
        if (!special && hash(ri * 7 + 2, bi * 3 + 1) > .93) h = 0;
        // limit 20ft mixed stacks
        const is20 = !special && ((ri + bi) % 4 === 0) && h <= 2;
        if (is20) {
          for (let lv = 0; lv < h; lv++) {
            [-3.1, 3.1].forEach((ox, k) => {
              const c = palette[(seq * 7 + k * 3) % palette.length]; seq++;
              mats20.push(new THREE.Matrix4().compose(V3(x + ox, BASE_Y + 1.295 + lv * CH, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (hash(lv * 3 + 1, bi + k + 7) - .5) * .03, 0)), V3(1, 1, 1)));
              cols20.push(c);
            });
          }
        } else {
          for (let lv = 0; lv < h; lv++) {
            const c = palette[(seq * 5 + ri * 3 + bi + lv * 4) % palette.length]; seq++;
            mats40.push(new THREE.Matrix4().compose(V3(x, BASE_Y + 1.295 + lv * CH, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (hash(lv + bi + 3, ri + 9) - .5) * .02, 0)), V3(1, 1, 1)));
            cols40.push(c);
          }
        }
      });
    });
    function buildInst(mats, cols, geo) {
      const im = new THREE.InstancedMesh(geo, instContainerMat, mats.length);
      mats.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, col.set(cols[i])); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true; world.add(im);
    }
    buildInst(mats40, cols40, geo40);
    buildInst(mats20, cols20, geo20);

    // far background stacks for horizon depth
    const far = [], farC = [];
    [[-64, 42], [-67, 42], [-64, -42], [-67, -42], [64, 42], [67, 42], [64, -42], [67, -42]].forEach(([x, z], r) => {
      for (let k = 0; k < 4; k++) {
        const bx = x + k * 6.4 * Math.sign(x || 1) * 0 + k * 0;
        const zz = z + (k % 2) * 3.0;
        const hh = 1 + Math.floor(hash(r + 1, k + 2) * 3);
        for (let lv = 0; lv < hh; lv++) {
          far.push(new THREE.Matrix4().compose(V3(x + (k - 1.5) * 13.0, BASE_Y + 1.295 + lv * CH, zz), new THREE.Quaternion(), V3(1, 1, 1)));
          farC.push(palette[(r * 3 + k + lv * 2) % palette.length]);
        }
      }
    });
    buildInst(far, farC, geo40);
  }
  buildYard();

  /* ---------- light masts ---------- */
  {
    const pole = new THREE.MeshStandardMaterial({ color: '#7c8791', roughness: .5, metalness: .6 });
    const lamp = new THREE.MeshBasicMaterial({ color: '#fff6dc', toneMapped: false });
    [[-50, 40], [50, 40], [-50, -40], [50, -40]].forEach(([x, z]) => {
      addCyl(world, .13, .24, 24, 12, pole, x, 12, z, { cast: false });
      addBox(world, 4.2, .22, .5, pole, x, 24, z, { cast: false });
      for (let k = -1.5; k <= 1.5; k += 1) addBox(world, .7, .12, .42, lamp, x + k, 23.85, z, { cast: false });
    });
  }

  /* =========================================================
     ACTIVE CONTAINER
     ========================================================= */
  const activeContainer = new THREE.Group(); activeContainer.name = 'activeContainer'; scene.add(activeContainer);
  const acGeo = corrugatedGeo(12.19);
  const acMats = detailedContainerMats('#b6483a', 'QYDU 488201 2', '42G1 · 30,480 KG');
  acMats.forEach(m => reg('container', m));
  const acMesh = new THREE.Mesh(acGeo, acMats); acMesh.castShadow = true; acMesh.receiveShadow = true; activeContainer.add(acMesh);
  // corner castings + door hardware
  const acCastMat = mat('container', '#3a4249', { rough: .6, metal: .55 });
  [[-6.095, -1.22], [6.095, -1.22], [-6.095, 1.22], [6.095, 1.22]].forEach(([x, z]) => {
    [-1.2, 1.2].forEach(y => addBox(activeContainer, .34, .3, .3, acCastMat, x, y, z));
  });
  // door lock rods on +X end
  const acRodMat = mat('container', '#c4ccd2', { rough: .35, metal: .8 });
  [-.72, -.42, .42, .72].forEach(z => addCyl(activeContainer, .025, .025, 2.35, 8, acRodMat, 6.13, 0, z, { cast: false }));

  // static detailed containers for wagons
  function makeDetailedContainer(base, code, iso) {
    const g = new THREE.Group();
    const ms = detailedContainerMats(base, code, iso);
    const mesh = new THREE.Mesh(corrugatedGeo(12.19), ms); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh);
    const cm = mat('flps', '#3a4249', { rough: .6, metal: .55 });
    [[-6.095, -1.22], [6.095, -1.22], [-6.095, 1.22], [6.095, 1.22]].forEach(([x, z]) => {
      [-1.2, 1.2].forEach(y => { const b = new THREE.Mesh(boxGeo(.34, .3, .3), cm); b.position.set(x, y, z); g.add(b); });
    });
    return g;
  }

  /* =========================================================
     CRANE
     ========================================================= */
  const crane = new THREE.Group(); crane.name = 'crane'; scene.add(crane);
  const H_grating = tex(gratingCanvas(), [1, 1]);
  const M_ = {
    steel: mat('gantry', '#e9eef2', { rough: .4, metal: .32 }),
    steelDk: mat('gantry', '#7d8b96', { rough: .48, metal: .5 }),
    blue: mat('gantry', '#1f56b8', { rough: .38, metal: .32 }),
    blueDk: mat('gantry', '#1a4698', { rough: .42, metal: .32 }),
    dark: mat('gantry', '#2a343d', { rough: .62, metal: .38 }),
    yellow: mat('gantry', '#f0b429', { rough: .48, metal: .18 }),
    hazard: mat('gantry', '#ffffff', { rough: .55, metal: .15, map: tex(hazardCanvas(), [2, 1]) }),
    grate: mat('gantry', '#ffffff', { rough: .65, metal: .5, map: H_grating }),
    galv: mat('gantry', '#a3afb9', { rough: .34, metal: .82 }),
    cable: mat('gantry', '#1b2026', { rough: .75, metal: .1 }),
    rubber: mat('gantry', '#171c20', { rough: .92, metal: .02 }),
    glass: mat('gantry', '#8fb8d8', { rough: .06, metal: .2, opacity: .42, envMapIntensity: 1.6 }),
    lensWarm: basic('gantry', '#fff2cf'), lensBlue: basic('gantry', '#7dd3fc'), lensRed: basic('gantry', '#ff5a4a'),
    bogie: mat('bogies', '#4f5c67', { rough: .55, metal: .5 }),
    bogieDk: mat('bogies', '#232c34', { rough: .62, metal: .42 }),
    wheel: mat('bogies', '#2c353d', { rough: .42, metal: .75 }),
    enc: mat('bogies', '#c9d2d9', { rough: .3, metal: .75 }),
    trolley: mat('trolley', '#dfe6ec', { rough: .42, metal: .35 }),
    trolleyDk: mat('trolley', '#3c4852', { rough: .52, metal: .45 }),
    trolleyBlue: mat('trolley', '#1f56b8', { rough: .4, metal: .32 }),
    yellowT: mat('trolley', '#f0b429', { rough: .48, metal: .2 }),
    rope: mat('trolley', '#7c858c', { rough: .45, metal: .72 }),
    drum: mat('trolley', '#59636c', { rough: .4, metal: .65 }),
    spreader: mat('spreader', '#f2b01e', { rough: .45, metal: .25 }),
    spreaderDk: mat('spreader', '#2b343c', { rough: .55, metal: .4 }),
    spreaderRed: mat('spreader', '#d9492c', { rough: .48, metal: .25 }),
    cabinW: mat('cabin', '#eef1f4', { rough: .38, metal: .3 }),
    cabinBlue: mat('cabin', '#1f56b8', { rough: .4, metal: .3 }),
    cabinDk: mat('cabin', '#2c3741', { rough: .55, metal: .4 }),
    cabinGlass: mat('cabin', '#7fb0d4', { rough: .05, metal: .25, opacity: .5, envMapIntensity: 1.8 })
  };

  // ---- bogies / end trucks ----
  const bogieHubMat = M_.bogie;
  function buildBogie(sx, sz) {
    const g = new THREE.Group();
    const x = sx * LEG_X, z = sz * RAIL_Z;
    g.name = 'bogie'; g.position.set(x, 0, z); crane.add(g);
    const wy = RAIL_TOP + .45;
    addBox(g, 2.9, .5, .95, M_.bogie, 0, 1.42, 0, { rounded: .04 });
    addBox(g, 3.3, .16, 1.12, M_.bogieDk, 0, 1.74, 0);
    [-.95, .95].forEach(ox => {
      // wheel + axle box
      addCyl(g, .45, .45, .2, 24, M_.wheel, ox, wy, 0, { rx: Math.PI / 2 });
      addCyl(g, .2, .2, .24, 16, M_.bogie, ox, wy, 0, { rx: Math.PI / 2 });
      addBox(g, .5, .5, 1.12, M_.bogie, ox, wy, 0);
      addCyl(g, .13, .13, .3, 12, M_.enc, ox, wy, .5 * 1, { rx: Math.PI / 2 });
    });
    // travel drive: motor + gearbox + brake on +x side
    addBox(g, .5, .5, .42, M_.bogieDk, 1.15, 1.42, .76);
    addCyl(g, .18, .18, .55, 14, M_.bogieDk, 1.15, 1.42, 1.1, { rx: Math.PI / 2 });
    addCyl(g, .16, .16, .2, 14, M_.yellow, .75, 1.42, .86, { rx: Math.PI / 2 });
    // rail sweeps / buffers
    [-1, 1].forEach(e => {
      addBox(g, .7, .28, .12, M_.yellow, e * 1.45, .78, 0, { rz: e * .28 });
      addCyl(g, .1, .1, .18, 12, M_.rubber, e * 1.68, 1.42, 0, { rz: Math.PI / 2 });
    });
    // anti-wind anchor
    addBox(g, .34, .28, .8, M_.yellow, -1.35, 1.1, 0, {});
    // FLAG reader box on outer side of leg base (part of module 3)
    const flagReader = new THREE.Group(); flagReader.position.set(0, 2.35, -sz * .58); g.add(flagReader);
    addBox(flagReader, .3, .26, .22, mat('bogies', '#1f2933', { rough: .5, metal: .4 }), 0, 0, 0);
    const fl = new THREE.Mesh(new THREE.CircleGeometry(.06, 10), M_.lensBlue); fl.position.set(0, 0, -sz * .12); if (sz > 0) fl.rotation.y = Math.PI; flagReader.add(fl);
    return g;
  }
  const bogies = [];
  [-1, 1].forEach(sx => [-1, 1].forEach(sz => bogies.push(buildBogie(sx, sz))));

  // ---- legs, ladders, horizontal beams, bracing ----
  const LEG_BASE = 1.85, LEG_TOP = 21.2, LEG_H = LEG_TOP - LEG_BASE;
  const rung = [], flange = [], hoopM = [], railPostM = [], railBrkM = [];
  [-1, 1].forEach(sx => {
    [-1, 1].forEach(sz => {
      const x = sx * LEG_X, z = sz * RAIL_Z;
      // main box column
      addBox(crane, 1.0, LEG_H, 1.0, M_.steel, x, (LEG_BASE + LEG_TOP) / 2, z);
      // bolted flange bands
      for (let y = 4.2; y < 20.5; y += 3.1) flange.push(M(x, y, z, 0, 0, 0, 1.16, .1, 1.16));
      // base plate + anchor bolts + hazard band
      addBox(crane, 1.5, .12, 1.5, M_.steelDk, x, LEG_BASE - .02, z);
      addBox(crane, 1.04, 1.0, 1.04, M_.hazard, x, 2.6, z);
      addCyl(crane, .05, .05, .25, 8, M_.galv, x, 2.1, z).visible = false;
      // blue identification band near top
      addBox(crane, 1.05, .5, 1.05, M_.blue, x, 18.4, z);
      // top cap
      addBox(crane, 1.3, .14, 1.3, M_.steelDk, x, LEG_TOP + .04, z);
      // ladder with safety cage on outer face
      if ((sx === -1 && sz === 1) || (sx === 1 && sz === -1)) {
        const lx = x - sx * .64, lz = z;
        addCyl(crane, .035, .035, LEG_H - 1.2, 8, M_.steelDk, lx, (LEG_BASE + LEG_TOP) / 2, lz - .24);
        addCyl(crane, .035, .035, LEG_H - 1.2, 8, M_.steelDk, lx, (LEG_BASE + LEG_TOP) / 2, lz + .24);
        for (let y = 2.6; y < LEG_TOP - .3; y += .36) rung.push(M(lx, y, lz, 0, 0, 0, 1, 1, 1));
        for (let y = 5.2; y < LEG_TOP - .5; y += 1.0) hoopM.push(M(x - sx * .88, y, z, 0, Math.PI / 2, 0));
        // rest platform at mid height
        addBox(crane, .9, .05, 1.5, M_.grate, x - sx * 1.02, 11.0, z, { cast: false });
        addBox(crane, .04, .04, 1.5, M_.yellow, x - sx * 1.46, 11.55, z, { cast: false });
        [-.7, .7].forEach(oz => addCyl(crane, .025, .025, .55, 6, M_.yellow, x - sx * 1.46, 11.28, z + oz, { cast: false }));
      }
      // leg top access platform (outside)
      addBox(crane, 1.5, .06, 1.8, M_.grate, x + sx * 1.15, 20.95, z, { cast: false });
      const railX = x + sx * 1.85;
      addBox(crane, .04, .04, 1.8, M_.yellow, railX, 21.95, z, { cast: false });
      addBox(crane, .04, .04, 1.8, M_.yellow, railX, 21.45, z, { cast: false });
      [-.85, 0, .85].forEach(oz => addBox(crane, .04, 1.0, .04, M_.yellow, railX, 21.45, z + oz, { cast: false }));
      addBox(crane, 1.5, .04, .04, M_.yellow, x + sx * 1.15, 21.95, z - .88, { cast: false });
      addBox(crane, 1.5, .04, .04, M_.yellow, x + sx * 1.15, 21.95, z + .88, { cast: false });
    });
    // lower sill beam (地梁) along X at each rail
    addBox(crane, 10.2, .8, .95, M_.steel, 0, 1.78, sx * RAIL_Z);
    addBox(crane, 10.2, .1, 1.15, M_.steelDk, 0, 1.36, sx * RAIL_Z);
    addBox(crane, 10.2, .08, 1.1, M_.steelDk, 0, 2.2, sx * RAIL_Z);
    addBox(crane, .8, .84, .98, M_.hazard, -4.55, 1.78, sx * RAIL_Z);
    addBox(crane, .8, .84, .98, M_.hazard, 4.55, 1.78, sx * RAIL_Z);
    // top portal beam along X
    addBox(crane, 10.3, 1.15, 1.05, M_.steel, 0, 21.78, sx * RAIL_Z);
    addBox(crane, 10.3, .1, 1.25, M_.steelDk, 0, 22.38, sx * RAIL_Z);
    addBox(crane, 10.3, .1, 1.2, M_.steelDk, 0, 21.18, sx * RAIL_Z);
    addBox(crane, 10.3, .3, 1.07, M_.blue, 0, 21.78, sx * RAIL_Z);
    // gussets at portal corners
    [-1, 1].forEach(e => {
      addBox(crane, 1.3, .9, .12, M_.steelDk, e * (LEG_X - .45), 21.0, sx * RAIL_Z + Math.sign(sx) * .55, { rz: e * -.78 });
    });
    // truss bracing in X-Y plane
    const z = sx * RAIL_Z;
    pipe(crane, [-LEG_X, 2.7, z], [LEG_X, 11.0, z], .115, M_.steelDk, 10);
    pipe(crane, [LEG_X, 2.7, z], [-LEG_X, 11.0, z], .115, M_.steelDk, 10);
    pipe(crane, [-LEG_X, 11.0, z], [LEG_X, 19.0, z], .1, M_.steelDk, 10);
    pipe(crane, [LEG_X, 11.0, z], [-LEG_X, 19.0, z], .1, M_.steelDk, 10);
    addBox(crane, 10.2, .34, .55, M_.steelDk, 0, 11.0, z);
    // gusset plates where braces meet
    [-1, 1].forEach(e => {
      addCyl(crane, .05, .05, .16, 8, M_.steel, e * (LEG_X - .35), 2.95, z, { rz: Math.PI / 2 });
    });
  });
  inst(crane, boxGeo(.08, .05, .56), M_.steelDk, rung, { cast: false });
  inst(crane, new THREE.TorusGeometry(.4, .022, 5, 12, Math.PI), M_.steelDk, hoopM, { cast: false });
  inst(crane, boxGeo(1, 1, 1), M_.steelDk, flange.map(m => { dummy.position.setFromMatrixPosition(m); dummy.rotation.set(0, 0, 0); dummy.scale.set(1.17, .1, 1.17); dummy.updateMatrix(); return dummy.matrix.clone(); }), { cast: false });

  // ---- main girders along Z ----
  const girderStiff = [];
  [-1, 1].forEach(sx => {
    const gx = sx * LEG_X;
    addBox(crane, 1.25, 1.8, GIRDER_LEN, M_.steel, gx, GIRDER_Y, 0);
    addBox(crane, 1.55, .1, GIRDER_LEN, M_.steelDk, gx, GIRDER_Y + .94, 0);
    addBox(crane, 1.55, .1, GIRDER_LEN, M_.steelDk, gx, GIRDER_Y - .94, 0);
    // blue paint band on outer web
    addBox(crane, .03, .42, GIRDER_LEN - 2, M_.blue, gx + sx * .64, GIRDER_Y + .38, 0, { cast: false });
    // hazard ends
    [-1, 1].forEach(sz => {
      addBox(crane, 1.29, .55, 1.1, M_.hazard, gx, GIRDER_Y - .55, sz * (GIRDER_LEN / 2 - .6));
      addBox(crane, .9, .45, .3, M_.steelDk, gx, GIRDER_Y - .85, sz * (GIRDER_LEN / 2 + .1));
      // warning beacon at cantilever tip
      addBox(crane, .16, .16, .16, M_.dark, gx, GIRDER_Y + 1.15, sz * (GIRDER_LEN / 2 - .35));
      const lb = new THREE.Mesh(new THREE.SphereGeometry(.09, 10, 8), M_.lensRed); lb.position.set(gx, GIRDER_Y + 1.3, sz * (GIRDER_LEN / 2 - .35)); crane.add(lb);
    });
    // web stiffeners both sides
    for (let z = -GIRDER_LEN / 2 + 1.4; z <= GIRDER_LEN / 2 - 1.4; z += 2.35) {
      girderStiff.push(M(gx + sx * .63, GIRDER_Y, z, 0, 0, 0, .06, 1.66, .08));
      girderStiff.push(M(gx - sx * .63, GIRDER_Y, z, 0, 0, 0, .06, 1.66, .08));
    }
    // flange splice plates every 8m
    for (let z = -32; z <= 32; z += 8) {
      if (Math.abs(z) < 1) continue;
      addBox(crane, 1.6, .07, .55, M_.steelDk, gx, GIRDER_Y + 1.01, z, { cast: false });
      addBox(crane, .05, 1.5, .5, M_.steelDk, gx + sx * .64, GIRDER_Y, z, { cast: false });
    }
    // walkway along outer side
    const wx = gx + sx * 1.12;
    addBox(crane, .9, .05, GIRDER_LEN - 2.4, M_.grate, wx, GIRDER_Y - .82, 0, { cast: false });
    addBox(crane, .05, .12, GIRDER_LEN - 2.4, M_.steelDk, wx + sx * .43, GIRDER_Y - .74, 0, { cast: false });
    // handrails
    const railX = wx + sx * .42;
    addBox(crane, .045, .045, GIRDER_LEN - 2.4, M_.yellow, railX, GIRDER_Y + .18, 0, { cast: false });
    addBox(crane, .04, .04, GIRDER_LEN - 2.4, M_.yellow, railX, GIRDER_Y - .34, 0, { cast: false });
    for (let z = -GIRDER_LEN / 2 + 1.6; z <= GIRDER_LEN / 2 - 1.6; z += 2.35) {
      railPostM.push(M(railX, GIRDER_Y - .33, z));
      railBrkM.push(M(gx + sx * .8, GIRDER_Y - .9, z));
    }
    // lamps under walkway
    for (let z = -30; z <= 30; z += 10) {
      addBox(crane, .18, .12, .5, M_.dark, gx + sx * .74, GIRDER_Y - .98, z, { cast: false });
      addBox(crane, .12, .03, .4, M_.lensWarm, gx + sx * .74, GIRDER_Y - 1.05, z, { cast: false });
    }
    // trolley rails on girder top
    [-.42, .42].forEach(off => addBox(crane, .13, .13, GIRDER_LEN - 1.5, M_.galv, gx + off, GIRDER_Y + 1.055, 0, { cast: false }));
    // end stops for trolley on rails
    [-1, 1].forEach(sz => addBox(crane, 1.1, .35, .25, M_.yellow, gx, GIRDER_Y + 1.22, sz * (GIRDER_LEN / 2 - 1.4)));
  });
  inst(crane, boxGeo(1, 1, 1), M_.steelDk, girderStiff, { cast: false });
  inst(crane, boxGeo(.05, 1.02, .05), M_.yellow, railPostM, { cast: false });
  inst(crane, boxGeo(.5, .05, .08), M_.steelDk, railBrkM, { cast: false });

  // ---- cable tray + conduits along right girder (part network) ----
  const mNet = {
    tray: mat('network', '#9aa7b2', { rough: .4, metal: .75 }),
    cpe: mat('network', '#f3f5f7', { rough: .35, metal: .25 }),
    cab: mat('network', '#56636e', { rough: .5, metal: .45 }),
    cabDk: mat('network', '#2b343c', { rough: .55, metal: .4 }),
    led: basic('network', '#22c55e'), ledB: basic('network', '#38bdf8')
  };
  {
    const tx = LEG_X + 1.18, ty = GIRDER_Y + 1.22;
    addBox(crane, .34, .06, 38, mNet.tray, tx, ty, 1.0, { cast: false });
    addBox(crane, .04, .16, 38, mNet.tray, tx + .17, ty + .08, 1.0, { cast: false });
    addBox(crane, .04, .16, 38, mNet.tray, tx - .17, ty + .08, 1.0, { cast: false });
    addCyl(crane, .045, .045, 38, 8, M_.cable, tx - .06, ty + .06, 1.0, { rx: Math.PI / 2, cast: false });
    addCyl(crane, .035, .035, 38, 8, M_.cable, tx + .05, ty + .06, 1.0, { rx: Math.PI / 2, cast: false });
    addCyl(crane, .025, .025, 38, 8, M_.blue, tx + .11, ty + .02, 1.0, { rx: Math.PI / 2, cast: false });
  }

  // ---- GTPS sensor pods on legs (part gtps) ----
  const mGtps = mat('gtps', '#24303a', { rough: .45, metal: .4 });
  [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
    const x = sx * (LEG_X + .58), z = sz * RAIL_Z, y = 3.75;
    addBox(crane, .28, .34, .46, mGtps, x, y, z);
    addCyl(crane, .11, .11, .24, 14, mGtps, x, y + .32, z);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(.085, 12), basic('gtps', '#3b82f6')); lens.position.set(x + sx * .145, y, z); lens.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2; crane.add(lens);
    addBox(crane, .1, .5, .1, M_.steelDk, x - sx * .2, y + .42, z, { cast: false });
  }));

  // ---- FLPS cross beam with dome cameras on train side (part flps) ----
  const flpsMats = { beam: mat('flps', '#6c7984', { rough: .5, metal: .55 }), pod: mat('flps', '#20282f', { rough: .4, metal: .4 }), glass: basic('flps', '#93c5fd') };
  {
    const bz = -RAIL_Z + .58, by = 5.0;
    addBox(crane, 10.1, .26, .3, flpsMats.beam, 0, by, bz);
    [-3.0, -1.0, 1.0, 3.0].forEach(cx => {
      addBox(crane, .12, .22, .12, flpsMats.beam, cx, by - .22, bz);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(.16, 14, 10), flpsMats.pod); dome.position.set(cx, by - .38, bz - .08); dome.castShadow = true; crane.add(dome);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(.05, 10), flpsMats.glass); lens.position.set(cx, by - .42, bz - .22); lens.rotation.y = Math.PI; lens.rotation.x = .5; crane.add(lens);
    });
    // RFID antenna + reader on leg facing train
    addBox(crane, .1, .42, .3, flpsMats.pod, -LEG_X, 2.45, -RAIL_Z - .62);
    addBox(crane, .32, .26, .12, mat('flps', '#334155', { rough: .5, metal: .4 }), -LEG_X + .5, 2.0, -RAIL_Z + .58);
  }

  // ---- CPS guide boards + laser scanners on legs (part cps) ----
  const mCpsMat = { frame: mat('cps', '#232d36', { rough: .5, metal: .4 }), screen: basic('cps', '#ffffff', { map: tex(guideCanvas()) }), lens: basic('cps', '#38bdf8') };
  [-1, 1].forEach(sx => {
    const bx = sx * LEG_X, bz = RAIL_Z + .57;
    addBox(crane, 2.5, .92, .14, mCpsMat.frame, bx, 5.15, bz + .03);
    addBox(crane, .1, .6, .1, M_.steelDk, bx, 4.6, bz - .1, { cast: false });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.3, .72), mCpsMat.screen); scr.position.set(bx, 5.15, bz + .105); crane.add(scr);
    // lane laser scanner
    addBox(crane, .26, .3, .26, mCpsMat.frame, bx, 1.35, bz - .05);
    const l = new THREE.Mesh(new THREE.CircleGeometry(.07, 12), mCpsMat.lens); l.position.set(bx, 1.35, bz + .09); crane.add(l);
    // anti-lift / header sensor pods
    addBox(crane, .2, .2, .24, mCpsMat.frame, bx, 1.75, bz + .02);
    addBox(crane, .2, .2, .24, mCpsMat.frame, bx, 6.8, bz + .02);
  });

  // ---- E-room (electrical room) on outboard platform of right girder ----
  const eRoom = new THREE.Group(); eRoom.name = 'eRoom'; eRoom.position.set(LEG_X + 2.7, 23.2, 22.0); crane.add(eRoom);
  {
    // platform & brackets
    addBox(eRoom, 3.1, .12, 5.8, M_.steelDk, 0, -.06, 0);
    addBox(eRoom, 3.1, .05, 5.8, M_.grate, 0, .025, 0, { cast: false });
    [20.0, 22.0, 24.0].forEach(z => {
      pipe(eRoom, [-1.5, -.05, z - 22], [-1.1, -.95, z - 22], .06, M_.steelDk);
      pipe(eRoom, [-1.1, -.95, z - 22], [-1.5, -.95, z - 22], .05, M_.steelDk);
    });
    // room shell
    addBox(eRoom, 2.55, 2.9, 5.2, M_.steel, 0, 1.47, 0);
    addBox(eRoom, 2.6, .35, 5.25, M_.blue, 0, 2.5, 0, { cast: false });
    addBox(eRoom, 2.8, .1, 5.45, M_.steelDk, 0, 2.97, 0);
    // panel seams
    for (let z = -2.2; z <= 2.2; z += 1.1) { addBox(eRoom, 2.57, 2.5, .025, M_.steelDk, 0, 1.42, z, { cast: false }); }
    // doors on +z end (facing walkway)
    addBox(eRoom, 1.7, 2.25, .05, M_.steelDk, 0, 1.2, 2.61, { cast: false });
    addBox(eRoom, 1.55, 2.1, .06, M_.steel, 0, 1.2, 2.63, { cast: false });
    addBox(eRoom, .04, .3, .08, M_.galv, .55, 1.25, 2.68);
    addBox(eRoom, .04, .3, .08, M_.galv, -.1, 1.25, 2.68);
    addBox(eRoom, .5, .9, .04, M_.glass, .45, 1.7, 2.67, { cast: false });
    // louvres on outer +x face
    for (let i = 0; i < 8; i++) addBox(eRoom, .05, .08, 2.2, M_.steelDk, 1.3, .35 + i * .16, -.8, { cast: false });
    // AC unit on roof
    addBox(eRoom, 1.15, .5, 1.45, M_.steelDk, -.35, 3.27, 1.4, { rounded: .05 });
    addCyl(eRoom, .24, .24, .06, 14, M_.dark, -.35, 3.55, 1.4);
    // roof rails
    [-1.32, 1.32].forEach(x => { [-2.62, 2.62].forEach(z => addCyl(eRoom, .026, .026, .95, 6, M_.yellow, x, 3.5, z, { cast: false })); addBox(eRoom, .04, .04, 5.24, M_.yellow, x, 3.97, 0, { cast: false }); addBox(eRoom, .04, .04, 5.24, M_.yellow, x, 3.5, 0, { cast: false }); });
    [-2.62, 2.62].forEach(z => addBox(eRoom, 2.64, .04, .04, M_.yellow, 0, 3.97, z, { cast: false }));
    // step to walkway
    addBox(eRoom, .06, .05, 1.0, M_.steelDk, -1.24, 2.3, 2.2, { cast: false });
    // window on outer face showing server LEDs
    addBox(eRoom, .04, .55, .95, M_.glass, 1.285, 1.75, 1.35, { cast: false });
    // AI edge server cabinet on outer wall (part ocr) + network cabinet (part network)
    const aiBox = addBox(crane, .46, .72, .56, mat('ocr', '#2b343d', { rough: .45, metal: .45 }), eRoom.position.x + 1.5, 24.2, eRoom.position.z - 1.0);
    for (let i = 0; i < 5; i++) addBox(crane, .02, .035, .22, basic('ocr', i % 2 ? '#3b82f6' : '#22d3ee'), eRoom.position.x + 1.74, 24.45 - i * .09, eRoom.position.z - 1.12, { cast: false });
    const netBox = addBox(crane, .42, .66, .66, mNet.cab, eRoom.position.x + 1.48, 24.15, eRoom.position.z + .35);
    addBox(crane, .02, .04, .3, mNet.led, eRoom.position.x + 1.7, 24.4, eRoom.position.z + .35, { cast: false });
  }
  // 5G CPE & antennas on E-room roof (part network)
  const netMast = new THREE.Group(); netMast.position.set(7.85, 26.2, 19.95); crane.add(netMast);
  {
    addCyl(netMast, .055, .075, 2.9, 10, mNet.tray, 0, 1.45, 0);
    addBox(netMast, .34, .12, .34, mNet.cabDk, 0, .04, 0);
    // CPE outdoor unit
    addBox(netMast, .3, .46, .2, mNet.cpe, .22, 2.35, 0, { rounded: .04 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(.035, 8, 8), mNet.led); led.position.set(.22, 2.52, .1); netMast.add(led);
    // panel antennas
    addBox(netMast, .16, .78, .07, mNet.cpe, 0, 2.55, .16);
    addBox(netMast, .07, .78, .16, mNet.cpe, -.16, 2.55, 0);
    // lightning rod
    addCyl(netMast, .015, .025, 1.2, 6, mNet.tray, 0, 3.5, 0);
    // second antenna on other roof corner
  }
  const netMast2 = new THREE.Group(); netMast2.position.set(6.55, 26.2, 23.9); crane.add(netMast2);
  addCyl(netMast2, .04, .05, 1.3, 8, mNet.tray, 0, .65, 0);
  addBox(netMast2, .2, .5, .3, mNet.cpe, 0, 1.35, 0, { rounded: .03 });

  // ---- cabin ----
  const cabin = new THREE.Group(); cabin.name = 'cabin'; cabin.position.set(-LEG_X - 1.95, 19.55, 12.5); crane.add(cabin);
  {
    addBox(cabin, 2.2, 2.35, 2.9, M_.cabinW, 0, 0, 0, { rounded: .1 });
    addBox(cabin, 2.24, .5, 2.94, M_.cabinBlue, 0, -1.0, 0, { cast: false });
    addBox(cabin, 2.36, .1, 3.1, M_.cabinDk, 0, 1.24, 0);
    // windows: front (+z), outer (-x), back
    addBox(cabin, 1.82, 1.05, .05, M_.cabinGlass, 0, .42, 1.46, { cast: false });
    addBox(cabin, .05, .95, 2.2, M_.cabinGlass, -1.11, .42, -.1, { cast: false });
    addBox(cabin, 1.5, .7, .05, M_.cabinGlass, 0, .5, -1.46, { cast: false });
    // frame mullions
    [-.9, .9].forEach(x => addBox(cabin, .07, 1.1, .07, M_.cabinDk, x, .42, 1.47, { cast: false }));
    addBox(cabin, 1.9, .07, .07, M_.cabinDk, 0, .94, 1.47, { cast: false });
    addBox(cabin, .07, 1.0, .07, M_.cabinDk, -1.12, .42, -.1, { cast: false });
    // wiper + step + door seam
    addBox(cabin, .03, .75, .03, M_.cabinDk, -.45, .5, 1.5, { rz: .5, cast: false });
    addBox(cabin, 1.0, .05, .45, M_.grate, -1.35, -1.12, 1.0, { cast: false });
    addBox(cabin, .04, 1.9, .05, M_.cabinDk, 1.12, 0, -.6, { cast: false });
    // hangers to girder
    [-1.1, 1.1].forEach(z => pipe(cabin, [-.55, 1.25, z], [-.55, 2.9, z], .07, M_.steelDk));
    pipe(cabin, [-.55, 2.4, -1.1], [-.55, 2.4, 1.1], .06, M_.steelDk);
    // roof AC
    addBox(cabin, .8, .22, 1.1, M_.cabinDk, .1, 1.4, -.4, { rounded: .04 });
    // interior seat + console silhouettes
    addBox(cabin, .55, .12, .55, M_.cabinDk, .15, .1, 0, { cast: false });
    addBox(cabin, .55, .75, .14, M_.cabinDk, .15, .45, -.3, { cast: false });
    addBox(cabin, .7, .12, .3, M_.cabinDk, .15, .55, .6, { cast: false });
    // cabin CCTV camera (rear)
    addBox(cabin, .18, .16, .28, mat('cctv', '#232d35', { rough: .4, metal: .4 }), .3, 1.02, -1.55);
    const cl = new THREE.Mesh(new THREE.CircleGeometry(.055, 10), basic('cctv', '#38bdf8')); cl.position.set(.3, 1.0, -1.7); cl.rotation.y = Math.PI; cabin.add(cl);
  }

  // ---- trolley ----
  const trolley = new THREE.Group(); trolley.name = 'trolley'; trolley.position.set(0, TROLLEY_Y, 6.0); crane.add(trolley);
  {
    // frame: 2 side beams along Z over girders + cross beams along X
    [-1, 1].forEach(sx => {
      addBox(trolley, .78, .55, 4.9, M_.trolleyDk, sx * LEG_X, 0, 0);
      addBox(trolley, .92, .08, 5.0, M_.trolley, sx * LEG_X, .31, 0);
      [-1.55, 1.55].forEach(oz => {
        addCyl(trolley, .36, .36, .22, 20, M_.wheel, sx * LEG_X, -0.52, oz, { rz: Math.PI / 2 });
        addBox(trolley, .5, .34, .5, M_.trolleyDk, sx * LEG_X, -.5, oz);
      });
      // travel drive
      addBox(trolley, .46, .44, .62, M_.trolleyDk, sx * (LEG_X - .78), .18, 1.1);
      addCyl(trolley, .17, .17, .5, 14, M_.trolleyBlue, sx * (LEG_X - .78), .18, 1.55, { rx: Math.PI / 2 });
      // buffers
      [-1, 1].forEach(e => addCyl(trolley, .14, .14, .22, 12, M_.rubber, sx * LEG_X, -.05, e * 2.55, { rx: Math.PI / 2 }));
    });
    [-1.55, 1.55].forEach(oz => addBox(trolley, 9.9, .5, .62, M_.trolleyDk, 0, 0, oz));
    // machinery house
    addBox(trolley, 6.5, 2.35, 3.2, M_.trolley, 0, 1.55, -.25, { rounded: .04 });
    addBox(trolley, 6.55, .3, 3.25, M_.trolleyBlue, 0, 2.35, -.25, { cast: false });
    addBox(trolley, 6.8, .12, 3.5, M_.steelDk, 0, 2.83, -.25);
    // front louvres
    for (let i = 0; i < 6; i++) addBox(trolley, .75, .06, .05, M_.trolleyDk, -2.4 + i * .96, 1.0, 1.36, { cast: false });
    addBox(trolley, 1.0, 1.9, .05, M_.trolleyDk, 2.35, 1.55, 1.365, { cast: false });
    addBox(trolley, .04, .28, .06, M_.galv, 2.0, 1.55, 1.4);
    // roof equipment
    addCyl(trolley, .32, .32, .7, 16, M_.trolleyDk, -2.1, 3.25, .6, { rz: Math.PI / 2 });
    addBox(trolley, 1.2, .5, .9, M_.trolleyDk, 1.8, 3.15, -.8, { rounded: .06 });
    // roof railing
    [-3.2, 3.2].forEach(x => [-1.8, 1.3].forEach(z => addCyl(trolley, .025, .025, 1.0, 6, M_.yellowT, x, 3.4, z, { cast: false })));
    addBox(trolley, 6.4, .04, .04, M_.yellowT, 0, 3.9, -1.8, { cast: false });
    addBox(trolley, 6.4, .04, .04, M_.yellowT, 0, 3.9, 1.3, { cast: false });
    addBox(trolley, .04, .04, 3.1, M_.yellowT, -3.2, 3.9, -.25, { cast: false });
    addBox(trolley, .04, .04, 3.1, M_.yellowT, 3.2, 3.9, -.25, { cast: false });
    // hoist machinery under/inside frame: drums + gearbox + motor + brake
    addCyl(trolley, .5, .5, 4.4, 22, M_.drum, 0, .82, 1.0, { rz: Math.PI / 2 });
    addCyl(trolley, .54, .54, .1, 22, M_.trolleyDk, -2.25, .82, 1.0, { rz: Math.PI / 2 });
    addCyl(trolley, .54, .54, .1, 22, M_.trolleyDk, 2.25, .82, 1.0, { rz: Math.PI / 2 });
    addBox(trolley, 1.2, .85, 1.1, M_.trolleyBlue, 3.0, .85, .95, { rounded: .06 });
    addCyl(trolley, .28, .28, .8, 16, M_.trolleyDk, 3.0, .85, .3, { rx: Math.PI / 2 });
    // sheaves at frame front/back (ropes exit here)
    [-1, 1].forEach(sz => {
      [-3.5, 3.5].forEach(sx => {
        addBox(trolley, .3, .55, .3, M_.trolleyDk, sx, -.32, sz * .92);
        addCyl(trolley, .3, .3, .16, 18, M_.drum, sx, -.5, sz * .92, { rz: Math.PI / 2 });
      });
    });
    // warning beacon
    const bc = new THREE.Mesh(new THREE.SphereGeometry(.11, 12, 10), basic('trolley', '#ff8a3d')); bc.position.set(3.0, 2.98, 1.2); trolley.add(bc);
    // underside: SDS stereo cameras (2), SPS scanners (2), lights, CCTV cams
    [-.65, .65].forEach(x => {
      addBox(trolley, .24, .22, .34, mat('trolley', '#1f2830', { rough: .4, metal: .4 }), x, -.74, .15);
      const l = new THREE.Mesh(new THREE.CircleGeometry(.06, 10), basic('trolley', '#38bdf8')); l.position.set(x, -.87, .15); l.rotation.x = Math.PI / 2; trolley.add(l);
    });
    [-2.15, 2.15].forEach(x => {
      addCyl(trolley, .12, .12, .2, 14, mat('trolley', '#1f2830', { rough: .4, metal: .4 }), x, -.72, 1.0);
      const ring = new THREE.Mesh(new THREE.RingGeometry(.07, .1, 16), basic('trolley', '#22d3ee')); ring.position.set(x, -.83, 1.0); ring.rotation.x = Math.PI / 2; trolley.add(ring);
    });
    [-3.0, 3.0].forEach(x => [-1.9, 1.9].forEach(z => addBox(trolley, .2, .12, .34, M_.lensWarm, x, -.42, z, { cast: false })));
    // trolley-bottom OCR camera (part ocr) for stack-position snapshot
    addBox(trolley, .22, .2, .3, mat('ocr', '#232c33', { rough: .4, metal: .4 }), 0, -.78, 1.6);
    const ol = new THREE.Mesh(new THREE.CircleGeometry(.055, 10), basic('ocr', '#fb923c')); ol.position.set(0, -.9, 1.6); ol.rotation.x = Math.PI / 2; trolley.add(ol);
    // CCTV front/back cameras
    [-2.5, 2.5].forEach(z => {
      addBox(trolley, .26, .2, .26, mat('cctv', '#232d35', { rough: .4, metal: .4 }), 0, -.5, z);
      const l = new THREE.Mesh(new THREE.CircleGeometry(.055, 10), basic('cctv', '#38bdf8')); l.position.set(0, -.55, z + Math.sign(z) * .15); if (z < 0) l.rotation.y = Math.PI; trolley.add(l);
    });
  }

  // ---- ropes + spreader ----
  const ropeMat = M_.rope;
  const ropes = [];
  for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(cylGeo(.028, .028, 1, 7), ropeMat); r.castShadow = true; crane.add(r); ropes.push(r); }

  const spreader = new THREE.Group(); spreader.name = 'spreader'; spreader.position.set(0, 14.2, 6.0); crane.add(spreader);
  const sdsLights = [];
  {
    // head beam + sheave brackets
    addBox(spreader, 12.2, .44, 1.45, M_.spreader, 0, 0, 0, { rounded: .03 });
    addBox(spreader, 9.4, .28, 1.08, M_.spreaderDk, 0, -.24, 0);
    // sheaves on top
    [-3.9, 3.9].forEach(x => [-.62, .62].forEach(z => {
      addBox(spreader, .42, .34, .26, M_.spreaderDk, x, .3, z);
      addCyl(spreader, .2, .2, .14, 16, M_.drum, x, .36, z, { rz: Math.PI / 2 });
    }));
    // telescopic beams
    [-1, 1].forEach(sx => {
      addBox(spreader, .75, .46, 1.55, M_.spreader, sx * 5.75, -.08, 0);
      addBox(spreader, .42, .5, 1.68, M_.spreaderDk, sx * 6.08, -.1, 0);
      // hazard stripe tips
      addBox(spreader, .16, .5, 1.7, M_.spreaderRed, sx * 6.28, -.1, 0, { cast: false });
      // twistlocks + flippers
      [-.92, .92].forEach(z => {
        addBox(spreader, .26, .26, .26, M_.spreaderDk, sx * 6.05, -.48, z);
        addBox(spreader, .07, .5, .34, M_.spreaderRed, sx * 6.26, -.62, z, { rz: sx * .48 });
        addBox(spreader, .26, .07, .34, M_.spreaderRed, sx * 6.05, -.66, z, { rx: z > 0 ? .45 : -.45 });
      });
    });
    // hazard corners
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => addBox(spreader, .5, .46, .3, M_.spreaderRed, sx * 5.55, 0, sz * .66, { cast: false })));
    // hydraulic power pack + electrical box + pipes
    addBox(spreader, .85, .34, .78, M_.spreaderDk, 0, -.22, .08, { rounded: .05 });
    addCyl(spreader, .16, .16, .7, 12, M_.spreaderDk, 1.1, -.26, .3, { rz: Math.PI / 2 });
    pipe(spreader, [-5.5, .16, .65], [5.5, .16, .65], .035, M_.spreaderDk, 6);
    pipe(spreader, [-5.5, .16, -.65], [5.5, .16, -.65], .035, M_.spreaderDk, 6);
    // corner cameras (part ocr) + floodlights
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      addBox(spreader, .22, .2, .3, mat('ocr', '#232c33', { rough: .4, metal: .4 }), sx * 5.45, -.3, sz * 1.0);
      const l = new THREE.Mesh(new THREE.CircleGeometry(.05, 10), basic('ocr', '#fb923c')); l.position.set(sx * 5.45, -.42, sz * 1.0); l.rotation.x = Math.PI / 2; spreader.add(l);
      addBox(spreader, .22, .1, .22, M_.lensWarm, sx * 4.3, -.4, sz * .92, { cast: false });
    }));
    // TDS 2D lidar pucks (6) under spreader
    [-4.2, 0, 4.2].forEach(x => [-.5, .5].forEach(z => {
      addCyl(spreader, .085, .085, .14, 12, M_.spreaderDk, x, -.4, z);
      addBox(spreader, .02, .03, .02, basic('spreader', '#f59e0b'), x, -.48, z, { cast: false });
    }));
    // SDS marker lights (6): 3 each side on top edges
    [-3.2, 0, 3.2].forEach(x => [-1, 1].forEach(sz => {
      const s = new THREE.Mesh(new THREE.SphereGeometry(.085, 12, 10), new THREE.MeshBasicMaterial({ color: '#fdba30', toneMapped: false }));
      s.position.set(x, .28, sz * .76); s.visible = false; spreader.add(s); sdsLights.push(s);
    }));
    // spreader wireless AP (part network)
    addBox(spreader, .22, .14, .16, mNet.cpe, 3.2, .28, -.55, { rounded: .03 });
    addCyl(spreader, .012, .012, .38, 6, mNet.cabDk, 3.15, .5, -.55, { rz: .2 });
    addCyl(spreader, .012, .012, .38, 6, mNet.cabDk, 3.26, .5, -.55, { rz: -.2 });
    const apLed = new THREE.Mesh(new THREE.SphereGeometry(.03, 8, 8), basic('network', '#22d3ee')); apLed.position.set(3.2, .3, -.46); spreader.add(apLed);
  }

  /* =========================================================
     TRUCK (terminal tractor + skeleton trailer)
     ========================================================= */
  const truck = new THREE.Group(); truck.name = 'truck'; truck.position.set(0, 0, LANE_Z); world.add(truck);
  const TM = {
    body: mat('cps', '#eef1f4', { rough: .3, metal: .35, envMapIntensity: 1.1 }),
    blue: mat('cps', '#1f56b8', { rough: .36, metal: .32 }),
    blueDk: mat('cps', '#163f8a', { rough: .4, metal: .32 }),
    dark: mat('cps', '#2b343d', { rough: .55, metal: .38 }),
    black: mat('cps', '#15191d', { rough: .72, metal: .18 }),
    tire: mat('cps', '#15191d', { rough: .93, metal: .02 }),
    rim: mat('cps', '#8d979f', { rough: .38, metal: .8 }),
    chrome: mat('cps', '#d8e0e6', { rough: .14, metal: .95, envMapIntensity: 1.4 }),
    glass: mat('cps', '#1e3548', { rough: .04, metal: .4, envMapIntensity: 1.8 }),
    chassis: mat('cps', '#3c4650', { rough: .6, metal: .42 }),
    steel: mat('cps', '#8a96a0', { rough: .42, metal: .72 }),
    red: mat('cps', '#c2402b', { rough: .45, metal: .25 }),
    light: basic('cps', '#fff0c2'), drl: basic('cps', '#e0f2fe'), brake: basic('cps', '#ff3b30'), amber: basic('cps', '#ffb020'),
    plate: mat('cps', '#e8ecef', { rough: .5, metal: .1 })
  };
  function addWheel(parent, x, y, z, r, w, mats, opts = {}) {
    const tire = addCyl(parent, r, r, w, 24, mats.tire, x, y, z, { rx: Math.PI / 2 });
    addCyl(parent, r * .52, r * .52, w + .015, 18, mats.rim, x, y, z, { rx: Math.PI / 2, cast: false });
    addCyl(parent, r * .22, r * .22, w + .05, 12, mats.dark, x, y, z, { rx: Math.PI / 2, cast: false });
    return tire;
  }
  {
    const TRK = truck;
    // --- trailer frame ---
    [-.62, .62].forEach(z => {
      addBox(TRK, 13.0, .5, .2, TM.chassis, .75, 1.04, z);
      addBox(TRK, 13.0, .05, .3, TM.chassis, .75, 1.31, z);
      addBox(TRK, 13.0, .05, .28, TM.chassis, .75, .78, z);
    });
    const xm = [];
    for (let x = -5.1; x <= 7.1; x += 1.02) xm.push(M(x, 1.12, 0, 0, 0, 0, 1, 1, 1));
    inst(TRK, boxGeo(.1, .16, 2.3), TM.chassis, xm);
    addBox(TRK, .45, .42, 2.45, TM.chassis, -5.55, 1.12, 0);
    addBox(TRK, .4, .42, 2.5, TM.chassis, 7.3, 1.12, 0);
    // twistlock mounting blocks at 40ft and 20ft positions
    [[-5.195, 1.22], [6.995, 1.22], [-5.195, -1.22], [6.995, -1.22], [-2.2, .92], [4.0, .92], [-2.2, -.92], [4.0, -.92]].forEach(([x, z]) => {
      addBox(TRK, .3, .16, .3, TM.dark, x, 1.38, z);
      addCyl(TRK, .07, .07, .1, 10, TM.chrome, x, 1.48, z, {});
    });
    // landing gear
    [-.85, .85].forEach(z => {
      addBox(TRK, .16, .8, .16, TM.steel, -2.35, .74, z);
      addBox(TRK, .1, .5, .1, TM.chrome, -2.35, .3, z, { cast: false });
      addBox(TRK, .4, .07, .4, TM.dark, -2.35, .07, z);
      pipe(TRK, [-2.35, .68, z], [-2.05, .72, z], .03, TM.chrome);
    });
    pipe(TRK, [-2.35, .7, .85], [-2.35, .7, -1.4], .03, TM.chrome);
    // side underrun guards
    [-1.24, 1.24].forEach(z => {
      addBox(TRK, 4.6, .1, .05, TM.steel, .0, .76, z);
      [-2.1, -.3, 1.9].forEach(x => addBox(TRK, .08, .5, .08, TM.chassis, x, 1.02, z * .95));
    });
    // rear bumper + lights + mud flaps
    addBox(TRK, .14, .2, 2.5, TM.chassis, 7.44, .64, 0);
    [-.92, .92].forEach(z => {
      addBox(TRK, .05, .14, .32, TM.brake, 7.52, .64, z, { cast: false });
      addBox(TRK, .05, .1, .16, TM.amber, 7.52, .64, z * .64, { cast: false });
      addBox(TRK, .04, .56, .5, TM.black, 7.2, .62, z, { cast: false });
    });
    addBox(TRK, .03, .18, .46, TM.plate, 7.53, .62, 0, { cast: false });
    // trailer axles (3) with dual wheels, fenders, suspension
    [3.85, 5.2, 6.55].forEach(x => {
      [-1, 1].forEach(s => {
        addWheel(TRK, x, .52, s * .84, .52, .3, TM);
        addWheel(TRK, x, .52, s * 1.16, .52, .3, TM);
        addBox(TRK, 1.5, .05, .76, TM.dark, x, 1.22, s * 1.02);
        addBox(TRK, .06, .22, .72, TM.dark, x - .76, 1.13, s * 1.02, { cast: false });
        addBox(TRK, .06, .22, .72, TM.dark, x + .76, 1.13, s * 1.02, { cast: false });
        addBox(TRK, 1.25, .07, .09, TM.chassis, x, .78, s * .82);
        addCyl(TRK, .12, .12, .26, 12, TM.black, x + .3, .84, s * .78);
      });
      addCyl(TRK, .07, .07, 2.1, 10, TM.chassis, x, .52, 0, { rx: Math.PI / 2, cast: false });
    });
    // reflective side tape
    [-1.245, 1.245].forEach(z => addBox(TRK, 12.6, .06, .015, basic('cps', '#f8fafc'), .75, 1.07, z, { cast: false }));

    // --- tractor chassis ---
    [-.48, .48].forEach(z => addBox(TRK, 6.2, .26, .16, TM.chassis, -6.9, 1.0, z));
    // fifth wheel
    addCyl(TRK, .64, .64, .12, 26, TM.dark, -5.0, 1.36, 0);
    addCyl(TRK, .07, .07, .24, 10, TM.chrome, -5.0, 1.5, 0);
    addBox(TRK, .5, .08, 1.5, TM.dark, -4.3, 1.32, 0);
    // rear drive wheels (dual)
    [-5.72].forEach(x => [-1, 1].forEach(s => {
      addWheel(TRK, x, .52, s * .84, .52, .3, TM);
      addWheel(TRK, x, .52, s * 1.16, .52, .3, TM);
      addBox(TRK, 1.45, .06, .7, TM.black, x, 1.2, s * 1.02);
    }));
    [-.9, .9].forEach(z => addBox(TRK, .04, .5, .48, TM.black, -4.95, .64, z * 1.0, { cast: false }));
    // front axle + wheels + arch
    [-1.04, 1.04].forEach(z => { addWheel(TRK, -8.35, .52, z, .52, .32, TM); addBox(TRK, 1.1, .1, .5, TM.dark, -8.35, 1.12, z, { cast: false }); });
    addCyl(TRK, .08, .08, 2.0, 10, TM.chassis, -8.35, .52, 0, { rx: Math.PI / 2, cast: false });

    // --- cab ---
    const cab = new THREE.Group(); cab.position.set(0, 0, 0); TRK.add(cab);
    const cx = -8.2;
    addBox(cab, 2.72, 1.55, 2.42, TM.body, cx, 2.24, 0, { rounded: .16, seg: 3 });
    addBox(cab, 2.68, .55, 2.4, TM.body, cx, 1.36, 0, { rounded: .06 });
    addBox(cab, 2.7, .34, 2.42, TM.blue, cx, 1.38, 0, { cast: false });
    // windshield (+ surround)
    addBox(cab, .06, .86, 2.02, TM.glass, cx - 1.345, 2.5, 0, { cast: false });
    addBox(cab, .05, .08, 2.1, TM.black, cx - 1.36, 2.96, 0, { cast: false });
    addBox(cab, .05, .08, 2.1, TM.black, cx - 1.36, 2.05, 0, { cast: false });
    [-1.03, 1.03].forEach(z => addBox(cab, .05, .92, .07, TM.black, cx - 1.36, 2.5, z, { cast: false }));
    // side windows, door seam, handles
    [-1, 1].forEach(s => {
      addBox(cab, .95, .72, .05, TM.glass, cx + .35, 2.52, s * 1.215, { cast: false });
      addBox(cab, .05, .78, .05, TM.black, cx - .2, 2.52, s * 1.22, { cast: false });
      addBox(cab, .05, .78, .05, TM.black, cx + .9, 2.52, s * 1.22, { cast: false });
      addBox(cab, .05, .78, .05, TM.black, cx + .35, 2.13, s * 1.22, { cast: false });
      addBox(cab, .05, .78, .05, TM.black, cx + .35, 2.9, s * 1.22, { cast: false });
      addBox(cab, .3, .07, .06, TM.chrome, cx + .7, 2.02, s * 1.24);
      // door seam full outline
      addBox(cab, .035, 1.4, .03, TM.dark, cx - .28, 1.9, s * 1.222, { cast: false });
      addBox(cab, .035, 1.4, .03, TM.dark, cx + 1.0, 1.9, s * 1.222, { cast: false });
      // mirror arm + mirror
      pipe(cab, [cx - 1.2, 2.72, s * 1.18], [cx - 1.38, 2.72, s * 1.5], .025, TM.black);
      pipe(cab, [cx - 1.38, 2.72, s * 1.5], [cx - 1.38, 2.35, s * 1.5], .025, TM.black);
      addBox(cab, .1, .46, .22, TM.black, cx - 1.4, 2.3, s * 1.5, { rounded: .03 });
      // steps
      addBox(cab, .5, .05, .42, TM.steel, cx - .55, .66, s * 1.22, { cast: false });
      addBox(cab, .5, .05, .42, TM.steel, cx - .55, .98, s * 1.22, { cast: false });
    });
    // grille + slats
    addBox(cab, .06, .62, 1.55, TM.black, cx - 1.36, 1.78, 0, { cast: false });
    for (let i = 0; i < 5; i++) addBox(cab, .04, .045, 1.44, TM.chrome, cx - 1.4, 1.56 + i * .11, 0, { cast: false });
    // bumper + lights + plate
    addBox(cab, .26, .48, 2.52, TM.dark, cx - 1.42, .92, 0, { rounded: .05 });
    addBox(cab, .06, .22, .46, TM.light, cx - 1.56, 1.0, .8, { cast: false });
    addBox(cab, .06, .22, .46, TM.light, cx - 1.56, 1.0, -.8, { cast: false });
    addBox(cab, .06, .05, .46, TM.drl, cx - 1.56, 1.14, .8, { cast: false });
    addBox(cab, .06, .05, .46, TM.drl, cx - 1.56, 1.14, -.8, { cast: false });
    addBox(cab, .05, .1, .2, TM.amber, cx - 1.55, .86, 1.1, { cast: false });
    addBox(cab, .05, .1, .2, TM.red, cx - 1.55, .86, -1.1, { cast: false });
    addBox(cab, .035, .19, .48, TM.plate, cx - 1.56, .86, 0, { cast: false });
    // roof: AC, beacon, horns, antenna
    addBox(cab, .95, .16, 1.35, TM.body, cx + .1, 3.08, 0, { rounded: .05 });
    addCyl(cab, .07, .08, .14, 12, TM.amber, cx + .85, 3.13, .72);
    addBox(cab, .14, .08, .3, TM.chrome, cx - .2, 3.05, -.85, { cast: false });
    addCyl(cab, .012, .012, .9, 6, TM.black, cx + 1.0, 3.5, -.85, { cast: false });
    // exhaust stack + air intake + fuel tank behind cab
    addCyl(cab, .07, .07, 2.15, 12, TM.chrome, cx + 1.72, 2.1, 1.02);
    addCyl(cab, .085, .085, .7, 12, TM.dark, cx + 1.72, 2.6, 1.02, { cast: false });
    addBox(cab, .5, 1.0, .48, TM.dark, cx + 1.68, 1.85, -.98, { rounded: .05 });
    addBox(cab, .8, .45, .42, TM.steel, cx + 1.7, .82, .96, { rounded: .06 });
    addBox(cab, .8, .45, .42, TM.steel, cx + 1.7, .82, 1.35, { rounded: .06 });
  }

  /* =========================================================
     TRAIN (container flat wagons)
     ========================================================= */
  const train = new THREE.Group(); train.name = 'train'; train.position.set(0, 0, TRACK_Z); world.add(train);
  const RM = {
    wagon: mat('flps', '#4c5a66', { rough: .58, metal: .45 }),
    wagonDk: mat('flps', '#2b343c', { rough: .62, metal: .42 }),
    deck: mat('flps', '#5b6771', { rough: .7, metal: .35 }),
    wheel: mat('flps', '#262e35', { rough: .42, metal: .72 }),
    steel: mat('flps', '#8e9aa4', { rough: .4, metal: .72 }),
    spring: mat('flps', '#39434c', { rough: .5, metal: .55 }),
    yellow: mat('flps', '#e2a72b', { rough: .5, metal: .3 }),
    red: mat('flps', '#b8402d', { rough: .5, metal: .3 }),
    hose: mat('flps', '#1c2228', { rough: .8, metal: .1 })
  };
  const decalMatCache = {};
  function buildWagon(wi, withContainer) {
    const w = new THREE.Group();
    const DECK_Y = 1.29;
    // deck plate
    addBox(w, 12.8, .08, 2.6, RM.deck, 0, DECK_Y - .04, 0);
    // side sills + center sill + end sills
    [-1.25, 1.25].forEach(z => addBox(w, 12.7, .42, .16, RM.wagon, 0, .94, z));
    addBox(w, 12.6, .34, .42, RM.wagonDk, 0, .9, 0);
    [-6.2, 6.2].forEach(x => addBox(w, .22, .5, 2.6, RM.wagon, x, .95, 0));
    // cross bearers
    const cb = []; for (let x = -5.5; x <= 5.5; x += .92) cb.push(M(x, 1.0, 0, 0, 0, 0, 1, 1, 1));
    inst(w, boxGeo(.1, .26, 2.5), RM.wagonDk, cb);
    // container lock heads on deck (instanced)
    inst(w, boxGeo(.2, .16, .2), RM.yellow, [[-5.9, -1.1], [5.9, -1.1], [-5.9, 1.1], [5.9, 1.1], [-2.9, -.95], [2.9, -.95], [-2.9, .95], [2.9, .95]].map(([x, z]) => M(x, DECK_Y + .06, z)), { cast: false });
    // bogies at ±4.55 (wheels / springs / axles instanced)
    const wM = [], hM = [], spM = [], axM = [];
    [-4.55, 4.55].forEach(bx => {
      [-1, 1].forEach(s => {
        addBox(w, 2.5, .28, .16, RM.wagonDk, bx, .84, s * .98);
        addBox(w, .5, .4, .2, RM.wagonDk, bx, .84, s * .98);
        spM.push(M(bx - .35, .92, s * .96), M(bx + .35, .92, s * .96));
        [-.88, .88].forEach(dx => { wM.push(M(bx + dx, .8, s * .7175, Math.PI / 2, 0, 0)); hM.push(M(bx + dx, .8, s * .7175, Math.PI / 2, 0, 0)); });
        addBox(w, .16, .24, .3, RM.wagonDk, bx, .78, s * 1.02, { cast: false });
      });
      addBox(w, .55, .34, 1.6, RM.wagonDk, bx, .82, 0);
      axM.push(M(bx - .88, .8, 0, Math.PI / 2, 0, 0), M(bx + .88, .8, 0, Math.PI / 2, 0, 0));
      // brake beams
      addBox(w, .12, .18, 1.9, RM.wagonDk, bx, .62, 0, { cast: false });
    });
    inst(w, cylGeo(.44, .44, .15, 18), RM.wheel, wM, { cast: false });
    inst(w, cylGeo(.2, .2, .18, 12), RM.steel, hM, { cast: false });
    inst(w, cylGeo(.13, .13, .34, 10), RM.spring, spM, { cast: false });
    inst(w, cylGeo(.07, .07, 1.7, 8), RM.wheel, axM, { cast: false });
    // couplers + air hoses at both ends
    [-6.42, 6.42].forEach(e => {
      addBox(w, .5, .28, .34, RM.wagonDk, e, .84, 0);
      addBox(w, .22, .3, .42, RM.wagonDk, e + Math.sign(e) * .32, .84, 0);
      pipe(w, [e, .74, .32], [e + Math.sign(e) * .34, .58, .42], .045, RM.hose, 6);
      pipe(w, [e, .74, -.32], [e + Math.sign(e) * .34, .58, -.42], .045, RM.hose, 6);
      // end platform steps + handrail
      addBox(w, .5, .06, 1.2, RM.wagonDk, e - Math.sign(e) * .32, .98, .9);
      addBox(w, .55, .05, .28, RM.wagonDk, e, .68, 1.08, { cast: false });
      addBox(w, .05, .7, .05, RM.yellow, e - Math.sign(e) * .5, 1.32, 1.48);
      // reflector plates
      addBox(w, .05, .26, .34, RM.red, e + Math.sign(e) * .03, .84, 1.05, { cast: false });
      addBox(w, .05, .26, .34, RM.red, e + Math.sign(e) * .03, .84, -1.05, { cast: false });
    });
    // handbrake wheel
    addCyl(w, .18, .18, .05, 14, RM.yellow, 6.1, 1.5, .75, { rx: Math.PI / 2 });
    addCyl(w, .025, .025, .5, 6, RM.steel, 6.1, 1.3, .75, {});
    // wagon number decal on side sills
    if (!decalMatCache[wi]) decalMatCache[wi] = new THREE.MeshBasicMaterial({ map: tex(wagonNumberCanvas(String(1234560 + wi * 37))), transparent: true, toneMapped: false, depthWrite: false });
    [-1, 1].forEach(s => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .36), decalMatCache[wi]);
      p.position.set(-2.6, .96, s * 1.335); if (s < 0) p.rotation.y = Math.PI; w.add(p);
    });
    if (withContainer) {
      const bases = ['#2f5f8f', '#c59a35', '#8a5040', '#b6483a', '#32705f'];
      const codes = ['QYDU 301245 4', 'QYDU 776510 8', 'QYDU 209871 0', 'QYDU 554012 6', 'QYDU 118904 2'];
      const cg = makeDetailedContainer(bases[wi % 5], codes[wi % 5], wi % 2 ? '22G1 · 30,480 KG' : '42G1 · 30,480 KG');
      cg.position.set(0, DECK_Y + 1.295, 0); w.add(cg);
    }
    return w;
  }
  // main animated train: 4 wagons, target wagon index 2 (local x = +6.8)
  const WAGON_GAP = 13.6;
  const wagonLocalX = [-20.4, -6.8, 6.8, 20.4];
  wagonLocalX.forEach((wx, wi) => {
    const w = buildWagon(wi, wi !== 2);
    w.position.set(wx, 0, 0); train.add(w);
  });
  // static second train on background track (simpler: reuse builder with containers, 3 wagons)
  const bgTrain = new THREE.Group(); bgTrain.name = 'bgTrain'; bgTrain.position.set(8, 0, -32.6); world.add(bgTrain);
  [-13.6, 0, 13.6].forEach((wx, wi) => {
    const w = new THREE.Group();
    addBox(w, 12.8, .2, 2.6, RM.deck, 0, 1.19, 0);
    [-1.25, 1.25].forEach(z => addBox(w, 12.7, .42, .16, RM.wagon, 0, .94, z));
    [-4.55, 4.55].forEach(bx => { [-.88, .88].forEach(dx => [-.7175, .7175].forEach(z => addCyl(w, .44, .44, .15, 16, RM.wheel, bx + dx, .8, z, { rx: Math.PI / 2, cast: false }))); addBox(w, .6, .5, 1.8, RM.wagonDk, bx, .8, 0, { cast: false }); });
    const bases = ['#2f5f8f', '#c59a35', '#8a5040', '#32705f'];
    const cg = makeDetailedContainer(bases[(wi + 1) % 4], 'QYDU ' + (600000 + wi * 1371) + ' 0', '42G1 · 30,480 KG');
    cg.position.set(0, 2.585, 0); w.add(cg);
    w.position.set(wx, 0, 0); bgTrain.add(w);
  });

  /* =========================================================
     REMOTE CONTROL CENTER (module 1)
     ========================================================= */
  const ctrl = new THREE.Group(); ctrl.name='ctrl'; ctrl.position.set(-40, 0, 34); ctrl.rotation.y = .32; world.add(ctrl);
  const CM = {
    floor: mat('control', '#ced6dd', { rough: .7, metal: .1 }),
    wall: mat('control', '#eef2f5', { rough: .45, metal: .25 }),
    blue: mat('control', '#1f56b8', { rough: .4, metal: .3 }),
    frame: mat('control', '#3c4852', { rough: .45, metal: .5 }),
    glass: mat('control', '#8fb9dc', { rough: .05, metal: .2, opacity: .42, envMapIntensity: 1.8 }),
    desk: mat('control', '#d9dee4', { rough: .5, metal: .2 }),
    dark: mat('control', '#1f2830', { rough: .55, metal: .35 }),
    screen: basic('control', '#ffffff', { map: tex(screenCanvas()) }),
    glow: basic('control', '#60a5fa')
  };
  {
    // paved pad
    addBox(ctrl, 12.2, .08, 9.0, new THREE.MeshStandardMaterial({ color: '#b3bdc6', roughness: .9 }), 0, .04, 0, { cast: false });
    // floor + walls + roof (prefab control cabin)
    addBox(ctrl, 9.4, .25, 6.4, CM.floor, 0, .16, 0);
    // back wall + side wall + front glazing
    addBox(ctrl, 9.4, 2.9, .14, CM.wall, 0, 1.72, -3.15);
    addBox(ctrl, .14, 2.9, 6.4, CM.wall, 4.65, 1.72, 0);
    addBox(ctrl, .14, 2.9, 6.4, CM.wall, -4.65, 1.72, 0);
    // blue band
    addBox(ctrl, 9.5, .28, 6.5, CM.blue, 0, 3.02, 0, { cast: false });
    addBox(ctrl, 9.9, .14, 6.9, CM.frame, 0, 3.36, 0);
    // front glass wall (+z)
    addBox(ctrl, 9.0, 2.5, .06, CM.glass, 0, 1.75, 3.16, { cast: false });
    [-4.55, -1.5, 1.5, 4.55].forEach(x => addBox(ctrl, .1, 2.9, .14, CM.frame, x, 1.72, 3.17));
    addBox(ctrl, 9.3, .1, .14, CM.frame, 0, 3.05, 3.17);
    // door on +x end
    addBox(ctrl, .06, 2.1, 1.0, CM.frame, 4.7, 1.35, 1.9);
    addBox(ctrl, .05, 1.95, .86, CM.wall, 4.73, 1.35, 1.9, { cast: false });
    addBox(ctrl, .05, .22, .04, CM.frame, 4.77, 1.3, 2.2);
    // roof AC + antenna
    addBox(ctrl, 1.3, .5, 1.8, CM.frame, -2.4, 3.68, 0, { rounded: .05 });
    addCyl(ctrl, .04, .05, 2.2, 8, CM.frame, 3.6, 4.4, -2.2);
    // operator desks + chairs + 4 monitors
    addBox(ctrl, 5.6, .12, .95, CM.desk, 0, 1.02, 1.25);
    addBox(ctrl, .25, .85, .8, CM.dark, -2.6, .65, 1.25); addBox(ctrl, .25, .85, .8, CM.dark, 2.6, .65, 1.25);
    addBox(ctrl, .5, .12, .5, CM.dark, -1.0, .62, .2, { cast: false }); addBox(ctrl, .5, .85, .12, CM.dark, -1.0, 1.05, -.05, { cast: false });
    addBox(ctrl, .5, .12, .5, CM.dark, 1.0, .62, .2, { cast: false }); addBox(ctrl, .5, .85, .12, CM.dark, 1.0, 1.05, -.05, { cast: false });
    [-2.55, -0.85, 0.85, 2.55].forEach(x => {
      addBox(ctrl, 1.5, .86, .06, CM.dark, x, 1.72, 1.15);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1.38, .74), CM.screen); p.position.set(x, 1.72, 1.19); ctrl.add(p);
      addBox(ctrl, .1, .3, .1, CM.dark, x, 1.2, 1.15, { cast: false });
    });
    // glow strip under roof
    addBox(ctrl, 8.6, .04, .04, CM.glow, 0, 3.15, 3.05, { cast: false });
    // exterior wall vent
    for (let i = 0; i < 5; i++) addBox(ctrl, .04, .08, 1.2, CM.frame, -4.74, 1.7 + i * .14, -1.4, { cast: false });
  }

  /* =========================================================
     5G BASE STATION (module 12 world infra)
     ========================================================= */
  const baseGroup = new THREE.Group(); baseGroup.name = 'baseStation'; baseGroup.position.set(16, 0, 34); world.add(baseGroup);
  {
    addBox(baseGroup, 1.5, .35, 1.5, new THREE.MeshStandardMaterial({ color: '#b8c1c9', roughness: .9 }), 0, .17, 0, { cast: false });
    addCyl(baseGroup, .13, .17, 13.2, 14, mNet.tray, 0, 6.95, 0);
    // pole ladder
    const rungs = []; for (let y = 1.2; y < 12.8; y += .4) rungs.push(M(.2, y, 0));
    inst(baseGroup, boxGeo(.14, .04, .04), mNet.tray, rungs, { cast: false });
    // 3 sector antennas
    [0, 2.1, 4.2].forEach(a => {
      const r = .55, x = Math.cos(a) * r, z = Math.sin(a) * r;
      addBox(baseGroup, .26, 1.15, .1, mNet.cpe, x, 12.2, z, { ry: -a + Math.PI / 2 });
      addBox(baseGroup, .2, .42, .16, mNet.cabDk, x * .55, 11.5, z * .55, { ry: -a });
    });
    // microwave dish toward crane
    const dish = addCyl(baseGroup, .42, .42, .12, 20, mNet.cpe, -0.15, 10.0, -0.55, { rx: Math.PI / 2 });
    dish.rotation.z = .35;
    addBox(baseGroup, .26, .32, .28, mNet.cabDk, 0, 10.0, 0);
    // top beacon
    const bcn = new THREE.Mesh(new THREE.SphereGeometry(.09, 10, 8), basic('network', '#ff5a4a')); bcn.position.set(0, 13.65, 0); baseGroup.add(bcn);
    // cabinets at ground
    addBox(baseGroup, 1.1, 1.7, .8, mNet.cab, .9, .85, 1.0, { rounded: .04 });
    for (let i = 0; i < 4; i++) addBox(baseGroup, .8, .06, .03, mNet.cabDk, .9, 1.15 + i * .12, 1.41, { cast: false });
    addBox(baseGroup, .8, 1.1, .5, mNet.cab, -1.0, .55, .8, { rounded: .04 });
    addBox(baseGroup, .02, .08, .3, mNet.led, -1.41, .9, .8, { cast: false });
    // cable conduit to ground
    pipe(baseGroup, [0, 1.4, .1], [.7, .2, 1.0], .05, mNet.cabDk, 6);
  }

  /* =========================================================
     WORKER (safety scenario, natural walk)
     ========================================================= */
  const worker = new THREE.Group(); world.add(worker);
  const wParts = {};
  {
    const wMat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? .78, metalness: .04 });
    const vestMat = new THREE.MeshStandardMaterial({ map: tex(vestCanvas()), roughness: .75, metalness: .02 });
    const skin = wMat('#d9a47f'), pants = wMat('#2e3c4c'), boot = wMat('#1c232a'), helm = wMat('#f7f9fb', { rough: .35 });
    const root = new THREE.Group(); worker.add(root); wParts.root = root;
    addBox(root, .44, .62, .26, vestMat, 0, 1.2, 0, { rounded: .05 });
    addBox(root, .4, .18, .25, pants, 0, .87, 0, { rounded: .04 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(.125, 16, 12), skin); head.position.set(0, 1.64, 0); head.castShadow = true; root.add(head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(.155, 18, 12, 0, TAU, 0, Math.PI * .58), helm); helmet.position.set(0, 1.69, 0); helmet.castShadow = true; root.add(helmet);
    addCyl(root, .19, .19, .025, 16, helm, 0, 1.69, .03);
    // arms
    [-1, 1].forEach(s => {
      const p = new THREE.Group(); p.position.set(s * .28, 1.45, 0); root.add(p);
      addBox(p, .11, .38, .13, vestMat, 0, -.19, 0, { rounded: .04 });
      addBox(p, .1, .34, .12, skin, 0, -.55, 0, { rounded: .04 });
      wParts[s < 0 ? 'armL' : 'armR'] = p;
    });
    // legs
    [-1, 1].forEach(s => {
      const p = new THREE.Group(); p.position.set(s * .11, .88, 0); root.add(p);
      addBox(p, .16, .48, .18, pants, 0, -.24, 0, { rounded: .04 });
      addBox(p, .14, .42, .16, pants, 0, -.67, 0, { rounded: .04 });
      addBox(p, .16, .1, .3, boot, 0, -.9, .05, { rounded: .03 });
      wParts[s < 0 ? 'legL' : 'legR'] = p;
    });
  }
  worker.rotation.y = -Math.PI / 2; // model faces +z -> rotated to face -x
  worker.visible = false;

  /* =========================================================
     EFFECTS (precise volumes + tooltips)
     ========================================================= */
  const eff = {};
  for (let i = 1; i <= 12; i++) { const g = new THREE.Group(); g.name = 'eff' + i; g.visible = false; scene.add(g); eff[i] = g; }
  const pickers = [];
  function addPicker(id, w, h, d, parent = scene, pos = [0, 0, 0]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(pos[0], pos[1], pos[2]); m.userData.pickModule = id; m.userData.grp = eff[id];
    parent.add(m); pickers.push(m); return m;
  }
  function makeLines(maxSegs, color, opacity = 1, parent = scene, dashed = false) {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(maxSegs * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.setDrawRange(0, 0);
    const mt = dashed
      ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: .55, gapSize: .35, toneMapped: false, depthWrite: false })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false });
    const line = new THREE.LineSegments(geo, mt); line.frustumCulled = false; parent.add(line);
    return {
      line, arr,
      set(segs) {
        let k = 0;
        for (let i = 0; i < segs.length; i++) { const s = segs[i]; arr[k++] = s[0]; arr[k++] = s[1]; arr[k++] = s[2]; arr[k++] = s[3]; arr[k++] = s[4]; arr[k++] = s[5]; }
        geo.setDrawRange(0, segs.length * 2); geo.attributes.position.needsUpdate = true;
        if (dashed) line.computeLineDistances();
      }
    };
  }
  function quadSegs(p, a, b, c, d) {
    // p apex, a..d corners -> 4 edges
    return [[p[0], p[1], p[2], a[0], a[1], a[2]], [p[0], p[1], p[2], b[0], b[1], b[2]], [p[0], p[1], p[2], c[0], c[1], c[2]], [p[0], p[1], p[2], d[0], d[1], d[2]],
      [a[0], a[1], a[2], b[0], b[1], b[2]], [b[0], b[1], b[2], c[0], c[1], c[2]], [c[0], c[1], c[2], d[0], d[1], d[2]], [d[0], d[1], d[2], a[0], a[1], a[2]]];
  }
  function ringMesh(r, color, opacity, parent, seg = 40) {
    const geo = new THREE.RingGeometry(r, r * 1.03, seg);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; parent.add(m); return m;
  }

  const effState = { spsFan: null, spsPoints: null, dyn: {} };

  /* ---- E1 control center ring ---- */
  {
    const g = eff[1];
    const r1 = ringMesh(6.8, '#2563eb', .75, g); r1.position.set(-40, .06, 34);
    const r0 = ringMesh(7.3, '#60a5fa', .35, g); r0.position.set(-40, .06, 34);
    const r2 = ringMesh(5.9, '#93c5fd', .5, g); r2.position.set(-40, .06, 34);
    addPicker(1, 10.6, 4.4, 8.6, scene, [-40, 2.2, 34]);
  }
  /* ---- E2 data link control center <-> trolley ---- */
  {
    const g = eff[2];
    const link = makeLines(1, '#d97706', .75, g, true);
    effState.dyn[2] = { link };
    const pulses = [];
    for (let i = 0; i < 7; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(.16, 10, 8), new THREE.MeshBasicMaterial({ color: '#f59e0b', toneMapped: false })); g.add(s); pulses.push(s); }
    effState.dyn[2].pulses = pulses;
    addPicker(2, 10.9, 3.2, 4.9, scene);
    effState.dyn[2].picker = pickers[pickers.length - 1];
  }
  /* ---- E3 positioning flags & gates ---- */
  {
    const g = eff[3];
    const plateMat = new THREE.MeshBasicMaterial({ color: '#1d4ed8', toneMapped: false });
    const gate = makeLines(200, '#2563eb', .55, g);
    effState.dyn[3] = { gate };
    const flagXs = [-25.6, -12.8, 0, 12.8, 25.6];
    const segs = [];
    flagXs.forEach(x => {
      [-1, 1].forEach(sz => {
        const z = sz * (RAIL_Z + 1.0);
        addCyl(g, .04, .04, .55, 8, new THREE.MeshBasicMaterial({ color: '#64748b', toneMapped: false }), x, .28, z, { cast: false, receive: false });
        addBox(g, .58, .34, .06, plateMat, x, .68, z, { cast: false, receive: false });
        // vertical gates at each bay position (thin lines across rail)
        segs.push([x, .7, z, x, 10.5, z]);
        segs.push([x, 10.5, sz * (RAIL_Z - .9), x, 10.5, sz * (RAIL_Z + .9)]);
        segs.push([x, 10.5, sz * RAIL_Z, x, 10.5, sz * (RAIL_Z + .9)]);
        addPicker(3, 1.1, 1.4, 1.2, g, [x, 1.2, z]);
      });
    });
    gate.set(segs);
    // dynamic bogie encoder rings
    const rings = [];
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const r = ringMesh(.62, '#2563eb', .8, g, 20); rings.push({ r, sx, sz });
    }));
    const beads = [];
    for (let i = 0; i < 8; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 8), new THREE.MeshBasicMaterial({ color: '#3b82f6', toneMapped: false })); g.add(s); beads.push(s); }
    effState.dyn[3].rings = rings; effState.dyn[3].beads = beads;
  }
  /* ---- E4 GTPS detection volumes ---- */
  const gtpsMats = [];
  {
    const g = eff[4];
    const lineSegs = [];
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const z0 = sz * RAIL_Z;
      const A = [sx * (LEG_X + .8), 3.75, z0];
      const far = sx * 39.5, near = sx * (LEG_X + 2.2);
      const x0 = Math.min(far, near), x1 = Math.max(far, near);
      // pyramid volume from apex to ground rectangle
      const B = [[far, .04, z0 - 1.7], [far, .04, z0 + 1.7], [near, .04, z0 + 1.7], [near, .04, z0 - 1.7]];
      const verts = [], cols = [];
      const cA = [.25, .5, .95], cF = [.1, .3, .75];
      function tri(p, q, r, cq, cr) { verts.push(...p, ...q, ...r); cols.push(...cA, ...cq, ...cr); }
      tri(A, B[0], B[1], cF, cF); tri(A, B[1], B[2], cF, cF); tri(A, B[2], B[3], cF, cF); tri(A, B[3], B[0], cF, cF);
      tri(B[0], B[2], B[1], cF, cF); tri(B[0], B[3], B[2], cF, cF);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const mt = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      gtpsMats.push(mt);
      g.add(new THREE.Mesh(geo, mt));
      // outline + distance ticks
      const base = [[x0, .05, z0 - 1.7], [x1, .05, z0 - 1.7], [x1, .05, z0 + 1.7], [x0, .05, z0 + 1.7]];
      B.forEach((b, i) => lineSegs.push([A[0], A[1], A[2], b[0], b[1], b[2]]));
      for (let i = 0; i < 4; i++) { const a = base[i], b = base[(i + 1) % 4]; lineSegs.push([a[0], a[1], a[2], b[0], b[1], b[2]]); }
      [10, 20, 30, 40].forEach(d => {
        const tx = sx * (LEG_X + .8 + d);
        if (Math.abs(tx) > 66) return;
        lineSegs.push([tx, .07, z0 - 1.7, tx, .07, z0 + 1.7]);
        lineSegs.push([tx, .07, z0 - 1.9, tx, .07, z0 - 1.5]);
        lineSegs.push([tx, .07, z0 + 1.5, tx, .07, z0 + 1.9]);
      });
      // ground corridor boundary lines
      lineSegs.push([x0, .07, z0 - 1.7, x1, .07, z0 - 1.7]);
      lineSegs.push([x0, .07, z0 + 1.7, x1, .07, z0 + 1.7]);
      // picker
      const pk = addPicker(4, 32, 2.6, 3.2, g, [sx * 22.0, 1.9, z0]);
    }));
    const outline = makeLines(lineSegs.length + 8, '#1d4ed8', .75, g);
    outline.set(lineSegs);
    // alert boundary pulse line
    const warnMat = new THREE.MeshBasicMaterial({ color: '#dc2626', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const warnStrips = [];
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(30, .22), warnMat); m.rotation.x = -Math.PI / 2; m.position.set(sx * 24, .06, sz * RAIL_Z - 1.55 * Math.sign(sz) * -1); g.add(m); warnStrips.push(m);
    }));
    effState.dyn[4] = { warnMat, warnStrips };
  }
  /* ---- E5 SPS laser fan + point cloud ---- */
  {
    const g = eff[5]; // x follows gantryX
    const fanG = new THREE.Group(); g.add(fanG);
    const segs = [];
    [-2.15, 2.15].forEach(sx => {
      const S = [sx, TROLLEY_Y - .86, 0];
      for (let a = -1.15; a <= 1.151; a += .115) {
        const len = (TROLLEY_Y - 1) / Math.max(.2, Math.cos(a));
        const ex = sx + Math.sin(a) * len;
        segs.push([S[0], S[1], S[2], ex, .08, 0]);
      }
      // range arcs
      [4, 8, 12, 16].forEach(r => {
        const y = Math.max(.08, S[1] - r * .82), half = Math.sqrt(Math.max(.1, r * r - (S[1] - y) * (S[1] - y)));
        segs.push([S[0] - half, y, 0, S[0] + half, y, 0]);
      });
    });
    const fan = makeLines(segs.length + 4, '#0284c7', .5, fanG);
    fan.set(segs);
    // scan cross-section frame
    const frame = makeLines(4, '#0369a1', .35, fanG);
    frame.set([[-9, 1.0, 0, 9, 1.0, 0], [-9, 1.0, 0, -9, 22.0, 0], [9, 1.0, 0, 9, 22.0, 0]]);
    // point cloud on stacks in bay x=0
    const pts = [];
    function cloudBox(x0, x1, yTop, z0, z1, step = .32) {
      for (let x = x0; x <= x1; x += step) { pts.push(x, yTop, z0 + Math.random() * .04, x, yTop, z1 - Math.random() * .04); }
      for (let z = z0; z <= z1; z += step) { pts.push(x0, yTop, z, x1, yTop, z); }
      for (let y = yTop - .3; y > 0.2; y -= .4) { pts.push(x0, y, z0, x1, y, z1); }
    }
    cloudBox(-6.0, 6.0, 5.25, 8.0 - 1.2, 8.0 + 1.2);
    cloudBox(-6.0, 6.0, 5.25, -8.0 - 1.2, -8.0 + 1.2);
    [-11, 11].forEach(z => cloudBox(-6.0, 6.0, BASE_Y + CH * 3, z - 1.2, z + 1.2, .45));
    const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const pmat = new THREE.PointsMaterial({ color: '#0284c7', size: .09, sizeAttenuation: true, transparent: true, opacity: .95, depthWrite: false, toneMapped: false });
    const pc = new THREE.Points(pgeo, pmat); g.add(pc);
    const pk = addPicker(5, 14.5, 13, 3.4, g, [0, 13, 0]);
    effState.dyn[5] = { fanG, pk };
  }
  /* ---- E6 SDS stereo cameras -> pose lights ---- */
  {
    const g = eff[6];
    const lines = makeLines(24, '#d97706', .85, g);
    const baseLine = makeLines(1, '#f59e0b', .9, g, true);
    effState.dyn[6] = { lines, baseLine };
    addPicker(6, 8.4, 2.4, 2.6, g);
  }
  /* ---- E7 TDS target bracket + 6 laser beams ---- */
  {
    const g = eff[7];
    const boxEdges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(12.45, 2.66, 2.7)), new THREE.LineBasicMaterial({ color: '#d97706', transparent: true, opacity: .85, toneMapped: false }));
    g.add(boxEdges);
    const beams = [];
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(cylGeo(.02, .02, 1, 6), new THREE.MeshBasicMaterial({ color: '#f59e0b', toneMapped: false, transparent: true, opacity: .9 }));
      g.add(b); beams.push(b);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 8), new THREE.MeshBasicMaterial({ color: '#f59e0b', toneMapped: false }));
      g.add(dot);
    }
    const pk = addPicker(7, 13, 3.3, 3.2, g);
    effState.dyn[7] = { boxEdges, beams, pk };
  }
  /* ---- E8 CPS laser fans + guide target ---- */
  {
    const g = eff[8]; // x follows gantryX
    const segs = [];
    [-1, 1].forEach(sx => {
      const S = [sx * LEG_X, 1.38, RAIL_Z + .6];
      for (let z = RAIL_Z + 1.4; z <= 31.0; z += .95) segs.push([S[0], S[1], S[2], sx * (LEG_X - .2), .06, z]);
      [0.9, 1.9, 2.9].forEach(y => segs.push([S[0], y, RAIL_Z + .8, S[0], y, 31.0]));
      // anti-lift beams baseline
      segs.push([sx * LEG_X, 1.7, RAIL_Z + .7, sx * LEG_X, 1.7, LANE_Z]);
    });
    const fan = makeLines(segs.length + 10, '#0284c7', .45, g);
    fan.set(segs);
    // ground target rectangle (green)
    const gt = makeLines(12, '#059669', .9, g);
    gt.set([[0.9 - 6.2, .07, LANE_Z - 1.4, 0.9 + 6.2, .07, LANE_Z - 1.4], [0.9 + 6.2, .07, LANE_Z - 1.4, 0.9 + 6.2, .07, LANE_Z + 1.4], [0.9 + 6.2, .07, LANE_Z + 1.4, 0.9 - 6.2, .07, LANE_Z + 1.4], [0.9 - 6.2, .07, LANE_Z + 1.4, 0.9 - 6.2, .07, LANE_Z - 1.4]]);
    const pk = addPicker(8, 14, 4.4, 8.8, scene);
    effState.dyn[8] = { fan, gt, pk };
  }
  /* ---- E9 FLPS lock cameras + laser sheet + RFID ---- */
  {
    const g = eff[9]; // camera beam group (x follows gantryX? cameras on crane so group position x=gantryX)
    const camLines = makeLines(120, '#d97706', .65, g);
    effState.dyn[9] = { camLines };
    // scan grid sheet positioned at train wagon (world) — separate sub group
    const sheetG = new THREE.Group(); scene.add(sheetG); eff[9].add(sheetG);
    const sg = [];
    for (let x = -6.8; x <= 6.81; x += 1.7) sg.push([x, 1.3, -2.0, x, 1.3, 2.0]);
    for (let z = -2.0; z <= 2.01; z += .8) sg.push([-6.8, 1.3, z, 6.8, 1.3, z]);
    const sheet = makeLines(sg.length + 2, '#0284c7', .45, sheetG); sheet.set(sg);
    // RFID arcs on leg (crane local)
    const arcs = new THREE.Group(); crane.add(arcs); arcs.userData.eff = 9;
    [.35, .55, .75].forEach((r, i) => {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, .02, 6, 18, Math.PI * .9), new THREE.MeshBasicMaterial({ color: '#0d9488', transparent: true, opacity: .8 - i * .2, toneMapped: false }));
      t.position.set(-LEG_X, 2.45, -RAIL_Z - .65); t.rotation.y = Math.PI / 2; t.rotation.z = -Math.PI * .45; arcs.add(t);
    });
    effState.dyn[9].arcs = arcs; effState.dyn[9].sheetG = sheetG;
    const pk = addPicker(9, 14, 3.6, 5.4, scene);
    effState.dyn[9].pk = pk;
  }
  /* ---- E10 OCR frustums (dynamic) + static frustums on spreader/trolley ---- */
  const ocrLines = makeLines(160, '#ea580c', .8, eff[10]);
  const ocrLinesSoft = makeLines(40, '#f97316', .45, eff[10]);
  effState.dyn[10] = { ocrLines, ocrLinesSoft };
  // pickers for OCR
  addPicker(10, 11, 2.9, 5.4, scene); // train side
  const ocrTrainPk = pickers[pickers.length - 1];
  addPicker(10, 11.2, 1.5, 2.6, scene); const ocrGirderPk = pickers[pickers.length - 1];
  addPicker(10, 1.5, 1.5, 2.8, spreader, [5.45, -.35, 0]);
  addPicker(10, 1.5, 1.5, 2.8, spreader, [-5.45, -.35, 0]);
  addPicker(10, 1.5, 1.3, 1.5, trolley, [0, -.85, 1.6]);
  effState.dyn[10].ocrTrainPk = ocrTrainPk; effState.dyn[10].ocrGirderPk = ocrGirderPk;
  // static spreader corner OCR frustums (children of spreader)
  const ocrStatics = [];
  {
    const segs = [];
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const P = [sx * 5.45, -.42, sz * 1.0];
      const cx = sx * 4.7, cz = sz * 1.24;
      const A = [cx - .9, -.72, cz], B = [cx + .9, -.72, cz], C = [cx + .9, -1.9, cz], D = [cx - .9, -1.9, cz];
      if (sz < 0) { A[2] = cz; B[2] = cz; C[2] = cz; D[2] = cz; }
      quadSegs(P, A, B, C, D).forEach(s => segs.push(s));
    }));
    const m = makeLines(segs.length, '#fb923c', .55, spreader); m.set(segs); m.line.visible = false; ocrStatics.push(m.line);
  }
  // trolley-bottom OCR camera frustum (child of trolley)
  {
    const P = [0, -.9, 1.6];
    const segs = quadSegs(P, [-1.3, -12, .6], [1.3, -12, .6], [1.3, -12, 2.6], [-1.3, -12, 2.6]);
    const m = makeLines(segs.length, '#fb923c', .45, trolley); m.set(segs); m.line.visible = false; ocrStatics.push(m.line);
  }
  /* ---- E11 CCTV frustums (dynamic) ---- */
  const cctvLines = makeLines(60, '#0891b2', .65, eff[11]);
  effState.dyn[11] = { cctvLines };
  const cctvPk = addPicker(11, 5.2, 5.6, 4.8, crane, [-LEG_X - 1.9, 19.6, 12.5]);
  addPicker(11, 1.6, 1.4, 1.6, trolley, [0, -.55, 2.6]);
  // more CCTV pods on legs (part cctv)
  [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
    addBox(crane, .22, .2, .3, mat('cctv', '#232d35', { rough: .4, metal: .4 }), sx * (LEG_X + .15), 16.4, sz * (RAIL_Z - .58));
    const l = new THREE.Mesh(new THREE.CircleGeometry(.055, 10), basic('cctv', '#38bdf8')); l.position.set(sx * (LEG_X + .15), 16.38, sz * (RAIL_Z - .59) - .1 * Math.sign(sz)); if (sz > 0) l.rotation.y = Math.PI; crane.add(l);
  }));
  /* ---- E12 Network links ---- */
  const netLinks = makeLines(40, '#0d9488', .8, eff[12], true);
  const netPulses = [];
  for (let i = 0; i < 9; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(.17, 10, 8), new THREE.MeshBasicMaterial({ color: i < 5 ? '#14b8a6' : '#0ea5e9', toneMapped: false })); eff[12].add(s); netPulses.push(s); }
  const netRings = [];
  for (let i = 0; i < 3; i++) { const r = ringMesh(1, '#14b8a6', .7, eff[12]); r.rotation.x = 0; netRings.push(r); }
  effState.dyn[12] = { netLinks, netPulses, netRings };
  addPicker(12, 5, 7.5, 5, scene, [16, 11, 34]);
  addPicker(12, 3.2, 4.2, 3.2, crane, [7.6, 28.2, 20.4]);
  addPicker(12, 1.5, 1.5, 1.5, spreader, [3.2, .35, -.55]);

  /* =========================================================
     STATE & ANIMATION
     ========================================================= */
  const CONTAINER_TOP_OFFSET = -.63;
  const CONTAINER_CENTER_OFFSET = CONTAINER_TOP_OFFSET - 1.295; // -1.925
  const STACK_PICK = { x: 0, z: 8.0, centerY: BASE_Y + 2 * CH + 1.295, hoist: BASE_Y + 2 * CH + 1.295 + 1.925 };
  const STACK_PLACE = { x: 0, z: -8.0, centerY: BASE_Y + 2 * CH + 1.295, hoist: BASE_Y + 2 * CH + 1.295 + 1.925 };
  const TRUCK_DECK = 1.42, TRUCK_C = TRUCK_DECK + 1.295, TRUCK_HOIST = TRUCK_C + 1.925, TRUCK_LOCAL_X = 0.9;
  const TRAIN_DECK = 1.29, TRAIN_C = TRAIN_DECK + 1.295, TRAIN_HOIST = TRAIN_C + 1.925, TRAIN_LOCAL_X = 6.8;
  const HOIST_TRAVEL = 16.4, HOIST_IDLE = 14.2;

  const state = {
    gantryX: 0, trolleyZ: 6.0, hoistY: HOIST_IDLE, spreaderRot: 0,
    truckX: 0, trainX: 0, carried: false, attachTo: 'stack',
    containerPos: V3(STACK_PICK.x, STACK_PICK.centerY, STACK_PICK.z),
    viewMode: 'focus', activeParts: new Set(), activeModule: 2,
    scenario: 'free', autoRotatePref: false
  };
  let scenarioName = 'free';
  let workerT0 = performance.now();

  let tweens = [];
  let token = { alive: true };
  let cameraTween = null;
  let crClock = performance.now();
  let paused = false;
  controls.addEventListener('start', () => { cameraTween = null; });

  function tween(dur, fn, ease = easeInOut, tok = token) {
    if (!tok.alive) return Promise.resolve();
    return new Promise(res => { tweens.push({ t0: performance.now(), dur, fn, ease, res, tok }); });
  }
  function wait(ms, tok = token) {
    if (!tok.alive) return Promise.resolve();
    return new Promise(res => { tweens.push({ t0: performance.now(), dur: ms, fn: () => { }, res, tok, isWait: true, ease: t => t }); });
  }
  function killTweens(tok) { tok.alive = false; tweens.forEach(t => { if (t.tok === tok) { try { t.res(); } catch (e) { } } }); tweens = tweens.filter(t => t.tok !== tok); }

  function setEffects(ids) {
    for (let i = 1; i <= 12; i++) eff[i].visible = ids.includes(i);
    sdsLights.forEach(l => l.visible = ids.includes(6));
    effState.dyn[9].arcs.visible = ids.includes(9);
    worker.visible = scenarioName === 'safety';
  }

  /* ---------- per-frame world sync ---------- */
  const _b = V3(0, 0, 0), _q = new THREE.Quaternion();
  function setStateVisual(now = performance.now()) {
    const t = now * .001;
    const gx = state.gantryX, tz = state.trolleyZ, hy = state.hoistY, rot = state.spreaderRot;
    crane.position.x = gx;
    trolley.position.set(0, TROLLEY_Y, tz);
    spreader.position.set(0, hy, tz);
    spreader.rotation.y = rot;
    truck.position.x = state.truckX;
    train.position.x = state.trainX;

    // ropes
    const ropeTop = [[-3.5, TROLLEY_Y - .5, -.92], [3.5, TROLLEY_Y - .5, -.92], [-3.5, TROLLEY_Y - .5, .92], [3.5, TROLLEY_Y - .5, .92]];
    const ropeBotLocal = [[-3.9, .42, -.62], [3.9, .42, -.62], [-3.9, .42, .62], [3.9, .42, .62]];
    for (let i = 0; i < 4; i++) {
      const a = ropeTop[i];
      _v3.set(ropeBotLocal[i][0], ropeBotLocal[i][1], ropeBotLocal[i][2]).applyAxisAngle(_up, rot);
      orient(ropes[i], a[0], a[1], tz + a[2], _v3.x, hy + _v3.y, tz + _v3.z);
    }
    // active container
    if (state.carried) {
      activeContainer.position.set(gx, hy + CONTAINER_CENTER_OFFSET, tz);
      activeContainer.rotation.y = rot;
    } else if (state.attachTo === 'truck') {
      activeContainer.position.set(state.truckX + TRUCK_LOCAL_X, TRUCK_C, LANE_Z);
      activeContainer.rotation.y = 0;
    } else if (state.attachTo === 'train') {
      activeContainer.position.set(state.trainX + TRAIN_LOCAL_X, TRAIN_C, TRACK_Z);
      activeContainer.rotation.y = 0;
    } else {
      activeContainer.position.copy(state.containerPos);
      activeContainer.rotation.y = 0;
    }
    activeContainer.visible = true;

    // ---- dynamic effects ----
    // E2 data link
    if (eff[2].visible) {
      const a = V3(-40, 5.0, 34), b = V3(gx, TROLLEY_Y + 2.6, tz), mid = V3((a.x + b.x) / 2 - 6, 34, (a.z + b.z) / 2 + 10);
      const cur = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = cur.getPoints(28);
      const segs = []; for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z]);
      effState.dyn[2].link.set(segs);
      effState.dyn[2].pulses.forEach((s, i) => { const k = (t * .22 + i / 7) % 1; cur.getPoint(k, s.position); });
      effState.dyn[2].picker.position.set(gx, TROLLEY_Y + 2.6, tz);
    }
    // E3 rings
    if (eff[3].visible) {
      const rings = effState.dyn[3].rings;
      rings.forEach(({ r, sx, sz }) => { r.position.set(gx + sx * LEG_X, RAIL_TOP + .02, sz * RAIL_Z + sx * .95); const s = 1 + .08 * Math.sin(t * 4); r.scale.set(s, s, s); });
      effState.dyn[3].beads.forEach((s, i) => { s.position.set(gx + (i % 2 ? .95 : -.95), RAIL_TOP + .5 + (i > 3 ? .4 : 0), (i < 4 ? 1 : -1) * RAIL_Z + ((i % 4) < 2 ? -.3 : .3)); });
    }
    // E4 alert pulse
    if (eff[4].visible) {
      eff[4].position.x = gx;
      const k = .12 + .07 * Math.sin(t * 2.4);
      gtpsMats.forEach(m => { m.opacity = k + (effState.dyn[4].alert ? .2 * Math.abs(Math.sin(t * 8)) : 0); });
    }
    // E5 SPS
    if (eff[5].visible) {
      eff[5].position.x = gx;
      effState.dyn[5].fanG.position.set(0, 0, tz);
      effState.dyn[5].pk.position.set(0, 13, tz);
    }
    // E6 SDS
    if (eff[6].visible) {
      const segs = [];
      const cams = [[gx - .65, TROLLEY_Y - .87, tz + .15], [gx + .65, TROLLEY_Y - .87, tz + .15]];
      const mk = [];
      [-3.2, 0, 3.2].forEach(mx => [-1, 1].forEach(sz => { _v3.set(mx, .32, sz * .76).applyAxisAngle(_up, rot); mk.push([gx + _v3.x, hy + _v3.y, tz + _v3.z]); }));
      sdsLights.forEach((s, i) => s.position.set(mk[i][0] - gx, mk[i][1] - hy, mk[i][2] - tz));
      cams.forEach(c => { mk.forEach(p => segs.push([c[0], c[1], c[2], p[0], p[1], p[2]])); });
      effState.dyn[6].lines.set(segs);
      effState.dyn[6].baseLine.set([[cams[0][0], cams[0][1], cams[0][2], cams[1][0], cams[1][1], cams[1][2]]]);
      const pk = eff[6].children[eff[6].children.length - 1];
      const midY = (TROLLEY_Y + hy) / 2;
      pk.position.set(gx, midY, tz); pk.scale.set(8.4, Math.max(1.2, TROLLEY_Y - hy + 1), 2.6);
    }
    // E7 TDS
    if (eff[7].visible) {
      let tx, ty, tzT;
      if (scenarioName === 'train') { tx = state.trainX + TRAIN_LOCAL_X; ty = TRAIN_C; tzT = TRACK_Z; }
      else if (scenarioName === 'truck') { tx = state.truckX + TRUCK_LOCAL_X; ty = TRUCK_C; tzT = LANE_Z; }
      else { tx = gx; ty = STACK_PICK.centerY; tzT = (tz > 0 ? STACK_PICK.z : STACK_PLACE.z); }
      const D = effState.dyn[7];
      D.boxEdges.position.set(tx, ty, tzT);
      // beams from spreader lidars to target top
      const topY = ty + 1.3;
      const lidars = [[-4.2, -.5], [-4.2, .5], [0, -.5], [0, .5], [4.2, -.5], [4.2, .5]];
      const dots = eff[7].children.filter(c => c.geometry && c.geometry.type === 'SphereGeometry');
      lidars.forEach(([lx, lz], i) => {
        _v3.set(lx, -.46, lz).applyAxisAngle(_up, rot);
        const ax = gx + _v3.x, ay = hy + _v3.y, az = tz + _v3.z;
        const bx = tx + Math.max(-5.6, Math.min(5.6, _v3.x)), bz = tzT + (lz > 0 ? 1.05 : -1.05);
        const len = Math.hypot(bx - ax, topY - ay, bz - az);
        const m = D.beams[i];
        m.position.set((ax + bx) / 2, (ay + topY) / 2, (az + bz) / 2);
        m.scale.set(1, len, 1);
        m.quaternion.setFromUnitVectors(_up, V3(bx - ax, topY - ay, bz - az).normalize());
        if (dots[i]) dots[i].position.set(bx, topY + .02, bz);
      });
      D.pk.position.set(tx, ty, tzT);
    }
    // E8 CPS
    if (eff[8].visible) {
      eff[8].position.x = gx;
      effState.dyn[8].pk.position.set(gx, 2.2, LANE_Z);
    }
    // E9 FLPS
    if (eff[9].visible) {
      const tx = state.trainX + TRAIN_LOCAL_X;
      const segs = [];
      const cams = [-3, -1, 1, 3];
      const locks = [[-5.8, -.95], [-5.8, .95], [-1.9, -.95], [-1.9, .95], [1.9, -.95], [1.9, .95], [5.8, -.95], [5.8, .95]];
      cams.forEach((cx, ci) => {
        const P = [gx + cx, 4.55, -RAIL_Z + .45];
        [ci * 2, ci * 2 + 1].forEach(li => {
          const l = locks[li];
          segs.push([P[0], P[1], P[2], tx + l[0], 1.45, TRACK_Z + l[1]]);
        });
      });
      // connect pairs at lock
      for (let i = 0; i < 8; i += 2) segs.push([tx + locks[i][0], 1.45, TRACK_Z + locks[i][1], tx + locks[i + 1][0], 1.45, TRACK_Z + locks[i + 1][1]]);
      effState.dyn[9].camLines.set(segs);
      effState.dyn[9].sheetG.position.set(tx, 0, TRACK_Z);
      effState.dyn[9].pk.position.set(tx, 2.2, TRACK_Z + 1.6);
    }
    // E10 OCR
    if (eff[10].visible) {
      const segs = [], soft = [];
      const tx = state.trainX + TRAIN_LOCAL_X;
      const zSide = TRACK_Z + 1.22; // side face of container on wagon
      const showTrain = scenarioName === 'train' || scenarioName === 'free' || state.activeModule === 10;
      const camSets = showTrain ? [
        [gx - 1.6, 2.25, -RAIL_Z - .62, tx - 4.9, 1.25, tx - .25, 2.5],
        [gx + 1.6, 2.25, -RAIL_Z - .62, tx + .25, 1.25, tx + 4.9, 2.5],
        [gx - 2.6, 3.15, -RAIL_Z - .62, tx - 4.9, 2.5, tx - .25, 3.1],
        [gx + 2.6, 3.15, -RAIL_Z - .62, tx + .25, 2.5, tx + 4.9, 3.1]
      ] : [];
      camSets.forEach(([px, py, pz, x0, y0, x1, y1]) => {
        quadSegs([px, py, pz], [x0, y0, zSide], [x1, y0, zSide], [x1, y1, zSide], [x0, y1, zSide]).forEach(s => segs.push(s));
        // scan sweep line across the target face
        const yy = lerp(y0, y1, .5 + .5 * Math.sin(t * 1.6));
        soft.push([x0, yy, zSide + .02, x1, yy, zSide + .02]);
      });
      // truck roof-number domes
      [-1, 1].forEach(sx => {
        const P = [gx + sx * LEG_X, 22.15, 20.85];
        const cx = state.truckX - 8.1, cy = 3.16, cz = LANE_Z;
        quadSegs(P, [cx - 1.5, cy, cz - 1.0], [cx + 1.5, cy, cz - 1.0], [cx + 1.5, cy, cz + 1.0], [cx - 1.5, cy, cz + 1.0]).forEach(s => segs.push(s));
      });
      effState.dyn[10].ocrLines.set(segs);
      effState.dyn[10].ocrLinesSoft.set(soft);
      effState.dyn[10].ocrTrainPk.position.set(gx, 2.3, TRACK_Z + 4.6);
      effState.dyn[10].ocrGirderPk.position.set(gx, 22.3, 21.9);
    }
    // E11 CCTV
    if (eff[11].visible) {
      const segs = [];
      // cabin rear camera -> spreader
      const P1 = [gx - LEG_X - 1.95 + .3, 19.55 + 1.0, 12.5 - 1.7];
      quadSegs(P1, [gx - 4.2, hy, tz - 1.3], [gx + 4.2, hy, tz - 1.3], [gx + 4.2, hy, tz + 1.3], [gx - 4.2, hy, tz + 1.3]).forEach(s => segs.push(s));
      // trolley front camera -> ground patch ahead along +z
      const P2 = [gx, TROLLEY_Y - .55, tz + 2.62];
      quadSegs(P2, [gx - 4.5, .1, tz + 9], [gx + 4.5, .1, tz + 9], [gx + 4.5, .1, tz + 5.5], [gx - 4.5, .1, tz + 5.5]).forEach(s => segs.push(s));
      // leg track camera -> rail corridor
      const P3 = [gx + LEG_X + .1, 16.4, RAIL_Z - .7];
      quadSegs(P3, [gx + LEG_X - 3, .1, RAIL_Z - 1.8], [gx + LEG_X + 5, .1, RAIL_Z - 1.8], [gx + LEG_X + 5, .1, RAIL_Z + 1.8], [gx + LEG_X - 3, .1, RAIL_Z + 1.8]).forEach(s => segs.push(s));
      effState.dyn[11].cctvLines.set(segs);
    }
    // E12 Network
    if (eff[12].visible) {
      const D = effState.dyn[12];
      const cpe = V3(gx + 8.07, 28.95, 19.95), bs = V3(16, 13.3, 34);
      const mid = V3((cpe.x + bs.x) / 2 + 2, 27, (cpe.z + bs.z) / 2 - 2);
      const cur1 = new THREE.QuadraticBezierCurve3(cpe, mid, bs);
      const p1 = cur1.getPoints(20); const segs = [];
      for (let i = 0; i < p1.length - 1; i++) segs.push([p1[i].x, p1[i].y, p1[i].z, p1[i + 1].x, p1[i + 1].y, p1[i + 1].z]);
      // E-room -> trolley cable link
      const a2 = V3(gx + 7.1, 24.5, 19.8), b2 = V3(gx, TROLLEY_Y + 2.2, tz), m2 = V3(gx + 3.5, 27.5, (19.8 + tz) / 2);
      const cur2 = new THREE.QuadraticBezierCurve3(a2, m2, b2);
      const p2 = cur2.getPoints(12);
      for (let i = 0; i < p2.length - 1; i++) segs.push([p2[i].x, p2[i].y, p2[i].z, p2[i + 1].x, p2[i + 1].y, p2[i + 1].z]);
      // spreader AP -> E-room
      const a3 = V3(gx + 3.2, hy + .35, tz - .55), b3 = V3(gx + 6.4, 24.4, 20.4);
      const cur3 = new THREE.LineCurve3(a3, b3);
      const p3 = cur3.getPoints(6);
      for (let i = 0; i < p3.length - 1; i++) segs.push([p3[i].x, p3[i].y, p3[i].z, p3[i + 1].x, p3[i + 1].y, p3[i + 1].z]);
      D.netLinks.set(segs);
      D.netPulses.forEach((s, i) => {
        if (i < 4) cur1.getPoint((t * .25 + i / 4) % 1, s.position);
        else if (i < 7) cur2.getPoint((t * .35 + (i - 4) / 3) % 1, s.position);
        else cur3.getPoint((t * .4 + (i - 7) / 2) % 1, s.position);
      });
      D.netRings.forEach((r, i) => {
        const k = ((t * .4 + i / 3) % 1);
        const sc2 = .4 + k * 3.2;
        r.position.copy(cpe); r.scale.set(sc2, sc2, sc2);
        r.lookAt(camera.position);
        r.material.opacity = (1 - k) * .6;
      });
    }
    // OCR static frustums only when relevant
    if (eff[10].visible) {
      const showStatic = state.carried || state.activeModule === 10 || scenarioName === 'free';
      ocrStatics.forEach(l => l.visible = showStatic);
    } else ocrStatics.forEach(l => l.visible = false);
    // worker walk (natural pace 1.3 m/s)
    if (worker.visible) {
      const el = (now - workerT0) / 1000;
      const dist = (el * 1.3) % 26;
      const wx = 11 - dist;
      const bob = Math.abs(Math.sin(el * 1.3 / 1.35 * Math.PI * 2)) * .03;
      worker.position.set(wx, bob, -17.9);
      const ph = (dist / 1.35) * TAU;
      if (wParts.legL) {
        wParts.legL.rotation.x = Math.sin(ph) * .44;
        wParts.legR.rotation.x = -Math.sin(ph) * .44;
        wParts.armL.rotation.x = -Math.sin(ph) * .34;
        wParts.armR.rotation.x = Math.sin(ph) * .34;
      }
    }
  }

  /* ---------- look / view modes ---------- */
  function applyLook() {
    const view = state.viewMode;
    const sel = state.activeParts;
    const hasSel = sel.size > 0;
    Object.keys(bank).forEach(part => {
      const isSel = sel.has(part);
      bank[part].forEach(({ m, b }) => {
        if (view === 'solid' || ((view === 'focus') && !hasSel)) {
          restore(m, b);
          if (isSel && hasSel && view === 'solid' && m.emissive && b.emissive) { m.emissive.set('#2563eb'); m.emissiveIntensity = (b.emissiveIntensity || 0) + .18; }
          return;
        }
        if (view === 'focus') {
          if (isSel) {
            restore(m, b);
            if (!b.isBasic) {
              if (m.emissive) {
                if (b.emissive && b.emissive.getHex() !== 0) { m.emissive.copy(b.emissive); m.emissiveIntensity = (b.emissiveIntensity || 0) + .16; }
                else if (b.map) { m.emissive.set('#ffffff'); m.emissiveIntensity = .1; }
                else { m.emissive.copy(m.color); m.emissiveIntensity = .22; }
              }
            }
          } else ghost(m, b);
          return;
        }
        if (view === 'clay') { clay(m, b, isSel); return; }
        xray(m, b, isSel);
      });
    });
  }

  /* ---------- anchors & hotspot projection ---------- */
  const anchorMap = {
    trolleyTop: () => V3(state.gantryX, TROLLEY_Y + 3.3, state.trolleyZ),
    trolleyUnder: () => V3(state.gantryX + 1.4, TROLLEY_Y - 1.2, state.trolleyZ),
    spreader: () => V3(state.gantryX, state.hoistY + .35, state.trolleyZ),
    cabin: () => V3(state.gantryX - LEG_X - 1.95, 19.9, 12.5)
  };
  const worldFixed = { 1: true };
  function getAnchor(m) {
    if (typeof m.anchor === 'string') return anchorMap[m.anchor]();
    const a = m.anchor;
    if (worldFixed[m.id]) return V3(a[0], a[1], a[2]);
    return V3(a[0] + state.gantryX, a[1], a[2]);
  }
  const tmpV = V3(0, 0, 0);
  function projectAnchors() {
    const rect = canvas.getBoundingClientRect();
    return modules.map(m => {
      const p = getAnchor(m); tmpV.copy(p).project(camera);
      const visible = tmpV.z < 1 && tmpV.x > -1.05 && tmpV.x < 1.05 && tmpV.y > -1.05 && tmpV.y < 1.05;
      return { id: m.id, x: (tmpV.x * .5 + .5) * rect.width, y: (-tmpV.y * .5 + .5) * rect.height, visible };
    });
  }

  /* ---------- selection ---------- */
  const partOfModule = {
    1: ['control'], 2: ['gantry', 'trolley', 'spreader', 'bogies', 'container'], 3: ['bogies'], 4: ['gtps'],
    5: ['trolley'], 6: ['spreader'], 7: ['spreader', 'container'], 8: ['cps'], 9: ['flps'],
    10: ['ocr'], 11: ['cabin', 'cctv'], 12: ['network']
  };
  function setActiveParts(ids) {
    const s = new Set();
    ids.forEach(id => (partOfModule[id] || []).forEach(p => s.add(p)));
    state.activeParts = s;
    applyLook();
  }
  function selectModule(id, opts = {}) {
    state.activeModule = id;
    const m = modules.find(x => x.id === id); if (!m) return;
    setActiveParts([id]);
    const ambient = new Set();
    if (state.scenario === 'yard') [5, 6, 7, 8].forEach(x => ambient.add(x));
    if (state.scenario === 'truck') [4, 8, 10].forEach(x => ambient.add(x));
    if (state.scenario === 'train') [9, 10].forEach(x => ambient.add(x));
    if (state.scenario === 'safety') [4, 5, 6, 9, 11].forEach(x => ambient.add(x));
    ambient.add(m.effect);
    setEffects([...ambient]);
    if (opts.fly !== false && m.camera) flyTo(m.camera.pos, m.camera.target, 1000);
    crClock = performance.now();
  }

  function flyTo(pos, target, dur = 1100) {
    cameraTween = {
      t0: performance.now(), dur, ease: easeInOut,
      p0: camera.position.clone(), p1: V3(...pos),
      t0v: controls.target.clone(), t1v: V3(...target)
    };
  }

  /* ---------- scenario engine ---------- */
  async function runScenario(name) {
    killTweens(token);
    token = { alive: true };
    const tok = token;
    scenarioName = name; state.scenario = name;
    hooks.onScenario && hooks.onScenario(name, scenarios[name]);
    workerT0 = performance.now();
    if (effState.dyn[4]) effState.dyn[4].alert = false;
    if (name === 'free') {
      setStateVisual();
      setEffects([state.activeModule]);
      return;
    }
    const sc = scenarios[name];
    if (sc.camera) flyTo(sc.camera.pos, sc.camera.target, 1200);
    try {
      if (name === 'yard') await yardLoop(tok);
      else if (name === 'truck') await truckLoop(tok);
      else if (name === 'train') await trainLoop(tok);
      else if (name === 'safety') await safetyLoop(tok);
    } catch (e) { console.warn(e); }
  }
  async function step(tok, idx) { if (!tok.alive) return; hooks.onStep && hooks.onStep(idx); await wait(700, tok); }
  async function moveTrolley(to, dur, tok) { const from = state.trolleyZ; await tween(dur, t => { state.trolleyZ = lerp(from, to, t); }, easeInOut, tok); }
  async function moveHoist(to, dur, tok) { const from = state.hoistY; await tween(dur, t => { state.hoistY = lerp(from, to, t); }, easeInOut, tok); }
  async function moveGantry(to, dur, tok) { const from = state.gantryX; await tween(dur, t => { state.gantryX = lerp(from, to, t); }, easeInOut, tok); }
  async function moveTruck(to, dur, tok) { const from = state.truckX; await tween(dur, t => { state.truckX = lerp(from, to, t); }, easeInOut, tok); }
  async function moveTrain(to, dur, tok) { const from = state.trainX; await tween(dur, t => { state.trainX = lerp(from, to, t); }, easeInOut, tok); }
  function rotateTo(to, dur, tok) { const from = state.spreaderRot; return tween(dur, t => { state.spreaderRot = lerp(from, to, t); }, easeInOut, tok); }
  function setCarried(v) {
    if (v) state.carried = true;
    else { state.carried = false; state.containerPos.copy(activeContainer.position); }
  }
  function resetPose() { state.gantryX = 0; state.trolleyZ = 6.0; state.hoistY = HOIST_IDLE; state.spreaderRot = 0; }

  async function yardLoop(tok) {
    resetPose(); state.carried = false; state.attachTo = 'stack'; state.containerPos.set(STACK_PICK.x, STACK_PICK.centerY, STACK_PICK.z);
    setEffects([2, 3, 5, 6, 7, 8]); setActiveParts([2, 3, 5, 6, 7]); setStateVisual();
    while (tok.alive) {
      await step(tok, 0);
      setActiveParts([2, 3, 5, 6, 7]); await moveTrolley(STACK_PICK.z, 1200, tok);
      await step(tok, 1);
      await moveHoist(STACK_PICK.hoist, 1200, tok);
      await step(tok, 2); await wait(450, tok);
      await rotateTo(.045, 350, tok);
      setCarried(true);
      await moveHoist(HOIST_TRAVEL, 1300, tok);
      await step(tok, 3);
      await moveTrolley(STACK_PLACE.z, 1700, tok);
      await step(tok, 4);
      await moveHoist(STACK_PLACE.hoist, 1300, tok);
      await wait(300, tok);
      await rotateTo(0, 320, tok);
      setCarried(false); state.containerPos.set(STACK_PLACE.x, STACK_PLACE.centerY, STACK_PLACE.z); state.attachTo = 'stack';
      await moveHoist(13.6, 850, tok);
      await wait(650, tok);
      resetPose(); state.carried = false; state.attachTo = 'stack'; state.containerPos.set(STACK_PICK.x, STACK_PICK.centerY, STACK_PICK.z); setStateVisual();
      await wait(450, tok);
    }
  }
  async function truckLoop(tok) {
    resetPose(); state.truckX = -44; state.carried = false; state.attachTo = 'truck';
    setEffects([2, 4, 6, 7, 8, 10]); setActiveParts([2, 4, 7, 8, 10]); setStateVisual();
    while (tok.alive) {
      await step(tok, 0);
      state.truckX = -44; state.carried = false; state.attachTo = 'truck';
      await moveTruck(-TRUCK_LOCAL_X, 2200, tok);
      await step(tok, 1); await wait(450, tok);
      setActiveParts([1, 2, 3, 4, 7, 8, 10]); await moveTrolley(LANE_Z, 1500, tok);
      await step(tok, 2);
      await moveHoist(TRUCK_HOIST, 1600, tok);
      await step(tok, 3); await wait(350, tok);
      await rotateTo(.04, 320, tok);
      setCarried(true);
      await moveHoist(HOIST_TRAVEL, 1500, tok);
      await step(tok, 4);
      await moveTrolley(STACK_PLACE.z, 1800, tok);
      await moveHoist(STACK_PLACE.hoist, 1500, tok);
      await rotateTo(0, 320, tok);
      setCarried(false); state.attachTo = 'stack'; state.containerPos.set(STACK_PLACE.x, STACK_PLACE.centerY, STACK_PLACE.z);
      await moveHoist(13.6, 850, tok);
      await wait(750, tok);
      resetPose(); state.truckX = -44; state.carried = false; state.attachTo = 'truck'; setStateVisual();
      await wait(450, tok);
    }
  }
  async function trainLoop(tok) {
    resetPose(); state.trainX = 14; state.carried = false; state.attachTo = 'train';
    setEffects([2, 6, 7, 9, 10]); setActiveParts([2, 6, 7, 9, 10]); setStateVisual();
    while (tok.alive) {
      await step(tok, 0);
      state.trainX = 14; state.carried = false; state.attachTo = 'train';
      await moveTrain(-TRAIN_LOCAL_X, 2000, tok);
      await step(tok, 1); await wait(400, tok);
      setActiveParts([2, 3, 6, 7, 9, 10]); await moveTrolley(TRACK_Z, 1700, tok);
      await step(tok, 2);
      await moveHoist(TRAIN_HOIST, 1700, tok);
      await step(tok, 3);
      // F-TR multi-stage unlock confirmation
      await moveHoist(TRAIN_HOIST + .35, 380, tok); await wait(450, tok);
      await rotateTo(.10, 320, tok);
      setCarried(true);
      await moveHoist(HOIST_TRAVEL, 1600, tok);
      await step(tok, 4);
      await moveTrolley(STACK_PLACE.z, 1800, tok);
      await moveHoist(STACK_PLACE.hoist, 1600, tok);
      await rotateTo(0, 320, tok);
      setCarried(false); state.attachTo = 'stack'; state.containerPos.set(STACK_PLACE.x, STACK_PLACE.centerY, STACK_PLACE.z);
      await moveHoist(13.6, 850, tok);
      await wait(750, tok);
      resetPose(); state.trainX = 14; state.carried = false; state.attachTo = 'train'; setStateVisual();
      await wait(450, tok);
    }
  }
  async function safetyLoop(tok) {
    resetPose(); state.gantryX = -10; state.trolleyZ = 4; state.hoistY = HOIST_IDLE; state.carried = true; state.truckX = 0; state.trainX = 0;
    workerT0 = performance.now();
    setEffects([4, 5, 6, 8, 9, 11]); setActiveParts([4, 5, 6, 8, 9, 11]); setStateVisual();
    while (tok.alive) {
      workerT0 = performance.now();
      if (effState.dyn[4]) effState.dyn[4].alert = false;
      await step(tok, 0);
      await moveGantry(6, 5200, tok);
      await step(tok, 1); await wait(450, tok);
      if (effState.dyn[4]) effState.dyn[4].alert = true;
      await wait(1200, tok);
      await step(tok, 2); await wait(650, tok);
      await step(tok, 3); await wait(600, tok);
      await step(tok, 4); await wait(1300, tok);
      if (effState.dyn[4]) effState.dyn[4].alert = false;
      state.gantryX = -10; state.trolleyZ = 4; state.hoistY = HOIST_IDLE; state.spreaderRot = 0; setStateVisual(); await wait(400, tok);
    }
  }

  /* ---------- picking ---------- */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const active = pickers.filter(p => p.userData.grp && p.userData.grp.visible && p.parent && p.parent.visible);
    const hits = raycaster.intersectObjects(active, false);
    if (hits.length) return { moduleId: hits[0].object.userData.pickModule };
    return null;
  }

  /* ---------- public API ---------- */
  const api = {
    selectModule,
    runScenario,
    setViewMode(mode) { state.viewMode = mode; applyLook(); },
    setAutoRotate(v) { state.autoRotatePref = v; controls.autoRotate = v; },
    resetView() { flyTo([52, 34, 76], [0, 9, 5], 1000); },
    getModule(id) { return modules.find(m => m.id === id); },
    focusModule(id) { selectModule(id, { fly: true }); },
    stopScenario() { killTweens(token); token = { alive: true }; scenarioName = 'free'; state.scenario = 'free'; setEffects([state.activeModule]); },
    projectAnchors,
    setCamera(pos, target) { camera.position.set(...pos); controls.target.set(...target); controls.update(); },
    getState() { return state; },
    pickAt,
    setEffects(ids) { setEffects(ids || []); },
    setPaused(v) { if (paused && !v) { /* shift timers so tweens resume smoothly */ } paused = !!v; },
    stats() { let n = 0, c = 0, inst = 0; const by = {}; scene.traverse(o => { if (o.isMesh) { n++; if (o.castShadow) c++; let p = o; while (p.parent && !p.name && p.parent !== scene) p = p.parent; const k = p.name || p.type; by[k] = (by[k] || 0) + 1; } if (o.isInstancedMesh) inst++; }); return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, meshes: n, casters: c, inst, by }; },
    dispose() { renderer.dispose(); }
  };

  /* ---------- resize & composer ---------- */
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    composer && composer.setSize(w, h);
  }
  let composer = null; // direct rendering keeps frame time low on integrated / software GPUs
  window.addEventListener('resize', resize);
  const ro = new ResizeObserver(resize); ro.observe(stage);
  resize();

  camera.position.set(52, 34, 76); controls.target.set(0, 9, 5); controls.update();
  applyLook();
  setEffects([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  setActiveParts([2]);
  setStateVisual();

  let last = performance.now(), anchorsHook = hooks.onAnchors;
  function animate(now) {
    requestAnimationFrame(animate);
    if (!paused) for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      if (!tw.tok.alive) { tweens.splice(i, 1); tw.res(); continue; }
      const k = clamp((now - tw.t0) / tw.dur, 0, 1);
      if (!tw.isWait) tw.fn(tw.ease(k));
      if (k >= 1) { tweens.splice(i, 1); tw.res(); }
    }
    if (cameraTween && !paused) {
      const k = clamp((now - cameraTween.t0) / cameraTween.dur, 0, 1);
      const e = cameraTween.ease(k);
      camera.position.lerpVectors(cameraTween.p0, cameraTween.p1, e);
      controls.target.lerpVectors(cameraTween.t0v, cameraTween.t1v, e);
      if (k >= 1) cameraTween = null;
    }
    controls.update();
    setStateVisual(now);
    if (composer) composer.render(); else renderer.render(scene, camera);
    if (anchorsHook) anchorsHook(projectAnchors());
  }
  setStateVisual();
  requestAnimationFrame(animate);
  return api;
}
