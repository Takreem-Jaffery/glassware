---
"@glassware/core": minor
---

Choose text color from the worst-case spot when the background under a button is mixed. A button over half navy and half cyan now gets light text, which can be read on both halves as far as possible, instead of the dark text an average would pick. `measurement` gains a `contrastLuminance` field with the value used for the decision; `luminance` is still the average.