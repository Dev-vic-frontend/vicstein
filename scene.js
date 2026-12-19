import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const P = window.PROJECTS;
const $ = id => document.getElementById(id);
const touch = matchMedia('(pointer:coarse)').matches;
const mobile = matchMedia('(max-width:760px)').matches || touch;
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bell = (p, a, b) => { const m = (a + b) / 2, h = (b - a) / 2; return clamp(1 - Math.abs(p - m) / h, 0, 1); };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
/* fixed random numbers, so the wall looks the same on every visit */
let seed = 7; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- renderer ---------- */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const BG = new THREE.Color(0x0b0709);
scene.background = BG.clone();
scene.fog = new THREE.Fog(BG.clone(), 8, 44);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, .1, 200);

/* each project's colour mood */
const MOOD = P.map(p => ({ accent: new THREE.Color(p.color), dark: new THREE.Color(p.mood[0]), glow: new THREE.Color(p.mood[1]) }));

/* ---------- loading: only the website pages hold the loader; the rest streams in after ---------- */
const manager = new THREE.LoadingManager();
let loaded = false, shownAt = 0;
const finish = () => { if (loaded) return; loaded = true; shownAt = performance.now(); $('loader').classList.add('done'); document.body.classList.add('ready'); };
manager.onLoad = finish; setTimeout(finish, 5000);
const tl = new THREE.TextureLoader(manager), tlLate = new THREE.TextureLoader();
const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const prep = t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

/* ---------- textures that move ---------- */
const SCREEN_ASPECT = 1.6;
const PAGE = P.map(p => ({ tex: prep(tl.load('img/' + p.id + '-page.jpg')), frac: Math.min(1, (720 / SCREEN_ASPECT) / p.pageH) }));
const scrollers = [];   // a window sliding down a whole website, like a screen recording
function scrollingTex(k, phase) {
  const t = PAGE[k].tex.clone();
  t.repeat.set(1, PAGE[k].frac); t.offset.set(0, 1 - PAGE[k].frac);
  scrollers.push({ t, range: 1 - PAGE[k].frac, phase, period: 7 + (1 / PAGE[k].frac) * 2.5 });
  return t;
}
const pans = [];        // a slow drift across a still, for variety
function panTex(src, phase, zoom = .8) {
  const t = src.clone(); t.repeat.set(zoom, zoom);
  pans.push({ t, phase, room: 1 - zoom });
  return t;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glowTex = canvasTex(256, 256, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});

/* ---------- materials: every one is tinted with its project's mood and dimmed when off-stage ---------- */
const ALLMATS = [];
function screenMat(k, map, kind) {
  const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  const tint = new THREE.Color(1, 1, 1).lerp(MOOD[k].glow, kind === 'panel' ? 0 : .16);
  m.userData = { proj: k, tint, b: 0, kind };
  ALLMATS.push(m); return m;
}
const VARIANTS = 4;
const PAGEMAT = P.map((p, k) => Array.from({ length: VARIANTS }, (_, v) => screenMat(k, scrollingTex(k, v / VARIANTS + k * .13), 'page')));
/* stills and phone views load after the first frame */
const STILL_IDS = { telltale: ['1', '2'], studybuddy: ['1', '3'], diabetes: ['0', '1'], waiting: ['0', '1'], genscope: ['0', '1'] };
const STILLMAT = P.map((p, k) => STILL_IDS[p.id].flatMap((s, j) => {
  const src = prep(tlLate.load(`img/${p.id}-${s}.jpg`));
  return [0, 1].map(v => screenMat(k, panTex(src, j * .37 + v * .5 + k * .11), 'still'));
}));
const PHONEMAT = P.map((p, k) => {
  const src = prep(tlLate.load(`img/${p.id}-m.jpg`));
  return [0, 1].map(v => { const t = src.clone(); t.repeat.set(1, .55); scrollers.push({ t, range: .45, phase: v * .5 + k * .2, period: 11 }); return screenMat(k, t, 'phone'); });
});
/* light panels: abstract colour fields in the project's mood, so mostly-white sites still make a rich wall */
const PANELMAT = P.map((p, k) => [0, 1].map(v => screenMat(k, canvasTex(256, 160, (g, w, h) => {
  const d = '#' + MOOD[k].dark.getHexString(), gl = '#' + MOOD[k].glow.getHexString(), ac = p.color;
  g.fillStyle = d; g.fillRect(0, 0, w, h);
  const blob = (x, y, r, c, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = 1; };
  if (v === 0) { blob(w * .25, h * .75, w * .7, gl, .75); blob(w * .85, h * .2, w * .5, ac, .65); }
  else { const lg = g.createLinearGradient(0, 0, w, h); lg.addColorStop(0, ac); lg.addColorStop(.55, d); lg.addColorStop(1, gl); g.globalAlpha = .7; g.fillStyle = lg; g.fillRect(0, 0, w, h); g.globalAlpha = 1; blob(w * .6, h * .5, w * .35, '#ffffff', .18); }
  g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '500 11px monospace'; g.fillText(String(k + 1).padStart(2, '0') + ' / ' + p.cat.toUpperCase(), 14, h - 14);
}), 'panel')));
const FRAMEMAT = P.map((p, k) => new THREE.MeshBasicMaterial({ color: MOOD[k].dark.clone().lerp(MOOD[k].accent, .3), toneMapped: false }));

