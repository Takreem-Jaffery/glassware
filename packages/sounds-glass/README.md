# @glassware/sounds-glass

Recorded glass sounds for [Glassware](https://github.com/Takreem-Jaffery/glassware) buttons: a layered glass
tap for clicks, and a glass-dragging sound that gets louder the faster you drag.

```sh
npm install @glassware/core @glassware/sounds-glass
```

```js
import '@glassware/core/glassware.css';
import { attach } from '@glassware/core';
import { glass } from '@glassware/sounds-glass';

attach(button, {
  sound: glass.tap,        // played on every click
  slideSound: glass.slide, // played while the button is dragged
  soundVolume: 0.6,
});
```

The click mixes a deep tap with a ringing glass tone, and every click changes each layer's pitch and loudness
slightly, so repeated clicks never sound identical. The drag sound is a seamless loop whose loudness follows
the drag speed; its pitch never changes.

The audio is embedded in the package as data URLs, so there are no files to host and no bundler setup. It adds
about 110 KB to what you import, which is why it is a separate package: `@glassware/core` itself stays small.

Requires `@glassware/core` 0.4.0 or newer, the first version that accepts recorded sounds.

## Credits

The recordings are from [Freesound](https://freesound.org). Two are licensed CC BY, which requires you to credit
the authors wherever you use them. See [CREDITS.md](./CREDITS.md), or read the same list from code:

```js
import { credits } from '@glassware/sounds-glass';
```

## License

The code is MIT. The audio keeps the licenses listed in [CREDITS.md](./CREDITS.md).