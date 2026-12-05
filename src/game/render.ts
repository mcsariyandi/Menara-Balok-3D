/* Tampilan 3D: kayu PBR (diffuse/normal/roughness asli), lampu gantung tetap dengan bayangan lembut,
   meja bundar, kamera orbit yang nyaman untuk layar portrait. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import strips from "./strips.json";
import { BL, BW, BH, rng, type Engine, type V3, type Q4 } from "./engine";
import { blockSetById, tableById, tintedWood, proceduralTable, canvasTex, loadImage, texUrl } from "./skins";

export type Quality = "high" | "med" | "low";
const S = 52; // lebar tekstur dalam cm (agar serat kayu seukuran balok asli)

type Strip = { v0: number; v1: number; cuts: number[] };
const STRIPS = strips as Strip[];

function pickU(r: () => number, span: number, st: Strip) {
  for (let k = 0; k < 8; k++) {
    const u = r() * (1 - span);
    if (!st.cuts.some((c) => c > u - 0.01 && c < u + span + 0.01)) return u;
  }
  return r() * (1 - span);
}
function pickV(r: () => number, span: number, st: Strip) {
  const room = Math.max(0, st.v1 - st.v0 - span);
  return st.v0 + r() * room;
}

/** geometri balok bersudut membulat dengan UV unik (potongan papan berbeda untuk tiap balok & sisi) */
function blockGeometry(h: number, seed: number, paint?: THREE.Color) {
  const g = new RoundedBoxGeometry(BL, h, BW, 2, 0.11);
  const r = rng(seed * 7919 + 13);
  const pos = g.attributes.position.array as Float32Array;
  const uv = g.attributes.uv.array as Float32Array;
  const n = pos.length / 3, per = n / 6;
  const col = new Float32Array(n * 3);
  const faces: { u: number; v: number; flip: boolean }[] = [];
  for (let f = 0; f < 6; f++) {
    const st = STRIPS[Math.floor(r() * STRIPS.length)];
    const vSpan = (f === 2 || f === 3 ? BW : h) / S, uSpan = BL / S;
    faces.push({ u: pickU(r, uSpan, st), v: pickV(r, vSpan, st), flip: r() < 0.5 });
  }
  // tiap balok kayu asli sedikit beda warna & terang
  const tone = 0.9 + r() * 0.17, warm = (r() - 0.5) * 0.06;
  const pc = (paint ? paint.clone() : new THREE.Color(1, 1, 1)).multiply(new THREE.Color(tone * (1 + warm), tone, tone * (1 - warm * 1.4)));
  for (let i = 0; i < n; i++) {
    const f = Math.floor(i / per), x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const F = faces[f];
    let U = 0, V = 0, dark = 1;
    if (f === 2 || f === 3) { U = F.u + (x + BL / 2) / S; V = F.v + (F.flip ? BW / 2 - z : z + BW / 2) / S; }
    else if (f === 4 || f === 5) { U = F.u + (x + BL / 2) / S; V = F.v + (F.flip ? h / 2 - y : y + h / 2) / S; }
    else { U = F.u + (z + BW / 2) / S; V = F.v + (y + h / 2) / S * 2.2; dark = 0.7; } // ujung balok: garis lingkar tahun rapat & lebih gelap
    uv[i * 2] = U; uv[i * 2 + 1] = V;
    col[i * 3] = pc.r * dark; col[i * 3 + 1] = pc.g * dark; col[i * 3 + 2] = pc.b * dark;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.attributes.uv.needsUpdate = true;
  return g;
}

/** posisi lampu gantung (cm) */
const LAMP = { x: 28, y: 118, z: 20 };
const TABLE_R = 78;

/** ruangan sederhana untuk environment map (skala meter, diproyeksikan dari tengah meja) */
function roomScene() {
  const sc = new THREE.Scene();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, side: THREE.Side = THREE.FrontSide) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, side }));
    m.position.set(x, y, z); sc.add(m); return m;
  };
  const glow = (w: number, h: number, x: number, y: number, z: number, color: number, k: number, ry = 0, rx = 0) => {
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }); mat.color.multiplyScalar(k);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); sc.add(m); return m;
  };
  sc.add(new THREE.AmbientLight(0xffffff, 0.6));
  box(16, 7, 16, 0, 2.2, 0, 0x332c27, THREE.BackSide);            // dinding hangat gelap
  box(16, 0.05, 16, 0, -0.76, 0, 0x1a120c);                         // lantai kayu gelap
  box(3.2, 1.9, 0.5, 4.5, 0.2, -7.5, 0x3a2a1e);                     // lemari
  box(0.5, 2.6, 2.6, 7.6, 0.0, 3.0, 0x33251b);                       // rak
  box(2.2, 0.9, 1.0, -3.5, -0.3, 7.2, 0x4a3426);                     // sofa
  // jendela (siang redup, dingin) di dinding kiri, dengan kusen
  glow(2.6, 1.9, -7.95, 1.6, -1.5, 0xe4ecff, 3.2, Math.PI / 2);
  box(0.1, 0.12, 2.8, -7.9, 1.6, -1.5, 0x1d150f); box(0.1, 2.1, 0.12, -7.9, 1.6, -1.5, 0x1d150f);
  // lampu gantung di atas meja (sedikit ke kanan-depan) + kap
  const s = 0.01; // cm → m
  glow(0.5, 0.5, LAMP.x * s, LAMP.y * s, LAMP.z * s, 0xffd6a0, 40, 0, Math.PI / 2);
  // lampu-lampu kecil hangat di kejauhan (bokeh di latar)
  glow(0.35, 0.5, 6.0, 0.6, -7.9, 0xffc98a, 9);
  glow(0.3, 0.45, -5.5, 0.4, 7.9, 0xffb878, 7);
  glow(0.25, 0.35, 7.9, 1.8, -4.5, 0xffd9a8, 6, -Math.PI / 2);
  return sc;
}

