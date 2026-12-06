# Glassware

Frosted and watery glass buttons for the web, with text color that adapts to the exact part of the background behind each button.

[![npm](https://img.shields.io/npm/v/@glassware/core)](https://www.npmjs.com/package/@glassware/core)
[![CI](https://github.com/Takreem-Jaffery/glassware/actions/workflows/ci.yml/badge.svg)](https://github.com/Takreem-Jaffery/glassware/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@glassware/core)](https://github.com/Takreem-Jaffery/glassware/blob/main/packages/core/LICENSE)

![Glass buttons over an animated sunset glow, with a control panel on the right](https://raw.githubusercontent.com/Takreem-Jaffery/glassware/main/docs/images/playground-sunset.jpg)

Glass looks great until the page behind it changes: a dark photo, a bright gradient, a video. Glassware
styles a button as glass and keeps its text readable by measuring what is actually behind it, so the
text switches between light and dark by itself, even as the button moves or the background animates.

- **Two glass types.** Frosted (blur) everywhere, and watery (blur plus a rippling distortion) where the browser supports it, falling back to frosted on its own.
- **Reads the exact spot under the button.** Not the page average: a button over the dark corner of a photo and the same button over its bright corner get different text colors.
- **Works with images, gradients, layered and translucent backgrounds,** and with canvas, video or WebGL through a one-function hook.
- **Small and dependency-free.** Around 9 KB gzipped, TypeScript types included, respects `prefers-reduced-motion`.

![A glass button over a bright cyan blob, with dark text chosen automatically](https://raw.githubusercontent.com/Takreem-Jaffery/glassware/main/docs/images/playground-blobs.jpg)

## Install

```sh
npm install @glassware/core
```

## Quick start

```js
import '@glassware/core/glassware.css';
import { attach } from '@glassware/core';

attach(document.querySelector('button'));
```

`attach()` gives the element glass styling and chooses its text color. With a config:

```js
attach(button, {
  type: 'watery',
  transparency: 0.1,
  blur: 6,
  radius: 24,
});
```

The stylesheet also works on its own, with no JavaScript, as a frosted glass button:

```html
<button class="glass">Frosted</button>
```

## Options

Every option is optional. Numbers outside their range are clamped; invalid values are ignored and the
default applies.

| Option | Default | Range | Notes |
| --- | --- | --- | --- |
| `type` | `'frosted'` | `'frosted'`, `'watery'` | `'watery'` falls back to frosted when the browser can't do it |
| `transparency` | `0.18` (frosted), `0.08` (watery) | 0.05 to 0.45 | Opacity of the tint fill |
| `tint` | white | any CSS color | Color of the glass fill |
| `blur` | `12` (frosted), `4` (watery) | 4 to 24 | Backdrop blur in px |
| `radius` | `12` | 0 to 32 | Corner radius in px |
| `edgeReflection` | `true` | `true`, `false` | The thin light edge on the glass |
| `contrastMode` | `'auto'` | `'auto'`, `'light'`, `'dark'` | `'light'` or `'dark'` declares the **background** behind the button |
| `distortionScale` | `40` | 10 to 50 | Watery only: strength of the ripple |
| `distortionSpeed` | `8` | 4 to 16 | Watery only: seconds per ripple cycle |

## Text color

By default (`contrastMode: 'auto'`) Glassware measures the part of the background directly under the
button and picks whichever text color, dark or light, has the higher contrast against it. That means
dark text on light and on mid-tone backgrounds, and light text only on genuinely dark ones. It re-measures
when you call `refresh()`, and the color change fades rather than snaps. Near the switching point the text
holds its current color until the background clearly changes, so it doesn't flicker on a soft gradient.

When the background moves under a button, call `refresh()`:

```js
const glass = attach(button);

window.addEventListener('scroll', () => glass.refresh());
```

You can also state what is behind the button instead of measuring. These describe the **background**,
so `light` means a light background and the text becomes dark:

```html
<button class="glass" data-glass-mode="light">Over a light photo</button>
```

```js
attach(button, { contrastMode: 'dark' }); // dark background, light text
```

The order Glassware uses: `contrastMode` in the config, then `data-glass-mode`, then your
`sampleBackground` function, then the measured CSS background, then a `data-glass-bg="#112233"` hint,
then dark text.

### Canvas, video and WebGL backgrounds

CSS can't describe what is painted on a canvas, so tell Glassware what is behind the button with
`sampleBackground`. It gets the button's rectangle (viewport coordinates) and returns the pixels under
it, a single color, or `null` to fall back to measuring the CSS:

```js
attach(button, {}, {
  sampleBackground(rect) {
    const { data, width, height } = ctx.getImageData(rect.left, rect.top, rect.width, rect.height);
    return { data, width, height }; // RGBA, 4 values per pixel
  },
});
```

The rectangle is in viewport coordinates, so subtract the canvas's own position
(`canvas.getBoundingClientRect()`) if it isn't at the top-left of the window. Call `glass.refresh()`
as the canvas changes, for example on a timer or each animation frame.

### What gets measured

Glassware reads the backgrounds of the button's ancestors (colors, images, gradients, layered and
translucent backgrounds, and the page background), including `background-size`, `-position`, `-repeat`
and `-attachment`. Known limits:

- An element that overlaps the button but is not one of its ancestors can't be seen. Use `sampleBackground` for those.
- Images from another origin need CORS headers to be readable. Otherwise Glassware falls back to a rougher estimate of the whole background, then to `data-glass-bg`.
- `calc()` in positions, `image-set()`, conic gradients and `background-blend-mode` aren't modelled and fall back the same way.

## The handle

`attach()` returns a handle:

```js
const glass = attach(button, { type: 'frosted' });

glass.ready;                 // Promise: the text color has been decided
glass.update({ blur: 18 });  // change settings (keys you leave out keep their value)
glass.refresh();             // measure the background again
glass.measurement;           // { luminance, contrastLuminance, color, source } from the latest measurement
glass.config;                // the validated config currently applied
glass.detach();              // remove everything attach() added
```

Calling `attach()` again on an element that is already attached returns the same handle and only
updates its settings. The `sampleBackground` option is read on the first call, so to change it,
`detach()` first.

`measurement.luminance` is the average brightness under the button. Over a background that is half dark and
half bright, the text color is chosen from `measurement.contrastLuminance` instead, which leans toward the
worst-case spot, so the text stays readable on as much of the button as possible. Over a uniform background
the two are equal.

`measurement.source` says where the number came from: `'custom'` (your sampler), `'region'` (the CSS
background under the button), `'color'`, `'image'` (a whole-image estimate) or `'hint'`.

## Browser support

Frosted glass works in current versions of the major browsers. Watery glass needs a browser that
accepts SVG filters inside `backdrop-filter`, which today means Chromium-based browsers such as Chrome
and Edge. Elsewhere, buttons set to `type: 'watery'` quietly stay frosted. `supportsWateryGlass()`
tells you which you got.

## Try it

The playground lets you drag a button over different backgrounds, upload your own image, tune every
option and copy the code. Run it locally:

```sh
git clone https://github.com/Takreem-Jaffery/glassware.git
cd glassware
npm install
npm run dev
```

A hosted project page and full documentation are planned.

## Status and roadmap

Glassware is at **v0.1**: web only. Planned, roughly in this order: button sound, a "crackable" glass
effect, glass on any element (not just buttons), then Android and iOS versions that share the same
configuration and behavior ([SPEC.md](https://github.com/Takreem-Jaffery/glassware/blob/main/SPEC.md)).

## Contributing

```sh
npm install
npm test               # unit tests
npm run test:oracle    # compares measured brightness to real pixels in Chromium
npm run test:playground
npm run build
```

Both browser tests need Chromium once: `npx playwright install chromium`.

If your change affects users, add a note with `npm run changeset` (pick patch, minor or major). Merged
notes become a "version packages" pull request that releases to npm.

## License

[MIT](https://github.com/Takreem-Jaffery/glassware/blob/main/packages/core/LICENSE)