import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  BEAT_AMP,
  bakeLoop,
  beatTones,
  BEATS,
  chosen,
  DEFAULT_VOLUME,
  loopPlan,
  makeNoise,
  MAX_LOOP_S,
  NOISE_RMS,
  parseAmbient,
  toggledPlaying,
  withBeat,
  withVolume,
  type Ambient,
} from "./ambient";
import { AMBIENT_SOUNDS, SOUND_BY_ID, SOUND_GROUPS } from "./ambientSounds";

const state = (o: Partial<Ambient> = {}): Ambient => ({ sound: null, volume: DEFAULT_VOLUME, beat: null, playing: false, failed: null, ...o });

describe("ambient sound", () => {
  it("plays a sound when it's picked", () => {
    expect(chosen(state(), "rain")).toEqual(state({ sound: "rain", playing: true }));
  });

  it("plays the sound picked again while paused", () => {
    expect(chosen(state({ sound: "rain" }), "rain").playing).toBe(true);
  });

  it("stops when None is picked", () => {
    expect(chosen(state({ sound: "rain", playing: true }), null)).toEqual(state());
  });

  it("forgets a failure once another sound is picked", () => {
    expect(chosen(state({ failed: "rain" }), "ocean").failed).toBeNull();
  });

  it("pauses and plays", () => {
    expect(toggledPlaying(state({ sound: "rain", playing: true })).playing).toBe(false);
    expect(toggledPlaying(state({ sound: "rain" })).playing).toBe(true);
  });

  it("stays paused with no sound picked", () => {
    expect(toggledPlaying(state()).playing).toBe(false);
  });

  it("keeps the volume between 0 and 1", () => {
    expect(withVolume(state(), 1.4).volume).toBe(1);
    expect(withVolume(state(), -1).volume).toBe(0);
    expect(withVolume(state(), 0.25).volume).toBe(0.25);
  });

  it("reads the sound, volume and beat kept, and starts paused", () => {
    expect(parseAmbient(JSON.stringify({ sound: "ocean", volume: 0.4, beat: 10, playing: true }))).toEqual(state({ sound: "ocean", volume: 0.4, beat: 10 }));
  });

  it("drops a sound that no longer exists, a volume that isn't a number and a beat not offered", () => {
    expect(parseAmbient(JSON.stringify({ sound: "whale-song", volume: "loud", beat: 7 }))).toEqual(state());
  });

  it("takes a beat that's offered, and none for any other", () => {
    expect(withBeat(state(), 16).beat).toBe(16);
    expect(withBeat(state({ beat: 16 }), 3).beat).toBeNull();
    expect(withBeat(state({ beat: 16 }), null).beat).toBeNull();
  });

  it("keeps the beat when another sound is picked", () => {
    expect(chosen(state({ sound: "rain", beat: 10 }), "pink-noise").beat).toBe(10);
  });

  it("starts with no sound from nothing kept or something unreadable", () => {
    expect(parseAmbient(null)).toEqual(state());
    expect(parseAmbient("{oops")).toEqual(state());
  });

  it("has distinct ids, and plays each file in public/sounds once", () => {
    const ids = AMBIENT_SOUNDS.map((s) => s.id);
    const files = AMBIENT_SOUNDS.flatMap((s) => ("file" in s ? [s.file] : []));
    const onDisk = readdirSync(new URL("../public/sounds", import.meta.url)).filter((f) => f.endsWith(".m4a"));

    expect(new Set(ids).size).toBe(ids.length);
    expect([...files].sort()).toEqual(onDisk.sort());
  });

  it("names each version of a sound that has more than one, each differently", () => {
    for (const { versions } of SOUND_GROUPS.filter((g) => g.versions.length > 1)) {
      expect(new Set(versions.map((v) => v.version).filter(Boolean)).size).toBe(versions.length);
    }
  });

  it("offers each sound once, its versions together, in the order listed", () => {
    expect(SOUND_GROUPS.map((g) => g.name)).toEqual([...new Set(AMBIENT_SOUNDS.map((s) => s.name))]);
    expect(SOUND_GROUPS.flatMap((g) => g.versions)).toEqual(AMBIENT_SOUNDS);
  });
});

