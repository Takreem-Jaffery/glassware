import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { playSound, preloadSound, warmSound, resetSound } from '../src/sound';
import type { TapSound } from '../src/config';

class FakeParam {
    value = 0;
}
class FakeNode {
    connected: unknown[] = [];
    disconnected = false;
    connect(target: unknown) {
        this.connected.push(target);
    }
    disconnect() {
        this.disconnected = true;
    }
}
class FakeSource extends FakeNode {
    buffer: unknown = null;
    playbackRate = new FakeParam();
    started: number | null = null;
    onended: (() => void) | null = null;
    start(time: number) {
        this.started = time;
    }
}
class FakeGain extends FakeNode {
    gain = new FakeParam();
}
class FakeCompressor extends FakeNode {
    threshold = new FakeParam();
    knee = new FakeParam();
    ratio = new FakeParam();
    attack = new FakeParam();
    release = new FakeParam();
}
class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 2;
    state: 'running' | 'suspended' = 'running';
    destination = { name: 'destination' };
    sources: FakeSource[] = [];
    gains: FakeGain[] = [];
    compressors: FakeCompressor[] = [];
    decoded: ArrayBuffer[] = [];
    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => Promise.resolve());
    constructor() {
        FakeContext.instances.push(this);
    }
    decodeAudioData(data: ArrayBuffer) {
        this.decoded.push(data);
        return Promise.resolve({ length: data.byteLength });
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
    createDynamicsCompressor() {
        const node = new FakeCompressor();
        this.compressors.push(node);
        return node;
    }
}

const g = globalThis as Record<string, unknown>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const dataUrl = (text: string) => `data:audio/mpeg;base64,${btoa(text)}`;

const tap: TapSound = {
    layers: [
        { url: dataUrl('deep'), gain: 1 },
        { url: dataUrl('tone'), gain: 0.5, delay: 0.01 },
    ],
    pitchVariation: 0,
    volumeVariation: 0,
};

beforeEach(() => {
    FakeContext.instances = [];
    g.AudioContext = FakeContext;
});

afterEach(() => {
    resetSound();
    delete g.AudioContext;
    delete g.fetch;
    vi.restoreAllMocks();
});

