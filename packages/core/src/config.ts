import type { BackgroundTone } from './visual';

// SPEC §7 config schema (web).
export type GlassType = 'frosted' | 'watery';

// One recording inside a sampled tap (see TapSound).
export interface TapLayer {
    url: string; // an audio file URL, or a data: URL
    gain?: number; // loudness relative to the other layers, 0-4 (default 1)
    delay?: number; // seconds after the click this layer starts, 0-1 (default 0)
}

// A recorded click made of one or more layers that play together. Every click
// shifts each layer's pitch by a random amount up to `pitchVariation` (0.03 is
// up to 3%) and its loudness by up to `volumeVariation` decibels, so repeated
// clicks never sound identical. Sound packs such as @glassware/sounds-glass
// export these.
export interface TapSound {
    layers: TapLayer[];
    pitchVariation?: number; // 0-0.25 (default 0.03)
    volumeVariation?: number; // dB, 0-12 (default 1.5)
}

// A sound that plays while a button is dragged. `url` is a seamless loop (it is
// repeated for as long as the drag lasts); its loudness follows the drag speed.
// Sound packs such as @glassware/sounds-glass export these.
export interface SlideSound {
    url: string; // an audio file URL, or a data: URL
    gain?: number; // loudness, 0-4 (default 1)
}

// The sounds of crackable glass. `cracks` are played one per crack stage (stage 1 plays
// the first, stage 2 the second, and so on; later stages reuse the last one). `shatter`
// plays when the glass breaks and fades out with the flying pieces. Sound packs such as
// @glassware/sounds-glass export these.
export interface CrackSound {
    cracks: TapSound[];
    shatter: TapSound;
}

export type CrackTrigger = 'rapid' | 'count';
export type ShatterEffect = 'fall' | 'dissolve' | 'crumble';

// Settings for crackable glass. Cracking is cosmetic only: the button's own
// click always fires, and a disabled button never cracks.
export interface CrackConfig {
    enabled?: boolean; // default true when a crack object is given
    // 'rapid' (default): `rapidClicks` clicks within `rapidWindow` ms start the
    // crack, then every click adds a stage. 'count': the first `clicksUntilCrack`
    // clicks do nothing, then every click adds a stage.
    trigger?: CrackTrigger;
    stages?: number; // 3-5, default 4: stages - 1 crack levels, then the last click shatters
    rapidClicks?: number; // 3-8, default 5 (rapid trigger)
    rapidWindow?: number; // ms, 500-3000, default 1500 (rapid trigger)
    clicksUntilCrack?: number; // 0-20, default 3 (count trigger)
    healAfter?: number; // ms of no clicks before the cracks fade, 0-60000; 0 never heals. Default 4000 (rapid), 0 (count)
    effect?: ShatterEffect; // how the pieces leave: 'fall' (default), 'dissolve' or 'crumble'
    // How much of the shatter animation the shatter sound lasts, 0.2-1 (default 1: until the
    // last piece is gone). Lower it for a shorter sound that fades out sooner.
    shatterSoundLength?: number;
    resetOnReload?: boolean; // accepted for forward compatibility; cracks always reset on reload for now
}

// A crack config with every setting filled in.
export type ResolvedCrack = Required<CrackConfig>;

export interface GlassConfig {
    type?: GlassType; // default 'frosted'; 'watery' falls back automatically
    transparency?: number; // 0.05-0.45, fill alpha (default 0.18 frosted, 0.08 watery)
    tint?: string; // any CSS color, default white
    blur?: number; // px, 4-24 (default 12 frosted, 4 watery)
    radius?: number; // px, 0-32
    edgeReflection?: boolean; // default true
    contrastMode?: 'auto' | BackgroundTone; // 'light'/'dark' declare the BACKGROUND (SPEC §4)
    distortionScale?: number; // 10-50, watery only (default 40)
    distortionSpeed?: number; // seconds, 4-16, watery only (default 8)

    // Click sound: a built-in preset ('click', 'tick', 'pop', 'glass'), the URL
    // of an audio file, or a recorded TapSound from a sound pack. null or
    // absent means silent.
    sound?: string | TapSound | null;
    soundVolume?: number; // 0-1, default 0.5

    // Plays while the button is dragged, getting louder the faster you drag.
    // A SlideSound from a sound pack, or the URL of a seamless loop. null or
    // absent means silent. Uses soundVolume too.
    slideSound?: string | SlideSound | null;

