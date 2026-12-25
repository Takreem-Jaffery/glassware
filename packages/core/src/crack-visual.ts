import type { ShatterEffect } from './config';
import { buildPattern, clipPolygon, seededRandom, type Pattern, type Point, type Shard } from './shards';

// What the glass looks like while it cracks, shatters and comes back. This
// file is the only place that draws; the rules live in crack.ts and the
// pattern in shards.ts.
//
// How it fits with glassware.css:
// - Cracks are an SVG layer (.glass-crack) inside the element.
// - On a shatter the element's own glass is switched off by
//   [data-glass-crack="shatter"] and the pieces (.glass-shard) carry the glass
//   instead: each is a full-size copy of the glass clipped to one piece.
// - To come back, a full-size .glass-pane fades in, then the element's own
//   glass takes over again, so there is no jump.
// All of these sit behind the element's text (z-index -1) and ignore the pointer.

const SVG_NS = 'http://www.w3.org/2000/svg';

const CRACK_FADE_MS = 950;
const FLASH_MS = 380;
const PAUSE_MS = 250; // the bare backdrop shows this long between the pieces and the glass returning
const FADE_BACK_MS = 1100;
const MIN_SIZE = 8; // px; smaller than this is not worth cracking

// Seconds after a shatter until the last piece is gone, for each effect. The shatter sound
// is timed to these. They follow the timings in pieceMotion below (duration plus the longest
// delay; the fall's duration is random, so this is its longest).
export const SHATTER_SECONDS: Readonly<Record<'fall' | 'dissolve' | 'crumble', number>> = {
    fall: (950 + 450 + 150) / 1000,
    dissolve: (520 + 650) / 1000,
    crumble: (480 + 520) / 1000,
};

export interface CrackVisualOptions {
    // Asked each time, so a change in the user's setting applies straight away.
    reducedMotion?: () => boolean;
    // Seeds the pattern. Only tests need this.
    random?: () => number;
}

export interface CrackVisual {
    // Show the cracks for this stage (1 to stages - 1), hit at `point` (px from
    // the top-left corner of the element).
    crack(stage: number, stages: number, point: { x: number; y: number }): void;
    // Break the glass with the chosen effect. Resolves when the glass is whole
    // again and the element's own glass can be shown.
    shatter(effect: ShatterEffect, point: { x: number; y: number }): Promise<void>;
    // Let the cracks fade away.
    heal(): void;
    // Remove everything at once and stop all animation. Resolves a running
    // shatter early.
    reset(): void;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
    doc: Document,
    name: K,
    attrs: Record<string, string> = {}
): SVGElementTagNameMap[K] {
    const node = doc.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
}

