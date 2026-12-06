import { describe, expect, it } from "vitest";
import { bakeLoop, chosen, DEFAULT_VOLUME, loopPlan, MAX_LOOP_S, parseAmbient, toggledPlaying, withVolume, type Ambient } from "./ambient";
import { AMBIENT_SOUNDS } from "./ambientSounds";

const state = (o: Partial<Ambient> = {}): Ambient => ({ sound: null, volume: DEFAULT_VOLUME, playing: false, failed: null, ...o });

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

  it("reads the sound and volume kept, and starts paused", () => {
    expect(parseAmbient(JSON.stringify({ sound: "ocean", volume: 0.4, playing: true }))).toEqual(state({ sound: "ocean", volume: 0.4 }));
  });

  it("drops a sound that no longer exists and a volume that isn't a number", () => {
    expect(parseAmbient(JSON.stringify({ sound: "whale-song", volume: "loud" }))).toEqual(state());
  });

  it("starts with no sound from nothing kept or something unreadable", () => {
    expect(parseAmbient(null)).toEqual(state());
    expect(parseAmbient("{oops")).toEqual(state());
  });

  it("has a sound for each one asked for, with distinct ids and files", () => {
    const ids = AMBIENT_SOUNDS.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["ocean", "river", "rain", "birds", "coffee-shop", "airplane"]));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(AMBIENT_SOUNDS.map((s) => s.file)).size).toBe(ids.length);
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
