# Ambient sound credits

Mochi's ambient sounds are field recordings, from two places:

- [BigSoundBank](https://bigsoundbank.com), recorded by Joseph Sardin and released under CC0. Mochi
  uses a calm stretch of each, resampled to 44.1 kHz and encoded as AAC.
- [Blankie](https://github.com/codybrom/blankie) (Cody Bromley and contributors, MIT License), which
  cut each recording into a seamless loop and leveled it. These files are Blankie's, from commit
  19f5f53.

As it plays, Mochi crossfades each loop's end into its start, and cuts loops longer than two
minutes there.

| Sound | File | Recorded by | License | Original |
| --- | --- | --- | --- | --- |
| Ocean, close | ocean-close.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Sea waves (0698)](https://bigsoundbank.com/sea-waves-s0698.html), its first 2:01 |
| Ocean, far | ocean-far.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Sea waves (0266)](https://bigsoundbank.com/sea-waves-s0266.html), 0:01.5–0:52.5 |
| Wind, field | wind.m4a | felix.blume | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Wind blowing in a field in Texas, USA](https://freesound.org/s/217506/), via Blankie |
| Wind, tall grass | wind-grass.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Wind in tall grass (0908)](https://bigsoundbank.com/wind-in-tall-grass-s0908.html) |
| Wind, trees | wind-trees.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Forest wind in the trees (0904)](https://bigsoundbank.com/forest-wind-in-the-trees-s0904.html), 0:22–2:23 |
| Wind, forest | forest.m4a | sinewave1kHz | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [freesound 202989](https://freesound.org/s/202989/), via Blankie |
| Wind, indoors | wind-indoors.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Wind from inside 1 (1714)](https://bigsoundbank.com/wind-from-inside-1-s1714.html) |
| Fireplace, birch | fireplace.m4a | NPS & MSU Acoustic Atlas | Public domain | [National Park Service](https://www.nps.gov/media/video/view.htm?id=1E69FA23-BC88-460E-8EFD-8D3BA8B06C53), via Blankie |
| Café, indoors | cafe-indoors.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Small restaurant conversations (3542)](https://bigsoundbank.com/small-restaurant-conversations-s3542.html), 0:52.5 to the end |
| Café, outdoors | cafe-outdoors.m4a | Joseph Sardin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Small pedestrian street (0527)](https://bigsoundbank.com/small-pedestrian-street-s0527.html), its first 1:05.5 |
| Noise, airplane | airplane.m4a | ikbenraar | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Interior airplane.WAV](https://freesound.org/s/133496/), via Blankie |

White, pink and brown noise and the binaural beats aren't recordings: Mochi makes them as it plays (`src/ambient.ts`).

## Blankie's license

The files from Blankie come with its MIT License, which asks that its notice go with them:

```text
MIT License

Copyright (c) 2026 Cody Bromley and contributors. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
