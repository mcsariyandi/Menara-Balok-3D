/* Tampilan 3D: kayu PBR (diffuse/normal/roughness asli), bayangan lembut, pantulan lingkungan,
   meja bundar, kamera orbit yang nyaman untuk layar portrait. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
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
  const pc = paint || new THREE.Color(1, 1, 1);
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
  key: THREE.DirectionalLight;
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

  constructor(public canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== "low", powerPreference: "high-performance", alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : quality === "med" ? 1.5 : 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = quality === "low" ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(36, 1, 1, 900);

    // latar: ruangan gelap hangat dengan vinyet
    const bg = document.createElement("canvas"); bg.width = 16; bg.height = 256;
    const bx = bg.getContext("2d")!, gr = bx.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, "#1a1410"); gr.addColorStop(0.55, "#2a2019"); gr.addColorStop(1, "#0d0a08");
    bx.fillStyle = gr; bx.fillRect(0, 0, 16, 256);
    const bgt = new THREE.CanvasTexture(bg); bgt.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = bgt;
    this.scene.fog = new THREE.Fog(0x16110d, 150, 330);

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    (this.scene as any).environmentIntensity = 0.38;
    pm.dispose();

    const hemi = new THREE.HemisphereLight(0xfff0dc, 0x2a1c12, 0.55);
    this.scene.add(hemi);
    this.key = new THREE.DirectionalLight(0xffe7cc, 2.6);
    this.key.castShadow = true;
    const sm = quality === "high" ? 2048 : 1024;
    this.key.shadow.mapSize.set(sm, sm);
    const sc = this.key.shadow.camera;
    sc.left = -26; sc.right = 26; sc.top = 30; sc.bottom = -26; sc.near = 10; sc.far = 260;
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.035;
    (this.key.shadow as any).radius = 3;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xd8e2ff, 0.35);
    rim.position.set(-60, 50, -70);
    this.scene.add(rim);
    // lampu gantung: genangan cahaya hangat di meja
    const spot = new THREE.SpotLight(0xffd9a8, 900, 240, 0.6, 0.9, 2);
    spot.position.set(8, 110, 14); spot.target.position.set(0, 0, 0);
    this.scene.add(spot, spot.target);

    const tg = new THREE.CylinderGeometry(95, 95, 3, 96, 1);
    this.table = new THREE.Mesh(tg, new THREE.MeshPhysicalMaterial({ color: 0x5a4030, roughness: 0.8 }));
    this.table.position.y = -1.5;
    this.table.receiveShadow = true;
    this.scene.add(this.table);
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
    // matahari mengikuti kamera sedikit (bayangan selalu jatuh menarik), tetap dari kiri-atas
    const ly = yaw + 0.9;
    this.key.position.set(cx + Math.sin(ly) * 70, 120, cz + Math.cos(ly) * 70);
    this.key.target.position.set(cx, Math.min(ty, 18), cz);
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
    }
    const pulse = 0.55 + Math.sin(this.time * 5) * 0.35;
    if (this.hiMat) this.hiMat.emissiveIntensity = 1.1 + Math.sin(this.time * 4) * 0.5;
    this.outlineMat.opacity = 0.55 + Math.sin(this.time * 5) * 0.35;
    if (this.arrowsOn) for (const g of this.arrows.children) g.position.x = g.userData.sgn * (BL / 2 + 0.6 + (Math.sin(this.time * 6) * 0.5 + 0.5) * 0.7);
    this.ghostMat.opacity = 0.12 + pulse * 0.16;
    this.updateCam(dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.hideSlots();
    for (const m of this.meshes) m.geometry.dispose();
    this.texCache.forEach((t) => t.dispose());
    this.mat?.dispose(); this.hiMat?.dispose(); this.badMat?.dispose();
    this.renderer.dispose();
  }
}
