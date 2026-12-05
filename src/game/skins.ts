/* Skin balok & meja. Semua varian kayu dibuat dari foto tekstur kayu ek asli (diffuse/normal/roughness 4K
   dari Poly Haven yang sudah diperkecil), lalu diwarnai ulang per piksel supaya serat kayunya tetap nyata.
   Permukaan meja non-kayu (kain felt, marmer, beton) dibuat prosedural lengkap dengan normal map. */
import * as THREE from "three";

export type BlockSet = {
  id: string; name: string; price: number; rarity: "Biasa" | "Langka" | "Epik" | "Legendaris";
  tint: (r: number, g: number, b: number) => [number, number, number];
  rough: number; clearcoat: number; paint?: string[]; desc: string;
};
export type TableSkin = { id: string; name: string; price: number; rarity: BlockSet["rarity"]; kind: "wood" | "felt" | "marble" | "concrete"; tint?: BlockSet["tint"]; rough: number; clearcoat: number; desc: string };

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

export const BLOCK_SETS: BlockSet[] = [
  { id: "oak", name: "Ek Alami", price: 0, rarity: "Biasa", rough: 1, clearcoat: 0, desc: "Kayu ek berminyak, serat hangat.", tint: (r, g, b) => [r, g, b] },
  { id: "maple", name: "Maple Pucat", price: 300, rarity: "Biasa", rough: 0.95, clearcoat: 0.05, desc: "Kayu terang, halus, khas set turnamen.",
    tint: (r, g, b) => { const l = lum(r, g, b); return [255 - (255 - (r * 0.55 + l * 0.45)) * 0.5, 255 - (255 - (g * 0.55 + l * 0.45)) * 0.52, 255 - (255 - (b * 0.6 + l * 0.4)) * 0.6]; } },
  { id: "cherry", name: "Ceri", price: 500, rarity: "Langka", rough: 0.85, clearcoat: 0.2, desc: "Kemerahan, dipernis tipis.",
    tint: (r, g, b) => [Math.pow(r / 255, 1.15) * 255 * 1.02, Math.pow(g / 255, 1.35) * 255 * 0.78, Math.pow(b / 255, 1.4) * 255 * 0.62] },
  { id: "white", name: "Kayu Putih", price: 600, rarity: "Langka", rough: 0.95, clearcoat: 0, desc: "Whitewash bergaya Skandinavia.",
    tint: (r, g, b) => { const l = lum(r, g, b); const k = 0.62; return [l * (1 - k) + 236 * k, l * (1 - k) + 232 * k, l * (1 - k) + 224 * k]; } },
  { id: "walnut", name: "Walnut", price: 800, rarity: "Epik", rough: 0.8, clearcoat: 0.25, desc: "Cokelat tua yang mewah.",
    tint: (r, g, b) => { const k = Math.pow(lum(r, g, b) / 150, 1.35); return [112 * k, 80 * k, 60 * k]; } },
  { id: "rainbow", name: "Pelangi", price: 1200, rarity: "Epik", rough: 0.75, clearcoat: 0.35, desc: "Setiap balok dicat warna berbeda, serat tetap terlihat.",
    paint: ["#d8443a", "#ef8b2c", "#f0c93a", "#4fae5a", "#2f86c9", "#7b56c2", "#e7e2d6"],
    tint: (r, g, b) => { const l = lum(r, g, b); const k = 0.5; return [l * (1 - k) + 250 * k, l * (1 - k) + 246 * k, l * (1 - k) + 238 * k]; } },
  { id: "ebony", name: "Eboni Pernis", price: 1500, rarity: "Legendaris", rough: 0.55, clearcoat: 0.8, desc: "Hitam pekat berkilau, serat samar.",
    tint: (r, g, b) => { const l = lum(r, g, b) / 255; return [Math.pow(l, 2.4) * 120 + 8, Math.pow(l, 2.4) * 96 + 6, Math.pow(l, 2.4) * 82 + 6]; } },
];

