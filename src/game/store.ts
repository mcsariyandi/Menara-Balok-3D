/* Progres pemain di HP: nickname, XP/level, koin, rating, statistik, bintang level, toko, pencapaian, pengaturan. */
import type { Quality } from "./render";

export const APP = "menarabalok";
const KEY = APP + ".profile";

export type Settings = { quality: Quality; sfx: number; music: number; musicSrc: "chill" | "lounge" | "acoustic" | "mine"; vibrate: boolean; camAssist: boolean; hints: boolean };
export type Profile = {
  name: string; since: number; xp: number; coins: number;
  rating: number; ranked: { w: number; l: number }; bestRating: number;
  stats: { games: number; wins: number; losses: number; pulled: number; placed: number; bestSolo: number; aiWins: number; pvpWins: number; pvpGames: number; collapses: number; maxHeight: number };
  stars: Record<string, number>;
  owned: { blocks: string[]; tables: string[] };
  equip: { blocks: string; table: string };
  ach: Record<string, number>;
  daily: { last: string; streak: number; best: Record<string, number> };
  av: string; bio: string; cc: string;
  settings: Settings;
};

const defQuality = (): Quality => {
  try {
    const mem = (navigator as any).deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
    return mem <= 2 || cores <= 4 ? "low" : mem <= 4 ? "med" : "high";
  } catch { return "med"; }
};

function fresh(): Profile {
  return {
    name: "", since: Date.now(), xp: 0, coins: 150, rating: 1000, ranked: { w: 0, l: 0 }, bestRating: 1000,
    stats: { games: 0, wins: 0, losses: 0, pulled: 0, placed: 0, bestSolo: 0, aiWins: 0, pvpWins: 0, pvpGames: 0, collapses: 0, maxHeight: 18 },
    stars: {}, owned: { blocks: ["oak"], tables: ["walnut"] }, equip: { blocks: "oak", table: "walnut" }, ach: {},
    daily: { last: "", streak: 0, best: {} }, av: "", bio: "", cc: "",
    settings: { quality: defQuality(), sfx: 0.9, music: 0.35, musicSrc: "chill", vibrate: true, camAssist: true, hints: true },
  };
}

function load(): Profile {
  const d = fresh();
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || "null");
    if (o && typeof o === "object") {
      return {
        ...d, ...o,
        ranked: { ...d.ranked, ...(o.ranked || {}) }, stats: { ...d.stats, ...(o.stats || {}) },
        owned: { blocks: Array.isArray(o.owned?.blocks) ? o.owned.blocks : d.owned.blocks, tables: Array.isArray(o.owned?.tables) ? o.owned.tables : d.owned.tables },
        equip: { ...d.equip, ...(o.equip || {}) }, daily: { ...d.daily, ...(o.daily || {}), best: { ...(o.daily?.best || {}) } },
        settings: { ...d.settings, ...(o.settings || {}) }, stars: { ...(o.stars || {}) }, ach: { ...(o.ach || {}) },
      };
    }
  } catch { /* data rusak: mulai baru */ }
  return d;
}

export const profile: Profile = load();
const subs = new Set<() => void>();
export function onChange(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* penuh */ }
  subs.forEach((f) => { try { f(); } catch { /* abaikan */ } });
}

/* ---- level & XP ---- */
export function levelInfo(xp = profile.xp) {
  let lv = 1, need = 120, cur = xp;
  while (cur >= need) { cur -= need; lv++; need = Math.round(120 + (lv - 1) * 60); }
  return { lv, cur, need };
}
/** tambah XP & koin; mengembalikan level baru bila naik level */
export function reward(xp: number, coins: number): number | null {
  const before = levelInfo().lv;
  profile.xp += Math.max(0, Math.round(xp));
  profile.coins += Math.max(0, Math.round(coins));
  const after = levelInfo().lv;
  if (after > before) profile.coins += 100 * (after - before);
  save();
  return after > before ? after : null;
}

