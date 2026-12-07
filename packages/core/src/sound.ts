// Button sounds (SPEC §5, §7).
//
// A sound is either the name of a built-in preset, which is synthesized in the
// browser with Web Audio (no audio files, nothing to host, works offline), or
// anything else, which is treated as the URL of an audio file.
//
// Nothing here ever throws: a missing or blocked audio system just means the
// button stays quiet.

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
    try {
        void old?.close?.()?.catch?.(() => {});
    } catch {
        // ignore
    }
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

// Play a sound. `sound` is a preset name or an audio URL; `volume` is 0 to 1.
export function playSound(sound: string | null | undefined, volume: number = DEFAULT_SOUND_VOLUME): void {
    if (typeof sound !== 'string' || !sound.trim()) return;
    const level = clampVolume(volume);
    if (level === 0) return;
    try {
        if (isSoundPreset(sound)) playPreset(sound, level);
        else playUrl(sound.trim(), level);
    } catch {
        // A broken audio system must never break the button.
    }
}