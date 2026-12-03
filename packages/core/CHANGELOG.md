# @glassware/core

## 0.2.0

### Minor Changes

- f6381be: Choose text color by contrast instead of a 50% brightness cutoff. Text now switches to dark at a background luminance of 0.19, where light and dark text are equally readable, so mid-tone backgrounds such as cyan, green or pink get dark text (about 6:1 contrast) instead of light text (under 3:1). The no-flicker margin is now 0.03.

### Patch Changes

- 14e96c5: Add a README with install, usage, options and limits, and fix the repository links.
