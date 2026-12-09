import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    SOUND_PRESETS,
    DEFAULT_SOUND_VOLUME,
    isSoundPreset,
    playSound,
    resetSound,
    supportsSound,
} from '../src/sound';

// A recording stand-in for the Web Audio API.
class FakeParam {
    calls: Array<[string, number, number]> = [];
    setValueAtTime(value: number, time: number) {
        this.calls.push(['set', value, time]);
    }
    linearRampToValueAtTime(value: number, time: number) {
        this.calls.push(['linear', value, time]);
    }
    exponentialRampToValueAtTime(value: number, time: number) {
        this.calls.push(['exp', value, time]);
    }
}

class FakeNode {
    connected: unknown[] = [];
    connect(target: unknown) {
        this.connected.push(target);
    }
}

class FakeOscillator extends FakeNode {
    type = 'sine';
    frequency = new FakeParam();
    started: number | null = null;
    stopped: number | null = null;
    start(time: number) {
        this.started = time;
    }
    stop(time: number) {
        this.stopped = time;
    }
}

class FakeGain extends FakeNode {
    gain = new FakeParam();
}

class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 1;
    state: 'running' | 'suspended' = 'running';
    destination = { name: 'destination' };
    oscillators: FakeOscillator[] = [];
    gains: FakeGain[] = [];
    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => Promise.resolve());
    constructor() {
        FakeContext.instances.push(this);
    }
    createOscillator() {
        const node = new FakeOscillator();
        this.oscillators.push(node);
        return node;
    }
    createGain() {
        const node = new FakeGain();
        this.gains.push(node);
        return node;
    }
}

class FakeAudio {
    static instances: FakeAudio[] = [];
    volume = 1;
    play = vi.fn(() => Promise.resolve());
    constructor(public src: string) {
        FakeAudio.instances.push(this);
    }
}

const g = globalThis as Record<string, unknown>;

beforeEach(() => {
    FakeContext.instances = [];
    FakeAudio.instances = [];
    g.AudioContext = FakeContext;
    g.Audio = FakeAudio;
    delete g.webkitAudioContext;
});

afterEach(() => {
    resetSound();
    delete g.AudioContext;
    delete g.Audio;
});

describe('presets', () => {
    it('lists the four built-in sounds', () => {
        expect([...SOUND_PRESETS]).toEqual(['click', 'tick', 'pop', 'glass']);
    });

    it('recognizes preset names and nothing else', () => {
        expect(isSoundPreset('glass')).toBe(true);
        expect(isSoundPreset('click.mp3')).toBe(false);
        expect(isSoundPreset('')).toBe(false);
        expect(isSoundPreset(3)).toBe(false);
    });
});

