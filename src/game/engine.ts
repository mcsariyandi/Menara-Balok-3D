/* Mesin fisika menara balok (Rapier). Satuan: sentimeter, detik, gram.
   Balok standar 7,5 × 1,5 × 2,5 cm, 3 balok per lapis, arah lapis bergantian.
   Tinggi tiap balok sedikit berbeda (seperti aslinya) sehingga ada balok yang longgar dan ada yang menahan beban. */
import RAPIER from "@dimforge/rapier3d-compat";

export const BL = 7.5, BH = 1.5, BW = 2.5;
export const GAP = 0.02;
export const DT = 1 / 120;
/** jarak geser (dari posisi awal) sampai balok benar-benar keluar dari menara */
export const CLEAR = BL + 0.35;
/** setelah melewati jarak ini, sisa tarikan diselesaikan otomatis (tangan sudah menjepit ujungnya) */
export const GRIP = 5.2;
/** aturan: balok yang sudah keluar ¼ panjangnya wajib diselesaikan (tidak boleh dikembalikan / ganti balok) */
export const COMMIT = BL / 4;

export type BlockState = "tower" | "held" | "air";
export type V3 = { x: number; y: number; z: number };
export type Q4 = { x: number; y: number; z: number; w: number };

export interface Block {
  id: number;
  body: RAPIER.RigidBody;
  hy: number;            // setengah tinggi (bervariasi)
  layer: number;
  slot: number;
  state: BlockState;
  ref: V3;               // posisi diam terakhir (untuk deteksi jatuh)
  bottom: boolean;       // berada di lapis paling bawah sejak awal
  tight: number;         // 0 = longgar, 1 = menahan beban penuh (bawaan dari "pabrik")
}

export interface EngineOpts {
  seed: number;
  layers: number;        // jumlah lapis awal (standar 18)
  friction?: number;     // gesekan kayu-kayu (standar 0,5)
  variance?: number;     // variasi tinggi balok (fraksi, standar 0,012)
  tilt?: number;         // kemiringan meja (derajat)
  rough?: number;        // tambahan "keseretan" semua balok (0..0,3)
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let ready: Promise<void> | null = null;
export function initPhysics() {
  if (!ready) ready = RAPIER.init();
  return ready;
}

const Q_X: Q4 = { x: 0, y: 0, z: 0, w: 1 };
const Q_Z: Q4 = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };

/** sumbu panjang balok (x lokal) di koordinat dunia, diproyeksikan ke bidang datar */
export function longAxis(q: Q4): V3 {
  // rotasi vektor (1,0,0) oleh q
  const x = 1 - 2 * (q.y * q.y + q.z * q.z);
  const z = 2 * (q.x * q.z - q.w * q.y);
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, y: 0, z: z / l };
}
/** arah "atas" balok di dunia (untuk mengukur kemiringan) */
function upY(q: Q4) { return 1 - 2 * (q.x * q.x + q.z * q.z); }

export type Impact = { x: number; y: number; z: number; v: number };

export interface Held {
  id: number;
  origin: V3;
  axis: V3;
  rot: Q4;
  offset: number;
  target: number;
  speed: number;         // cm/dtk maksimum target bergerak
  force: number;         // gaya jari maksimum (kelipatan berat balok)
  jitter: number;        // getaran tangan (cm)
  strain: number;        // 0..1 seberapa keras jari mendorong (balok seret)
  aim: number;           // posisi target yang sedang dikejar (mengikuti `target` dengan batas kecepatan)
  phase: "pull" | "auto" | "lift" | "hover" | "drop";
  path?: { from: V3; to: V3; rFrom: Q4; rTo: Q4; t: number; dur: number; arc: number; out?: number };
  rubbing: number;       // kecepatan gesek saat ini (untuk suara)
  maxOut: number;        // seberapa jauh balok pernah keluar dari tempatnya (cm)
  tremor: number;        // jari gemetar: gaya getar kecil (× berat balok), ±8–11 kali/detik saat menarik
}

export class Engine {
  world: RAPIER.World;
  blocks: Block[] = [];
  held: Held | null = null;
  time = 0;
  impacts: Impact[] = [];
  private lastV: Float32Array;
  rand: () => number;
  friction: number;

  heights: number[] = [];
  private calm: { id: number; until: number }[] = [];
  /** besar getaran jari untuk setiap balok yang dipegang (level "Tangan gemetar") */
  tremor = 0;
  private table!: RAPIER.RigidBody;
  /** gempa: meja bergetar (bukan dorongan acak per balok) */
  private quake: { t: number; dur: number; amp: number; f: number; ax: number; az: number; ph: number } | null = null;