function divEl(doc: Document, className: string): HTMLDivElement {
    const node = doc.createElement('div');
    node.className = className;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

export function createCrackVisual(el: HTMLElement, options: CrackVisualOptions = {}): CrackVisual {
    const doc = el.ownerDocument;
    const reduced = () => !!options.reducedMotion?.();
    const random = options.random ?? Math.random;

    let pattern: Pattern | null = null;
    let layer: HTMLDivElement | null = null; // the crack layer showing now
    let paths: Array<{ appearsAt: number; els: SVGPathElement[] }> = [];
    let run = 0; // bumped by reset() so an unfinished shatter stops itself
    let finishRun: (() => void) | null = null;
    const animations = new Set<Animation>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const leaving = new Set<HTMLElement>(); // layers fading out or pieces in flight

    function later(ms: number, fn: () => void): void {
        const id = setTimeout(() => {
            timers.delete(id);
            fn();
        }, ms);
        timers.add(id);
    }

    function pause(ms: number): Promise<void> {
        return new Promise((resolve) => later(ms, resolve));
    }

    function animate(node: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions): Promise<void> {
        if (typeof node.animate !== 'function') return Promise.resolve();
        const a = node.animate(frames, timing);
        animations.add(a);
        return a.finished.then(
            () => void animations.delete(a),
            () => void animations.delete(a) // cancelled by reset()
        );
    }

    function size(): { w: number; h: number } {
        return { w: el.offsetWidth, h: el.offsetHeight };
    }

    // The click point in the element's own pixels (a press shrinks it a little,
    // so the screen rectangle can be smaller than its layout size).
    function toLayout(point: { x: number; y: number }): Point {
        const { w, h } = size();
        const rect = el.getBoundingClientRect();
        const sx = rect.width > 0 ? w / rect.width : 1;
        const sy = rect.height > 0 ? h / rect.height : 1;
        return [point.x * sx, point.y * sy];
    }

    function removeLayer(): void {
        layer?.remove();
        layer = null;
        paths = [];
        pattern = null;
    }

    // Build the pattern and the crack layer the first time the glass cracks,
    // and again if the element changed size meanwhile.
    function ensureCracks(impact: Point): boolean {
        const { w, h } = size();
        if (w < MIN_SIZE || h < MIN_SIZE) return false;
        if (pattern && layer && pattern.width === w && pattern.height === h) return true;

        removeLayer();
        pattern = buildPattern(w, h, impact, seededRandom((random() * 1e9) | 0));
        layer = divEl(doc, 'glass-crack');
        if (reduced()) layer.classList.add('is-instant');

        const svg = svgEl(doc, 'svg', { viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true', focusable: 'false' });
        const shade = svgEl(doc, 'g', { class: 'glass-crack-shade' });
        const lit = svgEl(doc, 'g', { class: 'glass-crack-lit' });
        svg.append(shade, lit);
        paths = pattern.cracks.map((crack) => {
            const els = [shade, lit].map((group) => {
                const p = svgEl(doc, 'path', { d: crack.d, pathLength: '1' });
                p.style.strokeDasharray = '0 1.01';
                p.style.transitionDelay = `${crack.delay}ms`;
                group.appendChild(p);
                return p;
            });
            return { appearsAt: crack.appearsAt, els };
        });
        layer.appendChild(svg);
        el.appendChild(layer);
        return true;
    }

    function flash(at: Point): void {
        if (!layer || typeof layer.animate !== 'function' || reduced()) return;
        const dot = divEl(doc, 'glass-crack-flash');
        dot.style.left = `${at[0]}px`;
        dot.style.top = `${at[1]}px`;
        layer.appendChild(dot);
        void animate(
            dot,
            [
                { opacity: 0.9, transform: 'scale(0.4)' },
                { opacity: 0, transform: 'scale(1.5)' },
            ],
            { duration: FLASH_MS, easing: 'ease-out' }
        ).then(() => dot.remove());
    }

    function drop(node: HTMLElement | null): void {
        node?.remove();
        if (node) leaving.delete(node);
    }

    // ---- Public ----

    function crack(stage: number, stages: number, point: { x: number; y: number }): void {
        const at = toLayout(point);
        if (!ensureCracks(at)) return;
        const level = stages > 1 ? stage / (stages - 1) : 1;
        void layer!.getBoundingClientRect(); // let the starting state paint so the growth animates
        for (const crackPath of paths) {
            const dash = level >= crackPath.appearsAt - 1e-9 ? '1 1.01' : '0 1.01';
            for (const p of crackPath.els) p.style.strokeDasharray = dash;
        }
        flash(at);
    }

    function heal(): void {
        const fading = layer;
        layer = null;
        paths = [];
        pattern = null;
        if (!fading) return;
        leaving.add(fading);
        fading.classList.add('is-fading');
        later(reduced() ? 150 : CRACK_FADE_MS, () => drop(fading));
    }

    function pieceMotion(effect: ShatterEffect, s: Shard, at: Point, rand: () => number, watery: boolean, blur: string) {
        const dx = s.cx - at[0];
        const dy = s.cy - at[1];
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const spin = (rand() < 0.5 ? -1 : 1) * (25 + rand() * 90);
        const dn = s.distance;

        if (effect === 'fall') {
            return {
                frames: [
                    { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
                    {
                        transform: `translate(${ux * 26 + (rand() - 0.5) * 60}px,${150 + rand() * 170}px) rotate(${spin}deg)`,
                        opacity: 0,
                    },
                ] as Keyframe[],
                timing: { duration: 950 + rand() * 450, delay: dn * 150, easing: 'cubic-bezier(0.5, 0, 0.9, 0.55)' },
            };
        }
        if (effect === 'crumble') {
            return {
                frames: [
                    { transform: 'scale(1) rotate(0deg)', opacity: 1 },
                    { transform: `scale(0) rotate(${spin * 0.5}deg)`, opacity: 1 },
                ] as Keyframe[],
                timing: { duration: 480, delay: dn * 520, easing: 'cubic-bezier(0.6, -0.25, 0.85, 0.45)' },
            };
        }
        // dissolve: the pieces stay put and fade in a wave from the impact
        const from: Keyframe = { transform: 'translate(0,0) scale(1)', opacity: 1 };
        const to: Keyframe = {
            transform: `translate(${ux * 8}px,${uy * 8 + 5}px) scale(1.03)`,
            opacity: 0,
        };
        // The blur can be animated on frosted glass. A url() filter cannot, so
        // watery pieces just fade.
        if (!watery) {
            from.backdropFilter = `blur(${blur})`;
            to.backdropFilter = 'blur(0px)';
        }
        return {
            frames: [from, to],
            timing: { duration: 520, delay: dn * 650, easing: 'ease-in-out' } as KeyframeAnimationOptions,
        };
    }

    function shatter(effect: ShatterEffect, point: { x: number; y: number }): Promise<void> {
        const mine = ++run;
        const at = toLayout(point);
        const { w, h } = size();
        const tooSmall = w < MIN_SIZE || h < MIN_SIZE;

        // The cracks go at once; what remains are the pieces, the text and the backdrop.
        const cracked = layer;
        const known = pattern && pattern.width === w && pattern.height === h ? pattern : null;
        layer = null;
        paths = [];
        pattern = null;
        if (cracked) {
            cracked.classList.add('is-instant');
            cracked.remove();
        }

        if (tooSmall || typeof el.animate !== 'function') return Promise.resolve();
        const geometry = known ?? buildPattern(w, h, at, seededRandom((random() * 1e9) | 0));
        const quick = reduced();
        const watery = el.getAttribute('data-glass-type') === 'watery';
        const blur = getComputedStyle(el).getPropertyValue('--glass-blur').trim() || '12px';
        const rand = seededRandom((random() * 1e9) | 0);

        return new Promise<void>((resolve) => {
            finishRun = resolve;
            const alive = () => mine === run;

            void (async () => {
                // The pieces. In reduced motion they are left out: the glass is
                // simply gone for a moment and then fades back.
                if (!quick) {
                    const holder = divEl(doc, 'glass-shards');
                    leaving.add(holder);
                    el.appendChild(holder);
                    const flights: Array<Promise<void>> = [];
                    for (const s of geometry.shards) {
                        const piece = divEl(doc, 'glass-shard');
                        piece.style.clipPath = clipPolygon(s.outline);
                        piece.style.transformOrigin = `${s.cx.toFixed(1)}px ${s.cy.toFixed(1)}px`;
                        const svg = svgEl(doc, 'svg', { viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true', focusable: 'false' });
                        svg.appendChild(
                            svgEl(doc, 'polygon', {
                                points: s.outline.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
                                fill: 'none',
                                stroke: 'rgba(255,255,255,0.7)',
                                'stroke-width': '2',
                            })
                        );
                        piece.appendChild(svg);
                        holder.appendChild(piece);
                        const motion = pieceMotion(effect, s, at, rand, watery, blur);
                        flights.push(animate(piece, motion.frames, { ...motion.timing, fill: 'forwards' }));
                    }
                    await Promise.all(flights);
                    if (!alive()) return;
                    drop(holder);
                }

                await pause(quick ? 100 : PAUSE_MS);
                if (!alive()) return;

                // The glass fades back in, with its blur growing from nothing.
                const pane = divEl(doc, 'glass-pane');
                leaving.add(pane);
                el.appendChild(pane);
                const frames: Keyframe[] = watery
                    ? [{ opacity: 0 }, { opacity: 1 }]
                    : [
                          { opacity: 0, backdropFilter: 'blur(0px)' },
                          { opacity: 1, backdropFilter: `blur(${blur})` },
                      ];
                await animate(pane, frames, { duration: quick ? 300 : FADE_BACK_MS, easing: 'ease-out' });
                if (!alive()) return;
                drop(pane); // the element's own glass takes over in the same frame
            })().then(() => {
                if (mine === run) finishRun = null;
                resolve();
            });
        });
    }

    function reset(): void {
        run++;
        for (const a of animations) a.cancel();
        animations.clear();
        for (const id of timers) clearTimeout(id);
        timers.clear();
        for (const node of leaving) node.remove();
        leaving.clear();
        removeLayer();
        const done = finishRun;
        finishRun = null;
        done?.();
    }

    return { crack, shatter, heal, reset };
}