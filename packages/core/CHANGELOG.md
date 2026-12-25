# @glassware/core

## 0.5.0

### Minor Changes

- c64e0cc: Add crackable glass. Set `crack: true` and a glass button cracks when it is clicked quickly (or after a number of clicks), gets more cracked with each click, then shatters and fades back whole.

  - Two triggers: `rapid` (five fast clicks, then every click adds a stage) and `count`. 3 to 5 stages, and the cracks heal on their own after a pause (`healAfter`).
  - Three shatter effects, `fall`, `dissolve` and `crumble`, on frosted and watery glass. The pieces that leave are exactly the pieces the cracks outlined. Reduced motion gets a quick fade.
  - A new `crackSound` option plays one sound per crack stage and a shatter sound that fades out with the pieces. `crack.shatterSoundLength` shortens it. A click that cracks the glass plays the crack sound instead of the click sound.
  - `glass.crack()`, `glass.heal()` and `glass.crackStage` on the handle, `onCrack`, `onShatter` and `onHeal` callbacks, and a `data-glass-crack` attribute for styling.
  - Cracking never blocks the button's own click, and disabled buttons never crack. The `crack` key was reserved before and did nothing; it now enables this feature.

## 0.4.0

### Minor Changes

- 5f53d8f: Recorded sounds. `sound` now also accepts a recorded tap (one or more audio files that play together, with a little random pitch and volume variation on every click), and the new `slideSound` option plays a looping sound while the button is dragged, getting louder the faster you drag. Recorded audio is decoded once, played through a limiter, and prepared when the button is pressed so the first click has no delay. `glass.slide(speed)` and `glass.endSlide()` drive the drag sound by hand. The ready-made glass sounds are in the new `@glassware/sounds-glass` package.

## 0.3.0

### Minor Changes

- 79c9f79: Choose text color from the worst-case spot when the background under a button is mixed. A button over half navy and half cyan now gets light text, which can be read on both halves as far as possible, instead of the dark text an average would pick. `measurement` gains a `contrastLuminance` field with the value used for the decision; `luminance` is still the average.

## 0.2.0

### Minor Changes

- f6381be: Choose text color by contrast instead of a 50% brightness cutoff. Text now switches to dark at a background luminance of 0.19, where light and dark text are equally readable, so mid-tone backgrounds such as cyan, green or pink get dark text (about 6:1 contrast) instead of light text (under 3:1). The no-flicker margin is now 0.03.

### Patch Changes

- 14e96c5: Add a README with install, usage, options and limits, and fix the repository links.
