/* Pengaturan bersama: layar Pengaturan & menu jeda saat bermain. */
import { useEffect, useRef, useState } from "react";
import { profile, save, onChange } from "./game/store";
import { audioSettings, sfx, unlockAudio, music, setMusicVolume } from "./game/audio";
import { listTracks, addTracks, removeTrack, TITLES, type Track, type MusicSrc } from "./game/music";
import { t, LANGS, isLang } from "./i18n";
import { Btn, Seg, Toggle, cn } from "./ui";

export function useProfile() {
  const [, set] = useState(0);
  useEffect(() => onChange(() => set((n) => n + 1)), []);
  return profile;
}

type S = typeof profile.settings;
/** isi pengaturan. `inGame`: dipakai di menu jeda (lebih ringkas, perubahan langsung diteruskan ke permainan) */
export function SettingsBody({ toast, inGame, onApply }: { toast: (m: string) => void; inGame?: boolean; onApply?: (s: S) => void }) {
  useProfile();
  const s = profile.settings;
  const set = (k: Partial<S>) => {
    Object.assign(profile.settings, k);
    audioSettings.sfx = profile.settings.sfx; audioSettings.vibrate = profile.settings.vibrate;
    save(); onApply?.(profile.settings);
  };
  const box = inGame ? "rounded-2xl bg-black/20 p-3" : "panel rounded-3xl p-4";
  const lang = (
    <div className={box + " mt-3"}>
      <div className="text-sm text-mute mb-2">🌐 {t("language")}</div>
      <select value={s.lang} onChange={(e) => { const l = e.target.value; if (isLang(l)) { set({ lang: l }); sfx.click(); } }}
        className="w-full rounded-xl bg-[#1a130e] border border-[#ffffff1a] px-3 py-2.5 outline-none focus:border-honey">
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}{l.code !== "en" ? ` · ${l.en}` : ""}</option>)}
      </select>
    </div>
  );
  return (
    <div className={inGame ? "flex flex-col" : "flex flex-col [&>*:first-child]:mt-0"}>
      {!inGame && lang}
      <MusicPanel compact={inGame} />
      <div className={box + " mt-3"}>
        <div className="text-sm text-mute">🔊 {t("sfxVol")}</div>
        <input type="range" min={0} max={1} step={0.05} value={s.sfx} onChange={(e) => set({ sfx: +e.target.value })} onPointerUp={() => sfx.click()} className="w-full accent-[#f0b45a] mt-2" />
        <Toggle on={s.vibrate} set={(v) => set({ vibrate: v })} label={t("vibrate")} sub={t("vibrateSub")} />
        <Toggle on={s.camAssist} set={(v) => set({ camAssist: v })} label={t("camAssist")} sub={t("camAssistSub")} />
        <Toggle on={s.hints} set={(v) => set({ hints: v })} label={t("hints")} sub={t("hintsSub")} />
      </div>
      <div className={box + " mt-3"}>
        <div className="text-sm text-mute mb-2">{t("quality")}</div>
        <Seg value={s.quality} set={(q) => { set({ quality: q }); toast(t("nextGame")); }} opts={[["low", t("q_low")], ["med", t("q_med")], ["high", t("q_high")]]} />
        <div className="text-[11px] text-mute mt-2">{t("qualityNote")}</div>
      </div>
      {inGame && lang}
    </div>
  );
}

/* ================= Musik ================= */
const fmt = (x: number) => (isFinite(x) && x > 0 ? `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}` : "0:00");
function IconBtn({ on, label, onClick, children, big }: { on?: boolean; label: string; onClick: () => void; children: React.ReactNode; big?: boolean }) {
  return (
    <button aria-label={label} title={label} onClick={() => { sfx.click(); onClick(); }}
      className={cn("grid place-items-center rounded-full transition active:scale-90", big ? "w-14 h-14 btn-honey text-2xl" : "w-11 h-11 text-xl", !big && (on ? "bg-honey/25 text-honey-hi" : on === false ? "text-cream/35" : "bg-white/10 text-cream"))}>
      {children}
    </button>
  );
}

