import { useEffect, useRef, useState } from "react";
import Game, { type GameReq, dailySeed } from "./Game";
import { profile, save, onChange, levelInfo, tierOf, TIERS, checkDaily, claimDaily, DAILY_REWARD, ACHIEVEMENTS, todayKey } from "./game/store";
import { LEVELS, WORLDS, unlocked } from "./game/levels";
import { BLOCK_SETS, TABLES, previewBlock, previewTable } from "./game/skins";
import { social, searchPlayers, fetchRanks, fetchDay, seasonId, type Person, type Invite, type PubProfile, type RankEntry, type DayEntry } from "./game/social";
import { claimNick, newRoomCode, cleanCode, Matchmaker } from "./game/net";
import { Session, MAX_PLAYERS, type Opp, type StartMsg } from "./game/online";
import { audioSettings, sfx, unlockAudio, music, setMusicVolume } from "./game/audio";
import { listTracks, addTracks, removeTrack, TITLES, type Track, type MusicSrc } from "./game/music";
import { t, LANGS, isLang } from "./i18n";
import { Avatar, Btn, Modal, Header, Toggle, Seg, Coins, Stars, AsyncImg, TowerLogo, cn, flagOf } from "./ui";

export const VERSION = "1.0.0";
/** versi game: dari APK (versionName), atau versi rilis terbaru di GitHub untuk web */
function useGameVersion() {
  const [v, setV] = useState(() => { try { const b = (window as any).AndroidBridge; return b?.version ? String(b.version()) : ""; } catch { return ""; } });
  useEffect(() => {
    if (v) return;
    const cached = sessionStorage.getItem("mb.ver"); if (cached) { setV(cached); return; }
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : null)).then((d) => { const t = d?.tag_name ? String(d.tag_name).replace(/^v/, "") : VERSION; sessionStorage.setItem("mb.ver", t); setV(t); })
      .catch(() => setV(VERSION));
  }, [v]);
  return v || VERSION;
}
export const REPO = "mcsariyandi/Menara-Balok-3D";
const APK_URL = `https://github.com/${REPO}/releases/latest/download/MenaraBalok3D.apk`;

