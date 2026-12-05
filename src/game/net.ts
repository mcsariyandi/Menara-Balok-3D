/* Jaringan online: klien MQTT 3.1.1 mini di atas WebSocket (broker publik, tanpa server sendiri).
   Dua HP bertemu di topik berdasarkan kode room. Pesan penting dikirim lewat kanal andal
   (nomor urut + ack + kirim ulang) dan disebar ke beberapa broker sekaligus untuk cadangan. */

const BROKERS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://test.mosquitto.org:8081/mqtt",
];
export const TOPIC = "menarabalok3d/v1";
export const NET_VERSION = 1;
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newRoomCode() {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return Array.from(a, (v) => ALPHA[v % ALPHA.length]).join("");
}
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[IO01]/g, (c) => ({ I: "J", O: "Q", "0": "Q", "1": "J" } as Record<string, string>)[c]).slice(0, 4);

export function brokerList(): string[] {
  try {
    const q = new URLSearchParams(location.search).get("broker");
    if (q) return q.split(",");
  } catch { /* abaikan */ }
  return BROKERS;
}

/* ---------- MQTT minimal ---------- */
const te = new TextEncoder(), td = new TextDecoder();
function encLen(n: number) { const o: number[] = []; do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 128; o.push(b); } while (n > 0); return o; }
function str(s: string) { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
function packet(type: number, body: number[] | Uint8Array) { const b = Array.from(body); return new Uint8Array([type, ...encLen(b.length), ...b]); }

export class MqttWs {
  ws: WebSocket | null = null;
  ready = false;
  dead = false;
  buf = new Uint8Array(0);
  pid = 1;
  ping = 0;
  retry = 0;
  backoff = 1500;
  constructor(public url: string, public subs: string[], public onMsg: (topic: string, payload: string) => void, public onState: () => void) { this.open(); }
  open() {
    if (this.dead) return;
    let ws: WebSocket;
    try { ws = new WebSocket(this.url, "mqtt"); } catch { this.later(); return; }
    this.ws = ws; ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      const id = "mb3d_" + Math.random().toString(36).slice(2, 12);
      ws.send(packet(0x10, [...str("MQTT"), 4, 0x02, 0, 40, ...str(id)]));
    };
    ws.onmessage = (e) => this.data(new Uint8Array(e.data as ArrayBuffer));
    ws.onclose = () => { const was = this.ready; this.ready = false; clearInterval(this.ping); if (was) this.onState(); this.later(); };
    ws.onerror = () => { try { ws.close(); } catch { /* abaikan */ } };
  }
  later() { if (this.dead) return; clearTimeout(this.retry); this.retry = window.setTimeout(() => this.open(), this.backoff); this.backoff = Math.min(this.backoff * 1.6, 10000); }
  data(chunk: Uint8Array) {
    const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length); this.buf = b;
    for (;;) {
      if (this.buf.length < 2) return;
      let mul = 1, len = 0, i = 1, byte = 0;
      do { if (i >= this.buf.length) return; byte = this.buf[i++]; len += (byte & 127) * mul; mul *= 128; } while (byte & 128);
      if (this.buf.length < i + len) return;
      const type = this.buf[0] >> 4, body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      this.handle(type, body);
    }
  }
  handle(type: number, body: Uint8Array) {
    if (type === 2) { // CONNACK
      if (body[1] !== 0) { this.ws?.close(); return; }
      if (this.subs.length) { // SUBSCRIBE tanpa topik melanggar protokol: broker akan memutus koneksi
        const subs: number[] = [this.pid >> 8, this.pid & 255]; this.pid++;
        for (const s of this.subs) subs.push(...str(s), 0);
        this.ws!.send(packet(0x82, subs));
      }
      this.ready = true; this.backoff = 1500;
      clearInterval(this.ping); this.ping = window.setInterval(() => { try { this.ws?.send(new Uint8Array([0xc0, 0])); } catch { /* abaikan */ } }, 25000);
      this.onState();
    } else if (type === 3) { // PUBLISH (QoS 0)
      const tl = (body[0] << 8) | body[1], topic = td.decode(body.slice(2, 2 + tl));
      this.onMsg(topic, td.decode(body.slice(2 + tl)));
    }
  }
  /** tambah langganan saat berjalan (juga dipakai ulang saat menyambung lagi) */
  sub(topics: string[]) {
    const add = topics.filter((t) => !this.subs.includes(t));
    if (!add.length) return;
    this.subs.push(...add);
    if (!this.ready || !this.ws) return;
    const b: number[] = [this.pid >> 8, this.pid & 255]; this.pid++;
    for (const t of add) b.push(...str(t), 0);
    try { this.ws.send(packet(0x82, b)); } catch { /* abaikan */ }
  }
  publish(topic: string, payload: string, retain = false) {
    if (!this.ready || !this.ws) return false;
    try { this.ws.send(packet(retain ? 0x31 : 0x30, [...str(topic), ...te.encode(payload)])); return true; } catch { return false; }
  }
  close() {
    this.dead = true; clearTimeout(this.retry); clearInterval(this.ping);
    try { if (this.ready) this.ws?.send(new Uint8Array([0xe0, 0])); this.ws?.close(); } catch { /* abaikan */ }
    this.ready = false;
  }
}

