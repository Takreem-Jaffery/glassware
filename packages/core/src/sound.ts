// Button sounds (SPEC §5, §7).
//
// A sound is either the name of a built-in preset, which is synthesized in the
// browser with Web Audio (no audio files, nothing to host, works offline), or
// anything else, which is treated as the URL of an audio file.
//
// A sound can also be a recorded TapSound (see config.ts): one or more audio
// files that play together, each click slightly different in pitch and volume.
// Their audio is decoded once and cached, and everything passes through a
// limiter so quick repeated clicks cannot clip.
//
// Nothing here ever throws: a missing or blocked audio system just means the
// button stays quiet.

import {
    DEFAULT_PITCH_VARIATION,
    DEFAULT_VOLUME_VARIATION,
    resolveTapSound,
    type TapSound,
} from './config';

export const SOUND_PRESETS = ['click', 'tick', 'pop', 'glass'] as const;
export type SoundPreset = (typeof SOUND_PRESETS)[number];

export const DEFAULT_SOUND_VOLUME = 0.5;

export function isSoundPreset(value: unknown): value is SoundPreset {
    return typeof value === 'string' && (SOUND_PRESETS as readonly string[]).includes(value);
}

// One decaying tone. `endFrequency` makes the pitch glide, `peak` is the
// loudness at volume 1, `seconds` is how long it takes to die away.
interface Tone {
    type: OscillatorType;
    frequency: number;
    endFrequency?: number;
    peak: number;
    seconds: number;
}

const RECIPES: Record<SoundPreset, Tone[]> = {
    // A short, dry key press.
    click: [{ type: 'triangle', frequency: 1500, endFrequency: 600, peak: 0.5, seconds: 0.05 }],
    // The lightest of the four.
    tick: [{ type: 'sine', frequency: 2600, peak: 0.35, seconds: 0.03 }],
    // A soft low bubble.
    pop: [{ type: 'sine', frequency: 520, endFrequency: 180, peak: 0.6, seconds: 0.09 }],
    // A tap on a glass: a few high partials that ring out.
    glass: [
        { type: 'sine', frequency: 1760, peak: 0.5, seconds: 0.45 },
        { type: 'sine', frequency: 2640, peak: 0.3, seconds: 0.32 },
        { type: 'sine', frequency: 3520, peak: 0.18, seconds: 0.22 },
        { type: 'sine', frequency: 5280, peak: 0.08, seconds: 0.12 },
    ],
};

const ATTACK_SECONDS = 0.002;
const SILENCE = 0.0001; // exponential ramps can't reach 0

interface AudioGlobals {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
    Audio?: typeof Audio;
    fetch?: typeof fetch;
}

function globals(): AudioGlobals {
    return globalThis as unknown as AudioGlobals;
}

// One context is shared by every button on the page. It is created on the
// first sound, which is inside a click, so browsers allow it to start.
let context: AudioContext | null = null;

function getContext(): AudioContext | null {
    if (context) return context;
    const g = globals();
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctor) return null;
    try {
        context = new Ctor();
    } catch {
        context = null;
    }
    return context;
}

// Close the shared audio context. Mostly useful in tests; a page rarely needs it.
export function resetSound(): void {
    const old = context;
    context = null;
    bus = null;
    buffers.clear();
    bytes.clear();
    try {
        void old?.close?.()?.catch?.(() => {});
    } catch {
        // ignore
    }
}

// ---- Recorded taps ----------------------------------------------------

// The raw bytes of each file, fetched once. These do not need an audio context,
// so they can be loaded as soon as a button is attached.
const bytes = new Map<string, Promise<ArrayBuffer | null>>();
// Decoded audio, per context.
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let bus: AudioNode | null = null;

// Decode a data: URL ourselves, so it works under any content security policy
// and without a network request.
function dataUrlBytes(url: string): ArrayBuffer | null {
    const comma = url.indexOf(',');
    if (comma < 0) return null;
    const head = url.slice(0, comma);
    const payload = url.slice(comma + 1);
    let binary: string;
    try {
        binary = /;base64$/i.test(head) ? atob(payload) : decodeURIComponent(payload);
    } catch {
        return null;
    }
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
    return out.buffer;
}

function loadBytes(url: string): Promise<ArrayBuffer | null> {
    const cached = bytes.get(url);
    if (cached) return cached;
    const promise = (async () => {
        if (url.startsWith('data:')) return dataUrlBytes(url);
        const doFetch = globals().fetch;
        if (!doFetch) return null;
        const response = await doFetch(url);
        if (!response.ok) return null;
        return await response.arrayBuffer();
    })().catch(() => null);
    bytes.set(url, promise);
    // A failed load is not remembered, so the next click can try again.
    void promise.then((value) => {
        if (value === null && bytes.get(url) === promise) bytes.delete(url);
    });
    return promise;
}

function loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const cached = buffers.get(url);
    if (cached) return cached;
    const promise = loadBytes(url)
        .then(async (data) => {
            if (!data) return null;
            // decodeAudioData takes ownership of what it is given, so give it a copy.
            return await ctx.decodeAudioData(data.slice(0));
        })
        .catch(() => null);
    buffers.set(url, promise);
    void promise.then((value) => {
        if (value === null && buffers.get(url) === promise) buffers.delete(url);
    });
    return promise;
}

