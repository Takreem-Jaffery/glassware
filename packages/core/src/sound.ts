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
    resolveCrackSound,
    resolveSlideSound,
    resolveTapSound,
    type CrackSound,
    type ShatterEffect,
    type TapSound,
} from './config';
import { SHATTER_SECONDS } from './crack-visual';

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
        for (const url of urlsOf(sound)) void loadBytes(url);
    } catch {
        // ignore
    }
}

// The audio files a recorded tap or a slide sound needs.
function urlsOf(sound: unknown): string[] {
    const crack = resolveCrackSound(sound);
    if (crack) {
        return [...crack.cracks, crack.shatter].flatMap((tap) => tap.layers.map((layer) => layer.url));
    }
    const tap = resolveTapSound(sound);
    if (tap) return tap.layers.map((layer) => layer.url);
    if (sound && typeof sound === 'object') {
        const slide = resolveSlideSound(sound);
        if (slide) return [slide.url];
    }
    return [];
}

// Get a recorded sound ready to play instantly: create the audio context and
// decode the files. Call it from a user gesture (a button press) so browsers
// allow the context to start.
export function warmSound(sound: unknown): void {
    try {
        const urls = urlsOf(sound);
        if (urls.length === 0) return;
        const ctx = getContext();
        if (!ctx) return;
        resumeContext(ctx);
        for (const url of urls) void loadBuffer(ctx, url);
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

// ---- Crack and shatter sounds ----------------------------------------

// Play the sound for one crack stage (1 is the first). Stages past the last recorded
// crack reuse the last one.
export function playCrackStage(sound: CrackSound | null | undefined, stage: number, volume: number): void {
    const level = clampVolume(volume);
    if (level === 0) return;
    try {
        const resolved = resolveCrackSound(sound);
        if (!resolved) return;
        const index = Math.min(resolved.cracks.length, Math.max(1, Math.round(stage))) - 1;
        playTap(resolved.cracks[index], level);
    } catch {
        // A broken audio system must never break the button.
    }
}

// The shatter sound is shorter than the animation it goes with, so it is stretched: after
// the recording itself has died down, small fragments of its own loud part carry on,
// getting sparser and quieter until the last piece is gone.
const SHATTER_STOP_EARLY = 0.03; // seconds; the sound ends just before the animation does
const SHATTER_FADE_START = 0.25; // seconds; the fade begins here, as the pieces begin to go
const SHATTER_MIN = 0.35; // seconds; never shorter than this
const SHATTER_REDUCED = 0.4; // seconds; with reduced motion there are no pieces, so keep it brief
const GRAIN_BELOW_PEAK = 24; // dB; fragments sit this far under the impact

// How long the shatter sound lasts, in seconds.
export function shatterSoundSeconds(effect: ShatterEffect, length: number, reducedMotion: boolean): number {
    const fraction = typeof length === 'number' && Number.isFinite(length) ? Math.min(1, Math.max(0.2, length)) : 1;
    const full = (SHATTER_SECONDS[effect] ?? SHATTER_SECONDS.fall) - SHATTER_STOP_EARLY;
    const seconds = Math.max(SHATTER_MIN, full * fraction);
    return reducedMotion ? Math.min(seconds, SHATTER_REDUCED) : seconds;
}

interface Loudness {
    peak: number; // loudest 25 ms window (linear)
    bodyStart: number; // seconds: just after the impact
    bodyEnd: number; // seconds: where the recording is 30 dB under its peak
    bodyRms: number;
    quietAt: number; // seconds
}

const loudness = new WeakMap<AudioBuffer, Loudness>();

function loudnessOf(buffer: AudioBuffer): Loudness | null {
    const known = loudness.get(buffer);
    if (known) return known;
    if (typeof buffer.getChannelData !== 'function') return null;
    const data = buffer.getChannelData(0);
    const window = Math.max(1, Math.round(buffer.sampleRate * 0.025));
    const rms: number[] = [];
    for (let k = 0; k + window <= data.length; k += window) {
        let sum = 0;
        for (let i = k; i < k + window; i++) sum += data[i] * data[i];
        rms.push(Math.sqrt(sum / window));
    }
    if (rms.length < 3) return null;
    let peak = 0;
    let at = 0;
    rms.forEach((value, i) => {
        if (value > peak) {
            peak = value;
            at = i;
        }
    });
    if (peak <= 0) return null;
    const floor = peak * Math.pow(10, -30 / 20);
    let quiet = rms.length - 1;
    for (let i = at; i < rms.length; i++) {
        if (rms[i] < floor) {
            quiet = i;
            break;
        }
    }
    const bodyStart = (at + 1) * 0.025;
    const bodyEnd = Math.max(bodyStart + 0.1, Math.min(quiet * 0.025, buffer.duration - 0.05));
    let sum = 0;
    let count = 0;
    for (let i = at + 1; i * 0.025 < bodyEnd && i < rms.length; i++) {
        sum += rms[i] * rms[i];
        count++;
    }
    const result = {
        peak,
        bodyStart,
        bodyEnd,
        bodyRms: Math.max(1e-4, Math.sqrt(sum / Math.max(1, count))),
        quietAt: quiet * 0.025,
    };
    loudness.set(buffer, result);
    return result;
}

export function playShatterSound(
    sound: CrackSound | null | undefined,
    volume: number,
    effect: ShatterEffect,
    length: number,
    reducedMotion = false
): void {
    const level = clampVolume(volume);
    if (level === 0) return;
    try {
        const resolved = resolveCrackSound(sound);
        const ctx = getContext();
        if (!resolved || !ctx) return;
        resumeContext(ctx);
        const tap = resolved.shatter;
        const pitch = tap.pitchVariation ?? DEFAULT_PITCH_VARIATION;
        const spread = tap.volumeVariation ?? DEFAULT_VOLUME_VARIATION;
        const loads = tap.layers.map((layer) => loadBuffer(ctx, layer.url));
        const shifts = tap.layers.map(() => ({
            rate: 1 + randomSigned() * pitch,
            decibels: randomSigned() * spread,
        }));
        const end = shatterSoundSeconds(effect, length, reducedMotion);
        const fadeStart = Math.min(SHATTER_FADE_START, end * 0.5);

        void Promise.all(loads)
            .then((decoded) => {
                if (ctx !== context) return;
                const out = getBus(ctx);
                const start = ctx.currentTime;
                // One envelope for the whole shatter: full level, then down to nothing.
                const envelope = ctx.createGain();
                const steps = 48;
                const curve = new Float32Array(steps);
                for (let i = 0; i < steps; i++) curve[i] = Math.pow(1 - i / (steps - 1), 1.4);
                envelope.gain.setValueAtTime(1, start + fadeStart);
                envelope.gain.setValueCurveAtTime(curve, start + fadeStart, Math.max(0.05, end - fadeStart));
                envelope.connect(out);

                const stopAll: Array<() => void> = [];
                tap.layers.forEach((layer, i) => {
                    const buffer = decoded[i];
                    if (!buffer) return;
                    const source = ctx.createBufferSource();
                    source.buffer = buffer;
                    source.playbackRate.value = shifts[i].rate;
                    const gain = ctx.createGain();
                    const base = (layer.gain ?? 1) * level * Math.pow(10, shifts[i].decibels / 20);
                    gain.gain.value = base;
                    source.connect(gain);
                    gain.connect(envelope);
                    const startAt = start + (layer.delay ?? 0);
                    source.start(startAt);
                    source.stop(start + end + 0.05);
                    stopAll.push(() => {
                        try {
                            source.disconnect();
                            gain.disconnect();
                        } catch {
                            // ignore
                        }
                    });
                    // The first layer carries the tail.
                    if (i === 0) {
                        addShatterTail(ctx, buffer, envelope, start, end, shifts[i].rate, base);
                    }
                    source.onended = () => stopAll.forEach((fn) => fn());
                });
            })
            .catch(() => {});
    } catch {
        // A broken audio system must never break the button.
    }
}

function addShatterTail(
    ctx: AudioContext,
    buffer: AudioBuffer,
    target: AudioNode,
    start: number,
    end: number,
    rate: number,
    base: number
): void {
    const profile = loudnessOf(buffer);
    if (!profile) return;
    const tailFrom = Math.max(0.2, Math.min(buffer.duration * 0.55, profile.quietAt / rate));
    if (end <= tailFrom + 0.05) return;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 7000;
    lowpass.connect(target);
    // Quiet enough to sit under the impact, loud enough to be heard, never more than 4x.
    const makeup = Math.min(4, (profile.peak * Math.pow(10, -GRAIN_BELOW_PEAK / 20)) / profile.bodyRms);
    let t = tailFrom;
    while (t < end - 0.04) {
        const progress = (t - tailFrom) / (end - tailFrom); // 0 at the start of the tail, 1 at the end
        const length = 0.07 + Math.random() * 0.08;
        const room = Math.max(0.02, profile.bodyEnd - profile.bodyStart - length);
        const offset = profile.bodyStart + Math.random() * room;
        const grain = ctx.createBufferSource();
        grain.buffer = buffer;
        grain.playbackRate.value = 1 + randomSigned() * 0.12;
        const gain = ctx.createGain();
        const peak = base * makeup * Math.pow(1 - progress, 1.2);
        gain.gain.setValueAtTime(0, start + t);
        gain.gain.linearRampToValueAtTime(peak, start + t + 0.02);
        gain.gain.linearRampToValueAtTime(0, start + t + length);
        grain.connect(gain);
        gain.connect(lowpass);
        grain.onended = () => {
            try {
                grain.disconnect();
                gain.disconnect();
            } catch {
                // ignore
            }
        };
        grain.start(start + t, offset, length + 0.02);
        t += (0.05 + Math.random() * 0.05) * (1 + progress * 1.8); // sparser toward the end
    }
}

// ---- Slide sound ------------------------------------------------------

// Dragging faster than this many pixels per second is full volume.
export const SLIDE_FULL_SPEED = 1500;
// Slower than this counts as standing still.
export const SLIDE_MIN_SPEED = 20;
const SLIDE_PEAK = 0.8;
const SLIDE_ATTACK = 0.03; // seconds; how quickly it swells when the drag speeds up
const SLIDE_RELEASE = 0.12; // seconds; how quickly it fades when the drag slows or stops

// How loud a drag speed (pixels per second) is, 0 to 1. Only the volume
// follows the speed; the pitch never changes.
export function slideLevel(speed: number): number {
    if (typeof speed !== 'number' || !Number.isFinite(speed) || speed < SLIDE_MIN_SPEED) return 0;
    return Math.pow(Math.min(1, speed / SLIDE_FULL_SPEED), 1.2);
}

export interface SlideVoice {
    // Tell it how fast the drag is going, in pixels per second. 0 is a pause.
    move(speed: number): void;
    // The drag is over: fade out and stop.
    end(): void;
}

// One drag's worth of sound. The loop starts the first time the drag moves, at
// a random point so repeated drags don't sound the same.
export function createSlideVoice(
    sound: unknown,
    volume: number = DEFAULT_SOUND_VOLUME
): SlideVoice {
    const spec = resolveSlideSound(sound);
    const level = clampVolume(volume);
    let speedLevel = 0;
    let started = false;
    let ended = false;
    let ctx: AudioContext | null = null;
    let gain: GainNode | null = null;
    let source: AudioBufferSourceNode | null = null;
    let lastTarget = 0;

    const apply = (): void => {
        if (!ctx || !gain) return;
        try {
            const target = speedLevel * (spec?.gain ?? 1) * level * SLIDE_PEAK;
            const rising = target > lastTarget;
            gain.gain.setTargetAtTime(target, ctx.currentTime, rising ? SLIDE_ATTACK : SLIDE_RELEASE);
            lastTarget = target;
        } catch {
            // ignore
        }
    };

    const begin = (): void => {
        if (started || ended || !spec || level === 0) return;
        started = true;
        const c = getContext();
        if (!c) return;
        resumeContext(c);
        void loadBuffer(c, spec.url)
            .then((buffer) => {
                if (!buffer || ended || c !== context) return;
                ctx = c;
                gain = c.createGain();
                gain.gain.value = 0;
                source = c.createBufferSource();
                source.buffer = buffer;
                source.loop = true;
                source.connect(gain);
                gain.connect(getBus(c));
                source.start(c.currentTime, Math.random() * (buffer.duration || 0));
                apply();
            })
            .catch(() => {});
    };

    return {
        move(speed) {
            if (ended || !spec || level === 0) return;
            speedLevel = slideLevel(speed);
            if (speedLevel > 0) begin();
            apply();
        },
        end() {
            if (ended) return;
            ended = true;
            speedLevel = 0;
            apply();
            const playing = source;
            const bridge = gain;
            if (playing && ctx) {
                try {
                    playing.onended = () => {
                        try {
                            playing.disconnect();
                            bridge?.disconnect();
                        } catch {
                            // ignore
                        }
                    };
                    playing.stop(ctx.currentTime + SLIDE_RELEASE * 5);
                } catch {
                    // ignore
                }
            }
        },
    };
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