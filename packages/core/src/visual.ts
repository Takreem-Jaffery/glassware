// convert single sRGB channel value (0-255) into its linear-light equivalent
// as per the WCAG relative luminance spec
function linearizeChannel(channel: number): number {
    const normalized = channel/255;
    return normalized <= 0.03928
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

// Compute WCAG relative luminance (0 = black, 1 = white)
export function relativeLuminance(r: number, g: number, b: number): number {
    const rLin = linearizeChannel(r);
    const gLin = linearizeChannel(g);
    const bLin = linearizeChannel(b);
    return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

// SPEC §4 uses 'light' / 'dark' for two different things, so they get two types:
//
//  - BackgroundTone: how bright the area BEHIND the element is. This is the
//    vocabulary of the data-glass-mode attribute and the contrastMode config.
//  - TextMode: which text color to render ON the element.
//
// They are inverses: a light background needs dark text, and vice versa.
export type BackgroundTone = 'light' | 'dark';
export type TextMode = 'light' | 'dark';

// Text colors from SPEC §4.
export const TEXT_COLORS: Record<TextMode, string> = {
    dark: '#1a1a1a',
    light: '#f5f5f5',
};

// Text mode that stays legible on a background of the given tone.
export function textModeForTone(tone: BackgroundTone): TextMode {
    return tone === 'light' ? 'dark' : 'light';
}

// Given the background's relative luminance, return the text mode that will
// be legible against it (SPEC §4: luminance > 0.19 -> dark text).
//
// 0.19 is where light (#f5f5f5) and dark (#1a1a1a) text have the same WCAG
// contrast ratio (about 4:1), so on either side of it the chosen text is the
// more readable one. A cutoff of 0.5 would give mid-tones such as cyan or green
// light text at under 3:1 when dark text would reach 6:1 or more.
export const DEFAULT_THRESHOLD = 0.19;

// How far past the threshold the background must move before the text switches
// back. At 0.03 the sticky band is 0.16 to 0.22, and the color being held still
// has at least 3:1 contrast at the edge of it (the large-text minimum).
export const HYSTERESIS_MARGIN = 0.03;

// The single luminance to compare with the threshold when the area behind an
// element is not uniform.
//
// An average hides the problem: half navy and half cyan averages to a middling
// luminance, which picks dark text that cannot be read over the navy half. What
// matters is the worst readable spot. Dark text is limited by the darkest part
// of the area, light text by the brightest part, and the better choice is the
// one whose worst case is higher. With the 10th and 90th percentile
// luminances `lo` and `hi` (so one stray pixel does not decide it), that
// comparison is the same as comparing the threshold with
// sqrt((lo + 0.05) * (hi + 0.05)) - 0.05, which is what this returns. For a
// uniform area lo equals hi and the result is just the luminance.
export const SPREAD_LOW_PERCENTILE = 0.1;
export const SPREAD_HIGH_PERCENTILE = 0.9;

export function contrastLuminance(luminances: ArrayLike<number>): number {
    const count = luminances.length;
    if (count === 0) return 0;
    const sorted = Array.from(luminances).sort((a, b) => a - b);
    const at = (fraction: number) => sorted[Math.round(fraction * (count - 1))];
    const lo = at(SPREAD_LOW_PERCENTILE);
    const hi = at(SPREAD_HIGH_PERCENTILE);
    return Math.sqrt((lo + 0.05) * (hi + 0.05)) - 0.05;
}

export function pickTextMode(luminance: number, threshold = DEFAULT_THRESHOLD): TextMode {
    return luminance > threshold ? 'dark' : 'light';
}

// Same decision as pickTextMode, but reluctant to change its mind.
// When the background sits right on the threshold (a button dragged along a
// soft gradient, an animated backdrop), plain pickTextMode would flip the
// text color back and forth on tiny changes. Here the luminance has to cross
// the threshold by `margin` before the text switches from `previous`.
// Without a previous mode this is exactly pickTextMode.
export function pickTextModeSticky(
    luminance: number,
    previous: TextMode | undefined,
    threshold = DEFAULT_THRESHOLD,
    margin = HYSTERESIS_MARGIN
): TextMode {
    if (previous === 'dark') return luminance > threshold - margin ? 'dark' : 'light';
    if (previous === 'light') return luminance > threshold + margin ? 'dark' : 'light';
    return pickTextMode(luminance, threshold);
}

export interface RGBA{
    r: number; //0-255
    g: number; //0-255
    b: number; //0-255
    a: number; //0-1 (0 = fully transparent)
}

// Parse a CSS color string into numeric channels
// Return null if format isn't recognized, so callers must handle failure.
export function parseColor(input: string): RGBA | null {
    const value = input.trim().toLowerCase();
    if (value === 'transparent') return { r: 0, g: 0, b: 0, a: 0};
    if (value.startsWith('#')) return parseHex(value);
    return parseRgbFunction(value);
}

function parseHex(hex: string): RGBA | null {
    const digits = hex.slice(1);
    if (!/^[0-9a-f]+$/.test(digits)) return null;

    // Expand shorthand: "f0a -> ff00aa"
    const full =
    digits.length === 3 || digits.length === 4
        ? digits.split('').map((c) => c+c).join('')
        : digits;

    if (full.length !== 6 && full.length !== 8) return null;

    return {
        r: parseInt(full.slice(0, 2), 16),
        g: parseInt(full.slice(2, 4), 16),
        b: parseInt(full.slice(4, 6), 16),
        a: full.length === 8 ? parseInt(full.slice(6, 8), 16) /255 : 1,
    };
}

function parseRgbFunction(value: string): RGBA | null {
    const match = value.match(
        /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/
    );
    if (!match) return null;

    const clamp = (n: number) => Math.min(255, Math.max(0, n));
    let alpha = 1;
    if (match[4] !== undefined) {
        alpha = match[4].endsWith('%')
            ? parseFloat(match[4]) / 100
            : parseFloat(match[4]);
    }

    return {
        r: clamp(parseFloat(match[1])),
        g: clamp(parseFloat(match[2])),
        b: clamp(parseFloat(match[3])),
        a: Math.min(1, Math.max(0, alpha)),
    }
}