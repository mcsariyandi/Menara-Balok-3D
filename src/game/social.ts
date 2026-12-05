/* Fitur sosial (diadaptasi dari Biliar 3D): teman (cari nickname, permintaan, status online, undangan main),
   blokir & laporan, papan peringkat musim, dan papan skor Tantangan Harian.
   Semua lewat broker MQTT publik yang sama dengan mode online (tanpa server sendiri):
   - status online   : menarabalok3d/s1/pres/<id>            (retained, diperbarui tiap ±60 dtk)
   - kotak masuk     : menarabalok3d/s1/inbox/<id>           (undangan main, tidak disimpan)
   - permintaan teman: menarabalok3d/s1/req/<tujuan>/<dari>  (retained sampai dijawab)
   - profil publik   : menarabalok3d/s1/prof/<id>            (retained)
   - peringkat musim : menarabalok3d/s1/rank/<musim>/<id>    (retained)
   - skor harian     : menarabalok3d/s1/day/<tanggal>/<id>   (retained)
   - daftar nickname : menarabalok3d/nick/<kunci>            (retained, dari klaim nickname) */
import { MqttWs, brokerList, myDeviceId } from "./net";

const S = "menarabalok3d/s1";
const NICK = "menarabalok3d/nick";
const PRES_EVERY = 60000;
const ONLINE_MAX = 150000;
export const REPORT_HIDE = 3; // jumlah pelapor berbeda sebelum chat pemain otomatis disembunyikan

export type Person = { u: string; n: string };
export type Presence = { s: "on" | "play" | "off"; m?: string; t: number; r?: number };
export type Invite = { u: string; n: string; code: string; mode: string; t: number };
export type RankEntry = { u: string; n: string; r: number; w: number; l: number; t: number };
/** profil publik pemain (dibaca pemain lain) */
export type PubProfile = {
  u: string; n: string; av: string; bio: string; cc: string; set: string;
  lv: number; r: number; rk: number; pw: number; pg: number; aw: number;
  g: number; pulled: number; ach: number; best: number; tall: number; stars: number; since: number; t: number;
};
const AV_MAX = 24000; // batas ukuran foto (data URL) supaya pesan tetap ringan

const LS = { friends: "menarabalok.friends", out: "menarabalok.outreq", blocked: "menarabalok.blocked" };
const load = (k: string): Person[] => {
  try { const a = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(a) ? a.filter((p) => p && typeof p.u === "string").map((p) => ({ u: p.u.slice(0, 16), n: String(p.n || "?").slice(0, 14) })) : []; } catch { return []; }
};
const store = (k: string, v: Person[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* abaikan */ } };
const cleanU = (u: unknown) => String(u || "").replace(/[^a-z0-9]/gi, "").slice(0, 16);
const cleanN = (n: unknown) => String(n || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 14);

export const seasonId = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

type Listener = () => void;

/** Pusat sosial: satu koneksi selama aplikasi terbuka. */
export class Social {
  me = myDeviceId();
  name = "";
  conns: MqttWs[] = [];
  friends: Person[] = load(LS.friends);
  outReq: Person[] = load(LS.out);
  blocked: Person[] = load(LS.blocked);
  inReq: Person[] = [];
  pres = new Map<string, Presence>();
  status: Presence["s"] = "on";
  mode = "";
  rating = 1000;
  server = false;
  timer = 0;
  private subs = new Set<Listener>();
  onInvite: ((inv: Invite) => void) | null = null;
  onInviteReply: ((p: Person, ok: boolean, busy: boolean) => void) | null = null;
  onFriendAdded: ((p: Person) => void) | null = null;
  profiles = new Map<string, PubProfile>();
  private profWait = new Map<string, ((p: PubProfile | null) => void)[]>();

