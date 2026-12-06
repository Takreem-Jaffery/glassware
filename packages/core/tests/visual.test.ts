import { describe, it, expect } from 'vitest';
import {
    relativeLuminance,
    pickTextMode,
    pickTextModeSticky,
    parseColor,
    textModeForTone,
    TEXT_COLORS,
    DEFAULT_THRESHOLD,
    HYSTERESIS_MARGIN,
    contrastLuminance,
} from '../src/visual';

describe('relativeLuminance', () => {
    it('return 0 for pure black', () => {
        expect(relativeLuminance(0,0,0)).toBeCloseTo(0,5);
    });

    it('returns 1 for pure white', () => {
        expect(relativeLuminance(255,255,255)).toBeCloseTo(1,5);
    });

    it('weights green higher than red or blue', () => {
        const redLum = relativeLuminance(255, 0, 0);
        const greenLum = relativeLuminance(0, 255, 0);
        const blueLum = relativeLuminance(0, 0, 255);
        expect(greenLum).toBeGreaterThan(redLum);
        expect(redLum).toBeGreaterThan(blueLum);
    });

});

describe('pickTextMode', () => {
    it('picks dark text on a light background', () => {
        const lum = relativeLuminance(240, 240, 240);
        expect(pickTextMode(lum)).toBe('dark');
    });

    it('picks light text on a dark background', () => {
        const lum = relativeLuminance(20, 20, 20);
        expect(pickTextMode(lum)).toBe('light');
    });

    it('uses the equal-contrast threshold of 0.19 by default', () => {
        expect(DEFAULT_THRESHOLD).toBe(0.19);
        expect(pickTextMode(0.18)).toBe('light');
        expect(pickTextMode(0.2)).toBe('dark');
        // mid-tones that used to get light text now get the more readable dark text
        expect(pickTextMode(0.33)).toBe('dark');
    });

    it('chooses the text color with the higher contrast ratio at the threshold', () => {
        const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const light = relativeLuminance(0xf5, 0xf5, 0xf5);
        const dark = relativeLuminance(0x1a, 0x1a, 0x1a);
        for (const lum of [0.05, 0.12, 0.18, 0.2, 0.3, 0.6, 0.95]) {
            const best = ratio(lum, dark) > ratio(lum, light) ? 'dark' : 'light';
            expect(pickTextMode(lum)).toBe(best);
        }
    });

    it('respects a custom threshold', () => {
        // luminance of 0.4 picks 'light' at threshold 0.5,
        // but 'dark' if the threshold is lowered to 0.3
        expect(pickTextMode(0.4, 0.5)).toBe('light');
        expect(pickTextMode(0.4, 0.3)).toBe('dark');
    });
});

describe('pickTextModeSticky', () => {
    it('is exactly pickTextMode when there is no previous mode', () => {
        for (const lum of [0, 0.1, 0.18, 0.19, 0.2, 0.5, 0.9, 1]) {
            expect(pickTextModeSticky(lum, undefined)).toBe(pickTextMode(lum));
        }
        expect(pickTextModeSticky(0.4, undefined, 0.3)).toBe('dark');
    });

    it('keeps dark text just below the threshold', () => {
        expect(pickTextModeSticky(0.18, 'dark')).toBe('dark');
        expect(pickTextModeSticky(0.161, 'dark')).toBe('dark');
    });

    it('switches from dark text once luminance drops past the margin', () => {
        expect(pickTextModeSticky(0.15, 'dark')).toBe('light');
        expect(pickTextModeSticky(0.05, 'dark')).toBe('light');
    });

    it('keeps light text just above the threshold', () => {
        expect(pickTextModeSticky(0.2, 'light')).toBe('light');
        expect(pickTextModeSticky(0.219, 'light')).toBe('light');
    });

    it('switches from light text once luminance rises past the margin', () => {
        expect(pickTextModeSticky(0.23, 'light')).toBe('dark');
        expect(pickTextModeSticky(0.9, 'light')).toBe('dark');
    });

    it('does not flicker when luminance wobbles around the threshold', () => {
        let mode: 'light' | 'dark' | undefined;
        const seen: string[] = [];
        for (const lum of [0.21, 0.18, 0.2, 0.17, 0.19, 0.165]) {
            mode = pickTextModeSticky(lum, mode);
            seen.push(mode);
        }
        // starts dark (0.21 > 0.19) and never leaves it
        expect(new Set(seen)).toEqual(new Set(['dark']));
    });

    it('keeps at least 3:1 contrast at the edges of the sticky band', () => {
        const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const light = relativeLuminance(0xf5, 0xf5, 0xf5);
        const dark = relativeLuminance(0x1a, 0x1a, 0x1a);
        const low = DEFAULT_THRESHOLD - HYSTERESIS_MARGIN;
        const high = DEFAULT_THRESHOLD + HYSTERESIS_MARGIN;
        expect(ratio(low, dark)).toBeGreaterThanOrEqual(3);   // dark text held at the bottom of the band
        expect(ratio(high, light)).toBeGreaterThanOrEqual(3); // light text held at the top of the band
    });

    it('respects a custom threshold and margin', () => {
        expect(pickTextModeSticky(0.28, 'dark', 0.3, 0.05)).toBe('dark');
        expect(pickTextModeSticky(0.24, 'dark', 0.3, 0.05)).toBe('light');
        expect(pickTextModeSticky(0.34, 'light', 0.3, 0.05)).toBe('light');
        expect(pickTextModeSticky(0.36, 'light', 0.3, 0.05)).toBe('dark');
    });
});

