/* Panel chat untuk lobi room & pertandingan online (2–4 pemain). */
import { useEffect, useRef, useState } from "react";
import type { Session, ChatMsg } from "./game/online";
import { CHAT_MAX, QUICK_CHAT } from "./game/chat";
import { social } from "./game/social";
import { sfx } from "./game/audio";
import { t } from "./i18n";
import { cn } from "./ui";

const COLORS = ["#f0b45a", "#9fd6ff", "#ffb4a8", "#b9e88f"];
export const chatText = (m: ChatMsg) => (m.q ? t("chatQ" + m.q) : m.text);
export const visibleChat = (s: Session) => s.chat.filter((m) => m.me || !social.isBlocked(m.u));
export function nameColor(s: Session, cid: string) { const i = s.members.findIndex((m) => m.cid === cid); return COLORS[Math.max(0, i) % COLORS.length]; }

/** isi panel chat: daftar pesan, kolom tulis, frasa cepat, tombol bisukan */
export function ChatPanel({ s, toast, onClose, maxH = 180 }: { s: Session; toast: (m: string, warn?: boolean) => void; onClose?: () => void; maxH?: number }) {
  const [draft, setDraft] = useState("");
  const [, force] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const msgs = s.chatMuted ? s.chat.filter((m) => m.me) : visibleChat(s);
  useEffect(() => { s.unread = 0; }, [s, msgs.length]);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length]);
  const send = (p: { m?: string; q?: number }) => {
    const r = s.sendChat(p);
    if (r === "wait") toast("🔒 " + t("chatWait"));
    if (r === "ok") { sfx.click(); if (!p.q) setDraft(""); }
    force((n) => n + 1);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="flex-1 font-display text-[15px] text-cream">💬 {t("chatBtn")} <span className="ml-1 text-[10px] font-sans text-ok/90">{s.chatReady ? "🔒 " + t("chatE2e") : "…"}</span></div>
        <button aria-label={s.chatMuted ? t("chatUnmute") : t("chatMute")} title={s.chatMuted ? t("chatUnmute") : t("chatMute")}
          onClick={() => { s.chatMuted = !s.chatMuted; sfx.click(); force((n) => n + 1); }}
          className={cn("rounded-full px-2 py-0.5 text-[13px]", s.chatMuted ? "bg-[#c0392b]/80" : "bg-white/10")}>{s.chatMuted ? "🔇" : "🔔"}</button>
        {onClose && <button aria-label="✕" onClick={onClose} className="rounded-full bg-white/10 px-2 py-0.5 text-[13px]">✕</button>}
      </div>
      {s.chatMuted && <div className="text-[11px] text-[#f3b3ad]">🔇 {t("chatMuted")}</div>}
      <div ref={list} className="scroll flex flex-col gap-1 rounded-xl bg-black/25 px-2.5 py-2 text-[13px] leading-snug" style={{ maxHeight: maxH, minHeight: 56 }}>
        {msgs.length === 0 ? <div className="py-1 text-center text-[11.5px] text-mute">{t("chatEmpty")}</div> : msgs.map((m) => (
          <div key={m.id} className="break-words">
            <span className="font-semibold" style={{ color: nameColor(s, m.cid) }}>{m.me ? t("you") : m.name}:</span>{" "}
            <span className={m.q ? "italic text-cream/90" : "text-cream"}>{chatText(m)}</span>
          </div>
        ))}
      </div>
      <div className="scroll-x flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        {Array.from({ length: QUICK_CHAT }, (_, i) => (
          <button key={i} onClick={() => send({ q: i + 1 })} className="shrink-0 whitespace-nowrap rounded-full bg-white/10 px-2.5 py-1 text-[11.5px] font-semibold text-cream active:scale-95">{t("chatQ" + (i + 1))}</button>
        ))}
      </div>
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); send({ m: draft }); }}>
        <input value={draft} maxLength={CHAT_MAX} onChange={(e) => setDraft(e.target.value)} placeholder={t("chatPh")} enterKeyHint="send" autoComplete="off"
          className="min-w-0 flex-1 rounded-full border border-[#ffffff1a] bg-[#1a130e] px-3.5 py-2 text-[14px] outline-none focus:border-honey" />
        <button type="submit" disabled={!draft.trim()} className="btn-honey rounded-full px-4 text-sm font-semibold disabled:opacity-40">{t("chatSend")}</button>
      </form>
    </div>
  );
}

/** gelembung pesan baru yang muncul sebentar saat panel chat tertutup */
export function ChatPeek({ s, onOpen }: { s: Session; onOpen: () => void }) {
  const [peek, setPeek] = useState<ChatMsg[]>([]);
  useEffect(() => s.listenChat((m) => {
    if (m.me || s.chatMuted || social.isBlocked(m.u)) return;
    sfx.select();
    setPeek((p) => [...p.slice(-1), m]);
    window.setTimeout(() => setPeek((p) => p.filter((x) => x.id !== m.id)), 4500);
  }), [s]);
  if (!peek.length) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      {peek.map((m) => (
        <button key={m.id} onClick={onOpen} className="glass fade max-w-[78vw] rounded-2xl px-3 py-1.5 text-left text-[13px] text-cream">
          <span className="font-bold" style={{ color: nameColor(s, m.cid) }}>💬 {m.name}:</span> {chatText(m)}
        </button>
      ))}
    </div>
  );
}