const RATE = 44100;

/** A biquad filter, as BS.1770 gives its stages. */
function biquad(x: Float32Array, b: number[], a: number[]) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2) / a[0];
    [x2, x1, y2, y1] = [x1, x[i], y1, v];
    y[i] = v;
  }
  return y;
}

/** Loudness in LUFS (ITU BS.1770, ungated, so for steady sounds): K-weighted, summed over the channels, its first second left out. */
function lufs(channels: Float32Array[]) {
  const shelf = (x: Float32Array) => {
    const A = 10 ** (4 / 40), w = (2 * Math.PI * 1500) / RATE, al = Math.sin(w) / Math.SQRT2, c = Math.cos(w), r = 2 * Math.sqrt(A) * al;
    return biquad(x, [A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r)], [A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r]);
  };
  const highPass = (x: Float32Array) => {
    const w = (2 * Math.PI * 38) / RATE, al = Math.sin(w), c = Math.cos(w);
    return biquad(x, [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]);
  };
  const power = channels.reduce((sum, ch) => {
    const k = highPass(shelf(ch)).subarray(RATE);
    return sum + k.reduce((m, v) => m + v * v, 0) / k.length;
  }, 0);
  return -0.691 + 10 * Math.log10(power);
}

/** The power in the octave around `hz`, in dB. */
function octave(x: Float32Array, hz: number) {
  const w = (2 * Math.PI * hz) / RATE, al = Math.sin(w) / (2 * Math.SQRT2), c = Math.cos(w);
  const y = biquad(x, [al, 0, -al], [1 + al, -2 * c, 1 - al]).subarray(RATE);
  return 10 * Math.log10(y.reduce((m, v) => m + v * v, 0) / y.length);
}

describe.each([
  { color: "white", id: "white-noise", slope: 3 },
  { color: "pink", id: "pink-noise", slope: 0 },
  { color: "brown", id: "brown-noise", slope: -3 },
] as const)("$color noise", ({ color, id, slope }) => {
  const left = makeNoise(color, 10 * RATE, 1);
  const right = makeNoise(color, 10 * RATE, 2);

  it("is made at its level, with no offset", () => {
    const mean = left.reduce((s, v) => s + v, 0) / left.length;
    const rms = Math.sqrt(left.reduce((s, v) => s + v * v, 0) / left.length);

    expect(Math.abs(mean)).toBeLessThan(1e-6);
    expect(rms).toBeCloseTo(NOISE_RMS, 6);
  });

  it("is the same from the same seed", () => {
    expect(makeNoise(color, 1000, 1)).toEqual(makeNoise(color, 1000, 1));
  });

  it("is different in each ear", () => {
    const corr = left.reduce((s, v, i) => s + v * right[i], 0) / (left.length * NOISE_RMS ** 2);

    expect(Math.abs(corr)).toBeLessThan(0.05);
  });

  it(`changes by ${slope} dB an octave, from 250 Hz to 2 kHz`, () => {
    const perOctave = (octave(left, 2000) - octave(left, 250)) / 3;

    expect(Math.abs(perOctave - slope)).toBeLessThan(0.5);
  });

  it("is as loud as the recordings, about -27 LUFS", () => {
    const gain = SOUND_BY_ID.get(id)!.gain;

    expect(lufs([left.map((v) => v * gain), right.map((v) => v * gain)])).toBeCloseTo(-27, 0);
  });
});