const WEB_CHOICE_KEY = "menarabalok.webchoice";
const isAndroidUA = () => /Android/i.test(navigator.userAgent);
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => typeof matchMedia !== "undefined" && (matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches || !!(navigator as any).standalone);
// tangkap ajakan "pasang ke layar utama" (PWA) sedini mungkin
let installEvt: any = null;
const installSubs = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; installSubs.forEach((f) => f()); });
  window.addEventListener("appinstalled", () => { installEvt = null; installSubs.forEach((f) => f()); });
}
function useInstall() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); installSubs.add(f); return () => { installSubs.delete(f); }; }, []);
  const prompt = async () => { if (!installEvt) return; try { installEvt.prompt(); await installEvt.userChoice; } catch { /* abaikan */ } installEvt = null; installSubs.forEach((f) => f()); };
  return { canInstall: !!installEvt, prompt };
}
function goFullscreen() {
  try {
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
    const el: any = document.documentElement;
    const p = (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
    if (p && p.catch) p.catch(() => {});
    const o: any = screen.orientation;
    if (o && o.lock) o.lock("portrait").catch(() => {});
  } catch { /* abaikan */ }
}

type Screen = "home" | "career" | "local" | "online" | "friends" | "shop" | "profile" | "settings" | "daily";
const isApp = () => !!(window as any).AndroidBridge;
const openUrl = (u: string) => { const b = (window as any).AndroidBridge; if (b?.openUrl && b.openUrl(u)) return; window.open(u, "_blank"); };

function useProfile() {
  const [, set] = useState(0);
  useEffect(() => onChange(() => set((n) => n + 1)), []);
  return profile;
}
function useSocial() {
  const [, set] = useState(0);
  useEffect(() => social.on(() => set((n) => n + 1)), []);
  return social;
}

function myOpp(): Opp { return { name: profile.name, u: social.me, r: profile.rating, av: profile.av.length < 24000 ? profile.av : "", set: profile.equip.blocks, lv: levelInfo().lv }; }
export function publishMe() {
  if (!profile.name) return;
  const s = profile.stats;
  social.publishProfile({
    n: profile.name, av: profile.av, bio: profile.bio, cc: profile.cc, set: profile.equip.blocks, lv: levelInfo().lv, r: profile.rating, rk: 0,
    pw: s.pvpWins, pg: s.pvpGames, aw: s.aiWins, g: s.games, pulled: s.pulled, ach: Object.keys(profile.ach).length, best: s.bestSolo, tall: s.maxHeight,
    stars: Object.values(profile.stars).reduce((a, b) => a + b, 0), since: profile.since,
  });
}

export default function App() {
  const p = useProfile();
  const [screen, setScreen] = useState<Screen>("home");
  const [game, setGame] = useState<{ req: GameReq; key: number } | null>(null);
  const [toastMsg, setToast] = useState<{ m: string; warn: boolean; k: number } | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [daily, setDaily] = useState<{ day: number; coins: number } | null>(null);
  const [webChoice, setWebChoice] = useState(() => {
    if (isApp() || isStandalone()) return false;
    if (/[?&]webchoice\b/.test(location.search)) return true;
    try { if (localStorage.getItem(WEB_CHOICE_KEY) === "web") return false; } catch { /* abaikan */ }
    return true;
  });
  const [update, setUpdate] = useState<{ ver: string; url: string } | null>(null);
  const session = useRef<Session | null>(null);
  const toastT = useRef(0);
  const back = useRef<() => boolean>(() => false);

  const toast = (m: string, warn = false) => { setToast({ m, warn, k: Date.now() }); clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setToast(null), warn ? 2600 : 2400); };

  useEffect(() => {
    audioSettings.sfx = profile.settings.sfx; audioSettings.vibrate = profile.settings.vibrate;
    setMusicVolume(profile.settings.music);
    music.src = profile.settings.musicSrc || "chill";
    // browser baru mengizinkan suara setelah sentuhan pertama
    const kick = () => {
      unlockAudio();
      if (profile.settings.music > 0 && !music.on) music.set({ on: true, src: profile.settings.musicSrc || "chill" });
      window.removeEventListener("pointerdown", kick);
    };
    window.addEventListener("pointerdown", kick);
    const vis = () => { if (document.visibilityState === "hidden") music.pause(); else music.resume(); };
    document.addEventListener("visibilitychange", vis);
    (window as any).__onAppPause = () => music.pause();
    (window as any).__onAppResume = () => music.resume();
    if (profile.name) { social.start(profile.name); social.setRating(profile.rating); publishMe(); }
    social.onInvite = (inv) => { if (!social.isBlocked(inv.u)) { setInvite(inv); sfx.turn(); } };
    social.onInviteReply = (pp, ok, busy) => { if (!ok) toast(busy ? t("isPlaying", { n: pp.n }) : t("declined", { n: pp.n })); };
    const d = checkDaily(); if (d && profile.name) setDaily(d);
    (window as any).__onBack = () => back.current();
    // cek versi APK terbaru
    const br = (window as any).AndroidBridge;
    if (br?.version) {
      const cur = String(br.version() || VERSION);
      fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } })
        .then((r) => (r.ok ? r.json() : null)).then((d) => {
          if (!d?.tag_name) return;
          const ver = String(d.tag_name).replace(/^v/, "");
          const num = (v: string) => v.split(/[.-]/).map((x) => parseInt(x) || 0);
          const a = num(ver), b = num(cur);
          for (let i = 0; i < 4; i++) { if ((a[i] || 0) > (b[i] || 0)) { const apk = (d.assets || []).find((x: any) => /\.apk$/i.test(x.name)); setUpdate({ ver, url: apk?.browser_download_url || d.html_url }); break; } if ((a[i] || 0) < (b[i] || 0)) break; }
        }).catch(() => {});
    }
  }, []);

  back.current = () => {
    if (webChoice) return false;
    if ((window as any).__gameBack) return (window as any).__gameBack();
    if (screen !== "home") { setScreen("home"); return true; }
    return false;
  };

  const play = (req: GameReq) => { unlockAudio(); setGame({ req, key: Date.now() }); };
  const endGame = () => { setGame(null); session.current = null; publishMe(); };

  /** mulai sesi online (dipakai main cepat, room, undangan teman) */
  const openSession = (code: string, role: "host" | "guest", ranked: boolean, size = 2) => {
    session.current?.close();
    const s = new Session(code, role, myOpp(), ranked, profile.equip.table, ranked ? size : MAX_PLAYERS);
    session.current = s;
    (window as any).__session = s;
    (window as any).__openSession = openSession;
    s.onStart = (st: StartMsg) => play({ kind: "online", start: st, me: st.me });
    return s;
  };
  (window as any).__openSession = openSession;
  const acceptInvite = (inv: Invite) => {
    social.replyInvite(inv, true);
    setInvite(null);
    openSession(inv.code, "guest", false);
    setScreen("online");
    toast(t("joiningRoom", { c: inv.code }));
  };

  if (webChoice) return <WebChoice onWeb={(remember) => { if (remember) { try { localStorage.setItem(WEB_CHOICE_KEY, "web"); } catch { /* abaikan */ } } unlockAudio(); goFullscreen(); setWebChoice(false); }} />;

  if (!p.name) return <Setup onDone={() => { social.start(profile.name); publishMe(); const d = checkDaily(); if (d) setDaily(d); }} />;

  if (game) {
    return (
      <>
        <Game key={game.key} req={game.req} session={session.current} toast={toast} onExit={endGame}
          onLobby={() => { session.current?.backToLobby(); setGame(null); setScreen("online"); publishMe(); }}
          onNext={(r) => { if (r.kind === "daily") r = { kind: "daily" }; setGame({ req: r, key: Date.now() }); }} />
        {toastMsg && <Toast key={toastMsg.k} m={toastMsg.m} warn={toastMsg.warn} />}
        {invite && <InvitePop inv={invite} onNo={() => { social.replyInvite(invite, false, true); setInvite(null); }} onYes={() => toast(t("finishGameFirst"))} />}
      </>
    );
  }

  const nav: [Screen, string, string][] = [["home", "🏠", t("home")], ["friends", "👥", t("friends")], ["shop", "🛒", t("shop")], ["profile", "👤", t("profile")]];
  const main = screen === "home" || screen === "friends" || screen === "shop" || screen === "profile";

  return (
    <div className="screen">
      <div className="flex-1 min-h-0 flex flex-col">
        {screen === "home" && <Home go={setScreen} play={play} update={update} />}
        {screen === "career" && <Career back={() => setScreen("home")} play={play} />}
        {screen === "local" && <LocalSetup back={() => setScreen("home")} play={play} />}
        {screen === "daily" && <Daily back={() => setScreen("home")} play={play} />}
        {screen === "online" && <Online back={() => { session.current?.close(); session.current = null; setScreen("home"); }} session={session} openSession={openSession} toast={toast} />}
        {screen === "friends" && <Friends toast={toast} invite={(f) => { const code = newRoomCode(); openSession(code, "host", false); social.invite(f, code, "duel"); setScreen("online"); toast(t("inviteSentTo", { n: f.n })); }} />}
        {screen === "shop" && <Shop toast={toast} />}
        {screen === "profile" && <ProfileScreen toast={toast} go={setScreen} />}
        {screen === "settings" && <Settings back={() => setScreen("profile")} toast={toast} />}
      </div>
      {main && (
        <div className="glass border-x-0 border-b-0 flex px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),8px)]">
          {nav.map(([s, i, l]) => (
            <button key={s} onClick={() => { sfx.click(); setScreen(s); }} className={cn("flex-1 flex flex-col items-center gap-0.5 py-1 rounded-xl", screen === s ? "text-honey-hi" : "text-mute")}>
              <span className="text-xl leading-none">{i}</span><span className="text-[11px] font-semibold">{l}</span>
            </button>
          ))}
        </div>
      )}
      {toastMsg && <Toast key={toastMsg.k} m={toastMsg.m} warn={toastMsg.warn} />}
      {invite && <InvitePop inv={invite} onNo={() => { social.replyInvite(invite, false); setInvite(null); }} onYes={() => acceptInvite(invite)} />}
      {daily && (
        <Modal title={t("dailyReward")} onClose={() => setDaily(null)}>
          <div className="grid grid-cols-7 gap-1 mb-4">
            {DAILY_REWARD.map((c, i) => (
              <div key={i} className={cn("rounded-xl py-2 text-center text-[10px]", i + 1 === daily.day ? "btn-honey" : i + 1 < daily.day ? "bg-[#3a2c22] text-mute" : "bg-[#241a13] text-mute")}>
                <div>{t("dayN", { n: i + 1 })}</div><div className="font-bold text-xs">{c}</div>
              </div>
            ))}
          </div>
          <Btn kind="honey" className="w-full" onClick={() => { const d = claimDaily(); if (d) { sfx.coin(); toast(t("plusCoins", { n: d.coins })); } setDaily(null); }}>{t("claimCoins", { n: daily.coins })}</Btn>
        </Modal>
      )}
    </div>
  );
}

