/**
 * The ambient sound: a looping recording (the ocean, the wind, a café…) or noise to play
 * while you work, chosen in Settings or from its badge at the bottom right, with binaural beats
 * under it if you like. Which sound, which beat and how loud are kept in localStorage; the app
 * starts paused, so nothing plays until you ask.
 *
 * A recording is fetched and decoded when it's chosen, and let go when another takes its place (the
 * two crossfade) or once it's been paused a couple of minutes (decoded, a loop takes some 40 MB). It plays as a seamless loop: its end is crossfaded into its start (see bakeLoop),
 * so there's no gap or click where it wraps, and it's cut to two minutes at most, to keep what's
 * decoded small. White, pink and brown noise are made the same way from half a minute of noise. A limiter after them
 * keeps the loudest recordings from clipping.
 *
 * Binaural beats are two steady tones, one in each ear, a few hertz apart: through headphones the
 * difference is heard as a slow pulse. They play quietly under the sound while one is chosen.
 */
import { useSyncExternalStore } from "react";
import { SOUND_BY_ID, type AmbientSound } from "./ambientSounds";

export interface Ambient {
  /** The sound chosen, by id, or none. */
  sound: string | null;
  /** How loud, 0 to 1. */
  volume: number;
  /** The binaural beat under the sound, in hertz (one of BEATS), or none. */
  beat: number | null;
  /** Playing, or paused. Not kept: the app starts paused. */
  playing: boolean;
  /** The sound that couldn't be loaded, if the last one chosen couldn't. */
  failed: string | null;
}

export const DEFAULT_VOLUME = 0.7;
/** The beats to choose from, in hertz. */
export const BEATS = [6, 10, 16, 40];
const KEY = "ambient-sound";

/** With a sound chosen: it starts playing. None stops it. */
export function chosen(state: Ambient, sound: string | null): Ambient {
  return { ...state, sound, playing: sound !== null, failed: null };
}

export const withVolume = (state: Ambient, volume: number): Ambient => ({ ...state, volume: Math.min(Math.max(volume, 0), 1) });

export const withBeat = (state: Ambient, beat: number | null): Ambient => ({ ...state, beat: beat !== null && BEATS.includes(beat) ? beat : null });

/** Played or paused; with no sound chosen, it stays paused. */
export const toggledPlaying = (state: Ambient): Ambient => ({ ...state, playing: !state.playing && state.sound !== null, failed: null });

/** The sound as kept: one that still exists, a volume that's a number, and a beat still offered. */
export function parseAmbient(raw: string | null): Ambient {
  const state: Ambient = { sound: null, volume: DEFAULT_VOLUME, beat: null, playing: false, failed: null };
  try {
    const kept = JSON.parse(raw ?? "null");
    if (typeof kept?.sound === "string" && SOUND_BY_ID.has(kept.sound)) state.sound = kept.sound;
    if (typeof kept?.volume === "number" && Number.isFinite(kept.volume)) state.volume = Math.min(Math.max(kept.volume, 0), 1);
    if (BEATS.includes(kept?.beat)) state.beat = kept.beat;
  } catch {
    // Unreadable: no sound chosen.
  }
  return state;
}

/** How long the crossfade where a loop wraps is. */
export const LOOP_FADE_S = 1;
/** The longest loop played; a longer recording is cut there. */
export const MAX_LOOP_S = 120;

/** How much of a recording `samples` long the loop takes, and how long its crossfade is. */
export function loopPlan(samples: number, sampleRate: number): { length: number; fade: number } {
  const fade = Math.min(Math.round(LOOP_FADE_S * sampleRate), Math.floor(samples / 4));
  const used = Math.min(samples, Math.round(MAX_LOOP_S * sampleRate) + fade);
  return { length: used - fade, fade };
}

/**
 * One channel of a seamless loop, written into `output` (as long as loopPlan says): the recording
 * up to the crossfade, its start faded in under the stretch after that fading out (equal power, so
 * it doesn't dip), so the loop's end runs straight into its start.
 */
export function bakeLoop(input: Float32Array, output: Float32Array, fade: number) {
  const length = output.length;
  for (let i = 0; i < fade; i++) {
    const t = ((i + 0.5) / fade) * (Math.PI / 2);
    output[i] = input[i] * Math.sin(t) + input[length + i] * Math.cos(t);
  }
  output.set(input.subarray(fade, length), fade);
}

