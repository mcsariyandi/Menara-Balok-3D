/* Sesi duel online di atas Link (MQTT publik): jabat tangan, mulai pertandingan, main lagi. */
import { Link, type Role } from "./net";

export type Opp = { name: string; u: string; r: number; av: string; set: string; lv: number };
export type StartMsg = { id: number; seed: number; first: number; layers: number; blocks: string; table: string; ranked: boolean; host: Opp; guest: Opp; timer: number };

export class Session {
  link: Link | LocalLink;
  opp: Opp | null = null;
  start: StartMsg | null = null;
  server = false; peer = false;
  lostAt = 0;
  handler: ((t: string, d: any) => void) | null = null;
  onStart: ((s: StartMsg) => void) | null = null;
  onChange: (() => void) | null = null;
  wantAgain = false; oppAgain = false;
  lastLoser = -1;
  closed = false;
  private helloT = 0;
  full = false;

  constructor(public code: string, public role: Role, public me: Opp, public ranked: boolean, public table: string) {
    const L: any = (window as any).__LOCALNET ? LocalLink : Link;
    this.link = new L(code, role, {
      onMessage: (t: string, d: any) => this.msg(t, d),
      onStatus: (s: { server: boolean; peer: boolean }) => {
        this.server = s.server;
        if (this.peer && !s.peer) this.lostAt = Date.now();
        if (s.peer) this.lostAt = 0;
        this.peer = s.peer;
        this.onChange?.();
      },
    });
    if (role === "guest") {
      this.link.send("hello", this.me);
      this.helloT = window.setInterval(() => { if (!this.start && !this.closed) this.link.send("hello", this.me, false); }, 2500);
    }
  }

  private newStart(): StartMsg {
    const first = this.lastLoser >= 0 ? this.lastLoser : Math.random() < 0.5 ? 0 : 1;
    return {
      id: (this.start?.id || 0) + 1, seed: Math.floor(Math.random() * 1e9), first, layers: 18,
      blocks: this.me.set, table: this.table, ranked: this.ranked, host: this.me, guest: this.opp!, timer: 60,
    };
  }

  private msg(t: string, d: any) {
    if (this.closed) return;
    if (t === "full") { this.full = true; this.onChange?.(); return; }
    if (t === "hello" && this.role === "host" && d && typeof d.name === "string") {
      this.opp = clean(d);
      if (!this.start) { this.start = this.newStart(); this.link.send("start", this.start); this.onStart?.(this.start); }
      this.onChange?.();
      return;
    }
    if (t === "start" && this.role === "guest" && d && d.host) {
      if (this.start && this.start.id >= d.id) return;
      this.start = d as StartMsg;
      this.opp = clean(d.host);
      this.wantAgain = false; this.oppAgain = false;
      clearInterval(this.helloT);
      this.onStart?.(this.start);
      this.onChange?.();
      return;
    }
    if (t === "again") {
      this.oppAgain = true; this.onChange?.();
      this.maybeRestart();
      return;
    }
    if (t === "leave") { this.lostAt = 1; this.peer = false; this.onChange?.(); this.handler?.("left", null); return; }
    this.handler?.(t, d);
  }

  send(t: string, d?: unknown, reliable = true) { if (!this.closed) this.link.send(t, d, reliable); }

  /** minta main lagi (keduanya harus setuju) */
  again(loser: number) {
    this.lastLoser = loser;
    this.wantAgain = true;
    this.send("again", {});
    this.onChange?.();
    this.maybeRestart();
  }
  private maybeRestart() {
    if (this.role !== "host" || !this.wantAgain || !this.oppAgain || !this.opp) return;
    this.wantAgain = false; this.oppAgain = false;
    this.start = this.newStart();
    this.send("start", this.start);
    this.onStart?.(this.start);
  }

  close() {
    if (this.closed) return;
    try { this.link.send("leave", {}, false); } catch { /* abaikan */ }
    this.closed = true;
    clearInterval(this.helloT);
    window.setTimeout(() => this.link.close(), 250);
  }
}

function clean(o: any): Opp {
  return {
    name: String(o.name || "?").slice(0, 14), u: String(o.u || "").replace(/[^a-z0-9]/gi, "").slice(0, 16),
    r: Math.max(0, Math.min(4000, Number(o.r) || 1000)), av: typeof o.av === "string" && o.av.length < 24000 ? o.av : "",
    set: String(o.set || "oak").replace(/[^a-z0-9_-]/gi, "").slice(0, 16), lv: Math.max(1, Math.min(999, Number(o.lv) || 1)),
  };
}

/** transport uji lokal (dua tab di browser yang sama), aktif hanya bila window.__LOCALNET diset */
class LocalLink {
  ch: BroadcastChannel;
  constructor(code: string, public role: Role, public ev: { onMessage: (t: string, d: any) => void; onStatus: (s: { server: boolean; peer: boolean }) => void }) {
    this.ch = new BroadcastChannel("mb-" + code);
    this.ch.onmessage = (m) => { const o = m.data; if (o.from !== role) { if (o.t === "__hi") { if (!o.ack) this.ch.postMessage({ from: role, t: "__hi", ack: 1 }); ev.onStatus({ server: true, peer: true }); } else ev.onMessage(o.t, o.d); } };
    setTimeout(() => { ev.onStatus({ server: true, peer: false }); this.ch.postMessage({ from: role, t: "__hi" }); }, 50);
  }
  send(t: string, d?: unknown) { this.ch.postMessage({ from: this.role, t, d: d === undefined ? null : JSON.parse(JSON.stringify(d)) }); }
  close() { this.ch.close(); }
}
