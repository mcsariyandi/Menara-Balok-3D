/* Chat room/pertandingan online (seperti Biliar 3D): pembersihan teks, sensor kata kasar sederhana,
   dan enkripsi ujung-ke-ujung. Tiap tamu bertukar kunci X25519 dengan tuan rumah; tuan rumah membagikan
   satu kunci grup (dibungkus kunci pasangan masing-masing). Pesan dienkripsi dengan kunci grup
   (XChaCha20-Poly1305), jadi broker MQTT publik tidak bisa membaca isinya. */
import { x25519 } from "@noble/curves/ed25519.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";

export const CHAT_MAX = 80;
export const QUICK_CHAT = 6; // frasa cepat chatQ1..chatQ6, diterjemahkan di HP penerima

// kata kasar umum (Indonesia, Jawa, Inggris, Spanyol, Portugis) — disamarkan jadi bintang
const BAD = [
  "anjing", "anjeng", "anjir", "bangsat", "bajingan", "kontol", "memek", "ngentot", "entot", "goblok", "goblog", "tolol", "bego",
  "babi", "asu", "jancok", "jancuk", "cok", "kampret", "keparat", "tai", "taik", "pantek", "puki", "lonte", "pelacur", "perek", "bacot",
  "fuck", "fck", "fuk", "shit", "bitch", "bastard", "dick", "cock", "pussy", "cunt", "asshole", "motherfucker", "nigger", "nigga", "retard", "whore", "slut",
  "puta", "puto", "mierda", "pendejo", "cabron", "cabrón", "caralho", "porra", "merda", "foda", "buceta",
];
const RE = new RegExp(`(^|[^\\p{L}])(${BAD.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^\\p{L}])`, "giu");

/** rapikan pesan: buang karakter kontrol, rapikan spasi, potong, sensor */
export function cleanChat(raw: unknown): string {
  let s = String(raw ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  s = Array.from(s).slice(0, CHAT_MAX).join("");
  return s.replace(RE, (_m, pre: string, w: string) => pre + "*".repeat(Array.from(w).length));
}

export const b64 = (u: Uint8Array) => { let s = ""; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
export const unb64 = (s: string) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const te = new TextEncoder(), tdc = new TextDecoder();

export function keyPair() { const kp = x25519.keygen(); return { sk: kp.secretKey, pub: b64(kp.publicKey) }; }
export const groupKey = () => randomBytes(32);

/** kunci bersama satu pasang (tuan rumah ↔ tamu) */
export function pairKey(sk: Uint8Array, peerPub: unknown, ctx: string): Uint8Array | null {
  if (typeof peerPub !== "string" || peerPub.length > 64) return null;
  try {
    const pk = unb64(peerPub);
    if (pk.length !== 32) return null;
    return sha256(new Uint8Array([...x25519.getSharedSecret(sk, pk), ...te.encode("menarabalok-chat|" + ctx)]));
  } catch { return null; }
}
export function seal(key: Uint8Array, obj: unknown): string {
  const nonce = randomBytes(24), ct = xchacha20poly1305(key, nonce).encrypt(te.encode(JSON.stringify(obj)));
  const out = new Uint8Array(24 + ct.length); out.set(nonce); out.set(ct, 24);
  return b64(out);
}
export function open(key: Uint8Array | null, e: unknown): any | null {
  if (!key || typeof e !== "string" || e.length > 1400) return null;
  try {
    const u = unb64(e); if (u.length < 24 + 16) return null;
    return JSON.parse(tdc.decode(xchacha20poly1305(key, u.slice(0, 24)).decrypt(u.slice(24))));
  } catch { return null; }
}
