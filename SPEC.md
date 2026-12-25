# Glassware Design Spec

Platform-agnostic design language for Glassware. Every implementation
(CSS, Android, iOS) must honor these values and names for consistency.

Design lineage: the "watery" glass type is inspired by Apple's Liquid
Glass design language (iOS 18+). Glassware's implementation is written
independently using open web standards (SVG filters); it is not a port
of Apple's code or design assets.

## 1. Glass Types

Glassware supports two distinct rendering strategies, selected via the
`type` config option. Both share the same transparency/tint system —
only the distortion technique differs.

| Type       | Technique                                     | Support           |
|------------|------------------------------------------------|-------------------|
| `frosted`  | `backdrop-filter: blur()`                       | Universal (default) |
| `watery`   | `backdrop-filter: blur() url(#displacement)`    | Chromium-first, enhanced |

**Fallback rule:** `watery` MUST detect support via `CSS.supports('backdrop-filter', 'url(#x)')`
(or equivalent per-platform capability check) and silently render as
`frosted` when unsupported. Never show a broken/undistorted glass with
no blur — degrade one tier, not to nothing.

## 2. Visual Tokens

| Token                     | Default | Range        | User-configurable? |
|----------------------------|---------|--------------|---------------------|
| `--glass-blur`              | 12px (`watery`: 4px) | 4px–24px | Yes         |
| `--glass-transparency`      | 0.18 (`watery`: 0.08) | 0.05–0.45 | Yes (primary user-facing knob) |
| `--glass-tint`               | rgba(255,255,255,1) | any color | Yes — tint color mixed at `transparency` alpha |
| `--glass-radius`            | 12px    | 0px–32px     | Yes |
| `--glass-distortion-scale`  | 40      | 10–50        | Yes, `watery` only — feDisplacementMap scale |
| `--glass-distortion-speed`  | 8s      | 4s–16s       | Yes, `watery` only — noise animation duration |

**Per-type defaults:** `watery` is meant to be see-through, so it starts
from a lower blur and fill than `frosted` (see the table). Frosted blur
smears the backdrop, which would hide the distortion that makes watery
look different. A value the developer sets explicitly always wins over
either default, and implementations must apply the per-type default only
when the developer left the token unset.

**Naming decision:** `transparency` (not `opacity`) is the public-facing
name, since "opacity" is ambiguous about opacity of *what* (the glass
fill vs. the whole element). `transparency` maps internally to the
fill alpha channel.

## 3. Edge Reflection Tokens

| Token                          | Default | Notes |
|----------------------------------|---------|-------|
| `--glass-edge-enabled`            | true    | Toggle on/off |
| `--glass-edge-highlight`          | inset 1px 1px 1px rgba(255,255,255,0.6) | Simulated top-left light catch |
| `--glass-edge-shadow`             | inset -1px -1px 1px rgba(0,0,0,0.15)    | Simulated bottom-right falloff |

Implemented via layered inset `box-shadow` — not a gradient or image —
so it stays a single flat CSS property and is cheap to render.

**Web spelling of the toggle:** CSS cannot switch a `box-shadow` on and
off from a boolean variable, so on the web `--glass-edge-enabled` is
expressed as the `data-glass-edge="off"` state hook (see §6.2). Native
implementations expose it as the `edgeReflection` config flag.

## 4. Contrast / Text Color Algorithm

Goal: text on a glass button must stay legible regardless of what's behind it.

**Decision: relative luminance sampling with a fallback.**