// Everything recorded goes through one limiter before the speakers.
function getBus(ctx: AudioContext): AudioNode {
    if (bus) return bus;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 3;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);
    bus = limiter;
    return bus;
}

function resumeContext(ctx: AudioContext): void {
    if (ctx.state === 'suspended') {
        try {
            void ctx.resume().catch(() => {});
        } catch {
            // ignore
        }
    }
}

// Start fetching a recorded sound's files now, so they are ready by the first
// click. Safe to call any time; does nothing for presets and URLs.
export function preloadSound(sound: unknown): void {
    try {
        const tap = resolveTapSound(sound);
        if (tap) for (const layer of tap.layers) void loadBytes(layer.url);
    } catch {
        // ignore
    }
}

// Get a recorded sound ready to play instantly: create the audio context and
// decode the files. Call it from a user gesture (a button press) so browsers
// allow the context to start.
export function warmSound(sound: unknown): void {
    try {
        const tap = resolveTapSound(sound);
        if (!tap) return;
        const ctx = getContext();
        if (!ctx) return;
        resumeContext(ctx);
        for (const layer of tap.layers) void loadBuffer(ctx, layer.url);
    } catch {
        // ignore
    }
}

const randomSigned = () => Math.random() * 2 - 1;

function playTap(tap: TapSound, volume: number): void {
    const ctx = getContext();
    if (!ctx) return;
    resumeContext(ctx);
    const pitch = tap.pitchVariation ?? DEFAULT_PITCH_VARIATION;
    const loudness = tap.volumeVariation ?? DEFAULT_VOLUME_VARIATION;
    const loads = tap.layers.map((layer) => loadBuffer(ctx, layer.url));
    // Decided now, at the click, not whenever the files finish loading.
    const shifts = tap.layers.map(() => ({
        rate: 1 + randomSigned() * pitch,
        decibels: randomSigned() * loudness,
    }));

    void Promise.all(loads)
        .then((decoded) => {
            // The context was reset while the files were loading.
            if (ctx !== context) return;
            const out = getBus(ctx);
            const start = ctx.currentTime;
            tap.layers.forEach((layer, i) => {
                const buffer = decoded[i];
                if (!buffer) return;
                const source = ctx.createBufferSource();
                source.buffer = buffer;
                source.playbackRate.value = shifts[i].rate;
                const gain = ctx.createGain();
                gain.gain.value = (layer.gain ?? 1) * volume * Math.pow(10, shifts[i].decibels / 20);
                source.connect(gain);
                gain.connect(out);
                source.onended = () => {
                    try {
                        source.disconnect();
                        gain.disconnect();
                    } catch {
                        // ignore
                    }
                };
                source.start(start + (layer.delay ?? 0));
            });
        })
        .catch(() => {});
}

// Whether this environment can play any sound at all.
export function supportsSound(): boolean {
    const g = globals();
    return !!(g.AudioContext ?? g.webkitAudioContext ?? g.Audio);
}

function clampVolume(volume: number): number {
    if (typeof volume !== 'number' || !Number.isFinite(volume)) return DEFAULT_SOUND_VOLUME;
    return Math.min(1, Math.max(0, volume));
}

function playPreset(name: SoundPreset, volume: number): void {
    const ctx = getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
        try {
            void ctx.resume().catch(() => {});
        } catch {
            // ignore
        }
    }

    const start = ctx.currentTime;
    for (const tone of RECIPES[name]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = tone.type;

        const end = start + tone.seconds;
        osc.frequency.setValueAtTime(tone.frequency, start);
        if (tone.endFrequency !== undefined) {
            osc.frequency.exponentialRampToValueAtTime(tone.endFrequency, end);
        }

        const peak = Math.max(SILENCE * 2, tone.peak * volume);
        gain.gain.setValueAtTime(SILENCE, start);
        gain.gain.linearRampToValueAtTime(peak, start + ATTACK_SECONDS);
        gain.gain.exponentialRampToValueAtTime(SILENCE, end);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.02);
    }
}

function playUrl(url: string, volume: number): void {
    const Ctor = globals().Audio;
    if (!Ctor) return;
    const audio = new Ctor(url);
    audio.volume = volume;
    const result = audio.play();
    // Browsers reject play() when blocked or when the file can't load.
    if (result && typeof result.catch === 'function') result.catch(() => {});
}

// Play a sound. `sound` is a preset name, an audio URL or a recorded TapSound;
// `volume` is 0 to 1.
export function playSound(
    sound: string | TapSound | null | undefined,
    volume: number = DEFAULT_SOUND_VOLUME
): void {
    const level = clampVolume(volume);
    if (level === 0) return;
    try {
        if (typeof sound === 'string') {
            if (!sound.trim()) return;
            if (isSoundPreset(sound)) playPreset(sound, level);
            else playUrl(sound.trim(), level);
        } else if (sound && typeof sound === 'object') {
            const tap = resolveTapSound(sound);
            if (tap) playTap(tap, level);
        }
    } catch {
        // A broken audio system must never break the button.
    }
}