/* ---- rating (main cepat) ---- */
export const TIERS = [
  { name: "Perunggu", min: 0, color: "#c98a55" },
  { name: "Perak", min: 1100, color: "#c9d1d9" },
  { name: "Emas", min: 1250, color: "#f2c94c" },
  { name: "Platinum", min: 1400, color: "#7fd6d0" },
  { name: "Berlian", min: 1600, color: "#9ab8ff" },
];
export const tierOf = (r: number) => [...TIERS].reverse().find((t) => r >= t.min)!;
export function elo(mine: number, opp: number, win: boolean, k = 32) {
  const e = 1 / (1 + Math.pow(10, (opp - mine) / 400));
  return Math.round(k * ((win ? 1 : 0) - e));
}

/* ---- tantangan harian & hadiah login ---- */
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const DAILY_REWARD = [50, 75, 100, 125, 150, 200, 400];
/** hadiah login harian: null bila sudah diambil hari ini */
export function checkDaily(): { day: number; coins: number } | null {
  const t = todayKey();
  if (profile.daily.last === t) return null;
  const y = new Date(); y.setDate(y.getDate() - 1);
  const streak = profile.daily.last === todayKey(y) ? profile.daily.streak + 1 : 1;
  return { day: ((streak - 1) % 7) + 1, coins: DAILY_REWARD[(streak - 1) % 7] };
}
export function claimDaily() {
  const d = checkDaily(); if (!d) return null;
  const y = new Date(); y.setDate(y.getDate() - 1);
  profile.daily.streak = profile.daily.last === todayKey(y) ? profile.daily.streak + 1 : 1;
  profile.daily.last = todayKey();
  profile.coins += d.coins;
  save();
  return d;
}

/* ---- pencapaian ---- */
export const ACHIEVEMENTS = [
  { id: "first_pull", name: "Tarikan Pertama", desc: "Ambil balok pertamamu", coins: 50 },
  { id: "first_win", name: "Menang Pertama", desc: "Menangkan satu pertandingan", coins: 100 },
  { id: "pulls100", name: "Tangan Terampil", desc: "Ambil 100 balok", coins: 200 },
  { id: "pulls1000", name: "Ahli Bongkar", desc: "Ambil 1.000 balok", coins: 1000 },
  { id: "tall24", name: "Pencakar Langit", desc: "Menara mencapai 24 lapis", coins: 250 },
  { id: "tall30", name: "Menara Babel", desc: "Menara mencapai 30 lapis", coins: 600 },
  { id: "solo20", name: "Fokus Penuh", desc: "Skor 20 di Latihan/Harian", coins: 300 },
  { id: "pvp1", name: "Duel Pertama", desc: "Menang melawan pemain online", coins: 150 },
  { id: "pvp10", name: "Penantang", desc: "10 kemenangan online", coins: 500 },
  { id: "world2", name: "Pelanggan Tetap", desc: "Buka tempat ke-2 di Karier", coins: 150 },
  { id: "world5", name: "Juara Kota", desc: "Selesaikan semua level Karier", coins: 1500 },
  { id: "stars60", name: "Bintang Lapangan", desc: "Kumpulkan 60 bintang", coins: 800 },
  { id: "gold", name: "Kelas Emas", desc: "Capai rating Emas", coins: 500 },
  { id: "collector", name: "Kolektor", desc: "Miliki 4 set balok", coins: 300 },
];
/** periksa pencapaian; kembalikan yang baru terbuka */
export function checkAch(): typeof ACHIEVEMENTS {
  const s = profile.stats, got: typeof ACHIEVEMENTS = [];
  const stars = Object.values(profile.stars).reduce((a, b) => a + b, 0);
  const ok: Record<string, boolean> = {
    first_pull: s.pulled >= 1, first_win: s.wins >= 1, pulls100: s.pulled >= 100, pulls1000: s.pulled >= 1000,
    tall24: s.maxHeight >= 24, tall30: s.maxHeight >= 30, solo20: s.bestSolo >= 20, pvp1: s.pvpWins >= 1, pvp10: s.pvpWins >= 10,
    world2: (profile.stars["1-6"] || 0) > 0, world5: (profile.stars["5-6"] || 0) > 0, stars60: stars >= 60,
    gold: profile.bestRating >= 1250, collector: profile.owned.blocks.length >= 4,
  };
  for (const a of ACHIEVEMENTS) if (ok[a.id] && !profile.ach[a.id]) { profile.ach[a.id] = Date.now(); profile.coins += a.coins; got.push(a); }
  if (got.length) save();
  return got;
}