/* ---------- the room: a tall round shaft lined with screens ---------- */
const WR = mobile ? 8 : 9;
const SH = mobile ? 1.9 : 2.1, SW = SH * SCREEN_ASPECT, GAP = .6;
const ROWS = mobile ? 10 : 12;
const TOP = 1 + ROWS * (SH + GAP);
const PER_RING = Math.floor((2 * Math.PI * WR) / (SW + .75));
const wall = new THREE.Group(); scene.add(wall);
const shellMat = new THREE.MeshBasicMaterial({ color: 0x170c11, side: THREE.BackSide });
const shell = new THREE.Mesh(new THREE.CylinderGeometry(WR + .15, WR + .15, TOP + 4, 64, 1, true), shellMat);
shell.position.y = (TOP + 4) / 2 - .5; scene.add(shell);
const GEO = { land: new THREE.PlaneGeometry(SW, SH), phone: new THREE.PlaneGeometry(SH * .47, SH) };
const FGEO = { land: new THREE.PlaneGeometry(SW + .09, SH + .09), phone: new THREE.PlaneGeometry(SH * .47 + .09, SH + .09) };
const wallScreens = [];
const SECTOR = k => k * Math.PI * 2 / P.length;
const pick = a => a[Math.floor(rnd() * a.length)];
for (let c = 0; c < PER_RING; c++) {
  const th = c / PER_RING * Math.PI * 2;
  const k = Math.round(th / (Math.PI * 2 / P.length)) % P.length;
  for (let r = 0; r < ROWS; r++) {
    const a = th + (r % 2) * (Math.PI / PER_RING);
    const y = 1 + SH / 2 + r * (SH + GAP);
    const roll = rnd();
    const kind = roll < .52 ? 'page' : roll < .72 ? 'still' : roll < .84 ? 'phone' : 'panel';
    const mat = kind === 'page' ? PAGEMAT[k][(c + r * 3) % VARIANTS] : kind === 'still' ? pick(STILLMAT[k]) : kind === 'phone' ? pick(PHONEMAT[k]) : pick(PANELMAT[k]);
    const shape = kind === 'phone' ? 'phone' : 'land';
    const m = new THREE.Mesh(GEO[shape], mat);
    const frame = new THREE.Mesh(FGEO[shape], FRAMEMAT[k]); frame.position.z = -.015; m.add(frame);
    const s = kind === 'phone' ? 1 : .88 + rnd() * .22, inset = rnd() * .22;
    const rr = WR - inset;
    m.position.set(Math.sin(a) * rr, y + (rnd() - .5) * .2, -Math.cos(a) * rr);
    m.lookAt(0, m.position.y, 0);
    m.rotateZ((rnd() - .5) * .05);
    m.scale.setScalar(s);
    m.userData = { proj: k, kind, s, home: m.position.clone(), lift: 0 };
    wall.add(m); wallScreens.push(m);
  }
}
/* glowing floor */
const floorTex = canvasTex(512, 512, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, '#2f5cff'); r.addColorStop(.45, '#1d44dc'); r.addColorStop(.8, '#0f2a9e'); r.addColorStop(1, '#081452');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
const floor = new THREE.Mesh(new THREE.CircleGeometry(WR + .2, 96), new THREE.MeshBasicMaterial({ map: floorTex, toneMapped: false, fog: false }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
/* the featured screen's colour spilling onto the floor */
const spill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0, toneMapped: false }));
spill.rotation.x = -Math.PI / 2; spill.scale.set(9, 5.5, 1); spill.position.y = .02; scene.add(spill);

/* drifting dust */
{
  const n = mobile ? 260 : 600, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * (WR - .6); pos[i * 3] = Math.sin(a) * r; pos[i * 3 + 1] = Math.random() * TOP; pos[i * 3 + 2] = Math.cos(a) * r; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbcd0ff, size: .04, transparent: true, opacity: .65, depthWrite: false })));
}

