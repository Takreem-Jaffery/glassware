// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { attach } from '../src/index';
import { resetSound } from '../src/sound';

class FakeParam {
    value = 0;
    targets: number[] = [];
    setTargetAtTime(value: number) {
        this.targets.push(value);
    }
}
class FakeNode {
    connect() {}
    disconnect() {}
}
class FakeSource extends FakeNode {
    buffer: unknown = null;
    loop = false;
    playbackRate = new FakeParam();
    stopped = 0;
    onended: (() => void) | null = null;
    start() {}
    stop() {
        this.stopped++;
    }
}
class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 0;
    state = 'running';
    destination = {};
    sources: FakeSource[] = [];
    gains: Array<FakeNode & { gain: FakeParam }> = [];
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
    constructor() {
        FakeContext.instances.push(this);
    }
    decodeAudioData() {
        return Promise.resolve({ duration: 1 });
    }
    createBufferSource() {
        const node = new FakeSource();
        this.sources.push(node);
        return node;
    }
    createGain() {
        const node = Object.assign(new FakeNode(), { gain: new FakeParam() });
        this.gains.push(node);
        return node;
    }
    createDynamicsCompressor() {
        return Object.assign(new FakeNode(), {
            threshold: new FakeParam(),
            knee: new FakeParam(),
            ratio: new FakeParam(),
            attack: new FakeParam(),
            release: new FakeParam(),
        });
    }
}

const g = globalThis as Record<string, unknown>;
const loop = { url: `data:audio/wav;base64,${btoa('loop')}` };

function makeButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

const mouse = (type: string, x: number, y: number, button = 0) =>
    new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true });

// Move the pointer in steps of `step` pixels, one every `ms` milliseconds.
async function dragRight(from: number, steps: number, step: number, ms: number) {
    let x = from;
    for (let i = 0; i < steps; i++) {
        vi.advanceTimersByTime(ms);
        x += step;
        window.dispatchEvent(mouse('pointermove', x, 0));
        await vi.advanceTimersByTimeAsync(0);
    }
    return x;
}

const ctx = () => FakeContext.instances[0];
const sources = () => FakeContext.instances.reduce((n, c) => n + c.sources.length, 0);
const gainTargets = () => ctx().gains[0].gain.targets;
const lastGain = () => gainTargets()[gainTargets().length - 1];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    document.body.innerHTML = '';
    FakeContext.instances = [];
    g.AudioContext = FakeContext;
});

afterEach(() => {
    // Finish any drag a test left unfinished so its window listeners go away.
    window.dispatchEvent(new Event('pointerup'));
    resetSound();
    delete g.AudioContext;
    vi.useRealTimers();
});

describe('attach: slide sound, automatic', () => {
    it('is silent without slideSound', async () => {
        const button = makeButton();
        attach(button);
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('does not make audio just from attaching', () => {
        attach(makeButton(), { slideSound: loop });
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('stays silent for a press that barely moves', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 3, 1, 16);
        window.dispatchEvent(mouse('pointerup', 3, 0));
        expect(sources()).toBe(0);
    });

    it('plays while the pointer moves further than a click wobble', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        expect(sources()).toBe(1);
        expect(ctx().sources[0].loop).toBe(true);
        expect(lastGain()).toBeGreaterThan(0);
    });

    it('is louder for a faster drag', async () => {
        const slowButton = makeButton();
        attach(slowButton, { slideSound: loop });
        slowButton.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 2, 16); // about 125 px/s
        const slow = lastGain();
        window.dispatchEvent(mouse('pointerup', 0, 0));
        resetSound();
        FakeContext.instances = [];
        const fastButton = makeButton();
        attach(fastButton, { slideSound: loop });
        fastButton.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 24, 16); // about 1500 px/s
        expect(lastGain()).toBeGreaterThan(slow);
    });

    it('fades out when the pointer stops moving but is still held down', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        const moving = lastGain();
        await vi.advanceTimersByTimeAsync(600);
        expect(lastGain()).toBe(0);
        expect(moving).toBeGreaterThan(0);
        expect(ctx().sources[0].stopped).toBe(0); // paused, not finished
    });

    it('fades and stops when the pointer is released', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        window.dispatchEvent(mouse('pointerup', 200, 0));
        expect(lastGain()).toBe(0);
        expect(ctx().sources[0].stopped).toBe(1);
    });

    it('also stops on pointercancel', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        window.dispatchEvent(new Event('pointercancel'));
        expect(ctx().sources[0].stopped).toBe(1);
    });

    it('ignores moves after the release', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        window.dispatchEvent(mouse('pointerup', 200, 0));
        await dragRight(200, 10, 20, 16);
        expect(sources()).toBe(1);
    });

    it('starts a new sound for the next drag', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        for (let i = 0; i < 2; i++) {
            button.dispatchEvent(mouse('pointerdown', 0, 0));
            await dragRight(0, 10, 20, 16);
            window.dispatchEvent(mouse('pointerup', 200, 0));
        }
        expect(sources()).toBe(2);
    });

    it('ignores a press with a secondary mouse button', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0, 2));
        await dragRight(0, 10, 20, 16);
        expect(sources()).toBe(0);
    });

    it('decodes the loop on press so the drag starts at once', async () => {
        const button = makeButton();
        attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await vi.advanceTimersByTimeAsync(0);
        expect(FakeContext.instances).toHaveLength(1);
        expect(sources()).toBe(0);
    });

    it('works together with the click sound', async () => {
        const button = makeButton();
        attach(button, { sound: { layers: [loop] }, slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await vi.advanceTimersByTimeAsync(0);
        button.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(sources()).toBe(1);
    });
});

describe('attach: slide sound, config changes and detach', () => {
    it('stops when slideSound is turned off during a drag', async () => {
        const button = makeButton();
        const handle = attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        await handle.update({ slideSound: null });
        expect(ctx().sources[0].stopped).toBe(1);
        await dragRight(200, 10, 20, 16);
        expect(sources()).toBe(1);
    });

    it('can be turned on later with update()', async () => {
        const button = makeButton();
        const handle = attach(button);
        await handle.update({ slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        expect(sources()).toBe(1);
    });

    it('stops and ignores everything after detach()', async () => {
        const button = makeButton();
        const handle = attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        handle.detach();
        expect(ctx().sources[0].stopped).toBe(1);
        await dragRight(200, 10, 20, 16);
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        await dragRight(0, 10, 20, 16);
        expect(sources()).toBe(1);
    });

    it('leaves no timers running after detach()', async () => {
        const button = makeButton();
        const handle = attach(button, { slideSound: loop });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        handle.detach();
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('attach: slide sound, manual', () => {
    it('slide(speed) plays and endSlide() stops', async () => {
        const handle = attach(makeButton(), { slideSound: loop });
        handle.slide(900);
        await vi.advanceTimersByTimeAsync(0);
        expect(sources()).toBe(1);
        expect(lastGain()).toBeGreaterThan(0);
        handle.slide(0);
        expect(lastGain()).toBe(0);
        handle.endSlide();
        expect(ctx().sources[0].stopped).toBe(1);
    });

    it('does nothing without slideSound or after detach', async () => {
        const plain = attach(makeButton());
        plain.slide(900);
        const handle = attach(makeButton(), { slideSound: loop });
        handle.detach();
        handle.slide(900);
        await vi.advanceTimersByTimeAsync(0);
        expect(FakeContext.instances).toHaveLength(0);
    });
});