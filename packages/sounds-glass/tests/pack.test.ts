import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// @ts-expect-error: a plain .mjs script, no types needed
import { buildAudioModule } from '../scripts/build-audio.mjs';
import {
    glass,
    glassTing,
    glassCrack,
    glassCrackBlend,
    glassCrackLogant,
    glassCrackSynth,
    credits,
    type GlassCrackPack,
} from '../src/index';
import * as audio from '../src/audio';
import { DRAG_LOOP, TAP_DEEP, TAP_GLASS, TAP_TING } from '../src/audio';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function bytes(dataUrl: string): Buffer {
    const comma = dataUrl.indexOf(',');
    expect(dataUrl.slice(0, comma)).toMatch(/^data:audio\/(mpeg|wav);base64$/);
    return Buffer.from(dataUrl.slice(comma + 1), 'base64');
}

function isMp3(data: Buffer): boolean {
    const startsWithId3 = data.subarray(0, 3).toString('latin1') === 'ID3';
    const startsWithFrame = data[0] === 0xff && (data[1] & 0xe0) === 0xe0;
    return startsWithId3 || startsWithFrame;
}

const crackPacks: GlassCrackPack[] = [glassCrack, glassCrackBlend, glassCrackSynth, glassCrackLogant];
const urlsOf = (pack: GlassCrackPack) =>
    [...pack.crack.cracks, pack.crack.shatter, pack.tap].flatMap((tap) => tap.layers.map((layer) => layer.url));

describe('generated audio module', () => {
    it('is up to date with the files in audio/ (run npm run build:audio if this fails)', () => {
        const eol = (s: string) => s.replace(/\r\n/g, '\n');
        const committed = readFileSync(path.join(root, 'src/audio.ts'), 'utf8');
        expect(eol(committed)).toBe(eol(buildAudioModule(root)));
    });

    it('holds real MP3 data for the taps', () => {
        for (const url of [TAP_DEEP, TAP_GLASS, TAP_TING]) {
            const data = bytes(url);
            expect(isMp3(data)).toBe(true);
            expect(data.length).toBeGreaterThan(1000);
        }
    });

    it('holds a mono 16-bit WAV for the drag loop, about 0.84 s long', () => {
        const data = bytes(DRAG_LOOP);
        expect(data.subarray(0, 4).toString('latin1')).toBe('RIFF');
        expect(data.subarray(8, 12).toString('latin1')).toBe('WAVE');
        const channels = data.readUInt16LE(22);
        const rate = data.readUInt32LE(24);
        const bits = data.readUInt16LE(34);
        expect(channels).toBe(1);
        expect(bits).toBe(16);
        const dataBytes = data.readUInt32LE(40);
        const seconds = dataBytes / (rate * channels * (bits / 8));
        expect(seconds).toBeGreaterThan(0.8);
        expect(seconds).toBeLessThan(0.9);
    });

    it('holds real MP3 data for every crack, shatter and crack-tap recording', () => {
        const names = Object.keys(audio).filter((name) => /^(CRACK|SHATTER|TAP_CRACK)_/.test(name));
        expect(names).toHaveLength(16);
        for (const name of names) {
            const data = bytes((audio as Record<string, string>)[name]);
            expect(isMp3(data), name).toBe(true);
            expect(data.length, name).toBeGreaterThan(1000);
        }
    });

    it('stays within the size budget', () => {
        const total = TAP_DEEP.length + TAP_GLASS.length + DRAG_LOOP.length;
        expect(total).toBeLessThan(130_000);
        // The ting is imported on its own, so it has its own budget.
        expect(TAP_TING.length).toBeLessThan(25_000);
        // Each crack set is imported on its own, so each one has its own budget.
        for (const pack of crackPacks) {
            const size = urlsOf(pack).reduce((sum, url) => sum + url.length, 0);
            expect(size, pack.name).toBeLessThan(60_000);
        }
    });
});

describe('glass pack', () => {
    it('has a named tap with two layers and a slide sound', () => {
        expect(glass.name).toBe('glass');
        expect(glass.tap.layers).toHaveLength(2);
        expect(glass.slide.url).toBe(DRAG_LOOP);
    });

    it('layers the deep tap first, at full gain, and the glass tone after it, quieter and slightly later', () => {
        const [deep, tone] = glass.tap.layers;
        expect(deep.url).toBe(TAP_DEEP);
        expect(deep.gain).toBe(1);
        expect(tone.url).toBe(TAP_GLASS);
        expect(tone.gain!).toBeGreaterThan(0);
        expect(tone.gain!).toBeLessThan(deep.gain!);
        expect(tone.delay!).toBeGreaterThan(0);
        expect(tone.delay!).toBeLessThan(0.05);
    });

    it('varies repeated clicks a little, not a lot', () => {
        expect(glass.tap.pitchVariation!).toBeGreaterThan(0);
        expect(glass.tap.pitchVariation!).toBeLessThanOrEqual(0.06);
        expect(glass.tap.volumeVariation!).toBeGreaterThan(0);
        expect(glass.tap.volumeVariation!).toBeLessThanOrEqual(3);
    });
});

