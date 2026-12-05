import { t, aiName } from "../i18n";
/* Mode Karier: 30 level di 5 tempat. Lawan makin cermat, aturan tambahan makin beragam. */
export type Mods = {
  layers?: number;      // tinggi menara awal
  timer?: number;       // batas waktu per giliran (detik)
  slippery?: boolean;   // balok licin: menara gampang tergeser
  rough?: boolean;      // balok kasar: lebih banyak balok seret
  tilt?: number;        // meja miring (derajat)
  tremor?: boolean;     // tangan sedikit gemetar saat menarik balok (semua pemain)
};
export type Level = { id: string; world: number; n: number; opp: string; avatar: string; skill: number; mods: Mods; goal: number; coins: number; note: string };

const W_COLORS = ["#d9a066", "#b9773f", "#7a9e7e", "#6f8fc2", "#c25f6b"];
export const WORLDS = W_COLORS.map((color, i) => ({ color, get name() { return t("w" + i); }, get desc() { return t("wd" + i); } }));

const AV = ["👨‍🦳", "🧒", "👩", "🧑", "👩‍🦰", "🧔", "👨", "👩‍🦱", "🧑‍🦱", "👩‍🦳", "👨‍💼", "👴", "🤓", "👧", "🧑‍🎓", "👩‍🏫", "💂", "🧑‍💼", "👩‍🎨", "🧑‍💻", "💁‍♀️", "🧑‍🍳", "🧓", "🤵", "⚡", "🧊", "📐", "👑", "🏆", "🐉"];

function mods(w: number, n: number): Mods {
  const m: Mods = {};
  if (w === 0) { m.layers = n <= 2 ? 12 : n <= 4 ? 15 : 18; }
  if (w === 1) { m.timer = n <= 3 ? 60 : 45; if (n === 5) m.rough = true; }
  if (w === 2) { if (n % 2 === 0) m.tilt = 0.8 + n * 0.12; else m.slippery = true; if (n === 6) { m.tilt = 1.3; m.slippery = true; } m.timer = 60; }
  if (w === 3) { m.rough = true; m.timer = 45; if (n >= 4) m.slippery = true; if (n === 6) m.layers = 21; }
  if (w === 4) { m.timer = n <= 3 ? 40 : 30; if (n % 2 === 1) m.tremor = true; if (n === 4) m.tilt = 1; if (n >= 5) { m.rough = true; m.tremor = true; } if (n === 6) m.layers = 21; }
  return m;
}

export const LEVELS: Level[] = [];
for (let w = 0; w < 5; w++) for (let n = 1; n <= 6; n++) {
  const i = w * 6 + n - 1;
  const m = mods(w, n);
  const lv: Level = {
    id: `${w + 1}-${n}`, world: w, n, opp: "", avatar: AV[i],
    skill: Math.min(0.97, 0.06 + i * 0.032), mods: m,
    goal: (m.layers || 18) + 2 + Math.floor(w / 2), coins: 40 + i * 8, note: "",
  };
  // nama lawan & catatan aturan dibaca saat ditampilkan (ikut bahasa & nama pemain)
  Object.defineProperty(lv, "opp", { get: () => aiName(i), enumerable: true });
  Object.defineProperty(lv, "note", { get: () => levelNote(m), enumerable: true });
  LEVELS.push(lv);
}
function levelNote(m: Mods) {
  const notes: string[] = [];
  if (m.layers && m.layers !== 18) notes.push(t("n_layers", { n: m.layers }));
  if (m.timer) notes.push(t("n_timer", { n: m.timer }));
  if (m.slippery) notes.push(t("n_slip"));
  if (m.rough) notes.push(t("n_rough"));
  if (m.tilt) notes.push(t("n_tilt", { n: m.tilt.toFixed(1) }));
  if (m.tremor) notes.push(t("n_tremor"));
  return notes.join(" · ") || t("n_std");
}
export const levelById = (id: string) => LEVELS.find((l) => l.id === id);
/** level terbuka: level pertama, atau level sebelumnya sudah dimenangkan */
export function unlocked(id: string, stars: Record<string, number>) {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i <= 0 || (stars[LEVELS[i - 1].id] || 0) > 0;
}