/* ---------- the featured screen above the person, with a striped wipe between projects ---------- */
const FW = mobile ? 4.2 : 5.6, FH = FW / SCREEN_ASPECT, FY = mobile ? 4.4 : 4.5, FZ = -2.4;
const feat = new THREE.Group(); feat.position.set(0, FY, FZ); scene.add(feat);
const featGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x3d6bff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: .28 }));
featGlow.scale.set(FW * 1.9, FH * 2.3, 1); featGlow.position.z = -.3; feat.add(featGlow);
const featBorder = new THREE.Mesh(new THREE.PlaneGeometry(FW + .1, FH + .1), new THREE.MeshBasicMaterial({ color: 0x3d6bff, fog: false, toneMapped: false }));
featBorder.position.z = -.02; feat.add(featBorder);
const FEATTEX = P.map((p, k) => scrollingTex(k, .05));
const STRIPS = 12, strips = [];
for (let i = 0; i < STRIPS; i++) {
  const g = new THREE.PlaneGeometry(FW / STRIPS + .002, FH);
  const uv = g.attributes.uv;
  for (let j = 0; j < uv.count; j++) uv.setX(j, (i + uv.getX(j)) / STRIPS);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: FEATTEX[0], color: 0xe6e6e6, fog: false, toneMapped: false, side: THREE.DoubleSide }));
  m.position.x = -FW / 2 + (i + .5) * FW / STRIPS;
  m.userData = { start: -1, next: 0 };
  feat.add(m); strips.push(m);
}
/* a faint reflection of the featured screen on the floor */
const reflGeo = new THREE.PlaneGeometry(FW, 3.2);
{ const uv = reflGeo.attributes.uv; for (let j = 0; j < uv.count; j++) uv.setY(j, 1 - uv.getY(j)); }
const reflFade = canvasTex(4, 128, (g, w, h) => { const lg = g.createLinearGradient(0, 0, 0, h); lg.addColorStop(0, '#000'); lg.addColorStop(1, '#fff'); g.fillStyle = lg; g.fillRect(0, 0, w, h); });
const refl = new THREE.Mesh(reflGeo, new THREE.MeshBasicMaterial({ map: FEATTEX[0], alphaMap: reflFade, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
refl.rotation.x = -Math.PI / 2; refl.position.set(0, .015, FZ + 1.6); scene.add(refl);

/* ---------- lights ---------- */
const hemi = new THREE.HemisphereLight(0x8fa8ff, 0x1a2a80, .5); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(0, 7, -7); scene.add(key);          // from the screen: rims the figure
const screenLight = new THREE.PointLight(0xffffff, 0, 9, 1.4); screenLight.position.set(0, FY - .8, FZ + 1); scene.add(screenLight);
const under = new THREE.PointLight(0x3d6bff, 2.2, 5, 1.6); under.position.set(0, .4, .6); scene.add(under);

/* ---------- the person: a faceless figure in a long coat ---------- */
const figure = new THREE.Group(); figure.position.set(0, 0, .4); figure.rotation.y = Math.PI; scene.add(figure);
const blob = new THREE.Mesh(new THREE.CircleGeometry(.6, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .5, fog: false }));
blob.rotation.x = -Math.PI / 2; blob.scale.y = .55; blob.position.y = .01; scene.add(blob);

let mixer = null;
const acts = {}, bones = {};
function silhouetteFallback() {
  const t = canvasTex(256, 560, (g) => {
    g.fillStyle = '#07080c';
    g.fill(new Path2D('M128 14 C150 14 162 32 162 54 C162 74 152 88 142 94 L146 106 C176 112 198 124 204 150 L214 262 C216 282 210 298 202 300 L196 300 L198 440 C198 452 190 458 182 458 L168 458 L166 540 C166 550 158 556 146 556 L136 556 L134 470 L122 470 L120 556 L110 556 C98 556 90 550 90 540 L88 458 L74 458 C66 458 58 452 58 440 L60 300 L54 300 C46 298 40 282 42 262 L52 150 C58 124 80 112 110 106 L114 94 C104 88 94 74 94 54 C94 32 106 14 128 14 Z'));
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(.85, 1.86), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false }));
  m.position.y = .93; m.rotation.y = Math.PI; figure.add(m);
}
const cloth = new THREE.MeshStandardMaterial({ color: 0x0a0b10, roughness: .82, metalness: .06, side: THREE.DoubleSide });
const skin = new THREE.MeshStandardMaterial({ color: 0x07080c, roughness: .7, metalness: .1 });

/* A coat built to fit the rig: rings from collar to mid-calf, the top following the spine,
   the skirt following both legs part-way so it swings when he walks. */
function addCoat(body) {
  const sk = body.skeleton, bindInv = body.bindMatrix.clone().invert();
  const idx = n => sk.bones.findIndex(b => b.name.replace(/^mixamorig:?/, '') === n);
  const at = n => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[idx(n)]).invert()).applyMatrix4(bindInv);
  const hips = at('Hips'), neck = at('Neck'), la = at('LeftArm'), ra = at('RightArm'), knee = at('LeftLeg'), foot = at('LeftFoot');
  const up = neck.clone().sub(hips).normalize();
  const left = la.clone().sub(ra); left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up).normalize();
  const L = neck.distanceTo(hips), W = la.distanceTo(ra) / 2;
  const h = v => v.clone().sub(hips).dot(up);
  const hS = h(la), hK = h(knee), hF = h(foot), hem = hK + (hF - hK) * .62;
  const RINGS = [
    [L * 1.0, W * .30, W * .28, 0],
    [hS + L * .03, W * .92, W * .44, 0],
    [hS - L * .14, W * 1.0, W * .5, .01],
    [L * .42, W * .84, W * .47, .01],
    [0, W * .9, W * .52, 0],
    [hK * .5, W * 1.0, W * .58, -.01],
    [hK, W * 1.08, W * .62, -.02],
    [hem, W * 1.16, W * .66, -.03]];
  const SEG = 32, pos = [], si = [], sw = [], ix = [];
  const B = n => idx(n);
  for (let r = 0; r < RINGS.length; r++) {
    const [hh, a, b, f] = RINGS[r];
    for (let s = 0; s < SEG; s++) {
      const t = s / SEG * Math.PI * 2, cx = Math.sin(t), cz = Math.cos(t);     // sin: side (left +), cos: front
      const v = hips.clone().addScaledVector(up, hh).addScaledVector(left, cx * a).addScaledVector(fwd, cz * b + f * L);
      pos.push(v.x, v.y, v.z);
      const w = {};
      const add = (n, x) => { if (x > 0) w[n] = (w[n] || 0) + x; };
      if (hh >= L * .3) {
        const u = clamp((hh - L * .3) / (L * .7), 0, 1);
        add('Spine1', 1 - u); add('Spine2', u);
        if (r <= 1) { const side = Math.max(0, Math.abs(cx)) ** 2 * .45 * (r === 1 ? 1 : 0); add(cx > 0 ? 'LeftShoulder' : 'RightShoulder', side); add('Neck', r === 0 ? .5 : 0); }
      } else if (hh >= 0) { const u = hh / (L * .3); add('Spine', u); add('Hips', 1 - u); }
      else {
        const u = clamp(hh / hem, 0, 1) * .78;
        add('LeftUpLeg', u * (.5 + .5 * cx)); add('RightUpLeg', u * (.5 - .5 * cx)); add('Hips', 1 - u);
      }
      const top = Object.entries(w).filter(([n]) => B(n) >= 0).sort((x, y) => y[1] - x[1]).slice(0, 4);
      const sum = top.reduce((q, e) => q + e[1], 0) || 1;
      for (let q = 0; q < 4; q++) { si.push(top[q] ? B(top[q][0]) : 0); sw.push(top[q] ? top[q][1] / sum : 0); }
    }
  }
  for (let r = 0; r < RINGS.length - 1; r++) for (let s = 0; s < SEG; s++) {
    const a = r * SEG + s, b = r * SEG + (s + 1) % SEG, c = a + SEG, d = b + SEG;
    ix.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(ix); g.computeVertexNormals();
  const coat = new THREE.SkinnedMesh(g, cloth);
  coat.frustumCulled = false;
  coat.position.copy(body.position); coat.quaternion.copy(body.quaternion); coat.scale.copy(body.scale);
  body.parent.add(coat);
  coat.bind(sk, body.bindMatrix);
}