describe('ting pack', () => {
    it('is a single recording at full gain, as a tap of its own', () => {
        expect(glassTing.name).toBe('glass-ting');
        expect(glassTing.tap.layers).toHaveLength(1);
        expect(glassTing.tap.layers[0].url).toBe(TAP_TING);
        expect(glassTing.tap.layers[0].gain).toBe(1);
    });

    it('does not replace the deep tap, and uses a different recording from it', () => {
        expect(glass.tap.layers[0].url).toBe(TAP_DEEP);
        expect(glass.tap.layers).toHaveLength(2);
        expect(glass.tap.layers.some((layer) => layer.url === TAP_TING)).toBe(false);
    });

    it('varies repeated clicks a little, like the glass tap', () => {
        expect(glassTing.tap.pitchVariation!).toBeGreaterThan(0);
        expect(glassTing.tap.pitchVariation!).toBeLessThanOrEqual(0.06);
        expect(glassTing.tap.volumeVariation!).toBeGreaterThan(0);
        expect(glassTing.tap.volumeVariation!).toBeLessThanOrEqual(3);
    });
});

describe('crack packs', () => {
    it('has four named sets', () => {
        expect(crackPacks.map((pack) => pack.name)).toEqual([
            'glass-crack',
            'glass-crack-blend',
            'glass-crack-synth',
            'glass-crack-logant',
        ]);
    });

    it.each(crackPacks.map((pack) => [pack.name, pack] as const))(
        '%s has three different cracks and one shatter, each a single recording',
        (_name, pack) => {
            expect(pack.crack.cracks).toHaveLength(3);
            const all = [...pack.crack.cracks, pack.crack.shatter];
            for (const tap of all) {
                expect(tap.layers).toHaveLength(1);
                expect(tap.layers[0].url).toMatch(/^data:audio\/mpeg;base64,/);
            }
            expect(new Set(urlsOf(pack)).size).toBe(5);
        }
    );

    it.each(crackPacks.map((pack) => [pack.name, pack] as const))(
        '%s has a soft click sound of its own that leads into the cracks',
        (_name, pack) => {
            expect(pack.tap.layers).toHaveLength(1);
            const [layer] = pack.tap.layers;
            expect(layer.url).toMatch(/^data:audio\/mpeg;base64,/);
            // quieter than the first crack, which is itself at full gain
            expect(layer.gain!).toBeGreaterThan(0);
            expect(layer.gain!).toBeLessThanOrEqual(0.6);
            expect(pack.crack.cracks[0].layers[0].gain ?? 1).toBe(1);
            // a different, shorter recording than any crack
            expect(pack.crack.cracks.some((crack) => crack.layers[0].url === layer.url)).toBe(false);
            expect(pack.tap.pitchVariation!).toBeLessThanOrEqual(0.06);
            expect(pack.tap.volumeVariation!).toBeLessThanOrEqual(3);
        }
    );

    it('the two real sets share one click sound, and the others have their own', () => {
        expect(glassCrack.tap).toEqual(glassCrackBlend.tap);
        expect(glassCrackSynth.tap).not.toEqual(glassCrack.tap);
        expect(glassCrackLogant.tap).not.toEqual(glassCrack.tap);
    });

    it('varies every play a little, not a lot', () => {
        for (const pack of crackPacks) {
            for (const tap of [...pack.crack.cracks, pack.crack.shatter, pack.tap]) {
                expect(tap.pitchVariation!).toBeGreaterThan(0);
                expect(tap.pitchVariation!).toBeLessThanOrEqual(0.06);
                expect(tap.volumeVariation!).toBeGreaterThan(0);
                expect(tap.volumeVariation!).toBeLessThanOrEqual(3);
            }
        }
    });

    it('shares the real cracks between the two real sets, and nothing between the others', () => {
        expect(glassCrack.crack.cracks).toEqual(glassCrackBlend.crack.cracks);
        expect(glassCrack.crack.shatter).not.toEqual(glassCrackBlend.crack.shatter);
        const real = new Set(urlsOf(glassCrack));
        for (const other of [glassCrackSynth, glassCrackLogant]) {
            expect(urlsOf(other).some((url) => real.has(url))).toBe(false);
        }
        expect(urlsOf(glassCrackSynth).some((url) => urlsOf(glassCrackLogant).includes(url))).toBe(false);
    });
});

describe('credits', () => {
    it('names every recording and its author', () => {
        expect(credits.map((c) => c.author).sort()).toEqual([
            'Cpfcfan10',
            'FOSSarts',
            'JohanDeecke',
            'PrimeJunt',
            'logant547',
            'lsprice',
            'unfa',
        ]);
    });

    it('gives each a Freesound source, a license and a license link', () => {
        for (const c of credits) {
            expect(c.source).toMatch(/^https:\/\/freesound\.org\/s\/\d+\/$/);
            expect(c.license).toMatch(/^(CC BY 4\.0|CC BY 3\.0|CC0 1\.0)$/);
            expect(c.licenseUrl).toMatch(/^https:\/\/creativecommons\.org\//);
            expect(c.changes.length).toBeGreaterThan(10);
        }
    });

    it('is mirrored in CREDITS.md, so the file and the data cannot drift apart', () => {
        const file = readFileSync(path.join(root, 'CREDITS.md'), 'utf8');
        for (const c of credits) {
            expect(file).toContain(c.title);
            expect(file).toContain(c.author);
            expect(file).toContain(c.source.replace(/\/$/, ''));
        }
    });

    it('only credits recordings the pack can use commercially', () => {
        for (const c of credits) expect(c.license).not.toMatch(/NC|ND/);
    });
});