/* ---------- Kanal room ---------- */
export type Role = "host" | "guest";
type Env = { i: string; u?: string; s: number; n: number; a: number; t: string; d?: unknown };
/** id perangkat tetap: pemain yang membuka ulang aplikasi dikenali sebagai orang yang sama */
function deviceId() {
  try { let u = localStorage.getItem("menarabalok.uid"); if (!u) { u = Math.random().toString(36).slice(2, 12); localStorage.setItem("menarabalok.uid", u); } return u; } catch { return Math.random().toString(36).slice(2, 12); }
}
export type LinkEvents = {
  onMessage: (t: string, d: any) => void;
  onSpec?: (raw: string) => void;
  onStatus?: (s: { server: boolean; peer: boolean }) => void;
};

export class Link {
  id = Math.random().toString(36).slice(2, 10);
  peerId: string | null = null;
  peerU: string | null = null;
  uid = deviceId();
  conns: MqttWs[];
  seq = 0; nonce = 0;
  out = new Map<number, string>();       // pesan andal yang belum di-ack
  rx = 0;                                 // nomor urut terakhir berurutan dari lawan
  hold = new Map<number, Env>();          // pesan andal yang datang tidak berurutan
  lastN = 0; lastSeen = 0; lastAck = 0;
  timers: number[] = [];
  closed = false;
  server = false; peer = false;
  ackT = 0;
  constructor(public code: string, public role: Role, public ev: LinkEvents) {
    const mine = `${TOPIC}/${code}/${role}`, theirs = `${TOPIC}/${code}/${role === "host" ? "guest" : "host"}`;
    this.mine = mine;
    this.specTopic = `${TOPIC}/${code}/spec`;
    this.conns = brokerList().map((u) => new MqttWs(u, role === "host" ? [theirs, this.specTopic] : [theirs], (t, p) => (t === this.specTopic ? this.ev.onSpec?.(p) : this.recv(p)), () => this.status()));
    this.timers.push(window.setInterval(() => this.tick(), 700));
  }
  mine: string;
  specTopic: string;
  /** Daftar pertandingan live (hanya host): pesan "retained" yang diperbarui berkala selama room dibuka. */
  live: Record<string, unknown> | null = null;
  liveT = 0;
  setLive(d: Record<string, unknown> | null) {
    if (!d) { if (this.live) this.pubLive(""); this.live = null; return; }
    this.live = d; this.liveT = 0; this.pubLive();
  }
  private pubLive(raw?: string) {
    const topic = `${TOPIC}/live/${this.code}`;
    const body = raw ?? JSON.stringify({ ...this.live, t: Date.now(), v: NET_VERSION });
    let ok = false;
    for (const c of this.conns) ok = c.publish(topic, body, true) || ok;
    if (ok && raw == null) this.liveT = Date.now();
  }
  status() {
    const server = this.conns.some((c) => c.ready), peer = Date.now() - this.lastSeen < 7000;
    if (server && !this.server && this.live) this.liveT = 0; // broker tersambung (lagi): umumkan ulang
    if (server !== this.server || peer !== this.peer) { this.server = server; this.peer = peer; this.ev.onStatus?.({ server, peer }); }
    if (server && this.out.size) this.flush();
  }
  private pub(env: Env) {
    const s = JSON.stringify(env);
    let ok = false;
    for (const c of this.conns) ok = c.publish(this.mine, s) || ok;
    return ok;
  }
  /** Kirim pesan. reliable=true → dijamin sampai & berurutan. */
  send(t: string, d?: unknown, reliable = true) {
    if (this.closed) return;
    const env: Env = { i: this.id, u: this.uid, s: reliable ? ++this.seq : 0, n: ++this.nonce, a: this.rx, t, d };
    if (reliable) this.out.set(env.s, JSON.stringify(env));
    this.pub(env);
  }
  private flush() {
    for (const [s, raw] of this.out) {
      const env = JSON.parse(raw) as Env; env.n = ++this.nonce; env.a = this.rx; void s;
      this.pub(env);
    }
  }
  private tick() {
    if (this.closed) return;
    this.pub({ i: this.id, u: this.uid, s: 0, n: ++this.nonce, a: this.rx, t: "hb" });
    if (this.out.size) this.flush();
    if (this.live && Date.now() - this.liveT > 20000) this.pubLive();
    this.status();
  }
  private recv(raw: string) {
    let m: Env;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.i !== "string" || m.i === this.id) return;
    if (this.peerId !== m.i) {
      if (this.peerId && Date.now() - this.lastSeen < 15000 && m.u !== this.peerU) {
        // pemain ketiga di room yang sama: tolak dengan sopan
        if (this.role === "host" && m.t === "join") this.pub({ i: this.id, u: this.uid, s: 0, n: ++this.nonce, a: 0, t: "full" });
        return;
      }
      // lawan baru (atau lawan yang memuat ulang halaman): mulai ulang penomoran
      // lawan pengganti: mulai ulang penomoran kedua arah (kontak pertama tidak mereset antrean kita)
      if (this.peerId) { this.seq = 0; this.out.clear(); }
      this.peerId = m.i; this.peerU = m.u || null; this.rx = 0; this.hold.clear(); this.lastN = 0;
    }
    this.lastSeen = Date.now();
    if (m.a) for (const s of [...this.out.keys()]) if (s <= m.a) this.out.delete(s);
    if (m.n <= this.lastN && m.s === 0) return; // duplikat/usang dari broker lain
    if (m.s === 0) {
      this.lastN = Math.max(this.lastN, m.n);
      if (m.t === "bye") { this.lastSeen = 0; this.peerId = null; this.seq = 0; this.out.clear(); this.rx = 0; this.hold.clear(); }
      if (m.t !== "hb" && m.t !== "ack") this.ev.onMessage(m.t, m.d);
      this.status(); return;
    }
    this.lastN = Math.max(this.lastN, m.n);
    if (m.s > this.rx) this.hold.set(m.s, m);
    while (this.hold.has(this.rx + 1)) {
      const x = this.hold.get(this.rx + 1)!; this.hold.delete(this.rx + 1); this.rx++;
      try { this.ev.onMessage(x.t, x.d); } catch (e) { console.error(e); }
    }
    clearTimeout(this.ackT);
    this.ackT = window.setTimeout(() => this.pub({ i: this.id, u: this.uid, s: 0, n: ++this.nonce, a: this.rx, t: "ack" }), 60);
    this.status();
  }
  close() {
    if (this.closed) return;
    try { this.send("bye", null, false); this.setLive(null); } catch { /* abaikan */ }
    this.closed = true;
    this.timers.forEach(clearInterval); clearTimeout(this.ackT);
    window.setTimeout(() => this.conns.forEach((c) => c.close()), 150);
  }
}