- **Primary approach (JS-enhanced):** sample the average color of the
  background area directly behind the element (via canvas `getImageData`
  on a rendered snapshot, or a developer-supplied `data-glass-bg` color
  if sampling isn't available), compute relative luminance using the
  WCAG formula, and pick dark or light text based on a 0.19 threshold.
- **Fallback (CSS-only, no JS):** developer manually sets
  `data-glass-mode="light"` or `"dark"` to declare what's behind the button.
  This guarantees the library works with zero JavaScript, just degrades
  from "automatic" to "declared."

**Terminology:** `light` / `dark` in `data-glass-mode` and in the
`contrastMode` config describe the **background** behind the element
(its tone). The resulting **text** color is the inverse: a `light`
background gets dark text, a `dark` background gets light text.
Implementations should keep these two ideas in separate types or names.

**Why not just always use white text with a dark overlay?**
Because part of the differentiator is that it *works on any background*,
light or dark — that's the harder, more interesting problem, and it's
this behavior that's easiest to demo well.

**Threshold:** WCAG relative luminance > 0.19 → use dark text (`#1a1a1a`).
Otherwise → use light text (`#f5f5f5`). 0.19 is where those two text colors
have the same WCAG contrast ratio (about 4:1), so on either side of it the
chosen color is the more readable one. (An earlier draft used 0.5, which gave
mid-tone backgrounds such as cyan or green light text at under 3:1 when dark
text reached 6:1 or more.) This chooses the better of the two text colors; it
does not guarantee full AA/AAA compliance, since some backgrounds, around the
threshold, reach only about 4:1 with either color. Documented as a known
limitation for v1.

**Measuring what is behind the element.** The measurement is of the
**region directly under the element's current rectangle**, not of the
whole background. A button over the dark corner of a photo and the same
button over its bright corner get different results. Implementations
measure the region by averaging the relative luminance of a grid of points
(about one per 4px, at most 32 per side) across the element's bounding
rectangle, with whatever paints behind it composited in order (page,
ancestors' colors, images, gradients, translucent layers). Web
implementations model the CSS background stack of the element's ancestors
(`background-size`, `-position`, `-repeat`, `-origin`, `-attachment`,
gradients, the page background painted over the whole canvas); native
implementations should read the pixels behind the view. When the region
can't be worked out (no layout, an unsupported background, an unreadable
image) the implementation falls back to a rougher estimate of the whole
background, then to the `data-glass-bg` hint.

**Custom backdrops.** Backgrounds that CSS can't describe (an animated
canvas, a video, WebGL) are supported through a developer-supplied sampler:
a function that receives the element's rectangle and returns the pixels
under it, a single color, or nothing (to fall back to measuring the CSS).
Web: the `sampleBackground` option (§7.1). Native implementations should
offer the same hook in idiomatic form.

**Mixed backgrounds.** When the region under the element is not uniform (half
dark and half bright, say), an average would hide the problem: half navy and
half cyan averages to a middling value, which picks dark text that cannot be
read over the navy half. Instead the decision uses the 10th and 90th
percentile luminances of the sampled grid, `lo` and `hi`, so a few stray
pixels do not decide it. Dark text is limited by the darkest part of the
area and light text by the brightest, and the better choice is the one with
the higher worst case. That is the same as comparing the threshold with
`sqrt((lo + 0.05) * (hi + 0.05)) - 0.05`, the **contrast luminance**. Over a
uniform area `lo` equals `hi` and it equals the plain luminance, so nothing
changes there. The average luminance is still reported alongside it. Over a
region that is split, neither color may be readable on both sides; this
picks the one that is readable on more of it.

**No flicker.** Re-measuring happens whenever the background or the element
moves (`refresh()`). To stop the text color flipping back and forth on a
soft gradient, once a text color has been chosen from a measurement it only
changes after luminance passes the threshold by a margin of **0.03**
(hysteresis). The first decision, and any decision after a declared mode,
uses the plain threshold. Changing the text color should be a short fade
(the web stylesheet uses 0.2s), not a snap.

**Precedence when resolving text color:**

1. `contrastMode` config set to `light` / `dark`
2. `data-glass-mode` attribute
3. The developer's sampler (`sampleBackground`), when it returns something
4. The region under the element, measured from the background
5. A solid background color, or the whole image averaged (rough estimate)
6. `data-glass-bg` hint, when sampling isn't possible
7. Default: dark text (assumes a light page)