describe('playSound: synthesized presets', () => {
    it.each([
        ['click', 1],
        ['tick', 1],
        ['pop', 1],
        ['glass', 4],
    ])('plays %s with %i tone(s)', (name, tones) => {
        playSound(name);
        const ctx = FakeContext.instances[0];
        expect(ctx.oscillators).toHaveLength(tones);
        for (const osc of ctx.oscillators) {
            expect(osc.started).toBe(1);
            expect(osc.stopped!).toBeGreaterThan(1);
        }
    });

    it('sends every tone through a gain node to the destination', () => {
        playSound('glass');
        const ctx = FakeContext.instances[0];
        ctx.oscillators.forEach((osc, i) => {
            expect(osc.connected).toEqual([ctx.gains[i]]);
            expect(ctx.gains[i].connected).toEqual([ctx.destination]);
        });
    });

    it('glides the pitch for presets that do, and holds it for the rest', () => {
        playSound('click');
        playSound('tick');
        const [click, tick] = FakeContext.instances[0].oscillators;
        expect(click.frequency.calls.some(([kind]) => kind === 'exp')).toBe(true);
        expect(tick.frequency.calls.every(([kind]) => kind === 'set')).toBe(true);
    });

    it('fades out to near silence and never to zero', () => {
        playSound('pop');
        const calls = FakeContext.instances[0].gains[0].gain.calls;
        const last = calls[calls.length - 1];
        expect(last[0]).toBe('exp');
        expect(last[1]).toBeGreaterThan(0);
        expect(last[1]).toBeLessThan(0.001);
    });

    it('scales loudness with the volume', () => {
        playSound('click', 1);
        playSound('click', 0.25);
        const [loud, quiet] = FakeContext.instances[0].gains.map(
            (gain) => gain.gain.calls.find(([kind]) => kind === 'linear')![1]
        );
        expect(quiet).toBeCloseTo(loud * 0.25, 6);
    });

    it('uses the default volume when none is given', () => {
        playSound('click');
        playSound('click', DEFAULT_SOUND_VOLUME);
        const [a, b] = FakeContext.instances[0].gains.map(
            (gain) => gain.gain.calls.find(([kind]) => kind === 'linear')![1]
        );
        expect(a).toBe(b);
    });

    it('clamps a volume above 1 and falls back to the default for a bad one', () => {
        playSound('click', 5);
        playSound('click', 1);
        playSound('click', NaN);
        playSound('click', DEFAULT_SOUND_VOLUME);
        const peaks = FakeContext.instances[0].gains.map(
            (gain) => gain.gain.calls.find(([kind]) => kind === 'linear')![1]
        );
        expect(peaks[0]).toBe(peaks[1]);
        expect(peaks[2]).toBe(peaks[3]);
    });

    it('is silent at volume 0 and does not even create a context', () => {
        playSound('glass', 0);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('shares one context between sounds', () => {
        playSound('click');
        playSound('pop');
        expect(FakeContext.instances).toHaveLength(1);
        expect(FakeContext.instances[0].oscillators).toHaveLength(2);
    });

    it('resumes a suspended context', () => {
        playSound('click');
        const ctx = FakeContext.instances[0];
        ctx.state = 'suspended';
        playSound('click');
        expect(ctx.resume).toHaveBeenCalledTimes(1);
    });

    it('creates a new context after resetSound', () => {
        playSound('click');
        resetSound();
        playSound('click');
        expect(FakeContext.instances).toHaveLength(2);
        expect(FakeContext.instances[0].close).toHaveBeenCalled();
    });

    it('falls back to webkitAudioContext', () => {
        delete g.AudioContext;
        g.webkitAudioContext = FakeContext;
        playSound('click');
        expect(FakeContext.instances).toHaveLength(1);
        delete g.webkitAudioContext;
    });
});

describe('playSound: audio files', () => {
    it('plays a URL at the given volume', () => {
        playSound('/sounds/tap.mp3', 0.4);
        const audio = FakeAudio.instances[0];
        expect(audio.src).toBe('/sounds/tap.mp3');
        expect(audio.volume).toBe(0.4);
        expect(audio.play).toHaveBeenCalledTimes(1);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('treats a name that is not a preset as a URL', () => {
        playSound('click.mp3');
        expect(FakeAudio.instances[0].src).toBe('click.mp3');
    });

    it('swallows a rejected play()', async () => {
        const rejected = vi.fn(() => Promise.reject(new Error('blocked')));
        g.Audio = class {
            volume = 1;
            play = rejected;
        };
        expect(() => playSound('/a.mp3')).not.toThrow();
        expect(rejected).toHaveBeenCalledTimes(1);
        // An unhandled rejection would fail the run; give it a turn to surface.
        await new Promise((resolve) => setTimeout(resolve, 0));
    });

    it('makes a fresh player for each play so sounds can overlap', () => {
        playSound('/a.mp3');
        playSound('/a.mp3');
        expect(FakeAudio.instances).toHaveLength(2);
    });
});

describe('playSound: safety', () => {
    it.each([null, undefined, '', '   '])('does nothing for %j', (value) => {
        playSound(value as string | null | undefined);
        expect(FakeContext.instances).toHaveLength(0);
        expect(FakeAudio.instances).toHaveLength(0);
    });

    it('does not throw without any audio support', () => {
        delete g.AudioContext;
        delete g.Audio;
        expect(supportsSound()).toBe(false);
        expect(() => playSound('click')).not.toThrow();
        expect(() => playSound('/a.mp3')).not.toThrow();
    });

    it('does not throw when the audio system throws', () => {
        g.AudioContext = class {
            constructor() {
                throw new Error('not allowed');
            }
        };
        expect(() => playSound('click')).not.toThrow();
        g.Audio = class {
            constructor() {
                throw new Error('nope');
            }
        };
        expect(() => playSound('/a.mp3')).not.toThrow();
    });

    it('reports support when either API exists', () => {
        expect(supportsSound()).toBe(true);
        delete g.AudioContext;
        expect(supportsSound()).toBe(true);
        delete g.Audio;
        expect(supportsSound()).toBe(false);
    });
});