/* ---------- Matchmaking: cari lawan acak yang sedang mencari di mode yang sama ---------- */
export type MatchInfo = { role: Role; code: string; oppName: string; oppRating: number; oppU?: string; size: number };
type MmMsg = { t: string; i: string; v: number; name: string; r: number; u: string; to?: string | string[]; code?: string };
/** Matchmaking Main Cepat untuk 2–4 pemain. Pencari dengan ukuran room sama saling melihat lewat topik
    yang sama; pencari dengan id terkecil dalam satu kelompok menjadi tuan rumah dan mengirim kode room. */
export class Matchmaker {
  id = Math.random().toString(36).slice(2, 10);
  conns: MqttWs[];
  topic: string;
  timer = 0;
  seekers = new Map<string, { t: number; name: string; r: number; u: string }>();
  blocked = new Set<string>();
  me = deviceId();
  t0 = Date.now();
  tried = new Map<string, number>();
  pending: { to: string[]; code: string; t: number; ok: Set<string> } | null = null;
  done = false;
  constructor(public mode: string, public name: string, public rating: number, public ev: { onMatch: (m: MatchInfo) => void; onCount?: (n: number, server: boolean) => void }, public size = 2) {
    this.topic = `${TOPIC}/mm/${mode}${size}`;
    if ((window as any).__LOCALNET) {
      // uji lokal antar-tab
      const ch = new BroadcastChannel("mbmm-" + this.topic);
      ch.onmessage = (m) => this.recv(m.data);
      this.conns = [{ ready: true, publish: (_t: string, p: string) => { ch.postMessage(p); return true; }, close: () => ch.close() } as unknown as MqttWs];
    } else this.conns = brokerList().map((u) => new MqttWs(u, [this.topic], (_t, p) => this.recv(p), () => this.count()));
    this.timer = window.setInterval(() => this.tick(), 1100);
  }
  private pub(o: Partial<MmMsg>) {
    const s = JSON.stringify({ ...o, i: this.id, v: NET_VERSION, name: this.name, r: this.rating, u: this.me });
    for (const c of this.conns) c.publish(this.topic, s);
  }
  private count() { this.ev.onCount?.(this.seekers.size + 1, this.conns.some((c) => c.ready)); }
  private tick() {
    if (this.done) return;
    const now = Date.now();
    this.pub({ t: "seek" });
    for (const [k, v] of this.seekers) if (now - v.t > 4500) this.seekers.delete(k);
    if (this.pending && now - this.pending.t > 4000) {
      // sebagian tidak menjawab: kalau sudah ada yang menerima, tetap mulai (room menunggu sisanya sebentar)
      if (this.pending.ok.size >= 1) { this.finish({ role: "host", code: this.pending.code, oppName: "", oppRating: this.rating, size: this.size }); return; }
      for (const k of this.pending.to) this.tried.set(k, now);
      this.pending = null;
    }
    if (!this.pending) {
      // hanya pencari dengan id terkecil yang membentuk kelompok; jendela rating melebar seiring waktu
      const win = 150 + ((now - this.t0) / 1000) * 15;
      const cand = [...this.seekers.entries()]
        .filter(([k, v]) => k > this.id && !this.blocked.has(v.u) && (v.u !== this.me || (window as any).__LOCALNET) && now - (this.tried.get(k) || 0) > 10000 && Math.abs(v.r - this.rating) <= win)
        .sort((a, b) => Math.abs(a[1].r - this.rating) - Math.abs(b[1].r - this.rating))
        .slice(0, this.size - 1);
      if (cand.length === this.size - 1) {
        this.pending = { to: cand.map((c) => c[0]), code: newRoomCode(), t: now, ok: new Set() };
        this.pub({ t: "offer", to: this.pending.to, code: this.pending.code });
      }
    }
    this.count();
  }
  private recv(raw: string) {
    let m: MmMsg;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || m.i === this.id || this.done || m.v !== NET_VERSION) return;
    const nm = String(m.name || "").slice(0, 14);
    const rr = Number(m.r) || 1000, uu = String(m.u || "");
    if (uu && this.blocked.has(uu)) return;
    const toMe = Array.isArray(m.to) ? m.to.includes(this.id) : m.to === this.id;
    if (m.t === "seek") { this.seekers.set(m.i, { t: Date.now(), name: nm, r: rr, u: uu }); this.count(); }
    else if (m.t === "offer" && toMe && m.code) {
      const code = m.code, to = m.i;
      for (let k = 0; k < 3; k++) window.setTimeout(() => this.pub({ t: "accept", to, code }), k * 350);
      this.finish({ role: "guest", code, oppName: nm, oppRating: rr, oppU: uu, size: this.size });
    } else if (m.t === "accept" && toMe && this.pending && m.code === this.pending.code) {
      this.pending.ok.add(m.i);
      if (this.pending.ok.size >= this.pending.to.length) this.finish({ role: "host", code: m.code, oppName: nm, oppRating: rr, oppU: uu, size: this.size });
    }
  }
  private finish(r: MatchInfo) {
    this.done = true;
    window.setTimeout(() => this.close(), 1500); // beri waktu pesan "accept" terkirim
    this.ev.onMatch(r);
  }
  close() {
    this.done = true;
    clearInterval(this.timer);
    this.conns.forEach((c) => c.close());
  }
}


