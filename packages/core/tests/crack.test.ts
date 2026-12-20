import { describe, it, expect } from 'vitest';
import { resolveConfig, resolveCrack } from '../src/config';
import { createCrackTracker } from '../src/crack';

const tracker = (input: object = {}) => {
    const settings = resolveCrack({ ...input });
    if (!settings) throw new Error('crack is off');
    return createCrackTracker(settings);
};

// Click at the given times (ms), returning the action of each click.
const clicks = (t: ReturnType<typeof tracker>, times: number[]) => times.map((n) => t.click(n).action);

describe('resolveCrack', () => {
    it('is off when absent, false, disabled or not usable', () => {
        for (const v of [undefined, null, false, 0, 'yes', { enabled: false }]) {
            expect(resolveCrack(v)).toBeUndefined();
        }
    });

    it('true and {} both give the defaults', () => {
        const defaults = {
            enabled: true,
            trigger: 'rapid',
            stages: 4,
            rapidClicks: 5,
            rapidWindow: 1500,
            clicksUntilCrack: 3,
            healAfter: 4000,
            effect: 'fall',
            shatterSoundLength: 1,
            resetOnReload: true,
        };
        expect(resolveCrack(true)).toEqual(defaults);
        expect(resolveCrack({})).toEqual(defaults);
    });

    it('heals by default only in rapid mode', () => {
        expect(resolveCrack({ trigger: 'count' })?.healAfter).toBe(0);
        expect(resolveCrack({ trigger: 'count', healAfter: 2500 })?.healAfter).toBe(2500);
    });

    it('clamps and rounds numbers', () => {
        const r = resolveCrack({ stages: 9, rapidClicks: 1, rapidWindow: 99999, clicksUntilCrack: -4, healAfter: 70000.4 });
        expect(r).toMatchObject({ stages: 5, rapidClicks: 3, rapidWindow: 3000, clicksUntilCrack: 0, healAfter: 60000 });
        expect(resolveCrack({ stages: 3.6 })?.stages).toBe(4);
    });

    it('replaces bad values with the defaults', () => {
        const r = resolveCrack({ stages: NaN, trigger: 'zoom', effect: 'burst', resetOnReload: 'no' } as never);
        expect(r).toMatchObject({ stages: 4, trigger: 'rapid', effect: 'fall', resetOnReload: true });
    });

    it('accepts the three effects', () => {
        for (const effect of ['fall', 'dissolve', 'crumble'] as const) {
            expect(resolveCrack({ effect })?.effect).toBe(effect);
        }
    });

    it('is part of resolveConfig, only when on', () => {
        expect('crack' in resolveConfig({})).toBe(false);
        expect(resolveConfig({ crack: false }).crack).toBe(false); // an explicit off is kept
        expect(resolveConfig({ crack: { enabled: false } }).crack).toBe(false);
        expect(resolveConfig({ crack: true }).crack).toMatchObject({ enabled: true, stages: 4 });
    });
});

describe('rapid trigger', () => {
    it('does nothing for slow clicks', () => {
        const t = tracker();
        expect(clicks(t, [0, 1000, 2000, 3000, 4000, 5000, 6000])).toEqual(Array(7).fill('none'));
        expect(t.stage).toBe(0);
    });

    it('cracks on the 5th click inside the window, then adds a stage per click', () => {
        const t = tracker();
        expect(clicks(t, [0, 200, 400, 600])).toEqual(['none', 'none', 'none', 'none']);
        expect(t.click(800)).toEqual({ action: 'crack', stage: 1 });
        expect(t.click(5000)).toEqual({ action: 'crack', stage: 2 }); // speed no longer matters
        expect(t.click(9000)).toEqual({ action: 'crack', stage: 3 });
        expect(t.click(9100)).toEqual({ action: 'shatter', stage: 4 });
    });

    it('only counts clicks inside the window', () => {
        const t = tracker();
        // the click at 0 is too old by the time the fifth arrives at 1600
        expect(clicks(t, [0, 400, 800, 1200, 1600])).toEqual(['none', 'none', 'none', 'none', 'none']);
        expect(t.click(1700).action).toBe('crack');
    });

    it('honours rapidClicks and rapidWindow', () => {
        const t = tracker({ rapidClicks: 3, rapidWindow: 500 });
        expect(clicks(t, [0, 100, 200])).toEqual(['none', 'none', 'crack']);
    });

    it('starts counting again after a heal', () => {
        const t = tracker({ rapidClicks: 3 });
        clicks(t, [0, 10, 20]);
        expect(t.stage).toBe(1);
        t.heal();
        expect(t.stage).toBe(0);
        expect(clicks(t, [30, 40])).toEqual(['none', 'none']);
        expect(t.click(50).action).toBe('crack');
    });
});

