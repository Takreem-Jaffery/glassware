import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resolveConfig, resolveCrack, resolveCrackSound, type CrackSound } from '../src/config';
import { SHATTER_SECONDS } from '../src/crack-visual';
import {
    playCrackStage,
    playShatterSound,
    preloadSound,
    resetSound,
    shatterSoundSeconds,
    warmSound,
} from '../src/sound';

// ---- A recording stand-in for the Web Audio API ----

class FakeParam {
    value = 0;
    sets: Array<[number, number]> = [];
    ramps: Array<[number, number]> = [];
    curves: Array<{ length: number; time: number; duration: number }> = [];
    setValueAtTime(value: number, time: number) {
        this.sets.push([value, time]);
    }
    linearRampToValueAtTime(value: number, time: number) {
        this.ramps.push([value, time]);
    }
    setValueCurveAtTime(values: Float32Array, time: number, duration: number) {
        this.curves.push({ length: values.length, time, duration });
    }
}
class FakeNode {
    connected: unknown[] = [];
    connect(target: unknown) {
        this.connected.push(target);
    }
    disconnect() {}
}
class FakeSource extends FakeNode {
    buffer: { tag: string } | null = null;
    playbackRate = new FakeParam();
    started: number | null = null;
    offset: number | undefined;
    stopped: number | null = null;
    onended: (() => void) | null = null;
    start(time: number, offset?: number) {
        this.started = time;
        this.offset = offset;
    }
    stop(time: number) {
        this.stopped = time;
    }
}
class FakeGain extends FakeNode {
    gain = new FakeParam();
}
class FakeFilter extends FakeNode {
    type = '';
    frequency = new FakeParam();
}
class FakeCompressor extends FakeNode {
    threshold = new FakeParam();
    knee = new FakeParam();
    ratio = new FakeParam();
    attack = new FakeParam();
    release = new FakeParam();
}

// A short crash: loud at the start, then dying away (1 kHz sample rate keeps it small).
function crash(seconds: number, tag: string) {
    const rate = 1000;
    const data = new Float32Array(Math.round(seconds * rate));
    for (let i = 0; i < data.length; i++) data[i] = 0.8 * Math.exp(-i / 90) * (i % 2 ? 1 : -1);
    return { tag, duration: seconds, sampleRate: rate, getChannelData: () => data };
}

class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 5;
    state: 'running' | 'suspended' = 'running';
    destination = { name: 'destination' };
    sources: FakeSource[] = [];
    gains: FakeGain[] = [];
    filters: FakeFilter[] = [];
    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => Promise.resolve());
    constructor() {
        FakeContext.instances.push(this);
    }
    decodeAudioData(data: ArrayBuffer) {
        const tag = String.fromCharCode(...new Uint8Array(data));
        return Promise.resolve(crash(0.75, tag));
    }
    createBufferSource() {
        const node = new FakeSource();
        this.sources.push(node);
        return node;
    }
    createGain() {
        const node = new FakeGain();
        this.gains.push(node);
        return node;
    }
    createBiquadFilter() {
        const node = new FakeFilter();
        this.filters.push(node);
        return node;
    }
    createDynamicsCompressor() {
        return new FakeCompressor();
    }
}

const g = globalThis as Record<string, unknown>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const dataUrl = (text: string) => `data:audio/mpeg;base64,${btoa(text)}`;

const crackSound: CrackSound = {
    cracks: [
        { layers: [{ url: dataUrl('crack-1') }], pitchVariation: 0, volumeVariation: 0 },
        { layers: [{ url: dataUrl('crack-2') }], pitchVariation: 0, volumeVariation: 0 },
        { layers: [{ url: dataUrl('crack-3') }], pitchVariation: 0, volumeVariation: 0 },
    ],
    shatter: { layers: [{ url: dataUrl('shatter'), gain: 1 }], pitchVariation: 0, volumeVariation: 0 },
};

beforeEach(() => {
    FakeContext.instances = [];
    g.AudioContext = FakeContext;
});

afterEach(() => {
    resetSound();
    delete g.AudioContext;
    vi.restoreAllMocks();
});

describe('resolveCrackSound', () => {
    it('keeps a good crack sound', () => {
        const resolved = resolveCrackSound(crackSound);
        expect(resolved?.cracks).toHaveLength(3);
        expect(resolved?.shatter.layers).toHaveLength(1);
    });

    it('drops unusable cracks but needs at least one, and a shatter', () => {
        const mixed = resolveCrackSound({ cracks: [{ layers: [] }, crackSound.cracks[0]], shatter: crackSound.shatter });
        expect(mixed?.cracks).toHaveLength(1);
        expect(resolveCrackSound({ cracks: [], shatter: crackSound.shatter })).toBeUndefined();
        expect(resolveCrackSound({ cracks: crackSound.cracks })).toBeUndefined();
        expect(resolveCrackSound({ cracks: crackSound.cracks, shatter: { layers: [] } })).toBeUndefined();
        expect(resolveCrackSound('glass')).toBeUndefined();
        expect(resolveCrackSound(null)).toBeUndefined();
    });
});