const MODEL_URLS = ['https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Xbot.glb', 'https://threejs.org/examples/models/gltf/Xbot.glb'];
function loadModel(i = 0) {
  new GLTFLoader().load(MODEL_URLS[i], gltf => {
    const model = gltf.scene;
    let body = null;
    model.traverse(o => {
      if (o.isMesh) { o.material = skin; o.frustumCulled = false; if (o.isSkinnedMesh && (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = o; }
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
    });
    model.updateMatrixWorld(true);
    if (body) try { addCoat(body); } catch (e) { console.warn('coat', e); }
    const box = new THREE.Box3().setFromObject(model);
    model.scale.setScalar(1.85 / ((box.max.y - box.min.y) || 1.8));
    figure.add(model);
    mixer = new THREE.AnimationMixer(model);
    for (const c of gltf.animations) acts[c.name.toLowerCase()] = mixer.clipAction(c);
    for (const n of ['idle', 'walk']) if (acts[n]) { acts[n].play(); acts[n].setEffectiveWeight(n === 'idle' ? 1 : 0); }
    if (acts.walk) acts.walk.timeScale = .9;
  }, undefined, () => { if (i + 1 < MODEL_URLS.length) loadModel(i + 1); else silhouetteFallback(); });
}
loadModel();

/* point a bone at a spot in the world, on top of the animation */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qi = new THREE.Quaternion();
function aim(bone, child, target, w) {
  if (!bone || !child || w <= .001) return;
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  const cur = _b.sub(_a).normalize(), want = _c.copy(target).sub(_a).normalize();
  _q.setFromUnitVectors(cur, want);
  bone.getWorldQuaternion(_qw); bone.parent.getWorldQuaternion(_qp);
  const local = _q.multiply(_qw).premultiply(_qp.invert());
  bone.quaternion.slerp(local, w);
}
/* turn a bone about a world axis, on top of the animation */
function turnBone(bone, axis, angle) {
  if (!bone || Math.abs(angle) < 1e-4) return;
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_qp);
  _q.setFromAxisAngle(axis, angle);
  _qi.copy(_qp).invert().multiply(_q).multiply(_qp);
  bone.quaternion.premultiply(_qi);
}

/* where the person stands for each project */
const SPAN = mobile ? .5 : 1.3, STAND = P.map((p, k) => SPAN * (2 * k / (P.length - 1) - 1));
const fig = { x: 0, targetX: 0, yaw: Math.PI, walk: 0, still: 0, point: 0, lookYaw: 0, lookPitch: 0 };

/* ---------- sound: off until the visitor turns it on ---------- */
const snd = { on: false, ctx: null };
function audio() {
  if (snd.ctx) return snd.ctx;
  const ctx = snd.ctx = new (window.AudioContext || window.webkitAudioContext)();
  snd.master = ctx.createGain(); snd.master.gain.value = 0; snd.master.connect(ctx.destination);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.connect(snd.master);
  const dg = ctx.createGain(); dg.gain.value = .05; dg.connect(lp);
  for (const [f, d] of [[55, 0], [82.4, 4], [110, -6]]) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = d; o.connect(dg); o.start(); }
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .07; lg.gain.value = 160; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = .8;
  snd.whoosh = ctx.createGain(); snd.whoosh.gain.value = 0;
  noise.connect(bp); bp.connect(snd.whoosh); snd.whoosh.connect(snd.master); noise.start();
  snd.bp = bp;
  return ctx;
}
function blip(freq, dur, vol, delay = 0) {
  if (!snd.on || !snd.ctx) return;
  const ctx = snd.ctx, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(snd.master); o.start(t); o.stop(t + dur + .05);
}
function swoosh(len = .9, vol = .5) {
  if (!snd.on || !snd.ctx) return;
  const t = snd.ctx.currentTime, g = snd.whoosh.gain, f = snd.bp.frequency;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(vol, t + len * .35); g.linearRampToValueAtTime(0, t + len);
  f.cancelScheduledValues(t); f.setValueAtTime(400, t); f.exponentialRampToValueAtTime(1600, t + len * .4); f.exponentialRampToValueAtTime(500, t + len);
}
const sndBtn = $('snd');
sndBtn.addEventListener('click', () => {
  snd.on = !snd.on;
  const ctx = audio(); ctx.resume();
  snd.master.gain.setTargetAtTime(snd.on ? .5 : 0, ctx.currentTime, .3);
  sndBtn.setAttribute('aria-pressed', String(snd.on));
  sndBtn.querySelector('span').textContent = snd.on ? 'on' : 'off';
  if (snd.on) blip(880, .4, .05);
});