export function MusicPanel({ compact }: { compact?: boolean }) {
  useProfile();
  const st = profile.settings;
  const [, force] = useState(0);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [busy, setBusy] = useState(false);
  const [seek, setSeek] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const reload = () => listTracks().then(setTracks);
  useEffect(() => {
    reload();
    const f = () => force((n) => n + 1);
    music.onChange = f;
    // posisi lagu (diperbarui ± 4x per detik)
    let last = 0;
    music.onTime = () => { const n = performance.now(); if (n - last > 250) { last = n; f(); } };
    return () => { music.onChange = null; music.onTime = null; };
  }, []);
  const vol = (v: number) => {
    profile.settings.music = v; save();
    setMusicVolume(v);
    unlockAudio();
    if (v > 0 && !music.on) music.set({ on: true, src: st.musicSrc });
    if (v === 0 && music.on) music.set({ on: false });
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
    const ids = await addTracks([...files]);
    await reload();
    setBusy(false);
    unlockAudio();
    if (st.musicSrc !== "mine" || !music.on) { pick("mine"); return; }
    await music.refresh();
    if (ids[0] && !music.playing) await music.playId(ids[0]);
  };
  const del = async (id: string) => { await removeTrack(id); await reload(); await music.refresh(); };
  const on = st.music > 0;
  const mine = st.musicSrc === "mine";
  const a = music.audio, dur = a && isFinite(a.duration) ? a.duration : 0, cur = seek ?? (a ? a.currentTime : 0);
  const playing = music.playing;
  const title = on ? (mine ? (tracks.length ? music.title || "…" : t("noSongs")) : TITLES[st.musicSrc]) : t("off");
  const rep = music.repeat;
  return (
    <div className={compact ? "rounded-2xl bg-black/20 p-3 mt-3" : "panel rounded-3xl p-4 mt-3"}>
      <div className="flex items-center gap-2">
        <div className="text-sm text-mute shrink-0">🎵 {t("music")}</div>
        <div className="flex-1 min-w-0 text-right text-xs text-honey-hi truncate">{on ? "♪ " : ""}{title}</div>
        {on && !mine && <button aria-label={playing ? t("mPause") : t("mPlay")} onClick={() => { sfx.click(); music.toggle(); }} className="w-8 h-8 shrink-0 rounded-full bg-white/10 text-sm">{playing ? "⏸" : "▶"}</button>}
      </div>
      <input type="range" min={0} max={1} step={0.05} value={st.music} onChange={(e) => vol(+e.target.value)} className="w-full accent-[#f0b45a] mt-2" />
      <div className="mt-3">
        <Seg value={st.musicSrc} set={pick} opts={[["chill", t("m_chill")], ["lounge", t("m_lounge")], ["acoustic", t("m_acoustic")], ["mine", t("m_mine")]]} />
      </div>
      {mine && (
        <div className="mt-3">
          {on && tracks.length > 0 && (
            <div className="rounded-2xl bg-black/25 px-3 pt-2.5 pb-3">
              <div className="flex items-center gap-2 text-[11px] text-mute tabular-nums">
                <span className="w-9">{fmt(cur)}</span>
                <input type="range" min={0} max={dur || 1} step={0.5} value={Math.min(cur, dur || 1)} disabled={!dur}
                  onChange={(e) => setSeek(+e.target.value)}
                  onPointerUp={() => { if (seek != null && music.audio) music.audio.currentTime = seek; setSeek(null); }}
                  onKeyUp={() => { if (seek != null && music.audio) music.audio.currentTime = seek; setSeek(null); }}
                  className="flex-1 accent-[#f0b45a]" />
                <span className="w-9 text-right">{fmt(dur)}</span>
              </div>
              <div className="flex items-center justify-between mt-2 px-1">
                <IconBtn on={music.shuffle} label={t("mShuffle")} onClick={() => music.setShuffle(!music.shuffle)}>🔀</IconBtn>
                <IconBtn label={t("mPrev")} onClick={() => music.prev()}>⏮</IconBtn>
                <IconBtn big label={playing ? t("mPause") : t("mPlay")} onClick={() => music.toggle()}>{playing ? "⏸" : "▶"}</IconBtn>
                <IconBtn label={t("mNext")} onClick={() => music.next()}>⏭</IconBtn>
                <IconBtn on={rep !== "off"} label={rep === "one" ? t("mRepeatOne") : rep === "all" ? t("mRepeatAll") : t("mRepeatOff")}
                  onClick={() => music.setRepeat(rep === "all" ? "one" : rep === "one" ? "off" : "all")}>{rep === "one" ? "🔂" : "🔁"}</IconBtn>
              </div>
              <div className="text-center text-[10.5px] text-mute mt-1.5">
                {rep === "one" ? t("mRepeatOne") : rep === "all" ? t("mRepeatAll") : t("mRepeatOff")}{music.shuffle ? " · " + t("mShuffle") : ""}
              </div>
            </div>
          )}
          {tracks.length > 0 && <div className="text-[10.5px] text-mute mt-2.5 mb-1">{t("songsN", { n: tracks.length })} · {t("tapToPlay")}</div>}
          {tracks.map((tr) => {
            const now = on && tr.id === music.curId;
            return (
              <div key={tr.id} className={cn("flex items-center gap-2 py-1.5 px-1.5 rounded-xl", now && "bg-honey/10")}>
                <button className="flex-1 min-w-0 flex items-center gap-2 text-left" onClick={() => { sfx.click(); unlockAudio(); if (!on) { vol(0.35); } music.playId(tr.id); }}>
                  <span className={cn("w-4 text-center", now ? "text-honey-hi" : "text-mute")}>{now ? (playing ? <span className="eq"><i /><i /><i /></span> : "⏸") : "♪"}</span>
                  <span className={cn("flex-1 truncate text-sm", now ? "text-honey-hi font-semibold" : "text-cream")}>{tr.name}</span>
                </button>
                <span className="text-[10px] text-mute">{(tr.size / 1048576).toFixed(1)} MB</span>
                <button aria-label="✕" className="text-mute px-2" onClick={() => del(tr.id)}>✕</button>
              </div>
            );
          })}
          <Btn small className="w-full mt-2" disabled={busy} onClick={() => file.current?.click()}>{busy ? t("saving") : t("addSong")}</Btn>
          <input ref={file} type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.flac,.opus" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </div>
      )}
    </div>
  );
}