describe("binaural beats", () => {
  it("puts a tone in each ear, the beat apart, around the carrier", () => {
    for (const beat of BEATS) {
      const [left, right] = beatTones(beat);

      expect(right - left).toBe(beat);
      expect((left + right) / 2).toBe(250);
    }
  });

  it("plays 6 LU under the sounds, about -33 LUFS", () => {
    const tone = (hz: number) => Float32Array.from({ length: 5 * RATE }, (_, i) => BEAT_AMP * Math.sin((2 * Math.PI * hz * i) / RATE));
    const [left, right] = beatTones(10);

    expect(lufs([tone(left), tone(right)])).toBeCloseTo(-33, 0);
  });
});

describe("seamless loops", () => {
  it("takes the whole recording, less the crossfade", () => {
    expect(loopPlan(441000, 44100)).toEqual({ length: 441000 - 44100, fade: 44100 });
  });

  it("cuts a long recording at the longest loop", () => {
    expect(loopPlan(300 * 44100, 44100)).toEqual({ length: MAX_LOOP_S * 44100, fade: 44100 });
  });

  it("fades a quarter of a very short recording", () => {
    expect(loopPlan(1000, 44100)).toEqual({ length: 750, fade: 250 });
  });

  it("keeps the recording as it is between the crossfade and the cut", () => {
    const input = Float32Array.from({ length: 1000 }, (_, i) => i);
    const output = new Float32Array(900);

    bakeLoop(input, output, 100);

    expect([...output.slice(100)]).toEqual([...input.slice(100, 900)]);
  });

  it("runs its end straight into its start", () => {
    const input = Float32Array.from({ length: 10000 }, (_, i) => i);
    const output = new Float32Array(9000);

    bakeLoop(input, output, 1000);

    expect(Math.abs(output[0] - output[8999])).toBeLessThan(1.1);
  });

  it("crossfades at equal power", () => {
    const start = new Float32Array(200).fill(1, 0, 100);
    const end = new Float32Array(200).fill(1, 100, 200);
    const fadingIn = new Float32Array(100);
    const fadingOut = new Float32Array(100);

    bakeLoop(start, fadingIn, 100);
    bakeLoop(end, fadingOut, 100);

    for (let i = 0; i < 100; i++) expect(fadingIn[i] ** 2 + fadingOut[i] ** 2).toBeCloseTo(1, 6);
    expect(fadingIn[0]).toBeLessThan(0.02);
    expect(fadingOut[99]).toBeLessThan(0.02);
  });
});

describe("a paused sound", () => {
  it("is let go after two minutes, and loads again when played", async () => {
    const sources: { stopped: boolean }[] = [];
    const param = () => ({ value: 0, setTargetAtTime() {} });
    const node = () => ({ connect: (n: unknown) => n, disconnect() {}, gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), frequency: param(), start() {}, stop() {} });
    const buffer = (channels: number, length: number, sampleRate: number) => ({ numberOfChannels: channels, length, sampleRate, getChannelData: () => new Float32Array(length) });
    class FakeContext {
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      state = "running";
      createGain = node;
      createDynamicsCompressor = node;
      createOscillator = node;
      createChannelMerger = node;
      createBuffer = buffer;
      createBufferSource = () => {
        const source = { ...node(), stopped: false, buffer: null, loop: false, stop: () => void (source.stopped = true) };
        sources.push(source);
        return source;
      };
      decodeAudioData = async () => buffer(2, 44100 * 10, 44100);
      resume = async () => {};
      suspend = async () => {};
    }
    const fetched = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("fetch", fetched);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    vi.useFakeTimers();
    const settle = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    try {
      vi.resetModules();
      const a = await import("./ambient");
      const recording = AMBIENT_SOUNDS.find((x) => "file" in x)!;
      a.chooseAmbient(recording.id);
      await settle();
      a.toggleAmbient();
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 2_000);
      const letGo = sources.every((x) => x.stopped);

      a.toggleAmbient();
      await settle();

      expect(letGo).toBe(true);
      expect(fetched).toHaveBeenCalledTimes(2);
      expect(sources.at(-1)!.stopped).toBe(false);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
