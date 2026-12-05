import { useEffect, useState, type ReactNode } from "react";
import { sfx } from "./game/audio";

export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Btn({ children, onClick, kind = "wood", className, disabled, small }: { children: ReactNode; onClick?: () => void; kind?: "honey" | "wood" | "ghost" | "danger"; className?: string; disabled?: boolean; small?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={() => { if (disabled) return; sfx.click(); onClick?.(); }}
      className={cn(
        "rounded-2xl font-semibold transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100",
        small ? "px-3 py-2 text-sm" : "px-4 py-3",
        kind === "honey" && "btn-honey",
        kind === "wood" && "btn-wood text-cream",
        kind === "ghost" && "text-mute hover:text-cream",
        kind === "danger" && "bg-[#5a2420] text-[#ffd5cc] border border-[#8a3a30]",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** logo menara balok kayu (sama dengan ikon APK): 7 lapis bersilang, satu balok tengah sedang ditarik */
export function TowerLogo({ size = 64, className }: { size?: number; className?: string }) {
  const c = ["#e8b86a", "#d9a45a", "#c98f48"];
  const rows = [];
  let y = 82;
  for (let i = 0; i < 7; i++) {
    const top = y - 6;
    if (i % 2 === 0) rows.push(<rect key={i} x={34} y={top} width={40} height={5.4} rx={0.8} fill={c[i % 3]} />);
    else [34, 47.6, 61.2].forEach((x, k) => { if (!(i === 3 && k === 1)) rows.push(<rect key={`${i}-${k}`} x={x} y={top} width={12.6} height={5.4} rx={0.8} fill={c[(i + k) % 3]} />); });
    y = top;
  }
  return (
    <svg viewBox="26 30 70 56" width={size} height={size * 0.8} className={cn("drop-shadow-[0_6px_10px_rgba(0,0,0,.5)]", className)} aria-hidden="true">
      {rows}
      <rect x={76} y={58} width={14} height={5.4} rx={0.8} fill="#f4cf8a" />
    </svg>
  );
}

export function Avatar({ av, size = 44, ring }: { av: string; size?: number; ring?: string }) {
  const style = { width: size, height: size, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined };
  if (av?.startsWith("data:image/")) return <img src={av} style={style} className="rounded-full object-cover bg-wood shrink-0" alt="" />;
  if (!av?.startsWith("emo:")) return <div style={style} className="rounded-full grid place-items-center shrink-0 bg-gradient-to-br from-[#5a4232] to-[#2a1f18] border border-[#ffffff14]"><TowerLogo size={size * 0.72} /></div>;
  const e = av.slice(4);
  return (
    <div style={{ ...style, fontSize: size * 0.52 }} className="rounded-full grid place-items-center shrink-0 bg-gradient-to-br from-[#5a4232] to-[#2a1f18] border border-[#ffffff14]">
      <span>{e}</span>
    </div>
  );
}

export function Modal({ children, onClose, title }: { children: ReactNode; onClose?: () => void; title?: string }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 fade" onClick={onClose}>
      <div className="panel pop w-full max-w-sm rounded-3xl p-5 max-h-[88vh] overflow-y-auto scroll" onClick={(e) => e.stopPropagation()}>
        {title && <h3 className="font-display text-xl text-honey-hi mb-3">{title}</h3>}
        {children}
      </div>
    </div>
  );
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-4 pt-3 pb-2">
      {onBack && <button onClick={() => { sfx.click(); onBack(); }} className="btn-wood rounded-xl w-10 h-10 grid place-items-center text-lg">‹</button>}
      <h2 className="font-display text-2xl text-cream flex-1 truncate">{title}</h2>
      {right}
    </div>
  );
}

export function Toggle({ on, set, label, sub }: { on: boolean; set: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button onClick={() => { sfx.click(); set(!on); }} className="flex items-center gap-3 w-full py-2.5 text-left">
      <div className="flex-1"><div className="text-cream">{label}</div>{sub && <div className="text-xs text-mute">{sub}</div>}</div>
      <div className={cn("w-12 h-7 rounded-full p-1 transition", on ? "bg-honey" : "bg-[#4a3a2e]")}>
        <div className={cn("w-5 h-5 rounded-full bg-white shadow transition", on && "translate-x-5")} />
      </div>
    </button>
  );
}

export function Seg<T extends string>({ value, set, opts }: { value: T; set: (v: T) => void; opts: [T, string][] }) {
  return (
    <div className="flex bg-[#1a130e] rounded-xl p-1 gap-1">
      {opts.map(([v, l]) => (
        <button key={v} onClick={() => { sfx.click(); set(v); }} className={cn("flex-1 rounded-lg py-2 text-sm font-semibold transition", value === v ? "btn-honey" : "text-mute")}>{l}</button>
      ))}
    </div>
  );
}

export function Coins({ n, className }: { n: number; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 font-semibold text-honey-hi", className)}><span className="text-[0.95em]">🪙</span>{n.toLocaleString("id-ID")}</span>;
}

export function Stars({ n, size = 18 }: { n: number; size?: number }) {
  return <span style={{ fontSize: size }} className="tracking-tight">{[0, 1, 2].map((i) => <span key={i} className={i < n ? "" : "opacity-20 grayscale"}>⭐</span>)}</span>;
}

/** gambar yang dibuat asinkron (pratinjau tekstur) */
export function AsyncImg({ make, className }: { make: () => Promise<string>; className?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { let ok = true; make().then((s) => ok && setSrc(s)).catch(() => {}); return () => { ok = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <img src={src} className={className} alt="" /> : <div className={cn(className, "bg-[#2a1f18] animate-pulse")} />;
}

export const flagOf = (cc: string) => (cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "");