**Known limitations (web).** Only backgrounds of the element's ancestors
are measured, so an overlapping sibling element or a positioned layer that
is not an ancestor is invisible to it (use the sampler for those).
`calc()` in positions, four-value positions, `image-set()`, conic gradients
and `background-blend-mode` are not modelled and fall back to the rough
estimate. Cross-origin images need CORS headers to be readable; otherwise
the fallbacks apply.

## 5. Interaction Tokens (sound and crack are implemented)

| Token                  | Purpose                                    |
|-------------------------|---------------------------------------------|
| `--glass-sound-click`   | Audio cue key for click events              |
| `--glass-crack-clicks`  | Number of clicks before crack animation begins |
| `--glass-crack-reset`   | Whether crack state persists across reloads |

These are declared so modules plug into named, agreed-upon slots instead
of inventing new conventions per platform. See §7 for how they surface in
the JS config object: this table documents the token names and intent; §7
documents the code shape. On the web, sound is configured through the
`sound`, `soundVolume` and `slideSound` config keys rather than a CSS
variable, and crack through the `crack` and `crackSound` config keys (§5.2);
the crack tokens above are not CSS variables on the web, and their intent
is carried by `clicksUntilCrack` and `resetOnReload`.

### 5.1 Sound

Silent unless configured. Native implementations should follow the same
behavior and values.

- **Click.** A click, including one from the keyboard or a tap, plays `sound`:
  a built-in preset (`click`, `tick`, `pop`, `glass`; synthesized, no files),
  the URL of an audio file, or a **recorded tap**. A recorded tap is one or
  more layers that play together, each starting `delay` seconds after the
  click at its own `gain`. On every click each layer's pitch is shifted by a
  random amount up to `pitchVariation` (default 0.03, so up to 3%) and its
  loudness by up to `volumeVariation` decibels (default 1.5), so repeated
  clicks are never identical. A disabled button makes no sound.
- **Volume.** `soundVolume` (0 to 1, default 0.5) scales both the click and the
  drag sound. Recorded sound goes through a limiter so rapid overlapping
  clicks cannot clip.
- **Drag.** While the primary pointer button is held and the pointer has moved
  more than 6 px from where it went down, `slideSound` plays: a seamless loop,
  started at a random point. Only its **volume** follows the drag speed; its
  pitch and playback rate never change. The speed is smoothed, and it is silent
  below 20 px/s and reaches full volume at 1500 px/s, rising as speed to the
  power 1.2. The sound swells with a time constant of about 30 ms and fades
  with one of about 120 ms. If the pointer is held still, it fades out. It
  fades and stops on release or cancel, and when the element is detached or
  `slideSound` is turned off. A press that moves less than 6 px is a click and
  stays silent.
- **Manual drags.** `slide(speed)` and `endSlide()` (§7.1) drive the same
  sound for drags the developer tracks, with the speed in pixels per second.
- **Loading.** Recorded files are fetched when the sound is configured and
  decoded when the button is first pressed (the first moment browsers allow
  audio to start), so the first click has no delay. `data:` URLs are decoded
  without a network request.
- **Never fails.** With no audio support, a blocked audio system or a file that
  cannot load, the button stays quiet and its other behavior is unchanged. A
  layer that fails to load is skipped; the others still play.

### 5.2 Crackable glass

Off unless configured (`crack: true`, or an object). Clicking the glass
repeatedly cracks it in stages and finally shatters it; then it comes back
whole. Native implementations should follow the same behavior and values.

- **Trigger.** `rapid` (default): `rapidClicks` clicks (default 5, range 3 to
  8) within `rapidWindow` ms (default 1500, range 500 to 3000) start the
  cracking, and from then on every click adds a stage, however slowly it
  comes. `count`: the first `clicksUntilCrack` clicks (default 3, range 0 to
  20) do nothing, then every click adds a stage.
