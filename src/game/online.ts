/* Sesi online 2–4 pemain di atas Link (MQTT publik).
   Pola bintang: tuan rumah membuka satu jalur andal (Link) ke tiap tamu dan meneruskan pesan
   permainan dari satu tamu ke tamu lainnya. Tamu menemukan room lewat pengumuman di topik "join".
   Lobi: tamu menekan Siap, tuan rumah menekan Mulai (minimal 2 orang, semua tamu siap). */
import { Link, MqttWs, brokerList, TOPIC, type Role } from "./net";
import { cleanChat, keyPair, groupKey, pairKey, seal, open, b64, unb64, QUICK_CHAT } from "./chat";

export type Opp = { name: string; u: string; r: number; av: string; set: string; lv: number };
export type Member = Opp & { cid: string; ready: boolean; on: boolean };
export type StartMsg = {
  id: number; seed: number; first: number; layers: number; blocks: string; table: string;
  ranked: boolean; timer: number; players: Opp[]; me: number;
};
export const MAX_PLAYERS = 4;
export type ChatMsg = { id: number; cid: string; u: string; name: string; text: string; q: number; me: boolean };
const LOST_MS = 25000;

type AnyLink = { send: (t: string, d?: unknown, reliable?: boolean) => void; close: () => void };
const local = () => !!(window as any).__LOCALNET;

/** jalur andal satu pasang (Link MQTT, atau BroadcastChannel saat uji lokal) */
function mkLink(code: string, role: Role, onMsg: (t: string, d: any) => void, onStatus: (s: { server: boolean; peer: boolean }) => void): AnyLink {
  if (local()) return new LocalLink(code, role, { onMessage: onMsg, onStatus });
  return new Link(code, role, { onMessage: onMsg, onStatus });
}

/** kanal pengumuman "aku mau masuk room ini" (tidak andal, diulang berkala) */
class JoinBus {
  conns: MqttWs[] = [];
  ch: BroadcastChannel | null = null;
  topic: string;
  constructor(code: string, listen: boolean, onMsg: (o: any) => void, public onConn: (ok: boolean) => void) {
    this.topic = `${TOPIC}/${code}/join`;
    const handle = (raw: string) => { try { onMsg(JSON.parse(raw)); } catch { /* abaikan */ } };
    if (local()) {
      this.ch = new BroadcastChannel("mbjoin-" + code);
      if (listen) this.ch.onmessage = (m) => handle(m.data);
      setTimeout(() => onConn(true), 30);
    } else {
      this.conns = brokerList().map((u) => new MqttWs(u, listen ? [this.topic] : [], (_t, p) => handle(p), () => onConn(this.conns.some((c) => c.ready))));
    }
  }
  pub(o: unknown) {
    const s = JSON.stringify(o);
    if (this.ch) this.ch.postMessage(s);
    for (const c of this.conns) if (c.ready) c.publish(this.topic, s);
  }
  close() { this.ch?.close(); this.conns.forEach((c) => c.close()); }
}

export class Session {
  members: Member[] = [];          // urutan lobi; [0] = tuan rumah
  start: StartMsg | null = null;
  inGame = false;
  order: string[] = [];            // cid per indeks pemain saat permainan berjalan
  server = false;
  full = false;
  hostGone = false;
  closed = false;
  myCid: string;
  handler: ((t: string, d: any, from: number) => void) | null = null;
  onStart: ((s: StartMsg) => void) | null = null;
  onChange: (() => void) | null = null;
  private links = new Map<string, AnyLink>();
  private peerOk = new Map<string, boolean>();
  private lostAt = new Map<string, number>();
  private bus: JoinBus;
  private timers: number[] = [];
  private startId = 0;
  /* chat terenkripsi */
  chat: ChatMsg[] = [];
  unread = 0;
  chatMuted = false;
  private chatSubs = new Set<(m: ChatMsg) => void>();
  /** dengarkan pesan chat baru; mengembalikan fungsi berhenti */
  listenChat(f: (m: ChatMsg) => void) { this.chatSubs.add(f); return () => { this.chatSubs.delete(f); }; }
  private kp = keyPair();
  private gk: Uint8Array | null = null;
  private chatT = 0;
  get chatReady() { return !!this.gk; }