describe('config: crackSound and shatterSoundLength', () => {
    it('resolveConfig keeps a valid crackSound, an explicit null, and ignores junk', () => {
        expect(resolveConfig({ crackSound }).crackSound?.cracks).toHaveLength(3);
        expect(resolveConfig({ crackSound: null }).crackSound).toBeNull();
        expect('crackSound' in resolveConfig({ crackSound: { cracks: [] } as never })).toBe(false);
        expect('crackSound' in resolveConfig({})).toBe(false);
    });

    it('shatterSoundLength defaults to 1 and is clamped to 0.2-1', () => {
        expect(resolveCrack(true)?.shatterSoundLength).toBe(1);
        expect(resolveCrack({ shatterSoundLength: 0.5 })?.shatterSoundLength).toBe(0.5);
        expect(resolveCrack({ shatterSoundLength: 0 })?.shatterSoundLength).toBe(0.2);
        expect(resolveCrack({ shatterSoundLength: 9 })?.shatterSoundLength).toBe(1);
        expect(resolveCrack({ shatterSoundLength: 'long' as never })?.shatterSoundLength).toBe(1);
    });
});

describe('shatterSoundSeconds', () => {
    it('lasts until just before the last piece is gone', () => {
        for (const effect of ['fall', 'dissolve', 'crumble'] as const) {
            expect(shatterSoundSeconds(effect, 1, false)).toBeCloseTo(SHATTER_SECONDS[effect] - 0.03, 5);
        }
    });

    it('scales with the length setting, never below 0.35 s', () => {
        expect(shatterSoundSeconds('fall', 0.5, false)).toBeCloseTo((SHATTER_SECONDS.fall - 0.03) * 0.5, 5);
        expect(shatterSoundSeconds('crumble', 0.2, false)).toBe(0.35);
    });

    it('is brief with reduced motion, and ignores a bad length', () => {
        expect(shatterSoundSeconds('fall', 1, true)).toBeLessThanOrEqual(0.4);
        expect(shatterSoundSeconds('fall', Number.NaN, false)).toBeCloseTo(SHATTER_SECONDS.fall - 0.03, 5);
    });
});

describe('playCrackStage', () => {
    it('plays one recording per stage and reuses the last for later stages', async () => {
        for (const stage of [1, 2, 3, 5]) playCrackStage(crackSound, stage, 0.5);
        await flush();
        const tags = FakeContext.instances[0].sources.map((s) => s.buffer?.tag);
        expect(tags).toEqual(['crack-1', 'crack-2', 'crack-3', 'crack-3']);
    });

    it('is silent at volume 0 and for no sound', async () => {
        playCrackStage(crackSound, 1, 0);
        playCrackStage(null, 1, 0.5);
        playCrackStage(undefined, 1, 0.5);
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('warmSound and preloadSound accept a crack sound', async () => {
        preloadSound(crackSound);
        warmSound(crackSound);
        await flush();
        expect(FakeContext.instances).toHaveLength(1);
    });
});

describe('playShatterSound', () => {
    async function shatter(effect: 'fall' | 'dissolve' | 'crumble', length = 1, reduced = false) {
        playShatterSound(crackSound, 0.5, effect, length, reduced);
        await flush();
        return FakeContext.instances[0];
    }

    it('plays the recording and stops it when the animation ends', async () => {
        const ctx = await shatter('dissolve');
        const main = ctx.sources[0];
        expect(main.buffer?.tag).toBe('shatter');
        expect(main.started).toBe(5);
        expect(main.stopped).toBeCloseTo(5 + shatterSoundSeconds('dissolve', 1, false) + 0.05, 5);
    });

    it('fades out over the animation: full level, then a curve down to the end', async () => {
        const ctx = await shatter('crumble');
        const envelope = ctx.gains.find((gain) => gain.gain.curves.length > 0)!;
        const curve = envelope.gain.curves[0];
        const end = shatterSoundSeconds('crumble', 1, false);
        expect(envelope.gain.sets[0]).toEqual([1, 5 + 0.25]);
        expect(curve.time).toBeCloseTo(5.25, 5);
        expect(curve.time + curve.duration).toBeCloseTo(5 + end, 5);
    });

    it('carries on past a short recording with fragments of it, and none start late', async () => {
        const ctx = await shatter('dissolve');
        const end = 5 + shatterSoundSeconds('dissolve', 1, false);
        const grains = ctx.sources.slice(1);
        expect(grains.length).toBeGreaterThan(3);
        for (const grain of grains) {
            expect(grain.buffer?.tag).toBe('shatter');
            expect(grain.started!).toBeLessThan(end);
            // taken from inside the recording, never past its end
            expect(grain.offset!).toBeGreaterThanOrEqual(0);
            expect(grain.offset!).toBeLessThan(0.75);
        }
        // quiet fragments, sparser later: the gaps get longer
        const starts = grains.map((grain) => grain.started!);
        const first = starts[1] - starts[0];
        const last = starts[starts.length - 1] - starts[starts.length - 2];
        expect(last).toBeGreaterThanOrEqual(first * 0.9);
    });

    it('a shorter length setting means a shorter tail', async () => {
        const long = await shatter('fall', 1);
        const longGrains = long.sources.length;
        resetSound();
        FakeContext.instances = [];
        const short = await shatter('fall', 0.3);
        expect(short.sources.length).toBeLessThan(longGrains);
    });

    it('with reduced motion it is brief', async () => {
        const ctx = await shatter('fall', 1, true);
        expect(ctx.sources[0].stopped!).toBeLessThanOrEqual(5 + 0.4 + 0.05 + 1e-9);
    });

    it('applies the volume and plays nothing at volume 0', async () => {
        const ctx = await shatter('fall');
        expect(ctx.gains.some((gain) => gain.gain.value === 0.5)).toBe(true);
        resetSound();
        FakeContext.instances = [];
        playShatterSound(crackSound, 0, 'fall', 1);
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('never throws without an audio system', () => {
        delete g.AudioContext;
        expect(() => playShatterSound(crackSound, 0.5, 'fall', 1)).not.toThrow();
        expect(() => playCrackStage(crackSound, 1, 0.5)).not.toThrow();
    });
});