- **Stages.** `stages` (default 4, range 3 to 5): `stages - 1` visible crack
  levels, then the click after the last one shatters the glass.
- **Healing.** After `healAfter` ms without a click (default 4000 in `rapid`
  mode, 0 = never in `count` mode; range 0 to 60000) the cracks fade away and
  the count starts again. `heal()` does the same on demand.
- **Cosmetic only.** The element's own click always happens. A disabled
  element (`disabled` or `aria-disabled="true"`) never cracks. A press that
  moves 6 px or more is a drag, not a click, and does not count. Keyboard and
  script clicks count; they crack from the element's centre.
- **The cracks.** Each stage draws more cracks outward from the point that was
  clicked (the centre for keyboard and script clicks). The cracks and the
  pieces come from one pattern, so the pieces that fly off at the end are
  exactly the pieces the cracks outlined: every crack runs along the edges of
  the pieces, and the pieces tile the element with no gaps or overlaps.
- **The shatter.** The element's own glass switches off (so the text and the
  backdrop show undistorted) and `effect` decides how the pieces leave:
  `fall` (they drop away, the nearest to the impact first), `dissolve` (a wave
  of blur and fade moves out from the impact) or `crumble` (each piece
  shrinks to nothing, starting at the impact). Then the glass fades back in,
  with its blur growing from zero. The crack always resets after a shatter.
  Cracks are not saved across reloads (`resetOnReload` is accepted for
  forward compatibility). With reduced motion the pieces are skipped and the
  glass just fades out and back quickly. Both glass types work; the pieces
  of `watery` glass carry the distortion (Chromium only, like the type).
- **Timing.** The last piece is gone about 1.55 s (`fall`), 1.17 s
  (`dissolve`) or 1.0 s (`crumble`) after the shatter click.
- **Sound.** Silent unless `crackSound` is set, a pack of one `TapSound` per
  crack stage and one for the shatter. A stage with no sound of its own
  reuses the last one. Each play gets the same pitch and loudness variation
  as a click, and `soundVolume` applies. A click that cracks or shatters
  plays the crack sound instead of the click sound; other clicks play the
  click sound as usual. The shatter sound lasts until just before the last
  piece is gone (30 ms early) and fades out with the pieces: full level until
  0.25 s, then down to silence, following the curve `(1 - progress) ^ 1.4`.
  Recordings are shorter than the animation, so after the recording has died
  down it is carried on with short fragments (70 to 150 ms) taken from its
  own loud part, each set about 24 dB under its impact, getting sparser and
  quieter until the end. `shatterSoundLength` (0.2 to 1, default 1) shortens
  the sound to that fraction of the animation, never under 0.35 s; with
  reduced motion it is capped at 0.4 s.

## 6. Naming Conventions

- CSS classes: `.glass`, `.glass--{variant}` (e.g. `.glass--crackable`)
- Data attributes: `data-glass-*` (e.g. `data-glass-mode`, `data-glass-crack`)
- JS API: `glassware.attach(element, config)`
- Config keys mirror data attributes: `{ mode, crack, sound }`

The spellings below are the **web** ones. Native implementations don't
use DOM attributes or CSS variables, but must expose the same concepts
under the same names, so behavior and documentation line up across
platforms.

### 6.1 Developer-set attributes (input)

Set by the developer in markup. These are the zero-JavaScript controls.

| Attribute         | Values            | Meaning |
|--------------------|-------------------|---------|
| `data-glass-mode`  | `light` \| `dark` | Declares the background tone behind the element (§4). `light` → dark text. Overridden by a `contrastMode` config of `light` / `dark`. |
| `data-glass-bg`    | any CSS color     | Background color hint, used for contrast only when sampling isn't possible (§4). |

### 6.2 Library-set state hooks (output)