  constructor(public code: string, public role: Role, public me: Opp, public ranked: boolean, public table: string, public max = MAX_PLAYERS) {
    this.myCid = role === "host" ? "host" : Math.random().toString(36).slice(2, 10);
    if (role === "host") this.gk = groupKey();
    if (role === "host") {
      this.members = [{ ...me, cid: "host", ready: true, on: true }];
      this.bus = new JoinBus(code, true, (o) => this.onJoin(o), (ok) => { this.server = ok; this.changed(); });
    } else {
      this.bus = new JoinBus(code, false, () => {}, (ok) => { this.server = ok; this.changed(); });
      const L = mkLink(`${code}/${this.myCid}`, "guest", (t, d) => this.fromHost(t, d), (s) => this.status("host", s));
      this.links.set("host", L);
      L.send("hello", { ...me, pk: this.kp.pub });
      // umumkan diri sampai tuan rumah membalas dengan daftar lobi
      const ann = () => { if (!this.members.length && !this.closed && !this.full) this.bus.pub({ cid: this.myCid, n: me.name }); };
      ann();
      this.timers.push(window.setInterval(ann, 1500));
    }
    this.timers.push(window.setInterval(() => this.watch(), 1000));
  }

  get isHost() { return this.role === "host"; }
  private changed() { this.onChange?.(); }
  private status(cid: string, s: { server: boolean; peer: boolean }) {
    if (!this.isHost) this.server = s.server || this.server;
    const was = this.peerOk.get(cid);
    this.peerOk.set(cid, s.peer);
    if (s.peer) this.lostAt.delete(cid);
    else if (was && !this.lostAt.has(cid)) this.lostAt.set(cid, Date.now());
    const m = this.members.find((x) => x.cid === cid);
    if (m && m.on !== s.peer && cid !== "host") { m.on = s.peer; if (this.isHost) this.broadcastLobby(); }
    this.changed();
  }

  /* ---------------- tuan rumah ---------------- */
  private onJoin(o: any) {
    const cid = typeof o?.cid === "string" ? o.cid.replace(/[^a-z0-9]/g, "").slice(0, 12) : "";
    if (!cid || this.links.has(cid) || this.closed) return;
    const L = mkLink(`${this.code}/${cid}`, "host", (t, d) => this.fromGuest(cid, t, d), (s) => this.status(cid, s));
    if (this.members.length >= this.max || this.inGame) {
      L.send("full", { started: this.inGame }, false);
      window.setTimeout(() => { L.send("full", { started: this.inGame }, false); }, 600);
      window.setTimeout(() => L.close(), 2500);
      return;
    }
    this.links.set(cid, L);
  }
  private fromGuest(cid: string, t: string, d: any) {
    if (this.closed) return;
    if (t === "hello") {
      if (this.inGame) return;
      const ex = this.members.find((m) => m.cid === cid);
      if (ex) Object.assign(ex, clean(d), { on: true });
      else if (this.members.length < this.max) this.members.push({ ...clean(d), cid, ready: false, on: true });
      else { this.links.get(cid)?.send("full", { started: false }, false); return; }
      // bagikan kunci grup chat, dibungkus kunci pasangan dengan tamu ini
      const pk = pairKey(this.kp.sk, d?.pk, `${this.code}/${cid}`);
      if (pk && this.gk) this.links.get(cid)?.send("ck", { pk: this.kp.pub, e: seal(pk, { k: b64(this.gk) }) });
      this.broadcastLobby();
      return;
    }
    if (t === "ready") {
      const m = this.members.find((x) => x.cid === cid);
      if (m && !this.inGame) { m.ready = !!d?.r; this.broadcastLobby(); }
      return;
    }
    if (t === "leave" || t === "bye") { this.dropGuest(cid); return; }
    if (t === "chat") {
      const m = open(this.gk, d?.e);
      if (!m || !this.members.some((x) => x.cid === cid)) return;
      this.addChat(cid, m, false);
      for (const [c, L] of this.links) if (c !== cid && this.members.some((x) => x.cid === c)) L.send("chat", { e: d.e, c: cid });
      return;
    }
    // pesan permainan dari tamu: jalankan di sini lalu teruskan ke tamu lain
    if (!this.inGame) return;
    const f = this.order.indexOf(cid);
    if (f < 0) return;
    this.handler?.(t, d, f);
    const rel = t !== "st";
    for (const [c, L] of this.links) if (c !== cid && this.order.includes(c)) L.send("fw", { t, d, f }, rel);
  }
  private dropGuest(cid: string) {
    const L = this.links.get(cid);
    if (this.inGame) {
      const i = this.order.indexOf(cid);
      if (i > 0) { this.sendAll("gone", { i }); this.handler?.("gone", { i }, 0); }
      const m = this.members.find((x) => x.cid === cid); if (m) m.on = false;
    } else {
      this.members = this.members.filter((m) => m.cid !== cid);
    }
    this.links.delete(cid); this.peerOk.delete(cid); this.lostAt.delete(cid);
    window.setTimeout(() => L?.close(), 300);
    this.broadcastLobby();
  }
  private sendAll(t: string, d?: unknown, rel = true) { for (const [c, L] of this.links) if (!this.inGame || this.order.includes(c)) L.send(t, d, rel); }
  broadcastLobby() {
    if (!this.isHost) return;
    const members = this.members.map((m) => ({ ...m }));
    for (const [cid, L] of this.links) if (this.members.some((m) => m.cid === cid)) L.send("lobby", { members, max: this.max, inGame: this.inGame });
    this.changed();
    // main cepat (rating): mulai otomatis begitu room penuh & semua siap (sekali saja)
    if (this.ranked && this.startId === 0 && this.canStart && this.members.length >= this.max) window.setTimeout(() => { if (this.startId === 0) this.begin(); }, 300);
  }
  get canStart() { return this.isHost && !this.inGame && this.members.length >= 2 && this.members.slice(1).every((m) => m.ready && m.on); }
  /** tuan rumah memulai permainan */
  begin(timer = 60) {
    if (!this.canStart) return false;
    this.order = this.members.map((m) => m.cid);
    const players: Opp[] = this.members.map(({ cid: _c, ready: _r, on: _o, ...o }) => o);
    const base = {
      id: ++this.startId, seed: Math.floor(Math.random() * 1e9), first: Math.floor(Math.random() * players.length), layers: 18,
      blocks: this.me.set, table: this.table, ranked: this.ranked, timer, players,
    };
    this.inGame = true;
    this.order.forEach((cid, k) => { if (k > 0) this.links.get(cid)?.send("start", { ...base, me: k }); });
    this.start = { ...base, me: 0 };
    this.onStart?.(this.start);
    this.broadcastLobby();
    return true;
  }

