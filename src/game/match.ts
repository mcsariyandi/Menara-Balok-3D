import { t as tr } from "../i18n";
/* Pengendali pertandingan: giliran, aturan, AI, input sentuh/mouse, kamera, suara, dan sinkron online.
   Online: perangkat pemain yang sedang giliran menjalankan fisika (otoritas) dan menyiarkan pose balok;
   di akhir giliran keadaan menara lengkap dikirim, lalu otoritas pindah ke lawan. */
import { Engine, initPhysics, DT, COMMIT, type Block, type V3 } from "./engine";
import { View, type Quality } from "./render";
import { blockSetById } from "./skins";
import * as audio from "./audio";

export type PlayerKind = "human" | "ai" | "remote";
export type Player = { name: string; kind: PlayerKind; av: string; skill?: number; u?: string; rating?: number };
export type MatchMode = "career" | "local" | "practice" | "daily" | "online";
export type MatchConfig = {
  mode: MatchMode; players: Player[]; seed: number; layers: number;
  timer?: number; slippery?: boolean; rough?: boolean; tilt?: number; quake?: boolean;
  blocks: string; table: string; quality: Quality; camAssist: boolean; hints: boolean;
  first?: number; me?: number;
  send?: (t: string, d?: unknown, reliable?: boolean) => void;
};
export type Phase = "loading" | "intro" | "turn" | "settle" | "collapse" | "over";
export type Reason = "fall" | "time" | "resign" | "left";
export type Hud = {
  phase: Phase; turn: number; moves: number; timeLeft: number; strain: number; hint: string;
  held: string | null; layers: number; loser: number; reason: Reason | null;
  myTurn: boolean; slowTurns: number[]; turnTimes: number[]; maxLayers: number; pulled: number[]; gone: number[];
  committed: boolean; out: number; // balok sudah keluar ¼ (wajib diselesaikan); out = 0..1 menuju batas ¼
};

type Waiter = { t: number; res: () => void };

