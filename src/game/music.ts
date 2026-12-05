import { t as tr } from "../i18n";
// @ts-nocheck
/* Musik latar (diadaptasi dari Biliar 3D): 3 lagu santai yang disintesis langsung (bebas hak cipta,
   tanpa file) + lagu milik pemain sendiri dari penyimpanan HP (IndexedDB, tetap ada saat dibuka lagi). */

export type MusicSrc = "chill" | "lounge" | "acoustic" | "mine";
export type Track = { id: string; name: string; size: number };

/* ---------------- penyimpanan lagu sendiri (IndexedDB) ---------------- */
const DBN = "menarabalok-music";
function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("tracks", { keyPath: "id" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void) {
  const db = await openDb();
  return new Promise<any>((res, rej) => {
    const t = db.transaction("tracks", mode), st = t.objectStore("tracks"), q = fn(st);
    t.oncomplete = () => res(q ? (q as IDBRequest).result : undefined); t.onerror = () => rej(t.error);
  });
}
export async function listTracks(): Promise<Track[]> {
  try {
    const all = await tx("readonly", (s) => s.getAll());
    return ((all || []) as any[]).sort((a: any, b: any) => a.t - b.t).map((x: any) => ({ id: x.id, name: x.name, size: x.size }));
  } catch { return []; }
}
export async function addTracks(files: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const f of files) {
    if (!f.type.startsWith("audio") && !/\.(mp3|m4a|aac|ogg|oga|wav|flac|opus|webm)$/i.test(f.name)) continue;
    const id = Math.random().toString(36).slice(2, 10);
    await tx("readwrite", (s) => s.put({ id, name: f.name.replace(/\.[^.]+$/, ""), size: f.size, type: f.type, blob: f, t: Date.now() + ids.length }));
    ids.push(id);
  }
  return ids;
}
export async function removeTrack(id: string) { await tx("readwrite", (s) => s.delete(id)); }
async function getBlob(id: string): Promise<Blob | null> { const x = await tx("readonly", (s) => s.get(id)); return x ? x.blob : null; }

/* ---------------- sintesis ---------------- */
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
type Style = { bpm: number; swing: number; bars: number[][]; step: (m: Music, t: number, i: number, chord: number[], bar: number) => void };

export type Repeat = "all" | "one" | "off";
const MODE_KEY = "menarabalok.musicmode";

