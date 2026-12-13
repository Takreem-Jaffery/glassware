---
'@glassware/core': minor
---

Recorded sounds. `sound` now also accepts a recorded tap (one or more audio files that play together, with a little random pitch and volume variation on every click), and the new `slideSound` option plays a looping sound while the button is dragged, getting louder the faster you drag. Recorded audio is decoded once, played through a limiter, and prepared when the button is pressed so the first click has no delay. `glass.slide(speed)` and `glass.endSlide()` drive the drag sound by hand. The ready-made glass sounds are in the new `@glassware/sounds-glass` package.