describe('contrastLuminance', () => {
    it('is zero for no samples', () => {
        expect(contrastLuminance([])).toBe(0);
    });

    it('equals the luminance when every sample is the same', () => {
        expect(contrastLuminance([0.3, 0.3, 0.3, 0.3])).toBeCloseTo(0.3, 10);
        expect(contrastLuminance([0.8])).toBeCloseTo(0.8, 10);
    });

    it('lets one stray sample change nothing', () => {
        const mostlyDark = [...new Array(99).fill(0.02), 1];
        expect(contrastLuminance(mostlyDark)).toBeCloseTo(0.02, 6);
        const mostlyBright = [...new Array(99).fill(0.9), 0];
        expect(contrastLuminance(mostlyBright)).toBeCloseTo(0.9, 6);
    });

    it('chooses light text over half navy and half cyan, where the mean chooses dark', () => {
        const navy = 0.01;
        const cyan = 0.46;
        const samples = [...new Array(50).fill(navy), ...new Array(50).fill(cyan)];
        const mean = (navy + cyan) / 2;
        expect(pickTextMode(mean)).toBe('dark'); // 0.235: unreadable over the navy half
        expect(pickTextMode(contrastLuminance(samples))).toBe('light');
    });

    it('picks the text color whose worst-case contrast is higher', () => {
        const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const light = relativeLuminance(0xf5, 0xf5, 0xf5);
        const dark = relativeLuminance(0x1a, 0x1a, 0x1a);
        const levels = [0.0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.45, 0.7, 1];
        for (const low of levels) {
            for (const high of levels) {
                if (high < low) continue;
                const samples = [...new Array(50).fill(low), ...new Array(50).fill(high)];
                const worstDark = ratio(low, dark);
                const worstLight = ratio(high, light);
                if (Math.abs(worstDark - worstLight) < 0.05) continue; // a tie either way
                // Black next to white: neither color is readable (about 1.1:1), and the
                // text colors are not pure black and white, so the formula's edge differs.
                if (Math.max(worstDark, worstLight) < 1.5) continue;
                const best = worstDark > worstLight ? 'dark' : 'light';
                expect(pickTextMode(contrastLuminance(samples))).toBe(best);
            }
        }
    });
});

describe('textModeForTone', () => {
    it('uses dark text on a light background', () => {
        expect(textModeForTone('light')).toBe('dark');
    });

    it('uses light text on a dark background', () => {
        expect(textModeForTone('dark')).toBe('light');
    });

    it('agrees with pickTextMode for the same background', () => {
        const lightBg = relativeLuminance(240, 240, 240);
        const darkBg = relativeLuminance(20, 20, 20);
        expect(pickTextMode(lightBg)).toBe(textModeForTone('light'));
        expect(pickTextMode(darkBg)).toBe(textModeForTone('dark'));
    });
});

describe('TEXT_COLORS', () => {
    it('matches the SPEC §4 text colors', () => {
        expect(TEXT_COLORS.dark).toBe('#1a1a1a');
        expect(TEXT_COLORS.light).toBe('#f5f5f5');
    });
});

describe('parseColor', () => {
    it('parses rgb()', () => {
        expect(parseColor('rgb(240, 120, 10)')).toEqual({ r: 240, g: 120, b: 10, a: 1});
    });

    it('parses rgba() with alpha', () => {
        expect(parseColor('rgba(0, 0, 0, 0.5)')).toEqual({ r: 0, g: 0, b: 0, a: 0.5});
    });

    it('parses 6-digit and 3-digit hex', () => {
        expect(parseColor('#1a1a1a')).toEqual({ r: 26, g: 26, b: 26, a: 1});
        expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1});
    })

    it('treats "transparent" as alpha 0', () => {
        expect(parseColor('transparent')?.a).toBe(0);
    });

    it('returns null for unsupported or invalid input', () => {
        expect(parseColor('oklch(0.5 0.1 200)')).toBeNull();
        expect(parseColor('not a color')).toBeNull();
        expect(parseColor('#12')).toBeNull();
    });
});