  /* ---------------- tamu ---------------- */
  private fromHost(t: string, d: any) {
    if (this.closed) return;
    if (t === "full") { if (!this.members.length) { this.full = true; this.changed(); } return; }
    if (t === "lobby" && d && Array.isArray(d.members)) {
      this.members = d.members.map((m: any) => ({ ...clean(m), cid: String(m.cid || ""), ready: !!m.ready, on: m.on !== false })).slice(0, MAX_PLAYERS);
      this.max = Number(d.max) || MAX_PLAYERS;
      const mine = this.members.find((m) => m.cid === this.myCid);
      if (!d.inGame && this.inGame && !this.start) this.inGame = false;
      if (mine) this.ready = mine.ready;
      // main cepat (rating): langsung siap
      if (this.ranked && mine && !this.ready && !this.inGame && !this.start) this.setReady(true);
      this.changed();
      return;
    }
    if (t === "start" && d && Array.isArray(d.players)) {
      if (this.start && this.start.id >= d.id && this.inGame) return;
      this.start = d as StartMsg;
      this.inGame = true;
      this.onStart?.(this.start);
      this.changed();
      return;
    }
    if (t === "ck") {
      const pk = pairKey(this.kp.sk, d?.pk, `${this.code}/${this.myCid}`);
      const m = pk ? open(pk, d?.e) : null;
      if (m && typeof m.k === "string") { try { const k = unb64(m.k); if (k.length === 32) { this.gk = k; this.changed(); } } catch { /* abaikan */ } }
      return;
    }
    if (t === "chat") {
      const m = open(this.gk, d?.e);
      if (m) this.addChat(String(d?.c || "host").slice(0, 12), m, false);
      return;
    }
    if (t === "leave" || t === "bye") { this.hostGone = true; this.handler?.("gone", { i: 0 }, 0); this.changed(); return; }
    if (t === "fw" && d) { this.handler?.(String(d.t), d.d, Number(d.f) || 0); return; }
    this.handler?.(t, d, 0);
  }
  ready = false;
  setReady(r: boolean) {
    if (this.isHost) return;
    this.ready = r;
    this.links.get("host")?.send("ready", { r });
    this.changed();
  }

  /* ---------------- chat ---------------- */
  private addChat(cid: string, d: any, me: boolean) {
    const q = Number.isInteger(d?.q) && d.q >= 1 && d.q <= QUICK_CHAT ? d.q : 0;
    const text = q ? "" : cleanChat(d?.m);
    if (!q && !text) return;
    const mem = this.members.find((x) => x.cid === cid);
    const msg: ChatMsg = { id: Math.random(), cid, u: mem?.u || "", name: (mem?.name || "?").slice(0, 14), text, q, me };
    this.chat = [...this.chat.slice(-59), msg];
    if (!me) this.unread++;
    this.chatSubs.forEach((f) => { try { f(msg); } catch { /* abaikan */ } });
    this.changed();
  }
  /** kirim pesan (teks bebas atau frasa cepat). "wait" = kunci belum siap, "slow" = terlalu cepat */
  sendChat(p: { m?: string; q?: number }): "ok" | "wait" | "slow" | "empty" {
    if (this.closed) return "wait";
    const payload = p.q ? { q: p.q } : { m: cleanChat(p.m) };
    if (!p.q && !payload.m) return "empty";
    if (!this.gk) return "wait";
    if (Date.now() - this.chatT < 900) return "slow";
    this.chatT = Date.now();
    const e = seal(this.gk, payload);
    if (this.isHost) { for (const [c, L] of this.links) if (this.members.some((x) => x.cid === c)) L.send("chat", { e, c: "host" }); }
    else this.links.get("host")?.send("chat", { e });
    this.addChat(this.myCid, payload, true);
    return "ok";
  }