export class Music {
  ctx: any = null; out: any = null;
  on = false; src: MusicSrc = "chill"; vol = 0.5;
  timer = 0; nextT = 0; i = 0;
  /* pemutar lagu sendiri: SATU elemen audio yang dipakai ulang (aman dari aturan autoplay) */
  audio: HTMLAudioElement | null = null; url = "";
  tracks: Track[] = []; order: string[] = []; pos = 0; curId = "";
  shuffle = false; repeat: Repeat = "all";
  /** dijeda oleh pemain (tombol ⏸) — beda dengan jeda otomatis saat aplikasi di latar */
  held = false;
  private gen = 0;
  private errs = 0; // token: permintaan lama yang selesai belakangan diabaikan
  title = ""; onChange: ((s: { title: string; src: string }) => void) | null = null;
  noiseB: any = null;
  constructor() {
    try { const m = JSON.parse(localStorage.getItem(MODE_KEY) || "{}"); this.shuffle = !!m.shuffle; if (m.repeat === "one" || m.repeat === "off") this.repeat = m.repeat; } catch { /* abaikan */ }
  }
  /** ctx & out diambil dari Sfx (kanal musik terpisah) */
  attach(ctx: any, out: any) { this.ctx = ctx; this.out = out; }
  style(): string { return this.src; }
  /** volume lagu sendiri (lagu sintesis memakai gain kanal musik) */
  setVolume(v: number) { this.vol = v; if (this.audio) this.audio.volume = Math.max(0, Math.min(1, v)); }
  async set(o: { on?: boolean; src?: MusicSrc }) {
    const before = this.on ? this.style() : "off";
    if (o.on != null) this.on = o.on;
    if (o.src) this.src = o.src;
    const after = this.on ? this.style() : "off";
    if (before !== after) { this.stopAll(); this.held = false; if (this.on) await this.start(); }
  }
  pause() { clearInterval(this.timer); this.timer = 0; this.audio?.pause(); }
  resume() {
    if (!this.on || this.held) return;
    if (this.style() === "mine") { if (this.audio?.src) this.audio.play().catch(() => {}); }
    else if (!this.timer) this.loop();
  }
  get playing() { return this.on && !this.held && (this.style() !== "mine" ? true : !!this.audio && !this.audio.paused); }
  /** tombol putar/jeda */
  toggle() {
    if (!this.on) return;
    if (this.held) { this.held = false; if (this.style() === "mine" && !this.audio?.src) { this.start(); return; } this.resume(); }
    else { this.held = true; this.pause(); }
    this.emit(this.title, this.style());
  }
  stopAll() {
    this.gen++;
    clearInterval(this.timer); this.timer = 0;
    if (this.audio) { this.audio.pause(); this.audio.removeAttribute("src"); this.audio.load(); }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = ""; }
  }
  private el() {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = "auto";
    a.onended = () => { if (this.audio === a && a.src) this.advance(false); };
    a.onerror = () => { if (this.audio === a && a.getAttribute("src") && ++this.errs <= this.order.length) { const g = this.gen; setTimeout(() => { if (g === this.gen) this.advance(false); }, 400); } };
    a.ontimeupdate = () => this.onTime?.();
    a.onplaying = () => { this.errs = 0; };
    this.audio = a;
    return a;
  }
  onTime: (() => void) | null = null;
  private saveMode() { try { localStorage.setItem(MODE_KEY, JSON.stringify({ shuffle: this.shuffle, repeat: this.repeat })); } catch { /* abaikan */ } }
  setShuffle(v: boolean) { this.shuffle = v; this.saveMode(); this.makeOrder(this.curId); this.emit(this.title, this.style()); }
  setRepeat(r: Repeat) { this.repeat = r; this.saveMode(); if (this.audio) this.audio.loop = r === "one"; this.emit(this.title, this.style()); }
  private makeOrder(first = "") {
    const ids = this.tracks.map((t) => t.id);
    if (this.shuffle) { for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } }
    if (first && ids.includes(first)) { if (this.shuffle) { ids.splice(ids.indexOf(first), 1); ids.unshift(first); } }
    this.order = ids;
    this.pos = Math.max(0, ids.indexOf(first));
  }
  async start() {
    const st = this.style(), g = ++this.gen;
    if (st === "mine") {
      this.tracks = await listTracks();
      if (g !== this.gen) return;
      if (!this.tracks.length) { this.curId = ""; this.emit("", "mine"); return; }
      const keep = this.tracks.some((t) => t.id === this.curId) ? this.curId : "";
      this.makeOrder(keep);
      if (!keep && this.shuffle) this.pos = 0;
      await this.playAt(this.pos, g);
    } else {
      if (!this.ctx) return;
      this.nextT = this.ctx.currentTime + 0.1; this.i = 0;
      this.emit(TITLES[st] || st, st);
      this.loop();
    }
  }
  /** putar lagu tertentu dari daftar (ketuk judul) */
  async playId(id: string) {
    if (this.style() !== "mine" || !this.on) return;
    this.held = false;
    const i = this.order.indexOf(id);
    if (i < 0) { this.tracks = await listTracks(); this.makeOrder(id); } else this.pos = i;
    await this.playAt(this.pos, ++this.gen);
  }
  async next() { await this.advance(true); }
  async prev() {
    if (this.style() !== "mine" || !this.order.length) return;
    const a = this.audio;
    if (a && a.currentTime > 3) { a.currentTime = 0; if (!this.held) a.play().catch(() => {}); return; }
    this.held = false;
    this.pos = (this.pos - 1 + this.order.length) % this.order.length;
    await this.playAt(this.pos, ++this.gen);
  }
  /** lanjut ke lagu berikutnya; `manual` = tombol ⏭ (selalu lanjut walau repeat mati) */
  private async advance(manual: boolean) {
    if (this.style() !== "mine" || !this.order.length) return;
    if (!manual && this.repeat === "one") { const a = this.audio; if (a) { a.currentTime = 0; a.play().catch(() => {}); } return; }
    const last = this.pos >= this.order.length - 1;
    if (!manual && last && this.repeat === "off") { this.held = true; this.emit(this.title, "mine"); return; }
    if (last && this.shuffle) { const cur = this.curId; this.makeOrder(); if (this.order.length > 1 && this.order[0] === cur) this.order.push(this.order.shift()!); this.pos = 0; }
    else this.pos = (this.pos + 1) % this.order.length;
    if (manual) this.held = false;
    await this.playAt(this.pos, ++this.gen);
  }
  /** daftar lagu sendiri berubah (tambah/hapus): perbarui tanpa memutus lagu yang sedang diputar */
  async refresh() {
    this.tracks = await listTracks();
    if (!(this.on && this.style() === "mine")) return;
    if (!this.tracks.length) { this.stopAll(); this.curId = ""; this.emit("", "mine"); return; }
    if (!this.tracks.some((t) => t.id === this.curId)) { this.stopAll(); this.curId = ""; await this.start(); return; }
    const known = new Set(this.order);
    this.order = this.order.filter((id) => this.tracks.some((t) => t.id === id)).concat(this.tracks.map((t) => t.id).filter((id) => !known.has(id)));
    this.pos = Math.max(0, this.order.indexOf(this.curId));
    this.emit(this.title, "mine");
  }
  private async playAt(pos: number, g: number) {
    const id = this.order[pos]; if (!id) return;
    const blob = await getBlob(id);
    if (g !== this.gen) return;
    if (!blob) { this.tracks = this.tracks.filter((t) => t.id !== id); this.order = this.order.filter((x) => x !== id); if (this.order.length) await this.playAt(Math.min(pos, this.order.length - 1), g); return; }
    const a = this.el();
    a.pause();
    const old = this.url;
    this.url = URL.createObjectURL(blob);
    a.src = this.url;
    a.loop = this.repeat === "one";
    a.volume = Math.max(0, Math.min(1, this.vol));
    if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    this.curId = id;
    this.emit((this.tracks.find((t) => t.id === id) || { name: "" }).name, "mine");
    if (this.held) return;
    try { await a.play(); } catch { /* menunggu sentuhan pengguna */ }
    this.emit(this.title, "mine");
  }
  private emit(title: string, src: string) { this.title = title; this.onChange?.({ title, src }); }
  private loop() {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(), 60);
  }
  private tick() {
    const c = this.ctx; if (!c || c.state !== "running" || !this.out) return;
    const S = STYLES[this.style()]; if (!S) return;
    const spb = 60 / S.bpm / 4; // satu langkah = 1/16
    if (this.nextT < c.currentTime - 0.5) this.nextT = c.currentTime + 0.05;
    while (this.nextT < c.currentTime + 0.28) {
      const bar = Math.floor(this.i / 16), chord = S.bars[bar % S.bars.length];
      const sw = this.i % 2 ? spb * S.swing : 0;
      S.step(this, this.nextT + sw, this.i % 16, chord, bar);
      this.nextT += spb; this.i++;
    }
  }
  /* ---- instrumen ---- */
  note(t: number, m: number, dur: number, vol: number, type = "sine", cut = 0, det = 0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = mtof(m); if (det) o.detune.value = det;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    if (cut) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cut; o.connect(f); f.connect(g); } else o.connect(g);
    g.connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  }
  pad(t: number, ms: number[], dur: number, vol: number, type = "triangle", cut = 1400) {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = cut; f.connect(g); g.connect(this.out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.25); g.gain.linearRampToValueAtTime(vol * 0.8, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    for (const m of ms) for (const d of [-7, 7]) { const o = c.createOscillator(); o.type = type; o.frequency.value = mtof(m); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  }
  noise(t: number, dur: number, vol: number, type: string, f: number, q = 1) {
    const c = this.ctx;
    if (!this.noiseB) { const n = c.sampleRate; this.noiseB = c.createBuffer(1, n, c.sampleRate); const d = this.noiseB.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseB; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  kick(t: number, vol: number, f0 = 120) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.32);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.35);
  }
}