/** tekstur bayangan kontak: persegi membulat yang memudar ke luar */
function contactTex() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const img = x.createImageData(128, 128);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
    const u = Math.abs(i - 63.5) / 63.5, v = Math.abs(j - 63.5) / 63.5;
    const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);     // jarak "persegi membulat"
    const core = 7.8 / 26;                                          // setengah tapak menara relatif
    const a = d < core ? 1 : Math.max(0, 1 - (d - core) / (1 - core));
    img.data[(j * 128 + i) * 4 + 3] = Math.round(255 * Math.pow(a, 2.4));
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); return t;
}

export type SlotView = { layer: number; slot: number; pos: V3; rot: Q4 };

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  meshes: THREE.Mesh[] = [];
  mat!: THREE.MeshPhysicalMaterial;
  hiMat!: THREE.MeshPhysicalMaterial;
  badMat!: THREE.MeshPhysicalMaterial;
  ghostMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.22, depthWrite: false });
  ghostEdge = new THREE.LineBasicMaterial({ color: 0xffe3b0, transparent: true, opacity: 0.85 });
  ghosts: THREE.Group[] = [];
  ghostSlots: SlotView[] = [];
  table!: THREE.Mesh;
  key: THREE.SpotLight;
  contact!: THREE.Mesh;
  rim!: THREE.Mesh;
  ray = new THREE.Raycaster();
  cam = { yaw: 0.65, pitch: 0.32, dist: 62, ty: 13, cx: 0, cz: 0 };
  goal: Partial<typeof this.cam> = {};
  remote = new Map<number, { p: THREE.Vector3; q: THREE.Quaternion }>();
  selected = -1;
  selBad = false;
  // indikator balok terpilih: cangkang bercahaya (garis tepi) + panah arah geser
  outlineMat = new THREE.MeshBasicMaterial({ color: 0xffc45c, side: THREE.BackSide, transparent: true, opacity: 0.9, depthWrite: false });
  outline: THREE.Mesh | null = null;
  arrows = new THREE.Group();
  arrowMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, depthTest: false });
  time = 0;
  quality: Quality;
  paintSet = "";
  disposed = false;
  private texCache = new Map<string, THREE.Texture>();
  /* oklusi ambien (GTAO) untuk kualitas Tinggi: celah & lubang di antara balok jadi lebih gelap */
  private composer: EffectComposer | null = null;
  private ao: GTAOPass | null = null;
  aoOn = false;
  private perf = { t0: 0, last: 0, n: 0, sum: 0, done: false };

  constructor(public canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== "low", powerPreference: "high-performance", alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : quality === "med" ? 1.5 : 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = quality === "low" ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(36, 1, 1, 900);

    // ruangan nyata (dibuat prosedural): lampu gantung hangat di atas meja, jendela di sisi kiri,
    // dinding & perabot gelap. Dipakai untuk pantulan (environment) dan latar yang diburamkan
    // seperti foto dengan ruang tajam dangkal. Semua cahaya diam di tempat: bayangan tidak ikut kamera.
    const pm = new THREE.PMREMGenerator(this.renderer);
    const env = pm.fromScene(roomScene(), 0.03).texture;
    pm.dispose();
    this.scene.environment = env;
    (this.scene as any).environmentIntensity = 0.6;
    this.scene.background = env;
    (this.scene as any).backgroundBlurriness = quality === "low" ? 0.35 : 0.5;
    (this.scene as any).backgroundIntensity = 0.5;

    const hemi = new THREE.HemisphereLight(0xffe8d0, 0x2a1a10, 0.38);
    this.scene.add(hemi);
    // lampu gantung: sumber bayangan utama, posisi tetap agak ke kanan-depan dari menara
    this.key = new THREE.SpotLight(0xffdcb0, 1, 0, 0.62, 0.75, 0);
    this.key.position.set(LAMP.x, LAMP.y, LAMP.z);
    this.key.target.position.set(0, 0, 0);
    this.key.intensity = 3.1;
    this.key.castShadow = true;
    const sm = quality === "high" ? 2048 : 1024;
    this.key.shadow.mapSize.set(sm, sm);
    this.key.shadow.camera.near = 40; this.key.shadow.camera.far = 220;
    this.key.shadow.focus = 0.62;
    this.key.shadow.bias = -0.0002; this.key.shadow.normalBias = 0.03;
    (this.key.shadow as any).radius = 4;
    this.scene.add(this.key, this.key.target);
    // cahaya jendela: dingin & lembut dari sisi kiri-belakang (tanpa bayangan)
    const win = new THREE.DirectionalLight(0xe8eeff, 0.8);
    win.position.set(-120, 70, -40);
    this.scene.add(win);
    // pantulan hangat dari meja ke bagian bawah balok
    const bounce = new THREE.DirectionalLight(0xffb27a, 0.12);
    bounce.position.set(10, -40, 20);
    this.scene.add(bounce);

    const tg = new THREE.CylinderGeometry(TABLE_R, TABLE_R, 3, 128, 1);
    this.table = new THREE.Mesh(tg, new THREE.MeshPhysicalMaterial({ color: 0x5a4030, roughness: 0.8 }));
    this.table.position.y = -1.5;
    this.table.receiveShadow = true;
    this.scene.add(this.table);
    // tepi meja membulat (bibir meja), memakai material yang sama
    const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 1.6, 12, 160), this.table.material);
    rim.rotation.x = Math.PI / 2; rim.position.y = -1.6; rim.receiveShadow = true;
    this.scene.add(rim); this.rim = rim;
    // bayangan kontak lembut di kaki menara (oklusi ambien yang tidak bisa dibuat lampu)
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({ map: contactTex(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.75 }));
    if (quality === "high") this.initAO();
    this.contact.rotation.x = -Math.PI / 2; this.contact.position.y = 0.03; this.contact.renderOrder = 1;
    this.scene.add(this.contact);
  }

  private initAO() {
    try {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      const c = new EffectComposer(this.renderer, rt);
      c.addPass(new RenderPass(this.scene, this.camera));
      const ao = new GTAOPass(this.scene, this.camera, 1, 1);
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = 0.85;
      ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.2, distanceFallOff: 1, scale: 1.15, samples: 12, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 10 });
      // pembantu tampilan (bingkai pilihan, panah, slot, bayangan kontak) tidak ikut menghitung oklusi
      const orig = ao.render.bind(ao);
      (ao as any).render = (...a: Parameters<GTAOPass["render"]>) => {
        const hide: THREE.Object3D[] = [...this.ghosts, this.arrows, this.contact];
        if (this.outline) hide.push(this.outline);
        const vis = hide.map((o) => o.visible); hide.forEach((o) => (o.visible = false));
        try { orig(...a); } finally { hide.forEach((o, i) => (o.visible = vis[i])); }
      };
      c.addPass(ao);
      c.addPass(new OutputPass());
      this.composer = c; this.ao = ao; this.aoOn = true;
    } catch { this.composer = null; this.ao = null; this.aoOn = false; }
  }
  /** matikan AO bila perangkat ternyata tidak kuat (rata-rata frame > 26 ms) */
  private watchPerf() {
    const p = this.perf, now = performance.now();
    if (!p.t0) { p.t0 = now; p.last = now; return; }
    const d = now - p.last; p.last = now;
    if (now - p.t0 < 2500 || p.done) return;
    p.sum += d; p.n++;
    if (p.n >= 150) {
      p.done = true;
      if (p.sum / p.n > 26 && this.aoOn) { this.aoOn = false; console.info("[view] AO dimatikan: rata-rata", (p.sum / p.n).toFixed(1), "ms"); }
    }
  }

  private tex(url: string, color: boolean) {
    let t = this.texCache.get(url);
    if (!t) {
      t = new THREE.TextureLoader().load(url);
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = this.quality === "low" ? 2 : 8;
      this.texCache.set(url, t);
    }
    return t;
  }

  /** pasang skin balok & meja (menunggu tekstur siap) */
  async setSkins(blockId: string, tableId: string) {
    const set = blockSetById(blockId), tb = tableById(tableId);
    const big = this.quality === "high" ? 2048 : 1024;
    const nor = this.tex(texUrl(big > 1024 ? "oak_nor_2k.jpg" : "oak_nor_1k.jpg"), false);
    const rough = this.tex(texUrl("oak_rough_1k.jpg"), false);
    await Promise.all([loadImage(texUrl(big > 1024 ? "oak_diff_2k.jpg" : "oak_diff_1k.jpg"))]);
    const map = canvasTex(await tintedWood(set.tint, set.id, big), true);
    map.anisotropy = this.quality === "low" ? 2 : 8;
    const base = {
      map, normalMap: nor, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: rough, roughness: set.rough, metalness: 0,
      clearcoat: set.clearcoat, clearcoatRoughness: 0.35, vertexColors: true, envMapIntensity: 0.9,
    };
    this.mat?.dispose(); this.hiMat?.dispose(); this.badMat?.dispose();
    this.mat = new THREE.MeshPhysicalMaterial(base);
    this.hiMat = new THREE.MeshPhysicalMaterial({ ...base, emissive: new THREE.Color(0x6a4210), emissiveIntensity: 1 });
    this.badMat = new THREE.MeshPhysicalMaterial({ ...base, emissive: new THREE.Color(0x5a0e08), emissiveIntensity: 1 });
    for (const m of this.meshes) m.material = this.mat;
    if (this.paintSet !== (set.paint ? set.id : "")) this.rebuildGeometries(set.paint);

    // meja
    const tm = this.table.material as THREE.MeshPhysicalMaterial;
    tm.map?.dispose(); tm.normalMap = null; tm.roughnessMap = null;
    if (tb.kind === "wood") {
      const c = await tintedWood(tb.tint!, "table-" + tb.id, big);
      tm.map = canvasTex(c, true); tm.map.repeat.set(1.4, 1.4); tm.normalMap = nor; tm.normalScale = new THREE.Vector2(0.45, 0.45);
    } else {
      const p = proceduralTable(tb.kind, this.quality === "low" ? 256 : 512);
      tm.map = canvasTex(p.map, true, tb.kind === "marble" ? 1 : 3); tm.normalMap = canvasTex(p.normal, false, tb.kind === "marble" ? 1 : 3);
      tm.normalScale = new THREE.Vector2(1, 1);
    }
    tm.color.set(0xffffff); tm.roughness = tb.rough; tm.clearcoat = tb.clearcoat * 0.5; tm.clearcoatRoughness = 0.4; tm.envMapIntensity = 0.25; tm.specularIntensity = 0.5;
    tm.needsUpdate = true;
  }

  private heights: number[] = [];
  private rebuildGeometries(paint?: string[]) {
    this.paintSet = paint ? "p" : "";
    this.meshes.forEach((m, i) => {
      m.geometry.dispose();
      m.geometry = blockGeometry(this.heights[i], i, paint ? new THREE.Color(paint[i % paint.length]).convertSRGBToLinear() : undefined);
    });
  }

  /** buat mesh untuk semua balok di mesin */
  bind(engine: Engine, paint?: string[]) {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); }
    this.meshes = []; this.remote.clear();
    this.heights = engine.blocks.map((b) => b.hy * 2);
    for (const b of engine.blocks) {
      const g = blockGeometry(b.hy * 2, b.id, paint ? new THREE.Color(paint[b.id % paint.length]).convertSRGBToLinear() : undefined);
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = true; m.receiveShadow = true;
      m.userData.id = b.id;
      this.scene.add(m);
      this.meshes.push(m);
    }
    this.paintSet = paint ? "p" : "";
    this.syncFromEngine(engine);
  }

  syncFromEngine(engine: Engine) {
    for (const b of engine.blocks) {
      const m = this.meshes[b.id]; if (!m) continue;
      const t = b.body.translation(), r = b.body.rotation();
      m.position.set(t.x, t.y, t.z); m.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }
  /** pose dari lawan online (dihaluskan saat render) */
  setRemote(id: number, p: V3, q: Q4) {
    let r = this.remote.get(id);
    if (!r) { r = { p: new THREE.Vector3(), q: new THREE.Quaternion() }; this.remote.set(id, r); }
    r.p.set(p.x, p.y, p.z); r.q.set(q.x, q.y, q.z, q.w);
  }
  private applyRemote(k: number) {
    for (const [id, r] of this.remote) {
      const m = this.meshes[id]; if (!m) continue;
      m.position.lerp(r.p, k); m.quaternion.slerp(r.q, k);
    }
  }

  select(id: number, bad = false) {
    this.selected = id; this.selBad = bad;
    this.meshes.forEach((m, i) => { m.material = i === id ? (bad ? this.badMat : this.hiMat) : this.mat; });
    if (this.outline) { this.outline.parent?.remove(this.outline); this.outline = null; }
    this.arrows.parent?.remove(this.arrows);
    const m = this.meshes[id];
    if (!m) return;
    const h = this.heights[id] || BH, pad = 0.32;
    this.outline = new THREE.Mesh(m.geometry, this.outlineMat);
    this.outline.scale.set((BL + pad) / BL, (h + pad) / h, (BW + pad) / BW);
    this.outline.renderOrder = -1;
    this.outlineMat.color.set(bad ? 0xff5a46 : 0xffc45c);
    m.add(this.outline);
    if (!bad) {
      if (!this.arrows.children.length) {
        // dua panah di kedua ujung balok (sumbu x lokal)
        for (const sgn of [1, -1]) {
          const g = new THREE.Group();
          const head = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 18), this.arrowMat);
          head.rotation.z = -Math.PI / 2; head.position.x = 1.15;
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10), this.arrowMat);
          shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.3;
          g.add(head, shaft);
          g.position.x = sgn * (BL / 2 + 0.5);
          if (sgn < 0) g.rotation.y = Math.PI;
          g.userData.sgn = sgn;
          g.traverse((o) => { o.renderOrder = 10; });
          this.arrows.add(g);
        }
      }
      m.add(this.arrows);
    }
  }
  private arrowsOn = false;
  setArrows(on: boolean) { this.arrowsOn = on; this.arrows.visible = on; }

  showSlots(slots: SlotView[]) {
    this.hideSlots();
    this.ghostSlots = slots;
    for (const s of slots) {
      const grp = new THREE.Group();
      const g = new THREE.BoxGeometry(BL, BH, BW);
      const box = new THREE.Mesh(g, this.ghostMat);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.ghostEdge);
      grp.add(box, edges);
      grp.position.set(s.pos.x, s.pos.y - 0.2, s.pos.z);
      grp.quaternion.set(s.rot.x, s.rot.y, s.rot.z, s.rot.w);
      grp.userData.slot = this.ghosts.length;
      this.scene.add(grp);
      this.ghosts.push(grp);
    }
  }
  hideSlots() {
    for (const g of this.ghosts) { this.scene.remove(g); g.traverse((o: any) => o.geometry?.dispose()); }
    this.ghosts = []; this.ghostSlots = [];
  }

  /* ---------------- kamera ---------------- */
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
    this.camera.aspect = w / h;
    // layar sempit (portrait): FOV vertikal lebih besar supaya menara muat
    this.camera.fov = w / h < 0.75 ? 40 : 34;
    this.camera.updateProjectionMatrix();
  }
  orbit(dx: number, dy: number) {
    const h = this.canvas.clientHeight || 600;
    this.cam.yaw -= dx * 0.0075;
    const vis = 2 * this.cam.dist * Math.tan((this.camera.fov * Math.PI) / 360);
    this.cam.ty = Math.max(1, Math.min(60, this.cam.ty + (dy * vis) / h));
    delete this.goal.yaw; delete this.goal.ty;
  }
  tilt(dy: number) { this.cam.pitch = Math.max(-0.05, Math.min(1.25, this.cam.pitch + dy * 0.005)); delete this.goal.pitch; }
  zoom(f: number) { this.cam.dist = Math.max(28, Math.min(120, this.cam.dist * f)); delete this.goal.dist; }
  /** arahkan kamera agar sumbu balok terlihat menyamping (enak untuk digeser) */
  faceAxis(axis: V3, y: number) {
    const a = Math.atan2(axis.x, axis.z); // arah sumbu
    const opts = [a + Math.PI / 2 - 0.45, a - Math.PI / 2 + 0.45];
    const norm = (v: number) => { let d = v - this.cam.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
    const best = Math.abs(norm(opts[0])) < Math.abs(norm(opts[1])) ? opts[0] : opts[1];
    this.goal.yaw = this.cam.yaw + norm(best);
    this.goal.ty = y;
  }
  focusY(y: number) { this.goal.ty = y; }
  resetCam(topY: number) { this.goal = { pitch: 0.32, dist: 62, ty: Math.min(topY * 0.5 + 1, 24) }; }

  private updateCam(dt: number) {
    const k = 1 - Math.pow(0.002, dt);
    for (const key of Object.keys(this.goal) as (keyof typeof this.cam)[]) {
      const g = this.goal[key]!; const c = this.cam[key];
      this.cam[key] = c + (g - c) * k;
      if (Math.abs(g - this.cam[key]) < 1e-3) delete this.goal[key];
    }
    const { yaw, pitch, dist, ty, cx, cz } = this.cam;
    this.camera.position.set(cx + Math.sin(yaw) * Math.cos(pitch) * dist, ty + Math.sin(pitch) * dist, cz + Math.cos(yaw) * Math.cos(pitch) * dist);
    this.camera.lookAt(cx, ty, cz);
  }

  /** proyeksi titik dunia ke piksel layar */
  toScreen(p: V3) {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight, behind: v.z > 1 };
  }
  /** vektor layar (piksel) per 1 cm sepanjang sumbu */
  axisScreen(p: V3, axis: V3) {
    const a = this.toScreen(p), b = this.toScreen({ x: p.x + axis.x, y: p.y + axis.y, z: p.z + axis.z });
    return { x: b.x - a.x, y: b.y - a.y };
  }
  private ndc(x: number, y: number) {
    return new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, -(y / this.canvas.clientHeight) * 2 + 1);
  }
  pickBlock(x: number, y: number, filter?: (id: number) => boolean): number {
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    const hit = this.ray.intersectObjects(this.meshes, false).find((h) => !filter || filter(h.object.userData.id));
    if (hit) return hit.object.userData.id;
    // toleransi jari: balok terdekat dalam radius 26 px
    let best = -1, bd = 26;
    for (const m of this.meshes) {
      if (filter && !filter(m.userData.id)) continue;
      const s = this.toScreen(m.position); const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = m.userData.id; }
    }
    return best;
  }
  pickSlot(x: number, y: number): number {
    if (!this.ghosts.length) return -1;
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    const hit = this.ray.intersectObjects(this.ghosts, true)[0];
    if (hit) { let o: THREE.Object3D | null = hit.object; while (o && o.userData.slot == null) o = o.parent; if (o) return o.userData.slot; }
    let best = -1, bd = 44;
    this.ghosts.forEach((g, i) => { const s = this.toScreen(g.position); const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  frame(dt: number, engine: Engine | null, remote: boolean) {
    this.time += dt;
    if (engine) {
      if (remote) this.applyRemote(1 - Math.pow(0.0005, dt));
      else this.syncFromEngine(engine);
      // meja ikut bergetar saat gempa (tampilan mengikuti meja fisika)
      if (!remote) { const o = engine.tableOffset(); this.table.position.x = o.x; this.table.position.z = o.z; this.rim.position.x = o.x; this.rim.position.z = o.z; }
    }
    const pulse = 0.55 + Math.sin(this.time * 5) * 0.35;
    if (this.hiMat) this.hiMat.emissiveIntensity = 1.1 + Math.sin(this.time * 4) * 0.5;
    this.outlineMat.opacity = 0.55 + Math.sin(this.time * 5) * 0.35;
    if (this.arrowsOn) for (const g of this.arrows.children) g.position.x = g.userData.sgn * (BL / 2 + 0.6 + (Math.sin(this.time * 6) * 0.5 + 0.5) * 0.7);
    this.ghostMat.opacity = 0.12 + pulse * 0.16;
    this.updateCam(dt);
    if (this.aoOn && this.composer) { this.watchPerf(); this.composer.render(dt); }
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.hideSlots();
    for (const m of this.meshes) m.geometry.dispose();
    this.texCache.forEach((t) => t.dispose());
    this.mat?.dispose(); this.hiMat?.dispose(); this.badMat?.dispose();
    this.ao?.dispose(); this.composer?.dispose();
    this.renderer.dispose();
  }
}
