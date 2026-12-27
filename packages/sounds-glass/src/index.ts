// Recorded glass sounds for Glassware.
//
//   import { attach } from '@glassware/core';
//   import { glass, glassCrack } from '@glassware/sounds-glass';
//
//   attach(button, {
//       sound: glass.tap,
//       slideSound: glass.slide,
//       crack: true,
//       crackSound: glassCrack.crack,
//   });
//
// The shapes below match the sound options in @glassware/core. They are
// declared here too so this package has no dependency on it.

import {
    CRACK_LOGANT_1,
    CRACK_LOGANT_2,
    CRACK_LOGANT_3,
    CRACK_REAL_1,
    CRACK_REAL_2,
    CRACK_REAL_3,
    CRACK_SYNTH_1,
    CRACK_SYNTH_2,
    CRACK_SYNTH_3,
    DRAG_LOOP,
    SHATTER_BLEND,
    SHATTER_LOGANT,
    SHATTER_SYNTH,
    SHATTER_UNFA,
    TAP_CRACK_LOGANT,
    TAP_CRACK_REAL,
    TAP_CRACK_SYNTH,
    TAP_DEEP,
    TAP_GLASS,
    TAP_TING,
} from './audio';

// One recording inside a tap. `gain` is its loudness relative to the other
// layers, `delay` is how many seconds after the click it starts.
export interface TapLayer {
    url: string;
    gain?: number;
    delay?: number;
}

// A click: its layers play together. Every click shifts each layer's pitch by a
// random amount up to `pitchVariation` (0.03 means up to 3%) and its loudness
// by up to `volumeVariation` decibels, so repeated clicks never sound identical.
export interface TapSound {
    layers: TapLayer[];
    pitchVariation?: number;
    volumeVariation?: number;
}

// A sound that plays while a button is dragged. `url` is a seamless loop; the
// player loops it and follows the drag speed with its loudness.
export interface SlideSound {
    url: string;
    gain?: number;
}

// The sounds of crackable glass: one per crack stage (the last is reused for any
// later stage) and one for the shatter, which fades out with the flying pieces.
export interface CrackSound {
    cracks: TapSound[];
    shatter: TapSound;
}

export interface GlassSoundPack {
    name: string;
    tap: TapSound;
    slide: SlideSound;
}

// A click sound of its own: the same recording as the ringing layer of `glass.tap`, at its original
// pitch and without the deep tap under it, so it is brighter and thinner.
export interface GlassTingPack {
    name: string;
    tap: TapSound;
}

export interface GlassCrackPack {
    name: string;
    crack: CrackSound;
    // A click sound made from the same crack, so plain clicks lead into the cracks:
    // use it as `sound`. It is a short, soft version of the first crack.
    tap: TapSound;
}

export const glass: GlassSoundPack = {
    name: 'glass',
    tap: {
        layers: [
            // A deep, dry tap on glass.
            { url: TAP_DEEP, gain: 1 },
            // A ringing glass tone, lowered by about four semitones. It starts a
            // hair after the tap so its first peak lands on the tap's.
            { url: TAP_GLASS, gain: 0.7, delay: 0.01 },
        ],
        pitchVariation: 0.03,
        volumeVariation: 1.5,
    },
    slide: {
        // Glass dragged across a hard surface, as a seamless loop.
        url: DRAG_LOOP,
        gain: 1,
    },
};

// The ting: a click sound to use instead of `glass.tap`. It is its own export, so a bundler keeps its
// audio only when you import it.
//
//   attach(button, { sound: glassTing.tap, slideSound: glass.slide });
export const glassTing: GlassTingPack = {
    name: 'glass-ting',
    tap: {
        layers: [{ url: TAP_TING, gain: 1 }],
        pitchVariation: 0.03,
        volumeVariation: 1.5,
    },
};

// ---- Crackable glass --------------------------------------------------
//
// Four sets. Each recording is its own export, so a bundler keeps only the
// sets you import. All of them add a little pitch and loudness variation to
// every play, like the taps do.
//
//   glassCrack         real cracks, then a softened real shatter (the default)
//   glassCrackBlend    the same cracks, with a shatter that has a glass scatter under it
//   glassCrackSynth    synthesized cracks and a synthesized shatter
//   glassCrackLogant   real cracks that open with the start of the shatter, then that shatter
//
// Each set also has a `tap`, a soft click sound from the same crack:
//
//   attach(button, { sound: glassCrack.tap, crack: true, crackSound: glassCrack.crack });
//
// so the clicks before the glass cracks already sound like it is about to.

const VARIATION = { pitchVariation: 0.03, volumeVariation: 1.5 } as const;

// The taps are the first crack's opening, half as loud (6 dB under it) so the clicks build up
// to the cracks. They vary a little more, because they are heard many times in a row.
const TAP_GAIN = 0.5;
const TAP_VARIATION = { pitchVariation: 0.05, volumeVariation: 2 } as const;

export const glassCrack: GlassCrackPack = {
    name: 'glass-crack',
    crack: {
        cracks: [
            { layers: [{ url: CRACK_REAL_1 }], ...VARIATION },
            { layers: [{ url: CRACK_REAL_2 }], ...VARIATION },
            { layers: [{ url: CRACK_REAL_3 }], ...VARIATION },
        ],
        shatter: { layers: [{ url: SHATTER_UNFA }], ...VARIATION },
    },
    tap: { layers: [{ url: TAP_CRACK_REAL, gain: TAP_GAIN }], ...TAP_VARIATION },
};