  /* ---------------- bersama ---------------- */
  /** kirim pesan permainan ke semua pemain lain */
  send(t: string, d?: unknown, reliable = true) {
    if (this.closed) return;
    if (this.isHost) this.sendAll(t, d, reliable);
    else this.links.get("host")?.send(t, d, reliable);
  }
  /** selesai bermain: kembali ke lobi (tamu harus menekan Siap lagi) */
  backToLobby() {
    this.inGame = false;
    this.start = null;
    this.order = [];
    if (this.isHost) {
      this.members = this.members.filter((m) => m.cid === "host" || (m.on && this.links.has(m.cid)));
      for (const m of this.members) if (m.cid !== "host") m.ready = false;
      this.broadcastLobby();
    } else {
      this.ready = false;
      this.links.get("host")?.send("ready", { r: false });
    }
    this.changed();
  }
  /** nama pemain yang koneksinya sedang terputus */
  lostNames(): string[] {
    if (this.isHost) return this.members.filter((m) => m.cid !== "host" && this.lostAt.has(m.cid)).map((m) => m.name);
    return this.lostAt.has("host") ? [this.members[0]?.name || "Tuan rumah"] : [];
  }
  private created = Date.now();
  private watch() {
    const now = Date.now();
    // main cepat: kalau ada pemain yang tidak datang dalam 15 dtk, mulai dengan yang sudah ada (minimal 2)
    if (this.isHost && this.ranked && this.startId === 0 && this.canStart && now - this.created > 15000) this.begin();
    for (const [cid, t] of this.lostAt) {
      if (now - t < LOST_MS) continue;
      this.lostAt.delete(cid);
      if (this.isHost) this.dropGuest(cid);
      else if (cid === "host" && !this.hostGone) { this.hostGone = true; this.handler?.("gone", { i: 0 }, 0); this.changed(); }
    }
  }
  close() {
    if (this.closed) return;
    for (const L of this.links.values()) { try { L.send("leave", {}, false); } catch { /* abaikan */ } }
    this.closed = true;
    this.timers.forEach(clearInterval);
    const ls = [...this.links.values()];
    window.setTimeout(() => { ls.forEach((L) => L.close()); this.bus.close(); }, 250);
  }
}

function clean(o: any): Opp {
  return {
    name: String(o?.name || "?").slice(0, 14), u: String(o?.u || "").replace(/[^a-z0-9]/gi, "").slice(0, 16),
    r: Math.max(0, Math.min(4000, Number(o?.r) || 1000)), av: typeof o?.av === "string" && o.av.length < 24000 ? o.av : "",
    set: String(o?.set || "oak").replace(/[^a-z0-9_-]/gi, "").slice(0, 16), lv: Math.max(1, Math.min(999, Number(o?.lv) || 1)),
  };
}

/** transport uji lokal (beberapa tab di browser yang sama), aktif hanya bila window.__LOCALNET diset */
class LocalLink {
  ch: BroadcastChannel;
  peer = false;
  q: unknown[] = [];
  constructor(code: string, public role: Role, public ev: { onMessage: (t: string, d: any) => void; onStatus: (s: { server: boolean; peer: boolean }) => void }) {
    this.ch = new BroadcastChannel("mb-" + code);
    this.ch.onmessage = (m) => {
      const o = m.data; if (o.from === role) return;
      if (o.t === "__hi") {
        if (!o.ack) this.ch.postMessage({ from: role, t: "__hi", ack: 1 });
        if (!this.peer) { this.peer = true; ev.onStatus({ server: true, peer: true }); this.q.splice(0).forEach((x) => this.ch.postMessage(x)); }
      } else ev.onMessage(o.t, o.d);
    };
    setTimeout(() => { if (!this.peer) ev.onStatus({ server: true, peer: false }); this.ch.postMessage({ from: role, t: "__hi" }); }, 50);
  }
  // seperti Link asli: pesan andal ditahan sampai lawan terhubung
  send(t: string, d?: unknown, reliable = true) {
    const msg = { from: this.role, t, d: d === undefined ? null : JSON.parse(JSON.stringify(d)) };
    if (this.peer) this.ch.postMessage(msg); else if (reliable) this.q.push(msg);
  }
  close() { this.ch.close(); }
}
