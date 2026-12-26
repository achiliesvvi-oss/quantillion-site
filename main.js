// Quantillion: a dark gallery, one framed painting per chapter.
// The scene is measured in CSS pixels: at z = 0, one unit is one pixel, with the origin mid-screen.
import * as THREE from 'three';

// The one-file version carries its pictures and music inside itself (see bundle.mjs).
const asset = path => globalThis.ASSETS?.[path] ?? path;
const $ = s => document.querySelector(s), root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

// Moulding width (against the painting's height), wall-glow colour, brightness, and the finish it hangs in.
const HANG = {
  moneylender: { f: .15, tone: '#8a5a3c', gain: 1.02 },
  pacioli:     { f: .14, tone: '#55583c', gain: 1.25 },
  athens:      { f: .10, tone: '#a08c6c', gain: .92 },
  wave:        { f: .13, tone: '#7d8c92', gain: .86 },
  jatte:       { f: .11, tone: '#6f8058', gain: 1 },
  starry:      { f: .19, tone: '#3f5f9c', gain: 1 },
  cheat:       { f: .13, tone: '#8c4a2c', gain: 1.15 },
  astronomer:  { f: .20, tone: '#6e6638', gain: 1.6 },
  hunters:     { f: .12, tone: '#7e8a84', gain: .92 },
};
const FINISHES = [
  { color: [1, .63, .25], metalness: 1, roughness: .36, env: 1.15 },          // gilt
  { color: [.030, .024, .020], metalness: 0, roughness: .3, env: 1 },    // ebony
  { color: [.80, .74, .64], metalness: 1, roughness: .46, env: .85 },      // white gold
];

const chapters = [...document.querySelectorAll('.chapter')];
const N = chapters.length;

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('#gallery'), antialias: true, powerPreference: 'high-performance' }); }
catch { root.classList.remove('js'); }           // no WebGL: the plain page
if (renderer) start().catch(e => { console.error(e); root.classList.remove('js'); });

