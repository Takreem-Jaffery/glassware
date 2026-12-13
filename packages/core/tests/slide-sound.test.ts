import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    createSlideVoice,
    resetSound,
    slideLevel,
    SLIDE_FULL_SPEED,
    SLIDE_MIN_SPEED,
} from '../src/sound';

class FakeParam {
    value = 0;
    targets: Array<{ value: number; time: number; constant: number }> = [];
    setTargetAtTime(value: number, time: number, constant: number) {
        this.targets.push({ value, time, constant });
    }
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
    buffer: { duration: number } | null = null;
    loop = false;
    started: Array<[number, number | undefined]> = [];
    stopped: number[] = [];
    onended: (() => void) | null = null;
    playbackRate = new FakeParam();
    start(when: number, offset?: number) {
        this.started.push([when, offset]);
    }
    stop(when: number) {
        this.stopped.push(when);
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
    currentTime = 5;
    state = 'running';
    destination = { name: 'destination' };
    sources: FakeSource[] = [];
    gains: FakeGain[] = [];
    compressors: FakeCompressor[] = [];
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
    constructor() {
        FakeContext.instances.push(this);
    }
    decodeAudioData() {
        return Promise.resolve({ duration: 0.8 });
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
const loop = { url: `data:audio/wav;base64,${btoa('loop')}` };
const lastTarget = () => {
    const targets = FakeContext.instances[0].gains[0].gain.targets;
    return targets[targets.length - 1];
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

describe('slideLevel', () => {
    it('is silent when standing still or slower than the minimum', () => {
        expect(slideLevel(0)).toBe(0);
        expect(slideLevel(SLIDE_MIN_SPEED - 1)).toBe(0);
        expect(slideLevel(-500)).toBe(0);
    });

    it('is full at the full speed and stays there beyond it', () => {
        expect(slideLevel(SLIDE_FULL_SPEED)).toBe(1);
        expect(slideLevel(SLIDE_FULL_SPEED * 10)).toBe(1);
    });

    it('gets louder as the drag gets faster', () => {
        const levels = [50, 200, 500, 1000, 1500].map(slideLevel);
        for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    });

    it('ignores values that are not numbers', () => {
        expect(slideLevel(NaN)).toBe(0);
        expect(slideLevel(Infinity)).toBe(0);
        expect(slideLevel('fast' as unknown as number)).toBe(0);
    });
});

describe('createSlideVoice', () => {
    it('makes no sound and no audio context until the drag moves', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(0);
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('starts a looping source through the limiter once the drag moves', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(800);
        await flush();
        const ctx = FakeContext.instances[0];
        const [source] = ctx.sources;
        expect(source.loop).toBe(true);
        expect(source.connected).toEqual([ctx.gains[0]]);
        expect(ctx.gains[0].connected).toEqual([ctx.compressors[0]]);
        expect(ctx.compressors[0].connected).toEqual([ctx.destination]);
    });

    it('starts the loop at a random point inside it', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const voice = createSlideVoice(loop, 1);
        voice.move(800);
        await flush();
        expect(FakeContext.instances[0].sources[0].started[0][1]).toBeCloseTo(0.4, 6);
    });

    it('only changes the volume with speed, never the pitch', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(200);
        await flush();
        voice.move(1500);
        voice.move(60);
        const source = FakeContext.instances[0].sources[0];
        expect(source.playbackRate.targets).toHaveLength(0);
        expect(source.playbackRate.value).toBe(0);
    });

    it('follows the speed with its loudness', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(300);
        await flush();
        const slow = lastTarget().value;
        voice.move(1500);
        const fast = lastTarget().value;
        voice.move(0);
        const still = lastTarget().value;
        expect(fast).toBeGreaterThan(slow);
        expect(slow).toBeGreaterThan(0);
        expect(still).toBe(0);
    });

    it('swells quickly and fades more slowly', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(1500);
        await flush();
        voice.move(0);
        const targets = FakeContext.instances[0].gains[0].gain.targets;
        const rise = targets.find((t) => t.value > 0)!;
        const fall = targets[targets.length - 1];
        expect(rise.constant).toBeLessThan(fall.constant);
    });

    it('scales with the volume and the sound\'s own gain', async () => {
        const loud = createSlideVoice({ ...loop, gain: 1 }, 1);
        loud.move(1500);
        await flush();
        const a = lastTarget().value;
        resetSound();
        FakeContext.instances = [];
        const quiet = createSlideVoice({ ...loop, gain: 0.5 }, 0.5);
        quiet.move(1500);
        await flush();
        expect(lastTarget().value).toBeCloseTo(a * 0.25, 6);
    });

    it('is silent at volume 0', async () => {
        const voice = createSlideVoice(loop, 0);
        voice.move(1500);
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('fades out and stops its source when the drag ends', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(1500);
        await flush();
        voice.end();
        const ctx = FakeContext.instances[0];
        expect(lastTarget().value).toBe(0);
        expect(ctx.sources[0].stopped).toHaveLength(1);
        expect(ctx.sources[0].stopped[0]).toBeGreaterThan(ctx.currentTime);
        ctx.sources[0].onended!();
        expect(ctx.sources[0].disconnected).toBe(true);
    });

    it('does nothing after it has ended', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.end();
        voice.move(1500);
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('does not start if the drag ends before the file has loaded', async () => {
        const voice = createSlideVoice(loop, 1);
        voice.move(1500);
        voice.end();
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(0);
    });

    it('does not throw without audio support, or for an unusable sound', async () => {
        delete g.AudioContext;
        expect(() => createSlideVoice(loop, 1).move(1500)).not.toThrow();
        g.AudioContext = FakeContext;
        for (const bad of [null, undefined, '', {}, { url: '' }, 5]) {
            const voice = createSlideVoice(bad, 1);
            expect(() => voice.move(1500)).not.toThrow();
            voice.end();
        }
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('accepts a plain URL string as the loop', async () => {
        const voice = createSlideVoice(loop.url, 1);
        voice.move(1500);
        await flush();
        expect(FakeContext.instances[0].sources).toHaveLength(1);
    });
});