  start(name: string) {
    this.name = name;
    if (this.conns.length) { this.publishPres(); return; }
    const topics = [`${S}/inbox/${this.me}`, `${S}/req/${this.me}/+`, ...this.friends.map((f) => `${S}/pres/${f.u}`), ...this.friends.map((f) => `${S}/prof/${f.u}`)];
    this.conns = brokerList().map((url) => new MqttWs(url, [...topics], (t, p) => this.recv(t, p), () => this.onConn()));
    this.timer = window.setInterval(() => this.publishPres(), PRES_EVERY);
    document.addEventListener("visibilitychange", this.onVis);
    window.addEventListener("pagehide", this.onHide);
  }
  private onVis = () => { this.publishPres(document.visibilityState === "hidden" ? "off" : undefined); };
  private onHide = () => { this.publishPres("off"); };
  private onConn() {
    const was = this.server;
    this.server = this.conns.some((c) => c.ready);
    if (this.server && !was) { this.publishPres(); this.flushPending(); }
    this.emit();
  }
  on(fn: Listener) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { this.subs.forEach((f) => { try { f(); } catch { /* abaikan */ } }); }
  private pub(topic: string, body: unknown, retain = false) {
    const s = body === "" ? "" : JSON.stringify(body);
    let ok = false;
    for (const c of this.conns) ok = c.publish(topic, s, retain) || ok;
    return ok;
  }

  /* ---- status online ---- */
  setStatus(s: Presence["s"], mode = "") { if (this.status === s && this.mode === mode) return; this.status = s; this.mode = mode; this.publishPres(); }
  setName(n: string) { if (n && n !== this.name) { this.name = n; this.publishPres(); } }
  setRating(r: number) { this.rating = Math.round(r); }
  publishPres(force?: Presence["s"]) {
    if (!this.name) return;
    const s = force || (document.visibilityState === "hidden" ? "off" : this.status);
    this.pub(`${S}/pres/${this.me}`, { n: this.name, s, m: this.mode || undefined, t: Date.now(), r: this.rating }, true);
  }
  online(u: string) {
    const p = this.pres.get(u);
    return !!p && p.s !== "off" && Math.abs(Date.now() - p.t) < ONLINE_MAX ? p : null;
  }

  /* ---- teman ---- */
  isFriend(u: string) { return this.friends.some((f) => f.u === u); }
  isBlocked(u: string) { return !!u && this.blocked.some((f) => f.u === u); }
  private pendingOut: { topic: string; body: unknown }[] = [];
  private flushPending() { const q = this.pendingOut; this.pendingOut = []; for (const x of q) if (!this.pub(x.topic, x.body, true)) this.pendingOut.push(x); }
  pubRetained(topic: string, body: unknown) { if (!this.pub(topic, body, true)) this.pendingOut.push({ topic, body }); }
  addFriendLocal(p: Person) {
    if (!p.u || p.u === this.me) return;
    if (!this.isFriend(p.u)) { this.friends = [...this.friends, p]; store(LS.friends, this.friends); this.conns.forEach((c) => c.sub([`${S}/pres/${p.u}`, `${S}/prof/${p.u}`])); this.onFriendAdded?.(p); }
    this.outReq = this.outReq.filter((x) => x.u !== p.u); store(LS.out, this.outReq);
    this.inReq = this.inReq.filter((x) => x.u !== p.u);
    this.emit();
  }
  /** kirim permintaan pertemanan (atau langsung terima bila dia sudah meminta lebih dulu) */
  request(p: Person) {
    if (!p.u || p.u === this.me || this.isFriend(p.u)) return;
    if (this.inReq.some((x) => x.u === p.u)) { this.accept(p); return; }
    this.pubRetained(`${S}/req/${p.u}/${this.me}`, { t: "req", n: this.name, ts: Date.now() });
    if (!this.outReq.some((x) => x.u === p.u)) { this.outReq = [...this.outReq, p]; store(LS.out, this.outReq); }
    this.emit();
  }
  accept(p: Person) {
    this.pubRetained(`${S}/req/${p.u}/${this.me}`, { t: "acc", n: this.name, ts: Date.now() });
    this.pubRetained(`${S}/req/${this.me}/${p.u}`, "");
    this.addFriendLocal(p);
  }
  decline(p: Person) {
    this.pubRetained(`${S}/req/${this.me}/${p.u}`, "");
    this.inReq = this.inReq.filter((x) => x.u !== p.u); this.emit();
  }
  cancelRequest(p: Person) {
    this.pubRetained(`${S}/req/${p.u}/${this.me}`, "");
    this.outReq = this.outReq.filter((x) => x.u !== p.u); store(LS.out, this.outReq); this.emit();
  }
  removeFriend(u: string) { this.friends = this.friends.filter((f) => f.u !== u); store(LS.friends, this.friends); this.emit(); }