  constructor(public opts: EngineOpts) {
    this.rand = rng(opts.seed);
    this.friction = opts.friction ?? 0.5;
    this.world = this.createWorld();
    this.build();
    this.lastV = new Float32Array(this.blocks.length + 8);
  }

  private createWorld() {
    const tilt = ((this.opts.tilt || 0) * Math.PI) / 180;
    const world = new RAPIER.World({ x: Math.sin(tilt) * 981, y: -Math.cos(tilt) * 981, z: 0 });
    world.timestep = DT;
    // satuan cm: lengthUnit 5 → toleransi penetrasi ±0,005 cm, cukup kecil agar beda tinggi balok terasa
    // (ada balok longgar & balok menahan beban) tapi tumpukan tetap stabil
    world.lengthUnit = (globalThis as any).__LU ?? 5;
    world.numSolverIterations = 8;
    // kontak lebih kaku (bawaan 30 Hz) supaya menara 18 lapis tidak pelan-pelan miring sendiri
    const cfg = (globalThis as any).__CFG || {};
    world.integrationParameters.contact_natural_frequency = cfg.f ?? 120;
    // meja = benda kinematik: diam biasanya, tapi bisa digetarkan saat gempa (gesekan yang menggerakkan menara)
    this.table = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(150, 1, 150).setFriction(0.75).setRestitution(0.05), this.table);
    return world;
  }

  private makeBody(h: number, p: V3, q: Q4) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.04).setAngularDamping(0.08).setCanSleep(true),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(BL / 2, h / 2, BW / 2).setDensity(0.62).setFriction(this.friction).setRestitution(0.04),
      body,
    );
    return body;
  }
  private makeBlock(id: number, h: number, p: V3, q: Q4, layer: number, slot: number) {
    const b: Block = { id, body: this.makeBody(h, p, q), hy: h / 2, layer, slot, state: "tower", ref: { ...p }, bottom: layer === 0, tight: 0.5 };
    this.blocks.push(b);
    return b;
  }

  build() {
    const v = this.opts.variance ?? 0.006;
    let base = 0, id = 0;
    for (let i = 0; i < this.opts.layers; i++) {
      let maxH = 0;
      // pola beban lapis (seperti menara asli): sering balok tengah longgar, kadang satu sisi, kadang semua seret
      const r = this.rand(), looseSide = this.rand() < 0.5 ? 0 : 2;
      const pre: number[] = [];
      for (let s = 0; s < 3; s++) {
        const j = (this.rand() - 0.5) * 0.2;
        const t0 = r < 0.38 ? (s === 1 ? 0.06 : 0.5) : r < 0.72 ? (s === looseSide ? 0.08 : s === 1 ? 0.42 : 0.55) : 0.3;
        pre.push(Math.max(0.02, Math.min(1, t0 + j + (this.opts.rough || 0))));
      }
      for (let s = 0; s < 3; s++) {
        const h = BH * (1 + v * (this.rand() * 2 - 1));
        maxH = Math.max(maxH, h);
        const off = (s - 1) * (BW + GAP);
        const p = i % 2 === 0 ? { x: 0, y: base + h / 2 + 0.002, z: off } : { x: off, y: base + h / 2 + 0.002, z: 0 };
        const b = this.makeBlock(id++, h, p, i % 2 === 0 ? Q_X : Q_Z, i, s);
        // pola ini meniru menara asli: biasanya ada 1 balok longgar per lapis, balok lain agak seret
        b.tight = pre[s];
      }
      base += maxH + 0.004;
    }
  }

  /** seberapa seret balok sekarang (memperhitungkan balok yang sudah hilang di lapisnya) */
  tightness(b: Block) {
    const same = this.blocks.filter((x) => x !== b && x.layer === b.layer && x.state === "tower");
    if (same.length === 2) return b.tight;
    if (same.length === 0) return 1;
    // tinggal dua balok: keduanya menanggung lapis di atasnya
    return Math.max(0.7, b.tight);
  }
  /** gesekan efektif balok yang sedang didorong */
  private muFor(t: number) { return 0.018 + 0.45 * Math.pow(t, 1.6); }

  /** biarkan menara mengendap sebentar lalu tidurkan semua balok */
  settle(seconds = 1.2) {
    for (const b of this.blocks) { b.body.setLinearDamping(3); b.body.setAngularDamping(3); }
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) this.world.step();
    for (const b of this.blocks) { b.body.setLinearDamping(0.04); b.body.setAngularDamping(0.08); b.body.wakeUp(); }
    for (let i = 0; i < n; i++) this.world.step();
    this.markRest();
  }

  /** catat posisi sekarang sebagai posisi diam (dipanggil saat menara stabil) */
  markRest() {
    for (const b of this.blocks) if (b.state === "tower") { const t = b.body.translation(); b.ref = { x: t.x, y: t.y, z: t.z }; }
  }

  step() {
    if (this.held) this.stepHeld();
    if (this.quake) {
      const q = this.quake; q.t += DT;
      if (q.t >= q.dur) { this.table.setNextKinematicTranslation({ x: 0, y: -1, z: 0 }); this.quake = null; }
      else {
        // getaran meja: naik lalu reda, arah sedikit berputar (seperti meja disenggol / lantai bergetar)
        const env = Math.sin((Math.PI * q.t) / q.dur), w = 2 * Math.PI * q.f * q.t;
        const a = q.amp * env * Math.sin(w), b = q.amp * 0.45 * env * Math.sin(w * 1.37 + q.ph);
        this.table.setNextKinematicTranslation({ x: q.ax * a - q.az * b, y: -1, z: q.az * a + q.ax * b });
        if (((q.t / DT) | 0) % 12 === 0) for (const o of this.blocks) if (o.state === "tower") o.body.wakeUp();
      }
    }
    this.world.step();
    this.time += DT;
    if (this.hush && this.time >= this.hush) {
      this.hush = 0;
      const calmIds = new Set(this.calm.map((c) => c.id));
      for (const o of this.blocks) if (o.state === "tower" && !calmIds.has(o.id)) { o.body.setLinearDamping(0.04); o.body.setAngularDamping(0.08); }
    }
    if (this.calm.length && this.calm[0].until <= this.time) {
      for (const c of this.calm.filter((c) => c.until <= this.time)) { const b = this.blocks[c.id]; b.body.setLinearDamping(0.04); b.body.setAngularDamping(0.08); }
      this.calm = this.calm.filter((c) => c.until > this.time);
    }
    // suara benturan: perubahan kecepatan mendadak
    for (const b of this.blocks) {
      if (b.body.isSleeping()) { this.lastV[b.id] = 0; continue; }
      const lv = b.body.linvel(), sp = Math.hypot(lv.x, lv.y, lv.z);
      const dv = this.lastV[b.id] - sp;
      if (dv > 9) { const t = b.body.translation(); this.impacts.push({ x: t.x, y: t.y, z: t.z, v: dv }); }
      this.lastV[b.id] = sp;
    }
    if (this.impacts.length > 40) this.impacts.splice(0, this.impacts.length - 40);
  }

  /* ---------------- aturan ---------------- */
  layerCounts() {
    const m = new Map<number, Block[]>();
    for (const b of this.blocks) if (b.state === "tower") { const a = m.get(b.layer) || []; a.push(b); m.set(b.layer, a); }
    return m;
  }
  topLayer() { let t = 0; for (const b of this.blocks) if (b.state === "tower" && b.layer > t) t = b.layer; return t; }
  /** lapis tertinggi yang boleh diambil baloknya (di bawah lapis lengkap teratas) */
  maxTakeLayer() {
    const top = this.topLayer(), n = this.blocks.filter((b) => b.state === "tower" && b.layer === top).length;
    return n >= 3 ? top - 1 : top - 2;
  }
  canTake(b: Block) { return b.state === "tower" && b.layer <= this.maxTakeLayer(); }

  /** balok yang dianggap jatuh (selain yang sedang dipegang) */
  fallen(): Block[] {
    const out: Block[] = [];
    for (const b of this.blocks) {
      if (b.state !== "tower") continue;
      const t = b.body.translation();
      const drop = b.ref.y - t.y;
      if (b.bottom) {
        const d = Math.hypot(t.x - b.ref.x, t.z - b.ref.z);
        if (d > 6 || upY(b.body.rotation()) < 0.7) out.push(b);
      } else if (drop > BH * 0.9 || t.y < 0.9 * BH && b.layer > 0) out.push(b);
    }
    return out;
  }

  maxSpeed() {
    let m = 0;
    for (const b of this.blocks) {
      if (b.state !== "tower" || b.body.isSleeping()) continue;
      const v = b.body.linvel(); m = Math.max(m, Math.hypot(v.x, v.y, v.z));
    }
    return m;
  }

  positions(): Map<number, V3> {
    const m = new Map<number, V3>();
    for (const b of this.blocks) if (b.state === "tower") { const t = b.body.translation(); m.set(b.id, { x: t.x, y: t.y, z: t.z }); }
    return m;
  }
  /** pergeseran terbesar balok lain sejak `since` (dipakai AI untuk "meraba" balok yang longgar) */
  maxDisp(since: Map<number, V3>) {
    let m = 0;
    for (const b of this.blocks) {
      if (b.state !== "tower") continue;
      const p = since.get(b.id); if (!p) continue;
      const t = b.body.translation(); m = Math.max(m, Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z));
    }
    return m;
  }

  /* ---------------- memegang balok ---------------- */
  /** pegang balok untuk didorong/ditarik. Balok tetap dinamis dan digerakkan oleh "jari" (gaya terbatas),
      jadi balok yang menahan beban terasa seret dan bisa ikut menyeret balok di atasnya. */
  grab(id: number, speed = 14, force = 4.0) {
    const b = this.blocks[id];
    if (!b || b.state !== "tower") return false;
    if (this.held) this.letGo();
    const t = b.body.translation(), r = b.body.rotation();
    b.body.lockRotations(true, true);
    b.body.wakeUp();
    this.setFriction(b, this.muFor(this.tightness(b)), true);
    b.state = "held";
    this.held = { id, origin: { x: t.x, y: t.y, z: t.z }, axis: longAxis(r), rot: { x: r.x, y: r.y, z: r.z, w: r.w }, offset: 0, target: 0, aim: 0, speed, force, jitter: 0, strain: 0, phase: "pull", rubbing: 0, maxOut: 0, tremor: this.tremor };
    return true;
  }
  /** lepaskan balok kembali ke menara (pilih balok lain) */
  letGo() {
    const h = this.held; if (!h) return;
    const b = this.blocks[h.id];
    if (h.phase === "pull" || h.phase === "auto") {
      b.body.resetForces(true);
      b.body.lockRotations(false, true);
      this.setFriction(b, this.friction, false);
      b.state = "tower";
    }
    this.held = null;
  }
  /** Rapier menyimpan gesekan di kontak yang sudah ada, jadi collider dibuat ulang agar gesekan baru langsung berlaku */
  /** ganti gesekan balok. Rapier menyimpan gesekan di kontak yang sudah ada, jadi collider diganti.
      Collider BARU dibuat dulu baru yang lama dihapus: kalau dibalik, nomor collider lama dipakai ulang
      dan data kontak basi ikut terbawa (balok bisa menembus balok di bawahnya). */
  private setFriction(b: Block, mu: number, min: boolean) {
    const old = b.body.collider(0);
    const d = RAPIER.ColliderDesc.cuboid(BL / 2, b.hy, BW / 2).setDensity(0.62).setFriction(mu).setRestitution(0.04);
    if (min) d.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
    this.world.createCollider(d, b.body);
    if (old) this.world.removeCollider(old, true);
    // kontak baru belum "hangat": redam menara sebentar supaya hentakan kecilnya tidak menumpuk jadi goyangan
    this.hush = this.time + 0.2;
    for (const o of this.blocks) if (o.state === "tower") { o.body.wakeUp(); o.body.setLinearDamping(5); o.body.setAngularDamping(5); }
  }
  private hush = 0;
  setPull(target: number) {
    const h = this.held; if (!h || h.phase !== "pull") return;
    h.target = Math.max(-CLEAR, Math.min(CLEAR, target));
  }

  private stepHeld() {
    const h = this.held!, b = this.blocks[h.id];
    if (h.phase === "pull" || h.phase === "auto") {
      if (h.phase === "pull" && Math.abs(h.offset) >= GRIP) { h.phase = "auto"; h.target = Math.sign(h.offset) * (CLEAR + 0.6); }
      const vmax = (h.phase === "auto" ? 14 : h.speed) * DT;
      h.aim += Math.max(-vmax, Math.min(vmax, h.target - h.aim));
      const t = b.body.translation(), v = b.body.linvel(), m = b.body.mass();
      const dx = t.x - h.origin.x, dz = t.z - h.origin.z;
      h.offset = dx * h.axis.x + dz * h.axis.z;
      h.maxOut = Math.max(h.maxOut || 0, Math.abs(h.offset));
      const lat = -dx * h.axis.z + dz * h.axis.x;
      const va = v.x * h.axis.x + v.z * h.axis.z, vl = -v.x * h.axis.z + v.z * h.axis.x;
      h.rubbing = Math.abs(va);
      // getaran tangan (AI ceroboh / gempa): target menyamping kecil
      const j = h.jitter ? Math.sin(this.time * 37) * h.jitter + Math.sin(this.time * 23 + 1) * h.jitter * 0.6 : 0;
      // jari gemetar: gaya bergetar kecil (± 8–11 kali/detik) dari ujung jari, searah tarikan & ke samping.
      // `tremor` = besar gaya relatif terhadap berat balok
      const tw = (h.tremor || 0) * m * 981;
      const ta = tw ? (Math.sin(this.time * 67 + 0.7) * 0.6 + Math.sin(this.time * 49 + 2.1) * 0.4) * tw : 0;
      const tl = tw ? (Math.sin(this.time * 61) * 0.6 + Math.sin(this.time * 53 + 1.3) * 0.4) * tw * 0.7 : 0;
      const fmax = m * 981 * (h.phase === "auto" ? Math.max(h.force, 3.2) : h.force);
      // "motor" kecepatan dengan gaya terbatas: jari mengejar posisi target, tapi tenaganya ada batasnya
      const vd = Math.max(-25, Math.min(25, (h.aim - h.offset) * 14));
      let fa = (m * (vd - va)) / DT;
      // makin jauh jari "mendahului" balok, makin keras ia menekan (sampai batas tenaga jari)
      const lag = h.aim - h.offset;
      fa += Math.sign(lag) * fmax * Math.min(1, Math.abs(lag) / 1.2) * 0.8;
      const sat = Math.abs(fa) > fmax;
      fa = Math.max(-fmax, Math.min(fmax, fa));
      const vlD = Math.max(-10, Math.min(10, (j - lat) * 14));
      let fl = (m * (vlD - vl)) / DT;
      fl = Math.max(-fmax * 0.6, Math.min(fmax * 0.6, fl));
      h.strain = h.strain * 0.85 + (sat && Math.abs(va) < 2 ? 1 : Math.min(1, Math.abs(fa) / fmax) * 0.45) * 0.15;
      b.body.resetForces(false);
      b.body.addForce({ x: h.axis.x * (fa + ta) - h.axis.z * (fl + tl), y: 0, z: h.axis.z * (fa + ta) + h.axis.x * (fl + tl) }, true);
      // tersendat-sendat (stick-slip): mendorong balok seret dengan keras membuat lapis di sekitarnya bergetar
      if (h.strain > 0.7 && Math.abs(h.offset) < GRIP) {
        const k = (h.strain - 0.7) * 1.6, L = b.layer;
        for (const o of this.blocks) {
          if (o.state !== "tower" || Math.abs(o.layer - L) !== 1) continue;
          const mm = o.body.mass();
          o.body.applyImpulse({ x: h.axis.x * mm * 1.6 * k * (this.rand() - 0.5), y: 0, z: h.axis.z * mm * 1.6 * k * (this.rand() - 0.5) }, true);
        }
      }
      if (Math.abs(h.offset) >= CLEAR - 0.05) {
        // sudah lepas dari menara: tangan mengangkatnya
        b.body.resetForces(false);
        b.body.lockRotations(false, false);
        this.setFriction(b, this.friction, false);
        b.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
        h.rubbing = 0; h.strain = 0;
        const top = this.towerTopY();
        const c = this.towerCenter();
        const dir = Math.sign(h.offset) || 1;
        // jauhkan dulu dari menara sampai bebas dari balok mana pun di atasnya (termasuk balok yang menonjol),
        // baru naik — tangan tidak "menyendok" balok lain
        const ux = h.axis.x * dir, uz = h.axis.z * dir;
        let reach = -Infinity;
        for (const o of this.blocks) {
          if (o.state !== "tower" || o.id === b.id) continue;
          const ot = o.body.translation(); if (ot.y + o.hy < t.y - BH) continue;
          const oa = longAxis(o.body.rotation());
          const ext = Math.abs(oa.x * ux + oa.z * uz) * BL / 2 + Math.abs(-oa.z * ux + oa.x * uz) * BW / 2;
          reach = Math.max(reach, ot.x * ux + ot.z * uz + ext);
        }
        const nearEnd = t.x * ux + t.z * uz - BL / 2;
        const out = Math.min(12, Math.max(2.5, reach + 0.8 - nearEnd));
        const hover = { x: c.x + ux * 2.5, y: top + 5.5, z: c.z + uz * 2.5 };
        this.carry(b, true);
        h.phase = "lift";
        h.path = { from: { x: t.x, y: t.y, z: t.z }, to: hover, rFrom: b.body.rotation(), rTo: h.rot, t: 0, dur: 1.25 + Math.max(0, out - 2.5) * 0.06, arc: 1.5, out };
      }
      return;
    }
    if (h.path) {
      const p = h.path;
      p.t = Math.min(p.dur, p.t + DT);
      const k = p.t / p.dur, e = k * k * (3 - 2 * k);
      // naik dulu, baru ke samping (supaya tidak menyerempet menara)
      const ey = Math.min(1, k * 1.8), ey2 = ey * ey * (3 - 2 * ey);
      let y = p.from.y + (p.to.y - p.from.y) * ey2;
      let x = p.from.x + (p.to.x - p.from.x) * e, z = p.from.z + (p.to.z - p.from.z) * e;
      if (h.phase === "lift") {
        // 1) menjauh dari menara 2,5 cm, 2) naik tegak sampai di atas puncak, 3) bergeser ke atas menara
        const sm = (a: number, b: number) => { const q = Math.max(0, Math.min(1, (k - a) / (b - a))); return q * q * (3 - 2 * q); };
        const e0 = sm(0, 0.22), e1 = sm(0.22, 0.62), e2 = sm(0.62, 1);
        const dir = Math.sign(h.offset) || 1;
        const o = p.out ?? 2.5;
        const ox = p.from.x + h.axis.x * dir * o * e0, oz = p.from.z + h.axis.z * dir * o * e0;
        y = p.from.y + (p.to.y - p.from.y) * e1;
        x = ox + (p.to.x - (p.from.x + h.axis.x * dir * o)) * e2; z = oz + (p.to.z - (p.from.z + h.axis.z * dir * o)) * e2;
      }
      if (h.phase === "drop") {
        // geser mendatar di atas puncak dulu, baru turun tegak lurus ke tempatnya (tidak menyenggol balok tetangga)
        const high = Math.max(p.from.y, p.to.y + p.arc);
        const k1 = Math.min(1, k / 0.62), e1 = k1 * k1 * (3 - 2 * k1);
        const k2 = Math.max(0, (k - 0.62) / 0.38), e2 = k2 * k2 * (3 - 2 * k2);
        x = p.from.x + (p.to.x - p.from.x) * e1; z = p.from.z + (p.to.z - p.from.z) * e1;
        y = k < 0.62 ? p.from.y + (high - p.from.y) * e1 : high + (p.to.y - high) * e2;
      }
      const q = slerp(p.rFrom, p.rTo, h.phase === "drop" ? Math.min(1, e * 1.6) : e);
      b.body.setNextKinematicTranslation({ x, y, z });
      b.body.setNextKinematicRotation(q);
      if (p.t >= p.dur) {
        h.path = undefined;
        if (h.phase === "lift") h.phase = "hover";
        else if (h.phase === "drop") this.release();
      }
    }
  }
  /** true saat balok sudah melayang di atas menara dan siap ditaruh */
  get hovering() { return this.held?.phase === "hover"; }
  get pulling() { return this.held?.phase === "pull"; }

  towerTopY() {
    let m = 0;
    for (const b of this.blocks) if (b.state === "tower") { const t = b.body.translation(); m = Math.max(m, t.y + b.hy); }
    return m;
  }
  towerCenter(): V3 {
    // pusat menara dari lapis paling bawah yang masih utuh
    const bs = this.blocks.filter((b) => b.state === "tower" && b.layer <= 1);
    if (!bs.length) return { x: 0, y: 0, z: 0 };
    let x = 0, z = 0;
    for (const b of bs) { const t = b.body.translation(); x += t.x; z += t.z; }
    return { x: x / bs.length, y: 0, z: z / bs.length };
  }

  /** tempat-tempat yang bisa diisi di puncak menara */
  /** pusat kolom menara (x,z) dari dua lapis teratas: tiap balok memberi satu persamaan di arah
      tegak lurus sumbunya (posisi slotnya), lalu diselesaikan kuadrat terkecil. Tidak bergeser walau
      ada balok yang hilang atau menonjol keluar. */
  private columnCenter(layers: number[]) {
    let A11 = 0, A12 = 0, A22 = 0, b1 = 0, b2 = 0, n = 0, sx = 0, sz = 0;
    for (const b of this.blocks) {
      if (b.state !== "tower" || !layers.includes(b.layer)) continue;
      const t = b.body.translation(), a = longAxis(b.body.rotation());
      const nx = -a.z, nz = a.x, d = t.x * nx + t.z * nz - (b.slot - 1) * (BW + GAP);
      A11 += nx * nx; A12 += nx * nz; A22 += nz * nz; b1 += nx * d; b2 += nz * d;
      sx += t.x; sz += t.z; n++;
    }
    const det = A11 * A22 - A12 * A12;
    if (n && Math.abs(det) > 0.05) return { x: (A22 * b1 - A12 * b2) / det, z: (A11 * b2 - A12 * b1) / det };
    if (n) return { x: sx / n, z: sz / n };
    const c = this.towerCenter(); return { x: c.x, z: c.z };
  }

  /** tempat-tempat yang bisa diisi di puncak menara (rapi mengikuti grid menara) */
  slots(): { layer: number; slot: number; pos: V3; rot: Q4 }[] {
    const top = this.topLayer();
    const inTop = this.blocks.filter((b) => b.state === "tower" && b.layer === top);
    const full = inTop.length >= 3;
    const layer = full ? top + 1 : top;
    const used = new Set(full ? [] : inTop.map((b) => b.slot));
    const below = full ? top : top - 1; // lapis tempat balok baru akan bertumpu
    const support = this.blocks.filter((b) => b.state === "tower" && b.layer === below);
    // arah: sama dengan balok yang sudah ada di lapis ini, atau tegak lurus lapis penumpu
    let axis: V3;
    if (!full && inTop.length) {
      // rata-rata arah balok di lapis ini (tanda disamakan)
      const a0 = longAxis(inTop[0].body.rotation());
      let ax = 0, az = 0;
      for (const b of inTop) { const a = longAxis(b.body.rotation()); const sg = a.x * a0.x + a.z * a0.z < 0 ? -1 : 1; ax += a.x * sg; az += a.z * sg; }
      const l = Math.hypot(ax, az) || 1; axis = { x: ax / l, y: 0, z: az / l };
    } else {
      const a0 = support[0] ? longAxis(support[0].body.rotation()) : { x: 1, y: 0, z: 0 };
      let ax = 0, az = 0;
      for (const b of support) { const a = longAxis(b.body.rotation()); const sg = a.x * a0.x + a.z * a0.z < 0 ? -1 : 1; ax += a.x * sg; az += a.z * sg; }
      const l = Math.hypot(ax, az) || 1;
      axis = { x: -az / l, y: 0, z: ax / l };
    }
    const rot = yawQuat(Math.atan2(-axis.z, axis.x));
    const c = this.columnCenter(full ? [top, top - 1] : [top, top - 1, top - 2]);
    const px = -axis.z, pz = axis.x;
    const out = [];
    // posisi tegak-lurus: ikuti balok tetangga yang sudah ada di lapis ini (supaya tidak menindih / menekan mereka)
    const W = BW + GAP + 0.02;
    const q0 = c.x * px + c.z * pz;
    const along0 = c.x * axis.x + c.z * axis.z;
    for (let s = 0; s < 3; s++) {
      if (used.has(s)) continue;
      let q = q0 + (s - 1) * (BW + GAP);
      if (!full && inTop.length) {
        let sum = 0, n = 0;
        for (const b of inTop) { const t = b.body.translation(); sum += t.x * px + t.z * pz + (s - b.slot) * W; n++; }
        q = sum / n;
      }
      const x = px * q + axis.x * along0, z = pz * q + axis.z * along0;
      // tinggi: puncak tertinggi balok penumpu yang benar-benar berada di bawah tapak slot ini
      let yTop = 0;
      for (const b of support) {
        const t = b.body.translation(), a = longAxis(b.body.rotation());
        const dx = x - t.x, dz = z - t.z;
        const along = Math.abs(dx * a.x + dz * a.z), across = Math.abs(-dx * a.z + dz * a.x);
        if (along < BL / 2 + BW / 2 && across < BW / 2 + BL / 2) yTop = Math.max(yTop, t.y + b.hy);
      }
      if (!yTop) yTop = this.towerTopY();
      out.push({ layer, slot: s, pos: { x, y: yTop + BH / 2 + 0.05, z }, rot });
    }
    return out;
  }

  /** taruh balok yang sedang melayang ke sebuah slot (dengan sedikit meleset bila `err` > 0) */
  place(slot: { layer: number; slot: number; pos: V3; rot: Q4 }, err = 0, yawErr = 0) {
    const h = this.held; if (!h || h.phase !== "hover") return false;
    const b = this.blocks[h.id];
    const t = b.body.translation();
    const to = { x: slot.pos.x + err * (this.rand() * 2 - 1), y: slot.pos.y, z: slot.pos.z + err * (this.rand() * 2 - 1) };
    const rTo = yawErr ? mulQ(yawQuat(yawErr * (this.rand() * 2 - 1)), slot.rot) : slot.rot;
    h.phase = "drop";
    this.carry(b, false);
    h.path = { from: { x: t.x, y: t.y, z: t.z }, to, rFrom: b.body.rotation(), rTo, t: 0, dur: 1.0, arc: BH + 0.8 };
    b.layer = slot.layer; b.slot = slot.slot; b.bottom = false;
    return true;
  }
  /** balok yang sedang dibawa tangan (naik & melayang) tidak bertabrakan: balok lain tidak bisa
      terangkat atau tertumpuk di atasnya. Tabrakan aktif lagi saat diturunkan ke tempatnya. */
  private carry(b: Block, on: boolean) {
    const c = b.body.collider(0); if (!c) return;
    c.setCollisionGroups(on ? 0x00010000 : 0xffffffff);
  }
  private release() {
    const h = this.held!; const b = this.blocks[h.id];
    b.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.state = "tower";
    const t = b.body.translation(); b.ref = { x: t.x, y: t.y - 0.05, z: t.z };
    b.body.setLinearDamping(6); b.body.setAngularDamping(8);
    this.calm.push({ id: b.id, until: this.time + 0.45 });
    this.held = null;
  }

  /** gempa kecil / meja tersenggol */
  shake(power: number) {
    // meja bergetar ±1,7–2,1 mm sekitar 7 kali/detik selama ± 0,9 detik; menara ikut bergoyang lewat gesekan
    const ang = this.rand() * Math.PI * 2;
    this.quake = { t: 0, dur: 0.85 + this.rand() * 0.25, amp: Math.min(0.21, 0.17 + Math.max(0, power - 18) * 0.004), f: 6.5 + this.rand() * 1.5, ax: Math.cos(ang), az: Math.sin(ang), ph: this.rand() * 3 };
    for (const b of this.blocks) if (b.state === "tower") b.body.wakeUp();
  }
  get quaking() { return !!this.quake; }
  /** posisi meja saat ini (untuk tampilan: meja ikut bergetar) */
  tableOffset() { const t = this.table.translation(); return { x: t.x, z: t.z }; }

  /* ---------------- sinkron online ---------------- */
  snapshot(): number[][] {
    return this.blocks.map((b) => {
      const t = b.body.translation(), r = b.body.rotation();
      return [r4(t.x), r4(t.y), r4(t.z), r5(r.x), r5(r.y), r5(r.z), r5(r.w), b.layer, b.slot, b.state === "tower" ? 0 : b.state === "held" ? 1 : 2];
    });
  }
  /** muat keadaan menara (dari lawan online). Dunia fisika dibuat ulang supaya tidak ada sisa kontak lama. */
  load(s: number[][]) {
    this.held = null;
    this.world.free();
    this.world = this.createWorld();
    s.forEach((a, i) => {
      const b = this.blocks[i]; if (!b) return;
      b.body = this.makeBody(b.hy * 2, { x: a[0], y: a[1], z: a[2] }, { x: a[3], y: a[4], z: a[5], w: a[6] });
      b.layer = a[7]; b.slot = a[8]; b.state = "tower"; b.bottom = b.bottom && a[7] === 0;
    });
    this.markRest();
  }
  /** pose ringkas balok yang bergerak (untuk siaran ke lawan) */
  moving(all = false): number[][] {
    const out: number[][] = [];
    for (const b of this.blocks) {
      if (!all && b.body.isSleeping() && b.state === "tower") continue;
      const t = b.body.translation(), r = b.body.rotation();
      out.push([b.id, r3(t.x), r3(t.y), r3(t.z), r4(r.x), r4(r.y), r4(r.z), r4(r.w)]);
    }
    return out;
  }

  free() { this.world.free(); }
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r5 = (v: number) => Math.round(v * 100000) / 100000;

export function yawQuat(a: number): Q4 { return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }; }
function yawOnly(q: Q4): Q4 { const a = longAxis(q); return yawQuat(Math.atan2(-a.z, a.x)); }
export function mulQ(a: Q4, b: Q4): Q4 {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}
export function slerp(a: Q4, b: Q4, t: number): Q4 {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let k0 = 1 - t, k1 = t;
  if (cos < 0.9995) { const th = Math.acos(cos), s = Math.sin(th); k0 = Math.sin((1 - t) * th) / s; k1 = Math.sin(t * th) / s; }
  const x = a.x * k0 + bx * k1, y = a.y * k0 + by * k1, z = a.z * k0 + bz * k1, w = a.w * k0 + bw * k1;
  const l = Math.hypot(x, y, z, w) || 1;
  return { x: x / l, y: y / l, z: z / l, w: w / l };
}