    // Crackable glass: clicking the glass cracks it in stages, and the last
    // click shatters it. Off unless set. `true` turns it on with the defaults;
    // an object turns it on unless it says `enabled: false`.
    crack?: boolean | CrackConfig;

    // Sounds for crackable glass: one per crack stage, and one for the shatter. A
    // CrackSound from a sound pack. null or absent means the crack is silent. Uses
    // soundVolume. When set, a click that cracks or shatters the glass plays these
    // instead of the normal click sound.
    crackSound?: CrackSound | null;
}

// A config that has been checked: every key that is present is valid and
// in range. Absent keys mean "not set by the developer", so the stylesheet
// default applies.
export type ResolvedConfig = Readonly<GlassConfig>;

export const RANGES = {
    transparency: [0.05, 0.45],
    blur: [4, 24],
    radius: [0, 32],
    distortionScale: [10, 50],
    distortionSpeed: [4, 16],
    soundVolume: [0, 1],
} as const;

export const TAP_RANGES = {
    gain: [0, 4],
    delay: [0, 1],
    slideGain: [0, 4],
    pitchVariation: [0, 0.25],
    volumeVariation: [0, 12],
} as const;

export const CRACK_RANGES = {
    stages: [3, 5],
    rapidClicks: [3, 8],
    rapidWindow: [500, 3000],
    clicksUntilCrack: [0, 20],
    healAfter: [0, 60000],
    shatterSoundLength: [0.2, 1],
} as const;

export const DEFAULT_PITCH_VARIATION = 0.03;
export const DEFAULT_VOLUME_VARIATION = 1.5;

type NumericKey = keyof typeof RANGES;

const clamp = (value: number, [min, max]: readonly [number, number]) =>
    Math.min(max, Math.max(min, value));

// Check a TapSound: layers without a usable url are dropped, numbers are
// clamped, and a tap left with no layers is not a sound at all (undefined).
export function resolveTapSound(input: unknown): TapSound | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const raw = input as Partial<TapSound>;
    if (!Array.isArray(raw.layers)) return undefined;

    const layers: TapLayer[] = [];
    for (const item of raw.layers) {
        if (!item || typeof item !== 'object') continue;
        const url = typeof item.url === 'string' ? item.url.trim() : '';
        if (!url) continue;
        const layer: TapLayer = { url };
        if (typeof item.gain === 'number' && Number.isFinite(item.gain)) {
            layer.gain = clamp(item.gain, TAP_RANGES.gain);
        }
        if (typeof item.delay === 'number' && Number.isFinite(item.delay)) {
            layer.delay = clamp(item.delay, TAP_RANGES.delay);
        }
        layers.push(layer);
    }
    if (layers.length === 0) return undefined;

    const tap: TapSound = { layers };
    if (typeof raw.pitchVariation === 'number' && Number.isFinite(raw.pitchVariation)) {
        tap.pitchVariation = clamp(raw.pitchVariation, TAP_RANGES.pitchVariation);
    }
    if (typeof raw.volumeVariation === 'number' && Number.isFinite(raw.volumeVariation)) {
        tap.volumeVariation = clamp(raw.volumeVariation, TAP_RANGES.volumeVariation);
    }
    return tap;
}

// Check a SlideSound. A plain URL string counts as { url }. Returns undefined
// when there is nothing usable.
export function resolveSlideSound(input: unknown): SlideSound | undefined {
    if (typeof input === 'string') {
        const url = input.trim();
        return url ? { url } : undefined;
    }
    if (!input || typeof input !== 'object') return undefined;
    const raw = input as Partial<SlideSound>;
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!url) return undefined;
    const out: SlideSound = { url };
    if (typeof raw.gain === 'number' && Number.isFinite(raw.gain)) {
        out.gain = clamp(raw.gain, TAP_RANGES.slideGain);
    }
    return out;
}

// Check a crack setting. Returns undefined when cracking is off (absent,
// false, `enabled: false` or not an object/boolean); otherwise every setting
// filled in, with numbers rounded and clamped and bad values replaced by the
// defaults.
// Check a CrackSound: it needs at least one usable crack and a usable shatter.
export function resolveCrackSound(input: unknown): CrackSound | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const raw = input as Partial<CrackSound>;
    if (!Array.isArray(raw.cracks)) return undefined;
    const cracks: TapSound[] = [];
    for (const item of raw.cracks) {
        const tap = resolveTapSound(item);
        if (tap) cracks.push(tap);
    }
    const shatter = resolveTapSound(raw.shatter);
    if (cracks.length === 0 || !shatter) return undefined;
    return { cracks, shatter };
}

