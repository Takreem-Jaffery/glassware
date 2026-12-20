// The pattern of a cracked pane. One set of pieces drives both the cracks you
// see while the glass is cracking and the shards that leave when it shatters,
// so the pieces that fall are exactly the pieces the cracks outlined.
//
// The pieces are Voronoi cells around seed points laid on rings around the
// impact, which gives the spider-web look of a real hit. Every edge between
// two pieces is a crack and every piece is a shard. No DOM here: the numbers
// go in, the geometry comes out, and a seeded random function makes it
// repeatable for tests.

export type Point = [number, number];

export interface Shard {
    // The outline, clockwise, including the jagged points on shared edges.
    outline: Point[];
    // The middle of the piece.
    cx: number;
    cy: number;
    // 0 at the impact to 1 at the farthest piece, for waves and delays.
    distance: number;
}

export interface Crack {
    // An SVG path, drawn from the end nearest the impact.
    d: string;
    // Shows once the crack level (stage / (stages - 1)) reaches this, 0 to 0.95.
    appearsAt: number;
    // Growth delay in ms: farther cracks start later, so they spread outward.
    delay: number;
}

export interface Pattern {
    width: number;
    height: number;
    impact: Point;
    shards: Shard[];
    cracks: Crack[];
}

// A small seeded random number generator (mulberry32), 0 up to 1.
export function seededRandom(seed: number): () => number {
    let a = seed | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Rings of seeds: [distance from the impact in px, number of seeds].
const RINGS: ReadonlyArray<readonly [number, number]> = [
    [17, 4],
    [33, 6],
    [55, 8],
    [84, 10],
    [122, 12],
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Corners are snapped to 0.05 px so neighbouring pieces agree on shared corners exactly.
const snap = (v: number) => Math.round(v * 20) / 20;
const key = (p: Point) => `${p[0]},${p[1]}`;

// Keep the part of a polygon where a*x + b*y <= c.
function clipHalf(poly: Point[], a: number, b: number, c: number): Point[] {
    const out: Point[] = [];
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % poly.length];
        const fp = a * p[0] + b * p[1] - c;
        const fq = a * q[0] + b * q[1] - c;
        if (fp <= 0) out.push(p);
        if (fp <= 0 !== fq <= 0) {
            const t = fp / (fp - fq);
            out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
        }
    }
    return out;
}

export function pathData(points: Point[]): string {
    return points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
}

// CSS clip-path value for a shard's outline.
export function clipPolygon(outline: Point[]): string {
    return `polygon(${outline.map((p) => `${p[0].toFixed(2)}px ${p[1].toFixed(2)}px`).join(', ')})`;
}

interface Edge {
    a: Point;
    b: Point;
    border: boolean;
    pts: Point[];
    d: number;
}