export const glassCrackBlend: GlassCrackPack = {
    name: 'glass-crack-blend',
    crack: {
        cracks: [
            { layers: [{ url: CRACK_REAL_1 }], ...VARIATION },
            { layers: [{ url: CRACK_REAL_2 }], ...VARIATION },
            { layers: [{ url: CRACK_REAL_3 }], ...VARIATION },
        ],
        shatter: { layers: [{ url: SHATTER_BLEND }], ...VARIATION },
    },
    tap: { layers: [{ url: TAP_CRACK_REAL, gain: TAP_GAIN }], ...TAP_VARIATION },
};

export const glassCrackSynth: GlassCrackPack = {
    name: 'glass-crack-synth',
    crack: {
        cracks: [
            { layers: [{ url: CRACK_SYNTH_1 }], ...VARIATION },
            { layers: [{ url: CRACK_SYNTH_2 }], ...VARIATION },
            { layers: [{ url: CRACK_SYNTH_3 }], ...VARIATION },
        ],
        shatter: { layers: [{ url: SHATTER_SYNTH }], ...VARIATION },
    },
    tap: { layers: [{ url: TAP_CRACK_SYNTH, gain: TAP_GAIN }], ...TAP_VARIATION },
};

export const glassCrackLogant: GlassCrackPack = {
    name: 'glass-crack-logant',
    crack: {
        cracks: [
            { layers: [{ url: CRACK_LOGANT_1 }], ...VARIATION },
            { layers: [{ url: CRACK_LOGANT_2 }], ...VARIATION },
            { layers: [{ url: CRACK_LOGANT_3 }], ...VARIATION },
        ],
        shatter: { layers: [{ url: SHATTER_LOGANT }], ...VARIATION },
    },
    tap: { layers: [{ url: TAP_CRACK_LOGANT, gain: TAP_GAIN }], ...TAP_VARIATION },
};

export interface Credit {
    title: string;
    author: string;
    source: string;
    license: string;
    licenseUrl: string;
    usedFor: string;
    changes: string;
}

// Where every recording came from. Most of these licenses require crediting
// the author, so if you ship this package in an app, show this list somewhere
// (an about page or a credits screen) or reproduce CREDITS.md.
export const credits: Credit[] = [
    {
        title: 'Glass Tap',
        author: 'Cpfcfan10',
        source: 'https://freesound.org/s/846554/',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        usedFor: 'The deep tap layer of the click.',
        changes: 'Removed DC offset, high-pass filtered at 30 Hz, faded the end, normalized and encoded as MP3.',
    },
    {
        title: 'Glass Tap w Liquid.WAV',
        author: 'PrimeJunt',
        source: 'https://freesound.org/s/135638/',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        usedFor: 'The ringing glass layer of the click, and the click sound of the glassTing pack.',
        changes:
            'Cut a single tap out of the longer recording, high-pass filtered at 150 Hz, lowered the pitch by about four semitones (slowed by 20%), faded the end, normalized and encoded as MP3. The ting is the loudest ping of the same recording, cut out at its original pitch and encoded as MP3.',
    },
    {
        title: 'dragging empty glass container on hard floor - 2',
        author: 'FOSSarts',
        source: 'https://freesound.org/s/762356/',
        license: 'CC0 1.0',
        licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
        usedFor: 'The drag sound.',
        changes:
            'Took a steady stretch of the recording and crossfaded its ends into a seamless loop, converted to mono at 32 kHz.',
    },
    {
        title: 'gt16.aif',
        author: 'lsprice',
        source: 'https://freesound.org/s/88915/',
        license: 'CC BY 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
        usedFor: 'The crack sounds and click sounds of the glassCrack and glassCrackBlend sets, and the crack that opens the glassCrackLogant cracks and click sound.',
        changes:
            'Trimmed to the crack, faded the end, normalized, made three copies at slightly different pitch and loudness (one per crack stage) and encoded as mono MP3.',
    },
    {
        title: 'Glass Break',
        author: 'unfa',
        source: 'https://freesound.org/s/221528/',
        license: 'CC0 1.0',
        licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
        usedFor: 'The shatter of the glassCrack and glassCrackBlend sets.',
        changes:
            'Cut out the break, softened the first moments of the impact and rolled off its harshest highs, faded the end, normalized and encoded as mono MP3. No credit is required, and it is given anyway.',
    },
    {
        title: 'Glass Hit (34).wav',
        author: 'JohanDeecke',
        source: 'https://freesound.org/s/368341/',
        license: 'CC BY 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
        usedFor: 'The glass scatter under the shatter of the glassCrackBlend set.',
        changes:
            'High-pass filtered at 100 Hz, faded the end, normalized, mixed quietly under the unfa shatter and encoded as mono MP3.',
    },
    {
        title: 'glass shattering',
        author: 'logant547',
        source: 'https://freesound.org/s/837703/',
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        usedFor: 'The shatter of the glassCrackLogant set, and the first moments of each of its cracks and of its click sound.',
        changes:
            'Cut about one second (10.7 s to 11.7 s) out of the longer recording, high-pass filtered at 60 Hz, faded the end, normalized and encoded as mono MP3. The start of the shatter was also mixed into the three crack sounds.',
    },
];