export const TABLES: TableSkin[] = [
  { id: "walnut", name: "Meja Walnut", price: 0, rarity: "Biasa", kind: "wood", rough: 0.72, clearcoat: 0.3, desc: "Papan kayu gelap berpernis.",
    tint: (r, g, b) => { const k = Math.pow(lum(r, g, b) / 150, 1.5); return [86 * k, 58 * k, 42 * k]; } },
  { id: "oak", name: "Meja Ek", price: 200, rarity: "Biasa", kind: "wood", rough: 0.8, clearcoat: 0.1, desc: "Papan ek terang.", tint: (r, g, b) => [r * 0.92, g * 0.9, b * 0.88] },
  { id: "felt", name: "Kain Hijau", price: 400, rarity: "Langka", kind: "felt", rough: 1, clearcoat: 0, desc: "Kain meja permainan." },
  { id: "concrete", name: "Beton", price: 500, rarity: "Langka", kind: "concrete", rough: 0.9, clearcoat: 0, desc: "Beton halus gaya industrial." },
  { id: "marble", name: "Marmer Carrara", price: 1000, rarity: "Epik", kind: "marble", rough: 0.25, clearcoat: 0.6, desc: "Marmer putih berurat abu-abu." },
];

export const blockSetById = (id: string) => BLOCK_SETS.find((s) => s.id === id) || BLOCK_SETS[0];
export const tableById = (id: string) => TABLES.find((s) => s.id === id) || TABLES[0];

/* ---------------- pemuat gambar ---------------- */
const imgCache = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(url: string) {
  let p = imgCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    imgCache.set(url, p);
  }
  return p;
}
export const texUrl = (name: string) => `./tex/${name}`;

/** gambar diffuse kayu ek yang diwarnai ulang (canvas) */
const tintCache = new Map<string, HTMLCanvasElement>();
export async function tintedWood(tint: BlockSet["tint"], key: string, size: number): Promise<HTMLCanvasElement> {
  const k = key + "|" + size;
  const have = tintCache.get(k); if (have) return have;
  const img = await loadImage(texUrl(size > 1024 ? "oak_diff_2k.jpg" : "oak_diff_1k.jpg"));
  const c = document.createElement("canvas"); c.width = c.height = size;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, size, size);
  if (key !== "oak") {
    const d = x.getImageData(0, 0, size, size), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const t = tint(a[i], a[i + 1], a[i + 2]); a[i] = clamp(t[0]); a[i + 1] = clamp(t[1]); a[i + 2] = clamp(t[2]); }
    x.putImageData(d, 0, 0);
  }
  tintCache.set(k, c);
  return c;
}

