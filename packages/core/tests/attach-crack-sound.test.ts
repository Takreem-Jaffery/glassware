// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../src/sound', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../src/sound')>();
    return {
        ...actual,
        playSound: vi.fn(),
        playCrackStage: vi.fn(),
        playShatterSound: vi.fn(),
        warmSound: vi.fn(),
        preloadSound: vi.fn(),
    };
});

import { attach, type CrackSound } from '../src/index';
import { playCrackStage, playShatterSound, playSound, preloadSound, warmSound } from '../src/sound';

const tap = (name: string) => ({ layers: [{ url: `data:audio/mpeg;base64,${btoa(name)}` }] });
const crackSound: CrackSound = { cracks: [tap('a'), tap('b'), tap('c')], shatter: tap('s') };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    document.body.innerHTML = '';
    vi.mocked(playSound).mockClear();
    vi.mocked(playCrackStage).mockClear();
    vi.mocked(playShatterSound).mockClear();
    vi.mocked(warmSound).mockClear();
    vi.mocked(preloadSound).mockClear();
});

afterEach(() => {
    window.dispatchEvent(new Event('pointerup'));
    vi.useRealTimers();
});

function makeButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return button;
}

const clickAt = (el: HTMLElement) =>
    el.dispatchEvent(new MouseEvent('click', { clientX: 0, clientY: 0, bubbles: true, detail: 1 }));

function rapid(el: HTMLElement, n: number) {
    for (let i = 0; i < n; i++) {
        clickAt(el);
        vi.advanceTimersByTime(50);
    }
}

describe('attach: crack sounds', () => {
    it('plays a crack sound per stage, with the volume, and the click sound before the glass cracks', () => {
        const button = makeButton();
        attach(button, { crack: true, crackSound, sound: 'click', soundVolume: 0.7 });
        rapid(button, 4);
        expect(playSound).toHaveBeenCalledTimes(4);
        expect(playCrackStage).not.toHaveBeenCalled();
        rapid(button, 1);
        expect(playCrackStage).toHaveBeenLastCalledWith(expect.anything(), 1, 0.7);
        rapid(button, 2);
        expect(vi.mocked(playCrackStage).mock.calls.map((call) => call[1])).toEqual([1, 2, 3]);
    });

    it('a cracking click plays the crack sound instead of the click sound', () => {
        const button = makeButton();
        attach(button, { crack: true, crackSound, sound: 'click' });
        rapid(button, 8); // 4 plain clicks, 3 cracks, 1 shatter
        expect(playSound).toHaveBeenCalledTimes(4);
        expect(playCrackStage).toHaveBeenCalledTimes(3);
        expect(playShatterSound).toHaveBeenCalledTimes(1);
    });

    it('without a crackSound the click sound plays on every click, as before', () => {
        const button = makeButton();
        attach(button, { crack: true, sound: 'click' });
        rapid(button, 8);
        expect(playSound).toHaveBeenCalledTimes(8);
        expect(playCrackStage).not.toHaveBeenCalled();
    });

    it('the shatter gets the effect, the length setting, and the volume', () => {
        const button = makeButton();
        attach(button, {
            crack: { effect: 'dissolve', shatterSoundLength: 0.6 },
            crackSound,
            soundVolume: 0.4,
        });
        rapid(button, 8);
        expect(playShatterSound).toHaveBeenCalledWith(expect.anything(), 0.4, 'dissolve', 0.6, false);
    });

    it('crackSound: null and no crack setting stay silent', () => {
        const a = makeButton();
        attach(a, { crack: true, crackSound: null });
        rapid(a, 8);
        const b = makeButton();
        attach(b, { crackSound });
        rapid(b, 8);
        expect(vi.mocked(playShatterSound).mock.calls.every((call) => call[0] == null)).toBe(true);
        expect(vi.mocked(playCrackStage).mock.calls.every((call) => call[0] == null)).toBe(true);
    });

    it('the script handle plays the sounds too', () => {
        const button = makeButton();
        const handle = attach(button, { crack: true, crackSound });
        handle.crack();
        expect(playCrackStage).toHaveBeenCalledTimes(1);
    });

    it('preloads the recordings when attached, and decodes them on press', () => {
        const button = makeButton();
        attach(button, { crack: true, crackSound });
        expect(preloadSound).toHaveBeenCalledWith(expect.objectContaining({ cracks: expect.any(Array) }));
        button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        expect(warmSound).toHaveBeenCalledWith(expect.objectContaining({ shatter: expect.anything() }));
    });
});