// Build the pattern for a pane of the given size hit at `impact` (px from the
// top-left corner).
export function buildPattern(
    width: number,
    height: number,
    impact: Point,
    rand: () => number = Math.random
): Pattern {
    const w = width;
    const h = height;
    const hit: Point = [clamp(impact[0], 0, w), clamp(impact[1], 0, h)];

    // Seeds: the impact, then rings of points round it.
    const seeds: Point[] = [[hit[0], hit[1]]];
    for (const [radius, count] of RINGS) {
        const offset = rand() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
            const angle = offset + (i * 2 * Math.PI) / count + (rand() - 0.5) * 0.55;
            const rad = radius * (0.85 + rand() * 0.3);
            const x = hit[0] + Math.cos(angle) * rad;
            const y = hit[1] + Math.sin(angle) * rad;
            if (x > 2 && x < w - 2 && y > 2 && y < h - 2) seeds.push([x, y]);
        }
    }

    // One cell per seed: the pane clipped by the halfway line to every other seed.
    const cells: Array<{ poly: Point[]; cx: number; cy: number }> = [];
    seeds.forEach((s, si) => {
        let poly: Point[] = [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
        ];
        seeds.forEach((t, ti) => {
            if (!poly.length || si === ti) return;
            const c = (t[0] * t[0] + t[1] * t[1] - s[0] * s[0] - s[1] * s[1]) / 2;
            poly = clipHalf(poly, t[0] - s[0], t[1] - s[1], c);
        });
        const snapped: Point[] = [];
        for (const p of poly) {
            const q: Point = [snap(p[0]), snap(p[1])];
            if (!snapped.length || key(snapped[snapped.length - 1]) !== key(q)) snapped.push(q);
        }
        if (snapped.length > 1 && key(snapped[0]) === key(snapped[snapped.length - 1])) snapped.pop();
        if (snapped.length >= 3) cells.push({ poly: snapped, cx: 0, cy: 0 });
    });

    // The unique edges, each given one jagged shape that both neighbours share.
    const edges = new Map<string, Edge>();
    const onBorder = (a: Point, b: Point) =>
        (a[0] <= 0.06 && b[0] <= 0.06) ||
        (a[0] >= w - 0.06 && b[0] >= w - 0.06) ||
        (a[1] <= 0.06 && b[1] <= 0.06) ||
        (a[1] >= h - 0.06 && b[1] >= h - 0.06);
    const edgeKey = (a: Point, b: Point) => (key(a) < key(b) ? `${key(a)}|${key(b)}` : `${key(b)}|${key(a)}`);

    function jag(a: Point, b: Point): Point[] {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = L < 16 ? 0 : L < 36 ? 1 : 2;
        const nx = -(b[1] - a[1]) / L;
        const ny = (b[0] - a[0]) / L;
        const pts: Point[] = [a];
        for (let j = 1; j <= n; j++) {
            const t = j / (n + 1) + (rand() - 0.5) * 0.12;
            const d = (rand() - 0.5) * 0.22 * L;
            pts.push([
                clamp(a[0] + (b[0] - a[0]) * t + nx * d, 0, w),
                clamp(a[1] + (b[1] - a[1]) * t + ny * d, 0, h),
            ]);
        }
        pts.push(b);
        return pts;
    }

    for (const c of cells) {
        for (let i = 0; i < c.poly.length; i++) {
            const a = c.poly[i];
            const b = c.poly[(i + 1) % c.poly.length];
            const k = edgeKey(a, b);
            if (!edges.has(k)) {
                const fwd = key(a) < key(b);
                const ea = fwd ? a : b;
                const eb = fwd ? b : a;
                const border = onBorder(ea, eb);
                edges.set(k, { a: ea, b: eb, border, pts: border ? [ea, eb] : jag(ea, eb), d: 0 });
            }
        }
    }

    // Rebuild each outline from the shared edges, so neighbours match exactly.
    const dist = (p: Point) => Math.hypot(p[0] - hit[0], p[1] - hit[1]);
    for (const c of cells) {
        const out: Point[] = [];
        for (let i = 0; i < c.poly.length; i++) {
            const a = c.poly[i];
            const b = c.poly[(i + 1) % c.poly.length];
            const e = edges.get(edgeKey(a, b))!;
            const seq = key(a) < key(b) ? e.pts : e.pts.slice().reverse();
            for (let j = 0; j < seq.length - 1; j++) out.push(seq[j]);
        }
        let cx = 0;
        let cy = 0;
        for (const p of out) {
            cx += p[0];
            cy += p[1];
        }
        c.poly = out;
        c.cx = cx / out.length;
        c.cy = cy / out.length;
    }

    // Cracks: every inner edge, drawn from the end nearest the impact. Nearer
    // edges crack first.
    const inner = [...edges.values()].filter((e) => !e.border);
    let maxD = 0;
    for (const e of inner) {
        e.d = dist(e.pts[Math.floor(e.pts.length / 2)]);
        maxD = Math.max(maxD, e.d);
    }
    const cracks: Crack[] = inner.map((e) => {
        const pts = dist(e.pts[0]) <= dist(e.pts[e.pts.length - 1]) ? e.pts : e.pts.slice().reverse();
        const dn = maxD ? e.d / maxD : 0;
        return {
            d: pathData(pts),
            appearsAt: clamp(dn * 0.95 + (rand() - 0.5) * 0.1, 0, 0.95),
            delay: Math.round(dn * 160),
        };
    });

    let maxC = 0;
    for (const c of cells) maxC = Math.max(maxC, dist([c.cx, c.cy]));
    const shards: Shard[] = cells.map((c) => ({
        outline: c.poly,
        cx: c.cx,
        cy: c.cy,
        distance: maxC ? dist([c.cx, c.cy]) / maxC : 0,
    }));

    return { width: w, height: h, impact: hit, shards, cracks };
}