/* ---------- scroll timeline ---------- */
const T_HALL = .54, T_END = .95, SEG = (T_END - T_HALL) / P.length;
const track = $('track');
const progress = () => { const max = track.offsetHeight - innerHeight; return clamp(scrollY / max, 0, 1); };
const scrollToP = (p, instant) => scrollTo({ top: p * (track.offsetHeight - innerHeight), behavior: (reduce || instant) ? 'auto' : 'smooth' });
const projP = k => T_HALL + SEG * (clamp(k, 0, P.length - 1) + .5);
const goProject = (k, instant) => scrollToP(projP(k), instant);
let pS = progress(), active = -1, snap = false;

$('list').innerHTML = P.map((p, k) => `<button data-k="${k}" aria-current="false">${p.name}<i></i></button>`).join('');
$('list').addEventListener('click', e => { const b = e.target.closest('button'); if (b) goProject(+b.dataset.k); });
document.querySelector('[data-go=work]').addEventListener('click', e => { e.preventDefault(); goProject(0); });
$('buildBtn').addEventListener('click', () => openBuild(P[active].id));
$('home').addEventListener('click', e => { e.preventDefault(); scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); });
const shade = document.createElement('div');
shade.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;background:linear-gradient(75deg,rgba(5,6,10,.9) 0%,rgba(5,6,10,.62) 40%,rgba(5,6,10,0) 72%)';
document.body.appendChild(shade);
const vig = document.createElement('div');
vig.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;background:radial-gradient(ellipse 75% 70% at 50% 50%,rgba(0,0,0,0) 45%,rgba(0,0,0,.62) 100%)';
document.body.appendChild(vig);

let flyer = null;
function setActive(k, now) {
  if (k === active) return;
  const first = active < 0;
  active = k;
  const p = P[k], pr = $('proj');
  pr.style.opacity = '0';
  setTimeout(() => {
    $('pn').textContent = String(k + 1).padStart(2, '0');
    $('pcat').textContent = p.cat;
    $('pt').textContent = p.name; $('po').textContent = p.one; $('pw').textContent = p.what;
    $('pg').innerHTML = p.tags.map(t => `<span>${t}</span>`).join('');
    $('pl').href = p.live; $('pc').hidden = !p.code; if (p.code) $('pc').href = p.code;
    $('demoBtn').hidden = !p.demo;
    $('buildBtn').hidden = !p.build;
    pr.style.opacity = '';
  }, first ? 0 : 200);
  document.querySelectorAll('#list button').forEach(b => b.setAttribute('aria-current', String(+b.dataset.k === k)));
  const instant = first || reduce || flyer;
  strips.forEach((s, i) => {
    s.userData.next = k;
    s.userData.start = instant ? -2 : now + i * 45;
    if (instant) s.material.map = FEATTEX[k];
  });
  if (instant) refl.material.map = FEATTEX[k];
  fig.targetX = STAND[k]; fig.still = 0;
  if (!first) { blip(587, .7, .035); blip(880, .9, .025, .09); }
}