/** How long a noise loop is, before its crossfade. */
export const NOISE_S = 30;
/** Noise's level as made: its RMS in each channel. */
export const NOISE_RMS = 0.1;

export type NoiseColor = "white" | "pink" | "brown";

/**
 * One channel of noise, `length` samples at 44.1 kHz, from a seeded generator (a different seed in
 * each ear, so it sounds wide rather than inside your head). White has the same power at every
 * frequency. Pink goes through Paul Kellet's filter, which takes 3 dB off each octave up; brown is
 * white noise summed up, which takes 6 dB off each octave up, leaking a little so it doesn't drift.
 * Leveled to NOISE_RMS, with no DC offset.
 */
export function makeNoise(color: NoiseColor, length: number, seed: number): Float32Array {
  let s = seed | 0;
  const white = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1;
  };
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  const brown = () => (b0 = 0.995 * b0 + white() * 0.1);
  const pink = () => {
    const w = white();
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    return p;
  };
  const next = color === "pink" ? pink : color === "brown" ? brown : white;
  // The filter settles before the noise is kept, so its start isn't quieter than the rest.
  for (let i = 0; i < 8192; i++) next();
  const out = new Float32Array(length);
  let sum = 0;
  for (let i = 0; i < length; i++) sum += out[i] = next();
  const mean = sum / (length || 1);
  let square = 0;
  for (let i = 0; i < length; i++) square += (out[i] -= mean) ** 2;
  const scale = NOISE_RMS / Math.sqrt(square / (length || 1) || 1);
  for (let i = 0; i < length; i++) out[i] *= scale;
  return out;
}

/** The tone the beats are made around, in hertz: low enough not to tire, high enough to beat clearly. */
export const CARRIER_HZ = 250;
/** The tones in the left and right ear for a beat. */
export const beatTones = (beat: number): [number, number] => [CARRIER_HZ - beat / 2, CARRIER_HZ + beat / 2];
/** Each tone's amplitude, before the volume: about -33 LUFS, 6 LU under the sounds, as ambient.test.ts measures. */
export const BEAT_AMP = 0.0248;

/** How loud it is at full volume: the recordings are leveled to about -27 LUFS, and this brings them up 6 dB. */
const MASTER = 2;
/** A sound's gain at a volume: squared, so the slider's middle sounds like the middle. */
const level = (sound: AmbientSound, volume: number) => sound.gain * volume * volume;

function readKept(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let state = parseAmbient(readKept());
const listeners = new Set<() => void>();

function set(next: Ambient) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ sound: next.sound, volume: next.volume, beat: next.beat }));
  } catch {
    // Not kept; it still plays.
  }
  for (const l of listeners) l();
  play();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useAmbient = () => useSyncExternalStore(subscribe, () => state);
export const chooseAmbient = (sound: string | null) => set(chosen(state, sound));
export const setAmbientVolume = (volume: number) => set(withVolume(state, volume));
export const setAmbientBeat = (beat: number | null) => set(withBeat(state, beat));
export const toggleAmbient = () => set(toggledPlaying(state));

type Voice = { gain: GainNode; source: AudioBufferSourceNode | null; gone: boolean };

type Beats = { left: OscillatorNode; right: OscillatorNode; gain: GainNode };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const voices = new Map<string, Voice>();
let beats: Beats | null = null;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;

/** How long a paused sound stays loaded, to start again at once, before it's let go. */
const RELEASE_MS = 2 * 60_000;

/** The audio graph, made on the first play (from a click, so it may start): the sound, then a limiter. */
function graph(): { ctx: AudioContext; master: GainNode } {
  if (!ctx || !master) {
    // At the recordings' rate, so they aren't resampled as they decode.
    const c = new AudioContext({ sampleRate: 44100 });
    const m = c.createGain();
    m.gain.value = 0;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    m.connect(limiter).connect(c.destination);
    // Asleep and woken, the Mac can leave it stopped: start it again while it should play.
    c.onstatechange = () => {
      if (state.playing && c.state !== "running" && c.state !== "closed") void c.resume();
    };
    ctx = c;
    master = m;
  }
  return { ctx, master };
}

