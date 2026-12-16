// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { attach, type CrackInfo } from '../src/index';

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    document.body.innerHTML = '';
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

const mouse = (type: string, x: number, y: number, extra: MouseEventInit = {}) =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...extra });

// A real click: detail 1 and a position. A keyboard or script click has detail 0.
const clickAt = (el: HTMLElement, x = 0, y = 0) => el.dispatchEvent(mouse('click', x, y, { detail: 1 }));
const stage = (el: HTMLElement) => el.getAttribute('data-glass-crack');

// Fast clicks (50 ms apart), well inside the rapid window.
function rapid(el: HTMLElement, n: number) {
    for (let i = 0; i < n; i++) {
        clickAt(el);
        vi.advanceTimersByTime(50);
    }
}

describe('attach: crack, off by default', () => {
    it('never cracks without the crack setting', () => {
        const button = makeButton();
        const handle = attach(button);
        rapid(button, 20);
        expect(stage(button)).toBeNull();
        expect(handle.crackStage).toBe(0);
        handle.crack();
        expect(stage(button)).toBeNull();
    });

    it('crack: false and enabled: false are off', () => {
        for (const crack of [false, { enabled: false }]) {
            const button = makeButton();
            attach(button, { crack });
            rapid(button, 20);
            expect(stage(button)).toBeNull();
        }
    });
});

describe('attach: rapid trigger', () => {
    it('cracks on the 5th fast click and adds a stage per click after that', () => {
        const button = makeButton();
        const handle = attach(button, { crack: true });
        rapid(button, 4);
        expect(stage(button)).toBeNull();
        rapid(button, 1);
        expect(stage(button)).toBe('1');
        expect(handle.crackStage).toBe(1);
        rapid(button, 1);
        expect(stage(button)).toBe('2');
        rapid(button, 1);
        expect(stage(button)).toBe('3');
    });

    it('shatters on the next click, then is intact again', async () => {
        const button = makeButton();
        const handle = attach(button, { crack: true });
        rapid(button, 8);
        expect(stage(button)).toBe('shatter');
        await vi.advanceTimersByTimeAsync(0);
        expect(stage(button)).toBeNull();
        expect(handle.crackStage).toBe(0);
    });

    it('does not crack for slow clicks', () => {
        const button = makeButton();
        attach(button, { crack: true });
        for (let i = 0; i < 8; i++) {
            clickAt(button);
            vi.advanceTimersByTime(1000);
        }
        expect(stage(button)).toBeNull();
    });
});

describe('attach: count trigger', () => {
    it('ignores the first clicks, then cracks one stage per click', () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 2 } });
        clickAt(button);
        clickAt(button);
        expect(stage(button)).toBeNull();
        clickAt(button);
        expect(stage(button)).toBe('1');
        clickAt(button);
        expect(stage(button)).toBe('2');
    });

    it('does not heal unless healAfter is set', () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        clickAt(button);
        vi.advanceTimersByTime(600_000);
        expect(stage(button)).toBe('1');
    });
});

describe('attach: stages', () => {
    it('3 stages shatter on the third click', () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0, stages: 3 } });
        clickAt(button);
        expect(stage(button)).toBe('1');
        clickAt(button);
        expect(stage(button)).toBe('2');
        clickAt(button);
        expect(stage(button)).toBe('shatter');
    });
});

describe('attach: healing', () => {
    it('heals after 4 s of no clicks by default (rapid)', () => {
        const button = makeButton();
        const onHeal = vi.fn();
        attach(button, { crack: true }, { onHeal });
        rapid(button, 5);
        expect(stage(button)).toBe('1');
        vi.advanceTimersByTime(3900);
        expect(stage(button)).toBe('1');
        vi.advanceTimersByTime(200);
        expect(stage(button)).toBeNull();
        expect(onHeal).toHaveBeenCalledTimes(1);
        expect(onHeal.mock.calls[0][0].stage).toBe(0);
    });

    it('every click restarts the wait', () => {
        const button = makeButton();
        attach(button, { crack: true });
        rapid(button, 5);
        vi.advanceTimersByTime(3500);
        clickAt(button);
        vi.advanceTimersByTime(3500);
        expect(stage(button)).toBe('2');
        vi.advanceTimersByTime(600);
        expect(stage(button)).toBeNull();
    });

    it('healAfter 0 never heals', () => {
        const button = makeButton();
        attach(button, { crack: { healAfter: 0 } });
        rapid(button, 5);
        vi.advanceTimersByTime(600_000);
        expect(stage(button)).toBe('1');
    });

    it('a heal restarts the click counting', () => {
        const button = makeButton();
        attach(button, { crack: true });
        rapid(button, 5);
        vi.advanceTimersByTime(5000);
        expect(stage(button)).toBeNull();
        rapid(button, 4);
        expect(stage(button)).toBeNull();
        rapid(button, 1);
        expect(stage(button)).toBe('1');
    });

    it('heal() heals right away', () => {
        const button = makeButton();
        const handle = attach(button, { crack: true });
        handle.crack();
        handle.crack();
        expect(stage(button)).toBe('2');
        handle.heal();
        expect(stage(button)).toBeNull();
        expect(handle.crackStage).toBe(0);
    });
});