  /* ---- blokir & laporan ---- */
  block(p: Person) {
    if (!p.u || this.isBlocked(p.u)) return;
    this.blocked = [...this.blocked, p]; store(LS.blocked, this.blocked);
    this.removeFriend(p.u);
    if (this.inReq.some((x) => x.u === p.u)) this.decline(p);
    this.emit();
  }
  unblock(u: string) { this.blocked = this.blocked.filter((f) => f.u !== u); store(LS.blocked, this.blocked); this.emit(); }
  report(p: Person, why: string) {
    if (!p.u) return;
    this.pubRetained(`${S}/rep/${p.u}/${this.me}`, { why: why.slice(0, 20), n: p.n, t: Date.now() });
    this.block(p);
  }

  /* ---- profil ---- */
  publishProfile(p: Omit<PubProfile, "u" | "t">) {
    const body = { ...p, t: Date.now() };
    if (body.av && body.av.length > AV_MAX) body.av = "";
    this.profiles.set(this.me, { ...body, u: this.me });
    this.pubRetained(`${S}/prof/${this.me}`, body);
    this.emit();
  }
  /** ambil profil pemain (dari cache, atau berlangganan topiknya); null bila tidak ada / offline */
  getProfile(u: string, ms = 3500): Promise<PubProfile | null> {
    u = cleanU(u);
    if (!u) return Promise.resolve(null);
    const have = this.profiles.get(u);
    if (have && Date.now() - (have as any)._got < 120000) return Promise.resolve(have);
    return new Promise((res) => {
      const list = this.profWait.get(u) || []; list.push(res); this.profWait.set(u, list);
      this.conns.forEach((c) => c.sub([`${S}/prof/${u}`]));
      window.setTimeout(() => { const l = this.profWait.get(u); if (l && l.includes(res)) { this.profWait.set(u, l.filter((f) => f !== res)); res(this.profiles.get(u) || null); } }, ms);
    });
  }
  private gotProfile(u: string, raw: string) {
    let p: PubProfile | null = null;
    if (raw) try {
      const o = JSON.parse(raw), num = (v: unknown, mx = 1e7) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x < mx ? x : 0; };
      const av = typeof o.av === "string" && o.av.length <= AV_MAX && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(o.av) || /^emo:.{1,12}$/u.test(o.av)) ? o.av : "";
      p = {
        u, n: cleanN(o.n) || "?", av, bio: String(o.bio || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 140), cc: String(o.cc || "").replace(/[^A-Z]/g, "").slice(0, 2),
        set: String(o.set || "oak").replace(/[^a-z0-9_-]/gi, "").slice(0, 16),
        lv: num(o.lv, 1000), r: num(o.r, 5000), rk: num(o.rk, 1e6), pw: num(o.pw), pg: num(o.pg), aw: num(o.aw),
        g: num(o.g), pulled: num(o.pulled), ach: num(o.ach, 100), best: num(o.best, 1000), tall: num(o.tall, 1000), stars: num(o.stars, 1000), since: num(o.since, 1e14), t: num(o.t, 1e14),
      };
      (p as any)._got = Date.now();
      this.profiles.set(u, p);
    } catch { /* abaikan */ }
    const l = this.profWait.get(u);
    if (l && p) { this.profWait.delete(u); l.forEach((f) => f(p)); }
    this.emit();
  }

  /* ---- undangan main ---- */
  invite(p: Person, code: string, mode: string) { this.pub(`${S}/inbox/${p.u}`, { t: "inv", u: this.me, n: this.name, code, mode, ts: Date.now() }); }
  replyInvite(inv: Invite, ok: boolean, busy = false) { this.pub(`${S}/inbox/${inv.u}`, { t: ok ? "invOk" : "invNo", u: this.me, n: this.name, code: inv.code, busy, ts: Date.now() }); }

  private recv(topic: string, raw: string) {
    const parts = topic.split("/");
    if (parts[2] === "prof") { this.gotProfile(cleanU(parts[3]), raw); return; }
    if (parts[2] === "pres") {
      const u = parts[3];
      if (!raw) { this.pres.delete(u); this.emit(); return; }
      try {
        const o = JSON.parse(raw);
        this.pres.set(u, { s: o.s === "play" ? "play" : o.s === "off" ? "off" : "on", m: o.m ? String(o.m).slice(0, 12) : undefined, t: Number(o.t) || 0, r: Number(o.r) || undefined });
        // teman ganti nickname: perbarui nama di daftar
        const nn = cleanN(o.n), f = this.friends.find((x) => x.u === u);
        if (f && nn && f.n !== nn) { f.n = nn; store(LS.friends, this.friends); }
      } catch { /* abaikan */ }
      this.emit(); return;
    }
    if (parts[2] === "req" && parts[3] === this.me) {
      const from = cleanU(parts[4]);
      if (!from || from === this.me) return;
      if (!raw) { this.inReq = this.inReq.filter((x) => x.u !== from); this.emit(); return; }
      let o: any; try { o = JSON.parse(raw); } catch { return; }
      const p = { u: from, n: cleanN(o?.n) || "?" };
      if (this.isBlocked(from)) { this.pubRetained(`${S}/req/${this.me}/${from}`, ""); return; }
      if (o?.t === "acc") { // dia menerima permintaan kita
        this.pubRetained(`${S}/req/${this.me}/${from}`, "");
        if (this.outReq.some((x) => x.u === from) || this.isFriend(from)) this.addFriendLocal(p);
        return;
      }
      if (o?.t === "req") {
        if (this.isFriend(from)) { this.pubRetained(`${S}/req/${from}/${this.me}`, { t: "acc", n: this.name, ts: Date.now() }); this.pubRetained(`${S}/req/${this.me}/${from}`, ""); return; }
        if (this.outReq.some((x) => x.u === from)) { this.accept(p); return; } // saling meminta: langsung berteman
        if (!this.inReq.some((x) => x.u === from)) { this.inReq = [...this.inReq, p]; this.emit(); }
      }
      return;
    }
    if (parts[2] === "inbox") {
      let o: any; try { o = JSON.parse(raw); } catch { return; }
      const u = cleanU(o?.u), n = cleanN(o?.n);
      if (!u || this.isBlocked(u) || Math.abs(Date.now() - (Number(o.ts) || 0)) > 90000) return;
      if (o.t === "inv" && o.code) this.onInvite?.({ u, n, code: String(o.code).slice(0, 4).toUpperCase(), mode: String(o.mode || "duel").slice(0, 12), t: Date.now() });
      else if (o.t === "invOk" || o.t === "invNo") this.onInviteReply?.({ u, n }, o.t === "invOk", !!o.busy);
    }
  }
}