/* ---------- pointer ---------- */
const mouse = new THREE.Vector2(), par = new THREE.Vector2();
let hovered = null, inHall = false, hasPointer = false;
const ray = new THREE.Raycaster();
const setMouse = e => { mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); };
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { hasPointer = true; setMouse(e); } });
canvas.style.pointerEvents = 'auto';
if (touch) $('pullHint').querySelector('span').textContent = 'Tap any screen to pull it off the wall';

/* take a screen off the wall and fly it to the featured spot */
function pull(src, now) {
  const k = src.userData.proj;
  const mat = src.material.clone(); mat.transparent = true; mat.fog = false; mat.color.setScalar(.9);
  const m = new THREE.Mesh(src.geometry, mat);
  src.getWorldPosition(m.position); src.getWorldQuaternion(m.quaternion);
  const w0 = src.geometry.parameters.width * src.userData.s, h0 = src.geometry.parameters.height * src.userData.s;
  m.geometry = new THREE.PlaneGeometry(1, 1); m.scale.set(w0, h0, 1);
  scene.add(m); src.visible = false;
  flyer = { m, src, k, t0: now, p0: m.position.clone(), q0: m.quaternion.clone(), w0, h0, swapped: src.userData.kind === 'page' };
  strips.forEach(s => { s.visible = false; });
  snap = true; goProject(k, true);
  swoosh(1, .45); blip(1320, .12, .03);
}
canvas.addEventListener('click', e => {
  if (!inHall || flyer) return;
  setMouse(e); ray.setFromCamera(mouse, camera);
  if (ray.intersectObjects(strips).length) { open(P[active].live, '_blank', 'noopener'); return; }
  const hit = ray.intersectObjects(wallScreens, false)[0];
  if (hit && hit.distance < 20) pull(hit.object, performance.now());
});
addEventListener('keydown', e => {
  if (!inHall || document.body.classList.contains('demo-open')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); goProject(active + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); goProject(active - 1); }
});

/* camera: one continuous path, accelerating down the shaft and easing out as it levels behind the person */
const CAM_END = new THREE.Vector3(0, 2.5, mobile ? 8.4 : 7.6);
const LOOK_END = new THREE.Vector3(0, mobile ? 3.4 : 3.1, -6);
const Q_END = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(CAM_END, LOOK_END, new THREE.Vector3(0, 1, 0)));
const Q_DOWN = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const Y_AXIS = new THREE.Vector3(0, 1, 0), qYaw = new THREE.Quaternion(), tgt = new THREE.Vector3();
const DOWN_FROM = TOP + 2;
const PATH = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, DOWN_FROM, 0), new THREE.Vector3(0, lerp(DOWN_FROM, 17, .5), 0), new THREE.Vector3(0, 17, 0),
  new THREE.Vector3(0, 10, CAM_END.z * .3), new THREE.Vector3(0, 4.6, CAM_END.z * .75), CAM_END.clone()], false, 'centripetal');
const lookPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(FZ + .6)), lookPt = new THREE.Vector3();

