# @glassware/sounds-glass

Recorded glass sounds for [Glassware](https://github.com/Takreem-Jaffery/glassware) buttons: a layered glass
tap for clicks, a glass-dragging sound that gets louder the faster you drag, and four sets of sounds for
crackable glass.

```sh
npm install @glassware/core @glassware/sounds-glass
```

```js
import '@glassware/core/glassware.css';
import { attach } from '@glassware/core';
import { glass, glassCrack } from '@glassware/sounds-glass';

attach(button, {
  sound: glass.tap,             // played on every click
  slideSound: glass.slide,      // played while the button is dragged
  crack: true,                  // clicking fast cracks the glass
  crackSound: glassCrack.crack, // a sound per crack stage, then the shatter
  soundVolume: 0.6,
});
```

The click mixes a deep tap with a ringing glass tone, and every click changes each layer's pitch and loudness
slightly, so repeated clicks never sound identical. The drag sound is a seamless loop whose loudness follows
the drag speed; its pitch never changes.

## The ting

`glass.tap` mixes a deep tap with a ringing tone that is lowered by about four semitones. If you prefer the
brighter, thinner ring of the original recording, use the ting instead. It is a separate export, so its audio is
only included when you import it:

```js
import { glass, glassTing } from '@glassware/sounds-glass';

attach(button, { sound: glassTing.tap, slideSound: glass.slide });
```

## Crackable glass sounds

Each set has three crack sounds, one per stage (a fourth or fifth stage reuses the last), and a shatter. The
shatter fades out while the pieces fade, and lasts as long as the animation unless you shorten it with
`crack: { shatterSoundLength: 0.5 }`. A click that cracks or shatters the glass plays these instead of the
normal click sound.

| Set | What it is |
| --- | --- |
| `glassCrack` | Real cracks, then a real shatter with its impact softened. The default. |
| `glassCrackBlend` | The same cracks, with a glass scatter under the shatter. |
| `glassCrackSynth` | Synthesized cracks and a synthesized shatter. |
| `glassCrackLogant` | Real cracks that open with the start of the shatter, then that shatter. |

Each set also has a `tap`: a short, soft click sound taken from the same crack. Use it as `sound`, and the
clicks before the glass cracks already sound like it is about to, instead of switching from the glass tap to a
crack all at once:

```js
attach(button, { sound: glassCrack.tap, crack: true, crackSound: glassCrack.crack });
```

Requires `@glassware/core` with crack sounds (`crackSound`), which is newer than 0.4.0.

## Size

The audio is embedded in the package as data URLs, so there are no files to host and no bundler setup. Every
recording is its own export, so a bundler keeps only the sounds of what you import: the click and drag sounds
add about 110 KB (the ting adds about 16 KB if you use it), and each crack set about 45 to 50 KB on top of that. `@glassware/core` itself stays small.

## Credits

The recordings are from [Freesound](https://freesound.org). Five are licensed CC BY, which requires you to
credit the authors wherever you use them. See [CREDITS.md](./CREDITS.md), or read the same list from code:

```js
import { credits } from '@glassware/sounds-glass';
```

## License

The code is MIT. The audio keeps the licenses listed in [CREDITS.md](./CREDITS.md).