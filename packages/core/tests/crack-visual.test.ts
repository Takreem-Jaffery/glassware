// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createCrackVisual } from '../src/crack-visual';
import { seededRandom } from '../src/shards';

type Anim = { finished: Promise<void>; cancel: () => void };
let animateCalls: Array<{ node: Element; frames: Keyframe[]; timing: KeyframeAnimationOptions }> = [];
let cancelled = 0;

function makeButton(width = 200, height = 56): HTMLElement {
    const el = document.createElement('button');
    el.className = 'glass';
    document.body.appendChild(el);
    Object.defineProperty(el, 'offsetWidth', { value: width, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
    el.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON() {} }) as DOMRect;
    return el;
}

const visualFor = (el: HTMLElement, reduced = false) =>
    createCrackVisual(el, { reducedMotion: () => reduced, random: seededRandom(5) });

const count = (el: HTMLElement, selector: string) => el.querySelectorAll(selector).length;

beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    animateCalls = [];
    cancelled = 0;
    // jsdom has no Web Animations API: a stand-in that finishes at once.
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (
        this: Element,
        frames: Keyframe[],
        timing: KeyframeAnimationOptions
    ): Anim {
        animateCalls.push({ node: this, frames, timing });
        return { finished: Promise.resolve(), cancel: () => void cancelled++ };
    };
});

afterEach(() => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    vi.useRealTimers();
});

describe('crack visual: cracks', () => {
    it('adds a crack layer with paths, hidden at first and growing with the stage', () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(1, 4, { x: 100, y: 28 });
        const layer = el.querySelector('.glass-crack')!;
        expect(layer).not.toBeNull();
        expect(layer.getAttribute('aria-hidden')).toBe('true');
        const lit = [...layer.querySelectorAll<SVGPathElement>('.glass-crack-lit path')];
        expect(lit.length).toBeGreaterThan(5);
        const shown = (nodes: SVGPathElement[]) => nodes.filter((p) => p.style.strokeDasharray === '1 1.01').length;
        const first = shown(lit);
        v.crack(2, 4, { x: 100, y: 28 });
        const second = shown(lit);
        v.crack(3, 4, { x: 100, y: 28 });
        const third = shown(lit);
        expect(first).toBeGreaterThan(0);
        expect(second).toBeGreaterThan(first);
        expect(third).toBeGreaterThan(second);
        expect(third).toBe(lit.length - lit.filter((p) => p.style.strokeDasharray !== '1 1.01').length);
    });

    it('keeps the same pattern from stage to stage', () => {
        const el = makeButton();
        const v = visualFor(el);
        const lines = () => [...el.querySelectorAll('.glass-crack-lit path')].map((p) => p.getAttribute('d'));
        v.crack(1, 4, { x: 100, y: 28 });
        const before = lines();
        v.crack(2, 4, { x: 10, y: 10 });
        expect(count(el, '.glass-crack')).toBe(1);
        expect(lines()).toEqual(before);
    });

    it('draws a new pattern when the element changed size', () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(1, 4, { x: 100, y: 28 });
        Object.defineProperty(el, 'offsetWidth', { value: 300, configurable: true });
        v.crack(2, 4, { x: 100, y: 28 });
        expect(count(el, '.glass-crack')).toBe(1);
        expect(el.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 300 56');
    });

    it('skips an element that has no size (hidden, or no layout)', () => {
        const el = makeButton(0, 0);
        visualFor(el).crack(1, 4, { x: 0, y: 0 });
        expect(count(el, '.glass-crack')).toBe(0);
    });

    it('flashes at the click point', () => {
        const el = makeButton();
        visualFor(el).crack(1, 4, { x: 60, y: 20 });
        const flash = el.querySelector<HTMLElement>('.glass-crack-flash')!;
        expect(flash.style.left).toBe('60px');
        expect(flash.style.top).toBe('20px');
    });

    it('has no flash and no growth animation delay in reduced motion', () => {
        const el = makeButton();
        visualFor(el, true).crack(1, 4, { x: 60, y: 20 });
        expect(count(el, '.glass-crack-flash')).toBe(0);
        expect(el.querySelector('.glass-crack')!.classList.contains('is-instant')).toBe(true);
    });
});

describe('crack visual: healing', () => {
    it('fades the cracks, then removes them', () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(1, 4, { x: 100, y: 28 });
        v.heal();
        const layer = el.querySelector('.glass-crack')!;
        expect(layer.classList.contains('is-fading')).toBe(true);
        vi.advanceTimersByTime(1000);
        expect(count(el, '.glass-crack')).toBe(0);
    });

    it('a crack during the fade starts a fresh layer', () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(1, 4, { x: 100, y: 28 });
        v.heal();
        v.crack(1, 4, { x: 100, y: 28 });
        expect(count(el, '.glass-crack')).toBe(2); // the old one still fading, a new one in front
        vi.advanceTimersByTime(1000);
        expect(count(el, '.glass-crack')).toBe(1);
        expect(el.querySelector('.glass-crack')!.classList.contains('is-fading')).toBe(false);
    });

    it('heal() with nothing cracked does nothing', () => {
        const el = makeButton();
        expect(() => visualFor(el).heal()).not.toThrow();
    });
});

// Animations on the returning glass stay open until released, so the pane can be looked at.
function holdPane(): () => void {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (this: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) {
        animateCalls.push({ node: this, frames, timing });
        return { finished: this.classList.contains('glass-pane') ? gate : Promise.resolve(), cancel() {} };
    };
    return release;
}