describe('recorded taps: playing', () => {
    it('plays every layer together through one limiter', async () => {
        playSound(tap, 1);
        await flush();
        const ctx = FakeContext.instances[0];
        expect(ctx.sources).toHaveLength(2);
        expect(ctx.compressors).toHaveLength(1);
        expect(ctx.compressors[0].connected).toEqual([ctx.destination]);
        ctx.sources.forEach((source, i) => {
            expect(source.connected).toEqual([ctx.gains[i]]);
            expect(ctx.gains[i].connected).toEqual([ctx.compressors[0]]);
        });
    });

    it('starts each layer at its delay after the click', async () => {
        playSound(tap, 1);
        await flush();
        const [first, second] = FakeContext.instances[0].sources;
        expect(first.started).toBeCloseTo(2, 6);
        expect(second.started).toBeCloseTo(2.01, 6);
    });

    it('scales each layer by its gain and the volume', async () => {
        playSound(tap, 0.5);
        await flush();
        const [a, b] = FakeContext.instances[0].gains;
        expect(a.gain.value).toBeCloseTo(0.5, 6);
        expect(b.gain.value).toBeCloseTo(0.25, 6);
    });

    it('leaves pitch and loudness alone when variation is 0', async () => {
        playSound(tap, 1);
        await flush();
        for (const source of FakeContext.instances[0].sources) expect(source.playbackRate.value).toBe(1);
    });

    it('varies pitch within the allowed range', async () => {
        const wobbly: TapSound = { layers: [{ url: dataUrl('deep') }], pitchVariation: 0.03, volumeVariation: 0 };
        const random = vi.spyOn(Math, 'random');
        random.mockReturnValue(1); // the top of the range
        playSound(wobbly, 1);
        random.mockReturnValue(0); // the bottom
        playSound(wobbly, 1);
        await flush();
        const [high, low] = FakeContext.instances[0].sources;
        expect(high.playbackRate.value).toBeCloseTo(1.03, 6);
        expect(low.playbackRate.value).toBeCloseTo(0.97, 6);
    });

    it('varies loudness within the allowed number of decibels', async () => {
        const wobbly: TapSound = { layers: [{ url: dataUrl('deep') }], pitchVariation: 0, volumeVariation: 1.5 };
        const random = vi.spyOn(Math, 'random');
        random.mockReturnValue(1);
        playSound(wobbly, 1);
        random.mockReturnValue(0);
        playSound(wobbly, 1);
        await flush();
        const [loud, quiet] = FakeContext.instances[0].gains;
        expect(loud.gain.value).toBeCloseTo(Math.pow(10, 1.5 / 20), 6);
        expect(quiet.gain.value).toBeCloseTo(Math.pow(10, -1.5 / 20), 6);
    });

    it('uses the default variation when the tap does not set one', async () => {
        const plain: TapSound = { layers: [{ url: dataUrl('deep') }] };
        vi.spyOn(Math, 'random').mockReturnValue(1);
        playSound(plain, 1);
        await flush();
        expect(FakeContext.instances[0].sources[0].playbackRate.value).toBeCloseTo(1.03, 6);
    });

    it('gives clicks different pitches when the random numbers differ', async () => {
        const wobbly: TapSound = { layers: [{ url: dataUrl('deep') }], pitchVariation: 0.05 };
        for (let i = 0; i < 6; i++) playSound(wobbly, 1);
        await flush();
        const rates = new Set(FakeContext.instances[0].sources.map((s) => s.playbackRate.value));
        expect(rates.size).toBeGreaterThan(1);
    });

    it('overlaps rapid clicks instead of cutting the last one off', async () => {
        playSound(tap, 1);
        playSound(tap, 1);
        playSound(tap, 1);
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(6);
    });

    it('disconnects a source when it finishes', async () => {
        playSound(tap, 1);
        await flush();
        const [source] = FakeContext.instances[0].sources;
        source.onended!();
        expect(source.disconnected).toBe(true);
    });

    it('is silent at volume 0 and creates no context', () => {
        playSound(tap, 0);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('resumes a suspended context', async () => {
        playSound(tap, 1);
        const ctx = FakeContext.instances[0];
        ctx.state = 'suspended';
        playSound(tap, 1);
        expect(ctx.resume).toHaveBeenCalledTimes(1);
        await flush();
    });
});

describe('recorded taps: loading', () => {
    it('decodes each file once and reuses it', async () => {
        playSound(tap, 1);
        playSound(tap, 1);
        await flush();
        playSound(tap, 1);
        await flush();
        expect(FakeContext.instances[0].decoded).toHaveLength(2);
        expect(FakeContext.instances[0].sources).toHaveLength(6);
    });

    it('decodes the real bytes of a data URL', async () => {
        playSound({ layers: [{ url: dataUrl('hello') }] }, 1);
        await flush();
        const bytes = new Uint8Array(FakeContext.instances[0].decoded[0]);
        expect(String.fromCharCode(...bytes)).toBe('hello');
    });

    it('fetches an ordinary URL', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer) })
        );
        g.fetch = fetchMock;
        playSound({ layers: [{ url: '/sounds/tap.mp3' }] }, 1);
        await flush();
        expect(fetchMock).toHaveBeenCalledWith('/sounds/tap.mp3');
        expect(FakeContext.instances[0].sources).toHaveLength(1);
    });

    it('plays the layers that loaded when one fails', async () => {
        g.fetch = vi.fn(() => Promise.resolve({ ok: false }));
        playSound({ layers: [{ url: dataUrl('deep') }, { url: '/missing.mp3' }] }, 1);
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(1);
    });

    it('tries a failed file again on the next click', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce({ ok: false })
            .mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(new Uint8Array([1]).buffer) });
        g.fetch = fetchMock;
        const url = '/flaky.mp3';
        playSound({ layers: [{ url }] }, 1);
        await flush();
        playSound({ layers: [{ url }] }, 1);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(FakeContext.instances[0].sources).toHaveLength(1);
    });

    it('preloadSound fetches the bytes without creating an audio context', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new Uint8Array([1]).buffer) })
        );
        g.fetch = fetchMock;
        preloadSound({ layers: [{ url: '/a.mp3' }, { url: '/b.mp3' }] });
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('the first click does not fetch again after preloadSound', async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new Uint8Array([1]).buffer) })
        );
        g.fetch = fetchMock;
        const sound = { layers: [{ url: '/a.mp3' }] };
        preloadSound(sound);
        await flush();
        playSound(sound, 1);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('warmSound decodes ahead so the click only has to play', async () => {
        warmSound(tap);
        await flush();
        const ctx = FakeContext.instances[0];
        expect(ctx.decoded).toHaveLength(2);
        expect(ctx.sources).toHaveLength(0);
        playSound(tap, 1);
        await flush();
        expect(ctx.decoded).toHaveLength(2);
        expect(ctx.sources).toHaveLength(2);
    });

    it('a reset while loading plays nothing on the old context', async () => {
        playSound(tap, 1);
        resetSound();
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(0);
    });
});

describe('recorded taps: safety', () => {
    it('ignores a tap with no usable layers', () => {
        playSound({ layers: [] } as TapSound, 1);
        playSound({ layers: [{ url: '' }] } as TapSound, 1);
        playSound({} as TapSound, 1);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('does not throw without audio support', async () => {
        delete g.AudioContext;
        expect(() => playSound(tap, 1)).not.toThrow();
        expect(() => warmSound(tap)).not.toThrow();
        expect(() => preloadSound(tap)).not.toThrow();
    });

    it('does not throw when decoding fails', async () => {
        FakeContext.prototype.decodeAudioData = () => Promise.reject(new Error('bad audio'));
        expect(() => playSound(tap, 1)).not.toThrow();
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(0);
    });

    it('does not throw for a malformed data URL', async () => {
        expect(() => playSound({ layers: [{ url: 'data:audio/mpeg;base64,@@@' }] }, 1)).not.toThrow();
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(0);
    });
});