/* ---------- frame ---------- */
let last = performance.now(), clock = 0, pPrev = pS, speed = 0;
const tmpC = new THREE.Color(), moodDark = new THREE.Color(0x170c11), moodAcc = new THREE.Color(0x3d6bff), moodGlow = new THREE.Color(0x3d6bff);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (document.hidden) return;
  if (scrollY > track.offsetHeight + innerHeight * .2) return; // About page covers the scene
  clock += dt;
  const p = progress();
  pS = (reduce || snap) ? p : pS + (p - pS) * Math.min(1, dt * 5);
  snap = false;
  speed += (Math.abs(pS - pPrev) / Math.max(dt, 1e-3) - speed) * Math.min(1, dt * 6); pPrev = pS;
  par.lerp(hasPointer ? mouse : par.set(0, 0), Math.min(1, dt * 3));
  const reveal = reduce ? 1 : loaded ? smooth(0, 1.8, (now - shownAt) / 1000) : 0;

  /* overlays */
  $('intro').style.opacity = String(1 - clamp(pS / .05, 0, 1));
  $('intro').style.transform = `translateY(${-pS * 600}px)`;
  shade.style.opacity = String(1 - clamp(pS / .06, 0, 1));
  $('mid').style.opacity = String(bell(pS, .13, .33));
  const hallOn = pS > T_HALL - .025 && p < .985;
  $('proj').classList.toggle('on', hallOn); $('list').classList.toggle('on', hallOn); $('pullHint').classList.toggle('on', hallOn);
  inHall = pS > T_HALL - .03;

  /* screens keep playing */
  if (!reduce) {
    for (const s of scrollers) { const u = (clock / s.period + s.phase) % 1; s.t.offset.y = s.range * (.5 + .5 * Math.cos(u * Math.PI * 2)); }
    for (const s of pans) { const u = clock * .035 + s.phase * 6.283; s.t.offset.set(s.room * (.5 + .5 * Math.sin(u)), s.room * (.5 + .5 * Math.cos(u * .8))); }
  }

  /* camera */
  const u = ease(clamp(pS / T_HALL, 0, 1));
  const lev = smooth(.56, .98, u);                 // 0 = looking down the shaft, 1 = level in the hall
  PATH.getPointAt(u, camera.position);
  const settle = reduce ? 0 : (1 - reveal) * 4;   // the first frames ease in from a little higher
  camera.position.y += settle;
  camera.position.x += par.x * lerp(.3, .45, lev); camera.position.z += par.y * .3 * (1 - lev);
  camera.position.y += par.y * .2 * lev;
  qYaw.setFromAxisAngle(Y_AXIS, (1 - smooth(0, .62, u)) * 3.2);
  camera.quaternion.copy(Q_DOWN).premultiply(qYaw).slerp(Q_END, lev);
  scene.fog.near = lerp(14, 12, lev); scene.fog.far = lerp(62, 30, lev);
  const kick = reduce ? 0 : clamp(speed * 40, 0, 9) * (1 - lev);
  camera.fov = lerp(72, (mobile && innerWidth < innerHeight) ? 70 : 55, lev) + kick; camera.updateProjectionMatrix();

  /* which project, and the wall turning to bring its screens round */
  const k = clamp(Math.floor((pS - T_HALL) / SEG), 0, P.length - 1);
  setActive(k, now);
  wall.rotation.y += wrap(SECTOR(k) - wall.rotation.y) * Math.min(1, dt * (reduce ? 60 : 2.2));

  /* colour mood: walls, light and floor spill drift to the active project */
  const mk = Math.min(1, dt * 2.2);
  moodDark.lerp(tmpC.copy(MOOD[k].dark).lerp(new THREE.Color(0x170c11), 1 - lev * .7), mk);
  moodAcc.lerp(MOOD[k].accent, mk); moodGlow.lerp(MOOD[k].glow, mk);
  shellMat.color.copy(moodDark);
  scene.background.copy(BG).lerp(moodDark, .35 * lev); scene.fog.color.copy(scene.background);
  hemi.color.copy(moodGlow).lerp(new THREE.Color(0x8fa8ff), .5); hemi.intensity = lerp(.55, .4, lev);
  key.color.copy(moodAcc).lerp(new THREE.Color(0xffffff), .45);
  screenLight.color.copy(moodAcc); screenLight.intensity = 7 * lev;
  featBorder.material.color.copy(moodAcc); featGlow.material.color.copy(moodAcc);
  spill.material.color.copy(moodAcc); spill.material.opacity = .32 * lev;
  for (let j = 0; j < P.length; j++) FRAMEMAT[j].color.copy(MOOD[j].dark).lerp(MOOD[j].accent, j === k ? lerp(.3, .55, lev) : .3);

  /* brightness: the active project's screens lit, the rest dim; everything fades up on arrival */
  for (const m of ALLMATS) {
    const on = m.userData.proj === k;
    let want = on ? lerp(.62, .8, lev) : lerp(.62, .3, lev);
    if (m.userData.kind === 'panel') want *= on ? 1.05 : .8;
    want *= reveal;
    m.userData.b += (want - m.userData.b) * Math.min(1, dt * 4);
    m.color.copy(m.userData.tint).multiplyScalar(m.userData.b);
  }

  /* featured screen: grows in, follows the person, wipes in strips between projects */
  const fIn = smooth(T_HALL - .05, T_HALL, pS);
  feat.visible = fIn > .01;
  feat.scale.setScalar(.6 + .4 * fIn);
  feat.position.x += (fig.x * .6 - feat.position.x) * Math.min(1, dt * 3);
  feat.position.y = FY + (reduce ? 0 : Math.sin(clock * 1.1) * .05);
  feat.rotation.y = par.x * .08; feat.rotation.x = -par.y * .04;
  for (const s of strips) {
    const uu = s.userData.start < 0 ? 1 : clamp((now - s.userData.start) / 320, 0, 1);
    if (uu < .5) s.rotation.y = uu * Math.PI;
    else { if (s.material.map !== FEATTEX[s.userData.next]) { s.material.map = FEATTEX[s.userData.next]; refl.material.map = FEATTEX[s.userData.next]; } s.rotation.y = (1 - uu) * Math.PI; }
    s.position.z = Math.sin(uu * Math.PI) * .25;
  }
  refl.position.x = feat.position.x; refl.material.opacity = .14 * fIn;
  spill.position.set(feat.position.x, .02, FZ + 2.2);
  screenLight.position.x = feat.position.x;

  /* a screen flying off the wall */
  if (flyer) {
    const t = reduce ? 1 : clamp((now - flyer.t0) / 1000, 0, 1), e = ease(t), m = flyer.m;
    feat.updateMatrixWorld();
    tgt.set(0, 0, .06).applyMatrix4(feat.matrixWorld);
    m.position.lerpVectors(flyer.p0, tgt, e);
    m.position.y += Math.sin(t * Math.PI) * .8;
    m.position.z += Math.sin(t * Math.PI) * 1.4;
    feat.getWorldQuaternion(_qw);
    m.quaternion.slerpQuaternions(flyer.q0, _qw, smooth(0, .8, t));
    m.rotateY(Math.sin(t * Math.PI) * .25);
    m.scale.set(lerp(flyer.w0, FW, e), lerp(flyer.h0, FH, e), 1);
    if (!flyer.swapped && t > .45) { m.material = m.material.clone(); m.material.map = FEATTEX[flyer.k]; flyer.swapped = true; }
    if (t >= 1) {
      strips.forEach(s => { s.visible = true; s.material.map = FEATTEX[flyer.k]; s.rotation.y = 0; s.position.z = 0; });
      const fade = clamp((now - flyer.t0 - 1000) / 260, 0, 1);
      m.material.opacity = 1 - fade;
      if (reduce || fade >= 1) { scene.remove(m); flyer.src.visible = true; flyer = null; blip(523, .5, .03); }
    }
  }

  /* the person walks to the project, turns to the screen, gestures once, then watches the cursor */
  const dx = fig.targetX - fig.x;
  const walking = !reduce && Math.abs(dx) > .03;
  if (walking) fig.x += Math.sign(dx) * Math.min(Math.abs(dx), 1.05 * dt);
  else if (reduce) fig.x = fig.targetX;
  let wantYaw = walking ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : Math.PI;
  if (!walking && flyer) wantYaw = Math.PI + clamp(wrap(Math.atan2(flyer.m.position.x - fig.x, flyer.m.position.z - .4) - Math.PI), -.6, .6);
  fig.yaw += wrap(wantYaw - fig.yaw) * Math.min(1, dt * 5);
  figure.position.x = fig.x; figure.rotation.y = fig.yaw;
  blob.position.set(fig.x, .01, figure.position.z);
  under.position.x = fig.x;
  fig.walk += ((walking ? 1 : 0) - fig.walk) * Math.min(1, dt * 6);
  fig.still = walking ? 0 : fig.still + dt;
  const wantPoint = inHall && !flyer && ((fig.still > .5 && fig.still < 3.4) || (fig.still > 12 && fig.still % 12 < 2.2)) ? 1 : 0;
  fig.point += (wantPoint - fig.point) * Math.min(1, dt * 2.6);
  if (mixer) {
    if (acts.walk) acts.walk.setEffectiveWeight(fig.walk);
    if (acts.idle) acts.idle.setEffectiveWeight(1 - fig.walk);
    mixer.update(reduce ? 0 : dt);
    const sweep = reduce ? 0 : Math.sin(clock * .9) * .18;
    tgt.set(feat.position.x + sweep * FW, feat.position.y - .2, feat.position.z);
    aim(bones.RightArm, bones.RightForeArm, tgt, fig.point * .72);
    aim(bones.RightForeArm, bones.RightHand, tgt, fig.point * .55);
    /* the head: looks at the flying screen, the cursor (desktop), or the featured screen */
    if (bones.Head) {
      if (flyer) lookPt.copy(flyer.m.position);
      else if (hasPointer && inHall) { ray.setFromCamera(mouse, camera); if (!ray.ray.intersectPlane(lookPlane, lookPt)) lookPt.copy(feat.position); }
      else lookPt.copy(feat.position);
      bones.Head.getWorldPosition(_a);
      const d = _b.copy(lookPt).sub(_a);
      const yawTo = clamp(wrap(Math.atan2(d.x, d.z) - fig.yaw), -.75, .75);
      const pitchTo = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -.35, .4);
      const wl = walking ? .3 : 1;
      fig.lookYaw += (yawTo * wl - fig.lookYaw) * Math.min(1, dt * 4);
      fig.lookPitch += (pitchTo * wl - fig.lookPitch) * Math.min(1, dt * 4);
      const fwd = _c.set(Math.sin(fig.yaw), 0, Math.cos(fig.yaw)), axis = new THREE.Vector3().crossVectors(fwd, Y_AXIS).normalize();
      turnBone(bones.Neck, Y_AXIS, fig.lookYaw * .4); turnBone(bones.Head, Y_AXIS, fig.lookYaw * .6);
      turnBone(bones.Head, axis, fig.lookPitch * .7);
    }
  }

  /* hover: the screen under the cursor leans out of the wall */
  let h = null;
  if (inHall && hasPointer && !flyer) {
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(wallScreens, false)[0];
    if (hit && hit.distance < 20) h = hit.object;
    canvas.style.cursor = (h || ray.intersectObjects(strips).length) ? 'pointer' : '';
  }
  if (h !== hovered) { hovered = h; if (h) blip(1500, .05, .012); }
  for (const m of wallScreens) {
    const want = m === hovered ? 1 : 0;
    if (want || m.userData.lift > .001) {
      m.userData.lift += (want - m.userData.lift) * Math.min(1, dt * 8);
      const l = m.userData.lift;
      m.scale.setScalar(m.userData.s * (1 + .09 * l));
      m.position.copy(m.userData.home).multiplyScalar(1 - .045 * l);
    }
  }

  /* the descent whooshes with scroll speed */
  if (snd.on && snd.ctx && !flyer) snd.whoosh.gain.setTargetAtTime(clamp(speed * 6, 0, .5) * (1 - lev), snd.ctx.currentTime, .1);

  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
});