/* ---------- Mode penonton: dengarkan pesan kedua pemain di sebuah room ---------- */
export class Spectator {
  conns: MqttWs[];
  id = Math.random().toString(36).slice(2, 10);
  last = new Map<string, number>();     // nomor urut terakhir per pengirim
  hold = new Map<string, Map<number, any>>();
  lastN = new Map<string, number>();
  timer = 0; synced = false; seen = 0;
  constructor(public code: string, public ev: { onMessage: (t: string, d: any, from: 0 | 1) => void; onStatus?: (server: boolean) => void }) {
    const host = `${TOPIC}/${code}/host`, guest = `${TOPIC}/${code}/guest`, spec = `${TOPIC}/${code}/spec`;
    this.conns = brokerList().map((u) => new MqttWs(u, [host, guest], (t, p) => this.recv(t === host ? 0 : 1, p), () => this.ev.onStatus?.(this.conns.some((c) => c.ready))));
    // sebelum tersinkron: minta gambaran meja tiap 2,5 dtk; sesudahnya: kabar "masih menonton" tiap ±10 dtk (untuk jumlah penonton)
    let k = 0;
    const hello = () => { if (this.synced && k++ % 4) return; for (const c of this.conns) c.publish(spec, JSON.stringify({ t: "shello", i: this.id, s: this.synced ? 1 : 0 })); };
    this.timer = window.setInterval(hello, 2500); window.setTimeout(hello, 600);
  }
  private recv(from: 0 | 1, raw: string) {
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.i !== "string" || m.t === "hb" || m.t === "ack") return;
    this.seen = Date.now();
    if (m.t === "specsync") { this.synced = true; this.ev.onMessage("specsync", m.d, from); return; }
    if (!m.s) { // tidak andal: buang duplikat / usang
      if (m.n <= (this.lastN.get(m.i) || 0)) return;
      this.lastN.set(m.i, m.n); this.ev.onMessage(m.t, m.d, from); return;
    }
    const last = this.last.get(m.i);
    if (last == null) { this.last.set(m.i, m.s); this.ev.onMessage(m.t, m.d, from); return; } // mulai mengikuti dari pesan ini
    if (m.s <= last) return;
    const h = this.hold.get(m.i) || new Map(); this.hold.set(m.i, h); h.set(m.s, m);
    let cur = last;
    while (h.has(cur + 1)) { const x = h.get(cur + 1); h.delete(cur + 1); cur++; this.ev.onMessage(x.t, x.d, from); }
    this.last.set(m.i, cur);
    if (h.size > 20) { const k = Math.min(...h.keys()); this.last.set(m.i, k - 1); } // lompati celah yang hilang
  }
  close() { clearInterval(this.timer); this.conns.forEach((c) => c.close()); }
}

