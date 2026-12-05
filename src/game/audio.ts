/* Suara prosedural (tanpa file): ketukan kayu, gesekan balok, robohnya menara, nada UI, dan musik latar. */
import { Music } from "./music";
let ctx: AudioContext | null = null;
let musicGain: GainNode | null = null;
export const music = new Music();
if (typeof window !== "undefined") (window as any).__music = music;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let rub: { src: AudioBufferSourceNode; gain: GainNode; filt: BiquadFilterNode } | null = null;
export const audioSettings = { sfx: 0.9, music: 0.35, vibrate: true };
/** volume musik 0..1 (0 = mati) */
export function setMusicVolume(v: number) {
  audioSettings.music = v;
  if (musicGain && ctx) musicGain.gain.setTargetAtTime(v * 1.4, ctx.currentTime, 0.1);
  music.setVolume(v);
}

function ac() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 1; master.connect(ctx.destination);
      musicGain = ctx.createGain(); musicGain.gain.value = audioSettings.music * 1.4; musicGain.connect(ctx.destination);
      music.attach(ctx, musicGain);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { return null; }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
export function unlockAudio() { ac(); }

let lastKnock = 0, knocks = 0;
/** ketukan kayu: v = kekuatan benturan (cm/dtk), pan -1..1 */
export function knock(v: number, pan = 0) {
  const c = ac(); if (!c || !master || audioSettings.sfx <= 0) return;
  const now = c.currentTime;
  if (now - lastKnock > 0.05) knocks = 0;
  if (++knocks > 6) return; // batasi saat menara roboh
  lastKnock = now;
  const vol = Math.min(1, Math.pow(v / 160, 0.8)) * audioSettings.sfx * 0.9;
  if (vol < 0.02) return;
  const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(master);
  // badan suara: dua mode resonansi kayu
  const f0 = 520 + Math.random() * 420;
  for (const [f, a, d] of [[f0, 0.55, 0.07], [f0 * 2.7, 0.25, 0.035]] as const) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(vol * a, now); g.gain.exponentialRampToValueAtTime(0.0005, now + d);
    o.connect(g); g.connect(p); o.start(now); o.stop(now + d + 0.02);
  }
  // klik serat
  const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
  n.buffer = noiseBuf; nf.type = "bandpass"; nf.frequency.value = 2400 + Math.random() * 1500; nf.Q.value = 1.4;
  ng.gain.setValueAtTime(vol * 0.7, now); ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.03);
  n.connect(nf); nf.connect(ng); ng.connect(p); n.start(now, Math.random() * 1.2, 0.05);
}

/** gesekan kayu saat balok benar-benar bergeser (speed cm/dtk). Balok yang macet tidak bersuara. */
export function rubbing(speed: number, _strain: number) {
  const c = ac(); if (!c || !master) return;
  if (!rub) {
    const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const filt = c.createBiquadFilter(); filt.type = "bandpass"; filt.Q.value = 1.6;
    const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 900;
    const gain = c.createGain(); gain.gain.value = 0;
    src.connect(hp); hp.connect(filt); filt.connect(gain); gain.connect(master); src.start();
    rub = { src, gain, filt };
  }
  const moving = speed > 0.6 ? Math.min(1, (speed - 0.6) / 12) : 0;
  rub.gain.gain.setTargetAtTime(moving * 0.11 * audioSettings.sfx, c.currentTime, 0.05);
  rub.filt.frequency.setTargetAtTime(1700 + speed * 45, c.currentTime, 0.06);
}
export function stopRub() { if (rub && ctx) rub.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }

function tone(freqs: number[], dur: number, type: OscillatorType = "triangle", vol = 0.18, gap = 0.11) {
  const c = ac(); if (!c || !master || audioSettings.sfx <= 0) return;
  const now = c.currentTime;
  freqs.forEach((f, i) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f;
    const t = now + i * gap;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * audioSettings.sfx, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master!); o.start(t); o.stop(t + dur + 0.05);
  });
}
export const sfx = {
  click: () => tone([880], 0.08, "sine", 0.08),
  select: () => tone([660, 990], 0.1, "sine", 0.08, 0.05),
  place: () => knock(120),
  turn: () => tone([523, 659], 0.18, "sine", 0.1, 0.09),
  win: () => tone([523, 659, 784, 1047], 0.35, "triangle", 0.16),
  lose: () => tone([392, 330, 262], 0.45, "triangle", 0.14, 0.16),
  coin: () => tone([1319, 1760], 0.12, "square", 0.05, 0.06),
  error: () => tone([220, 196], 0.14, "square", 0.05, 0.07),
};

export function vibrate(ms: number) {
  if (!audioSettings.vibrate) return;
  try {
    const b = (window as any).AndroidBridge;
    if (b?.vibrate) b.vibrate(ms); else navigator.vibrate?.(ms);
  } catch { /* abaikan */ }
}
