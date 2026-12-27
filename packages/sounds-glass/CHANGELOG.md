# @glassware/sounds-glass

## 0.3.0

### Minor Changes

- 5200581: Add the ting: `glassTing.tap`, a click sound made from the ringing glass of the original recording, at its original pitch and without the deep tap under it, so it is brighter and thinner than `glass.tap`. It is a separate export, so its audio (about 16 KB) is only bundled when you import it. `glass.tap` is unchanged.

## 0.2.0

### Minor Changes

- c64e0cc: Add sounds for crackable glass: four sets, `glassCrack`, `glassCrackBlend`, `glassCrackSynth` and `glassCrackLogant`. Each has three crack sounds, a shatter, and a soft click sound (`tap`) from the same crack so plain clicks lead into the cracks. Every recording is its own export, so a bundler keeps only the sets you import.

  Use them with `crackSound: glassCrack.crack` and, optionally, `sound: glassCrack.tap`. Needs a `@glassware/core` version with crack sounds.

  New credits: lsprice, unfa, JohanDeecke and logant547 (see CREDITS.md).

## 0.1.1

### Patch Changes

- d5a60b9: Releases now publish through npm trusted publishing. The sounds are unchanged.