/* ---------- Daftar pertandingan yang sedang berlangsung (untuk penonton) ---------- */
export type LiveMatch = { code: string; mode: string; names: string[]; t: number; t0: number; w: number };
const LIVE_MAX_AGE = 90000;
/** Dengarkan daftar pertandingan live. Mengembalikan fungsi untuk berhenti. */
export function watchLive(onList: (list: LiveMatch[], server: boolean) => void): () => void {
  const got = new Map<string, LiveMatch>(), gone = new Map<string, number>();
  let conns: MqttWs[] = [];
  const emit = () => {
    const now = Date.now();
    const list = [...got.values()].filter((m) => Math.abs(now - m.t) < LIVE_MAX_AGE).sort((a, b) => b.w - a.w || b.t0 - a.t0);
    onList(list.slice(0, 40), conns.some((c) => c.ready));
  };
  conns = brokerList().map((u) => new MqttWs(u, [`${TOPIC}/live/+`], (topic, p) => {
    const code = cleanCode(topic.split("/").pop() || "");
    if (code.length !== 4) return;
    if (!p) { got.delete(code); gone.set(code, Date.now()); emit(); return; }
    try {
      const o = JSON.parse(p);
      if (!o || o.v !== NET_VERSION || !Array.isArray(o.names)) return;
      const t = Number(o.t) || 0;
      if (t <= (gone.get(code) || 0) || t <= (got.get(code)?.t || 0)) return; // salinan lama dari broker lain
      got.set(code, {
        code, mode: String(o.mode || "8ball"), t, t0: Number(o.t0) || t, w: Math.max(0, Math.min(999, Number(o.w) || 0)),
        names: o.names.slice(0, 2).map((n: unknown) => String(n || "?").slice(0, 14)),
      });
      emit();
    } catch { /* abaikan */ }
  }, () => emit()));
  const iv = window.setInterval(emit, 5000);
  return () => { clearInterval(iv); conns.forEach((c) => c.close()); };
}