/** Brings what's heard in line with the state: the sound chosen, its beat, its volume, playing or paused. */
function play() {
  if (!ctx && !state.playing) return;
  const { ctx: c, master: m } = graph();
  const now = c.currentTime;
  for (const [id, voice] of voices) if (id !== state.sound) stop(id, voice);
  const sound = state.sound ? SOUND_BY_ID.get(state.sound) : undefined;
  if (sound) {
    const voice = voices.get(sound.id);
    // One that couldn't be played waits until it's chosen or played again.
    if (!voice) {
      if (state.failed !== sound.id) void start(sound);
    }
    // While it loads it waits at silence, and fades in once it's ready.
    else if (voice.source) voice.gain.gain.setTargetAtTime(level(sound, state.volume), now, 0.03);
  }
  playBeats(c, m, sound && state.failed !== sound.id ? state.beat : null);
  clearTimeout(suspendTimer);
  clearTimeout(releaseTimer);
  if (state.playing) {
    void c.resume();
    m.gain.setTargetAtTime(MASTER, now, 0.15);
  } else {
    m.gain.setTargetAtTime(0, now, 0.1);
    // Paused, it stops working once it's faded out; its sound stays loaded for a while to start
    // again at once, then it's let go and loads again when played.
    suspendTimer = setTimeout(() => !state.playing && void c.suspend(), 1000);
    releaseTimer = setTimeout(() => {
      if (!state.playing) for (const [id, voice] of voices) stop(id, voice);
    }, RELEASE_MS);
  }
}

/** The beat's two tones, started, retuned or faded out and let go. */
function playBeats(c: AudioContext, m: GainNode, beat: number | null) {
  const now = c.currentTime;
  if (beat === null) {
    if (!beats) return;
    const gone = beats;
    beats = null;
    gone.gain.gain.setTargetAtTime(0, now, 0.15);
    setTimeout(() => {
      gone.left.stop();
      gone.right.stop();
      gone.gain.disconnect();
    }, 1000);
    return;
  }
  const [left, right] = beatTones(beat);
  if (!beats) {
    const gain = c.createGain();
    gain.gain.value = 0;
    const both = c.createChannelMerger(2);
    const tone = (hz: number, ear: number) => {
      const osc = c.createOscillator();
      osc.frequency.value = hz;
      osc.connect(both, 0, ear);
      osc.start();
      return osc;
    };
    beats = { left: tone(left, 0), right: tone(right, 1), gain };
    both.connect(gain).connect(m);
  } else {
    beats.left.frequency.setTargetAtTime(left, now, 0.2);
    beats.right.frequency.setTargetAtTime(right, now, 0.2);
  }
  beats.gain.gain.setTargetAtTime(BEAT_AMP * state.volume * state.volume, now, 0.3);
}

/** A sound's audio: the recording, decoded, or the noise, made. */
async function load(c: AudioContext, sound: AmbientSound): Promise<AudioBuffer> {
  if ("noise" in sound) {
    const buffer = c.createBuffer(2, Math.round((NOISE_S + LOOP_FADE_S) * c.sampleRate), c.sampleRate);
    for (let ch = 0; ch < 2; ch++) buffer.getChannelData(ch).set(makeNoise(sound.noise, buffer.length, ch + 1));
    return buffer;
  }
  const res = await fetch(`/sounds/${sound.file}`);
  if (!res.ok) throw new Error(`${res.status}`);
  return c.decodeAudioData(await res.arrayBuffer());
}

async function start(sound: AmbientSound) {
  const { ctx: c, master: m } = graph();
  const voice: Voice = { gain: c.createGain(), source: null, gone: false };
  voice.gain.gain.value = 0;
  voice.gain.connect(m);
  voices.set(sound.id, voice);
  try {
    const decoded = await load(c, sound);
    if (voice.gone) return;
    const { length, fade } = loopPlan(decoded.length, decoded.sampleRate);
    const buffer = c.createBuffer(decoded.numberOfChannels, length, decoded.sampleRate);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) bakeLoop(decoded.getChannelData(ch), buffer.getChannelData(ch), fade);
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(voice.gain);
    source.start();
    voice.source = source;
    voice.gain.gain.setTargetAtTime(level(sound, state.volume), c.currentTime, 0.3);
  } catch {
    if (voice.gone) return;
    voices.delete(sound.id);
    voice.gain.disconnect();
    set({ ...state, playing: false, failed: sound.id });
  }
}

/** Fades a sound out and lets it go. */
function stop(id: string, voice: Voice) {
  voices.delete(id);
  voice.gone = true;
  if (!ctx) return;
  voice.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
  setTimeout(() => {
    voice.source?.stop();
    voice.source?.disconnect();
    voice.gain.disconnect();
  }, 1000);
}