/* ---------------- tiga gaya bawaan ---------------- */
const STYLES: Record<string, Style> = {
  // jazz lounge: ii–V–I dengan electric piano, walking bass, ride & brush
  lounge: {
    bpm: 92, swing: 0.32,
    bars: [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 49, 55, 58, 61], [50, 53, 57, 60, 65], [43, 53, 59, 62, 64], [48, 52, 55, 59, 64], [48, 52, 55, 59, 64]],
    step(m, t, i, ch, bar) {
      if (i === 0 || i === 10) { const v = ch.slice(1).map((n) => n + 12); for (const n of v) { m.note(t, n, 1.3, 0.028, "sine"); m.note(t, n + 12, 0.5, 0.008, "sine"); } }
      if (i % 4 === 0) { const walk = [ch[0], ch[0] + 7, ch[0] + 12, ch[0] + 10]; m.note(t, walk[i / 4] - 12, 0.42, 0.11, "triangle", 900); }
      if (i % 2 === 0) m.noise(t, i % 4 === 2 ? 0.25 : 0.12, 0.022, "highpass", 7000);
      if (i === 4 || i === 12) m.noise(t, 0.22, 0.035, "bandpass", 1800, 0.7);
      if (i === 0 && bar % 2 === 0) m.kick(t, 0.22, 90);
    },
  },
  // lo-fi santai: pad maj7, beat lambat, kresek piringan hitam
  chill: {
    bpm: 76, swing: 0.18,
    bars: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
    step(m, t, i, ch) {
      const spb = 60 / 76 / 4;
      if (i === 0) m.pad(t, ch.map((n) => n + 12), spb * 16, 0.03, "triangle", 1100);
      if (i === 0 || i === 6 || i === 10) m.note(t, ch[0] - 12, 0.6, 0.12, "sine");
      if (i === 0 || i === 7 || i === 10) m.kick(t, 0.3, 100);
      if (i === 4 || i === 12) m.noise(t, 0.18, 0.06, "bandpass", 1500, 0.8);
      if (i % 2 === 0) m.noise(t, 0.05, 0.016, "highpass", 8000);
      if (Math.random() < 0.3) m.noise(t + Math.random() * spb, 0.012, 0.02, "highpass", 3000);
      if (i === 8 && Math.random() < 0.6) m.note(t, ch[1 + Math.floor(Math.random() * 3)] + 24, 0.9, 0.018, "sine");
    },
  },
  // akustik santai: petikan gitar/kalimba lembut di atas pad hangat, tanpa drum keras
  acoustic: {
    bpm: 84, swing: 0.12,
    bars: [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 53, 60], [43, 50, 55, 62]],
    step(m, t, i, ch, bar) {
      const spb = 60 / 84 / 4;
      if (i === 0) { m.pad(t, ch.slice(1).map((n) => n), spb * 16, 0.016, "sine", 900); m.note(t, ch[0] - 12, 1.6, 0.1, "triangle", 700); }
      if (i === 8) m.note(t, ch[0] - 5, 0.9, 0.06, "triangle", 700);
      // pola petikan
      const pat = [0, 2, 3, 2, 1, 2, 3, 2];
      if (i % 2 === 0) { const n = ch[pat[(i / 2) % 8]] + 12; m.note(t, n, 0.9, 0.032, "triangle", 2400); m.note(t, n + 12, 0.35, 0.006, "sine"); }
      // kalimba sesekali
      if ((i === 6 || i === 14) && Math.random() < 0.5) m.note(t, ch[1 + Math.floor(Math.random() * 3)] + 24, 1.2, 0.02, "sine");
      if (i === 0 && bar % 4 === 0) m.noise(t, 0.4, 0.008, "highpass", 6000);
    },
  },
};

export const TITLES: Record<string, string> = { get chill() { return tr("t_chill"); }, get lounge() { return tr("t_lounge"); }, get acoustic() { return tr("t_acoustic"); }, get mine() { return tr("m_mine"); } };