/* ---------------- tekstur prosedural meja ---------------- */
function hash(x: number, y: number, s: number) { let h = x * 374761393 + y * 668265263 + s * 974634; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x: number, y: number, s: number, period: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (a: number) => ((a % period) + period) % period;
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, oct: number, s: number, base: number) {
  let t = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { t += vnoise(x * f, y * f, s + i * 17, base * f) * amp; f *= 2; amp *= 0.5; }
  return t;
}
/** peta tinggi → normal map (canvas) */
function heightToNormal(h: Float32Array, n: number, strength: number) {
  const c = document.createElement("canvas"); c.width = c.height = n;
  const x = c.getContext("2d")!, d = x.createImageData(n, n), a = d.data;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const l = h[j * n + ((i - 1 + n) % n)], r = h[j * n + ((i + 1) % n)], u = h[((j - 1 + n) % n) * n + i], dn = h[((j + 1) % n) * n + i];
    let nx = (l - r) * strength, ny = (dn - u) * strength, nz = 1; const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    const k = (j * n + i) * 4; a[k] = (nx * 0.5 + 0.5) * 255; a[k + 1] = (ny * 0.5 + 0.5) * 255; a[k + 2] = (nz * 0.5 + 0.5) * 255; a[k + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}
export function proceduralTable(kind: TableSkin["kind"], n = 512): { map: HTMLCanvasElement; normal: HTMLCanvasElement } {
  const c = document.createElement("canvas"); c.width = c.height = n;
  const x = c.getContext("2d")!, d = x.createImageData(n, n), a = d.data;
  const h = new Float32Array(n * n);
  const B = 8; // periode noise (agar mulus berulang)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (i / n) * B, v = (j / n) * B, k = (j * n + i) * 4;
    let r = 0, g = 0, b = 0, hh = 0;
    if (kind === "felt") {
      const fine = hash(i, j, 3), f2 = fbm(u * 4, v * 4, 3, 11, B * 4), blot = fbm(u, v, 4, 5, B);
      hh = fine * 0.6 + f2 * 0.4;
      const t = 0.82 + blot * 0.22 + (fine - 0.5) * 0.12;
      r = 22 * t; g = 92 * t; b = 58 * t;
    } else if (kind === "concrete") {
      const big = fbm(u, v, 5, 21, B), fine = hash(i, j, 9), pit = hash(i >> 1, j >> 1, 4) > 0.996 ? -0.35 : 0;
      hh = big * 0.5 + fine * 0.35 + pit;
      const t = 0.62 + big * 0.42 + (fine - 0.5) * 0.08 + pit * 0.5;
      r = 168 * t; g = 165 * t; b = 158 * t;
    } else {
      // marmer: urat dari sinus yang dibelokkan fbm
      const w = fbm(u * 0.7, v * 0.7, 6, 31, B * 0.7);
      const vein = Math.abs(Math.sin((u * 0.9 + v * 0.35) * 1.2 + w * 7.5));
      const thin = Math.pow(1 - vein, 9), soft = Math.pow(1 - vein, 2.2) * 0.25;
      const cloud = fbm(u * 2, v * 2, 4, 41, B * 2);
      const t = 0.93 + cloud * 0.07 - thin * 0.45 - soft * 0.25;
      r = 236 * t; g = 236 * t; b = 234 * t + thin * 6;
      hh = cloud * 0.05;
    }
    a[k] = clamp(r); a[k + 1] = clamp(g); a[k + 2] = clamp(b); a[k + 3] = 255;
    h[j * n + i] = hh;
  }
  x.putImageData(d, 0, 0);
  return { map: c, normal: heightToNormal(h, n, kind === "felt" ? 1.6 : kind === "concrete" ? 2.2 : 0.4) };
}

/** gambar pratinjau toko: potongan tekstur asli (bukan ikon) */
export async function previewBlock(set: BlockSet, w = 240, h = 96): Promise<string> {
  const tex = await tintedWood(set.tint, set.id, 1024);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d")!;
  const draw = (y: number, hh: number, color?: string, dark = 1) => {
    x.save();
    x.beginPath(); (x as any).roundRect ? (x as any).roundRect(10, y, w - 20, hh, 4) : x.rect(10, y, w - 20, hh); x.clip();
    x.drawImage(tex, 120, 300 + y * 3, 520, hh * 4.2, 10, y, w - 20, hh);
    if (color) { x.globalCompositeOperation = "multiply"; x.fillStyle = color; x.fillRect(10, y, w - 20, hh); x.globalCompositeOperation = "source-over"; }
    const g = x.createLinearGradient(0, y, 0, y + hh); g.addColorStop(0, `rgba(255,255,255,${0.18 + set.clearcoat * 0.2})`); g.addColorStop(0.3, "rgba(255,255,255,0)"); g.addColorStop(1, `rgba(0,0,0,${0.35 * dark})`);
    x.fillStyle = g; x.fillRect(10, y, w - 20, hh);
    x.restore();
  };
  const p = set.paint;
  draw(8, 24, p ? p[0] : undefined); draw(36, 24, p ? p[3] : undefined); draw(64, 24, p ? p[4] : undefined);
  return c.toDataURL("image/jpeg", 0.85);
}
export async function previewTable(t: TableSkin, w = 240, h = 96): Promise<string> {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d")!;
  if (t.kind === "wood") { const tex = await tintedWood(t.tint!, "table-" + t.id, 1024); x.drawImage(tex, 0, 200, 1024, 410, 0, 0, w, h); }
  else { const p = proceduralTable(t.kind, 256); x.drawImage(p.map, 0, 0, 256, 102, 0, 0, w, h); }
  const g = x.createRadialGradient(w * 0.4, h * 0.3, 10, w / 2, h / 2, w * 0.7); g.addColorStop(0, `rgba(255,240,220,${0.15 + t.clearcoat * 0.2})`); g.addColorStop(1, "rgba(0,0,0,0.45)");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.85);
}

export function canvasTex(c: HTMLCanvasElement, color: boolean, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