/* ================= Pilihan: pasang aplikasi atau main lewat web (seperti Biliar 3D) ================= */
function WebChoice({ onWeb }: { onWeb: (remember: boolean) => void }) {
  const { canInstall, prompt } = useInstall();
  const [remember, setRemember] = useState(false);
  const [apkStarted, setApkStarted] = useState(false);
  const android = isAndroidUA();
  return (
    <div className="screen items-center justify-center p-4">
      <div className="panel pop w-full max-w-[560px] rounded-3xl p-5 flex flex-col gap-3 max-h-[96dvh] overflow-y-auto scroll">
        <div className="flex flex-col items-center gap-2">
          <TowerLogo size={64} />
          <div className="title-wood text-[26px]">{t("wcTitle")}</div>
        </div>
        <div className="grid gap-3 min-[520px]:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border border-honey/40 bg-honey/[.07] p-3">
            <div className="font-display text-[17px] text-cream">📱 {t("wcApp")}</div>
            <p className="flex-1 text-xs leading-snug text-cream/75">{android ? t("wcAppDesc") : t("wcAppOnly")}</p>
            <Btn kind="honey" onClick={() => { window.location.href = APK_URL; setApkStarted(true); }}>⬇️ {t("wcApk")}</Btn>
            {apkStarted && <p className="text-[11px] leading-snug text-ok">{t("wcApkHint")}</p>}
          </div>
          <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-black/25 p-3">
            <div className="font-display text-[17px] text-cream">🌐 {t("wcWeb")}</div>
            <p className="flex-1 text-xs leading-snug text-cream/75">{t("wcWebDesc")}</p>
            <Btn onClick={() => onWeb(remember)}>▶ {t("wcPlay")}</Btn>
            {canInstall && <Btn kind="ghost" small onClick={prompt}>📲 {t("wcInstall")}</Btn>}
            {!canInstall && isIOS() && <p className="text-[11px] leading-snug text-ok">📲 {t("wcIos")}</p>}
          </div>
        </div>
        <label className="flex items-center justify-center gap-2 text-xs text-cream/70 cursor-pointer">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-[#f0b45a]" />
          {t("wcRemember")}
        </label>
      </div>
    </div>
  );
}

function Toast({ m, warn }: { m: string; warn?: boolean }) {
  if (warn) return (
    <div className="fixed left-1/2 -translate-x-1/2 top-[28%] z-[60] pointer-events-none max-w-[88vw] shake">
      <div className="rounded-2xl px-5 py-3 flex items-center gap-2.5 text-white font-semibold text-[15px] text-center border border-[#ffb38a]/60 shadow-[0_10px_30px_rgba(200,60,20,0.55)] bg-gradient-to-b from-[#ff7a3d] to-[#d4381e]">
        <span className="text-xl">⚠️</span><span className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]">{m}</span>
      </div>
    </div>
  );
  return <div className="fixed left-1/2 -translate-x-1/2 top-[max(env(safe-area-inset-top),14px)] mt-14 z-[60] glass rounded-full px-4 py-2 text-sm text-cream fade pointer-events-none max-w-[90vw] text-center">{m}</div>;
}
function InvitePop({ inv, onYes, onNo }: { inv: Invite; onYes: () => void; onNo: () => void }) {
  return (
    <div className="fixed left-3 right-3 top-[max(env(safe-area-inset-top),12px)] z-[70] panel rounded-2xl p-3 flex items-center gap-3 pop">
      <span className="text-2xl">✉️</span>
      <div className="flex-1 min-w-0"><div className="font-semibold truncate">{t("invTitle", { n: inv.n })}</div><div className="text-xs text-mute">{t("roomCode", { c: inv.code })}</div></div>
      <Btn small onClick={onNo}>{t("decline")}</Btn><Btn small kind="honey" onClick={onYes}>{t("play")}</Btn>
    </div>
  );
}