async function start() {
  renderer.setClearColor(0x090807);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), FOV = 26, camera = new THREE.PerspectiveCamera(FOV, 1, 10, 20000);
  scene.environment = roomLight();
  const key = new THREE.DirectionalLight(0xffdfb0, 1.5); key.position.set(0, 900, 700);
  scene.add(key, key.target);

  // ---------- textures ----------
  // Pictures are decoded off the main thread, so nothing stutters as they arrive. They stay top row first (no flipY).
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const picture = async (path, srgb = true) => {
    const img = new Image(); img.src = asset(path); await img.decode();
    let source = img;
    try { source = await createImageBitmap(img, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { /* use the image itself */ }
    const t = new THREE.Texture(source);
    t.flipY = false; t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true; renderer.initTexture(t); return t;
  };
  const [normalMap, cavity] = await Promise.all([picture('art/frame-normal.webp', false), picture('art/frame-cavity.webp')]);

  // ---------- the works ----------
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const works = chapters.map(el => {
    const name = el.dataset.work, hang = HANG[name], g = new THREE.Group();
    const w = { el, name, ...hang, group: g, level: 0, finish: 0, aspect: 1, hover: 0, pose: {} };
    w.canvas = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, lit: { value: 0 }, gain: { value: hang.gain }, eye: { value: new THREE.Vector2() }, aspect: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      // The painting keeps its own colours; the lamp above only falls off, and the frame throws a thin shadow inside its lip.
      fragmentShader: `uniform sampler2D map; uniform float lit,gain,aspect; uniform vec2 eye; varying vec2 vUv;
        void main(){
          vec3 c=texture2D(map,vec2(vUv.x,1.-vUv.y)).rgb*gain;
          vec2 q=(vUv-vec2(.5+eye.x*.12,.68+eye.y*.08))*vec2(min(aspect,1.4),1.);
          float lamp=mix(.62,1.06,exp(-dot(q,q)*1.5));
          float lip=smoothstep(0.,.045,1.-vUv.y)*smoothstep(0.,.018,vUv.x*aspect)*smoothstep(0.,.018,(1.-vUv.x)*aspect)*smoothstep(0.,.006,vUv.y);
          c=c*lamp*mix(.3,1.,lip)*vec3(1.,.975,.93)+vec3(.014,.012,.009)*exp(-dot(q,q)*9.);
          gl_FragColor=vec4(c*lit,1.);
          #include <colorspace_fragment>
        }`, toneMapped: false }));
    w.metal = new THREE.MeshStandardMaterial({ map: cavity, normalMap, normalScale: new THREE.Vector2(1.15, -1.15) });
    w.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { tone: { value: new THREE.Color(hang.tone) }, lit: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 tone; uniform float lit; varying vec2 vUv;
        void main(){ float a=pow(max(0.,1.-length(vUv)),2.2);
          float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
          gl_FragColor=vec4(max(vec3(0.),tone*a*.2*lit+n*.0012*step(.001,a)),1.); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    w.glow.renderOrder = -1;
    g.add(w.canvas, w.glow); g.visible = false; scene.add(g);
    return w;
  });

  function hangIt(w, t, level) {
    if (level <= w.level) return;
    const old = w.canvas.material.uniforms.map.value;
    w.canvas.material.uniforms.map.value = t; w.level = level; old?.dispose();
    if (!w.frame) {
      w.aspect = t.image.width / t.image.height;
      w.canvas.scale.set(w.aspect, 1, 1); w.canvas.material.uniforms.aspect.value = w.aspect;
      w.frame = new THREE.Mesh(moulding(w.aspect, 1, w.f), w.metal); w.group.add(w.frame);
      w.glow.scale.set(w.aspect * 2.6, 2.9, 1); w.glow.position.z = -.3;
      layout();
    }
    dirty = true;
  }
  const wanted = {};
  const fetchArt = (i, level) => {
    const w = works[i]; if (!w || w.level >= level) return Promise.resolve();
    return wanted[i + '/' + level] ??= picture(`art/${w.name}${level > 1 ? '' : '-sm'}.webp`).then(t => hangIt(w, t, level))
      .catch(() => { delete wanted[i + '/' + level]; });
  };

  // ---------- state ----------
  const linked = chapters.findIndex(c => '#' + c.id === location.hash);
  let at = Math.max(0, linked);
  const p = { v: at, d: 0, to: at }, over = { v: 0, d: 0, to: 0 }, near = { v: 0, d: 0, to: 0 };
  const intro = { on: true, go: false, t: 0, rate: 1, zoom: 1, lit: 0, rest: 0 };
  const look = { x: 0, y: 0, sx: 0, sy: 0 };
  let vw = 0, vh = 0, portrait = false, edge = 40, dirty = true;

  function spring(s, k, dt) {                       // critically damped, exact for any dt
    const x = s.v - s.to, e = Math.exp(-k * dt), c = s.d + k * x;
    s.v = s.to + (x + c * dt) * e; s.d = (s.d - k * c * dt) * e;
    if (Math.abs(s.v - s.to) < 1e-4 && Math.abs(s.d) < 1e-3) { s.v = s.to; s.d = 0; return false; }
    return true;
  }

  // ---------- layout ----------
  function resize() {
    vw = innerWidth; vh = innerHeight; portrait = vw < vh * .9;
    root.classList.toggle('portrait', portrait);
    edge = clamp(vw * .034, 22, 52);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh; camera.position.z = vh / 2 / Math.tan(FOV * Math.PI / 360); camera.updateProjectionMatrix();
    chapters.forEach(lines); layout();
  }

  // Break each paragraph into the lines it wraps to, so they can arrive one by one.
  function lines(ch) {
    let n = 0;
    ch.querySelectorAll('h1,h2,p').forEach(el => {
      el._html ??= el.innerHTML; el.innerHTML = el._html;
      const words = [];
      [...el.childNodes].forEach(node => {
        if (node.nodeType !== 3) return;
        const f = document.createDocumentFragment();
        node.textContent.split(/\s+/).filter(Boolean).forEach(t => { const s = document.createElement('span'); s.textContent = t; f.append(s, ' '); words.push(s); });
        node.replaceWith(f);
      });
      const rows = []; let y = null;
      words.forEach(s => { if (y === null || Math.abs(s.offsetTop - y) > 4) { rows.push([]); y = s.offsetTop; } rows.at(-1).push(s.textContent); });
      el.replaceChildren(...rows.map(r => { const s = document.createElement('span'); s.className = 'ln'; s.style.setProperty('--n', n++); s.textContent = r.join(' ') + ' '; return s; }));
    });
  }

  function layout() {
    if (!vw) return;
    works.forEach(w => {
      const ow = w.aspect + 2 * w.f, oh = 1 + 2 * w.f, text = w.el.offsetHeight;      // outer size, for a painting one unit tall
      const top = vh < 560 ? 62 : portrait ? 74 : 76;
      const bottom = vh - text - (portrait ? 28 + 74 : edge + 30);
      const width = portrait ? vw - 2 * edge : vw - 2 * edge - 250;
      const s = Math.max(60, Math.min((bottom - top) / oh, width / ow));
      const cx = portrait ? vw / 2 : Math.max(edge + ow * s / 2, Math.min(vw * .455, vw - edge - 250 - ow * s / 2));
      const cy = portrait ? (top + bottom) / 2 : top + oh * s / 2;
      w.stage = { x: cx - vw / 2, y: vh / 2 - cy, s };
      const ps = vw * .29 / ow;
      w.peek = { x: vw * .71 + ow * ps / 2 - vw / 2, y: vh / 2 - vh * (portrait ? 1.3 : .83) - oh * ps / 2, s: ps };
      w.box = { ow, oh };
    });
    // The whole wall: rows of equal height, as many rows as fill the screen best.
    const L = portrait ? 18 : edge + 10, gap = portrait ? 16 : 34, rowGap = portrait ? 32 : 48, T = 84, H = vh - T - (portrait ? 40 : 60);
    let best;
    for (let r = 1; r <= N; r++) {
      const rows = Array.from({ length: r }, (_, k) => works.slice(Math.round(k * N / r), Math.round((k + 1) * N / r)));
      const hs = rows.map(row => (vw - 2 * L - gap * (row.length - 1)) / row.reduce((a, w) => a + w.box.ow / w.box.oh, 0));
      const cap = (H - rowGap * (r - 1)) / r, h = hs.map(v => Math.min(v, cap));
      const area = rows.reduce((a, row, k) => a + row.reduce((b, w) => b + w.box.ow / w.box.oh * h[k] ** 2, 0), 0);
      if (!best || area > best.area) best = { area, rows, h };
    }
    let y = T + Math.max(0, (H - best.h.reduce((a, b) => a + b, 0) - rowGap * (best.rows.length - 1)) / 2);
    best.rows.forEach((row, k) => {
      const h = best.h[k], full = row.reduce((a, w) => a + w.box.ow / w.box.oh * h, 0) + gap * (row.length - 1);
      let x = (vw - full) / 2;
      row.forEach(w => {
        const wd = w.box.ow / w.box.oh * h;
        w.wall = { x: x + wd / 2 - vw / 2, y: vh / 2 - y - h / 2, s: h / w.box.oh };
        Object.assign(w.button.style, { left: x + 'px', top: y + 'px', width: wd + 'px', height: h + 'px' });
        x += wd + gap;
      });
      y += h + rowGap;
    });
    place(); dirty = true;
  }

  // The label and the "look closer" area sit against the painting on show.
  function place() {
    const w = works[at], { x, y, s } = w.stage, W = w.box.ow * s, H = w.box.oh * s, l = x + vw / 2 - W / 2, t = vh / 2 - y - H / 2;
    Object.assign($('#lean').style, near.to ? { left: 0, top: 0, width: '100%', height: '100%' } : { left: l + 'px', top: t + 'px', width: W + 'px', height: H + 'px' });
    const cap = $('#caption');
    cap.style.transform = portrait ? `translate(${Math.max(edge, l)}px,${t + H + 14}px)` : `translate(${l + W + 26}px,${t + H - cap.offsetHeight - 4}px)`;
  }

  // ---------- where a work hangs, by how far it is from the one on show ----------
  function pose(w, d, out) {
    const a = w.stage, b = w.peek;
    if (d >= 0) {
      const t = ease(Math.min(d, 1)), u = Math.max(0, d - 1);
      out.s = Math.exp(mix(Math.log(a.s), Math.log(b.s), t));
      out.x = mix(a.x, b.x, t) + Math.sin(Math.PI * t) * vw * .05 + u * vw * .12;
      out.y = mix(a.y, b.y, t) - u * vh * .6;
      out.z = -Math.sin(Math.PI * t) * 60; out.ry = -.3 * Math.sin(Math.PI * t); out.rx = 0;
      out.lit = d <= 1 ? mix(1, .2, Math.sqrt(t)) : .2 * Math.max(0, 1 - u * 1.4);
    } else {
      const t = Math.min(-d, 1.3);
      out.s = a.s * (1 - .12 * t);
      out.x = a.x - ease(Math.min(t, 1)) * vw * .3 - Math.max(0, t - 1) * vw; out.y = a.y + ease(Math.min(t, 1)) * vh * 1.05;
      out.z = 0; out.ry = .35 * t; out.rx = -.2 * t; out.lit = Math.max(0, 1 - t * .9);
    }
    return out;
  }

  // ---------- frame loop ----------
  let last = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
    if (intro.go) opening(Math.min(dt, 1 / 30));
    let moving = spring(p, 4.2, dt) | spring(over, 4, dt) | spring(near, 4.6, dt);
    const f = 1 - Math.exp(-dt * 5);
    for (const o of [pointer, look]) {
      o.sx += (o.x - o.sx) * f; o.sy += (o.y - o.sy) * f;
      if (Math.abs(o.x - o.sx) + Math.abs(o.y - o.sy) > .0008) moving = 1;
    }
    works.forEach(w => { const h = w.hot ? 1 : 0; if (Math.abs(h - w.hover) > .003) { w.hover += (h - w.hover) * f; moving = 1; } });
    if (!moving && !dirty && !intro.on) return;
    dirty = false;

    const O = over.v, Z = near.v;
    key.position.set(pointer.sx * 500, 900, 700);
    works.forEach((w, i) => {
      const q = pose(w, i - p.v, w.pose), g = w.group;
      let { x, y, s, z, rx, ry, lit } = q;
      const still = Math.max(0, 1 - Math.abs(i - p.v));
      if (O > .001) {
        x = mix(x, w.wall.x, O); y = mix(y, w.wall.y, O); s = Math.exp(mix(Math.log(s), Math.log(w.wall.s), O)) * (1 + .03 * w.hover * O);
        z *= 1 - O; rx *= 1 - O; ry *= 1 - O; lit = mix(lit, .72 + .28 * w.hover, O);
      }
      const amt = still * (1 - O) * (1 - Z);
      ry += pointer.sx * .055 * amt + .025 * amt; rx += -pointer.sy * .035 * amt;
      if (Z > .001 && i === at) {                    // leaning in: larger, and following the pointer
        const S = Math.max(w.stage.s * 2.3, vw * 1.25 / w.aspect), sc = Math.exp(mix(Math.log(s), Math.log(S), Z));
        const mx = Math.max(0, w.aspect * S - vw * .9) / 2, my = Math.max(0, S - vh * .9) / 2;
        x = mix(x, -look.sx * mx, Z); y = mix(y, -look.sy * my, Z); s = sc;
      } else if (Z > .001) lit *= 1 - Z;
      if (intro.on && i === at) {                    // the opening: close on the hands, then back to the wall
        const S = Math.max(vw / w.aspect / .5, vh / .5), t = intro.zoom, F = at === 0 ? [.40, .66] : [.5, .5];
        const sc = Math.exp(mix(Math.log(s), Math.log(S), t));
        // keep the focal point travelling in step with the zoom
        const k = (S - s) ? (sc - s) / (S - s) : 0;
        x = mix(x, -(F[0] - .5) * w.aspect * S, k); y = mix(y, (F[1] - .5) * S, k); s = sc; ry *= 1 - t; rx *= 1 - t; lit *= intro.lit;
      } else if (intro.on) lit *= intro.rest;
      g.visible = !!w.frame && lit > .004 && Math.abs(y) < vh * 1.6 + s;
      if (!g.visible) return;
      g.position.set(x, y, z); g.rotation.set(rx, ry, 0); g.scale.setScalar(s);
      w.canvas.material.uniforms.lit.value = lit; w.canvas.material.uniforms.eye.value.set(pointer.sx, pointer.sy);
      const fin = FINISHES[w.finish];
      w.metal.color.setRGB(...fin.color).multiplyScalar(lit); w.metal.metalness = fin.metalness; w.metal.roughness = fin.roughness;
      w.metal.envMapIntensity = fin.env * (fin.metalness ? 1 : lit);
      w.glow.material.uniforms.lit.value = lit * (1 - .6 * O) * (1 - Z);
    });
    renderer.render(scene, camera);
  }
  const jump = () => { if (!calm.matches) return; for (const s of [p, over, near]) { s.v = s.to; s.d = 0; } const c = $('#gallery'); c.classList.add('dip'); setTimeout(() => c.classList.remove('dip'), 120); };

  // ---------- moving through it ----------
  const cap = $('#caption'), hint = $('#hint');
  function show() {
    chapters.forEach((c, i) => c.classList.toggle('on', i === at));
    [...$('#rail').children].forEach((b, i) => i === at ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'));
    const { title, by } = chapters[at].dataset;
    cap.classList.remove('on'); clearTimeout(show.t);
    show.t = setTimeout(() => { cap.children[0].textContent = title; cap.children[1].textContent = by; place(); cap.classList.add('on'); }, calm.matches ? 0 : 420);
    hint.classList.toggle('on', at < N - 1 && !portrait);
    $('#lean').setAttribute('aria-label', `Look closer at ${title}`);
    place();
    fetchArt(at, 1); fetchArt(at + 1, 1); fetchArt(at - 1, 1);
    clearTimeout(show.big);                          // the large versions wait until everything has come to rest
    show.big = setTimeout(async () => { const i = at; await fetchArt(i, 2); if (i === at) await fetchArt(i + 1, 2); for (let k = 0; k < N; k++) await fetchArt(k, 1); }, 1500);
  }
  function go(i, push = true) {
    i = clamp(i, 0, N - 1); lean(false); wall(false);
    if (i === at) return;
    at = p.to = i; jump(); show();
    if (push) try { history.replaceState(null, '', '#' + chapters[i].id); } catch { /* some viewers refuse this for local files */ }
  }
  function lean(on) {
    if (!!near.to === on) return;
    near.to = on ? 1 : 0; root.classList.toggle('near', on); $('#lean').setAttribute('aria-pressed', on);
    if (on) fetchArt(at, 2);
    jump(); place(); dirty = true;
  }
  function wall(on) {
    if (!!over.to === on) return;
    if (on) lean(false);
    over.to = on ? 1 : 0; root.classList.toggle('wall', on);
    const b = $('#all'); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Back' : 'See them all';
    works.forEach((w, i) => { w.hot = false; if (on) fetchArt(i, 1); });
    jump(); dirty = true;
  }

  chapters.forEach((c, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<i></i><span></span>';
    b.lastChild.textContent = c.dataset.rail; b.onclick = () => go(i); $('#rail').append(b);
    const k = works[i].button = document.createElement('button'); k.type = 'button'; k.append(document.createElement('span'));
    k.firstChild.textContent = c.dataset.title; k.onclick = () => { go(i); wall(false); };
    k.onpointerenter = k.onfocus = () => { works[i].hot = true; dirty = true; };
    k.onpointerleave = k.onblur = () => { works[i].hot = false; dirty = true; };
    $('#wall').append(k);
  });
  $('#mark').onclick = e => { e.preventDefault(); go(0); };
  $('#all').onclick = () => wall(!over.to);
  $('#reframe').onclick = () => { const w = works[chapters.findIndex(c => c.contains($('#reframe')))]; w.finish = (w.finish + 1) % FINISHES.length; dirty = true; };
  addEventListener('hashchange', () => { const i = chapters.findIndex(c => '#' + c.id === location.hash); if (i >= 0) go(i, false); });

  // One flick of the wheel or trackpad is one step; its tail of inertia is ignored.
  const wh = { t: 0, step: 0, acc: 0, fresh: true, last: 0 };
  addEventListener('wheel', e => {
    if (e.ctrlKey) return;
    e.preventDefault();
    if (intro.on) { intro.rate = 4; return; }
    if (over.to) return;
    const now = performance.now(), d = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 30 : 1), m = Math.abs(d);
    if (now - wh.t > 160) { wh.fresh = true; wh.acc = 0; }
    else if (!wh.fresh && now - wh.step > 750 && (m > wh.last * 1.4 + 4 || (now - wh.step > 1300 && m > 60))) { wh.fresh = true; wh.acc = 0; }
    wh.t = now; wh.last = m;
    if (!wh.fresh || now - wh.step < 650) return;
    wh.acc += d;
    if (Math.abs(wh.acc) > 24) { wh.fresh = false; wh.step = now; near.to ? lean(false) : go(at + Math.sign(wh.acc)); wh.acc = 0; }
  }, { passive: false });

  addEventListener('keydown', e => {
    if (intro.on) { intro.rate = 4; return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const onButton = e.target.closest?.('button,a');
    if (e.key === 'Escape') { lean(false); wall(false); return; }
    if (over.to || (e.key === ' ' && onButton)) return;
    const step = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ' ': e.shiftKey ? -1 : 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 }[e.key];
    if (step) { e.preventDefault(); go(at + step); }
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(N - 1);
  });

  let touch = null, swiped = 0;
  addEventListener('pointerdown', e => { if (intro.on) intro.rate = 4; if (e.pointerType !== 'mouse') touch = { x: e.clientX, y: e.clientY, lx: look.x, ly: look.y }; });
  addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') {
      pointer.x = look.x = e.clientX / vw * 2 - 1; pointer.y = look.y = 1 - e.clientY / vh * 2;
    } else if (touch && near.to) {
      look.x = clamp(touch.lx - (e.clientX - touch.x) / vw * 2, -1, 1); look.y = clamp(touch.ly + (e.clientY - touch.y) / vh * 2, -1, 1);
      if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > 10) swiped = performance.now();
    }
  });
  addEventListener('pointerup', e => {
    if (!touch) return;
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y; touch = null;
    if (intro.on || near.to || over.to) return;
    const d = Math.abs(dy) > Math.abs(dx) ? dy : dx;
    if (Math.abs(d) > 36) { swiped = performance.now(); go(at - Math.sign(d)); }
  });
  addEventListener('pointercancel', () => { touch = null; });
  $('#lean').onclick = e => {
    if (performance.now() - swiped < 350) return;
    if (!near.to && e.detail) { look.x = clamp((e.clientX - vw / 2 - works[at].stage.x) / (works[at].stage.s * works[at].aspect / 2), -1, 1); look.y = clamp((vh / 2 - e.clientY - works[at].stage.y) / (works[at].stage.s / 2), -1, 1); }
    lean(!near.to);
  };

  // ---------- music ----------
  let audio, fade;
  $('#music').onclick = () => {
    const b = $('#music');
    if (!audio) {
      audio = new Audio(asset('music/aria.m4a')); audio.loop = true; audio.volume = 0;
      audio.ontimeupdate = () => b.style.setProperty('--at', audio.currentTime / audio.duration || 0);
    }
    const on = b.getAttribute('aria-pressed') !== 'true', to = on ? .6 : 0;
    b.setAttribute('aria-pressed', on);
    if (on) audio.play().catch(() => b.setAttribute('aria-pressed', false));
    clearInterval(fade);
    fade = setInterval(() => {
      audio.volume = clamp(audio.volume + Math.sign(to - audio.volume) * .03, 0, 1);
      if (Math.abs(audio.volume - to) < .031) { audio.volume = to; clearInterval(fade); if (!on) audio.pause(); }
    }, 40);
  };

  // ---------- the opening ----------
  // One movement, run by the frame loop: the lamp comes up on the hands, then the view draws back while the name
  // travels to its corner, and the words arrive as it settles. Any scroll, key or tap hurries it along.
  const mark = $('#mark'), quick = root.classList.contains('quick'), from = { x: 0, y: 0, k: 1 };
  const part = (t, a, b) => ease(clamp((t - a) / (b - a), 0, 1));
  function opening(dt) {
    const t = intro.t += dt * intro.rate;
    if (quick) { intro.zoom = 0; intro.lit = intro.rest = calm.matches ? 1 : part(t, 0, .7); }
    else {
      const e = part(t, .5, 3.1);
      intro.lit = part(t, 0, 1); intro.zoom = 1 - e; intro.rest = part(t, 2.5, 3.4);
      mark.style.transform = e < 1 ? `translate(${from.x * (1 - e)}px,${from.y * (1 - e)}px) scale(${mix(from.k, 1, e)})` : '';
    }
    if (t > (quick ? .15 : 2.6) && !root.classList.contains('ready')) { root.classList.add('ready'); show(); }
    if (t > (quick ? .7 : 3.4)) { intro.on = intro.go = false; dirty = true; }
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await Promise.race([document.fonts.ready, wait(2500)]);
  resize(); addEventListener('resize', resize);
  await Promise.race([Promise.all([fetchArt(at, 1), fetchArt(at + 1, 1), fetchArt(at, 2), wait(quick ? 0 : Math.max(0, 1300 - performance.now()))]), wait(12000)]);
  if (!quick) {                                      // take over the name from the style sheet, exactly where it stands
    const a = mark.getBoundingClientRect(); root.classList.add('led');
    const b = mark.getBoundingClientRect(); from.k = a.width / b.width;
    from.x = a.left - b.left; from.y = a.top + a.height / 2 - b.top - b.height / 2;
    mark.style.transform = `translate(${from.x}px,${from.y}px) scale(${from.k})`;
  }
  renderer.compile(scene, camera);
  intro.lit = intro.rest = .01; requestAnimationFrame(tick);   // draw everything once, all but dark, so the first real frame is ready
  await wait(120);
  intro.go = true;

  // ---------- making things ----------
  // A mitred moulding round a w by h opening, f wide: a sight lip, a sanded flat, beads, a deep cove and a roped edge.
  function moulding(w, h, f) {
    const key = [[0, 0], [0, .1], [.05, .17], [.1, .14], [.115, .11], [.28, .13], [.295, .17], [.32, .2], [.345, .17], [.37, .17], [.42, .19], [.5, .26], [.6, .36], [.7, .46], [.8, .54], [.88, .58], [.905, .6], [.925, .66], [.955, .7], [.985, .66], [1, .56], [1.0001, -.1]];
    const pos = [], nor = [], uv = [], idx = [];
    // each side: which way it runs, which way is outward
    for (const [ax, ay, ox, oy, half, out] of [[1, 0, 0, 1, w / 2, h / 2], [0, -1, 1, 0, h / 2, w / 2], [-1, 0, 0, -1, w / 2, h / 2], [0, 1, -1, 0, h / 2, w / 2]]) {
      for (let j = 0; j < key.length - 1; j++) {
        const slope = j => { const a = key[Math.max(0, j)], b = key[Math.min(key.length - 1, j + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
        const n0 = slope(j), base = pos.length / 3;
        for (const e of [0, 1]) {
          const [t, z] = key[j + e], m = slope(e ? j + 1 : j - 1);
          // soften the shading between gentle bends, keep the sharp arrises
          const soft = n0[0] * m[0] + n0[1] * m[1] > .6 && j + e > 0 && j + e < key.length - 1, nx = soft ? n0[0] + m[0] : n0[0], nz = soft ? n0[1] + m[1] : n0[1], nl = Math.hypot(nx, nz);
          for (const s of [-1, 1]) {
            const along = s * (half + t * f), o = out + t * f;
            pos.push(ax * along + ox * o, ay * along + oy * o, z * f);
            nor.push(ox * nx / nl, oy * nx / nl, nz / nl);
            uv.push(along / (2 * f) + .25, t);
          }
        }
        idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    return g;
  }

  // What the gold reflects: a dark room, a warm track of lamps overhead, a little light off the floor and sides.
  function roomLight() {
    const room = new THREE.Scene(), box = new THREE.BoxGeometry();
    const panel = (r, g, b, k, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(r * k, g * k, b * k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); room.add(m); };
    panel(1, .8, .55, .2, 0, 0, 0, 24, 24, 24);
    panel(1, .84, .62, 9, 0, 9, 5, 12, .3, 4);
    panel(1, .86, .68, 3.5, 0, 6, 11, 9, 2, .3);
    panel(1, .78, .52, 4.2, -11, 2, 4, .3, 5, 6);
    panel(1, .78, .52, 3, 11, 1, 5, .3, 5, 5);
    panel(1, .66, .40, .5, 0, -10, 6, 14, .3, 8);
    const gen = new THREE.PMREMGenerator(renderer), t = gen.fromScene(room, .02).texture; gen.dispose(); return t;
  }
}