Written by `attach()` and read by the stylesheet. Developers should not
set these by hand, with the exception noted in §6.1 for zero-JS use.

| Hook | Values | Meaning |
|------|--------|---------|
| `data-glass-type` | `watery` | The **resolved** type. Present only when `type` is `watery` **and** support was detected (§1) **and** the SVG filter was injected. Absent means `frosted`; the stylesheet reacts to `watery` only, so any other value renders frosted. `attach()` owns this attribute while attached and removes a hand-written one: `watery` without its filter would leave the element with no blur at all, which §1 forbids. |
| `data-glass-crack` | `"1"` ... `"n-1"` \| `shatter` | The crack state (§5.2): the current crack stage while cracked, `shatter` while the pieces are leaving. Absent when the glass is whole. The crack layers use the classes `.glass-crack`, `.glass-shards` and `.glass-pane`, which `attach()` adds and removes. |
| `data-glass-edge` | `off` | Edge reflection disabled (`edgeReflection: false`). Absent means enabled. Web spelling of `--glass-edge-enabled` (§3). |
| `--glass-text-color` | CSS color | The resolved text color (§4): `#1a1a1a` or `#f5f5f5`. Set inline by `attach()`; without JS it follows `data-glass-mode`. |
| `--glass-distortion-filter` | `url(#id)` | Reference to the per-element SVG displacement filter. SVG filter attributes can't read CSS variables, so each distinct distortion scale/speed pair gets its own filter. Default: `url(#glassware-displacement)`. |

### 6.3 Supporting tokens (web)

| Token                | Default | Notes |
|-----------------------|---------|-------|
| `--glass-text-dark`   | #1a1a1a | Text color used on light backgrounds (§4) |
| `--glass-text-light`  | #f5f5f5 | Text color used on dark backgrounds (§4) |

## 7. Config Schema

```js
{
  type: 'frosted' | 'watery',        // default 'frosted'; 'watery' auto-falls back
  transparency: 0.05–0.45,            // default 0.18 (watery: 0.08)
  tint: 'rgba(...)' | named color,    // default white
  blur: 4–24,                         // px, default 12 (watery: 4)
  radius: 0–32,                       // px, default 12
  edgeReflection: boolean,            // default true
  contrastMode: 'auto' | 'light' | 'dark', // 'light'/'dark' declare the BACKGROUND (§4)
  distortionScale: 10–50,             // default 40; watery only
  distortionSpeed: 4–16,              // seconds, default 8; watery only

  sound: string | TapSound | null,        // preset name, audio URL or recorded tap; absent/null = silent
  soundVolume: 0–1,                       // default 0.5; applies to sound and slideSound
  slideSound: string | SlideSound | null, // drag sound (a seamless loop, or its URL); absent/null = silent

  // TapSound   = { layers: { url: string, gain?: 0–4, delay?: 0–1 s }[],
  //                pitchVariation?: 0–0.25 (default 0.03), volumeVariation?: 0–12 dB (default 1.5) }
  // SlideSound = { url: string, gain?: 0–4 }

  crackSound: CrackSound | null,          // sounds of cracking (§5.2); absent/null = silent

  crack: boolean | {                      // crackable glass (§5.2); absent/false = off
    enabled: boolean,                     // default true when an object is given
    trigger: 'rapid' | 'count',           // default 'rapid'
    stages: 3–5,                          // default 4
    rapidClicks: 3–8,                     // default 5; rapid only
    rapidWindow: 500–3000,                // ms, default 1500; rapid only
    clicksUntilCrack: 0–20,               // default 3; count only
    healAfter: 0–60000,                   // ms; default 4000 (rapid) or 0 = never (count)
    effect: 'fall' | 'dissolve' | 'crumble', // default 'fall'
    shatterSoundLength: 0.2–1,            // default 1: the whole animation
    resetOnReload: boolean                // default true; accepted, cracks are never saved
  }

  // CrackSound = { cracks: TapSound[]   (one per stage; the last is reused for later stages),
  //                shatter: TapSound }
}
```

