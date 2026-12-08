/**
 * The ambient sounds Mochi can play (see ambient.ts). Most are field recordings in public/sounds,
 * cut into loops by Blankie (github.com/codybrom/blankie), with their recordist and licence for the
 * credits (public/sounds/CREDITS.md lists them too); pink noise is made as it plays. `gain` brings
 * each to the same loudness, about -27 LUFS: as Blankie measured the recordings, and as
 * ambient.test.ts measures the noise.
 */
export type AmbientSound = Recording | Noise;

export interface Recording {
  id: string;
  name: string;
  /** The file in public/sounds. */
  file: string;
  gain: number;
  /** Who recorded it, its licence, and where the original is. */
  author: string;
  license: "CC0" | "CC BY 4.0" | "Public domain";
  source: string;
}

export interface Noise {
  id: string;
  name: string;
  /** Made by Mochi (see pinkNoise in ambient.ts), not recorded. */
  noise: "pink";
  gain: number;
}

export const AMBIENT_SOUNDS: AmbientSound[] = [
  { id: "ocean", name: "Ocean", file: "waves.m4a", gain: 0.633, author: "Luftrum", license: "CC BY 4.0", source: "https://freesound.org/s/48412/" },
  { id: "river", name: "River", file: "stream.m4a", gain: 4.002, author: "gluckose", license: "CC0", source: "https://freesound.org/s/333987/" },
  { id: "rain", name: "Rain", file: "rain.m4a", gain: 1.305, author: "alex36917", license: "CC BY 4.0", source: "https://freesound.org/s/524605/" },
  { id: "thunderstorm", name: "Thunderstorm", file: "storm.m4a", gain: 0.347, author: "Digifish music", license: "CC BY 4.0", source: "https://freesound.org/s/41739/" },
  { id: "wind", name: "Wind", file: "wind.m4a", gain: 0.344, author: "felix.blume", license: "CC0", source: "https://freesound.org/s/217506/" },
  { id: "forest", name: "Forest", file: "forest.m4a", gain: 2.29, author: "sinewave1kHz", license: "CC0", source: "https://freesound.org/s/202989/" },
  { id: "birds", name: "Birds", file: "birds.m4a", gain: 4.741, author: "kvgarlic", license: "CC0", source: "https://freesound.org/s/156826/" },
  { id: "crickets", name: "Crickets", file: "summer-night.m4a", gain: 0.229, author: "Lisa Redfern", license: "Public domain", source: "https://soundbible.com/2083-Crickets-Chirping-At-Night.html" },
  { id: "fireplace", name: "Fireplace", file: "fireplace.m4a", gain: 7.082, author: "NPS & MSU Acoustic Atlas", license: "Public domain", source: "https://www.nps.gov/media/video/view.htm?id=1E69FA23-BC88-460E-8EFD-8D3BA8B06C53" },
  { id: "coffee-shop", name: "Coffee shop", file: "coffee-shop.m4a", gain: 0.6, author: "stephan", license: "Public domain", source: "https://soundbible.com/1664-Restaurant-Ambiance.html" },
  { id: "airplane", name: "Airplane", file: "airplane.m4a", gain: 1.456, author: "ikbenraar", license: "CC0", source: "https://freesound.org/s/133496/" },
  { id: "pink-noise", name: "Pink noise", noise: "pink", gain: 0.331 },
];

export const SOUND_BY_ID = new Map(AMBIENT_SOUNDS.map((s) => [s.id, s]));
