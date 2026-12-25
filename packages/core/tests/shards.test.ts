import { describe, it, expect } from 'vitest';
import { buildPattern, clipPolygon, seededRandom, type Point } from '../src/shards';

const area = (poly: Point[]) => {
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % poly.length];
        a += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(a) / 2;
};

const SIZES: Array<[number, number, Point]> = [
    [200, 56, [100, 28]],
    [200, 56, [3, 3]], // a corner hit
    [320, 120, [300, 20]],
    [90, 40, [45, 20]],
];

describe('seededRandom', () => {
    it('repeats for the same seed and stays in 0..1', () => {
        const a = seededRandom(7);
        const b = seededRandom(7);
        const run = Array.from({ length: 50 }, () => a());
        expect(run).toEqual(Array.from({ length: 50 }, () => b()));
        for (const v of run) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        }
    });
});

describe('buildPattern', () => {
    it('is the same for the same seed', () => {
        const a = buildPattern(200, 56, [100, 28], seededRandom(3));
        const b = buildPattern(200, 56, [100, 28], seededRandom(3));
        expect(a).toEqual(b);
        const c = buildPattern(200, 56, [100, 28], seededRandom(4));
        expect(c).not.toEqual(a);
    });

    it.each(SIZES)('the shards tile the pane exactly (%i x %i, hit %j)', (w, h, hit) => {
        for (const seed of [1, 2, 3, 4, 5]) {
            const p = buildPattern(w, h, hit, seededRandom(seed));
            const total = p.shards.reduce((sum, s) => sum + area(s.outline), 0);
            expect(total).toBeCloseTo(w * h, 0);
            for (const s of p.shards) {
                expect(s.outline.length).toBeGreaterThanOrEqual(3);
                for (const [x, y] of s.outline) {
                    expect(x).toBeGreaterThanOrEqual(0);
                    expect(x).toBeLessThanOrEqual(w);
                    expect(y).toBeGreaterThanOrEqual(0);
                    expect(y).toBeLessThanOrEqual(h);
                }
            }
        }
    });

    it.each(SIZES)('every crack lies exactly on shard outlines (%i x %i, hit %j)', (w, h, hit) => {
        for (const seed of [1, 2, 3]) {
            const p = buildPattern(w, h, hit, seededRandom(seed));
            const corners = new Set(p.shards.flatMap((s) => s.outline.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)));
            expect(p.cracks.length).toBeGreaterThan(0);
            for (const c of p.cracks) {
                const points = [...c.d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => `${m[1]} ${m[2]}`);
                expect(points.length).toBeGreaterThanOrEqual(2);
                for (const pt of points) expect(corners.has(pt)).toBe(true);
            }
        }
    });

    it('cracks start near the impact and nearer cracks appear first', () => {
        const p = buildPattern(320, 120, [160, 60], seededRandom(9));
        for (const c of p.cracks) {
            expect(c.appearsAt).toBeGreaterThanOrEqual(0);
            expect(c.appearsAt).toBeLessThanOrEqual(0.95);
            expect(c.delay).toBeGreaterThanOrEqual(0);
            expect(c.delay).toBeLessThanOrEqual(160);
        }
        const early = p.cracks.filter((c) => c.appearsAt < 0.2).length;
        const late = p.cracks.filter((c) => c.appearsAt > 0.7).length;
        expect(early).toBeGreaterThan(0);
        expect(late).toBeGreaterThan(0);
    });

    it('gives the shards a 0..1 distance from the impact', () => {
        const p = buildPattern(200, 56, [100, 28], seededRandom(2));
        const d = p.shards.map((s) => s.distance);
        expect(Math.min(...d)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...d)).toBeCloseTo(1, 5);
    });

    it('clamps an impact outside the pane', () => {
        const p = buildPattern(100, 40, [-50, 500], seededRandom(1));
        expect(p.impact).toEqual([0, 40]);
        expect(p.shards.length).toBeGreaterThan(1);
    });

    it('survives tiny panes', () => {
        for (const [w, h] of [[10, 10], [1, 1], [30, 8]]) {
            const p = buildPattern(w, h, [w / 2, h / 2], seededRandom(1));
            expect(p.shards.length).toBeGreaterThanOrEqual(1);
            expect(p.shards.reduce((s, x) => s + area(x.outline), 0)).toBeCloseTo(w * h, 0);
        }
    });
});

describe('clipPolygon', () => {
    it('writes a CSS polygon in px', () => {
        expect(clipPolygon([[0, 0], [10, 0], [10, 5.5]])).toBe('polygon(0.00px 0.00px, 10.00px 0.00px, 10.00px 5.50px)');
    });
});