export const social = new Social();

/* ---- cari pemain berdasarkan nickname (dari daftar nickname unik) ---- */
export function searchPlayers(q: string, ms = 2600): Promise<Person[]> {
  const key = q.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return new Promise((res) => {
    const got = new Map<string, Person & { exact: boolean }>();
    const me = myDeviceId();
    const conns = brokerList().map((url) => new MqttWs(url, [`${NICK}/+`], (_t, p) => {
      if (!p) return;
      try {
        const o = JSON.parse(p), u = cleanU(o?.u), n = cleanN(o?.n);
        if (!u || !n || u === me || Date.now() - (Number(o.t) || 0) > 45 * 86400000) return;
        const nk = n.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
        if (!key || nk.includes(key)) got.set(u, { u, n, exact: nk === key });
      } catch { /* abaikan */ }
    }, () => {}));
    window.setTimeout(() => {
      conns.forEach((c) => c.close());
      res([...got.values()].sort((a, b) => Number(b.exact) - Number(a.exact) || a.n.length - b.n.length || a.n.localeCompare(b.n)).slice(0, 30).map(({ u, n }) => ({ u, n })));
    }, ms);
  });
}

/* ---- papan peringkat musim ---- */
export function postRank(season: string, e: Omit<RankEntry, "u" | "t">) {
  const me = myDeviceId(), topic = `${S}/rank/${season}/${me}`;
  const conns = brokerList().map((url) => new MqttWs(url, [], () => {}, () => {}));
  let tries = 0;
  const iv = window.setInterval(() => {
    let sent = false;
    for (const c of conns) if (c.ready) sent = c.publish(topic, JSON.stringify({ ...e, n: cleanN(e.n), t: Date.now() }), true) || sent;
    if (sent || ++tries > 25) { clearInterval(iv); window.setTimeout(() => conns.forEach((c) => c.close()), 800); }
  }, 400);
}
export function fetchRanks(season: string, ms = 3200): Promise<{ list: RankEntry[]; server: boolean }> {
  return new Promise((res) => {
    const got = new Map<string, RankEntry>();
    const conns = brokerList().map((url) => new MqttWs(url, [`${S}/rank/${season}/+`], (t, p) => {
      if (!p) return;
      try {
        const o = JSON.parse(p), u = cleanU(t.split("/").pop());
        const r = Math.round(Number(o.r)), w = Math.max(0, Number(o.w) || 0), l = Math.max(0, Number(o.l) || 0);
        if (!u || !Number.isFinite(r) || r < 0 || r > 4000 || w + l < 1) return;
        const old = got.get(u);
        if (!old || (Number(o.t) || 0) > old.t) got.set(u, { u, n: cleanN(o.n) || "?", r, w, l, t: Number(o.t) || 0 });
      } catch { /* abaikan */ }
    }, () => {}));
    window.setTimeout(() => {
      const server = conns.some((c) => c.ready);
      conns.forEach((c) => c.close());
      res({ list: [...got.values()].sort((a, b) => b.r - a.r || b.w - a.w).slice(0, 200), server });
    }, ms);
  });
}

