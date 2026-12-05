/* Mode Karier: 30 level di 5 tempat. Lawan makin cermat, aturan tambahan makin beragam. */
export type Mods = {
  layers?: number;      // tinggi menara awal
  timer?: number;       // batas waktu per giliran (detik)
  slippery?: boolean;   // balok licin: menara gampang tergeser
  rough?: boolean;      // balok kasar: lebih banyak balok seret
  tilt?: number;        // meja miring (derajat)
  quake?: boolean;      // getaran berkala
};
export type Level = { id: string; world: number; n: number; opp: string; avatar: string; skill: number; mods: Mods; goal: number; coins: number; note: string };

export const WORLDS = [
  { name: "Teras Rumah", desc: "Belajar main santai bareng tetangga.", color: "#d9a066" },
  { name: "Warung Kopi", desc: "Lawan mulai cermat, waktu mulai dibatasi.", color: "#b9773f" },
  { name: "Kelas Sekolah", desc: "Meja miring dan balok licin.", color: "#7a9e7e" },
  { name: "Kafe Board Game", desc: "Pemain kafe yang teliti meraba balok.", color: "#6f8fc2" },
  { name: "Turnamen Kota", desc: "Lawan terbaik, gempa, dan waktu ketat.", color: "#c25f6b" },
];

const OPP: [string, string][] = [
  ["Pak RT", "👨‍🦳"], ["Dimas", "🧒"], ["Bu Sari", "👩"], ["Raka", "🧑"], ["Mbak Lia", "👩‍🦰"], ["Om Joko", "🧔"],
  ["Bang Ucok", "👨"], ["Teh Euis", "👩‍🦱"], ["Mas Bayu", "🧑‍🦱"], ["Ci Mei", "👩‍🦳"], ["Koh Andi", "👨‍💼"], ["Pak Darto", "👴"],
  ["Ketua Kelas", "🤓"], ["Rini", "👧"], ["Fajar", "🧑‍🎓"], ["Bu Guru Ani", "👩‍🏫"], ["Pak Satpam", "💂"], ["Kepala Sekolah", "🧑‍💼"],
  ["Nadia", "👩‍🎨"], ["Kevin", "🧑‍💻"], ["Sinta", "💁‍♀️"], ["Barista Rio", "🧑‍🍳"], ["Opa Han", "🧓"], ["Pemilik Kafe", "🤵"],
  ["Si Kilat", "⚡"], ["Tangan Dingin", "🧊"], ["Sang Arsitek", "📐"], ["Ratu Menara", "👑"], ["Juara Bertahan", "🏆"], ["Legenda Kota", "🐉"],
];

function mods(w: number, n: number): Mods {
  const m: Mods = {};
  if (w === 0) { m.layers = n <= 2 ? 12 : n <= 4 ? 15 : 18; }
  if (w === 1) { m.timer = n <= 3 ? 60 : 45; if (n === 5) m.rough = true; }
  if (w === 2) { if (n % 2 === 0) m.tilt = 0.8 + n * 0.12; else m.slippery = true; if (n === 6) { m.tilt = 1.3; m.slippery = true; } m.timer = 60; }
  if (w === 3) { m.rough = true; m.timer = 45; if (n >= 4) m.slippery = true; if (n === 6) m.layers = 21; }
  if (w === 4) { m.timer = n <= 3 ? 40 : 30; if (n % 2 === 1) m.quake = true; if (n === 4) m.tilt = 1; if (n >= 5) { m.rough = true; m.quake = true; } if (n === 6) m.layers = 21; }
  return m;
}

export const LEVELS: Level[] = [];
for (let w = 0; w < 5; w++) for (let n = 1; n <= 6; n++) {
  const i = w * 6 + n - 1;
  const m = mods(w, n);
  const notes: string[] = [];
  if (m.layers && m.layers !== 18) notes.push(`Menara ${m.layers} lapis`);
  if (m.timer) notes.push(`${m.timer} dtk/giliran`);
  if (m.slippery) notes.push("Balok licin");
  if (m.rough) notes.push("Balok seret");
  if (m.tilt) notes.push(`Meja miring ${m.tilt.toFixed(1)}°`);
  if (m.quake) notes.push("Gempa kecil");
  LEVELS.push({
    id: `${w + 1}-${n}`, world: w, n, opp: OPP[i][0], avatar: OPP[i][1],
    skill: Math.min(0.97, 0.06 + i * 0.032), mods: m,
    goal: (m.layers || 18) + 2 + Math.floor(w / 2), coins: 40 + i * 8, note: notes.join(" · ") || "Aturan standar",
  });
}
export const levelById = (id: string) => LEVELS.find((l) => l.id === id);
/** level terbuka: level pertama, atau level sebelumnya sudah dimenangkan */
export function unlocked(id: string, stars: Record<string, number>) {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i <= 0 || (stars[LEVELS[i - 1].id] || 0) > 0;
}