/* ================= Pengaturan nickname pertama ================= */
function Setup({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    const name = n.trim().replace(/\s+/g, " ");
    if (name.length < 3) { setErr(t("min3")); return; }
    setBusy(true); setErr("");
    const r = await claimNick(name);
    setBusy(false);
    if (r === "taken") { setErr(t("nickTaken")); return; }
    profile.name = name; save();
    onDone();
  };
  return (
    <div className="screen items-center justify-center p-6">
      <div className="float mb-3"><TowerLogo size={96} /></div>
      <h1 className="title-wood text-4xl text-center">Menara Balok 3D</h1>
      <p className="text-mute text-center mt-2 mb-8 max-w-xs">{t("tagline")}</p>
      <div className="panel rounded-3xl p-5 w-full max-w-sm">
        <label className="text-sm text-mute">{t("pickNick")}</label>
        <input value={n} maxLength={14} onChange={(e) => setN(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder={t("nickPh")}
          className="mt-2 w-full rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-4 py-3 text-lg outline-none focus:border-honey" />
        {err && <div className="text-bad text-sm mt-2">{err}</div>}
        <Btn kind="honey" className="w-full mt-4" disabled={busy} onClick={go}>{busy ? t("checking") : t("start")}</Btn>
        <p className="text-[11px] text-mute mt-3">{t("nickNote")}</p>
      </div>
    </div>
  );
}

/* ================= Beranda ================= */
function Home({ go, play, update }: { go: (s: Screen) => void; play: (r: GameReq) => void; update: { ver: string; url: string } | null }) {
  const lv = levelInfo();
  const { canInstall, prompt } = useInstall();
  const stars = Object.values(profile.stars).reduce((a, b) => a + b, 0);
  const nextLevel = LEVELS.find((l) => !profile.stars[l.id]) || LEVELS[LEVELS.length - 1];
  return (
    <div className="flex-1 min-h-0 scroll px-4 pt-3 pb-4">
      <div className="flex items-center gap-3">
        <Avatar av={profile.av} size={46} ring="#f0b45a55" />
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{profile.name}</div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[11px] text-mute">Lv {lv.lv}</span>
            <div className="h-1.5 flex-1 max-w-[120px] rounded-full bg-black/40 overflow-hidden"><div className="h-full bg-honey" style={{ width: `${(lv.cur / lv.need) * 100}%` }} /></div>
          </div>
        </div>
        <div className="glass rounded-full px-3 py-1.5"><Coins n={profile.coins} /></div>
        <button className="glass rounded-full w-10 h-10" onClick={() => go("settings")}>⚙️</button>
      </div>

      {!isApp() && !isStandalone() && canInstall && (
        <div className="mt-3 panel rounded-2xl p-3 flex items-center gap-3">
          <span className="text-xl">📲</span>
          <p className="flex-1 text-xs text-cream/80 leading-snug">{t("installBanner")}</p>
          <Btn small kind="honey" onClick={prompt}>{t("install")}</Btn>
        </div>
      )}
      {update && <button onClick={() => openUrl(update.url)} className="mt-3 w-full panel rounded-2xl p-3 text-left text-sm"><b className="text-honey-hi">{t("newVer", { v: update.ver })}</b> <span className="text-mute">{t("tapUpdate")}</span></button>}

      <div className="text-center mt-6 mb-5">
        <div className="flex justify-center float"><TowerLogo size={64} /></div>
        <h1 className="title-wood text-4xl mt-2">{t("homeTitle")}</h1>
        <div className="text-mute text-xs tracking-[0.3em] uppercase mt-1">{t("homeSub")}</div>
      </div>

      <button onClick={() => { sfx.click(); go("career"); }} className="w-full panel rounded-3xl p-4 text-left flex items-center gap-4 active:scale-[0.98] transition">
        <div className="w-14 h-14 rounded-2xl btn-honey grid place-items-center text-3xl">🤖</div>
        <div className="flex-1"><div className="font-display text-xl">{t("vsAI")}</div><div className="text-xs text-mute">{t("vsAIsub", { s: stars, id: nextLevel.id, opp: nextLevel.opp })}</div></div>
        <span className="text-mute text-xl">›</span>
      </button>
      <button onClick={() => { sfx.click(); go("online"); }} className="w-full panel rounded-3xl p-4 text-left flex items-center gap-4 mt-3 active:scale-[0.98] transition">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#6f8fc2] to-[#34507e] grid place-items-center text-3xl">🌐</div>
        <div className="flex-1"><div className="font-display text-xl">{t("online")}</div><div className="text-xs text-mute">{t("onlineSub", { tier: tierOf(profile.rating).name, r: profile.rating })}</div></div>
        <span className="text-mute text-xl">›</span>
      </button>
      <div className="grid grid-cols-3 gap-3 mt-3">
        {[
          ["👨‍👩‍👧", t("local"), t("localSub"), () => go("local")],
          ["📅", t("daily"), t("dailySub"), () => go("daily")],
          ["🎯", t("practice"), t("recordN", { n: profile.stats.bestSolo }), () => play({ kind: "practice" })],
        ].map(([i, t, s, f]) => (
          <button key={t as string} onClick={() => { sfx.click(); (f as () => void)(); }} className="panel rounded-2xl p-3 text-center active:scale-[0.97] transition">
            <div className="text-3xl">{i as string}</div><div className="font-semibold text-sm mt-1">{t as string}</div><div className="text-[10px] text-mute">{s as string}</div>
          </button>
        ))}
      </div>
      <div className="panel rounded-2xl p-4 mt-3 text-xs text-mute leading-relaxed">
        <b className="text-cream">{t("howTo")}</b> {t("howToText")}
      </div>
    </div>
  );
}

/* ================= Karier ================= */
function Career({ back, play }: { back: () => void; play: (r: GameReq) => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const L = pick ? LEVELS.find((l) => l.id === pick)! : null;
  const total = Object.values(profile.stars).reduce((a, b) => a + b, 0);
  return (
    <>
      <Header title={t("career")} onBack={back} right={<span className="text-sm text-mute">{total}/90 ⭐</span>} />
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        {WORLDS.map((w, wi) => {
          const lvls = LEVELS.filter((l) => l.world === wi);
          const open = unlocked(lvls[0].id, profile.stars);
          return (
            <div key={wi} className={cn("panel rounded-3xl p-4 mt-3", !open && "opacity-50")}>
              <div className="flex items-center gap-2 mb-3">
                <div className="w-2 h-8 rounded-full" style={{ background: w.color }} />
                <div className="flex-1"><div className="font-display text-lg">{wi + 1}. {w.name}</div><div className="text-[11px] text-mute">{w.desc}</div></div>
                {!open && <span>🔒</span>}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {lvls.map((l) => {
                  const u = unlocked(l.id, profile.stars), st = profile.stars[l.id] || 0;
                  return (
                    <button key={l.id} disabled={!u} onClick={() => { sfx.click(); setPick(l.id); }} className={cn("rounded-2xl p-2 text-center transition active:scale-95", u ? "btn-wood" : "bg-black/20")}>
                      <div className="text-2xl">{u ? l.avatar : "🔒"}</div>
                      <div className="text-[11px] font-semibold truncate">{l.id} {l.opp}</div>
                      <Stars n={st} size={11} />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      {L && (
        <Modal onClose={() => setPick(null)}>
          <div className="text-center">
            <div className="text-5xl">{L.avatar}</div>
            <div className="font-display text-2xl mt-1">{L.opp}</div>
            <div className="text-xs text-mute">{t("levelX", { id: L.id, w: WORLDS[L.world].name })}</div>
            <div className="flex justify-center gap-1 mt-3">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={cn("w-6 h-1.5 rounded-full", i < Math.ceil(L.skill * 5) ? "bg-honey" : "bg-white/10")} />)}</div>
            <div className="text-[11px] text-mute mt-1">{t("oppSkill")}</div>
            <div className="mt-3 text-sm text-cream">{L.note}</div>
            <div className="mt-3 text-[11px] text-mute">{t("starsRule", { g: L.goal })}</div>
            <div className="mt-2"><Stars n={profile.stars[L.id] || 0} size={24} /></div>
            <div className="mt-2 text-sm">{t("reward")} <Coins n={L.coins} />{!profile.stars[L.id] && <span className="text-ok"> {t("firstWin")}</span>}</div>
            <Btn kind="honey" className="w-full mt-4" onClick={() => { setPick(null); play({ kind: "career", level: L.id }); }}>{t("play")}</Btn>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ================= Main bareng 1 HP ================= */
function LocalSetup({ back, play }: { back: () => void; play: (r: GameReq) => void }) {
  const [names, setNames] = useState<string[]>([profile.name, t("playerN", { n: 2 })]);
  return (
    <>
      <Header title={t("local")} onBack={back} />
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        <p className="text-sm text-mute mb-3">{t("localDesc")}</p>
        {names.map((n, i) => (
          <div key={i} className="panel rounded-2xl p-2 pl-3 mt-2 flex items-center gap-2">
            <span className="text-xl">{["🪵", "🦊", "🐼", "🐯"][i]}</span>
            <input value={n} maxLength={12} onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value : x)))} className="flex-1 bg-transparent outline-none py-2" />
            {i > 1 && <button className="text-mute px-3" onClick={() => setNames(names.filter((_, j) => j !== i))}>✕</button>}
          </div>
        ))}
        {names.length < 4 && <Btn className="w-full mt-3" onClick={() => setNames([...names, t("playerN", { n: names.length + 1 })])}>{t("addPlayer")}</Btn>}
        <Btn kind="honey" className="w-full mt-4" onClick={() => play({ kind: "local", names: names.map((n, i) => n.trim() || t("playerN", { n: i + 1 })) })}>{t("start")}</Btn>
      </div>
    </>
  );
}

/* ================= Tantangan harian ================= */
function Daily({ back, play }: { back: () => void; play: (r: GameReq) => void }) {
  const day = todayKey();
  const [list, setList] = useState<DayEntry[] | null>(null);
  const [server, setServer] = useState(true);
  useEffect(() => { fetchDay(day).then((r) => { setList(r.list); setServer(r.server); }); }, [day]);
  const mine = profile.daily.best[day] || 0;
  return (
    <>
      <Header title={t("dailyTitle")} onBack={back} />
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        <div className="panel rounded-3xl p-4 text-center">
          <div className="text-xs text-mute">{day} · {t("dailyTower", { n: dailySeed(day) % 10000 })}</div>
          <p className="text-sm mt-2">{t("dailyDesc")}</p>
          <div className="mt-3 text-mute text-sm">{t("dailyBest")} <b className="text-honey-hi">{mine}</b></div>
          <Btn kind="honey" className="w-full mt-3" onClick={() => play({ kind: "daily" })}>{t("play")}</Btn>
        </div>
        <h3 className="font-display text-lg mt-5 mb-2">{t("dailyBoard")}</h3>
        {!list ? <div className="text-mute text-sm">{t("loading")}</div> : !server ? <div className="text-mute text-sm">{t("noServer")}</div> : list.length === 0 ? <div className="text-mute text-sm">{t("noScores")}</div> :
          list.map((e, i) => (
            <div key={e.u} className={cn("flex items-center gap-3 py-2 px-3 rounded-xl", e.u === social.me && "bg-honey/10")}>
              <span className="w-6 text-center text-mute">{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span>
              <span className="flex-1 truncate">{e.n}</span><b>{e.s}</b>
            </div>
          ))}
      </div>
    </>
  );
}

/* ================= Online ================= */
function Online({ back, session, openSession, toast }: { back: () => void; session: React.MutableRefObject<Session | null>; openSession: (c: string, r: "host" | "guest", ranked: boolean, size?: number) => Session; toast: (m: string) => void }) {
  useSocial();
  const [, force] = useState(0);
  const [tab, setTab] = useState<"play" | "rank">("play");
  const [seeking, setSeeking] = useState<{ n: number; server: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [qsize, setQsize] = useState<"2" | "3" | "4">(() => (localStorage.getItem("menarabalok.qsize") as any) || "2");
  const mm = useRef<Matchmaker | null>(null);
  const [ranks, setRanks] = useState<RankEntry[] | null>(null);
  const s = session.current;

  useEffect(() => {
    const iv = window.setInterval(() => force((n) => n + 1), 700);
    return () => { clearInterval(iv); mm.current?.close(); };
  }, []);
  useEffect(() => { if (tab === "rank" && !ranks) fetchRanks(seasonId()).then((r) => setRanks(r.list)); }, [tab, ranks]);

  const quick = () => {
    if (mm.current) { mm.current.close(); mm.current = null; setSeeking(null); return; }
    setSeeking({ n: 0, server: false });
    const size = +qsize;
    try { localStorage.setItem("menarabalok.qsize", qsize); } catch { /* abaikan */ }
    mm.current = new Matchmaker("q", profile.name, profile.rating, {
      onMatch: (m) => { mm.current = null; setSeeking(null); (window as any).__mmLast = m; openSession(m.code, m.role, true, m.size); toast(size > 2 ? t("foundN", { n: size }) : t("foundOpp", { n: m.oppName })); },
      onCount: (n, server) => setSeeking({ n, server }),
    }, size);
    (window as any).__mm = mm.current;
  };
  const host = () => { const c = newRoomCode(); openSession(c, "host", false); force((n) => n + 1); };
  const join = () => { const c = cleanCode(code); if (c.length !== 4) { toast(t("code4")); return; } openSession(c, "guest", false); force((n) => n + 1); };
  const copy = (c: string) => { try { const b = (window as any).AndroidBridge; if (b?.copy && b.copy(c)) { toast(t("copied")); return; } navigator.clipboard?.writeText(c).then(() => toast(t("copied"))); } catch { /* abaikan */ } };
  const share = (c: string) => { const b = (window as any).AndroidBridge; const msg = t("shareMsg", { c }); if (b?.share) b.share(msg); else if ((navigator as any).share) (navigator as any).share({ text: msg }).catch(() => {}); else copy(c); };

  const tier = tierOf(profile.rating);
  return (
    <>
      <Header title={t("online")} onBack={back} right={<span className={cn("text-xs", social.server ? "text-ok" : "text-bad")}>● {social.server ? t("connected") : t("offline")}</span>} />
      <div className="px-4"><Seg value={tab} set={setTab} opts={[["play", t("tabPlay")], ["rank", t("tabRank")]]} /></div>
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        {tab === "play" && (s ? (
          <Lobby s={s} copy={copy} share={share} toast={toast} leave={() => { s.close(); session.current = null; force((n) => n + 1); }} />        ) : (
          <>
            <div className="panel rounded-3xl p-4 mt-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl grid place-items-center text-2xl" style={{ background: tier.color + "33", color: tier.color }}>🏅</div>
                <div className="flex-1"><div className="font-semibold" style={{ color: tier.color }}>{tier.name}</div><div className="text-xs text-mute">{t("ratingWL", { r: profile.rating, w: profile.ranked.w, l: profile.ranked.l })}</div></div>
              </div>
              <div className="flex items-center gap-2 mt-4">
                <span className="text-xs text-mute shrink-0">{t("playersCount")}</span>
                <div className="flex-1"><Seg value={qsize} set={(v) => { if (!seeking) setQsize(v); }} opts={[["2", "2"], ["3", "3"], ["4", "4"]]} /></div>
              </div>
              <Btn kind="honey" className="w-full mt-3" onClick={quick}>{seeking ? t("searchingN", { n: qsize, c: seeking.n }) : t("quickN", { n: qsize })}</Btn>
              {seeking && !seeking.server && <div className="text-xs text-bad mt-2">{t("connectingServer")}</div>}
            </div>
            <div className="panel rounded-3xl p-4 mt-3">
              <div className="font-display text-lg">{t("withFriends")}</div>
              <Btn className="w-full mt-3" onClick={host}>{t("createRoom")}</Btn>
              <div className="flex gap-2 mt-3">
                <input value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder={t("codePh")} maxLength={4}
                  className="flex-1 min-w-0 rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-4 py-3 font-mono text-xl tracking-[0.3em] uppercase outline-none focus:border-honey" />
                <Btn kind="honey" onClick={join}>{t("join")}</Btn>
              </div>
              <div className="text-[11px] text-mute mt-3">{t("roomNote")}</div>
            </div>
          </>
        ))}
        {tab === "rank" && (
          <div className="mt-4">
            <div className="text-xs text-mute mb-2">{t("season", { s: seasonId() })}</div>
            <div className="flex gap-1 mb-3 flex-wrap">{TIERS.map((t) => <span key={t.name} className="text-[10px] px-2 py-1 rounded-full" style={{ background: t.color + "22", color: t.color }}>{t.name} {t.min}+</span>)}</div>
            {!ranks ? <div className="text-mute text-sm">{t("loading")}</div> : ranks.length === 0 ? <div className="text-mute text-sm">{t("noRank")}</div> :
              ranks.map((e, i) => (
                <div key={e.u} className={cn("flex items-center gap-3 py-2 px-3 rounded-xl", e.u === social.me && "bg-honey/10")}>
                  <span className="w-6 text-center text-mute">{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span>
                  <span className="flex-1 truncate">{e.n}</span>
                  <span className="text-xs" style={{ color: tierOf(e.r).color }}>{tierOf(e.r).name}</span><b className="w-12 text-right">{e.r}</b>
                </div>
              ))}
          </div>
        )}
      </div>
    </>
  );
}

/* ================= Lobi room (2–4 pemain) ================= */
function Lobby({ s, copy, share, toast, leave }: { s: Session; copy: (t: string) => void; share: (t: string) => void; toast: (m: string) => void; leave: () => void }) {
  useSocial();
  const [, force] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  useEffect(() => { s.onChange = () => force((n) => n + 1); return () => { if (s.onChange) s.onChange = null; }; }, [s]);
  if (s.full) return (
    <div className="panel rounded-3xl p-5 mt-4 text-center">
      <div className="text-bad">{t("roomFull", { c: s.code })}</div>
      <Btn className="mt-4" onClick={leave}>{t("back")}</Btn>
    </div>
  );
  if (s.hostGone) return (
    <div className="panel rounded-3xl p-5 mt-4 text-center">
      <div className="text-bad">{t("hostClosed")}</div>
      <Btn className="mt-4" onClick={leave}>{t("back")}</Btn>
    </div>
  );
  const slots = Array.from({ length: s.max }, (_, i) => s.members[i]);
  const guests = s.members.slice(1);
  const waitingFor = guests.filter((m) => !m.ready).map((m) => m.name);
  const friendsOnline = social.friends.filter((f) => { const p = social.online(f.u); return p && p.s !== "play" && !s.members.some((m) => m.u === f.u); });
  const connecting = !s.server || (!s.isHost && !s.members.length);
  return (
    <div className="mt-4">
      <div className="panel rounded-3xl p-4">
        <div className="flex items-center justify-between">
          <div className="text-sm text-mute">{s.ranked ? t("quickMatch") : t("roomLbl")}</div>
          <div className="text-xs text-mute">{t("nOfMax", { n: s.members.length, m: s.max })}</div>
        </div>
        {!s.ranked && (
          <div className="flex items-center gap-3 mt-1">
            <button onClick={() => copy(s.code)} className="font-mono text-4xl tracking-[0.28em] text-honey-hi">{s.code}</button>
            <div className="flex-1" />
            <Btn small onClick={() => copy(s.code)}>{t("copy")}</Btn>
            <Btn small onClick={() => share(s.code)}>{t("share")}</Btn>
          </div>
        )}
        <div className="mt-3 flex flex-col gap-2">
          {slots.map((m, i) => m ? (
            <div key={m.cid} className={cn("flex items-center gap-3 rounded-2xl bg-black/20 px-3 py-2", !m.on && "opacity-50")}>
              <Avatar av={m.av} size={38} />
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{m.name}{m.cid === s.myCid || (s.isHost && i === 0) ? t("youTag") : ""}</div>
                <div className="text-[11px] text-mute">Lv {m.lv}{!m.on ? t("lostTag") : ""}</div>
              </div>
              {i === 0 ? <span className="text-xs text-honey-hi">{t("host")}</span>
                : m.ready ? <span className="text-xs text-ok font-semibold">{t("ready")}</span>
                : <span className="text-xs text-mute">{t("notReady")}</span>}
            </div>
          ) : (
            <div key={"e" + i} className="flex items-center gap-3 rounded-2xl border border-dashed border-white/10 px-3 py-2 text-mute">
              <div className="w-[38px] h-[38px] rounded-full border border-dashed border-white/15 grid place-items-center text-sm">+</div>
              <div className="text-sm">{connecting && i === 1 ? t("connecting") : t("waitingPlayer")}</div>
            </div>
          ))}
        </div>
        {s.isHost ? (
          <>
            <Btn kind="honey" className="w-full mt-4" disabled={!s.canStart} onClick={() => { if (!s.begin()) toast(t("allReady")); }}>
              {s.members.length < 2 ? t("waitOthers") : waitingFor.length ? t("waitReady", { n: waitingFor.join(", ") }) : t("startN", { n: s.members.length })}
            </Btn>
            {!s.ranked && <Btn className="w-full mt-2" disabled={s.members.length >= s.max} onClick={() => setInviteOpen(true)}>{t("inviteFriends")}</Btn>}
          </>
        ) : (
          !s.ranked && <Btn kind={s.ready ? "wood" : "honey"} className="w-full mt-4" disabled={connecting} onClick={() => s.setReady(!s.ready)}>{connecting ? t("connectingRoom") : s.ready ? t("readyWaiting") : t("readyBtn")}</Btn>
        )}
        <Btn kind="ghost" className="w-full mt-1" onClick={leave}>{t("leaveRoom")}</Btn>
      </div>
      {inviteOpen && (
        <Modal title={t("inviteTitle")} onClose={() => setInviteOpen(false)}>
          {friendsOnline.length === 0 ? <div className="text-sm text-mute">{t("noFriendsOnline", { c: s.code })}</div> :
            friendsOnline.map((f) => (
              <div key={f.u} className="flex items-center gap-2 py-2">
                <span className="w-2.5 h-2.5 rounded-full bg-ok" />
                <span className="flex-1 truncate">{f.n}</span>
                <Btn small kind="honey" onClick={() => { social.invite(f, s.code, "room"); toast(t("inviteSentTo", { n: f.n })); }}>{t("invite")}</Btn>
              </div>
            ))}
        </Modal>
      )}
    </div>
  );
}

/* ================= Teman ================= */
function Friends({ toast, invite }: { toast: (m: string) => void; invite: (p: Person) => void }) {
  useSocial();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<Person | null>(null);
  const search = async () => { if (q.trim().length < 2) return; setBusy(true); setRes(await searchPlayers(q.trim())); setBusy(false); };
  const st = (u: string) => { const p = social.online(u); return p; };
  return (
    <>
      <Header title={t("friends")} right={<span className={cn("text-xs", social.server ? "text-ok" : "text-bad")}>● {social.server ? t("onlineCap") : t("offlineCap")}</span>} />
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder={t("searchPh")} className="flex-1 min-w-0 rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-4 py-3 outline-none focus:border-honey" />
          <Btn onClick={search} disabled={busy}>{busy ? "…" : t("search")}</Btn>
        </div>
        {res && (
          <div className="panel rounded-2xl p-2 mt-3">
            {res.length === 0 ? <div className="text-sm text-mute p-2">{t("notFound")}</div> : res.filter((r) => r.u !== social.me).map((r) => (
              <div key={r.u} className="flex items-center gap-2 p-2">
                <span className="flex-1 truncate">{r.n}</span>
                {social.isFriend(r.u) ? <span className="text-xs text-mute">{t("friendTag")}</span> : social.outReq.some((o) => o.u === r.u) ? <span className="text-xs text-mute">{t("sent")}</span> :
                  <Btn small onClick={() => { social.request(r); toast(t("reqSent")); }}>{t("add")}</Btn>}
              </div>
            ))}
          </div>
        )}
        {social.inReq.length > 0 && (
          <>
            <h3 className="font-display text-lg mt-5 mb-2">{t("incoming")}</h3>
            {social.inReq.map((r) => (
              <div key={r.u} className="panel rounded-2xl p-3 mt-2 flex items-center gap-2">
                <span className="flex-1 truncate">{r.n}</span>
                <Btn small onClick={() => social.decline(r)}>{t("decline")}</Btn>
                <Btn small kind="honey" onClick={() => { social.accept(r); toast(t("nowFriend", { n: r.n })); }}>{t("accept")}</Btn>
              </div>
            ))}
          </>
        )}
        <h3 className="font-display text-lg mt-5 mb-2">{t("friendsN", { n: social.friends.length })}</h3>
        {social.friends.length === 0 && <div className="text-sm text-mute">{t("noFriends")}</div>}
        {[...social.friends].sort((a, b) => (st(b.u) ? 1 : 0) - (st(a.u) ? 1 : 0)).map((f) => {
          const pr = st(f.u), prof = social.profiles.get(f.u);
          return (
            <div key={f.u} className="panel rounded-2xl p-3 mt-2 flex items-center gap-3">
              <button onClick={() => setView(f)} className="relative"><Avatar av={prof?.av || ""} size={40} /><span className={cn("absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#241a13]", pr?.s === "play" ? "bg-honey" : pr ? "bg-ok" : "bg-[#6b5b4e]")} /></button>
              <button onClick={() => setView(f)} className="flex-1 min-w-0 text-left">
                <div className="truncate font-semibold">{f.n}</div>
                <div className="text-[11px] text-mute">{pr?.s === "play" ? t("playing") : pr ? t("onlineCap") : t("offlineCap")}</div>
              </button>
              <Btn small kind={pr && pr.s !== "play" ? "honey" : "wood"} disabled={!pr || pr.s === "play"} onClick={() => invite(f)}>{t("invite")}</Btn>
            </div>
          );
        })}
      </div>
      {view && <PlayerCard p={view} onClose={() => setView(null)} toast={toast} invite={invite} />}
    </>
  );
}

function PlayerCard({ p, onClose, toast, invite }: { p: Person; onClose: () => void; toast: (m: string) => void; invite: (p: Person) => void }) {
  const [prof, setProf] = useState<PubProfile | null | undefined>(undefined);
  useEffect(() => { social.getProfile(p.u).then(setProf); }, [p.u]);
  const pr = social.online(p.u);
  return (
    <Modal onClose={onClose}>
      {prof === undefined ? <div className="text-mute text-center py-6">{t("loadingProfile")}</div> : (
        <div className="text-center">
          <div className="flex justify-center"><Avatar av={prof?.av || ""} size={76} ring={tierOf(prof?.r || 1000).color} /></div>
          <div className="font-display text-2xl mt-2">{prof?.n || p.n} {flagOf(prof?.cc || "")}</div>
          {prof ? (
            <>
              <div className="text-xs text-mute">Lv {prof.lv} · <span style={{ color: tierOf(prof.r).color }}>{tierOf(prof.r).name} {prof.r}</span></div>
              {prof.bio && <p className="text-sm mt-2 italic text-cream/80">"{prof.bio}"</p>}
              <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                {[[t("st_pw"), prof.pw], [t("st_g"), prof.g], [t("st_pulled"), prof.pulled], [t("st_stars"), prof.stars], [t("st_best"), prof.best], [t("st_tall"), prof.tall]].map(([l, v]) => (
                  <div key={l as string} className="bg-black/20 rounded-xl py-2"><div className="font-bold">{v as number}</div><div className="text-[10px] text-mute">{l as string}</div></div>
                ))}
              </div>
            </>
          ) : <div className="text-xs text-mute mt-1">{t("noProfile")}</div>}
          <div className="flex gap-2 mt-4">
            {social.isFriend(p.u) ? (
              <>
                <Btn className="flex-1" kind="honey" disabled={!pr || pr.s === "play"} onClick={() => { onClose(); invite(p); }}>{t("invitePlay")}</Btn>
                <Btn small kind="danger" onClick={() => { social.removeFriend(p.u); toast(t("removed")); onClose(); }}>{t("remove")}</Btn>
              </>
            ) : <Btn className="flex-1" onClick={() => { social.request(p); toast(t("reqSent2")); }}>{t("addFriend")}</Btn>}
            <Btn small kind="ghost" onClick={() => { social.block(p); toast(t("blocked")); onClose(); }}>{t("block")}</Btn>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ================= Toko ================= */
function Shop({ toast }: { toast: (m: string) => void }) {
  useProfile();
  const [tab, setTab] = useState<"blocks" | "tables">("blocks");
  const rarity = { Biasa: "#b8a796", Langka: "#7fd6d0", Epik: "#c39bff", Legendaris: "#f2c94c" } as const;
  const buy = (kind: "blocks" | "tables", id: string, price: number, name: string) => {
    const owned = profile.owned[kind].includes(id);
    if (owned) { if (kind === "blocks") profile.equip.blocks = id; else profile.equip.table = id; save(); publishMe(); sfx.select(); toast(t("equipped", { n: name })); return; }
    if (profile.coins < price) { sfx.error(); toast(t("noCoins")); return; }
    profile.coins -= price; profile.owned[kind].push(id);
    if (kind === "blocks") profile.equip.blocks = id; else profile.equip.table = id;
    save(); publishMe(); sfx.coin(); toast(t("bought", { n: name }));
  };
  const items = tab === "blocks" ? BLOCK_SETS : TABLES;
  return (
    <>
      <Header title={t("shop")} right={<div className="glass rounded-full px-3 py-1.5"><Coins n={profile.coins} /></div>} />
      <div className="px-4"><Seg value={tab} set={setTab} opts={[["blocks", t("sets")], ["tables", t("tables")]]} /></div>
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        <p className="text-[11px] text-mute mt-3">{t("shopNote")}</p>
        <div className="grid grid-cols-2 gap-3 mt-3">
          {items.map((it) => {
            const owned = profile.owned[tab].includes(it.id);
            const eq = tab === "blocks" ? profile.equip.blocks === it.id : profile.equip.table === it.id;
            return (
              <div key={it.id} className={cn("panel rounded-2xl p-2 flex flex-col", eq && "border-honey/60")}>
                <AsyncImg make={() => (tab === "blocks" ? previewBlock(it as any) : previewTable(it as any))} className="w-full aspect-[5/2] rounded-xl object-cover" />
                <div className="px-1 pt-2 flex-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: rarity[it.rarity] }}>{t("rar_" + it.rarity)}</div>
                  <div className="font-semibold text-sm">{it.name}</div>
                  <div className="text-[11px] text-mute leading-snug">{it.desc}</div>
                </div>
                <Btn small kind={eq ? "wood" : owned ? "wood" : "honey"} disabled={eq} className="mt-2" onClick={() => buy(tab, it.id, it.price, it.name)}>
                  {eq ? t("inUse") : owned ? t("use") : <Coins n={it.price} className="!text-[#2a1606]" />}
                </Btn>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-mute mt-4">{t("shopOnlineNote")}</p>
      </div>
    </>
  );
}

/* ================= Profil ================= */
const EMOJI_AV = ["🪵", "🦊", "🐼", "🐯", "🐸", "🦉", "🐙", "🦄", "🐻", "🐱", "🐶", "🐵", "🤖", "👾", "🌵", "🍩", "🎯", "⚡", "🔥", "🌙"];
function ProfileScreen({ toast, go }: { toast: (m: string) => void; go: (s: Screen) => void }) {
  useProfile();
  const [edit, setEdit] = useState(false);
  const lv = levelInfo(), s = profile.stats, tier = tierOf(profile.rating);
  const winRate = s.games ? Math.round((s.wins / Math.max(1, s.wins + s.losses)) * 100) : 0;
  return (
    <>
      <Header title={t("profile")} right={<button className="glass rounded-full w-10 h-10" onClick={() => go("settings")}>⚙️</button>} />
      <div className="flex-1 min-h-0 scroll px-4 pb-6">
        <div className="panel rounded-3xl p-5 text-center">
          <div className="flex justify-center"><Avatar av={profile.av} size={86} ring={tier.color} /></div>
          <div className="font-display text-2xl mt-2">{profile.name} {flagOf(profile.cc)}</div>
          <div className="text-xs text-mute">{t("lvl", { n: lv.lv })} · <span style={{ color: tier.color }}>{tier.name} {profile.rating}</span></div>
          <div className="h-1.5 rounded-full bg-black/40 overflow-hidden mt-2 max-w-[200px] mx-auto"><div className="h-full bg-honey" style={{ width: `${(lv.cur / lv.need) * 100}%` }} /></div>
          <div className="text-[10px] text-mute mt-1">{lv.cur}/{lv.need} XP</div>
          {profile.bio && <p className="text-sm mt-3 italic text-cream/80">"{profile.bio}"</p>}
          <Btn small className="mt-3" onClick={() => setEdit(true)}>{t("editProfile")}</Btn>
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3">
          {[[t("st_g"), s.games], [t("st_wins"), s.wins], [t("st_rate"), winRate + "%"], [t("st_online"), `${s.pvpWins}/${s.pvpGames}`], [t("st_pulled"), s.pulled], [t("st_coll"), s.collapses], [t("st_best"), s.bestSolo], [t("st_high"), t("layersN", { n: s.maxHeight })], [t("st_stars"), Object.values(profile.stars).reduce((a, b) => a + b, 0)]].map(([l, v]) => (
            <div key={l as string} className="panel rounded-2xl py-3 text-center"><div className="font-bold">{v as any}</div><div className="text-[10px] text-mute">{l as string}</div></div>
          ))}
        </div>
        <h3 className="font-display text-lg mt-5 mb-2">{t("achTitle", { a: Object.keys(profile.ach).length, b: ACHIEVEMENTS.length })}</h3>
        <div className="grid grid-cols-1 gap-2">
          {ACHIEVEMENTS.map((a) => {
            const got = !!profile.ach[a.id];
            return (
              <div key={a.id} className={cn("panel rounded-2xl p-3 flex items-center gap-3", !got && "opacity-50")}>
                <span className="text-2xl">{got ? "🏅" : "🔒"}</span>
                <div className="flex-1"><div className="font-semibold text-sm">{a.name}</div><div className="text-[11px] text-mute">{a.desc}</div></div>
                <Coins n={a.coins} className="text-xs" />
              </div>
            );
          })}
        </div>
      </div>
      {edit && <EditProfile onClose={() => setEdit(false)} toast={toast} />}
    </>
  );
}

function EditProfile({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio);
  const [cc, setCc] = useState(profile.cc);
  const [av, setAv] = useState(profile.av);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const pickPhoto = (f: File) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const x = c.getContext("2d")!, s = Math.min(img.width, img.height);
      x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
      setAv(c.toDataURL("image/jpeg", 0.72));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
  };
  const saveIt = async () => {
    const n = name.trim().replace(/\s+/g, " ");
    if (n.length < 3) { toast(t("nickMin")); return; }
    if (n !== profile.name) {
      setBusy(true);
      const r = await claimNick(n, profile.name);
      setBusy(false);
      if (r === "taken") { toast(t("nickTaken2")); return; }
      profile.name = n; social.setName(n);
    }
    profile.bio = bio.slice(0, 140); profile.cc = cc; profile.av = av;
    save(); publishMe(); toast(t("saved")); onClose();
  };
  return (
    <Modal title={t("editTitle")} onClose={onClose}>
      <div className="flex justify-center"><Avatar av={av} size={72} /></div>
      <div className="grid grid-cols-7 gap-1 mt-3">
        <button onClick={() => setAv("")} className={cn("h-10 rounded-lg grid place-items-center", av === "" ? "bg-honey/30" : "bg-black/20")}><TowerLogo size={26} /></button>
        {EMOJI_AV.map((e) => <button key={e} onClick={() => setAv("emo:" + e)} className={cn("text-xl h-10 rounded-lg", av === "emo:" + e ? "bg-honey/30" : "bg-black/20")}>{e}</button>)}
        <button onClick={() => file.current?.click()} className="text-xl h-10 rounded-lg bg-black/20">📷</button>
      </div>
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && pickPhoto(e.target.files[0])} />
      <label className="block text-xs text-mute mt-4">{t("nick")}</label>
      <input value={name} maxLength={14} onChange={(e) => setName(e.target.value)} className="w-full mt-1 rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-3 py-2.5 outline-none focus:border-honey" />
      <label className="block text-xs text-mute mt-3">{t("bio")}</label>
      <textarea value={bio} maxLength={140} rows={2} onChange={(e) => setBio(e.target.value)} className="w-full mt-1 rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-3 py-2 outline-none focus:border-honey resize-none" />
      <label className="block text-xs text-mute mt-3">{t("country")}</label>
      <select value={cc} onChange={(e) => setCc(e.target.value)} className="w-full mt-1 rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-3 py-2.5 outline-none">
        <option value="">—</option>
        {["ID", "MY", "SG", "BN", "PH", "TH", "VN", "JP", "KR", "US", "GB", "AU", "NL", "DE", "SA", "IN"].map((c) => <option key={c} value={c}>{flagOf(c)} {c}</option>)}
      </select>
      <Btn kind="honey" className="w-full mt-4" disabled={busy} onClick={saveIt}>{busy ? t("checkingNick") : t("save")}</Btn>
    </Modal>
  );
}

/* ================= Musik ================= */
function MusicPanel() {
  useProfile();
  const st = profile.settings;
  const [title, setTitle] = useState(music.on ? music.title : "");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const reload = () => listTracks().then(setTracks);
  useEffect(() => {
    reload();
    music.onChange = (x) => setTitle(x.title);
    return () => { music.onChange = null; };
  }, []);
  const vol = (v: number) => {
    profile.settings.music = v; save();
    setMusicVolume(v);
    unlockAudio();
    if (v > 0 && !music.on) music.set({ on: true, src: st.musicSrc });
    if (v === 0 && music.on) { music.set({ on: false }); setTitle(""); }
  };
  const pick = (src: MusicSrc) => {
    profile.settings.musicSrc = src; save();
    unlockAudio();
    if (st.music === 0) { profile.settings.music = 0.35; save(); setMusicVolume(0.35); }
    music.set({ on: true, src });
  };
  const add = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setBusy(true);
    await addTracks([...files]);
    await reload();
    setBusy(false);
    pick("mine");
    await music.refresh();
  };
  const del = async (id: string) => { await removeTrack(id); await reload(); await music.refresh(); };
  const on = st.music > 0;
  return (
    <div className="panel rounded-3xl p-4 mt-3">
      <div className="flex items-center justify-between">
        <div className="text-sm text-mute">{t("music")}</div>
        <div className="text-xs text-honey-hi truncate max-w-[60%]">{on ? (title ? `♪ ${title}` : st.musicSrc === "mine" && !tracks.length ? t("noSongs") : `♪ ${TITLES[st.musicSrc]}`) : t("off")}</div>
      </div>
      <input type="range" min={0} max={1} step={0.05} value={st.music} onChange={(e) => vol(+e.target.value)} className="w-full accent-[#f0b45a] mt-2" />
      <div className="mt-3">
        <Seg value={st.musicSrc} set={pick} opts={[["chill", t("m_chill")], ["lounge", t("m_lounge")], ["acoustic", t("m_acoustic")], ["mine", t("m_mine")]]} />
      </div>
      {st.musicSrc === "mine" && (
        <div className="mt-3">
          {tracks.map((t) => (
            <div key={t.id} className="flex items-center gap-2 py-1.5 border-b border-white/5 last:border-0">
              <span className="text-mute">♪</span>
              <span className="flex-1 truncate text-sm">{t.name}</span>
              <span className="text-[10px] text-mute">{(t.size / 1048576).toFixed(1)} MB</span>
              <button className="text-mute px-2" onClick={() => del(t.id)}>✕</button>
            </div>
          ))}
          <div className="flex gap-2 mt-2">
            <Btn small className="flex-1" disabled={busy} onClick={() => file.current?.click()}>{busy ? t("saving") : t("addSong")}</Btn>
            {tracks.length > 1 && on && <Btn small onClick={() => music.next()}>{t("nextSong")}</Btn>}
          </div>
          <input ref={file} type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.flac,.opus" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </div>
      )}
    </div>
  );
}

/* ================= Pengaturan ================= */
function Settings({ back, toast }: { back: () => void; toast: (m: string) => void }) {
  useProfile();
  const ver = useGameVersion();
  const s = profile.settings;
  const set = (k: Partial<typeof s>) => { Object.assign(profile.settings, k); audioSettings.sfx = profile.settings.sfx; audioSettings.vibrate = profile.settings.vibrate; save(); };
  return (
    <>
      <Header title={t("settings")} onBack={back} />
      <div className="flex-1 min-h-0 scroll px-4 pb-4 flex flex-col">
        <div className="panel rounded-3xl p-4 mb-3">
          <div className="text-sm text-mute mb-2">🌐 {t("language")}</div>
          <select value={s.lang} onChange={(e) => { const l = e.target.value; if (isLang(l)) { set({ lang: l }); sfx.click(); } }}
            className="w-full rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-3 py-2.5 outline-none focus:border-honey">
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}{l.code !== "en" ? ` · ${l.en}` : ""}</option>)}
          </select>
        </div>
        <div className="panel rounded-3xl p-4">
          <div className="text-sm text-mute mb-2">{t("quality")}</div>
          <Seg value={s.quality} set={(q) => { set({ quality: q }); toast(t("nextGame")); }} opts={[["low", t("q_low")], ["med", t("q_med")], ["high", t("q_high")]]} />
          <div className="text-[11px] text-mute mt-2">{t("qualityNote")}</div>
        </div>
        <MusicPanel />
        <div className="panel rounded-3xl p-4 mt-3">
          <div className="text-sm text-mute">{t("sfxVol")}</div>
          <input type="range" min={0} max={1} step={0.05} value={s.sfx} onChange={(e) => set({ sfx: +e.target.value })} className="w-full accent-[#f0b45a] mt-2" />
          <Toggle on={s.vibrate} set={(v) => set({ vibrate: v })} label={t("vibrate")} sub={t("vibrateSub")} />
          <Toggle on={s.camAssist} set={(v) => set({ camAssist: v })} label={t("camAssist")} sub={t("camAssistSub")} />
          <Toggle on={s.hints} set={(v) => set({ hints: v })} label={t("hints")} sub={t("hintsSub")} />
        </div>
        <div className="mt-auto pt-8 text-center text-xs text-mute/70 tracking-wide">Menara Balok 3D · v{ver}</div>
      </div>
    </>
  );
}

export { TIERS };
