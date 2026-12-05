import { useEffect, useRef, useState } from "react";
import { Match, type Hud, type MatchConfig, type Player } from "./game/match";
import { profile, save, reward, checkAch, elo, tierOf, todayKey } from "./game/store";
import { levelById, LEVELS, type Level } from "./game/levels";
import { social, postRank, seasonId, postDay } from "./game/social";
import type { Session, StartMsg } from "./game/online";
import { sfx } from "./game/audio";
import { ChatPanel, ChatPeek } from "./Chat";
import { SettingsBody } from "./SettingsPanel";
import { t } from "./i18n";
import { Avatar, Btn, Modal, Stars, Coins, TowerLogo, Seg, cn } from "./ui";

export type GameReq =
  | { kind: "career"; level: string }
  | { kind: "local"; names: string[] }
  | { kind: "practice" }
  | { kind: "daily" }
  | { kind: "online"; start: StartMsg; me: number };

export function dailySeed(day = todayKey()) { let h = 2166136261; for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

type Result = { title: string; sub: string; win: boolean | null; coins: number; xp: number; stars?: number; prevStars?: number; rating?: number; levelUp?: number | null; ach: string[]; score?: number; best?: boolean };

const EMOTES = ["👍", "😅", "😱", "🔥", "👏", "😂", "🙏", "😤"];

export default function Game({ req, session, onExit, onNext, onLobby, toast }: { req: GameReq; session: Session | null; onExit: () => void; onNext: (r: GameReq) => void; onLobby?: () => void; toast: (m: string, warn?: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const match = useRef<Match | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [paused, setPaused] = useState(false);
  const [pauseTab, setPauseTab] = useState<"menu" | "settings">("menu");
  const [chatOpen, setChatOpen] = useState(false);
  const [, force] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [emote, setEmote] = useState<{ who: number; e: string; k: number } | null>(null);
  const [emoOpen, setEmoOpen] = useState(false);
  const [lost, setLost] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const level: Level | undefined = req.kind === "career" ? levelById(req.level) : undefined;
  const me = req.kind === "online" ? req.me : 0;

  useEffect(() => {
    const c = canvas.current!;
    const set = profile.settings;
    const meP: Player = { name: profile.name || t("you"), kind: "human", av: profile.av, u: social.me, rating: profile.rating };
    let cfg: MatchConfig;
    const base = { blocks: profile.equip.blocks, table: profile.equip.table, quality: set.quality, camAssist: set.camAssist, hints: set.hints };
    if (req.kind === "career") {
      const L = levelById(req.level)!;
      cfg = { ...base, mode: "career", players: [meP, { name: L.opp, kind: "ai", av: "emo:" + L.avatar, skill: L.skill }], seed: (Math.random() * 1e9) | 0, layers: L.mods.layers || 18, timer: L.mods.timer, slippery: L.mods.slippery, rough: L.mods.rough, tilt: L.mods.tilt, tremor: L.mods.tremor, first: 0 };
    } else if (req.kind === "local") {
      const avs = ["🪵", "🦊", "🐼", "🐯"];
      cfg = { ...base, mode: "local", players: req.names.map((n, i) => ({ name: n, kind: "human", av: i === 0 ? profile.av : "emo:" + avs[i] })), seed: (Math.random() * 1e9) | 0, layers: 18, first: 0 };
    } else if (req.kind === "practice") {
      cfg = { ...base, mode: "practice", players: [meP], seed: (Math.random() * 1e9) | 0, layers: 18 };
    } else if (req.kind === "daily") {
      cfg = { ...base, mode: "daily", players: [meP], seed: dailySeed(), layers: 18 };
    } else {
      const s = req.start;
      const players = s.players.map((o, i): Player => i === req.me ? meP : { name: o.name, kind: "remote", av: o.av, u: o.u, rating: o.r });
      cfg = { ...base, blocks: s.blocks, table: s.table, mode: "online", players, seed: s.seed, layers: s.layers, timer: s.timer, first: s.first, me: req.me, send: (t, d, r) => session?.send(t, d, r) };
    }
    setPlayers(cfg.players);
    const m = new Match(c, cfg, setHud);
    match.current = m;
    m.onToast = (t, w) => toast(t, w);
    m.onEmote = (who, e) => setEmote({ who, e, k: Date.now() });
    m.onOver = (h) => setResult(finish(h, cfg));
    if (session) {
      session.handler = (t, d, from) => m.onNet(t, d, from);
    }
    social.setStatus("play", req.kind);
    m.start().then(() => setLoading(false)).catch((e) => { console.error(e); toast(t("load3dFail", { e: e?.message || e })); });
    (window as any).__gameBack = () => { setPaused((p) => !p); return true; };
    return () => { m.destroy(); match.current = null; if (session) session.handler = null; social.setStatus("on"); (window as any).__gameBack = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // jeda: hentikan fisika, waktu & AI (kecuali online)
  useEffect(() => { if (match.current) match.current.paused = paused && !result; if (!paused) setPauseTab("menu"); }, [paused, result]);
  // chat: gambar ulang saat ada pesan baru (badge belum dibaca)
  useEffect(() => (session ? session.listenChat(() => force((n) => n + 1)) : undefined), [session]);
  const openChat = (v: boolean) => { setChatOpen(v); if (v) { setEmoOpen(false); if (session) session.unread = 0; } };

  // pantau koneksi pemain lain
  useEffect(() => {
    if (!session) return;
    const iv = window.setInterval(() => setLost(session.lostNames()), 1000);
    return () => clearInterval(iv);
  }, [session]);

  function finish(h: Hud, cfg: MatchConfig): Result {
    const st = profile.stats;
    const ach: string[] = [];
    const myPulled = h.pulled[me] || 0;
    st.pulled += myPulled;
    st.maxHeight = Math.max(st.maxHeight, h.maxLayers);
    const lostMe = h.loser === me;
    if (lostMe && h.reason === "fall") st.collapses++;
    const reasonTxt = h.reason === "time" ? t("r_time") : h.reason === "resign" ? t("r_resign") : h.reason === "left" ? t("r_left") : t("r_fall");
    let r: Result;
    if (cfg.mode === "practice" || cfg.mode === "daily") {
      const score = h.moves;
      st.games++;
      const best = score > st.bestSolo; if (best) st.bestSolo = score;
      let dayBest = false;
      if (cfg.mode === "daily") {
        const k = todayKey(); dayBest = score > (profile.daily.best[k] || 0);
        if (dayBest) { profile.daily.best[k] = score; if (profile.name) postDay(k, profile.name, score); }
      }
      const lv = reward(score * 4 + 5, score * 3);
      r = { title: t("nBlocks", { n: score }), sub: cfg.mode === "daily" ? (dayBest ? t("dayRecord") : t("tryAgainScore")) : best ? t("newRecord") : t("recordColon", { n: st.bestSolo }), win: null, coins: score * 3, xp: score * 4 + 5, levelUp: lv, ach, score, best: best || dayBest };
    } else if (cfg.mode === "local") {
      st.games++;
      const lv = reward(25, 10);
      r = { title: t("knockedTower", { n: cfg.players[h.loser]?.name || "?" }), sub: t("afterTurns", { r: reasonTxt, n: h.moves }), win: null, coins: 10, xp: 25, levelUp: lv, ach };
    } else if (cfg.mode === "career") {
      const L = level!;
      const win = h.loser !== 0;
      st.games++;
      if (win) { st.wins++; st.aiWins++; } else st.losses++;
      const prev = profile.stars[L.id] || 0;
      let stars = 0;
      if (win) stars = 1 + (h.maxLayers >= L.goal ? 1 : 0) + ((h.slowTurns[0] || 0) === 0 ? 1 : 0);
      if (stars > prev) profile.stars[L.id] = stars;
      const coins = win ? L.coins + (prev === 0 ? L.coins : 0) + (stars > prev ? (stars - prev) * 20 : 0) : 8;
      const xp = win ? 60 + L.world * 15 : 15;
      const lv = reward(xp, coins);
      r = { title: win ? t("youWin") : t("youLose"), sub: win ? (h.reason === "time" ? t("outOfTime", { n: L.opp }) : t("toppled", { n: L.opp })) : reasonTxt, win, coins, xp, stars, prevStars: prev, levelUp: lv, ach };
    } else {
      const win = h.loser !== me;
      st.games++; st.pvpGames++;
      if (win) { st.wins++; st.pvpWins++; } else st.losses++;
      const others = cfg.players.filter((_, i) => i !== me);
      const opp = cfg.players[h.loser] && h.loser !== me ? cfg.players[h.loser] : others[0];
      let rating: number | undefined;
      if (req.kind === "online" && req.start.ranked) {
        // rating banyak pemain: pemenang menang atas yang merobohkan; yang merobohkan kalah dari tiap pemenang (dirata-rata)
        const n = cfg.players.length, loserP = cfg.players[h.loser];
        const d = win ? Math.round(elo(profile.rating, loserP?.rating || 1000, true) / (n - 1))
          : Math.round(others.reduce((a, o) => a + elo(profile.rating, o.rating || 1000, false), 0) / Math.max(1, n - 1));
        profile.rating = Math.max(0, profile.rating + d);
        profile.bestRating = Math.max(profile.bestRating, profile.rating);
        if (win) profile.ranked.w++; else profile.ranked.l++;
        rating = d;
        social.setRating(profile.rating);
        if (profile.name) postRank(seasonId(), { n: profile.name, r: profile.rating, w: profile.ranked.w, l: profile.ranked.l });
      }
      const coins = win ? 40 + 20 * (cfg.players.length - 1) : 15, xp = win ? 60 + 20 * (cfg.players.length - 1) : 25;
      const lv = reward(xp, coins);
      const who = opp?.name || t("opponent");
      r = { title: win ? t("youWin") : t("youLose"), sub: win ? (h.reason === "left" ? (cfg.players.length > 2 ? t("othersLeft") : t("oppLeft")) : h.reason === "resign" ? t("resigned", { n: who }) : h.reason === "time" ? t("outOfTime", { n: who }) : t("toppled", { n: who })) : reasonTxt, win, coins, xp, rating, levelUp: lv, ach };
    }
    save();
    for (const a of checkAch()) ach.push(`${a.name} (+${a.coins})`);
    if (r.win) sfx.win(); else if (r.win === false) sfx.lose(); else sfx.coin();
    return r;
  }

  const m = match.current;
  const cur = hud ? players[hud.turn] : null;
  const exit = () => { if (session) session.close(); onExit(); };
  const nextLevel = level ? LEVELS[LEVELS.findIndex((l) => l.id === level.id) + 1] : undefined;

  return (
    <div className="fixed inset-0 bg-ink">
      <canvas ref={canvas} className="game" />
      {/* vinyet lembut seperti foto */}
      <div className="fixed inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse 85% 75% at 50% 46%, transparent 58%, rgba(8,5,3,0.5) 100%)" }} />
      {loading && <div className="fixed inset-0 grid place-items-center pointer-events-none"><div className="text-mute animate-pulse">{t("building")}</div></div>}

      {/* bar atas */}
      <div className="fixed left-0 right-0 top-0 px-3 pt-[max(env(safe-area-inset-top),10px)] flex items-start gap-2 pointer-events-none">
        <button className="glass pointer-events-auto rounded-2xl w-11 h-11 grid place-items-center text-lg" onClick={() => { sfx.click(); setPaused(true); }}>⏸</button>
        <div className="flex-1 flex flex-wrap gap-1.5 justify-center">
          {players.map((p, i) => {
            const active = hud?.turn === i && hud.phase !== "over" && hud.phase !== "collapse";
            const tf = active && m?.cfg.timer ? hud!.timeLeft / m.cfg.timer : 0;
            return (
              <div key={i} className={cn("glass rounded-2xl pl-1 pr-3 py-1 flex items-center gap-2 relative transition", active && "border-honey/70 pulse-ring", players.length > 2 && "pr-2", hud?.gone.includes(i) && "opacity-40 grayscale")}>
                <div className="relative">
                  <Avatar av={p.av} size={players.length > 2 ? 28 : 34} />
                  {active && m?.cfg.timer ? (
                    <svg className="absolute -inset-1" viewBox="0 0 40 40" style={{ width: "calc(100% + 8px)", height: "calc(100% + 8px)" }}>
                      <circle cx="20" cy="20" r="18" fill="none" stroke={tf < 0.25 ? "#f08a7a" : "#f0b45a"} strokeWidth="2.5" strokeDasharray={`${tf * 113} 113`} transform="rotate(-90 20 20)" strokeLinecap="round" />
                    </svg>
                  ) : null}
                </div>
                <div className="min-w-0">
                  <div className={cn("text-sm font-semibold truncate max-w-[92px]", active ? "text-honey-hi" : "text-cream/80")}>{p.name}</div>
                  {active && m?.cfg.timer ? <div className="text-[11px] text-mute">{t("secs", { n: Math.ceil(hud!.timeLeft) })}</div> : players.length === 1 ? <div className="text-[11px] text-mute">{t("scoreN", { n: hud?.moves || 0 })}</div> : null}
                </div>
                {emote && emote.who === i && <div key={emote.k} className="emote absolute -bottom-9 left-1/2 -translate-x-1/2 text-3xl">{emote.e}</div>}
              </div>
            );
          })}
        </div>
        <div className="glass rounded-2xl px-2.5 h-11 grid place-items-center text-center leading-none">
          <div className="text-base font-bold text-cream">{hud?.layers || 18}</div>
          <div className="text-[9px] text-mute uppercase tracking-wider">{t("layers")}</div>
        </div>
      </div>

      {lost.length > 0 && hud?.phase !== "over" && <div className="fixed top-24 left-1/2 -translate-x-1/2 glass rounded-full px-4 py-2 text-sm text-bad text-center max-w-[90vw]">{t("lostConn", { n: lost.join(", ") })}</div>}

      {/* petunjuk & meter seret */}
      {hud && hud.phase !== "over" && (
        <div className="fixed left-0 right-0 bottom-[calc(env(safe-area-inset-bottom)+84px)] flex flex-col items-center gap-2 pointer-events-none px-6">
          {hud.held === "pull" && hud.myTurn && (
            <div className="glass rounded-2xl px-3 py-1.5 flex flex-col gap-1 w-60">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-mute w-12">{t("strain")}</span>
                <div className="flex-1 h-2 rounded-full bg-black/40 overflow-hidden">
                  <div className="h-full rounded-full transition-[width] duration-100" style={{ width: `${Math.min(100, hud.strain * 100)}%`, background: hud.strain > 0.7 ? "#f08a7a" : hud.strain > 0.45 ? "#f0c060" : "#8fd3a0" }} />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-mute w-12">{t("outLbl")}</span>
                <div className="flex-1 h-2 rounded-full bg-black/40 overflow-hidden">
                  <div className="h-full rounded-full transition-[width] duration-100" style={{ width: `${hud.out * 100}%`, background: hud.committed ? "#ff7a3d" : "#cdb79a" }} />
                </div>
                <span className={cn("text-[12px] w-6 text-center", hud.committed ? "" : "opacity-40 grayscale")}>{hud.committed ? "🔒" : "¼"}</span>
              </div>
            </div>
          )}
          {hud.hint && <div className={cn("glass rounded-full px-4 py-2 text-sm text-center", hud.myTurn ? "text-cream" : "text-mute")}>{hud.hint}</div>}
          {hud.phase === "turn" && hud.myTurn && players.length > 1 && req.kind === "local" && <div className="text-xs text-honey-hi">{t("turnOf", { n: cur?.name || "" })}</div>}
        </div>
      )}

      {/* tombol bawah */}
      <div className="fixed left-0 right-0 bottom-0 px-3 pb-[max(env(safe-area-inset-bottom),12px)] flex items-end justify-between pointer-events-none">
        <div className="flex gap-2 pointer-events-auto">
          {hud?.held === "pull" && hud.myTurn && !hud.committed && <Btn small onClick={() => m?.release()} className="glass !bg-none">{t("release")}</Btn>}
          {req.kind === "online" && session && (
            <div className="relative">
              <button aria-label={t("chatBtn")} className={cn("glass rounded-2xl w-12 h-12 text-2xl", chatOpen && "border-honey/70")} onClick={() => { sfx.click(); openChat(!chatOpen); }}>💬</button>
              {session.unread > 0 && !chatOpen && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#e8553a] text-white text-[11px] font-bold grid place-items-center">{Math.min(9, session.unread)}</span>}
            </div>
          )}
          {req.kind === "online" && (
            <div className="relative">
              <button className="glass rounded-2xl w-12 h-12 text-2xl" onClick={() => { sfx.click(); setEmoOpen((v) => !v); setChatOpen(false); }}>😊</button>
              {emoOpen && (
                <div className="glass absolute bottom-14 left-0 rounded-2xl p-2 grid grid-cols-4 gap-1 w-52 pop">
                  {EMOTES.map((e) => <button key={e} className="text-2xl h-11 rounded-xl hover:bg-white/10" onClick={() => { session?.send("emo", { e }); setEmote({ who: me, e, k: Date.now() }); setEmoOpen(false); }}>{e}</button>)}
                </div>
              )}
            </div>
          )}
        </div>
        {session && req.kind === "online" && !chatOpen && <div className="fixed left-3 top-[calc(max(env(safe-area-inset-top),10px)+118px)] pointer-events-auto"><ChatPeek s={session} onOpen={() => openChat(true)} /></div>}
        <button className="glass pointer-events-auto rounded-2xl w-12 h-12 text-xl" title={t("resetCam")} onClick={() => { sfx.click(); m?.resetCamera(); }}>🎥</button>
      </div>

      {chatOpen && session && req.kind === "online" && !result && (
        <div className="fixed left-3 right-3 bottom-[calc(max(env(safe-area-inset-bottom),12px)+60px)] z-40 panel rounded-2xl p-3 pop max-w-md">
          <ChatPanel s={session} toast={(x) => toast(x)} onClose={() => openChat(false)} maxH={150} />
        </div>
      )}

      {paused && !result && (
        <Modal title={t("pause")} onClose={() => setPaused(false)}>
          <div className="mb-3"><Seg value={pauseTab} set={(v) => { sfx.click(); setPauseTab(v); }} opts={[["menu", t("tabGame")], ["settings", "⚙️ " + t("settings")]]} /></div>
          {req.kind === "online" && <div className="text-[11px] text-honey-hi/90 mb-2">⏱ {t("onlineNoPause")}</div>}
          {pauseTab === "settings" ? (
            <div>
              <SettingsBody inGame toast={(x) => toast(x)} onApply={(st) => { if (m) { m.cfg.camAssist = st.camAssist; m.cfg.hints = st.hints; } }} />
              <Btn kind="honey" className="w-full mt-4" onClick={() => setPaused(false)}>{t("resume")}</Btn>
            </div>
          ) : (
          <div className="flex flex-col gap-2">
            <Btn kind="honey" onClick={() => setPaused(false)}>{t("resume")}</Btn>
            <Btn onClick={() => { m?.resetCamera(); setPaused(false); }}>{t("resetCam")}</Btn>
            <div className="text-xs text-mute mt-1 leading-relaxed">
              {t("controlsHelp")}
            </div>
            <div className="text-xs text-cream/85 leading-relaxed rounded-xl bg-[#ff7a3d]/10 border border-[#ff7a3d]/30 px-3 py-2">🔒 <b>{t("rulesTitle")}:</b> {t("ruleQuarter")}</div>
            {req.kind === "online" || req.kind === "career" ? (
              <Btn kind="danger" onClick={() => { setPaused(false); m?.resign(); }}>{t("resign")}</Btn>
            ) : (
              <Btn kind="danger" onClick={() => { setPaused(false); if (hud && hud.moves > 0 && (req.kind === "practice" || req.kind === "daily")) m?.resign(); else exit(); }}>{t("endGame")}</Btn>
            )}
            {req.kind !== "online" && <Btn kind="ghost" onClick={exit}>{t("exitMenu")}</Btn>}
          </div>
          )}
        </Modal>
      )}

      {result && (
        <Modal>
          <div className="text-center">
            <div className="text-5xl mb-2 float flex justify-center">{result.win ? "🏆" : result.best ? "🎉" : <TowerLogo size={68} />}</div>
            <h2 className={cn("font-display text-3xl", result.win ? "title-wood" : "text-cream")}>{result.title}</h2>
            <p className="text-mute mt-1">{result.sub}</p>
            {result.stars != null && result.win && level && (
              <div className="mt-3">
                <Stars n={result.stars} size={30} />
                <div className="text-[11px] text-mute mt-1 leading-relaxed">{t("starsRule", { g: level.goal })}</div>
              </div>
            )}
            <div className="flex justify-center gap-4 mt-4 text-sm">
              <Coins n={result.coins} />
              <span className="text-ok font-semibold">+{result.xp} XP</span>
              {result.rating != null && <span className={result.rating >= 0 ? "text-ok font-semibold" : "text-bad font-semibold"}>{result.rating >= 0 ? "+" : ""}{result.rating} {t("rating")}</span>}
            </div>
            {result.rating != null && <div className="text-xs text-mute mt-1">{t("ratingTier", { r: profile.rating, t: tierOf(profile.rating).name })}</div>}
            {result.levelUp && <div className="mt-3 text-honey-hi font-semibold">{t("levelUp", { n: result.levelUp })}</div>}
            {result.ach.map((a) => <div key={a} className="mt-2 text-sm text-ok">{t("achGot", { a })}</div>)}
            <div className="flex flex-col gap-2 mt-5">
              {req.kind === "career" && result.win && nextLevel && <Btn kind="honey" onClick={() => onNext({ kind: "career", level: nextLevel.id })}>{t("nextLevel")}</Btn>}
              {req.kind === "online" ? (
                req.start.ranked ? null : <Btn kind="honey" disabled={!!session?.hostGone} onClick={() => onLobby?.()}>{t("backLobby")}</Btn>
              ) : (
                <Btn kind={req.kind === "career" && result.win && nextLevel ? "wood" : "honey"} onClick={() => onNext(req)}>{req.kind === "career" && !result.win ? t("tryAgain") : t("playAgain")}</Btn>
              )}
              <Btn kind="ghost" onClick={exit}>{t("mainMenu")}</Btn>
            </div>
            {req.kind === "online" && session && !session.hostGone && <div className="mt-4 text-left"><ChatPanel s={session} toast={(x) => toast(x)} maxH={110} /></div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
