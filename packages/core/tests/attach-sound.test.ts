// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { attach } from '../src/index';
import { resetSound } from '../src/sound';

class FakeParam {
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
}
class FakeNode {
    connect() {}
}
class FakeOscillator extends FakeNode {
    type = 'sine';
    frequency = new FakeParam();
    start() {}
    stop() {}
}
class FakeGain extends FakeNode {
    gain: FakeParam & { peak?: number } = new FakeParam();
}
class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 0;
    state = 'running';
    destination = {};
    oscillators = 0;
    peaks: number[] = [];
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
    constructor() {
        FakeContext.instances.push(this);
    }
    createOscillator() {
        this.oscillators++;
        return new FakeOscillator();
    }
    createGain() {
        const node = new FakeGain();
        const record = (value: number) => {
            if (value > 0.001) this.peaks.push(value);
        };
        node.gain.linearRampToValueAtTime = record;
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

function makeButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

const played = () => FakeContext.instances.reduce((sum, ctx) => sum + ctx.oscillators, 0);

beforeEach(() => {
    document.body.innerHTML = '';
    FakeContext.instances = [];
    FakeAudio.instances = [];
    g.AudioContext = FakeContext;
    g.Audio = FakeAudio;
});

afterEach(() => {
    resetSound();
    delete g.AudioContext;
    delete g.Audio;
});

describe('attach: click sound', () => {
    it('is silent by default', () => {
        const button = makeButton();
        attach(button);
        button.click();
        expect(played()).toBe(0);
        expect(FakeAudio.instances).toHaveLength(0);
    });

    it('plays the preset when the button is clicked', () => {
        const button = makeButton();
        attach(button, { sound: 'click' });
        button.click();
        expect(played()).toBe(1);
    });

    it('plays once per click', () => {
        const button = makeButton();
        attach(button, { sound: 'tick' });
        button.click();
        button.click();
        button.click();
        expect(played()).toBe(3);
    });

    it('plays an audio file when the sound is a URL', () => {
        const button = makeButton();
        attach(button, { sound: '/sounds/tap.mp3', soundVolume: 0.3 });
        button.click();
        expect(FakeAudio.instances[0].src).toBe('/sounds/tap.mp3');
        expect(FakeAudio.instances[0].volume).toBe(0.3);
    });

    it('uses the configured volume', () => {
        const loud = makeButton();
        const quiet = makeButton();
        attach(loud, { sound: 'click', soundVolume: 1 });
        attach(quiet, { sound: 'click', soundVolume: 0.2 });
        loud.click();
        quiet.click();
        const [a, b] = FakeContext.instances[0].peaks;
        expect(b).toBeCloseTo(a * 0.2, 6);
    });

    it('does not play for a disabled button', () => {
        const button = makeButton();
        attach(button, { sound: 'click' });
        button.disabled = true;
        button.click();
        expect(played()).toBe(0);
    });

    it('follows update(): turning the sound on, off and changing it', async () => {
        const button = makeButton();
        const handle = attach(button);
        await handle.update({ sound: 'pop' });
        button.click();
        expect(played()).toBe(1);
        await handle.update({ sound: null });
        button.click();
        expect(played()).toBe(1);
        await handle.update({ sound: 'click' });
        await handle.update({ sound: undefined });
        button.click();
        expect(played()).toBe(1);
    });

    it('keeps the sound when other settings change', async () => {
        const button = makeButton();
        const handle = attach(button, { sound: 'click' });
        await handle.update({ blur: 10 });
        button.click();
        expect(played()).toBe(1);
        expect(handle.config.sound).toBe('click');
    });

    it('does not double up when attach() is called again on the same button', () => {
        const button = makeButton();
        attach(button, { sound: 'click' });
        attach(button, { sound: 'click' });
        button.click();
        expect(played()).toBe(1);
    });

    it('stops after detach()', () => {
        const button = makeButton();
        const handle = attach(button, { sound: 'click' });
        handle.detach();
        button.click();
        expect(played()).toBe(0);
    });

    it('does not stop the button\'s own click handlers, even when audio fails', () => {
        g.AudioContext = class {
            constructor() {
                throw new Error('blocked');
            }
        };
        const button = makeButton();
        const own = vi.fn();
        button.addEventListener('click', own);
        attach(button, { sound: 'glass' });
        expect(() => button.click()).not.toThrow();
        expect(own).toHaveBeenCalledTimes(1);
    });

    it('ignores an invalid sound value', () => {
        const button = makeButton();
        attach(button, { sound: '' });
        button.click();
        expect(played()).toBe(0);
    });
});