export class Match {
  engine!: Engine;
  view!: View;
  phase: Phase = "loading";
  turn = 0;
  moves = 0;
  timeLeft = 0;
  turnTime = 0;
  loser = -1;
  reason: Reason | null = null;
  simTime = 0;
  private acc = 0;
  private raf = 0;
  private last = 0;
  private waiters: Waiter[] = [];
  private token = 0;
  private placed = false;
  /** jeda (hanya berlaku di luar mode online): fisika, waktu & AI berhenti */
  paused = false;
  private lockedId = -1;
  private settleT = 0;
  private calmT = 0;
  private collapseT = 0;
  private quakeT = 6;
  private quakeWarned = false;
  private sendT = 0;
  private hudT = 0;
  private toastMsg = "";
  private toastT = 0;
  private aiState = "";
  private slotsShown = false;
  turnTimes: number[] = [];
  slowTurns: number[] = [];
  pulled: number[] = [];
  maxLayers = 18;
  destroyed = false;
  onToast: ((m: string, warn?: boolean) => void) | null = null;
  onOver: ((h: Hud) => void) | null = null;
  onEmote: ((from: number, e: string) => void) | null = null;
  /** pemain online yang keluar/terputus (gilirannya dilewati) */
  gone = new Set<number>();
  /** keadaan menara di akhir giliran terakhir (untuk mengambil alih giliran pemain yang terputus) */
  private lastSnap: number[][] | null = null;
  private nextAlive(from: number) {
    const n = this.cfg.players.length;
    for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!this.gone.has(i)) return i; }
    return from;
  }

  constructor(public canvas: HTMLCanvasElement, public cfg: MatchConfig, public onHud: (h: Hud) => void) {
    this.turn = cfg.first ?? 0;
    this.pulled = cfg.players.map(() => 0);
    this.slowTurns = cfg.players.map(() => 0);
  }

  get cur() { return this.cfg.players[this.turn]; }
  get online() { return this.cfg.mode === "online"; }
  /** perangkat ini yang menjalankan fisika sekarang? */
  get authority() { return !this.online || this.turn === this.cfg.me || this.phase === "loading" || this.phase === "intro"; }
  get myTurn() { return this.cur?.kind === "human" && (!this.online || this.turn === this.cfg.me); }

  async start() {
    await initPhysics();
    const c = this.cfg;
    this.engine = new Engine({ seed: c.seed, layers: c.layers, friction: c.slippery ? 0.36 : 0.5, tilt: c.tilt, rough: c.rough ? 0.12 : 0 });
    this.engine.settle();
    this.lastSnap = this.engine.snapshot();
    this.maxLayers = c.layers;
    this.view = new View(this.canvas, c.quality);
    this.view.resize();
    const set = blockSetById(c.blocks);
    await this.view.setSkins(c.blocks, c.table);
    if (this.destroyed) { this.view.dispose(); return; }
    this.view.bind(this.engine, set.paint);
    const top = this.engine.towerTopY();
    this.view.cam = { yaw: 0.2, pitch: 0.55, dist: 95, ty: top * 0.45, cx: 0, cz: 0 };
    this.view.goal = { yaw: 0.75, pitch: 0.3, dist: 64, ty: top * 0.5 + 1 };
    this.attachInput();
    (window as any).__match = this;
    window.addEventListener("resize", this.onResize);
    this.phase = "intro";
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    await this.wait(1.3);
    if (this.destroyed) return;
    this.beginTurn(this.turn);
  }

  private onResize = () => this.view?.resize();

  private wait(s: number) { return new Promise<void>((res) => this.waiters.push({ t: this.simTime + s, res })); }

  /* ---------------- loop ---------------- */
  private loop = (now: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.paused && !this.online ? 0 : Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.simTime += dt;
    for (const w of this.waiters.filter((w) => w.t <= this.simTime)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.res(); }

    const e = this.engine;
    const stepping = this.authority && this.phase !== "over" || (this.phase === "over" && !this.online);
    if (stepping && this.phase !== "loading") {
      this.acc += dt;
      let n = 0;
      while (this.acc >= DT && n < 5) { e.step(); this.acc -= DT; n++; }
      if (n === 5) this.acc = 0;
    }

    // suara benturan
    if (e.impacts.length) {
      for (const im of e.impacts.splice(0)) {
        const s = this.view.toScreen(im);
        audio.knock(im.v, (s.x / (this.canvas.clientWidth || 1)) * 2 - 1);
      }
    }
    if (e.held && e.held.phase === "pull" && this.authority && dt > 0) audio.rubbing(e.held.rubbing, e.held.strain); else audio.stopRub();
    // balok baru saja melewati batas ¼: beri tanda (bunyi & getar) bahwa balok ini wajib diselesaikan
    if (e.held && this.committed && this.lockedId !== e.held.id) {
      this.lockedId = e.held.id;
      if (this.myTurn) { audio.sfx.click(); audio.vibrate(25); }
    }

    if (this.authority) this.rules(dt);
    else if (this.phase === "turn" || this.phase === "settle") { this.timeLeft = Math.max(0, this.timeLeft - dt); this.turnTime += dt; }
    else if (this.phase === "collapse") { this.collapseT += dt; if (this.collapseT > 2.6) this.finish(); }

    // siaran pose ke lawan
    if (this.online && this.authority && (this.phase === "turn" || this.phase === "settle" || this.phase === "collapse")) {
      this.sendT -= dt;
      if (this.sendT <= 0) {
        this.sendT = 0.08;
        const h = e.held;
        this.cfg.send?.("st", { k: this.moves, b: e.moving(), h: h ? h.id : -1, p: h ? h.phase : "" }, false);
      }
    }

    this.view.setArrows(!!e.held && e.held.phase === "pull" && this.myTurn && this.phase === "turn");
    this.view.frame(dt, e, this.online && !this.authority);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.1; this.emit(); }
    if (this.toastT > 0) this.toastT -= dt;
  };

  private rules(dt: number) {
    const e = this.engine;
    if (this.phase === "turn" || this.phase === "settle") {
      this.turnTime += dt;
      if (this.cfg.timer && this.phase === "turn") {
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) { this.collapse(this.turn, "time"); return; }
      }
      if (this.cfg.quake) {
        this.quakeT -= dt;
        // aba-aba dulu (pemberitahuan kecil, bukan peringatan merah), lalu meja bergetar
        if (!this.quakeWarned && this.quakeT <= 1.6) { this.quakeWarned = true; this.toast(tr("quakeSoon")); audio.vibrate(30); }
        if (this.quakeT <= 0) { this.quakeT = 12 + Math.random() * 5; this.quakeWarned = false; e.shake(18 + Math.random() * 10); audio.vibrate(120); }
      }
      const fell = e.fallen();
      if (fell.length) {
        this.logAI("JATUH: " + fell.map((b) => { const t = b.body.translation(); return `L${b.layer}s${b.slot} y${t.y.toFixed(2)}/ref${b.ref.y.toFixed(2)} dx${(t.x - b.ref.x).toFixed(1)} dz${(t.z - b.ref.z).toFixed(1)}`; }).join(", ") + ` held=${e.held ? e.held.id + ":" + e.held.phase + ":" + e.held.offset.toFixed(2) : "-"}`);
        this.collapse(this.turn, "fall"); return;
      }
    }
    if (this.phase === "turn") {
      const h = e.held;
      if (h && h.phase === "hover" && !this.slotsShown) {
        this.slotsShown = true;
        this.pulled[this.turn]++;
        this.view.focusY(e.towerTopY() - 3);
        if (this.myTurn) { this.view.showSlots(e.slots()); audio.vibrate(15); }
      }
      if (!h && this.placed) { this.phase = "settle"; this.settleT = 0; this.calmT = 0; audio.sfx.place(); }
    } else if (this.phase === "settle") {
      this.settleT += dt;
      const v = e.maxSpeed();
      this.calmT = v < 0.8 ? this.calmT + dt : 0;
      if ((this.settleT > 1.1 && this.calmT > 0.35) || this.settleT > 4) this.endTurn();
    } else if (this.phase === "collapse") {
      this.collapseT += dt;
      if (this.collapseT > 2.6) this.finish();
    }
  }

  /* ---------------- giliran ---------------- */
  private beginTurn(i: number) {
    this.turn = i;
    this.token++;
    this.phase = "turn";
    this.placed = false;
    this.slotsShown = false;
    this.timeLeft = this.cfg.timer || 0;
    this.turnTime = 0;
    this.aiState = "";
    this.view.select(-1);
    this.view.hideSlots();
    this.view.focusY(Math.min(this.engine.towerTopY() * 0.5 + 1, 26));
    if (this.cfg.players.length > 1) audio.sfx.turn();
    const p = this.cur;
    if (p.kind === "ai" && this.authority) this.runAI(p, this.token);
    this.emit();
  }

  private endTurn() {
    const e = this.engine;
    e.markRest();
    this.moves++;
    this.turnTimes.push(this.turnTime);
    if (this.turnTime > 20 && this.cur.kind === "human") this.slowTurns[this.turn]++;
    this.maxLayers = Math.max(this.maxLayers, e.topLayer() + 1);
    const next = this.cfg.players.length > 1 ? this.nextAlive(this.turn) : this.turn;
    this.lastSnap = e.snapshot();
    if (this.online) this.cfg.send?.("turn", { k: this.moves, s: this.lastSnap, nx: next, ml: this.maxLayers });
    this.beginTurn(next);
  }

  /** pemain `who` kalah (menara roboh / waktu habis / menyerah / keluar) */
  collapse(who: number, reason: Reason) {
    if (this.phase === "collapse" || this.phase === "over") return;
    this.token++;
    this.loser = who; this.reason = reason;
    this.phase = "collapse"; this.collapseT = 0;
    this.view.hideSlots(); this.view.select(-1);
    audio.stopRub();
    if (reason === "fall") { audio.vibrate(260); }
    if (this.online && (this.authority || reason === "resign" || reason === "time") && reason !== "left") this.cfg.send?.("lose", { k: this.moves, w: who, r: reason });
    if (reason !== "fall") this.collapseT = 1.4;
    this.emit();
  }
  private finish() {
    if (this.phase === "over") return;
    this.phase = "over";
    this.view.goal = { ...this.view.goal, dist: 78, pitch: 0.42 };
    this.emit();
    this.onOver?.(this.hud());
  }

  resign() {
    const me = this.online ? this.cfg.me! : this.turn;
    this.collapse(me, "resign");
  }
  /** pemain i keluar / terputus lama */
  peerLeft(i: number) {
    if (this.phase === "over" || this.phase === "collapse" || this.gone.has(i) || i === this.cfg.me) return;
    this.gone.add(i);
    this.toast(tr("playerLeft", { n: this.cfg.players[i]?.name || tr("player") }));
    const alive = this.cfg.players.map((_, k) => k).filter((k) => !this.gone.has(k));
    if (alive.length <= 1) { this.collapse(i, "left"); return; }
    if (this.turn === i && this.cfg.me === 0 && this.lastSnap) {
      // tuan rumah mengambil alih: menara dikembalikan ke akhir giliran sebelumnya, giliran diteruskan
      this.engine.load(this.lastSnap);
      this.view.remote.clear();
      this.view.syncFromEngine(this.engine);
      const next = this.nextAlive(i);
      this.cfg.send?.("turn", { k: this.moves, s: this.lastSnap, nx: next, ml: this.maxLayers });
      this.beginTurn(next);
    }
    this.emit();
  }

  /* ---------------- pesan online ---------------- */
  onNet(t: string, d: any, from = 0) {
    if (!this.engine || !this.online) return;
    if (t === "st" && !this.authority && from === this.turn && d && Array.isArray(d.b)) {
      for (const a of d.b) if (Array.isArray(a) && a.length === 8) this.view.setRemote(a[0], { x: a[1], y: a[2], z: a[3] }, { x: a[4], y: a[5], z: a[6], w: a[7] });
      const h = Number(d.h);
      if (h !== this.view.selected) this.view.select(h >= 0 ? h : -1);
      this.aiState = d.p === "pull" || d.p === "auto" ? "pull" : d.p === "hover" || d.p === "drop" || d.p === "lift" ? "place" : "";
    } else if (t === "turn" && d && Array.isArray(d.s)) {
      if (this.phase === "over" || this.phase === "collapse") return;
      if (from !== this.turn && !(from === 0 && this.gone.has(this.turn))) return;
      this.engine.load(d.s);
      this.lastSnap = d.s;
      this.view.remote.clear();
      this.view.syncFromEngine(this.engine);
      this.moves = Number(d.k) || this.moves + 1;
      this.maxLayers = Math.max(this.maxLayers, Number(d.ml) || 0);
      this.turnTimes.push(this.turnTime);
      const nx = Number(d.nx) || 0;
      this.beginTurn(this.gone.has(nx) ? this.nextAlive(nx) : nx);
    } else if (t === "lose" && d) {
      const w = Number(d.w);
      if (this.phase !== "collapse" && this.phase !== "over") {
        this.loser = w; this.reason = (["fall", "time", "resign", "left"].includes(d.r) ? d.r : "fall") as Reason;
        this.phase = "collapse"; this.collapseT = d.r === "fall" ? 0 : 1.4;
        this.view.hideSlots(); this.view.select(-1);
        if (d.r === "fall") audio.vibrate(200);
        this.emit();
      }
    } else if (t === "gone" && d) {
      this.peerLeft(Number(d.i));
    } else if (t === "emo" && d && typeof d.e === "string") {
      this.onEmote?.(from, d.e.slice(0, 8));
    }
  }
  /* ---------------- AI ---------------- */
  private structRisk(b: Block) {
    const e = this.engine;
    const same = e.blocks.filter((x) => x.state === "tower" && x.layer === b.layer && x !== b);
    const slots = same.map((x) => x.slot);
    if (same.length === 2) return b.slot === 1 ? 0.04 : 0.12;           // lapis penuh
    if (same.length === 1) {
      if (slots[0] === 1) return 0.32;                                   // tersisa balok tengah saja
      return 1;                                                          // tersisa satu sisi → roboh
    }
    return 1;
  }
  /** balok yang sudah dicoba AI dan ternyata seret: id → jumlah balok di lapisnya saat dicoba
      (kalau lapisnya berubah, balok itu boleh dicoba lagi karena bebannya ikut berubah) */
  private aiStuck = new Map<number, number>();
  aiLog: string[] = [];
  private logAI(m: string) { this.aiLog.push(m); if (this.aiLog.length > 120) this.aiLog.shift(); }
  private layerCount(L: number) { return this.engine.blocks.filter((x) => (x.state === "tower" || x.state === "held") && x.layer === L).length; }

  private async runAI(p: Player, tok: number) {
    const e = this.engine, s = p.skill ?? 0.5;
    const alive = () => this.token === tok && this.phase === "turn" && !this.destroyed;
    const hurry = () => !!this.cfg.timer && this.timeLeft < 9;
    this.aiState = "think";
    await this.wait(0.6 + Math.random() * 0.8 + (1 - s) * 0.4);
    if (!alive()) return;
    // lupakan catatan "seret" untuk balok yang lapisnya sudah berubah
    for (const [id, n] of this.aiStuck) { const b = e.blocks[id]; if (!b || b.state !== "tower" || this.layerCount(b.layer) !== n) this.aiStuck.delete(id); }

    const temp = 0.4 * (1 - s) + 0.02;
    const ranked = e.blocks.filter((b) => e.canTake(b))
      .map((b) => ({ b, k: this.structRisk(b) + (this.aiStuck.has(b.id) ? 2 : 0) - temp * Math.log(-Math.log(Math.random() + 1e-9)) }))
      .sort((a, b) => a.k - b.k).map((x) => x.b);
    // balok yang berisiko meruntuhkan (sisa satu sisi) hanya dicoba paling akhir
    const safe = ranked.filter((b) => this.structRisk(b) < 1), risky = ranked.filter((b) => this.structRisk(b) >= 1);
    const order = [...safe, ...risky];
    const maxTries = Math.min(order.length, 5 + Math.round(s * 5));
    const tol = 0.22 - 0.14 * s; // seberapa banyak menara boleh ikut bergeser saat meraba
    let tried = 0;
    const tested: { b: Block; strain: number }[] = [];

    /** coba tarik keluar balok b; true bila berhasil sampai terangkat */
    const attempt = async (b: Block, probe: boolean, force: number): Promise<"ok" | "stuck" | "risky" | "dead"> => {
      if (!e.grab(b.id, 5 + (1 - s) * 7, force)) return "stuck";
      e.held!.jitter = (1 - s) * 0.05;
      this.view.select(b.id);
      this.aiState = "pull";
      if (this.cfg.camAssist && !this.online) this.view.faceAxis(e.held!.axis, b.body.translation().y);
      await this.wait(0.35);
      if (!alive() || !e.held) return "dead";
      const dir = Math.random() < 0.5 ? 1 : -1;
      const giveUp = async () => { e.setPull(0); await this.wait(0.45); if (!alive()) return; e.letGo(); this.view.select(-1); await this.wait(0.25); };
      if (probe) {
        // meraba: dorong sedikit, rasakan seret & apakah menara ikut bergerak
        const p0 = e.positions(); p0.delete(b.id);
        e.held.force = 2.6; // meraba dengan lembut
        e.setPull(dir * 0.9);
        await this.wait(0.8);
        if (!alive() || !e.held) return "dead";
        const disp = e.maxDisp(p0), strain = e.held.strain, moved = Math.abs(e.held.offset);
        tested.push({ b, strain });
        if (moved < 0.3 || strain > 0.85) { this.logAI(`raba-seret L${b.layer}s${b.slot}`); this.aiStuck.set(b.id, this.layerCount(b.layer)); await giveUp(); return "stuck"; }
        if (disp > tol) { this.logAI(`raba-goyang L${b.layer}s${b.slot}`); await giveUp(); return "risky"; }
      }
      e.held.force = force;
      const committed = () => !!e.held && (e.held.maxOut || 0) >= COMMIT - 1e-3;
      // titik penentuan: tarik pelan sampai tepat sebelum batas ¼ sambil merasakan menara.
      // Setelah lewat ¼, balok wajib diselesaikan (aturan yang sama dengan pemain).
      const pFull = e.positions(); pFull.delete(b.id);
      const abortAt = 0.45 - 0.25 * s; // AI cermat lebih cepat mundur bila menara ikut terseret
      e.setPull(dir * (COMMIT - 0.25));
      let feel = 0;
      while (alive() && e.held && e.held.phase === "pull" && feel < 0.5 + s * 0.6) {
        await this.wait(0.1); feel += 0.1;
        if (!e.held || e.held.phase !== "pull") break;
        if (probe && (e.maxDisp(pFull) > abortAt || (e.held.strain > 0.9 && feel > 0.3))) {
          this.logAI(`ragu L${b.layer}s${b.slot}`);
          this.aiStuck.set(b.id, this.layerCount(b.layer));
          await giveUp();
          return e.maxDisp(pFull) > abortAt ? "risky" : "stuck";
        }
      }
      if (!alive() || !e.held) return "dead";
      e.setPull(dir * 20);
      let prev = Math.abs(e.held.offset), still = 0;
      while (alive() && e.held && e.held.phase !== "hover") {
        await this.wait(0.1);
        const h = e.held; if (!h) break;
        if (h.phase !== "pull") continue;
        const off = Math.abs(h.offset);
        if (!committed() && probe && e.maxDisp(pFull) > abortAt) {
          this.logAI(`menara-goyang L${b.layer}s${b.slot}`);
          this.aiStuck.set(b.id, this.layerCount(b.layer));
          await giveUp();
          return "risky";
        }
        still = off - prev < 0.015 ? still + 0.1 : 0; prev = off;
        if (still > 1.3) {
          if (!committed()) {
            // macet sebelum ¼: kembalikan dan coba balok lain
            this.logAI(`macet L${b.layer}s${b.slot}`);
            this.aiStuck.set(b.id, this.layerCount(b.layer));
            await giveUp();
            return "stuck";
          }
          // sudah lewat ¼: tidak boleh mundur — tarik lebih kuat sampai keluar
          h.force = Math.min(12, h.force + 1);
          this.logAI(`paksa L${b.layer}s${b.slot} f${h.force.toFixed(1)}`);
          still = 0;
        }
      }
      if (e.held && e.held.phase === "hover") { this.logAI(`ambil L${b.layer}s${b.slot}`); return "ok"; }
      return "dead";
    };

    let done = false;
    for (const b of order) {
      if (!alive()) return;
      if (tried >= maxTries || hurry()) break;
      if (this.aiStuck.has(b.id) && tried < order.length - 1) continue;
      tried++;
      const r = await attempt(b, true, 4.0);
      if (r === "dead") return;
      if (r === "ok") { done = true; break; }
    }
    if (!done && alive()) {
      // semua yang dicoba seret/berisiko: pilih yang paling ringan dari hasil rabaan, tarik lebih kuat
      const pick = tested.filter((t) => t.b.state === "tower" && e.canTake(t.b)).sort((a, b) => a.strain - b.strain || this.structRisk(a.b) - this.structRisk(b.b))[0]?.b
        || order.find((b) => b.state === "tower" && e.canTake(b));
      if (!pick) return;
      const r = await attempt(pick, false, 5.2);
      if (r !== "ok") {
        // tetap macet: coba satu balok lain yang belum diraba
        const other = order.find((b) => b !== pick && b.state === "tower" && e.canTake(b) && !tested.some((t) => t.b === b));
        if (!other || (await attempt(other, false, 5.2)) !== "ok") return;
      }
    }
    if (!alive() || !e.held || e.held.phase !== "hover") return;
    this.aiState = "place";
    await this.wait(0.5 + Math.random() * 0.4);
    if (!alive() || !e.held) return;
    const slots = e.slots();
    // isi tengah dulu bila memulai lapis baru (lebih stabil), selain itu tempat yang tersedia
    const mid = slots.find((x) => x.slot === 1);
    const pick = mid && (slots.length === 3 || Math.random() < 0.7) ? mid : slots[Math.floor(Math.random() * slots.length)];
    e.place(pick, (1 - s) * 0.12, (1 - s) * 0.03);
    this.placed = true;
  }

  /* ---------------- input ---------------- */
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private drag: { mode: "pull" | "orbit" | "pinch" | "tilt"; startOff: number; ax: { x: number; y: number }; d0: number; my0: number; moved: number } | null = null;

  private attachInput() {
    const c = this.canvas;
    c.addEventListener("pointerdown", this.pDown);
    c.addEventListener("pointermove", this.pMove);
    c.addEventListener("pointerup", this.pUp);
    c.addEventListener("pointercancel", this.pUp);
    c.addEventListener("wheel", this.pWheel, { passive: false });
    c.addEventListener("contextmenu", this.noCtx);
  }
  private detachInput() {
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.pDown);
    c.removeEventListener("pointermove", this.pMove);
    c.removeEventListener("pointerup", this.pUp);
    c.removeEventListener("pointercancel", this.pUp);
    c.removeEventListener("wheel", this.pWheel);
    c.removeEventListener("contextmenu", this.noCtx);
  }
  private noCtx = (ev: Event) => ev.preventDefault();
  private pWheel = (ev: WheelEvent) => { ev.preventDefault(); this.view?.zoom(Math.exp(ev.deltaY * 0.0012)); };

  private heldScreen() {
    const e = this.engine, h = e.held; if (!h) return null;
    const b = e.blocks[h.id], t = b.body.translation();
    const c = this.view.toScreen(t);
    const ax = this.view.axisScreen(t, h.axis);
    return { c, ax };
  }
  private pDown = (ev: PointerEvent) => {
    audio.unlockAudio();
    try { this.canvas.setPointerCapture(ev.pointerId); } catch { /* abaikan */ }
    const r = this.canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    this.pointers.set(ev.pointerId, { x, y, sx: x, sy: y, t: performance.now() });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.drag = { mode: "pinch", startOff: 0, ax: { x: 0, y: 0 }, d0: Math.hypot(a.x - b.x, a.y - b.y), my0: (a.y + b.y) / 2, moved: 99 };
      return;
    }
    if (ev.button === 2) { this.drag = { mode: "tilt", startOff: 0, ax: { x: 0, y: 0 }, d0: 0, my0: y, moved: 0 }; return; }
    const e = this.engine, h = e?.held;
    if (h && h.phase === "pull" && this.myTurn && this.phase === "turn") {
      const hs = this.heldScreen()!;
      const L = Math.hypot(hs.ax.x, hs.ax.y);
      // jarak jari ke ruas balok di layar
      const ux = hs.ax.x / (L || 1), uy = hs.ax.y / (L || 1);
      const px = x - hs.c.x, py = y - hs.c.y;
      const along = px * ux + py * uy, across = Math.abs(-px * uy + py * ux);
      if (across < 46 && Math.abs(along) < L * 5.5 + 40) {
        this.drag = { mode: "pull", startOff: h.target, ax: L < 6 ? { x: 0, y: -12 } : hs.ax, d0: 0, my0: 0, moved: 0 };
        return;
      }
    }
    this.drag = { mode: "orbit", startOff: 0, ax: { x: 0, y: 0 }, d0: 0, my0: 0, moved: 0 };
  };
  private pMove = (ev: PointerEvent) => {
    const p = this.pointers.get(ev.pointerId); if (!p || !this.drag || !this.view) return;
    const r = this.canvas.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    const d = this.drag;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (d.mode === "pinch" && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), my = (a.y + b.y) / 2;
      if (d.d0 > 0) this.view.zoom(d.d0 / dist);
      this.view.tilt(my - d.my0);
      d.d0 = dist; d.my0 = my;
    } else if (d.mode === "tilt") {
      this.view.tilt(dy);
    } else if (d.mode === "orbit") {
      if (d.moved > 6) this.view.orbit(dx, dy);
    } else if (d.mode === "pull") {
      const h = this.engine.held;
      if (!h || h.phase !== "pull") { this.drag = { ...d, mode: "orbit" }; return; }
      const tx = x - p.sx, ty = y - p.sy;
      const L2 = d.ax.x * d.ax.x + d.ax.y * d.ax.y || 1;
      this.engine.setPull(d.startOff + (tx * d.ax.x + ty * d.ax.y) / L2);
    }
  };
  private pUp = (ev: PointerEvent) => {
    const p = this.pointers.get(ev.pointerId);
    this.pointers.delete(ev.pointerId);
    const d = this.drag;
    if (this.pointers.size === 0) this.drag = null;
    else if (d?.mode === "pinch") this.drag = { mode: "orbit", startOff: 0, ax: { x: 0, y: 0 }, d0: 0, my0: 0, moved: 99 };
    if (!p || !d || d.moved > 10 || performance.now() - p.t > 500 || d.mode === "pinch") return;
    this.tap(p.x, p.y);
  };

  private tap(x: number, y: number) {
    if (!this.myTurn || this.phase !== "turn") return;
    const e = this.engine;
    if (e.held && e.held.phase === "hover") {
      const i = this.view.pickSlot(x, y);
      if (i >= 0) {
        const s = this.view.ghostSlots[i];
        e.place(s);
        this.placed = true;
        this.view.hideSlots();
        audio.sfx.click();
      }
      return;
    }
    if (e.held && e.held.phase !== "pull") return;
    const id = this.view.pickBlock(x, y, (i) => e.blocks[i].state === "tower" || i === e.held?.id);
    if (id < 0) return;
    if (e.held?.id === id) return;
    const b = e.blocks[id];
    if (!e.canTake(b)) {
      this.view.select(id, true);
      audio.sfx.error();
      this.toast(b.layer > e.maxTakeLayer() ? tr("topForbidden") : tr("cantTake"), true);
      window.setTimeout(() => { if (this.view.selected === id && this.view.selBad) this.view.select(e.held ? e.held.id : -1); }, 700);
      return;
    }
    if (e.held && e.held.phase === "pull") {
      if (this.committed) { this.toast(tr("committed"), true); audio.sfx.error(); audio.vibrate(40); return; }
      if (Math.abs(e.held.offset) > 0.4) {
        // belum ¼: kembalikan balok sebelumnya dulu, lalu ambil balok yang baru
        const prev = e.held.id;
        e.setPull(0);
        window.setTimeout(() => {
          const h = this.engine?.held;
          if (!this.myTurn || this.phase !== "turn" || !h || h.id !== prev || h.phase !== "pull" || this.committed) return;
          this.engine.letGo();
          this.pick(id);
        }, 320);
        return;
      }
    }
    this.pick(id);
  }
  private pick(id: number) {
    const e = this.engine, b = e.blocks[id];
    e.grab(id, 14);
    this.view.select(id);
    audio.sfx.select();
    audio.vibrate(8);
    if (this.cfg.camAssist) this.view.faceAxis(e.held!.axis, b.body.translation().y);
  }

  toast(m: string, warn = false) { this.toastMsg = m; this.toastT = 2.2; this.onToast?.(m, warn); }

  /* ---------------- HUD ---------------- */
  hud(): Hud {
    const e = this.engine, h = e?.held;
    return {
      phase: this.phase, turn: this.turn, moves: this.moves, timeLeft: Math.max(0, this.timeLeft), strain: h && h.phase === "pull" ? h.strain : 0,
      hint: this.hint(), held: h ? h.phase : null, layers: e ? e.topLayer() + 1 : 0, loser: this.loser, reason: this.reason,
      myTurn: this.myTurn, slowTurns: this.slowTurns, turnTimes: this.turnTimes, maxLayers: this.maxLayers, pulled: this.pulled, gone: [...this.gone],
      committed: this.committed, out: h && h.phase === "pull" ? Math.min(1, (h.maxOut || 0) / COMMIT) : 0,
    };
  }
  private hint() {
    const p = this.cur; if (!p) return "";
    if (this.phase === "intro" || this.phase === "loading") return tr("building");
    if (this.phase === "settle") return tr("settling");
    if (this.phase === "collapse" || this.phase === "over") return "";
    if (!this.myTurn) {
      const st = this.aiState;
      return st === "think" ? tr("aiThink", { n: p.name }) : st === "pull" ? tr("aiPull", { n: p.name }) : st === "place" ? tr("aiPlace", { n: p.name }) : tr("turnOf", { n: p.name });
    }
    if (!this.cfg.hints) return "";
    const h = this.engine.held;
    if (!h) return tr("hTap");
    if (h.phase === "pull") return this.committed ? (h.strain > 0.7 ? tr("hCommitStuck") : tr("hCommit")) : h.strain > 0.7 ? tr("hStuck") : tr("hDrag");
    if (h.phase === "auto" || h.phase === "lift") return tr("hLift");
    if (h.phase === "hover") return tr("hPlace");
    return "";
  }
  private emit() { if (this.engine) this.onHud(this.hud()); }

  /** kembalikan balok yang sedang dipegang (tombol "Lepas") */
  /** balok yang sedang ditarik sudah keluar ¼ panjangnya → tidak boleh dikembalikan/diganti */
  get committed() { const h = this.engine?.held; return !!h && h.phase === "pull" && (h.maxOut || 0) >= COMMIT - 1e-3; }
  release() {
    if (this.myTurn && this.committed) { this.toast(tr("committed"), true); audio.sfx.error(); audio.vibrate(40); return; }
    if (this.myTurn && this.engine.held?.phase === "pull") { this.engine.setPull(0); window.setTimeout(() => { if (this.engine.held?.phase === "pull") { this.engine.letGo(); this.view.select(-1); } }, 350); } }
  resetCamera() { this.view.resetCam(this.engine.towerTopY()); }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    audio.stopRub();
    window.removeEventListener("resize", this.onResize);
    if (this.view) { this.detachInput(); this.view.dispose(); }
    try { this.engine?.free(); } catch { /* abaikan */ }
  }
}