/* ---------- Papan skor Tantangan Harian (pesan "retained" per pemain di broker) ---------- */
export type DailyEntry = { name: string; shots: number; ms: number; u: string };
export function postDaily(key: string, e: DailyEntry) {
  const topic = `${TOPIC}/daily/${key}/${e.u}`, conns = brokerList().map((u) => new MqttWs(u, [], () => {}, () => {}));
  let tries = 0;
  const t = window.setInterval(() => {
    let sent = false;
    for (const c of conns) if (c.ready) sent = c.publish(topic, JSON.stringify(e), true) || sent;
    if (sent || ++tries > 20) { clearInterval(t); window.setTimeout(() => conns.forEach((c) => c.close()), 800); }
  }, 400);
}
export function fetchDaily(key: string, ms = 3500): Promise<DailyEntry[]> {
  return new Promise((res) => {
    const got = new Map<string, DailyEntry>();
    const conns = brokerList().map((u) => new MqttWs(u, [`${TOPIC}/daily/${key}/+`], (_t, p) => {
      try { const e = JSON.parse(p); if (e && e.u && Number.isFinite(e.shots)) { const o = got.get(e.u); if (!o || e.shots < o.shots || (e.shots === o.shots && e.ms < o.ms)) got.set(e.u, e); } } catch { /* abaikan */ }
    }, () => {}));
    window.setTimeout(() => { conns.forEach((c) => c.close()); res([...got.values()].sort((a, b) => a.shots - b.shots || a.ms - b.ms).slice(0, 30)); }, ms);
  });
}
export const myDeviceId = () => deviceId();

/* ---------- Nickname unik: daftar nama disimpan sebagai pesan "retained" per nama di broker ----------
   Pemilik = id perangkat. Klaim diperbarui setiap aplikasi dibuka; klaim yang tidak diperbarui
   selama 45 hari dianggap kosong lagi (mis. aplikasi sudah dihapus). */
export type NickResult = "ok" | "taken" | "offline";
const NICK_TTL = 45 * 86400000;
/** Nama dianggap sama tanpa membedakan huruf besar/kecil dan spasi. */
export function nickKey(name: string) {
  const n = name.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return Array.from(new TextEncoder().encode(n), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function claimNick(name: string, release?: string): Promise<NickResult> {
  const me = deviceId(), key = nickKey(name), topic = `menarabalok3d/nick/${key}`;
  return new Promise((res) => {
    let done = false, phase: "read" | "verify" = "read", taken = false;
    const finish = (r: NickResult) => {
      if (done) return; done = true;
      clearTimeout(tRead); clearTimeout(tOff);
      window.setTimeout(() => conns.forEach((c) => c.close()), 600);
      res(r);
    };
    const onMsg = (_t: string, p: string) => {
      if (!p) return;
      try {
        const o = JSON.parse(p);
        if (o && o.u && o.u !== me && Date.now() - (Number(o.t) || 0) < NICK_TTL) {
          taken = true;
          if (phase === "verify") finish("taken"); // orang lain menulis tepat setelah kita: dia yang menang
        }
      } catch { /* abaikan */ }
    };
    const conns = brokerList().map((u) => new MqttWs(u, [topic], onMsg, () => {}));
    // tunggu pesan retained dari broker yang tersambung, lalu putuskan
    let tRead = 0;
    const tOff = window.setTimeout(() => finish(conns.some((c) => c.ready) ? (taken ? "taken" : "ok") : "offline"), 9000);
    const poll = window.setInterval(() => {
      if (done) { clearInterval(poll); return; }
      if (!conns.some((c) => c.ready) || tRead) return;
      tRead = window.setTimeout(() => {
        clearInterval(poll);
        if (taken) { finish("taken"); return; }
        phase = "verify";
        const body = JSON.stringify({ u: me, n: name.slice(0, 14), t: Date.now() });
        for (const c of conns) if (c.ready) c.publish(topic, body, true);
        // lepaskan nama lama milik kita agar bisa dipakai orang lain
        if (release && nickKey(release) !== key) for (const c of conns) if (c.ready) c.publish(`menarabalok3d/nick/${nickKey(release)}`, "", true);
        window.setTimeout(() => finish("ok"), 1500);
      }, 1800);
    }, 150);
  });
}