**Validation rules** (every platform): a number outside its range is
clamped to the nearest bound; a value of the wrong type, `NaN`, or an
unknown option value is ignored, so the default applies. Only values the
developer actually set are applied, so per-type defaults (§2) and
stylesheet defaults stay in effect for everything else.

For sounds: an empty `sound` string, or a tap or slide sound with no usable
`url` (a tap with no usable layers), is ignored; a layer without a `url` is
dropped; `gain`, `delay`, `pitchVariation` and `volumeVariation` are clamped
to their ranges, and a non-number is ignored. A plain URL string for
`slideSound` means `{ url }`. `null` means silent.

For cracks: `crack` of `true` means the defaults; `false`, `{ enabled: false }`
or anything that resolves to off means no cracking. A `crackSound` with no
usable crack or no usable shatter is ignored (its tap sounds are checked like
any other); `null` means silent. Number options are clamped and invalid ones
ignored, as above.

### 7.1 Web API

```js
const glass = glassware.attach(element, config, options);  // returns a handle

glass.ready            // Promise: text color for the current config is decided
glass.update(config)   // merge over current settings; undefined resets a key
glass.refresh()        // re-measure the background (it changed behind the element)
glass.slide(speed)     // play the drag sound for a drag you track yourself (px per second; 0 = paused)
glass.endSlide()       // that drag is over: fade out and stop
glass.crack()          // add one crack stage (the last one shatters it), as a click would
glass.heal()           // fade the cracks away and start the count again
glass.crackStage       // 0 when whole, 1 ... n-1 while cracked (read only)
glass.detach()         // remove everything attach() added and restore the original state; stops sound
glass.config           // the validated config currently applied
glass.measurement      // what the latest measurement found: { luminance, contrastLuminance, color, source }
                       // (null before the first one, and when the mode is declared)
```

`options` (all optional):

```js
{
  // Pixels or a color for the area under the element, when CSS can't say
  // (canvas, video, WebGL). Receives the element's rectangle in viewport
  // coordinates. Return { width, height, data } (RGBA), { r, g, b, a },
  // or null to fall back to measuring the CSS background. May be async.
  sampleBackground: (rect) => ImagePixels | RGBA | null,

  // Replaces the built-in image reader, e.g. to read through your own
  // CORS-enabled proxy. Receives a URL, returns RGBA pixels or null.
  readPixels: (url) => Promise<ImagePixels | ArrayLike<number> | null>,

  // Called as the glass cracks, shatters and heals (§5.2). `info` is
  // { stage, stages, x, y, effect }: the stage reached (stages for the shatter),
  // the number of stages, the point of impact in the element's own pixels,
  // and the shatter effect.
  onCrack: (info) => void,
  onShatter: (info) => void,
  onHeal: (info) => void,
}
```

`measurement.contrastLuminance` is the value compared with the threshold; it
equals `measurement.luminance` over a uniform background and leans toward the
worst-case spot over a mixed one.

`measurement.source` says where the number came from: `custom` (your
sampler), `region` (the CSS background under the element), `color` (a solid
color), `image` (the whole image averaged) or `hint` (`data-glass-bg`).

Attaching an element that is already attached updates it. Everything
except the text color is applied before `attach()` returns; the text color
follows asynchronously (image sampling) and `ready` resolves when it is set.
Call `refresh()` when the background behind the element changes or the
element moves (a drag, a scroll, an animation frame). Native
implementations should offer the same operations under idiomatic names.

## 8. Supported Targets

- ✅ `<button>` — Phase 0
- ✅ Crackable glass on `<button>` — Phase 0.6
- 🔜 `<div>` / generic container — Phase 0.7
- 🔜 Android `View` — Phase 1
- 🔜 iOS `UIView`/SwiftUI `View` — Phase 2