export function resolveCrack(input: unknown): ResolvedCrack | undefined {
    if (input === true) input = {};
    if (!input || typeof input !== 'object') return undefined;
    const raw = input as CrackConfig;
    if (raw.enabled === false) return undefined;

    const int = (value: unknown, range: readonly [number, number], fallback: number) =>
        typeof value === 'number' && Number.isFinite(value)
            ? clamp(Math.round(value), range)
            : fallback;

    const trigger: CrackTrigger = raw.trigger === 'count' ? 'count' : 'rapid';
    const effect: ShatterEffect =
        raw.effect === 'dissolve' || raw.effect === 'crumble' ? raw.effect : 'fall';

    return {
        enabled: true,
        trigger,
        stages: int(raw.stages, CRACK_RANGES.stages, 4),
        rapidClicks: int(raw.rapidClicks, CRACK_RANGES.rapidClicks, 5),
        rapidWindow: int(raw.rapidWindow, CRACK_RANGES.rapidWindow, 1500),
        clicksUntilCrack: int(raw.clicksUntilCrack, CRACK_RANGES.clicksUntilCrack, 3),
        healAfter: int(raw.healAfter, CRACK_RANGES.healAfter, trigger === 'rapid' ? 4000 : 0),
        effect,
        shatterSoundLength:
            typeof raw.shatterSoundLength === 'number' && Number.isFinite(raw.shatterSoundLength)
                ? clamp(raw.shatterSoundLength, CRACK_RANGES.shatterSoundLength)
                : 1,
        resetOnReload: typeof raw.resetOnReload === 'boolean' ? raw.resetOnReload : true,
    };
}

function colorIsValid(value: string): boolean {
    // CSS.supports is missing in some environments (and in jsdom). When it
    // can't check, trust the developer rather than drop their tint.
    try {
        if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
            return CSS.supports('color', value);
        }
    } catch {
        // fall through
    }
    return true;
}

// Validate a developer-supplied config.
//  - numbers are clamped into the SPEC range
//  - anything invalid (wrong type, NaN, unknown value) is dropped, so the
//    default applies instead of a broken value reaching the stylesheet
//  - keys set to undefined count as not set
// Never throws, and never mutates its input.
export function resolveConfig(input: GlassConfig | null | undefined): ResolvedConfig {
    const out: GlassConfig = {};
    if (!input || typeof input !== 'object') return out;

    if (input.type === 'frosted' || input.type === 'watery') out.type = input.type;

    for (const key of Object.keys(RANGES) as NumericKey[]) {
        const value = input[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
            out[key] = clamp(value, RANGES[key]);
        }
    }

    if (typeof input.tint === 'string') {
        const tint = input.tint.trim();
        if (tint && colorIsValid(tint)) out.tint = tint;
    }

    if (typeof input.edgeReflection === 'boolean') out.edgeReflection = input.edgeReflection;

    if (
        input.contrastMode === 'auto' ||
        input.contrastMode === 'light' ||
        input.contrastMode === 'dark'
    ) {
        out.contrastMode = input.contrastMode;
    }

    // sound: a name or URL, a recorded tap, or null for silent. An empty string
    // and a tap with no usable layers are ignored.
    if (input.sound === null) out.sound = null;
    else if (typeof input.sound === 'string' && input.sound.trim()) out.sound = input.sound.trim();
    else if (input.sound && typeof input.sound === 'object') {
        const tap = resolveTapSound(input.sound);
        if (tap) out.sound = tap;
    }

    // slideSound: a loop, or null for silent. Anything unusable is ignored.
    if (input.slideSound === null) out.slideSound = null;
    else if (input.slideSound !== undefined) {
        const slide = resolveSlideSound(input.slideSound);
        if (slide) out.slideSound = slide;
    }

    // crackSound: the sounds of cracking, or null for silent.
    if (input.crackSound === null) out.crackSound = null;
    else if (input.crackSound !== undefined) {
        const crackSound = resolveCrackSound(input.crackSound);
        if (crackSound) out.crackSound = crackSound;
    }

    // crack: off unless set; see resolveCrack. Kept as a full CrackConfig so
    // resolving it again gives the same result. An explicit off is kept as
    // false, so update({ crack: false }) can turn it off again.
    const crack = resolveCrack(input.crack);
    if (crack) out.crack = crack;
    else if (input.crack === false || (input.crack && typeof input.crack === 'object')) out.crack = false;

    return Object.freeze(out);
}