describe('attach: what does not crack the glass', () => {
    it('a disabled button', () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        button.disabled = true;
        clickAt(button);
        expect(stage(button)).toBeNull();
    });

    it('aria-disabled', () => {
        const div = document.createElement('div');
        document.body.appendChild(div);
        attach(div, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        div.setAttribute('aria-disabled', 'true');
        clickAt(div);
        expect(stage(div)).toBeNull();
    });

    it('a click that ends a drag', () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        clickAt(button, 40, 0); // released 40 px away
        expect(stage(button)).toBeNull();
        button.dispatchEvent(mouse('pointerdown', 0, 0));
        clickAt(button, 2, 1); // a wobble is still a click
        expect(stage(button)).toBe('1');
    });

    it('does not stop the click itself', () => {
        const button = makeButton();
        const onClick = vi.fn();
        button.addEventListener('click', onClick);
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        for (let i = 0; i < 6; i++) clickAt(button);
        expect(onClick).toHaveBeenCalledTimes(6);
    });

    it('clicks while shattering', async () => {
        const button = makeButton();
        attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0, stages: 3 } });
        clickAt(button);
        clickAt(button);
        clickAt(button);
        expect(stage(button)).toBe('shatter');
        clickAt(button);
        expect(stage(button)).toBe('shatter');
        await vi.advanceTimersByTimeAsync(0);
        clickAt(button);
        expect(stage(button)).toBe('1');
    });
});

describe('attach: crack callbacks', () => {
    it('reports stage, stages, impact point and effect', () => {
        const button = makeButton();
        button.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 40, right: 110, bottom: 60, x: 10, y: 20, toJSON() {} });
        const calls: CrackInfo[] = [];
        attach(
            button,
            { crack: { trigger: 'count', clicksUntilCrack: 0, stages: 3, effect: 'crumble' } },
            { onCrack: (i) => calls.push(i), onShatter: (i) => calls.push(i) }
        );
        clickAt(button, 35, 30);
        clickAt(button, 5, 70); // outside: clamped to the glass
        clickAt(button, 60, 40);
        expect(calls).toEqual([
            { stage: 1, stages: 3, x: 25, y: 10, effect: 'crumble' },
            { stage: 2, stages: 3, x: 0, y: 40, effect: 'crumble' },
            { stage: 3, stages: 3, x: 50, y: 20, effect: 'crumble' },
        ]);
    });

    it('uses the middle for a keyboard click and a manual crack()', () => {
        const button = makeButton();
        button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 30, right: 80, bottom: 30, x: 0, y: 0, toJSON() {} });
        const onCrack = vi.fn();
        const handle = attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } }, { onCrack });
        button.click(); // detail 0
        handle.crack();
        expect(onCrack.mock.calls.map((c) => [c[0].x, c[0].y])).toEqual([[40, 15], [40, 15]]);
    });

    it('a callback that throws does not break the glass', () => {
        const button = makeButton();
        const handle = attach(
            button,
            { crack: { trigger: 'count', clicksUntilCrack: 0 } },
            { onCrack: () => { throw new Error('boom'); } }
        );
        expect(() => clickAt(button)).not.toThrow();
        expect(handle.crackStage).toBe(1);
    });
});

describe('attach: changing and removing crack', () => {
    it('update() with a different crack setting starts over', () => {
        const button = makeButton();
        const handle = attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        clickAt(button);
        expect(stage(button)).toBe('1');
        void handle.update({ crack: { trigger: 'count', clicksUntilCrack: 0, stages: 5 } });
        expect(stage(button)).toBeNull();
        expect(handle.crackStage).toBe(0);
    });

    it('update() with the same setting keeps the cracks', () => {
        const button = makeButton();
        const handle = attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        clickAt(button);
        void handle.update({ blur: 10 });
        expect(stage(button)).toBe('1');
    });

    it('update({ crack: false }) turns it off', () => {
        const button = makeButton();
        const handle = attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0 } });
        clickAt(button);
        void handle.update({ crack: false });
        expect(stage(button)).toBeNull();
        clickAt(button);
        expect(stage(button)).toBeNull();
    });

    it('update({ crack: undefined }) goes back to off', () => {
        const button = makeButton();
        const handle = attach(button, { crack: true });
        void handle.update({ crack: undefined });
        rapid(button, 10);
        expect(stage(button)).toBeNull();
    });

    it('an update during a shatter does not break the next one', async () => {
        const button = makeButton();
        const handle = attach(button, { crack: { trigger: 'count', clicksUntilCrack: 0, stages: 3 } });
        clickAt(button);
        clickAt(button);
        clickAt(button);
        void handle.update({ crack: { trigger: 'count', clicksUntilCrack: 0, stages: 4 } });
        await vi.advanceTimersByTimeAsync(0);
        clickAt(button);
        expect(stage(button)).toBe('1');
    });

    it('detach() removes the attribute and stops the heal timer', () => {
        const button = makeButton();
        const onHeal = vi.fn();
        const handle = attach(button, { crack: true }, { onHeal });
        rapid(button, 5);
        expect(stage(button)).toBe('1');
        handle.detach();
        expect(stage(button)).toBeNull();
        vi.advanceTimersByTime(10_000);
        expect(onHeal).not.toHaveBeenCalled();
        rapid(button, 10);
        expect(stage(button)).toBeNull();
    });
});