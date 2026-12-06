# @glassware/core

## 0.3.0

### Minor Changes

- 79c9f79: Choose text color from the worst-case spot when the background under a button is mixed. A button over half navy and half cyan now gets light text, which can be read on both halves as far as possible, instead of the dark text an average would pick. `measurement` gains a `contrastLuminance` field with the value used for the decision; `luminance` is still the average.

## 0.2.0

### Minor Changes

- f6381be: Choose text color by contrast instead of a 50% brightness cutoff. Text now switches to dark at a background luminance of 0.19, where light and dark text are equally readable, so mid-tone backgrounds such as cyan, green or pink get dark text (about 6:1 contrast) instead of light text (under 3:1). The no-flicker margin is now 0.03.

### Patch Changes

- 14e96c5: Add a README with install, usage, options and limits, and fix the repository links.
