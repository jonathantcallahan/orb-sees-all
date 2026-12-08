import type { NoiseColor } from "./ambient";

/**
 * The ambient sounds Mochi can play (see ambient.ts). Most are field recordings in public/sounds,
 * with their recordist and licence for the credits (public/sounds/CREDITS.md lists them too): from
 * BigSoundBank, trimmed to a calm stretch, or cut into loops by Blankie (github.com/codybrom/blankie).
 * White, pink and brown noise are made as they play. `gain` brings each to the same loudness, about -27 LUFS: as Blankie
 * or ffmpeg's ebur128 measured the recordings, and as ambient.test.ts measures the noise.
 *
 * A sound can come in versions, like the ocean close by and far off: entries with the same name, in
 * the order offered, each with its `version`. A sound with one can name it too. Picking the sound plays its first version, or the version
 * already chosen.
 */
export type AmbientSound = Recording | Noise;

interface Sound {
  id: string;
  name: string;
  /** Which version of the sound this is, for a sound that comes in more than one. */
  version?: string;
  gain: number;
}

export interface Recording extends Sound {
  /** The file in public/sounds. */
  file: string;
  /** Who recorded it, its licence, and where the original is. */
  author: string;
  license: "CC0" | "CC BY 4.0" | "Public domain";
  source: string;
}

export interface Noise extends Sound {
  /** Made by Mochi (see makeNoise in ambient.ts), not recorded. */
  noise: NoiseColor;
}

const BSB = { author: "Joseph Sardin", license: "CC0" } as const;

export const AMBIENT_SOUNDS: AmbientSound[] = [
  { id: "ocean", name: "Ocean", version: "Close", file: "ocean-close.m4a", gain: 0.26, ...BSB, source: "https://bigsoundbank.com/sea-waves-s0698.html" },
  { id: "ocean-far", name: "Ocean", version: "Far", file: "ocean-far.m4a", gain: 0.355, ...BSB, source: "https://bigsoundbank.com/sea-waves-s0266.html" },
  { id: "wind", name: "Wind", version: "Field", file: "wind.m4a", gain: 0.344, author: "felix.blume", license: "CC0", source: "https://freesound.org/s/217506/" },
  { id: "wind-grass", name: "Wind", version: "Tall grass", file: "wind-grass.m4a", gain: 2.344, ...BSB, source: "https://bigsoundbank.com/wind-in-tall-grass-s0908.html" },
  { id: "wind-trees", name: "Wind", version: "Trees", file: "wind-trees.m4a", gain: 6.237, ...BSB, source: "https://bigsoundbank.com/forest-wind-in-the-trees-s0904.html" },
  { id: "forest", name: "Wind", version: "Forest", file: "forest.m4a", gain: 2.29, author: "sinewave1kHz", license: "CC0", source: "https://freesound.org/s/202989/" },
  { id: "wind-indoors", name: "Wind", version: "Indoors", file: "wind-indoors.m4a", gain: 0.462, ...BSB, source: "https://bigsoundbank.com/wind-from-inside-1-s1714.html" },
  { id: "fireplace", name: "Fireplace", version: "Birch", file: "fireplace.m4a", gain: 7.082, author: "NPS & MSU Acoustic Atlas", license: "Public domain", source: "https://www.nps.gov/media/video/view.htm?id=1E69FA23-BC88-460E-8EFD-8D3BA8B06C53" },
  { id: "cafe", name: "Café", version: "Indoors", file: "cafe-indoors.m4a", gain: 1.23, ...BSB, source: "https://bigsoundbank.com/small-restaurant-conversations-s3542.html" },
  { id: "cafe-outdoors", name: "Café", version: "Outdoors", file: "cafe-outdoors.m4a", gain: 0.638, ...BSB, source: "https://bigsoundbank.com/small-pedestrian-street-s0527.html" },
  { id: "white-noise", name: "Noise", version: "White", noise: "white", gain: 0.222 },
  { id: "pink-noise", name: "Noise", version: "Pink", noise: "pink", gain: 0.331 },
  { id: "brown-noise", name: "Noise", version: "Brown", noise: "brown", gain: 0.551 },
  { id: "airplane", name: "Noise", version: "Airplane", file: "airplane.m4a", gain: 1.456, author: "ikbenraar", license: "CC0", source: "https://freesound.org/s/133496/" },
];

export const SOUND_BY_ID = new Map(AMBIENT_SOUNDS.map((s) => [s.id, s]));

/** The sounds to pick from, each with its versions in order. */
export const SOUND_GROUPS: { name: string; versions: AmbientSound[] }[] = [];
for (const s of AMBIENT_SOUNDS) {
  const group = SOUND_GROUPS.find((g) => g.name === s.name);
  if (group) group.versions.push(s);
  else SOUND_GROUPS.push({ name: s.name, versions: [s] });
}
