import { useEffect, useRef, useState } from "react";
import { Match, type Hud, type MatchConfig, type Player } from "./game/match";
import { profile, save, reward, checkAch, elo, tierOf, todayKey } from "./game/store";
import { levelById, LEVELS, type Level } from "./game/levels";
import { social, postRank, seasonId, postDay } from "./game/social";
import type { Session, StartMsg } from "./game/online";
import { sfx, audioSettings } from "./game/audio";
import { Avatar, Btn, Modal, Stars, Coins, TowerLogo, cn } from "./ui";

export type GameReq =
  | { kind: "career"; level: string }
  | { kind: "local"; names: string[] }
  | { kind: "practice" }
  | { kind: "daily" }
  | { kind: "online"; start: StartMsg; me: number };

export function dailySeed(day = todayKey()) { let h = 2166136261; for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

type Result = { title: string; sub: string; win: boolean | null; coins: number; xp: number; stars?: number; prevStars?: number; rating?: number; levelUp?: number | null; ach: string[]; score?: number; best?: boolean };

const EMOTES = ["👍", "😅", "😱", "🔥", "👏", "😂", "🙏", "😤"];

export default function Game({ req, session, onExit, onNext, onLobby, toast }: { req: GameReq; session: Session | null; onExit: () => void; onNext: (r: GameReq) => void; onLobby?: () => void; toast: (m: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const match = useRef<Match | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [paused, setPaused] = useState(false);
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
    const meP: Player = { name: profile.name || "Kamu", kind: "human", av: profile.av, u: social.me, rating: profile.rating };
    let cfg: MatchConfig;
    const base = { blocks: profile.equip.blocks, table: profile.equip.table, quality: set.quality, camAssist: set.camAssist, hints: set.hints };
    if (req.kind === "career") {
      const L = levelById(req.level)!;
      cfg = { ...base, mode: "career", players: [meP, { name: L.opp, kind: "ai", av: "emo:" + L.avatar, skill: L.skill }], seed: (Math.random() * 1e9) | 0, layers: L.mods.layers || 18, timer: L.mods.timer, slippery: L.mods.slippery, rough: L.mods.rough, tilt: L.mods.tilt, quake: L.mods.quake, first: 0 };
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
    m.onToast = (t) => toast(t);
    m.onEmote = (who, e) => setEmote({ who, e, k: Date.now() });
    m.onOver = (h) => setResult(finish(h, cfg));
    if (session) {
      session.handler = (t, d, from) => m.onNet(t, d, from);
    }
    social.setStatus("play", req.kind);
    m.start().then(() => setLoading(false)).catch((e) => { console.error(e); toast("Gagal memuat 3D: " + (e?.message || e)); });
    (window as any).__gameBack = () => { setPaused((p) => !p); return true; };
    return () => { m.destroy(); match.current = null; if (session) session.handler = null; social.setStatus("on"); (window as any).__gameBack = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
    const reasonTxt = h.reason === "time" ? "Waktu habis" : h.reason === "resign" ? "Menyerah" : h.reason === "left" ? "Lawan keluar" : "Menara roboh";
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
      r = { title: `${score} balok`, sub: cfg.mode === "daily" ? (dayBest ? "Rekor harianmu! Skor dikirim ke papan harian." : "Coba lagi untuk skor lebih tinggi") : best ? "Rekor baru!" : `Rekor: ${st.bestSolo}`, win: null, coins: score * 3, xp: score * 4 + 5, levelUp: lv, ach, score, best: best || dayBest };
    } else if (cfg.mode === "local") {
      st.games++;
      const lv = reward(25, 10);
      r = { title: `${cfg.players[h.loser]?.name || "?"} merobohkan menara!`, sub: `${reasonTxt} setelah ${h.moves} giliran`, win: null, coins: 10, xp: 25, levelUp: lv, ach };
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
      r = { title: win ? "Kamu Menang!" : "Kamu Kalah", sub: win ? `${L.opp} ${h.reason === "time" ? "kehabisan waktu" : "merobohkan menara"}` : reasonTxt, win, coins, xp, stars, prevStars: prev, levelUp: lv, ach };
    } else {
      const win = h.loser !== me;
      st.games++; st.pvpGames++;
      if (win) { st.wins++; st.pvpWins++; } else st.losses++;
      const others = cfg.players.filter((_, i) => i !== me);
      const opp = cfg.players[h.loser] && h.loser !== me ? cfg.players[h.loser] : others[0];
      let rating: number | undefined;
      if (req.kind === "online" && req.start.ranked && cfg.players.length === 2) {
        const d = elo(profile.rating, opp.rating || 1000, win);
        profile.rating = Math.max(0, profile.rating + d);
        profile.bestRating = Math.max(profile.bestRating, profile.rating);
        if (win) profile.ranked.w++; else profile.ranked.l++;
        rating = d;
        social.setRating(profile.rating);
        if (profile.name) postRank(seasonId(), { n: profile.name, r: profile.rating, w: profile.ranked.w, l: profile.ranked.l });
      }
      const coins = win ? 40 + 20 * (cfg.players.length - 1) : 15, xp = win ? 60 + 20 * (cfg.players.length - 1) : 25;
      const lv = reward(xp, coins);
      const who = opp?.name || "Lawan";
      r = { title: win ? "Kamu Menang!" : "Kamu Kalah", sub: win ? (h.reason === "left" ? (cfg.players.length > 2 ? "Pemain lain keluar dari permainan" : "Lawan keluar dari pertandingan") : h.reason === "resign" ? `${who} menyerah` : h.reason === "time" ? `${who} kehabisan waktu` : `${who} merobohkan menara`) : reasonTxt, win, coins, xp, rating, levelUp: lv, ach };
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
      {loading && <div className="fixed inset-0 grid place-items-center pointer-events-none"><div className="text-mute animate-pulse">Menyusun menara…</div></div>}

      {/* bar atas */}
      <div className="fixed left-0 right-0 top-0 px-3 pt-[max(env(safe-area-inset-top),10px)] flex items-start gap-2 pointer-events-none">
        <button className="glass pointer-events-auto rounded-2xl w-11 h-11 grid place-items-center text-lg" onClick={() => { sfx.click(); setPaused(true); }}>⏸</button>
        <div className="flex-1 flex flex-wrap gap-1.5 justify-center">
          {players.map((p, i) => {
            const active = hud?.turn === i && hud.phase !== "over" && hud.phase !== "collapse";
            const t = active && m?.cfg.timer ? hud!.timeLeft / m.cfg.timer : 0;
            return (
              <div key={i} className={cn("glass rounded-2xl pl-1 pr-3 py-1 flex items-center gap-2 relative transition", active && "border-honey/70 pulse-ring", players.length > 2 && "pr-2", hud?.gone.includes(i) && "opacity-40 grayscale")}>
                <div className="relative">
                  <Avatar av={p.av} size={players.length > 2 ? 28 : 34} />
                  {active && m?.cfg.timer ? (
                    <svg className="absolute -inset-1" viewBox="0 0 40 40" style={{ width: "calc(100% + 8px)", height: "calc(100% + 8px)" }}>
                      <circle cx="20" cy="20" r="18" fill="none" stroke={t < 0.25 ? "#f08a7a" : "#f0b45a"} strokeWidth="2.5" strokeDasharray={`${t * 113} 113`} transform="rotate(-90 20 20)" strokeLinecap="round" />
                    </svg>
                  ) : null}
                </div>
                <div className="min-w-0">
                  <div className={cn("text-sm font-semibold truncate max-w-[92px]", active ? "text-honey-hi" : "text-cream/80")}>{p.name}</div>
                  {active && m?.cfg.timer ? <div className="text-[11px] text-mute">{Math.ceil(hud!.timeLeft)} dtk</div> : players.length === 1 ? <div className="text-[11px] text-mute">Skor {hud?.moves || 0}</div> : null}
                </div>
                {emote && emote.who === i && <div key={emote.k} className="emote absolute -bottom-9 left-1/2 -translate-x-1/2 text-3xl">{emote.e}</div>}
              </div>
            );
          })}
        </div>
        <div className="glass rounded-2xl px-2.5 h-11 grid place-items-center text-center leading-none">
          <div className="text-base font-bold text-cream">{hud?.layers || 18}</div>
          <div className="text-[9px] text-mute uppercase tracking-wider">lapis</div>
        </div>
      </div>

      {lost.length > 0 && hud?.phase !== "over" && <div className="fixed top-24 left-1/2 -translate-x-1/2 glass rounded-full px-4 py-2 text-sm text-bad text-center max-w-[90vw]">Koneksi {lost.join(", ")} terputus… menunggu</div>}

      {/* petunjuk & meter seret */}
      {hud && hud.phase !== "over" && (
        <div className="fixed left-0 right-0 bottom-[calc(env(safe-area-inset-bottom)+84px)] flex flex-col items-center gap-2 pointer-events-none px-6">
          {hud.held === "pull" && hud.myTurn && (
            <div className="glass rounded-full px-3 py-1.5 flex items-center gap-2 w-56">
              <span className="text-[11px] text-mute w-10">Seret</span>
              <div className="flex-1 h-2 rounded-full bg-black/40 overflow-hidden">
                <div className="h-full rounded-full transition-[width] duration-100" style={{ width: `${Math.min(100, hud.strain * 100)}%`, background: hud.strain > 0.7 ? "#f08a7a" : hud.strain > 0.45 ? "#f0c060" : "#8fd3a0" }} />
              </div>
            </div>
          )}
          {hud.hint && <div className={cn("glass rounded-full px-4 py-2 text-sm text-center", hud.myTurn ? "text-cream" : "text-mute")}>{hud.hint}</div>}
          {hud.phase === "turn" && hud.myTurn && players.length > 1 && req.kind === "local" && <div className="text-xs text-honey-hi">Giliran {cur?.name}</div>}
        </div>
      )}

      {/* tombol bawah */}
      <div className="fixed left-0 right-0 bottom-0 px-3 pb-[max(env(safe-area-inset-bottom),12px)] flex items-end justify-between pointer-events-none">
        <div className="flex gap-2 pointer-events-auto">
          {hud?.held === "pull" && hud.myTurn && <Btn small onClick={() => m?.release()} className="glass !bg-none">↩ Lepas</Btn>}
          {req.kind === "online" && (
            <div className="relative">
              <button className="glass rounded-2xl w-12 h-12 text-2xl" onClick={() => { sfx.click(); setEmoOpen((v) => !v); }}>😊</button>
              {emoOpen && (
                <div className="glass absolute bottom-14 left-0 rounded-2xl p-2 grid grid-cols-4 gap-1 w-52 pop">
                  {EMOTES.map((e) => <button key={e} className="text-2xl h-11 rounded-xl hover:bg-white/10" onClick={() => { session?.send("emo", { e }); setEmote({ who: me, e, k: Date.now() }); setEmoOpen(false); }}>{e}</button>)}
                </div>
              )}
            </div>
          )}
        </div>
        <button className="glass pointer-events-auto rounded-2xl w-12 h-12 text-xl" title="Atur ulang kamera" onClick={() => { sfx.click(); m?.resetCamera(); }}>🎥</button>
      </div>

      {paused && !result && (
        <Modal title="Jeda" onClose={() => setPaused(false)}>
          <div className="flex flex-col gap-2">
            <Btn kind="honey" onClick={() => setPaused(false)}>Lanjut main</Btn>
            <Btn onClick={() => { m?.resetCamera(); setPaused(false); }}>Atur ulang kamera</Btn>
            <div className="text-xs text-mute mt-1 leading-relaxed">
              Geser layar untuk memutar kamera & naik-turun, cubit untuk zoom, dua jari naik-turun untuk sudut pandang. Ketuk balok untuk memilih, lalu geser searah balok untuk mendorong/menarik.
            </div>
            <button className="text-left text-sm text-mute py-2" onClick={() => { audioSettings.sfx = audioSettings.sfx > 0 ? 0 : 0.9; profile.settings.sfx = audioSettings.sfx; save(); setPaused(false); setTimeout(() => setPaused(true)); }}>Suara: {audioSettings.sfx > 0 ? "Nyala" : "Mati"}</button>
            {req.kind === "online" || req.kind === "career" ? (
              <Btn kind="danger" onClick={() => { setPaused(false); m?.resign(); }}>Menyerah</Btn>
            ) : (
              <Btn kind="danger" onClick={() => { setPaused(false); if (hud && hud.moves > 0 && (req.kind === "practice" || req.kind === "daily")) m?.resign(); else exit(); }}>Akhiri permainan</Btn>
            )}
            {req.kind !== "online" && <Btn kind="ghost" onClick={exit}>Keluar ke menu</Btn>}
          </div>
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
                <div className="text-[11px] text-mute mt-1 leading-relaxed">⭐ Menang · ⭐ Menara capai {level.goal} lapis · ⭐ Semua giliranmu &lt; 20 dtk</div>
              </div>
            )}
            <div className="flex justify-center gap-4 mt-4 text-sm">
              <Coins n={result.coins} />
              <span className="text-ok font-semibold">+{result.xp} XP</span>
              {result.rating != null && <span className={result.rating >= 0 ? "text-ok font-semibold" : "text-bad font-semibold"}>{result.rating >= 0 ? "+" : ""}{result.rating} rating</span>}
            </div>
            {result.rating != null && <div className="text-xs text-mute mt-1">Rating {profile.rating} · {tierOf(profile.rating).name}</div>}
            {result.levelUp && <div className="mt-3 text-honey-hi font-semibold">Naik ke Level {result.levelUp}! +100 🪙</div>}
            {result.ach.map((a) => <div key={a} className="mt-2 text-sm text-ok">🏅 Pencapaian: {a}</div>)}
            <div className="flex flex-col gap-2 mt-5">
              {req.kind === "career" && result.win && nextLevel && <Btn kind="honey" onClick={() => onNext({ kind: "career", level: nextLevel.id })}>Level berikutnya →</Btn>}
              {req.kind === "online" ? (
                req.start.ranked ? null : <Btn kind="honey" disabled={!!session?.hostGone} onClick={() => onLobby?.()}>Kembali ke lobi</Btn>
              ) : (
                <Btn kind={req.kind === "career" && result.win && nextLevel ? "wood" : "honey"} onClick={() => onNext(req)}>{req.kind === "career" && !result.win ? "Coba lagi" : "Main lagi"}</Btn>
              )}
              <Btn kind="ghost" onClick={exit}>Menu utama</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
