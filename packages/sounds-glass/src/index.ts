// Recorded glass sounds for Glassware.
//
//   import { attach } from '@glassware/core';
//   import { glass } from '@glassware/sounds-glass';
//
//   attach(button, { sound: glass.tap, slideSound: glass.slide });
//
// The shapes below match the sound options in @glassware/core. They are
// declared here too so this package has no dependency on it.

import { DRAG_LOOP, TAP_DEEP, TAP_GLASS } from './audio';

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

export interface GlassSoundPack {
    name: string;
    tap: TapSound;
    slide: SlideSound;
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
        usedFor: 'The ringing glass layer of the click.',
        changes:
            'Cut a single tap out of the longer recording, high-pass filtered at 150 Hz, lowered the pitch by about four semitones (slowed by 20%), faded the end, normalized and encoded as MP3.',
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
];