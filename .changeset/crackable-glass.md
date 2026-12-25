---
'@glassware/core': minor
---

Add crackable glass. Set `crack: true` and a glass button cracks when it is clicked quickly (or after a number of clicks), gets more cracked with each click, then shatters and fades back whole.

- Two triggers: `rapid` (five fast clicks, then every click adds a stage) and `count`. 3 to 5 stages, and the cracks heal on their own after a pause (`healAfter`).
- Three shatter effects, `fall`, `dissolve` and `crumble`, on frosted and watery glass. The pieces that leave are exactly the pieces the cracks outlined. Reduced motion gets a quick fade.
- A new `crackSound` option plays one sound per crack stage and a shatter sound that fades out with the pieces. `crack.shatterSoundLength` shortens it. A click that cracks the glass plays the crack sound instead of the click sound.
- `glass.crack()`, `glass.heal()` and `glass.crackStage` on the handle, `onCrack`, `onShatter` and `onHeal` callbacks, and a `data-glass-crack` attribute for styling.
- Cracking never blocks the button's own click, and disabled buttons never crack. The `crack` key was reserved before and did nothing; it now enables this feature.