/** jumlah pelapor berbeda untuk seorang pemain (30 hari terakhir) */
export function reportCount(u: string, ms = 2500): Promise<number> {
  return new Promise((res) => {
    if (!u) { res(0); return; }
    const who = new Set<string>();
    const conns = brokerList().map((url) => new MqttWs(url, [`${S}/rep/${cleanU(u)}/+`], (t, p) => {
      if (!p) return;
      try { const o = JSON.parse(p); if (Date.now() - (Number(o.t) || 0) < 30 * 86400000) who.add(t.split("/").pop() || ""); } catch { /* abaikan */ }
    }, () => {}));
    window.setTimeout(() => { conns.forEach((c) => c.close()); res(who.size); }, ms);
  });
}

/* ---- papan skor Tantangan Harian (skor = balok yang berhasil dipindah) ---- */
export type DayEntry = { u: string; n: string; s: number; t: number };
export function postDay(day: string, name: string, score: number) {
  const me = myDeviceId(), topic = `${S}/day/${day}/${me}`;
  const conns = brokerList().map((url) => new MqttWs(url, [], () => {}, () => {}));
  let tries = 0;
  const iv = window.setInterval(() => {
    let sent = false;
    for (const c of conns) if (c.ready) sent = c.publish(topic, JSON.stringify({ n: cleanN(name), s: score, t: Date.now() }), true) || sent;
    if (sent || ++tries > 25) { clearInterval(iv); window.setTimeout(() => conns.forEach((c) => c.close()), 800); }
  }, 400);
}
export function fetchDay(day: string, ms = 3200): Promise<{ list: DayEntry[]; server: boolean }> {
  return new Promise((res) => {
    const got = new Map<string, DayEntry>();
    const conns = brokerList().map((url) => new MqttWs(url, [`${S}/day/${day}/+`], (t, p) => {
      if (!p) return;
      try {
        const o = JSON.parse(p), u = cleanU(t.split("/").pop()), sc = Math.floor(Number(o.s));
        if (!u || !Number.isFinite(sc) || sc < 0 || sc > 500) return;
        const old = got.get(u);
        if (!old || sc > old.s) got.set(u, { u, n: cleanN(o.n) || "?", s: sc, t: Number(o.t) || 0 });
      } catch { /* abaikan */ }
    }, () => {}));
    window.setTimeout(() => { const server = conns.some((c) => c.ready); conns.forEach((c) => c.close()); res({ list: [...got.values()].sort((a, b) => b.s - a.s || a.t - b.t).slice(0, 50), server }); }, ms);
  });
}