describe('count trigger', () => {
    it('ignores the first clicksUntilCrack clicks, then cracks on each click', () => {
        const t = tracker({ trigger: 'count', clicksUntilCrack: 2 });
        expect(clicks(t, [0, 10_000])).toEqual(['none', 'none']);
        expect(t.click(20_000)).toEqual({ action: 'crack', stage: 1 });
        expect(t.click(30_000)).toEqual({ action: 'crack', stage: 2 });
        expect(t.click(40_000)).toEqual({ action: 'crack', stage: 3 });
        expect(t.click(50_000)).toEqual({ action: 'shatter', stage: 4 });
    });

    it('cracks on the very first click when clicksUntilCrack is 0', () => {
        expect(tracker({ trigger: 'count', clicksUntilCrack: 0 }).click(0).action).toBe('crack');
    });

    it('heal also clears the count', () => {
        const t = tracker({ trigger: 'count', clicksUntilCrack: 2 });
        clicks(t, [0, 1]);
        t.heal();
        expect(clicks(t, [2, 3])).toEqual(['none', 'none']);
        expect(t.click(4).action).toBe('crack');
    });
});

describe('stages', () => {
    it.each([3, 4, 5])('%i stages: %i - 1 crack levels, then a shatter', (stages) => {
        const t = tracker({ trigger: 'count', clicksUntilCrack: 0, stages });
        const seen = Array.from({ length: stages }, (_, i) => t.click(i));
        expect(seen.slice(0, -1).map((r) => r.action)).toEqual(Array(stages - 1).fill('crack'));
        expect(seen.slice(0, -1).map((r) => r.stage)).toEqual(Array.from({ length: stages - 1 }, (_, i) => i + 1));
        expect(seen[stages - 1]).toEqual({ action: 'shatter', stage: stages });
    });
});

describe('shattering and reset', () => {
    const shatter = () => {
        const t = tracker({ trigger: 'count', clicksUntilCrack: 0, stages: 3 });
        t.click(0);
        t.click(1);
        expect(t.click(2).action).toBe('shatter');
        return t;
    };

    it('ignores clicks, cracks and heals while shattering', () => {
        const t = shatter();
        expect(t.shattering).toBe(true);
        expect(t.click(3).action).toBe('none');
        expect(t.crack().action).toBe('none');
        expect(t.heal().action).toBe('none');
        expect(t.shattering).toBe(true);
    });

    it('is intact and ready again after finishShatter', () => {
        const t = shatter();
        t.finishShatter();
        expect(t.shattering).toBe(false);
        expect(t.stage).toBe(0);
        expect(t.click(10).action).toBe('crack');
    });
});

describe('manual crack()', () => {
    it('goes from intact to the first crack, then on to a shatter', () => {
        const t = tracker({ stages: 3 });
        expect(t.crack()).toEqual({ action: 'crack', stage: 1 });
        expect(t.crack()).toEqual({ action: 'crack', stage: 2 });
        expect(t.crack()).toEqual({ action: 'shatter', stage: 3 });
    });

    it('heal() returns to intact', () => {
        const t = tracker();
        t.crack();
        t.crack();
        t.heal();
        expect(t.stage).toBe(0);
    });
});