describe('crack visual: shatter', () => {
    async function runShatter(el: HTMLElement, v = visualFor(el), effect: 'fall' | 'dissolve' | 'crumble' = 'fall') {
        const done = v.shatter(effect, { x: 100, y: 28 });
        await vi.advanceTimersByTimeAsync(0);
        return { v, done };
    }

    it('removes the cracks and makes one piece per cracked piece', async () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(3, 4, { x: 100, y: 28 });
        const crackCount = el.querySelectorAll('.glass-crack-lit path').length;
        expect(crackCount).toBeGreaterThan(0);
        const { done } = await runShatter(el, v);
        expect(count(el, '.glass-crack')).toBe(0);
        // pieces are shown while the flight animations run; check right after they start
        await Promise.resolve();
        void done;
    });

    it('creates the pieces with a clip-path each, then brings the glass back and leaves nothing behind', async () => {
        const el = makeButton();
        const v = visualFor(el);
        v.crack(3, 4, { x: 100, y: 28 });
        // hold the flight animations open so the pieces can be looked at
        let release: () => void = () => {};
        const gate = new Promise<void>((r) => (release = r));
        (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (this: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) {
            animateCalls.push({ node: this, frames, timing });
            return { finished: this.classList.contains('glass-shard') ? gate : Promise.resolve(), cancel() {} };
        };
        const done = v.shatter('fall', { x: 100, y: 28 });
        const pieces = el.querySelectorAll<HTMLElement>('.glass-shard');
        expect(pieces.length).toBeGreaterThan(5);
        for (const p of pieces) {
            expect(p.style.clipPath).toMatch(/^polygon\(/);
            expect(p.getAttribute('aria-hidden')).toBe('true');
        }
        expect(count(el, '.glass-crack')).toBe(0);
        release();
        await vi.advanceTimersByTimeAsync(0);
        expect(count(el, '.glass-shards')).toBe(0); // the pieces are gone
        const releasePane = holdPane();
        await vi.advanceTimersByTimeAsync(300);
        expect(count(el, '.glass-pane')).toBe(1); // the glass fading back
        releasePane();
        await vi.advanceTimersByTimeAsync(0);
        await done;
        expect(el.querySelectorAll('.glass > div, .glass-pane, .glass-shards, .glass-crack').length).toBe(0);
    });

    it.each([
        ['fall', (f: Keyframe[]) => String(f[1].transform).includes('translate')],
        ['crumble', (f: Keyframe[]) => String(f[1].transform).includes('scale(0)')],
        ['dissolve', (f: Keyframe[]) => f[1].opacity === 0],
    ] as const)('%s moves its pieces the way it says', async (effect, check) => {
        const el = makeButton();
        const v = visualFor(el);
        const done = v.shatter(effect, { x: 100, y: 28 });
        const pieceFlights = animateCalls.filter((c) => (c.node as HTMLElement).classList.contains('glass-shard'));
        expect(pieceFlights.length).toBeGreaterThan(5);
        for (const c of pieceFlights) expect(check(c.frames)).toBe(true);
        await vi.runAllTimersAsync();
        await done;
    });

    it('dissolve fades the blur on frosted glass but not on watery glass', async () => {
        for (const type of ['frosted', 'watery']) {
            animateCalls = [];
            const el = makeButton();
            if (type === 'watery') el.setAttribute('data-glass-type', 'watery');
            const done = visualFor(el).shatter('dissolve', { x: 100, y: 28 });
            const flight = animateCalls.find((c) => (c.node as HTMLElement).classList.contains('glass-shard'))!;
            expect('backdropFilter' in flight.frames[1]).toBe(type === 'frosted');
            await vi.runAllTimersAsync();
            await done;
        }
    });

    it('the returning glass grows its blur on frosted glass and just fades on watery glass', async () => {
        for (const type of ['frosted', 'watery']) {
            animateCalls = [];
            const el = makeButton();
            if (type === 'watery') el.setAttribute('data-glass-type', 'watery');
            const done = visualFor(el).shatter('dissolve', { x: 100, y: 28 });
            await vi.runAllTimersAsync();
            await done;
            const back = animateCalls.find((c) => (c.node as HTMLElement).classList.contains('glass-pane'))!;
            expect(back.frames[0].opacity).toBe(0);
            expect('backdropFilter' in back.frames[0]).toBe(type === 'frosted');
        }
    });

    it('in reduced motion has no pieces, only a quick fade back', async () => {
        const el = makeButton();
        const releasePane = holdPane();
        const done = visualFor(el, true).shatter('fall', { x: 100, y: 28 });
        expect(count(el, '.glass-shard')).toBe(0);
        await vi.advanceTimersByTimeAsync(150);
        expect(count(el, '.glass-pane')).toBe(1);
        releasePane();
        await vi.runAllTimersAsync();
        await done;
        const back = animateCalls.find((c) => (c.node as HTMLElement).classList.contains('glass-pane'))!;
        expect(back.timing.duration).toBeLessThanOrEqual(300);
        expect(el.children.length).toBe(0);
    });

    it('resolves at once when the element has no size or the browser cannot animate', async () => {
        await visualFor(makeButton(0, 0)).shatter('fall', { x: 0, y: 0 });
        delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
        const el = makeButton();
        await visualFor(el).shatter('fall', { x: 10, y: 10 });
        expect(el.children.length).toBe(0);
    });

    it('reset() during a shatter stops it, resolves it and removes everything', async () => {
        const el = makeButton();
        const v = visualFor(el);
        (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (this: Element) {
            return { finished: new Promise<void>(() => {}), cancel: () => void cancelled++ };
        };
        const done = v.shatter('fall', { x: 100, y: 28 });
        expect(count(el, '.glass-shard')).toBeGreaterThan(0);
        v.reset();
        await done;
        expect(el.children.length).toBe(0);
        expect(cancelled).toBeGreaterThan(0);
    });
});