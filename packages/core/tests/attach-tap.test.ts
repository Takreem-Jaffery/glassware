// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { attach } from '../src/index';
import { resetSound } from '../src/sound';
import type { TapSound } from '../src/config';

class FakeParam {
    value = 0;
}
class FakeNode {
    connect() {}
    disconnect() {}
}
class FakeSource extends FakeNode {
    buffer: unknown = null;
    playbackRate = new FakeParam();
    onended: (() => void) | null = null;
    start() {}
}
class FakeContext {
    static instances: FakeContext[] = [];
    currentTime = 0;
    state = 'running';
    destination = {};
    sources = 0;
    decoded = 0;
    resume = () => Promise.resolve();
    close = () => Promise.resolve();
    constructor() {
        FakeContext.instances.push(this);
    }
    decodeAudioData() {
        this.decoded++;
        return Promise.resolve({});
    }
    createBufferSource() {
        this.sources++;
        return new FakeSource();
    }
    createGain() {
        return Object.assign(new FakeNode(), { gain: new FakeParam() });
    }
    createDynamicsCompressor() {
        const node = new FakeNode();
        return Object.assign(node, {
            threshold: new FakeParam(),
            knee: new FakeParam(),
            ratio: new FakeParam(),
            attack: new FakeParam(),
            release: new FakeParam(),
        });
    }
}

const g = globalThis as Record<string, unknown>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const tap: TapSound = {
    layers: [{ url: `data:audio/mpeg;base64,${btoa('a')}` }, { url: `data:audio/mpeg;base64,${btoa('b')}` }],
};
const sources = () => FakeContext.instances.reduce((sum, c) => sum + c.sources, 0);
const decoded = () => FakeContext.instances.reduce((sum, c) => sum + c.decoded, 0);

function makeButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

beforeEach(() => {
    document.body.innerHTML = '';
    FakeContext.instances = [];
    g.AudioContext = FakeContext;
});

afterEach(() => {
    resetSound();
    delete g.AudioContext;
});

describe('attach: recorded click sound', () => {
    it('plays every layer on click', async () => {
        const button = makeButton();
        attach(button, { sound: tap });
        button.click();
        await flush();
        expect(sources()).toBe(2);
    });

    it('plays once per click', async () => {
        const button = makeButton();
        attach(button, { sound: tap });
        button.click();
        button.click();
        await flush();
        expect(sources()).toBe(4);
    });

    it('is silent for a disabled button', async () => {
        const button = makeButton();
        attach(button, { sound: tap });
        button.disabled = true;
        button.click();
        await flush();
        expect(sources()).toBe(0);
    });

    it('does not create an audio context just from attaching', async () => {
        attach(makeButton(), { sound: tap });
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('decodes the files when the button is pressed, before the click', async () => {
        const button = makeButton();
        attach(button, { sound: tap });
        button.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect(decoded()).toBe(2);
        expect(sources()).toBe(0);
        button.click();
        await flush();
        expect(decoded()).toBe(2);
        expect(sources()).toBe(2);
    });

    it('does not warm anything for a preset or when silent', async () => {
        const a = makeButton();
        const b = makeButton();
        attach(a, { sound: 'click' });
        attach(b);
        a.dispatchEvent(new Event('pointerdown'));
        b.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('follows update() between a recorded sound, a preset and silence', async () => {
        const button = makeButton();
        const handle = attach(button);
        await handle.update({ sound: tap });
        button.click();
        await flush();
        expect(sources()).toBe(2);
        await handle.update({ sound: null });
        button.click();
        await flush();
        expect(sources()).toBe(2);
        await handle.update({ sound: tap, blur: 10 });
        button.click();
        await flush();
        expect(sources()).toBe(4);
    });

    it('stops after detach(), including the press handler', async () => {
        const button = makeButton();
        const handle = attach(button, { sound: tap });
        handle.detach();
        button.dispatchEvent(new Event('pointerdown'));
        button.click();
        await flush();
        expect(FakeContext.instances).toHaveLength(0);
    });

    it('stores a validated copy in the config', () => {
        const handle = attach(makeButton(), { sound: { layers: [{ url: ' /a.mp3 ', gain: 99 }] } });
        expect(handle.config.sound).toEqual({ layers: [{ url: '/a.mp3', gain: 4 }] });
    });
});