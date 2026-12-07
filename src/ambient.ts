/**
 * The ambient sound: a looping recording (the ocean, rain, a coffee shop…) to play while you work,
 * chosen in Settings or from its badge at the bottom right. Which sound and how loud are kept in
 * localStorage; the app starts paused, so nothing plays until you ask.
 *
 * A recording is fetched and decoded when it's chosen, and let go when another takes its place (the
 * two crossfade). It plays as a seamless loop: its end is crossfaded into its start (see bakeLoop),
 * so there's no gap or click where it wraps, and it's cut to two minutes at most, to keep what's
 * decoded small. A limiter after it keeps the loudest recordings from clipping.
 */
import { useSyncExternalStore } from "react";
import { SOUND_BY_ID, type AmbientSound } from "./ambientSounds";

export interface Ambient {
  /** The sound chosen, by id, or none. */
  sound: string | null;
  /** How loud, 0 to 1. */
  volume: number;
  /** Playing, or paused. Not kept: the app starts paused. */
  playing: boolean;
  /** The sound that couldn't be loaded, if the last one chosen couldn't. */
  failed: string | null;
}

export const DEFAULT_VOLUME = 0.7;
const KEY = "ambient-sound";

/** With a sound chosen: it starts playing. None stops it. */
export function chosen(state: Ambient, sound: string | null): Ambient {
  return { ...state, sound, playing: sound !== null, failed: null };
}

export const withVolume = (state: Ambient, volume: number): Ambient => ({ ...state, volume: Math.min(Math.max(volume, 0), 1) });

/** Played or paused; with no sound chosen, it stays paused. */
export const toggledPlaying = (state: Ambient): Ambient => ({ ...state, playing: !state.playing && state.sound !== null, failed: null });

/** The sound as kept: one that still exists, and a volume that's a number. */
export function parseAmbient(raw: string | null): Ambient {
  const state: Ambient = { sound: null, volume: DEFAULT_VOLUME, playing: false, failed: null };
  try {
    const kept = JSON.parse(raw ?? "null");
    if (typeof kept?.sound === "string" && SOUND_BY_ID.has(kept.sound)) state.sound = kept.sound;
    if (typeof kept?.volume === "number" && Number.isFinite(kept.volume)) state.volume = Math.min(Math.max(kept.volume, 0), 1);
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
    localStorage.setItem(KEY, JSON.stringify({ sound: next.sound, volume: next.volume }));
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
export const toggleAmbient = () => set(toggledPlaying(state));

type Voice = { gain: GainNode; source: AudioBufferSourceNode | null; gone: boolean };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const voices = new Map<string, Voice>();
let suspendTimer: ReturnType<typeof setTimeout> | undefined;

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

/** Brings what's heard in line with the state: the sound chosen, its volume, playing or paused. */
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
  clearTimeout(suspendTimer);
  if (state.playing) {
    void c.resume();
    m.gain.setTargetAtTime(MASTER, now, 0.15);
  } else {
    m.gain.setTargetAtTime(0, now, 0.1);
    // Paused, it stops working once it's faded out; its sound stays loaded to start again at once.
    suspendTimer = setTimeout(() => !state.playing && void c.suspend(), 1000);
  }
}

async function start(sound: AmbientSound) {
  const { ctx: c, master: m } = graph();
  const voice: Voice = { gain: c.createGain(), source: null, gone: false };
  voice.gain.gain.value = 0;
  voice.gain.connect(m);
  voices.set(sound.id, voice);
  try {
    const res = await fetch(`/sounds/${sound.file}`);
    if (!res.ok) throw new Error(`${res.status}`);
    const decoded = await c.decodeAudioData(await res.arrayBuffer());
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
